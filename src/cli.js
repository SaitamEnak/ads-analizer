import { parseArgs } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DATE_PRESETS } from './config.js';
import { buildReport, filterAccounts, hideNames, onlyActive } from './report.js';
import { printTree, toCSV } from './format.js';

const HELP = `
Uso: pnpm reporte [opciones]

  -p, --periodo <preset>   ${Object.keys(DATE_PRESETS).join(', ')}
      --desde AAAA-MM-DD   Rango personalizado (usar junto con --hasta)
      --hasta AAAA-MM-DD
  -c, --cuenta <texto>     Solo esa cuenta: ID (act_123) o parte del nombre. Se puede repetir
      --ocultar-nombres    Reemplaza nombres de portfolios, cuentas y campañas por Portfolio 1, Cuenta 1...
      --solo-activas       Solo campañas y anuncios activos hoy (por defecto se muestra todo lo que gastó)
      --sin-archivos       No guarda CSV/JSON en ./reportes
      --json               Imprime el JSON en vez de la tabla
  -h, --ayuda

Ejemplos:
  pnpm reporte
  pnpm reporte --periodo yesterday
  pnpm reporte --cuenta "Cuenta 03" --cuenta act_1234567890
  pnpm reporte --desde 2026-12-01 --hasta 2026-12-06 --solo-activas
`;

const { values: opt } = parseArgs({
  options: {
    periodo: { type: 'string', short: 'p' },
    desde: { type: 'string' },
    hasta: { type: 'string' },
    cuenta: { type: 'string', short: 'c', multiple: true },
    'ocultar-nombres': { type: 'boolean' },
    'solo-activas': { type: 'boolean' },
    'solo-activos': { type: 'boolean' },
    'sin-archivos': { type: 'boolean' },
    json: { type: 'boolean' },
    ayuda: { type: 'boolean', short: 'h' },
  },
});

if (opt.ayuda) {
  console.log(HELP);
  process.exit(0);
}

try {
  const started = Date.now();
  let report = await buildReport({ preset: opt.periodo, since: opt.desde, until: opt.hasta });
  if (opt['solo-activas'] || opt['solo-activos']) report = onlyActive(report);
  if (opt.cuenta?.length) {
    const wanted = opt.cuenta.map((t) => t.trim().toLowerCase());
    const ids = new Set(
      report.portfolios
        .flatMap((p) => p.accounts)
        .filter((a) => wanted.some((w) => a.id === w || a.id === `act_${w}` || a.name.toLowerCase().includes(w)))
        .map((a) => a.id)
    );
    if (!ids.size) throw new Error(`Ninguna cuenta coincide con: ${opt.cuenta.join(', ')}`);
    report = filterAccounts(report, ids);
  }
  if (opt['ocultar-nombres']) report = hideNames(report);

  if (opt.json) console.log(JSON.stringify(report, null, 2));
  else printTree(report);

  if (!opt['sin-archivos']) {
    const dir = join(process.cwd(), 'reportes');
    await mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '');
    const tag = report.period.preset ?? `${report.period.since}_${report.period.until}`;
    const base = join(dir, `reporte_${stamp}_${tag}`);
    await writeFile(`${base}.csv`, toCSV(report), 'utf8');
    await writeFile(`${base}.json`, JSON.stringify(report, null, 2), 'utf8');
    if (!opt.json) console.log(`Guardado: ${base}.csv y .json  (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  }
  if (report.errors.length) process.exitCode = 2;
} catch (err) {
  console.error(`\nError: ${err.message}\n`);
  process.exit(1);
}
