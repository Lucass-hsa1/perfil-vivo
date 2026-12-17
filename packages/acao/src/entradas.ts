import { CARDS, CORES, FOTOS, type IdCard, type IdCor, type IdFoto, type Receita } from 'perfil-vivo-motor';

export interface Entradas { usuario: string; token?: string; readme: string | null; receita: Receita }

const lista = (v: readonly string[]) => v.join(', ');

/** Lê e confere o que veio do workflow. Nome errado para tudo com uma mensagem que diz o que vale. */
export function lerEntradas(env: Record<string, string | undefined>): Entradas {
  const ler = (nome: string, padrao = '') => env[`INPUT_${nome.toUpperCase()}`]?.trim() || padrao;
  const um = <T extends string>(nome: string, padrao: T, aceitos: readonly T[]): T => {
    const v = ler(nome, padrao).toLowerCase() as T;
    if (!aceitos.includes(v)) throw new Error(`"${nome}: ${v}" não existe. Use: ${lista(aceitos)}.`);
    return v;
  };
  const ids = Object.keys(CARDS) as IdCard[];
  const cards = ler('cards', lista(ids)).toLowerCase().split(/[\s,]+/).filter(Boolean).map((t) => {
    const [id, movimento] = t.split(':') as [IdCard, string | undefined];
    if (!ids.includes(id)) throw new Error(`O card "${id}" não existe. Use: ${lista(ids)}.`);
    if (movimento !== undefined && !CARDS[id].movimentos.includes(movimento)) throw new Error(`O card ${id} não tem o movimento "${movimento}". Use: ${lista(CARDS[id].movimentos)}.`);
    return { id, movimento };
  });
  const repetido = cards.find((c, i) => cards.findIndex((d) => d.id === c.id) !== i);
  if (repetido) throw new Error(`O card ${repetido.id} aparece duas vezes.`);
  const luz = um('luz', 'ambas', ['ambas', 'dia', 'noite']);
  const usuario = ler('usuario', env.GITHUB_REPOSITORY_OWNER);
  if (!usuario) throw new Error('Faltou dizer o usuário.');
  const readme = ler('readme', 'README.md');
  return {
    usuario, token: ler('token') || undefined, readme: readme === 'nenhum' ? null : caminhoDentro(readme, 'readme'),
    receita: {
      cards, cor: um<IdCor>('cor', 'porto', CORES), foto: um<IdFoto>('foto', 'vitral', Object.keys(FOTOS) as IdFoto[]),
      idioma: um('idioma', 'pt', ['pt', 'en']), temas: luz === 'ambas' ? ['dia', 'noite'] : [luz], pasta: caminhoDentro(ler('pasta', 'assets'), 'pasta'),
    },
  };
}

/** Só caminho simples e dentro do repositório: ele também vai parar no README. */
function caminhoDentro(v: string, nome: string): string {
  const limpo = v.replace(/^\.\//, '').replace(/\/+$/, '');
  if (!/^[\w.-]+(\/[\w.-]+)*$/.test(limpo) || limpo.split('/').some((x) => /^(\.+|\.git)$/i.test(x))) throw new Error(`"${nome}: ${v}" precisa ser um caminho simples dentro do repositório, como assets ou img/cards.`);
  return limpo;
}
