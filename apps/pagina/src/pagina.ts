import '@fontsource/overpass/latin-400.css';
import '@fontsource/overpass/latin-600.css';
import '@fontsource/overpass/latin-800.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import 'por-dentro/estilo.css';
import './pagina.css';
import { coletar, ErroColeta, lerLogin, pontilhar } from 'perfil-vivo-coleta';
import { arquivos, CARDS as MOTOR, codigoReadme, LADO_FOTO, numero, rastrear, TEMAS, workflow, type IdCard, type IdCor, type IdEtapa, type IdFoto, type Idioma, type IdTema, type Perfil, type Rastro, type Receita } from 'perfil-vivo-motor';
import { PorDentro } from 'por-dentro';
import exemplo from './exemplo.json';
import { Palco } from './palco.ts';
import { zipar } from './zip.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const CARDS: [IdCard, string][] = [['mar', 'Mar'], ['cidade', 'Cidade'], ['disco', 'Disco'], ['album', 'Álbum'], ['retrato', 'Retrato'], ['metro', 'Metrô']];

let perfil = exemplo as unknown as Perfil;
let card: IdCard = 'mar';
let cor: IdCor = 'porto';
let foto: IdFoto = 'vitral';
/** O movimento escolhido em cada card. */
const movimento = Object.fromEntries(CARDS.map(([id]) => [id, MOTOR[id].movimentos[0]])) as Record<IdCard, string>;
let tema: IdTema = 'noite';
let celular = matchMedia('(max-width: 600px)').matches;
let idioma: Idioma = 'pt';
let rastro: Rastro;
const levar = new Set<IdCard>(CARDS.map(([id]) => id));

// ─── Por dentro ──────────────────────────────────────────────────────────────

const palco = new Palco($('palco'));
const dentro = new PorDentro({
  interruptor: $('interruptor'), painel: $('painel'), ritmo: [1900, 2500, 1700],
  dica: 'Escolha outro ponto do desenho para seguir outro dado.',
  aoLigar: (ligado) => { if (ligado) rodar(); else palco.irPara(null); },
  aoMudar: (id) => palco.irPara(id as IdEtapa),
});
const n = (v: number, um: string, varios: string) => `${numero(v, 'pt')} ${v === 1 ? um : varios}`;
const ETAPAS: Record<IdCard, Record<IdEtapa, [unidade: (v: number) => string, resumo: string]>> = {
  mar: {
    dados: [(v) => n(v, 'dia', 'dias'), 'Chega uma lista com um número por dia. Aqui ela ganha semana, dia da semana, recorde, sequência e a soma de cada semana.'],
    posicoes: [(v) => n(v, 'peixe', 'peixes'), 'Cada dia com contribuição vira um peixe na coluna da sua semana. A soma da semana levanta a onda, em raiz quadrada, para a maior não achatar o resto.'],
    formas: [(v) => n(v, 'peça', 'peças'), 'O peixe é desenhado uma vez só e repetido com tamanho e cor diferentes. O dia recorde vira a baleia. Ainda está tudo parado.'],
    animacao: [(v) => n(v, 'animação', 'animações'), 'Só CSS e SMIL, que o GitHub aceita dentro de imagem. O barco segue a média das ondas vizinhas, senão cairia em cada vale.'],
  },
  cidade: {
    dados: [(v) => n(v, 'dia', 'dias'), 'Chega uma lista com um número por dia. Aqui ela ganha semana, dia da semana, nível, recorde e sequência.'],
    posicoes: [(v) => n(v, 'lote', 'lotes'), 'Cada dia vira um lote no chão inclinado. A altura é a raiz quadrada das contribuições, para o recorde não achatar o resto.'],
    formas: [(v) => n(v, 'peça', 'peças'), 'Cada lote vira praça ou prédio, com três faces e janelas, pintado de trás para a frente. Ainda está tudo parado.'],
    animacao: [(v) => n(v, 'animação', 'animações'), 'Os prédios sobem semana a semana, e luzes e carros ficam em laço. Fogos e neve são peças a mais por cima da mesma cidade.'],
  },
  retrato: {
    dados: [(v) => n(v, 'ponto', 'pontos'), 'A foto vira 1.024 pontos. O motor reduz tudo a 20 cores e tira delas a cor de destaque do card.'],
    posicoes: [(v) => n(v, 'ponto', 'pontos'), 'A fila é quebrada em 32 linhas de 32 pontos. A ficha ao lado se ajusta à quantidade de informação que a pessoa tem.'],
    formas: [(v) => n(v, 'peça', 'peças'), 'Pontos vizinhos da mesma cor viram um traço só, picotado. As letras também são traços, por isso não há fonte para carregar.'],
    animacao: [(v) => n(v, 'animação', 'animações'), 'Cada linha da foto se move sozinha: sintoniza como TV antiga, cai e empilha, ou acende quando o feixe passa.'],
  },
  disco: {
    dados: [(v) => n(v, 'dia', 'dias'), 'Os dias são separados em faixas, uma por mês, e cada faixa ganha a soma das contribuições.'],
    posicoes: [(v) => n(v, 'sulco', 'sulcos'), 'O dia do ano vira ângulo e o número de contribuições vira distância do centro. Uma volta completa é o ano inteiro.'],
    formas: [(v) => n(v, 'peça', 'peças'), 'Um traço por dia, na cor do mês, mais o selo, o braço e a lista de faixas. As letras também são traços, por isso não há fonte para carregar.'],
    animacao: [(v) => n(v, 'animação', 'animações'), 'O disco gira num grupo só. Em Tocar, a lista acende o mês que está passando embaixo da agulha.'],
  },
  album: {
    dados: [(v) => n(v, 'ponto', 'pontos'), 'A foto chega como uma fila de cores. O motor calcula o quanto cada ponto é escuro e escolhe os seis números que a pessoa tem para mostrar. Na tela, um ponto para cada quatro.'],
    posicoes: [(v) => n(v, 'ponto', 'pontos'), 'A fila é quebrada em 32 linhas de 32 pontos dentro da figurinha grande, e cada número ganha uma vaga na página, um pouco torta.'],
    formas: [(v) => n(v, 'peça', 'peças'), ''],
    animacao: [(v) => n(v, 'animação', 'animações'), 'A foto aparece do jeito da técnica: o vitral encaixa, o bordado avança ponto a ponto. As figurinhas colam, viram ou brilham.'],
  },
  metro: {
    dados: [(v) => n(v, 'projeto', 'projetos'), 'Os projetos são agrupados por linguagem. Ficam as linguagens com mais projetos e, em cada uma, os de mais estrelas. Em cinza, os que ficaram de fora.'],
    posicoes: [(v) => n(v, 'estação', 'estações'), 'O tempo estica onde há muito projeto. A linha mais antiga sai por fora, o que evita cruzamento, e nome que encostaria em outro é retirado.'],
    formas: [(v) => n(v, 'peça', 'peças'), 'Linhas, estações, nomes e placas. Trecho pontilhado é linguagem sem movimento há mais de um ano.'],
    animacao: [(v) => n(v, 'animação', 'animações'), 'As linhas se desenham a partir da estação central, as estações abrem na ordem do tempo e os trens vão e voltam. Em Obra, a escavação anda no mesmo passo em todas as linhas.'],
  },
};
/** No álbum, o que a etapa de formas faz depende da técnica da foto. */
const TECNICAS: Record<IdFoto, { nome: string; formas: string }> = {
  vitral: { nome: 'Vitral', formas: 'Uma rede de cacos cobre a foto. Cada ponta procura, em volta dela, onde a cor muda mais, e assim a rede acompanha o rosto. O caco recebe a cor média do seu pedaço.' },
  cartaz: { nome: 'Cartaz', formas: 'O motor acha por onde passam três limites de escuro, como as curvas de nível de um mapa. Cada limite vira um contorno liso de uma cor só, do mais claro ao mais escuro.' },
  reticula: { nome: 'Retícula', formas: 'Quanto mais escuro, maior o ponto, com linhas alternadas deslocadas, como na gráfica. Pontos do mesmo tamanho viram um traço único, o que deixa o arquivo pequeno.' },
  gravura: { nome: 'Gravura', formas: 'Sessenta e quatro linhas atravessam a foto, todas com a mesma onda. Cada uma engrossa onde a foto é escura e afina onde é clara, como o rosto numa cédula.' },
  bordado: { nome: 'Bordado', formas: 'As cores são reduzidas a 18 linhas de bordar. Cada ponto vira um ponto-cruz, e os da mesma cor numa fileira viram um traço único.' },
};
const resumoDe = (id: IdEtapa): string => (card === 'album' && id === 'formas' ? TECNICAS[foto].formas : ETAPAS[card][id][1]);
const NOMES: Record<IdEtapa, string> = { dados: 'Dados', posicoes: 'Posições', formas: 'Formas', animacao: 'Animação' };

function seguir(i: number): void {
  const p = rastro.seguir(i);
  dentro.seguir({ titulo: p.titulo, passos: { dados: p.dado, posicoes: p.posicao, formas: p.forma, animacao: p.animacao } });
}
palco.aoEscolher = seguir;

// ─── Desenho ─────────────────────────────────────────────────────────────────

/** Com o painel fechado roda uma vez só; aberto, repete para medir direito. */
function rodar(): void {
  rastro = rastrear(card, perfil, { tema, cor, movimento: movimento[card], foto, celular, idioma }, dentro.ligado ? 15 : 1);
  palco.mostrar(rastro);
  dentro.medir(rastro.etapas.map((e) => {
    const [unidade] = ETAPAS[card][e.id];
    return { id: e.id, nome: NOMES[e.id], resumo: resumoDe(e.id), ms: e.ms, bytes: e.bytes, itens: unidade(e.itens) };
  }));
  seguir(rastro.destaque);
}

function desenhar(): void {
  rodar();
  if (dentro.ligado) dentro.apresentar(); else palco.irPara(null);
  escreverCodigo();
}

function grupo<T extends string>(id: string, itens: [T, string][], atual: () => T, mudar: (v: T) => void, depois: () => void = desenhar): void {
  const pintar = () => [...$(id).children].forEach((b, i) => b.setAttribute('aria-pressed', String(itens[i][0] === atual())));
  $(id).append(...itens.map(([v, nome]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = nome;
    b.addEventListener('click', () => { mudar(v); pintar(); depois(); });
    return b;
  }));
  pintar();
}
const MOVIMENTOS: Record<string, string> = {
  transito: 'Trânsito', fogos: 'Fogos', neve: 'Neve', sintonizar: 'Sintonizar', montar: 'Montar', varrer: 'Varrer',
  navegar: 'Navegar', tempestade: 'Tempestade', mergulho: 'Mergulho', tocar: 'Tocar', equalizador: 'Equalizador', arranhar: 'Arranhar',
  colar: 'Colar', virar: 'Virar', brilho: 'Brilho', trens: 'Trens', rush: 'Hora do rush', obra: 'Obra',
};
/** Cada card tem os seus movimentos, então esse grupo é refeito quando o card muda. */
function pintarMovimentos(): void {
  $('movimento').replaceChildren();
  $('caixa-foto').hidden = card !== 'album';
  grupo('movimento', MOTOR[card].movimentos.map((m): [string, string] => [m, MOVIMENTOS[m] ?? m]), () => movimento[card], (v) => { movimento[card] = v; });
}
grupo('cards', CARDS, () => card, (v) => { card = v; pintarMovimentos(); });
pintarMovimentos();
grupo('foto', (Object.keys(TECNICAS) as IdFoto[]).map((t): [IdFoto, string] => [t, TECNICAS[t].nome]), () => foto, (v) => { foto = v; });
const CORES: [IdCor, string][] = [['porto', 'Porto'], ['mata', 'Mata'], ['uva', 'Uva'], ['tijolo', 'Tijolo'], ['asfalto', 'Asfalto'], ['jornal', 'Jornal']];
grupo('cor', CORES, () => cor, (v) => { cor = v; pintarAmostras(); });
function pintarAmostras(): void {
  [...$('cor').children].forEach((b, i) => {
    const a = b.querySelector<HTMLElement>('.amostra') ?? b.insertBefore(document.createElement('span'), b.firstChild), t = TEMAS[CORES[i][0]][tema];
    a.className = 'amostra';
    a.style.background = `linear-gradient(90deg, ${t.fundo} 50%, ${t.destaque} 50%)`;
  });
}
grupo('tema', [['noite', 'Noite'], ['dia', 'Dia']], () => tema, (v) => { tema = v; pintarAmostras(); });
pintarAmostras();
grupo('tela', [['pc', 'Computador'], ['cel', 'Celular']], () => (celular ? 'cel' : 'pc'), (v) => { celular = v === 'cel'; });
grupo('idioma', [['pt', 'Português'], ['en', 'English']], () => idioma, (v) => { idioma = v; });

// ─── Levar para o README ─────────────────────────────────────────────────────

/** Endereço da Action. Muda junto com o nome do projeto. */
const ACAO = 'Lucass-hsa1/perfil-vivo@v1';
type Arquivo = 'readme' | 'diario';
let vendo: Arquivo = 'readme';

const receita = (): Receita => ({
  cards: CARDS.filter(([id]) => levar.has(id)).map(([id]) => ({ id, movimento: movimento[id] })),
  cor, foto, idioma, pasta: 'assets', temas: $<HTMLInputElement>('ambos').checked ? ['dia', 'noite'] : [tema],
});
const codigo = (): string => (vendo === 'readme' ? codigoReadme(perfil, receita()) : workflow(receita(), ACAO));
const AJUDA: Record<Arquivo, string> = {
  readme: 'Ponha a pasta <code>assets</code> no repositório do seu perfil, que é o que tem o seu nome de usuário, e cole este código no <code>README.md</code>.',
  diario: 'Com este arquivo em <code>.github/workflows/perfil-vivo.yml</code>, o GitHub redesenha os cards todo dia com os números novos. Para não esperar, abra a aba Actions do repositório e aperte Run workflow.',
};
function escreverCodigo(): void {
  $('codigo').textContent = levar.size ? codigo() : 'Escolha pelo menos um card.';
  $('ajuda').innerHTML = AJUDA[vendo];
  for (const b of ['baixar', 'copiar']) $<HTMLButtonElement>(b).disabled = !levar.size;
}
$('escolha').append(...CARDS.map(([id, nome]) => {
  const l = document.createElement('label');
  l.className = 'caixa';
  const c = document.createElement('input');
  c.type = 'checkbox';
  c.checked = true;
  c.addEventListener('change', () => { if (c.checked) levar.add(id); else levar.delete(id); escreverCodigo(); });
  const s = document.createElement('span');
  s.textContent = nome;
  l.append(c, s);
  return l;
}));
grupo<Arquivo>('arquivo', [['readme', 'README.md'], ['diario', 'Atualizar todo dia']], () => vendo, (v) => { vendo = v; }, escreverCodigo);
$('ambos').addEventListener('change', escreverCodigo);
const avisar = (b: HTMLElement, texto: string) => {
  const antes = b.dataset.texto ?? (b.dataset.texto = b.textContent!);
  b.textContent = texto;
  setTimeout(() => { b.textContent = antes; }, 1800);
};
$('copiar').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(codigo()); avisar($('copiar'), 'Código copiado'); } catch {
    getSelection()!.selectAllChildren($('codigo'));
    avisar($('copiar'), 'Use Ctrl+C');
  }
});
$('baixar').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(zipar([
    ...arquivos(perfil, receita()),
    { nome: 'codigo-do-readme.md', texto: codigoReadme(perfil, receita()) + '\n' },
    { nome: '.github/workflows/perfil-vivo.yml', texto: workflow(receita(), ACAO) },
  ]));
  a.download = `perfil-vivo-${perfil.login}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  avisar($('baixar'), 'Baixado');
});

// ─── Busca ───────────────────────────────────────────────────────────────────

const HORA = 36e5;
const guardados = {
  ler(login: string, validade = HORA): Perfil | null {
    try { const g = JSON.parse(localStorage.getItem('pv2:' + login.toLowerCase()) ?? 'null'); return g && Date.now() - g.em < validade ? g.perfil : null; } catch { return null; }
  },
  por(p: Perfil) { try { localStorage.setItem('pv2:' + p.login.toLowerCase(), JSON.stringify({ em: Date.now(), perfil: p })); } catch { /* sem espaço: segue sem guardar */ } },
};

async function abrirFoto(url: string): Promise<string | undefined> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url + (url.includes('?') ? '&' : '?') + 's=128';
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, 128, 128);
    return pontilhar(g.getImageData(0, 0, 128, 128).data, 128, LADO_FOTO);
  } catch { return undefined; }     // sem foto, o motor desenha um bicho a partir do login
}

const estado = (texto: string, erro = false) => { $('estado').textContent = texto; $('estado').classList.toggle('erro', erro); $('login').setAttribute('aria-invalid', String(erro)); };
let pedido = 0;

async function buscar(entrada: string): Promise<void> {
  const eu = ++pedido, botao = document.querySelector<HTMLButtonElement>('#busca button')!;
  try {
    const login = lerLogin(entrada);
    $<HTMLInputElement>('login').value = login;
    let p = guardados.ler(login);
    if (!p) {
      estado(`Lendo o perfil de ${login}…`);
      botao.disabled = true;
      const r = await coletar(login, { calendario: 'api-aberta' });
      p = { ...r.perfil, foto: await abrirFoto(r.fotoUrl) };
      guardados.por(p);
    }
    if (eu !== pedido) return;
    perfil = p;
    estado('');
    history.replaceState(null, '', `?u=${encodeURIComponent(p.login)}`);
    desenhar();
  } catch (e) {
    if (eu !== pedido) return;
    const velho = e instanceof ErroColeta && e.motivo === 'limite' ? guardados.ler(entrada.trim(), Infinity) : null;
    if (velho) { perfil = velho; estado('O limite de consultas do GitHub acabou. Este é o último desenho guardado aqui.'); desenhar(); return; }
    if (!(e instanceof ErroColeta)) console.error(e);
    const volta = e instanceof ErroColeta && e.voltaEm ? ` Tente de novo depois das ${e.voltaEm.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` : '';
    estado((e instanceof ErroColeta ? e.message : 'Algo deu errado ao desenhar.') + volta, true);
  } finally {
    if (eu === pedido) botao.disabled = false;
  }
}

$('busca').addEventListener('submit', (e) => { e.preventDefault(); void buscar($<HTMLInputElement>('login').value); });
$('login').addEventListener('focus', () => $<HTMLInputElement>('login').select());

const pedidoNaUrl = new URLSearchParams(location.search).get('u');
$<HTMLInputElement>('login').value = pedidoNaUrl ?? perfil.login;
estado(pedidoNaUrl ? '' : 'Este é um exemplo. Troque pelo seu usuário.');
desenhar();
if (pedidoNaUrl) void buscar(pedidoNaUrl);
