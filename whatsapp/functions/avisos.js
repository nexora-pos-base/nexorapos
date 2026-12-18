/* =====================================================================
   Avisos en el celular (Firebase Cloud Messaging, gratis) cuando una
   clienta agenda por WhatsApp. Les llega a recepción y a la administración
   (quienes manejan la agenda) y a la experta de la cita.
   Cada equipo que activó los avisos en la app guardó su token en
   negocios/{nid}/pushTokens con la persona que tiene la sesión abierta.
   ===================================================================== */

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const horaTxt = h => {
  const [H, M] = String(h || '').split(':').map(Number);
  if (!Number.isFinite(H)) return '';
  return `${((H + 11) % 12) + 1}:${String(M || 0).padStart(2, '0')} ${H < 12 ? 'am' : 'pm'}`;
};
const durTxt = m => { m = Math.round(Number(m) || 0); const h = Math.floor(m / 60), r = m % 60; return !h ? `${r} min` : !r ? `${h} h` : `${h} h ${r} min`; };
const diaTxt = (f, hoy, manana) => {
  if (f === hoy) return 'hoy';
  if (f === manana) return 'mañana';
  const d = new Date(String(f) + 'T12:00:00Z');
  return Number.isNaN(d.getTime()) ? String(f || '') : `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;
};

/* recepción (cajero con acceso) y administración (no los socios que solo miran), más la experta de la cita */
export function destinatariosCita(usuarios, c) {
  const ids = new Set();
  (usuarios || []).forEach(u => {
    if (!u || !u.id || u.activo === false) return;
    if ((u.rol === 'admin' && !u.soloVer) || (u.rol === 'cajero' && !u.sinAcceso)) ids.add(u.id);
  });
  /* la que está por confirmar solo le llega a recepción y administración; a la experta le llega cuando se confirma */
  if (c && c.estilistaId && !c.porConfirmar) ids.add(c.estilistaId);
  return ids;
}

export function textoAvisoCita(c, paraExperta, hoy, manana) {
  const serv = (c.servicios || []).map(s => s && s.nombre).filter(Boolean).join(', ');
  const title = c.porConfirmar
    ? (c.reprogDe ? '🕓 Cambio de cita por confirmar · WhatsApp' : '🕓 Cita por confirmar · WhatsApp')
    : c.reprogDe
      ? (paraExperta ? '🔁 Te cambiaron una cita por WhatsApp' : '🔁 Cita cambiada por WhatsApp')
      : (paraExperta ? '📲 Nueva cita contigo por WhatsApp' : '📲 Nueva cita por WhatsApp');
  const quien = paraExperta ? '' : c.estilistaId ? ` · con ${c.estilistaNombre || 'la experta'}` : ' · quien esté disponible';
  const body = `${c.clienteNombre || 'Cliente'} · ${diaTxt(c.fecha, hoy, manana)}, ${horaTxt(c.hora)}${serv ? ' · ' + serv : ''}${c.duracion ? ` (${durTxt(c.duracion)})` : ''}${quien}${c.abonoPendiente ? ' · falta el abono' : ''}${c.porConfirmar ? ' · revisa que el tiempo alcance y confírmale' : ''}`;
  return { title, body };
}

export function linkCita(base, cid, fecha) {
  try {
    const u = new URL(String(base || ''));
    if (u.protocol !== 'https:') return '';
    u.searchParams.set('cita', cid);
    if (fecha) u.searchParams.set('dia', fecha);
    return u.href;
  } catch (e) { return ''; }
}

/* arma un mensaje por equipo (cada quien con su título y el link de su app) */
export function mensajesCita({ c, cid, tokens, hoy, manana }) {
  return tokens.map(t => {
    const { title, body } = textoAvisoCita(c, !!c.estilistaId && t.userId === c.estilistaId, hoy, manana);
    const link = linkCita(t.link, cid, c.fecha);
    const webNotif = { tag: 'cita-' + cid, renotify: true };
    if (t.icono && /^https:\/\//.test(t.icono)) webNotif.icon = t.icono;
    const webpush = { notification: webNotif, headers: { Urgency: 'high', TTL: '86400' } };
    if (link) webpush.fcmOptions = { link };
    return { token: t.token, notification: { title, body }, data: { citaId: String(cid), fecha: String(c.fecha || ''), link }, webpush };
  });
}

const TOKEN_MALO = /registration-token-not-registered|invalid-registration-token|invalid-argument/;

/* soloExperta: cuando recepción confirma una cita pedida por WhatsApp, el aviso es para la experta */
export async function avisarCitaPush({ db, messaging, nid, cid, c, hoy, manana, soloExperta = false }) {
  const neg = db.collection('negocios').doc(nid);
  const [us, ts] = await Promise.all([soloExperta ? null : neg.collection('usuarios').get(), neg.collection('pushTokens').get()]);
  const dest = soloExperta ? new Set(c.estilistaId ? [c.estilistaId] : []) : destinatariosCita(us.docs.map(d => ({ id: d.id, ...d.data() })), c);
  if (!dest.size) return { enviados: 0, equipos: 0, personas: 0 };
  const vistos = new Set();
  const tokens = ts.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(t => t.token && t.userId && dest.has(t.userId) && !vistos.has(t.token) && vistos.add(t.token));
  if (!tokens.length) return { enviados: 0, equipos: 0, personas: dest.size };
  const r = await messaging.sendEach(mensajesCita({ c, cid, tokens, hoy, manana }));
  const malos = [];
  r.responses.forEach((x, i) => { if (!x.success && TOKEN_MALO.test((x.error && x.error.code) || '')) malos.push(tokens[i].id); });
  await Promise.all(malos.map(id => neg.collection('pushTokens').doc(id).delete().catch(() => { })));
  const errores = r.responses.filter(x => !x.success).map(x => (x.error && x.error.code) || 'error');
  return { enviados: r.successCount, fallidos: r.failureCount, borrados: malos.length, equipos: tokens.length, personas: dest.size, errores: [...new Set(errores)] };
}
