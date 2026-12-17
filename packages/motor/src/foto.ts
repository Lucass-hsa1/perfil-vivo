import { distancia, escrever, ler, misturar, reduzirCores, type RGB } from './cor.ts';
import { sortear } from './sorteio.ts';
import { n1 } from './texto.ts';
import { LADO_FOTO, type IdFoto, type Perfil } from './tipos.ts';

// A mesma foto em cinco técnicas. Cada uma recebe os pontos e devolve peças já no lugar, na ordem em que são pintadas.

/** Lado da grade que a pessoa vê no "Por dentro"; a foto tem o dobro, para os contornos saírem limpos. */
export const GRADE = 32;
const M = LADO_FOTO;

export interface Foto {
  /** Cor e quantidade de tinta (0 a 1) em GRADE x GRADE. */
  cores: string[]; tinta: number[];
  /** O mesmo em LADO_FOTO x LADO_FOTO. */
  coresFinas: RGB[]; tintaFina: number[];
}
export interface Tintas { papel: string; escura: string; destaque: string; apoio: string }
interface PecaFoto { svg: string; ordem: number }
interface Revelada { fundo: string; pecas: PecaFoto[]; /** Em qual peça caiu o ponto (x, y) da grade. */ pecaDe(x: number, y: number): number }

/** Sem foto, uma estampa simétrica a partir do login. */
function estampa(login: string): RGB[] {
  const s = sortear('foto:' + login), c = M / 8, bloco = Array.from({ length: 8 }, () => Array.from({ length: 4 }, () => s() < 0.5));
  const cor: RGB = [60 + s() * 120, 60 + s() * 120, 60 + s() * 120];
  return Array.from({ length: M * M }, (_, i): RGB => {
    const bx = Math.floor((i % M) / c), by = Math.floor(i / M / c);
    return bloco[by][bx < 4 ? bx : 7 - bx] ? cor : [226, 222, 212];
  });
}

/** Quanto de tinta cada ponto leva. Metade vem da claridade e metade da posição na fila do mais claro ao mais escuro: foto escura não vira borrão. */
function pesar(pontos: RGB[]): number[] {
  const luz = pontos.map(([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b), ordem = [...luz].sort((a, b) => a - b);
  const min = ordem[Math.floor(ordem.length * 0.03)], max = ordem[Math.floor(ordem.length * 0.97)];
  const primeiro = new Map<number, number>(), ultimo = new Map<number, number>();
  ordem.forEach((l, k) => { if (!primeiro.has(l)) primeiro.set(l, k); ultimo.set(l, k); });
  return luz.map((l) => {
    const direto = Math.max(0, Math.min(1, (l - min) / Math.max(1, max - min))), fila = (primeiro.get(l)! + ultimo.get(l)!) / 2 / ordem.length;
    return 1 - (direto + fila) / 2;
  });
}

export function lerFoto(perfil: Perfil): Foto {
  const boa = perfil.foto && new RegExp(`^[0-9a-fA-F]{${M * M * 6}}$`).test(perfil.foto);
  const finas = boa ? Array.from({ length: M * M }, (_, i) => ler('#' + perfil.foto!.slice(i * 6, i * 6 + 6))) : estampa(perfil.login);
  const r = M / GRADE, grossas = Array.from({ length: GRADE * GRADE }, (_, i): RGB => {
    const x = (i % GRADE) * r, y = Math.floor(i / GRADE) * r, s: RGB = [0, 0, 0];
    for (let b = 0; b < r; b++) for (let a = 0; a < r; a++) for (let c = 0; c < 3; c++) s[c] += finas[(y + b) * M + x + a][c] / (r * r);
    return s;
  });
  return { cores: grossas.map(escrever), tinta: pesar(grossas), coresFinas: finas, tintaFina: pesar(finas) };
}

/** Valor entre os pontos, por média dos quatro vizinhos. */
function entre(v: number[], x: number, y: number): number {
  const cx = Math.max(0, Math.min(M - 1, x - 0.5)), cy = Math.max(0, Math.min(M - 1, y - 0.5));
  const a = Math.floor(cx), b = Math.floor(cy), a1 = Math.min(M - 1, a + 1), b1 = Math.min(M - 1, b + 1), u = cx - a, w = cy - b;
  return (v[b * M + a] * (1 - u) + v[b * M + a1] * u) * (1 - w) + (v[b1 * M + a] * (1 - u) + v[b1 * M + a1] * u) * w;
}

/** Bolinhas de jornal: quanto mais escuro, maior. */
function reticula(f: Foto, x0: number, y0: number, lado: number, t: Tintas): Revelada {
  const p = lado / GRADE, NIVEIS = 9, pecas: PecaFoto[] = [];
  for (let y = 0; y < GRADE; y++) {
    const tam = new Map<number, string>(), desvio = y % 2 ? 0.25 : -0.25;
    for (let x = 0; x < GRADE; x++) {
      const v = Math.round(f.tinta[y * GRADE + x] * NIVEIS);
      if (v) tam.set(v, (tam.get(v) ?? '') + `M${n1(x0 + (x + 0.5 + desvio) * p)} ${n1(y0 + (y + 0.5) * p)}h0`);
    }
    pecas.push({ ordem: y / GRADE, svg: `<g fill="none" stroke="${t.escura}" stroke-linecap="round">${[...tam].sort((a, b) => a[0] - b[0]).map(([v, d]) => `<path stroke-width="${n1(Math.sqrt(v / NIVEIS) * p * 1.02)}" d="${d}"/>`).join('')}</g>` });
  }
  return { fundo: t.destaque, pecas, pecaDe: (_, y) => y };
}

/** Gravura de cédula: linhas onduladas que engrossam no escuro. */
function gravura(f: Foto, x0: number, y0: number, lado: number, t: Tintas): Revelada {
  const linhas = GRADE * 2, p = lado / linhas, passos = 44, pecas: PecaFoto[] = [];
  const onda = (x: number) => Math.sin(x * Math.PI * 5) * p * 1.5;
  const uma = (k: number) => {
    const cima: [number, number][] = [], baixo: [number, number][] = [];
    for (let i = 0; i <= passos; i++) {
      const u = i / passos, y = (k + 0.5) * p + onda(u), g = (0.1 + 0.86 * entre(f.tintaFina, u * M, (y / lado) * M)) * p * 0.5;
      cima.push([x0 + u * lado, y0 + y - g]); baixo.push([x0 + u * lado, y0 + y + g]);
    }
    return `M${[...cima, ...baixo.reverse()].map(([a, b]) => `${n1(a)} ${n1(b)}`).join('L')}z`;
  };
  // Uma linha a mais em cima e embaixo, porque a onda abre vão nas bordas
  for (let y = 0; y < GRADE; y++) {
    const ks = [y * 2, y * 2 + 1, ...(y ? [] : [-2, -1]), ...(y === GRADE - 1 ? [linhas, linhas + 1] : [])];
    pecas.push({ ordem: y / GRADE, svg: `<g fill="${t.escura}"><path d="${ks.map(uma).join('')}"/></g>` });
  }
  return { fundo: misturar(t.papel, t.destaque, 0.22), pecas, pecaDe: (_, y) => y };
}

/** Contorno das áreas com valor acima de `corte` (marching squares), em laços fechados. */
export function contornos(v: (x: number, y: number) => number, n: number, corte: number): [number, number][][] {
  const prox = new Map<string, string>(), onde = new Map<string, [number, number]>();
  const borda = (x: number, y: number, lado: number): string => {       // 0 cima, 1 direita, 2 baixo, 3 esquerda
    const [ax, ay, bx, by] = lado === 0 ? [x, y, x + 1, y] : lado === 1 ? [x + 1, y, x + 1, y + 1] : lado === 2 ? [x, y + 1, x + 1, y + 1] : [x, y, x, y + 1];
    const id = `${ax},${ay},${bx}`;
    if (!onde.has(id)) {
      const a = v(ax, ay), b = v(bx, by), u = (corte - a) / (b - a);
      onde.set(id, [ax + (bx - ax) * u, ay + (by - ay) * u]);
    }
    return id;
  };
  // Em cada quadrado o contorno entra por um lado e sai por outro, sempre com a área cheia à direita
  const CASOS: Record<number, [number, number][]> = {
    1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 5: [[3, 0], [1, 2]], 6: [[0, 2]], 7: [[3, 2]],
    8: [[2, 3]], 9: [[2, 0]], 10: [[0, 1], [2, 3]], 11: [[2, 1]], 12: [[1, 3]], 13: [[1, 0]], 14: [[0, 3]],
  };
  for (let y = -2; y <= n; y++) for (let x = -2; x <= n; x++) {
    const c = (v(x, y) > corte ? 1 : 0) | (v(x + 1, y) > corte ? 2 : 0) | (v(x + 1, y + 1) > corte ? 4 : 0) | (v(x, y + 1) > corte ? 8 : 0);
    for (const [de, ate] of CASOS[c] ?? []) prox.set(borda(x, y, de), borda(x, y, ate));
  }
  const lacos: [number, number][][] = [];
  while (prox.size) {
    const laco: [number, number][] = [];
    let k = prox.keys().next().value as string;
    while (prox.has(k)) { laco.push(onde.get(k)!); const q = prox.get(k)!; prox.delete(k); k = q; }
    lacos.push(laco);
  }
  return lacos;
}

/** Cartaz: quatro tons chapados, com contorno liso. */
function cartaz(f: Foto, x0: number, y0: number, lado: number, t: Tintas): Revelada {
  const liso = f.tintaFina.map((_, i) => {
    const x = i % M, y = Math.floor(i / M);
    let s = 0, w = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const q = (2 - Math.abs(a)) * (2 - Math.abs(b)), k = Math.max(0, Math.min(M - 1, y + b)) * M + Math.max(0, Math.min(M - 1, x + a));
      s += f.tintaFina[k] * q; w += q;
    }
    return s / w;
  });
  const v = (x: number, y: number) => (x < -1 || y < -1 || x > M || y > M ? 0 : liso[Math.max(0, Math.min(M - 1, y)) * M + Math.max(0, Math.min(M - 1, x))]);
  const c = lado / M, CORTES = [0.3, 0.52, 0.74], cores = [t.apoio, misturar(t.destaque, t.escura, 0.15), t.escura];
  const ponto = ([a, b]: [number, number]): [number, number] => [x0 + (a + 0.5) * c, y0 + (b + 0.5) * c];
  const pecas = CORTES.map((corte, k): PecaFoto => {
    const d = contornos(v, M, corte).filter((l) => l.length > 7).map((l) => {
      const ps = l.map(ponto), meio = (i: number) => { const a = ps[i % ps.length], b = ps[(i + 1) % ps.length]; return `${n1((a[0] + b[0]) / 2)} ${n1((a[1] + b[1]) / 2)}`; };
      return `M${meio(0)}` + ps.map((_, i) => `Q${n1(ps[(i + 1) % ps.length][0])} ${n1(ps[(i + 1) % ps.length][1])} ${meio(i + 1)}`).join('') + 'z';
    }).join('');
    return { ordem: k / 3, svg: `<g fill="${cores[k]}"><path fill-rule="evenodd" d="${d || 'M0 0z'}"/></g>` };
  });
  return { fundo: misturar(t.papel, t.apoio, 0.28), pecas, pecaDe: (x, y) => Math.max(0, CORTES.filter((q) => liso[(y * 2 + 1) * M + x * 2 + 1] > q).length - 1) };
}

/** Bordado em ponto-cruz, com as cores da foto reduzidas a 18 linhas. */
function bordado(f: Foto, x0: number, y0: number, lado: number, t: Tintas): Revelada {
  const p = lado / GRADE, g = p * 0.17, v = n1(p - 2 * g), { paleta, indice } = reduzirCores(f.cores.map(ler), 18), pecas: PecaFoto[] = [];
  for (let y = 0; y < GRADE; y++) {
    const cor = new Map<number, string>();
    for (let x = 0; x < GRADE; x++) {
      const k = indice[y * GRADE + x];
      cor.set(k, (cor.get(k) ?? '') + `M${n1(x0 + x * p + g)} ${n1(y0 + y * p + g)}l${v} ${v}m0-${v}l-${v} ${v}`);
    }
    pecas.push({ ordem: y / GRADE, svg: `<g fill="none" stroke-width="${n1(p * 0.31)}" stroke-linecap="round">${[...cor].map(([k, d]) => `<path stroke="${paleta[k]}" d="${d}"/>`).join('')}</g>` });
  }
  return { fundo: misturar(t.papel, t.escura, 0.12), pecas, pecaDe: (_, y) => y };
}

/** Vitral: cacos triangulares com a cor da foto. As pontas dos cacos procuram onde a cor muda, então o chumbo segue o rosto. */
function vitral(f: Foto, x0: number, y0: number, lado: number, t: Tintas): Revelada {
  const n = 19, c = M / n, s = sortear('vitral'), muda = (x: number, y: number) =>
    Math.abs(entre(f.tintaFina, x + 1.2, y) - entre(f.tintaFina, x - 1.2, y)) + Math.abs(entre(f.tintaFina, x, y + 1.2) - entre(f.tintaFina, x, y - 1.2));
  const vs = Array.from({ length: (n + 1) ** 2 }, (_, i): [number, number] => {
    const a = i % (n + 1), b = Math.floor(i / (n + 1));
    let melhor: [number, number] = [a * c, b * c], nota = -1;
    for (let k = 0; k < 9; k++) {
      const x = a === 0 || a === n ? a * c : (a + (s() - 0.5) * 0.72) * c, y = b === 0 || b === n ? b * c : (b + (s() - 0.5) * 0.72) * c, q = muda(x, y);
      if (q > nota) { nota = q; melhor = [x, y]; }
    }
    return melhor;
  });
  const corEm = (x: number, y: number): RGB => f.coresFinas[Math.min(M - 1, Math.floor(y)) * M + Math.min(M - 1, Math.floor(x))];
  const media = (tri: [number, number][]): RGB => {
    const pesos = [[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4], [2, 2, 1], [1, 2, 2], [2, 1, 2]], r: RGB = [0, 0, 0];
    for (const w of pesos) {
      const soma = w[0] + w[1] + w[2], q = corEm((tri[0][0] * w[0] + tri[1][0] * w[1] + tri[2][0] * w[2]) / soma, (tri[0][1] * w[0] + tri[1][1] * w[1] + tri[2][1] * w[2]) / soma);
      for (let k = 0; k < 3; k++) r[k] += q[k] / pesos.length;
    }
    return r;
  };
  const e = lado / M, pecas: PecaFoto[] = [];
  for (let b = 0; b < n; b++) {
    let d = '';
    for (let a = 0; a < n; a++) {
      const [p, q, r, u] = [vs[b * (n + 1) + a], vs[b * (n + 1) + a + 1], vs[(b + 1) * (n + 1) + a + 1], vs[(b + 1) * (n + 1) + a]];
      // Dos dois jeitos de cortar o quadro em dois, fica o que separa melhor as cores
      const cortes: [number, number][][][] = [[[p, q, r], [p, r, u]], [[p, q, u], [q, r, u]]];
      const [x, y] = cortes.map((z) => distancia(media(z[0]), media(z[1])));
      for (const tri of cortes[x >= y ? 0 : 1]) d += `<path fill="${escrever(media(tri))}" d="M${tri.map(([g, h]) => `${n1(x0 + g * e)} ${n1(y0 + h * e)}`).join('L')}z"/>`;
    }
    pecas.push({ ordem: b / n, svg: `<g stroke="${misturar(t.escura, '#000000', 0.35)}" stroke-width="1" stroke-linejoin="round">${d}</g>` });
  }
  return { fundo: t.escura, pecas, pecaDe: (_, y) => Math.min(n - 1, Math.floor(((y + 0.5) / GRADE) * n)) };
}

export const FOTOS: Record<IdFoto, (f: Foto, x: number, y: number, lado: number, t: Tintas) => Revelada> = { reticula, gravura, cartaz, bordado, vitral };
