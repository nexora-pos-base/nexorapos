/* =====================================================================
   NEXORA POS · La IA del WhatsApp (Gemini de Google)
   Lee lo que escribió la clienta con sus propias palabras y devuelve qué quiere
   y los ids del catálogo que pide. No escribe respuestas: el asistente (bot.js)
   le contesta con los datos reales de la agenda.
   ===================================================================== */
export const IA_MODELO = 'gemini-3.5-flash-lite';
export const IA_RESPALDO = 'gemini-3.1-flash-lite';   /* si el principal está saturado (503/429), se intenta una vez con este */
export const IA_INTENCIONES = ['servicio', 'precio', 'ubicacion', 'horario', 'mis_citas', 'pago', 'gift_card', 'humano', 'confundido', 'saludo', 'otra'];

export function iaPrompt({ servicios, categorias, cfg }) {
  const cat = id => categorias.find(c => c.id === id);
  const grupos = [...new Set(categorias.map(c => String(c.nombre || '').split(' · ')[0].trim()))];
  const lineas = servicios.map(x => { const c = cat(x.categoriaId), d = String(x.descripcion || '').trim(); return `${x.id} | ${c ? c.nombre : ''} | ${x.nombre}${d ? ' (' + d + ')' : ''} | $${Math.round(Number(x.precio) || 0)}`; }).join('\n');
  return `Lees los mensajes de WhatsApp que les escriben las clientas a ${(cfg && cfg.nombre) || 'un salón de belleza'} (Barranquilla, Colombia) y decides qué quieren. Respondes solo con el JSON pedido.

intencion:
- "servicio": quiere hacerse algo, pregunta por un servicio o su precio, o quiere agendar.
- "ubicacion": pregunta dónde estamos o cómo llegar, escrito como sea y aunque tenga errores: "dónde están", "dónde quedan", "dnd estan", "la dirección", "la ubicación", "pásame la ubi", "cómo llego", "pa llegar allá", "por qué lado quedan", "en qué parte/barrio", "tienen local", "mándame el pin". "horario": a qué hora abrimos o cerramos o qué días atendemos.
- "mis_citas": ya tiene una cita y la quiere ver, cambiar o cancelar. "pago": pide los datos para pagar o consignar. "gift_card": quiere una gift card o bono de regalo.
- "humano": SOLO si pide hablar con una persona, una asesora o atención personalizada, o que la llamen. Si nombra a una experta para su servicio NO es "humano".
- "confundido": no entiende lo que le contestamos o pide que le expliquen ("no entiendo", "no entendí", "cómo así", "qué es eso", "explícame", "?").
- "saludo": solo saluda o pide información sin decir de qué. "otra": cualquier otra cosa.

servicios: SOLO los ids del catálogo de lo que la clienta pidió, el más probable primero, máximo 6. Solo ids que estén en el catálogo.
No agregues servicios parecidos, combos, adicionales ni otras opciones que ella no nombró: si pide "pedicure semipermanente" es solo la pedicura semipermanente (no el combo de manos y pies ni el pedispa); si pide "pedispa" son solo los pedispa; si pide "laminado de cejas" es solo el laminado (no los combos).
Entiende como habla la gente, con errores de ortografía y palabras de Colombia: "arreglarme las uñas", "hacerme los pies", "mani y pedi", "semi", "quitarme el bigote", "los vellos de la cara", "alisado", "cepillado", "pintarme el pelo", "las canas", "las cejas con henna", "el facial", etc.
En este salón: "Lumière" es semipermanente; "Seda" es esmaltado tradicional; "Pedispa" y "Pies" son pedicure; "Manos" es manicure; "Blower y peinados" es cepillado; "Keratinas y aminoácidos" son los alisados.
En uñas: "lo normal", "normalito", "sencillo", "básico", "común", "esmalte normal", "convencional" o "tradicional" es Seda (tradicional), NUNCA Lumière. "Semi", "semipermanente", "que me dure", "en gel" es Lumière. "Manos y pies" o "mani y pedi" son los combos (Dúo). Si solo dice "uñas" con un tipo (normal o semi) y no dice si manos o pies, devuelve los de manos, los de pies y el combo de ese tipo, y seguro false.
Los servicios con "(hombre)" o de categorías "Hombre" son para hombres: inclúyelos solo si dice que es para un hombre.
Si pide algo muy general y no se sabe cuál ("uñas", "el cabello", "depilación"), deja servicios vacío y pon en grupo uno de estos nombres exactos: ${grupos.join(', ')}.
Si el servicio tiene variantes (corto, medio, largo, extra largo, abundante, 1 o 2 tubos, mujer u hombre) y la clienta no dijo cuál, devuelve todas las variantes y seguro false.
seguro: true si lo que pidió corresponde a un solo servicio del catálogo.
juntos: true solo si pide dos o más servicios distintos que se quiere hacer TODOS en la misma visita (por ejemplo "axilas y bigote", "retirarme el acrílico y ponerme polygel"): pon en servicios uno por cada cosa, en el orden en que se hacen (el retiro primero). Si existe un combo que ya incluye todo (por ejemplo el "Dúo" de manos y pies), usa el combo y juntos false. Si son opciones para escoger una, juntos false.
Si pide cosas de dos o más grupos distintos (por ejemplo "uñas y algo en el pelo", "cejas y depilación de axilas"), pon en servicios o en grupo solo lo del primer grupo que nombró, y en otros_grupos los nombres exactos de los demás grupos (de la misma lista de grupos).

CATÁLOGO (id | categoría | servicio | precio):
${lineas}`;
}

/* llama a Gemini con la clave de AI Studio; devuelve { out } o { error, pausar }. Si está saturado, prueba el modelo de respaldo */
export async function iaPedir(o) {
  const r = await iaPedir1(o);
  if (r.error && /^(429|500|503)\b/.test(r.error) && (o.modelo || IA_MODELO) !== IA_RESPALDO) { const r2 = await iaPedir1({ ...o, modelo: IA_RESPALDO, ms: 6000 }); if (!r2.error) return r2; }
  return r;
}
async function iaPedir1({ texto, ctx, clave, modelo = IA_MODELO, ms = 8000 }) {
  if (!clave) return { error: 'sin clave', pausar: true };
  const body = {
    systemInstruction: { parts: [{ text: iaPrompt(ctx) }] },
    contents: [{ role: 'user', parts: [{ text: String(texto).slice(0, 600) }] }],
    generationConfig: { maxOutputTokens: 400, responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: { intencion: { type: 'STRING', enum: IA_INTENCIONES }, servicios: { type: 'ARRAY', items: { type: 'STRING' } }, seguro: { type: 'BOOLEAN' }, grupo: { type: 'STRING' }, otros_grupos: { type: 'ARRAY', items: { type: 'STRING' } }, juntos: { type: 'BOOLEAN' } }, required: ['intencion', 'servicios'] } },
  };
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo || IA_MODELO}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': clave, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ac.signal });
    if (!r.ok) { const e = await r.text(); return { error: `${r.status}: ${e.slice(0, 300)}`, pausar: [400, 401, 403, 404].includes(r.status) }; }
    const j = await r.json(), t = ((((j.candidates || [])[0] || {}).content || {}).parts || []).map(p => p.text || '').join('');
    return { out: JSON.parse(t) };
  } catch (e) { return { error: String(e && e.message || e) }; } finally { clearTimeout(to); }
}
