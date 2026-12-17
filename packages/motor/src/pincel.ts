import { GLIFOS, type Face } from './letras.gerado.ts';
import { escapar, limpar, n1 } from './texto.ts';

export type { Face };
type Ancora = 'inicio' | 'meio' | 'fim';

const larguraReserva = (ch: string): number => (ch.codePointAt(0)! >= 0x1100 ? 1000 : 600);

/**
 * Escreve sem fonte: cada letra é um traço guardado uma vez em <defs> e repetido com <use>.
 * Letra que a tabela não tem (japonês, cirílico, emoji) vira <text> com a fonte do aparelho.
 */
export class Pincel {
  private ids = new Map<string, string>();
  private defs: string[] = [];

  medir(texto: string, face: Face, tam: number, espaco = 0): number {
    let l = 0;
    for (const ch of limpar(texto)) l += (GLIFOS[face][ch]?.[0] ?? larguraReserva(ch)) / 1000 + espaco;
    return l * tam;
  }

  /** Diminui a letra até `minimo`; se ainda não couber, corta com reticências. */
  caber(texto: string, face: Face, tam: number, largura: number, minimo = tam * 0.6, espaco = 0): { texto: string; tam: number } {
    let t = limpar(texto);
    const l = this.medir(t, face, tam, espaco);
    if (l <= largura) return { texto: t, tam };
    const menor = Math.max(minimo, Math.floor((tam * largura * 10) / l) / 10);
    const letras = [...t];
    while (letras.length > 1 && this.medir(t, face, menor, espaco) > largura) {
      letras.pop();
      t = letras.join('').trimEnd() + '…';
    }
    return { texto: t, tam: menor };
  }

  private letra(face: Face, ch: string, traco: string): string {
    const chave = face + ch;
    let id = this.ids.get(chave);
    if (!id) {
      id = 'l' + this.ids.size.toString(36);
      this.ids.set(chave, id);
      this.defs.push(`<path id="${id}" d="${traco}"/>`);
    }
    return id;
  }

  /** `matriz` deita o texto num plano (as letras pintadas no asfalto da cidade). */
  escrever(x: number, y: number, texto: string, face: Face, tam: number, cor: string,
    { ancora = 'inicio' as Ancora, espaco = 0, matriz = '' } = {}): string {
    const t = limpar(texto);
    const total = this.medir(t, face, tam, espaco);
    const x0 = ancora === 'meio' ? -total / 2 : ancora === 'fim' ? -total : 0;
    const reserva: string[] = [];
    let letras = '', dx = 0, corrida = '', xCorrida = 0;
    const soltar = () => {
      if (corrida) reserva.push(`<text x="${n1((xCorrida * tam) / 1000 + x0)}" font-size="${n1(tam * 0.92)}">${escapar(corrida)}</text>`);
      corrida = '';
    };
    for (const ch of t) {
      const g = GLIFOS[face][ch];
      if (!g) {
        if (!corrida) xCorrida = dx;
        corrida += ch;
        dx += larguraReserva(ch) + espaco * 1000;
        continue;
      }
      soltar();
      if (g[1]) letras += `<use href="#${this.letra(face, ch, g[1])}"${dx ? ` x="${Math.round(dx)}"` : ''}/>`;
      dx += g[0] + espaco * 1000;
    }
    soltar();
    const base = matriz ? `matrix(${matriz} ${n1(x)} ${n1(y)})` : `translate(${n1(x)} ${n1(y)})`;
    const dentro = `${letras ? `<g transform="translate(${n1(x0)} 0)scale(${+(tam / 1000).toFixed(4)})">${letras}</g>` : ''}${reserva.join('')}`;
    return `<g transform="${base}" fill="${cor}"${reserva.length ? ' font-family="system-ui,sans-serif" font-weight="700"' : ''}>${dentro}</g>`;
  }

  definicoes(): string {
    return this.defs.join('');
  }
}
