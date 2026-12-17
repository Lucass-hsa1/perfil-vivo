import type { Pincel } from './pincel.ts';
import type { Tema } from './temas.ts';

/** Tudo que o motor precisa saber de alguém. Quem busca isso na rede é outro pacote (perfil-vivo-coleta). */
export interface Perfil {
  login: string;
  nome: string;
  local?: string;
  empresa?: string;
  criadoEm: string;
  seguidores: number;
  repositorios: number;
  /** Último ano, um item por dia, em ordem: ['2026-12-17', 4]. */
  dias: [data: string, contribuicoes: number][];
  repos: Repo[];
  /** Foto em LADO_FOTO x LADO_FOTO pontos, em hexadecimal corrido: 'rrggbbrrggbb…', linha a linha. */
  foto?: string;
}

export interface Repo {
  nome: string;
  linguagem: string | null;
  estrelas: number;
  criadoEm: string;
  atualizadoEm: string;
  copia: boolean;
}

export const LADO_FOTO = 64;

export type Idioma = 'pt' | 'en';
export type IdTema = 'noite' | 'dia';
export type IdCor = 'asfalto' | 'porto' | 'mata' | 'uva' | 'tijolo' | 'jornal';
/** A técnica da foto no álbum. */
export type IdFoto = 'reticula' | 'gravura' | 'cartaz' | 'bordado' | 'vitral';
export type IdCard = 'cidade' | 'retrato' | 'mar' | 'disco' | 'album' | 'metro';

export interface Opcoes {
  tema?: IdTema;
  cor?: IdCor;
  /** Um dos `movimentos` do card. Sem isso, ou com nome que o card não conhece, vale o primeiro. */
  movimento?: string;
  /** Só muda o card que tem foto (álbum). */
  foto?: IdFoto;
  /** Arte de 640 px com letra grande, para o <source media="(max-width: 600px)"> do README. */
  celular?: boolean;
  idioma?: Idioma;
  /** false devolve o desenho parado (a etapa "formas"). */
  animado?: boolean;
}

export interface Contexto {
  tema: Tema;
  movimento: string;
  foto: IdFoto;
  celular: boolean;
  idioma: Idioma;
  pincel: Pincel;
  /** Sorteio com semente no login: a mesma pessoa tem sempre o mesmo desenho. */
  sorteio: () => number;
}

/** Um pedaço do desenho, na ordem em que é pintado. `i` liga o pedaço ao dado de origem. */
export interface Peca {
  tipo: string;
  svg: string;
  i?: number;
  /** Atraso de entrada ou outro número que a etapa de animação usa. */
  ordem?: number;
}

/** Onde um dado está na lista crua e para onde ele vai no desenho (null = ficou de fora). */
export interface Marca {
  i: number;
  texto: string;
  cor?: string;
  lista: [number, number];
  lugar: [number, number] | null;
  altura?: number;
  /** Tamanho do ponto na etapa de posições. */
  raio?: number;
  /** Tamanho da letra na lista crua. */
  tam?: number;
}

export interface Card<D = any, P = any> {
  id: IdCard;
  /** As animações que o card sabe fazer; a primeira é a padrão. */
  movimentos: readonly string[];
  /** 1. Dados: escolhe, conta e resume o que veio do perfil. */
  dados(perfil: Perfil, ctx: Contexto): D;
  /** 2. Posições: só conta, nenhum desenho. */
  posicoes(dados: D, ctx: Contexto): P & { w: number; h: number };
  /** 3. Formas: SVG parado. */
  formas(dados: D, pos: P, ctx: Contexto): { pecas: Peca[]; css: string };
  /** 4. Animação: veste cada peça com o movimento dela. */
  animacao(dados: D, pos: P, ctx: Contexto): { css: string; vestir(peca: Peca): string };
  /** Texto alternativo da imagem. */
  descricao(dados: D, ctx: Contexto): string;
  marcas(dados: D, pos: P): Marca[];
  /** Linhas de construção da etapa de posições, em traço SVG. */
  guias(dados: D, pos: P): string[];
  /** O mesmo dado contado em cada etapa, para o "Por dentro". */
  seguir(dados: D, pos: P, i: number): { titulo: string; dado: unknown; posicao: unknown; peca?: number };
  /** Qual dado seguir quando a pessoa ainda não escolheu nenhum. */
  destaque(dados: D): number;
}
