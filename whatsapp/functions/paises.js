/* =====================================================================
   NEXORA POS · De qué país es un número de celular
   La misma función está copiada en pos-imperial/index.html (paisTel):
   si se cambia aquí, se cambia allá (la prueba /tmp/t/paises_test.mjs
   compara las dos).
   - Con + o 00 adelante: el código del país que trae.
   - Sin código: 10 dígitos que empiezan por 3 (o fijo 60x) = Colombia;
     0414/0424/0412/0416/0426 = Venezuela; 09 + 8 = Ecuador; 11 dígitos
     con 1 = EE. UU./Canadá; 10 dígitos que no son de Colombia = se
     asume EE. UU. pero se marca "dudoso".
   ===================================================================== */
/* PAISES_INICIO */
const PAIS_TEL = [
  ['57', 'Colombia', '🇨🇴'], ['58', 'Venezuela', '🇻🇪'], ['1', 'Estados Unidos', '🇺🇸'], ['52', 'México', '🇲🇽'], ['593', 'Ecuador', '🇪🇨'],
  ['51', 'Perú', '🇵🇪'], ['507', 'Panamá', '🇵🇦'], ['506', 'Costa Rica', '🇨🇷'], ['34', 'España', '🇪🇸'], ['39', 'Italia', '🇮🇹'],
  ['33', 'Francia', '🇫🇷'], ['49', 'Alemania', '🇩🇪'], ['44', 'Reino Unido', '🇬🇧'], ['351', 'Portugal', '🇵🇹'], ['31', 'Países Bajos', '🇳🇱'],
  ['32', 'Bélgica', '🇧🇪'], ['41', 'Suiza', '🇨🇭'], ['43', 'Austria', '🇦🇹'], ['353', 'Irlanda', '🇮🇪'], ['46', 'Suecia', '🇸🇪'],
  ['47', 'Noruega', '🇳🇴'], ['45', 'Dinamarca', '🇩🇰'], ['48', 'Polonia', '🇵🇱'], ['30', 'Grecia', '🇬🇷'], ['54', 'Argentina', '🇦🇷'],
  ['56', 'Chile', '🇨🇱'], ['55', 'Brasil', '🇧🇷'], ['591', 'Bolivia', '🇧🇴'], ['595', 'Paraguay', '🇵🇾'], ['598', 'Uruguay', '🇺🇾'],
  ['53', 'Cuba', '🇨🇺'], ['502', 'Guatemala', '🇬🇹'], ['503', 'El Salvador', '🇸🇻'], ['504', 'Honduras', '🇭🇳'], ['505', 'Nicaragua', '🇳🇮'],
  ['297', 'Aruba', '🇦🇼'], ['599', 'Curazao', '🇨🇼'], ['61', 'Australia', '🇦🇺'], ['7', 'Rusia', '🇷🇺'], ['86', 'China', '🇨🇳'],
  ['81', 'Japón', '🇯🇵'], ['82', 'Corea del Sur', '🇰🇷'], ['91', 'India', '🇮🇳'], ['972', 'Israel', '🇮🇱'], ['971', 'Emiratos Árabes', '🇦🇪'],
  ['90', 'Turquía', '🇹🇷'], ['27', 'Sudáfrica', '🇿🇦'], ['20', 'Egipto', '🇪🇬'], ['212', 'Marruecos', '🇲🇦'], ['234', 'Nigeria', '🇳🇬'],
  ['36', 'Hungría', '🇭🇺'], ['40', 'Rumania', '🇷🇴'], ['420', 'República Checa', '🇨🇿'], ['380', 'Ucrania', '🇺🇦'], ['358', 'Finlandia', '🇫🇮'],
  ['64', 'Nueva Zelanda', '🇳🇿'], ['63', 'Filipinas', '🇵🇭'], ['62', 'Indonesia', '🇮🇩'], ['60', 'Malasia', '🇲🇾'], ['65', 'Singapur', '🇸🇬'],
  ['66', 'Tailandia', '🇹🇭'], ['84', 'Vietnam', '🇻🇳'], ['966', 'Arabia Saudita', '🇸🇦'], ['974', 'Catar', '🇶🇦'], ['592', 'Guyana', '🇬🇾'],
  ['597', 'Surinam', '🇸🇷'], ['509', 'Haití', '🇭🇹'], ['501', 'Belice', '🇧🇿'], ['376', 'Andorra', '🇦🇩'], ['352', 'Luxemburgo', '🇱🇺']
];
/* dentro del +1: áreas que no son de Estados Unidos */
const NANP_OTROS = { 'República Dominicana|🇩🇴': ['809', '829', '849'], 'Puerto Rico|🇵🇷': ['787', '939'], 'Canadá|🇨🇦': ['204', '226', '236', '249', '250', '263', '289', '306', '343', '354', '365', '367', '368', '382', '403', '416', '418', '428', '431', '437', '438', '450', '468', '474', '506', '514', '519', '548', '579', '581', '584', '587', '604', '613', '639', '647', '672', '683', '705', '709', '742', '753', '778', '780', '782', '807', '819', '825', '867', '873', '879', '902', '905'], 'Jamaica|🇯🇲': ['876', '658'], 'Trinidad y Tobago|🇹🇹': ['868'], 'Bahamas|🇧🇸': ['242'], 'Barbados|🇧🇧': ['246'] };
function telGrupos(n) { return n.length === 10 ? n.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3') : n.length === 9 ? n.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : n.length === 8 ? n.replace(/(\d{4})(\d{4})/, '$1 $2') : n.replace(/(\d{3})(?=\d{4,})/g, '$1 ').trim(); }
function paisTel(t) {
  const s = String(t || '').trim(), mas = /^(\+|00)/.test(s.replace(/[\s()-]/g, ''));
  let d = s.replace(/\D/g, ''); if (/^00/.test(d) && mas) d = d.slice(2);
  if (d.length < 7) return { ok: false, dig: d, corto: true };
  let intl = '', dudoso = false;
  if (mas) intl = d;
  else if (d.length === 10 && /^(3|60)/.test(d)) intl = '57' + d;
  else if (d.length === 12 && /^57(3|60)/.test(d)) intl = d;
  else if (d.length === 11 && /^04(1[246]|2[46])/.test(d)) intl = '58' + d.slice(1);
  else if (d.length === 10 && /^09/.test(d)) intl = '593' + d.slice(1);
  else if (d.length === 11 && /^1[2-9]/.test(d)) intl = d;
  else if (d.length === 10 && /^[2-9]/.test(d)) { intl = '1' + d; dudoso = true; }
  else if (d.length >= 11) intl = d;
  else return { ok: false, dig: d };
  const p = PAIS_TEL.filter(x => intl.startsWith(x[0])).sort((a, b) => b[0].length - a[0].length)[0];
  if (!p) return { ok: false, dig: intl };
  let [cod, pais, flag] = p; const nac = intl.slice(cod.length);
  if (cod === '1') { const ar = nac.slice(0, 3), k = Object.keys(NANP_OTROS).find(k => NANP_OTROS[k].includes(ar)); if (k) [pais, flag] = k.split('|'); }
  const co = cod === '57';
  return { ok: true, cod, pais, flag, dig: intl, nac, co, dudoso, txt: co ? telGrupos(nac) : '+' + cod + ' ' + telGrupos(nac) };
}
/* PAISES_FIN */
export { paisTel, PAIS_TEL };
