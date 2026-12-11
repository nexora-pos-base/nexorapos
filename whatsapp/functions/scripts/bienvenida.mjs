/* Guarda el mensaje de bienvenida del asistente de WhatsApp de un negocio.
   Uso en Cloud Shell:  node scripts/bienvenida.mjs <nid> scripts/bienvenida-imperial.txt */
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
const [nid, archivo] = process.argv.slice(2);
if (!nid || !archivo) { console.error('Uso: node scripts/bienvenida.mjs <nid> <archivo.txt>'); process.exit(1); }
const texto = readFileSync(archivo, 'utf8').trim();
initializeApp({ projectId: 'nexora-pos-4bc3b' });
const ref = getFirestore().collection('negocios').doc(nid).collection('config').doc('general');
await ref.set({ waBienvenida: texto }, { merge: true });
const d = (await ref.get()).data() || {};
console.log('Bienvenida guardada para ' + (d.nombre || nid) + ':\n' + d.waBienvenida);
