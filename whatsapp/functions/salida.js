/* =====================================================================
   Mensajes que manda recepción desde la app por el WhatsApp del salón:
   cuando confirma una cita que la clienta pidió por WhatsApp, o cuando
   le dice que ese horario no alcanza. La app deja la orden en
   negocios/{nid}/waSalida y la función wasalida (index.js) la envía.
   ===================================================================== */
import { diaLargo, horaTxt, hm2min, durTxt, nomCliente } from './bot.js';

const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
const nombre1 = c => String((c && c.clienteNombre) || '').trim().split(/\s+/)[0] || '';
const servTxt = c => (c.servicios || []).map(z => nomCliente(z && z.nombre)).filter(Boolean).join(', ') || 'Tu cita';
const bloque = c => `✨ *${servTxt(c)}*\n${c.estilistaNombre ? '👤 Con ' + c.estilistaNombre + '\n' : ''}📅 ${cap(diaLargo(c.fecha))}\n🕒 ${horaTxt(hm2min(c.hora))}\n⏱ Tiempo estimado: ${durTxt(Number(c.duracion) || 30)}`;
const cambiada = c => (c.horaPedida && c.horaPedida !== c.hora) || (c.fechaPedida && c.fechaPedida !== c.fecha);

export function textoSalida({ tipo, citas, cfg = {}, nota = '' }) {
  const l = [...citas].sort((a, b) => String(a.fecha + a.hora).localeCompare(String(b.fecha + b.hora)));
  const n = nombre1(l[0]), extra = String(nota || '').trim().slice(0, 500);
  if (tipo === 'rechazar') {
    const c = l[0];
    return `${n ? n + ', qué' : 'Qué'} pena 🙏 No nos alcanza el tiempo para ${l.length > 1 ? 'tus citas' : `tu *${servTxt(c)}*`} del *${diaLargo(c.fecha)}* a las *${horaTxt(hm2min(c.hora))}*, así que no ${l.length > 1 ? 'quedaron agendadas' : 'quedó agendada'}.${extra ? '\n\n' + extra : ''}${l.some(x => x.reprogDe) ? '\n\nTu cita anterior sigue igual.' : ''}\n\nEscríbeme *menú* y escoge otro horario, o cuéntame qué hora te sirve y te ayudamos 💗`;
  }
  const mov = l.length === 1 && cambiada(l[0]) ? `\nTe la acomodamos ${l[0].fechaPedida && l[0].fechaPedida !== l[0].fecha ? `para el *${diaLargo(l[0].fecha)}* ` : ''}a las *${horaTxt(hm2min(l[0].hora))}* para que te alcance el tiempo 💗\n` : '';
  const dir = cfg.direccion ? `\n\n📍 ${cfg.direccion}` : '';
  return `✅ ¡${l.length > 1 ? 'Listas tus citas' : 'Lista tu cita'}${n ? ', ' + n : ''}! ${l.length > 1 ? 'Quedaron confirmadas' : 'Quedó confirmada'} ✨\n${mov}\n${l.map(bloque).join('\n\n')}${dir}${extra ? '\n\n' + extra : ''}${l.some(x => x.reprogDe) ? '\n\nTu cita anterior quedó cancelada.' : ''}\n\nTe esperamos con tu bebida favorita ✨ Si necesitas cambiarla o cancelarla, escríbeme *mis citas*.`;
}
