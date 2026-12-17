import { lerAno, type Ano } from '../ano.ts';
import { misturar } from '../cor.ts';
import { diaMes, mes, n1, numero } from '../texto.ts';
import type { Card, Idioma, Peca } from '../tipos.ts';

// O ano é um mar. Cada semana levanta uma onda, cada dia com contribuição é um peixe embaixo da onda da sua semana, e o
// dia recorde é a baleia.

interface Dados extends Ano { nome: string; idioma: Idioma; ondas: number[]; meses: { semana: number; nome: string; i: number }[] }
interface Peixe { x: number; y: number; tam: number }
interface Pos {
  w: number; h: number; base: number; areia: number; passo: number; margem: number;
  crista: [number, number][]; rota: [number, number][]; peixes: (Peixe | null)[]; baleia: [number, number] | null;
}

const T = {
  pt: {
    titulo: (n: string) => `O mar de ${n}`, total: (n: string, um: boolean) => `${n} ${um ? 'contribuição' : 'contribuições'} em 12 meses`,
    seq: (n: number) => `maior sequência de ${n} ${n === 1 ? 'dia' : 'dias'}`, vazio: 'Mar calmo: nenhuma contribuição pública em 12 meses', em: 'em', cheio: 'Dia mais cheio',
  },
  en: {
    titulo: (n: string) => `${n}’s sea`, total: (n: string, um: boolean) => `${n} ${um ? 'contribution' : 'contributions'} in 12 months`,
    seq: (n: number) => `longest streak: ${n} ${n === 1 ? 'day' : 'days'}`, vazio: 'Calm sea: no public contributions in 12 months', em: 'on', cheio: 'Busiest day',
  },
};

const PEIXE = 'M6 0C3-4.4-1.5-4-4-.9L-7.4-3.6Q-6.2 0-7.4 3.6L-4 .9C-1.5 4 3 4.4 6 0z';
const pt = ([x, y]: [number, number]) => `${n1(x)} ${n1(y)}`;
/** Curva que passa pelos pontos e fica deitada em cada um, como crista e vale. */
const curva = (ps: [number, number][]): string => `M${pt(ps[0])}` + ps.slice(1).map((p, k) => {
  const m = (ps[k][0] + p[0]) / 2;
  return `C${n1(m)} ${n1(ps[k][1])} ${n1(m)} ${n1(p[1])} ${pt(p)}`;
}).join('');
/** Onda de enfeite, periódica, para poder correr de lado sem emenda. */
const ondinha = (w: number, y: number, alt: number, per: number, pe: number): string => {
  let d = `M${-per} ${n1(y)}`;
  for (let x = -per; x < w + per; x += per) d += `q${per / 4} ${-alt} ${per / 2} 0t${per / 2} 0`;
  return `${d}V${n1(pe)}H${-per}z`;
};

export const mar: Card<Dados, Pos> = {
  id: 'mar',
  movimentos: ['navegar', 'tempestade', 'mergulho'],

  dados(perfil, ctx) {
    const ano = lerAno(perfil);
    const ondas = Array(ano.semanas).fill(0) as number[];
    const meses: Dados['meses'] = [];
    ano.dias.forEach((d, i) => { ondas[d.semana] += d.n; if (d.data.endsWith('-01')) meses.push({ semana: d.semana, nome: mes(d.data, ctx.idioma), i }); });
    return { ...ano, nome: perfil.nome || perfil.login, idioma: ctx.idioma, ondas, meses };
  },

  posicoes(d, ctx) {
    const cel = ctx.celular, w = cel ? 640 : 1200, margem = cel ? 26 : 56;
    const passo = (w - 2 * margem) / d.semanas, amp = cel ? 112 : 124, base = cel ? 316 : 318;
    const teto = Math.max(...d.ondas, 12);
    const alto = d.ondas.map((n) => Math.sqrt(n / teto) * amp);
    const crista: Pos['crista'] = [[-20, base - alto[0] * 0.6], ...alto.map((a, s): [number, number] => [margem + (s + 0.5) * passo, base - a]), [w + 20, base - alto.at(-1)! * 0.6]];
    // O barco não mergulha: segue a média das cristas vizinhas
    const rota = crista.map(([x], k): [number, number] => {
      let soma = 0, peso = 0;
      for (let j = -3; j <= 3; j++) { const q = crista[k + j]; if (q) { const p = 4 - Math.abs(j); soma += q[1] * p; peso += p; } }
      return [x, soma / peso - 5];
    });
    // No celular a semana é estreita demais para um peixe: semanas pares nadam em cima e ímpares embaixo
    const andares = cel ? 2 : 1, linha = cel ? 23 : 24, y0 = base + 34;
    const peixes = d.dias.map((q): Peixe | null => {
      if (!q.n) return null;
      const par = q.semana % andares, zig = ((q.semana * 7 + q.dia * 5) % 5) - 2;
      return { x: margem + (q.semana + 0.5) * passo + zig * 1.2, y: y0 + (q.dia + par * 7) * linha + ((q.semana >> (andares - 1)) % 2 ? linha * 0.45 : 0) + zig, tam: 0.95 + Math.sqrt(q.n / Math.max(d.maximo, 8)) * 1.2 };
    });
    const fundo = y0 + 7 * andares * linha, areia = fundo + (cel ? 106 : 92);
    const rec = d.recorde < 0 ? null : d.dias[d.recorde];
    return {
      w, h: areia + (cel ? 62 : 58), base, areia, passo, margem, crista, rota, peixes,
      baleia: rec && [Math.max(margem + 66, Math.min(w - margem - 66, margem + (rec.semana + 0.5) * passo)), fundo + (cel ? 52 : 44)],
    };
  },

  formas(d, p, ctx) {
    const t = ctx.tema, pin = ctx.pincel, cel = ctx.celular, s = ctx.sorteio, noite = t.id === 'noite', tx = T[d.idioma];
    const pecas: Peca[] = [];
    const por = (tipo: string, svg: string, i?: number, ordem?: number) => pecas.push({ tipo, svg, i, ordem });
    const tempestade = ctx.movimento === 'tempestade';
    por('fundo', `<defs><linearGradient id="agua" x2="0" y2="1"><stop stop-color="${t.agua[0]}"/><stop offset="1" stop-color="${t.agua[1]}"/></linearGradient><path id="px" d="${PEIXE}"/></defs><rect width="${p.w}" height="${p.h}" fill="${t.fundo}"/>`);

    // Céu: um astro grande se pondo atrás das ondas, e o farol no dia de hoje
    const ax = p.w * (cel ? 0.5 : 0.63), r = cel ? 92 : 112;
    if (!tempestade) por('astro', `<circle cx="${n1(ax)}" cy="${p.base - 44}" r="${r}" fill="${misturar(t.destaque, t.fundo, noite ? 0.12 : 0.2)}"/>`);
    const nuvem = 'M0 0a17 17 0 0 1 4-33 28 28 0 0 1 52-9 22 22 0 0 1 37 14 15 15 0 0 1 2 28z';
    const corNuvem = misturar(t.fundo, tempestade && !noite ? t.texto : '#ffffff', tempestade ? 0.3 : noite ? 0.1 : 0.65);
    const nuvens = tempestade ? [[0.03, 1.2], [0.2, 1.4], [0.4, 1.2], [0.58, 2], [0.78, 1.6]] : cel ? [[0.5, 0.6], [0.66, 0.9]] : [[0.68, 0.8], [0.8, 1.1]];
    nuvens.forEach(([f, e], k) => por('nuvem', `<path transform="translate(${n1(p.w * f)} ${cel ? (tempestade ? 206 : 168) + (k % 2) * 22 : (tempestade ? (k < 3 ? 182 : 160) : 130) + (k % 2) * 16})scale(${cel ? e * 0.8 : e})" d="${nuvem}" fill="${corNuvem}"/>`, undefined, k));
    const fx = p.w - (cel ? 54 : 84), fy = p.base - 96;
    const alcance = cel ? 220 : 520, listra = (k: number) => { const a = fy - 36 + k * 30, l = 9 + (a - fy + 36) * 0.06; return `M${n1(fx - l)} ${a}h${n1(l * 2)}l1 16h${n1(-l * 2 - 2)}z`; };
    por('facho', `<linearGradient id="luz" x1="1" x2="0"><stop stop-color="${noite ? '#ffffff' : t.destaque}" stop-opacity=".34"/><stop offset="1" stop-color="${noite ? '#ffffff' : t.destaque}" stop-opacity="0"/></linearGradient><path d="M${fx} ${fy - 55}l-${alcance}-46v92z" fill="url(#luz)"/>`);
    por('farol', `<path d="M${fx - 9} ${fy - 36}h18l10 190h-38z" fill="${noite ? t.texto : '#ffffff'}"/><path d="${[0.6, 1.8, 3].map(listra).join('')}M${fx - 14} ${fy - 44}h28v9h-28zM${fx - 11} ${fy - 67}l11-12 11 12z" fill="${t.destaque}"/><path d="M${fx - 7} ${fy - 67}h14v23h-14z" fill="${noite ? '#fff2c2' : t.texto}"/>`);

    // Água: duas ondas de enfeite atrás, a onda dos dados na frente
    const claro = misturar(t.agua[0], t.fundo, 0.55);
    por('atras', `<path d="${ondinha(p.w, p.base - 34, 26, 240, p.h)}" fill="${claro}"/>`, undefined, 0);
    por('atras', `<path d="${ondinha(p.w, p.base - 12, 20, 180, p.h)}" fill="${misturar(t.agua[0], t.fundo, 0.3)}"/>`, undefined, 1);
    if (ctx.movimento !== 'mergulho') por('barco', `<g transform="translate(${pt(p.rota[Math.round(p.rota.length * 0.3)])})">${barco(t.texto, t.destaque, misturar(t.texto, t.fundo, 0.25))}</g>`);
    por('agua', `<path d="${curva(p.crista)}V${p.h}H-20z" fill="url(#agua)"/><path d="${curva(p.crista)}" fill="none" stroke="${misturar(t.agua[0], '#ffffff', 0.62)}" stroke-width="3.5"/>`);

    // Fundo: areia, algas e os meses
    const borda: [number, number][] = Array.from({ length: 9 }, (_, k) => [(k * p.w) / 8, p.areia + (k % 2 ? -7 : 5) + s() * 5]);
    por('areia', `<path d="${curva(borda)}V${p.h}H0z" fill="${t.areia}"/>`);
    for (let k = 0; k < (cel ? 7 : 13); k++) {
      const x = 20 + ((k + s() * 0.7) * (p.w - 40)) / (cel ? 7 : 13), a = 22 + s() * 34;
      por('alga', `<path d="M${n1(x)} ${p.areia + 4}q-9 ${n1(-a / 3)} 0 ${n1(-a / 2)}t0 ${n1(-a / 2)}" fill="none" stroke="${misturar(t.agua[1], k % 2 ? t.linhas[4] : t.linhas[0], 0.5)}" stroke-width="5" stroke-linecap="round"/>`, undefined, k);
    }
    let ultimo = -99;
    for (const m of d.meses) {
      const x = p.margem + (m.semana + 0.5) * p.passo;
      if (x - ultimo < (cel ? 62 : 40) || x > p.w - 40) continue;
      ultimo = x;
      por('mes', pin.escrever(x, p.areia + (cel ? 42 : 38), m.nome, 'texto', cel ? 21 : 17, misturar(t.texto, t.areia, 0.2), { ancora: 'meio' }), m.i);
    }

    const corDe = (data: string) => noite ? t.linhas[(+data.slice(5, 7) - 1) % 6] : misturar(t.linhas[(+data.slice(5, 7) - 1) % 6], '#ffffff', 0.68);
    p.peixes.forEach((q, i) => {
      if (!q || i === d.recorde) return;
      const volta = d.dias[i].dia % 2 ? -1 : 1;
      por('peixe', `<use href="#px" transform="translate(${n1(q.x)} ${n1(q.y)})scale(${n1(q.tam * volta * 10) === '0' ? volta : +(q.tam * volta).toFixed(2)} ${+q.tam.toFixed(2)})" fill="${corDe(d.dias[i].data)}"/>`, i, d.dias[i].dia);
    });
    if (ctx.movimento === 'mergulho') por('sub', `<g transform="translate(${n1(p.w * 0.3)} ${p.base + 100})">${submarino(t.destaque, t.texto, t.agua[1])}</g>`);
    if (p.baleia) {
      const q = d.dias[d.recorde], [x, y] = p.baleia, rot = `${numero(q.n, d.idioma)} ${tx.em} ${diaMes(q.data, d.idioma)}`, tam = cel ? 23 : 19;
      const fim = x + 72 + pin.medir(rot, 'texto', tam) > p.w - 20;
      const corpo = noite ? '#f7f4ee' : '#ffffff';
      por('baleia', `<g transform="translate(${n1(x)} ${n1(y)})"><g${fim ? '' : ' transform="scale(-1 1)"'}><path d="M50 2C46-24 14-30-10-18-24-11-32-6-42-8-50-10-55-17-58-22-61-14-58-5-50 0-57 2-61 7-61 13-52 12-44 9-38 8-20 20 12 24 34 18 45 15 51 11 50 2z" fill="${corpo}"/><path d="M49 6C34 12 10 14-8 6 8 22 48 22 49 6z" fill="${misturar(corpo, t.agua[1], 0.3)}"/><circle cx="34" cy="-4" r="2.7" fill="${t.agua[1]}"/></g></g>`
        + pin.escrever(x + (fim ? -72 : 72), y + 7, rot, 'placa', tam, '#ffffff', { ancora: fim ? 'fim' : 'inicio' }), d.recorde);
    }

    if (tempestade) {
      for (let k = 0; k < (cel ? 34 : 64); k++) por('chuva', `<path d="M${n1(s() * (p.w + 80))} ${n1(130 + s() * 40)}l-6 22" stroke="${t.texto}" stroke-width="1.8" opacity=".5"/>`, undefined, s());
      por('raio', `<path d="M${n1(p.w * 0.46)} ${cel ? 168 : 158}l-26 52h20l-18 48 52-64h-22l22-36z" fill="${noite ? '#fff6cf' : '#ffffff'}"/>`);
    }

    const tit = pin.caber(tx.titulo(d.nome), 'placa', cel ? 40 : 42, p.w - 2 * (cel ? 32 : 56), 25);
    por('texto', pin.escrever(cel ? 32 : 56, cel ? 70 : 78, tit.texto, 'placa', tit.tam, t.texto, { espaco: -0.01 }));
    const a = d.total ? tx.total(numero(d.total, d.idioma), d.total === 1) : tx.vazio, b = d.total ? tx.seq(d.sequencia) : '';
    if (cel) {
      const c = pin.caber(a, 'texto', 25, 576, 20);
      por('texto', pin.escrever(32, 108, c.texto, 'texto', c.tam, t.texto2) + (b ? pin.escrever(32, 140, b, 'texto', 25, t.texto2) : ''));
    } else por('texto', pin.escrever(56, 112, b ? `${a}, ${b}` : a, 'texto', 21, t.texto2));
    return { pecas, css: '' };
  },

  animacao(_d, p, ctx) {
    const bravo = ctx.movimento === 'tempestade', cel = ctx.celular;
    const rota = curva(p.rota);
    const css = `.w0{animation:w0 ${bravo ? 3.4 : 13}s linear infinite}@keyframes w0{to{transform:translateX(240px)}}`
      + `.w1{animation:w1 ${bravo ? 2.2 : 8}s linear infinite}@keyframes w1{to{transform:translateX(-180px)}}`
      + `.m{transform-origin:0 ${p.h}px;animation:m ${bravo ? 1.9 : 5}s ease-in-out infinite alternate}@keyframes m{to{transform:scaleY(${bravo ? 0.955 : 0.985})}}`
      + `.f{animation:f 4s ease-in-out infinite alternate}@keyframes f{to{transform:translate(9px,3px)}}.g{animation:g 4.6s ease-in-out infinite alternate}@keyframes g{to{transform:translate(-9px,-3px)}}`
      + `.e{animation:e .8s ease both}@keyframes e{from{opacity:0}}`
      + `.b{animation:b 6s ease-in-out infinite alternate}@keyframes b{from{transform:translate(-12px,4px)}to{transform:translate(12px,-5px)}}`
      + `.a{transform-box:fill-box;transform-origin:50% 100%;animation:a 3.4s ease-in-out infinite alternate}@keyframes a{from{transform:rotate(-9deg)}to{transform:rotate(9deg)}}`
      + `.n{animation:n 40s ease-in-out infinite alternate}@keyframes n{to{transform:translateX(70px)}}`
      + `.l{transform-box:fill-box;transform-origin:100% 50%;animation:l 7s ease-in-out infinite}@keyframes l{0%,100%{transform:scaleX(1)}50%{transform:scaleX(.04)}}`
      + (bravo ? `.c{animation:c .75s linear infinite}@keyframes c{from{transform:translate(0,0);opacity:0}15%{opacity:1}to{transform:translate(-46px,${cel ? 170 : 180}px);opacity:0}}.z{animation:z 7s linear infinite}@keyframes z{0%,60%,100%{opacity:0}62%,66%{opacity:1}74%{opacity:0}}` : '');
    return {
      css,
      vestir(q) {
        const atraso = (ms: number) => `style="animation-delay:${Math.round(ms)}ms"`;
        switch (q.tipo) {
          case 'atras': return `<g class="w${q.ordem}">${q.svg}</g>`;
          case 'agua': return `<g class="m">${q.svg}</g>`;
          case 'nuvem': return `<g class="n" ${atraso(-q.ordem! * 9000)}>${q.svg}</g>`;
          case 'facho': return `<g class="l">${q.svg}</g>`;
          case 'alga': return `<g class="a" ${atraso(-q.ordem! * 700)}>${q.svg}</g>`;
          case 'peixe': return `<g class="e" ${atraso(200 + (p.peixes[q.i!]!.x / p.w) * 2200)}><g class="${q.ordem! % 2 ? 'g' : 'f'}" ${atraso(-((q.i! * 613) % 4000))}>${q.svg}</g></g>`;
          case 'baleia': return `<g class="e" ${atraso(2300)}><g class="b">${q.svg}</g></g>`;
          case 'chuva': return `<g class="c movel" ${atraso(-q.ordem! * 750)}>${q.svg}</g>`;
          case 'raio': return `<g class="z movel">${q.svg}</g>`;
          case 'barco': {
            const miolo = q.svg.replace(/^<g transform="[^"]+">/, '').replace(/<\/g>$/, '');
            const dur = bravo ? 17 : 34;
            return `<g><g>${miolo}<animateTransform attributeName="transform" type="rotate" values="${bravo ? '-13;13;-13' : '-4;4;-4'}" dur="${bravo ? 1.8 : 4}s" repeatCount="indefinite" calcMode="spline" keyTimes="0;.5;1" keySplines=".45 0 .55 1;.45 0 .55 1"/></g><animateMotion dur="${dur}s" begin="-${n1(dur * 0.2)}s" repeatCount="indefinite" path="${rota}"/></g>`;
          }
          case 'sub': {
            const miolo = q.svg.replace(/^<g transform="[^"]+">/, '').replace(/<\/g>$/, ''), y = p.base + 90, f = p.areia - 62;
            return `<g>${miolo}<animateMotion dur="26s" begin="-5s" repeatCount="indefinite" path="M-190 ${y}C${n1(p.w * 0.3)} ${y} ${n1(p.w * 0.25)} ${f} ${n1(p.w * 0.5)} ${f}S${n1(p.w * 0.75)} ${y + 20} ${p.w + 130} ${y + 30}"/></g>`;
          }
          default: return q.svg;
        }
      },
    };
  },

  descricao(d) {
    const tx = T[d.idioma];
    if (!d.total) return `${tx.titulo(d.nome)}. ${tx.vazio}.`;
    const q = d.dias[d.recorde];
    return `${tx.titulo(d.nome)}: ${tx.total(numero(d.total, d.idioma), d.total === 1)}. ${tx.cheio}: ${diaMes(q.data, d.idioma)}, ${numero(q.n, d.idioma)}. ${tx.seq(d.sequencia).replace(/^./, (c) => c.toUpperCase())}.`;
  },

  marcas(d, p) {
    return listaDeDias(d, p.w, p.h, (i) => (i === d.recorde ? p.baleia : p.peixes[i] && [p.peixes[i]!.x, p.peixes[i]!.y]), (i) => (p.peixes[i]?.tam ?? 1) * 2.4);
  },
  guias: (d, p) => [
    curva(p.crista), curva(p.rota), `M0 ${p.base}H${p.w}`, `M0 ${p.areia}H${p.w}`,
    ...d.meses.map((m) => `M${n1(p.margem + m.semana * p.passo)} ${p.base - 130}V${p.areia}`),
  ],
  destaque: (d) => Math.max(0, d.recorde),
  seguir(d, p, i) {
    const q = d.dias[i], f = p.peixes[i], b = i === d.recorde ? p.baleia : null;
    return {
      titulo: `${diaMes(q.data, d.idioma)}, ${q.n} ${q.n === 1 ? 'contribuição' : 'contribuições'}`, dado: q,
      posicao: b ? { baleia: true, x: +b[0].toFixed(1), y: +b[1].toFixed(1) } : f && { x: +f.x.toFixed(1), y: +f.y.toFixed(1), tamanho: +f.tam.toFixed(2) },
    };
  },
};

/** Um ano de números em grade de semanas, em dois blocos quando a tela é estreita. É a etapa "dados" do mar e do disco. */
export function listaDeDias(d: Ano, w: number, h: number, lugar: (i: number) => [number, number] | null, raio: (i: number) => number) {
  const blocos = w > 700 ? 1 : 2, cols = Math.ceil(d.semanas / blocos), dx = (w - 60) / cols, dy = Math.min(44, (h - 160) / (8 * blocos - 2));
  const tam = Math.min(17, (dx * 0.8) / (0.6 * String(d.maximo).length));
  return d.dias.map((q, i) => {
    const k = Math.floor(q.semana / cols);
    return {
      i, texto: String(q.n), altura: 0, tam, raio: raio(i), lugar: lugar(i),
      lista: [30 + ((q.semana % cols) + 0.5) * dx, h / 2 + (k * 8 + q.dia - (blocos * 8 - 2) / 2) * dy] as [number, number],
    };
  });
}

const barco = (casco: string, vela: string, vela2: string): string =>
  `<path d="M-25-12H27L17 4H-17z" fill="${casco}"/><path d="M-1-12V-62" stroke="${casco}" stroke-width="3"/><path d="M2-60Q24-38 25-18H2z" fill="${vela}"/><path d="M-4-52Q-17-34-19-18H-4z" fill="${vela2}"/>`;
const submarino = (corpo: string, detalhe: string, fundo: string): string =>
  `<linearGradient id="foco"><stop stop-color="#fff" stop-opacity=".34"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><path d="M48-2L230-54V60L48 8z" fill="url(#foco)"/><path d="M-50-13l-14-10v46l14-10z" fill="${detalhe}"/><path d="M-6-22v-14h16v-12h5v12h3v14z" fill="${corpo}"/><rect x="-54" y="-23" width="106" height="46" rx="23" fill="${corpo}"/><g fill="${fundo}" stroke="${detalhe}" stroke-width="4"><circle cx="-22" r="8"/><circle cx="4" r="8"/><circle cx="30" r="8"/></g>`;
