import type { Perfil, Repo } from 'perfil-vivo-motor';

export type Motivo = 'invalido' | 'inexistente' | 'organizacao' | 'limite' | 'rede' | 'formato';

export class ErroColeta extends Error {
  motivo: Motivo;
  /** Quando dá para tentar de novo (só no limite de requisições). */
  voltaEm?: Date;
  constructor(motivo: Motivo, mensagem: string, voltaEm?: Date) {
    super(mensagem);
    this.motivo = motivo;
    this.voltaEm = voltaEm;
  }
}

export interface OpcoesColeta {
  fetch?: typeof fetch;
  /**
   * De onde vem o calendário. O GitHub não deixa o navegador ler a página pública (não manda CORS), então lá usamos a
   * github-contributions-api, aberta e sem cadastro. Fora do navegador, lemos direto do GitHub.
   */
  calendario?: 'github' | 'api-aberta';
  /** Opcional: só para aumentar o limite (o GITHUB_TOKEN da Action). Nunca precisa de acesso a repositório privado. */
  token?: string;
  /** Endereços do GitHub. Só mudam no GitHub Enterprise e nos testes. */
  api?: string;
  site?: string;
}

/** Aceita "torvalds", "@torvalds" e "https://github.com/torvalds/linux". */
export function lerLogin(entrada: string): string {
  const login = entrada.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/^@/, '').split(/[/?#]/)[0];
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(login)) throw new ErroColeta('invalido', 'Usuário do GitHub tem só letras, números e hífen, até 39 caracteres.');
  return login;
}

async function pegar(url: string, o: OpcoesColeta, cabecalhos: Record<string, string> = {}): Promise<Response> {
  let r: Response;
  try {
    r = await (o.fetch ?? fetch)(url, { headers: cabecalhos });
  } catch {
    throw new ErroColeta('rede', 'Não deu para falar com o GitHub. Confira a conexão.');
  }
  if (r.status === 404) throw new ErroColeta('inexistente', 'Esse usuário não existe no GitHub.');
  if (r.status === 429 || (r.status === 403 && (r.headers.get('x-ratelimit-remaining') === '0' || r.headers.has('retry-after')))) {
    const reset = Number(r.headers.get('x-ratelimit-reset')), espera = Number(r.headers.get('retry-after'));
    const volta = reset ? new Date(reset * 1000) : new Date(Date.now() + (espera || 60) * 1000);
    throw new ErroColeta('limite', 'O limite de consultas do GitHub acabou por enquanto.', volta);
  }
  if (!r.ok) throw new ErroColeta('rede', `O GitHub respondeu com erro ${r.status}.`);
  return r;
}

async function json(url: string, o: OpcoesColeta): Promise<any> {
  const r = await pegar(url, o, { accept: 'application/vnd.github+json', ...(o.token ? { authorization: `Bearer ${o.token}` } : {}) });
  try { return await r.json(); } catch { throw new ErroColeta('formato', 'O GitHub respondeu num formato que eu não conheço.'); }
}

/** Lê o calendário da página pública do perfil. */
export function lerCalendario(html: string): Perfil['dias'] {
  const datas = new Map<string, string>();
  for (const [td] of html.matchAll(/<td[^>]*data-date[^>]*>/g)) {
    const id = /\bid="([^"]+)"/.exec(td)?.[1], data = /data-date="(\d{4}-\d\d-\d\d)"/.exec(td)?.[1];
    if (id && data) datas.set(id, data);
  }
  const dias: Perfil['dias'] = [];
  for (const [, alvo, texto] of html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([^<]*)/g)) {
    const data = datas.get(alvo);
    if (data) dias.push([data, Number(/^\s*([\d,]+) contribution/.exec(texto)?.[1].replace(/,/g, '') ?? 0)]);
  }
  if (dias.length < 300) throw new ErroColeta('formato', 'O calendário do GitHub mudou de formato.');
  return dias.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

async function calendario(login: string, o: OpcoesColeta): Promise<Perfil['dias']> {
  if (o.calendario === 'api-aberta') {
    const r = await (await pegar(`https://github-contributions-api.jogruber.de/v4/${login}?y=last`, o)).json() as any;
    if (!Array.isArray(r?.contributions)) throw new ErroColeta('formato', 'O calendário veio num formato que eu não conheço.');
    return r.contributions.map((c: any): [string, number] => [String(c.date), Number(c.count) || 0]);
  }
  return lerCalendario(await (await pegar(`${o.site || 'https://github.com'}/users/${login}/contributions`, o, { 'accept-language': 'en' })).text());
}

const paraRepo = (r: any): Repo => ({
  nome: String(r.name), linguagem: r.language ?? null, estrelas: Number(r.stargazers_count) || 0,
  criadoEm: String(r.created_at).slice(0, 10), atualizadoEm: String(r.pushed_at ?? r.updated_at).slice(0, 10), copia: !!r.fork,
});

export interface Coletado { perfil: Perfil; fotoUrl: string }

/** Três consultas públicas: perfil, projetos e calendário. A foto vem à parte, porque abrir imagem depende do ambiente. */
export async function coletar(entrada: string, o: OpcoesColeta = {}): Promise<Coletado> {
  const login = lerLogin(entrada);
  const API = o.api || 'https://api.github.com';
  const u = await json(`${API}/users/${login}`, o);
  if (u.type !== 'User') throw new ErroColeta('organizacao', 'Isso é uma organização. O calendário de contribuições só existe em perfil de pessoa.');
  // Acima de 100 projetos, uma página só não basta: pede os 100 com mais estrelas pela busca
  const listar = u.public_repos > 100
    ? json(`${API}/search/repositories?q=user:${u.login}&sort=stars&per_page=100`, o).then((r) => r.items)
    : json(`${API}/users/${u.login}/repos?per_page=100&sort=pushed`, o);
  const [repos, dias] = await Promise.all([listar, calendario(u.login, o)]);
  const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  return {
    fotoUrl: String(u.avatar_url),
    perfil: {
      login: u.login, nome: texto(u.name) ?? u.login, local: texto(u.location), empresa: texto(u.company), criadoEm: String(u.created_at).slice(0, 10),
      seguidores: Number(u.followers) || 0, repositorios: Number(u.public_repos) || 0, dias, repos: (repos as any[]).map(paraRepo),
    },
  };
}

/** Reduz uma imagem RGBA quadrada para lado x lado pontos, pela média de cada bloco, sobre fundo branco. */
export function pontilhar(rgba: Uint8ClampedArray | Uint8Array, larg: number, lado: number): string {
  let out = '';
  for (let y = 0; y < lado; y++) for (let x = 0; x < lado; x++) {
    const x0 = Math.floor((x * larg) / lado), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * larg) / lado));
    const y0 = Math.floor((y * larg) / lado), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * larg) / lado));
    const s = [0, 0, 0];
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
      const k = (j * larg + i) * 4, a = rgba[k + 3] / 255;
      for (let c = 0; c < 3; c++) s[c] += rgba[k + c] * a + 255 * (1 - a);
    }
    const n = (x1 - x0) * (y1 - y0);
    out += s.map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('');
  }
  return out;
}
