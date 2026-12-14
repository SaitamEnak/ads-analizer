// Tipos de acción de Meta, en orden de preferencia (el primero que aparezca se usa).
// "omni_*" suma web + app + tienda; si no existe se cae al evento del píxel.
const px = (e) => `offsite_conversion.fb_pixel_${e}`;
const ACTION_TYPES = {
  landing_page_views: ['landing_page_view', 'omni_landing_page_view'],
  view_content: ['omni_view_content', 'view_content', px('view_content')],
  add_to_cart: ['omni_add_to_cart', 'add_to_cart', px('add_to_cart')],
  initiate_checkout: ['omni_initiated_checkout', 'initiate_checkout', px('initiate_checkout')],
  add_payment_info: ['omni_add_payment_info', 'add_payment_info', px('add_payment_info')],
  purchases: ['omni_purchase', 'purchase', px('purchase')],
  leads: ['lead', 'onsite_conversion.lead_grouped', px('lead')],
  registrations: ['omni_complete_registration', 'complete_registration', px('complete_registration')],
  contacts: ['contact_total', 'omni_contact', 'contact', px('contact')],
  subscriptions: ['subscribe_total', 'omni_subscribe', 'subscribe', px('subscribe')],
  searches: ['omni_search', 'search', px('search')],
  add_to_wishlist: ['omni_add_to_wishlist', 'add_to_wishlist', px('add_to_wishlist')],
  app_installs: ['omni_app_install', 'mobile_app_install', 'app_install'],
  // Interacción y video (vienen en "actions" con estos nombres)
  video_3s: ['video_view'],
  post_engagement: ['post_engagement'],
  page_engagement: ['page_engagement'],
  reactions: ['post_reaction'],
  comments: ['comment'],
  shares: ['post'],
  saves: ['onsite_conversion.post_save'],
  page_likes: ['like'],
  messaging_started: ['onsite_conversion.messaging_conversation_started_7d'],
};
// Valores monetarios (action_values) con los mismos tipos de acción.
const VALUE_TYPES = {
  revenue: ACTION_TYPES.purchases,
  atc_value: ACTION_TYPES.add_to_cart,
  ic_value: ACTION_TYPES.initiate_checkout,
};
// Campos de /insights que vienen como lista [{ action_type, value }] (se suma la lista).
const LIST_FIELDS = {
  outbound_clicks: 'outbound_clicks',
  video_plays: 'video_play_actions',
  video_2s_continuous: 'video_continuous_2_sec_watched_actions',
  thruplays: 'video_thruplay_watched_actions',
  video_30s: 'video_30_sec_watched_actions',
  video_p25: 'video_p25_watched_actions',
  video_p50: 'video_p50_watched_actions',
  video_p75: 'video_p75_watched_actions',
  video_p95: 'video_p95_watched_actions',
  video_p100: 'video_p100_watched_actions',
};

const BASE_FIELDS = [
  'spend', 'impressions', 'reach', 'clicks', 'inline_link_clicks', 'actions', 'action_values', 'results',
  ...Object.values(LIST_FIELDS), 'video_avg_time_watched_actions',
];

export const INSIGHT_FIELDS = {
  campaign: ['campaign_id', 'campaign_name', ...BASE_FIELDS].join(','),
  ad: ['campaign_id', 'adset_id', 'adset_name', 'ad_id', 'ad_name', ...BASE_FIELDS].join(','),
};

// Métricas base que se suman entre filas (días, anuncios, campañas, cuentas).
// video_watch_time es interna (segundos totales): sirve para promediar bien el tiempo de reproducción.
const SUMMABLE = [
  'spend', 'impressions', 'clicks', 'all_clicks',
  ...Object.keys(ACTION_TYPES), ...Object.keys(VALUE_TYPES), ...Object.keys(LIST_FIELDS),
  'video_watch_time',
];

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** "Resultados" de Meta: el evento por el que optimiza cada campaña (compra, clic, interacción...). */
function parseResults(row) {
  const r = Array.isArray(row.results) ? row.results[0] : null;
  if (!r) return { results: 0, result_type: null };
  return { results: num(r.values?.[0]?.value), result_type: r.indicator ?? null };
}

function pickAction(list, types) {
  if (!Array.isArray(list)) return 0;
  for (const t of types) {
    const found = list.find((a) => a.action_type === t);
    if (found) return num(found.value);
  }
  return 0;
}

const sumList = (list) => (Array.isArray(list) ? list.reduce((acc, a) => acc + num(a.value), 0) : 0);

export function emptyMetrics() {
  const m = Object.fromEntries(SUMMABLE.map((k) => [k, 0]));
  m.reach = 0;
  m.results = 0;
  m.result_type = null;
  return m;
}

/** Convierte una fila de /insights en métricas base (sin ratios). */
export function fromInsight(row) {
  const m = {
    spend: num(row.spend),
    impressions: num(row.impressions),
    reach: num(row.reach),
    clicks: num(row.inline_link_clicks),
    all_clicks: num(row.clicks),
  };
  for (const [k, types] of Object.entries(ACTION_TYPES)) m[k] = pickAction(row.actions, types);
  for (const [k, types] of Object.entries(VALUE_TYPES)) m[k] = pickAction(row.action_values, types);
  for (const [k, field] of Object.entries(LIST_FIELDS)) m[k] = sumList(row[field]);
  m.video_watch_time = sumList(row.video_avg_time_watched_actions) * m.video_plays;
  return { ...m, ...parseResults(row) };
}

/** Suma métricas base. El alcance no se suma: son personas únicas que se repiten entre campañas. */
export function sumMetrics(list) {
  const out = Object.fromEntries(SUMMABLE.map((k) => [k, 0]));
  for (const m of list) for (const k of SUMMABLE) out[k] += m[k] || 0;
  for (const k of ['spend', 'revenue', 'atc_value', 'ic_value']) out[k] = Math.round(out[k] * 100) / 100;
  out.reach = null;
  // Los resultados solo se suman si son del mismo tipo (como hace Meta); si no, quedan vacíos.
  const types = new Set(list.filter((m) => m.result_type).map((m) => m.result_type));
  if (types.size <= 1 && !types.has('mixto')) {
    out.results = list.reduce((acc, m) => acc + (m.results || 0), 0);
    out.result_type = [...types][0] ?? null;
  } else {
    out.results = null;
    out.result_type = 'mixto';
  }
  return out;
}

// Ratios: [clave, numerador, denominador, multiplicador]. Siempre desde los totales, nunca promediados.
const RATIOS = [
  ['frequency', 'impressions', 'reach', 1],
  ['cpm', 'spend', 'impressions', 1000],
  ['cpp', 'spend', 'reach', 1000],
  ['ctr', 'clicks', 'impressions', 100],
  ['cpc', 'spend', 'clicks', 1],
  ['ctr_all', 'all_clicks', 'impressions', 100],
  ['cpc_all', 'spend', 'all_clicks', 1],
  ['outbound_ctr', 'outbound_clicks', 'impressions', 100],
  ['cost_per_outbound', 'spend', 'outbound_clicks', 1],
  ['cpv', 'spend', 'landing_page_views', 1],
  ['lp_rate', 'landing_page_views', 'clicks', 100],
  ['cost_per_3s', 'spend', 'video_3s', 1],
  ['cost_per_thruplay', 'spend', 'thruplays', 1],
  ['video_avg_time', 'video_watch_time', 'video_plays', 1],
  ['cost_per_engagement', 'spend', 'post_engagement', 1],
  ['cost_per_messaging', 'spend', 'messaging_started', 1],
  ['cost_per_view_content', 'spend', 'view_content', 1],
  ['cost_per_atc', 'spend', 'add_to_cart', 1],
  ['cost_per_ic', 'spend', 'initiate_checkout', 1],
  ['cost_per_api', 'spend', 'add_payment_info', 1],
  ['cpa', 'spend', 'purchases', 1],
  ['conv_rate', 'purchases', 'landing_page_views', 100],
  ['checkout_rate', 'purchases', 'initiate_checkout', 100],
  ['aov', 'revenue', 'purchases', 1],
  ['cpl', 'spend', 'leads', 1],
  ['cost_per_registration', 'spend', 'registrations', 1],
  ['cost_per_result', 'spend', 'results', 1],
];

/** Agrega los ratios a las métricas base. */
export function withRatios(m) {
  const out = { ...m };
  for (const [k, a, b, mul] of RATIOS) out[k] = m[b] ? ((m[a] ?? 0) / m[b]) * mul : null;
  out.roas = m.spend && m.revenue ? m.revenue / m.spend : null;
  return out;
}
