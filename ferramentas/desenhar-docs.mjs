// Gera as imagens do README: o desenho da arquitetura e os seis cards de exemplo. Uso: npm run docs
import { readFileSync, writeFileSync } from 'node:fs';
import { CARDS, gerar } from 'perfil-vivo-motor';
import { Pincel } from '../packages/motor/src/pincel.ts';

const docs = new URL('../docs/', import.meta.url);
const perfil = JSON.parse(readFileSync(new URL('../apps/pagina/src/exemplo.json', import.meta.url), 'utf8'));
const ESCOLHA = { mar: ['navegar', 'porto'], cidade: ['neve', 'asfalto'], disco: ['equalizador', 'uva'], album: ['colar', 'mata'], retrato: ['sintonizar', 'jornal'], metro: ['trens', 'tijolo'] };
for (const id of Object.keys(CARDS)) writeFileSync(new URL(`${id}.svg`, docs), gerar(id, perfil, { movimento: ESCOLHA[id][0], cor: ESCOLHA[id][1], tema: 'noite' }));

const p = new Pincel(), TINTA = '#f0eee6', APAGADO = '#a9aba6', LINHA = '#4a4f50', AMARELO = '#ffd21f', FUNDO = '#111314';
const W = 1200, H = 600;
let s = `<rect width="${W}" height="${H}" rx="14" fill="${FUNDO}"/>`;
const t = (x, y, texto, tam = 19, cor = APAGADO, face = 'texto', ancora = 'inicio') => { s += p.escrever(x, y, texto, face, tam, cor, { ancora }); };
const caixa = (x, y, w, h, cor = LINHA) => { s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="none" stroke="${cor}" stroke-width="2"/>`; };
const seta = (pontos, cor = TINTA) => {
  const [x, y] = pontos.at(-1), [a, b] = pontos.at(-2), ang = (Math.atan2(y - b, x - a) * 180) / Math.PI;
  s += `<path d="M${pontos.map((q) => q.join(' ')).join('L')}" fill="none" stroke="${cor}" stroke-width="2.5"/><path d="M0 0l-11-6v12z" fill="${cor}" transform="translate(${x} ${y})rotate(${ang})"/>`;
};
const bloco = (x, y, w, titulo, linhas) => { caixa(x, y, w, 62 + linhas.length * 26); t(x + 20, y + 38, titulo, 25, TINTA, 'placa'); linhas.forEach((l, i) => t(x + 20, y + 70 + i * 26, l, 18)); };

bloco(40, 50, 230, 'Página', ['no navegador', 'de quem visita']);
bloco(40, 236, 230, 'Action', ['no GitHub,', 'uma vez por dia']);
bloco(336, 143, 222, 'coleta', ['a única que', 'usa a rede']);
seta([[270, 107], [303, 107], [303, 182], [334, 182]]);
seta([[270, 293], [303, 293], [303, 218], [334, 218]]);
seta([[558, 200], [622, 200]]);
caixa(624, 50, 320, 300, TINTA);
t(646, 90, 'motor', 25, TINTA, 'placa');
t(922, 89, 'sem rede, sem relógio', 16, APAGADO, 'texto', 'fim');
['Dados', 'Posições', 'Formas', 'Animação'].forEach((n, i) => {
  const y = 112 + i * 56;
  s += `<rect x="646" y="${y}" width="276" height="44" rx="4" fill="${AMARELO}"/>`;
  t(662, y + 29, n, 20, FUNDO, 'placa');
  t(906, y + 28, ['conta e resume', 'calcula lugares', 'SVG parado', 'CSS e SMIL'][i], 16, '#3d3508', 'texto', 'fim');
});
seta([[944, 200], [1000, 200]]);
bloco(1002, 143, 158, 'SVG', ['um arquivo,', 'zero links']);
s += `<path d="M784 350V436" stroke="${AMARELO}" stroke-width="2.5" stroke-dasharray="3 7" stroke-linecap="round"/>`;
caixa(40, 438, 1120, 112, AMARELO);
t(62, 478, 'por-dentro', 25, AMARELO, 'placa');
t(62, 508, 'Liga na página e mostra as quatro etapas rodando: tempo, tamanho, quantidade', 18);
t(62, 534, 'e o caminho de um dado, de número cru a desenho animado.', 18);
const alt = 'A página e a Action pedem os dados à coleta, que entrega ao motor. O motor passa por dados, posições, formas e animação e devolve um SVG. O painel por-dentro mostra essas quatro etapas.';
writeFileSync(new URL('arquitetura.svg', docs), `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${alt}"><title>${alt}</title><defs>${p.definicoes()}</defs>${s}</svg>\n`);
