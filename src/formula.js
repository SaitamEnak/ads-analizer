// Fórmulas de métricas personalizadas. Lo usan el servidor (exportes) y el dashboard (se sirve en /formula.js).
// Solo acepta números, métricas conocidas, + - * / y paréntesis: nunca se ejecuta código.

import { METRIC_KEYS } from './catalog.js';

// Toda métrica numérica del catálogo se puede usar en una fórmula.
export const FORMULA_VARS = METRIC_KEYS;
const VARS = new Set(FORMULA_VARS);

function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if ('+-*/()'.includes(ch)) { out.push({ t: ch }); i++; continue; }
    const num = /^(\d+(?:[.,]\d+)?)/.exec(src.slice(i));
    if (num) { out.push({ t: 'n', v: Number(num[1].replace(',', '.')) }); i += num[1].length; continue; }
    const id = /^([a-z_][a-z0-9_]*)/i.exec(src.slice(i));
    if (id) {
      if (!VARS.has(id[1])) throw new Error(`No conozco la métrica "${id[1]}"`);
      out.push({ t: 'v', v: id[1] }); i += id[1].length; continue;
    }
    throw new Error(`Carácter no válido: "${ch}"`);
  }
  return out;
}

/** Compila una fórmula (con claves de métricas) a una función metrics -> número | null. Lanza un Error legible si no es válida. */
export function compileFormula(src) {
  if (typeof src !== 'string' || !src.trim()) throw new Error('La fórmula está vacía');
  if (src.length > 500) throw new Error('La fórmula es demasiado larga');
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p]?.t;
  // expr := term (('+'|'-') term)* ; term := unary (('*'|'/') unary)* ; unary := '-' unary | atom
  const expr = () => {
    let left = term();
    while (peek() === '+' || peek() === '-') {
      const op = toks[p++].t, a = left, b = term();
      left = op === '+' ? (m) => bin(a(m), b(m), (x, y) => x + y) : (m) => bin(a(m), b(m), (x, y) => x - y);
    }
    return left;
  };
  const term = () => {
    let left = unary();
    while (peek() === '*' || peek() === '/') {
      const op = toks[p++].t, a = left, b = unary();
      left = op === '*' ? (m) => bin(a(m), b(m), (x, y) => x * y) : (m) => bin(a(m), b(m), (x, y) => (y ? x / y : null));
    }
    return left;
  };
  const unary = () => {
    if (peek() === '-') { p++; const a = unary(); return (m) => bin(a(m), 0, (x) => -x); }
    return atom();
  };
  const atom = () => {
    const tk = toks[p++];
    if (!tk) throw new Error('La fórmula termina de golpe');
    if (tk.t === 'n') return () => tk.v;
    if (tk.t === 'v') return (m) => (Number.isFinite(m?.[tk.v]) ? m[tk.v] : null);
    if (tk.t === '(') {
      const e = expr();
      if (toks[p++]?.t !== ')') throw new Error('Falta cerrar un paréntesis');
      return e;
    }
    throw new Error(`Sobra "${tk.t}"`);
  };
  const fn = expr();
  if (p < toks.length) throw new Error(`Sobra "${toks[p].t === 'v' ? toks[p].v : toks[p].t}"`);
  return (m) => {
    const v = fn(m);
    return Number.isFinite(v) ? v : null;
  };
}
function bin(x, y, f) {
  return x == null || y == null ? null : f(x, y);
}

export const CUSTOM_TYPES = ['money', 'int', 'dec', 'pct'];

/**
 * Valida las métricas personalizadas que manda el dashboard: [{ key, label, expr, t }].
 * Devuelve las válidas con su función ya compilada.
 */
export function parseCustom(json) {
  let list;
  try { list = JSON.parse(json || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const c of list.slice(0, 30)) {
    if (!/^x_[a-z0-9]{1,20}$/.test(c?.key ?? '') || typeof c.label !== 'string' || !CUSTOM_TYPES.includes(c.t)) continue;
    try { out.push({ key: c.key, label: c.label.slice(0, 60), t: c.t, fn: compileFormula(c.expr) }); } catch { /* se ignora */ }
  }
  return out;
}

/** Agrega los valores de las métricas personalizadas a cada objeto `metrics` del reporte (incluye días y totales). */
export function applyCustom(node, defs) {
  if (!defs.length || !node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const x of node) applyCustom(x, defs); return; }
  if (node.metrics) for (const d of defs) node.metrics[d.key] = d.fn(node.metrics);
  for (const k of ['portfolios', 'accounts', 'campaigns', 'ads', 'totals', 'days']) if (node[k]) applyCustom(node[k], defs);
}
