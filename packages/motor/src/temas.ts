import { misturar } from './cor.ts';
import type { IdCor, IdTema } from './tipos.ts';

export interface Tema {
  id: IdTema;
  fundo: string; texto: string; texto2: string; suave: string; borda: string; destaque: string;
  /** Do raso ao fundo do mar. */
  agua: [raso: string, fundo: string];
  areia: string;
  /** Seis cores que convivem: linguagens, meses e figurinhas. */
  linhas: string[];
  /** Paredes da cidade, do dia mais calmo ao mais cheio. Sem isso, saem das outras cores. */
  predios?: string[];
}

type Base = Pick<Tema, 'fundo' | 'texto' | 'destaque' | 'agua' | 'areia' | 'linhas' | 'predios'>;
const montar = (id: IdTema, b: Base): Tema => ({
  id, ...b,
  texto2: misturar(b.texto, b.fundo, 0.2), suave: misturar(b.texto, b.fundo, 0.34), borda: misturar(b.texto, b.fundo, 0.84),
});

const BASES: Record<IdCor, Record<IdTema, Base>> = {
  porto: {
    noite: { fundo: '#151c3f', texto: '#f5efe2', destaque: '#ff7a6b', agua: ['#34509c', '#10173a'], areia: '#0b1029', linhas: ['#ff7a6b', '#8fcbf7', '#f6d57a', '#f6abc9', '#a9e0a0', '#c3b4f7'] },
    dia: { fundo: '#d8e6f6', texto: '#16204a', destaque: '#b3232a', agua: ['#6ea6dd', '#2f5fa8'], areia: '#e9d9b0', linhas: ['#b3232a', '#1c5fb0', '#a86800', '#b83c78', '#2c7d3c', '#6646b4'] },
  },
  mata: {
    noite: { fundo: '#12301f', texto: '#f1f4dc', destaque: '#d9ef62', agua: ['#2f7d58', '#0c2417'], areia: '#081a10', linhas: ['#d9ef62', '#ff9db5', '#8adfae', '#f7c667', '#c0aef5', '#93d8ea'] },
    dia: { fundo: '#d7e8c6', texto: '#17321f', destaque: '#ad1f5c', agua: ['#6fb287', '#2b6b4a'], areia: '#e8dfae', linhas: ['#ad1f5c', '#256f3e', '#a86400', '#5a45a8', '#1a6c86', '#8a4b1f'] },
  },
  uva: {
    noite: { fundo: '#2d1440', texto: '#fbebf5', destaque: '#ff93c8', agua: ['#7a3f9e', '#210d31'], areia: '#180824', linhas: ['#ff93c8', '#c9f07a', '#9fb8ff', '#ffc27a', '#86e3d0', '#e2b0ff'] },
    dia: { fundo: '#f0d9ee', texto: '#34123f', destaque: '#8d1b86', agua: ['#b987cf', '#6a3690'], areia: '#f5e3c4', linhas: ['#8d1b86', '#3d56bd', '#b3322f', '#5c7300', '#0e7468', '#9a5200'] },
  },
  tijolo: {
    noite: { fundo: '#431619', texto: '#ffece2', destaque: '#ffc2a6', agua: ['#a04740', '#2e0d10'], areia: '#22080a', linhas: ['#ffc2a6', '#8fd6e8', '#f5de83', '#ff8f9e', '#b9e08c', '#d9bcf2'] },
    dia: { fundo: '#f5c6b0', texto: '#42120f', destaque: '#a31a1c', agua: ['#e08a6c', '#9c3a30'], areia: '#fbe6c6', linhas: ['#a31a1c', '#175a78', '#7c5200', '#8c2a68', '#33661f', '#5a3c9c'] },
  },
  asfalto: {
    noite: { fundo: '#0f1a24', texto: '#f3efe4', destaque: '#ffc24b', agua: ['#2c5a6b', '#0c1822'], areia: '#081017', linhas: ['#ff6b5a', '#3fb6e8', '#ffc24b', '#57c98a', '#c08cf0', '#f291b8'], predios: ['#3b5566', '#4b7480', '#b4654a', '#e0913f'] },
    dia: { fundo: '#eef1ec', texto: '#17262b', destaque: '#b23a1c', agua: ['#7db4c6', '#2f6a80'], areia: '#e6dcbc', linhas: ['#d63a2b', '#0b76b8', '#a87000', '#1f8f55', '#7b4bb5', '#c2437d'], predios: ['#f4e3c1', '#eebb78', '#dd7750', '#bf4432'] },
  },
  jornal: {
    noite: { fundo: '#1b1b1b', texto: '#f4f4f2', destaque: '#ff5548', agua: ['#5a5a5a', '#141414'], areia: '#0c0c0c', linhas: ['#ff5548', '#cfcfcd', '#8f8f8d', '#ffa69f', '#b0b0ae', '#777775'] },
    dia: { fundo: '#f7f7f5', texto: '#171717', destaque: '#cf2317', agua: ['#b4b4b2', '#4c4c4b'], areia: '#dededb', linhas: ['#cf2317', '#4a4a49', '#7d7d7b', '#8f1a12', '#666664', '#85615d'] },
  },
};

export const CORES = Object.keys(BASES) as IdCor[];
export const TEMAS = Object.fromEntries(CORES.map((c) => [c, { noite: montar('noite', BASES[c].noite), dia: montar('dia', BASES[c].dia) }])) as Record<IdCor, Record<IdTema, Tema>>;
