import { CARDS, gerar } from './motor.ts';
import type { IdCard, IdCor, IdFoto, Idioma, IdTema, Perfil } from './tipos.ts';

/** O que a pessoa escolheu levar. A página e a Action partem da mesma receita, então entregam os mesmos arquivos. */
export interface Receita {
  cards: { id: IdCard; movimento?: string }[];
  cor: IdCor;
  foto: IdFoto;
  idioma: Idioma;
  /** Com 'dia' e 'noite', o card acompanha o tema de quem lê. */
  temas: IdTema[];
  /** Pasta dos SVG dentro do repositório. */
  pasta: string;
}

export const INICIO = '<!-- perfil-vivo:inicio -->';
export const FIM = '<!-- perfil-vivo:fim -->';

const caminho = (r: Receita, id: IdCard, tema: IdTema, celular: boolean) => `${r.pasta}/${id}-${tema}${celular ? '-cel' : ''}.svg`;

export function arquivos(perfil: Perfil, r: Receita): { nome: string; texto: string }[] {
  return r.cards.flatMap(({ id, movimento }) => r.temas.flatMap((tema) => [false, true].map((celular) => ({
    nome: caminho(r, id, tema, celular), texto: gerar(id, perfil, { tema, cor: r.cor, movimento, foto: r.foto, celular, idioma: r.idioma }),
  }))));
}

/** O trecho do README, entre duas marcas. A Action troca só o que está entre elas. */
export function codigoReadme(perfil: Perfil, r: Receita): string {
  const blocos = r.cards.map(({ id }) => {
    // O título já vem escapado para dentro do SVG e serve igual como texto alternativo
    const alt = /<title>([^<]*)/.exec(gerar(id, perfil, { idioma: r.idioma, animado: false }))![1];
    const base = r.temas.includes('dia') ? 'dia' : 'noite';
    const fontes = r.temas.length > 1
      ? [['(prefers-color-scheme: dark) and (max-width: 600px)', caminho(r, id, 'noite', true)], ['(prefers-color-scheme: dark)', caminho(r, id, 'noite', false)], ['(max-width: 600px)', caminho(r, id, 'dia', true)]]
      : [['(max-width: 600px)', caminho(r, id, base, true)]];
    return `<p>\n<picture>\n${fontes.map(([m, s]) => `  <source media="${m}" srcset="${s}">`).join('\n')}\n  <img src="${caminho(r, id, base, false)}" width="100%" alt="${alt}">\n</picture>\n</p>`;
  });
  return [INICIO, ...blocos, FIM].join('\n\n');
}

/** Troca o trecho entre as marcas. Devolve null se o README não tem as duas, na ordem. */
export function trocarNoReadme(readme: string, trecho: string): string | null {
  const a = readme.indexOf(INICIO), b = readme.indexOf(FIM, a);
  return a < 0 || b < 0 ? null : readme.slice(0, a) + trecho + readme.slice(b + FIM.length);
}

/** O arquivo de .github/workflows que redesenha os cards todo dia. */
export function workflow(r: Receita, acao: string): string {
  const cards = r.cards.map(({ id, movimento }) => (movimento && movimento !== CARDS[id].movimentos[0] ? `${id}:${movimento}` : id)).join(', ');
  return `name: Perfil Vivo
on:
  schedule:
    - cron: '17 6 * * *' # todo dia, 3h17 no horário de Brasília
  workflow_dispatch: # e quando você apertar "Run workflow"
permissions:
  contents: write
jobs:
  desenhar:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: ${acao}
        with:
          cards: '${cards}'
          cor: ${r.cor}
          foto: ${r.foto}
          luz: ${r.temas.length > 1 ? 'ambas' : r.temas[0]}
          idioma: ${r.idioma}
          pasta: ${r.pasta}
      - name: Guardar se mudou
        run: |
          git config user.name 'github-actions[bot]'
          git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
          git add --all
          git diff --cached --quiet && exit 0
          git commit -m 'Atualiza os cards do perfil'
          git push
`;
}
