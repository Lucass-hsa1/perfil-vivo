import type { Perfil } from '../src/index.ts';

const LINGS = ['TypeScript', 'Python', 'Go', 'Rust', 'Shell', 'CSS', 'Jupyter Notebook'];

/** Pessoa inventada, com um ano de dias e `n` projetos. Tudo calculado, nada sorteado. */
export function pessoa(mudar: Partial<Perfil> = {}, n = 24): Perfil {
  const inicio = Date.UTC(2025, 11, 14);
  return {
    login: 'ana-teste', nome: 'Ana Conceição Guimarães', local: 'Recife, Brasil', empresa: '@exemplo', criadoEm: '2016-03-04', seguidores: 1234, repositorios: n,
    dias: Array.from({ length: 369 }, (_, i): [string, number] => [new Date(inicio + i * 864e5).toISOString().slice(0, 10), i % 5 ? (i * 7) % 23 : 0]),
    repos: Array.from({ length: n }, (_, i) => ({
      nome: `projeto-${i}`, linguagem: LINGS[(i * i) % LINGS.length], estrelas: (i * 37) % 900, copia: i % 9 === 8,
      criadoEm: `${2016 + (i % 10)}-05-${String(1 + (i % 28)).padStart(2, '0')}`, atualizadoEm: `${2018 + (i % 9)}-08-10`,
    })),
    ...mudar,
  };
}
