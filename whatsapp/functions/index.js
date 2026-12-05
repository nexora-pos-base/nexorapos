/* =====================================================================
   NEXORA POS · Función de Firebase que conecta WhatsApp con la agenda
   - Meta (WhatsApp Cloud API) avisa aquí cada mensaje que llega.
   - El asistente (bot.js) decide qué responder y agenda en Firestore,
     en la misma agenda que ve el salón en la app.
   ===================================================================== */
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret, defineString } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import crypto from 'node:crypto';
import { atender, hm2min } from './bot.js';

initializeApp();
const db = getFirestore();

const WA_TOKEN = defineSecret('WA_TOKEN');             // token de acceso permanente de Meta
const WA_APP_SECRET = defineSecret('WA_APP_SECRET');   // "clave secreta de la app" de Meta (para comprobar que el aviso viene de Meta)
const WA_VERIFY = defineString('WA_VERIFY', { default: 'nexora-citas' });   // palabra para conectar el webhook en Meta
const WA_NEGOCIO = defineString('WA_NEGOCIO', { default: 'imperial' });    // nombre del link del negocio (el ?n= del link)
const GRAPH = 'https://graph.facebook.com/v23.0';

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
      return { id: d.id, nombre: d.get('nombre') };
    },
    crearCliente: async c => (await ref('clientes').add({ ...c, notas: '', visitas: 0, gastado: 0, creado: Date.now(), creadoPor: 'WhatsApp' })).id,
    /* agenda solo si la hora sigue libre (dos clientes no pueden quedar en el mismo espacio) */
    reservar: async cita => db.runTransaction(async tx => {
      const q = await tx.get(ref('citas').where('fecha', '==', cita.fecha));
      const ini = hm2min(cita.hora), fin = ini + cita.duracion;
      const choca = q.docs.some(d => { const c = d.data(); return c.estilistaId && c.estilistaId === cita.estilistaId && ocupa(c) && hm2min(c.hora) < fin && hm2min(c.hora) + (Number(c.duracion) || 30) > ini; });
      if (choca) return { ok: false };
      const nueva = ref('citas').doc();
      tx.set(nueva, cita);
      return { ok: true, id: nueva.id };
    }),
    citasDeCliente: async id => lista(await ref('citas').where('clienteId', '==', id).get()),
    actualizarCita: async (id, x) => { await ref('citas').doc(id).update(x); },
    sesion: async t => (await ref('waSesiones').doc(t).get()).data() || null,
    guardarSesion: async (t, s) => { await ref('waSesiones').doc(t).set(s); },
    avisarHumano: async a => { await ref('waAvisos').add({ ...a, atendido: false }); },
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
  return { ...base, type: 'text', text: { body: m.texto.slice(0, 4096), preview_url: false } };
}
async function llamarMeta(phoneId, body) {
  const r = await fetch(`${GRAPH}/${phoneId}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${WA_TOKEN.value()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) logger.error('Meta respondió ' + r.status, await r.text().catch(() => ''), body.type || body.status);
  return r.ok;
}

/* ---------- procesar un aviso de Meta ---------- */
async function manejar(phoneId, entrada, msgId) {
  const nid = await negocioDe(phoneId);
  if (!nid) { logger.error('No sé a qué negocio pertenece el número ' + phoneId + '. Revisa WA_NEGOCIO o la colección waNumeros.'); return; }
  if (msgId) llamarMeta(phoneId, { messaging_product: 'whatsapp', status: 'read', message_id: msgId, typing_indicator: { type: 'text' } }).catch(() => {});
  const respuestas = await atender({ store: storeFirestore(nid), entrada });
  for (const m of respuestas) await llamarMeta(phoneId, aMeta(entrada.tel, m));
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
      const e = { tel: m.from, id: m.id, perfil: perfiles[m.from] || '' };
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
