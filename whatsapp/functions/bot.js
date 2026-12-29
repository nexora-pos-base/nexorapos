/* =====================================================================
   NEXORA POS · Asistente de citas por WhatsApp
   Lógica de la conversación, sin nada de WhatsApp ni de Firebase:
   recibe un mensaje ya interpretado, usa un "store" para leer y escribir
   (agenda, servicios, estilistas, clientes, sesión) y devuelve los
   mensajes a responder en un formato neutro (texto, botones, lista).
   Lo usan la función de Firebase (index.js) y el simulador del navegador.
   ===================================================================== */

/* ---------------- tiempo: Colombia (UTC-5, sin horario de verano) ---------------- */
const OFF_MIN = -5 * 60;
export const ahoraBog = ms => { const d = new Date(ms + OFF_MIN * 60000); return { fecha: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; };
export const sumarDias = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const dowDe = f => new Date(f + 'T12:00:00Z').getUTCDay();
export const inicioMs = (f, hhmm) => Date.parse(f + 'T' + hhmm + ':00Z') - OFF_MIN * 60000;
export const hm2min = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export const min2hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
export const horaTxt = m => { const h = Math.floor(m / 60), mm = m % 60; return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`; };
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_C = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_C = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const partes = f => { const [y, m, d] = f.split('-').map(Number); return { y, m, d }; };
/* 45 → "45 min", 60 → "1 hora", 135 → "2 h 15 min" */
export const durTxt = m => { m = Math.round(Number(m) || 0); const h = Math.floor(m / 60), r = m % 60; return !h ? `${r} min` : !r ? `${h} ${h === 1 ? 'hora' : 'horas'}` : `${h} h ${r} min`; };
export const diaLargo = f => { const p = partes(f); return `${DIAS[dowDe(f)]} ${p.d} de ${MESES[p.m - 1]}`; };
const diaCorto = f => { const p = partes(f); return `${DIAS_C[dowDe(f)]} ${p.d} ${MESES_C[p.m - 1]}`; };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
/* cumple 'MM-DD' contra una fecha 'AAAA-MM-DD'; el 29 de febrero cuenta el 1 de marzo en años no bisiestos */
export function esCumple(cumple, fecha) {
  if (!cumple || !fecha) return false;
  const md = fecha.slice(5), y = +fecha.slice(0, 4), bis = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return cumple === md || (cumple === '02-29' && !bis && md === '03-01');
}
export const money = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-CO').replace(/,/g, '.');
const corta = (s, n) => { s = String(s || ''); return s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…'; };

/* ---------------- texto ---------------- */
export const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim();
const plano = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const raiz = w => (w.length >= 5 ? w.replace(/(as|os|es|a|o|s)$/, '') : w);
const VACIAS = new Set('imperial en de del la las el los y o con para por mi mis me un una uno unos que quiero quisiera queria necesito hacer hacerme cita citas agendar agenda reservar a al se si no hola buenas buenos dias tardes noches porfa favor gracias tu su sus le lo es esta este ese esa hay tengo tiene puede puedo podria pueden mas muy bien media cuarto hasta hora horas atienden atender abren cierran donde ubicados'.split(' '));
const SINONIMOS = { manicure: 'mano', manicura: 'mano', mani: 'mano', pedicure: 'pies', pedicura: 'pies', pedi: 'pies', pedispa: 'pies', semipermanente: 'lumiere', semipermanentes: 'lumiere', tradicional: 'seda', convencional: 'seda',   /* en Imperial: Lumière = semipermanente, Seda = tradicional */ semi: 'lumiere', acrilica: 'acrilic', acrilicas: 'acrilic', depilar: 'depilacion', depilarme: 'depilacion', depilen: 'depilacion', cera: 'depilacion', encerar: 'depilacion', depilaciones: 'depilacion', pestanas: 'pestana', pestana: 'pestana', ceja: 'ceja', cejas: 'ceja', unas: 'unas', una: '', sets: 'set', set: 'set', spa: 'spa', masaje: 'masaj', masajes: 'masaj', mano: 'mano', manos: 'mano', pie: 'pies', pies: 'pies', hombre: 'hombr', hombres: 'hombr', caballero: 'hombr', caballeros: 'hombr', mujer: 'mujer', mujeres: 'mujer', dama: 'mujer', damas: 'mujer', cara: 'rostr', facial: 'facial', faciales: 'facial', intimo: 'intim', intima: 'intim', bikini: 'bikini' };
const tokens = s => norm(s).replace(/\bmedia piernas?\b/g, 'mediapierna').split(' ').filter(w => !VACIAS.has(w)).map(w => (w in SINONIMOS ? SINONIMOS[w] : raiz(w))).filter(w => w && !VACIAS.has(w));

/* ---------------- categorías "Grupo · Subgrupo" ---------------- */
export const grupoDe = c => String((c && c.nombre) || '').split(' · ')[0].trim();
export const subDe = c => { const i = String((c && c.nombre) || '').indexOf(' · '); return i < 0 ? '' : c.nombre.slice(i + 3).trim(); };
/* nombre del servicio como se le muestra al cliente: sin la marca y sin "(hombre)" cuando ya está en un grupo de hombre */
export const nomCliente = (nombre, cat) => { let n = String(nombre || '').replace(/\s*\bImperial\b/g, ''); if (/hombre/i.test(grupoDe(cat))) n = n.replace(/\s*\(hombre\)/i, ''); return n.replace(/\s+/g, ' ').trim(); };

/* ---------------- interpretar lo que escribe el cliente ---------------- */
export function interpretar(texto, ctx) {
  const t = ' ' + norm(texto) + ' ', p = ' ' + plano(texto) + ' ';
  const r = { intencion: null };
  if (/^\s*(menu|inicio|volver|empezar|comenzar|opciones)\s*$/.test(t)) r.intencion = 'menu';
  else if (/^\s*(cancelar|salir|chao|adios|no gracias|nada)\s*$/.test(t)) r.intencion = 'cancelar';
  else if (/ (asesor|asesora|humano|hablar con|una persona|alguien|atencion personal|llamar|llamenme) /.test(t)) r.intencion = 'humano';
  else if (/ (datos de pago|medios? de pago|(numero|datos) de (la )?cuenta|cuenta (de ahorros|corriente|bancaria|davivienda|bancolombia)|qr|llave|bre ?b|transfer\w*|consign\w*|como (te |les |le )?(pago|cancelo|consigno|transfiero)|donde (pago|consigno|transfiero)|a que cuenta) /.test(t)) r.intencion = 'pago';
  else if (/ (mis citas|mi cita|tengo cita|tengo una cita|cancelar (la|mi) cita|cambiar (la|mi) cita|mover (la|mi) cita|reprogramar) /.test(t)) r.intencion = 'mis';
  else if (/ (cita|agendar|agendame|agenda|reservar|reserva|turno|espacio|cupo|disponib|separar|apartar) /.test(t)) r.intencion = 'agendar';
  else if (/^\s*(hola|holi|buenas|buen dia|buenos dias|buenas tardes|buenas noches|hey|ola|saludos)\b/.test(t)) r.intencion = 'saludo';
  if (/^\s*(si|sii|dale|listo|ok|okay|confirmo|confirmar|de una|perfecto|claro|correcto)\s*$/.test(t)) r.si = true;
  if (/^\s*(no|nop|negativo)\s*$/.test(t)) r.no = true;

  /* estilista */
  if (ctx && ctx.estilistas) {
    for (const e of ctx.estilistas) { const n = norm(e.nombre).split(' ')[0]; if (n.length >= 3 && t.includes(' ' + n + ' ')) { r.estilistaId = e.id; break; } }
    if (!r.estilistaId && / (cualquiera|quien sea|el que este|la que este|quien este disponible|cualquier persona|me da igual|no importa) /.test(t)) r.estilistaId = '*';
  }
  /* servicio / categoría */
  if (ctx && ctx.servicios) {
    const mt = new Set(tokens(texto));
    if (mt.size) {
      let best = 0, cands = [], hits = new Set();
      for (const s of ctx.servicios) {
        const st = [...new Set(tokens(s.nombre))].filter(w => w.length >= 4 || w === 'set' || w === 'spa');
        const hit = st.filter(w => mt.has(w)), sc = hit.length;
        if (sc > best) { best = sc; cands = [[s.id, sc / st.length]]; hits = new Set(hit); } else if (sc && sc === best) { cands.push([s.id, sc / st.length]); hit.forEach(w => hits.add(w)); }
      }
      /* palabras de las categorías ("uñas", "depilación") son generales; "axilas", "bozo", "pies" dicen exactamente qué quiere */
      const catTok = new Set((ctx.categorias || []).flatMap(c => tokens(c.nombre)));
      const especifico = [...hits].some(w => !catTok.has(w));
      const nt = ' ' + t.trim() + ' ';
      const literal = ctx.servicios.filter(x => { const n = norm(x.nombre).replace(/ imperial /g, ' ').trim(); return n.length >= 4 && (nt.includes(' ' + norm(x.nombre) + ' ') || nt.replace(/ imperial /g, ' ').includes(' ' + n + ' ')); }).sort((a, b) => norm(b.nombre).length - norm(a.nombre).length);
      const exactos = cands.filter(c => c[1] === 1);
      if (best) { r.servicios = cands.sort((a, b) => b[1] - a[1]).map(c => c[0]); if (exactos.length === 1 && (best >= 2 || cands.length === 1)) { r.servicios = [exactos[0][0]]; r.servicioSeguro = true; } }
      if (literal.length && new Set(tokens(literal[0].nombre)).size >= best) { r.servicios = [literal[0].id]; r.servicioSeguro = true; }
      let bc = 0, top = [];
      for (const c of ctx.categorias || []) {
        const ct = [...new Set(tokens(c.nombre))].filter(w => w.length >= 4 || w === 'set');
        const sc = ct.filter(w => mt.has(w)).length;
        if (sc > bc) { bc = sc; top = [c]; } else if (sc && sc === bc) top.push(c);
      }
      let cat = null;
      if (top.length === 1) cat = top[0].id;
      else if (top.length > 1) {
        /* empate: gana la que lo dice en su subcategoría ("cejas" → Cejas y pestañas · Cejas) */
        const subSc = c => [...new Set(tokens(subDe(c)))].filter(w => mt.has(w)).length, ms = Math.max(...top.map(subSc));
        let t2 = top.filter(c => subSc(c) === ms);
        if (t2.length > 1 && !mt.has('hombr')) { const m2 = t2.filter(c => !/hombre/i.test(c.nombre)); if (m2.length === 1) t2 = m2; }   /* mujer y hombre empatados: la de mujer */
        const gt = new Set(tokens(grupoDe(top[0]))), grupoEntero = [...new Set(top.map(grupoDe))].length === 1 && [...gt].every(w => mt.has(w)) && [...mt].filter(w => catTok.has(w)).every(w => gt.has(w));   /* dijo "uñas": todo el grupo, no una subcategoría */
        if (ms > 0 && t2.length === 1 && !grupoEntero) cat = t2[0].id;
        else { const gs = [...new Set(top.map(grupoDe))]; if (gs.length === 1) r.grupo = gs[0]; else r.grupos = gs; }
      }
      if (cat) r.categoriaId = cat;
      if (cat && r.servicios && !r.servicioSeguro && best === 1) { const enC = ctx.servicios.filter(x => x.categoriaId === cat).map(x => x.id); if (enC.length <= 5) r.servicios = [...new Set([...enC, ...r.servicios])]; }   /* categoría grande ("bikini"): solo los que lo dicen */
      else if (cat && r.servicios && !r.servicioSeguro) r.servicios = [...new Set([...r.servicios, ...ctx.servicios.filter(x => x.categoriaId === cat && tokens(x.nombre).some(w => mt.has(w))).map(x => x.id)])];   /* "limpieza facial": todas las limpiezas */
      /* "uñas", "depilación": mejor mostrar el grupo que un servicio suelto que tenga esa palabra */
      if ((r.grupo || r.grupos) && !r.servicioSeguro && best <= 1 && !especifico) delete r.servicios;
      else if (r.grupo && r.servicios && !r.servicioSeguro) {   /* "depilación de axilas": solo los de axilas de ese grupo */
        const gc = id => { const x = ctx.servicios.find(z => z.id === id), c = x && (ctx.categorias || []).find(k => k.id === x.categoriaId); return grupoDe(c); };
        const f = r.servicios.filter(id => gc(id) === r.grupo); if (f.length) { r.servicios = f; delete r.grupo; }
      }
      /* si no dijo "hombre", primero los de mujer */
      if (r.servicios && r.servicios.length > 1 && !mt.has('hombr')) { const esH = id => /hombre/.test(norm((ctx.servicios.find(z => z.id === id) || {}).nombre) + ' ' + norm(((ctx.categorias || []).find(k => k.id === (ctx.servicios.find(z => z.id === id) || {}).categoriaId) || {}).nombre)); r.servicios = [...r.servicios.filter(id => !esH(id)), ...r.servicios.filter(esH)]; }
      if (cat && bc >= 2 && !r.servicioSeguro) delete r.servicios;
      /* el mismo servicio para mujer y para hombre: si no dijo cuál, se le muestran los dos */
      if (r.servicioSeguro && r.servicios.length === 1) {
        const base = x => norm(x.nombre).replace(/ imperial /g, ' ').replace(/ ?hombre$/, '').trim();
        const elegido = ctx.servicios.find(x => x.id === r.servicios[0]);
        const gemelos = elegido ? ctx.servicios.filter(x => base(x) === base(elegido)) : [];
        const enCat = cat ? gemelos.filter(x => x.categoriaId === cat) : [];
        if (enCat.length === 1) r.servicios = [enCat[0].id];   /* "keratina cabello largo": el de la categoría que nombró */
        else if (gemelos.length > 1) {
          const h = mt.has('hombr'), m = mt.has('mujer');
          const pref = gemelos.filter(x => (/hombre/.test(norm(x.nombre)) ? h : m));
          if ((h || m) && pref.length === 1) r.servicios = [pref[0].id];
          else { r.servicios = gemelos.map(x => x.id); r.servicioSeguro = false; }
        }
      }
    }
  }
  /* franja del día */
  if (/ (en|por|de|esta) la manana | temprano /.test(t)) r.franja = 'manana';
  else if (/ (en|por|de|esta) la tarde | tardecita /.test(t) || / tarde /.test(t) && !/ mas tarde /.test(t)) r.franja = 'tarde';
  else if (/ noche /.test(t)) r.franja = 'noche';
  /* día */
  const hoy = ctx && ctx.hoy;
  if (hoy) {
    let f = null;
    const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const mm = t.match(/ (\d{1,2}) de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre) /);
    const sl = p.match(/(?:^|[^\d:])(\d{1,2})\/(\d{1,2})(?!\d)/);
    const el = t.match(/ (?:el|este|para el|dia|lunes|martes|miercoles|jueves|viernes|sabado|domingo) (\d{1,2}) (?!(?:am|pm|de la|y media|y cuarto|horas?) )/);
    let d = null, m = null;
    if (mm) { d = +mm[1]; m = MES.indexOf(mm[2].replace('setiembre', 'septiembre')) + 1; }
    else if (sl) { d = +sl[1]; m = +sl[2]; }
    else if (el && !new RegExp(' (a las|las|alas) ' + el[1] + ' ').test(t)) d = +el[1];
    if (d && d >= 1 && d <= 31) {
      const h = partes(hoy); let y = h.y; if (!m) { m = h.m; if (d < h.d) m++; } else if (m < h.m || (m === h.m && d < h.d)) y++;
      if (m > 12) { m = 1; y++; }
      const cand = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (m >= 1 && m <= 12 && sumarDias(cand, 0) === cand) f = cand;
    }
    if (!f) {
      if (/ pasado manana /.test(t)) f = sumarDias(hoy, 2);
      else if (/ hoy /.test(t)) f = hoy;
      else if (/ manana /.test(t.replace(/ (la|esta) manana /g, ' lamanana '))) f = sumarDias(hoy, 1);
    }
    if (!f) {
      const ds = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
      for (let i = 0; i < 7; i++) if (t.includes(' ' + ds[i] + ' ')) { const add = (i - dowDe(hoy) + 7) % 7; f = sumarDias(hoy, add); if (/ (proximo|siguiente|que viene) /.test(t) && add === 0) f = sumarDias(hoy, 7); break; }
    }
    if (f) r.fecha = f;
  }
  /* hora */
  let h = null, mi = 0, mer = null;
  const pm = p.replace(/\s+/g, ' ');
  let mt;
  if (/medio ?dia/.test(pm)) { h = 12; mer = 'pm'; }
  else if ((mt = pm.match(/\b(\d{1,2})[:.h](\d{2})\s*(a\.? ?m\.?|p\.? ?m\.?)?/))) { h = +mt[1]; mi = +mt[2]; mer = mt[3] ? (mt[3][0] === 'p' ? 'pm' : 'am') : null; }
  else if ((mt = pm.match(/\b(\d{1,2})\s*(am|pm|a\. ?m\.?|p\. ?m\.?)(?![a-z])/))) { h = +mt[1]; mer = mt[2][0] === 'p' ? 'pm' : 'am'; }
  else if ((mt = pm.match(/\b(?:a las|alas|las|tipo|a eso de las|despues de las|sobre las)\s+(\d{1,2})(?:\s*y\s*(media|cuarto|\d{1,2}))?/))) { h = +mt[1]; mi = mt[2] === 'media' ? 30 : mt[2] === 'cuarto' ? 15 : mt[2] ? +mt[2] : 0; }
  else if ((mt = pm.match(/\b(\d{1,2})(?:\s*y\s*(media|cuarto))?\s+de la (manana|tarde|noche)/))) { h = +mt[1]; mi = mt[2] === 'media' ? 30 : mt[2] === 'cuarto' ? 15 : 0; mer = mt[3] === 'manana' ? 'am' : 'pm'; }
  if (h != null && h <= 23 && mi < 60) {
    if (!mer) { if (/de la (tarde|noche)/.test(pm)) mer = 'pm'; else if (/de la manana/.test(pm)) mer = 'am'; }
    if (mer === 'pm' && h < 12) h += 12; else if (mer === 'am' && h === 12) h = 0;
    else if (!mer && h >= 1 && h <= 7) h += 12;
    r.hora = h * 60 + mi;
  }
  return r;
}

/* ---------------- disponibilidad ---------------- */
const ocupa = c => c && c.origen !== 'llegada' && !['cancelada', 'noasistio'].includes(c.estado);
/* tiempo de espera (tintes, colorimetría): la cita guarda "huecos" en minutos desde que empieza;
   en esos ratos la estilista queda libre y se le puede agendar otra cita */
export function huecosDe(servs) {
  const out = []; let t = 0;
  (servs || []).forEach(s => { const e = s && s.espera, d = Number(s && s.duracion) || 30; if (e && Number(e.dura) > 0) { const a = t + Math.max(0, Number(e.desde) || 0), b = Math.min(t + d, a + Number(e.dura)); if (b > a) out.push([a, b]); } t += d; });
  return out;
}
export function tramos(ini, dur, huecos) {
  let tr = [[ini, ini + dur]];
  (huecos || []).forEach(([a, b]) => { const A = ini + a, B = ini + b; tr = tr.flatMap(([x, y]) => (B <= x || A >= y) ? [[x, y]] : [[x, A], [B, y]].filter(([p, q]) => q > p)); });
  return tr;
}
const tramosDe = c => tramos(hm2min(c.hora), Number(c.duracion) || 30, c.huecos);
/* L: minutos de limpieza del puesto después de cada cita (cfg.limpiezaMin) */
const cruza = (c, ini, fin, huecos, L = 0) => { const mios = tramos(ini, fin - ini, huecos), suyos = tramosDe(c); return mios.some(([a, b]) => suyos.some(([x, y]) => a < y + L && x < b + L)); };
export function estaLibre(estId, fecha, ini, dur, citas, huecos, L = 0) { return !citas.some(c => ocupa(c) && c.fecha === fecha && c.estilistaId === estId && cruza(c, ini, ini + dur, huecos, L)); }

export function reglas(cfg) {
  const ap = hm2min(cfg.horaApertura || '08:00'), ci = Math.max(hm2min(cfg.horaCierre || '20:00'), ap + 60);
  return {
    ap, ci, paso: Number(cfg.intervaloAgenda) || 30,
    dias: Array.isArray(cfg.diasAtencion) && cfg.diasAtencion.length ? cfg.diasAtencion.map(Number) : [1, 2, 3, 4, 5, 6],
    cerrados: new Set(Array.isArray(cfg.diasCerrados) ? cfg.diasCerrados : []),
    anticipacion: cfg.waAnticipacion != null ? Number(cfg.waAnticipacion) : 60,
    diasMax: Number(cfg.waDiasMax) || 14,
    limpieza: Number(cfg.limpiezaMin) || 0, ocupMax: Number(cfg.ocupacionMax) || 0,
  };
}
export const abre = (R, fecha) => R.dias.includes(dowDe(fecha)) && !R.cerrados.has(fecha);

/* horas libres de un día: [{min, estId}] (estId '*' = escoger quien esté libre) */
export function horasLibres({ fecha, dur, estId, R, ests, citas, ahora, huecos }) {
  if (!abre(R, fecha)) return [];
  const out = [], delDia = citas.filter(c => ocupa(c) && c.fecha === fecha);
  const carga = id => delDia.filter(c => c.estilistaId === id).length, L = R.limpieza || 0;
  /* ocupación sana: con tope (ej. 80 %), a esa experta no se le ofrecen más horas ese día */
  const tope = id => !R.ocupMax || delDia.filter(c => c.estilistaId === id).reduce((n, c) => n + (Number(c.duracion) || 30), 0) + dur <= (R.ci - R.ap) * R.ocupMax / 100;
  for (let m = R.ap; m + dur <= R.ci; m += R.paso) {
    if (fecha < ahora.fecha || (fecha === ahora.fecha && m < ahora.min + R.anticipacion)) continue;
    if (estId && estId !== '*') { if (tope(estId) && estaLibre(estId, fecha, m, dur, delDia, huecos, L)) out.push({ min: m, estId }); continue; }
    const libres = ests.filter(e => tope(e.id) && estaLibre(e.id, fecha, m, dur, delDia, huecos, L));
    const sinAsignar = delDia.filter(c => (!c.estilistaId || !ests.some(e => e.id === c.estilistaId)) && cruza(c, m, m + dur, huecos)).length;
    if (libres.length > sinAsignar) { libres.sort((a, b) => carga(a.id) - carga(b.id) || (a.orden ?? 99) - (b.orden ?? 99)); out.push({ min: m, estId: libres[0].id }); }
  }
  return out;
}
const enFranja = (m, fr) => !fr || (fr === 'manana' ? m < 720 : fr === 'tarde' ? m >= 720 && m < 1080 : m >= 1080);

/* ---------------- textos que el salón puede cambiar en Ajustes → WhatsApp ---------------- */
export const POLITICA_BASE = '📋 *Políticas de {negocio}*\n• Si no puedes venir, avísanos con al menos 3 horas de anticipación (escribe *mis citas*).\n• Si llegas más de 15 minutos tarde, puede que tengamos que mover tu cita.\n• Si faltas dos veces sin avisar, para volver a agendar te pediremos un abono.\nGracias por entender 💗';
export const GRABACION_VIEJA = '🎥 A veces grabamos los servicios para mostrar nuestro trabajo en redes. *Nunca mostramos tu cara.* ¿Nos autorizas a grabar el tuyo?';
export const GRABACION_ANTES = '🎥 A veces grabamos o tomamos fotos de los servicios para mostrar nuestro trabajo en redes. En uñas y pies solo salen tus manos o tus pies; en cabello, cejas o maquillaje puede salir tu rostro. ¿Nos autorizas a grabar tu servicio?';
export const GRABACION_BASE = '🎥 A veces grabamos o tomamos fotos de los servicios para mostrar nuestro trabajo en redes. En uñas y pies solo salen tus manos o tus pies; en cabello, cejas o maquillaje puede salir el perfil de tu rostro. ¿Nos autorizas a grabar tu servicio?';
export const textoGrab = cfg => { const t = String(((cfg && cfg.grabacion) || {}).texto || '').trim(); return !t || t === GRABACION_VIEJA || t === GRABACION_ANTES ? GRABACION_BASE : t; };
/* de qué red llega cada cliente: anuncio de Meta (referral), link con código o la respuesta a "¿cómo nos conociste?" */
export const ORIGENES = [['instagram', 'Instagram', /\binstagram\b|\binsta\b|[(\[]ig[)\]]/i], ['tiktok', 'TikTok', /tik ?tok|[(\[]tt[)\]]/i], ['facebook', 'Facebook', /\bfacebook\b|[(\[]fb[)\]]/i], ['google', 'Google / Maps', /\bgoogle\b|\bmaps\b|[(\[]gm[)\]]/i], ['web', 'Página web', /p[aá]gina web|[(\[]web[)\]]/i], ['qr', 'Volante o QR', /[(\[]qr[)\]]|\bvolante\b/i]];
export function origenDe(entrada) {
  const r = entrada && entrada.referral;
  if (r) { const url = r.sourceUrl || r.source_url || '', tipo = r.sourceType || r.source_type || ''; return { red: /instagram/i.test(url) ? 'Instagram' : /facebook|fb\.(me|com)/i.test(url) ? 'Facebook' : 'Anuncio de Meta', como: tipo === 'ad' ? 'anuncio' : 'publicación', detalle: String(r.headline || '').slice(0, 120), url: String(url).slice(0, 300) }; }
  const t = String((entrada && entrada.texto) || ''); const m = ORIGENES.find(([, , re]) => re.test(t));
  return m ? { red: m[1], como: 'link' } : null;
}
const ORIGEN_OPC = [['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['facebook', 'Facebook'], ['google', 'Google / Maps'], ['recomendado', 'Me recomendaron'], ['paso', 'Pasé por el salón'], ['otro', 'Otro']];
/* ---------------- mensajes ---------------- */
const txt = texto => ({ tipo: 'texto', texto });
const botones = (texto, bs, pie) => ({ tipo: 'botones', texto, botones: bs.slice(0, 3).map(([id, titulo]) => ({ id, titulo: corta(titulo, 20) })), ...(pie ? { pie } : {}) });
const fila = f => ({ id: f.id, titulo: corta(f.titulo, 24), ...(f.desc ? { desc: corta(f.desc, 72) } : {}) });
const lista = (texto, boton, filas, titulo = 'Opciones', pie) => ({ tipo: 'lista', texto, boton: corta(boton, 20), secciones: [{ titulo: corta(titulo, 24), filas: filas.slice(0, 10).map(fila) }], ...(pie ? { pie } : {}) });
/* lista con varias secciones ([[titulo, filas], …]); WhatsApp deja máximo 10 filas en total */
const listaSec = (texto, boton, secs) => { let quedan = 10; return { tipo: 'lista', texto, boton: corta(boton, 20), secciones: secs.filter(([, f]) => f.length).map(([t, f]) => { const x = f.slice(0, quedan); quedan -= x.length; return { titulo: corta(t, 24), filas: x.map(fila) }; }).filter(z => z.filas.length) }; };
const VOLVER = (id, desc) => ({ id: 'bk:' + id, titulo: '⬅️ Volver', ...(desc ? { desc } : {}) });
/* vitrina: cómo se le muestran las categorías a la clienta (cada categoría del catálogo cae en la primera que le encaje) */
export const VITRINA = [
  { id: 'barberia', n: 'Barbería', e: '💈', re: /barber|barba|caballer/i },
  { id: 'unas', n: 'Uñas', e: '💅', re: /uñ|\bunas|mani|pedi|nail/i },
  { id: 'maquillaje', n: 'Maquillaje', e: '💄', re: /maquill|ceja|pesta|mirada|lifting/i },
  { id: 'spa', n: 'Spa', e: '🧖‍♀️', re: /spa|facial|masaj|corporal|depil|cera|relaj|rostro|piel|reduct/i },
  { id: 'peluqueria', n: 'Peluquería', e: '💇🏻‍♀️', re: /cabell|pelo|peluq|corte|color|tinte|keratin|cepill|peinad|alis/i },
];
const ORDEN_VIT = ['peluqueria', 'spa', 'barberia', 'unas', 'maquillaje'];   /* el orden en que la ve la clienta */
/* emoji de cada grupo para la línea de servicios del saludo */
const EMOJI_GRUPO = [[/uñ|unas|mani|pedi/i, '💅'], [/facial|rostro|piel|cara/i, '🌿'], [/corporal|cuerpo|masaj|reduct/i, '🌸'], [/spa|relaj/i, '✨'], [/barber|hombre|caballer/i, '💈'], [/cabell|pelo|peluq|corte|color|tinte|keratin/i, '💇'], [/pesta|ceja|mirada/i, '👁️'], [/depil|cera|laser/i, '🪒'], [/maquill/i, '💄']];
const emojiGrupo = n => (EMOJI_GRUPO.find(([re]) => re.test(n)) || [, '✨'])[1];
/* primero se le pregunta qué se quiere hacer y solo se le muestran esos servicios (cfg.waPreguntar = false vuelve a la lista de siempre) */
export const PREGUNTA_SERV = '¿Qué servicio te quieres hacer? Escríbemelo y te muestro las opciones y los horarios libres 🗓️\n_Por ejemplo: uñas, keratina, limpieza facial, depilación de axilas o pestañas._';
export const BIENVENIDA_IMPERIAL = '¡Hola! Te saluda *{asistente}*, asistente virtual 💁🏻‍♀️\nTe damos la bienvenida a *{negocio}*, estamos ubicados en Barranquilla - Sector Prado ✨\nGracias por escribirnos 💖\n\nPara agendar tu cita confírmanos qué servicio deseas realizarte y te ayudamos a elegir el día y la hora 🗓️\n\n¿Qué desearías reservar? 👇';
export const BIENVENIDA = '¡Hola! 👋\nTe damos la bienvenida a *{negocio}* ✨\n\nGracias por escribirnos 💖\n\nTe ayudamos a agendar tu cita y a elegir el día y la hora 🗓️\n\nNuestros servicios: {servicios}\n\n¿Qué deseas reservar? 👇';
/* el texto de cfg.waBienvenida (o el de siempre) con {negocio}, {servicios} y {asistente}; si ya sabemos el nombre: "¡Hola, Ana!" */
export function bienvenida({ cfg, negocio, nombre, grupos }) {
  const asis = String((cfg && cfg.asistenteNombre) || '').trim();
  let t = String((cfg && cfg.waBienvenida) || '').trim() || BIENVENIDA;
  t = t.replace(/\{negocio\}/g, negocio).replace(/\{servicios\}/g, (grupos || []).map(n => emojiGrupo(n) + ' ' + n).join(' · ')).replace(/\{asistente\}/g, asis || 'la asistente virtual');
  if (nombre) t = t.replace(/^¡Hola!/, `¡Hola, ${nombre}!`);
  if (asis && !(cfg && cfg.waBienvenida) ) t = t.replace(/\n/, `\nSoy *${asis}*, la asistente virtual. `);
  return t.slice(0, 1024);
}
const MENU_BTNS = [['m:agendar', '📅 Agendar cita'], ['m:mis', '🗓️ Mis citas'], ['m:humano', '💬 Atención personal']];
/* páginas de 10 filas: las de la lista, "ver más" si hace falta y al final las fijas (ej. ⬅️ Volver) */
function paginar(items, pag, idMas, titMas, fijas = []) {
  const cabe = 10 - fijas.length, tot = items.length;
  if (pag === 0 && tot <= cabe) return [...items, ...fijas];
  const por = cabe - 1, ini = pag * por, corte = items.slice(ini, ini + por);
  if (ini + por < tot) corte.push({ id: idMas + (pag + 1), titulo: titMas, desc: `Ver ${Math.min(por, tot - ini - por)} más` });
  return [...corte, ...fijas];
}

/* ---------------- el asistente ---------------- */
const SESION_MIN = 45;           /* minutos sin escribir para empezar de cero */
/* horario en que una persona del equipo contesta por WhatsApp (fuera de él, el asistente se excusa y queda el aviso para el día siguiente) */
export function horarioAsesor(cfg, ahoraMs) {
  const a = ahoraBog(ahoraMs), desde = hm2min(cfg.asesorDesde || cfg.horaApertura || '08:00'), hasta = hm2min(cfg.asesorHasta || '18:30');
  const dias = Array.isArray(cfg.diasAtencion) && cfg.diasAtencion.length ? cfg.diasAtencion.map(Number) : [1, 2, 3, 4, 5, 6];
  const abierto = dias.includes(dowDe(a.fecha)) && a.min >= desde && a.min < hasta;
  let f = a.fecha; if (!(dias.includes(dowDe(f)) && a.min < desde)) { f = sumarDias(f, 1); for (let k = 0; k < 7 && !dias.includes(dowDe(f)); k++) f = sumarDias(f, 1); }
  const cuando = f === a.fecha ? 'hoy' : f === sumarDias(a.fecha, 1) ? 'mañana' : 'el ' + DIAS[dowDe(f)];
  return { abierto, desde, hasta, cuando, txtHorario: `de ${horaTxt(desde)} a ${horaTxt(hasta)}` };
}
const HUMANO_MIN = 120;          /* minutos que el asistente se calla cuando no entendió y le pasó la conversación al equipo */
const HUMANO_H = 24;             /* horas que se calla cuando la clienta pide atención personal (cfg.waHumanoHoras); vuelve si escribe "menú" */
const PAUSA_H = 24;              /* horas que se calla en un chat cuando alguien del salón contesta desde el celular (cfg.waPausaHoras) */
/* clienta fiel: desde cuántas visitas la atiende recepción en persona y el asistente no le escribe (0 = apagado; por defecto 2) */
/* minutos que se espera a recepción con una clienta fiel antes de que conteste el asistente (29 dic; 0 = nunca) */
export const fielEspera = cfg => { const f = (cfg && cfg.waFiel) || {}; return f.esperaMin == null ? 10 : Math.max(0, Number(f.esperaMin) || 0); };
export const fielMin = cfg => { const f = (cfg && cfg.waFiel) || {}; return f.activo === false ? 0 : Math.max(0, Number(f.visitas ?? 2) || 0); };
export const pausaMs = cfg => (Number(cfg && cfg.waPausaHoras) > 0 ? Number(cfg.waPausaHoras) : PAUSA_H) * 3600000;
/* "gracias", "ok", "listo", un emoji…: no piden nada, así que el asistente no contesta (salvo en medio de una reserva) */
/* "no entiendo", "cómo así": la clienta se perdió; se le explica en vez de mandarle otra vez la bienvenida */
const PRECIO_RE = /\b(precio|precios|cuanto (vale|cuesta|sale|cobran)|valor|costo|que vale)\b/;
const CONFUSO_RE = /^(no (te |le |les )?(entiendo|entendi|comprendo)( nada)?|como asi|como es eso|que es eso|explicame( mejor)?|no se como|no se que hacer|que hago|y entonces|que)$/;
export function esCortesia(texto) {
  const t = norm(texto);
  if (!t) return true;                                         /* solo emojis o signos */
  if (t.length > 70 || / (cita|agend|reserv|turno|cupo|precio|cuanto|valor|cancel|cambiar|hora|dia|manana|hoy) /.test(' ' + t + ' ')) return false;
  return /^((muchas|mil|muchisimas|super) )?gracias\b/.test(t) || /^(ok|okay|okey|oki|okis|listo|lista|dale|bueno|buenisimo|perfecto|genial|super|vale|bien|entendido|entendida|de nada|igualmente|con gusto|amen|bendiciones|feliz (dia|tarde|noche)|que (dios|estes)|j[aesj]{2,}|ja)\b/.test(t);
}
/* abono para apartar la cita por WhatsApp (cfg.waAbono = { activo, pct }); por defecto 30 % */
/* datos para pagar (Ajustes → WhatsApp → Datos de pago): cuenta, llave y otros; el QR va aparte como foto */
export const pagoTexto = cfg => {
  const p = (cfg && cfg.pago) || {}, l = [];
  if (p.numero) l.push(`🏦 *${p.banco || 'Banco'}*${p.tipo ? ' · cuenta de ' + String(p.tipo).toLowerCase() : ''}\nNº *${p.numero}*${p.titular ? '\nA nombre de ' + p.titular : ''}`);
  if (p.llave) l.push(`🔑 Llave${/bre/i.test(p.llave) ? '' : ' Bre-B'}: *${p.llave}*`);
  if (p.otros) l.push(String(p.otros).trim());
  const viejo = String(((cfg && cfg.waAbono) || {}).pago || '').trim();
  if (!l.length && viejo) l.push(viejo);
  return l.join('\n\n');
};
export const hayPago = cfg => !!(pagoTexto(cfg) || (cfg && cfg.pago && cfg.pago.qrV));
export const abonoDe = (cfg, fecha) => { const a = (cfg && cfg.waAbono) || {}, desde = String(a.desde || ''); return { activo: a.activo !== false && !(desde && fecha && fecha < desde), desde, pct: Number(a.pct) > 0 ? Math.min(100, Number(a.pct)) : 30, pago: pagoTexto(cfg) }; };
export const valorAbono = (total, pct) => Math.ceil((Number(total) || 0) * pct / 100 / 1000) * 1000;   /* redondeado a los mil de arriba */
const SIN_RESPUESTA = new Set(['reaction', 'sticker', 'system', 'unsupported', 'ephemeral', 'unknown', 'request_welcome']);   /* no se contestan nunca */

/* textos de los mensajes automáticos del celular del salón (anuncios, bienvenida, ausencia) */
const ECO_SEG = 20;
const ECO_AUTO = /saludo automatico|gracias por (escribir|escribirnos|comunicarte|contactarnos)|en este momento no (estamos|podemos)|fuera (del|de) horario|te responderemos (pronto|lo antes)|bienvenid[oa]s? a |feliz navidad|estamos cerrad|nos pondremos en contacto|(pronto|en breve) te (respond|contest|atend|escrib)/;
/* preguntas que el asistente contesta solo, a cualquier hora: dónde quedamos y el horario */
/* "¿dónde quedan?" escrito como sea: con errores (dnd, dode, direcion, ubicasion), abreviado (la ubi, la dire) o con otras palabras
   (cómo llego, tienen local, en qué parte, por dónde es, mándame el pin). Lo que no reconoce aquí lo decide la IA (faqDe en atender) */
const DONDE = '(donde|dnd|dnde|dond|dode|onde|adonde|a donde|en donde|en dnd|por donde|pa donde|para donde)';
const UBIC_RE = new RegExp('\\b(' + [
  'ubicad[oa]s?', 'ubica?c+i?on(es)?', 'ubicasion', 'ubicacio', 'ubicaicon', 'localizacion', 'locacion', 'geolocalizacion',
  'dire?c+i?on', 'dirr?ec+i?on', 'direcsion', 'direcion', 'direcicon', 'direcc?ion', 'dirreccion',
  '(la|tu|su|me pasas la|pasame la|mandame la|regalame la|me das la|dame la|me envias la|enviame la) (dire|ubi)',
  'como (llego|llegar|llegamos|llega|se llega|hago para llegar|les llego|los encuentro)',
  'parqueadero', 'parqueo', 'mapa', 'maps', 'waze', 'pin de', 'el pin', 'link de (la )?ubicacion',
  '(en )?(que|cual|q) (ciudad|barrio|sector|zona|direccion)', '(en )?(que|q) parte (estan|esta|queda|quedan|es|son|los encuentro)',
  'tienen (local|sede|sedes|otra sede|mas sedes|alguna sede|punto fisico|local fisico)', 'local fisico', 'punto fisico', '(cual|que) sede',
  DONDE + ' (estan|esta ubicad\\w*|quedan|queda|qedan|keda|kedan|se ubican|ubicados|los encuentro|las encuentro|los consigo|los ubico|se encuentran|atienden|trabajan|es el local|es el salon|es el sitio|es el lugar|es la cita|es que (quedan|estan|queda)|me toca ir|tengo que ir|debo ir|llego|voy|es eso|es)',
  DONDE + ' (esta|es) (el|la|su) (salon|local|sitio|lugar|negocio|estudio|peluqueria|spa|tienda|centro)',
].join('|') + ')\\b');
const PREGUNTA_RE = /^(y |hola |buenas |oye |disculpa |una pregunta )?(donde|dnd|dode|onde|adonde|como|cual|cuales|en que|en q|a que|hasta|que hora|por donde|por que lado|de que lado|tienen|hay|ustedes)\b/;
const HORA_RE = /\b(horario|horarios)\b|\b(a )?que hora (abren|cierran|atienden|abre|cierra|trabajan)\b|\bhasta que hora\b|\b(abren|atienden|trabajan|abre) (hoy|manana|los domingos|el domingo|domingos?|festivos?|los festivos|sabados?|el sabado|los sabados)\b/;
export function preguntaFrecuente(texto) { const t = norm(texto).replace(/\bq\b/g, 'que').replace(/\s+/g, ' '); if (UBIC_RE.test(t) && HORA_RE.test(t)) return 'ambos'; if (UBIC_RE.test(t)) return 'ubicacion'; if (HORA_RE.test(t)) return 'horario'; return null; }
const DIAS_TXT = d => { const s = [...new Set(d.map(Number))].sort(); if (s.length === 7) return 'todos los días'; if (s.join() === '1,2,3,4,5,6') return 'de lunes a sábado'; if (s.join() === '1,2,3,4,5') return 'de lunes a viernes'; return s.map(x => DIAS[x]).join(', '); };
/* link de Google Maps: el que puso el salón (cfg.waMapa) o uno armado con la dirección ("Carrera 52 #75-149, Barranquilla") */
export const mapaDe = cfg => {
  const m = String((cfg && cfg.waMapa) || '').trim(); if (m) return m;
  const dir = String((cfg && cfg.direccion) || '').trim(); if (!dir) return '';
  const calle = dir.split(' · ')[0].replace(/,?\s*(frente|al lado|diagonal|cerca|junto|entrada)\b.*$/i, '').replace(/\(.*?\)/g, '').trim();
  const ciudad = (dir.match(/\b(Barranquilla|Bogot[aá]|Medell[ií]n|Cali|Cartagena|Santa Marta|Soledad|Puerto Colombia|Bucaramanga|Pereira|Manizales|C[uú]cuta|Monter[ií]a|Sincelejo|Valledupar|Riohacha)\b/i) || [])[0] || String((cfg && cfg.ciudad) || 'Barranquilla');
  return calle ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(calle + ', ' + ciudad + ', Colombia') : '';
};
export function respuestaFrecuente(k, cfg) {
  const R = reglas(cfg), dir = String((cfg && cfg.direccion) || '').trim();
  if (k === 'ambos') return respuestaFrecuente('ubicacion', cfg) + '\n' + respuestaFrecuente('horario', cfg);
  if (k === 'ubicacion') { const m = mapaDe(cfg); return `📍 Estamos en *${dir || 'Barranquilla'}*${m ? '\n🗺️ Cómo llegar: ' + m : ''}`; }
  return `🕘 Atendemos ${DIAS_TXT(R.dias)} de ${horaTxt(R.ap)} a ${horaTxt(R.ci)}\n\nPor aquí puedes agendar a cualquier hora, también de noche 🌙`;
}
/* un mensaje "enlatado" (saludo del anuncio, bienvenida, ausencia) es largo; lo que escribe una persona del salón casi nunca */
const ECO_LARGO = 60;
export const pareceEnlatado = texto => String(texto || '').trim().length >= ECO_LARGO;
/* ¿el mensaje que salió del celular del salón es automático (no calla al asistente)?
   El celular solo manda solo: el mensaje de bienvenida (primer mensaje de la clienta o después de 14 días sin escribir),
   el de ausencia (fuera del horario) y el saludo de un anuncio (llega antes del primer mensaje). Por eso es automático si:
   - es uno de los textos automáticos que el salón anotó (cfg.waEcosAuto), o
   - trae frases de bienvenida/ausencia y el chat estaba quieto (el saludo del anuncio llega antes que la clienta), o
   - era el primer mensaje de la clienta o es fuera del horario, y salió al instante (ECO_INSTANTE) o trae frases de
     bienvenida/ausencia y salió segundos después (ECO_SEG). Un mensaje largo sin esas frases (una presentación
     "Mucho gusto, mi nombre es…") es una persona.
   Con la conversación andando y en horario, TODO lo que sale del celular es una persona del salón (un "Buen día"
   escrito mientras la clienta tocaba botones, una presentación larga, una respuesta rápida "/hola"…): el asistente se calla. */
const ECO_INSTANTE = 6, PRIMER_DIAS = 14;
export const fueraDeHorario = (cfg, ahoraMs) => { const R = reglas(cfg || {}), a = ahoraBog(ahoraMs); return !R.dias.includes(dowDe(a.fecha)) || R.cerrados.has(a.fecha) || a.min < R.ap || a.min >= R.ci; };
export const esEcoAutomatico = (entrada, s, cfg, ahoraMs) => {
  if (ecoConfigurado(entrada.texto, cfg)) return true;
  /* la clienta llegó desde un anuncio (referral): lo que sale del celular enseguida es el saludo del anuncio, no una persona (25 dic) */
  if (s && s.refEn && (ahoraMs - s.refEn < 30000 || (s.refPrimero && ahoraMs - s.refEn < 120000))) return true;
  const hace = s && s.ultEntrada ? ahoraMs - s.ultEntrada : Infinity;
  const frase = ECO_AUTO.test(norm(entrada.texto));
  if (hace > 30 * 60000) return frase;                    /* chat quieto: solo el saludo del anuncio */
  const primero = !s.entradaAnt || s.ultEntrada - s.entradaAnt > PRIMER_DIAS * 86400000;
  if (!primero && !fueraDeHorario(cfg, s.ultEntrada)) return false;   /* conversación andando en horario: es una persona */
  return hace < ECO_INSTANTE * 1000 || (hace < ECO_SEG * 1000 && frase);
};
const ecoConfigurado = (texto, cfg) => { const t = norm(texto); if (!t) return false; return ((cfg && cfg.waEcosAuto) || []).some(x => { const n = norm(x); return n.length >= 6 && t.includes(n); }); };
export const ecoAutomatico = (texto, cfg) => { const t = norm(texto); return !!t && (ECO_AUTO.test(t) || ecoConfigurado(texto, cfg)); };
export async function atender({ store, entrada, ahoraMs = Date.now() }) {
  const ahora = ahoraBog(ahoraMs);
  const tel = String(entrada.tel || '').replace(/\D/g, '');
  const tel10 = tel.slice(-10);
  /* clienta de otro país (+1, +58, +34…): se guarda el número completo para que el recordatorio le llegue a ella y no a un celular colombiano */
  const telCO = tel.length === 10 || (tel.length === 12 && tel.startsWith('57'));
  const telFicha = telCO ? tel10.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3') : '+' + tel, telDig = telCO ? tel10 : tel;
  const [cfg, cat, ests] = await Promise.all([store.cfg(), store.catalogo(), store.estilistas()]);
  const R = reglas(cfg);
  if (cfg.waActivo === false) return [];
  if (Array.isArray(cfg.waExcluir) && cfg.waExcluir.some(n => String(n).replace(/\D/g, '').slice(-10) === tel10)) return [];   /* equipo, proveedores, familia */
  let s = (await store.sesion(tel)) || {};
  if (s.ids && entrada.id && s.ids.includes(entrada.id)) return [];               /* WhatsApp a veces repite el aviso */
  s.ids = [...(s.ids || []), entrada.id].filter(Boolean).slice(-15);
  /* alguien del salón contestó a mano desde el celular: el asistente se calla en este chat y suelta lo que venía haciendo.
     Los mensajes automáticos del celular (el "Saludo automático" de un anuncio, el de bienvenida o el de ausencia)
     NO son una persona: llegan con el texto conocido, segundos después del mensaje del cliente, o justo antes
     de su primer mensaje (el saludo del anuncio). Esos no callan al asistente. */
  if (entrada.eco) {
    if (esEcoAutomatico(entrada, s, cfg, ahoraMs)) { if (String(entrada.texto || '').length > 80) s.saludoAutoEn = ahoraMs; await store.guardarSesion(tel, s); return []; }
    /* lo que escribe una persona del salón nunca se deshace solo (ni aunque la clienta conteste al instante) */
    s.manualHasta = ahoraMs + pausaMs(cfg); s.manualDesde = ahoraMs; s.manualEcoNuevo = !s.ultEntrada; s.ecoSolo = 0; s.fielPend = null; s.fielPendT = 0; s.fielBotHasta = 0; s.paso = null; s.d = {}; s.ts = ahoraMs; await store.guardarSesion(tel, s); return [];
  }
  /* el saludo del anuncio a veces sale del celular ANTES del primer mensaje de la clienta: si ella nunca había escrito y
     su primer mensaje llega desde el anuncio (referral) enseguida, ese "eco" era el saludo del anuncio, no una persona (25 dic) */
  if (entrada.referral && s.manualEcoNuevo && s.manualHasta && ahoraMs < s.manualHasta && s.manualDesde && ahoraMs - s.manualDesde < 120000) { s.manualHasta = 0; s.manualEcoNuevo = false; s.saludoAutoEn = s.manualDesde; }
  if (!entrada.forzarFiel) {
    if (s.ultEntrada) s.entradaAnt = s.ultEntrada;   /* para saber si el mensaje siguiente del celular puede ser la bienvenida automática */
    s.ultEntrada = ahoraMs;
    if (entrada.referral) { s.refEn = ahoraMs; s.refPrimero = !s.entradaAnt; }
  }
  /* la fiel llevaba un rato sin que nadie del salón le contestara: ahora le contesta el asistente, y sigue con ella
     un par de horas (si alguien del salón escribe, el asistente se calla como siempre) */
  if (entrada.forzarFiel) { s.fielPend = null; s.fielPendT = 0; s.fielBotHasta = ahoraMs + 2 * 3600000; }
  /* clienta fiel (2 o más visitas): la atiende recepción; el asistente no le contesta nada.
     Se le avisa al equipo en la app (máximo una vez cada 30 minutos por chat). */
  const minFiel = fielMin(cfg);
  if (minFiel > 0) {
    if (!(s.visitasT && ahoraMs - s.visitasT < 6 * 3600000)) { const cf = await store.clientePorTel(tel10).catch(() => null); s.visitas = Number(cf && cf.visitas) || 0; s.visitasT = ahoraMs; if (cf && !s.clienteId) { s.clienteId = cf.id; s.nombre = cf.nombre; } }
    if (s.visitas >= minFiel && !entrada.forzarFiel && !(s.fielBotHasta && ahoraMs < s.fielBotHasta)) {
      const ra = await registrarAuto(store, entrada.opcion, ahoraMs, s, tel10);   /* si tocó un botón de un recordatorio, igual queda guardado */
      /* confirmó su cita con el botón del recordatorio: se le contesta que quedó confirmada (no hace falta que recepción lo haga) */
      if (ra && ra.accion === 'si' && ra.cita && ra.cita.estado === 'confirmada') {
        const c = ra.cita, n1 = String(s.nombre || entrada.perfil || '').trim().split(/\s+/)[0] || '', dir = cfg.direccion ? '\n📍 ' + cfg.direccion : '';
        s.ts = ahoraMs; await store.guardarSesion(tel, s);
        return [{ tipo: 'texto', texto: `¡Gracias${n1 ? ', ' + n1 : ''}! Tu cita quedó confirmada ✅\n\n📅 ${cap(diaLargo(c.fecha))} a las ${horaTxt(hm2min(c.hora))}${c.estilistaNombre ? '\n👤 Con ' + c.estilistaNombre : ''}${dir}\n\nTe esperamos ✨` }];
      }
      /* si en unos minutos nadie del salón le contesta, le contesta el asistente (lo hace waautomaticos) */
      const esp = fielEspera(cfg);
      if (esp > 0 && !(entrada.tipo && SIN_RESPUESTA.has(entrada.tipo)) && (entrada.texto || entrada.opcion)) {
        if (!s.fielPendT) s.fielPendT = ahoraMs;
        const p0 = s.fielPend || {};
        s.fielPend = { tel: entrada.tel, texto: [p0.texto, entrada.texto].filter(Boolean).join('\n').slice(-500), opcion: entrada.opcion || '', opcionTxt: entrada.opcionTxt || '', perfil: entrada.perfil || p0.perfil || '', tipo: entrada.tipo || '' };
      }
      if (!(s.fielAvisoEn && ahoraMs - s.fielAvisoEn < 30 * 60000) && !(entrada.tipo && SIN_RESPUESTA.has(entrada.tipo))) { s.fielAvisoEn = ahoraMs; await store.avisarHumano({ tel: tel10, nombre: s.nombre || entrada.perfil || '', creadoEn: ahoraMs, motivo: `clienta fiel (${s.visitas} visitas): la atiende recepción${fielEspera(cfg) ? ` · si nadie le contesta en ${fielEspera(cfg)} min, le contesta el asistente` : ''}` }).catch(() => {}); }
      await store.guardarSesion(tel, s); return [];
    }
  }
  /* ¿pregunta dónde quedan o el horario? Primero las frases conocidas; si no, y parece una pregunta, lo decide la IA
     ("y pa llegar allá cómo hago?", "ustedes por qué lado quedan") */
  const faqDe = async texto => {
    const r = preguntaFrecuente(texto); if (r) return r;
    if (!store.ia || cfg.waIA === false || !texto || String(texto).length > 220 || !(/\?/.test(texto) || PREGUNTA_RE.test(norm(texto)))) return null;
    const ia = await store.ia(texto, { servicios: cat.servicios, categorias: cat.categorias, cfg }).catch(() => null);
    const k = ia && String(ia.intencion || '');
    return k === 'ubicacion' ? (HORA_RE.test(norm(texto)) ? 'ambos' : 'ubicacion') : k === 'horario' ? 'horario' : null;
  };
  /* "¿dónde quedan?" / "¿a qué hora abren?": se contesta aunque la clienta haya pedido una persona y nadie le haya escrito todavía.
     Si alguien del salón ya contestó a mano en el chat (manualHasta), el asistente no dice nada, ni eso: la conversación es del salón */
  const enManual = s.manualHasta && ahoraMs < s.manualHasta;
  const enPausa = !enManual && s.humanoHasta && ahoraMs < s.humanoHasta;
  const faqSiempre = enPausa && !entrada.opcion && entrada.texto && !entrada.eco ? await faqDe(entrada.texto) : null;
  if (faqSiempre) { await store.guardarSesion(tel, s); return [txt(respuestaFrecuente(faqSiempre, cfg))]; }
  if (s.manualHasta && ahoraMs < s.manualHasta) {   /* mientras tanto no contesta nada, ni botones viejos */
    await registrarAuto(store, entrada.opcion, ahoraMs, s, tel10);   /* pero si confirmó la cita o calificó con los botones del recordatorio, queda guardado */
    await store.guardarSesion(tel, s); return [];
  }
  if (entrada.tipo && SIN_RESPUESTA.has(entrada.tipo)) { await store.guardarSesion(tel, s); return []; }   /* reacciones, stickers… */
  if (s.humanoHasta && ahoraMs < s.humanoHasta) {
    const it = entrada.texto ? interpretar(entrada.texto, {}) : {};
    /* pidió una persona: el asistente no manda nada más en este chat (lo atiende el equipo); solo "menú" o tocar un botón lo despierta */
    if (!entrada.opcion && it.intencion !== 'menu') { await store.guardarSesion(tel, s); return []; }
    s.humanoHasta = 0; s.humanoRecordado = false;
  }
  const nueva = !s.ts || ahoraMs - s.ts > SESION_MIN * 60000;
  if (nueva) { s.paso = null; s.d = {}; s.fallos = 0; s.avisoMedia = false; }
  s.ts = ahoraMs; s.d = s.d || {};
  const negocio = cfg.nombre || 'nuestro salón';
  const preguntar = cfg.waPreguntar !== false;
  const servs = cat.servicios, cats = cat.categorias.filter(c => servs.some(x => x.categoriaId === c.id));
  const gServ = id => servs.find(x => x.id === id), gEst = id => ests.find(e => e.id === id), gCat = id => cats.find(c => c.id === id);
  /* quién hace el servicio escogido: cada especialista puede tener marcados los grupos que hace (vacío = todo) */
  const hace = (e, x) => { const l = (e && e.especialidades) || []; return !l.length || !x || l.includes(grupoDe(gCat(x.categoriaId))); };
  const estsServ = () => { const x = gServ(s.d.servId), l = ests.filter(e => hace(e, x)); return l.length ? l : ests; };
  let cliente = s.clienteId ? { id: s.clienteId, nombre: s.nombre } : null;
  if (!cliente) { const c = await store.clientePorTel(tel10); if (c) { cliente = c; s.clienteId = c.id; s.nombre = c.nombre; } }
  const nombre1 = () => (s.nombre || entrada.perfil || '').split(' ')[0];
  const og = origenDe(entrada); if (og && !s.origen) s.origen = { ...og, t: ahoraMs };
  if (s.origen && cliente && cliente.id && !s.origenGuardado) { const c0 = cliente.origen !== undefined ? cliente : (await store.clientePorTel(tel10)) || {}; if (!c0.origen) await store.actualizarCliente(cliente.id, { origen: s.origen }); s.origenGuardado = true; }
  const out = [];
  /* "Cotizando": quien escogió un servicio y no ha agendado queda en la lista de seguimiento de la anfitriona */
  const lead = async extra => { if (!store.registrarLead) return; const x = gServ(s.d && s.d.servId); try { await store.registrarLead(tel10, { tel: tel10, nombre: s.nombre || (cliente && cliente.nombre) || entrada.perfil || '', ...(x ? { servicio: nomCliente(x.nombre, gCat(x.categoriaId)), servicioId: x.id } : {}), paso: s.paso || '', actualizadoEn: ahoraMs, ...(s.origen ? { origen: s.origen.red } : {}), ...extra }); } catch (e) { } };
  const guardar = async () => { await store.guardarSesion(tel, s); if (s.d && s.d.servId && !s.leadHecho) await lead({ convertido: false }); return out; };
  /* respuesta al permiso de grabar: queda por escrito en la ficha del cliente */
  const guardarGrab = async (acepta, como) => {
    s.esperaGrab = false;
    const c = cliente || (await store.clientePorTel(tel10));
    if (c && c.id) await store.actualizarCliente(c.id, { grabacion: { respuesta: acepta ? 'acepta' : 'no acepta', en: ahoraMs, canal: 'WhatsApp', como, texto: textoGrab(cfg).replace(/\{negocio\}/g, cfg.nombre || 'nuestro salón') } });
    out.push(txt(acepta ? '¡Gracias! 💗 Quedó guardado que nos autorizas a grabar tu servicio. Si en algún servicio prefieres no salir, solo dinos.' : 'Entendido, no grabaremos tu servicio. Quedó guardado. 🙂'));
    if (s.preguntarOrigen) { s.preguntarOrigen = false; preguntarOrigen(); }
  };
  const citasRango = async () => store.citasEntre(ahora.fecha, sumarDias(ahora.fecha, R.diasMax));
  const preguntarOrigen = () => { s.esperaOrigen = true; out.push(lista('Una última pregunta para mejorar 🙏 ¿Por dónde nos conociste?', 'Escoger', ORIGEN_OPC.map(([id, t]) => ({ id: 'or:' + id, titulo: t })), 'Nos conociste por')); };

  const unir = (a, b) => [a, b].filter(Boolean).join('\n\n');
  /* ---- pasos ---- */
  /* saludo: el mensaje de bienvenida del salón y, en el mismo mensaje, la lista de servicios para escoger */
  const menu = (saludo = true) => {
    s.d = {};
    if (!saludo) { s.paso = 'menu'; out.push(botones('¿Te ayudo con algo más?', MENU_BTNS)); return; }
    s.paso = 'cat'; s.d.grupo = null; s.d.bienvenida = true;
    if (preguntar) {
      s.paso = 'pregunta';
      const corto = s.saludoAutoEn && ahoraMs - s.saludoAutoEn < 10 * 60000;   /* el celular ya mandó su saludo largo */
      const b = bienvenida({ cfg, negocio, nombre: nombre1(), grupos: (vitrina() || grupos()).map(v => v.n) });
      out.push(txt(corto ? `Soy *${String(cfg.asistenteNombre || '').trim() || 'la asistente virtual'}*, la asistente virtual 💁🏻‍♀️ ${PREGUNTA_SERV}` : /\?\s*\S*\s*$/.test(b) || /qu[ée] servicio/i.test(b) ? b : b + '\n\n' + PREGUNTA_SERV));
      return;
    }
    const vt = vitrina();
    if (vt) {
      const corto = s.saludoAutoEn && ahoraMs - s.saludoAutoEn < 10 * 60000;   /* el celular ya mandó su saludo largo: no se repite otro */
      out.push(listaSec(corto ? `Soy *${String(cfg.asistenteNombre || '').trim() || 'la asistente virtual'}*, la asistente virtual 💁🏻‍♀️ Aquí mismo puedes ver los servicios y agendar tu cita, a cualquier hora 👇` : bienvenida({ cfg, negocio, nombre: nombre1(), grupos: vt.map(v => v.n) }), 'Ver servicios', [
        ['Servicios', [...vt.slice(0, 6).map(filaVit), ...(cfg.giftcardsWa !== false ? [{ id: 'm:gift', titulo: '🎁 Gift Card', desc: 'Regala un ritual a alguien especial' }] : [])]],
        ['Más opciones', [{ id: 'm:agendar', titulo: '📅 Agendar cita', desc: 'Escoge servicio, día y hora' }, { id: 'm:mis', titulo: '🗓️ Mis citas', desc: 'Ver, cambiar o cancelar' }, { id: 'm:humano', titulo: '💬 Atención personal', desc: 'Te escribe una persona del equipo' }, ...(hayPago(cfg) ? [{ id: 'm:pago', titulo: '💳 Datos de pago', desc: 'Cuenta, llave y QR' }] : [])]]]));
      return;
    }
    const gs = grupos(), extra = [{ id: 'm:mis', titulo: '🗓️ Mis citas', desc: 'Ver, cambiar o cancelar' }, { id: 'm:humano', titulo: '💬 Hablar con alguien', desc: 'Te escribe una persona del equipo' }];
    const filas = gs.slice(0, 10 - extra.length).map(g => { const l = servs.filter(x => g.cats.some(c => c.id === x.categoriaId)); return { id: g.cats.length === 1 ? 'cat:' + g.cats[0].id : 'grp:' + g.n, titulo: g.n, desc: resumenServ(l) }; });
    const texto = bienvenida({ cfg, negocio, nombre: nombre1(), grupos: gs.map(g => g.n) });
    if (!filas.length) { s.paso = 'menu'; out.push(botones(texto, MENU_BTNS)); return; }
    out.push(lista(texto, 'Ver servicios', [...filas, ...extra], 'Servicios'));
  };
  /* "¿qué servicio te quieres hacer?": se escribe y solo se muestra lo que pidió */
  const preguntarServicio = aviso => {
    if (!preguntar) return pedirCategoria(false, aviso);
    s.paso = 'pregunta'; s.d.grupo = null; s.d.vit = null; s.d.atras = null;
    out.push(txt(`${aviso ? aviso + '\n\n' : ''}${PREGUNTA_SERV}`));
  };
  /* grupos en el orden de las categorías; si un grupo tiene una sola categoría se entra directo */
  const grupos = () => { const g = []; cats.forEach(c => { const n = grupoDe(c); let x = g.find(z => z.n === n); if (!x) g.push(x = { n, cats: [] }); x.cats.push(c); }); return g; };
  const resumenServ = l => `${l.length} ${l.length === 1 ? 'servicio' : 'servicios'} · desde ${money(Math.min(...l.map(x => x.precio || 0)))}`;
  /* la vitrina del salón (Peluquería, Spa, Barbería, Uñas, Maquillaje) con sus categorías; las que no encajan van aparte */
  const vitrina = () => {
    if (cfg.tipo !== 'peluqueria' || cfg.waVitrina === false) return null;
    const m = Object.fromEntries(VITRINA.map(v => [v.id, { ...v, cats: [] }])), otras = [];
    cats.forEach(c => { const v = VITRINA.find(z => z.re.test(c.nombre)); if (v) m[v.id].cats.push(c); else { const n = grupoDe(c); let g = otras.find(z => z.n === n); if (!g) otras.push(g = { id: 'g' + otras.length, n, e: emojiGrupo(n), cats: [] }); g.cats.push(c); } });
    return [...ORDEN_VIT.map(id => m[id]), ...otras];
  };
  const servsDe = v => servs.filter(x => v.cats.some(c => c.id === x.categoriaId));
  const filaVit = v => ({ id: 'vit:' + v.id, titulo: `${v.e} ${v.n}`, desc: v.cats.length ? resumenServ(servsDe(v)) : 'Agenda con nuestro equipo' });
  const pedirVit = id => {
    const v = (vitrina() || []).find(z => z.id === id); if (!v) return pedirCategoria();
    s.d.vit = id; s.d.grupo = null; s.d.atras = null;
    if (!v.cats.length) { s.paso = 'menu'; out.push(botones(`${v.e} *${v.n}*: muy pronto podrás agendarlo por aquí. Por ahora te comunico con nuestro equipo y te buscamos un espacio 💖`, [['m:humano', '💬 Atención personal'], ['bk:cat', '⬅️ Volver']])); return; }
    if (v.cats.length === 1) { s.d.catId = v.cats[0].id; return pedirServicio(servs.filter(x => x.categoriaId === s.d.catId).map(x => x.id), `${v.e} *${v.n}* — escoge el servicio 👇`); }
    s.paso = 'sub'; s.d.atras = 'vit:' + id;
    const varios = new Set(v.cats.map(grupoDe)).size > 1;
    out.push(lista(`${v.e} *${v.n}* — ¿qué te quieres hacer? 👇`, 'Ver opciones', [...v.cats.slice(0, 9).map(c => ({ id: 'cat:' + c.id, titulo: varios ? c.nombre.replace(' · ', ' ') : subDe(c) || c.nombre, desc: resumenServ(servs.filter(x => x.categoriaId === c.id)) })), VOLVER('cat', 'Ver todas las categorías')], v.n));
  };
  const pedirCategoria = (solo, aviso) => {
    s.paso = 'cat'; s.d.grupo = null; s.d.vit = null; s.d.atras = null;
    const vt = !solo && vitrina();
    if (vt) { out.push(lista(aviso || '¿Qué te quieres hacer? Escoge 👇', 'Ver servicios', [...vt.slice(0, 9).map(filaVit), VOLVER('menu', 'Al menú')], 'Servicios')); return; }
    const gs = grupos().filter(g => !solo || solo.includes(g.n));
    out.push(lista(aviso || '¿Qué te quieres hacer? Escoge 👇', 'Ver servicios', gs.map(g => { const l = servs.filter(x => g.cats.some(c => c.id === x.categoriaId)); return { id: g.cats.length === 1 ? 'cat:' + g.cats[0].id : 'grp:' + g.n, titulo: g.n, desc: resumenServ(l) }; }), 'Servicios'));
  };
  const pedirSub = (nombre, aviso) => {
    const g = grupos().find(z => z.n === nombre); if (!g) return pedirCategoria(false, aviso); s.d.atras = null;
    if (g.cats.length === 1) { s.d.catId = g.cats[0].id; s.d.grupo = null; return pedirServicio(servs.filter(x => x.categoriaId === s.d.catId).map(x => x.id), unir(aviso, `*${g.n}* — escoge el servicio 👇`)); }
    s.paso = 'sub'; s.d.grupo = g.n; s.d.atras = 'grp:' + g.n;
    out.push(lista(unir(aviso, `*${g.n}* — ¿qué te quieres hacer? 👇`), 'Ver opciones', [...g.cats.slice(0, 9).map(c => ({ id: 'cat:' + c.id, titulo: subDe(c) || c.nombre, desc: resumenServ(servs.filter(x => x.categoriaId === c.id)) })), VOLVER('cat', 'Ver todas las categorías')], g.n));
  };
  const nomServ = x => nomCliente(x.nombre, gCat(x.categoriaId));
  /* de los servicios que encontró, deja solo los que llevan las palabras que ella escribió ("pestañas pelo a pelo",
     "laminado de cejas"): si unos coinciden con más palabras que otros, se muestran solo esos */
  const soloLoPedido = (texto, ids) => {
    const tt = [...new Set(tokens(texto))].filter(w => w.length >= 3); if (!tt.length || ids.length < 2) return ids;
    const igual = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));
    const pts = ids.map(id => { const x = gServ(id), ws = tokens(`${x.nombre} ${x.descripcion || ''} ${subDe(gCat(x.categoriaId))}`); return tt.filter(t => ws.some(w => igual(t, w))).length; });
    const max = Math.max(...pts); if (max < 1) return ids;
    return ids.filter((_, i) => pts[i] === max);
  };
  const nomZ = z => { const x = gServ(z.productoId); return x ? nomServ(x) : nomCliente(z.nombre); };
  /* "Ritual Total Diamante - Axila + Pierna…": el nombre arriba y lo que incluye abajo (WhatsApp corta los títulos en 24 letras) */
  const filaServ = x => { const t = nomServ(x), i = t.indexOf(' - '), cab = i > 0 ? t.slice(0, i).trim() : t, inc = String(x.descripcion || '').trim() || (i > 0 ? t.slice(i + 3).trim() : ''); return { id: 'srv:' + x.id, titulo: cab, desc: `Desde ${money(x.precio)} · ${x.duracion || R.paso} min${inc ? ' · ' + inc : cab.length > 24 ? ' · ' + cab : ''}` }; };
  const pedirServicio = (ids, encabezado, aviso) => {
    s.paso = 'srv'; s.d.cand = ids; const pag = s.d.pag || 0;
    const xs = ids.map(gServ).filter(Boolean), mezcla = new Set(xs.map(x => grupoDe(gCat(x.categoriaId)))).size > 1;
    const items = xs.map(x => { const f = filaServ(x); if (!mezcla && xs.filter(y => y.nombre === x.nombre).length > 1) f.desc = `Desde ${money(x.precio)} · ${subDe(gCat(x.categoriaId)) || gCat(x.categoriaId).nombre}`; if (mezcla) { const g = grupoDe(gCat(x.categoriaId)); f.desc = `Desde ${money(x.precio)} · ${g}${f.titulo.length > 24 ? ' · ' + f.titulo : ''}`; if (/hombre/i.test(g) && !/hombre/i.test(f.titulo)) f.titulo = f.titulo + ' (hombre)'; } return f; });
    const unaCat = [...new Set(xs.map(x => x.categoriaId))];
    if (!encabezado && unaCat.length === 1 && gCat(unaCat[0]) && xs.length > 1) encabezado = `*${subDe(gCat(unaCat[0])) || gCat(unaCat[0]).nombre}* — escoge el servicio 👇`;
    out.push(lista(unir(aviso, encabezado || 'Escoge el servicio 👇'), 'Ver servicios', paginar(items, pag, 'srvpag:', 'Ver más servicios ›', [VOLVER('srv', s.d.atras ? 'A las opciones' : 'A las categorías')]), 'Servicios'));
  };
  const pedirEstilista = (pre) => {
    s.paso = 'est';
    out.push(lista(`${pre ? pre + '\n\n' : ''}¿Con qué experta te gustaría? 💇`, 'Escoger', [{ id: 'est:*', titulo: '✨ La primera disponible', desc: 'Te doy la primera hora libre' }, ...estsServ().slice(0, 8).map(e => ({ id: 'est:' + e.id, titulo: e.nombre })), VOLVER('est', 'Escoger otro servicio')], 'Expertas'));
  };
  const dur = () => { const x = gServ(s.d.servId); return (x && Number(x.duracion)) || R.paso; };
  const hue = () => { const x = gServ(s.d.servId); return x ? huecosDe([{ espera: x.espera, duracion: dur() }]) : []; };
  const diasDisponibles = citas => { const l = []; for (let i = 0; i <= R.diasMax; i++) { const f = sumarDias(ahora.fecha, i); const hs = horasLibres({ fecha: f, dur: dur(), estId: s.d.estId, R, ests: estsServ(), citas, ahora, huecos: hue() }); if (hs.length) l.push({ f, n: hs.length, desde: hs[0].min }); } return l; };
  const pedirDia = async (aviso) => {
    s.paso = 'dia'; const citas = await citasRango(); const l = diasDisponibles(citas); const pag = s.d.pagDia || 0;
    if (!l.length) { out.push(txt(`${aviso ? aviso + '\n\n' : ''}En los próximos ${R.diasMax} días no me quedan espacios${s.d.estId && s.d.estId !== '*' ? ' con ' + (gEst(s.d.estId) || {}).nombre : ''} 😕. Escoge otra experta o escríbenos para buscarte un espacio.`)); if (s.d.estId && s.d.estId !== '*') { s.d.estId = null; pedirEstilista(); } else { s.paso = 'menu'; out.push(botones('¿Qué hacemos?', MENU_BTNS)); } return; }
    const urg = cfg.waUrgencia !== false;
    const items = l.map(x => ({ id: 'dia:' + x.f, titulo: (x.f === ahora.fecha ? 'Hoy · ' : x.f === sumarDias(ahora.fecha, 1) ? 'Mañana · ' : '') + diaCorto(x.f), desc: urg && x.n <= 3 ? `¡${x.n === 1 ? 'Solo queda 1 hora' : `Solo quedan ${x.n} horas`}! · desde ${horaTxt(x.desde)}` : `${x.n} ${x.n === 1 ? 'hora libre' : 'horas libres'} · desde ${horaTxt(x.desde)}` }));
    out.push(lista(`${aviso ? aviso + '\n\n' : ''}¿Qué día te queda bien? 📅`, 'Ver días', paginar(items, pag, 'diapag:', 'Más días ›', [VOLVER('dia', estsServ().length > 1 ? 'Escoger otra experta' : 'Escoger otro servicio')]), 'Días con espacio'));
  };
  /* las citas que la clienta ya tiene ese día: no se le ofrece una hora que se cruce con ellas (no puede estar en dos puestos a la vez) */
  const misDelDia = async f => cliente && cliente.id ? (await store.citasDeCliente(cliente.id)).filter(c => ocupa(c) && c.fecha === f && c.id !== s.d.reprog) : [];
  const chocaConMias = (mias, m) => mias.some(c => cruza(c, m, m + dur(), hue()));
  const pedirHora = async (aviso) => {
    s.paso = 'hora'; const citas = await citasRango();
    let hs = horasLibres({ fecha: s.d.fecha, dur: dur(), estId: s.d.estId, R, ests: estsServ(), citas, ahora, huecos: hue() });
    const mias = await misDelDia(s.d.fecha); if (mias.length) hs = hs.filter(x => !chocaConMias(mias, x.min));
    const J = s.d.junto && s.d.junto.fecha === s.d.fecha ? s.d.junto : null;
    if (J) { const d0 = dur(); hs = hs.filter(x => x.min >= J.fin || x.min + d0 <= J.ini).sort((a, b) => (a.min >= J.fin ? 0 : 1) - (b.min >= J.fin ? 0 : 1) || a.min - b.min); }
    if (!hs.length) { s.d.fecha = null; return pedirDia(`${aviso ? aviso + ' ' : ''}El ${diaLargo(s.d.fechaPedida || s.d.fecha || ahora.fecha)} ya no tengo espacio.`.trim()); }
    const fr = s.d.franja; const hf = hs.filter(x => enFranja(x.min, fr)); let nota = '';
    if (fr && hf.length) hs = hf; else if (fr) nota = ` (en la ${fr === 'manana' ? 'mañana' : fr} ya no hay, te muestro todo el día)`;
    const pag = s.d.pagHora || 0;
    const quien = s.d.estId && s.d.estId !== '*' ? ' con ' + (gEst(s.d.estId) || {}).nombre : '';
    const prim = s.d.primera && !J && !fr;
    const items = hs.map((x, i) => ({ id: `hora:${x.min}:${x.estId}`, titulo: (prim && i === 0 ? '⚡ ' : '') + horaTxt(x.min), desc: [prim && i === 0 ? 'La primera libre' : '', J && x.min === J.fin ? '✨ Justo después de tu otra cita' : '', !quien && estsServ().length > 1 ? 'con ' + (gEst(x.estId) || {}).nombre : ''].filter(Boolean).join(' · ') }));
    const pocas = cfg.waUrgencia !== false && hs.length <= 3 ? `\n\n⏳ Ese día ${hs.length === 1 ? 'solo me queda *1 espacio*' : `solo me quedan *${hs.length} espacios*`}${quien}. Si te sirve, apártalo de una vez.` : '';
    const cuando = s.d.fecha === ahora.fecha ? 'hoy' : s.d.fecha === sumarDias(ahora.fecha, 1) ? 'mañana' : 'el ' + diaLargo(s.d.fecha);
    if (prim) { out.push(lista(`${aviso ? aviso + '\n\n' : ''}⚡ La primera hora libre es *${cuando}* a las *${horaTxt(hs[0].min)}*${hs[0].estId && gEst(hs[0].estId) ? ' con ' + gEst(hs[0].estId).nombre : ''}.\n\nEscoge esa u otra hora de ${cuando === 'hoy' || cuando === 'mañana' ? cuando : 'ese día'} 👇`, 'Ver horas', paginar(items, pag, 'horapag:', 'Más horas ›', [VOLVER('hora', 'Ver otros días')]), 'Horas')); return; }
    out.push(lista(`${aviso ? aviso + '\n\n' : ''}Horas libres el *${diaLargo(s.d.fecha)}*${quien}${nota} 🕒${J ? `\n\nTu otra cita termina a las *${horaTxt(J.fin)}*.` : ''}${pocas}`, 'Ver horas', paginar(items, pag, 'horapag:', 'Más horas ›', [VOLVER('hora', 'Escoger otro día')]), 'Horas'));
  };
  const resumen = () => { const x = gServ(s.d.servId), e = gEst(s.d.asignado); return `✨ *${nomServ(x)}*\n👤 ${e ? 'Con ' + e.nombre : 'Con la primera experta disponible'}\n📅 ${cap(diaLargo(s.d.fecha))}\n🕒 ${horaTxt(s.d.hora)}\n⏱ Tiempo estimado: ${durTxt(dur())}\n💰 Desde ${money(x.precio)}`; };
  /* las citas del WhatsApp quedan por confirmar: recepción revisa que el tiempo alcance y le confirma (cfg.waPorConfirmar) */
  const porConfirmarOn = () => cfg.waPorConfirmar !== false && !abonoDe(cfg, ahora.fecha).activo;
  const pedirConfirmacion = (aviso) => {
    s.paso = 'ok';
    const ab = abonoDe(cfg, ahora.fecha).activo;
    const pc = !ab && porConfirmarOn();
    out.push(botones(`${aviso ? aviso + '\n\n' : ''}Este es tu ritual:\n\n${resumen()}\n\n${ab ? '¿Te lo aparto?' : pc ? '¿Te lo pedimos? Nuestra anfitriona revisa que el tiempo alcance y te confirma por aquí 💗' : '¿Te lo agendo?'}`, [['ok:si', ab ? '✅ Sí, apartarlo' : pc ? '✅ Sí, pedirlo' : '✅ Sí, agendarlo'], ['ok:hora', '🔄 Cambiar hora'], ['ok:no', '❌ Cancelar']]));
  };
  /* datos para pagar: texto + la foto del QR; luego el comprobante que mande le avisa al salón */
  const mandarPago = async () => {
    const t = pagoTexto(cfg), q = cfg.pago && cfg.pago.qrV && store.urlQR ? store.urlQR(cfg.pago.qrV) : '';
    if (!t && !q) { await humano('datos de pago'); return; }
    s.esperaComp = ahoraMs; s.paso = 'menu'; s.d = {};
    out.push(txt(`💳 *Datos de pago de ${negocio}*\n\n${t || 'Escanea el QR 👇'}\n\nCuando pagues, mándanos la foto del comprobante por aquí 🙏`));
    if (q) out.push({ tipo: 'imagen', url: q, texto: `QR para pagar${cfg.pago.banco ? ' · ' + cfg.pago.banco : ''}` });
  };
  /* dijo que no a la propuesta: no soltarla, ofrecerle otra opción */
  const noSuelta = () => {
    s.paso = 'menu';
    out.push(botones(`Entendido${nombre1() ? ', ' + nombre1() : ''}, no aparté nada todavía 💖\n\nAntes de irte: nuestros cupos son limitados y me encantaría guardarte un espacio ✨ ¿Te busco otro día u otra hora que te quede mejor, o prefieres ver otro servicio?`, [['rc:dia', '🔄 Otro día u hora'], ['rc:serv', '💅 Otro servicio'], ['m:humano', '💬 Atención personal']]));
  };
  /* volver al paso anterior */
  const volver = async v => {
    if (v === 'menu') return menu(false);
    if (v === 'cat') return pedirCategoria();
    if (v === 'srv') { const a = s.d.atras; s.d.servId = null; s.d.cand = null; s.d.pag = 0; s.d.catId = null; s.d.estId = null; s.d.asignado = null; if (a && a.startsWith('vit:')) return pedirVit(a.slice(4)); if (a && a.startsWith('grp:')) return pedirSub(a.slice(4)); return pedirCategoria(); }
    if (v === 'est') { s.d.servId = null; s.d.estId = null; s.d.asignado = null; s.d.fecha = null; s.d.hora = null; return avanzar(); }
    if (v === 'dia') { s.d.fecha = null; s.d.hora = null; s.d.asignado = null; s.d.pagDia = 0; if (s.d.servId && estsServ().length > 1) { s.d.estId = null; return pedirEstilista(); } s.d.servId = null; s.d.estId = null; return avanzar(); }
    if (v === 'hora') { s.d.fecha = null; s.d.hora = null; s.d.asignado = null; s.d.pagHora = 0; return pedirDia(); }
    return menu();
  };
  const cambiarCita = async c => { const sv = (c.servicios || [])[0]; s.d = { reprog: c.id, servId: sv && gServ(sv.productoId) ? sv.productoId : null, estId: c.estilistaId && gEst(c.estilistaId) && c.estilistaElegido !== false ? c.estilistaId : (ests.length > 1 ? null : undefined) }; if (!s.d.estId) delete s.d.estId; await avanzar('Busquemos una nueva fecha para tu cita.'); };
  /* decide qué falta y lo pide */
  /* la primera vez que se pide experta, día u hora para un servicio, se le muestra cuál entendió, cuánto dura y desde cuánto vale */
  const lineaServ = () => { if (!s.d.servId || s.d.servVisto === s.d.servId) return ''; const x = gServ(s.d.servId); if (!x) return ''; s.d.servVisto = s.d.servId; return `✨ *${nomServ(x)}* · ⏱ ${durTxt(dur())} · desde ${money(x.precio)}`; };
  const avanzar = async (aviso) => {
    if (!s.d.servId) { if (s.d.cand && s.d.cand.length) return pedirServicio(s.d.cand, null, aviso); if (s.d.catId && gCat(s.d.catId)) return pedirServicio(servs.filter(x => x.categoriaId === s.d.catId).map(x => x.id), `*${gCat(s.d.catId).nombre}* — escoge el servicio 👇`, aviso); if (s.d.grupo) return pedirSub(s.d.grupo, aviso); if (s.d.grupos) { const gs = s.d.grupos; s.d.grupos = null; return pedirCategoria(gs, unir(aviso, '¿Cuál de estos? 👇')); } return preguntarServicio(aviso); }
    if (s.d.estId && s.d.estId !== '*' && !estsServ().some(e => e.id === s.d.estId)) {
      const e = gEst(s.d.estId), x = gServ(s.d.servId), l = estsServ(); s.d.estId = null; s.d.asignado = null;
      aviso = unir(aviso, `${e ? e.nombre : 'Esa persona'} no hace ${grupoDe(gCat(x.categoriaId)).toLowerCase()}${l.length === 1 ? `; eso lo hace ${l[0].nombre}` : '; te muestro quién sí'}.`);
    }
    if (!s.d.estId) { const l = estsServ(); if (l.length <= 1) s.d.estId = l[0] ? l[0].id : '*'; else return pedirEstilista(unir(aviso, lineaServ())); }
    if (!s.d.fecha && s.d.junto && !s.d.juntoVisto) { s.d.juntoVisto = true; if (abre(R, s.d.junto.fecha) && s.d.junto.fecha >= ahora.fecha) s.d.fecha = s.d.junto.fecha; }   /* otro servicio: el mismo día de la cita que acaba de apartar */
    if (!s.d.fecha) return pedirDia(unir(aviso, lineaServ()));
    if (s.d.hora == null) return pedirHora(unir(aviso, lineaServ()));
    if (!s.d.asignado) {
      const citas = await citasRango(); const hs = horasLibres({ fecha: s.d.fecha, dur: dur(), estId: s.d.estId, R, ests: estsServ(), citas, ahora, huecos: hue() });
      const h = hs.find(x => x.min === s.d.hora);
      if (h && chocaConMias(await misDelDia(s.d.fecha), h.min)) { const pedida = s.d.hora; s.d.hora = null; return pedirHora(unir(aviso, `A las ${horaTxt(pedida)} ya tienes otra cita con nosotros ese día.`)); }
      if (!h) { const pedida = s.d.hora; s.d.hora = null; return pedirHora(unir(aviso, `A las ${horaTxt(pedida)} ya no tengo espacio${s.d.estId !== '*' ? ' con ' + (gEst(s.d.estId) || {}).nombre : ''}.`)); }
      s.d.asignado = h.estId;
    }
    if (!cliente && !s.nombre) { s.paso = 'nombre'; out.push(txt(unir(aviso, '¡Perfecto, sí tengo espacio! ¿A nombre de quién agendo tu ritual? Escríbeme tu nombre y apellido 🙂'))); return; }
    return pedirConfirmacion(aviso);
  };
  const empezarReserva = async (it) => {
    s.d = { reprog: s.d.reprog || null };
    if (it) aplicar(it);
    return avanzar();
  };
  const aplicar = it => {
    if (it.servicios && it.servicios.length) { s.d.servId = null; s.d.asignado = null; if (it.servicioSeguro) s.d.servId = it.servicios[0]; else s.d.cand = it.servicios; s.d.pag = 0; s.d.pagDia = 0; s.d.pagHora = 0; }
    else if (it.categoriaId) { s.d.servId = null; s.d.catId = it.categoriaId; s.d.cand = null; s.d.pag = 0; }
    else if (it.grupo || it.grupos) { s.d.servId = null; s.d.catId = null; s.d.cand = null; s.d.pag = 0; s.d.grupo = it.grupo || null; s.d.grupos = it.grupos || null; }
    if (it.estilistaId) { s.d.estId = it.estilistaId; s.d.asignado = null; }
    if (it.fecha) { s.d.fecha = it.fecha; s.d.fechaPedida = it.fecha; s.d.asignado = null; s.d.pagHora = 0; if (!abre(R, it.fecha)) { s.d.cerrado = it.fecha; s.d.fecha = null; } }
    if (it.hora != null) { s.d.hora = it.hora; s.d.asignado = null; }
    if (it.franja) { s.d.franja = it.franja; s.d.pagHora = 0; }
  };
  const reservar = async () => {
    const x = gServ(s.d.servId), e = gEst(s.d.asignado);
    if (!x) return empezarReserva();
    s.clienteYaExistia = !!cliente;
    if (!cliente) { const id = await store.crearCliente({ nombre: s.nombre, telefono: telFicha, telDigitos: telDig, ...(s.origen ? { origen: s.origen } : {}) }); cliente = { id, nombre: s.nombre, origen: s.origen || null }; s.clienteId = id; if (s.origen) s.origenGuardado = true; }
    const hora = min2hm(s.d.hora);
    const cita = { origen: 'cita', canal: 'whatsapp', fecha: s.d.fecha, hora, inicio: inicioMs(s.d.fecha, hora), duracion: dur(), estilistaId: e ? e.id : null, estilistaNombre: e ? e.nombre : '', estilistaElegido: s.d.estId !== '*', clienteId: cliente.id, clienteNombre: cliente.nombre || s.nombre, telefono: telFicha, telDigitos: telDig, servicios: [{ productoId: x.id, nombre: x.nombre, precio: Number(x.precio) || 0, duracion: dur(), ...(x.espera && x.espera.dura ? { espera: x.espera } : {}) }], huecos: hue(), total: Number(x.precio) || 0, nota: 'Agendada por WhatsApp', estado: 'confirmada', creadaPor: 'WhatsApp', creadaEn: ahoraMs, primeraVez: !s.clienteYaExistia };
    if (s.d.reprog) cita.reprogDe = s.d.reprog;   /* el aviso del celular dice que la cambió */
    const ab = abonoDe(cfg, ahora.fecha), vieja = s.d.reprog && cliente ? (await store.citasDeCliente(cliente.id)).find(z => z.id === s.d.reprog) : null;
    const yaAbono = vieja && vieja.abono && Number(vieja.abono.monto) > 0 ? vieja.abono : null;   /* cambió la fecha de una cita ya abonada: el abono pasa a la nueva */
    if (yaAbono) Object.assign(cita, { abono: yaAbono, nota: 'Agendada por WhatsApp · abono pasado de la cita anterior' });
    const junto = s.d.junto && s.d.junto.fecha === s.d.fecha ? s.d.junto : null;
    if (junto) Object.assign(cita, { nota: `${cita.nota} · junto con su cita de las ${horaTxt(junto.ini)}`, juntoCon: junto.citaId || null });
    /* quien paga solo el % de la especialista (ej: Paola Machado, la administradora) no deja abono */
    const pagaPct = ab.activo && !yaAbono && !!((cliente && cliente.canje !== undefined ? cliente : (await store.clientePorTel(tel10))) || {}).canje;
    const vAb = ab.activo && !yaAbono && !pagaPct ? valorAbono(cita.total, ab.pct) : 0;
    if (vAb > 0) Object.assign(cita, { estado: 'agendada', abonoPendiente: true, abonoPct: ab.pct, abonoValor: vAb, nota: `${cita.nota} · falta el abono del ${ab.pct} % (${money(vAb)})` });
    /* por confirmar: aparta el espacio, pero recepción revisa el tiempo y le confirma a la clienta desde la app */
    const porConf = !(vAb > 0) && cfg.waPorConfirmar !== false;
    if (porConf) Object.assign(cita, { estado: 'agendada', porConfirmar: true, horaPedida: hora, fechaPedida: s.d.fecha, nota: `${cita.nota} · por confirmar` });
    const r = await store.reservar(cita);
    if (!r || !r.ok) { s.d.hora = null; s.d.asignado = null; return pedirHora('Uy, esa hora se acaba de ocupar 😕.'); }
    s.leadHecho = false; await lead({ convertido: true, convertidoEn: ahoraMs, citaId: r.id || null });
    if (vAb > 0) await store.avisarHumano({ tel: tel10, nombre: cita.clienteNombre, creadoEn: ahoraMs, motivo: 'abono', citaId: r.id || null, detalle: `${nomServ(x)} · ${cap(diaLargo(s.d.fecha))} ${horaTxt(s.d.hora)}${e ? ' con ' + e.nombre : ''} · abono ${money(vAb)}` });
    /* ¿sigue con otro servicio que pidió en el mismo mensaje? (axilas y bigote, uñas y algo en el pelo) */
    const fechaR = s.d.fecha, iniR = s.d.hora, finR = s.d.hora + dur(), eraReprog = !!s.d.reprog;
    const vivo = !eraReprog && s.pend && ahoraMs - (s.pend.ts || 0) < 3 * 3600e3;
    const ps = vivo && Array.isArray(s.pend.servicios) && s.pend.servicios.length ? s.pend.servicios.shift() : null;
    const pg = !ps && vivo && Array.isArray(s.pend.grupos) && s.pend.grupos.length ? s.pend.grupos.shift() : null;
    if (!s.pend || !((s.pend.servicios || []).length || (s.pend.grupos || []).length)) delete s.pend;
    const cd = cfg.tipo === 'peluqueria' ? (await store.clientePorTel(tel10)) || {} : {};
    let extra = '';
    /* lo que va con la cita ya confirmada (cumpleaños, pasaporte, políticas). Si queda por confirmar, eso lo manda recepción al confirmarla */
    if (!porConf) {
      const cup = cfg.cuponera || {}, cdc = cfg.cumpleDesc || {};
      /* descuento de cumpleaños: en % (10 % si no se cambia) o en pesos. No se suma con el del pasaporte: va el más alto */
      let cumplePct = 0;
      if (cfg.tipo === 'peluqueria' && cdc.activa !== false && esCumple(cd.cumple, s.d.fecha)) {
        const tipo = cdc.tipo === 'pct' || cdc.tipo === 'valor' ? cdc.tipo : (cdc.valor != null ? 'valor' : 'pct');
        const pct = Number(cdc.pct ?? 10) || 0, val = Number(cdc.valor ?? 50000) || 0;
        if (tipo === 'pct' && pct > 0) { cumplePct = pct; extra += `\n\n🎂 ¡Y ese día estás de cumpleaños! Queremos consentirte: tienes *${pct} % de descuento* en todo lo que te hagas 🤍`; }
        else if (tipo === 'valor' && val > 0) extra += `\n\n🎂 ¡Y ese día estás de cumpleaños! Queremos consentirte: tienes un regalo de *${money(val)}* en tu ritual 🤍`;
      }
      if (cup.activa !== false && cfg.tipo === 'peluqueria') {
        /* el beneficio puede ser un servicio de regalo (ej. un Blower o una manicura tradicional) o un % de descuento */
        const regalo = cup.tipo === 'servicio' && !!(cup.regM || cup.regH);
        const meta = Number(cup.meta) || 10, pct = Number(cup.pct) || 10, pas = String(cup.nombre || '').trim() || (/imperial/i.test(negocio) ? 'Pasaporte Imperial' : 'pasaporte'), ben = String(cup.beneficio || '').trim() || (regalo ? 'un servicio de regalo' : `${pct} % en tu ritual`);
        const sel = Number(cd.sellos) || 0;
        extra += sel >= meta && !regalo && cumplePct >= pct ? `\n\n🎁 Ya completaste tu *${pas}*: como ese día va tu descuento de cumpleaños, tu beneficio queda guardado para tu próxima visita.`
          : sel >= meta && regalo ? `\n\n🎁 Completaste tu *${pas}*: en esta visita tienes tu regalo, ${ben} 🤍${cumplePct ? ' Como ese día también estás de cumpleaños, en caja se aplica el que más te convenga (no se suman).' : ''}`
          : sel >= meta ? `\n\n🎁 En esta visita recibes tu beneficio exclusivo por completar tu *${pas}*: ${ben}.`
          : sel > 0 ? `\n\n💗 Llevas *${sel} de ${meta}* visitas en tu *${pas}*: ${meta - sel === 1 ? 'con la próxima recibes' : `te faltan ${meta - sel} para`} un beneficio exclusivo.`
          : `\n\n💗 Cada visita suma un sello en tu *${pas}*: al completar ${meta} recibes un beneficio exclusivo.`;
      }
    }
    if (s.d.reprog && porConf) extra = '\n\nTu cita anterior sigue apartada hasta que te confirmemos el cambio.';   /* se cancela cuando recepción confirma la nueva */
    else if (s.d.reprog) { await store.actualizarCita(s.d.reprog, { estado: 'cancelada', canceladaEn: ahoraMs, canceladaPor: 'Cliente (WhatsApp, la cambió)' }); extra = '\n\nTu cita anterior quedó cancelada.'; }
    /* políticas: en el mismo mensaje de la cita confirmada, al final de todo lo que pidió (no en la solicitud por confirmar) */
    const pol = cfg.politicas || {};
    const conPol = cfg.tipo === 'peluqueria' && !porConf && !ps && !pg && pol.activa !== false && !(s.polEn && ahoraMs - s.polEn < 12 * 3600000);
    if (conPol) { extra += '\n\n' + String(pol.texto || POLITICA_BASE).replace(/\{negocio\}/g, negocio); s.polEn = ahoraMs; }
    const dir = cfg.direccion ? '\n📍 ' + cfg.direccion : '';
    if (vAb > 0) out.push(txt(`¡Listo${nombre1() ? ', ' + nombre1() : ''}! Apartamos tu ritual ✨\n\n${resumen()}${dir}${extra}\n\n💳 Para confirmarlo se paga un abono del ${ab.pct} %: *${money(vAb)}*.${ab.pago ? `\n${ab.pago}\n\nCuando pagues, envíanos el comprobante por aquí y nuestra anfitriona te confirma.` : ' En unos minutos nuestra anfitriona te escribe por aquí con el link de pago.'}\n\nSi necesitas cambiarlo o cancelarlo, escríbeme *mis citas*.`));
    else if (porConf) { const ha = horarioAsesor(cfg, ahoraMs); out.push(txt(`¡Gracias${nombre1() ? ', ' + nombre1() : ''}! Recibimos tu solicitud 💗\n\n${resumen()}${extra}\n\n🕓 *Todavía no está confirmada.* Nuestra anfitriona revisa que el tiempo alcance y te confirma por aquí ${ha.abierto ? 'en unos minutos' : `${ha.cuando} desde las ${horaTxt(ha.desde)}`}.`)); }
    else out.push(txt(`¡Listo${nombre1() ? ', ' + nombre1() : ''}! Tu ritual quedó agendado para el *${diaLargo(s.d.fecha)}* a las *${horaTxt(s.d.hora)}*${e ? ' con *' + e.nombre + '*' : ''} ✅\n\n${resumen()}${dir}${extra}\n\nTe esperamos ✨ Si necesitas cambiarlo o cancelarlo, escríbeme *mis citas*.`));
    s.paso = 'menu'; s.d = {}; s.ultimaCita = { id: r.id || null, ts: ahoraMs, fecha: fechaR, ini: iniR, fin: finR };
    if (ps && gServ(ps)) { s.d = { junto: { fecha: fechaR, ini: iniR, fin: finR, citaId: r.id || null } }; aplicar({ servicios: [ps], servicioSeguro: true }); await avanzar(`Ahora te agendo *${nomServ(gServ(ps))}* el mismo día, seguido de tu cita (después de las *${horaTxt(finR)}*) 💗`); }
    else if (pg) { s.d = { junto: { fecha: fechaR, ini: iniR, fin: finR, citaId: r.id || null } }; aplicar({ grupo: pg }); await avanzar(`Ahora sigamos con *${pg}* 💗 Te busco espacio el mismo día, después de las *${horaTxt(finR)}*.`); }
    /* la autorización para grabar se pide una sola vez por clienta, cuando la cita queda confirmada (si queda por confirmar, va con el mensaje de recepción) */
    else if (cfg.tipo === 'peluqueria' && !porConf) {
      const gr = cfg.grabacion || {};
      if (gr.activa !== false && !(cd.grabacion && cd.grabacion.respuesta)) { s.esperaGrab = true; if (cfg.preguntarOrigen !== false && !cd.origen && !s.origen) s.preguntarOrigen = true; out.push(botones(textoGrab(cfg).replace(/\{negocio\}/g, negocio), [['gr:si', '✅ Sí, autorizo'], ['gr:no', '❌ No autorizo']])); }
    }
  };
  const misCitas = async () => {
    const l = cliente ? (await store.citasDeCliente(cliente.id)).filter(c => ocupa(c) && ['agendada', 'confirmada'].includes(c.estado) && (c.fecha > ahora.fecha || (c.fecha === ahora.fecha && hm2min(c.hora) >= ahora.min))).sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora)) : [];
    if (!l.length) { s.paso = 'menu'; out.push(botones('No tienes citas próximas con nosotros. ¿Quieres agendar una?', [['m:agendar', '📅 Agendar cita'], ['m:humano', '💬 Atención personal']])); return; }
    s.paso = 'mis';
    out.push(lista(l.length === 1 ? 'Esta es tu próxima cita:' : `Tienes ${l.length} citas próximas:`, 'Ver mis citas', [...l.slice(0, 9).map(c => ({ id: 'cita:' + c.id, titulo: `${diaCorto(c.fecha)} · ${horaTxt(hm2min(c.hora))}`, desc: `${c.porConfirmar ? '🕓 Por confirmar · ' : ''}${(c.servicios || []).map(nomZ).join(', ')}${c.estilistaNombre ? ' · ' + c.estilistaNombre : ''}` })), VOLVER('menu', 'Al menú')], 'Tus citas'));
  };
  const verCita = async id => {
    const c = cliente ? (await store.citasDeCliente(cliente.id)).find(z => z.id === id) : null;
    if (!c || !ocupa(c)) return misCitas();
    s.paso = 'cita'; s.d = { citaSel: id };
    out.push(botones(`Tu cita:\n\n✨ *${(c.servicios || []).map(nomZ).join(', ') || 'Cita'}*\n${c.estilistaNombre ? '👤 Con ' + c.estilistaNombre + '\n' : ''}📅 ${cap(diaLargo(c.fecha))}\n🕒 ${horaTxt(hm2min(c.hora))}${c.porConfirmar ? '\n🕓 Por confirmar: te escribimos apenas quede lista' : ''}${c.abonoPendiente ? `\n💳 Falta el abono de ${money(c.abonoValor || 0)}` : c.abono && c.abono.monto ? `\n💳 Abonaste ${money(c.abono.monto)}` : ''}\n\n¿Qué quieres hacer?`, [['cc:cambiar', '🔄 Cambiar fecha'], ['cc:cancelar', '❌ Cancelar cita'], ['cc:volver', '↩️ Volver']]));
  };
  const humano = async (porque) => {
    const ha = horarioAsesor(cfg, ahoraMs);
    /* desde aquí el asistente se calla en este chat: 24 h si la clienta pidió una persona, 2 h si fue porque no la entendió */
    const pidio = porque !== 'no entendí';
    s.humanoHasta = ahoraMs + (pidio ? (Number(cfg.waHumanoHoras) > 0 ? Number(cfg.waHumanoHoras) : HUMANO_H) * 3600000 : HUMANO_MIN * 60000);
    s.humanoDesde = ahoraMs; s.humanoRecordado = false; s.fallos = 0;
    if (!ha.abierto) {   /* fuera de horario: deja el aviso para el equipo y dice cuándo le escriben */
      s.paso = null; s.d = {};
      await store.avisarHumano({ tel: tel10, nombre: s.nombre || entrada.perfil || '', creadoEn: ahoraMs, motivo: (porque ? porque + ' · ' : '') + 'fuera de horario' });
      const ini = porque === 'no entendí' ? `Esa pregunta te la responde mejor alguien de nuestro equipo 💬 Ya se la dejé` : porque === 'gift card' ? `🎁 Con gusto te preparamos la *Gift Card*. Ya le avisé a nuestra anfitriona` : `Listo${nombre1() ? ', ' + nombre1() : ''} 💬 Ya le dejé tu mensaje a nuestro equipo`;
      out.push(txt(`${ini} y te escriben por aquí ${ha.cuando} desde las ${horaTxt(ha.desde)} 💖`));
      return;
    }
    s.paso = null; s.d = {};
    await store.avisarHumano({ tel: tel10, nombre: s.nombre || entrada.perfil || '', creadoEn: ahoraMs, ...(porque ? { motivo: porque } : {}) });
    out.push(txt(porque === 'no entendí'
      ? `Le paso tu mensaje al equipo de ${negocio} 💬 Te responden por aquí mismo en cuanto puedan.`
      : porque === 'gift card'
      ? `🎁 *Gift Card ${negocio}*\n\nRegala un ritual a alguien especial: tú escoges el valor y la persona lo usa en el servicio que quiera, dentro del mes.\n\nYa le avisé a nuestra anfitriona y te escribe por aquí para prepararla 💖`
      : `Listo${nombre1() ? ', ' + nombre1() : ''} 💬 Ya le avisé al equipo de ${negocio}. Te responden por aquí mismo en cuanto puedan.`));
  };

  /* ---- 1) botones y listas ---- */
  const op = entrada.opcion;
  if (op) {
    s.fallos = 0; delete s.d.bienvenida;
    const [k, ...rest] = op.split(':'); const v = rest.join(':');
    /* la página de días u horas solo vale para la lista que se estaba viendo (si no, otro servicio arrancaba en "Más días") */
    if (k !== 'diapag') s.d.pagDia = 0; if (k !== 'horapag') s.d.pagHora = 0; if (k !== 'hora' && k !== 'horapag') s.d.primera = false;
    if (k === 'm') { if (v === 'agendar') await empezarReserva(); else if (v === 'mis') await misCitas(); else if (v === 'humano') await humano(); else if (v === 'gift') await humano('gift card'); else if (v === 'pago') await mandarPago(); else if (v === 'otro') { const u = s.ultimaCita; if (u && u.fecha && u.fecha >= ahora.fecha) { s.d = { junto: { fecha: u.fecha, ini: u.ini, fin: u.fin, citaId: u.id } }; pedirCategoria(null, `¿Qué otro servicio te agrego para el *${diaLargo(u.fecha)}*? 👇`); } else await empezarReserva(); } else if (v === 'nada') { s.paso = 'menu'; out.push(txt('¡Perfecto! Te esperamos ✨')); } else menu(); return guardar(); }
    if (k === 'vit') { s.d = { reprog: s.d.reprog || null, junto: s.d.junto || null }; pedirVit(v); return guardar(); }
    if (k === 'bk') { await volver(v); return guardar(); }
    if (k === 'rc') { if (v === 'dia' && s.d.servId && gServ(s.d.servId)) { s.d.fecha = null; s.d.hora = null; s.d.asignado = null; s.d.pagDia = 0; s.d.reprog = null; await pedirDia(); } else { s.d = {}; pedirCategoria(); } return guardar(); }
    if (k === 'grp') { s.d.servId = null; s.d.catId = null; s.d.cand = null; s.d.pag = 0; pedirSub(v); return guardar(); }
    if (k === 'cat' && gCat(v)) { s.d.catId = v; s.d.servId = null; s.d.cand = null; s.d.pag = 0; s.d.grupo = null; await avanzar(); return guardar(); }
    if (k === 'srvpag') { s.d.pag = +v || 0; pedirServicio(s.d.cand || [], 'Más servicios 👇'); return guardar(); }
    if (k === 'srv' && gServ(v)) { s.d.servId = v; s.d.asignado = null; await avanzar(); return guardar(); }
    if (k === 'est' && (v === '*' || gEst(v))) {
      s.d.estId = v; s.d.asignado = null;
      /* "la primera disponible": directo a las horas del día más cercano (hoy o mañana si hay) */
      if (v === '*' && s.d.servId && !s.d.fecha) { const l = diasDisponibles(await citasRango()); if (l.length) { s.d.fecha = l[0].f; s.d.fechaPedida = l[0].f; s.d.primera = true; } }
      await avanzar(); return guardar();
    }
    if (k === 'diapag') { s.d.pagDia = +v || 0; await pedirDia(); return guardar(); }
    if (k === 'dia') { s.d.fecha = v; s.d.fechaPedida = v; s.d.hora = null; s.d.asignado = null; s.d.pagHora = 0; await avanzar(); return guardar(); }
    if (k === 'horapag') { s.d.pagHora = +v || 0; await pedirHora(); return guardar(); }
    if (k === 'hora') { const [m, e] = v.split(':'); s.d.hora = +m; if (s.d.estId === '*' || !s.d.estId) s.d.asignado = null; else s.d.asignado = null; await avanzar(); return guardar(); }
    if (k === 'ok' && s.paso !== 'ok') {   /* botón de una propuesta vieja: si ya la apartó, se habla de esa cita */
      const u = s.ultimaCita && s.ultimaCita.id && ahoraMs - s.ultimaCita.ts < 72 * 3600000 ? s.ultimaCita : null;
      const c = u && cliente ? (await store.citasDeCliente(cliente.id)).find(z => z.id === u.id && ocupa(z)) : null;
      if (c && v === 'no') { s.paso = 'cc'; s.d = { citaSel: c.id }; out.push(botones(`Ese ritual ya quedó apartado para el *${diaLargo(c.fecha)}* a las *${horaTxt(hm2min(c.hora))}* ✨\n\n¿Quieres cancelarlo?`, [['cx:si', 'Sí, cancelarlo'], ['cx:no', 'No, mantenerlo']])); return guardar(); }
      if (c && v === 'hora') { await cambiarCita(c); return guardar(); }
      if (c && v === 'si') { out.push(txt(`Tu ritual ya quedó apartado para el *${diaLargo(c.fecha)}* a las *${horaTxt(hm2min(c.hora))}* ✅`)); return guardar(); }
      if (v === 'no') { noSuelta(); return guardar(); }
      menu(); return guardar();
    }
    if (k === 'ok') { if (v === 'si') await reservar(); else if (v === 'hora') { s.d.hora = null; s.d.asignado = null; s.d.fecha = null; s.d.pagDia = 0; await pedirDia(); } else if (v === 'no') noSuelta(); else menu(); return guardar(); }
    if (k === 'cita') { await verCita(v); return guardar(); }
    /* botones de los mensajes automáticos (recordatorio, calificación, seguimiento) */
    if (k === 'rec' || k === 'cal' || (k === 'sg' && /^(no|reag):/.test(v))) {
      const r = await registrarAuto(store, op, ahoraMs, s, tel10);
      const dir = cfg.direccion ? '\n📍 ' + cfg.direccion : '';
      if (k === 'rec') {
        const c = r.cita;
        if (!c || !ocupa(c) || c.estado === 'terminada') { s.paso = 'menu'; out.push(botones('Esa cita ya no está activa en nuestra agenda. ¿Quieres agendar una nueva?', [['m:agendar', '📅 Agendar cita'], ['m:mis', '🗓️ Mis citas']])); return guardar(); }
        if (r.accion === 'si') { s.paso = 'menu'; s.d = {}; out.push(txt(`¡Gracias${nombre1() ? ', ' + nombre1() : ''}! Tu cita quedó confirmada ✅\n\n📅 ${cap(diaLargo(c.fecha))} a las ${horaTxt(hm2min(c.hora))}${c.estilistaNombre ? '\n👤 Con ' + c.estilistaNombre : ''}${dir}\n\nTe esperamos ✨`)); return guardar(); }
        if (cliente && c.clienteId === cliente.id) { await verCita(c.id); return guardar(); }
        await humano('quiere cambiar o cancelar su cita'); return guardar();
      }
      if (k === 'cal') {
        const e = r.estrellas, resena = String(cfg.googleResenas || '').trim();
        s.esperaComent = { id: r.ventaId, ts: ahoraMs, estrellas: e };
        if (e >= 5) out.push(txt(`¡Qué alegría${nombre1() ? ', ' + nombre1() : ''}! 💖 Gracias por contarnos.${resena ? `\n\n¿Nos regalas una reseña en Google? Nos ayuda muchísimo y toma un minuto:\n${resena}` : ''}\n\nSi quieres dejarle un mensaje a tu experta, escríbelo aquí 👇`));
        else if (e >= 4) out.push(txt(`¡Gracias${nombre1() ? ', ' + nombre1() : ''}! 💗 Queremos que la próxima sea perfecta: ¿qué podríamos mejorar? Escríbenos aquí tu comentario 👇`));
        else {
          await store.avisarHumano({ tel: tel10, nombre: s.nombre || entrada.perfil || '', creadoEn: ahoraMs, motivo: 'calificó: por mejorar', ...(r.ventaId ? { ventaId: r.ventaId } : {}) });
          out.push(txt(`Lamentamos que tu experiencia no haya sido perfecta${nombre1() ? ', ' + nombre1() : ''} 🙏 Cuéntanos qué pasó: la Gerencia lo revisa personalmente y te escribimos.`));
        }
        return guardar();
      }
      if (v.startsWith('no:')) { s.paso = 'menu'; s.d = {}; out.push(txt('Entendido 💖 Aquí estamos cuando quieras: escribe *cita* y te muestro los espacios.')); return guardar(); }
      /* sg:reag → no llegó: buscamos otro espacio con el mismo servicio (la cita vieja queda como "no asistió") */
      const c = r.cita, sv = c && (c.servicios || [])[0];
      s.d = { servId: sv && gServ(sv.productoId) ? sv.productoId : null, ...(c && c.estilistaId && gEst(c.estilistaId) ? { estId: c.estilistaId } : {}) };
      if (!s.d.servId) { s.d = {}; await empezarReserva(); return guardar(); }
      await avanzar('Busquemos un nuevo espacio para ti ✨'); return guardar();
    }
    /* ¿cómo sigue tu piel? (2 días después del facial) */
    if (k === 'piel') {
      const r = await registrarAuto(store, op, ahoraMs, s, tel10);
      if (r.accion === 'bien') { s.paso = 'menu'; out.push(txt(`¡Qué alegría${nombre1() ? ', ' + nombre1() : ''}! 💖 Recuerda usar protector solar todos los días y mantener tu piel hidratada 💧\n\nSi notas cualquier cosa, escríbenos por aquí.`)); return guardar(); }
      await humano('tiene una inquietud sobre su piel después del facial'); return guardar();
    }
    if (k === 'sg' && v.startsWith('cot:')) { const [id, aid] = v.slice(4).split(':'); if (store.marcarAuto && aid) await store.marcarAuto(aid, { respuesta: 'quiere ver espacios', respuestaEn: ahoraMs }).catch(() => {}); s.d = gServ(id) ? { servId: id } : {}; if (!s.d.servId) { await empezarReserva(); return guardar(); } await avanzar(); return guardar(); }
    if (k === 'gr') { await guardarGrab(v === 'si', 'botón'); return guardar(); }
    if (k === 'or') {
      s.esperaOrigen = false; const o = ORIGEN_OPC.find(x => x[0] === v), red = o ? o[1] : 'Otro';
      s.origen = { red, como: 'pregunta', t: ahoraMs };
      const c = cliente || (await store.clientePorTel(tel10)); if (c && c.id) { await store.actualizarCliente(c.id, { origen: s.origen }); s.origenGuardado = true; }
      out.push(txt('¡Gracias por contarnos! 💗')); return guardar();
    }
    if (k === 'cc') {
      const id = s.d.citaSel;
      if (v === 'volver' || !id) { await misCitas(); return guardar(); }
      const c = cliente ? (await store.citasDeCliente(cliente.id)).find(z => z.id === id) : null;
      if (!c) { await misCitas(); return guardar(); }
      if (v === 'cancelar') { s.paso = 'cc'; out.push(botones(`¿Seguro que quieres cancelar tu cita del *${diaLargo(c.fecha)}* a las *${horaTxt(hm2min(c.hora))}*?`, [['cx:si', 'Sí, cancelarla'], ['cx:no', 'No, dejarla']])); return guardar(); }
      if (v === 'cambiar') { await cambiarCita(c); return guardar(); }
    }
    if (k === 'cx') {
      const id = s.d.citaSel;
      if (v === 'si' && id) {
        const c = cliente ? (await store.citasDeCliente(cliente.id)).find(z => z.id === id) : null;
        await store.actualizarCita(id, { estado: 'cancelada', canceladaEn: ahoraMs, canceladaPor: 'Cliente (WhatsApp)' });
        if (c) await store.avisarHumano({ tel: tel10, nombre: c.clienteNombre || s.nombre || '', creadoEn: ahoraMs, motivo: 'canceló la cita', citaId: id, detalle: `${(c.servicios || []).map(nomZ).join(', ')} · ${cap(diaLargo(c.fecha))} ${horaTxt(hm2min(c.hora))}${c.estilistaNombre ? ' con ' + c.estilistaNombre : ''}` });
        if (s.ultimaCita && s.ultimaCita.id === id) s.ultimaCita = null;
        s.paso = 'menu'; s.d = {}; out.push(botones('Listo, tu cita quedó cancelada 💖 Cuando quieras, te buscamos otro espacio por aquí mismo.', [['m:agendar', '📅 Agendar cita'], ['m:mis', '🗓️ Mis citas']])); return guardar();
      }
      if (id) { s.paso = 'menu'; s.d = {}; out.push(txt('¡Perfecto! Tu cita sigue en pie ✨ Te esperamos.')); return guardar(); }
      await misCitas(); return guardar();
    }
    menu(); return guardar();
  }

  /* ---- 2) texto libre ---- */
  const texto = String(entrada.texto || '').trim();
  if (entrada.tipo === 'button' && !op) {   /* tocó un botón de un mensaje automático que llegó sin datos: se le contesta a eso, nunca con la bienvenida */
    if (/^(muy bien|bien|excelente|buena|todo bien|super)\b/.test(norm(texto))) { s.paso = 'menu'; s.d = {}; out.push(txt(`¡Qué alegría${nombre1() ? ', ' + nombre1() : ''}! 💖 Gracias por contarnos.`)); return guardar(); }
    await humano(`respondió "${texto.slice(0, 40)}" a un mensaje automático`); return guardar();
  }
  if (s.esperaGrab && texto) { const t = norm(texto); if (/^(si|claro|dale|ok|okay|acepto|autorizo|de una|listo)\b/.test(t)) { await guardarGrab(true, 'texto: ' + texto.slice(0, 60)); return guardar(); } if (/^no\b/.test(t)) { await guardarGrab(false, 'texto: ' + texto.slice(0, 60)); return guardar(); } }
  const enFlujo = ['cat', 'sub', 'srv', 'est', 'dia', 'hora', 'ok', 'nombre', 'cita', 'cc'].includes(s.paso) && !s.d.bienvenida;   /* recién saludado no cuenta */
  if (s.esperaComent && texto && !enFlujo && ahoraMs - (s.esperaComent.ts || 0) < 24 * 3600000 && !esCortesia(texto)) {
    const it0 = interpretar(texto, { hoy: ahora.fecha });
    if (!it0.intencion || it0.intencion === 'saludo' && texto.length > 25) {
      const ec = s.esperaComent; s.esperaComent = null;
      if (store.comentar) await store.comentar(ec.id, { comentario: texto.slice(0, 1000), comentarioEn: ahoraMs });
      if ((ec.estrellas || 0) <= 2) await store.avisarHumano({ tel: tel10, nombre: s.nombre || entrada.perfil || '', creadoEn: ahoraMs, motivo: 'comentario de la calificación', detalle: texto.slice(0, 300) });
      out.push(txt('¡Gracias por tu comentario! 💖 Se lo hacemos llegar al equipo.')); return guardar();
    }
  }
  if (!texto && s.esperaComp && ahoraMs - s.esperaComp < 48 * 3600000 && ['image', 'document'].includes(entrada.tipo)) {   /* el comprobante de pago */
    s.esperaComp = 0;
    await store.avisarHumano({ tel: tel10, nombre: s.nombre || entrada.perfil || '', creadoEn: ahoraMs, motivo: 'mandó comprobante de pago' });
    out.push(txt('¡Gracias! 🙏 Recibimos tu comprobante. Nuestra anfitriona lo revisa y te confirma por aquí.')); return guardar();
  }
  if (!texto) {   /* audio, foto, video, documento, ubicación… */
    if (enFlujo) { out.push(txt('No puedo abrir audios ni fotos 🙈. Escoge una opción de la lista o escríbeme.')); return guardar(); }
    if (nueva || !s.paso) {   /* primer mensaje sin texto (el anuncio, una foto): el saludo con los servicios, una sola vez; si es foto o audio lo ve el equipo */
      if (['image', 'audio', 'voice', 'video', 'document'].includes(entrada.tipo)) await store.avisarHumano({ tel: tel10, nombre: s.nombre || entrada.perfil || '', creadoEn: ahoraMs, motivo: 'mandó ' + (entrada.tipo === 'image' ? 'una foto' : entrada.tipo === 'audio' || entrada.tipo === 'voice' ? 'un audio' : entrada.tipo) });
      s.avisoMedia = true; menu(); return guardar();
    }
    if (s.avisoMedia) return guardar();   /* ya avisamos: que lo vea una persona */
    s.avisoMedia = true; s.paso = 'menu'; s.d = {};
    await store.avisarHumano({ tel: tel10, nombre: s.nombre || entrada.perfil || '', creadoEn: ahoraMs, motivo: 'mandó ' + (entrada.tipo || 'un archivo') });
    out.push(botones(`¡Hola${nombre1() ? ', ' + nombre1() : ''}! 👋 Recibimos tu mensaje y alguien del equipo de *${negocio}* lo revisa y te responde por aquí.\n\nSi quieres agendar tú mismo, toca el botón 👇`, [['m:agendar', '📅 Agendar cita'], ['m:mis', '🗓️ Mis citas']]));
    return guardar();
  }
  if (!enFlujo && esCortesia(texto)) return guardar();   /* "gracias", "ok", un emoji: no hace falta contestar */
  if (s.paso === 'nombre') {
    const n = texto.replace(/\s+/g, ' ').replace(/[^\p{L} .'-]/gu, '').trim();
    const it = interpretar(texto, { hoy: ahora.fecha });
    if (it.intencion === 'cancelar' || it.intencion === 'menu') { menu(false); return guardar(); }
    if (n.length < 2 || n.length > 60) { out.push(txt('¿Me escribes tu nombre, por favor? Ej: _Ana Gómez_ o _Carlos Pérez_')); return guardar(); }
    s.nombre = n.split(' ').map(w => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w).join(' ');
    pedirConfirmacion(); return guardar();
  }
  const it = interpretar(texto, { hoy: ahora.fecha, servicios: servs, categorias: cats, estilistas: ests });
  if (CONFUSO_RE.test(norm(texto)) || /^\?+$/.test(String(texto).trim())) it.intencion = 'confundido';
  /* la IA lee lo que escribió con sus propias palabras ("arreglarme los pies", "quitarme el bigote", "alisado"...) y escoge
     del catálogo solo los servicios que pide; las fechas y horas las sigue leyendo el asistente. Si la IA no responde, sigue sin ella. */
  const pasoIA = nueva || !s.paso || ['menu', 'pregunta', 'cat', 'sub', 'srv'].includes(s.paso);
  let iaUsada = false;
  if (store.ia && cfg.waIA !== false && pasoIA && !it.servicioSeguro && !['mis', 'pago', 'cancelar', 'menu'].includes(it.intencion) && !(it.intencion === 'saludo' && norm(texto).split(' ').length <= 3)) {
    const ia = await store.ia(texto, { servicios: servs, categorias: cats, cfg }).catch(() => null); iaUsada = true;
    if (ia && typeof ia === 'object') {
      const ids = [...new Set((Array.isArray(ia.servicios) ? ia.servicios : []).map(String))].filter(id => gServ(id)).slice(0, 9);   /* (se recorta si pidió varias cosas juntas) */
      const k = String(ia.intencion || '');
      if (k === 'humano') it.intencion = 'humano';
      else if (k === 'mis_citas') it.intencion = 'mis';
      else if (k === 'pago') it.intencion = 'pago';
      else if (k === 'gift_card') it.intencion = 'gift';
      else if (k === 'confundido') it.intencion = 'confundido';
      else if (k === 'ubicacion' || k === 'horario') { it.faq = preguntaFrecuente(texto) === 'ambos' ? 'ambos' : k; if (!ids.length) { delete it.servicios; delete it.categoriaId; delete it.grupo; delete it.grupos; delete it.servicioSeguro; } }
      /* pidió cosas de dos grupos (uñas y algo en el pelo): se agenda la primera y luego se sigue con las demás */
      const actual = ids.length ? grupoDe(gCat(gServ(ids[0]).categoriaId)) : String(ia.grupo || '');
      const otros = [...new Set((Array.isArray(ia.otros_grupos) ? ia.otros_grupos : []).map(String))].filter(g => g !== actual && cats.some(c => grupoDe(c) === g)).slice(0, 2);
      if ((k === 'servicio' || k === 'precio') && otros.length && (ids.length || ia.grupo)) s.pend = { grupos: otros, ts: ahoraMs, actual, nuevo: true };
      if (k === 'precio') it.precio = true;
      /* pidió varias cosas para hacerse juntas (axilas y bigote, retiro y polygel): se agenda la primera y seguido las demás */
      if ((k === 'servicio' || k === 'precio') && ia.juntos === true && ids.length >= 2) { s.pend = { servicios: ids.slice(1, 3), ts: ahoraMs, actual: nomServ(gServ(ids[0])), nuevo: true }; ids.splice(1); ia.seguro = true; }
      if ((k === 'servicio' || k === 'precio') && ids.length) { const l = ia.seguro === true && ids.length === 1 ? ids : soloLoPedido(texto, ids); it.servicios = l; it.servicioSeguro = l.length === 1 && (ia.seguro === true || l.length < ids.length); delete it.categoriaId; delete it.grupo; delete it.grupos; }
      else if ((k === 'servicio' || k === 'precio') && ia.grupo && cats.some(c => grupoDe(c) === ia.grupo)) { delete it.servicios; delete it.categoriaId; delete it.grupos; it.grupo = ia.grupo; }
      else if (k === 'saludo' && !it.intencion) it.intencion = 'saludo';
    }
  }
  if (it.intencion === 'gift') { await humano('gift card'); return guardar(); }
  /* en medio de la reserva (día, hora, confirmar) la IA no se consulta para el servicio; si escribe una pregunta, se revisa si es dónde quedan */
  const faq = it.faq || preguntaFrecuente(texto) || (!iaUsada && !it.si && !it.no && !it.fecha && it.hora == null ? await faqDe(texto) : null);
  let faqAntes = '';
  if (faq && ((it.servicios && it.servicios.length) || it.categoriaId || it.grupo || it.grupos)) faqAntes = respuestaFrecuente(faq, cfg);   /* pregunta y pide servicio a la vez: contesta y sigue con la reserva, en el mismo mensaje */
  else if (faq) {   /* dónde quedamos / horario: se contesta y se sigue */
    const enRes = ['cat', 'sub', 'srv', 'est', 'dia', 'hora', 'ok'].includes(s.paso) && !s.d.bienvenida;
    s.fallos = 0;
    if (enRes) { await avanzar(respuestaFrecuente(faq, cfg)); return guardar(); }
    s.d = {};
    if (preguntar) { preguntarServicio(respuestaFrecuente(faq, cfg)); return guardar(); }
    s.paso = 'menu'; out.push(botones(`${respuestaFrecuente(faq, cfg)}\n\n¿Te ayudo a agendar tu cita? 👇`, [['m:agendar', '📅 Agendar cita'], ['m:mis', '🗓️ Mis citas']])); return guardar();
  }
  if (s.paso === 'ok' && it.si) { await reservar(); return guardar(); }
  if (s.paso === 'ok' && it.no) { noSuelta(); return guardar(); }
  if (it.intencion === 'humano') { await humano(); return guardar(); }
  if (it.intencion === 'confundido') {   /* "no entiendo", "cómo así": se le explica sencillo, sin volver a mandar la bienvenida */
    s.fallos = 0;
    if (['cat', 'sub', 'srv', 'est', 'dia', 'hora', 'ok'].includes(s.paso) && !s.d.bienvenida) { await avanzar('Te explico 😊 Estoy ayudándote a pedir tu cita. Toca el botón de abajo y escoge una opción de la lista. Si prefieres que te atienda una persona del equipo, escríbeme *asesora*.'); return guardar(); }
    s.paso = 'pregunta'; s.d = {};
    out.push(botones(`Te explico 😊 Soy ${cfg.asistenteNombre ? '*' + cfg.asistenteNombre + '*, ' : ''}la asistente virtual de *${negocio}*. Te ayudo a pedir tu cita por aquí: escríbeme qué te quieres hacer (por ejemplo _uñas tradicional_, _cepillado_ o _cejas_) y te muestro los horarios libres.\n\nSi prefieres hablar con una persona del equipo, toca el botón 👇`, [['m:humano', '💬 Atención personal']]));
    return guardar();
  }
  if (it.intencion === 'pago') { await mandarPago(); return guardar(); }
  if (it.intencion === 'menu') { menu(); return guardar(); }
  if (it.intencion === 'cancelar') { if (s.d.servId && ['est', 'dia', 'hora', 'ok'].includes(s.paso)) { noSuelta(); return guardar(); } if (s.paso && !['menu'].includes(s.paso)) out.push(txt('Listo, dejemos así. Cuando quieras, escríbeme 🙂')); menu(false); return guardar(); }
  if (it.intencion === 'mis') { await misCitas(); return guardar(); }
  const traeDatos = (it.servicios && it.servicios.length) || it.categoriaId || it.grupo || it.grupos || it.estilistaId || it.fecha || it.hora != null || (it.franja && ['hora', 'dia'].includes(s.paso));
  const enReserva = ['cat', 'sub', 'srv', 'est', 'dia', 'hora', 'ok'].includes(s.paso);
  if (traeDatos || it.intencion === 'agendar') {
    s.fallos = 0; delete s.d.bienvenida;
    if (!enReserva || it.intencion === 'agendar' && (it.servicios || it.categoriaId || it.grupo || it.grupos) && !s.d.servId) s.d = { reprog: s.d.reprog || null };
    aplicar(it);
    let aviso;
    if (s.d.cerrado) { aviso = `El ${diaLargo(s.d.cerrado)} no abrimos.`; s.d.cerrado = null; }
    if (!enReserva && (nueva || !s.paso || s.paso === 'menu')) aviso = (it.precio || PRECIO_RE.test(norm(texto)) ? `¡Hola${nombre1() ? ', ' + nombre1() : ''}! 👋 Te cuento los precios: escoge el que te interesa y te muestro los horarios libres.` : `¡Hola${nombre1() ? ', ' + nombre1() : ''}! 👋 Con gusto te agendo.`) + (aviso ? ' ' + aviso : '');
    if (faqAntes) aviso = unir(aviso, faqAntes);
    if (s.pend && s.pend.nuevo) { delete s.pend.nuevo; const sig = s.pend.servicios ? s.pend.servicios.map(id => nomServ(gServ(id))) : s.pend.grupos; aviso = (aviso ? aviso + '\n\n' : '') + `Te ayudo con ${sig.length > 1 ? 'todo' : 'las dos cosas'} 💗 Empecemos por *${s.pend.actual || 'la primera'}* y ${s.pend.servicios ? 'seguido te agendo' : 'después seguimos con'} *${sig.join('* y *')}*.`; }
    await avanzar(aviso); return guardar();
  }
  if (it.intencion === 'saludo' && s.paso === 'pregunta' && !nueva) { preguntarServicio(); return guardar(); }
  if (it.intencion === 'saludo' || nueva || !s.paso) { menu(); return guardar(); }
  /* no entendió: la primera vez la orienta hacia los servicios; si vuelve a no entender, le pasa la pregunta a una persona */
  if ((s.fallos || 0) >= 1) { await humano('no entendí'); return guardar(); }
  s.fallos = (s.fallos || 0) + 1;
  if (enReserva && !s.d.bienvenida) { await avanzar('No te entendí bien 🙈. Escoge una opción de la lista, o escríbeme algo como: _quiero cita para uñas el sábado a las 3_.'); return guardar(); }
  pedirCategoria(false, s.paso === 'pregunta'
    ? `No encontré ese servicio 🙈 Escríbemelo de otra forma (por ejemplo: _uñas_, _keratina_, _limpieza facial_ o _depilación_) o escoge aquí 👇`
    : `${nombre1() ? nombre1() + ', c' : 'C'}uéntame qué te quieres hacer y te muestro los servicios y los horarios libres 💖\n\nPuedes escribirme algo como _uñas_, _keratina_, _limpieza facial_ o _depilación_, o tocar *Ver servicios* 👇`);
  return guardar();
}

/* ---------------- respuestas a los mensajes automáticos ----------------
   rec:si|cambiar:<etapa>:<citaId> · cal:<5|4|2>:<ventaId> · piel:bien|duda:<ventaId> · sg:reag:<citaId> · sg:no:<id del envío> */
export async function registrarAuto(store, op, ahoraMs, s = {}, tel10 = '') {
  const [k, a, b, ...r] = String(op || '').split(':'), out = {};
  const suya = c => { const t = String((c && (c.telDigitos || c.telefono)) || '').replace(/\D/g, '').slice(-10); return c && (!tel10 || !t || t === tel10) ? c : null; };   /* solo su propia cita */
  if (k === 'rec' && (a === 'si' || a === 'cambiar')) {
    const cid = r.join(':') || b, et = r.length ? b : '';
    out.accion = a; out.cita = suya(store.citaPorId ? await store.citaPorId(cid) : null);
    const c = out.cita;
    if (a === 'si' && c && ocupa(c) && ['agendada', 'confirmada'].includes(c.estado || 'agendada')) {
      await store.actualizarCita(c.id, { ...(c.estado !== 'confirmada' ? { estado: 'confirmada' } : {}), confirmadaEn: ahoraMs, confirmadaPor: 'La clienta (WhatsApp)' });
      out.cita = { ...c, estado: 'confirmada' };
    }
    if (store.marcarAuto && et && out.cita) await store.marcarAuto(`${cid}_${et}`, { respuesta: a === 'si' ? 'confirmó' : 'quiere cambiar o cancelar', respuestaEn: ahoraMs }).catch(() => {});
  } else if (k === 'cal' && /^[1-5]$/.test(a)) {
    out.estrellas = +a; out.ventaId = [b, ...r].join(':');
    if (store.calificar) await store.calificar(out.ventaId, { estrellas: out.estrellas, en: ahoraMs, tel10 });
  } else if (k === 'sg' && a === 'reag') {
    const cid = [b, ...r].join(':'); out.cita = suya(store.citaPorId ? await store.citaPorId(cid) : null);
    if (store.marcarAuto) await store.marcarAuto('na_' + cid, { respuesta: 'quiere reagendar', respuestaEn: ahoraMs }).catch(() => {});
  } else if (k === 'piel' && (a === 'bien' || a === 'duda')) {
    out.accion = a; out.ref = [b, ...r].join(':');
    if (store.marcarAuto) await store.marcarAuto('piel_' + out.ref, { respuesta: a === 'bien' ? 'su piel está bien' : 'tiene una inquietud', respuestaEn: ahoraMs }).catch(() => {});
  } else if (k === 'sg' && a === 'no') {
    if (store.marcarAuto) await store.marcarAuto([b, ...r].join(':'), { respuesta: 'ahora no', respuestaEn: ahoraMs }).catch(() => {});
  }
  return out;
}

/* ---------------- store en memoria (simulador y pruebas) ---------------- */
export function storeMemoria(data) {
  const D = data; D.sesiones = D.sesiones || {}; D.avisos = D.avisos || [];
  let n = 0; const id = p => p + Date.now().toString(36) + (++n);
  const solapa = (c, x) => c.fecha === x.fecha && c.estilistaId && c.estilistaId === x.estilistaId && ocupa(c) && cruza(c, hm2min(x.hora), hm2min(x.hora) + x.duracion, x.huecos);
  return {
    D,
    cfg: async () => D.cfg,
    catalogo: async () => ({ categorias: [...D.categorias].sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99)), servicios: D.servicios.filter(x => x.activo !== false && x.tipo === 'servicio').sort((a, b) => (a.orden ?? 999) - (b.orden ?? 999)) }),
    estilistas: async () => D.usuarios.filter(u => u.activo && (u.atiende ?? u.rol === 'mesero') && !u.waNo && !u.noAgenda).sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99)),
    citasEntre: async (a, b) => D.citas.filter(c => c.fecha >= a && c.fecha <= b),
    clientePorTel: async t => D.clientes.find(c => String(c.telDigitos || c.telefono || '').replace(/\D/g, '').slice(-10) === t) || null,
    crearCliente: async c => { const i = id('cl'); D.clientes.push({ id: i, ...c, visitas: 0, gastado: 0, notas: '', creado: Date.now(), creadoPor: 'WhatsApp' }); return i; },
    reservar: async cita => { if (D.citas.some(c => solapa(c, cita))) return { ok: false }; const i = id('ct'); D.citas.push({ id: i, ...cita }); return { ok: true, id: i }; },
    citasDeCliente: async cid => D.citas.filter(c => c.clienteId === cid),
    actualizarCita: async (cid, x) => { const c = D.citas.find(z => z.id === cid); if (c) Object.assign(c, x); },
    actualizarCliente: async (cid, x) => { const c = D.clientes.find(z => z.id === cid); if (c) Object.assign(c, x); },
    sesion: async t => D.sesiones[t] ? JSON.parse(JSON.stringify(D.sesiones[t])) : null,
    guardarSesion: async (t, s) => { D.sesiones[t] = JSON.parse(JSON.stringify(s)); },
    avisarHumano: async a => { D.avisos.push(a); },
    urlQR: v => 'https://prueba.test/qr?v=' + v,
    registrarLead: async (tel, x) => { D.leads = D.leads || {}; D.leads[tel] = { ...(D.leads[tel] || {}), ...x }; },
    citaPorId: async cid => D.citas.find(c => c.id === cid) || null,
    marcarAuto: async (aid, x) => { D.auto = D.auto || {}; D.auto[aid] = { ...(D.auto[aid] || {}), ...x }; },
    calificar: async (vid, x) => { D.calif = D.calif || {}; D.calif[vid] = { ...(D.calif[vid] || {}), ...x }; D.auto = D.auto || {}; D.auto['cal_' + vid] = { ...(D.auto['cal_' + vid] || {}), respuesta: 'calificó ' + x.estrellas, estrellas: x.estrellas, respuestaEn: x.en }; },
    comentar: async (vid, x) => { D.calif = D.calif || {}; D.calif[vid] = { ...(D.calif[vid] || {}), ...x }; D.auto = D.auto || {}; D.auto['cal_' + vid] = { ...(D.auto['cal_' + vid] || {}), ...x }; },
  };
}
