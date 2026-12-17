import { lerAno } from '../ano.ts';
import { contraste, ler, misturar, type RGB } from '../cor.ts';
import { sortear } from '../sorteio.ts';
import { curto, diaDaSemana, n1, numero } from '../texto.ts';
import { LADO_FOTO, type Card, type Idioma, type Peca, type Perfil } from '../tipos.ts';

// Uma página de álbum de figurinhas. A pessoa é a figurinha grande, com a foto em retícula de jornal (o tamanho do ponto
// é o quanto aquele pedaço é escuro), e cada número do perfil é uma figurinha com frente e verso.

interface Figurinha { valor: string; rotulo: string; verso: [string, string]; cor: string }
interface Dados { nome: string; idioma: Idioma; sigla: string; desde: string; tinta: number[]; figs: Figurinha[] }
interface Caixa { x: number; y: number; w: number; h: number; gira: number }
interface Pos { w: number; h: number; grande: Caixa; passo: number; foto: [number, number]; caixas: Caixa[]; texto: [number, number] }

const N = LADO_FOTO, NIVEIS = 9;
const DIAS = {
  pt: ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};
const titulo = (n: string, i: Idioma) => (i === 'pt' ? `Álbum de ${n}` : `${n}’s album`);

/** Sem foto, uma estampa simétrica a partir do login. */
function estampa(login: string): RGB[] {
  const s = sortear('foto:' + login), bloco = Array.from({ length: 8 }, () => Array.from({ length: 4 }, () => s() < 0.5));
  return Array.from({ length: N * N }, (_, i) => {
    const bx = Math.floor((i % N) / 4), by = Math.floor(i / N / 4), v = bloco[by][bx < 4 ? bx : 7 - bx] ? 40 : 215;
    return [v, v, v];
  });
}
/** Quanto de tinta cada ponto leva, de 0 a 1, com o contraste esticado para a foto toda usar a escala. */
function tintaDaFoto(perfil: Perfil): number[] {
  const boa = perfil.foto && new RegExp(`^[0-9a-fA-F]{${N * N * 6}}$`).test(perfil.foto);
  const pontos = boa ? Array.from({ length: N * N }, (_, i) => ler('#' + perfil.foto!.slice(i * 6, i * 6 + 6))) : estampa(perfil.login);
  const luz = pontos.map(([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b), ordem = [...luz].sort((a, b) => a - b);
  const min = ordem[Math.floor(ordem.length * 0.03)], max = ordem[Math.floor(ordem.length * 0.97)];
  const primeiro = new Map<number, number>(), ultimo = new Map<number, number>();
  ordem.forEach((l, k) => { if (!primeiro.has(l)) primeiro.set(l, k); ultimo.set(l, k); });
  // Metade pela claridade, metade pela posição na fila do mais claro ao mais escuro: foto escura não vira um borrão de tinta
  return luz.map((l) => {
    const direto = Math.max(0, Math.min(1, (l - min) / Math.max(1, max - min))), fila = (primeiro.get(l)! + ultimo.get(l)!) / 2 / ordem.length;
    return Math.round((1 - (direto + fila) / 2) * NIVEIS) / NIVEIS;
  });
}

export const album: Card<Dados, Pos> = {
  id: 'album',
  movimentos: ['colar', 'virar', 'brilho'],

  dados(perfil, ctx) {
    const i = ctx.idioma, pt = i === 'pt', ano = lerAno(perfil);
    const proprios = perfil.repos.filter((r) => !r.copia), porLing = new Map<string, number>();
    for (const r of proprios) if (r.linguagem) porLing.set(r.linguagem, (porLing.get(r.linguagem) ?? 0) + 1);
    const lings = [...porLing].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([l]) => l);
    const semana = Array(7).fill(0) as number[];
    for (const [data, n] of perfil.dias) semana[diaDaSemana(data)] += n;
    const melhor = semana.indexOf(Math.max(...semana)), estrelas = proprios.reduce((s, r) => s + r.estrelas, 0);
    const parcial = perfil.repos.length >= 100 && perfil.repositorios > perfil.repos.length;
    const campeao = [...proprios].sort((a, b) => b.estrelas - a.estrelas || (a.nome < b.nome ? -1 : 1))[0];
    const anos = Math.max(0, +(perfil.dias.at(-1)?.[0] ?? perfil.criadoEm).slice(0, 4) - +perfil.criadoEm.slice(0, 4));
    const todas: [boolean, string, string, string, string][] = [
      [true, numero(ano.total, i), pt ? (ano.total === 1 ? 'contribuição no ano' : 'contribuições no ano') : 'contributions this year', numero(ano.ativos, i), pt ? (ano.ativos === 1 ? 'dia ativo' : 'dias ativos') : 'active days'],
      [estrelas > 0, (parcial ? '+' : '') + curto(estrelas, i), pt ? (estrelas === 1 ? 'estrela' : 'estrelas') : 'stars', campeao?.nome ?? '', pt ? 'o projeto mais estrelado' : 'most starred project'],
      [perfil.seguidores > 0, curto(perfil.seguidores, i), pt ? (perfil.seguidores === 1 ? 'seguidor' : 'seguidores') : 'followers', String(anos), pt ? (anos === 1 ? 'ano de GitHub' : 'anos de GitHub') : 'years on GitHub'],
      [lings.length > 0, lings[0] ?? '', pt ? 'linguagem da casa' : 'home language', lings.slice(1, 3).join(', ') || numero(proprios.length, i), lings.length > 1 ? (pt ? 'também joga em' : 'also plays in') : pt ? 'projetos próprios' : 'own projects'],
      [ano.sequencia > 0, String(ano.sequencia), pt ? (ano.sequencia === 1 ? 'dia seguido' : 'dias seguidos') : 'days in a row', String(ano.maximo), pt ? 'num dia só' : 'in a single day'],
      [ano.total > 0, DIAS[i][melhor], pt ? 'dia mais forte' : 'strongest day', `${Math.round((semana[melhor] / Math.max(1, ano.total)) * 100)}%`, pt ? 'de tudo sai nesse dia' : 'of it all lands that day'],
      [true, numero(perfil.repositorios, i), pt ? (perfil.repositorios === 1 ? 'projeto público' : 'projetos públicos') : 'public projects', numero(lings.length, i), pt ? (lings.length === 1 ? 'linguagem' : 'linguagens') : 'languages'],
      [true, perfil.criadoEm.slice(0, 4), pt ? 'ano de estreia' : 'debut year', String(anos), pt ? 'temporadas' : 'seasons'],
    ];
    const figs = todas.filter(([tem]) => tem).slice(0, 6).map(([, valor, rotulo, a, b], k): Figurinha => ({ valor, rotulo, verso: [a, b], cor: ctx.tema.linhas[k % 6] }));
    return {
      nome: perfil.nome || perfil.login, idioma: i, sigla: (perfil.login.replace(/[^a-z0-9]/gi, '').slice(0, 3) || 'EU').toUpperCase(),
      desde: `${pt ? 'desde' : 'since'} ${perfil.criadoEm.slice(0, 4)}`, tinta: tintaDaFoto(perfil), figs,
    };
  },

  posicoes(d, ctx) {
    const cel = ctx.celular, s = ctx.sorteio, gira = () => (s() - 0.5) * 5;
    if (cel) {
      const passo = 11.6, g: Caixa = { x: 108, y: 116, w: 424, h: 520, gira: -1.6 };
      const caixas = d.figs.map((_, k): Caixa => ({ x: 32 + (k % 2) * 296, y: 676 + Math.floor(k / 2) * 190, w: 280, h: 172, gira: gira() * 0.6 }));
      return { w: 640, h: 676 + Math.ceil(d.figs.length / 2) * 190 + 18, grande: g, passo, foto: [g.x + (g.w - 32 * passo) / 2, g.y + 26], caixas, texto: [32, 72] };
    }
    const passo = 11.2, g: Caixa = { x: 64, y: 58, w: 412, h: 524, gira: -2 };
    const caixas = d.figs.map((_, k): Caixa => ({ x: 528 + (k % 3) * 208, y: 148 + Math.floor(k / 3) * 226, w: 190, h: 208, gira: gira() }));
    return { w: 1200, h: 640, grande: g, passo, foto: [g.x + (g.w - 32 * passo) / 2, g.y + 27], caixas, texto: [528, 98] };
  },

  formas(d, p, ctx) {
    const t = ctx.tema, pin = ctx.pincel, cel = ctx.celular, noite = t.id === 'noite', pecas: Peca[] = [];
    const por = (tipo: string, svg: string, ordem?: number, i?: number) => pecas.push({ tipo, svg, ordem, i });
    const papel = noite ? misturar(t.texto, '#ffffff', 0.35) : '#ffffff', tintaEscura = noite ? t.fundo : t.texto;
    por('fundo', `<rect width="${p.w}" height="${p.h}" fill="${t.fundo}"/>`);
    const vaga = (c: Caixa, n: number) => `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="8" fill="${misturar(t.fundo, t.texto, 0.06)}" stroke="${t.suave}" stroke-width="2" stroke-dasharray="7 6"/>` + pin.escrever(c.x + c.w / 2, c.y + c.h / 2 + 10, `${d.sigla} ${n}`, 'placa', 28, t.suave, { ancora: 'meio' });
    por('vaga', [p.grande, ...p.caixas].map((c, k) => vaga(c, k + 1)).join(''));
    const tit = pin.caber(titulo(d.nome, d.idioma), 'placa', cel ? 40 : 42, cel ? 576 : 606, 25);
    por('texto', pin.escrever(p.texto[0], p.texto[1], tit.texto, 'placa', tit.tam, t.texto, { espaco: -0.01 }));

    // Figurinha grande: abre um grupo girado, as 32 linhas da foto entram nele e o rodapé fecha
    const g = p.grande, lado = N * p.passo, [fx, fy] = p.foto, meio = (c: Caixa) => `rotate(${n1(c.gira)} ${n1(c.x + c.w / 2)} ${n1(c.y + c.h / 2)})`;
    por('abre', `<g transform="${meio(g)}"><rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="10" fill="${papel}"/><rect x="${n1(fx)}" y="${n1(fy)}" width="${n1(lado)}" height="${n1(lado)}" fill="${noite ? t.destaque : misturar(t.destaque, '#ffffff', 0.55)}"/><clipPath id="foto"><rect x="${n1(fx)}" y="${n1(fy)}" width="${n1(lado)}" height="${n1(lado)}"/></clipPath><g clip-path="url(#foto)" fill="none" stroke="${tintaEscura}" stroke-linecap="round">`);
    for (let y = 0; y < N; y++) {
      const tam = new Map<number, string>(), desvio = y % 2 ? 0.25 : -0.25;      // linhas alternadas, como a retícula da gráfica
      for (let x = 0; x < N; x++) {
        const v = Math.round(d.tinta[y * N + x] * NIVEIS);
        if (v) tam.set(v, (tam.get(v) ?? '') + `M${n1(fx + (x + 0.5 + desvio) * p.passo)} ${n1(fy + (y + 0.5) * p.passo)}h0`);
      }
      por('linha', `<g>${[...tam].sort((a, b) => a[0] - b[0]).map(([v, tr]) => `<path stroke-width="${n1(Math.sqrt(v / NIVEIS) * p.passo * 1.02)}" d="${tr}"/>`).join('')}</g>`, y, y);
    }
    const nome = pin.caber(d.nome, 'placa', cel ? 38 : 36, g.w - 56, 18);
    por('fecha', `</g><rect x="${g.x + 14}" y="${g.y + 14}" width="${cel ? 94 : 88}" height="36" rx="6" fill="${papel}"/>` + pin.escrever(g.x + 14 + (cel ? 47 : 44), g.y + 41, `${d.sigla} 1`, 'placa', 23, tintaEscura, { ancora: 'meio' })
      + pin.escrever(g.x + g.w / 2, fy + lado + (cel ? 58 : 54), nome.texto, 'placa', nome.tam, tintaEscura, { ancora: 'meio' }) + pin.escrever(g.x + g.w / 2, fy + lado + (cel ? 94 : 88), d.desde, 'texto', cel ? 25 : 22, misturar(tintaEscura, papel, 0.25), { ancora: 'meio' }) + '</g>');

    d.figs.forEach((f, k) => {
      const c = p.caixas[k], tinta = contraste('#ffffff', f.cor) > 4.5 ? '#ffffff' : contraste(tintaEscura, f.cor) > 4.5 ? tintaEscura : '#111111', cx = c.x + c.w / 2;
      const face = (grande: string, pequeno: string, fundo: string, cor: string, marca: string) => {
        const a = pin.caber(grande, 'placa', cel ? 60 : 52, c.w - 40, 18), b = pin.caber(pequeno, 'texto', cel ? 23 : 19, c.w - 32, 12), y = c.y + c.h / 2;
        return `<g transform="${meio(c)}"><rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="8" fill="${papel}"/><rect x="${c.x + 9}" y="${c.y + 9}" width="${c.w - 18}" height="${c.h - 18}" rx="3" fill="${fundo}"/>`
          + pin.escrever(c.x + 20, c.y + 35, marca, 'placa', cel ? 19 : 16, cor) + pin.escrever(cx, y + (cel ? 24 : 22), a.texto, 'placa', a.tam, cor, { ancora: 'meio', espaco: -0.015 }) + pin.escrever(cx, c.y + c.h - (cel ? 26 : 30), b.texto, 'texto', b.tam, cor, { ancora: 'meio' }) + '</g>';
      };
      por('figurinha', face(f.valor, f.rotulo, f.cor, tinta, `${d.sigla} ${k + 2}`), k);
      if (ctx.movimento === 'virar') por('verso', `<g opacity="0">${face(f.verso[0], f.verso[1], papel, tintaEscura, `${d.sigla} ${k + 2}`)}</g>`, k);
    });
    if (ctx.movimento === 'brilho') {
      const faixa = t.linhas.slice(0, 5).map((c) => misturar(c, '#ffffff', noite ? 0.25 : 0.6));
      por('brilho', `<defs><linearGradient id="holo">${['#fff', ...faixa, '#fff'].map((c, k) => `<stop offset="${n1(k / 6)}" stop-color="${c}" stop-opacity="${k % 6 ? 0.55 : 0}"/>`).join('')}</linearGradient>${[g, ...p.caixas].map((c, k) => `<clipPath id="h${k}"><rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="8" transform="${meio(c)}"/></clipPath>`).join('')}</defs>`);
      [g, ...p.caixas].forEach((c, k) => por('holo', `<g clip-path="url(#h${k})"><path d="M${c.x - c.w * 1.1} ${c.y - 30}h${n1(c.w * 0.55)}l-70 ${c.h + 60}h${n1(-c.w * 0.55)}z" fill="url(#holo)"/></g>`, k));
    }
    return { pecas, css: '' };
  },

  animacao(_, p, ctx) {
    const mov = ctx.movimento, todas = [p.grande, ...p.caixas], n = p.caixas.length, ciclo = n * 2.2 + 2;
    const centro = (c: Caixa) => `${n1(c.x + c.w / 2)}px ${n1(c.y + c.h / 2)}px`;
    const css = `.o{animation:o .4s ease both}@keyframes o{from{opacity:0}}.l{animation:l .5s ease-out both}@keyframes l{from{opacity:0;transform:translateX(14px)}}`
      + todas.map((c, k) => `.c${k}{transform-origin:${centro(c)}}`).join('')
      + (mov === 'colar' ? `.k{animation:k .62s cubic-bezier(.3,0,.25,1) both,u 13s ease-in-out infinite}@keyframes k{from{opacity:0;transform:translate(var(--x),-130px) rotate(var(--g)) scale(1.5)}55%{opacity:1;transform:translate(0,0) rotate(0) scale(1.07)}75%{transform:scale(.965)}to{transform:none}}@keyframes u{0%,90%,100%{translate:0 0}94%{translate:0 -9px}}` : '')
      + (mov === 'virar' ? `.a{animation:a ${n1(ciclo)}s ease-in-out infinite}.v{animation:v ${n1(ciclo)}s ease-in-out infinite}@keyframes a{0%,4%{transform:scaleX(1)}7%,43%{transform:scaleX(0)}46%,100%{transform:scaleX(1)}}@keyframes v{0%,7%{transform:scaleX(0);opacity:1}10%,40%{transform:scaleX(1);opacity:1}43%,100%{transform:scaleX(0);opacity:1}}` : '')
      + (mov === 'brilho' ? `.h{animation:h 5.5s ease-in-out infinite}@keyframes h{0%,20%{transform:translateX(0)}80%,100%{transform:translateX(var(--w))}}.i{animation:i 3.8s ease-in-out infinite alternate}@keyframes i{from{transform:rotate(-1.6deg) translateY(-3px)}to{transform:rotate(1.6deg) translateY(3px)}}` : '');
    const tempo = (k: number) => Math.round(1500 + k * 430);
    return {
      css,
      vestir(q) {
        switch (q.tipo) {
          case 'abre': return `<g class="c0 ${mov === 'colar' ? 'k" style="--x:-160px;--g:-16deg;animation-delay:150ms,6s' : 'o'}">${q.svg}`;
          case 'fecha': return q.svg + '</g>';
          case 'linha': return q.svg.replace('<g>', `<g class="l" style="animation-delay:${500 + q.ordem! * 28}ms">`);
          case 'figurinha': {
            const k = q.ordem!;
            if (mov === 'colar') return `<g class="c${k + 1} k" style="--x:${k % 2 ? 120 : -120}px;--g:${k % 2 ? 22 : -22}deg;animation-delay:${tempo(k)}ms,${n1(7 + k * 1.7)}s">${q.svg}</g>`;
            if (mov === 'virar') return `<g class="c${k + 1} a" style="animation-delay:${n1(1 + k * 2.2)}s">${q.svg}</g>`;
            return `<g class="o" style="animation-delay:${300 + k * 90}ms"><g class="c${k + 1} i" style="animation-delay:${n1(-k * 1.1)}s">${q.svg}</g></g>`;
          }
          case 'verso': return `<g class="c${q.ordem! + 1} v" style="animation-delay:${n1(1 + q.ordem! * 2.2)}s">${q.svg}</g>`;
          case 'holo': return q.svg.replace('<path', `<path class="h" style="--w:${n1(todas[q.ordem!].w * 2.6)}px;animation-delay:${n1(1 + q.ordem! * 0.28)}s"`);
          default: return q.svg;
        }
      },
    };
  },

  descricao: (d) => `${titulo(d.nome, d.idioma)}, ${d.desde}. ${d.figs.map((f) => `${f.rotulo}: ${f.valor}`).join('. ')}.`,

  marcas(d, p) {
    const cols = 64, dx = (p.w - 80) / cols, dy = Math.min(dx * 1.6, (p.h - 160) / 16);
    return d.tinta.map((v, i) => {
      const y = Math.floor(i / N), c = Math.round(60 + (1 - v) * 180).toString(16).padStart(2, '0');
      return {
        i, texto: '', cor: `#${c}${c}${c}`, raio: Math.sqrt(v) * p.passo * 0.5,
        lista: [40 + ((i % cols) + 0.5) * dx, p.h / 2 + (Math.floor(i / cols) - 7.5) * dy] as [number, number],
        lugar: [p.foto[0] + ((i % N) + 0.5 + (y % 2 ? 0.25 : -0.25)) * p.passo, p.foto[1] + (y + 0.5) * p.passo] as [number, number],
      };
    });
  },
  guias: (_, p) => [p.grande, ...p.caixas, { x: p.foto[0], y: p.foto[1], w: N * p.passo, h: N * p.passo }].map((c) => `M${n1(c.x)} ${n1(c.y)}h${n1(c.w)}v${n1(c.h)}h${n1(-c.w)}z`),
  destaque: () => N * 14 + 15,
  seguir(d, p, i) {
    const x = i % N, y = Math.floor(i / N);
    return {
      titulo: d.idioma === 'pt' ? `ponto ${x + 1}, linha ${y + 1}` : `dot ${x + 1}, row ${y + 1}`,
      dado: { ponto: i, tinta: +d.tinta[i].toFixed(2) },
      posicao: { coluna: x, linha: y, diametro: +(Math.sqrt(d.tinta[i]) * p.passo * 1.02).toFixed(1) },
      peca: y,
    };
  },
};
