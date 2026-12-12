/* =====================================================================
   NEXORA POS · Funciones de Firebase que conectan WhatsApp con la agenda
   - whatsapp:   avisos directos de Meta (WhatsApp Cloud API), número de prueba.
   - whatsappyc: avisos de YCloud, para el número real del salón conectado en
     "coexistencia" (sigue funcionando la app WhatsApp Business del celular).
   - El asistente (bot.js) decide qué responder y agenda en Firestore,
     en la misma agenda que ve el salón en la app.
   ===================================================================== */
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret, defineString } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import crypto from 'node:crypto';
import { atender, hm2min, tramos } from './bot.js';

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
    estilistas: async () => memo.est || (memo.est = lista(await ref('usuarios').get()).filter(u => u.activo && (u.atiende ?? u.rol === 'mesero')).sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99))),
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
    avisarHumano: async a => { await ref('waAvisos').add({ ...a, atendido: false }); },
    urlQR: v => `https://us-central1-${process.env.GCLOUD_PROJECT || 'nexora-pos-4bc3b'}.cloudfunctions.net/whatsappyc?qr=${nid}&v=${v}`,
    registrarLead: async (tel, x) => { await ref('waLeads').doc(String(tel)).set(x, { merge: true }); },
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
  const respuestas = await atender({ store: storeFirestore(nid), entrada });
  for (const m of respuestas) await enviar(m);
  return respuestas;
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
      for (const m of v.message_echoes || []) await manejar(phoneId, { tel: m.to, id: m.id, eco: true });
      continue;
    }
    if (ch.field !== 'messages') continue;
    const perfiles = Object.fromEntries((v.contacts || []).map(c => [c.wa_id, (c.profile && c.profile.name) || '']));
    for (const m of v.messages || []) {
      const e = { tel: m.from, id: m.id, perfil: perfiles[m.from] || '', tipo: m.type || '' };
      if (m.referral) e.referral = m.referral;
      if (m.type === 'text') e.texto = (m.text && m.text.body) || '';
      else if (m.type === 'interactive') { const r = m.interactive && (m.interactive.button_reply || m.interactive.list_reply); e.opcion = r ? r.id : ''; }
      else if (m.type === 'button') e.texto = (m.button && m.button.text) || '';
      else e.texto = '';
      try { await manejar(phoneId, e, m.id); } catch (err) { logger.error('Error atendiendo ' + m.from, err); }
    }
  }
}

export const whatsapp = onRequest({ region: 'us-central1', secrets: [WA_TOKEN, WA_APP_SECRET], memory: '256MiB', timeoutSeconds: 60, maxInstances: 10, invoker: 'public' }, async (req, res) => {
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
export function entradaYCloud(m) {
  const e = { tel: digitos(m.from), id: m.wamid || m.id, perfil: (m.customerProfile && m.customerProfile.name) || '', tipo: m.type || '' };
  if (m.referral) e.referral = m.referral;   /* llegó desde un anuncio o una publicación de Facebook o Instagram */
  if (m.type === 'text') e.texto = (m.text && m.text.body) || '';
  else if (m.type === 'interactive') { const r = m.interactive && (m.interactive.button_reply || m.interactive.list_reply); e.opcion = r ? r.id : ''; }
  else if (m.type === 'button') e.texto = (m.button && m.button.text) || '';
  else e.texto = '';
  return e;
}
export async function procesarYCloud(ev) {
  if (ev.type === 'whatsapp.inbound_message.received') {
    const m = ev.whatsappInboundMessage || {}, negocio = digitos(m.to), e = entradaYCloud(m);
    if (!negocio || !e.tel) return;
    const r = await atenderCon(negocio, e, x => llamarYC('/whatsapp/messages/sendDirectly', aYCloud(negocio, e.tel, x)));
    if (m.id && r && r.length) llamarYC(`/whatsapp/inboundMessages/${encodeURIComponent(m.id)}/markAsRead`).catch(() => {});   /* "visto" solo si el asistente contestó */
  } else if (ev.type === 'whatsapp.smb.message.echoes') {      /* el salón escribió desde su celular */
    const m = ev.whatsappMessage || {};
    if (digitos(m.from) && digitos(m.to)) await atenderCon(digitos(m.from), { tel: digitos(m.to), id: m.wamid || m.id, eco: true }, async () => {});
  }
}

export const whatsappyc = onRequest({ region: 'us-central1', secrets: YC_ON ? [YC_API_KEY, YC_WEBHOOK_SECRET] : [], memory: '256MiB', timeoutSeconds: 60, maxInstances: 10, invoker: 'public' }, async (req, res) => {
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
    return res.status(200).send('NEXORA Citas · YCloud');
  }
  if (req.method !== 'POST') return res.sendStatus(405);
  if (!firmaYCloudOk(req.rawBody, req.get('ycloud-signature'), YC_WEBHOOK_SECRET.value().trim())) { logger.warn('Aviso de YCloud con firma inválida: se ignora'); return res.sendStatus(401); }
  try { await procesarYCloud(req.body || {}); } catch (e) { logger.error(e); }
  res.sendStatus(200);
});
