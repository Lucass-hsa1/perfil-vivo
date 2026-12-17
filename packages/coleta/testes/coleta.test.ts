import { describe, expect, it } from 'vitest';
import { coletar, ErroColeta, lerCalendario, lerLogin, pontilhar } from '../src/index.ts';

const resposta = (corpo: unknown, status = 200, headers: Record<string, string> = {}) => new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status, headers });
const usuario = { login: 'ana', name: ' ', type: 'User', avatar_url: 'https://x/a', public_repos: 1, followers: 2, created_at: '2020-01-02T00:00:00Z' };
const dias = { contributions: [{ date: '2026-01-01', count: 3 }] };
const rede = (rotas: Record<string, () => Response>) => (async (url: any) => {
  const r = Object.entries(rotas).find(([k]) => String(url).includes(k));
  if (!r) throw new TypeError('sem rota ' + url);
  return r[1]();
}) as typeof fetch;
const motivo = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof ErroColeta ? e.motivo : String(e)));

describe('login', () => {
  it('aceita nome, arroba e endereço', () => { for (const t of ['ana', ' @ana ', 'https://github.com/ana/projeto?x=1', 'github.com/ana']) expect(lerLogin(t)).toBe('ana'); });
  it('recusa o resto', () => { for (const t of ['', 'ana maria', 'joão', '-ana', 'a'.repeat(40), '../x', '<b>']) expect(() => lerLogin(t)).toThrow(ErroColeta); });
});

describe('coleta', () => {
  const op = { calendario: 'api-aberta' as const };
  it('monta o perfil e usa o login quando não há nome', async () => {
    const { perfil } = await coletar('ana', { ...op, fetch: rede({ '/repos': () => resposta([{ name: 'p', language: null, stargazers_count: 1, created_at: '2021-01-01T0', pushed_at: '2022-01-01T0', fork: false }]), '/users/ana': () => resposta(usuario), jogruber: () => resposta(dias) }) });
    expect(perfil).toMatchObject({ login: 'ana', nome: 'ana', criadoEm: '2020-01-02', dias: [['2026-01-01', 3]], repos: [{ nome: 'p', criadoEm: '2021-01-01' }] });
  });
  it('explica cada falha', async () => {
    expect(await motivo(coletar('ana', { ...op, fetch: rede({ users: () => resposta({}, 404) }) }))).toBe('inexistente');
    expect(await motivo(coletar('ana', { ...op, fetch: rede({ users: () => resposta({ ...usuario, type: 'Organization' }) }) }))).toBe('organizacao');
    expect(await motivo(coletar('ana', { ...op, fetch: rede({}) }))).toBe('rede');
    expect(await motivo(coletar('ana', { ...op, fetch: rede({ users: () => resposta('<html>') }) }))).toBe('formato');
  });
  it('no limite, diz quando volta', async () => {
    const e = await coletar('ana', { ...op, fetch: rede({ users: () => resposta({}, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' }) }) }).catch((x) => x);
    expect(e.motivo).toBe('limite');
    expect(e.voltaEm.getTime()).toBe(1800000000000);
  });
  it('lê o calendário da página do GitHub e recusa página mudada', () => {
    const html = Array.from({ length: 365 }, (_, i) => `<td x data-date="${new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)}" id="d${i}" class="y"></td><tool-tip id="t" for="d${i}" x>${i ? `1,2${String(i).padStart(2, '0')} contributions` : 'No contributions'} on x.</tool-tip>`).reverse().join('');
    const c = lerCalendario(html);
    expect(c.slice(0, 2)).toEqual([['2026-01-01', 0], ['2026-01-02', 1201]]);
    expect(() => lerCalendario('<p>outra página</p>')).toThrow(ErroColeta);
  });
});

it('a foto vira a média de cada bloco, com transparência em branco', () => {
  const px = new Uint8Array(4 * 4 * 4).fill(0);
  for (let i = 0; i < 16; i++) px[i * 4 + 3] = i % 4 < 2 ? 255 : 0;
  expect(pontilhar(px, 4, 2)).toBe('000000ffffff000000ffffff');
});
