import { describe, expect, it } from 'vitest';
import { CARDS, CORES, curto, escapar, FOTOS, gerar, numero, rastrear, type IdCard, type IdFoto, type IdTema, type Idioma, type Perfil } from '../src/index.ts';
import { metro } from '../src/cards/metro.ts';
import { contraste } from '../src/cor.ts';
import { contornos } from '../src/foto.ts';
import { Pincel } from '../src/pincel.ts';
import { sortear } from '../src/sorteio.ts';
import { TEMAS } from '../src/temas.ts';
import { pessoa } from './ajuda.ts';

const IDS = Object.keys(CARDS) as IdCard[];
const todas = (p: Perfil) => IDS.flatMap((id) => CARDS[id].movimentos.flatMap((movimento) => (['noite', 'dia'] as IdTema[]).flatMap((tema) => [false, true].flatMap((celular) =>
  (['pt', 'en'] as Idioma[]).map((idioma) => ({ nome: `${id} ${movimento} ${tema} ${celular ? 'cel' : 'pc'} ${idioma}`, svg: gerar(id, p, { tema, movimento, celular, idioma }) }))))));

/** Confere se as marcações abrem e fecham na ordem, se não há "&" solto nem id repetido ou usado sem existir. */
function conferirXml(svg: string): void {
  const pilha: string[] = [];
  const resto = svg.replace(/<(\/?)([a-zA-Z]+)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g, (_t, fecha, nome, _a, sozinho) => {
    if (fecha) expect(pilha.pop()).toBe(nome); else if (!sozinho) pilha.push(nome);
    return '';
  });
  expect(pilha).toEqual([]);
  expect(resto).not.toMatch(/</);
  expect(svg).not.toMatch(/&(?!(amp|lt|gt|quot|#39);)/);
  expect(svg).not.toMatch(/NaN|undefined|Infinity/);
  const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  expect(new Set(ids).size).toBe(ids.length);
  for (const [, alvo] of svg.matchAll(/(?:href="#|url\(#)([\w]+)/g)) expect(ids).toContain(alvo);
}

describe('todos os cards', () => {
  const CASOS: Record<string, Perfil> = {
    comum: pessoa(),
    'sem contribuição nem projeto': pessoa({ dias: pessoa().dias.map(([d]) => [d, 0]), repos: [], repositorios: 0, seguidores: 0, local: undefined, empresa: undefined }, 0),
    'uma contribuição e um projeto': pessoa({ dias: pessoa().dias.map(([d], i) => [d, i === 200 ? 1 : 0]) }, 1),
    'conta criada hoje': pessoa({ criadoEm: '2026-12-17', repos: [{ nome: 'ola', linguagem: 'C', estrelas: 0, criadoEm: '2026-12-17', atualizadoEm: '2026-12-17', copia: false }] }),
    'nome longo': pessoa({ nome: 'Maximiliano Bartolomeu de Vasconcelos e Albuquerque Cavalcanti Neto '.repeat(3) }),
    'letras de fora da tabela': pessoa({ nome: '山田 太郎 🚀 Иван', local: '東京' }),
    'cem projetos': pessoa({ repositorios: 800 }, 100),
    'dia de 9 mil': pessoa({ dias: pessoa().dias.map(([d, n], i) => [d, i === 10 ? 9000 : n]) }),
  };
  for (const [caso, p] of Object.entries(CASOS)) it(`${caso}: SVG bem formado em todo tema, tamanho e idioma`, () => {
    for (const { svg } of todas(p)) { conferirXml(svg); expect(svg.length).toBeLessThan(260_000); }
  });

  it('dá sempre os mesmos bytes para a mesma entrada', () => {
    const a = todas(pessoa()).map((x) => x.svg), b = todas(JSON.parse(JSON.stringify(pessoa()))).map((x) => x.svg);
    expect(a).toEqual(b);
  });

  it('não usa relógio, sorteio solto nem rede', () => {
    const guardar = [Math.random, Date.now, globalThis.fetch] as const;
    const proibido = () => { throw new Error('proibido'); };
    Math.random = Date.now = proibido as never; globalThis.fetch = proibido as never;
    try { todas(pessoa()); } finally { [Math.random, Date.now, globalThis.fetch] = guardar; }
  });

  it('não busca nada de fora nem roda script', () => {
    for (const { svg } of todas(pessoa())) expect(svg.replace('http://www.w3.org/2000/svg', '')).not.toMatch(/https?:|<script|<foreignObject|<image|\son\w+=/i);
  });

  it('escapa tudo que vem do usuário', () => {
    const mau = '"><script>alert(1)</script><g onload=\'x\'>&\u0000‮';
    const p = pessoa({ nome: mau, login: mau, local: mau, empresa: mau, repos: pessoa().repos.map((r) => ({ ...r, nome: mau, linguagem: mau })) });
    for (const { svg } of todas(p)) { conferirXml(svg); expect(svg).not.toMatch(/<script|<g onload|‮|\u0000/); }
  });

  it('foto com formato errado cai no desenho do login', () => {
    expect(gerar('album', pessoa({ foto: '"/><script>' }))).toBe(gerar('album', pessoa()));
  });

  it('sem animação não sobra movimento', () => {
    for (const id of IDS) for (const movimento of CARDS[id].movimentos) expect(gerar(id, pessoa(), { movimento, animado: false })).not.toMatch(/animat|@keyframes|<set/);
  });

  it('cada movimento e cada cor dão um desenho diferente, e nome desconhecido cai no padrão', () => {
    for (const id of IDS) {
      const { movimentos } = CARDS[id];
      expect(new Set(movimentos.map((movimento) => gerar(id, pessoa(), { movimento }))).size).toBe(movimentos.length);
      expect(new Set(CORES.flatMap((cor) => (['noite', 'dia'] as IdTema[]).map((tema) => gerar(id, pessoa(), { cor, tema })))).size).toBe(CORES.length * 2);
      expect(gerar(id, pessoa(), { movimento: '"><script>', cor: 'nada' as never })).toBe(gerar(id, pessoa()));
    }
  });

  it('texto legível em toda combinação de cor', () => {
    for (const cor of CORES) for (const t of Object.values(TEMAS[cor])) {
      for (const c of [t.texto, t.texto2, t.destaque]) expect(contraste(c, t.fundo)).toBeGreaterThan(4.5);
      for (const c of [t.suave, ...t.linhas]) expect(contraste(c, t.fundo), `${cor} ${t.id} ${c}`).toBeGreaterThan(3);
    }
  });
});

describe('metrô', () => {
  const ctx = (celular: boolean) => ({ tema: TEMAS.porto.noite, movimento: 'trens', foto: 'reticula' as const, celular, idioma: 'pt' as const, pincel: new Pincel(), sorteio: sortear('x') });
  for (const celular of [false, true]) for (const n of [1, 2, 7, 24, 60, 100]) it(`${n} projetos, ${celular ? 'celular' : 'computador'}: estações em ordem, dentro da tela e sem linha cruzada`, () => {
    const c = ctx(celular), d = metro.dados(pessoa({}, n), c), p = metro.posicoes(d, c);
    for (const t of p.trilhos) {
      const xs = t.paradas.map((q: any) => q.x);
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      for (let k = 1; k < xs.length; k++) expect(xs[k] - xs[k - 1]).toBeGreaterThan(30);
      expect(xs[0]).toBeGreaterThanOrEqual(t.sai + Math.abs(t.y - t.yHub));
      expect(xs.at(-1)).toBeLessThanOrEqual(p.fim);
    }
    // Altura de cada trilho em vários pontos: quem está em cima continua em cima
    const alturaEm = (t: any, x: number) => t.yHub + Math.sign(t.y - t.yHub) * Math.max(0, Math.min(Math.abs(t.y - t.yHub), x - t.sai));
    const ordem = [...p.trilhos].sort((a: any, b: any) => a.yHub - b.yHub);
    for (let x = p.hub[0]; x < p.fim; x += 4) for (let k = 1; k < ordem.length; k++) expect(alturaEm(ordem[k], x)).toBeGreaterThan(alturaEm(ordem[k - 1], x));
  });
});

describe('por dentro', () => {
  it('mostra o mesmo SVG que o gerar entrega e o caminho de um dado', () => {
    for (const id of IDS) {
      const r = rastrear(id, pessoa(), {}, 2);
      expect(r.animado).toBe(gerar(id, pessoa()));
      expect(r.parado).toBe(gerar(id, pessoa(), { animado: false }));
      const s = r.seguir(r.destaque);
      expect(r.parado).toContain(s.forma);
      expect(r.animado).toContain(s.animacao);
      expect(s.forma.length).toBeGreaterThan(0);
      expect(JSON.parse(s.posicao)).toBeTruthy();
    }
  });
});

describe('foto do álbum', () => {
  const TECNICAS = Object.keys(FOTOS) as IdFoto[];
  // Um disco escuro no claro, com 64 x 64 pontos
  const foto = Array.from({ length: 4096 }, (_, i) => (Math.hypot((i % 64) - 32, Math.floor(i / 64) - 30) < 18 ? '7a2b1c' : 'cfe3ee')).join('');
  const CASOS: Record<string, string | undefined> = { disco: foto, 'sem foto': undefined, 'toda preta': '000000'.repeat(4096), 'toda branca': 'ffffff'.repeat(4096) };
  for (const tecnica of TECNICAS) for (const [caso, f] of Object.entries(CASOS)) it(`${tecnica}, ${caso}: SVG bem formado e leve`, () => {
    for (const tema of ['noite', 'dia'] as IdTema[]) for (const celular of [false, true]) {
      const svg = gerar('album', pessoa({ foto: f }), { foto: tecnica, tema, celular });
      conferirXml(svg);
      expect(svg.length).toBeLessThan(130_000);
    }
  });
  it('cada técnica dá um desenho diferente, e o ponto seguido existe em todas', () => {
    const p = pessoa({ foto });
    expect(new Set(TECNICAS.map((t) => gerar('album', p, { foto: t }))).size).toBe(TECNICAS.length);
    expect(gerar('album', p, { foto: 'toString' as never })).toBe(gerar('album', p));
    for (const t of TECNICAS) {
      const r = rastrear('album', p, { foto: t }, 1);
      for (const i of [0, r.destaque, 1023]) { const s = r.seguir(i); expect(s.forma.length).toBeGreaterThan(0); expect(r.animado).toContain(s.animacao); }
    }
  });
  it('contorno de um disco é um laço só, fechado e redondo', () => {
    const v = (x: number, y: number) => Math.max(0, 1 - Math.hypot(x - 20, y - 20) / 20);
    const lacos = contornos(v, 40, 0.5);
    expect(lacos).toHaveLength(1);
    for (const [x, y] of lacos[0]) expect(Math.abs(Math.hypot(x - 20, y - 20) - 10)).toBeLessThan(0.1);
  });
});

describe('texto', () => {
  it('números', () => {
    expect(numero(1234567, 'pt')).toBe('1.234.567');
    expect(curto(257082, 'pt')).toBe('257 mil');
    expect(curto(1390000, 'en')).toBe('1.3M');
    expect(curto(9500, 'pt')).toBe('9.500');
  });
  it('escape', () => { expect(escapar('a<b>&"c"\'\u0007')).toBe('a&lt;b&gt;&amp;&quot;c&quot;&#39;'); });
});
