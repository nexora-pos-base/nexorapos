/* =====================================================================
   Reorganiza el catálogo de un negocio con las categorías de catalogo.mjs.
   Se corre desde Cloud Shell, dentro de whatsapp/functions:

     node ../herramientas/reorganizar-catalogo.mjs            (solo muestra qué haría)
     node ../herramientas/reorganizar-catalogo.mjs --aplicar  (lo hace)

   Antes de cambiar nada guarda un respaldo de categorías y servicios en la
   carpeta de inicio (respaldo-catalogo-....json). No toca ventas ni citas:
   los servicios conservan su id, nombre, precio y duración.
   ===================================================================== */
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { CATEGORIAS, destino } from './catalogo.mjs';

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const admin = require('firebase-admin');
admin.initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'nexora-pos-4bc3b' });
const db = admin.firestore();

const aplicar = process.argv.includes('--aplicar');
const alias = (process.argv.find(a => a.startsWith('--negocio=')) || '--negocio=imperial').split('=')[1];
const nid = ((await db.doc(`alias/${alias}`).get()).data() || {}).nid;
if (!nid) { console.error('No encontré el negocio', alias); process.exit(1); }
const ref = c => db.collection('negocios').doc(nid).collection(c);
const lista = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
const cats = lista(await ref('categorias').get()), prods = lista(await ref('productos').get());
const nom = s => String(s || '').trim().toLowerCase();

const resp = path.join(os.homedir(), `respaldo-catalogo-${alias}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
fs.writeFileSync(resp, JSON.stringify({ nid, categorias: cats, productos: prods }, null, 1));
console.log(`Respaldo: ${resp} (${cats.length} categorías, ${prods.length} servicios y productos)\n`);

/* categorías nuevas: se reutiliza la que ya tenga ese nombre */
const idDe = {};
const nuevas = [];
CATEGORIAS.forEach(([nombre, color], i) => {
  const ya = cats.find(c => nom(c.nombre) === nom(nombre));
  if (ya) idDe[nombre] = ya.id; else { idDe[nombre] = ref('categorias').doc().id; nuevas.push({ id: idDe[nombre], nombre, color, orden: i + 1 }); }
});
const catDe = id => cats.find(c => c.id === id);
const mov = [];
for (const p of prods) {
  const c = catDe(p.categoriaId); if (!c) continue;
  const d = destino(p.nombre, c.nombre); if (!d || idDe[d] === p.categoriaId) continue;
  mov.push({ p, de: c.nombre, a: d });
}
const quedan = id => prods.filter(p => (mov.find(m => m.p.id === p.id) ? idDe[mov.find(m => m.p.id === p.id).a] : p.categoriaId) === id).length;
const usadas = new Set(Object.values(idDe));
const borrar = cats.filter(c => !usadas.has(c.id) && destino('x', c.nombre) && quedan(c.id) === 0);

const porDestino = {};
mov.forEach(m => (porDestino[m.a] = porDestino[m.a] || []).push(m.p.nombre));
CATEGORIAS.forEach(([k]) => { const total = quedan(idDe[k]); console.log(`${k}: ${total} servicios${porDestino[k] ? ` (${porDestino[k].length} se mueven aquí)` : ''}`); });
console.log(`\nCategorías nuevas: ${nuevas.length} · servicios que cambian de categoría: ${mov.length} · categorías viejas que quedan vacías y se quitan: ${borrar.map(c => c.nombre).join(', ') || 'ninguna'}`);
const otras = cats.filter(c => !usadas.has(c.id) && !borrar.includes(c));
if (otras.length) console.log('Se quedan igual:', otras.map(c => `${c.nombre} (${quedan(c.id)})`).join(', '));

if (!aplicar) { console.log('\nNo cambié nada. Para hacerlo: node ../herramientas/reorganizar-catalogo.mjs --aplicar'); process.exit(0); }

let b = db.batch(), n = 0;
const paso = async () => { if (++n % 400 === 0) { await b.commit(); b = db.batch(); } };
for (const c of nuevas) { b.set(ref('categorias').doc(c.id), { nombre: c.nombre, color: c.color, orden: c.orden }); await paso(); }
for (const [i, [nombre, color]] of CATEGORIAS.entries()) { if (!nuevas.some(c => c.nombre === nombre)) { b.update(ref('categorias').doc(idDe[nombre]), { orden: i + 1, color }); await paso(); } }
otras.forEach((c, i) => { b.update(ref('categorias').doc(c.id), { orden: CATEGORIAS.length + 1 + i }); });
for (const m of mov) { b.update(ref('productos').doc(m.p.id), { categoriaId: idDe[m.a] }); await paso(); }
for (const c of borrar) { b.delete(ref('categorias').doc(c.id)); await paso(); }
await b.commit();
console.log('\n✔ Catálogo reorganizado.');
process.exit(0);
