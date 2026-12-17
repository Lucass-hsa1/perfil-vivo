import { distancia, ler } from '../cor.ts';
import { curto, dia, n1 } from '../texto.ts';
import type { Card, Idioma, Peca } from '../tipos.ts';

// Cada linguagem é uma linha que sai da estação central (o ano em que a conta foi criada) e cada projeto é uma estação.

interface Estacao { repo: number; nome: string; estrelas: number; quando: number; ano: string }
interface Linha { linguagem: string; total: number; cor: string; ultimo: number; estacoes: Estacao[] }
interface Dados { nome: string; idioma: Idioma; inicio: number; fim: number; ano: number; linhas: Linha[]; outras: number; projetos: number; parcial: boolean; nomes: string[] }
interface Parada { x: number; y: number; rotulo: { x: number; y: number; ancora: 'inicio' | 'meio' | 'fim' } | null }
interface Trilho { y: number; yHub: number; sai: number; para: number; traco: string; morto: string; paradas: Parada[] }
interface Pos { w: number; h: number; hub: [number, number]; alto: number; trilhos: Trilho[]; anos: { x: number; ano: number }[]; topo: number; pe: number; fim: number }

const T = {
  pt: { titulo: (n: string) => `A rede de ${n}`, vazio: 'Rede em obras.', vazio2: 'Nenhum projeto público com linguagem definida.', projetos: (n: number, parcial: boolean) => (n === 1 ? '1 projeto' : `${n} projetos${parcial ? ' com mais estrelas' : ''}`), sub: 'cada linha é uma linguagem, cada estação é um projeto' },
  en: { titulo: (n: string) => `${n}’s network`, vazio: 'Network under construction.', vazio2: 'No public projects with a known language.', projetos: (n: number, parcial: boolean) => (n === 1 ? '1 project' : parcial ? `${n} most starred projects` : `${n} projects`), sub: 'each line is a language, each station a project' },
};

export const metro: Card<Dados, Pos> = {
  id: 'metro',
  movimentos: ['trens', 'rush', 'obra'],

  dados(perfil, ctx) {
    const maxLinhas = ctx.celular ? 4 : 5, maxEst = ctx.celular ? 4 : 7;
    const grupos = new Map<string, number[]>();
    perfil.repos.forEach((r, i) => {
      if (r.copia || !r.linguagem) return;
      grupos.set(r.linguagem, [...(grupos.get(r.linguagem) ?? []), i]);
    });
    const ordem = [...grupos].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1));
    const fim = perfil.dias.length ? dia(perfil.dias.at(-1)![0]) : Math.max(...perfil.repos.map((r) => dia(r.atualizadoEm)), dia(perfil.criadoEm));
    const linhas = ordem.slice(0, maxLinhas).map(([linguagem, ids], k): Linha => {
      const melhores = [...ids].sort((a, b) => perfil.repos[b].estrelas - perfil.repos[a].estrelas || (perfil.repos[a].criadoEm < perfil.repos[b].criadoEm ? -1 : 1) || a - b).slice(0, maxEst);
      return {
        linguagem, total: ids.length, cor: ctx.tema.linhas[k],
        ultimo: Math.max(...ids.map((i) => dia(perfil.repos[i].atualizadoEm))),
        estacoes: melhores.map((i) => {
          const r = perfil.repos[i];
          return { repo: i, nome: r.nome, estrelas: r.estrelas, quando: dia(r.criadoEm), ano: r.criadoEm.slice(0, 4) };
        }).sort((a, b) => a.quando - b.quando || a.repo - b.repo),
      };
    });
    return {
      nome: perfil.nome || perfil.login, idioma: ctx.idioma, inicio: dia(perfil.criadoEm), fim, ano: +perfil.criadoEm.slice(0, 4), linhas,
      outras: Math.max(0, ordem.length - maxLinhas), projetos: ordem.reduce((s, [, v]) => s + v.length, 0),
      parcial: perfil.repos.length >= 100 && perfil.repositorios > perfil.repos.length, nomes: perfil.repos.map((r) => r.nome),
    };
  },

  posicoes(d, ctx) {
    const cel = ctx.celular, n = d.linhas.length;
    const w = cel ? 640 : 1200, topo = cel ? 210 : 190;
    const vao = cel ? 118 : n > 4 ? 84 : 96;
    const pe = topo + Math.max(n - 1, 1) * vao;
    const h = Math.round(pe + (cel ? 130 : 108));
    const meio = (topo + pe) / 2, hub: [number, number] = [cel ? 52 : 88, meio], fim = w - (cel ? 40 : 218);
    const fimEst = fim - (cel ? 150 : 0);     // no celular a placa fica em cima da linha, então as estações param antes
    const feixe = cel ? 13 : 12, curva = 14;

    // Quem começou antes sai primeiro, por fora: assim nenhuma linha cruza outra
    const vagas: number[] = [];
    for (let a = 0, b = n - 1; a <= b; a++, b--) { vagas.push(a); if (a !== b) vagas.push(b); }
    const fila = d.linhas.map((l, i) => ({ i, t: l.estacoes[0].quando })).sort((a, b) => a.t - b.t || a.i - b.i);
    const vaga: number[] = [];
    fila.forEach((f, k) => { vaga[f.i] = vagas[k]; });

    // O eixo do tempo estica onde há muito projeto e encolhe onde não houve nenhum
    const xi = hub[0] + (cel ? 64 : 92), tempos = d.linhas.flatMap((l) => l.estacoes.map((e) => e.quando)).sort((a, b) => a - b);
    const marcos: [number, number][] = [[d.inicio, 0], ...tempos.map((t, k): [number, number] => [t, (k + 1) / (tempos.length + 1)]), [d.fim, 1]];
    const tempoTotal = Math.max(1, d.fim - d.inicio);
    const xDe = (t: number): number => {
      let k = 1;
      while (k < marcos.length - 1 && marcos[k][0] < t) k++;
      const [a, pa] = marcos[k - 1], [b, pb] = marcos[k];
      const lugar = b > a ? pa + (pb - pa) * Math.max(0, Math.min(1, (t - a) / (b - a))) : pb;
      const real = Math.max(0, Math.min(1, (t - d.inicio) / tempoTotal));
      return xi + (fimEst - xi) * (0.4 * real + 0.6 * lugar);
    };

    const trilhos: Trilho[] = [];
    const saidas = { cima: hub[0] + 16, baixo: hub[0] + 16 };
    for (const { i } of fila) {
      const l = d.linhas[i], v = vaga[i];
      const y = n === 1 ? meio : topo + v * vao, yHub = meio + (v - (n - 1) / 2) * feixe;
      const dy = Math.abs(y - yHub), lado = y < yHub ? 'cima' : 'baixo';
      const xs = l.estacoes.map((e) => xDe(e.quando));
      const sai = Math.max(saidas[lado], Math.min(xs[0] - dy - 22, hub[0] + (cel ? 70 : 300)));
      if (dy > 1) saidas[lado] = sai + feixe + 4;
      const primeiro = sai + dy + 22, min = Math.min(cel ? 64 : 52, (fimEst - 34 - primeiro) / Math.max(1, xs.length - 1));
      for (let k = 0; k < xs.length; k++) xs[k] = Math.max(xs[k], k ? xs[k - 1] + min : primeiro);
      for (let k = xs.length - 1, teto = fimEst - 34; k >= 0; k--, teto -= min) xs[k] = Math.min(xs[k], teto);
      const para = Math.min(fim, Math.max(xs.at(-1)! + 26, xDe(l.ultimo)));
      const ativa = d.fim - l.ultimo < 365;
      const ate = ativa ? fim : para, s = Math.sign(y - yHub), c = Math.min(curva, dy / 2);
      const traco = dy > 1
        ? `M${n1(hub[0])} ${n1(yHub)}H${n1(sai - c)}Q${n1(sai)} ${n1(yHub)} ${n1(sai + c * 0.7)} ${n1(yHub + s * c * 0.7)}L${n1(sai + dy - c * 0.7)} ${n1(y - s * c * 0.7)}Q${n1(sai + dy)} ${n1(y)} ${n1(sai + dy + c)} ${n1(y)}H${n1(ate)}`
        : `M${n1(hub[0])} ${n1(y)}H${n1(ate)}`;
      trilhos[i] = { y, yHub, sai, para: ate, traco, morto: ate < fim ? `M${n1(ate)} ${n1(y)}H${n1(fim)}` : '', paradas: xs.map((x) => ({ x, y, rotulo: null })) };
    }

    // Nomes: tenta em cima, embaixo e depois deslocado; se não couber sem encostar em nada, a estação fica sem nome
    const caixas: [number, number, number, number][] = trilhos.map((t) => [fimEst - 8, t.y - 22, w, t.y + 22]);
    const tam = cel ? 21 : 16;
    const bate = (c: [number, number, number, number]) => c[0] < 12 || c[2] > w - 12
      || caixas.some((o) => c[0] < o[2] && c[2] > o[0] && c[1] < o[3] && c[3] > o[1])
      || trilhos.some((t) => {
        const dy = t.y - t.yHub;
        for (let q = 0; q <= 10; q++) {
          const x = t.sai + (Math.abs(dy) * q) / 10, yy = t.yHub + (dy * q) / 10;
          if (x > c[0] - 6 && x < c[2] + 6 && yy > c[1] - 4 && yy < c[3] + 4) return true;
        }
        return t.yHub > c[1] && t.yHub < c[3] && c[0] < t.sai;
      });
    const todas = d.linhas.flatMap((l, i) => l.estacoes.map((e, k) => ({ i, k, e }))).sort((a, b) => b.e.estrelas - a.e.estrelas || a.i - b.i || a.k - b.k);
    for (const { i, k, e } of todas) {
      const q = trilhos[i].paradas[k], larg = ctx.pincel.medir(rotulo(e, d.idioma), 'texto', tam) + (e.estrelas ? tam * 1.25 : 0);
      const opcoes: [number, number, 'inicio' | 'meio' | 'fim'][] = [[0, -19, 'meio'], [0, 19 + tam * 0.72, 'meio'], [-9, -19, 'inicio'], [9, -19, 'fim'], [-9, 19 + tam * 0.72, 'inicio'], [9, 19 + tam * 0.72, 'fim']];
      for (const [ox, oy, ancora] of opcoes) {
        const x0 = q.x + ox - (ancora === 'meio' ? larg / 2 : ancora === 'fim' ? larg : 0);
        const c: [number, number, number, number] = [x0 - 5, q.y + oy - tam * 0.8, x0 + larg + 5, q.y + oy + tam * 0.28];
        if (bate(c)) continue;
        caixas.push(c);
        q.rotulo = { x: x0, y: q.y + oy, ancora: 'inicio' };
        break;
      }
    }

    const anos: Pos['anos'] = [];
    const fimAno = new Date(d.fim * 864e5).getUTCFullYear();
    for (let a = d.ano + 1; a <= fimAno && n; a++) {
      const x = xDe(Date.UTC(a, 0, 1) / 864e5);
      if (x - (anos.at(-1)?.x ?? hub[0]) >= (cel ? 78 : 62) && x < fimEst - 10) anos.push({ x, ano: a });
    }
    return { w, h, hub, alto: Math.max(n - 1, 0) * feixe, trilhos, anos, topo, pe, fim };
  },

  formas(d, p, ctx) {
    const t = ctx.tema, pin = ctx.pincel, cel = ctx.celular, pecas: Peca[] = [], tx = T[d.idioma];
    const por = (tipo: string, svg: string, ordem?: number, i?: number) => pecas.push({ tipo, svg, ordem, i });
    const m = cel ? 32 : 56, grosso = cel ? 9 : 8;
    por('fundo', `<rect width="${p.w}" height="${p.h}" fill="${t.fundo}"/>`);
    const tit = pin.caber(tx.titulo(d.nome), 'placa', cel ? 38 : 40, p.w - 2 * m, cel ? 25 : 24);
    por('texto', pin.escrever(m, cel ? 76 : 82, tit.texto, 'placa', tit.tam, t.texto, { espaco: -0.01 }));
    if (!d.linhas.length) {
      const y = (p.topo + p.pe) / 2;
      por('trilho', `<path d="M${m} ${n1(y)}H${p.w - m}" stroke="${t.suave}" stroke-width="${grosso}" stroke-dasharray="26 16"/>`, 0);
      por('texto', pin.escrever(m, y + 62, tx.vazio, 'placa', cel ? 28 : 26, t.texto) + pin.escrever(m, y + (cel ? 100 : 94), tx.vazio2, 'texto', cel ? 22 : 19, t.texto2));
      return { pecas, css: 'path[stroke]{fill:none}' };
    }
    por('texto', pin.escrever(m, cel ? 116 : 114, cel ? tx.projetos(d.projetos, d.parcial) : `${tx.projetos(d.projetos, d.parcial)}, ${tx.sub}`, 'texto', cel ? 24 : 19, t.texto2));
    for (const a of p.anos) por('ano', `<path d="M${n1(a.x)} ${p.topo - 34}V${n1(p.pe + 42)}" stroke="${t.borda}" stroke-width="1.5"/>` + pin.escrever(a.x, p.pe + (cel ? 72 : 66), String(a.ano), 'texto', cel ? 20 : 15, t.suave, { ancora: 'meio' }));

    d.linhas.forEach((l, i) => {
      const r = p.trilhos[i];
      if (r.morto) por('morto', `<path d="${r.morto}" stroke="${l.cor}" stroke-width="3" stroke-dasharray="3 9" opacity=".7"/>`, i);
      por('trilho', `<path d="${r.traco}" stroke="${l.cor}" stroke-width="${grosso}" stroke-linejoin="round"/>`, i);
    });
    d.linhas.forEach((l, i) => {
      por('trem', `<g transform="translate(${n1(p.trilhos[i].sai)} ${n1(p.trilhos[i].yHub)})">${trem(l.cor, t.fundo, t.texto)}</g>`, i);
    });
    d.linhas.forEach((l, i) => l.estacoes.forEach((e, k) => {
      const q = p.trilhos[i].paradas[k], tam = cel ? 21 : 16, forte = e.estrelas > 0 && q.rotulo;
      let s = `<circle cx="${n1(q.x)}" cy="${n1(q.y)}" r="${forte ? 8.5 : 6}" fill="${t.fundo}" stroke="${t.texto}" stroke-width="${forte ? 4 : 3}"/>`;
      if (q.rotulo) {
        const nome = curtoNome(e.nome);
        s += pin.escrever(q.rotulo.x, q.rotulo.y, nome, 'texto', tam, t.texto);
        if (e.estrelas) {
          const x = q.rotulo.x + pin.medir(nome, 'texto', tam) + tam * 0.3;
          s += estrela(x + tam * 0.45, q.rotulo.y - tam * 0.34, tam * 0.45, t.suave) + pin.escrever(x + tam * 1.15, q.rotulo.y, curto(e.estrelas, d.idioma), 'texto', tam, t.suave);
        }
      }
      por('estacao', s, q.x, e.repo);
    }));
    // Placas do fim da linha; no celular, uma legenda embaixo do título da linha
    d.linhas.forEach((l, i) => {
      const r = p.trilhos[i], tam = cel ? 22 : 18;
      if (cel) {
        const nome = pin.caber(`${l.linguagem} ${l.total}`, 'placa', tam, 210, 15);
        const w = pin.medir(nome.texto, 'placa', nome.tam) + 22;
        por('placa', `<rect x="${n1(p.fim - w + 22)}" y="${n1(r.y - 17)}" width="${n1(w)}" height="34" rx="5" fill="${l.cor}"/>` + pin.escrever(p.fim - w / 2 + 22, r.y + nome.tam * 0.35, nome.texto, 'placa', nome.tam, tinta(l.cor), { ancora: 'meio' }), i);
        return;
      }
      const nome = pin.caber(l.linguagem, 'placa', tam, 132, 12);
      const w = pin.medir(nome.texto, 'placa', nome.tam) + 24;
      por('placa', `<rect x="${n1(p.fim)}" y="${n1(r.y - 17)}" width="${n1(w)}" height="34" rx="5" fill="${l.cor}"/>` + pin.escrever(p.fim + 12, r.y + nome.tam * 0.36, nome.texto, 'placa', nome.tam, tinta(l.cor))
        + pin.escrever(p.fim + w + 10, r.y + 6, String(l.total), 'texto', 18, t.texto2), i);
    });
    const meia = p.alto / 2 + 15, [hx, hy] = p.hub;
    por('hub', `<rect x="${n1(hx - 14)}" y="${n1(hy - meia)}" width="28" height="${n1(meia * 2)}" rx="14" fill="${t.fundo}" stroke="${t.texto}" stroke-width="5"/>` + pin.escrever(hx, hy + meia + (cel ? 32 : 28), String(d.ano), 'placa', cel ? 22 : 18, t.texto, { ancora: 'meio' }));
    return { pecas, css: 'path[stroke]{fill:none}' };
  },

  animacao(d, p, ctx) {
    const mov = ctx.movimento, dur = 1700, OBRA = 18, FIM = 0.72;
    const alvo = mov === 'obra' ? d.linhas.flatMap((l, i) => l.estacoes.map((_, k) => ({ i, k }))) : [];
    // Na obra a frente de escavação anda por igual na linha: dá para saber em que instante ela passa por cada estação
    const quando = (i: number, x: number) => {
      const t = p.trilhos[i], quina = Math.abs(t.y - t.yHub) * (Math.SQRT2 - 1);
      return ((x - p.hub[0] + quina) / (t.para - p.hub[0] + quina)) * FIM * 100;
    };
    return {
      css: `.t{stroke-dasharray:1;animation:t ${dur}ms cubic-bezier(.5,0,.2,1) both}@keyframes t{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}`
        + `.o{transform-box:fill-box;transform-origin:center;animation:o .45s cubic-bezier(.2,1.6,.4,1) both}@keyframes o{from{opacity:0;transform:scale(.6)}}`
        + `.v{animation:v .6s ease both}@keyframes v{from{opacity:0}}`
        + (mov === 'rush' ? `.p{transform-box:fill-box;transform-origin:center;animation:p 2.4s ease-out infinite}@keyframes p{from{transform:scale(1);opacity:.9}70%,to{transform:scale(2.9);opacity:0}}` : '')
        + (mov === 'obra' ? `.ob{stroke-dasharray:1;animation:ob ${OBRA}s linear infinite}@keyframes ob{0%{stroke-dashoffset:1;opacity:1}${FIM * 100}%,96%{stroke-dashoffset:0;opacity:1}99%,100%{stroke-dashoffset:0;opacity:0}}`
          + alvo.map(({ i, k }) => { const a = quando(i, p.trilhos[i].paradas[k].x); return `@keyframes e${i}_${k}{0%,${n1(a)}%{opacity:0}${n1(a + 1.5)}%,96%{opacity:1}99%,100%{opacity:0}}`; }).join('') : ''),
      vestir(q) {
        const atraso = (ms: number) => `style="animation-delay:${Math.round(ms)}ms"`;
        const noX = (x: number) => 350 + ((x - p.hub[0]) / (p.fim - p.hub[0])) * dur * 0.8;
        switch (q.tipo) {
          case 'trilho':
            if (!d.linhas.length) return q.svg;
            return mov === 'obra' ? `<g opacity=".16">${q.svg}</g>` + q.svg.replace('<path', '<path class="ob" pathLength="1"') : q.svg.replace('<path', `<path class="t" pathLength="1" ${atraso(250 + q.ordem! * 90)}`);
          case 'morto': return `<g class="v" ${atraso(1900)}>${q.svg}</g>`;
          case 'estacao': {
            if (mov === 'obra') {
              const i = p.trilhos.findIndex((_, l) => d.linhas[l].estacoes.some((e) => e.repo === q.i)), k = d.linhas[i].estacoes.findIndex((e) => e.repo === q.i);
              return `<g style="animation:e${i}_${k} ${OBRA}s linear infinite">${q.svg}</g>`;
            }
            const anel = mov === 'rush' ? `<g class="movel"><g class="p" ${atraso(1800 + ((q.i! * 397) % 2400))}>${/<circle[^>]+>/.exec(q.svg)![0].replace(/fill="[^"]+"/, 'fill="none"')}</g></g>` : '';
            return anel + `<g class="o" ${atraso(noX(q.ordem!))}>${q.svg}</g>`;
          }
          case 'placa': return `<g class="v" ${atraso(mov === 'obra' ? 200 : 1800 + q.ordem! * 90)}>${q.svg}</g>`;
          case 'trem': {
            const r = p.trilhos[q.ordem!], miolo = q.svg.replace(/^<g transform="[^"]+">/, '').replace(/<\/g>$/, '');
            if (mov === 'obra') {
              return `<g class="movel"><circle r="13" fill="${ctx.tema.texto}"/><g><path d="M0-10V10M-10 0H10" stroke="${d.linhas[q.ordem!].cor}" stroke-width="5"/><animateTransform attributeName="transform" type="rotate" to="360" from="0" dur="1.1s" repeatCount="indefinite"/></g>`
                + `<animate attributeName="opacity" values="1;1;0;0" keyTimes="0;${FIM};${FIM + 0.02};1" dur="${OBRA}s" repeatCount="indefinite"/><animateMotion dur="${OBRA}s" repeatCount="indefinite" path="${r.traco}" keyPoints="0;1;1" keyTimes="0;${FIM};1" calcMode="linear"/></g>`;
            }
            const trens = mov === 'rush' ? 4 : 1, s = (mov === 'rush' ? 11 : 15) + q.ordem! * (mov === 'rush' ? 1.3 : 2.7);
            return Array.from({ length: trens }, (_, k) => {
              const ini = n1(2.4 + (k * s) / trens);
              return `<g class="movel" opacity="0"><set attributeName="opacity" to="1" begin="${ini}s" fill="freeze"/>${miolo}`
                + `<animateMotion dur="${n1(s)}s" begin="${ini}s" repeatCount="indefinite" rotate="auto" path="${r.traco}" keyPoints="0;1;1;0;0" keyTimes="0;.46;.5;.96;1" calcMode="spline" keySplines=".4 0 .4 1;0 0 1 1;.4 0 .4 1;0 0 1 1"/></g>`;
            }).join('');
          }
          default: return q.svg;
        }
      },
    };
  },

  descricao(d) {
    const tx = T[d.idioma];
    if (!d.linhas.length) return `${tx.titulo(d.nome)}. ${tx.vazio} ${tx.vazio2}`;
    return `${tx.titulo(d.nome)}: ${tx.projetos(d.projetos, d.parcial)}. ${d.linhas.map((l) => `${l.linguagem}, ${l.total}`).join('. ')}.`;
  },

  marcas(d, p) {
    const lugar = new Map<number, { l: number; q: Parada }>();
    d.linhas.forEach((l, i) => l.estacoes.forEach((e, k) => lugar.set(e.repo, { l: i, q: p.trilhos[i].paradas[k] })));
    const cols = p.w > 700 ? 5 : d.nomes.length > 40 ? 3 : 2, lin = Math.ceil(d.nomes.length / cols), dy = Math.min(p.w > 700 ? 30 : 38, (p.h - 80) / Math.max(1, lin));
    return d.nomes.map((nome, i) => {
      const c = lugar.get(i);
      return {
        i, tam: Math.min(p.w > 700 ? 16 : cols > 2 ? 15 : 22, dy * 0.8), texto: curtoNome(nome), cor: c && d.linhas[c.l].cor,
        lista: [50 + Math.floor(i / lin) * ((p.w - 80) / cols), p.h / 2 + ((i % lin) - (lin - 1) / 2) * dy] as [number, number],
        lugar: c ? [c.q.x, c.q.y] as [number, number] : null,
      };
    });
  },
  guias: (_, p) => [...p.trilhos.flatMap((t) => [t.traco, t.morto].filter(Boolean)), ...p.anos.map((a) => `M${n1(a.x)} ${p.topo - 34}V${n1(p.pe + 42)}`)],
  destaque: (d) => d.linhas.flatMap((l) => l.estacoes).sort((a, b) => b.estrelas - a.estrelas || a.repo - b.repo)[0]?.repo ?? 0,
  seguir(d, p, i) {
    for (const [k, l] of d.linhas.entries()) {
      const j = l.estacoes.findIndex((e) => e.repo === i);
      if (j < 0) continue;
      const e = l.estacoes[j], q = p.trilhos[k].paradas[j];
      return { titulo: e.nome, dado: { nome: e.nome, linha: l.linguagem, estrelas: e.estrelas, ano: e.ano }, posicao: { x: +q.x.toFixed(1), y: +q.y.toFixed(1), nome: q.rotulo ? [+q.rotulo.x.toFixed(1), +q.rotulo.y.toFixed(1)] : null } };
    }
    return { titulo: d.nomes[i] ?? '', dado: null, posicao: null };
  },
};

const curtoNome = (n: string): string => ([...n].length > 20 ? [...n].slice(0, 19).join('') + '…' : n);
const rotulo = (e: Estacao, idioma: Idioma): string => curtoNome(e.nome) + (e.estrelas ? ' ' + curto(e.estrelas, idioma) : '');
/** Preto ou branco, o que der mais leitura sobre a cor da linha. */
const tinta = (cor: string): string => (distancia(ler(cor), [255, 255, 255]) > 330 ? '#ffffff' : '#101a20');
const trem = (cor: string, fundo: string, texto: string): string =>
  `<rect x="-17" y="-7" width="34" height="14" rx="5" fill="${texto}"/><path d="M-11 0h22" stroke="${cor}" stroke-width="5" stroke-dasharray="5 3.5"/><rect x="12" y="-4" width="3" height="8" rx="1.5" fill="${fundo}"/>`;
const estrela = (x: number, y: number, r: number, cor: string): string => {
  let d = '';
  for (let k = 0; k < 10; k++) {
    const a = (k * Math.PI) / 5 - Math.PI / 2, q = k % 2 ? r * 0.45 : r;
    d += `${k ? 'L' : 'M'}${n1(x + Math.cos(a) * q)} ${n1(y + Math.sin(a) * q)}`;
  }
  return `<path d="${d}z" fill="${cor}"/>`;
};
