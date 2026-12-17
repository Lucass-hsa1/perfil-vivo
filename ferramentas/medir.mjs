// Os números do README saem daqui: npm run medir
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { gzipSync } from 'node:zlib';
import { CARDS, CORES, FOTOS, gerar } from 'perfil-vivo-motor';

const perfil = JSON.parse(readFileSync(new URL('../apps/pagina/src/exemplo.json', import.meta.url), 'utf8'));
const meio = (v) => v.sort((a, b) => a - b)[v.length >> 1], kb = (n) => (n / 1024).toFixed(0);
console.log(`Node ${process.version}, ${cpus()[0].model}. Perfil: ${perfil.login}, ${perfil.dias.length} dias, ${perfil.repos.length} projetos.\n`);
console.log('| Card | Mediana (ms) | SVG (KB) | Com gzip (KB) |\n|---|---|---|---|');
let combinacoes = 0;
for (const [id, card] of Object.entries(CARDS)) {
  const fotos = id === 'album' ? Object.keys(FOTOS) : ['vitral'], tempos = [], tam = [], gz = [];
  combinacoes += card.movimentos.length * fotos.length * CORES.length * 2;
  const casos = card.movimentos.flatMap((movimento) => fotos.flatMap((foto) => ['noite', 'dia'].flatMap((tema) => [false, true].map((celular) => ({ movimento, foto, tema, celular })))));
  for (const c of casos) { const s = gerar(id, perfil, c); tam.push(Buffer.byteLength(s)); gz.push(gzipSync(s).length); }
  for (let k = 0; k < 20; k++) for (const c of casos) { const t = performance.now(); gerar(id, perfil, c); tempos.push(performance.now() - t); }
  console.log(`| ${id} | ${meio(tempos).toFixed(1)} | ${kb(Math.min(...tam))} a ${kb(Math.max(...tam))} | ${kb(Math.min(...gz))} a ${kb(Math.max(...gz))} |`);
}
console.log(`\n${combinacoes} combinações de movimento, foto, cor e luz.`);
