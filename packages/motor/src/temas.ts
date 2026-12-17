import type { IdTema } from './tipos.ts';

export interface Tema {
  id: IdTema;
  fundo: string; texto: string; texto2: string; suave: string; borda: string; destaque: string;
  ceu: [alto: string, baixo: string];
  chao: string; chaoLado: string; chaoFrente: string; rua: string; faixa: string;
  grama: string; arvore: string; tronco: string;
  /** Cor da parede por intensidade do dia, do mais calmo ao mais cheio. */
  predios: [string, string, string, string];
  janela: string; janelaLado: string; sombra: string;
  linhas: string[];
}

export const TEMAS: Record<IdTema, Tema> = {
  noite: {
    id: 'noite',
    fundo: '#0f1a24', texto: '#f3efe4', texto2: '#b9c4c6', suave: '#7d8f96', borda: '#22323e', destaque: '#ffc24b',
    ceu: ['#0b1420', '#1c3440'],
    chao: '#1a2a33', chaoLado: '#0c151b', chaoFrente: '#111d25', rua: '#222f38', faixa: '#8fa0a3',
    grama: '#1d4238', arvore: '#2f6a50', tronco: '#15251f',
    predios: ['#3b5566', '#4b7480', '#b4654a', '#e0913f'],
    janela: '#ffe09a', janelaLado: '#e0a44e', sombra: '#060d13',
    linhas: ['#ff6b5a', '#3fb6e8', '#ffc24b', '#57c98a', '#c08cf0', '#f291b8'],
  },
  dia: {
    id: 'dia',
    fundo: '#eef1ec', texto: '#17262b', texto2: '#40545a', suave: '#667a7f', borda: '#cfd8d3', destaque: '#c23f1f',
    ceu: ['#a9d5e2', '#e9f2e9'],
    chao: '#dcdccf', chaoLado: '#a3a595', chaoFrente: '#bdbeae', rua: '#8d969a', faixa: '#fbfaf2',
    grama: '#a8cc86', arvore: '#4f9455', tronco: '#7d6547',
    predios: ['#f4e3c1', '#eebb78', '#dd7750', '#bf4432'],
    janela: '#33505d', janelaLado: '#26404c', sombra: '#6c7d74',
    linhas: ['#d63a2b', '#0b76b8', '#d99000', '#1f8f55', '#7b4bb5', '#c2437d'],
  },
};
