// Rol de cada anuncio en el embudo: Top of Funnel (TOF) o Bottom of Funnel (BOF).
// Se decide a nivel de CONJUNTO de anuncios, comparando cada conjunto con los demás de la misma cuenta
// (misma moneda y mismo período) en 4 métricas + los carritos como apoyo:
//
//   Métrica             TOF                          BOF
//   Importe gastado     alto (Meta lo empuja)        más bajo
//   Costo por compra    alto                         bajo
//   CPM                 bajo                         alto
//   Frecuencia diaria   baja                         más alta
//   Carritos (apoyo)    muchos, convierten <10%      pocos, pero convierten
//
// Cada métrica vota +1 (TOF) / -1 (BOF) / 0 (parecido a la mediana). Los carritos votan ±0,5.
// Puntaje >= 1,5 → TOF · <= -1,5 → BOF · en el medio → mixto.

const groupBy = (arr, keyFn) => {
  const m = new Map();
  for (const x of arr) {
    const k = keyFn(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
};

const MIN_IMPRESSIONS = 200; // por debajo no hay datos suficientes para comparar
const MIN_CARTS = 5;
const THRESHOLD = 1.5;

const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const pct = (r) => `${Math.round(Math.abs(r - 1) * 100)}%`;

/**
 * Agrega rol a cada anuncio de la cuenta (in place): ad.role = { role, score, adset, signals[] }.
 * @param {Array} campaigns campañas armadas por buildAccount (con ads[].adsetId y ads[].metrics)
 * Si la cuenta tiene un solo conjunto de ventas, se comparan los anuncios entre sí (cada anuncio es su propia unidad).
 * @param {Array} adDaily filas de /insights nivel ad con time_increment=1 (adset_id, ad_id, impressions, reach)
 */
export function assignRoles(campaigns, adDaily) {
  // Frecuencia diaria = impresiones / suma del alcance de cada día (por anuncio y por conjunto).
  const daily = new Map();
  const add = (key, r) => {
    const d = daily.get(key) ?? { impressions: 0, reach: 0 };
    d.impressions += Number(r.impressions) || 0;
    d.reach += Number(r.reach) || 0;
    daily.set(key, d);
  };
  for (const r of adDaily) {
    add('ad:' + r.ad_id, r);
    add('set:' + r.adset_id, r);
  }

  // Solo campañas de ventas (u optimizadas por compra): en las de tráfico o interacción el CPM bajo no dice nada.
  const isSales = (c) => c.objective === 'OUTCOME_SALES' || c.objective === 'CONVERSIONS' || /purchase/.test(c.metrics.result_type ?? '');
  for (const c of campaigns) for (const a of c.ads) a.role = null;
  const ads = campaigns.filter(isSales).flatMap((c) => c.ads);
  const unit = (key, name, list) => {
    const sum = (k) => list.reduce((n, a) => n + (a.metrics[k] || 0), 0);
    const spend = sum('spend');
    const impressions = sum('impressions');
    const purchases = sum('purchases');
    // En productos digitales suele no haber "añadir al carrito": se usa "pago iniciado" como carrito.
    const carts = sum('add_to_cart') || sum('initiate_checkout');
    const d = daily.get(key);
    return {
      name, ads: list, spend, impressions, purchases, carts,
      cpm: impressions ? (spend / impressions) * 1000 : null,
      cpa: purchases ? spend / purchases : null,
      freq: d?.reach ? d.impressions / d.reach : null,
    };
  };
  const ok = (s) => s.spend > 0 && s.impressions >= MIN_IMPRESSIONS;
  let level = 'conjunto';
  let sets = [...groupBy(ads.filter((a) => a.adsetId), (a) => a.adsetId)].map(([id, list]) => unit('set:' + id, list[0].adset, list));
  if (sets.filter(ok).length < 2) {
    // Un solo conjunto: se comparan sus anuncios.
    level = 'anuncio';
    sets = ads.map((a) => unit('ad:' + a.id, a.name, [a]));
  }
  const eligible = sets.filter(ok);
  if (eligible.length < 2) return; // nada con qué comparar
  const ref = {
    spend: median(eligible.map((s) => s.spend)),
    cpm: median(eligible.map((s) => s.cpm)),
    cpa: median(eligible.map((s) => s.cpa)),
    freq: median(eligible.map((s) => s.freq)),
  };

  for (const s of sets) {
    if (!eligible.includes(s)) continue;
    const signals = [];
    let score = 0;
    const vote = (v, text) => { score += v; signals.push({ v, text }); };

    // 1. Importe gastado
    const rs = s.spend / ref.spend;
    if (rs >= 1.3) vote(1, `Gasto alto: ${rs.toFixed(1)}× la mediana`);
    else if (rs <= 0.77) vote(-1, `Gasto bajo: ${pct(rs)} menos que la mediana`);

    // 2. Costo por compra
    if (s.cpa != null && ref.cpa) {
      const r = s.cpa / ref.cpa;
      if (r >= 1.15) vote(1, `CPA alto: ${pct(r)} más caro que la mediana`);
      else if (r <= 0.87) vote(-1, `CPA bajo: ${pct(r)} más barato que la mediana`);
    } else if (s.cpa == null && ref.cpa && s.spend >= ref.cpa) {
      vote(1, 'Sin compras pese a gastar más que un CPA típico');
    }

    // 3. CPM
    if (s.cpm != null && ref.cpm) {
      const r = s.cpm / ref.cpm;
      if (r <= 0.87) vote(1, `CPM bajo: ${pct(r)} menos que la mediana`);
      else if (r >= 1.15) vote(-1, `CPM alto: ${pct(r)} más que la mediana`);
    }

    // 4. Frecuencia diaria
    if (s.freq != null && ref.freq) {
      const r = s.freq / ref.freq;
      if (r <= 0.9) vote(1, `Frecuencia diaria baja (${s.freq.toFixed(2)})`);
      else if (r >= 1.1) vote(-1, `Frecuencia diaria alta (${s.freq.toFixed(2)})`);
    }

    // Apoyo: carritos y cuántos terminan en compra
    if (s.carts >= MIN_CARTS) {
      const conv = s.purchases / s.carts;
      if (conv < 0.1) vote(0.5, `${s.carts} carritos, solo ${Math.round(conv * 100)}% compra`);
      else if (conv >= 0.25) vote(-0.5, `Los carritos convierten: ${Math.round(conv * 100)}% compra`);
    }

    // BOF = cierra ventas: sin compras no puede serlo (un conjunto chico que no vende es solo un conjunto flojo).
    const role = score >= THRESHOLD ? 'tof' : score <= -THRESHOLD && s.purchases > 0 ? 'bof' : 'mixto';
    const info = {
      role, score, level, adset: s.ads[0].adset, signals,
      stats: { spend: s.spend, cpm: s.cpm, cpa: s.cpa, freq: s.freq, carts: s.carts, purchases: s.purchases },
    };
    for (const a of s.ads) a.role = info;
  }

  // La campaña lleva rol solo si todos sus anuncios clasificados coinciden.
  for (const c of campaigns) {
    const roles = new Set(c.ads.map((a) => a.role?.role).filter(Boolean));
    c.role = roles.size === 1 ? [...roles][0] : null;
  }
}
