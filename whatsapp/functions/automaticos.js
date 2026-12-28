/* =====================================================================
   NEXORA POS · Mensajes automáticos por WhatsApp (corre cada 10 minutos)
   - Recordatorio de la cita 24 h, 4 h y 1 h antes, con botones
     "Confirmo mi cita" y "Cambiar o cancelar" (plantilla de Meta).
   - Calificación después de la visita: Excelente / Buena / Por mejorar,
     y luego un comentario (plantilla de Meta).
   - Clientas que no llegaron a su cita: al día siguiente, ¿reagendamos?
     (plantilla de Meta).
   - "Cotizando": escogió un servicio por WhatsApp y no agendó. Dentro de
     las 24 horas de su último mensaje se le escribe sin plantilla (gratis).
   - ¿Cómo sigue tu piel?: 2 días después de un facial (limpiezas, dermapen,
     plasma, peeling), desde las 10 a. m. Nunca por depilación, cejas,
     pestañas ni masajes (plantilla de Meta).
   - Pasaporte Imperial: apenas se cobra, la imagen de su pasaporte con el
     sello nuevo (la app la guarda en negocios/{nid}/pasaportes al cobrar y eso
     dispara el envío) y cuántos sellos lleva (plantilla de Meta con imagen).
     Si en ese momento no se pudo (de noche, o falló el aviso), sale en la
     pasada de cada 10 minutos.
   Cada envío queda en negocios/{nid}/waAuto para que la anfitriona lo
   revise en Seguimiento (su métrica de atención).
   La lógica no sabe de Firebase ni de WhatsApp: usa un "store" y "enviar".
   ===================================================================== */
import { ahoraBog, sumarDias, inicioMs, hm2min, horaTxt, diaLargo, fielMin } from './bot.js';
import { paisTel } from './paises.js';

const H = 3600000, MIN = 60000;
const UNO_AL_DIA = new Set(['cal', 'piel', 'na', 'cot']);
/* etapas del recordatorio: cuánto antes (L) y lo mínimo que debe faltar para que valga la pena (G) */
export const ETAPAS = [['r1', 1 * H, 20 * MIN], ['r4', 4 * H, 2 * H], ['r24', 24 * H, 6 * H]];
export const PLANTILLAS = { rec: 'recordatorio_cita', cal: 'calificacion_visita', na: 'te_esperamos', piel: 'seguimiento_piel', pas: 'pasaporte_imperial' };
/* no se escribe de noche: de 9 p. m. a 7:30 a. m. */
export const silencio = ms => { const m = ahoraBog(ms).min; return m >= 21 * 60 || m < 7 * 60 + 30; };
const nom1 = n => String(n || '').trim().split(/\s+/)[0] || '';
const ocupa = c => c && c.origen !== 'llegada' && c.origen !== 'bloqueo' && !['cancelada', 'noasistio', 'bloqueo', 'terminada'].includes(c.estado);
const telDe = (c, cli) => String((c && (c.telDigitos || c.telefono)) || (cli && (cli.telDigitos || cli.telefono)) || '').replace(/\D/g, '');
/* el número de WhatsApp: detecta el país (Colombia, Venezuela, EE. UU., España…); si no lo reconoce, como antes */
const telWa = t => { const p = paisTel(t); if (p.ok) return p.dig; const d = String(t || '').replace(/\D/g, ''); return d.length === 10 ? '57' + d : d; };
const sinImperial = s => String(s || '').replace(/\s*\bImperial\b/g, '').replace(/\s+/g, ' ').trim();
const nomServ = n => sinImperial(String(n || '').split(' · ').pop());
export const serviciosTxt = c => {
  const l = (c.servicios || []).map(s => nomServ(s.nombre)).filter(Boolean);
  return l.length ? (l.length > 2 ? l.slice(0, 2).join(', ') + ' y más' : l.join(' y ')) : 'tu ritual';
};
const conQuien = (txt, nombre) => nombre ? `${txt} con ${nom1(nombre)}` : txt;
export function cuandoTxt(fecha, ahoraMs) {
  const hoy = ahoraBog(ahoraMs).fecha;
  if (fecha === hoy) return 'hoy';
  if (fecha === sumarDias(hoy, 1)) return 'mañana, ' + diaLargo(fecha);
  return 'el ' + diaLargo(fecha);
}

/* ---------- 1) recordatorios ---------- */
export function planRecordatorios({ citas, ahoraMs, enviados, etapas = { r24: true, r4: true, r1: true }, clientes = {} }) {
  const out = [], vistos = new Set();
  for (const c of [...citas].sort((a, b) => String(a.fecha + a.hora).localeCompare(String(b.fecha + b.hora)))) {
    if (!ocupa(c) || !['agendada', 'confirmada'].includes(c.estado || 'agendada') || c.ventaId || !c.fecha || !c.hora || c.porConfirmar) continue;   /* la que no se ha confirmado no lleva recordatorio */
    const ini = inicioMs(c.fecha, c.hora), falta = ini - ahoraMs;
    if (falta <= 0) continue;
    const et = ETAPAS.find(([, L]) => falta <= L);        /* la ventana más cercana en la que estamos */
    if (!et) continue;
    const [k, L, G] = et;
    if (!etapas[k] || enviados.has(`${c.id}_${k}`) || falta <= G) continue;
    if (k !== 'r24' && etapas.r24 && c.estado === 'confirmada') continue;   /* ya confirmó con el de 24 h: no se le insiste el mismo día */
    const creado = Number(c.creadaEn || c.creadoEn || c.creado || 0);
    if (creado && creado > ini - L) continue;              /* la agendó después de ese momento: ya sabe */
    const cli = clientes[c.clienteId] || null, tel = telDe(c, cli);
    if (tel.length < 10) continue;
    const marca = `recm_${tel.slice(-10)}_${c.fecha}_${k}`;   /* dos citas el mismo día: un solo recordatorio (el de la primera) */
    if (vistos.has(marca) || enviados.has(marca)) continue;
    vistos.add(marca);
    out.push({ id: `${c.id}_${k}`, tipo: 'rec', etapa: k, tel: telWa(tel), cita: c, nombre: nom1(c.clienteNombre || (cli && cli.nombre)), marca });
  }
  return out;
}

/* ---------- 2) calificación después de la visita (2 horas después de cobrar) ---------- */
export function planCalificaciones({ ventas, clientes, ahoraMs, enviados, desdeMs = 0 }) {
  if (ahoraBog(ahoraMs).min < 9 * 60) return [];   /* la calificación no sale antes de las 9 a. m. */
  const out = [], vistos = new Set();
  const l = ventas.filter(v => v.estado === 'cerrada' && v.clienteId && v.cerradaEn && v.cerradaEn >= desdeMs && ahoraMs - v.cerradaEn >= 2 * H && ahoraMs - v.cerradaEn <= 26 * H)
    .sort((a, b) => a.cerradaEn - b.cerradaEn);
  for (const v of l) {
    const sv = (v.items || []).filter(i => i.estado !== 'anulado' && i.tipo === 'servicio' && !i.garantia);
    if (!sv.length) continue;
    const cli = clientes[v.clienteId]; if (!cli) continue;
    const dia = ahoraBog(v.cerradaEn).fecha, clave = v.clienteId + '_' + dia;
    if (vistos.has(clave) || enviados.has('cal_' + v.id) || enviados.has('calc_' + clave)) continue;
    vistos.add(clave);
    const tel = telDe(null, cli); if (tel.length < 10) continue;
    const ests = [...new Map(sv.filter(i => i.estilistaId).map(i => [i.estilistaId, { id: i.estilistaId, nombre: i.estilistaNombre || '' }])).values()];
    const nombres = [...new Set(sv.map(i => nomServ(i.nombre)))];
    out.push({ id: 'cal_' + v.id, tipo: 'cal', tel: telWa(tel), venta: v, cliente: cli, nombre: nom1(cli.nombre), clave, expertas: ests,
      servicios: (nombres.length > 2 ? nombres.slice(0, 2).join(', ') + ' y más' : nombres.join(' y ')) + (ests.length === 1 && ests[0].nombre ? ' con ' + nom1(ests[0].nombre) : '') });
  }
  return out;
}

/* ---------- 3) no llegó a su cita: al día siguiente desde las 10 a. m. ---------- */
export function planNoAsistio({ citas, ahoraMs, enviados, clientes = {} }) {
  const a = ahoraBog(ahoraMs); if (a.min < 10 * 60) return [];
  const ayer = sumarDias(a.fecha, -1), out = [], vistos = new Set();
  for (const c of citas) {
    if (c.estado !== 'noasistio' || c.fecha !== ayer || enviados.has('na_' + c.id)) continue;
    const cli = clientes[c.clienteId] || null, tel = telDe(c, cli); if (tel.length < 10 || vistos.has(tel)) continue;
    /* si ya volvió a agendar, no hace falta */
    if (citas.some(x => x.id !== c.id && ocupa(x) && x.fecha >= a.fecha && ((c.clienteId && x.clienteId === c.clienteId) || telDe(x).slice(-10) === tel.slice(-10)))) continue;
    vistos.add(tel);
    out.push({ id: 'na_' + c.id, tipo: 'na', tel: telWa(tel), cita: c, nombre: nom1(c.clienteNombre || (cli && cli.nombre)) });
  }
  return out;
}

/* ---------- 4) "Cotizando": escogió un servicio y no agendó (3 h después, dentro de las 24 h) ---------- */
export function planCotizando({ leads, citasFut, sesiones, ahoraMs, enviados }) {
  const a = ahoraBog(ahoraMs); if (a.min < 9 * 60 || a.min > 19 * 60 + 30) return [];
  const conCita = new Set(citasFut.filter(ocupa).map(c => telDe(c).slice(-10)).filter(Boolean));
  const out = [];
  for (const l of leads) {
    const t = Number(l.actualizadoEn || 0), tel10 = String(l.tel || '').slice(-10);
    if (l.convertido !== false || !l.servicioId || tel10.length < 10 || ahoraMs - t < 3 * H || ahoraMs - t > 22 * H) continue;
    if (conCita.has(tel10) || enviados.has('cot_' + tel10 + '_' + ahoraBog(t).fecha) || l.seguimientoEn > t) continue;
    const s = sesiones[tel10] || {};
    if ((s.manualHasta && s.manualHasta > t) || (s.humanoDesde && s.humanoDesde >= t - MIN) || (s.ts && s.ts > t + 5 * MIN)) continue;   /* lo está atendiendo una persona o siguió hablando */
    out.push({ id: 'cot_' + tel10 + '_' + ahoraBog(t).fecha, tipo: 'cot', tel: telWa(tel10), lead: l, nombre: nom1(l.nombre) });
  }
  return out;
}

/* ---------- 5) ¿cómo sigue tu piel? 2 días después de un facial, desde las 10 a. m. ---------- */
const normTxt = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const NO_FACIAL = /depil|\bcera\b|ceja|pestan|lifting|laminad|masaj|espalda|cuerpo|corporal|\bunas?\b|\bmanos?\b|\bpies\b|manicur|pedicur|cutic/;
const SI_FACIAL = /facial|limpieza|derma ?pen|plasma|peeling|microderm|hydra|hidrafac|antiacne|despigment/;
/* catDe(item) → nombre de la categoría del servicio (ej: "Faciales y masajes", "Depilación · Combos") */
export const esFacialItem = (i, catDe = () => '') => { const n = normTxt(i.nombre), c = normTxt(catDe(i)).replace(/faciales y masajes/g, 'faciales'); return !NO_FACIAL.test(n + ' ' + c) && (SI_FACIAL.test(n) || /facial/.test(c)); };
export function planPiel({ ventas, clientes, ahoraMs, enviados, catDe }) {
  const a = ahoraBog(ahoraMs); if (a.min < 10 * 60) return [];
  const dia = sumarDias(a.fecha, -2), out = [], vistos = new Set();
  for (const v of ventas.filter(v => v.estado === 'cerrada' && v.clienteId && v.cerradaEn && ahoraBog(v.cerradaEn).fecha === dia).sort((x, y) => x.cerradaEn - y.cerradaEn)) {
    const fac = (v.items || []).filter(i => i.estado !== 'anulado' && i.tipo === 'servicio' && !i.garantia && esFacialItem(i, catDe));
    const id = `piel_${v.clienteId}_${dia}`;   /* uno por clienta y día, aunque tenga varias ventas */
    if (!fac.length || vistos.has(v.clienteId) || enviados.has(id)) continue;
    const cli = clientes[v.clienteId]; if (!cli) continue;
    vistos.add(v.clienteId);
    const tel = telDe(null, cli); if (tel.length < 10) continue;
    const ests = [...new Map(fac.filter(i => i.estilistaId).map(i => [i.estilistaId, { id: i.estilistaId, nombre: i.estilistaNombre || '' }])).values()];
    const nombres = [...new Set(fac.map(i => nomServ(i.nombre)))];
    out.push({ id, tipo: 'piel', tel: telWa(tel), venta: v, cliente: cli, nombre: nom1(cli.nombre), expertas: ests,
      servicios: (nombres.length > 1 ? nombres.slice(0, 2).join(' y ') : nombres[0] || 'ritual facial') + (ests.length === 1 && ests[0].nombre ? ' con ' + nom1(ests[0].nombre) : '') });
  }
  return out;
}

/* ---------- 6) Pasaporte Imperial: la imagen con el sello nuevo, 15 minutos después de cobrar ---------- */
export function planPasaporte({ pasaportes, clientes, ahoraMs, enviados, espera = 15 * MIN }) {
  const porCli = new Map();
  for (const p of pasaportes) {
    const t = Number(p.t) || 0;
    if (!p.clienteId || !p.ventaId || ahoraMs - t > 20 * H) continue;
    const ya = porCli.get(p.clienteId); if (!ya || t > ya.t) porCli.set(p.clienteId, { ...p, t });   /* dos ventas el mismo día: solo la última */
  }
  const out = [];
  for (const p of porCli.values()) {
    if (ahoraMs - p.t < espera || enviados.has('pas_' + p.ventaId)) continue;
    const cli = clientes[p.clienteId]; if (!cli) continue;
    if (Number(cli.pasaporteEnviadoN) >= Number(p.sellos) && Number(cli.pasaporteEnviado) >= p.t) continue;   /* ya se lo mandaron a mano */
    const tel = telDe(null, cli); if (tel.length < 10) continue;
    const unico = `pasd_${p.clienteId}_${ahoraBog(p.t).fecha}`;   /* un pasaporte por visita (día), aunque se cobre en dos ventas */
    if (enviados.has(unico)) continue;
    out.push({ id: 'pas_' + p.ventaId, tipo: 'pas', tel: telWa(tel), pas: p, cliente: cli, nombre: nom1(cli.nombre), unico });
  }
  return out;
}

/* ---------- el mensaje de cada uno ---------- */
export function mensajeDe(x, cfg, ahoraMs) {
  const pl = { ...PLANTILLAS, ...((cfg.waAuto && cfg.waAuto.plantillas) || {}) }, idioma = (cfg.waAuto && cfg.waAuto.idioma) || 'es';
  if (x.tipo === 'rec') {
    const c = x.cita, p = [x.nombre || 'hola', cuandoTxt(c.fecha, ahoraMs), horaTxt(hm2min(c.hora)), conQuien(serviciosTxt(c), c.estilistaNombre)];
    return { tipo: 'plantilla', nombre: pl.rec, idioma, params: p, botones: [`rec:si:${x.etapa}:${c.id}`, `rec:cambiar:${x.etapa}:${c.id}`],
      resumen: `Recordatorio ${x.etapa === 'r24' ? '24 h' : x.etapa === 'r4' ? '4 h' : '1 h'} antes: ${p[1]} a las ${p[2]} · ${p[3]}` };
  }
  if (x.tipo === 'cal') return { tipo: 'plantilla', nombre: pl.cal, idioma, params: [x.nombre || 'hola', x.servicios || 'tu ritual'], botones: [`cal:5:${x.venta.id}`, `cal:4:${x.venta.id}`, `cal:2:${x.venta.id}`], resumen: `¿Cómo te pareció tu experiencia con ${x.servicios}?` };
  if (x.tipo === 'na') { const c = x.cita, p = [x.nombre || 'hola', 'ayer', serviciosTxt(c)]; return { tipo: 'plantilla', nombre: pl.na, idioma, params: p, botones: [`sg:reag:${c.id}`, `sg:no:na_${c.id}`], resumen: `No llegó ayer (${p[2]}): ¿reagendamos?` }; }
  if (x.tipo === 'piel') return { tipo: 'plantilla', nombre: pl.piel, idioma, params: [x.nombre || 'hola', x.servicios || 'ritual facial'], botones: [`piel:bien:${x.id.slice(5)}`, `piel:duda:${x.id.slice(5)}`], resumen: `¿Cómo sigue tu piel? · ${x.servicios || 'facial'} (hace 2 días)` };
  if (x.tipo === 'pas') {
    const p = x.pas, s = Math.min(Number(p.sellos) || 0, Number(p.meta) || 10), meta = Number(p.meta) || 10;
    return { tipo: 'plantilla', nombre: pl.pas, idioma, imagen: x.url, params: [x.nombre || 'hola', `${s} de ${meta}`, p.beneficio || 'un beneficio exclusivo'],
      resumen: `Pasaporte Imperial: ${s} de ${meta} sellos${s >= meta ? ' (¡lo completó!)' : ''}` };
  }
  if (x.tipo === 'cot') {
    const l = x.lead, srv = sinImperial(l.servicio || '') || 'tu ritual';
    return { tipo: 'botones', texto: `Hola${x.nombre ? ', ' + x.nombre : ''} 💖 Soy ${cfg.asistenteNombre || 'la asistente'} de ${cfg.nombre || 'nuestro salón'}. Vi que estabas mirando *${srv}* y quería saber si te ayudo a escoger día y hora ✨`,
      botones: [{ id: `sg:cot:${l.servicioId}:${x.id}`, titulo: '📅 Ver espacios' }, { id: `sg:no:${x.id}`, titulo: 'Ahora no' }], resumen: `Seguimiento de "${srv}" (no agendó)` };
  }
  return null;
}

/* ---------- una pasada: decide, aparta (sin duplicar) y envía ---------- */
export async function correrAutomaticos({ store, enviar, ahoraMs = Date.now(), listo = null }) {
  const cfg = await store.cfg(), au = cfg.waAuto || {};
  if (cfg.waActivo === false || !au.activo) return { enviados: 0, motivo: 'apagado' };
  const hoy = ahoraBog(ahoraMs).fecha, enviados = await store.autoIds(sumarDias(hoy, -3));
  const quiet = silencio(ahoraMs), plan = [];
  const necesitaCitas = au.rec !== false || au.na;
  const citas = necesitaCitas ? await store.citasEntre(sumarDias(hoy, -1), sumarDias(hoy, 2)) : [];
  const idsCli = new Set(citas.map(c => c.clienteId).filter(Boolean));
  const desdeV = Math.min(au.cal ? ahoraMs - 27 * H : Infinity, au.piel ? inicioMs(sumarDias(hoy, -2), '00:00') : Infinity);
  const pasaportes = au.pas && store.pasaportesDesde ? await store.pasaportesDesde(ahoraMs - 21 * H).catch(() => []) : [];
  pasaportes.forEach(p => p.clienteId && idsCli.add(p.clienteId));
  const ventas = isFinite(desdeV) ? await store.ventasDesde(desdeV) : [];
  /* categoría de cada servicio, para saber cuál es facial */
  const catN = {};
  if (au.piel && store.catalogo) { const cat = await store.catalogo().catch(() => null); if (cat) { const cn = Object.fromEntries((cat.categorias || []).map(c => [c.id, c.nombre || ''])); (cat.servicios || []).forEach(x => { catN[x.id] = cn[x.categoriaId] || ''; }); } }
  const catDe = i => catN[i.productoId] || '';
  ventas.forEach(v => v.clienteId && idsCli.add(v.clienteId));
  const clientes = idsCli.size ? await store.clientesPorIds([...idsCli]) : {};
  if (!quiet) {
    if (au.rec !== false) plan.push(...planRecordatorios({ citas, ahoraMs, enviados, etapas: { r24: au.r24 !== false, r4: au.r4 !== false, r1: au.r1 !== false }, clientes }));
    if (au.cal) plan.push(...planCalificaciones({ ventas, clientes, ahoraMs, enviados, desdeMs: Number(au.desde) || 0 }));
    if (au.na) plan.push(...planNoAsistio({ citas, ahoraMs, enviados, clientes }));
    if (au.piel) plan.push(...planPiel({ ventas, clientes, ahoraMs, enviados, catDe }));
    if (au.pas && store.urlPasaporte) plan.push(...planPasaporte({ pasaportes, clientes, ahoraMs, enviados }).map(x => ({ ...x, url: store.urlPasaporte(x.pas.ventaId) })));
    if (au.cot) {
      const leads = await store.leadsAbiertos();
      const cand = leads.filter(l => l.convertido === false && ahoraMs - (l.actualizadoEn || 0) <= 22 * H);
      if (cand.length) {
        const sesiones = await store.sesiones(cand.map(l => String(l.tel || '').slice(-10)));
        plan.push(...planCotizando({ leads: cand, citasFut: await store.citasEntre(hoy, sumarDias(hoy, 120)), sesiones, ahoraMs, enviados }));
      }
    }
  }
  /* clientas fieles (2 o más visitas): de ellas se encarga recepción, así que no les sale publicidad automática.
     El recordatorio de la cita SÍ les sale (es para confirmar), salvo que waFiel.recordatorios esté apagado (28 dic) */
  const minFiel = fielMin(cfg), recFiel = !(cfg.waFiel && cfg.waFiel.recordatorios === false), visT = {};
  const visDe = async x => {
    const id = (x.cita && x.cita.clienteId) || (x.venta && x.venta.clienteId) || (x.cliente && x.cliente.id) || (x.pas && x.pas.clienteId) || '';
    if (id && clientes[id]) return Number(clientes[id].visitas) || 0;
    const t10 = String(x.tel || '').slice(-10); if (!t10 || !store.clientePorTel) return 0;
    if (!(t10 in visT)) { const c = await store.clientePorTel(t10).catch(() => null); visT[t10] = Number(c && c.visitas) || 0; }
    return visT[t10];
  };
  if (minFiel > 0) { const quedan = []; for (const x of plan) { if (x.tipo === 'rec' && recFiel) { quedan.push(x); continue; } if ((await visDe(x)) < minFiel) quedan.push(x); } plan.length = 0; plan.push(...quedan); }
  /* máximo un mensaje al día por cliente: calificación, seguimiento de piel, "te esperamos" y cotizando esperan al día
     siguiente si ese día ya le escribimos (los recordatorios de la cita y el pasaporte sí salen) */
  const yaHoy = store.autoTelsDia ? await store.autoTelsDia(hoy).catch(() => new Set()) : new Set();
  let n = 0;
  for (const x of plan.slice(0, 60)) {
    const t10 = String(x.tel || '').slice(-10);
    if (UNO_AL_DIA.has(x.tipo) && yaHoy.has(t10)) continue;
    if (await enviarUno(x, { store, enviar, cfg, ahoraMs, hoy, listo })) { n++; yaHoy.add(t10); }
  }
  return { enviados: n, plan: plan.length };
}

/* ---------- Pasaporte Imperial apenas se cobra (lo dispara la imagen que guarda la app) ---------- */
export async function enviarPasaporteAhora({ store, enviar, vid, ahoraMs = Date.now(), listo = null }) {
  const cfg = await store.cfg(), au = cfg.waAuto || {};
  if (cfg.waActivo === false || !au.activo || !au.pas) return { ok: false, motivo: 'apagado' };
  if (fielMin(cfg) > 0 && store.pasaportePorVenta && store.clientesPorIds) { const p0 = await store.pasaportePorVenta(vid).catch(() => null), c0 = p0 && p0.clienteId ? (await store.clientesPorIds([p0.clienteId]))[p0.clienteId] : null; if (c0 && (Number(c0.visitas) || 0) >= fielMin(cfg)) return { ok: false, motivo: 'clienta fiel: la atiende recepción' }; }
  if (silencio(ahoraMs)) return { ok: false, motivo: 'de noche: sale en la mañana' };
  const p = await store.pasaporte(vid); if (!p || !p.clienteId) return { ok: false, motivo: 'sin pasaporte' };
  const clientes = await store.clientesPorIds([p.clienteId]);
  const [x] = planPasaporte({ pasaportes: [{ ...p, ventaId: p.ventaId || vid }], clientes, ahoraMs, enviados: new Set(), espera: 0 });
  if (!x) return { ok: false, motivo: 'sin celular o ya se le mandó' };
  const y = { ...x, url: store.urlPasaporte(x.pas.ventaId) }, m = mensajeDe(y, cfg, ahoraMs);
  if (m && m.tipo === 'plantilla' && listo && !(await listo(m.nombre, m.idioma))) return { ok: false, motivo: 'la plantilla sigue en revisión de Meta: sale apenas la aprueben' };
  const ok = await enviarUno(y, { store, enviar, cfg, ahoraMs, hoy: ahoraBog(ahoraMs).fecha });
  return { ok };
}

/* ---------- enviar uno: aparta (sin duplicar), envía y anota el resultado ---------- */
async function enviarUno(x, { store, enviar, cfg, ahoraMs, hoy, listo = null }) {
  {
    const m = mensajeDe(x, cfg, ahoraMs); if (!m) return false;
    /* plantilla que Meta todavía no aprueba: no se intenta ni se anota; sale en una pasada siguiente */
    if (m.tipo === 'plantilla' && listo && !(await listo(m.nombre, m.idioma))) return false;
    if (x.unico && !(await store.autoApartar(x.unico, { tipo: 'marca', dia: hoy, enviadoEn: ahoraMs }))) return false;   /* ese día ya se le mandó */
    const doc = { tipo: x.tipo, dia: hoy, enviadoEn: ahoraMs, tel: x.tel, nombre: x.nombre || '', resumen: m.resumen, estado: 'enviando',
      ...(x.etapa ? { etapa: x.etapa } : {}),
      ...(x.cita ? { citaId: x.cita.id, clienteId: x.cita.clienteId || null, clienteNombre: x.cita.clienteNombre || '', fecha: x.cita.fecha, hora: x.cita.hora, estilistaId: x.cita.estilistaId || null, estilistaNombre: x.cita.estilistaNombre || '', servicios: serviciosTxt(x.cita) } : {}),
      ...(x.venta ? { ventaId: x.venta.id, clienteId: x.venta.clienteId, clienteNombre: x.cliente.nombre || '', expertas: x.expertas, servicios: x.servicios, ventaEn: x.venta.cerradaEn } : {}),
      ...(x.lead ? { servicio: x.lead.servicio || '', servicioId: x.lead.servicioId || '', origen: x.lead.origen || '' } : {}),
      ...(x.pas ? { ventaId: x.pas.ventaId, clienteId: x.pas.clienteId, clienteNombre: x.cliente.nombre || '', sellos: Number(x.pas.sellos) || 0, meta: Number(x.pas.meta) || 10 } : {}) };
    if (!(await store.autoApartar(x.id, doc))) return false;     /* otra pasada ya lo tomó */
    if (x.clave) await store.autoApartar('calc_' + x.clave, { tipo: 'marca', dia: hoy, enviadoEn: ahoraMs });
    if (x.marca) await store.autoApartar(x.marca, { tipo: 'marca', dia: hoy, enviadoEn: ahoraMs });
    let r;
    try { r = await enviar(x.tel, m); } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    await store.autoActualizar(x.id, r && r.ok ? { estado: 'enviado', ok: true, ...(r.wamid ? { wamid: r.wamid } : {}) } : { estado: 'falló', ok: false, error: String((r && r.error) || 'no salió').slice(0, 300) });
    if (x.tipo === 'pas' && r && r.ok && store.actualizarCliente) await store.actualizarCliente(x.pas.clienteId, { pasaporteEnviado: ahoraMs, pasaporteEnviadoN: Number(x.pas.sellos) || 0, pasaporteEnviadoPor: 'WhatsApp automático' }).catch(() => {});
    if (x.tipo === 'cot' && store.marcarLead) await store.marcarLead(x.lead.tel || x.tel.slice(-10), { seguimientoEn: ahoraMs });
    return !!(r && r.ok);
  }
}
