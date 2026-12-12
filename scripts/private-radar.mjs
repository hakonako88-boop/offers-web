import fs from 'node:fs';
import path from 'node:path';

const stores = ['Amazon','AliExpress','Miravia','MediaMarkt','PcComponentes','El Corte Inglés','Xiaomi'];
const day = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid'});
const clock = new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const stamp = t => Number.isFinite(t) ? clock.format(t) : 'sin datos';
const dateOf = o => Number(o.date) > 0 ? Number(o.date)*1000 : Date.parse(o.publishedAt);

export function privateRadar(chat, sender, authorized) {
  return Boolean(authorized && chat?.type === 'private' && sender && String(chat.id) === String(sender));
}

export function formatRadar({offers, items, states = {}, now = new Date()} = {}) {
  const today = t => Number.isFinite(t) && t <= now && day.format(t) === day.format(now);
  const rows = Array.isArray(offers) ? offers : null;
  const published = rows?.filter(o => today(dateOf(o)));
  const latest = rows?.reduce((t,o) => dateOf(o) <= now ? Math.max(t,dateOf(o)) : t,-Infinity);
  const lines = ['📡 RADAR · ' + stamp(+now) + ' (Madrid)', '',
    '📢 Hoy en la web: ' + (published?.length ?? 'sin datos'),
    'Última publicación registrada: ' + stamp(latest)];
  if (published) {
    for (const store of stores) lines.push(store + ': ' + published.filter(o => o.store === store).length);
    const other = published.filter(o => !stores.includes(o.store)).length;
    if (other) lines.push('Otras: ' + other);
  }
  lines.push('', '🔎 Último turno por tienda', 'Seleccionadas → publicadas');
  for (const store of stores) {
    const state = states[store];
    const r = state?.lastResult;
    const time = stamp(Date.parse(state?.lastRunAt || state?.lastCheckedAt));
    const counts = Number.isInteger(r?.qualified) && Number.isInteger(r?.published)
      ? r.qualified + ' → ' + r.published : 'sin datos';
    lines.push(store + ': ' + counts + (time === 'sin datos' ? '' : ' · ' + time));
    if (Number.isInteger(r?.recovered) && r.recovered > 0) lines.push('↩️ Recuperadas sin reenviar: ' + r.recovered);
    if (state?.lastError || state?.rateLimited) lines.push(state.rateLimited || /rate limit|429|TooManyRequests/i.test(state.lastError)
      ? '⚠️ Se alcanzó el límite de consultas.' : '⚠️ Consulta con incidencias.');
  }
  lines.push('', '📥 Cola de Telegram · actualizadas hoy');
  if (!Array.isArray(items)) return [...lines,'Sin datos de la cola.'].join('\n');
  const recent = items.filter(i => today(Date.parse(i.updatedAt || i.createdAt)));
  let affiliate = 0, saving = 0, other = 0;
  for (const i of recent.filter(i => i.status === 'rejected')) {
    const reason = String(i.reason || '');
    if (/precio|imagen|foto|producto|editorial|\bo\b/iu.test(reason)) other++;
    else if (/afiliad|afiliación|affiliate|tracking/iu.test(reason)) affiliate++;
    else if (/descuento insuficiente|ahorro insuficiente|sin ahorro suficiente/iu.test(reason)) saving++;
    else other++;
  }
  return [...lines,'Duplicadas: ' + recent.filter(i => i.status === 'duplicate').length,
    'Rechazadas: ' + (affiliate + saving + other), '• Afiliación: ' + affiliate,
    '• Ahorro insuficiente: ' + saving, '• Otros o sin confirmar: ' + other,
    'Pendientes de revisión: ' + recent.filter(i => i.status === 'needs_review').length,
    '', 'La cola no incluye todos los descartes internos de las tiendas.'].join('\n');
}

export function readRadar(root) {
  function read(name) {
    try { return JSON.parse(fs.readFileSync(path.join(root,'data',name+'.json'),'utf8')); }
    catch { return null; }
  }
  const awin = read('awin-retailers-discovery-state');
  const states = {
    Amazon: read('amazon-discovery-state'),
    AliExpress: read('aliexpress-discovery-state'),
    Miravia: read('miravia-discovery-state'),
    MediaMarkt: read('tradedoubler-mediamarkt-discovery-state'),
  };
  for (const name of stores.slice(4)) states[name] = awin?.radarByStore?.[name];
  return formatRadar({offers:read('offers'),items:read('telegram-source-queue')?.items,states});
}
