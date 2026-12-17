import type { IdEtapa, Marca, Rastro } from 'perfil-vivo-motor';

const AMARELO = '#ffd21f';
const suave = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const limite = (t: number) => Math.max(0, Math.min(1, t));

/** O palco mostra o card pronto ou, com o "Por dentro" ligado, o que cada etapa do motor entregou. */
export class Palco {
  aoEscolher: (i: number) => void = () => {};
  private r!: Rastro;
  private urls: string[] = [];
  private etapa: IdEtapa | null = null;
  private escolhido = 0;
  private sobre = -1;
  /** 0 = lista crua, 1 = no lugar, 2 = com altura. */
  private fase = 0;
  private quadro = 0;
  private caixa: HTMLElement;
  private parado: HTMLImageElement;
  private animado: HTMLImageElement;
  private tela: HTMLCanvasElement;

  constructor(caixa: HTMLElement) {
    this.caixa = caixa;
    this.parado = caixa.querySelector('#parado')!;
    this.animado = caixa.querySelector('#animado')!;
    this.tela = caixa.querySelector('canvas')!;
    const achar = (e: PointerEvent) => {
      const b = this.tela.getBoundingClientRect(), e2 = this.r.w / b.width;
      return this.perto((e.clientX - b.left) * e2, (e.clientY - b.top) * e2);
    };
    this.tela.addEventListener('pointermove', (e) => { const i = achar(e); if (i !== this.sobre) { this.sobre = i; this.desenhar(); } });
    this.tela.addEventListener('pointerleave', () => { this.sobre = -1; this.desenhar(); });
    this.tela.addEventListener('click', (e) => { const i = achar(e as PointerEvent); if (i >= 0) { this.escolhido = i; this.desenhar(); this.aoEscolher(i); } });
    new ResizeObserver(() => this.desenhar()).observe(this.tela);
  }

  mostrar(r: Rastro): void {
    this.r = r;
    this.escolhido = r.destaque;
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.urls = [r.parado, r.animado].map((s) => URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' })));
    this.caixa.style.setProperty('--prop', `${r.w} / ${r.h}`);
    this.caixa.classList.toggle('estreito', r.w < 900);
    this.parado.src = this.urls[0];
    this.animado.src = this.urls[1];
    this.animado.alt = /<title>([^<]*)/.exec(r.animado)?.[1].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') ?? '';
  }

  /** null = desligado: só o card pronto. */
  irPara(etapa: IdEtapa | null): void {
    const antes = this.etapa;
    this.etapa = etapa;
    this.caixa.dataset.etapa = etapa ?? '';
    if (etapa === 'animacao' && antes !== etapa) {      // recomeça a animação do zero
      URL.revokeObjectURL(this.urls[1]);
      this.urls[1] = URL.createObjectURL(new Blob([this.r.animado], { type: 'image/svg+xml' }));
      this.animado.src = this.urls[1];
    }
    const alvo = etapa === 'dados' ? 0 : 2;
    cancelAnimationFrame(this.quadro);
    if (!etapa) { this.desenhar(); return; }
    if (etapa === 'dados' && antes !== 'posicoes') this.fase = 0;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.fase = alvo;
    const de = this.fase, dur = Math.abs(alvo - de) * 950 || 1, t0 = performance.now();
    const andar = (t: number) => {
      this.fase = de + (alvo - de) * limite((t - t0) / dur);
      this.desenhar();
      if (this.fase !== alvo) this.quadro = requestAnimationFrame(andar);
    };
    this.quadro = requestAnimationFrame(andar);
  }

  private onde(m: Marca, k: number, n: number): [number, number, number] {
    if (!m.lugar) return [...m.lista, 0];
    const t = suave(limite(this.fase * 1.35 - (k / n) * 0.35));
    const h = suave(limite((this.fase - 1) * 1.35 - (k / n) * 0.35)) * (m.altura ?? 0);
    return [m.lista[0] + (m.lugar[0] - m.lista[0]) * t, m.lista[1] + (m.lugar[1] - m.lista[1]) * t, h];
  }

  private perto(x: number, y: number): number {
    let melhor = -1, dist = 34 ** 2;
    this.r.marcas.forEach((m, k) => {
      if (!m.lugar && this.etapa !== 'dados') return;
      const [a, b, h] = this.onde(m, k, this.r.marcas.length);
      const nome = m.texto && !m.altura && this.etapa === 'dados' ? Math.min(Math.max(x - a, 0), m.texto.length * 9) : 0;
      const dy = y < b ? Math.max(0, b - h - y) : y - b;
      const d = (x - a - nome) ** 2 + dy ** 2;
      if (d < dist) { dist = d; melhor = m.i; }
    });
    return melhor;
  }

  private desenhar(): void {
    const c = this.tela, g = c.getContext('2d')!;
    const L = c.clientWidth, dpr = Math.min(2, devicePixelRatio || 1);
    if (!this.r || !this.etapa || !L) return;
    const e = (L * dpr) / this.r.w;
    c.width = L * dpr;
    c.height = Math.round(this.r.h * e);
    g.scale(e, e);
    const px = this.r.w / L;                    // 1 pixel da tela, na medida do desenho
    const { marcas } = this.r, n = marcas.length, crua = this.etapa === 'dados' || this.etapa === 'posicoes';
    if (crua) {
      const pontos = marcas[0]?.texto === '', numeros = marcas.some((m) => m.altura !== undefined);
      const sumir = limite(this.fase);
      g.textBaseline = 'middle';
      if (sumir > 0) {          // linhas de construção, só na etapa de posições
        g.globalAlpha = sumir;
        g.strokeStyle = '#4d5254';
        g.lineWidth = Math.max(1, px);
        for (const d of this.r.guias) g.stroke(new Path2D(d));
      }
      marcas.forEach((m, k) => {
        const [x, y, h] = this.onde(m, k, n), alvo = m.i === this.escolhido;
        g.globalAlpha = m.lugar ? 1 : 1 - sumir;
        if (pontos) {
          g.fillStyle = m.cor!;
          g.beginPath(); g.arc(x, y, 4 + ((m.raio ?? 4) - 4) * sumir, 0, 7); g.fill();
        } else if (numeros) {
          const zero = m.texto === '0';
          if (this.fase < 1) {
            g.globalAlpha = (zero ? 0.4 : 1) * (1 - sumir);
            g.fillStyle = alvo ? AMARELO : '#e9e8e2';
            g.font = `500 ${m.tam}px "JetBrains Mono", monospace`;
            g.textAlign = 'center';
            g.fillText(m.texto, x, y);
          }
          if (!m.lugar) return;
          g.globalAlpha = sumir * (zero ? 0.45 : 1);
          g.fillStyle = g.strokeStyle = alvo ? AMARELO : '#e9e8e2';
          g.lineWidth = alvo ? 3 : 1;
          if (h) { g.globalAlpha *= alvo ? 1 : 0.62; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - h); g.stroke(); g.globalAlpha = 1; g.fillRect(x - 2.2, y - 0.8, 4.4, 1.6); }
          g.beginPath(); g.arc(x, y - h, Math.max(alvo ? 4.5 : 0, m.raio ?? 2), 0, 7); g.fill();
        } else {
          g.textAlign = 'left';
          g.font = `500 ${m.tam}px "JetBrains Mono", monospace`;
          g.fillStyle = alvo ? AMARELO : m.lugar ? '#e9e8e2' : '#a3a6a6';
          if (m.lugar) { g.globalAlpha = 1; g.fillStyle = m.cor!; g.beginPath(); g.arc(x - 12 * (1 - sumir), y, 5 + sumir * 4, 0, 7); g.fill(); g.fillStyle = alvo ? AMARELO : '#e9e8e2'; g.globalAlpha = 1 - sumir * (alvo ? 0 : 1); }
          if (g.globalAlpha > 0.02) g.fillText(m.texto, x + sumir * 16, y - sumir * 16);
        }
      });
      g.globalAlpha = 1;
    }
    // A mira: o dado escolhido e o que está sob o ponteiro
    const mira = (i: number, cor: string) => {
      const k = marcas.findIndex((m) => m.i === i), m = marcas[k];
      if (!m || (!m.lugar && this.etapa !== 'dados')) return;
      const [x0c, y, h] = this.onde(m, k, n), x = m.cor && m.texto && this.etapa === 'dados' ? x0c - 12 : x0c, f = crua ? (m.cor && m.texto && this.etapa === 'dados' ? 11 : 15) : 17, y0 = y - h - f, y1 = y + f, q = 7;
      const x0 = x - f, x1 = x + f;
      const riscar = (grosso: number, c2: string) => {
        g.strokeStyle = c2; g.lineWidth = grosso; g.beginPath();
        for (const [a, b, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { g.moveTo(a + q * sx, b); g.lineTo(a, b); g.lineTo(a, b + q * sy); }
        g.stroke();
      };
      riscar(Math.max(5, 5 * px), '#101112');
      riscar(Math.max(2.5, 2.5 * px), cor);
    };
    if (this.sobre >= 0 && this.sobre !== this.escolhido) mira(this.sobre, '#ffffff');
    mira(this.escolhido, AMARELO);
  }
}
