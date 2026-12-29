/* =====================================================================
   NEXORA POS · Funciones de Firebase que conectan WhatsApp con la agenda
   - whatsapp:   avisos directos de Meta (WhatsApp Cloud API), número de prueba.
   - whatsappyc: avisos de YCloud, para el número real del salón conectado en
     "coexistencia" (sigue funcionando la app WhatsApp Business del celular).
   - El asistente (bot.js) decide qué responder y agenda en Firestore,
     en la misma agenda que ve el salón en la app.
   ===================================================================== */
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import crypto from 'node:crypto';
import { atender, hm2min, tramos, ahoraBog, fielEspera } from './bot.js';
import { paisTel } from './paises.js';
import { correrAutomaticos, enviarPasaporteAhora } from './automaticos.js';
import { iaPedir } from './ia.js';
import { avisarCitaPush } from './avisos.js';
import { textoSalida, grabacionSalida, BOTONES_GRAB } from './salida.js';

initializeApp();
const db = getFirestore();

const WA_TOKEN = defineSecret('WA_TOKEN');             // token de acceso permanente de Meta
const WA_APP_SECRET = defineSecret('WA_APP_SECRET');   // "clave secreta de la app" de Meta (para comprobar que el aviso viene de Meta)
const WA_VERIFY = defineString('WA_VERIFY', { default: 'nexora-citas' });   // palabra para conectar el webhook en Meta
const WA_NEGOCIO = defineString('WA_NEGOCIO', { default: 'imperial' });    // nombre del link del negocio (el ?n= del link)
const GRAPH = 'https://graph.facebook.com/v23.0';
/* El canal de YCloud (número real del negocio) se enciende con YC_ACTIVO=1 en functions/.env, cuando ya existan
   los secretos YC_API_KEY y YC_WEBHOOK_SECRET. Apagado, sus secretos ni se declaran y el deploy no los pide. */
const YC_ON = process.env.YC_ACTIVO === '1';
const YC_API_KEY = YC_ON ? defineSecret('YC_API_KEY') : null;               // API key de YCloud
const YC_WEBHOOK_SECRET = YC_ON ? defineSecret('YC_WEBHOOK_SECRET') : null; // secreto del webhook de YCloud
const YC = 'https://api.ycloud.com/v2';
const digitos = s => String(s || '').replace(/\D/g, '');

/* ---------- datos del negocio en Firestore ---------- */
const ID_OK = id => /^[A-Za-z0-9_-]{1,80}$/.test(String(id || ''));
/* ---------- la IA (Gemini): entiende lo que escribe la clienta (ia.js) ----------
   Con IA_GEMINI=1 en .env usa la clave de Google AI Studio guardada en el secreto GEMINI_API_KEY (la paga quien sacó la clave).
   Nunca escribe la respuesta a la clienta: eso lo hace el asistente con los datos reales. */
const IA_ON = process.env.IA_GEMINI === '1';
const GEMINI_API_KEY = IA_ON ? defineSecret('GEMINI_API_KEY') : null;
const IA_SECRETOS = IA_ON ? [GEMINI_API_KEY] : [];
let iaApagadaHasta = 0;
async function iaInterpretar(texto, ctx) {
  if (!IA_ON || Date.now() < iaApagadaHasta) return null;
  const r = await iaPedir({ texto, ctx, clave: GEMINI_API_KEY.value().trim(), modelo: process.env.IA_MODELO });
  if (r.error) { logger.warn('IA ' + r.error); if (r.pausar) iaApagadaHasta = Date.now() + 10 * 60000; return null; }
  logger.info('IA', { texto: String(texto).slice(0, 80), intencion: r.out.intencion, servicios: (r.out.servicios || []).length, grupo: r.out.grupo || '' });
  return r.out;
}

function storeFirestore(nid) {
  const ref = c => db.collection('negocios').doc(nid).collection(c);
  const lista = q => q.docs.map(d => ({ id: d.id, ...d.data() }));
  const memo = {};
  const ocupa = c => c.origen !== 'llegada' && !['cancelada', 'noasistio'].includes(c.estado);
  return {
    cfg: async () => memo.cfg || (memo.cfg = (await ref('config').doc('general').get()).data() || {}),
    catalogo: async () => {
      if (!memo.cat) {
        const [c, p] = await Promise.all([ref('categorias').get(), ref('productos').where('tipo', '==', 'servicio').get()]);
        memo.cat = {
          categorias: lista(c).sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99)),
          servicios: lista(p).filter(x => x.activo !== false).sort((a, b) => (a.orden ?? 999) - (b.orden ?? 999)),
        };
      }
      return memo.cat;
    },
    estilistas: async () => memo.est || (memo.est = lista(await ref('usuarios').get()).filter(u => u.activo && (u.atiende ?? u.rol === 'mesero') && !u.waNo && !u.noAgenda)   /* waNo: atiende en el salón pero no se ofrece por WhatsApp */.sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99))),
    citasEntre: async (a, b) => lista(await ref('citas').where('fecha', '>=', a).where('fecha', '<=', b).get()),
    clientePorTel: async t => {
      const q = await ref('clientes').where('telDigitos', '==', t).limit(1).get();
      if (!q.empty) return { id: q.docs[0].id, ...q.docs[0].data() };
      const todos = await ref('clientes').select('nombre', 'telefono').get();
      const d = todos.docs.find(x => String(x.get('telefono') || '').replace(/\D/g, '').slice(-10) === t);
      if (!d) return null;
      d.ref.update({ telDigitos: t }).catch(() => {});
      const full = await d.ref.get();
      return { id: d.id, ...full.data() };
    },
    crearCliente: async c => (await ref('clientes').add({ ...c, notas: '', visitas: 0, gastado: 0, creado: Date.now(), creadoPor: 'WhatsApp' })).id,
    /* agenda solo si la hora sigue libre (dos clientes no pueden quedar en el mismo espacio) */
    reservar: async cita => db.runTransaction(async tx => {
      const q = await tx.get(ref('citas').where('fecha', '==', cita.fecha));
      const mios = tramos(hm2min(cita.hora), cita.duracion, cita.huecos);   /* con el tiempo de espera de los tintes */
      const choca = q.docs.some(d => { const c = d.data(); if (!(c.estilistaId && c.estilistaId === cita.estilistaId && ocupa(c))) return false; const suyos = tramos(hm2min(c.hora), Number(c.duracion) || 30, c.huecos); return mios.some(([a, b]) => suyos.some(([x, y]) => a < y && x < b)); });
      if (choca) return { ok: false };
      const nueva = ref('citas').doc();
      tx.set(nueva, cita);
      return { ok: true, id: nueva.id };
    }),
    citasDeCliente: async id => lista(await ref('citas').where('clienteId', '==', id).get()),
    actualizarCita: async (id, x) => { await ref('citas').doc(id).update(x); },
    actualizarCliente: async (id, x) => { await ref('clientes').doc(id).update(x); },
    sesion: async t => (await ref('waSesiones').doc(t).get()).data() || null,
    guardarSesion: async (t, s) => { await ref('waSesiones').doc(t).set(s); },
    ia: async (texto, ctx) => { const r = await iaInterpretar(texto, ctx); memo.ia = r ? { intencion: r.intencion || '', servicios: (r.servicios || []).length, grupo: r.grupo || '', seguro: r.seguro !== false } : { intencion: 'sin IA' }; return r; },
    ultimaIA: () => memo.ia || null,
    avisarHumano: async a => { await ref('waAvisos').add({ ...a, atendido: false }); },
    urlQR: v => `https://us-central1-${process.env.GCLOUD_PROJECT || 'nexora-pos-4bc3b'}.cloudfunctions.net/whatsappyc?qr=${nid}&v=${v}`,
    /* Pasaporte Imperial: la app guarda la imagen al cobrar; WhatsApp la baja de este link */
    urlPasaporte: vid => `https://us-central1-${process.env.GCLOUD_PROJECT || 'nexora-pos-4bc3b'}.cloudfunctions.net/whatsappyc?pas=${nid}&v=${vid}`,
    pasaporte: async vid => { if (!ID_OK(vid)) return null; const d = await ref('pasaportes').doc(vid).get(); if (!d.exists) return null; const { img, ...x } = d.data(); return { id: d.id, ...x }; },
    pasaportesDesde: async ms => lista(await ref('pasaportes').where('t', '>=', ms).select('ventaId', 'clienteId', 'sellos', 'meta', 'beneficio', 't').get()),
    registrarLead: async (tel, x) => { await ref('waLeads').doc(String(tel)).set(x, { merge: true }); },
    /* ---- mensajes automáticos (recordatorios, calificación, seguimiento) ---- */
    citaPorId: async id => { if (!ID_OK(id)) return null; const d = await ref('citas').doc(id).get(); return d.exists ? { id: d.id, ...d.data() } : null; },
    marcarAuto: async (id, x) => { if (ID_OK(id)) await ref('waAuto').doc(id).update(x).catch(() => {}); },
    calificar: async (vid, x) => {
      if (!ID_OK(vid)) return;
      const a = await ref('waAuto').doc('cal_' + vid).get(), d = a.exists ? a.data() : null;
      if (!d || (x.tel10 && String(d.tel || '').slice(-10) !== x.tel10)) return;   /* solo quien recibió la encuesta */
      await ref('calificaciones').doc(vid).set({ ventaId: vid, estrellas: x.estrellas, en: x.en, dia: ahoraBog(x.en).fecha, clienteId: d.clienteId || null, clienteNombre: d.clienteNombre || d.nombre || '', expertas: d.expertas || [], servicios: d.servicios || '', ventaEn: d.ventaEn || null }, { merge: true });
      await a.ref.update({ respuesta: 'calificó ' + x.estrellas, estrellas: x.estrellas, respuestaEn: x.en });
    },
    comentar: async (vid, x) => { if (!ID_OK(vid)) return; const c = await ref('calificaciones').doc(vid).get(); if (!c.exists) return; await c.ref.update(x); await ref('waAuto').doc('cal_' + vid).update(x).catch(() => {}); },
    autoTelsDia: async dia => new Set((await ref('waAuto').where('dia', '==', dia).get()).docs.map(d => d.data()).filter(x => x.tipo && x.tipo !== 'marca' && x.estado !== 'falló').map(x => String(x.tel || '').slice(-10)).filter(Boolean)),
    autoIds: async desdeDia => new Set((await ref('waAuto').where('dia', '>=', desdeDia).select().get()).docs.map(d => d.id)),
    autoApartar: async (id, doc) => { try { await ref('waAuto').doc(id).create(doc); return true; } catch (e) { if (e.code === 6 || /already exists/i.test(String(e.message))) return false; throw e; } },
    autoActualizar: async (id, x) => { await ref('waAuto').doc(id).update(x); },
    ventasDesde: async ms => lista(await ref('ventas').where('cerradaEn', '>=', ms).get()),
    clientesPorIds: async ids => { const m = {}; for (let i = 0; i < ids.length; i += 100) { const ds = await db.getAll(...ids.slice(i, i + 100).map(x => ref('clientes').doc(x))); ds.forEach(d => { if (d.exists) m[d.id] = { id: d.id, ...d.data() }; }); } return m; },
    leadsAbiertos: async () => lista(await ref('waLeads').where('actualizadoEn', '>=', Date.now() - 23 * 3600000).get()),
    sesiones: async tels => { const m = {}; if (!tels.length) return m; const ds = await db.getAll(...tels.map(t => ref('waSesiones').doc('57' + t))); ds.forEach((d, i) => { if (d.exists) m[tels[i]] = d.data(); }); return m; },
    marcarLead: async (tel, x) => { await ref('waLeads').doc(String(tel)).set(x, { merge: true }); },
  };
}

/* ---------- a qué negocio pertenece cada número de WhatsApp ---------- */
const NEGOCIOS = new Map();
async function negocioDe(phoneId) {
  if (NEGOCIOS.has(phoneId)) return NEGOCIOS.get(phoneId);
  let alias = WA_NEGOCIO.value(), nid = null;
  const map = await db.collection('waNumeros').doc(String(phoneId)).get();
  if (map.exists) { nid = map.get('nid') || null; alias = map.get('alias') || alias; }
  if (!nid) { const a = await db.collection('alias').doc(String(alias).toLowerCase()).get(); nid = a.exists ? a.get('nid') : null; }
  if (nid) { NEGOCIOS.set(phoneId, nid); if (!map.exists) db.collection('waNumeros').doc(String(phoneId)).set({ alias, nid, creado: Date.now() }).catch(() => {}); }
  return nid;
}

/* ---------- enviar por WhatsApp Cloud API ---------- */
export function aMeta(to, m) {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to };
  if (m.tipo === 'botones') return { ...base, type: 'interactive', interactive: { type: 'button', body: { text: m.texto.slice(0, 1024) }, ...(m.pie ? { footer: { text: m.pie.slice(0, 60) } } : {}), action: { buttons: m.botones.map(b => ({ type: 'reply', reply: { id: b.id, title: b.titulo } })) } } };
  if (m.tipo === 'lista') return { ...base, type: 'interactive', interactive: { type: 'list', body: { text: m.texto.slice(0, 4096) }, ...(m.pie ? { footer: { text: m.pie.slice(0, 60) } } : {}), action: { button: m.boton, sections: m.secciones.map(s => ({ title: s.titulo, rows: s.filas.map(f => ({ id: f.id, title: f.titulo, ...(f.desc ? { description: f.desc } : {}) })) })) } } };
  if (m.tipo === 'plantilla') return { ...base, type: 'template', template: { name: m.nombre, language: { code: m.idioma || 'es' }, components: [
    ...(m.imagen ? [{ type: 'header', parameters: [{ type: 'image', image: { link: m.imagen } }] }] : []),
    ...((m.params || []).length ? [{ type: 'body', parameters: m.params.map(t => ({ type: 'text', text: String(t).replace(/\s+/g, ' ').trim().slice(0, 900) || '-' })) }] : []),
    ...(m.botones || []).map((p, i) => ({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload: p }] }))] } };
  if (m.tipo === 'imagen') return { ...base, type: 'image', image: { link: m.url, ...(m.texto ? { caption: m.texto.slice(0, 1024) } : {}) } };
  return { ...base, type: 'text', text: { body: m.texto.slice(0, 4096), preview_url: false } };
}
async function llamarMeta(phoneId, body) {
  const r = await fetch(`${GRAPH}/${phoneId}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${WA_TOKEN.value()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) logger.error('Meta respondió ' + r.status, await r.text().catch(() => ''), body.type || body.status);
  return r.ok;
}

/* ---------- atender un mensaje y mandar las respuestas por el canal que llegó ---------- */
async function atenderCon(clave, entrada, enviar) {
  const nid = await negocioDe(clave);
  if (!nid) { logger.error('No sé a qué negocio pertenece el número ' + clave + '. Revisa WA_NEGOCIO o la colección waNumeros.'); return; }
  const store = storeFirestore(nid);
  const respuestas = await atender({ store, entrada });
  for (const m of respuestas) await enviar(m);
  guardarChat(nid, entrada, respuestas, store.ultimaIA()).catch(e => logger.warn('Chat no guardado', String(e && e.message || e)));
  return respuestas;
}
/* ---------- la conversación queda guardada (waChats/<celular>_<día>) para revisar qué escribió la clienta,
   qué entendió el asistente y qué le contestó ---------- */
const textoDe = m => !m ? '' : [m.texto || '', ...(m.botones || []).map(b => '[' + (b.titulo || b[1] || '') + ']'), ...((m.secciones || []).flatMap(s => (s.filas || []).map(f => '• ' + (f.titulo || '') + (f.desc ? ' (' + f.desc + ')' : ''))))].filter(Boolean).join('\n').slice(0, 1500);
async function guardarChat(nid, entrada, respuestas, ia) {
  const tel = digitos(entrada.tel).slice(-10); if (tel.length < 10) return;
  const t = Date.now(), dia = ahoraBog(t).fecha;
  const turno = { t, ...(entrada.eco ? { salon: String(entrada.texto || '').slice(0, 1000) } : { cliente: String(entrada.texto || (entrada.opcionTxt ? '👆 ' + entrada.opcionTxt : '')).slice(0, 1000), ...(entrada.opcion ? { opcion: String(entrada.opcion).slice(0, 120) } : {}), ...(entrada.tipo && !['text', 'interactive', 'button'].includes(entrada.tipo) ? { tipo: entrada.tipo } : {}) }), ...(ia ? { ia } : {}), respuesta: (respuestas || []).map(textoDe).filter(Boolean) };
  await db.collection('negocios').doc(nid).collection('waChats').doc(tel + '_' + dia).set({ tel, dia, ult: t, ...(entrada.perfil ? { perfil: String(entrada.perfil).slice(0, 80) } : {}), turnos: FieldValue.arrayUnion(turno) }, { merge: true });
}

/* ---------- procesar un aviso de Meta ---------- */
async function manejar(phoneId, entrada, msgId) {
  /* el "visto" solo cuando el asistente contesta: si se queda callado (lo atiende una persona) el mensaje sigue sin leer en el celular del salón */
  const r = await atenderCon(phoneId, entrada, m => llamarMeta(phoneId, aMeta(entrada.tel, m)));
  if (msgId && r && r.length) llamarMeta(phoneId, { messaging_product: 'whatsapp', status: 'read', message_id: msgId }).catch(() => {});
}

async function procesar(body) {
  for (const entry of body.entry || []) for (const ch of entry.changes || []) {
    const v = ch.value || {}, phoneId = v.metadata && v.metadata.phone_number_id;
    if (!phoneId) continue;
    if (ch.field === 'smb_message_echoes') {            /* el salón escribió desde su app de WhatsApp Business */
      for (const m of v.message_echoes || []) await manejar(phoneId, { tel: m.to, id: m.id, eco: true, tipo: m.type || '', texto: (m.text && m.text.body) || '', ...(m.timestamp ? { ecoTs: Number(m.timestamp) * 1000 } : {}) });
      continue;
    }
    if (ch.field !== 'messages') continue;
    const perfiles = Object.fromEntries((v.contacts || []).map(c => [c.wa_id, (c.profile && c.profile.name) || '']));
    for (const m of v.messages || []) {
      const e = { tel: m.from, id: m.id, perfil: perfiles[m.from] || '', tipo: m.type || '' };
      if (m.referral) e.referral = m.referral;
      if (m.type === 'text') e.texto = (m.text && m.text.body) || '';
      else if (m.type === 'interactive') { const r = m.interactive && (m.interactive.button_reply || m.interactive.list_reply); e.opcion = r ? r.id : ''; if (r && r.title) e.opcionTxt = r.title; }
      else if (m.type === 'button') { e.texto = (m.button && m.button.text) || ''; if (m.button && PAYLOAD_OK(m.button.payload)) e.opcion = m.button.payload; }
      else e.texto = '';
      try { await manejar(phoneId, e, m.id); } catch (err) { logger.error('Error atendiendo ' + m.from, err); }
    }
  }
}

export const whatsapp = onRequest({ region: 'us-central1', secrets: [WA_TOKEN, WA_APP_SECRET, ...IA_SECRETOS], memory: '256MiB', timeoutSeconds: 60, maxInstances: 10, invoker: 'public' }, async (req, res) => {
  if (req.method === 'GET') {
    if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === WA_VERIFY.value()) return res.status(200).send(String(req.query['hub.challenge'] || ''));
    return res.status(403).send('Palabra de verificación incorrecta');
  }
  if (req.method !== 'POST') return res.sendStatus(405);
  const firma = String(req.get('x-hub-signature-256') || '');
  const esperada = 'sha256=' + crypto.createHmac('sha256', WA_APP_SECRET.value()).update(req.rawBody || '').digest('hex');
  if (firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) { logger.warn('Aviso con firma inválida: se ignora'); return res.sendStatus(401); }
  try { await procesar(req.body || {}); } catch (e) { logger.error(e); }
  res.sendStatus(200);
});

/* =====================================================================
   YCloud (número real del salón en coexistencia)
   ===================================================================== */
async function llamarYC(ruta, body) {
  const r = await fetch(YC + ruta, { method: 'POST', headers: { 'X-API-Key': YC_API_KEY.value().trim(), 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!r.ok) logger.error('YCloud respondió ' + r.status + ' en ' + ruta, await r.text().catch(() => ''));
  return r.ok;
}
/* el mismo mensaje de Meta, con el número del salón como remitente */
export function aYCloud(desde, para, m) { const { messaging_product, recipient_type, ...x } = aMeta(digitos(para), m); return { ...x, from: '+' + digitos(desde), to: '+' + digitos(para) }; }
/* YCloud-Signature: t=<segundos>,s=<hex de HMAC-SHA256("t.cuerpo")> */
export function firmaYCloudOk(raw, cabecera, secreto, ahora = Date.now()) {
  if (!raw || !cabecera || !secreto) return false;
  const partes = String(cabecera).split(',').map(x => x.trim().split('='));
  const t = (partes.find(([k]) => k === 't') || [])[1], firmas = partes.filter(([k]) => k === 's').map(([, v]) => v);
  if (!t || !/^\d+$/.test(t) || Math.abs(Math.floor(ahora / 1000) - Number(t)) > 600) return false;
  const esperada = crypto.createHmac('sha256', secreto).update(t + '.').update(raw).digest();
  return firmas.some(f => /^[a-f0-9]{64}$/i.test(f || '') && crypto.timingSafeEqual(esperada, Buffer.from(f, 'hex')));
}
const PAYLOAD_OK = p => /^(rec|cal|sg|piel):[A-Za-z0-9_:-]{1,200}$/.test(String(p || ''));
export function entradaYCloud(m) {
  const e = { tel: digitos(m.from), id: m.wamid || m.id, perfil: (m.customerProfile && m.customerProfile.name) || '', tipo: m.type || '' };
  if (m.referral) e.referral = m.referral;   /* llegó desde un anuncio o una publicación de Facebook o Instagram */
  if (m.type === 'text') e.texto = (m.text && m.text.body) || '';
  else if (m.type === 'interactive') { const r = m.interactive && (m.interactive.button_reply || m.interactive.list_reply); e.opcion = r ? r.id : ''; if (r && r.title) e.opcionTxt = r.title; }
  else if (m.type === 'button') { e.texto = (m.button && m.button.text) || ''; if (m.button && PAYLOAD_OK(m.button.payload)) e.opcion = m.button.payload; }
  else e.texto = '';
  return e;
}
/* YCloud avisa de lo que el salón manda desde su celular con cualquiera de estos dos eventos (hay que tenerlos marcados en el webhook) */
export const EVENTOS_ECO = new Set(['whatsapp.smb.message.echoes', 'whatsapp.smb.message.created']);
const CANAL_YC = new Set();
function marcarCanalYC(num, wabaId) { if (!num || CANAL_YC.has(num)) return; CANAL_YC.add(num); db.collection('waNumeros').doc(num).set({ canal: 'yc', ...(wabaId ? { wabaId } : {}) }, { merge: true }).catch(() => {}); }
export async function procesarYCloud(ev) {
  if (ev.type === 'whatsapp.inbound_message.received') {
    const m = ev.whatsappInboundMessage || {}, negocio = digitos(m.to), e = entradaYCloud(m);
    if (!negocio || !e.tel) return;
    const r = await atenderCon(negocio, e, x => llamarYC('/whatsapp/messages/sendDirectly', aYCloud(negocio, e.tel, x)));
    marcarCanalYC(negocio, m.wabaId);
    if (m.id && r && r.length) llamarYC(`/whatsapp/inboundMessages/${encodeURIComponent(m.id)}/markAsRead`).catch(() => {});   /* "visto" solo si el asistente contestó */
  } else if (EVENTOS_ECO.has(ev.type)) {      /* el salón escribió desde su celular (app WhatsApp Business en coexistencia) */
    const m = ev.whatsappMessage || ev.whatsappSmbMessage || ev.message || {};
    const negocio = digitos(m.from), cliente = digitos(m.to);
    if (!negocio || !cliente) { logger.warn('Mensaje del salón sin número de la clienta: no se puede pausar ese chat', { evento: ev.type, tipo: m.type || '' }); return; }
    logger.info('Eco del salón', { evento: ev.type, tel: cliente.slice(-4), tipo: m.type || '', largo: String((m.text && m.text.body) || '').length });
    await atenderCon(negocio, { tel: cliente, id: m.wamid || m.id, eco: true, tipo: m.type || '', texto: (m.text && m.text.body) || '' }, async () => {});
  }
}

export const whatsappyc = onRequest({ region: 'us-central1', secrets: [...(YC_ON ? [YC_API_KEY, YC_WEBHOOK_SECRET] : []), ...IA_SECRETOS], memory: '256MiB', timeoutSeconds: 60, maxInstances: 10, invoker: 'public' }, async (req, res) => {
  if (!YC_ON) return res.status(200).send('NEXORA Citas · YCloud (sin activar)');   /* responde 200 para que YCloud pueda registrar el webhook antes de activarlo */
  if (req.method === 'GET') {
    /* la foto del QR de pago que el asistente le manda a la clienta (WhatsApp la baja de este link) */
    const nid = String(req.query.qr || '');
    if (/^[A-Za-z0-9]{10,40}$/.test(nid)) {
      try {
        const d = (await getFirestore().collection('negocios').doc(nid).collection('config').doc('pagoQR').get()).data() || {};
        const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(String(d.img || ''));
        if (!m) return res.sendStatus(404);
        res.set('Content-Type', m[1]); res.set('Cache-Control', 'public, max-age=3600'); return res.status(200).send(Buffer.from(m[2], 'base64'));
      } catch (e) { logger.error(e); return res.sendStatus(500); }
    }
    /* la imagen del Pasaporte Imperial de una visita (la plantilla la manda como encabezado) */
    const pn = String(req.query.pas || ''), pv = String(req.query.v || '');
    if (/^[A-Za-z0-9]{10,40}$/.test(pn) && /^[A-Za-z0-9]{10,40}$/.test(pv)) {
      try {
        const d = (await getFirestore().collection('negocios').doc(pn).collection('pasaportes').doc(pv).get()).data() || {};
        const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(String(d.img || ''));
        if (!m) return res.sendStatus(404);
        res.set('Content-Type', m[1]); res.set('Cache-Control', 'public, max-age=86400'); return res.status(200).send(Buffer.from(m[2], 'base64'));
      } catch (e) { logger.error(e); return res.sendStatus(500); }
    }
    return res.status(200).send('NEXORA Citas · YCloud');
  }
  if (req.method !== 'POST') return res.sendStatus(405);
  if (!firmaYCloudOk(req.rawBody, req.get('ycloud-signature'), YC_WEBHOOK_SECRET.value().trim())) { logger.warn('Aviso de YCloud con firma inválida: se ignora'); return res.sendStatus(401); }
  try { await procesarYCloud(req.body || {}); } catch (e) { logger.error(e); }
  res.sendStatus(200);
});

/* =====================================================================
   Mensajes automáticos (cada 10 minutos, hora de Colombia): recordatorios
   24 h / 4 h / 1 h, calificación, no asistió y "cotizando".
   Solo para los negocios con el número en YCloud y waAuto.activo.
   ===================================================================== */
/* plantillas aprobadas por Meta en cada cuenta (se pregunta a YCloud cada 10 min) */
const PL_OK = new Map();
async function plantillasAprobadas(wabaId) {
  const k = wabaId || '*', c = PL_OK.get(k); if (c && Date.now() - c.t < 10 * 60 * 1000) return c.ok;
  try {
    const r = await fetch(`${YC}/whatsapp/templates?${wabaId ? 'filter.wabaId=' + encodeURIComponent(wabaId) + '&' : ''}limit=100`, { headers: { 'X-API-Key': YC_API_KEY.value().trim() } });
    if (!r.ok) return null;
    const j = await r.json(), ok = new Set((j.items || []).filter(t => t.status === 'APPROVED').map(t => `${t.name}|${t.language || ''}`));
    PL_OK.set(k, { t: Date.now(), ok }); return ok;
  } catch (e) { return null; }
}
/* ¿ya se puede mandar esta plantilla? Si YCloud no responde, se intenta como siempre */
const listoDe = wabaId => async (nombre, idioma = 'es') => {
  if (!nombre) return true;
  const ok = await plantillasAprobadas(wabaId); if (!ok) return true;
  return ok.has(`${nombre}|${idioma}`) || [...ok].some(k => k.startsWith(nombre + '|'));
};
async function enviarYC(body) {
  try {
    const r = await fetch(YC + '/whatsapp/messages/sendDirectly', { method: 'POST', headers: { 'X-API-Key': YC_API_KEY.value().trim(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const t = await r.text().catch(() => ''); let j = {}; try { j = JSON.parse(t); } catch (e) { /* no era JSON */ }
    if (!r.ok) return { ok: false, error: (j.error && (j.error.message || j.error.code)) || t.slice(0, 300) || 'HTTP ' + r.status };
    if (j.status === 'failed') return { ok: false, error: j.errorMessage || j.errorCode || 'falló' };
    return { ok: true, wamid: j.wamid || j.id || '' };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}
/* CLIENTA FIEL SIN RESPUESTA (29 dic): a la fiel la atiende recepción, pero si nadie del salón le contesta en
   unos minutos (waFiel.esperaMin, 10 por defecto) le contesta el asistente con todo lo que ella escribió. */
async function fielesSinRespuesta(nid, num) {
  const store = storeFirestore(nid), ahora = Date.now(), cfg = (await store.cfg()) || {}, esp = fielEspera(cfg);
  if (!esp || cfg.waActivo === false) return 0;
  const q = await db.collection('negocios').doc(nid).collection('waSesiones').where('fielPendT', '>', ahora - 3 * 3600000).get();
  let n = 0;
  for (const d of q.docs) {
    const s = d.data() || {}, p = s.fielPend;
    if (!p || !s.fielPendT || ahora - s.fielPendT < esp * 60000) continue;
    /* alguien del salón ya escribió en ese chat (después, o desde antes y sigue a cargo): no se mete */
    if ((s.manualDesde && s.manualDesde >= s.fielPendT) || (s.manualHasta && ahora < s.manualHasta)) { await d.ref.update({ fielPend: null, fielPendT: 0 }); continue; }
    const entrada = { tel: p.tel || d.id, texto: p.texto || '', perfil: p.perfil || '', tipo: p.tipo || 'text', forzarFiel: true, ...(p.opcion ? { opcion: p.opcion, opcionTxt: p.opcionTxt || '' } : {}) };
    try {
      const resp = await atender({ store, entrada });
      for (const m of resp) { const r = await enviarYC(aYCloud(num, entrada.tel, m)); if (!r.ok) logger.warn('Fiel sin respuesta: no salió', r.error); }
      if (resp.length) guardarChat(nid, { ...entrada, texto: `⏱ (nadie del salón contestó en ${esp} min: contesta el asistente)` }, resp, store.ultimaIA()).catch(() => {});
      n++;
    } catch (e) { logger.error('Fiel sin respuesta ' + d.id, e); await d.ref.update({ fielPend: null, fielPendT: 0 }).catch(() => {}); }
  }
  return n;
}
/* SALDO DE YCLOUD (29 dic): se lee cada hora y queda en la app (Tablero avisa cuando está bajo) */
async function saldoYCloud(nid) {
  const ref = db.collection('negocios').doc(nid).collection('config').doc('general');
  const cfg = (await ref.get()).data() || {}, prev = cfg.waSaldo || {};
  if (prev.t && Date.now() - prev.t < 55 * 60000) return null;
  try {
    const r = await fetch(YC + '/balance', { headers: { 'X-API-Key': YC_API_KEY.value().trim() } });
    if (!r.ok) return null;
    const j = await r.json(), usd = Number(j.amount);
    if (!Number.isFinite(usd)) return null;
    const desde = ahoraBog(Date.now() - 2 * 864e5).fecha;
    const fa = await db.collection('negocios').doc(nid).collection('waAuto').where('dia', '>=', desde).get().catch(() => null);
    const fallas = fa ? fa.docs.filter(x => x.get('estado') === 'falló' && /balance|saldo/i.test(String(x.get('error') || ''))).length : 0;
    await ref.update({ waSaldo: { usd, moneda: j.currency || 'USD', fallas, t: Date.now() } });
    return usd;
  } catch (e) { return null; }
}
export const waautomaticos = onSchedule({ schedule: 'every 10 minutes', timeZone: 'America/Bogota', region: 'us-central1', secrets: YC_ON ? [YC_API_KEY, ...IA_SECRETOS] : [], memory: '256MiB', timeoutSeconds: 300, maxInstances: 1 }, async () => {
  if (!YC_ON) return;
  const q = await db.collection('waNumeros').where('canal', '==', 'yc').get(), hechos = new Set();
  for (const d of q.docs) {
    const nid = d.get('nid') || await negocioDe(d.id);
    if (!nid || hechos.has(nid)) continue; hechos.add(nid);
    try {
      const r = await correrAutomaticos({ store: storeFirestore(nid), enviar: (to, m) => enviarYC(aYCloud(d.id, to, m)), listo: listoDe(d.get('wabaId')) });
      if (r.plan) logger.info('Automáticos ' + nid, r);
    } catch (e) { logger.error('Automáticos ' + nid, e); }
    try { const n = await fielesSinRespuesta(nid, d.id); if (n) logger.info('Fieles sin respuesta ' + nid, n); } catch (e) { logger.error('Fieles sin respuesta ' + nid, e); }
    try { await saldoYCloud(nid); } catch (e) { logger.warn('Saldo YCloud ' + nid, String(e && e.message || e)); }
  }
});

/* =====================================================================
   Pasaporte Imperial al instante: cuando la app guarda la imagen del
   pasaporte al cobrar, se le manda a la clienta por el WhatsApp del salón.
   ===================================================================== */
export const wapasaporte = onDocumentCreated({ document: 'negocios/{nid}/pasaportes/{vid}', region: 'us-central1', secrets: YC_ON ? [YC_API_KEY] : [], memory: '256MiB', timeoutSeconds: 60, maxInstances: 5 }, async ev => {
  if (!YC_ON) return;
  const { nid, vid } = ev.params;
  try {
    const q = await db.collection('waNumeros').where('nid', '==', nid).where('canal', '==', 'yc').limit(1).get();
    if (q.empty) return;
    const num = q.docs[0].id;
    const r = await enviarPasaporteAhora({ store: storeFirestore(nid), enviar: (to, m) => enviarYC(aYCloud(num, to, m)), vid, listo: listoDe(q.docs[0].get('wabaId')) });
    logger.info('Pasaporte ' + nid + '/' + vid, r);
  } catch (e) { logger.error('Pasaporte ' + nid + '/' + vid, e); }
});

/* =====================================================================
   Aviso en el celular cuando una clienta agenda por WhatsApp: a recepción,
   a la administración y a la experta de la cita (avisos.js). Gratis.
   ===================================================================== */
export const waavisocita = onDocumentCreated({ document: 'negocios/{nid}/citas/{cid}', region: 'us-central1', memory: '256MiB', timeoutSeconds: 60, maxInstances: 5 }, async ev => {
  const c = ev.data ? ev.data.data() : null;
  if (!c || c.canal !== 'whatsapp') return;
  const { nid, cid } = ev.params;
  try {
    const t = Date.now(), r = await avisarCitaPush({ db, messaging: getMessaging(), nid, cid, c, hoy: ahoraBog(t).fecha, manana: ahoraBog(t + 864e5).fecha });
    logger.info('Aviso de cita ' + nid + '/' + cid, r);
  } catch (e) { logger.error('Aviso de cita ' + nid + '/' + cid, e); }
});

/* =====================================================================
   Recepción confirma (o dice que no alcanza) una cita que la clienta pidió
   por WhatsApp: la app deja la orden en waSalida y aquí se le manda el
   mensaje por el WhatsApp del salón. Al confirmar, le llega el aviso a la experta.
   ===================================================================== */
export const wasalida = onDocumentCreated({ document: 'negocios/{nid}/waSalida/{sid}', region: 'us-central1', secrets: YC_ON ? [YC_API_KEY] : [], memory: '256MiB', timeoutSeconds: 60, maxInstances: 5 }, async ev => {
  const x = ev.data ? ev.data.data() : null;
  if (!x || x.estado || !['confirmar', 'rechazar'].includes(x.tipo)) return;
  const { nid, sid } = ev.params, neg = db.collection('negocios').doc(nid), refS = neg.collection('waSalida').doc(sid);
  try {
    const ids = (Array.isArray(x.citaIds) ? x.citaIds : []).filter(ID_OK).slice(0, 10);
    const citas = (await Promise.all(ids.map(id => neg.collection('citas').doc(id).get()))).filter(d => d.exists).map(d => ({ id: d.id, ...d.data() }));
    if (!citas.length) { await refS.update({ estado: 'error', error: 'No se encontró la cita' }); return; }
    const cfg = (await neg.collection('config').doc('general').get()).data() || {};
    const texto = textoSalida({ tipo: x.tipo, citas, cfg, nota: x.nota });
    const td = digitos(citas[0].telDigitos || citas[0].telefono), tel = td.slice(-10);
    const pt = paisTel(citas[0].telefono || citas[0].telDigitos), destino = pt.ok ? pt.dig : td.length === 10 ? '57' + td : td.length === 12 && td.startsWith('57') ? td : td.length > 10 ? td : '57' + tel;   /* detecta el país del número */
    let r = { ok: false, error: 'El WhatsApp del salón no está conectado' };
    if (tel.length !== 10) r = { ok: false, error: 'La clienta no tiene un celular válido' };
    else if (YC_ON) {
      const q = await db.collection('waNumeros').where('nid', '==', nid).where('canal', '==', 'yc').limit(1).get();
      if (!q.empty) {
        /* al confirmar: un solo mensaje (cita + políticas). Si la clienta nunca ha contestado lo de grabar, va con los botones
           en ese mismo mensaje; si no cabe (WhatsApp deja 1024 letras con botones), sale aparte */
        const cli = x.tipo === 'confirmar' && citas[0].clienteId ? ((await neg.collection('clientes').doc(String(citas[0].clienteId)).get()).data() || {}) : {};
        const grab = x.tipo === 'confirmar' ? grabacionSalida(cfg, cli) : '';
        const junto = grab && (texto + '\n\n' + grab).length <= 1024;
        r = await enviarYC(aYCloud(q.docs[0].id, destino, junto ? { tipo: 'botones', texto: texto + '\n\n' + grab, botones: BOTONES_GRAB.map(([id, titulo]) => ({ id, titulo })) } : { tipo: 'texto', texto }));
        if (r.ok && grab && !junto) await enviarYC(aYCloud(q.docs[0].id, destino, { tipo: 'botones', texto: grab, botones: BOTONES_GRAB.map(([id, titulo]) => ({ id, titulo })) })).catch(() => {});
        /* lo que conteste ("sí", "no" o el botón) queda en su ficha; después se le pregunta por dónde nos conoció si no se sabe */
        if (r.ok && grab) await neg.collection('waSesiones').doc(destino).set({ esperaGrab: true, ...(cfg.preguntarOrigen !== false && !cli.origen ? { preguntarOrigen: true } : {}) }, { merge: true }).catch(() => {});
      }
    }
    const res = r.ok ? { estado: 'enviado', en: Date.now() } : { estado: 'error', en: Date.now(), error: String(r.error || 'no se pudo').slice(0, 200) };
    await refS.update({ ...res, texto, tel });
    await Promise.all(citas.map(c => neg.collection('citas').doc(c.id).update({ confirmacionWa: { ...res, tipo: x.tipo, texto } })));
    logger.info('Mensaje de recepción ' + nid + '/' + sid, { tipo: x.tipo, ...res });
    if (x.tipo === 'confirmar') {
      const t = Date.now(), hoy = ahoraBog(t).fecha, manana = ahoraBog(t + 864e5).fecha;
      for (const c of citas) {
        const p = await avisarCitaPush({ db, messaging: getMessaging(), nid, cid: c.id, c: { ...c, porConfirmar: false }, hoy, manana, soloExperta: true }).catch(e => ({ error: String(e && e.message || e) }));
        logger.info('Aviso a la experta ' + nid + '/' + c.id, p);
      }
    }
  } catch (e) {
    logger.error('Mensaje de recepción ' + nid + '/' + sid, e);
    await refS.update({ estado: 'error', error: String(e && e.message || e).slice(0, 200) }).catch(() => { });
  }
});
