/* Prueba la clave de Gemini con unas frases de ejemplo (Cloud Shell: bash whatsapp/desplegar.sh probar-ia) */
import { iaPedir } from '../ia.js';
const categorias = [{ id: 'k1', nombre: 'Uñas · Técnicas en uña natural' }, { id: 'k2', nombre: 'Cabello · Keratinas y aminoácidos' }, { id: 'k3', nombre: 'Depilación · Mujer – rostro' }, { id: 'k4', nombre: 'Uñas · Pedispa – experiencia sensorial' }];
const servicios = [{ id: 'a1', nombre: 'Pies Lumière', categoriaId: 'k1', precio: 70000 }, { id: 'a2', nombre: 'Manos Seda', categoriaId: 'k1', precio: 40000 }, { id: 'a3', nombre: 'Cabello Largo', categoriaId: 'k2', precio: 200000 }, { id: 'a6', nombre: 'Cabello Corto', categoriaId: 'k2', precio: 200000 }, { id: 'a7', nombre: 'Cabello Medio', categoriaId: 'k2', precio: 200000 }, { id: 'a4', nombre: 'Labio Nube - Bozo', categoriaId: 'k3', precio: 10000 }, { id: 'a5', nombre: 'Oasis Seda - Pedispa + Esmaltado Tradicional', categoriaId: 'k4', precio: 65000 }];
const ctx = { servicios, categorias, cfg: { nombre: 'Imperial Studio by KTC' } };
for (const t of ['quiero arreglarme los pies con un esmalte que me dure harto', 'algo pa alisarme el pelo', 'keratina para pelo largo', 'me quiero quitar el bigotico', 'quiero hablar con una asesora', 'por donde es que queda eso']) {
  const r = await iaPedir({ texto: t, ctx, clave: (process.env.GEMINI_API_KEY || '').trim() });
  console.log(r.error ? `✗ ${t} → ${r.error}` : `✓ ${t} → ${JSON.stringify(r.out)}`);
}
