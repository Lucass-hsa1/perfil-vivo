import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pessoa } from '../../motor/testes/ajuda.ts';
import { FIM, INICIO, LADO_FOTO, workflow, type Receita } from '../../motor/src/index.ts';
import { lerEntradas } from '../src/entradas.ts';
import { pontosDaImagem } from '../src/foto.ts';

const PRONTA = resolve(import.meta.dirname, '../pronta/index.mjs');
const receita: Receita = { cards: [{ id: 'mar' }, { id: 'cidade', movimento: 'neve' }], cor: 'uva', foto: 'cartaz', idioma: 'en', temas: ['dia', 'noite'], pasta: 'img/cards' };

/** Imagem 128 x 128: metade de cima vermelha, metade de baixo azul. */
const rgba = Buffer.alloc(128 * 128 * 4);
for (let i = 0; i < 128 * 128; i++) rgba.set(i < 8192 ? [200, 0, 0, 255] : [0, 0, 200, 255], i * 4);
const png = PNG.sync.write(Object.assign(new PNG({ width: 128, height: 128 }), { data: rgba }));

describe('foto', () => {
  it('lê PNG', () => {
    const p = pontosDaImagem(png);
    expect(p).toHaveLength(LADO_FOTO ** 2 * 6);
    expect([p.slice(0, 6), p.slice(-6)]).toEqual(['c80000', '0000c8']);
  });
  it('lê JPEG, com a perda normal do formato', () => {
    const p = pontosDaImagem(jpeg.encode({ width: 128, height: 128, data: rgba }, 95).data);
    expect(Math.abs(parseInt(p.slice(0, 2), 16) - 200)).toBeLessThan(4);
  });
  it('corta no quadrado do meio', () => {
    const larga = new PNG({ width: 200, height: 100 });
    for (let i = 0; i < 20000; i++) larga.data.set(i % 200 >= 50 && i % 200 < 150 ? [0, 255, 0, 255] : [0, 0, 0, 255], i * 4);
    expect(pontosDaImagem(PNG.sync.write(larga))).toBe('00ff00'.repeat(LADO_FOTO ** 2));
  });
  it('recusa o que não é imagem', () => { expect(() => pontosDaImagem(Buffer.from('<html>'))).toThrow('não é PNG nem JPEG'); });
});

describe('entradas', () => {
  const ler = (o: Record<string, string>) => lerEntradas({ GITHUB_REPOSITORY_OWNER: 'ana', ...Object.fromEntries(Object.entries(o).map(([k, v]) => ['INPUT_' + k.toUpperCase(), v])) });
  it('sem nada escrito, desenha os seis cards de quem é o repositório', () => {
    const e = ler({});
    expect(e).toMatchObject({ usuario: 'ana', readme: 'README.md', receita: { cor: 'porto', foto: 'vitral', pasta: 'assets', temas: ['dia', 'noite'] } });
    expect(e.receita.cards).toHaveLength(6);
  });
  it('o arquivo que a página entrega volta a ser a mesma receita', () => {
    const campos = Object.fromEntries([...workflow(receita, 'x/y@v1').matchAll(/^ {10}(\w+): '?([^'\n]+)'?$/gm)].map((m) => [m[1], m[2]]).filter(([k]) => k !== 'run'));
    expect(ler(campos).receita).toEqual({ ...receita, cards: [{ id: 'mar', movimento: undefined }, { id: 'cidade', movimento: 'neve' }] });
  });
  it('nome errado diz o que vale', () => {
    expect(() => ler({ cards: 'lua' })).toThrow('Use: mar, cidade');
    expect(() => ler({ cards: 'mar:neve' })).toThrow('Use: navegar, tempestade, mergulho');
    expect(() => ler({ cards: 'mar, mar' })).toThrow('duas vezes');
    expect(() => ler({ cor: 'azul' })).toThrow('Use: porto');
  });
  it('pasta e readme não saem do repositório', () => {
    for (const pasta of ['../fora', '/etc', 'a/../../b', '.git', '.git/hooks', 'a b', 'x"y', '.']) expect(() => ler({ pasta }), pasta).toThrow('caminho simples');
    expect(() => ler({ readme: '../README.md' })).toThrow('caminho simples');
    expect(ler({ pasta: './img/', readme: 'nenhum' })).toMatchObject({ readme: null, receita: { pasta: 'img' } });
  });
});

// Daqui para baixo roda o arquivo pronto, o mesmo que o GitHub executa, contra um GitHub de mentira.
describe('a Action pronta', () => {
  let volta = 0, servidor: Server, base = '', pasta = '', pedidos: { url: string; token?: string }[] = [], falhas: Record<string, number[]> = {};
  const p = pessoa();
  const calendario = p.dias.map(([d, n], i) => `<td data-date="${d}" id="c${i}"></td><tool-tip for="c${i}">${n || 'No'} contributions on x.</tool-tip>`).join('');
  beforeAll(async () => {
    servidor = createServer((q, r) => {
      const url = q.url!;
      pedidos.push({ url, token: q.headers.authorization });
      const rota = Object.keys(falhas).find((k) => url.startsWith(k)), status = rota && falhas[rota].shift();
      if (status) { r.writeHead(status, status === 403 ? { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(volta) } : {}); r.end('{}'); return; }
      if (url.startsWith('/api/users/ana/repos')) r.end(JSON.stringify(p.repos.map((x) => ({ name: x.nome, language: x.linguagem, stargazers_count: x.estrelas, created_at: x.criadoEm, pushed_at: x.atualizadoEm, fork: x.copia }))));
      else if (url === '/api/users/ana') r.end(JSON.stringify({ login: 'ana', name: 'Ana <b>&"', type: 'User', avatar_url: `${base}/foto?v=4`, public_repos: 24, followers: 3, created_at: '2016-03-04T00:00:00Z' }));
      else if (url === '/users/ana/contributions') r.end(calendario);
      else if (url.startsWith('/foto')) r.end(png);
      else { r.writeHead(404); r.end('{}'); }
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${(servidor.address() as any).port}`;
  });
  afterAll(() => { servidor.close(); });
  beforeEach(() => { pasta = mkdtempSync(join(tmpdir(), 'pv-')); pedidos = []; falhas = {}; volta = 4e9; return () => rmSync(pasta, { recursive: true }); });

  const rodar = (campos: Record<string, string> = {}) => new Promise<{ codigo: number; saida: string }>((ok) => {
    const env = { PATH: process.env.PATH, GITHUB_WORKSPACE: pasta, GITHUB_REPOSITORY_OWNER: 'ana', GITHUB_API_URL: `${base}/api`, GITHUB_SERVER_URL: base, PERFIL_VIVO_PAUSA: '1', INPUT_TOKEN: 'segredo',
      ...Object.fromEntries(Object.entries(campos).map(([k, v]) => ['INPUT_' + k.toUpperCase(), v])) };
    execFile(process.execPath, [PRONTA], { env }, (e, out, err) => ok({ codigo: e ? Number(e.code) : 0, saida: out + err }));
  });
  const README = `# Oi\n\n${INICIO}\nvelho\n${FIM}\n\nFim do texto $& $1\n`;

  it('grava os 24 arquivos, atualiza só o trecho marcado e não muda nada na segunda vez', async () => {
    writeFileSync(join(pasta, 'README.md'), README);
    const r = await rodar();
    expect(r).toMatchObject({ codigo: 0 });
    expect(readdirSync(join(pasta, 'assets'))).toHaveLength(24);
    const texto = readFileSync(join(pasta, 'README.md'), 'utf8');
    expect(texto.startsWith(`# Oi\n\n${INICIO}`) && texto.endsWith(`${FIM}\n\nFim do texto $& $1\n`)).toBe(true);
    expect(texto).not.toMatch(/velho|<b>/);
    for (const [, arq] of texto.matchAll(/(?:src|srcset)="([^"]+)"/g)) expect(existsSync(join(pasta, arq)), arq).toBe(true);
    expect((await rodar()).saida).toContain(' 0 com mudança');
  });
  it('o token só vai para a API, nunca para a página nem para a foto', async () => {
    await rodar();
    expect(pedidos.length).toBe(4);
    for (const q of pedidos) expect(q.token).toBe(q.url.startsWith('/api/') ? 'Bearer segredo' : undefined);
  });
  it('sem card de foto, nem baixa a foto; sem as marcas, avisa e deixa o README quieto', async () => {
    writeFileSync(join(pasta, 'README.md'), '# Oi\n');
    const r = await rodar({ cards: 'mar', luz: 'dia', pasta: 'img/x' });
    expect(readdirSync(join(pasta, 'img/x')).sort()).toEqual(['mar-dia-cel.svg', 'mar-dia.svg']);
    expect(readFileSync(join(pasta, 'README.md'), 'utf8')).toBe('# Oi\n');
    expect(r.saida).toContain('::notice');
    expect(pedidos.some((q) => q.url.startsWith('/foto'))).toBe(false);
  });
  it('tropeço da rede: tenta de novo e termina', async () => {
    falhas = { '/api/users/ana': [502, 502], '/foto': [500] };
    expect((await rodar()).codigo).toBe(0);
  });
  it('limite que volta logo: espera e termina', async () => {
    volta = Math.floor(Date.now() / 1000) + 1;
    falhas = { '/api/users/ana/repos': [403] };
    expect((await rodar({ cards: 'metro' })).codigo).toBe(0);
  });
  it.each([
    ['limite', { '/api/users/ana': [403] }, {}, 'limite de consultas'], ['usuário que não existe', {}, { usuario: 'ninguem' }, 'não existe'],
    ['foto fora do ar', { '/foto': [500, 500, 500] }, {}, 'foto do perfil'], ['calendário fora do ar', { '/users/ana/contributions': [503, 503, 503] }, {}, 'erro 503'],
  ])('%s: falha com explicação e não toca em nada', async (_n, f, campos, texto) => {
    falhas = structuredClone(f) as Record<string, number[]>;
    const r = await rodar(campos as Record<string, string>);
    expect(r.codigo).toBe(1);
    expect(r.saida).toMatch(/^::error /);
    expect(r.saida).toContain(texto);
    expect(r.saida).not.toContain('segredo');
    expect(readdirSync(pasta)).toEqual([]);
  });
  it('não escreve por cima de link simbólico', async () => {
    const fora = mkdtempSync(join(tmpdir(), 'pv-fora-'));
    symlinkSync(fora, join(pasta, 'assets'));
    expect((await rodar()).codigo).toBe(1);
    expect(readdirSync(fora)).toEqual([]);
    rmSync(join(pasta, 'assets')); mkdirSync(join(pasta, 'assets'));
    symlinkSync(join(fora, 'x'), join(pasta, 'assets/mar-dia.svg'));
    expect((await rodar()).codigo).toBe(1);
    expect(readdirSync(fora)).toEqual([]);
    rmSync(fora, { recursive: true });
  });
});
