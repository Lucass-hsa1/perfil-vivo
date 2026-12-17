/** Zip sem compressão, o bastante para entregar uma pasta de SVGs. */
export function zipar(arquivos: { nome: string; texto: string }[]): Blob {
  const enc = new TextEncoder(), partes: Uint8Array[] = [], indice: Uint8Array[] = [];
  let pos = 0;
  for (const a of arquivos) {
    const nome = enc.encode(a.nome), corpo = enc.encode(a.texto), crc = crc32(corpo);
    const comum = (v: DataView, o: number) => {
      v.setUint16(o, 20, true); v.setUint16(o + 2, 0x0800, true); v.setUint16(o + 8, 0x21, true);   // UTF-8, 01/01/1980
      v.setUint32(o + 10, crc, true); v.setUint32(o + 14, corpo.length, true); v.setUint32(o + 18, corpo.length, true); v.setUint16(o + 22, nome.length, true);
    };
    const l = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    l.setUint32(0, 0x04034b50, true); comum(l, 4);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); comum(c, 6); c.setUint32(42, pos, true);
    partes.push(new Uint8Array(l.buffer), nome, corpo);
    indice.push(new Uint8Array(c.buffer), nome);
    pos += 30 + nome.length + corpo.length;
  }
  const tam = indice.reduce((s, p) => s + p.length, 0), f = new DataView(new ArrayBuffer(22));
  f.setUint32(0, 0x06054b50, true); f.setUint16(8, arquivos.length, true); f.setUint16(10, arquivos.length, true);
  f.setUint32(12, tam, true); f.setUint32(16, pos, true);
  return new Blob([...partes, ...indice, new Uint8Array(f.buffer)] as BlobPart[], { type: 'application/zip' });
}

export function crc32(b: Uint8Array): number {
  let c = ~0;
  for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
  return ~c >>> 0;
}
