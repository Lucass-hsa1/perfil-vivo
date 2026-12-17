// "Por dentro": o painel que abre a tampa de um projeto e mostra o que o código está fazendo.
//
// Três partes, sempre iguais:
//   1. Interruptor: liga e desliga. Ligado, a página escurece e tudo que é amarelo é a máquina falando.
//   2. Régua: uma casa por etapa do código, com tempo, tamanho e quantidade medidos na hora.
//   3. Siga um dado: o mesmo item (um dia, um quadro, um pedido) como ele é em cada etapa.
//
// O painel não conhece o projeto: quem usa manda as etapas medidas, os passos do dado e troca o próprio palco.

export interface EtapaPainel { id: string; nome: string; resumo: string; ms: number; bytes: number; itens: string }
export interface DadoSeguido { titulo: string; passos: Record<string, string> }
export interface OpcoesPorDentro {
  /** Onde fica o botão que liga. */
  interruptor: HTMLElement;
  /** Onde a régua e o dado seguido aparecem. Fica escondido enquanto está desligado. */
  painel: HTMLElement;
  aoLigar?(ligado: boolean): void;
  aoMudar(etapa: string, indice: number): void;
  /** Frase curta que ensina a escolher outro dado. */
  dica: string;
  /** Tempo de cada etapa na apresentação automática, em milissegundos. */
  ritmo?: number[];
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe = '', texto = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto) e.textContent = texto;
  return e;
};
export const tempo = (ms: number): string => ms < 0.01 ? '< 0,01 ms' : `${ms < 10 ? ms.toFixed(2).replace('.', ',') : Math.round(ms)} ms`;
export const tamanho = (b: number): string => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(b < 102400 ? 1 : 0).replace('.', ',')} KB`);

export class PorDentro {
  ligado = false;
  atual = 0;
  private o: OpcoesPorDentro;
  private etapas: EtapaPainel[] = [];
  private botao = el('button', 'pd-interruptor');
  private regua = el('div', 'pd-regua');
  private seguido = el('section', 'pd-seguido');
  private titulo = el('h2', 'pd-titulo');
  private resumo = el('p', 'pd-resumo');
  private passos = el('div', 'pd-passos');
  private relogio = 0;

  constructor(o: OpcoesPorDentro) {
    this.o = o;
    this.botao.type = 'button';
    this.botao.setAttribute('role', 'switch');
    this.botao.setAttribute('aria-checked', 'false');
    this.botao.append(el('span', 'pd-nome', 'Por dentro'), el('span', 'pd-chave'));
    this.botao.addEventListener('click', () => this.ligar(!this.ligado));
    o.interruptor.append(this.botao);

    this.regua.setAttribute('role', 'tablist');
    this.regua.setAttribute('aria-label', 'Etapas do código');
    this.regua.addEventListener('keydown', (e) => {
      const passo = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!passo) return;
      e.preventDefault();
      this.escolher((this.atual + passo + this.etapas.length) % this.etapas.length);
      (this.regua.children[this.atual] as HTMLElement).focus();
    });
    const cab = el('div', 'pd-cab');
    cab.append(this.titulo, el('p', 'pd-dica', o.dica));
    this.seguido.append(cab, this.passos);
    o.painel.classList.add('pd');
    o.painel.hidden = true;
    o.painel.append(this.regua, this.resumo, this.seguido);
  }

  ligar(ligado: boolean): void {
    this.ligado = ligado;
    this.botao.setAttribute('aria-checked', String(ligado));
    document.documentElement.classList.toggle('por-dentro', ligado);
    this.o.painel.hidden = !ligado;
    clearTimeout(this.relogio);
    this.o.aoLigar?.(ligado);
    if (ligado) this.apresentar();
  }

  /** Passa pelas etapas sozinho e para na última. Qualquer clique na régua interrompe. */
  apresentar(de = 0): void {
    clearTimeout(this.relogio);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { this.mudar(this.etapas.length - 1); return; }
    this.mudar(de);
    if (de < this.etapas.length - 1) this.relogio = window.setTimeout(() => this.apresentar(de + 1), this.o.ritmo?.[de] ?? 1800);
  }

  escolher(i: number): void {
    clearTimeout(this.relogio);
    this.mudar(i);
  }

  private mudar(i: number): void {
    this.atual = i;
    [...this.regua.children].forEach((c, k) => {
      c.setAttribute('aria-selected', String(k === i));
      (c as HTMLElement).tabIndex = k === i ? 0 : -1;
      c.classList.toggle('pd-passou', k < i);
    });
    [...this.passos.children].forEach((c, k) => c.classList.toggle('pd-agora', k === i));
    this.resumo.textContent = this.etapas[i]?.resumo ?? '';
    if (this.etapas[i]) this.o.aoMudar(this.etapas[i].id, i);
  }

  /** Recebe as medidas. Chame de novo sempre que o projeto rodar outra vez. */
  medir(etapas: EtapaPainel[]): void {
    this.etapas = etapas;
    const maiorMs = Math.max(...etapas.map((e) => e.ms), 1e-6), maiorB = Math.max(...etapas.map((e) => e.bytes), 1);
    this.regua.replaceChildren(...etapas.map((e, i) => {
      const b = el('button', 'pd-etapa');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      const medida = (classe: string, texto: string, parte: number) => {
        const m = el('span', `pd-medida ${classe}`);
        const barra = el('i');
        barra.style.setProperty('--parte', String(Math.max(0.02, parte)));
        m.append(el('b', '', texto), barra);
        return m;
      };
      b.append(el('span', 'pd-etapa-nome', e.nome), medida('pd-ms', tempo(e.ms), e.ms / maiorMs), medida('pd-kb', tamanho(e.bytes), e.bytes / maiorB), el('span', 'pd-itens', e.itens));
      b.addEventListener('click', () => this.escolher(i));
      return b;
    }));
    this.atual = Math.min(this.atual, etapas.length - 1);
  }

  seguir(d: DadoSeguido): void {
    this.titulo.textContent = d.titulo;
    this.passos.replaceChildren(...this.etapas.map((e, i) => {
      const c = el('div', 'pd-passo' + (i === this.atual ? ' pd-agora' : ''));
      const pre = el('pre');
      pre.tabIndex = 0;
      pre.setAttribute('aria-label', `${d.titulo} em ${e.nome}`);
      pre.append(d.passos[e.id] ? colorir(d.passos[e.id]) : el('em', '', 'ficou de fora'));
      c.append(el('h3', '', e.nome), pre);
      return c;
    }));
  }
}

/** Destaca números e textos de JSON e SVG. Monta nós de texto: nada do que entra vira HTML. */
function colorir(codigo: string): DocumentFragment {
  const f = document.createDocumentFragment();
  const legivel = codigo.startsWith('<') ? codigo.replace(/></g, '>\n<') : codigo.replace(/^\{|\}$/g, '').replace(/,(?=")/g, '\n');
  for (const m of legivel.matchAll(/(#[\da-z]+|(?:class|id)="[^"]*")|(-?\.?\d[\d.]*(?:ms|s\b)?)|[^#\d.\-ci]+|[^]/g)) f.append(m[2] ? el('b', '', m[2]) : document.createTextNode(m[0]));
  return f;
}
