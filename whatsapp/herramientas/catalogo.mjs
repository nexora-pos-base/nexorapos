/* =====================================================================
   Catálogo de Imperial Studio reorganizado por zona, para que el cliente
   encuentre rápido lo que busca (en la app y en el WhatsApp).
   "Grupo · Subgrupo": el asistente muestra primero los grupos y, si un
   grupo tiene varios subgrupos, pregunta cuál antes de mostrar servicios.
   ===================================================================== */
export const CATEGORIAS = [
  ['Uñas manos · Manicura y retiro', '#9a5a6e'],
  ['Uñas manos · Rubber y recubrimientos', '#9a5a6e'],
  ['Uñas manos · Uñas acrílicas y polygel', '#9a5a6e'],
  ['Uñas manos · Decoración y efectos', '#9a5a6e'],
  ['Uñas pies', '#b07a85'],
  ['Uñas manos + pies', '#7a5636'],
  ['Depilación mujer · Rostro', '#a8742d'],
  ['Depilación mujer · Cuerpo y bikini', '#a8742d'],
  ['Depilación mujer · Combos', '#a8742d'],
  ['Depilación hombre · Rostro', '#5a6b8c'],
  ['Depilación hombre · Cuerpo', '#5a6b8c'],
  ['Depilación hombre · Zona íntima', '#5a6b8c'],
  ['Depilación hombre · Combos', '#5a6b8c'],
  ['Cejas', '#3e6f6a'],
  ['Pestañas', '#8a6f9c'],
];

const n = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s*\(hombre\)\s*/g, ' ').replace(/\bimperial\b/g, ' ').replace(/[^a-z0-9+]+/g, ' ').trim();
const ROSTRO_M = new Set(['cejas', 'bozo', 'nariz', 'barbilla', 'patilla', 'rostro completo']);
const ROSTRO_H = new Set(['cejas', 'nariz', 'orejas', 'pomulos', 'cuello', 'rostro completo', 'rostro completo + cuello']);
const INTIMA_H = /\b(intima|gluteos|intergluteo)\b/;

/* categoría nueva para un servicio, según su nombre y la categoría donde estaba.
   null = no se mueve (servicios que no son de estas categorías). */
export function destino(nombre, catVieja) {
  const s = n(nombre), c = n(catVieja);
  if (c === 'unas ritual') {
    if (/\bcombo\b/.test(s) || (/manicura/.test(s) && /pedicura/.test(s))) return 'Uñas manos + pies';
    if (/pedicura/.test(s)) return 'Uñas pies';
    return 'Uñas manos · Manicura y retiro';
  }
  if (c === 'sistemas en una natural') return 'Uñas manos · Rubber y recubrimientos';
  if (c === 'sets de extension') return 'Uñas manos · Uñas acrílicas y polygel';
  if (c === 'retiro de sistema') return 'Uñas manos · Manicura y retiro';
  if (c === 'arte') return 'Uñas manos · Decoración y efectos';
  if (c === 'pedispa sensorial') return 'Uñas pies';
  if (c === 'depilacion mujer') {
    if (ROSTRO_M.has(s)) return 'Depilación mujer · Rostro';
    if (s.includes('+')) return 'Depilación mujer · Combos';
    return 'Depilación mujer · Cuerpo y bikini';
  }
  if (c === 'depilacion hombre') {
    if (ROSTRO_H.has(s)) return 'Depilación hombre · Rostro';
    if (INTIMA_H.test(s)) return 'Depilación hombre · Zona íntima';
    if (s.includes('+')) return 'Depilación hombre · Combos';
    return 'Depilación hombre · Cuerpo';
  }
  if (c === 'cejas diseno y color') return 'Cejas';
  if (c === 'pestanas') return 'Pestañas';
  return null;
}
