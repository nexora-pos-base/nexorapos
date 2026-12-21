/* Revisa que el webhook de YCloud (la función whatsappyc) reciba lo que el salón escribe desde su celular.
   Sin esos eventos el asistente no se entera de que una persona contestó y sigue respondiendo encima.
   Uso en Cloud Shell (la API key de YCloud se lee del secreto, no se imprime):
     export YC_API_KEY="$(npx -y firebase-tools@latest functions:secrets:access YC_API_KEY --project nexora-pos-4bc3b)"
     node scripts/webhook-ycloud.mjs           → muestra cómo está y agrega los eventos que falten
     node scripts/webhook-ycloud.mjs revisar   → solo muestra cómo está                                          */
const KEY = String(process.env.YC_API_KEY || '').trim(), YC = 'https://api.ycloud.com/v2';
if (!KEY) { console.error('Falta YC_API_KEY'); process.exit(1); }
const NECESARIOS = ['whatsapp.inbound_message.received', 'whatsapp.smb.message.echoes'];
const api = async (ruta, metodo = 'GET', body) => { const r = await fetch(YC + ruta, { method: metodo, headers: { 'X-API-Key': KEY, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = { texto: t }; } return { ok: r.ok, status: r.status, j }; };
const solo = process.argv[2] === 'revisar';
const r = await api('/webhookEndpoints?limit=100');
if (!r.ok) { console.error('YCloud no dejó leer los webhooks:', r.status, JSON.stringify(r.j).slice(0, 300)); process.exit(1); }
const todos = r.j.items || r.j.data || (Array.isArray(r.j) ? r.j : []);
const mios = todos.filter(w => /whatsappyc/.test(String(w.url || '')));
if (!mios.length) { console.error('No encontré en YCloud un webhook que apunte a la función whatsappyc. Webhooks:', todos.map(w => w.url).join(', ') || 'ninguno'); process.exit(1); }
for (const w of mios) {
  const ev = w.enabledEvents || [], faltan = NECESARIOS.filter(e => !ev.includes(e));
  console.log(`Webhook ${w.id} (${w.status || '?'}): ${w.url}`);
  console.log('  Eventos:', ev.join(', ') || 'ninguno');
  if (w.status && w.status !== 'active') console.log('  ⚠ El webhook no está activo en YCloud (' + w.status + '): así no le llega nada al asistente.');
  if (!faltan.length) { console.log('  ✓ Recibe lo que escribe el salón desde el celular.'); continue; }
  console.log('  ✗ Le falta:', faltan.join(', '));
  if (solo) continue;
  const u = await api('/webhookEndpoints/' + encodeURIComponent(w.id), 'PATCH', { enabledEvents: [...new Set([...ev, ...faltan])], ...(w.eventProperties && w.eventProperties.length ? { eventProperties: w.eventProperties } : {}) });
  console.log(u.ok ? '  ✓ Listo: agregué ' + faltan.join(', ') + '. Desde ya, cuando alguien del salón conteste a mano, el asistente se calla en ese chat.' : '  ✗ YCloud no dejó cambiarlo: ' + u.status + ' ' + JSON.stringify(u.j).slice(0, 300));
}
