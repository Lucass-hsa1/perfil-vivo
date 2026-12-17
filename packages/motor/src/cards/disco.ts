import { lerAno, type Ano } from '../ano.ts';
import { misturar } from '../cor.ts';
import { diaMes, mes, n1, numero } from '../texto.ts';
import type { Card, Idioma, Peca } from '../tipos.ts';
import { listaDeDias } from './mar.ts';

// O ano prensado num disco: cada dia é um sulco, uma volta é um ano, e os meses são as faixas.

interface Faixa { nome: string; de: number; ate: number; total: number; cor: string }
interface Dados extends Ano { nome: string; login: string; idioma: Idioma; faixas: Faixa[]; maior: number }
interface Sulco { ang: number; r: number }
interface Pos { w: number; h: number; c: [number, number]; r: number; r0: number; rSelo: number; agulha: number; sulcos: Sulco[]; linhas: [number, number][]; larg: number; texto: [number, number] }

const T = {
  pt: { titulo: (n: string) => `O disco de ${n}`, lado: 'Lado A', total: (n: string, um: boolean) => `${n} ${um ? 'contribuição' : 'contribuições'} em 12 meses`, vazio: 'Disco virgem: nenhuma contribuição em 12 meses', cheio: 'Mês mais cheio' },
  en: { titulo: (n: string) => `${n}’s record`, lado: 'Side A', total: (n: string, um: boolean) => `${n} ${um ? 'contribution' : 'contributions'} in 12 months`, vazio: 'Blank record: no contributions in 12 months', cheio: 'Busiest month' },
};
const VOLTA = 48;      // segundos por volta: 4 por mês, dá para ler a faixa que está tocando
const polar = (c: [number, number], r: number, graus: number): [number, number] => [c[0] + r * Math.cos((graus * Math.PI) / 180), c[1] + r * Math.sin((graus * Math.PI) / 180)];

export const disco: Card<Dados, Pos> = {
  id: 'disco',
  movimentos: ['tocar', 'equalizador', 'arranhar'],

  dados(perfil, ctx) {
    const ano = lerAno(perfil), faixas: Faixa[] = [];
    ano.dias.forEach((d, i) => {
      if (!i || d.data.endsWith('-01')) faixas.push({ nome: `${mes(d.data, ctx.idioma)} ${d.data.slice(2, 4)}`, de: i, ate: i, total: 0, cor: ctx.tema.linhas[(+d.data.slice(5, 7) - 1) % 6] });
      const f = faixas.at(-1)!;
      f.ate = i + 1;
      f.total += d.n;
    });
    return { ...ano, nome: perfil.nome || perfil.login, login: perfil.login, idioma: ctx.idioma, faixas, maior: Math.max(1, ...faixas.map((f) => f.total)) };
  },

  posicoes(d, ctx) {
    const cel = ctx.celular, w = cel ? 640 : 1200, r = cel ? 262 : 270;
    const c: [number, number] = cel ? [300, 464] : [326, 320];
    const r0 = 104, n = Math.max(1, d.dias.length);
    const sulcos = d.dias.map((q, i): Sulco => ({ ang: ((i + 0.5) / n) * 360, r: q.n ? r0 + 12 + Math.sqrt(q.n / Math.max(d.maximo, 8)) * (r - r0 - 32) : r0 + 3 }));
    const texto: [number, number] = cel ? [32, 70] : [700, 92];
    const metade = Math.ceil(d.faixas.length / 2);
    const linhas = d.faixas.map((_, k): [number, number] => cel ? [32 + (k >= metade ? 300 : 0), 800 + (k % metade) * 42] : [700, 186 + k * Math.min(33, 416 / Math.max(1, d.faixas.length))]);
    return { w, h: cel ? 800 + (metade - 1) * 42 + 44 : 640, c, r, r0, rSelo: 84, agulha: -38, sulcos, linhas, larg: cel ? 276 : 444, texto };
  },

  formas(d, p, ctx) {
    const t = ctx.tema, pin = ctx.pincel, cel = ctx.celular, noite = t.id === 'noite', tx = T[d.idioma], [cx, cy] = p.c;
    const pecas: Peca[] = [];
    const por = (tipo: string, svg: string, i?: number, ordem?: number) => pecas.push({ tipo, svg, i, ordem });
    const vinil = noite ? misturar(t.areia, '#000000', 0.25) : misturar(t.texto, '#000000', 0.2);
    por('fundo', `<rect width="${p.w}" height="${p.h}" fill="${t.fundo}"/><circle cx="${cx}" cy="${cy}" r="${p.r + 14}" fill="${misturar(t.texto, t.fundo, 0.86)}"/><circle cx="${cx}" cy="${cy}" r="${p.r}" fill="${vinil}"/>`
      + `<g fill="none" stroke="#fff" opacity=".1">${[0.16, 0.34, 0.52, 0.7, 0.88].map((f) => `<circle cx="${cx}" cy="${cy}" r="${n1(p.r0 + f * (p.r - p.r0))}"/>`).join('')}</g>`);
    // Os sulcos saem todos do mesmo raio; o disco é girado para o dia 1 começar embaixo da agulha
    d.faixas.forEach((f, k) => {
      const cor = noite ? f.cor : misturar(f.cor, '#ffffff', 0.5);
      for (let i = f.de; i < f.ate; i++) {
        const s = p.sulcos[i], a = polar(p.c, p.r0, s.ang + p.agulha), b = polar(p.c, s.r, s.ang + p.agulha);
        por('sulco', `<path d="M${n1(a[0])} ${n1(a[1])}L${n1(b[0])} ${n1(b[1])}" stroke="${cor}" stroke-width="2.7" stroke-linecap="round"${d.dias[i].n ? '' : ' opacity=".45"'}/>`, i, k);
      }
    });
    // Selo do meio
    const nome = pin.caber('@' + d.login, 'placa', 19, 128, 10);
    por('selo', `<circle cx="${cx}" cy="${cy}" r="${p.rSelo}" fill="${t.destaque}"/><path d="M${cx - p.rSelo} ${cy}a${p.rSelo} ${p.rSelo} 0 0 0 ${2 * p.rSelo} 0z" fill="${t.texto}"/><circle cx="${cx}" cy="${cy}" r="7" fill="${t.fundo}"/>`
      + pin.escrever(cx, cy - 30, nome.texto, 'placa', nome.tam, t.fundo, { ancora: 'meio' }) + pin.escrever(cx, cy + 46, tx.lado, 'placa', 19, t.fundo, { ancora: 'meio' }));

    // Braço: do eixo, fora do disco, até a ponta no sulco
    const pivo: [number, number] = cel ? [582, 214] : [634, 84], ponta = polar(p.c, p.r - 26, p.agulha);
    const ang = (Math.atan2(ponta[1] - pivo[1], ponta[0] - pivo[0]) * 180) / Math.PI, comp = Math.hypot(ponta[0] - pivo[0], ponta[1] - pivo[1]);
    const metal = misturar(t.texto, t.fundo, 0.12);
    por('braco', `<g transform="translate(${pivo[0]} ${pivo[1]})"><circle r="27" fill="${misturar(t.texto, t.fundo, 0.7)}"/><g transform="rotate(${n1(ang)})"><path d="M-34 0H${n1(comp - 20)}" stroke="${metal}" stroke-width="7" stroke-linecap="round"/><rect x="-46" y="-11" width="26" height="22" rx="4" fill="${metal}"/><rect x="${n1(comp - 30)}" y="-10" width="34" height="20" rx="3" fill="${t.destaque}"/></g><circle r="10" fill="${t.fundo}"/></g>`);

    const [x, y] = p.texto;
    const tit = pin.caber(tx.titulo(d.nome), 'placa', cel ? 40 : 42, cel ? 576 : p.larg, 25), frase = d.total ? tx.total(numero(d.total, d.idioma), d.total === 1) : tx.vazio;
    const sub = pin.caber(frase, 'texto', cel ? 25 : 21, cel ? 520 : p.larg, 16);
    por('texto', pin.escrever(x, y, tit.texto, 'placa', tit.tam, t.texto, { espaco: -0.01 }) + pin.escrever(x, y + (cel ? 40 : 36), sub.texto, 'texto', sub.tam, t.texto2));
    d.faixas.forEach((f, k) => {
      const [lx, ly] = p.linhas[k], tam = cel ? 23 : 20, num = numero(f.total, d.idioma), bx = lx + (cel ? 84 : 92), vao = p.larg - (cel ? 84 : 92) - (cel ? 72 : 78);
      por('faixa', pin.escrever(lx, ly, f.nome, 'texto', tam, t.texto2)
        + (f.total ? `<rect x="${bx}" y="${n1(ly - tam * 0.55)}" width="${n1(Math.max(2, (f.total / d.maior) * vao))}" height="${cel ? 9 : 8}" rx="2" fill="${f.cor}"/>` : '')
        + pin.escrever(lx + p.larg, ly, num, 'placa', tam, t.texto, { ancora: 'fim' }), undefined, k);
    });
    return { pecas, css: '' };
  },

  animacao(d, p, ctx) {
    const [cx, cy] = p.c, n = Math.max(1, d.dias.length), mov = ctx.movimento;
    const s = ctx.sorteio, batida = Array.from({ length: 24 }, () => [0.45 + s() * 0.5, 0.1 + s() * 0.35, 0.7 + s() * 0.7]);
    // O vinil anda no sentido do relógio, então a agulha lê os dias de trás para a frente se nada for feito: gira ao contrário
    const css = [
      `.r{transform-origin:${cx}px ${cy}px;animation:r ${mov === 'arranhar' ? 9 : VOLTA}s ${mov === 'arranhar' ? 'ease-in-out' : 'linear'} infinite}`,
      mov === 'arranhar' ? '@keyframes r{0%{transform:rotate(0)}14%{transform:rotate(-62deg)}19%{transform:rotate(-22deg)}25%{transform:rotate(-78deg)}30%{transform:rotate(-34deg)}36%{transform:rotate(-96deg)}62%{transform:rotate(-210deg)}68%{transform:rotate(-168deg)}74%{transform:rotate(-236deg)}79%{transform:rotate(-190deg)}to{transform:rotate(-360deg)}}' : '@keyframes r{to{transform:rotate(-360deg)}}',
      `.d{stroke-dasharray:1 2;animation:d .9s ease-out both}@keyframes d{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}`,
      `.o{animation:o .5s ease both}@keyframes o{from{opacity:0}}`,
      `.b{transform-origin:${ctx.celular ? '582px 214px' : '634px 84px'};animation:b 1.2s cubic-bezier(.4,0,.2,1) both${mov === 'arranhar' ? '' : ',j 1.3s ease-in-out 1.3s infinite alternate'}}@keyframes b{from{transform:rotate(-24deg)}}@keyframes j{to{transform:rotate(.7deg)}}`,
      ...(mov === 'equalizador' ? batida.map(([a, b, t], k) => `.q${k}{stroke-dasharray:1 2;animation:q${k} ${n1(t)}s ease-in-out infinite alternate}@keyframes q${k}{from{stroke-dashoffset:${n1(a)}}to{stroke-dashoffset:${n1(b * 0.2)}}}`) : []),
      ...(mov === 'tocar' ? d.faixas.map((f, k) => {
        const a = +((f.de / n) * 100).toFixed(2), b = +((f.ate / n) * 100).toFixed(2);
        return `.f${k}{animation:f${k} ${VOLTA}s linear infinite}@keyframes f${k}{0%${a > 0 ? `,${a}%` : ''}{opacity:${a > 0 ? '.42' : '1'}}${a > 0 ? `${+(a + 0.4).toFixed(2)}%{opacity:1}` : ''}${b < 100 ? `${b}%{opacity:1}${+(b + 0.4).toFixed(2)}%,100%{opacity:.42}` : '100%{opacity:1}'}}`;
      }) : []),
    ].join('');
    let aberto = false;
    return {
      css,
      vestir(q) {
        // Tudo que gira fica num grupo só: o navegador move uma camada, não 365
        const abre = !aberto && q.tipo === 'sulco' ? (aberto = true, '<g class="r">') : '';
        switch (q.tipo) {
          case 'sulco': return abre + (mov === 'equalizador'
            ? q.svg.replace('<path', `<path pathLength="1" class="q${Math.floor(q.i! / 4) % 24}"`)
            : q.svg.replace('<path', `<path pathLength="1" class="d" style="animation-delay:${Math.round(200 + (q.i! / n) * 1500)}ms"`));
          case 'selo': return aberto ? q.svg + '</g>' : q.svg;
          case 'braco': return `<g class="b">${q.svg}</g>`;
          case 'faixa': return mov === 'tocar' ? `<g class="f${q.ordem}">${q.svg}</g>` : `<g class="o" style="animation-delay:${300 + q.ordem! * 80}ms">${q.svg}</g>`;
          default: return q.svg;
        }
      },
    };
  },

  descricao(d) {
    const tx = T[d.idioma];
    if (!d.total) return `${tx.titulo(d.nome)}. ${tx.vazio}.`;
    const f = d.faixas.find((q) => q.total === d.maior)!;
    return `${tx.titulo(d.nome)}: ${tx.total(numero(d.total, d.idioma), d.total === 1)}. ${tx.cheio}: ${f.nome}, ${numero(f.total, d.idioma)}.`;
  },

  marcas: (d, p) => listaDeDias(d, p.w, p.h, (i) => polar(p.c, p.sulcos[i].r, p.sulcos[i].ang + p.agulha), (i) => (d.dias[i].n ? 2 : 1.2)),
  guias(d, p) {
    const circulo = (r: number) => `M${p.c[0] - r} ${p.c[1]}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    return [circulo(p.r), circulo(p.r0), circulo(p.rSelo), ...d.faixas.map((f) => {
      const a = (f.de / Math.max(1, d.dias.length)) * 360 + p.agulha;
      return `M${polar(p.c, p.r0, a).map(n1).join(' ')}L${polar(p.c, p.r, a).map(n1).join(' ')}`;
    }), ...p.linhas.map(([x, y]) => `M${x} ${n1(y)}h${p.larg}`)];
  },
  destaque: (d) => Math.max(0, d.recorde),
  seguir(d, p, i) {
    const q = d.dias[i], s = p.sulcos[i], f = d.faixas.find((v) => i < v.ate)!;
    return {
      titulo: `${diaMes(q.data, d.idioma)}, ${q.n} ${q.n === 1 ? 'contribuição' : 'contribuições'}`, dado: { data: q.data, n: q.n, faixa: f.nome },
      posicao: { angulo: +s.ang.toFixed(1), raio: +s.r.toFixed(1) },
    };
  },
};
