import { config, DATE_PRESETS } from './config.js';
import { graphGet, graphGetAll, mapLimit } from './meta-client.js';
import { INSIGHT_FIELDS, emptyMetrics, fromInsight, sumMetrics, withRatios } from './metrics.js';
import { assignRoles } from './roles.js';

const ACCOUNT_FIELDS = 'id,name,account_status,currency,timezone_name,business{id,name}';
const CAMPAIGN_FIELDS = 'id,name,objective,daily_budget,lifetime_budget,effective_status';
const AD_FIELDS =
  'id,name,campaign_id,effective_status,adset{id,name,daily_budget,lifetime_budget},creative{thumbnail_url}';
// 1 = activa, 9 = en período de gracia. El resto (deshabilitada, cerrada, etc.) no entrega.
const LIVE_ACCOUNT_STATUS = new Set([1, 9]);
// Monedas que Meta guarda sin centavos (los presupuestos vienen en la unidad mínima de la moneda).
const ZERO_DECIMAL = new Set(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND']);
const NO_PORTFOLIO = { id: 'sin-portfolio', name: 'Sin portfolio (cuentas personales)' };

const STATUS_ES = {
  ACTIVE: 'activa',
  PAUSED: 'pausada',
  CAMPAIGN_PAUSED: 'campaña pausada',
  ADSET_PAUSED: 'conjunto pausado',
  DELETED: 'eliminada',
  ARCHIVED: 'archivada',
  IN_PROCESS: 'en proceso',
  WITH_ISSUES: 'con problemas',
  DISAPPROVED: 'rechazado',
  PENDING_REVIEW: 'en revisión',
  PREAPPROVED: 'preaprobado',
  PENDING_BILLING_INFO: 'falta pago',
};
const statusLabel = (s) => STATUS_ES[s] ?? (s ? s.toLowerCase() : 'desconocido');
// Para anuncios, en masculino.
const AD_MASC = { activa: 'activo', pausada: 'pausado', eliminada: 'eliminado', archivada: 'archivado' };
const adStatusLabel = (s) => AD_MASC[statusLabel(s)] ?? statusLabel(s);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function resolvePeriod({ preset, since, until } = {}) {
  if (since || until) {
    if (!ISO_DATE.test(since ?? '') || !ISO_DATE.test(until ?? '')) {
      throw new Error('Las fechas deben tener formato AAAA-MM-DD y hay que indicar desde y hasta.');
    }
    if (since > until) throw new Error('La fecha "desde" es posterior a "hasta".');
    return { label: `${since} → ${until}`, since, until, params: { time_range: { since, until } } };
  }
  const p = preset || config.defaultDatePreset;
  if (!DATE_PRESETS[p]) {
    throw new Error(`Período inválido "${p}". Opciones: ${Object.keys(DATE_PRESETS).join(', ')}`);
  }
  return { label: DATE_PRESETS[p], preset: p, params: { date_preset: p } };
}

async function listAccounts() {
  let accounts = config.accountIds.length
    ? await Promise.all(config.accountIds.map((id) => graphGet(id, { fields: ACCOUNT_FIELDS })))
    : await graphGetAll('me/adaccounts', { fields: ACCOUNT_FIELDS, limit: 200 });
  if (config.businessIds.length) {
    accounts = accounts.filter((a) => config.businessIds.includes(a.business?.id));
  }
  return accounts.filter((a) => LIVE_ACCOUNT_STATUS.has(a.account_status));
}

/**
 * Trae campañas o anuncios de la cuenta por ID (de a 100), sin importar su estado.
 * Si falla, devuelve lo que pudo: los nombres salen igual de insights.
 */
async function getByIds(accountId, edge, ids, fields) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    try {
      const rows = await graphGetAll(`${accountId}/${edge}`, {
        fields,
        filtering: [{ field: 'id', operator: 'IN', value: ids.slice(i, i + 100) }],
        limit: 200,
      });
      for (const obj of rows) out.set(obj.id, obj);
    } catch {
      /* objeto borrado o sin acceso */
    }
  }
  return out;
}

function money(minorUnits, currency) {
  if (minorUnits == null || minorUnits === '' || Number(minorUnits) === 0) return 0;
  return Number(minorUnits) / (ZERO_DECIMAL.has(currency) ? 1 : 100);
}

/** Presupuesto del conjunto de un anuncio (en ABO). En CBO el conjunto no tiene presupuesto propio. */
function adsetBudget(adset, currency) {
  if (!adset) return null;
  if (Number(adset.daily_budget)) return { type: 'diario', level: 'conjunto', amount: money(adset.daily_budget, currency) };
  if (Number(adset.lifetime_budget)) return { type: 'total', level: 'conjunto', amount: money(adset.lifetime_budget, currency) };
  return null;
}

function campaignBudget(c, activeAds, currency) {
  if (Number(c.daily_budget)) return { type: 'diario', level: 'campaña', amount: money(c.daily_budget, currency) };
  if (Number(c.lifetime_budget)) return { type: 'total', level: 'campaña', amount: money(c.lifetime_budget, currency) };
  // Presupuesto a nivel conjunto (ABO): sumamos los conjuntos que tienen anuncios activos.
  const adsets = new Map(activeAds.filter((a) => a.adset).map((a) => [a.adset.id, a.adset]));
  let daily = 0;
  let lifetime = 0;
  for (const s of adsets.values()) {
    daily += money(s.daily_budget, currency);
    lifetime += money(s.lifetime_budget, currency);
  }
  if (daily) return { type: 'diario', level: 'conjuntos', amount: daily };
  if (lifetime) return { type: 'total', level: 'conjuntos', amount: lifetime };
  return null;
}

const groupBy = (arr, keyFn) => {
  const m = new Map();
  for (const x of arr) {
    const k = keyFn(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
};

// Activas primero, después por gasto.
const byRelevance = (a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0) || b.metrics.spend - a.metrics.spend;
const bySpend = (a, b) => b.metrics.spend - a.metrics.spend;

/**
 * Campañas de la cuenta que están activas hoy o que tuvieron datos en el período,
 * con sus anuncios (activos hoy o con datos en el período).
 */
async function buildAccount(acc, period, daily = false) {
  // Desglose por día: mismas consultas de insights con time_increment=1 (solo si se pide).
  const dailyQ = (level, fields) =>
    daily
      ? graphGetAll(`${acc.id}/insights`, { level, fields, time_increment: 1, limit: 500, ...period.params })
      : Promise.resolve([]);
  let [activeCampaigns, activeAds, campaignInsights, adInsights, campaignDaily, adDaily, roleDaily] = await Promise.all([
    graphGetAll(`${acc.id}/campaigns`, { fields: CAMPAIGN_FIELDS, effective_status: ['ACTIVE'], limit: 200 }),
    graphGetAll(`${acc.id}/ads`, { fields: AD_FIELDS, effective_status: ['ACTIVE'], limit: 200 }),
    graphGetAll(`${acc.id}/insights`, { level: 'campaign', fields: INSIGHT_FIELDS.campaign, limit: 500, ...period.params }),
    graphGetAll(`${acc.id}/insights`, { level: 'ad', fields: INSIGHT_FIELDS.ad, limit: 500, ...period.params }),
    dailyQ('campaign', INSIGHT_FIELDS.campaign),
    dailyQ('ad', INSIGHT_FIELDS.ad),
    // Frecuencia diaria por anuncio y conjunto, para el rol TOF/BOF (siempre).
    graphGetAll(`${acc.id}/insights`, { level: 'ad', fields: 'adset_id,ad_id,impressions,reach', time_increment: 1, limit: 500, ...period.params }),
  ]);
  // Filas diarias agrupadas por campaña y por anuncio: [{ date, metrics }]
  const toDays = (rows) => rows.filter((r) => Number(r.spend) > 0 || Number(r.impressions) > 0)
    .map((r) => ({ date: r.date_start, metrics: withRatios(fromInsight(r)) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const campDays = new Map([...groupBy(campaignDaily, (r) => r.campaign_id)].map(([k, v]) => [k, toDays(v)]));
  const adDays = new Map([...groupBy(adDaily, (r) => r.ad_id)].map(([k, v]) => [k, toDays(v)]));

  // Meta puede devolver filas sin entrega (por ejemplo al pedir "results"): solo cuenta lo que tuvo gasto o impresiones.
  const delivered = (r) => Number(r.spend) > 0 || Number(r.impressions) > 0;
  campaignInsights = campaignInsights.filter(delivered);
  adInsights = adInsights.filter(delivered);

  // Completar datos (estado, presupuesto, miniatura) de lo que gastó pero hoy no está activo.
  const campMap = new Map(activeCampaigns.map((c) => [c.id, c]));
  const missingCamps = [...new Set(campaignInsights.map((r) => r.campaign_id))].filter((id) => !campMap.has(id));
  for (const [id, c] of await getByIds(acc.id, 'campaigns', missingCamps, CAMPAIGN_FIELDS)) campMap.set(id, c);
  for (const r of campaignInsights) {
    if (!campMap.has(r.campaign_id)) campMap.set(r.campaign_id, { id: r.campaign_id, name: r.campaign_name });
  }

  const adMap = new Map(activeAds.map((a) => [a.id, a]));
  const missingAds = [...new Set(adInsights.map((r) => r.ad_id))].filter((id) => !adMap.has(id));
  for (const [id, a] of await getByIds(acc.id, 'ads', missingAds, AD_FIELDS)) adMap.set(id, a);

  const campaignIns = new Map(campaignInsights.map((r) => [r.campaign_id, r]));
  const adsByCampaign = groupBy([...adMap.values()], (a) => a.campaign_id);
  const adInsByCampaign = groupBy(adInsights, (r) => r.campaign_id);

  const campaignsOut = [...campMap.values()].map((c) => {
    const ins = campaignIns.get(c.id);
    const ads = adsByCampaign.get(c.id) ?? [];
    const adIns = new Map((adInsByCampaign.get(c.id) ?? []).map((r) => [r.ad_id, r]));

    const adRows = new Map();
    for (const ad of ads) {
      const insRow = adIns.get(ad.id);
      if (ad.effective_status !== 'ACTIVE' && !insRow) continue;
      adRows.set(ad.id, {
        id: ad.id,
        name: ad.name,
        adset: ad.adset?.name ?? insRow?.adset_name ?? null,
        adsetId: ad.adset?.id ?? insRow?.adset_id ?? null,
        budget: adsetBudget(ad.adset, acc.currency),
        status: adStatusLabel(ad.effective_status),
        active: ad.effective_status === 'ACTIVE',
        thumbnail: ad.creative?.thumbnail_url ?? null,
        metrics: withRatios(insRow ? fromInsight(insRow) : emptyMetrics()),
        ...(daily && { days: adDays.get(ad.id) ?? [] }),
      });
    }
    for (const [adId, r] of adIns) {
      if (adRows.has(adId)) continue;
      adRows.set(adId, {
        id: adId,
        name: r.ad_name,
        adset: r.adset_name ?? null,
        adsetId: r.adset_id ?? null,
        budget: null,
        status: 'desconocido',
        active: false,
        thumbnail: null,
        metrics: withRatios(fromInsight(r)),
        ...(daily && { days: adDays.get(adId) ?? [] }),
      });
    }

    return {
      id: c.id,
      name: c.name,
      objective: c.objective ?? null,
      status: statusLabel(c.effective_status),
      active: c.effective_status === 'ACTIVE',
      budget: campaignBudget(c, ads.filter((a) => a.effective_status === 'ACTIVE'), acc.currency),
      metrics: withRatios(ins ? fromInsight(ins) : emptyMetrics()),
      ...(daily && { days: campDays.get(c.id) ?? [] }),
      ads: [...adRows.values()].sort(byRelevance),
    };
  });

  assignRoles(campaignsOut, roleDaily);
  return { ...accountBase(acc), campaigns: campaignsOut.sort(byRelevance) };
}

function accountBase(acc) {
  return {
    id: acc.id,
    name: acc.name,
    currency: acc.currency,
    timezone: acc.timezone_name,
    status: acc.account_status === 9 ? 'periodo de gracia' : 'activa',
  };
}

/** Suma por fecha los días de varias entidades (campañas -> cuenta, cuentas -> total). */
function sumDays(list) {
  const byDate = groupBy(list.flatMap((x) => x.days ?? []), (d) => d.date);
  return [...byDate].sort(([a], [b]) => a.localeCompare(b))
    .map(([date, ds]) => ({ date, metrics: withRatios(sumMetrics(ds.map((d) => d.metrics))) }));
}

function totalsByCurrency(accounts, daily = false) {
  const ok = accounts.filter((a) => !a.error);
  const totals = [...groupBy(ok, (a) => a.currency)].map(([currency, accs]) => ({
    currency,
    metrics: withRatios(sumMetrics(accs.map((a) => a.metrics))),
    ...(daily && { days: sumDays(accs) }),
  }));
  // Si hay monedas con gasto, se ocultan las que quedaron en cero.
  const withSpend = totals.filter((t) => t.metrics.spend > 0 || t.metrics.impressions > 0);
  return (withSpend.length ? withSpend : totals).sort((x, y) => y.metrics.spend - x.metrics.spend);
}

/** Recalcula totales de cuenta, portfolio y generales a partir de las campañas. */
function summarize(report) {
  const portfolios = report.portfolios.map((p) => {
    const accounts = p.accounts
      .map((a) => (a.error ? a : {
        ...a,
        metrics: withRatios(sumMetrics(a.campaigns.map((c) => c.metrics))),
        ...(report.daily && { days: sumDays(a.campaigns) }),
      }))
      .sort(bySpend);
    return { ...p, accounts, totals: totalsByCurrency(accounts, report.daily) };
  });
  portfolios.sort((a, b) => (b.totals[0]?.metrics.spend ?? 0) - (a.totals[0]?.metrics.spend ?? 0));
  return { ...report, portfolios, totals: totalsByCurrency(portfolios.flatMap((p) => p.accounts), report.daily) };
}

/**
 * Arma el árbol portfolio > cuenta > campaña > anuncio con métricas del período.
 * @param {{preset?: string, since?: string, until?: string}} opts
 */
export async function buildReport(opts = {}) {
  const period = resolvePeriod(opts);
  const accounts = await listAccounts();

  const built = await mapLimit(accounts, config.concurrency, (acc) =>
    buildAccount(acc, period, Boolean(opts.daily)).catch((err) => ({
      ...accountBase(acc),
      error: err.message,
      metrics: withRatios(emptyMetrics()),
      campaigns: [],
    }))
  );

  const byPortfolio = new Map();
  accounts.forEach((acc, i) => {
    const biz = acc.business ?? NO_PORTFOLIO;
    if (!byPortfolio.has(biz.id)) byPortfolio.set(biz.id, { id: biz.id, name: biz.name, accounts: [] });
    byPortfolio.get(biz.id).accounts.push(built[i]);
  });

  const allAccounts = built;
  return summarize({
    generatedAt: new Date().toISOString(),
    apiVersion: config.apiVersion,
    daily: Boolean(opts.daily),
    period: { label: period.label, preset: period.preset ?? null, since: period.since ?? null, until: period.until ?? null },
    errors: allAccounts.filter((a) => a.error).map((a) => ({ account: a.name, id: a.id, error: a.error })),
    portfolios: [...byPortfolio.values()],
  });
}

/** Lista de portfolios y cuentas del reporte (para armar el selector de cuentas). */
export function accountIndex(report) {
  return report.portfolios.map((p) => ({
    id: p.id,
    name: p.name,
    accounts: p.accounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency })),
  }));
}

/** Copia del reporte con solo las cuentas indicadas (IDs act_...). Los totales se recalculan. */
export function filterAccounts(report, ids) {
  if (!ids || !ids.size) return report;
  return summarize({
    ...report,
    errors: report.errors.filter((e) => ids.has(e.id)),
    portfolios: report.portfolios
      .map((p) => ({ ...p, accounts: p.accounts.filter((a) => ids.has(a.id)) }))
      .filter((p) => p.accounts.length),
  });
}

/** Reemplaza nombres de portfolios, cuentas y campañas por "Portfolio 1", "Cuenta 1", "Campaña 1"... */
export function hideNames(report) {
  let pi = 0;
  let ai = 0;
  let ci = 0;
  const alias = new Map();
  const portfolios = report.portfolios.map((p) => ({
    ...p,
    name: `Portfolio ${++pi}`,
    accounts: p.accounts.map((a) => {
      const name = `Cuenta ${++ai}`;
      alias.set(a.id, name);
      return { ...a, name, campaigns: a.campaigns.map((c) => ({ ...c, name: `Campaña ${++ci}` })) };
    }),
  }));
  return {
    ...report,
    namesHidden: true,
    errors: report.errors.map((e) => ({ ...e, account: alias.get(e.id) ?? 'Cuenta' })),
    portfolios,
  };
}

/** Copia del reporte con solo campañas y anuncios activos hoy (los totales se recalculan). */
export function onlyActive(report) {
  return summarize({
    ...report,
    onlyActive: true,
    portfolios: report.portfolios.map((p) => ({
      ...p,
      accounts: p.accounts.map((a) => ({
        ...a,
        campaigns: a.campaigns
          .filter((c) => c.active)
          .map((c) => ({ ...c, ads: c.ads.filter((ad) => ad.active) })),
      })),
    })),
  });
}
