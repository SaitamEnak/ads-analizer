// Chequea que el token funcione y muestra a qué cuentas tiene acceso.
import { config } from './config.js';
import { graphGet, graphGetAll } from './meta-client.js';

const STATUS = { 1: 'activa', 2: 'deshabilitada', 3: 'pago pendiente', 7: 'en revisión', 8: 'pendiente de cierre', 9: 'período de gracia', 100: 'pendiente de cierre', 101: 'cerrada' };

try {
  const me = await graphGet('me', { fields: 'id,name' });
  console.log(`\n✔ Token válido — ${me.name} (${me.id}) · Graph API ${config.apiVersion}`);

  try {
    const { data: dbg } = await graphGet('debug_token', { input_token: config.token });
    const exp = dbg?.expires_at ? new Date(dbg.expires_at * 1000) : null;
    if (!exp || dbg.expires_at === 0) {
      console.log('  Vencimiento: nunca');
    } else {
      const hours = (exp - Date.now()) / 3_600_000;
      const days = Math.floor(hours / 24);
      const when = exp.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false });
      const msg = `  Vencimiento: ${when} (${days >= 1 ? `en ${days} días` : `en ${Math.max(0, hours).toFixed(1)} horas`})`;
      console.log(days < 2 ? `${msg}  ⚠ Es un token corto: extendelo a 60 días (ver README).` : msg);
    }
  } catch {
    /* debug_token no disponible para este token */
  }

  try {
    const perms = await graphGetAll('me/permissions');
    const granted = perms.filter((p) => p.status === 'granted').map((p) => p.permission);
    console.log(`  Permisos: ${granted.join(', ') || '(ninguno)'}`);
    if (!granted.includes('ads_read') && !granted.includes('ads_management')) {
      console.log('  ⚠ Falta ads_read: no vas a poder leer métricas.');
    }
  } catch {
    /* algunos tokens no exponen /me/permissions */
  }

  const accounts = await graphGetAll('me/adaccounts', {
    fields: 'id,name,account_status,currency,business{id,name}',
    limit: 200,
  });
  console.log(`\n  ${accounts.length} cuenta(s) publicitaria(s):`);
  for (const a of accounts) {
    console.log(
      `   - ${a.name} (${a.id}) · ${a.currency} · ${STATUS[a.account_status] ?? a.account_status} · portfolio: ${a.business?.name ?? '—'}`
    );
  }
  console.log('');
} catch (err) {
  console.error(`\n✘ ${err.message}\n`);
  process.exit(1);
}
