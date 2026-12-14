const env = process.env;

const list = (v) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const config = {
  token: env.META_ACCESS_TOKEN?.trim() || '',
  apiVersion: env.META_API_VERSION?.trim() || 'v27.0',
  graphBase: (env.META_GRAPH_BASE?.trim() || 'https://graph.facebook.com').replace(/\/$/, ''),
  accountIds: list(env.META_AD_ACCOUNT_IDS).map((id) => (id.startsWith('act_') ? id : `act_${id}`)),
  businessIds: list(env.META_BUSINESS_IDS),
  defaultDatePreset: env.DEFAULT_DATE_PRESET?.trim() || 'maximum',
  concurrency: Math.max(1, Number(env.CONCURRENCY) || 3),
  port: Number(env.PORT) || 3010,
  cacheMinutes: Number(env.CACHE_MINUTES ?? 5),
  // Exportar a Google Sheets: URL de la implementación web del Apps Script y su clave compartida.
  sheetsUrl: env.GOOGLE_SHEETS_URL?.trim() || '',
  sheetsSecret: env.GOOGLE_SHEETS_SECRET?.trim() || '',
};

export const DATE_PRESETS = {
  today: 'Hoy',
  yesterday: 'Ayer',
  last_3d: 'Últimos 3 días',
  last_7d: 'Últimos 7 días',
  last_14d: 'Últimos 14 días',
  last_30d: 'Últimos 30 días',
  last_90d: 'Últimos 90 días',
  this_week_mon_today: 'Esta semana',
  last_week_mon_sun: 'Semana pasada',
  this_month: 'Este mes',
  last_month: 'Mes pasado',
  this_year: 'Este año',
  maximum: 'Máximo',
};

export function requireToken() {
  if (!config.token) {
    throw new Error(
      'Falta META_ACCESS_TOKEN. Copiá .env.example como .env y pegá ahí tu token (ver README.md).'
    );
  }
}
