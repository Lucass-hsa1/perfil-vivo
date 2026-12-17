import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { pontilhar } from 'perfil-vivo-coleta';
import { LADO_FOTO } from 'perfil-vivo-motor';

const MAXIMO = 4 * 1024 * 1024;

/** Abre PNG ou JPEG e devolve os pontos que o motor usa. Corta no quadrado do meio se a imagem não for quadrada. */
export function pontosDaImagem(b: Uint8Array): string {
  if (b.length > MAXIMO) throw new Error('imagem grande demais');
  const png = b[0] === 0x89 && b[1] === 0x50, jpg = b[0] === 0xff && b[1] === 0xd8;
  if (!png && !jpg) throw new Error('a imagem não é PNG nem JPEG');
  const { width: w, height: h, data } = png ? PNG.sync.read(Buffer.from(b)) : jpeg.decode(b, { useTArray: true, maxResolutionInMP: 16, maxMemoryUsageInMB: 128 });
  const lado = Math.min(w, h), x0 = (w - lado) >> 1, y0 = (h - lado) >> 1;
  const quadro = new Uint8Array(lado * lado * 4);
  for (let y = 0; y < lado; y++) quadro.set(data.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x0 + lado) * 4), y * lado * 4);
  return pontilhar(quadro, lado, LADO_FOTO);
}

export async function baixarFoto(url: string): Promise<string> {
  const u = new URL(url);
  u.searchParams.set('s', '128');
  const r = await fetch(u);
  if (!r.ok) throw new Error(`resposta ${r.status}`);
  return pontosDaImagem(new Uint8Array(await r.arrayBuffer()));
}
