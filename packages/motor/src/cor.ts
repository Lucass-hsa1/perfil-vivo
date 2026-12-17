export type RGB = [number, number, number];

export const ler = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
export const escrever = (c: RGB): string =>
  '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const misturar = (a: string, b: string, t: number): string => {
  const [x, y] = [ler(a), ler(b)];
  return escrever(x.map((v, i) => v + (y[i] - v) * t) as RGB);
};

const luz = (hex: string): number => {
  const [r, g, b] = ler(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Contraste da WCAG entre duas cores (1 a 21). */
export const contraste = (a: string, b: string): number => {
  const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** Puxa a cor na direção de `alvo` até dar para ler sobre `fundo`. */
export function legivel(cor: string, fundo: string, alvo: string, minimo = 4.5): string {
  for (let t = 0; t < 1; t += 0.08) {
    const c = misturar(cor, alvo, t);
    if (contraste(c, fundo) >= minimo) return c;
  }
  return alvo;
}

/** Distância aproximada entre cores como o olho vê (média ponderada do vermelho). */
export function distancia(a: RGB, b: RGB): number {
  const m = (a[0] + b[0]) / 2;
  const [r, g, z] = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  return Math.sqrt((2 + m / 256) * r * r + 4 * g * g + (2 + (255 - m) / 256) * z * z);
}
export const vivacidade = ([r, g, b]: RGB): number => Math.max(r, g, b) - Math.min(r, g, b);

/** Reduz a foto a `n` cores: corta a caixa de cor mais espalhada ao meio até dar a conta (median cut). */
export function reduzirCores(pontos: RGB[], n: number): { paleta: string[]; indice: number[] } {
  let caixas: number[][] = [pontos.map((_, i) => i)];
  const eixo = (caixa: number[]): [canal: number, espalho: number] => {
    let melhor: [number, number] = [0, -1];
    for (let c = 0; c < 3; c++) {
      let [a, b] = [255, 0];
      for (const i of caixa) { a = Math.min(a, pontos[i][c]); b = Math.max(b, pontos[i][c]); }
      if (b - a > melhor[1]) melhor = [c, b - a];
    }
    return melhor;
  };
  while (caixas.length < n) {
    let alvo = -1, maior = 0, canal = 0;
    caixas.forEach((c, i) => {
      const [k, e] = eixo(c);
      const peso = e * Math.sqrt(c.length);
      if (c.length > 1 && e > 0 && peso > maior) { maior = peso; alvo = i; canal = k; }
    });
    if (alvo < 0) break;
    const c = [...caixas[alvo]].sort((a, b) => pontos[a][canal] - pontos[b][canal] || a - b);
    caixas.splice(alvo, 1, c.slice(0, c.length >> 1), c.slice(c.length >> 1));
  }
  const medias = caixas.map((c) => [0, 1, 2].map((k) => c.reduce((s, i) => s + pontos[i][k], 0) / c.length) as RGB);
  const indice = pontos.map((p) => {
    let m = 0;
    medias.forEach((q, i) => { if (distancia(p, q) < distancia(p, medias[m])) m = i; });
    return m;
  });
  return { paleta: medias.map(escrever), indice };
}
