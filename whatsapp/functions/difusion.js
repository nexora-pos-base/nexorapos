/* ===================== DIFUSIONES POR WHATSAPP =====================
   Una promoción con video, enviada con una plantilla de Meta aprobada, a las clientas que escoge la app
   (las que no tienen cita y no pidieron dejar de recibir promociones).
   Ley 2300 de 2023 ("Dejen de fregar"): el contacto comercial solo de lunes a viernes de 7 a. m. a 7 p. m.
   y los sábados de 8 a. m. a 3 p. m.; nunca domingos ni festivos. Una prueba al número del salón se puede
   mandar a cualquier hora (no es contacto con clientes).
   Botones de la plantilla: dif:agendar:<id> (arranca la reserva) y dif:baja:<id> (no recibir más promociones). */
import { ahoraBog } from './bot.js';

/* festivos de Colombia (Ley 51 de 1983): fijos, los que se corren al lunes y los que dependen de la Pascua */
const pascua = y => {   /* domingo de Pascua (algoritmo anónimo gregoriano) */
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, mes - 1, dia);
};
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const alLunes = ms => { const w = new Date(ms).getUTCDay(); return w === 1 ? ms : ms + ((8 - w) % 7) * 864e5; };
export function festivosCO(y) {
  const f = new Set(), D = (m, d) => Date.UTC(y, m - 1, d), P = pascua(y);
  [[1, 1], [5, 1], [7, 20], [8, 7], [12, 8], [12, 25]].forEach(([m, d]) => f.add(iso(D(m, d))));
  [[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].forEach(([m, d]) => f.add(iso(alLunes(D(m, d)))));
  [-3, -2].forEach(n => f.add(iso(P + n * 864e5)));                 /* jueves y viernes santo */
  [43, 64, 71].forEach(n => f.add(iso(P + n * 864e5)));             /* Ascensión, Corpus Christi y Sagrado Corazón (ya en lunes) */
  return f;
}
/* ¿se puede escribirle a una clienta ahora? → { ok, txt } */
export function horarioLegal(ms = Date.now()) {
  const { fecha, min } = ahoraBog(ms), w = new Date(fecha + 'T12:00:00Z').getUTCDay();
  if (festivosCO(+fecha.slice(0, 4)).has(fecha)) return { ok: false, txt: 'Hoy es festivo: la ley no deja enviar promociones' };
  if (w === 0) return { ok: false, txt: 'Los domingos la ley no deja enviar promociones' };
  if (w === 6) return min >= 8 * 60 && min < 15 * 60 ? { ok: true } : { ok: false, txt: 'Los sábados solo se puede de 8 a. m. a 3 p. m.' };
  return min >= 7 * 60 && min < 19 * 60 ? { ok: true } : { ok: false, txt: 'De lunes a viernes solo se puede de 7 a. m. a 7 p. m.' };
}
export const PROMO_ID_OK = id => /^[a-z0-9_-]{1,40}$/i.test(String(id || ''));

/* el mensaje de la plantilla para una clienta */
export function mensajeDifusion(x, did, cliente) {
  const nombre1 = String((cliente && cliente.nombre) || '').trim().split(/\s+/)[0] || 'hola';
  const n = nombre1.charAt(0).toUpperCase() + nombre1.slice(1).toLowerCase();
  return { tipo: 'plantilla', nombre: x.plantilla, idioma: x.idioma || 'es', ...(x.video ? { video: x.video } : {}), params: [n], botones: [`dif:agendar:${did}`, `dif:baja:${did}`] };
}

/* manda la difusión. deps: { leerCliente(id), marcarCliente(id, x), enviar(destino, mensaje) → {ok,error}, progreso(x), ahora() } */
export async function enviarDifusion(x, did, deps) {
  const ahora = deps.ahora || (() => Date.now());
  const r = { enviados: 0, fallidos: 0, omitidos: 0, detalle: [] };
  const nota = (estado, id, nombre, motivo) => { if (r.detalle.length < 400) r.detalle.push({ id, nombre: String(nombre || '').slice(0, 40), estado, ...(motivo ? { motivo: String(motivo).slice(0, 120) } : {}) }); };
  if (x.prueba) {
    const d = String(x.prueba).replace(/\D/g, ''), destino = d.length === 10 ? '57' + d : d;
    if (destino.length < 11) return { ...r, estado: 'error', error: 'El número de prueba no es válido' };
    const e = await deps.enviar(destino, mensajeDifusion(x, did, { nombre: x.pruebaNombre || 'Prueba' }));
    return { ...r, enviados: e.ok ? 1 : 0, fallidos: e.ok ? 0 : 1, estado: e.ok ? 'terminada' : 'error', ...(e.ok ? {} : { error: e.error || 'no se pudo' }) };
  }
  const h = horarioLegal(ahora()); if (!h.ok) return { ...r, estado: 'fuera_de_horario', error: h.txt };
  const ids = (Array.isArray(x.clienteIds) ? x.clienteIds : []).filter(id => /^[A-Za-z0-9_-]{1,60}$/.test(String(id))).slice(0, 500);
  for (let i = 0; i < ids.length; i++) {
    const hh = horarioLegal(ahora()); if (!hh.ok) { r.parada = hh.txt; break; }   /* si se pasa de la hora (ej. sábado 3 p. m.), para ahí */
    const c = await deps.leerCliente(ids[i]);
    const tel = String((c && (c.telDigitos || c.telefono)) || '').replace(/\D/g, '');
    const destino = tel.length === 10 && tel[0] === '3' ? '57' + tel : tel.length >= 11 ? tel : '';
    if (!c) { r.omitidos++; nota('omitido', ids[i], '', 'ya no existe'); continue; }
    if (c.noPromo) { r.omitidos++; nota('omitido', c.id, c.nombre, 'pidió no recibir promociones'); continue; }
    if (!destino) { r.omitidos++; nota('omitido', c.id, c.nombre, 'sin celular válido'); continue; }
    if (x.promoId && c.difusiones && c.difusiones[x.promoId]) { r.omitidos++; nota('omitido', c.id, c.nombre, 'ya la recibió'); continue; }
    const e = await deps.enviar(destino, mensajeDifusion(x, did, c));
    if (e.ok) {
      r.enviados++; nota('enviado', c.id, c.nombre);
      await deps.marcarCliente(c.id, x.promoId ? { promoId: x.promoId, promo: x.promo || null, en: ahora(), did } : { en: ahora(), did });
    } else { r.fallidos++; nota('falló', c.id, c.nombre, e.error); }
    if (deps.progreso && (i % 5 === 4)) await deps.progreso({ enviados: r.enviados, fallidos: r.fallidos, omitidos: r.omitidos, total: ids.length });
    if (deps.pausa) await deps.pausa();
  }
  return { ...r, estado: 'terminada', total: ids.length };
}
