// Converte as fontes em traços prontos (src/letras.gerado.ts). Roda só quando a lista de fontes muda: npm run letras
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const modulos = path.resolve(aqui, '../../../node_modules/@fontsource');
const FACES = {
  placa: ['overpass', 800],
  texto: ['overpass', 600],
  mono: ['jetbrains-mono', 500],
  monoForte: ['jetbrains-mono', 700],
};

const faixa = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i));
const LETRAS = [...faixa(0x20, 0x7e), ...faixa(0xa1, 0xff), ...faixa(0x100, 0x17f), ...'–—‘’“”…•→↑'].filter((c) => c !== '­');

/** Comandos do opentype.js em traço relativo, com inteiros de 1000 por "em". */
function compactar(comandos, escala) {
  const r = (v) => Math.round(v * escala);
  let x = 0, y = 0, sx = 0, sy = 0, d = '', ultimo = '';
  const par = (...ns) => ns.map((n, i) => (n < 0 || i === 0 ? '' : ' ') + n).join('');
  const por = (letra, ...ns) => {
    const corpo = par(...ns);
    d += letra === ultimo && letra !== 'M' ? (corpo[0] === '-' ? corpo : ' ' + corpo) : letra + corpo;
    ultimo = letra;
  };
  for (const c of comandos) {
    const X = r(c.x ?? 0), Y = r(c.y ?? 0);
    if (c.type === 'M') { por('M', X, Y); sx = X; sy = Y; }
    else if (c.type === 'L') {
      if (X === x && Y === y) continue;
      if (Y === y) por('h', X - x); else if (X === x) por('v', Y - y); else por('l', X - x, Y - y);
    } else if (c.type === 'Q') por('q', r(c.x1) - x, r(c.y1) - y, X - x, Y - y);
    else if (c.type === 'C') por('c', r(c.x1) - x, r(c.y1) - y, r(c.x2) - x, r(c.y2) - y, X - x, Y - y);
    else if (c.type === 'Z') { d += 'z'; ultimo = 'z'; x = sx; y = sy; continue; }
    x = X; y = Y;
  }
  return d;
}

const saida = {};
for (const [nome, [familia, peso]] of Object.entries(FACES)) {
  const glifos = {};
  for (const conjunto of ['latin', 'latin-ext']) {
    const bytes = fs.readFileSync(path.join(modulos, familia, 'files', `${familia}-${conjunto}-${peso}-normal.woff`));
    const fonte = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    for (const ch of LETRAS) {
      if (glifos[ch] || !fonte.charToGlyphIndex(ch)) continue;
      const g = fonte.charToGlyph(ch);
      const avanco = Math.round((g.advanceWidth * 1000) / fonte.unitsPerEm);
      glifos[ch] = [avanco, compactar(g.getPath(0, 0, 1000).commands, 1)];
    }
  }
  saida[nome] = glifos;
  console.log(nome, Object.keys(glifos).length, 'letras');
}
const arquivo = path.join(aqui, '../src/letras.gerado.ts');
fs.writeFileSync(arquivo, '// Gerado por ferramentas/assar-letras.mjs. Overpass e JetBrains Mono, SIL OFL 1.1 (ver LICENCAS.md).\n'
  + 'export type Face = ' + Object.keys(FACES).map((f) => `'${f}'`).join(' | ') + ';\n'
  + `export const GLIFOS: Record<Face, Record<string, [avanco: number, traco: string]>> = ${JSON.stringify(saida)};\n`);
console.log((fs.statSync(arquivo).size / 1024).toFixed(0), 'KB');
