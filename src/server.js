import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { config, DATE_PRESETS } from './config.js';
import { accountIndex, buildReport, filterAccounts, hideNames, onlyActive, resolvePeriod } from './report.js';
import { toCSV, toTable } from './format.js';
import { graphGet } from './meta-client.js';
import { applyCustom, parseCustom } from './formula.js';
import { METRICS } from './catalog.js';

const INDEX = new URL('../public/index.html', import.meta.url);
const FORMULA_JS = new URL('./formula.js', import.meta.url);
const CATALOG_JS = new URL('./catalog.js', import.meta.url);

/** Métricas personalizadas del dashboard (?custom=[...]): se calculan sobre una copia del reporte. */
function withCustom(report, q) {
  const defs = parseCustom(q.get('custom'));
  if (!defs.length) return { report, extra: [] };
  const copy = structuredClone(report);
  applyCustom(copy, defs);
  return { report: copy, extra: defs.map((d) => ({ key: d.key, label: d.label, t: d.t })) };
}
const cache = new Map(); // clave de período -> { at, promise }

function getReport(q, refresh) {
  const opts = {
    preset: q.get('preset') || undefined,
    since: q.get('since') || undefined,
    until: q.get('until') || undefined,
    daily: q.get('desglose') === 'dia',
  };
  const period = resolvePeriod(opts); // valida antes de consultar
  const key = (period.preset ?? `${period.since}_${period.until}`) + (opts.daily ? ':dia' : '');
  const hit = cache.get(key);
  if (!refresh && hit && Date.now() - hit.at < config.cacheMinutes * 60_000) {
    return hit.promise.then((r) => ({ ...r, cached: true }));
  }
  const promise = buildReport(opts);
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => cache.delete(key));
  return promise;
}

// Creativo en tamaño grande (se pide recién al hacer clic en la miniatura).
const creativeCache = new Map();
function getCreative(adId) {
  if (!creativeCache.has(adId)) {
    const p = graphGet(adId, {
      fields: 'preview_shareable_link,creative.thumbnail_width(1080).thumbnail_height(1080){object_type,image_url,thumbnail_url,video_id}',
    }).then((ad) => ({
      image: ad.creative?.image_url ?? ad.creative?.thumbnail_url ?? null,
      // Con este token Meta no deja bajar el video: se muestra el cuadro y el link a la vista previa.
      isVideo: Boolean(ad.creative?.video_id),
      link: ad.preview_shareable_link ?? null,
    }));
    p.catch(() => creativeCache.delete(adId));
    creativeCache.set(adId, p);
  }
  return creativeCache.get(adId);
}

/** Manda la tabla al Apps Script de la planilla, que la escribe en una pestaña nueva. */
async function exportToSheets(report, keys, viewName, extra = []) {
  const { header, rows, formats } = toTable(report, keys, extra);
  const stamp = new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false });
  const title = `${report.period.label}${report.daily ? ' · por día' : ''} · ${stamp}`;
  const res = await fetch(config.sheetsUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret: config.sheetsSecret, title, header, rows, formats,
      info: `Ads Analizer · ${report.period.label}${viewName ? ` · vista ${viewName}` : ''} · generado ${stamp}`,
    }),
    redirect: 'follow', // Apps Script responde con una redirección a la respuesta real
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch {
    throw new Error(
      res.status === 401 || res.status === 403 || /accounts\.google\.com|Sign in/i.test(text)
        ? 'Google pidió iniciar sesión: en la implementación del Apps Script, "Quién tiene acceso" tiene que ser "Cualquier usuario".'
        : `Respuesta inesperada de Google Sheets (HTTP ${res.status}). Revisá la URL de GOOGLE_SHEETS_URL.`
    );
  }
  if (!data.ok) throw new Error(`Google Sheets: ${data.error ?? 'error desconocido'}`);
  return { url: data.url, sheet: data.sheet, rows: rows.length };
}

const send = (res, status, body, type = 'application/json; charset=utf-8', extra = {}) => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      // El catálogo de métricas se inyecta en la página: el dashboard lo necesita antes de cargar nada.
      const html = (await readFile(INDEX, 'utf8')).replace('/*METRICS*/[]', JSON.stringify(METRICS).replace(/</g, '\\u003c'));
      return send(res, 200, html, 'text/html; charset=utf-8');
    }
    if (url.pathname === '/formula.js' || url.pathname === '/catalog.js') {
      return send(res, 200, await readFile(url.pathname === '/formula.js' ? FORMULA_JS : CATALOG_JS), 'text/javascript; charset=utf-8');
    }
    if (url.pathname === '/api/presets') {
      return send(res, 200, JSON.stringify({ presets: DATE_PRESETS, default: config.defaultDatePreset }));
    }
    if (url.pathname === '/api/export/sheets') {
      // Solo desde el propio dashboard: POST con un encabezado propio (otra página no puede mandarlo sin permiso CORS).
      if (req.method !== 'POST' || req.headers['x-ads-analizer'] !== '1') {
        return send(res, 405, JSON.stringify({ error: 'Método no permitido' }));
      }
      if (!config.sheetsUrl) {
        return send(res, 400, JSON.stringify({ error: 'Falta configurar GOOGLE_SHEETS_URL en .env (ver README, "Exportar a Google Sheets").' }));
      }
      const q = url.searchParams;
      let report = await getReport(q, false);
      if (q.get('ocultar') === '1') report = hideNames(report);
      if (q.get('activos') === '1') report = onlyActive(report);
      const ids = (q.get('cuentas') ?? '').split(',').filter(Boolean);
      if (ids.length) report = filterAccounts(report, new Set(ids));
      const cx = withCustom(report, q);
      return send(res, 200, JSON.stringify(await exportToSheets(cx.report, (q.get('cols') ?? '').split(',').filter(Boolean), q.get('vista'), cx.extra)));
    }
    if (url.pathname === '/api/report' || url.pathname === '/api/report.csv') {
      let report = await getReport(url.searchParams, url.searchParams.get('refresh') === '1');
      const q = url.searchParams;
      if (q.get('ocultar') === '1') report = hideNames(report);
      const index = accountIndex(report); // todas las cuentas, para el selector
      if (q.get('activos') === '1') report = onlyActive(report);
      const ids = (q.get('cuentas') ?? '').split(',').filter(Boolean);
      if (ids.length) report = filterAccounts(report, new Set(ids));
      report = { ...report, accountIndex: index };
      if (url.pathname.endsWith('.csv')) {
        const name = `reporte_${report.period.preset ?? `${report.period.since}_${report.period.until}`}.csv`;
        const cx = withCustom(report, q);
        return send(res, 200, toCSV(cx.report, (q.get('cols') ?? '').split(',').filter(Boolean), cx.extra), 'text/csv; charset=utf-8', {
          'Content-Disposition': `attachment; filename="${name}"`,
        });
      }
      return send(res, 200, JSON.stringify(report));
    }
    if (url.pathname === '/api/creative') {
      const id = url.searchParams.get('ad') ?? '';
      if (!/^\d+$/.test(id)) return send(res, 400, JSON.stringify({ error: 'ID de anuncio inválido' }));
      return send(res, 200, JSON.stringify(await getCreative(id)));
    }
    send(res, 404, JSON.stringify({ error: 'No encontrado' }));
  } catch (err) {
    send(res, 500, JSON.stringify({ error: err.message }));
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`El puerto ${config.port} ya está en uso por otro programa. Cambiá PORT en .env (por ejemplo PORT=3011).`);
    process.exit(1);
  }
  throw err;
});

// Solo escucha en la propia PC: el token nunca queda expuesto a la red.
server.listen(config.port, '127.0.0.1', () => {
  console.log(`Dashboard en http://localhost:${config.port}  (Ctrl+C para cerrar)`);
  if (!config.token) console.log('⚠ Falta META_ACCESS_TOKEN en .env — el dashboard va a mostrar el error.');
});
