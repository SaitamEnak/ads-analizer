import { METRICS } from './catalog.js';

// Columnas exportadas por defecto (CSV) — clave de métrica, encabezado, decimales.
// Primero el orden de la vista "Método" (igual que la columna personalizada de Meta Ads), después el resto del catálogo.
const LEAD = ['cost_per_result', 'spend', 'add_to_cart', 'initiate_checkout', 'purchases', 'cost_per_atc', 'revenue', 'roas',
  'ctr', 'cpm', 'cpc', 'cpv', 'clicks', 'aov'];
const byKeyAll = new Map(METRICS.map((m) => [m.key, [m.key, m.label, m.d]]));
export const COLUMNS = [...LEAD, ...METRICS.map((m) => m.key).filter((k) => !LEAD.includes(k))].map((k) => byKeyAll.get(k));

const ROLE_TEXT = { tof: 'TOF', bof: 'BOF', mixto: 'sin rol claro' };

/** Aplana el árbol en filas, una por nivel. */
export function flatten(report) {
  const rows = [];
  // Con desglose por día, cada fila va seguida de una fila por fecha (nivel "<nivel> (día)").
  const push = (row, days) => {
    rows.push(row);
    for (const d of days ?? []) rows.push({ ...row, nivel: `${row.nivel} (día)`, fecha: d.date, metrics: d.metrics });
  };
  const hid = report.namesHidden; // con nombres ocultos tampoco se exportan los IDs
  for (const p of report.portfolios) {
    for (const a of p.accounts) {
      const base = { portfolio: p.name, cuenta: a.name, cuenta_id: hid ? '' : a.id, moneda: a.currency };
      push({ nivel: 'cuenta', ...base, estado: a.error ? `ERROR: ${a.error}` : a.status, metrics: a.metrics }, a.days);
      for (const c of a.campaigns) {
        const presupuesto = c.budget ? `${c.budget.amount} ${c.budget.type} (${c.budget.level})` : '';
        push({
          nivel: 'campaña', ...base, campaña: c.name, campaña_id: hid ? '' : c.id, objetivo: c.objective, rol: ROLE_TEXT[c.role] ?? '',
          presupuesto, estado: c.status, metrics: c.metrics,
        }, c.days);
        for (const ad of c.ads) {
          push({
            nivel: 'anuncio', ...base, campaña: c.name, campaña_id: hid ? '' : c.id, conjunto: ad.adset,
            anuncio: ad.name, anuncio_id: ad.id, estado: ad.status, metrics: ad.metrics,
            rol: ROLE_TEXT[ad.role?.role] ?? '',
            presupuesto: ad.budget ? `${ad.budget.amount} ${ad.budget.type} (conjunto)` : '',
          }, ad.days);
        }
      }
    }
  }
  return rows;
}

const TEXT_COLS = [
  'nivel', 'fecha', 'portfolio', 'cuenta', 'cuenta_id', 'campaña', 'campaña_id', 'objetivo',
  'presupuesto', 'conjunto', 'anuncio', 'anuncio_id', 'rol', 'estado', 'moneda', 'tipo_resultado',
];

/** CSV pensado para Excel en español: separador ";", coma decimal y BOM UTF-8. */
/** Columnas conocidas + métricas personalizadas ({ key, label, t }). */
function columnMap(extra = []) {
  const byKey = new Map(COLUMNS.map((c) => [c[0], c]));
  for (const x of extra) byKey.set(x.key, [x.key, x.label, x.t === 'int' ? 0 : 2]);
  return byKey;
}

export function toCSV(report, keys = null, extra = []) {
  // Con `keys` (las columnas de la vista del dashboard) se exportan solo esas, en ese orden.
  const byKey = columnMap(extra);
  const cols = keys?.length ? keys.map((k) => byKey.get(k)).filter(Boolean) : COLUMNS;
  const cell = (v) => {
    const s = String(v ?? '');
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const numCell = (v, d) => (v == null ? '' : v.toFixed(d).replace('.', ','));
  const header = [...TEXT_COLS, ...cols.map(([, label]) => label)].map(cell).join(';');
  const lines = flatten(report).map((r) => ({ ...r, tipo_resultado: r.metrics.result_type?.replace(/^actions:/, '') ?? '' })).map((r) =>
    [...TEXT_COLS.map((k) => cell(r[k])), ...cols.map(([k, , d]) => numCell(r.metrics[k], d))].join(';')
  );
  return '﻿' + [header, ...lines].join('\r\n') + '\r\n';
}

const PCT_KEYS = new Set(METRICS.filter((m) => m.t === 'pct').map((m) => m.key));

/**
 * Tabla para Google Sheets: encabezado, filas con números reales (no texto) y el formato de cada columna.
 * Mismas columnas que el CSV.
 */
export function toTable(report, keys = null, extra = []) {
  const byKey = columnMap(extra);
  const pct = new Set([...PCT_KEYS, ...extra.filter((x) => x.t === 'pct').map((x) => x.key)]);
  const cols = keys?.length ? keys.map((k) => byKey.get(k)).filter(Boolean) : COLUMNS;
  // Sin desglose por día la columna "fecha" queda vacía: no se exporta.
  const textCols = report.daily ? TEXT_COLS : TEXT_COLS.filter((k) => k !== 'fecha');
  const header = [...textCols, ...cols.map(([, label]) => label)];
  const formats = [
    ...textCols.map(() => '@'),
    ...cols.map(([k, , d]) => (pct.has(k) ? '0.00"%"' : d === 0 ? '#,##0' : '#,##0.00')),
  ];
  const rows = flatten(report).map((r) => [
    ...textCols.map((k) => (k === 'tipo_resultado' ? r.metrics.result_type?.replace(/^actions:/, '') ?? '' : r[k] ?? '')),
    ...cols.map(([k, , d]) => (r.metrics[k] == null ? '' : Number(r.metrics[k].toFixed(d)))),
  ]);
  return { header, rows, formats };
}

// ---------- Salida en terminal ----------

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code) => (s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = c(1);
const dim = c(2);
const red = c(31);
const green = c(32);
const cyan = c(36);

const nf = (d) => new Intl.NumberFormat('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
const f0 = nf(0);
const f2 = nf(2);

const TERM_COLS = [
  ['spend', 'Gasto', 12, (v) => f2.format(v)],
  ['impressions', 'Impr.', 11, (v) => f0.format(v)],
  ['clicks', 'Clics', 8, (v) => f0.format(v)],
  ['ctr', 'CTR', 7, (v) => f2.format(v) + '%'],
  ['cpc', 'CPC', 9, (v) => f2.format(v)],
  ['purchases', 'Compras', 8, (v) => f0.format(v)],
  ['revenue', 'Ingresos', 12, (v) => f2.format(v)],
  ['roas', 'ROAS', 6, (v) => f2.format(v)],
  ['cpa', 'CPA', 10, (v) => f2.format(v)],
];

const NAME_W = 60;
const fit = (s, w) => (s.length > w ? s.slice(0, w - 1) + '…' : s.padEnd(w));

function line(indent, name, m, style = (s) => s) {
  const label = fit(' '.repeat(indent) + name, NAME_W);
  const cells = TERM_COLS.map(([k, , w, fmt]) => {
    const v = m?.[k];
    let txt = (v == null ? '—' : fmt(v)).padStart(w);
    if (k === 'roas' && v != null) txt = v >= 2 ? green(txt) : v < 1 ? red(txt) : txt;
    return txt;
  });
  return style(label) + ' ' + cells.join(' ');
}

export function printTree(report, out = console.log) {
  const header = fit('', NAME_W) + ' ' + TERM_COLS.map(([, label, w]) => label.padStart(w)).join(' ');
  out('');
  const title = report.onlyActive ? 'Campañas activas hoy' : 'Campañas con gasto o activas';
  out(bold(`${title} · ${report.period.label}`) + dim(`  (generado ${new Date(report.generatedAt).toLocaleString('es-AR')})`));
  out(dim(header));

  for (const p of report.portfolios) {
    out('');
    const single = p.totals.length === 1 ? p.totals[0] : null;
    out(line(0, `▣ ${p.name}${single ? ` [${single.currency}]` : ''}`, single?.metrics, (s) => bold(cyan(s))));
    if (!single && p.totals.length > 1) {
      for (const t of p.totals) out(line(2, `total ${t.currency}`, t.metrics, dim));
    }
    for (const a of p.accounts) {
      if (a.error) {
        out(line(2, `▸ ${a.name}`, null, bold) + ' ' + red(a.error));
        continue;
      }
      out(line(2, `▸ ${a.name} [${a.currency}]`, a.metrics, bold));
      if (!a.campaigns.length) out(dim('      (sin gasto en el período ni campañas activas)'));
      for (const camp of a.campaigns) {
        const tag = camp.active ? '' : ` (${camp.status})`;
        out(line(4, `${camp.active ? '●' : '○'} ${camp.name}${tag}`, camp.metrics, camp.active ? green : (s) => s));
        for (const ad of camp.ads) {
          const adTag = ad.active ? '' : ` (${ad.status})`;
          out(line(6, `${ad.active ? '●' : '○'} ${ad.name}${adTag}`, ad.metrics, ad.active ? (s) => s : dim));
        }
      }
    }
  }

  out('');
  for (const t of report.totals) out(line(0, `TOTAL ${t.currency}`, t.metrics, bold));
  if (report.errors.length) {
    out('');
    out(red(`${report.errors.length} cuenta(s) con error:`));
    for (const e of report.errors) out(red(`  ${e.account} (${e.id}): ${e.error}`));
  }
  out('');
  out(dim('● = activa hoy   ○ = no activa hoy (con gasto en el período). El alcance no se suma entre campañas.'));
}
