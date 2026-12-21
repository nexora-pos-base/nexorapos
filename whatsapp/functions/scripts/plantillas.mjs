/* Plantillas de Meta para los mensajes automáticos (recordatorio, calificación, "te esperamos", ¿cómo sigue tu piel?, Pasaporte Imperial).
   Meta las revisa en 1 o 2 días. Uso en Cloud Shell (la API key de YCloud se lee del secreto, no se imprime):
     export YC_API_KEY="$(npx -y firebase-tools@latest functions:secrets:access YC_API_KEY --project nexora-pos-4bc3b)"
     node scripts/plantillas.mjs crear     → las manda a aprobación (las que ya existen las deja)
     node scripts/plantillas.mjs estado    → cómo van                                                    */
const KEY = String(process.env.YC_API_KEY || '').trim(), YC = 'https://api.ycloud.com/v2';
if (!KEY) { console.error('Falta YC_API_KEY'); process.exit(1); }
const api = async (ruta, body) => { const r = await fetch(YC + ruta, { method: body ? 'POST' : 'GET', headers: { 'X-API-Key': KEY, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = { texto: t }; } return { ok: r.ok, status: r.status, j }; };
export const PLANTILLAS = [
  { name: 'recordatorio_cita', category: 'UTILITY', components: [
    { type: 'BODY', text: 'Hola {{1}} ✨ Te recordamos tu cita en Imperial Studio {{2}} a las {{3}}: {{4}}.\n\nToca *Confirmo mi cita* para asegurar tu espacio o *Cambiar o cancelar* si necesitas otro horario.', example: { body_text: [['Paola', 'mañana, sábado 13 de diciembre', '3:00 p. m.', 'Manos con Katherine']] } },
    { type: 'FOOTER', text: 'Imperial Studio by KTC' },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Confirmo mi cita' }, { type: 'QUICK_REPLY', text: 'Cambiar o cancelar' }] }] },
  { name: 'calificacion_visita', category: 'UTILITY', components: [
    { type: 'BODY', text: 'Hola {{1}} 💖 Gracias por tu visita a Imperial Studio. ¿Cómo te pareció tu experiencia con {{2}}? Tu opinión nos ayuda a cuidar cada detalle.', example: { body_text: [['Paola', 'Manos con Katherine']] } },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Excelente' }, { type: 'QUICK_REPLY', text: 'Buena' }, { type: 'QUICK_REPLY', text: 'Por mejorar' }] }] },
  { name: 'te_esperamos', category: 'MARKETING', components: [
    { type: 'BODY', text: 'Hola {{1}} 💖 Te esperábamos {{2}} para tu cita de {{3}} y nos quedamos con ganas de consentirte. ¿Quieres que te busquemos otro espacio?', example: { body_text: [['Paola', 'ayer', 'Manos']] } },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Sí, reagendar' }, { type: 'QUICK_REPLY', text: 'Ahora no' }] }] },
  { name: 'seguimiento_piel', category: 'UTILITY', components: [
    { type: 'BODY', text: 'Hola {{1}} 🌿 Ya pasaron dos días de tu {{2}} en Imperial Studio. ¿Cómo sigue tu piel? Cuéntanos cómo te has sentido: si notas algo, nuestro equipo te responde por aquí.', example: { body_text: [['Paola', 'Limpieza Facial con Lilia']] } },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Muy bien' }, { type: 'QUICK_REPLY', text: 'Tengo una inquietud' }] }] },
  { name: 'pasaporte_imperial', category: 'UTILITY', components: [
    { type: 'HEADER', format: 'IMAGE', example: { header_url: ['https://nexora-pos-base.github.io/nexorapos/pos-imperial/marca/pasaporte-ejemplo.png'] } },
    { type: 'BODY', text: 'Hola {{1}} ✨ Tu visita quedó sellada en tu Pasaporte Imperial: ya llevas {{2}} sellos. Al completarlo recibes {{3}}. ¡Gracias por elegirnos!', example: { body_text: [['Valentina', '3 de 10', 'un ritual de cortesía']] } },
    { type: 'FOOTER', text: 'Imperial Studio by KTC' }] },
  /* difusión de diciembre (texto aprobado por Bedoya el 21 dic 2026): video + "Quiero agendar" / "No recibir promociones" */
  { name: 'promo_diciembre_10', category: 'MARKETING', components: [
    { type: 'HEADER', format: 'VIDEO', example: { header_url: ['https://nexora-pos-base.github.io/nexorapos/pos-imperial/marca/promo-diciembre.mp4'] } },
    { type: 'BODY', text: '¡Hola {{1}}! ✨ Este diciembre en *Imperial Studio by KTC* queremos consentirte: tienes *10 % de descuento en todos nuestros servicios* hasta el 31 de diciembre. Uñas, cabello, faciales, barbería y mucho más. ¿Te apartamos tu espacio? 🤍', example: { body_text: [['Paola']] } },
    { type: 'FOOTER', text: 'Imperial Studio by KTC' },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Quiero agendar' }, { type: 'QUICK_REPLY', text: 'No recibir promociones' }] }] },
];
const [cmd = 'estado', wabaArg] = process.argv.slice(2);
const nums = await api('/whatsapp/phoneNumbers?limit=20');
const lista = (nums.j.items || nums.j.data || []);
const waba = wabaArg || (lista[0] && lista[0].wabaId);
if (!waba) { console.error('No encontré la cuenta de WhatsApp (WABA) en YCloud:', nums.status, JSON.stringify(nums.j).slice(0, 200)); process.exit(1); }
console.log('Cuenta de WhatsApp:', waba, '·', lista.map(x => (x.verifiedName || '') + ' ' + String(x.phoneNumber || '').replace(/\d(?=\d{4})/g, '•')).join(', '));
const actuales = async () => { const r = await api(`/whatsapp/templates?filter.wabaId=${encodeURIComponent(waba)}&limit=100`); return (r.j.items || []).filter(t => PLANTILLAS.some(p => p.name === t.name)); };
if (cmd === 'crear') {
  const ya = await actuales();
  for (const p of PLANTILLAS) {
    if (ya.some(t => t.name === p.name && t.language === 'es')) { console.log('· ' + p.name + ': ya existe'); continue; }
    const r = await api('/whatsapp/templates', { wabaId: waba, name: p.name, language: 'es', category: p.category, components: p.components });
    console.log((r.ok ? '✓ ' : '✗ ') + p.name + ': ' + (r.ok ? (r.j.status || 'enviada') : JSON.stringify(r.j).slice(0, 300)));
  }
}
for (const t of await actuales()) console.log(`  ${t.name} (${t.language}) · ${t.category} · ${t.status}${t.reason ? ' · ' + t.reason : ''}`);
