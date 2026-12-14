import { config, requireToken } from './config.js';

// Códigos de Meta que indican límite de uso o falla temporal: se reintenta con espera.
const RETRYABLE = new Set([1, 2, 4, 17, 32, 341, 613]);
const isRetryable = (code, status) =>
  RETRYABLE.has(code) || (code >= 80000 && code <= 80014) || status >= 500;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const backoff = (attempt) => 2000 * 2 ** attempt + Math.random() * 1000;

export class MetaApiError extends Error {
  constructor(err = {}, status) {
    const code = err.code ?? status;
    const sub = err.error_subcode ? `/${err.error_subcode}` : '';
    super(`[Meta ${code}${sub}] ${err.error_user_msg || err.message || 'Error desconocido'}`);
    this.code = err.code;
    this.subcode = err.error_subcode;
    this.status = status;
  }
}

function buildUrl(path, params) {
  const url = new URL(`${config.graphBase}/${config.apiVersion}/${path.replace(/^\//, '')}`);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    url.searchParams.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  url.searchParams.set('access_token', config.token);
  return url;
}

async function fetchJson(url, retries = 4) {
  for (let attempt = 0; ; attempt++) {
    let res, body;
    try {
      res = await fetch(url);
      body = await res.json();
    } catch (e) {
      if (attempt < retries) {
        await sleep(backoff(attempt));
        continue;
      }
      throw new Error(`No se pudo conectar con Meta: ${e.message}`);
    }
    if (!body?.error) return body;
    const err = new MetaApiError(body.error, res.status);
    if (attempt < retries && isRetryable(err.code, res.status)) {
      await sleep(backoff(attempt));
      continue;
    }
    throw err;
  }
}

/** GET a un nodo/edge de la Graph API. */
export function graphGet(path, params = {}) {
  requireToken();
  return fetchJson(buildUrl(path, params));
}

/** GET que recorre todas las páginas (paging.next) y devuelve el array completo. */
export async function graphGetAll(path, params = {}) {
  requireToken();
  const first = await fetchJson(buildUrl(path, params));
  const out = [...(first.data ?? [])];
  let next = first.paging?.next;
  while (next) {
    const page = await fetchJson(new URL(next));
    out.push(...(page.data ?? []));
    next = page.paging?.next;
  }
  return out;
}

/** Ejecuta fn sobre items con un máximo de `limit` en paralelo. */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}
