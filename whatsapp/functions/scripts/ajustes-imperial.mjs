/* Ajustes del asistente de WhatsApp de Imperial (dic 2026):
   bienvenida de Paty, sin abono los dos primeros meses (desde el 11 de febrero de 2027).
   Uso en Cloud Shell:  node scripts/ajustes-imperial.mjs drZ028x4BYbehCY56axtvyzH9Eq1 */
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
const [nid] = process.argv.slice(2);
if (!nid) { console.error('Uso: node scripts/ajustes-imperial.mjs <nid>'); process.exit(1); }
initializeApp({ projectId: 'nexora-pos-4bc3b' });
const ref = getFirestore().collection('negocios').doc(nid).collection('config').doc('general');
await ref.set({ waBienvenida: readFileSync('scripts/bienvenida-imperial.txt', 'utf8').trim(), asistenteNombre: 'Paty', waAbono: { desde: '2027-02-11' } }, { merge: true });
const d = (await ref.get()).data() || {};
console.log('LISTO ' + (d.nombre || nid) + ' | asistente: ' + d.asistenteNombre + ' | abono desde: ' + (d.waAbono || {}).desde + ' | pasaporte: ' + ((d.cuponera || {}).meta || 'sin guardar') + ' visitas');
