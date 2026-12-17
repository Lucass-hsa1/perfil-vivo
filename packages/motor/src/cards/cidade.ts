import { misturar } from '../cor.ts';
import { dia, diaDaSemana, diaMes, mes, n1, numero } from '../texto.ts';
import type { Tema } from '../temas.ts';
import type { Card, Idioma, Peca } from '../tipos.ts';

// Cada dia do último ano é um lote: sem contribuição é praça, com contribuição é prédio. Cada semana é uma quadra e
// entre um mês e outro passa uma rua.

interface Dia { data: string; n: number; semana: number; dia: number; nivel: 0 | 1 | 2 | 3 | 4 }
interface Dados {
  nome: string; idioma: Idioma; total: number; maximo: number; recorde: number; sequencia: number; ativos: number;
  dias: Dia[]; meses: { semana: number; nome: string }[]; semanas: number;
}
interface Lote { x: number; y: number; h: number; faixa: number }
interface Faixa { x: number; y: number; de: number; ate: number; comprimento: number }
interface Pos { w: number; h: number; lotes: Lote[]; faixas: Faixa[]; textoY: number; margem: number }

// Os dois eixos do chão: u anda uma semana, v anda um dia.
const U: [number, number] = [17.6, 3.9];
const V: [number, number] = [-9.4, 7.6];
const RUA = 0.42;         // largura da rua entre os meses, em semanas
const AVENIDA = 1.9;      // largura da avenida da frente, em dias
const ALTURA = 150;
const uv = (f: { x: number; y: number }, a: number, b: number): [number, number] =>
  [f.x + a * U[0] + b * V[0], f.y + a * U[1] + b * V[1]];
const pt = (p: [number, number]) => `${n1(p[0])} ${n1(p[1])}`;
const area = (...ps: [number, number][]) => `M${ps.map(pt).join('L')}z`;

const T = {
  pt: {
    cidade: (n: string) => `A cidade de ${n}`, total: 'contribuições em 12 meses', uma: 'contribuição em 12 meses',
    vazio: 'Nenhuma contribuição pública em 12 meses.', vazio2: 'Por enquanto, a cidade é só praça.',
    sequencia: (n: number) => `maior sequência de ${n} ${n === 1 ? 'dia' : 'dias'}`, ativos: (n: number) => `${n} ${n === 1 ? 'dia ativo' : 'dias ativos'}`,
  },
  en: {
    cidade: (n: string) => `${n}’s city`, total: 'contributions in 12 months', uma: 'contribution in 12 months',
    vazio: 'No public contributions in 12 months.', vazio2: 'For now, the city is all parks.',
    sequencia: (n: number) => `longest streak: ${n} ${n === 1 ? 'day' : 'days'}`, ativos: (n: number) => `${n} active ${n === 1 ? 'day' : 'days'}`,
  },
};

/** As cores da rua, dos prédios e do céu saem do tema. */
function pintura(t: Tema) {
  const m = misturar, noite = t.id === 'noite', preto = '#000000', branco = '#ffffff';
  return noite ? {
    ceu: [m(t.fundo, preto, 0.28), m(t.fundo, t.agua[0], 0.42)], chao: m(t.fundo, t.texto, 0.09), chaoLado: m(t.fundo, preto, 0.5), chaoFrente: m(t.fundo, preto, 0.28),
    rua: m(t.fundo, t.texto, 0.16), faixa: m(t.texto, t.fundo, 0.3), grama: m(t.fundo, '#4fa070', 0.32), arvore: m(t.fundo, '#57b380', 0.58), tronco: m(t.fundo, preto, 0.35),
    predios: t.predios ?? [m(t.fundo, t.texto, 0.22), m(t.agua[0], t.texto, 0.2), m(t.linhas[0], t.fundo, 0.34), m(t.linhas[2], t.fundo, 0.14)],
    janela: '#ffe6ab', janelaLado: m('#ffe6ab', t.linhas[0], 0.35), sombra: m(t.fundo, preto, 0.6), astro: '#f5ecd0',
  } : {
    ceu: [m(t.agua[0], branco, 0.42), m(t.fundo, branco, 0.35)], chao: m(t.areia, branco, 0.25), chaoLado: m(t.areia, t.texto, 0.34), chaoFrente: m(t.areia, t.texto, 0.18),
    rua: m(t.texto, t.fundo, 0.5), faixa: branco, grama: m('#8fc26a', t.fundo, 0.25), arvore: m('#3f8a4c', t.fundo, 0.12), tronco: m(t.texto, t.areia, 0.4),
    predios: t.predios ?? [m(t.areia, branco, 0.45), m(t.linhas[2], branco, 0.5), m(t.linhas[0], branco, 0.32), t.linhas[0]],
    janela: m(t.texto, t.agua[0], 0.25), janelaLado: t.texto, sombra: m(t.texto, t.fundo, 0.35), astro: '#ffd25e',
  };
}

export const cidade: Card<Dados, Pos> = {
  id: 'cidade',
  movimentos: ['transito', 'fogos', 'neve'],

  dados(perfil, ctx) {
    const dias = perfil.dias;
    const desloc = dias.length ? diaDaSemana(dias[0][0]) : 0;
    const base = dias.length ? dia(dias[0][0]) : 0;
    const maximo = dias.reduce((m, [, n]) => Math.max(m, n), 0);
    const teto = Math.max(maximo, 8);      // quem faz pouco por dia ganha casas, não arranha-céus
    let total = 0, ativos = 0, seguidos = 0, sequencia = 0, recorde = -1;
    const lista = dias.map(([data, n], i): Dia => {
      total += n;
      if (n) { ativos++; seguidos++; } else seguidos = 0;
      sequencia = Math.max(sequencia, seguidos);
      if (n && n === maximo && recorde < 0) recorde = i;
      const k = Math.sqrt(n / teto);
      const j = dia(data) - base + desloc;
      return { data, n, semana: Math.floor(j / 7), dia: j % 7, nivel: n ? (Math.min(4, 1 + Math.floor(k * 4)) as Dia['nivel']) : 0 };
    });
    const meses: Dados['meses'] = [];
    for (const d of lista) if (d.data.endsWith('-01')) meses.push({ semana: d.semana, nome: mes(d.data, ctx.idioma) });
    return {
      nome: perfil.nome || perfil.login, idioma: ctx.idioma, total, maximo, recorde, sequencia, ativos,
      dias: lista, meses, semanas: (lista.at(-1)?.semana ?? 52) + 1,
    };
  },

  posicoes(d, ctx) {
    const w = ctx.celular ? 640 : 1200;
    const margem = ctx.celular ? 30 : 56;
    const ruas = new Set(d.meses.map((m) => m.semana));
    const cortes = ctx.celular ? [0, Math.ceil(d.semanas / 2), d.semanas] : [0, d.semanas];
    const teto = Math.max(d.maximo, 8);
    const faixas: Faixa[] = [];
    const ondeComeca: number[] = [];     // início de cada semana dentro da faixa, já somando as ruas
    for (let f = 0; f + 1 < cortes.length; f++) {
      let a = 0.3;
      for (let s = cortes[f]; s < cortes[f + 1]; s++) {
        if (ruas.has(s) && s > cortes[f]) a += RUA;
        ondeComeca[s] = a;
        a += 1;
      }
      faixas.push({ x: (ctx.celular ? 13 : margem) + 8.9 * 9.4, y: (ctx.celular ? 250 : 262) + f * 340, de: cortes[f], ate: cortes[f + 1], comprimento: a + 0.3 });
    }
    const lotes = d.dias.map((q): Lote => {
      const k = faixas.findIndex((f) => q.semana < f.ate);
      const [x, y] = uv(faixas[k], ondeComeca[q.semana], q.dia);
      return { x, y, faixa: k, h: q.n ? 7 + Math.sqrt(q.n / teto) * ALTURA : 0 };
    });
    const ult = faixas.at(-1)!;
    const textoY = ctx.celular ? uv(ult, ult.comprimento, 9)[1] + 74 : 556;
    return { w, h: ctx.celular ? Math.round(textoY + 96) : 640, lotes, faixas, textoY, margem };
  },

  formas(d, p, ctx) {
    const t = { ...ctx.tema, ...pintura(ctx.tema) }, pin = ctx.pincel, sorte = ctx.sorteio, noite = t.id === 'noite';
    const pecas: Peca[] = [];
    const por = (tipo: string, svg: string, i?: number, ordem?: number) => pecas.push({ tipo, svg, i, ordem });
    const css = [
      ...t.predios.flatMap((c, i) => [
        `.f${i + 1}{fill:${misturar(c, t.sombra, noite ? 0.34 : 0.1)}}`,
        `.l${i + 1}{fill:${misturar(c, t.sombra, noite ? 0.62 : 0.4)}}`,
        `.t${i + 1}{fill:${misturar(c, '#ffffff', noite ? 0.14 : 0.36)}}`,
      ]),
      `.g{fill:${t.grama}}.a{fill:${t.arvore}}.a2{fill:${misturar(t.arvore, noite ? '#000000' : '#ffffff', 0.18)}}`,
      ctx.movimento === 'neve' ? `.t1,.t2,.t3,.t4{fill:${noite ? '#dfe7f2' : '#ffffff'}}.g{fill:${noite ? misturar('#dfe7f2', t.fundo, 0.35) : '#f3f7fa'}}` : '',
      `.j,.k{fill:none;stroke:${t.janela};stroke-width:2.6;stroke-dasharray:3 3.6}.k{stroke:${t.janelaLado};stroke-width:2}`,
      `.j1{stroke-dasharray:3 3.6 3 10.2}.j2{stroke-dasharray:3 10.2}`,
    ].join('');

    // Céu
    por('fundo', `<linearGradient id="ceu" x2="0" y2="1"><stop stop-color="${t.ceu[0]}"/><stop offset=".75" stop-color="${t.ceu[1]}"/></linearGradient><rect width="${p.w}" height="${p.h}" fill="url(#ceu)"/>`);
    const ax = p.w - (ctx.celular ? 76 : 150), ay = ctx.celular ? 76 : 104;
    if (noite) {
      for (let k = 0; k < (ctx.celular ? 34 : 60); k++) {
        const r = 0.6 + sorte() * 1.1;
        por('estrela', `<circle cx="${n1(sorte() * p.w)}" cy="${n1(sorte() ** 1.5 * p.h * 0.62)}" r="${n1(r)}" fill="#fff" opacity="${n1(0.25 + sorte() * 0.55)}"/>`, undefined, sorte());
      }
      por('astro', `<circle cx="${ax}" cy="${ay}" r="34" fill="${t.astro}"/><g fill="#d9cdaa"><circle cx="${ax - 11}" cy="${ay - 8}" r="7"/><circle cx="${ax + 12}" cy="${ay + 9}" r="9"/><circle cx="${ax + 9}" cy="${ay - 16}" r="4"/></g>`);
    } else {
      por('astro', `<circle cx="${ax}" cy="${ay}" r="52" fill="#fff" opacity=".35"/><circle cx="${ax}" cy="${ay}" r="36" fill="${t.astro}"/>`);
      const nuvem = 'M0 0a15 15 0 0 1 4-29 24 24 0 0 1 44-8 19 19 0 0 1 32 12 13 13 0 0 1 2 25z';
      (ctx.celular ? [[0.1, 176, 0.9], [0.62, 150, 0.7]] : [[0.08, 178, 0.8], [0.56, 92, 0.9], [0.74, 172, 0.75]]).forEach(([fx, y, e], k) =>
        por('nuvem', `<g transform="translate(${n1(p.w * fx)} ${y})scale(${e})"><path d="${nuvem}" fill="#fff" opacity=".9"/></g>`, undefined, k));
    }

    p.faixas.forEach((f) => {
      // O chão: uma placa grossa, as ruas e a avenida da frente
      const A = f.comprimento, B = 7.15 + AVENIDA, gros = 15;
      const c0 = uv(f, 0, -0.2), c1 = uv(f, A, -0.2), c2 = uv(f, A, B), c3 = uv(f, 0, B);
      const baixo = (q: [number, number]): [number, number] => [q[0], q[1] + gros];
      por('chao', `<path d="${area(c3, c2, baixo(c2), baixo(c3))}" fill="${t.chaoFrente}"/><path d="${area(c2, c1, baixo(c1), baixo(c2))}" fill="${t.chaoLado}"/><path d="${area(c0, c1, c2, c3)}" fill="${t.chao}"/>`
        + `<path d="${area(uv(f, 0, 7.3), uv(f, A, 7.3), uv(f, A, 7.3 + AVENIDA - 0.3), uv(f, 0, 7.3 + AVENIDA - 0.3))}" fill="${t.rua}"/>`);
      for (const m of d.meses) {
        if (m.semana < f.de || m.semana >= f.ate) continue;
        const lote = d.dias.findIndex((q) => q.semana === m.semana);
        const a = (p.lotes[lote].x - d.dias[lote].dia * V[0] - f.x) / U[0];
        if (m.semana > f.de) por('rua', `<path d="${area(uv(f, a - RUA + 0.06, -0.2), uv(f, a - 0.06, -0.2), uv(f, a - 0.06, 7.4), uv(f, a - RUA + 0.06, 7.4))}" fill="${t.rua}"/>`);
        if (a + 2.4 < A) {
          const [x, y] = uv(f, a + 0.2, 7.3 + AVENIDA - 0.62);
          por('mes', pin.escrever(x, y, m.nome.toUpperCase(), 'placa', 15, t.faixa, { matriz: '.976 .216 -.62 .78', espaco: 0.06 }));
        }
      }
    });

    // Lotes, de trás para a frente
    const ordem = d.dias.map((_, i) => i).sort((a, b) => p.lotes[a].faixa - p.lotes[b].faixa || d.dias[a].semana - d.dias[b].semana || d.dias[a].dia - d.dias[b].dia);
    const [ux, uy, vx, vy] = [U[0] * 0.8, U[1] * 0.8, V[0] * 0.8, V[1] * 0.8];
    const rel = (x: number, y: number) => `${n1(x)} ${n1(y)}`;
    for (const i of ordem) {
      const q = d.dias[i], l = p.lotes[i], semana = q.semana - p.faixas[l.faixa].de;
      const x = l.x + 0.1 * (U[0] + V[0]), y = l.y + 0.1 * (U[1] + V[1]);   // canto de trás do lote, com folga
      if (!q.n) {
        let s = `<path class="g" d="M${rel(x, y)}l${rel(ux, uy)} ${rel(vx, vy)} ${rel(-ux, -uy)}z"/>`;
        if (sorte() < 0.26) {
          const cx = x + (ux + vx) / 2, cy = y + (uy + vy) / 2, r = 3 + sorte() * 1.8;
          s += `<path d="M${rel(cx, cy + 1)}v-6" stroke="${t.tronco}" stroke-width="1.6"/><circle class="${sorte() < 0.5 ? 'a' : 'a2'}" cx="${n1(cx)}" cy="${n1(cy - 5 - r / 2)}" r="${n1(r)}"/>`;
        }
        por('praca', s, i, semana);
        continue;
      }
      const h = l.h, n = q.nivel;
      const dx = x + vx, dy = y + vy;                   // canto da esquerda, onde começa a fachada
      const ex = dx + ux, ey = dy + uy;                 // canto da frente
      let s = `<path class="f${n}" d="M${rel(dx, dy)}l${rel(ux, uy)}v${n1(-h)}l${rel(-ux, -uy)}z"/>`
        + `<path class="l${n}" d="M${rel(ex, ey)}l${rel(-vx, -vy)}v${n1(-h)}l${rel(vx, vy)}z"/>`
        + `<path class="t${n}" d="M${rel(dx, dy - h)}l${rel(ux, uy)} ${rel(-vx, -vy)} ${rel(-ux, -uy)}z"/>`;
      if (h > 14) {
        const alto = n1(h - 7);
        const jan = (c: string, pts: [number, number][]) => `<path class="${c}" d="${pts.map(([a, b]) => `M${rel(a, b - h + 4)}v${alto}`).join('')}"/>`;
        s += jan(`j j${Math.floor(sorte() * 3)}`, [0.27, 0.73].map((c): [number, number] => [dx + ux * c, dy + uy * c]));
        s += jan(`k j${Math.floor(sorte() * 3)}`, [0.3, 0.72].map((c): [number, number] => [ex - vx * c, ey - vy * c]));
      }
      if (h > 62 && i !== d.recorde && sorte() < 0.6) {   // caixa d'água no telhado dos mais altos
        const cx = x + (ux + vx) / 2, cy = y + (uy + vy) / 2 - h;
        s += `<path class="l${n}" d="M${rel(cx - 3, cy - 4)}h6v5h-6z"/><path class="t${n}" d="M${rel(cx - 3, cy - 4)}l3-2 3 2z"/>`;
      }
      por('predio', s, i, semana);
      if (i === d.recorde) {
        const cx = x + (ux + vx) / 2, cy = y + (uy + vy) / 2 - h;
        const rot = `${numero(q.n, d.idioma)} ${d.idioma === 'pt' ? 'em' : 'on'} ${diaMes(q.data, d.idioma)}`;
        const tam = ctx.celular ? 21 : 17, fim = cx + 12 + pin.medir(rot, 'texto', tam) > p.w - 20;
        por('recorde', `<path d="M${rel(cx, cy)}v-34" stroke="${t.texto}" stroke-width="2"/><circle class="luz" cx="${n1(cx)}" cy="${n1(cy - 35)}" r="3.6" fill="#ff5340"/>`
          + pin.escrever(cx + (fim ? -11 : 11), cy - 29, rot, 'texto', tam, t.texto, { ancora: fim ? 'fim' : 'inicio' }), i, semana);
      }
    }

    // Carros na avenida: parados, ficam no começo da pista
    p.faixas.forEach((f, k) => {
      for (let c = 0; c < (ctx.celular ? 3 : 6); c++) {
        const volta = c % 2 === 1;
        const [x, y] = uv(f, 0.8, volta ? 7.62 : 8.12);
        const cor = ['#e2533f', '#f3efe4', '#3fa0c8', '#f2b63d'][Math.floor(sorte() * 4)];
        por('carro', `<g transform="translate(${rel(x, y)})"><path d="M0 0l9.8 2.2v-4l-9.8-2.2z" fill="${misturar(cor, '#000000', 0.25)}"/><path d="M0-4l9.8 2.2 2.4-2-9.8-2.2z" fill="${cor}"/><path d="M9.8 2.2l2.4-2v-4l-2.4 2z" fill="${misturar(cor, '#000000', 0.45)}"/><circle cx="${volta ? 0 : 11}" cy="${volta ? -2 : -0.6}" r="1.7" fill="${noite ? '#fff3c4' : '#fff'}"/></g>`,
          undefined, k * 10 + c);
      }
    });

    if (ctx.movimento === 'fogos') {
      const [x0, x1] = ctx.celular ? [0.16, 0.72] : [0.3, 0.82], n = ctx.celular ? 5 : 7;
      for (let k = 0; k < n; k++) {
        const x = p.w * (x0 + ((x1 - x0) * ((k * 3) % n)) / (n - 1)), y = ctx.celular ? 138 + sorte() * 34 : 170 + sorte() * 70, r = (ctx.celular ? 26 : 34) + sorte() * (ctx.celular ? 14 : 26), cor = ctx.tema.linhas[k % 6];
        let raios = '';
        for (let j = 0; j < 14; j++) { const a = (j / 14) * Math.PI * 2, f = j % 2 ? 0.62 : 1; raios += `M${n1(Math.cos(a) * r * 0.32 * f)} ${n1(Math.sin(a) * r * 0.32 * f)}L${n1(Math.cos(a) * r * f)} ${n1(Math.sin(a) * r * f)}`; }
        por('fogo', `<g transform="translate(${n1(x)} ${n1(y)})"><path d="${raios}" fill="none" stroke="${cor}" stroke-width="3.4" stroke-linecap="round"/></g>`, undefined, k);
      }
    }
    if (ctx.movimento === 'neve') {
      for (let k = 0; k < (ctx.celular ? 60 : 110); k++) por('floco', `<circle cx="${n1(sorte() * p.w)}" cy="${n1(sorte() * p.h)}" r="${n1(1.3 + sorte() * 2.2)}" fill="${noite ? '#ffffff' : misturar('#ffffff', t.agua[0], 0.12)}" opacity=".85"/>`, undefined, sorte());
    }

    // Letreiro
    const tx = T[d.idioma], m = p.margem, larg = p.w - 2 * m - (ctx.celular ? 130 : 190);
    const tit = pin.caber(tx.cidade(d.nome), 'placa', ctx.celular ? 38 : 40, larg, ctx.celular ? 25 : 24);
    por('texto', pin.escrever(m, ctx.celular ? 78 : 82, tit.texto, 'placa', tit.tam, t.texto, { espaco: -0.01 }));
    const y = p.textoY;
    if (d.total) {
      const num = numero(d.total, d.idioma), tn = ctx.celular ? 78 : 84;
      por('texto', pin.escrever(m - 3, y, num, 'placa', tn, t.destaque, { espaco: -0.025 }));
      const lx = ctx.celular ? m : m + pin.medir(num, 'placa', tn, -0.025) + 20;
      const t1 = ctx.celular ? 25 : 22;
      por('texto', pin.escrever(lx, ctx.celular ? y + 36 : y - 29, d.total === 1 ? tx.uma : tx.total, 'texto', t1, t.texto));
      por('texto', pin.escrever(lx, ctx.celular ? y + 68 : y, `${tx.sequencia(d.sequencia)}, ${tx.ativos(d.ativos)}`, 'texto', t1, t.texto2));
    } else {
      por('texto', pin.escrever(m, y - 32, tx.vazio, 'placa', ctx.celular ? 27 : 30, t.texto));
      por('texto', pin.escrever(m, y + 4, tx.vazio2, 'texto', ctx.celular ? 25 : 24, t.texto2));
    }
    return { pecas, css };
  },

  animacao(d, p, ctx) {
    const passo = 46;     // ms entre uma semana e a seguinte
    const f0 = p.faixas[0], vetor = (f: Faixa) => [(f.comprimento - 1.6) * U[0], (f.comprimento - 1.6) * U[1]];
    const css = [
      `.s{transform-box:fill-box;transform-origin:50% 100%;animation:s .7s cubic-bezier(.2,1.5,.4,1) both}@keyframes s{from{transform:scaleY(0)}}`,
      `.o{animation:o .5s ease both}@keyframes o{from{opacity:0}}`,
      `.p{animation:p 3s ease-in-out infinite}@keyframes p{50%{opacity:.1}}`,
      `.luz{animation:p 1.6s ease-in-out infinite}`,
      `.j1{animation:p 11s steps(1) infinite}.j2{animation:p 17s steps(1) -6s infinite}`,
      ...p.faixas.map((f, k) => { const [x, y] = vetor(f); return `@keyframes v${k}{0%{transform:none;opacity:0}3%,97%{opacity:1}to{transform:translate(${n1(x)}px,${n1(y)}px);opacity:0}}`; }),
      ctx.movimento === 'fogos' ? `.x{animation:x 4.2s ease-out infinite}@keyframes x{0%{transform:scale(.05);opacity:0}6%{opacity:1}34%{transform:scale(1);opacity:1}58%,100%{transform:scale(1.14) translateY(9px);opacity:0}}` : '',
      ctx.movimento === 'neve' ? `.q{animation:q 9s linear infinite}@keyframes q{0%{transform:translate(0,-60px);opacity:0}12%,85%{opacity:1}to{transform:translate(34px,150px);opacity:0}}` : '',
      ctx.tema.id === 'dia' ? `.n{animation:n 60s linear infinite alternate}@keyframes n{to{transform:translateX(120px)}}` : '',
    ].join('');
    const semanasPorFaixa = f0.ate;
    return {
      css,
      vestir(q) {
        const atraso = (ms: number) => `style="animation-delay:${Math.round(ms)}ms"`;
        switch (q.tipo) {
          case 'predio': {
            const faixa = p.lotes[q.i!].faixa;
            return `<g class="s" ${atraso(300 + (q.ordem! + faixa * semanasPorFaixa) * passo + d.dias[q.i!].dia * 18)}>${q.svg}</g>`;
          }
          case 'recorde': return `<g class="o" ${atraso(900 + (q.ordem! + p.lotes[q.i!].faixa * semanasPorFaixa) * passo)}>${q.svg}</g>`;
          case 'estrela': return q.ordem! > 0.6 ? q.svg.replace('<circle', `<circle class="p" ${atraso(-q.ordem! * 9000)}`) : q.svg;
          case 'fogo': return q.svg.replace('<path', `<path class="x" ${atraso(1200 + ((q.ordem! * 1700) % 4200))}`);
          case 'floco': return `<g class="q" ${atraso(-q.ordem! * 9000)}>${q.svg}</g>`;
          case 'nuvem': return `<g class="n" ${atraso(-q.ordem! * 17000)}>${q.svg}</g>`;
          case 'carro': {
            const faixa = Math.floor(q.ordem! / 10), c = q.ordem! % 10, volta = c % 2 === 1;
            return `<g class="movel" style="animation:v${faixa} ${15 + c * 2.3}s linear ${n1(-c * 4.1)}s infinite${volta ? ' reverse' : ''}">${q.svg}</g>`;
          }
          default: return q.svg;
        }
      },
    };
  },

  descricao(d) {
    const tx = T[d.idioma];
    if (!d.total) return `${tx.cidade(d.nome)}. ${tx.vazio}`;
    const q = d.dias[d.recorde];
    return `${tx.cidade(d.nome)}: ${numero(d.total, d.idioma)} ${tx.total}. ${d.idioma === 'pt' ? 'Dia mais cheio' : 'Busiest day'}: ${diaMes(q.data, d.idioma)}, ${numero(q.n, d.idioma)}. ${tx.sequencia(d.sequencia).replace(/^./, (c) => c.toUpperCase())}.`;
  },

  marcas(d, p) {
    // No celular o ano se parte em dois blocos, como no desenho
    const blocos = p.faixas.length, cols = Math.max(...p.faixas.map((f) => f.ate - f.de));
    const dx = (p.w - 60) / cols, dy = Math.min(44, (p.h - 160) / (7 * blocos + blocos - 1));
    const tam = Math.min(17, (dx * 0.8) / (0.6 * String(d.maximo).length));
    return d.dias.map((q, i) => {
      const k = p.lotes[i].faixa, linha = k * 8 + q.dia - (blocos * 8 - 2) / 2;
      return {
        i, texto: String(q.n), altura: p.lotes[i].h, tam,
        lista: [30 + (q.semana - p.faixas[k].de + 0.5) * dx, p.h / 2 + linha * dy] as [number, number],
        lugar: [p.lotes[i].x + (U[0] + V[0]) / 2, p.lotes[i].y + (U[1] + V[1]) / 2] as [number, number],
      };
    });
  },
  guias: (d, p) => p.faixas.flatMap((f) => [
    area(uv(f, 0, -0.2), uv(f, f.comprimento, -0.2), uv(f, f.comprimento, 7.15 + AVENIDA), uv(f, 0, 7.15 + AVENIDA)),
    `M${pt(uv(f, 0, 7.3))}L${pt(uv(f, f.comprimento, 7.3))}`,
    ...d.meses.filter((m) => m.semana > f.de && m.semana < f.ate).map((m) => {
      const i = d.dias.findIndex((q) => q.semana === m.semana), a = (p.lotes[i].x - d.dias[i].dia * V[0] - f.x) / U[0] - RUA / 2;
      return `M${pt(uv(f, a, -0.2))}L${pt(uv(f, a, 7.3))}`;
    }),
  ]),
  destaque: (d) => Math.max(0, d.recorde),
  seguir(d, p, i) {
    const q = d.dias[i], l = p.lotes[i];
    return {
      titulo: `${diaMes(q.data, d.idioma)}, ${q.n} ${q.n === 1 ? 'contribuição' : 'contribuições'}`, dado: q,
      posicao: { x: +l.x.toFixed(1), y: +l.y.toFixed(1), altura: +l.h.toFixed(1) },
    };
  },
};
