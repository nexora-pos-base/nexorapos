/* Enciende los mensajes automáticos de un negocio (solo lo que no se haya configurado antes en Ajustes)
   y marca su número de YCloud para que el servidor sepa desde dónde enviar.
   Uso en Cloud Shell:  node scripts/ajustes-auto.mjs drZ028x4BYbehCY56axtvyzH9Eq1 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
const [nid] = process.argv.slice(2);
if (!nid) { console.error('Uso: node scripts/ajustes-auto.mjs <nid>'); process.exit(1); }
initializeApp({ projectId: 'nexora-pos-4bc3b' });
const db = getFirestore(), ref = db.collection('negocios').doc(nid).collection('config').doc('general');
const d = (await ref.get()).data() || {};
/* los que usan plantillas de Meta quedan apagados hasta que Meta las apruebe; "cotizando" no usa plantilla y queda encendido */
if (!d.waAuto) await ref.set({ waAuto: { activo: true, rec: false, r24: true, r4: true, r1: true, cal: false, na: false, cot: true, desde: Date.now() } }, { merge: true });
const nums = await db.collection('waNumeros').where('nid', '==', nid).get();
let n = 0; for (const x of nums.docs) if (/^57\d{10}$/.test(x.id)) { await x.ref.set({ canal: 'yc' }, { merge: true }); n++; }
const a = ((await ref.get()).data() || {}).waAuto || {};
console.log('LISTO automáticos: ' + (a.activo ? 'encendidos' : 'apagados') + ' | recordatorios: ' + (a.rec ? 'sí' : 'cuando Meta apruebe') + ' | calificación: ' + (a.cal ? 'sí' : 'cuando Meta apruebe') + ' | cotizando: ' + (a.cot ? 'sí' : 'no') + ' | número YCloud marcado: ' + n);
