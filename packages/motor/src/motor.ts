import { album } from './cards/album.ts';
import { cidade } from './cards/cidade.ts';
import { disco } from './cards/disco.ts';
import { mar } from './cards/mar.ts';
import { metro } from './cards/metro.ts';
import { retrato } from './cards/retrato.ts';
import { FOTOS } from './foto.ts';
import { Pincel } from './pincel.ts';
import { sortear } from './sorteio.ts';
import { TEMAS } from './temas.ts';
import { escapar } from './texto.ts';
import type { Card, Contexto, IdCard, Marca, Opcoes, Peca, Perfil } from './tipos.ts';

export const CARDS: Record<IdCard, Card> = { mar, cidade, disco, album, retrato, metro };

function contexto(card: IdCard, perfil: Perfil, o: Opcoes): Contexto {
  const { movimentos } = CARDS[card];
  return {
    tema: (TEMAS[o.cor ?? 'porto'] ?? TEMAS.porto)[o.tema === 'dia' ? 'dia' : 'noite'],
    movimento: movimentos.includes(o.movimento ?? '') ? o.movimento! : movimentos[0],
    foto: Object.hasOwn(FOTOS, o.foto ?? '') ? o.foto! : 'vitral', celular: !!o.celular, idioma: o.idioma ?? 'pt',
    pincel: new Pincel(), sorteio: sortear(`${card}:${perfil.login.toLowerCase()}`),
  };
}

const PARADO = '@media (prefers-reduced-motion:reduce){*{animation:none!important}.movel{display:none}}';

function montar(w: number, h: number, descricao: string, css: string, corpo: string, ctx: Contexto): string {
  const d = escapar(descricao);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${d}">`
    + `<title>${d}</title><style>${css}</style><defs><clipPath id="moldura"><rect width="${w}" height="${h}" rx="${ctx.celular ? 22 : 18}"/></clipPath>`
    + `${ctx.pincel.definicoes()}</defs><g clip-path="url(#moldura)">${corpo}</g></svg>`;
}

/** O perfil entra, o SVG sai. Sem rede, sem relógio e sem sorteio solto: a mesma entrada dá sempre os mesmos bytes. */
export function gerar(id: IdCard, perfil: Perfil, opcoes: Opcoes = {}): string {
  const card = CARDS[id];
  const ctx = contexto(id, perfil, opcoes);
  const dados = card.dados(perfil, ctx);
  const pos = card.posicoes(dados, ctx);
  const { pecas, css } = card.formas(dados, pos, ctx);
  const desc = card.descricao(dados, ctx);
  if (opcoes.animado === false) return montar(pos.w, pos.h, desc, css, pecas.map((p) => p.svg).join(''), ctx);
  const anim = card.animacao(dados, pos, ctx);
  return montar(pos.w, pos.h, desc, css + anim.css + PARADO, pecas.map(anim.vestir).join(''), ctx);
}

export type IdEtapa = 'dados' | 'posicoes' | 'formas' | 'animacao';
export interface EtapaMedida {
  id: IdEtapa;
  /** Tempo médio em milissegundos, sem as execuções mais lentas. */
  ms: number;
  /** Tamanho do que a etapa entrega, em bytes UTF-8. */
  bytes: number;
  /** Quantas coisas saíram: dias, pontos, peças, animações. */
  itens: number;
}
export interface Rastro {
  w: number;
  h: number;
  execucoes: number;
  etapas: EtapaMedida[];
  marcas: Marca[];
  guias: string[];
  destaque: number;
  parado: string;
  animado: string;
  /** O caminho de um dado pelas quatro etapas. */
  seguir(i: number): Passos;
}
export interface Passos { titulo: string; dado: string; posicao: string; forma: string; animacao: string }

const bytes = (s: string): number => new TextEncoder().encode(s).length;
/** O relógio do navegador anda de 0,1 em 0,1 ms: a média de várias execuções enxerga abaixo disso. Corta o terço mais lento. */
const media = (v: number[]): number => {
  const bons = [...v].sort((a, b) => a - b).slice(0, Math.ceil((v.length * 2) / 3));
  return bons.reduce((a, b) => a + b, 0) / bons.length;
};
const FOLGA = 160;    // ms: passou disso, para de repetir para não travar a tela

/** Roda o mesmo caminho do `gerar`, cronometrando cada etapa e guardando o que saiu de cada uma. */
export function rastrear(id: IdCard, perfil: Perfil, opcoes: Opcoes = {}, execucoes = 15): Rastro {
  const card = CARDS[id];
  const tempos: number[][] = [[], [], [], []];
  const rodar = () => {
    const ctx = contexto(id, perfil, opcoes);
    const t = [performance.now()];
    const dados = card.dados(perfil, ctx);
    t.push(performance.now());
    const pos = card.posicoes(dados, ctx);
    t.push(performance.now());
    const formas = card.formas(dados, pos, ctx);
    const parado = montar(pos.w, pos.h, card.descricao(dados, ctx), formas.css, formas.pecas.map((p) => p.svg).join(''), ctx);
    t.push(performance.now());
    const anim = card.animacao(dados, pos, ctx);
    const vestidas = formas.pecas.map(anim.vestir);
    const animado = montar(pos.w, pos.h, card.descricao(dados, ctx), formas.css + anim.css + PARADO, vestidas.join(''), ctx);
    t.push(performance.now());
    for (let k = 0; k < 4; k++) tempos[k].push(t[k + 1] - t[k]);
    return { dados, pos, formas, anim, vestidas, parado, animado };
  };
  const t0 = performance.now();
  let r = rodar(), feitas = 1;
  for (; feitas < execucoes && (feitas < 3 || performance.now() - t0 < FOLGA); feitas++) r = rodar();
  const marcas = card.marcas(r.dados, r.pos);
  const ms = tempos.map(media);
  return {
    w: r.pos.w, h: r.pos.h, execucoes: feitas, marcas, guias: card.guias(r.dados, r.pos), destaque: card.destaque(r.dados), parado: r.parado, animado: r.animado,
    etapas: [
      { id: 'dados', ms: ms[0], bytes: bytes(JSON.stringify(r.dados)), itens: marcas.length },
      { id: 'posicoes', ms: ms[1], bytes: bytes(JSON.stringify(r.pos)), itens: marcas.filter((m) => m.lugar).length },
      { id: 'formas', ms: ms[2], bytes: bytes(r.parado), itens: r.formas.pecas.length },
      { id: 'animacao', ms: ms[3], bytes: bytes(r.animado), itens: r.vestidas.filter((v, k) => v !== r.formas.pecas[k].svg).length },
    ],
    seguir(i) {
      const s = card.seguir(r.dados, r.pos, i);
      const alvo = s.peca ?? i;
      const k = r.formas.pecas.findIndex((p: Peca) => p.i === alvo);
      const txt = (v: unknown) => (v == null ? '' : JSON.stringify(v));
      return {
        titulo: s.titulo, dado: txt(s.dado), posicao: txt(s.posicao),
        forma: k < 0 ? '' : r.formas.pecas[k].svg, animacao: k < 0 ? '' : r.vestidas[k],
      };
    },
  };
}
