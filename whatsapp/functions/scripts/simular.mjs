/* Simula conversaciones con el asistente usando el catálogo, el equipo y la agenda REALES del salón,
   con la IA prendida, sin escribir nada en Firestore ni mandar mensajes (todo queda en memoria).
   Cloud Shell:  bash whatsapp/desplegar.sh simular            (las conversaciones de prueba de abajo)
                 bash whatsapp/desplegar.sh simular "frase 1" "frase 2"   (solo esas frases, cada una como primer mensaje) */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { atender, storeMemoria, ahoraBog } from '../bot.js';
import { iaPedir } from '../ia.js';

initializeApp({ projectId: process.env.GOOGLE_CLOUD_PROJECT || 'nexora-pos-4bc3b' });
const db = getFirestore();
const alias = (await db.doc('alias/' + (process.env.NEGOCIO || 'imperial')).get()).data() || {};
const neg = db.collection('negocios').doc(alias.nid);
const hoy = ahoraBog(Date.now()).fecha;
const lista = q => q.docs.map(d => ({ id: d.id, ...d.data() }));
const [cfg, cats, prods, us, citas] = await Promise.all([neg.collection('config').doc('general').get(), neg.collection('categorias').get(), neg.collection('productos').where('tipo', '==', 'servicio').get(), neg.collection('usuarios').get(), neg.collection('citas').where('fecha', '>=', hoy).get()]);
const CLAVE = (process.env.GEMINI_API_KEY || '').trim();

const CONVERSACIONES = [
  ['Hola buenas tardes, quisiera saber el precio de las uñas'],
  ['quiero hacerme las uñas en semipermanente mañana'],
  ['Hola, para una cita de manicure y pedicure tradicional el sábado'],
  ['cuanto vale la keratina'],
  ['tienen disponibilidad hoy para cejas?'],
  ['Buenas, me quiero hacer un alisado, tengo el pelo largo'],
  ['Hola quiero agendar para depilarme las axilas y el bigote'],
  ['q precio tiene el acrilico'],
  ['Hola! Vi su publicación en Instagram, me interesa el pedispa'],
  ['dónde están ubicados y hasta qué hora atienden?'],
  ['Me pueden atender ya?'],
  ['precio de builder en uña natural'],
  ['quiero retirarme el acrílico y ponerme polygel'],
  ['masaje relajante'],
  ['pestañas pelo a pelo'],
  ['limpieza facial'],
  ['quiero un corte de cabello'],
  ['Hola', 'uñas tradicional'],
  ['Hola', 'quiero arreglarme las manos', { toca: /Manos Seda/i }],
];

const PEND = process.argv.slice(2);
const convs = PEND.length ? PEND.map(t => [t]) : CONVERSACIONES;
const titulo = b => b.titulo || b[1] || '';
const textoDe = m => [m.texto || '', ...(m.botones || []).map(b => '[' + titulo(b) + ']'), ...((m.secciones || []).flatMap(s => (s.filas || []).map(f => '   • ' + titulo(f) + (f.desc ? ' — ' + f.desc : ''))))].filter(Boolean).join('\n');
let k = 0;
for (const conv of convs) {
  const D = { cfg: cfg.data() || {}, categorias: lista(cats), servicios: lista(prods), usuarios: lista(us), clientes: [], citas: lista(citas) };
  const st = storeMemoria(D);
  st.ia = async (texto, ctx) => { if (!CLAVE) return null; const r = await iaPedir({ texto, ctx, clave: CLAVE }); return r.error ? null : r.out; };
  const tel = '57300000' + String(1000 + (++k)).slice(-4);
  let out = [], n = 0;
  console.log('\n══════════════════════════════════════════');
  for (const paso of conv) {
    let e = { texto: paso };
    if (paso && paso.toca) {
      const b = out.flatMap(m => [...(m.botones || []), ...((m.secciones || []).flatMap(s => s.filas || []))]).find(x => paso.toca.test(titulo(x)));
      if (!b) { console.log('   (no hay un botón ' + paso.toca + ')'); break; }
      e = { opcion: b.id || b[0] }; console.log('👆 ' + titulo(b));
    } else console.log('👩 ' + paso);
    out = await atender({ store: st, entrada: { tel, id: 'sim' + k + '_' + (++n), perfil: 'Clienta Prueba', ...e } });
    for (const m of out) console.log('🤖 ' + textoDe(m).replace(/\n/g, '\n   '));
  }
}
process.exit(0);
