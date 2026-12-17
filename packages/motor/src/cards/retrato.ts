import { legivel, ler, misturar, reduzirCores, vivacidade } from '../cor.ts';
import { GRADE as N, lerFoto } from '../foto.ts';
import { curto, diaDaSemana, n1, numero } from '../texto.ts';
import type { Card, Idioma, Peca } from '../tipos.ts';

// A foto do perfil em 32 x 32 pontos, sintonizada linha a linha como TV antiga, e a ficha ao lado. A cor de destaque
// do card sai da própria foto.

interface Dados {
  nome: string; login: string; idioma: Idioma;
  paleta: string[]; indice: number[]; contagem: number[]; destaque: string;
  ficha: [rotulo: string, valor: string][];
}
interface Pos { w: number; h: number; lado: number; foto: [number, number]; texto: [number, number]; largura: number; linhas: number[]; barraY: number; coluna: number }

const DIAS = {
  pt: ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};

export const retrato: Card<Dados, Pos> = {
  id: 'retrato',
  movimentos: ['sintonizar', 'montar', 'varrer'],

  dados(perfil, ctx) {
    const { idioma, tema } = ctx, pt = idioma === 'pt';
    const { paleta, indice } = reduzirCores(lerFoto(perfil).cores.map(ler), 20);
    const contagem = paleta.map((_, c) => indice.filter((v) => v === c).length);
    const viva = paleta.map((c, i) => ({ c, p: vivacidade(ler(c)) * Math.sqrt(contagem[i]) })).sort((a, b) => b.p - a.p)[0];
    const destaque = legivel(vivacidade(ler(viva.c)) > 38 ? viva.c : tema.destaque, tema.fundo, tema.id === 'noite' ? '#ffffff' : '#000000', 5);

    const proprios = perfil.repos.filter((r) => !r.copia);
    const porLing = new Map<string, number>();
    for (const r of proprios) if (r.linguagem) porLing.set(r.linguagem, (porLing.get(r.linguagem) ?? 0) + 1);
    const lings = [...porLing].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3).map(([l]) => l);
    const semana = Array(7).fill(0) as number[];
    for (const [data, n] of perfil.dias) semana[diaDaSemana(data)] += n;
    const total = semana.reduce((a, b) => a + b, 0);
    const estrelas = proprios.reduce((s, r) => s + r.estrelas, 0);
    const parcial = perfil.repos.length >= 100 && perfil.repositorios > perfil.repos.length;   // só os 100 mais estrelados
    const ano = perfil.criadoEm.slice(0, 4);
    const ficha: Dados['ficha'] = [
      [pt ? 'desde' : 'since', ano],
      [pt ? 'local' : 'location', perfil.local ?? ''],
      [pt ? 'empresa' : 'company', perfil.empresa ?? ''],
      [pt ? 'projetos' : 'repos', perfil.repositorios ? `${numero(perfil.repositorios, idioma)} ${pt ? (perfil.repositorios === 1 ? 'público' : 'públicos') : 'public'}` : ''],
      [pt ? 'escreve em' : 'writes', lings.join(', ')],
      [pt ? 'estrelas' : 'stars', estrelas ? (parcial ? '+' : '') + curto(estrelas, idioma) : ''],
      [pt ? 'seguidores' : 'followers', perfil.seguidores ? curto(perfil.seguidores, idioma) : ''],
      [pt ? 'último ano' : 'last year', `${numero(total, idioma)} ${pt ? (total === 1 ? 'contribuição' : 'contribuições') : total === 1 ? 'contribution' : 'contributions'}`],
      [pt ? 'melhor dia' : 'best day', total ? DIAS[idioma][semana.indexOf(Math.max(...semana))] : ''],
    ];
    return { nome: perfil.nome || perfil.login, login: perfil.login, idioma, paleta, indice, contagem, destaque, ficha: ficha.filter(([, v]) => v) };
  },

  posicoes(d, ctx) {
    if (ctx.celular) {
      const lado = 18, y0 = 32 + lado * N + 176;
      const linhas = d.ficha.map((_, i) => y0 + i * 43);
      const barraY = linhas.at(-1)! + 34;
      return { w: 640, h: barraY + 22 + 34, lado, foto: [32, 32], texto: [32, 32 + lado * N + 62], largura: 576, linhas, barraY, coluna: 190 };
    }
    const lado = 14.5, foto: [number, number] = [52, 52], h = 52 * 2 + lado * N;
    const x = 52 + lado * N + 60, y0 = 226, passo = Math.min(34, (h - 52 - 40 - y0) / Math.max(1, d.ficha.length - 1));
    return { w: 1200, h, lado, foto, texto: [x, 84], largura: 1200 - 56 - x, linhas: d.ficha.map((_, i) => y0 + i * passo), barraY: h - 52 - 14, coluna: 138 };
  },

  formas(d, p, ctx) {
    const t = ctx.tema, pin = ctx.pincel, cel = ctx.celular, pecas: Peca[] = [];
    const por = (tipo: string, svg: string, ordem?: number, i?: number) => pecas.push({ tipo, svg, ordem, i });
    const [fx, fy] = p.foto, lado = p.lado, cheio = lado * 0.88, total = lado * N;
    const tela = misturar(t.fundo, t.id === 'noite' ? '#000000' : t.texto, t.id === 'noite' ? 0.45 : 0.08);
    por('fundo', `<rect width="${p.w}" height="${p.h}" fill="${t.fundo}"/><clipPath id="tela"><rect x="${fx}" y="${fy}" width="${total}" height="${total}"/></clipPath><rect x="${fx}" y="${fy}" width="${total}" height="${total}" fill="${tela}"/>`);
    // Cada linha da foto é uma peça; pontos vizinhos da mesma cor viram um traço só, picotado
    for (let y = 0; y < N; y++) {
      const cores = new Map<number, string>();
      for (let x = 0; x < N;) {
        const c = d.indice[y * N + x];
        let f = x + 1;
        while (f < N && d.indice[y * N + f] === c) f++;
        cores.set(c, (cores.get(c) ?? '') + `M${n1(fx + x * lado + (lado - cheio) / 2)} ${n1(fy + (y + 0.5) * lado)}h${n1((f - x) * lado - (lado - cheio))}`);
        x = f;
      }
      por('linha', [...cores].map(([c, tr]) => `<path stroke="${d.paleta[c]}" d="${tr}"/>`).join(''), y, y);
    }
    if (ctx.movimento === 'varrer') por('feixe', `<linearGradient id="feixe" x2="0" y2="1"><stop stop-color="${d.destaque}" stop-opacity="0"/><stop offset="1" stop-color="${d.destaque}" stop-opacity=".75"/></linearGradient><rect x="${fx}" y="${fy}" width="${total}" height="${n1(lado * 4)}" fill="url(#feixe)"/>`);
    const [x, y] = p.texto, tm = cel ? 25 : 18;
    por('comando', pin.escrever(x, y, '$', 'monoForte', tm, d.destaque) + pin.escrever(x + tm * 1.2, y, `${d.idioma === 'pt' ? 'retrato' : 'portrait'} ${d.login}`, 'mono', tm, t.texto2));
    const nome = pin.caber(d.nome, 'monoForte', cel ? 50 : 52, p.largura, cel ? 30 : 28, -0.03);
    por('nome', pin.escrever(x, y + (cel ? 66 : 76), nome.texto, 'monoForte', nome.tam, t.texto, { espaco: -0.03 }));
    d.ficha.forEach(([r, v], i) => {
      const c = pin.caber(v, 'mono', tm, p.largura - p.coluna, tm * 0.8);
      por('ficha', pin.escrever(x, p.linhas[i], r, 'mono', tm, d.destaque) + pin.escrever(x + p.coluna, p.linhas[i], c.texto, 'mono', c.tam, t.texto), i);
    });
    // As cores da foto, na proporção em que aparecem
    const soma = d.contagem.reduce((a, b) => a + Math.sqrt(b), 0);
    let bx = x;
    d.paleta.map((c, i) => ({ c, n: d.contagem[i] })).sort((a, b) => b.n - a.n || (a.c < b.c ? -1 : 1)).forEach(({ c, n }, i) => {
      const w = (Math.sqrt(n) / soma) * p.largura;
      por('cor', `<rect x="${n1(bx)}" y="${p.barraY}" width="${n1(w + 0.3)}" height="${cel ? 22 : 14}" fill="${c}"/>`, i);
      bx += w;
    });
    return { pecas, css: `path[stroke]{fill:none;stroke-width:${n1(cheio)};stroke-dasharray:${n1(cheio)} ${n1(lado - cheio)}}` };
  },

  animacao(_, p, ctx) {
    const s = ctx.sorteio, L = p.lado, mov = ctx.movimento, alto = N * L, VOLTA = 8;
    const salto = Array.from({ length: N }, () => Math.round((s() - 0.5) * 22) * L);
    const treme = Array.from({ length: N }, (_v, y) => (y % 11 < 3 ? 1 + Math.floor(y / 11) : 0));
    const foto = {
      // TV antiga: cada linha entra fora do lugar, e depois algumas tremem de vez em quando
      sintonizar: `.r{animation:r 1.5s steps(9) both}@keyframes r{from{transform:translateX(var(--x));opacity:0}}`
        + [1, 2, 3].map((k) => `.g${k}{animation:g${k} ${7 + k * 2.6}s steps(1) ${4 + k}s infinite}@keyframes g${k}{0%,100%{transform:none}93%{transform:translateX(${n1(L * (k % 2 ? 2 : -3))}px)}94.5%{transform:translateX(${n1(-L)}px)}96%{transform:none}}`).join(''),
      // Blocos: as linhas caem do alto e empilham de baixo para cima
      montar: `.r{animation:r .55s cubic-bezier(.5,0,.9,.6) both}@keyframes r{from{transform:translateY(${n1(-alto)}px)}}.w{animation:w 5s ease-in-out infinite}@keyframes w{0%,82%,100%{transform:none}91%{transform:translateX(${n1(L * 0.8)}px)}}`,
      // Leitor: um feixe desce e a linha que ele acabou de passar acende
      varrer: `.r{animation:r ${VOLTA}s linear infinite}@keyframes r{0%{opacity:1}2%{opacity:.12}4%,100%{opacity:1}}.z{animation:z ${VOLTA}s linear infinite}@keyframes z{from{transform:translateY(${n1(-4 * L)}px)}50%,to{transform:translateY(${n1(alto)}px)}}`,
    }[mov]!;
    return {
      css: foto + `.o{animation:o .35s ease both}@keyframes o{from{opacity:0}}.c{animation:c .5s cubic-bezier(.2,.8,.3,1) both;transform-box:fill-box}@keyframes c{from{transform:scaleY(0)}}`,
      vestir(q) {
        const atraso = (ms: number) => `style="animation-delay:${Math.round(ms)}ms"`;
        if (q.tipo === 'linha') {
          const y = q.ordem!;
          if (mov === 'montar') return `<g clip-path="url(#tela)"><g class="w" ${atraso(3000 + y * 45)}><g class="r" ${atraso((N - 1 - y) * 55)}>${q.svg}</g></g></g>`;
          if (mov === 'varrer') return `<g class="r" ${atraso(((y + 4) / (N + 4)) * VOLTA * 500 - 160)}>${q.svg}</g>`;
          const g = `<g clip-path="url(#tela)"><g class="r" style="--x:${n1(salto[y])}px;animation-delay:${y * 26}ms">${q.svg}</g></g>`;
          return treme[y] ? `<g class="g${treme[y]}">${g}</g>` : g;
        }
        if (q.tipo === 'feixe') return `<g class="movel" clip-path="url(#tela)"><g class="z">${q.svg}</g></g>`;
        if (q.tipo === 'nome') return `<g class="o" ${atraso(350)}>${q.svg}</g>`;
        if (q.tipo === 'ficha') return `<g class="o" ${atraso(700 + q.ordem! * 110)}>${q.svg}</g>`;
        if (q.tipo === 'cor') return `<g class="c" ${atraso(1700 + q.ordem! * 35)}>${q.svg}</g>`;
        return q.svg;
      },
    };
  },

  descricao: (d) => `${d.nome} (@${d.login}). ${d.ficha.map(([r, v]) => `${r}: ${v}`).join('. ')}.`,

  marcas(d, p) {
    // Na lista crua os pontos vêm em fila, 64 por linha, que é como a foto chega
    const cols = 64, dx = (p.w - 80) / cols, dy = Math.min(dx * 1.6, (p.h - 160) / 16);
    return d.indice.map((c, i) => ({
      i, texto: '', cor: d.paleta[c], raio: p.lado * 0.42,
      lista: [40 + ((i % cols) + 0.5) * dx, p.h / 2 + (Math.floor(i / cols) - 7.5) * dy] as [number, number],
      lugar: [p.foto[0] + ((i % N) + 0.5) * p.lado, p.foto[1] + (Math.floor(i / N) + 0.5) * p.lado] as [number, number],
    }));
  },
  guias(_, p) {
    const [x, y] = p.foto, l = p.lado * N, [tx, ty] = p.texto;
    const linha = (b: number, de = tx) => `M${n1(de)} ${n1(b)}H${n1(tx + p.largura)}`;
    return [`M${x} ${y}h${l}v${l}h${-l}z`, linha(ty), linha(ty + 70), ...p.linhas.map((b) => linha(b)), `M${n1(tx + p.coluna)} ${n1(p.linhas[0] - 22)}V${n1(p.linhas.at(-1)! + 8)}`, `M${n1(tx)} ${n1(p.barraY)}h${n1(p.largura)}v14h${n1(-p.largura)}z`];
  },
  destaque: () => N * 14 + 15,
  seguir(d, p, i) {
    const x = i % N, y = Math.floor(i / N);
    return {
      titulo: d.idioma === 'pt' ? `ponto ${x + 1}, linha ${y + 1}` : `dot ${x + 1}, row ${y + 1}`,
      dado: { ponto: i, cor: d.paleta[d.indice[i]], vezes: d.contagem[d.indice[i]] },
      posicao: { coluna: x, linha: y, x: +(p.foto[0] + x * p.lado).toFixed(1), y: +(p.foto[1] + y * p.lado).toFixed(1) },
      peca: y,
    };
  },
};
