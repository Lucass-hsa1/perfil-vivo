import { createRequire } from "node:module";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
// \0rolldown/runtime.js
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod, mod.exports), cb = null), mod.exports);
var __copyProps = (to, from, except, desc) => {
	if (from && typeof from === "object" || typeof from === "function") {
		for (let key of __getOwnPropNames(from)) if (!__hasOwnProp.call(to, key) && key !== except) {
			desc = __getOwnPropDesc(from, key);
			__defProp(to, key, {
				get: desc && desc.get && !desc.configurable ? desc.get : () => from[key],
				enumerable: !desc || desc.enumerable
			});
		}
	}
	return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", {
	value: mod,
	enumerable: true
}) : target, mod));
var __require = /* #__PURE__ */ (() => createRequire(import.meta.url))();
// ../coleta/src/index.ts
var ErroColeta = class extends Error {
	motivo;
	/** Quando dá para tentar de novo (só no limite de requisições). */
	voltaEm;
	constructor(motivo, mensagem, voltaEm) {
		super(mensagem);
		this.motivo = motivo;
		this.voltaEm = voltaEm;
	}
};
/** Aceita "torvalds", "@torvalds" e "https://github.com/torvalds/linux". */
function lerLogin(entrada) {
	const login = entrada.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "").replace(/^@/, "").split(/[/?#]/)[0];
	if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(login)) throw new ErroColeta("invalido", "Usuário do GitHub tem só letras, números e hífen, até 39 caracteres.");
	return login;
}
async function pegar(url, o, cabecalhos = {}) {
	let r;
	try {
		r = await (o.fetch ?? fetch)(url, { headers: cabecalhos });
	} catch {
		throw new ErroColeta("rede", "Não deu para falar com o GitHub. Confira a conexão.");
	}
	if (r.status === 404) throw new ErroColeta("inexistente", "Esse usuário não existe no GitHub.");
	if (r.status === 429 || r.status === 403 && (r.headers.get("x-ratelimit-remaining") === "0" || r.headers.has("retry-after"))) {
		const reset = Number(r.headers.get("x-ratelimit-reset")), espera = Number(r.headers.get("retry-after"));
		throw new ErroColeta("limite", "O limite de consultas do GitHub acabou por enquanto.", reset ? /* @__PURE__ */ new Date(reset * 1e3) : new Date(Date.now() + (espera || 60) * 1e3));
	}
	if (!r.ok) throw new ErroColeta("rede", `O GitHub respondeu com erro ${r.status}.`);
	return r;
}
async function json(url, o) {
	const r = await pegar(url, o, {
		accept: "application/vnd.github+json",
		...o.token ? { authorization: `Bearer ${o.token}` } : {}
	});
	try {
		return await r.json();
	} catch {
		throw new ErroColeta("formato", "O GitHub respondeu num formato que eu não conheço.");
	}
}
/** Lê o calendário da página pública do perfil. */
function lerCalendario(html) {
	const datas = /* @__PURE__ */ new Map();
	for (const [td] of html.matchAll(/<td[^>]*data-date[^>]*>/g)) {
		const id = /\bid="([^"]+)"/.exec(td)?.[1], data = /data-date="(\d{4}-\d\d-\d\d)"/.exec(td)?.[1];
		if (id && data) datas.set(id, data);
	}
	const dias = [];
	for (const [, alvo, texto] of html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([^<]*)/g)) {
		const data = datas.get(alvo);
		if (data) dias.push([data, Number(/^\s*([\d,]+) contribution/.exec(texto)?.[1].replace(/,/g, "") ?? 0)]);
	}
	if (dias.length < 300) throw new ErroColeta("formato", "O calendário do GitHub mudou de formato.");
	return dias.sort((a, b) => a[0] < b[0] ? -1 : 1);
}
async function calendario(login, o) {
	if (o.calendario === "api-aberta") {
		const r = await (await pegar(`https://github-contributions-api.jogruber.de/v4/${login}?y=last`, o)).json();
		if (!Array.isArray(r?.contributions)) throw new ErroColeta("formato", "O calendário veio num formato que eu não conheço.");
		return r.contributions.map((c) => [String(c.date), Number(c.count) || 0]);
	}
	return lerCalendario(await (await pegar(`${o.site || "https://github.com"}/users/${login}/contributions`, o, { "accept-language": "en" })).text());
}
var paraRepo = (r) => ({
	nome: String(r.name),
	linguagem: r.language ?? null,
	estrelas: Number(r.stargazers_count) || 0,
	criadoEm: String(r.created_at).slice(0, 10),
	atualizadoEm: String(r.pushed_at ?? r.updated_at).slice(0, 10),
	copia: !!r.fork
});
/** Três consultas públicas: perfil, projetos e calendário. A foto vem à parte, porque abrir imagem depende do ambiente. */
async function coletar(entrada, o = {}) {
	const login = lerLogin(entrada);
	const API = o.api || "https://api.github.com";
	const u = await json(`${API}/users/${login}`, o);
	if (u.type !== "User") throw new ErroColeta("organizacao", "Isso é uma organização. O calendário de contribuições só existe em perfil de pessoa.");
	const listar = u.public_repos > 100 ? json(`${API}/search/repositories?q=user:${u.login}&sort=stars&per_page=100`, o).then((r) => r.items) : json(`${API}/users/${u.login}/repos?per_page=100&sort=pushed`, o);
	const [repos, dias] = await Promise.all([listar, calendario(u.login, o)]);
	const texto = (v) => typeof v === "string" && v.trim() ? v.trim() : void 0;
	return {
		fotoUrl: String(u.avatar_url),
		perfil: {
			login: u.login,
			nome: texto(u.name) ?? u.login,
			local: texto(u.location),
			empresa: texto(u.company),
			criadoEm: String(u.created_at).slice(0, 10),
			seguidores: Number(u.followers) || 0,
			repositorios: Number(u.public_repos) || 0,
			dias,
			repos: repos.map(paraRepo)
		}
	};
}
/** Reduz uma imagem RGBA quadrada para lado x lado pontos, pela média de cada bloco, sobre fundo branco. */
function pontilhar(rgba, larg, lado) {
	let out = "";
	for (let y = 0; y < lado; y++) for (let x = 0; x < lado; x++) {
		const x0 = Math.floor(x * larg / lado), x1 = Math.max(x0 + 1, Math.floor((x + 1) * larg / lado));
		const y0 = Math.floor(y * larg / lado), y1 = Math.max(y0 + 1, Math.floor((y + 1) * larg / lado));
		const s = [
			0,
			0,
			0
		];
		for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
			const k = (j * larg + i) * 4, a = rgba[k + 3] / 255;
			for (let c = 0; c < 3; c++) s[c] += rgba[k + c] * a + 255 * (1 - a);
		}
		const n = (x1 - x0) * (y1 - y0);
		out += s.map((v) => Math.round(v / n).toString(16).padStart(2, "0")).join("");
	}
	return out;
}
// ../motor/src/cor.ts
var ler = (hex) => [
	1,
	3,
	5
].map((i) => parseInt(hex.slice(i, i + 2), 16));
var escrever = (c) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
var misturar = (a, b, t) => {
	const [x, y] = [ler(a), ler(b)];
	return escrever(x.map((v, i) => v + (y[i] - v) * t));
};
var luz = (hex) => {
	const [r, g, b] = ler(hex).map((v) => v / 255 <= .04045 ? v / 255 / 12.92 : ((v / 255 + .055) / 1.055) ** 2.4);
	return .2126 * r + .7152 * g + .0722 * b;
};
/** Contraste da WCAG entre duas cores (1 a 21). */
var contraste = (a, b) => {
	const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p);
	return (x + .05) / (y + .05);
};
/** Puxa a cor na direção de `alvo` até dar para ler sobre `fundo`. */
function legivel(cor, fundo, alvo, minimo = 4.5) {
	for (let t = 0; t < 1; t += .08) {
		const c = misturar(cor, alvo, t);
		if (contraste(c, fundo) >= minimo) return c;
	}
	return alvo;
}
/** Distância aproximada entre cores como o olho vê (média ponderada do vermelho). */
function distancia(a, b) {
	const m = (a[0] + b[0]) / 2;
	const [r, g, z] = [
		a[0] - b[0],
		a[1] - b[1],
		a[2] - b[2]
	];
	return Math.sqrt((2 + m / 256) * r * r + 4 * g * g + (2 + (255 - m) / 256) * z * z);
}
var vivacidade = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b);
/** Reduz a foto a `n` cores: corta a caixa de cor mais espalhada ao meio até dar a conta (median cut). */
function reduzirCores(pontos, n) {
	let caixas = [pontos.map((_, i) => i)];
	const eixo = (caixa) => {
		let melhor = [0, -1];
		for (let c = 0; c < 3; c++) {
			let [a, b] = [255, 0];
			for (const i of caixa) {
				a = Math.min(a, pontos[i][c]);
				b = Math.max(b, pontos[i][c]);
			}
			if (b - a > melhor[1]) melhor = [c, b - a];
		}
		return melhor;
	};
	while (caixas.length < n) {
		let alvo = -1, maior = 0, canal = 0;
		caixas.forEach((c, i) => {
			const [k, e] = eixo(c);
			const peso = e * Math.sqrt(c.length);
			if (c.length > 1 && e > 0 && peso > maior) {
				maior = peso;
				alvo = i;
				canal = k;
			}
		});
		if (alvo < 0) break;
		const c = [...caixas[alvo]].sort((a, b) => pontos[a][canal] - pontos[b][canal] || a - b);
		caixas.splice(alvo, 1, c.slice(0, c.length >> 1), c.slice(c.length >> 1));
	}
	const medias = caixas.map((c) => [
		0,
		1,
		2
	].map((k) => c.reduce((s, i) => s + pontos[i][k], 0) / c.length));
	const indice = pontos.map((p) => {
		let m = 0;
		medias.forEach((q, i) => {
			if (distancia(p, q) < distancia(p, medias[m])) m = i;
		});
		return m;
	});
	return {
		paleta: medias.map(escrever),
		indice
	};
}
// ../motor/src/sorteio.ts
/** Sorteio repetível (mulberry32) com semente num texto. */
function sortear(semente) {
	let a = 0x811c9dc5;
	for (const c of semente) a = Math.imul(a ^ c.codePointAt(0), 16777619);
	return () => {
		a = a + 0x6d2b79f5 | 0;
		let t = Math.imul(a ^ a >>> 15, 1 | a);
		t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}
// ../motor/src/texto.ts
/** Tira o que o XML não aceita (controles, pares quebrados) e o que bagunça a direção do texto. */
function limpar(s) {
	return s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "").replace(/[\u0000-\u001F\u007F-\u009F​‎‏‪-‮⁠-⁩﻿￾￿]/g, " ").replace(/\s+/g, " ").trim();
}
var TROCAS = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	"\"": "&quot;",
	"'": "&#39;"
};
/** Todo texto que vem de fora passa por aqui antes de entrar no SVG. */
var escapar = (s) => limpar(s).replace(/[&<>"']/g, (c) => TROCAS[c]);
/** Número com separador de milhar. Feito à mão: o Intl muda de resultado entre navegador e Node. */
function numero(n, idioma) {
	return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, idioma === "pt" ? "." : ",");
}
/** 334155 vira "334 mil" ou "334k". Sempre arredonda para baixo. */
function curto(n, idioma) {
	const [mil, mi] = idioma === "pt" ? [" mil", " mi"] : ["k", "M"];
	const casa = (v) => {
		const d = Math.floor(v * 10) / 10;
		return (v >= 100 || d % 1 === 0 ? String(Math.floor(d)) : d.toFixed(1)).replace(".", idioma === "pt" ? "," : ".");
	};
	if (n >= 1e6) return casa(n / 1e6) + mi;
	if (n >= 1e4 || n >= 1e3 && idioma === "en") return casa(n / 1e3) + mil;
	return numero(n, idioma);
}
var MESES = {
	pt: [
		"jan",
		"fev",
		"mar",
		"abr",
		"mai",
		"jun",
		"jul",
		"ago",
		"set",
		"out",
		"nov",
		"dez"
	],
	en: [
		"Jan",
		"Feb",
		"Mar",
		"Apr",
		"May",
		"Jun",
		"Jul",
		"Aug",
		"Sep",
		"Oct",
		"Nov",
		"Dec"
	]
};
var mes = (iso, idioma) => MESES[idioma][Number(iso.slice(5, 7)) - 1];
var diaMes = (iso, idioma) => idioma === "pt" ? `${Number(iso.slice(8, 10))} de ${mes(iso, idioma)}` : `${mes(iso, idioma)} ${Number(iso.slice(8, 10))}`;
/** Dias desde 1970, em UTC. */
var dia = (iso) => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5);
/** Domingo = 0, como no calendário do GitHub. */
var diaDaSemana = (iso) => (dia(iso) + 4) % 7;
/** Uma casa decimal, sem zero à toa: o SVG fica bem menor. */
var n1 = (v) => {
	const r = Math.round(v * 10) / 10;
	return Object.is(r, -0) ? "0" : String(r).replace(/^(-?)0\./, "$1.");
};
var M = 64;
/** Sem foto, uma estampa simétrica a partir do login. */
function estampa(login) {
	const s = sortear("foto:" + login), c = M / 8, bloco = Array.from({ length: 8 }, () => Array.from({ length: 4 }, () => s() < .5));
	const cor = [
		60 + s() * 120,
		60 + s() * 120,
		60 + s() * 120
	];
	return Array.from({ length: M * M }, (_, i) => {
		const bx = Math.floor(i % M / c), by = Math.floor(i / M / c);
		return bloco[by][bx < 4 ? bx : 7 - bx] ? cor : [
			226,
			222,
			212
		];
	});
}
/** Quanto de tinta cada ponto leva. Metade vem da claridade e metade da posição na fila do mais claro ao mais escuro: foto escura não vira borrão. */
function pesar(pontos) {
	const luz = pontos.map(([r, g, b]) => .3 * r + .59 * g + .11 * b), ordem = [...luz].sort((a, b) => a - b);
	const min = ordem[Math.floor(ordem.length * .03)], max = ordem[Math.floor(ordem.length * .97)];
	const primeiro = /* @__PURE__ */ new Map(), ultimo = /* @__PURE__ */ new Map();
	ordem.forEach((l, k) => {
		if (!primeiro.has(l)) primeiro.set(l, k);
		ultimo.set(l, k);
	});
	return luz.map((l) => {
		return 1 - (Math.max(0, Math.min(1, (l - min) / Math.max(1, max - min))) + (primeiro.get(l) + ultimo.get(l)) / 2 / ordem.length) / 2;
	});
}
function lerFoto(perfil) {
	const finas = perfil.foto && new RegExp(`^[0-9a-fA-F]{${M * M * 6}}$`).test(perfil.foto) ? Array.from({ length: M * M }, (_, i) => ler("#" + perfil.foto.slice(i * 6, i * 6 + 6))) : estampa(perfil.login);
	const r = M / 32, grossas = Array.from({ length: 1024 }, (_, i) => {
		const x = i % 32 * r, y = Math.floor(i / 32) * r, s = [
			0,
			0,
			0
		];
		for (let b = 0; b < r; b++) for (let a = 0; a < r; a++) for (let c = 0; c < 3; c++) s[c] += finas[(y + b) * M + x + a][c] / (r * r);
		return s;
	});
	return {
		cores: grossas.map(escrever),
		tinta: pesar(grossas),
		coresFinas: finas,
		tintaFina: pesar(finas)
	};
}
/** Valor entre os pontos, por média dos quatro vizinhos. */
function entre(v, x, y) {
	const cx = Math.max(0, Math.min(M - 1, x - .5)), cy = Math.max(0, Math.min(M - 1, y - .5));
	const a = Math.floor(cx), b = Math.floor(cy), a1 = Math.min(M - 1, a + 1), b1 = Math.min(M - 1, b + 1), u = cx - a, w = cy - b;
	return (v[b * M + a] * (1 - u) + v[b * M + a1] * u) * (1 - w) + (v[b1 * M + a] * (1 - u) + v[b1 * M + a1] * u) * w;
}
/** Bolinhas de jornal: quanto mais escuro, maior. */
function reticula(f, x0, y0, lado, t) {
	const p = lado / 32, NIVEIS = 9, pecas = [];
	for (let y = 0; y < 32; y++) {
		const tam = /* @__PURE__ */ new Map(), desvio = y % 2 ? .25 : -.25;
		for (let x = 0; x < 32; x++) {
			const v = Math.round(f.tinta[y * 32 + x] * NIVEIS);
			if (v) tam.set(v, (tam.get(v) ?? "") + `M${n1(x0 + (x + .5 + desvio) * p)} ${n1(y0 + (y + .5) * p)}h0`);
		}
		pecas.push({
			ordem: y / 32,
			svg: `<g fill="none" stroke="${t.escura}" stroke-linecap="round">${[...tam].sort((a, b) => a[0] - b[0]).map(([v, d]) => `<path stroke-width="${n1(Math.sqrt(v / NIVEIS) * p * 1.02)}" d="${d}"/>`).join("")}</g>`
		});
	}
	return {
		fundo: t.destaque,
		pecas,
		pecaDe: (_, y) => y
	};
}
/** Gravura de cédula: linhas onduladas que engrossam no escuro. */
function gravura(f, x0, y0, lado, t) {
	const linhas = 64, p = lado / linhas, passos = 44, pecas = [];
	const onda = (x) => Math.sin(x * Math.PI * 5) * p * 1.5;
	const uma = (k) => {
		const cima = [], baixo = [];
		for (let i = 0; i <= passos; i++) {
			const u = i / passos, y = (k + .5) * p + onda(u), g = (.1 + .86 * entre(f.tintaFina, u * M, y / lado * M)) * p * .5;
			cima.push([x0 + u * lado, y0 + y - g]);
			baixo.push([x0 + u * lado, y0 + y + g]);
		}
		return `M${[...cima, ...baixo.reverse()].map(([a, b]) => `${n1(a)} ${n1(b)}`).join("L")}z`;
	};
	for (let y = 0; y < 32; y++) {
		const ks = [
			y * 2,
			y * 2 + 1,
			...y ? [] : [-2, -1],
			...y === 31 ? [linhas, 65] : []
		];
		pecas.push({
			ordem: y / 32,
			svg: `<g fill="${t.escura}"><path d="${ks.map(uma).join("")}"/></g>`
		});
	}
	return {
		fundo: misturar(t.papel, t.destaque, .22),
		pecas,
		pecaDe: (_, y) => y
	};
}
/** Contorno das áreas com valor acima de `corte` (marching squares), em laços fechados. */
function contornos(v, n, corte) {
	const prox = /* @__PURE__ */ new Map(), onde = /* @__PURE__ */ new Map();
	const borda = (x, y, lado) => {
		const [ax, ay, bx, by] = lado === 0 ? [
			x,
			y,
			x + 1,
			y
		] : lado === 1 ? [
			x + 1,
			y,
			x + 1,
			y + 1
		] : lado === 2 ? [
			x,
			y + 1,
			x + 1,
			y + 1
		] : [
			x,
			y,
			x,
			y + 1
		];
		const id = `${ax},${ay},${bx}`;
		if (!onde.has(id)) {
			const a = v(ax, ay), b = v(bx, by), u = (corte - a) / (b - a);
			onde.set(id, [ax + (bx - ax) * u, ay + (by - ay) * u]);
		}
		return id;
	};
	const CASOS = {
		1: [[3, 0]],
		2: [[0, 1]],
		3: [[3, 1]],
		4: [[1, 2]],
		5: [[3, 0], [1, 2]],
		6: [[0, 2]],
		7: [[3, 2]],
		8: [[2, 3]],
		9: [[2, 0]],
		10: [[0, 1], [2, 3]],
		11: [[2, 1]],
		12: [[1, 3]],
		13: [[1, 0]],
		14: [[0, 3]]
	};
	for (let y = -2; y <= n; y++) for (let x = -2; x <= n; x++) {
		const c = (v(x, y) > corte ? 1 : 0) | (v(x + 1, y) > corte ? 2 : 0) | (v(x + 1, y + 1) > corte ? 4 : 0) | (v(x, y + 1) > corte ? 8 : 0);
		for (const [de, ate] of CASOS[c] ?? []) prox.set(borda(x, y, de), borda(x, y, ate));
	}
	const lacos = [];
	while (prox.size) {
		const laco = [];
		let k = prox.keys().next().value;
		while (prox.has(k)) {
			laco.push(onde.get(k));
			const q = prox.get(k);
			prox.delete(k);
			k = q;
		}
		lacos.push(laco);
	}
	return lacos;
}
/** Cartaz: quatro tons chapados, com contorno liso. */
function cartaz(f, x0, y0, lado, t) {
	const liso = f.tintaFina.map((_, i) => {
		const x = i % M, y = Math.floor(i / M);
		let s = 0, w = 0;
		for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
			const q = (2 - Math.abs(a)) * (2 - Math.abs(b)), k = Math.max(0, Math.min(M - 1, y + b)) * M + Math.max(0, Math.min(M - 1, x + a));
			s += f.tintaFina[k] * q;
			w += q;
		}
		return s / w;
	});
	const v = (x, y) => x < -1 || y < -1 || x > M || y > M ? 0 : liso[Math.max(0, Math.min(M - 1, y)) * M + Math.max(0, Math.min(M - 1, x))];
	const c = lado / M, CORTES = [
		.3,
		.52,
		.74
	], cores = [
		t.apoio,
		misturar(t.destaque, t.escura, .15),
		t.escura
	];
	const ponto = ([a, b]) => [x0 + (a + .5) * c, y0 + (b + .5) * c];
	const pecas = CORTES.map((corte, k) => {
		const d = contornos(v, M, corte).filter((l) => l.length > 7).map((l) => {
			const ps = l.map(ponto), meio = (i) => {
				const a = ps[i % ps.length], b = ps[(i + 1) % ps.length];
				return `${n1((a[0] + b[0]) / 2)} ${n1((a[1] + b[1]) / 2)}`;
			};
			return `M${meio(0)}` + ps.map((_, i) => `Q${n1(ps[(i + 1) % ps.length][0])} ${n1(ps[(i + 1) % ps.length][1])} ${meio(i + 1)}`).join("") + "z";
		}).join("");
		return {
			ordem: k / 3,
			svg: `<g fill="${cores[k]}"><path fill-rule="evenodd" d="${d || "M0 0z"}"/></g>`
		};
	});
	return {
		fundo: misturar(t.papel, t.apoio, .28),
		pecas,
		pecaDe: (x, y) => Math.max(0, CORTES.filter((q) => liso[(y * 2 + 1) * M + x * 2 + 1] > q).length - 1)
	};
}
/** Bordado em ponto-cruz, com as cores da foto reduzidas a 18 linhas. */
function bordado(f, x0, y0, lado, t) {
	const p = lado / 32, g = p * .17, v = n1(p - 2 * g), { paleta, indice } = reduzirCores(f.cores.map(ler), 18), pecas = [];
	for (let y = 0; y < 32; y++) {
		const cor = /* @__PURE__ */ new Map();
		for (let x = 0; x < 32; x++) {
			const k = indice[y * 32 + x];
			cor.set(k, (cor.get(k) ?? "") + `M${n1(x0 + x * p + g)} ${n1(y0 + y * p + g)}l${v} ${v}m0-${v}l-${v} ${v}`);
		}
		pecas.push({
			ordem: y / 32,
			svg: `<g fill="none" stroke-width="${n1(p * .31)}" stroke-linecap="round">${[...cor].map(([k, d]) => `<path stroke="${paleta[k]}" d="${d}"/>`).join("")}</g>`
		});
	}
	return {
		fundo: misturar(t.papel, t.escura, .12),
		pecas,
		pecaDe: (_, y) => y
	};
}
/** Vitral: cacos triangulares com a cor da foto. As pontas dos cacos procuram onde a cor muda, então o chumbo segue o rosto. */
function vitral(f, x0, y0, lado, t) {
	const n = 19, c = M / n, s = sortear("vitral"), muda = (x, y) => Math.abs(entre(f.tintaFina, x + 1.2, y) - entre(f.tintaFina, x - 1.2, y)) + Math.abs(entre(f.tintaFina, x, y + 1.2) - entre(f.tintaFina, x, y - 1.2));
	const vs = Array.from({ length: 400 }, (_, i) => {
		const a = i % 20, b = Math.floor(i / 20);
		let melhor = [a * c, b * c], nota = -1;
		for (let k = 0; k < 9; k++) {
			const x = a === 0 || a === n ? a * c : (a + (s() - .5) * .72) * c, y = b === 0 || b === n ? b * c : (b + (s() - .5) * .72) * c, q = muda(x, y);
			if (q > nota) {
				nota = q;
				melhor = [x, y];
			}
		}
		return melhor;
	});
	const corEm = (x, y) => f.coresFinas[Math.min(M - 1, Math.floor(y)) * M + Math.min(M - 1, Math.floor(x))];
	const media = (tri) => {
		const pesos = [
			[
				1,
				1,
				1
			],
			[
				4,
				1,
				1
			],
			[
				1,
				4,
				1
			],
			[
				1,
				1,
				4
			],
			[
				2,
				2,
				1
			],
			[
				1,
				2,
				2
			],
			[
				2,
				1,
				2
			]
		], r = [
			0,
			0,
			0
		];
		for (const w of pesos) {
			const soma = w[0] + w[1] + w[2], q = corEm((tri[0][0] * w[0] + tri[1][0] * w[1] + tri[2][0] * w[2]) / soma, (tri[0][1] * w[0] + tri[1][1] * w[1] + tri[2][1] * w[2]) / soma);
			for (let k = 0; k < 3; k++) r[k] += q[k] / pesos.length;
		}
		return r;
	};
	const e = lado / M, pecas = [];
	for (let b = 0; b < n; b++) {
		let d = "";
		for (let a = 0; a < n; a++) {
			const [p, q, r, u] = [
				vs[b * 20 + a],
				vs[b * 20 + a + 1],
				vs[(b + 1) * 20 + a + 1],
				vs[(b + 1) * 20 + a]
			];
			const cortes = [[[
				p,
				q,
				r
			], [
				p,
				r,
				u
			]], [[
				p,
				q,
				u
			], [
				q,
				r,
				u
			]]];
			const [x, y] = cortes.map((z) => distancia(media(z[0]), media(z[1])));
			for (const tri of cortes[x >= y ? 0 : 1]) d += `<path fill="${escrever(media(tri))}" d="M${tri.map(([g, h]) => `${n1(x0 + g * e)} ${n1(y0 + h * e)}`).join("L")}z"/>`;
		}
		pecas.push({
			ordem: b / n,
			svg: `<g stroke="${misturar(t.escura, "#000000", .35)}" stroke-width="1" stroke-linejoin="round">${d}</g>`
		});
	}
	return {
		fundo: t.escura,
		pecas,
		pecaDe: (_, y) => Math.min(18, Math.floor((y + .5) / 32 * n))
	};
}
var FOTOS = {
	reticula,
	gravura,
	cartaz,
	bordado,
	vitral
};
// ../motor/src/ano.ts
/** O que todo card quer saber do último ano. `recorde` é a posição do dia mais cheio, ou -1. */
function lerAno(perfil) {
	const bruto = perfil.dias, desloc = bruto.length ? diaDaSemana(bruto[0][0]) : 0, base = bruto.length ? dia(bruto[0][0]) : 0;
	let total = 0, ativos = 0, seguidos = 0, sequencia = 0, recorde = -1, maximo = 0;
	const dias = bruto.map(([data, n], i) => {
		total += n;
		if (n) {
			ativos++;
			seguidos++;
		} else seguidos = 0;
		sequencia = Math.max(sequencia, seguidos);
		if (n > maximo) {
			maximo = n;
			recorde = i;
		}
		const j = dia(data) - base + desloc;
		return {
			data,
			n,
			semana: Math.floor(j / 7),
			dia: j % 7
		};
	});
	return {
		dias,
		semanas: (dias.at(-1)?.semana ?? 52) + 1,
		total,
		maximo,
		recorde,
		sequencia,
		ativos
	};
}
// ../motor/src/cards/album.ts
var DIAS$1 = {
	pt: [
		"domingo",
		"segunda",
		"terça",
		"quarta",
		"quinta",
		"sexta",
		"sábado"
	],
	en: [
		"Sunday",
		"Monday",
		"Tuesday",
		"Wednesday",
		"Thursday",
		"Friday",
		"Saturday"
	]
};
var titulo = (n, i) => i === "pt" ? `Álbum de ${n}` : `${n}’s album`;
/** Em qual peça da foto está cada ponto; guardado no desenho para o "Por dentro" seguir um ponto em qualquer técnica. */
var pecaDoPonto = /* @__PURE__ */ new WeakMap();
/** Como cada técnica aparece: a retícula desliza, a gravura risca, o cartaz imprime cor por cor, o bordado avança ponto a ponto, o vitral encaixa. */
var ENTRADA = {
	reticula: ".5s ease-out both}@keyframes l{from{opacity:0;transform:translateX(14px)}}",
	gravura: ".9s ease-in-out both}@keyframes l{from{clip-path:inset(-9px 100% -9px 0)}to{clip-path:inset(-9px 0 -9px 0)}}",
	cartaz: ".5s ease-out both}@keyframes l{from{opacity:0;transform:translate(-9px,7px)}}",
	bordado: ".6s steps(16) both}@keyframes l{from{clip-path:inset(-3px 100% -3px 0)}to{clip-path:inset(-3px 0 -3px 0)}}",
	vitral: ".6s cubic-bezier(.2,1.3,.4,1) both}@keyframes l{from{opacity:0;transform:translateY(-34px)}}"
};
var album = {
	id: "album",
	movimentos: [
		"colar",
		"virar",
		"brilho"
	],
	dados(perfil, ctx) {
		const i = ctx.idioma, pt = i === "pt", ano = lerAno(perfil);
		const proprios = perfil.repos.filter((r) => !r.copia), porLing = /* @__PURE__ */ new Map();
		for (const r of proprios) if (r.linguagem) porLing.set(r.linguagem, (porLing.get(r.linguagem) ?? 0) + 1);
		const lings = [...porLing].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([l]) => l);
		const semana = Array(7).fill(0);
		for (const [data, n] of perfil.dias) semana[diaDaSemana(data)] += n;
		const melhor = semana.indexOf(Math.max(...semana)), estrelas = proprios.reduce((s, r) => s + r.estrelas, 0);
		const parcial = perfil.repos.length >= 100 && perfil.repositorios > perfil.repos.length;
		const campeao = [...proprios].sort((a, b) => b.estrelas - a.estrelas || (a.nome < b.nome ? -1 : 1))[0];
		const anos = Math.max(0, +(perfil.dias.at(-1)?.[0] ?? perfil.criadoEm).slice(0, 4) - +perfil.criadoEm.slice(0, 4));
		const figs = [
			[
				true,
				numero(ano.total, i),
				pt ? ano.total === 1 ? "contribuição no ano" : "contribuições no ano" : "contributions this year",
				numero(ano.ativos, i),
				pt ? ano.ativos === 1 ? "dia ativo" : "dias ativos" : "active days"
			],
			[
				estrelas > 0,
				(parcial ? "+" : "") + curto(estrelas, i),
				pt ? estrelas === 1 ? "estrela" : "estrelas" : "stars",
				campeao?.nome ?? "",
				pt ? "o projeto mais estrelado" : "most starred project"
			],
			[
				perfil.seguidores > 0,
				curto(perfil.seguidores, i),
				pt ? perfil.seguidores === 1 ? "seguidor" : "seguidores" : "followers",
				String(anos),
				pt ? anos === 1 ? "ano de GitHub" : "anos de GitHub" : "years on GitHub"
			],
			[
				lings.length > 0,
				lings[0] ?? "",
				pt ? "linguagem da casa" : "home language",
				lings.slice(1, 3).join(", ") || numero(proprios.length, i),
				lings.length > 1 ? pt ? "também joga em" : "also plays in" : pt ? "projetos próprios" : "own projects"
			],
			[
				ano.sequencia > 0,
				String(ano.sequencia),
				pt ? ano.sequencia === 1 ? "dia seguido" : "dias seguidos" : "days in a row",
				String(ano.maximo),
				pt ? "num dia só" : "in a single day"
			],
			[
				ano.total > 0,
				DIAS$1[i][melhor],
				pt ? "dia mais forte" : "strongest day",
				`${Math.round(semana[melhor] / Math.max(1, ano.total) * 100)}%`,
				pt ? "de tudo sai nesse dia" : "of it all lands that day"
			],
			[
				true,
				numero(perfil.repositorios, i),
				pt ? perfil.repositorios === 1 ? "projeto público" : "projetos públicos" : "public projects",
				numero(lings.length, i),
				pt ? lings.length === 1 ? "linguagem" : "linguagens" : "languages"
			],
			[
				ano.total > 0,
				numero(ano.maximo, i),
				pt ? "recorde num dia" : "best single day",
				`${Math.round(ano.ativos / Math.max(1, ano.dias.length) * 100)}%`,
				pt ? "do ano em campo" : "of the year on duty"
			],
			[
				true,
				perfil.criadoEm.slice(0, 4),
				pt ? "ano de estreia" : "debut year",
				String(anos),
				pt ? "temporadas" : "seasons"
			]
		].filter(([tem]) => tem).slice(0, 6).map(([, valor, rotulo, a, b], k) => ({
			valor,
			rotulo,
			verso: [a, b],
			cor: ctx.tema.linhas[k % 6]
		}));
		return {
			nome: perfil.nome || perfil.login,
			idioma: i,
			sigla: (perfil.login.replace(/[^a-z0-9]/gi, "").slice(0, 3) || "EU").toUpperCase(),
			desde: `${pt ? "desde" : "since"} ${perfil.criadoEm.slice(0, 4)}`,
			tecnica: ctx.foto,
			foto: lerFoto(perfil),
			figs
		};
	},
	posicoes(d, ctx) {
		const cel = ctx.celular, s = ctx.sorteio, gira = () => (s() - .5) * 5;
		if (cel) {
			const passo = 11.6, g = {
				x: 108,
				y: 116,
				w: 424,
				h: 520,
				gira: -1.6
			};
			const caixas = d.figs.map((_, k) => ({
				x: 32 + k % 2 * 296,
				y: 676 + Math.floor(k / 2) * 190,
				w: 280,
				h: 172,
				gira: gira() * .6
			}));
			return {
				w: 640,
				h: 676 + Math.ceil(d.figs.length / 2) * 190 + 18,
				grande: g,
				passo,
				foto: [g.x + (g.w - 32 * passo) / 2, g.y + 26],
				caixas,
				texto: [32, 72]
			};
		}
		const passo = 11.2, g = {
			x: 64,
			y: 58,
			w: 412,
			h: 524,
			gira: -2
		};
		const caixas = d.figs.map((_, k) => ({
			x: 528 + k % 3 * 208,
			y: 148 + Math.floor(k / 3) * 226,
			w: 190,
			h: 208,
			gira: gira()
		}));
		return {
			w: 1200,
			h: 640,
			grande: g,
			passo,
			foto: [g.x + (g.w - 32 * passo) / 2, g.y + 27],
			caixas,
			texto: [528, 98]
		};
	},
	formas(d, p, ctx) {
		const t = ctx.tema, pin = ctx.pincel, cel = ctx.celular, noite = t.id === "noite", pecas = [];
		const por = (tipo, svg, ordem, i) => pecas.push({
			tipo,
			svg,
			ordem,
			i
		});
		const papel = noite ? misturar(t.texto, "#ffffff", .35) : "#ffffff", tintaEscura = noite ? t.fundo : t.texto;
		por("fundo", `<rect width="${p.w}" height="${p.h}" fill="${t.fundo}"/>`);
		const vaga = (c, n) => `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="8" fill="${misturar(t.fundo, t.texto, .06)}" stroke="${t.suave}" stroke-width="2" stroke-dasharray="7 6"/>` + pin.escrever(c.x + c.w / 2, c.y + c.h / 2 + 10, `${d.sigla} ${n}`, "placa", 28, t.suave, { ancora: "meio" });
		por("vaga", [p.grande, ...p.caixas].map((c, k) => vaga(c, k + 1)).join(""));
		const tit = pin.caber(titulo(d.nome, d.idioma), "placa", cel ? 40 : 42, cel ? 576 : 606, 25);
		por("texto", pin.escrever(p.texto[0], p.texto[1], tit.texto, "placa", tit.tam, t.texto, { espaco: -.01 }));
		const g = p.grande, lado = 32 * p.passo, [fx, fy] = p.foto, meio = (c) => `rotate(${n1(c.gira)} ${n1(c.x + c.w / 2)} ${n1(c.y + c.h / 2)})`;
		const luzes = [t.destaque, t.linhas[1]].sort((a, b) => contraste(a, "#000000") - contraste(b, "#000000"));
		const revelada = FOTOS[d.tecnica](d.foto, fx, fy, lado, {
			papel,
			escura: tintaEscura,
			destaque: d.tecnica === "cartaz" ? luzes[0] : noite ? t.destaque : misturar(t.destaque, "#ffffff", .55),
			apoio: misturar(luzes[1], "#ffffff", noite ? .25 : .5)
		});
		pecaDoPonto.set(d, revelada.pecaDe);
		const quadro = `<rect x="${n1(fx)}" y="${n1(fy)}" width="${n1(lado)}" height="${n1(lado)}"`;
		por("abre", `<g transform="${meio(g)}"><rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="10" fill="${papel}"/>${quadro} fill="${revelada.fundo}"/><clipPath id="foto">${quadro}/></clipPath><g clip-path="url(#foto)">`);
		revelada.pecas.forEach((q, k) => por("foto", q.svg, q.ordem, k));
		const nome = pin.caber(d.nome, "placa", cel ? 38 : 36, g.w - 56, 18);
		por("fecha", `</g><rect x="${g.x + 14}" y="${g.y + 14}" width="${cel ? 94 : 88}" height="36" rx="6" fill="${papel}"/>` + pin.escrever(g.x + 14 + (cel ? 47 : 44), g.y + 41, `${d.sigla} 1`, "placa", 23, tintaEscura, { ancora: "meio" }) + pin.escrever(g.x + g.w / 2, fy + lado + (cel ? 58 : 54), nome.texto, "placa", nome.tam, tintaEscura, { ancora: "meio" }) + pin.escrever(g.x + g.w / 2, fy + lado + (cel ? 94 : 88), d.desde, "texto", cel ? 25 : 22, misturar(tintaEscura, papel, .25), { ancora: "meio" }) + "</g>");
		d.figs.forEach((f, k) => {
			const c = p.caixas[k], tinta = contraste("#ffffff", f.cor) > 4.5 ? "#ffffff" : contraste(tintaEscura, f.cor) > 4.5 ? tintaEscura : "#111111", cx = c.x + c.w / 2;
			const face = (grande, pequeno, fundo, cor, marca) => {
				const a = pin.caber(grande, "placa", cel ? 60 : 52, c.w - 40, 18), b = pin.caber(pequeno, "texto", cel ? 23 : 19, c.w - 32, 12), y = c.y + c.h / 2;
				return `<g transform="${meio(c)}"><rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="8" fill="${papel}"/><rect x="${c.x + 9}" y="${c.y + 9}" width="${c.w - 18}" height="${c.h - 18}" rx="3" fill="${fundo}"/>` + pin.escrever(c.x + 20, c.y + 35, marca, "placa", cel ? 19 : 16, cor) + pin.escrever(cx, y + (cel ? 24 : 22), a.texto, "placa", a.tam, cor, {
					ancora: "meio",
					espaco: -.015
				}) + pin.escrever(cx, c.y + c.h - (cel ? 26 : 30), b.texto, "texto", b.tam, cor, { ancora: "meio" }) + "</g>";
			};
			por("figurinha", face(f.valor, f.rotulo, f.cor, tinta, `${d.sigla} ${k + 2}`), k);
			if (ctx.movimento === "virar") por("verso", `<g opacity="0">${face(f.verso[0], f.verso[1], papel, tintaEscura, `${d.sigla} ${k + 2}`)}</g>`, k);
		});
		if (ctx.movimento === "brilho") {
			por("brilho", `<defs><linearGradient id="holo">${[
				"#fff",
				...t.linhas.slice(0, 5).map((c) => misturar(c, "#ffffff", noite ? .25 : .6)),
				"#fff"
			].map((c, k) => `<stop offset="${n1(k / 6)}" stop-color="${c}" stop-opacity="${k % 6 ? .55 : 0}"/>`).join("")}</linearGradient>${[g, ...p.caixas].map((c, k) => `<clipPath id="h${k}"><rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="8" transform="${meio(c)}"/></clipPath>`).join("")}</defs>`);
			[g, ...p.caixas].forEach((c, k) => por("holo", `<g clip-path="url(#h${k})"><path d="M${c.x - c.w * 1.1} ${c.y - 30}h${n1(c.w * .55)}l-70 ${c.h + 60}h${n1(-c.w * .55)}z" fill="url(#holo)"/></g>`, k));
		}
		return {
			pecas,
			css: ""
		};
	},
	animacao(_, p, ctx) {
		const mov = ctx.movimento, todas = [p.grande, ...p.caixas], ciclo = p.caixas.length * 2.2 + 2;
		const centro = (c) => `${n1(c.x + c.w / 2)}px ${n1(c.y + c.h / 2)}px`;
		const css = `.o{animation:o .4s ease both}@keyframes o{from{opacity:0}}.l{animation:l ${ENTRADA[ctx.foto]}` + todas.map((c, k) => `.c${k}{transform-origin:${centro(c)}}`).join("") + (mov === "colar" ? `.k{animation:k .62s cubic-bezier(.3,0,.25,1) both,u 13s ease-in-out infinite}@keyframes k{from{opacity:0;transform:translate(var(--x),-130px) rotate(var(--g)) scale(1.5)}55%{opacity:1;transform:translate(0,0) rotate(0) scale(1.07)}75%{transform:scale(.965)}to{transform:none}}@keyframes u{0%,90%,100%{translate:0 0}94%{translate:0 -9px}}` : "") + (mov === "virar" ? `.a{animation:a ${n1(ciclo)}s ease-in-out infinite}.v{animation:v ${n1(ciclo)}s ease-in-out infinite}@keyframes a{0%,4%{transform:scaleX(1)}7%,43%{transform:scaleX(0)}46%,100%{transform:scaleX(1)}}@keyframes v{0%,7%{transform:scaleX(0);opacity:1}10%,40%{transform:scaleX(1);opacity:1}43%,100%{transform:scaleX(0);opacity:1}}` : "") + (mov === "brilho" ? `.h{animation:h 5.5s ease-in-out infinite}@keyframes h{0%,20%{transform:translateX(0)}80%,100%{transform:translateX(var(--w))}}.i{animation:i 3.8s ease-in-out infinite alternate}@keyframes i{from{transform:rotate(-1.6deg) translateY(-3px)}to{transform:rotate(1.6deg) translateY(3px)}}` : "");
		const tempo = (k) => Math.round(1500 + k * 430);
		return {
			css,
			vestir(q) {
				switch (q.tipo) {
					case "abre": return `<g class="c0 ${mov === "colar" ? "k\" style=\"--x:-160px;--g:-16deg;animation-delay:150ms,6s" : "o"}">${q.svg}`;
					case "fecha": return q.svg + "</g>";
					case "foto": return q.svg.replace("<g", `<g class="l" style="animation-delay:${Math.round(600 + q.ordem * (ctx.foto === "cartaz" ? 2100 : 1300))}ms"`);
					case "figurinha": {
						const k = q.ordem;
						if (mov === "colar") return `<g class="c${k + 1} k" style="--x:${k % 2 ? 120 : -120}px;--g:${k % 2 ? 22 : -22}deg;animation-delay:${tempo(k)}ms,${n1(7 + k * 1.7)}s">${q.svg}</g>`;
						if (mov === "virar") return `<g class="c${k + 1} a" style="animation-delay:${n1(1 + k * 2.2)}s">${q.svg}</g>`;
						return `<g class="o" style="animation-delay:${300 + k * 90}ms"><g class="c${k + 1} i" style="animation-delay:${n1(-k * 1.1)}s">${q.svg}</g></g>`;
					}
					case "verso": return `<g class="c${q.ordem + 1} v" style="animation-delay:${n1(1 + q.ordem * 2.2)}s">${q.svg}</g>`;
					case "holo": return q.svg.replace("<path", `<path class="h" style="--w:${n1(todas[q.ordem].w * 2.6)}px;animation-delay:${n1(1 + q.ordem * .28)}s"`);
					default: return q.svg;
				}
			}
		};
	},
	descricao: (d) => `${titulo(d.nome, d.idioma)}, ${d.desde}. ${d.figs.map((f) => `${f.rotulo}: ${f.valor}`).join(". ")}.`,
	marcas(d, p) {
		const cols = 64, dx = (p.w - 80) / cols, dy = Math.min(dx * 1.6, (p.h - 160) / 16), bola = d.tecnica === "reticula", colorida = d.tecnica === "bordado" || d.tecnica === "vitral";
		return d.foto.tinta.map((v, i) => {
			const y = Math.floor(i / 32), c = Math.round(60 + (1 - v) * 180).toString(16).padStart(2, "0");
			return {
				i,
				texto: "",
				cor: colorida ? d.foto.cores[i] : `#${c}${c}${c}`,
				raio: bola ? Math.sqrt(v) * p.passo * .5 : p.passo * .36,
				lista: [40 + (i % cols + .5) * dx, p.h / 2 + (Math.floor(i / cols) - 7.5) * dy],
				lugar: [p.foto[0] + (i % 32 + .5 + (bola ? y % 2 ? .25 : -.25 : 0)) * p.passo, p.foto[1] + (y + .5) * p.passo]
			};
		});
	},
	guias: (_, p) => [
		p.grande,
		...p.caixas,
		{
			x: p.foto[0],
			y: p.foto[1],
			w: 32 * p.passo,
			h: 32 * p.passo
		}
	].map((c) => `M${n1(c.x)} ${n1(c.y)}h${n1(c.w)}v${n1(c.h)}h${n1(-c.w)}z`),
	destaque: () => 463,
	seguir(d, p, i) {
		const x = i % 32, y = Math.floor(i / 32);
		return {
			titulo: d.idioma === "pt" ? `ponto ${x + 1}, linha ${y + 1}` : `dot ${x + 1}, row ${y + 1}`,
			dado: {
				ponto: i,
				cor: d.foto.cores[i],
				tinta: +d.foto.tinta[i].toFixed(2)
			},
			posicao: {
				coluna: x,
				linha: y,
				x: +(p.foto[0] + (x + .5) * p.passo).toFixed(1),
				y: +(p.foto[1] + (y + .5) * p.passo).toFixed(1)
			},
			peca: pecaDoPonto.get(d)?.(x, y) ?? y
		};
	}
};
// ../motor/src/cards/cidade.ts
var U = [17.6, 3.9];
var V = [-9.4, 7.6];
var RUA = .42;
var ALTURA = 150;
var uv = (f, a, b) => [f.x + a * U[0] + b * V[0], f.y + a * U[1] + b * V[1]];
var pt$1 = (p) => `${n1(p[0])} ${n1(p[1])}`;
var area = (...ps) => `M${ps.map(pt$1).join("L")}z`;
var T$3 = {
	pt: {
		cidade: (n) => `A cidade de ${n}`,
		total: "contribuições em 12 meses",
		uma: "contribuição em 12 meses",
		vazio: "Nenhuma contribuição pública em 12 meses.",
		vazio2: "Por enquanto, a cidade é só praça.",
		sequencia: (n) => `maior sequência de ${n} ${n === 1 ? "dia" : "dias"}`,
		ativos: (n) => `${n} ${n === 1 ? "dia ativo" : "dias ativos"}`
	},
	en: {
		cidade: (n) => `${n}’s city`,
		total: "contributions in 12 months",
		uma: "contribution in 12 months",
		vazio: "No public contributions in 12 months.",
		vazio2: "For now, the city is all parks.",
		sequencia: (n) => `longest streak: ${n} ${n === 1 ? "day" : "days"}`,
		ativos: (n) => `${n} active ${n === 1 ? "day" : "days"}`
	}
};
/** As cores da rua, dos prédios e do céu saem do tema. */
function pintura(t) {
	const m = misturar, noite = t.id === "noite", preto = "#000000", branco = "#ffffff";
	return noite ? {
		ceu: [m(t.fundo, preto, .28), m(t.fundo, t.agua[0], .42)],
		chao: m(t.fundo, t.texto, .09),
		chaoLado: m(t.fundo, preto, .5),
		chaoFrente: m(t.fundo, preto, .28),
		rua: m(t.fundo, t.texto, .16),
		faixa: m(t.texto, t.fundo, .3),
		grama: m(t.fundo, "#4fa070", .32),
		arvore: m(t.fundo, "#57b380", .58),
		tronco: m(t.fundo, preto, .35),
		predios: t.predios ?? [
			m(t.fundo, t.texto, .22),
			m(t.agua[0], t.texto, .2),
			m(t.linhas[0], t.fundo, .34),
			m(t.linhas[2], t.fundo, .14)
		],
		janela: "#ffe6ab",
		janelaLado: m("#ffe6ab", t.linhas[0], .35),
		sombra: m(t.fundo, preto, .6),
		astro: "#f5ecd0"
	} : {
		ceu: [m(t.agua[0], branco, .42), m(t.fundo, branco, .35)],
		chao: m(t.areia, branco, .25),
		chaoLado: m(t.areia, t.texto, .34),
		chaoFrente: m(t.areia, t.texto, .18),
		rua: m(t.texto, t.fundo, .5),
		faixa: branco,
		grama: m("#8fc26a", t.fundo, .25),
		arvore: m("#3f8a4c", t.fundo, .12),
		tronco: m(t.texto, t.areia, .4),
		predios: t.predios ?? [
			m(t.areia, branco, .45),
			m(t.linhas[2], branco, .5),
			m(t.linhas[0], branco, .32),
			t.linhas[0]
		],
		janela: m(t.texto, t.agua[0], .25),
		janelaLado: t.texto,
		sombra: m(t.texto, t.fundo, .35),
		astro: "#ffd25e"
	};
}
var cidade = {
	id: "cidade",
	movimentos: [
		"transito",
		"fogos",
		"neve"
	],
	dados(perfil, ctx) {
		const dias = perfil.dias;
		const desloc = dias.length ? diaDaSemana(dias[0][0]) : 0;
		const base = dias.length ? dia(dias[0][0]) : 0;
		const maximo = dias.reduce((m, [, n]) => Math.max(m, n), 0);
		const teto = Math.max(maximo, 8);
		let total = 0, ativos = 0, seguidos = 0, sequencia = 0, recorde = -1;
		const lista = dias.map(([data, n], i) => {
			total += n;
			if (n) {
				ativos++;
				seguidos++;
			} else seguidos = 0;
			sequencia = Math.max(sequencia, seguidos);
			if (n && n === maximo && recorde < 0) recorde = i;
			const k = Math.sqrt(n / teto);
			const j = dia(data) - base + desloc;
			return {
				data,
				n,
				semana: Math.floor(j / 7),
				dia: j % 7,
				nivel: n ? Math.min(4, 1 + Math.floor(k * 4)) : 0
			};
		});
		const meses = [];
		for (const d of lista) if (d.data.endsWith("-01")) meses.push({
			semana: d.semana,
			nome: mes(d.data, ctx.idioma)
		});
		return {
			nome: perfil.nome || perfil.login,
			idioma: ctx.idioma,
			total,
			maximo,
			recorde,
			sequencia,
			ativos,
			dias: lista,
			meses,
			semanas: (lista.at(-1)?.semana ?? 52) + 1
		};
	},
	posicoes(d, ctx) {
		const w = ctx.celular ? 640 : 1200;
		const margem = ctx.celular ? 30 : 56;
		const ruas = new Set(d.meses.map((m) => m.semana));
		const cortes = ctx.celular ? [
			0,
			Math.ceil(d.semanas / 2),
			d.semanas
		] : [0, d.semanas];
		const teto = Math.max(d.maximo, 8);
		const faixas = [];
		const ondeComeca = [];
		for (let f = 0; f + 1 < cortes.length; f++) {
			let a = .3;
			for (let s = cortes[f]; s < cortes[f + 1]; s++) {
				if (ruas.has(s) && s > cortes[f]) a += RUA;
				ondeComeca[s] = a;
				a += 1;
			}
			faixas.push({
				x: (ctx.celular ? 13 : margem) + 8.9 * 9.4,
				y: (ctx.celular ? 250 : 262) + f * 340,
				de: cortes[f],
				ate: cortes[f + 1],
				comprimento: a + .3
			});
		}
		const lotes = d.dias.map((q) => {
			const k = faixas.findIndex((f) => q.semana < f.ate);
			const [x, y] = uv(faixas[k], ondeComeca[q.semana], q.dia);
			return {
				x,
				y,
				faixa: k,
				h: q.n ? 7 + Math.sqrt(q.n / teto) * ALTURA : 0
			};
		});
		const ult = faixas.at(-1);
		const textoY = ctx.celular ? uv(ult, ult.comprimento, 9)[1] + 74 : 556;
		return {
			w,
			h: ctx.celular ? Math.round(textoY + 96) : 640,
			lotes,
			faixas,
			textoY,
			margem
		};
	},
	formas(d, p, ctx) {
		const t = {
			...ctx.tema,
			...pintura(ctx.tema)
		}, pin = ctx.pincel, sorte = ctx.sorteio, noite = t.id === "noite";
		const pecas = [];
		const por = (tipo, svg, i, ordem) => pecas.push({
			tipo,
			svg,
			i,
			ordem
		});
		const css = [
			...t.predios.flatMap((c, i) => [
				`.f${i + 1}{fill:${misturar(c, t.sombra, noite ? .34 : .1)}}`,
				`.l${i + 1}{fill:${misturar(c, t.sombra, noite ? .62 : .4)}}`,
				`.t${i + 1}{fill:${misturar(c, "#ffffff", noite ? .14 : .36)}}`
			]),
			`.g{fill:${t.grama}}.a{fill:${t.arvore}}.a2{fill:${misturar(t.arvore, noite ? "#000000" : "#ffffff", .18)}}`,
			ctx.movimento === "neve" ? `.t1,.t2,.t3,.t4{fill:${noite ? "#dfe7f2" : "#ffffff"}}.g{fill:${noite ? misturar("#dfe7f2", t.fundo, .35) : "#f3f7fa"}}` : "",
			`.j,.k{fill:none;stroke:${t.janela};stroke-width:2.6;stroke-dasharray:3 3.6}.k{stroke:${t.janelaLado};stroke-width:2}`,
			`.j1{stroke-dasharray:3 3.6 3 10.2}.j2{stroke-dasharray:3 10.2}`
		].join("");
		por("fundo", `<linearGradient id="ceu" x2="0" y2="1"><stop stop-color="${t.ceu[0]}"/><stop offset=".75" stop-color="${t.ceu[1]}"/></linearGradient><rect width="${p.w}" height="${p.h}" fill="url(#ceu)"/>`);
		const ax = p.w - (ctx.celular ? 76 : 150), ay = ctx.celular ? 76 : 104;
		if (noite) {
			for (let k = 0; k < (ctx.celular ? 34 : 60); k++) {
				const r = .6 + sorte() * 1.1;
				por("estrela", `<circle cx="${n1(sorte() * p.w)}" cy="${n1(sorte() ** 1.5 * p.h * .62)}" r="${n1(r)}" fill="#fff" opacity="${n1(.25 + sorte() * .55)}"/>`, void 0, sorte());
			}
			por("astro", `<circle cx="${ax}" cy="${ay}" r="34" fill="${t.astro}"/><g fill="#d9cdaa"><circle cx="${ax - 11}" cy="${ay - 8}" r="7"/><circle cx="${ax + 12}" cy="${ay + 9}" r="9"/><circle cx="${ax + 9}" cy="${ay - 16}" r="4"/></g>`);
		} else {
			por("astro", `<circle cx="${ax}" cy="${ay}" r="52" fill="#fff" opacity=".35"/><circle cx="${ax}" cy="${ay}" r="36" fill="${t.astro}"/>`);
			const nuvem = "M0 0a15 15 0 0 1 4-29 24 24 0 0 1 44-8 19 19 0 0 1 32 12 13 13 0 0 1 2 25z";
			(ctx.celular ? [[
				.1,
				176,
				.9
			], [
				.62,
				150,
				.7
			]] : [
				[
					.08,
					178,
					.8
				],
				[
					.56,
					92,
					.9
				],
				[
					.74,
					172,
					.75
				]
			]).forEach(([fx, y, e], k) => por("nuvem", `<g transform="translate(${n1(p.w * fx)} ${y})scale(${e})"><path d="${nuvem}" fill="#fff" opacity=".9"/></g>`, void 0, k));
		}
		p.faixas.forEach((f) => {
			const A = f.comprimento, B = 9.05, gros = 15;
			const c0 = uv(f, 0, -.2), c1 = uv(f, A, -.2), c2 = uv(f, A, B), c3 = uv(f, 0, B);
			const baixo = (q) => [q[0], q[1] + gros];
			por("chao", `<path d="${area(c3, c2, baixo(c2), baixo(c3))}" fill="${t.chaoFrente}"/><path d="${area(c2, c1, baixo(c1), baixo(c2))}" fill="${t.chaoLado}"/><path d="${area(c0, c1, c2, c3)}" fill="${t.chao}"/><path d="${area(uv(f, 0, 7.3), uv(f, A, 7.3), uv(f, A, 9.2 - .3), uv(f, 0, 9.2 - .3))}" fill="${t.rua}"/>`);
			for (const m of d.meses) {
				if (m.semana < f.de || m.semana >= f.ate) continue;
				const lote = d.dias.findIndex((q) => q.semana === m.semana);
				const a = (p.lotes[lote].x - d.dias[lote].dia * V[0] - f.x) / U[0];
				if (m.semana > f.de) por("rua", `<path d="${area(uv(f, a - RUA + .06, -.2), uv(f, a - .06, -.2), uv(f, a - .06, 7.4), uv(f, a - RUA + .06, 7.4))}" fill="${t.rua}"/>`);
				if (a + 2.4 < A) {
					const [x, y] = uv(f, a + .2, 8.58);
					por("mes", pin.escrever(x, y, m.nome.toUpperCase(), "placa", 15, t.faixa, {
						matriz: ".976 .216 -.62 .78",
						espaco: .06
					}));
				}
			}
		});
		const ordem = d.dias.map((_, i) => i).sort((a, b) => p.lotes[a].faixa - p.lotes[b].faixa || d.dias[a].semana - d.dias[b].semana || d.dias[a].dia - d.dias[b].dia);
		const [ux, uy, vx, vy] = [
			U[0] * .8,
			U[1] * .8,
			V[0] * .8,
			V[1] * .8
		];
		const rel = (x, y) => `${n1(x)} ${n1(y)}`;
		for (const i of ordem) {
			const q = d.dias[i], l = p.lotes[i], semana = q.semana - p.faixas[l.faixa].de;
			const x = l.x + .1 * (U[0] + V[0]), y = l.y + .1 * (U[1] + V[1]);
			if (!q.n) {
				let s = `<path class="g" d="M${rel(x, y)}l${rel(ux, uy)} ${rel(vx, vy)} ${rel(-ux, -uy)}z"/>`;
				if (sorte() < .26) {
					const cx = x + (ux + vx) / 2, cy = y + (uy + vy) / 2, r = 3 + sorte() * 1.8;
					s += `<path d="M${rel(cx, cy + 1)}v-6" stroke="${t.tronco}" stroke-width="1.6"/><circle class="${sorte() < .5 ? "a" : "a2"}" cx="${n1(cx)}" cy="${n1(cy - 5 - r / 2)}" r="${n1(r)}"/>`;
				}
				por("praca", s, i, semana);
				continue;
			}
			const h = l.h, n = q.nivel;
			const dx = x + vx, dy = y + vy;
			const ex = dx + ux, ey = dy + uy;
			let s = `<path class="f${n}" d="M${rel(dx, dy)}l${rel(ux, uy)}v${n1(-h)}l${rel(-ux, -uy)}z"/><path class="l${n}" d="M${rel(ex, ey)}l${rel(-vx, -vy)}v${n1(-h)}l${rel(vx, vy)}z"/><path class="t${n}" d="M${rel(dx, dy - h)}l${rel(ux, uy)} ${rel(-vx, -vy)} ${rel(-ux, -uy)}z"/>`;
			if (h > 14) {
				const alto = n1(h - 7);
				const jan = (c, pts) => `<path class="${c}" d="${pts.map(([a, b]) => `M${rel(a, b - h + 4)}v${alto}`).join("")}"/>`;
				s += jan(`j j${Math.floor(sorte() * 3)}`, [.27, .73].map((c) => [dx + ux * c, dy + uy * c]));
				s += jan(`k j${Math.floor(sorte() * 3)}`, [.3, .72].map((c) => [ex - vx * c, ey - vy * c]));
			}
			if (h > 62 && i !== d.recorde && sorte() < .6) {
				const cx = x + (ux + vx) / 2, cy = y + (uy + vy) / 2 - h;
				s += `<path class="l${n}" d="M${rel(cx - 3, cy - 4)}h6v5h-6z"/><path class="t${n}" d="M${rel(cx - 3, cy - 4)}l3-2 3 2z"/>`;
			}
			por("predio", s, i, semana);
			if (i === d.recorde) {
				const cx = x + (ux + vx) / 2, cy = y + (uy + vy) / 2 - h;
				const rot = `${numero(q.n, d.idioma)} ${d.idioma === "pt" ? "em" : "on"} ${diaMes(q.data, d.idioma)}`;
				const tam = ctx.celular ? 21 : 17, fim = cx + 12 + pin.medir(rot, "texto", tam) > p.w - 20;
				por("recorde", `<path d="M${rel(cx, cy)}v-34" stroke="${t.texto}" stroke-width="2"/><circle class="luz" cx="${n1(cx)}" cy="${n1(cy - 35)}" r="3.6" fill="#ff5340"/>` + pin.escrever(cx + (fim ? -11 : 11), cy - 29, rot, "texto", tam, t.texto, { ancora: fim ? "fim" : "inicio" }), i, semana);
			}
		}
		p.faixas.forEach((f, k) => {
			for (let c = 0; c < (ctx.celular ? 3 : 6); c++) {
				const volta = c % 2 === 1;
				const [x, y] = uv(f, .8, volta ? 7.62 : 8.12);
				const cor = [
					"#e2533f",
					"#f3efe4",
					"#3fa0c8",
					"#f2b63d"
				][Math.floor(sorte() * 4)];
				por("carro", `<g transform="translate(${rel(x, y)})"><path d="M0 0l9.8 2.2v-4l-9.8-2.2z" fill="${misturar(cor, "#000000", .25)}"/><path d="M0-4l9.8 2.2 2.4-2-9.8-2.2z" fill="${cor}"/><path d="M9.8 2.2l2.4-2v-4l-2.4 2z" fill="${misturar(cor, "#000000", .45)}"/><circle cx="${volta ? 0 : 11}" cy="${volta ? -2 : -.6}" r="1.7" fill="${noite ? "#fff3c4" : "#fff"}"/></g>`, void 0, k * 10 + c);
			}
		});
		if (ctx.movimento === "fogos") {
			const [x0, x1] = ctx.celular ? [.16, .72] : [.3, .82], n = ctx.celular ? 5 : 7;
			for (let k = 0; k < n; k++) {
				const x = p.w * (x0 + (x1 - x0) * (k * 3 % n) / (n - 1)), y = ctx.celular ? 138 + sorte() * 34 : 170 + sorte() * 70, r = (ctx.celular ? 26 : 34) + sorte() * (ctx.celular ? 14 : 26), cor = ctx.tema.linhas[k % 6];
				let raios = "";
				for (let j = 0; j < 14; j++) {
					const a = j / 14 * Math.PI * 2, f = j % 2 ? .62 : 1;
					raios += `M${n1(Math.cos(a) * r * .32 * f)} ${n1(Math.sin(a) * r * .32 * f)}L${n1(Math.cos(a) * r * f)} ${n1(Math.sin(a) * r * f)}`;
				}
				por("fogo", `<g transform="translate(${n1(x)} ${n1(y)})"><path d="${raios}" fill="none" stroke="${cor}" stroke-width="3.4" stroke-linecap="round"/></g>`, void 0, k);
			}
		}
		if (ctx.movimento === "neve") for (let k = 0; k < (ctx.celular ? 60 : 110); k++) por("floco", `<circle cx="${n1(sorte() * p.w)}" cy="${n1(sorte() * p.h)}" r="${n1(1.3 + sorte() * 2.2)}" fill="${noite ? "#ffffff" : misturar("#ffffff", t.agua[0], .12)}" opacity=".85"/>`, void 0, sorte());
		const tx = T$3[d.idioma], m = p.margem, larg = p.w - 2 * m - (ctx.celular ? 130 : 190);
		const tit = pin.caber(tx.cidade(d.nome), "placa", ctx.celular ? 38 : 40, larg, ctx.celular ? 25 : 24);
		por("texto", pin.escrever(m, ctx.celular ? 78 : 82, tit.texto, "placa", tit.tam, t.texto, { espaco: -.01 }));
		const y = p.textoY;
		if (d.total) {
			const num = numero(d.total, d.idioma), tn = ctx.celular ? 78 : 84;
			por("texto", pin.escrever(m - 3, y, num, "placa", tn, t.destaque, { espaco: -.025 }));
			const lx = ctx.celular ? m : m + pin.medir(num, "placa", tn, -.025) + 20;
			const t1 = ctx.celular ? 25 : 22;
			por("texto", pin.escrever(lx, ctx.celular ? y + 36 : y - 29, d.total === 1 ? tx.uma : tx.total, "texto", t1, t.texto));
			por("texto", pin.escrever(lx, ctx.celular ? y + 68 : y, `${tx.sequencia(d.sequencia)}, ${tx.ativos(d.ativos)}`, "texto", t1, t.texto2));
		} else {
			por("texto", pin.escrever(m, y - 32, tx.vazio, "placa", ctx.celular ? 27 : 30, t.texto));
			por("texto", pin.escrever(m, y + 4, tx.vazio2, "texto", ctx.celular ? 25 : 24, t.texto2));
		}
		return {
			pecas,
			css
		};
	},
	animacao(d, p, ctx) {
		const passo = 46;
		const f0 = p.faixas[0], vetor = (f) => [(f.comprimento - 1.6) * U[0], (f.comprimento - 1.6) * U[1]];
		const css = [
			`.s{transform-box:fill-box;transform-origin:50% 100%;animation:s .7s cubic-bezier(.2,1.5,.4,1) both}@keyframes s{from{transform:scaleY(0)}}`,
			`.o{animation:o .5s ease both}@keyframes o{from{opacity:0}}`,
			`.p{animation:p 3s ease-in-out infinite}@keyframes p{50%{opacity:.1}}`,
			`.luz{animation:p 1.6s ease-in-out infinite}`,
			`.j1{animation:p 11s steps(1) infinite}.j2{animation:p 17s steps(1) -6s infinite}`,
			...p.faixas.map((f, k) => {
				const [x, y] = vetor(f);
				return `@keyframes v${k}{0%{transform:none;opacity:0}3%,97%{opacity:1}to{transform:translate(${n1(x)}px,${n1(y)}px);opacity:0}}`;
			}),
			ctx.movimento === "fogos" ? `.x{animation:x 4.2s ease-out infinite}@keyframes x{0%{transform:scale(.05);opacity:0}6%{opacity:1}34%{transform:scale(1);opacity:1}58%,100%{transform:scale(1.14) translateY(9px);opacity:0}}` : "",
			ctx.movimento === "neve" ? `.q{animation:q 9s linear infinite}@keyframes q{0%{transform:translate(0,-60px);opacity:0}12%,85%{opacity:1}to{transform:translate(34px,150px);opacity:0}}` : "",
			ctx.tema.id === "dia" ? `.n{animation:n 60s linear infinite alternate}@keyframes n{to{transform:translateX(120px)}}` : ""
		].join("");
		const semanasPorFaixa = f0.ate;
		return {
			css,
			vestir(q) {
				const atraso = (ms) => `style="animation-delay:${Math.round(ms)}ms"`;
				switch (q.tipo) {
					case "predio": {
						const faixa = p.lotes[q.i].faixa;
						return `<g class="s" ${atraso(300 + (q.ordem + faixa * semanasPorFaixa) * passo + d.dias[q.i].dia * 18)}>${q.svg}</g>`;
					}
					case "recorde": return `<g class="o" ${atraso(900 + (q.ordem + p.lotes[q.i].faixa * semanasPorFaixa) * passo)}>${q.svg}</g>`;
					case "estrela": return q.ordem > .6 ? q.svg.replace("<circle", `<circle class="p" ${atraso(-q.ordem * 9e3)}`) : q.svg;
					case "fogo": return q.svg.replace("<path", `<path class="x" ${atraso(1200 + q.ordem * 1700 % 4200)}`);
					case "floco": return `<g class="q" ${atraso(-q.ordem * 9e3)}>${q.svg}</g>`;
					case "nuvem": return `<g class="n" ${atraso(-q.ordem * 17e3)}>${q.svg}</g>`;
					case "carro": {
						const faixa = Math.floor(q.ordem / 10), c = q.ordem % 10, volta = c % 2 === 1;
						return `<g class="movel" style="animation:v${faixa} ${15 + c * 2.3}s linear ${n1(-c * 4.1)}s infinite${volta ? " reverse" : ""}">${q.svg}</g>`;
					}
					default: return q.svg;
				}
			}
		};
	},
	descricao(d) {
		const tx = T$3[d.idioma];
		if (!d.total) return `${tx.cidade(d.nome)}. ${tx.vazio}`;
		const q = d.dias[d.recorde];
		return `${tx.cidade(d.nome)}: ${numero(d.total, d.idioma)} ${tx.total}. ${d.idioma === "pt" ? "Dia mais cheio" : "Busiest day"}: ${diaMes(q.data, d.idioma)}, ${numero(q.n, d.idioma)}. ${tx.sequencia(d.sequencia).replace(/^./, (c) => c.toUpperCase())}.`;
	},
	marcas(d, p) {
		const blocos = p.faixas.length, cols = Math.max(...p.faixas.map((f) => f.ate - f.de));
		const dx = (p.w - 60) / cols, dy = Math.min(44, (p.h - 160) / (7 * blocos + blocos - 1));
		const tam = Math.min(17, dx * .8 / (.6 * String(d.maximo).length));
		return d.dias.map((q, i) => {
			const k = p.lotes[i].faixa, linha = k * 8 + q.dia - (blocos * 8 - 2) / 2;
			return {
				i,
				texto: String(q.n),
				altura: p.lotes[i].h,
				tam,
				lista: [30 + (q.semana - p.faixas[k].de + .5) * dx, p.h / 2 + linha * dy],
				lugar: [p.lotes[i].x + (U[0] + V[0]) / 2, p.lotes[i].y + (U[1] + V[1]) / 2]
			};
		});
	},
	guias: (d, p) => p.faixas.flatMap((f) => [
		area(uv(f, 0, -.2), uv(f, f.comprimento, -.2), uv(f, f.comprimento, 9.05), uv(f, 0, 9.05)),
		`M${pt$1(uv(f, 0, 7.3))}L${pt$1(uv(f, f.comprimento, 7.3))}`,
		...d.meses.filter((m) => m.semana > f.de && m.semana < f.ate).map((m) => {
			const i = d.dias.findIndex((q) => q.semana === m.semana), a = (p.lotes[i].x - d.dias[i].dia * V[0] - f.x) / U[0] - RUA / 2;
			return `M${pt$1(uv(f, a, -.2))}L${pt$1(uv(f, a, 7.3))}`;
		})
	]),
	destaque: (d) => Math.max(0, d.recorde),
	seguir(d, p, i) {
		const q = d.dias[i], l = p.lotes[i];
		return {
			titulo: `${diaMes(q.data, d.idioma)}, ${q.n} ${q.n === 1 ? "contribuição" : "contribuições"}`,
			dado: q,
			posicao: {
				x: +l.x.toFixed(1),
				y: +l.y.toFixed(1),
				altura: +l.h.toFixed(1)
			}
		};
	}
};
// ../motor/src/cards/mar.ts
var T$2 = {
	pt: {
		titulo: (n) => `O mar de ${n}`,
		total: (n, um) => `${n} ${um ? "contribuição" : "contribuições"} em 12 meses`,
		seq: (n) => `maior sequência de ${n} ${n === 1 ? "dia" : "dias"}`,
		vazio: "Mar calmo: nenhuma contribuição pública em 12 meses",
		em: "em",
		cheio: "Dia mais cheio"
	},
	en: {
		titulo: (n) => `${n}’s sea`,
		total: (n, um) => `${n} ${um ? "contribution" : "contributions"} in 12 months`,
		seq: (n) => `longest streak: ${n} ${n === 1 ? "day" : "days"}`,
		vazio: "Calm sea: no public contributions in 12 months",
		em: "on",
		cheio: "Busiest day"
	}
};
var PEIXE = "M6 0C3-4.4-1.5-4-4-.9L-7.4-3.6Q-6.2 0-7.4 3.6L-4 .9C-1.5 4 3 4.4 6 0z";
var pt = ([x, y]) => `${n1(x)} ${n1(y)}`;
/** Curva que passa pelos pontos e fica deitada em cada um, como crista e vale. */
var curva = (ps) => `M${pt(ps[0])}` + ps.slice(1).map((p, k) => {
	const m = (ps[k][0] + p[0]) / 2;
	return `C${n1(m)} ${n1(ps[k][1])} ${n1(m)} ${n1(p[1])} ${pt(p)}`;
}).join("");
/** Onda de enfeite, periódica, para poder correr de lado sem emenda. */
var ondinha = (w, y, alt, per, pe) => {
	let d = `M${-per} ${n1(y)}`;
	for (let x = -per; x < w + per; x += per) d += `q${per / 4} ${-alt} ${per / 2} 0t${per / 2} 0`;
	return `${d}V${n1(pe)}H${-per}z`;
};
var mar = {
	id: "mar",
	movimentos: [
		"navegar",
		"tempestade",
		"mergulho"
	],
	dados(perfil, ctx) {
		const ano = lerAno(perfil);
		const ondas = Array(ano.semanas).fill(0);
		const meses = [];
		ano.dias.forEach((d, i) => {
			ondas[d.semana] += d.n;
			if (d.data.endsWith("-01")) meses.push({
				semana: d.semana,
				nome: mes(d.data, ctx.idioma),
				i
			});
		});
		return {
			...ano,
			nome: perfil.nome || perfil.login,
			idioma: ctx.idioma,
			ondas,
			meses
		};
	},
	posicoes(d, ctx) {
		const cel = ctx.celular, w = cel ? 640 : 1200, margem = cel ? 26 : 56;
		const passo = (w - 2 * margem) / d.semanas, amp = cel ? 112 : 124, base = cel ? 316 : 318;
		const teto = Math.max(...d.ondas, 12);
		const alto = d.ondas.map((n) => Math.sqrt(n / teto) * amp);
		const crista = [
			[-20, base - alto[0] * .6],
			...alto.map((a, s) => [margem + (s + .5) * passo, base - a]),
			[w + 20, base - alto.at(-1) * .6]
		];
		const rota = crista.map(([x], k) => {
			let soma = 0, peso = 0;
			for (let j = -3; j <= 3; j++) {
				const q = crista[k + j];
				if (q) {
					const p = 4 - Math.abs(j);
					soma += q[1] * p;
					peso += p;
				}
			}
			return [x, soma / peso - 5];
		});
		const andares = cel ? 2 : 1, linha = cel ? 23 : 24, y0 = base + 34;
		const peixes = d.dias.map((q) => {
			if (!q.n) return null;
			const par = q.semana % andares, zig = (q.semana * 7 + q.dia * 5) % 5 - 2;
			return {
				x: margem + (q.semana + .5) * passo + zig * 1.2,
				y: y0 + (q.dia + par * 7) * linha + ((q.semana >> andares - 1) % 2 ? linha * .45 : 0) + zig,
				tam: .95 + Math.sqrt(q.n / Math.max(d.maximo, 8)) * 1.2
			};
		});
		const fundo = y0 + 7 * andares * linha, areia = fundo + (cel ? 106 : 92);
		const rec = d.recorde < 0 ? null : d.dias[d.recorde];
		return {
			w,
			h: areia + (cel ? 62 : 58),
			base,
			areia,
			passo,
			margem,
			crista,
			rota,
			peixes,
			baleia: rec && [Math.max(margem + 66, Math.min(w - margem - 66, margem + (rec.semana + .5) * passo)), fundo + (cel ? 52 : 44)]
		};
	},
	formas(d, p, ctx) {
		const t = ctx.tema, pin = ctx.pincel, cel = ctx.celular, s = ctx.sorteio, noite = t.id === "noite", tx = T$2[d.idioma];
		const pecas = [];
		const por = (tipo, svg, i, ordem) => pecas.push({
			tipo,
			svg,
			i,
			ordem
		});
		const tempestade = ctx.movimento === "tempestade";
		por("fundo", `<defs><linearGradient id="agua" x2="0" y2="1"><stop stop-color="${t.agua[0]}"/><stop offset="1" stop-color="${t.agua[1]}"/></linearGradient><path id="px" d="${PEIXE}"/></defs><rect width="${p.w}" height="${p.h}" fill="${t.fundo}"/>`);
		const ax = p.w * (cel ? .5 : .63), r = cel ? 92 : 112;
		if (!tempestade) por("astro", `<circle cx="${n1(ax)}" cy="${p.base - 44}" r="${r}" fill="${misturar(t.destaque, t.fundo, noite ? .12 : .2)}"/>`);
		const nuvem = "M0 0a17 17 0 0 1 4-33 28 28 0 0 1 52-9 22 22 0 0 1 37 14 15 15 0 0 1 2 28z";
		const corNuvem = misturar(t.fundo, tempestade && !noite ? t.texto : "#ffffff", tempestade ? .3 : noite ? .1 : .65);
		(tempestade ? [
			[.03, 1.2],
			[.2, 1.4],
			[.4, 1.2],
			[.58, 2],
			[.78, 1.6]
		] : cel ? [[.5, .6], [.66, .9]] : [[.68, .8], [.8, 1.1]]).forEach(([f, e], k) => por("nuvem", `<path transform="translate(${n1(p.w * f)} ${cel ? (tempestade ? 206 : 168) + k % 2 * 22 : (tempestade ? k < 3 ? 182 : 160 : 130) + k % 2 * 16})scale(${cel ? e * .8 : e})" d="${nuvem}" fill="${corNuvem}"/>`, void 0, k));
		const fx = p.w - (cel ? 54 : 84), fy = p.base - 96;
		const alcance = cel ? 220 : 520, listra = (k) => {
			const a = fy - 36 + k * 30, l = 9 + (a - fy + 36) * .06;
			return `M${n1(fx - l)} ${a}h${n1(l * 2)}l1 16h${n1(-l * 2 - 2)}z`;
		};
		por("facho", `<linearGradient id="luz" x1="1" x2="0"><stop stop-color="${noite ? "#ffffff" : t.destaque}" stop-opacity=".34"/><stop offset="1" stop-color="${noite ? "#ffffff" : t.destaque}" stop-opacity="0"/></linearGradient><path d="M${fx} ${fy - 55}l-${alcance}-46v92z" fill="url(#luz)"/>`);
		por("farol", `<path d="M${fx - 9} ${fy - 36}h18l10 190h-38z" fill="${noite ? t.texto : "#ffffff"}"/><path d="${[
			.6,
			1.8,
			3
		].map(listra).join("")}M${fx - 14} ${fy - 44}h28v9h-28zM${fx - 11} ${fy - 67}l11-12 11 12z" fill="${t.destaque}"/><path d="M${fx - 7} ${fy - 67}h14v23h-14z" fill="${noite ? "#fff2c2" : t.texto}"/>`);
		const claro = misturar(t.agua[0], t.fundo, .55);
		por("atras", `<path d="${ondinha(p.w, p.base - 34, 26, 240, p.h)}" fill="${claro}"/>`, void 0, 0);
		por("atras", `<path d="${ondinha(p.w, p.base - 12, 20, 180, p.h)}" fill="${misturar(t.agua[0], t.fundo, .3)}"/>`, void 0, 1);
		if (ctx.movimento !== "mergulho") por("barco", `<g transform="translate(${pt(p.rota[Math.round(p.rota.length * .3)])})">${barco(t.texto, t.destaque, misturar(t.texto, t.fundo, .25))}</g>`);
		por("agua", `<path d="${curva(p.crista)}V${p.h}H-20z" fill="url(#agua)"/><path d="${curva(p.crista)}" fill="none" stroke="${misturar(t.agua[0], "#ffffff", .62)}" stroke-width="3.5"/>`);
		por("areia", `<path d="${curva(Array.from({ length: 9 }, (_, k) => [k * p.w / 8, p.areia + (k % 2 ? -7 : 5) + s() * 5]))}V${p.h}H0z" fill="${t.areia}"/>`);
		for (let k = 0; k < (cel ? 7 : 13); k++) {
			const x = 20 + (k + s() * .7) * (p.w - 40) / (cel ? 7 : 13), a = 22 + s() * 34;
			por("alga", `<path d="M${n1(x)} ${p.areia + 4}q-9 ${n1(-a / 3)} 0 ${n1(-a / 2)}t0 ${n1(-a / 2)}" fill="none" stroke="${misturar(t.agua[1], k % 2 ? t.linhas[4] : t.linhas[0], .5)}" stroke-width="5" stroke-linecap="round"/>`, void 0, k);
		}
		let ultimo = -99;
		for (const m of d.meses) {
			const x = p.margem + (m.semana + .5) * p.passo;
			if (x - ultimo < (cel ? 62 : 40) || x > p.w - 40) continue;
			ultimo = x;
			por("mes", pin.escrever(x, p.areia + (cel ? 42 : 38), m.nome, "texto", cel ? 21 : 17, misturar(t.texto, t.areia, .2), { ancora: "meio" }), m.i);
		}
		const corDe = (data) => noite ? t.linhas[(+data.slice(5, 7) - 1) % 6] : misturar(t.linhas[(+data.slice(5, 7) - 1) % 6], "#ffffff", .68);
		p.peixes.forEach((q, i) => {
			if (!q || i === d.recorde) return;
			const volta = d.dias[i].dia % 2 ? -1 : 1;
			por("peixe", `<use href="#px" transform="translate(${n1(q.x)} ${n1(q.y)})scale(${n1(q.tam * volta * 10) === "0" ? volta : +(q.tam * volta).toFixed(2)} ${+q.tam.toFixed(2)})" fill="${corDe(d.dias[i].data)}"/>`, i, d.dias[i].dia);
		});
		if (ctx.movimento === "mergulho") por("sub", `<g transform="translate(${n1(p.w * .3)} ${p.base + 100})">${submarino(t.destaque, t.texto, t.agua[1])}</g>`);
		if (p.baleia) {
			const q = d.dias[d.recorde], [x, y] = p.baleia, rot = `${numero(q.n, d.idioma)} ${tx.em} ${diaMes(q.data, d.idioma)}`, tam = cel ? 23 : 19;
			const fim = x + 72 + pin.medir(rot, "texto", tam) > p.w - 20;
			const corpo = noite ? "#f7f4ee" : "#ffffff";
			por("baleia", `<g transform="translate(${n1(x)} ${n1(y)})"><g${fim ? "" : " transform=\"scale(-1 1)\""}><path d="M50 2C46-24 14-30-10-18-24-11-32-6-42-8-50-10-55-17-58-22-61-14-58-5-50 0-57 2-61 7-61 13-52 12-44 9-38 8-20 20 12 24 34 18 45 15 51 11 50 2z" fill="${corpo}"/><path d="M49 6C34 12 10 14-8 6 8 22 48 22 49 6z" fill="${misturar(corpo, t.agua[1], .3)}"/><circle cx="34" cy="-4" r="2.7" fill="${t.agua[1]}"/></g></g>` + pin.escrever(x + (fim ? -72 : 72), y + 7, rot, "placa", tam, "#ffffff", { ancora: fim ? "fim" : "inicio" }), d.recorde);
		}
		if (tempestade) {
			for (let k = 0; k < (cel ? 34 : 64); k++) por("chuva", `<path d="M${n1(s() * (p.w + 80))} ${n1(130 + s() * 40)}l-6 22" stroke="${t.texto}" stroke-width="1.8" opacity=".5"/>`, void 0, s());
			por("raio", `<path d="M${n1(p.w * .46)} ${cel ? 168 : 158}l-26 52h20l-18 48 52-64h-22l22-36z" fill="${noite ? "#fff6cf" : "#ffffff"}"/>`);
		}
		const tit = pin.caber(tx.titulo(d.nome), "placa", cel ? 40 : 42, p.w - 2 * (cel ? 32 : 56), 25);
		por("texto", pin.escrever(cel ? 32 : 56, cel ? 70 : 78, tit.texto, "placa", tit.tam, t.texto, { espaco: -.01 }));
		const a = d.total ? tx.total(numero(d.total, d.idioma), d.total === 1) : tx.vazio, b = d.total ? tx.seq(d.sequencia) : "";
		if (cel) {
			const c = pin.caber(a, "texto", 25, 576, 20);
			por("texto", pin.escrever(32, 108, c.texto, "texto", c.tam, t.texto2) + (b ? pin.escrever(32, 140, b, "texto", 25, t.texto2) : ""));
		} else por("texto", pin.escrever(56, 112, b ? `${a}, ${b}` : a, "texto", 21, t.texto2));
		return {
			pecas,
			css: ""
		};
	},
	animacao(_d, p, ctx) {
		const bravo = ctx.movimento === "tempestade", cel = ctx.celular;
		const rota = curva(p.rota);
		return {
			css: `.w0{animation:w0 ${bravo ? 3.4 : 13}s linear infinite}@keyframes w0{to{transform:translateX(240px)}}.w1{animation:w1 ${bravo ? 2.2 : 8}s linear infinite}@keyframes w1{to{transform:translateX(-180px)}}.m{transform-origin:0 ${p.h}px;animation:m ${bravo ? 1.9 : 5}s ease-in-out infinite alternate}@keyframes m{to{transform:scaleY(${bravo ? .955 : .985})}}.f{animation:f 4s ease-in-out infinite alternate}@keyframes f{to{transform:translate(9px,3px)}}.g{animation:g 4.6s ease-in-out infinite alternate}@keyframes g{to{transform:translate(-9px,-3px)}}.e{animation:e .8s ease both}@keyframes e{from{opacity:0}}.b{animation:b 6s ease-in-out infinite alternate}@keyframes b{from{transform:translate(-12px,4px)}to{transform:translate(12px,-5px)}}.a{transform-box:fill-box;transform-origin:50% 100%;animation:a 3.4s ease-in-out infinite alternate}@keyframes a{from{transform:rotate(-9deg)}to{transform:rotate(9deg)}}.n{animation:n 40s ease-in-out infinite alternate}@keyframes n{to{transform:translateX(70px)}}.l{transform-box:fill-box;transform-origin:100% 50%;animation:l 7s ease-in-out infinite}@keyframes l{0%,100%{transform:scaleX(1)}50%{transform:scaleX(.04)}}` + (bravo ? `.c{animation:c .75s linear infinite}@keyframes c{from{transform:translate(0,0);opacity:0}15%{opacity:1}to{transform:translate(-46px,${cel ? 170 : 180}px);opacity:0}}.z{animation:z 7s linear infinite}@keyframes z{0%,60%,100%{opacity:0}62%,66%{opacity:1}74%{opacity:0}}` : ""),
			vestir(q) {
				const atraso = (ms) => `style="animation-delay:${Math.round(ms)}ms"`;
				switch (q.tipo) {
					case "atras": return `<g class="w${q.ordem}">${q.svg}</g>`;
					case "agua": return `<g class="m">${q.svg}</g>`;
					case "nuvem": return `<g class="n" ${atraso(-q.ordem * 9e3)}>${q.svg}</g>`;
					case "facho": return `<g class="l">${q.svg}</g>`;
					case "alga": return `<g class="a" ${atraso(-q.ordem * 700)}>${q.svg}</g>`;
					case "peixe": return `<g class="e" ${atraso(200 + p.peixes[q.i].x / p.w * 2200)}><g class="${q.ordem % 2 ? "g" : "f"}" ${atraso(-(q.i * 613 % 4e3))}>${q.svg}</g></g>`;
					case "baleia": return `<g class="e" ${atraso(2300)}><g class="b">${q.svg}</g></g>`;
					case "chuva": return `<g class="c movel" ${atraso(-q.ordem * 750)}>${q.svg}</g>`;
					case "raio": return `<g class="z movel">${q.svg}</g>`;
					case "barco": {
						const miolo = q.svg.replace(/^<g transform="[^"]+">/, "").replace(/<\/g>$/, "");
						const dur = bravo ? 17 : 34;
						return `<g><g>${miolo}<animateTransform attributeName="transform" type="rotate" values="${bravo ? "-13;13;-13" : "-4;4;-4"}" dur="${bravo ? 1.8 : 4}s" repeatCount="indefinite" calcMode="spline" keyTimes="0;.5;1" keySplines=".45 0 .55 1;.45 0 .55 1"/></g><animateMotion dur="${dur}s" begin="-${n1(dur * .2)}s" repeatCount="indefinite" path="${rota}"/></g>`;
					}
					case "sub": {
						const miolo = q.svg.replace(/^<g transform="[^"]+">/, "").replace(/<\/g>$/, ""), y = p.base + 90, f = p.areia - 62;
						return `<g>${miolo}<animateMotion dur="26s" begin="-5s" repeatCount="indefinite" path="M-190 ${y}C${n1(p.w * .3)} ${y} ${n1(p.w * .25)} ${f} ${n1(p.w * .5)} ${f}S${n1(p.w * .75)} ${y + 20} ${p.w + 130} ${y + 30}"/></g>`;
					}
					default: return q.svg;
				}
			}
		};
	},
	descricao(d) {
		const tx = T$2[d.idioma];
		if (!d.total) return `${tx.titulo(d.nome)}. ${tx.vazio}.`;
		const q = d.dias[d.recorde];
		return `${tx.titulo(d.nome)}: ${tx.total(numero(d.total, d.idioma), d.total === 1)}. ${tx.cheio}: ${diaMes(q.data, d.idioma)}, ${numero(q.n, d.idioma)}. ${tx.seq(d.sequencia).replace(/^./, (c) => c.toUpperCase())}.`;
	},
	marcas(d, p) {
		return listaDeDias(d, p.w, p.h, (i) => i === d.recorde ? p.baleia : p.peixes[i] && [p.peixes[i].x, p.peixes[i].y], (i) => (p.peixes[i]?.tam ?? 1) * 2.4);
	},
	guias: (d, p) => [
		curva(p.crista),
		curva(p.rota),
		`M0 ${p.base}H${p.w}`,
		`M0 ${p.areia}H${p.w}`,
		...d.meses.map((m) => `M${n1(p.margem + m.semana * p.passo)} ${p.base - 130}V${p.areia}`)
	],
	destaque: (d) => Math.max(0, d.recorde),
	seguir(d, p, i) {
		const q = d.dias[i], f = p.peixes[i], b = i === d.recorde ? p.baleia : null;
		return {
			titulo: `${diaMes(q.data, d.idioma)}, ${q.n} ${q.n === 1 ? "contribuição" : "contribuições"}`,
			dado: q,
			posicao: b ? {
				baleia: true,
				x: +b[0].toFixed(1),
				y: +b[1].toFixed(1)
			} : f && {
				x: +f.x.toFixed(1),
				y: +f.y.toFixed(1),
				tamanho: +f.tam.toFixed(2)
			}
		};
	}
};
/** Um ano de números em grade de semanas, em dois blocos quando a tela é estreita. É a etapa "dados" do mar e do disco. */
function listaDeDias(d, w, h, lugar, raio) {
	const blocos = w > 700 ? 1 : 2, cols = Math.ceil(d.semanas / blocos), dx = (w - 60) / cols, dy = Math.min(44, (h - 160) / (8 * blocos - 2));
	const tam = Math.min(17, dx * .8 / (.6 * String(d.maximo).length));
	return d.dias.map((q, i) => {
		const k = Math.floor(q.semana / cols);
		return {
			i,
			texto: String(q.n),
			altura: 0,
			tam,
			raio: raio(i),
			lugar: lugar(i),
			lista: [30 + (q.semana % cols + .5) * dx, h / 2 + (k * 8 + q.dia - (blocos * 8 - 2) / 2) * dy]
		};
	});
}
var barco = (casco, vela, vela2) => `<path d="M-25-12H27L17 4H-17z" fill="${casco}"/><path d="M-1-12V-62" stroke="${casco}" stroke-width="3"/><path d="M2-60Q24-38 25-18H2z" fill="${vela}"/><path d="M-4-52Q-17-34-19-18H-4z" fill="${vela2}"/>`;
var submarino = (corpo, detalhe, fundo) => `<linearGradient id="foco"><stop stop-color="#fff" stop-opacity=".34"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><path d="M48-2L230-54V60L48 8z" fill="url(#foco)"/><path d="M-50-13l-14-10v46l14-10z" fill="${detalhe}"/><path d="M-6-22v-14h16v-12h5v12h3v14z" fill="${corpo}"/><rect x="-54" y="-23" width="106" height="46" rx="23" fill="${corpo}"/><g fill="${fundo}" stroke="${detalhe}" stroke-width="4"><circle cx="-22" r="8"/><circle cx="4" r="8"/><circle cx="30" r="8"/></g>`;
// ../motor/src/cards/disco.ts
var T$1 = {
	pt: {
		titulo: (n) => `O disco de ${n}`,
		lado: "Lado A",
		total: (n, um) => `${n} ${um ? "contribuição" : "contribuições"} em 12 meses`,
		vazio: "Disco virgem: nenhuma contribuição em 12 meses",
		cheio: "Mês mais cheio"
	},
	en: {
		titulo: (n) => `${n}’s record`,
		lado: "Side A",
		total: (n, um) => `${n} ${um ? "contribution" : "contributions"} in 12 months`,
		vazio: "Blank record: no contributions in 12 months",
		cheio: "Busiest month"
	}
};
var VOLTA = 48;
var polar = (c, r, graus) => [c[0] + r * Math.cos(graus * Math.PI / 180), c[1] + r * Math.sin(graus * Math.PI / 180)];
var disco = {
	id: "disco",
	movimentos: [
		"tocar",
		"equalizador",
		"arranhar"
	],
	dados(perfil, ctx) {
		const ano = lerAno(perfil), faixas = [];
		ano.dias.forEach((d, i) => {
			if (!i || d.data.endsWith("-01")) faixas.push({
				nome: `${mes(d.data, ctx.idioma)} ${d.data.slice(2, 4)}`,
				de: i,
				ate: i,
				total: 0,
				cor: ctx.tema.linhas[(+d.data.slice(5, 7) - 1) % 6]
			});
			const f = faixas.at(-1);
			f.ate = i + 1;
			f.total += d.n;
		});
		return {
			...ano,
			nome: perfil.nome || perfil.login,
			login: perfil.login,
			idioma: ctx.idioma,
			faixas,
			maior: Math.max(1, ...faixas.map((f) => f.total))
		};
	},
	posicoes(d, ctx) {
		const cel = ctx.celular, w = cel ? 640 : 1200, r = cel ? 262 : 270;
		const c = cel ? [300, 464] : [326, 320];
		const r0 = 104, n = Math.max(1, d.dias.length);
		const sulcos = d.dias.map((q, i) => ({
			ang: (i + .5) / n * 360,
			r: q.n ? 116 + Math.sqrt(q.n / Math.max(d.maximo, 8)) * (r - r0 - 32) : 107
		}));
		const texto = cel ? [32, 70] : [700, 92];
		const metade = Math.ceil(d.faixas.length / 2);
		const linhas = d.faixas.map((_, k) => cel ? [32 + (k >= metade ? 300 : 0), 800 + k % metade * 42] : [700, 186 + k * Math.min(33, 416 / Math.max(1, d.faixas.length))]);
		return {
			w,
			h: cel ? 800 + (metade - 1) * 42 + 44 : 640,
			c,
			r,
			r0,
			rSelo: 84,
			agulha: -38,
			sulcos,
			linhas,
			larg: cel ? 276 : 444,
			texto
		};
	},
	formas(d, p, ctx) {
		const t = ctx.tema, pin = ctx.pincel, cel = ctx.celular, noite = t.id === "noite", tx = T$1[d.idioma], [cx, cy] = p.c;
		const pecas = [];
		const por = (tipo, svg, i, ordem) => pecas.push({
			tipo,
			svg,
			i,
			ordem
		});
		const vinil = noite ? misturar(t.areia, "#000000", .25) : misturar(t.texto, "#000000", .2);
		por("fundo", `<rect width="${p.w}" height="${p.h}" fill="${t.fundo}"/><circle cx="${cx}" cy="${cy}" r="${p.r + 14}" fill="${misturar(t.texto, t.fundo, .86)}"/><circle cx="${cx}" cy="${cy}" r="${p.r}" fill="${vinil}"/><g fill="none" stroke="#fff" opacity=".1">${[
			.16,
			.34,
			.52,
			.7,
			.88
		].map((f) => `<circle cx="${cx}" cy="${cy}" r="${n1(p.r0 + f * (p.r - p.r0))}"/>`).join("")}</g>`);
		d.faixas.forEach((f, k) => {
			const cor = noite ? f.cor : misturar(f.cor, "#ffffff", .5);
			for (let i = f.de; i < f.ate; i++) {
				const s = p.sulcos[i], a = polar(p.c, p.r0, s.ang + p.agulha), b = polar(p.c, s.r, s.ang + p.agulha);
				por("sulco", `<path d="M${n1(a[0])} ${n1(a[1])}L${n1(b[0])} ${n1(b[1])}" stroke="${cor}" stroke-width="2.7" stroke-linecap="round"${d.dias[i].n ? "" : " opacity=\".45\""}/>`, i, k);
			}
		});
		const nome = pin.caber("@" + d.login, "placa", 19, 128, 10);
		por("selo", `<circle cx="${cx}" cy="${cy}" r="${p.rSelo}" fill="${t.destaque}"/><path d="M${cx - p.rSelo} ${cy}a${p.rSelo} ${p.rSelo} 0 0 0 ${2 * p.rSelo} 0z" fill="${t.texto}"/><circle cx="${cx}" cy="${cy}" r="7" fill="${t.fundo}"/>` + pin.escrever(cx, cy - 30, nome.texto, "placa", nome.tam, t.fundo, { ancora: "meio" }) + pin.escrever(cx, cy + 46, tx.lado, "placa", 19, t.fundo, { ancora: "meio" }));
		const pivo = cel ? [582, 214] : [634, 84], ponta = polar(p.c, p.r - 26, p.agulha);
		const ang = Math.atan2(ponta[1] - pivo[1], ponta[0] - pivo[0]) * 180 / Math.PI, comp = Math.hypot(ponta[0] - pivo[0], ponta[1] - pivo[1]);
		const metal = misturar(t.texto, t.fundo, .12);
		por("braco", `<g transform="translate(${pivo[0]} ${pivo[1]})"><circle r="27" fill="${misturar(t.texto, t.fundo, .7)}"/><g transform="rotate(${n1(ang)})"><path d="M-34 0H${n1(comp - 20)}" stroke="${metal}" stroke-width="7" stroke-linecap="round"/><rect x="-46" y="-11" width="26" height="22" rx="4" fill="${metal}"/><rect x="${n1(comp - 30)}" y="-10" width="34" height="20" rx="3" fill="${t.destaque}"/></g><circle r="10" fill="${t.fundo}"/></g>`);
		const [x, y] = p.texto;
		const tit = pin.caber(tx.titulo(d.nome), "placa", cel ? 40 : 42, cel ? 576 : p.larg, 25), frase = d.total ? tx.total(numero(d.total, d.idioma), d.total === 1) : tx.vazio;
		const sub = pin.caber(frase, "texto", cel ? 25 : 21, cel ? 520 : p.larg, 16);
		por("texto", pin.escrever(x, y, tit.texto, "placa", tit.tam, t.texto, { espaco: -.01 }) + pin.escrever(x, y + (cel ? 40 : 36), sub.texto, "texto", sub.tam, t.texto2));
		d.faixas.forEach((f, k) => {
			const [lx, ly] = p.linhas[k], tam = cel ? 23 : 20, num = numero(f.total, d.idioma), bx = lx + (cel ? 84 : 92), vao = p.larg - (cel ? 84 : 92) - (cel ? 72 : 78);
			por("faixa", pin.escrever(lx, ly, f.nome, "texto", tam, t.texto2) + (f.total ? `<rect x="${bx}" y="${n1(ly - tam * .55)}" width="${n1(Math.max(2, f.total / d.maior * vao))}" height="${cel ? 9 : 8}" rx="2" fill="${f.cor}"/>` : "") + pin.escrever(lx + p.larg, ly, num, "placa", tam, t.texto, { ancora: "fim" }), void 0, k);
		});
		return {
			pecas,
			css: ""
		};
	},
	animacao(d, p, ctx) {
		const [cx, cy] = p.c, n = Math.max(1, d.dias.length), mov = ctx.movimento;
		const s = ctx.sorteio, batida = Array.from({ length: 24 }, () => [
			.45 + s() * .5,
			.1 + s() * .35,
			.7 + s() * .7
		]);
		const css = [
			`.r{transform-origin:${cx}px ${cy}px;animation:r ${mov === "arranhar" ? 9 : VOLTA}s ${mov === "arranhar" ? "ease-in-out" : "linear"} infinite}`,
			mov === "arranhar" ? "@keyframes r{0%{transform:rotate(0)}14%{transform:rotate(-62deg)}19%{transform:rotate(-22deg)}25%{transform:rotate(-78deg)}30%{transform:rotate(-34deg)}36%{transform:rotate(-96deg)}62%{transform:rotate(-210deg)}68%{transform:rotate(-168deg)}74%{transform:rotate(-236deg)}79%{transform:rotate(-190deg)}to{transform:rotate(-360deg)}}" : "@keyframes r{to{transform:rotate(-360deg)}}",
			`.d{stroke-dasharray:1 2;animation:d .9s ease-out both}@keyframes d{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}`,
			`.o{animation:o .5s ease both}@keyframes o{from{opacity:0}}`,
			`.b{transform-origin:${ctx.celular ? "582px 214px" : "634px 84px"};animation:b 1.2s cubic-bezier(.4,0,.2,1) both${mov === "arranhar" ? "" : ",j 1.3s ease-in-out 1.3s infinite alternate"}}@keyframes b{from{transform:rotate(-24deg)}}@keyframes j{to{transform:rotate(.7deg)}}`,
			...mov === "equalizador" ? batida.map(([a, b, t], k) => `.q${k}{stroke-dasharray:1 2;animation:q${k} ${n1(t)}s ease-in-out infinite alternate}@keyframes q${k}{from{stroke-dashoffset:${n1(a)}}to{stroke-dashoffset:${n1(b * .2)}}}`) : [],
			...mov === "tocar" ? d.faixas.map((f, k) => {
				const a = +(f.de / n * 100).toFixed(2), b = +(f.ate / n * 100).toFixed(2);
				return `.f${k}{animation:f${k} ${VOLTA}s linear infinite}@keyframes f${k}{0%${a > 0 ? `,${a}%` : ""}{opacity:${a > 0 ? ".42" : "1"}}${a > 0 ? `${+(a + .4).toFixed(2)}%{opacity:1}` : ""}${b < 100 ? `${b}%{opacity:1}${+(b + .4).toFixed(2)}%,100%{opacity:.42}` : "100%{opacity:1}"}}`;
			}) : []
		].join("");
		let aberto = false;
		return {
			css,
			vestir(q) {
				const abre = !aberto && q.tipo === "sulco" ? (aberto = true, "<g class=\"r\">") : "";
				switch (q.tipo) {
					case "sulco": return abre + (mov === "equalizador" ? q.svg.replace("<path", `<path pathLength="1" class="q${Math.floor(q.i / 4) % 24}"`) : q.svg.replace("<path", `<path pathLength="1" class="d" style="animation-delay:${Math.round(200 + q.i / n * 1500)}ms"`));
					case "selo": return aberto ? q.svg + "</g>" : q.svg;
					case "braco": return `<g class="b">${q.svg}</g>`;
					case "faixa": return mov === "tocar" ? `<g class="f${q.ordem}">${q.svg}</g>` : `<g class="o" style="animation-delay:${300 + q.ordem * 80}ms">${q.svg}</g>`;
					default: return q.svg;
				}
			}
		};
	},
	descricao(d) {
		const tx = T$1[d.idioma];
		if (!d.total) return `${tx.titulo(d.nome)}. ${tx.vazio}.`;
		const f = d.faixas.find((q) => q.total === d.maior);
		return `${tx.titulo(d.nome)}: ${tx.total(numero(d.total, d.idioma), d.total === 1)}. ${tx.cheio}: ${f.nome}, ${numero(f.total, d.idioma)}.`;
	},
	marcas: (d, p) => listaDeDias(d, p.w, p.h, (i) => polar(p.c, p.sulcos[i].r, p.sulcos[i].ang + p.agulha), (i) => d.dias[i].n ? 2 : 1.2),
	guias(d, p) {
		const circulo = (r) => `M${p.c[0] - r} ${p.c[1]}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
		return [
			circulo(p.r),
			circulo(p.r0),
			circulo(p.rSelo),
			...d.faixas.map((f) => {
				const a = f.de / Math.max(1, d.dias.length) * 360 + p.agulha;
				return `M${polar(p.c, p.r0, a).map(n1).join(" ")}L${polar(p.c, p.r, a).map(n1).join(" ")}`;
			}),
			...p.linhas.map(([x, y]) => `M${x} ${n1(y)}h${p.larg}`)
		];
	},
	destaque: (d) => Math.max(0, d.recorde),
	seguir(d, p, i) {
		const q = d.dias[i], s = p.sulcos[i], f = d.faixas.find((v) => i < v.ate);
		return {
			titulo: `${diaMes(q.data, d.idioma)}, ${q.n} ${q.n === 1 ? "contribuição" : "contribuições"}`,
			dado: {
				data: q.data,
				n: q.n,
				faixa: f.nome
			},
			posicao: {
				angulo: +s.ang.toFixed(1),
				raio: +s.r.toFixed(1)
			}
		};
	}
};
// ../motor/src/cards/metro.ts
var T = {
	pt: {
		titulo: (n) => `A rede de ${n}`,
		vazio: "Rede em obras.",
		vazio2: "Nenhum projeto público com linguagem definida.",
		projetos: (n, parcial) => n === 1 ? "1 projeto" : `${n} projetos${parcial ? " com mais estrelas" : ""}`,
		sub: "cada linha é uma linguagem, cada estação é um projeto"
	},
	en: {
		titulo: (n) => `${n}’s network`,
		vazio: "Network under construction.",
		vazio2: "No public projects with a known language.",
		projetos: (n, parcial) => n === 1 ? "1 project" : parcial ? `${n} most starred projects` : `${n} projects`,
		sub: "each line is a language, each station a project"
	}
};
var metro = {
	id: "metro",
	movimentos: [
		"trens",
		"rush",
		"obra"
	],
	dados(perfil, ctx) {
		const maxLinhas = ctx.celular ? 4 : 5, maxEst = ctx.celular ? 4 : 7;
		const grupos = /* @__PURE__ */ new Map();
		perfil.repos.forEach((r, i) => {
			if (r.copia || !r.linguagem) return;
			grupos.set(r.linguagem, [...grupos.get(r.linguagem) ?? [], i]);
		});
		const ordem = [...grupos].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1));
		const fim = perfil.dias.length ? dia(perfil.dias.at(-1)[0]) : Math.max(...perfil.repos.map((r) => dia(r.atualizadoEm)), dia(perfil.criadoEm));
		const linhas = ordem.slice(0, maxLinhas).map(([linguagem, ids], k) => {
			const melhores = [...ids].sort((a, b) => perfil.repos[b].estrelas - perfil.repos[a].estrelas || (perfil.repos[a].criadoEm < perfil.repos[b].criadoEm ? -1 : 1) || a - b).slice(0, maxEst);
			return {
				linguagem,
				total: ids.length,
				cor: ctx.tema.linhas[k],
				ultimo: Math.max(...ids.map((i) => dia(perfil.repos[i].atualizadoEm))),
				estacoes: melhores.map((i) => {
					const r = perfil.repos[i];
					return {
						repo: i,
						nome: r.nome,
						estrelas: r.estrelas,
						quando: dia(r.criadoEm),
						ano: r.criadoEm.slice(0, 4)
					};
				}).sort((a, b) => a.quando - b.quando || a.repo - b.repo)
			};
		});
		return {
			nome: perfil.nome || perfil.login,
			idioma: ctx.idioma,
			inicio: dia(perfil.criadoEm),
			fim,
			ano: +perfil.criadoEm.slice(0, 4),
			linhas,
			outras: Math.max(0, ordem.length - maxLinhas),
			projetos: ordem.reduce((s, [, v]) => s + v.length, 0),
			parcial: perfil.repos.length >= 100 && perfil.repositorios > perfil.repos.length,
			nomes: perfil.repos.map((r) => r.nome)
		};
	},
	posicoes(d, ctx) {
		const cel = ctx.celular, n = d.linhas.length;
		const w = cel ? 640 : 1200, topo = cel ? 210 : 190;
		const vao = cel ? 118 : n > 4 ? 84 : 96;
		const pe = topo + Math.max(n - 1, 1) * vao;
		const h = Math.round(pe + (cel ? 130 : 108));
		const meio = (topo + pe) / 2, hub = [cel ? 52 : 88, meio], fim = w - (cel ? 40 : 218);
		const fimEst = fim - (cel ? 150 : 0);
		const feixe = cel ? 13 : 12, curva = 14;
		const vagas = [];
		for (let a = 0, b = n - 1; a <= b; a++, b--) {
			vagas.push(a);
			if (a !== b) vagas.push(b);
		}
		const fila = d.linhas.map((l, i) => ({
			i,
			t: l.estacoes[0].quando
		})).sort((a, b) => a.t - b.t || a.i - b.i);
		const vaga = [];
		fila.forEach((f, k) => {
			vaga[f.i] = vagas[k];
		});
		const xi = hub[0] + (cel ? 64 : 92), tempos = d.linhas.flatMap((l) => l.estacoes.map((e) => e.quando)).sort((a, b) => a - b);
		const marcos = [
			[d.inicio, 0],
			...tempos.map((t, k) => [t, (k + 1) / (tempos.length + 1)]),
			[d.fim, 1]
		];
		const tempoTotal = Math.max(1, d.fim - d.inicio);
		const xDe = (t) => {
			let k = 1;
			while (k < marcos.length - 1 && marcos[k][0] < t) k++;
			const [a, pa] = marcos[k - 1], [b, pb] = marcos[k];
			const lugar = b > a ? pa + (pb - pa) * Math.max(0, Math.min(1, (t - a) / (b - a))) : pb;
			const real = Math.max(0, Math.min(1, (t - d.inicio) / tempoTotal));
			return xi + (fimEst - xi) * (.4 * real + .6 * lugar);
		};
		const trilhos = [];
		const saidas = {
			cima: hub[0] + 16,
			baixo: hub[0] + 16
		};
		for (const { i } of fila) {
			const l = d.linhas[i], v = vaga[i];
			const y = n === 1 ? meio : topo + v * vao, yHub = meio + (v - (n - 1) / 2) * feixe;
			const dy = Math.abs(y - yHub), lado = y < yHub ? "cima" : "baixo";
			const xs = l.estacoes.map((e) => xDe(e.quando));
			const sai = Math.max(saidas[lado], Math.min(xs[0] - dy - 22, hub[0] + (cel ? 70 : 300)));
			if (dy > 1) saidas[lado] = sai + feixe + 4;
			const primeiro = sai + dy + 22, min = Math.min(cel ? 64 : 52, (fimEst - 34 - primeiro) / Math.max(1, xs.length - 1));
			for (let k = 0; k < xs.length; k++) xs[k] = Math.max(xs[k], k ? xs[k - 1] + min : primeiro);
			for (let k = xs.length - 1, teto = fimEst - 34; k >= 0; k--, teto -= min) xs[k] = Math.min(xs[k], teto);
			const para = Math.min(fim, Math.max(xs.at(-1) + 26, xDe(l.ultimo)));
			const ate = d.fim - l.ultimo < 365 ? fim : para, s = Math.sign(y - yHub), c = Math.min(curva, dy / 2);
			trilhos[i] = {
				y,
				yHub,
				sai,
				para: ate,
				traco: dy > 1 ? `M${n1(hub[0])} ${n1(yHub)}H${n1(sai - c)}Q${n1(sai)} ${n1(yHub)} ${n1(sai + c * .7)} ${n1(yHub + s * c * .7)}L${n1(sai + dy - c * .7)} ${n1(y - s * c * .7)}Q${n1(sai + dy)} ${n1(y)} ${n1(sai + dy + c)} ${n1(y)}H${n1(ate)}` : `M${n1(hub[0])} ${n1(y)}H${n1(ate)}`,
				morto: ate < fim ? `M${n1(ate)} ${n1(y)}H${n1(fim)}` : "",
				paradas: xs.map((x) => ({
					x,
					y,
					rotulo: null
				}))
			};
		}
		const caixas = trilhos.map((t) => [
			fimEst - 8,
			t.y - 22,
			w,
			t.y + 22
		]);
		const tam = cel ? 21 : 16;
		const bate = (c) => c[0] < 12 || c[2] > w - 12 || caixas.some((o) => c[0] < o[2] && c[2] > o[0] && c[1] < o[3] && c[3] > o[1]) || trilhos.some((t) => {
			const dy = t.y - t.yHub;
			for (let q = 0; q <= 10; q++) {
				const x = t.sai + Math.abs(dy) * q / 10, yy = t.yHub + dy * q / 10;
				if (x > c[0] - 6 && x < c[2] + 6 && yy > c[1] - 4 && yy < c[3] + 4) return true;
			}
			return t.yHub > c[1] && t.yHub < c[3] && c[0] < t.sai;
		});
		const todas = d.linhas.flatMap((l, i) => l.estacoes.map((e, k) => ({
			i,
			k,
			e
		}))).sort((a, b) => b.e.estrelas - a.e.estrelas || a.i - b.i || a.k - b.k);
		for (const { i, k, e } of todas) {
			const q = trilhos[i].paradas[k], larg = ctx.pincel.medir(rotulo(e, d.idioma), "texto", tam) + (e.estrelas ? tam * 1.25 : 0);
			const opcoes = [
				[
					0,
					-19,
					"meio"
				],
				[
					0,
					19 + tam * .72,
					"meio"
				],
				[
					-9,
					-19,
					"inicio"
				],
				[
					9,
					-19,
					"fim"
				],
				[
					-9,
					19 + tam * .72,
					"inicio"
				],
				[
					9,
					19 + tam * .72,
					"fim"
				]
			];
			for (const [ox, oy, ancora] of opcoes) {
				const x0 = q.x + ox - (ancora === "meio" ? larg / 2 : ancora === "fim" ? larg : 0);
				const c = [
					x0 - 5,
					q.y + oy - tam * .8,
					x0 + larg + 5,
					q.y + oy + tam * .28
				];
				if (bate(c)) continue;
				caixas.push(c);
				q.rotulo = {
					x: x0,
					y: q.y + oy,
					ancora: "inicio"
				};
				break;
			}
		}
		const anos = [];
		const fimAno = (/* @__PURE__ */ new Date(d.fim * 864e5)).getUTCFullYear();
		for (let a = d.ano + 1; a <= fimAno && n; a++) {
			const x = xDe(Date.UTC(a, 0, 1) / 864e5);
			if (x - (anos.at(-1)?.x ?? hub[0]) >= (cel ? 78 : 62) && x < fimEst - 10) anos.push({
				x,
				ano: a
			});
		}
		return {
			w,
			h,
			hub,
			alto: Math.max(n - 1, 0) * feixe,
			trilhos,
			anos,
			topo,
			pe,
			fim
		};
	},
	formas(d, p, ctx) {
		const t = ctx.tema, pin = ctx.pincel, cel = ctx.celular, pecas = [], tx = T[d.idioma];
		const por = (tipo, svg, ordem, i) => pecas.push({
			tipo,
			svg,
			ordem,
			i
		});
		const m = cel ? 32 : 56, grosso = cel ? 9 : 8;
		por("fundo", `<rect width="${p.w}" height="${p.h}" fill="${t.fundo}"/>`);
		const tit = pin.caber(tx.titulo(d.nome), "placa", cel ? 38 : 40, p.w - 2 * m, cel ? 25 : 24);
		por("texto", pin.escrever(m, cel ? 76 : 82, tit.texto, "placa", tit.tam, t.texto, { espaco: -.01 }));
		if (!d.linhas.length) {
			const y = (p.topo + p.pe) / 2;
			por("trilho", `<path d="M${m} ${n1(y)}H${p.w - m}" stroke="${t.suave}" stroke-width="${grosso}" stroke-dasharray="26 16"/>`, 0);
			por("texto", pin.escrever(m, y + 62, tx.vazio, "placa", cel ? 28 : 26, t.texto) + pin.escrever(m, y + (cel ? 100 : 94), tx.vazio2, "texto", cel ? 22 : 19, t.texto2));
			return {
				pecas,
				css: "path[stroke]{fill:none}"
			};
		}
		por("texto", pin.escrever(m, cel ? 116 : 114, cel ? tx.projetos(d.projetos, d.parcial) : `${tx.projetos(d.projetos, d.parcial)}, ${tx.sub}`, "texto", cel ? 24 : 19, t.texto2));
		for (const a of p.anos) por("ano", `<path d="M${n1(a.x)} ${p.topo - 34}V${n1(p.pe + 42)}" stroke="${t.borda}" stroke-width="1.5"/>` + pin.escrever(a.x, p.pe + (cel ? 72 : 66), String(a.ano), "texto", cel ? 20 : 15, t.suave, { ancora: "meio" }));
		d.linhas.forEach((l, i) => {
			const r = p.trilhos[i];
			if (r.morto) por("morto", `<path d="${r.morto}" stroke="${l.cor}" stroke-width="3" stroke-dasharray="3 9" opacity=".7"/>`, i);
			por("trilho", `<path d="${r.traco}" stroke="${l.cor}" stroke-width="${grosso}" stroke-linejoin="round"/>`, i);
		});
		d.linhas.forEach((l, i) => {
			por("trem", `<g transform="translate(${n1(p.trilhos[i].sai)} ${n1(p.trilhos[i].yHub)})">${trem(l.cor, t.fundo, t.texto)}</g>`, i);
		});
		d.linhas.forEach((l, i) => l.estacoes.forEach((e, k) => {
			const q = p.trilhos[i].paradas[k], tam = cel ? 21 : 16, forte = e.estrelas > 0 && q.rotulo;
			let s = `<circle cx="${n1(q.x)}" cy="${n1(q.y)}" r="${forte ? 8.5 : 6}" fill="${t.fundo}" stroke="${t.texto}" stroke-width="${forte ? 4 : 3}"/>`;
			if (q.rotulo) {
				const nome = curtoNome(e.nome);
				s += pin.escrever(q.rotulo.x, q.rotulo.y, nome, "texto", tam, t.texto);
				if (e.estrelas) {
					const x = q.rotulo.x + pin.medir(nome, "texto", tam) + tam * .3;
					s += estrela(x + tam * .45, q.rotulo.y - tam * .34, tam * .45, t.suave) + pin.escrever(x + tam * 1.15, q.rotulo.y, curto(e.estrelas, d.idioma), "texto", tam, t.suave);
				}
			}
			por("estacao", s, q.x, e.repo);
		}));
		d.linhas.forEach((l, i) => {
			const r = p.trilhos[i], tam = cel ? 22 : 18;
			if (cel) {
				const nome = pin.caber(`${l.linguagem} ${l.total}`, "placa", tam, 210, 15);
				const w = pin.medir(nome.texto, "placa", nome.tam) + 22;
				por("placa", `<rect x="${n1(p.fim - w + 22)}" y="${n1(r.y - 17)}" width="${n1(w)}" height="34" rx="5" fill="${l.cor}"/>` + pin.escrever(p.fim - w / 2 + 22, r.y + nome.tam * .35, nome.texto, "placa", nome.tam, tinta(l.cor), { ancora: "meio" }), i);
				return;
			}
			const nome = pin.caber(l.linguagem, "placa", tam, 132, 12);
			const w = pin.medir(nome.texto, "placa", nome.tam) + 24;
			por("placa", `<rect x="${n1(p.fim)}" y="${n1(r.y - 17)}" width="${n1(w)}" height="34" rx="5" fill="${l.cor}"/>` + pin.escrever(p.fim + 12, r.y + nome.tam * .36, nome.texto, "placa", nome.tam, tinta(l.cor)) + pin.escrever(p.fim + w + 10, r.y + 6, String(l.total), "texto", 18, t.texto2), i);
		});
		const meia = p.alto / 2 + 15, [hx, hy] = p.hub;
		por("hub", `<rect x="${n1(hx - 14)}" y="${n1(hy - meia)}" width="28" height="${n1(meia * 2)}" rx="14" fill="${t.fundo}" stroke="${t.texto}" stroke-width="5"/>` + pin.escrever(hx, hy + meia + (cel ? 32 : 28), String(d.ano), "placa", cel ? 22 : 18, t.texto, { ancora: "meio" }));
		return {
			pecas,
			css: "path[stroke]{fill:none}"
		};
	},
	animacao(d, p, ctx) {
		const mov = ctx.movimento, dur = 1700, OBRA = 18, FIM = .72;
		const alvo = mov === "obra" ? d.linhas.flatMap((l, i) => l.estacoes.map((_, k) => ({
			i,
			k
		}))) : [];
		const quando = (i, x) => {
			const t = p.trilhos[i], quina = Math.abs(t.y - t.yHub) * (Math.SQRT2 - 1);
			return (x - p.hub[0] + quina) / (t.para - p.hub[0] + quina) * FIM * 100;
		};
		return {
			css: `.t{stroke-dasharray:1;animation:t ${dur}ms cubic-bezier(.5,0,.2,1) both}@keyframes t{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}.o{transform-box:fill-box;transform-origin:center;animation:o .45s cubic-bezier(.2,1.6,.4,1) both}@keyframes o{from{opacity:0;transform:scale(.6)}}.v{animation:v .6s ease both}@keyframes v{from{opacity:0}}` + (mov === "rush" ? `.p{transform-box:fill-box;transform-origin:center;animation:p 2.4s ease-out infinite}@keyframes p{from{transform:scale(1);opacity:.9}70%,to{transform:scale(2.9);opacity:0}}` : "") + (mov === "obra" ? `.ob{stroke-dasharray:1;animation:ob ${OBRA}s linear infinite}@keyframes ob{0%{stroke-dashoffset:1;opacity:1}${FIM * 100}%,96%{stroke-dashoffset:0;opacity:1}99%,100%{stroke-dashoffset:0;opacity:0}}` + alvo.map(({ i, k }) => {
				const a = quando(i, p.trilhos[i].paradas[k].x);
				return `@keyframes e${i}_${k}{0%,${n1(a)}%{opacity:0}${n1(a + 1.5)}%,96%{opacity:1}99%,100%{opacity:0}}`;
			}).join("") : ""),
			vestir(q) {
				const atraso = (ms) => `style="animation-delay:${Math.round(ms)}ms"`;
				const noX = (x) => 350 + (x - p.hub[0]) / (p.fim - p.hub[0]) * dur * .8;
				switch (q.tipo) {
					case "trilho":
						if (!d.linhas.length) return q.svg;
						return mov === "obra" ? `<g opacity=".16">${q.svg}</g>` + q.svg.replace("<path", "<path class=\"ob\" pathLength=\"1\"") : q.svg.replace("<path", `<path class="t" pathLength="1" ${atraso(250 + q.ordem * 90)}`);
					case "morto": return `<g class="v" ${atraso(1900)}>${q.svg}</g>`;
					case "estacao":
						if (mov === "obra") {
							const i = p.trilhos.findIndex((_, l) => d.linhas[l].estacoes.some((e) => e.repo === q.i));
							return `<g style="animation:e${i}_${d.linhas[i].estacoes.findIndex((e) => e.repo === q.i)} ${OBRA}s linear infinite">${q.svg}</g>`;
						}
						return (mov === "rush" ? `<g class="movel"><g class="p" ${atraso(1800 + q.i * 397 % 2400)}>${/<circle[^>]+>/.exec(q.svg)[0].replace(/fill="[^"]+"/, "fill=\"none\"")}</g></g>` : "") + `<g class="o" ${atraso(noX(q.ordem))}>${q.svg}</g>`;
					case "placa": return `<g class="v" ${atraso(mov === "obra" ? 200 : 1800 + q.ordem * 90)}>${q.svg}</g>`;
					case "trem": {
						const r = p.trilhos[q.ordem], miolo = q.svg.replace(/^<g transform="[^"]+">/, "").replace(/<\/g>$/, "");
						if (mov === "obra") return `<g class="movel"><circle r="13" fill="${ctx.tema.texto}"/><g><path d="M0-10V10M-10 0H10" stroke="${d.linhas[q.ordem].cor}" stroke-width="5"/><animateTransform attributeName="transform" type="rotate" to="360" from="0" dur="1.1s" repeatCount="indefinite"/></g><animate attributeName="opacity" values="1;1;0;0" keyTimes="0;${FIM};0.74;1" dur="${OBRA}s" repeatCount="indefinite"/><animateMotion dur="${OBRA}s" repeatCount="indefinite" path="${r.traco}" keyPoints="0;1;1" keyTimes="0;${FIM};1" calcMode="linear"/></g>`;
						const trens = mov === "rush" ? 4 : 1, s = (mov === "rush" ? 11 : 15) + q.ordem * (mov === "rush" ? 1.3 : 2.7);
						return Array.from({ length: trens }, (_, k) => {
							const ini = n1(2.4 + k * s / trens);
							return `<g class="movel" opacity="0"><set attributeName="opacity" to="1" begin="${ini}s" fill="freeze"/>${miolo}<animateMotion dur="${n1(s)}s" begin="${ini}s" repeatCount="indefinite" rotate="auto" path="${r.traco}" keyPoints="0;1;1;0;0" keyTimes="0;.46;.5;.96;1" calcMode="spline" keySplines=".4 0 .4 1;0 0 1 1;.4 0 .4 1;0 0 1 1"/></g>`;
						}).join("");
					}
					default: return q.svg;
				}
			}
		};
	},
	descricao(d) {
		const tx = T[d.idioma];
		if (!d.linhas.length) return `${tx.titulo(d.nome)}. ${tx.vazio} ${tx.vazio2}`;
		return `${tx.titulo(d.nome)}: ${tx.projetos(d.projetos, d.parcial)}. ${d.linhas.map((l) => `${l.linguagem}, ${l.total}`).join(". ")}.`;
	},
	marcas(d, p) {
		const lugar = /* @__PURE__ */ new Map();
		d.linhas.forEach((l, i) => l.estacoes.forEach((e, k) => lugar.set(e.repo, {
			l: i,
			q: p.trilhos[i].paradas[k]
		})));
		const cols = p.w > 700 ? 5 : d.nomes.length > 40 ? 3 : 2, lin = Math.ceil(d.nomes.length / cols), dy = Math.min(p.w > 700 ? 30 : 38, (p.h - 80) / Math.max(1, lin));
		return d.nomes.map((nome, i) => {
			const c = lugar.get(i);
			return {
				i,
				tam: Math.min(p.w > 700 ? 16 : cols > 2 ? 15 : 22, dy * .8),
				texto: curtoNome(nome),
				cor: c && d.linhas[c.l].cor,
				lista: [50 + Math.floor(i / lin) * ((p.w - 80) / cols), p.h / 2 + (i % lin - (lin - 1) / 2) * dy],
				lugar: c ? [c.q.x, c.q.y] : null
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
			return {
				titulo: e.nome,
				dado: {
					nome: e.nome,
					linha: l.linguagem,
					estrelas: e.estrelas,
					ano: e.ano
				},
				posicao: {
					x: +q.x.toFixed(1),
					y: +q.y.toFixed(1),
					nome: q.rotulo ? [+q.rotulo.x.toFixed(1), +q.rotulo.y.toFixed(1)] : null
				}
			};
		}
		return {
			titulo: d.nomes[i] ?? "",
			dado: null,
			posicao: null
		};
	}
};
var curtoNome = (n) => [...n].length > 20 ? [...n].slice(0, 19).join("") + "…" : n;
var rotulo = (e, idioma) => curtoNome(e.nome) + (e.estrelas ? " " + curto(e.estrelas, idioma) : "");
/** Preto ou branco, o que der mais leitura sobre a cor da linha. */
var tinta = (cor) => distancia(ler(cor), [
	255,
	255,
	255
]) > 330 ? "#ffffff" : "#101a20";
var trem = (cor, fundo, texto) => `<rect x="-17" y="-7" width="34" height="14" rx="5" fill="${texto}"/><path d="M-11 0h22" stroke="${cor}" stroke-width="5" stroke-dasharray="5 3.5"/><rect x="12" y="-4" width="3" height="8" rx="1.5" fill="${fundo}"/>`;
var estrela = (x, y, r, cor) => {
	let d = "";
	for (let k = 0; k < 10; k++) {
		const a = k * Math.PI / 5 - Math.PI / 2, q = k % 2 ? r * .45 : r;
		d += `${k ? "L" : "M"}${n1(x + Math.cos(a) * q)} ${n1(y + Math.sin(a) * q)}`;
	}
	return `<path d="${d}z" fill="${cor}"/>`;
};
// ../motor/src/cards/retrato.ts
var DIAS = {
	pt: [
		"domingo",
		"segunda",
		"terça",
		"quarta",
		"quinta",
		"sexta",
		"sábado"
	],
	en: [
		"Sunday",
		"Monday",
		"Tuesday",
		"Wednesday",
		"Thursday",
		"Friday",
		"Saturday"
	]
};
var retrato = {
	id: "retrato",
	movimentos: [
		"sintonizar",
		"montar",
		"varrer"
	],
	dados(perfil, ctx) {
		const { idioma, tema } = ctx, pt = idioma === "pt";
		const { paleta, indice } = reduzirCores(lerFoto(perfil).cores.map(ler), 20);
		const contagem = paleta.map((_, c) => indice.filter((v) => v === c).length);
		const viva = paleta.map((c, i) => ({
			c,
			p: vivacidade(ler(c)) * Math.sqrt(contagem[i])
		})).sort((a, b) => b.p - a.p)[0];
		const destaque = legivel(vivacidade(ler(viva.c)) > 38 ? viva.c : tema.destaque, tema.fundo, tema.id === "noite" ? "#ffffff" : "#000000", 5);
		const proprios = perfil.repos.filter((r) => !r.copia);
		const porLing = /* @__PURE__ */ new Map();
		for (const r of proprios) if (r.linguagem) porLing.set(r.linguagem, (porLing.get(r.linguagem) ?? 0) + 1);
		const lings = [...porLing].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3).map(([l]) => l);
		const semana = Array(7).fill(0);
		for (const [data, n] of perfil.dias) semana[diaDaSemana(data)] += n;
		const total = semana.reduce((a, b) => a + b, 0);
		const estrelas = proprios.reduce((s, r) => s + r.estrelas, 0);
		const parcial = perfil.repos.length >= 100 && perfil.repositorios > perfil.repos.length;
		const ano = perfil.criadoEm.slice(0, 4);
		const ficha = [
			[pt ? "desde" : "since", ano],
			[pt ? "local" : "location", perfil.local ?? ""],
			[pt ? "empresa" : "company", perfil.empresa ?? ""],
			[pt ? "projetos" : "repos", perfil.repositorios ? `${numero(perfil.repositorios, idioma)} ${pt ? perfil.repositorios === 1 ? "público" : "públicos" : "public"}` : ""],
			[pt ? "escreve em" : "writes", lings.join(", ")],
			[pt ? "estrelas" : "stars", estrelas ? (parcial ? "+" : "") + curto(estrelas, idioma) : ""],
			[pt ? "seguidores" : "followers", perfil.seguidores ? curto(perfil.seguidores, idioma) : ""],
			[pt ? "último ano" : "last year", `${numero(total, idioma)} ${pt ? total === 1 ? "contribuição" : "contribuições" : total === 1 ? "contribution" : "contributions"}`],
			[pt ? "melhor dia" : "best day", total ? DIAS[idioma][semana.indexOf(Math.max(...semana))] : ""]
		];
		return {
			nome: perfil.nome || perfil.login,
			login: perfil.login,
			idioma,
			paleta,
			indice,
			contagem,
			destaque,
			ficha: ficha.filter(([, v]) => v)
		};
	},
	posicoes(d, ctx) {
		if (ctx.celular) {
			const lado = 18, y0 = 784;
			const linhas = d.ficha.map((_, i) => y0 + i * 43);
			const barraY = linhas.at(-1) + 34;
			return {
				w: 640,
				h: barraY + 22 + 34,
				lado,
				foto: [32, 32],
				texto: [32, 670],
				largura: 576,
				linhas,
				barraY,
				coluna: 190
			};
		}
		const lado = 14.5, foto = [52, 52], h = 568;
		const x = 576, y0 = 226, passo = Math.min(34, 250 / Math.max(1, d.ficha.length - 1));
		return {
			w: 1200,
			h,
			lado,
			foto,
			texto: [x, 84],
			largura: 568,
			linhas: d.ficha.map((_, i) => y0 + i * passo),
			barraY: 502,
			coluna: 138
		};
	},
	formas(d, p, ctx) {
		const t = ctx.tema, pin = ctx.pincel, cel = ctx.celular, pecas = [];
		const por = (tipo, svg, ordem, i) => pecas.push({
			tipo,
			svg,
			ordem,
			i
		});
		const [fx, fy] = p.foto, lado = p.lado, cheio = lado * .88, total = lado * 32;
		const tela = misturar(t.fundo, t.id === "noite" ? "#000000" : t.texto, t.id === "noite" ? .45 : .08);
		por("fundo", `<rect width="${p.w}" height="${p.h}" fill="${t.fundo}"/><clipPath id="tela"><rect x="${fx}" y="${fy}" width="${total}" height="${total}"/></clipPath><rect x="${fx}" y="${fy}" width="${total}" height="${total}" fill="${tela}"/>`);
		for (let y = 0; y < 32; y++) {
			const cores = /* @__PURE__ */ new Map();
			for (let x = 0; x < 32;) {
				const c = d.indice[y * 32 + x];
				let f = x + 1;
				while (f < 32 && d.indice[y * 32 + f] === c) f++;
				cores.set(c, (cores.get(c) ?? "") + `M${n1(fx + x * lado + (lado - cheio) / 2)} ${n1(fy + (y + .5) * lado)}h${n1((f - x) * lado - (lado - cheio))}`);
				x = f;
			}
			por("linha", [...cores].map(([c, tr]) => `<path stroke="${d.paleta[c]}" d="${tr}"/>`).join(""), y, y);
		}
		if (ctx.movimento === "varrer") por("feixe", `<linearGradient id="feixe" x2="0" y2="1"><stop stop-color="${d.destaque}" stop-opacity="0"/><stop offset="1" stop-color="${d.destaque}" stop-opacity=".75"/></linearGradient><rect x="${fx}" y="${fy}" width="${total}" height="${n1(lado * 4)}" fill="url(#feixe)"/>`);
		const [x, y] = p.texto, tm = cel ? 25 : 18;
		por("comando", pin.escrever(x, y, "$", "monoForte", tm, d.destaque) + pin.escrever(x + tm * 1.2, y, `${d.idioma === "pt" ? "retrato" : "portrait"} ${d.login}`, "mono", tm, t.texto2));
		const nome = pin.caber(d.nome, "monoForte", cel ? 50 : 52, p.largura, cel ? 30 : 28, -.03);
		por("nome", pin.escrever(x, y + (cel ? 66 : 76), nome.texto, "monoForte", nome.tam, t.texto, { espaco: -.03 }));
		d.ficha.forEach(([r, v], i) => {
			const c = pin.caber(v, "mono", tm, p.largura - p.coluna, tm * .8);
			por("ficha", pin.escrever(x, p.linhas[i], r, "mono", tm, d.destaque) + pin.escrever(x + p.coluna, p.linhas[i], c.texto, "mono", c.tam, t.texto), i);
		});
		const soma = d.contagem.reduce((a, b) => a + Math.sqrt(b), 0);
		let bx = x;
		d.paleta.map((c, i) => ({
			c,
			n: d.contagem[i]
		})).sort((a, b) => b.n - a.n || (a.c < b.c ? -1 : 1)).forEach(({ c, n }, i) => {
			const w = Math.sqrt(n) / soma * p.largura;
			por("cor", `<rect x="${n1(bx)}" y="${p.barraY}" width="${n1(w + .3)}" height="${cel ? 22 : 14}" fill="${c}"/>`, i);
			bx += w;
		});
		return {
			pecas,
			css: `path[stroke]{fill:none;stroke-width:${n1(cheio)};stroke-dasharray:${n1(cheio)} ${n1(lado - cheio)}}`
		};
	},
	animacao(_, p, ctx) {
		const s = ctx.sorteio, L = p.lado, mov = ctx.movimento, alto = 32 * L, VOLTA = 8;
		const salto = Array.from({ length: 32 }, () => Math.round((s() - .5) * 22) * L);
		const treme = Array.from({ length: 32 }, (_v, y) => y % 11 < 3 ? 1 + Math.floor(y / 11) : 0);
		return {
			css: {
				sintonizar: `.r{animation:r 1.5s steps(9) both}@keyframes r{from{transform:translateX(var(--x));opacity:0}}` + [
					1,
					2,
					3
				].map((k) => `.g${k}{animation:g${k} ${7 + k * 2.6}s steps(1) ${4 + k}s infinite}@keyframes g${k}{0%,100%{transform:none}93%{transform:translateX(${n1(L * (k % 2 ? 2 : -3))}px)}94.5%{transform:translateX(${n1(-L)}px)}96%{transform:none}}`).join(""),
				montar: `.r{animation:r .55s cubic-bezier(.5,0,.9,.6) both}@keyframes r{from{transform:translateY(${n1(-alto)}px)}}.w{animation:w 5s ease-in-out infinite}@keyframes w{0%,82%,100%{transform:none}91%{transform:translateX(${n1(L * .8)}px)}}`,
				varrer: `.r{animation:r ${VOLTA}s linear infinite}@keyframes r{0%{opacity:1}2%{opacity:.12}4%,100%{opacity:1}}.z{animation:z ${VOLTA}s linear infinite}@keyframes z{from{transform:translateY(${n1(-4 * L)}px)}50%,to{transform:translateY(${n1(alto)}px)}}`
			}[mov] + `.o{animation:o .35s ease both}@keyframes o{from{opacity:0}}.c{animation:c .5s cubic-bezier(.2,.8,.3,1) both;transform-box:fill-box}@keyframes c{from{transform:scaleY(0)}}`,
			vestir(q) {
				const atraso = (ms) => `style="animation-delay:${Math.round(ms)}ms"`;
				if (q.tipo === "linha") {
					const y = q.ordem;
					if (mov === "montar") return `<g clip-path="url(#tela)"><g class="w" ${atraso(3e3 + y * 45)}><g class="r" ${atraso((31 - y) * 55)}>${q.svg}</g></g></g>`;
					if (mov === "varrer") return `<g class="r" ${atraso((y + 4) / 36 * VOLTA * 500 - 160)}>${q.svg}</g>`;
					const g = `<g clip-path="url(#tela)"><g class="r" style="--x:${n1(salto[y])}px;animation-delay:${y * 26}ms">${q.svg}</g></g>`;
					return treme[y] ? `<g class="g${treme[y]}">${g}</g>` : g;
				}
				if (q.tipo === "feixe") return `<g class="movel" clip-path="url(#tela)"><g class="z">${q.svg}</g></g>`;
				if (q.tipo === "nome") return `<g class="o" ${atraso(350)}>${q.svg}</g>`;
				if (q.tipo === "ficha") return `<g class="o" ${atraso(700 + q.ordem * 110)}>${q.svg}</g>`;
				if (q.tipo === "cor") return `<g class="c" ${atraso(1700 + q.ordem * 35)}>${q.svg}</g>`;
				return q.svg;
			}
		};
	},
	descricao: (d) => `${d.nome} (@${d.login}). ${d.ficha.map(([r, v]) => `${r}: ${v}`).join(". ")}.`,
	marcas(d, p) {
		const cols = 64, dx = (p.w - 80) / cols, dy = Math.min(dx * 1.6, (p.h - 160) / 16);
		return d.indice.map((c, i) => ({
			i,
			texto: "",
			cor: d.paleta[c],
			raio: p.lado * .42,
			lista: [40 + (i % cols + .5) * dx, p.h / 2 + (Math.floor(i / cols) - 7.5) * dy],
			lugar: [p.foto[0] + (i % 32 + .5) * p.lado, p.foto[1] + (Math.floor(i / 32) + .5) * p.lado]
		}));
	},
	guias(_, p) {
		const [x, y] = p.foto, l = p.lado * 32, [tx, ty] = p.texto;
		const linha = (b, de = tx) => `M${n1(de)} ${n1(b)}H${n1(tx + p.largura)}`;
		return [
			`M${x} ${y}h${l}v${l}h${-l}z`,
			linha(ty),
			linha(ty + 70),
			...p.linhas.map((b) => linha(b)),
			`M${n1(tx + p.coluna)} ${n1(p.linhas[0] - 22)}V${n1(p.linhas.at(-1) + 8)}`,
			`M${n1(tx)} ${n1(p.barraY)}h${n1(p.largura)}v14h${n1(-p.largura)}z`
		];
	},
	destaque: () => 463,
	seguir(d, p, i) {
		const x = i % 32, y = Math.floor(i / 32);
		return {
			titulo: d.idioma === "pt" ? `ponto ${x + 1}, linha ${y + 1}` : `dot ${x + 1}, row ${y + 1}`,
			dado: {
				ponto: i,
				cor: d.paleta[d.indice[i]],
				vezes: d.contagem[d.indice[i]]
			},
			posicao: {
				coluna: x,
				linha: y,
				x: +(p.foto[0] + x * p.lado).toFixed(1),
				y: +(p.foto[1] + y * p.lado).toFixed(1)
			},
			peca: y
		};
	}
};
// ../motor/src/letras.gerado.ts
var GLIFOS = {
	"placa": {
		"0": [663, "M332 12q-76 0-127-32-50-32-80-85-29-52-41-117-13-64-13-128 0-53 8-105 8-52 26-99 18-46 48-81 30-36 74-56 44-21 105-21 76 0 126 31 51 32 80 84 29 53 41 117 13 64 13 130 0 53-8 105-8 52-26 98-18 46-48 82-30 36-74 57-44 20-104 20M332-123q33 0 56-19 22-19 35-52 14-32 20-72 6-40 6-84 0-42-6-83-6-40-19-72-13-33-36-52-22-19-56-19-34 0-57 19-22 19-36 51-14 32-20 72-6 41-6 84 0 43 6 83 6 40 19 73 14 32 37 51 23 20 57 20"],
		"1": [409, "M281 0h-144v-511h-104v-115q33 0 60-7 26-7 44-23 19-16 28-44h116v700"],
		"2": [611, "M546 0h-483q0-79 18-140 18-60 50-106 33-46 76-81 43-34 93-62 25-14 47-30 23-16 37-36 14-20 14-46 0-36-23-56-23-19-60-19-40 0-68 19-28 20-45 56l-128-59q31-70 96-111 65-41 142-41 72 0 123 28 52 28 78 74 27 47 27 104 0 61-20 101-20 41-55 70-35 29-79 55-46 28-77 49-30 22-49 43-19 22-30 50h316v138"],
		"3": [599, "M298 12q-89 0-155-43-65-43-96-122l128-52q44 81 123 81 44 0 70-22 26-22 26-60 0-35-27-56-28-22-72-22h-74v-137h73q36 0 56-21 21-22 21-59 0-33-22-54-22-21-56-21-30 0-55 15-24 16-41 46l-129-50q34-70 93-109 59-38 133-38 65 0 114 25 50 25 77 70 28 45 28 104 0 48-21 88-22 40-62 66 49 20 77 66 29 46 29 105 0 59-30 104-31 45-85 70-54 26-123 26"],
		"4": [650, "M511 0h-140v-135h-357v-91l359-474h138v431h85v134h-85v135M371-502l-171 233h171v-233"],
		"5": [608, "M278 12q-51 0-93-10-42-11-74-27-31-16-53-33l76-113q18 12 39 23 22 11 48 18 26 7 57 7 37 0 66-13 28-13 44-38 16-25 16-60 0-29-11-51-10-22-30-34-19-13-49-13-38 0-64 14-25 14-46 37l-125-63 19-356h404v138h-272l-8 113q23-8 45-14 23-5 48-5 76 0 127 31 52 31 78 84 27 53 27 119 0 75-35 130-35 56-96 86-60 30-138 30"],
		"6": [620, "M321 12q-63 0-112-20-48-20-81-57-32-37-49-86-17-49-17-106 0-110 43-205 44-94 136-160 93-66 239-90v135q-49 8-99 28-49 20-88 53-39 34-60 82 19-14 46-22 27-9 60-9 67 0 120 29 52 30 83 81 30 52 30 118 0 68-32 119-33 52-90 81-56 29-129 29M320-123q32 0 57-12 25-11 39-31 14-21 14-50 0-42-31-68-31-25-79-25-32 0-57 12-25 12-39 33-15 21-15 48 0 29 15 50 14 20 39 31 25 12 57 12"],
		"7": [541, "M303 0h-142q0-112 19-210 19-97 57-184 39-87 98-169h-311v-137h480v114q-55 62-93 139-38 78-62 160-24 82-35 157-10 75-11 130"],
		"8": [635, "M317 12q-78 0-135-28-57-28-88-78-31-51-31-119 0-59 31-103 31-43 85-67-21-11-42-30-20-20-34-48-13-28-13-66 0-54 27-96 27-42 78-65 51-24 122-24 72 0 123 24 51 23 78 65 27 42 27 96 0 36-14 64-13 29-34 48-21 20-42 30 53 23 85 68 33 46 33 104 0 68-31 119-30 50-88 78-57 28-137 28M317-115q33 0 59-13 25-13 40-35 14-23 14-52 0-30-14-52-15-23-40-35-26-12-59-12-34 0-59 12-25 12-39 35-14 22-14 52 0 29 14 52 14 22 39 35 26 13 59 13M317-442q39 0 63-21 24-21 24-53 0-31-24-51-24-21-63-21-40 0-63 21-22 20-22 51 0 32 22 53 22 21 63 21"],
		"9": [620, "M158 12v-132q50-2 98-19 49-17 87-55 38-38 57-101-21 16-49 25-29 9-64 9-69 0-123-27-54-26-85-77-31-50-31-121 0-69 33-120 33-50 91-78 57-28 132-28 90 0 147 35 58 35 85 96 28 62 28 140 0 134-44 234-45 100-135 157-90 57-227 62M303-393q31 0 55-11 24-10 37-31 14-21 14-53 0-27-14-49-13-21-37-33-24-12-55-12-36 0-61 12-26 12-40 33-13 21-13 48 0 31 13 53 14 21 40 32 25 11 61 11"],
		" ": [255, ""],
		"!": [309, "M195-193h-82l-28-292v-227h137v227l-27 292M153 12q-39 0-64-26-25-26-25-62 0-38 25-64 25-26 64-26 39 0 65 26 27 26 27 64 0 36-27 62-26 26-65 26"],
		"\"": [456, "M385-406h-113l-24-294h161l-24 294M184-406h-113l-24-294h162l-25 294"],
		"#": [709, "M243 0h-122l26-172h-103l17-120h105l19-133h-103l17-120h106l22-155h122l-23 155h113l25-155h121l-24 155h104l-16 120h-106l-19 133h103l-19 120h-103l-26 172h-122l26-172h-113l-27 172M307-425l-19 133h113l20-133h-114"],
		"$": [609, "M373 90h-139v-88q-68-19-113-67-45-48-69-118l130-48q20 46 55 77 34 30 76 30 40 0 64-20 24-20 24-57 0-28-16-46-16-18-44-32-28-14-63-28-35-14-70-31-35-16-64-40-29-23-46-59-17-35-17-86 0-63 39-114 40-51 114-67v-79h139v80q61 17 98 59 36 43 53 99l-128 42q-12-30-37-52-24-21-63-21-32 0-50 13-18 14-18 40 0 21 15 36 16 15 41 27 26 13 57 24 34 13 70 30 36 17 67 42 31 26 50 65 20 39 20 96 0 58-24 101-23 43-62 71-40 27-89 37v84"],
		"%": [845, "M255 12h-141l477-724h140l-476 724M219-342q-63 0-101-29-37-28-54-71-17-42-17-85 0-29 9-62 9-32 29-60 21-28 54-46 33-17 80-17 47 0 79 17 33 16 53 44 20 27 30 60 9 32 9 64 0 30-9 62-9 33-29 60-19 28-52 45-33 18-81 18M219-459q17 0 28-10 11-9 16-25 6-15 6-33 0-20-6-35-5-16-17-24-11-9-27-9-18 0-29 10-11 9-17 25-5 15-5 33 0 20 6 35 5 16 16 24 12 9 29 9M627 12q-63 0-101-28-37-28-54-71-16-42-16-86 0-30 9-62 9-32 29-60 20-28 53-46 33-17 80-17 47 0 80 16 33 17 53 44 20 27 30 60 9 33 9 65 0 31-9 63-9 33-29 60-20 28-53 45-33 17-81 17M627-105q17 0 28-10 12-9 17-25 6-15 6-33 0-20-6-35-6-16-17-25-11-8-28-8-17 0-28 9-11 10-17 26-5 15-5 33 0 20 5 35 5 16 16 24 11 9 29 9"],
		"&": [722, "M273 12q-66 0-114-25-48-25-74-71-26-45-26-107 0-49 20-87 19-37 53-65 33-28 75-49-39-42-52-79-14-36-14-76 0-52 24-89 23-37 63-56 40-20 89-20 53 0 94 19 40 20 63 56 22 36 22 86 0 64-31 106-32 41-78 72l68 81q3-13 4-29 1-16 1-31h135q0 49-12 98-12 49-32 77l144 177h-173l-53-66q-37 39-86 59-49 19-110 19M287-120q29 0 55-10 27-10 51-30l-115-141q-44 24-62 49-18 26-18 57 0 33 24 54 23 21 65 21M316-459q25-14 39-37 13-23 13-53 0-32-15-48-15-15-35-15-20 0-35 15-14 15-14 40 0 23 11 47 11 24 36 51"],
		"'": [256, "M184-406h-113l-24-294h162l-25 294"],
		"(": [382, "M330 130h-136q-31-40-59-100-28-59-46-138-17-78-17-174 0-96 19-178 19-83 50-147 30-64 64-105h136q-17 21-39 60-22 40-43 96-21 56-35 125-14 69-14 149 0 77 13 143 13 67 33 121 20 54 40 91 20 38 34 57"],
		")": [382, "M189 130h-136q14-20 34-57 20-38 39-91 20-53 33-120 14-66 14-144 0-80-14-149-14-69-35-125-21-56-44-96-22-39-38-60h136q33 41 64 105 30 64 49 147 20 82 20 178 0 96-18 174-18 79-46 138-28 60-58 100"],
		"*": [559, "M268-374l-73 99-103-76 71-98 44-16-49-2-107-36 40-124 108 35 34 28-19-42v-117h131v117l-18 42 33-28 108-35 40 124-107 36-47 2 41 16 73 98-104 76-73-99-11-49-12 49"],
		"+": [633, "M385-108h-137v-168h-166v-134h166v-168h137v168h167v134h-167v168"],
		",": [257, "M96 141l-60-45q9-8 22-24 13-15 25-33 13-17 19-32-24-10-39-30-15-19-15-50 0-39 26-62 27-23 61-23 36 0 61 25 25 26 25 72 0 39-18 78-17 39-46 71-29 33-61 53"],
		"-": [420, "M344-229h-267v-132h267v132"],
		".": [249, "M124 12q-37 0-62-24-24-24-24-60 0-36 24-61 25-25 62-25 37 0 62 25 26 25 26 61 0 36-26 60-25 24-62 24"],
		"/": [533, "M129 130h-142l393-842h142l-393 842"],
		":": [249, "M124-316q-37 0-62-25-24-24-24-60 0-36 24-61 25-25 62-25 37 0 62 25 26 25 26 61 0 36-26 60-25 25-62 25M124 12q-37 0-62-24-24-24-24-60 0-36 24-61 25-25 62-25 37 0 62 25 26 25 26 61 0 36-26 60-25 24-62 24"],
		";": [249, "M91 141l-59-45q14-12 35-37 21-24 30-52-23-10-38-30-15-19-15-50 0-39 26-62 27-23 60-23 37 0 62 25 25 26 25 72 0 44-18 82-17 39-46 69-29 31-62 51M131-316q-38 0-62-25-25-24-25-60 0-36 25-61 24-25 62-25 37 0 61 25 25 25 25 61 0 36-25 60-24 25-61 25"],
		"<": [633, "M552-238v143l-470-192v-111l470-193v145l-262 103 262 105"],
		"=": [633, "M552-391h-470v-133h470v133M552-162h-470v-132h470v132"],
		">": [633, "M552-287l-470 192v-145l261-103-261-104v-144l470 193v111"],
		"?": [509, "M315-186h-137v-43q0-54 15-89 16-35 38-58 23-24 45-42 25-19 42-40 18-20 18-50 0-31-21-51-21-21-60-21-47 0-71 29-24 30-24 83h-137q0-79 29-133 30-55 82-83 52-28 121-28 71 0 119 27 49 27 74 73 25 46 25 104 0 44-14 74-13 30-33 51-20 21-41 39-18 16-34 32-16 16-26 36-10 20-10 48v42M248 12q-37 0-62-24-24-24-24-60 0-36 24-61 25-25 62-25 38 0 63 25 25 25 25 61 0 36-25 60-25 24-63 24"],
		"@": [843, "M429 12q-111 0-194-41-83-41-130-119-46-78-46-190 0-82 29-151 30-68 82-118 52-50 120-77 69-28 148-28 105 0 183 40 78 40 120 108 43 68 43 151 0 75-29 133-28 58-78 91-49 33-113 33-15 0-33-5-18-5-33-17-14-11-21-29-10 19-25 30-14 11-31 15-18 5-37 5-42 0-75-21-32-21-51-60-18-38-18-90 0-51 23-98 23-48 66-79 42-30 100-30 30 0 49 12 20 12 27 26l4-25h100l-33 186q-4 22-8 44-4 22-4 26 0 6 5 11 5 5 15 5 25 0 48-18 22-18 36-54 14-35 14-89 0-55-25-100-25-45-78-72-53-26-135-26-63 0-114 19-51 20-88 56-37 36-57 86-20 50-20 111 0 80 33 135 34 55 94 83 60 29 141 29 32 0 68-6 36-6 76-16l-31 115q-32 4-61 6-28 3-56 3M395-257q27 0 45-17 19-17 29-42 10-26 10-52 0-31-14-49-13-18-37-18-26 0-44 15-19 15-29 40-10 25-10 54 0 31 13 50 14 19 37 19"],
		"A": [730, "M180 0h-157l273-700h137l274 700h-157l-53-140h-265l-52 140M344-436l-64 163h168l-63-163q-3-8-7-18-4-9-8-19-3-10-6-18-2 8-6 18-3 10-7 19-4 10-7 18"],
		"B": [702, "M412 0h-334v-700h320q86 0 136 28 51 27 72 70 21 44 21 91 0 47-18 86-18 39-64 59 38 14 61 40 23 25 34 57 11 31 11 61 0 38-13 75-13 37-41 67-27 30-73 48-46 18-112 18M222-294v159h197q34 0 52-12 19-12 27-29 8-17 8-34 0-21-9-40-9-19-34-32-24-12-72-12h-169M222-566v142h161q51 0 74-19 24-20 24-52 0-17-6-33-5-16-23-27-17-11-52-11h-178"],
		"C": [636, "M347 11q-82 0-139-32-56-31-91-84-34-52-50-116-15-63-15-129 0-61 16-124 16-64 50-118 35-54 91-87 57-33 138-33 67 0 117 24 51 23 84 60 34 38 51 79l-128 58q-17-26-35-44-17-19-39-29-21-10-50-10-41 0-69 21-28 20-45 54-17 33-24 72-8 40-8 77 0 39 9 79 8 39 26 72 17 32 45 52 28 20 66 20 40 0 70-26 29-25 53-64l131 49q-24 52-59 92-35 41-83 64-48 23-112 23"],
		"D": [720, "M325 0h-247v-700h251q92 0 156 30 65 29 105 79 41 51 59 113 19 63 19 128 0 60-18 121-18 62-58 114-39 52-105 83-65 32-162 32M222-564v427h117q50 0 84-19 34-19 55-50 21-32 31-69 10-38 10-75 0-39-10-77-10-38-31-69-20-31-52-49-32-19-76-19h-128"],
		"E": [633, "M591 0h-513v-700h492v137h-348v134h199v136h-199v156h369v137"],
		"F": [579, "M222 0h-144v-700h480v137h-336v134h213v136h-213v293"],
		"G": [679, "M360 12q-81 0-140-30-58-30-95-82-37-52-55-117-18-64-18-133 0-64 18-128 19-64 56-117 38-53 96-85 58-32 138-32 67 0 115 22 47 23 80 58 33 36 58 75l-126 72q-23-36-53-63-31-27-74-27-46 0-76 21-31 21-49 55-18 33-26 73-8 39-8 76 0 43 9 83 9 40 28 72 19 32 49 51 30 19 73 19 30 0 56-14 26-14 41-37 16-23 16-51v-8h-116v-137h263v107q0 89-34 151-35 62-94 94-59 32-132 32"],
		"H": [728, "M222 0h-144v-700h144v271h284v-271h144v700h-144v-291h-284v291"],
		"I": [300, "M222 0h-144v-700h144v700"],
		"J": [561, "M248 12q-75 0-139-43-63-43-97-119l126-58q21 39 46 60 26 21 64 21 19 0 36-5 17-6 30-20 14-13 22-38 8-25 8-63v-447h145v455q0 75-22 125-22 50-58 79-36 29-79 41-42 12-82 12"],
		"K": [724, "M222 0h-144v-700h144v333l263-333h172l-207 253 247 447h-168l-176-326-131 163v163"],
		"L": [569, "M559 0h-481v-700h144v561h337v139"],
		"M": [811, "M580-361l-174 373-175-372q-2-5-5-11-2-7-5-14 1 6 1 13 0 8 0 13v359h-144v-700h145l169 373q6 11 10 21 4 10 7 22 4-12 8-23 4-10 9-20l173-373h134v700h-143v-374q0-7 0-11-2 6-5 12-3 7-5 12"],
		"N": [722, "M220 0h-142v-700h132l265 384q5 8 14 24 10 16 15 28-2-11-3-28 0-16 0-25v-383h143v700h-127l-270-386q-5-8-15-25-9-16-14-28 2 13 2 27 0 15 0 26v386"],
		"O": [720, "M360 12q-84 0-143-32-59-31-95-84-36-53-53-117-17-64-17-129 0-65 17-129 17-64 53-117 36-52 95-84 59-32 143-32 85 0 144 32 58 32 94 84 37 53 53 117 17 64 17 129 0 65-17 129-16 64-53 117-36 53-94 84-59 32-144 32M360-127q44 0 74-20 31-21 49-55 19-33 27-72 9-39 9-76 0-39-8-78-8-40-27-73-18-33-48-53-31-20-76-20-45 0-75 21-31 21-49 54-19 34-27 73-8 40-8 76 0 39 8 78 9 39 27 72 19 33 50 53 30 20 74 20"],
		"P": [641, "M222 0h-144v-700h305q89 0 142 33 53 33 76 84 23 51 23 106 0 39-13 78-14 39-43 72-28 33-74 53-46 20-111 20h-161v254M222-564v174h167q32 0 51-13 19-13 27-33 9-20 9-41 0-19-8-39-8-20-27-34-19-14-52-14h-167"],
		"Q": [721, "M624 11l-105 69-57-83q-22 7-47 11-25 4-54 4-84 0-143-32-59-31-96-84-36-53-53-117-17-64-17-129 0-65 17-129 17-64 53-117 37-52 96-84 59-32 143-32 85 0 143 32 59 32 95 84 37 53 53 117 17 64 17 129 0 52-11 103-10 51-32 97-21 46-56 82l54 79M360-127q6 0 10-1 5 0 8-2l-55-81 106-69 55 81q19-30 27-72 8-42 8-79 0-39-8-78-7-40-26-73-18-33-48-53-31-20-76-20-45 0-76 21-31 21-49 54-19 34-27 73-8 40-8 76 0 39 8 78 9 39 27 72 19 33 50 53 30 20 74 20"],
		"R": [698, "M222 0h-144v-700h333q88 0 140 31 52 31 74 81 22 51 22 110 0 40-15 80-14 41-44 74-29 33-73 49l134 275h-161l-129-253h-137v253M222-564v175h191q32 0 51-12 19-13 26-33 8-20 8-43 0-21-7-41-7-20-26-33-19-13-52-13h-191"],
		"S": [618, "M314 12q-67 0-122-24-55-24-94-68-39-45-60-106l129-49q23 49 63 80 39 32 88 32 50 0 80-20 30-20 30-58 0-26-18-43-17-17-48-30-30-13-70-26-39-13-79-29-40-15-73-39-34-23-54-60-20-36-20-89 0-53 28-98 28-44 82-70 54-27 130-27 63 0 112 22 49 23 81 61 32 38 45 85l-128 43q-14-32-42-54-27-21-75-21-43 0-67 15-23 16-23 46 0 20 16 33 16 14 43 25 28 11 64 24 43 14 86 32 42 17 77 43 35 25 55 63 21 38 21 94 0 68-34 115-34 48-92 73-58 25-131 25"],
		"T": [609, "M376 0h-144v-562h-200v-138h545v138h-201v562"],
		"U": [720, "M360 12q-89 0-153-33-65-33-99-96-35-62-35-151v-432h144v432q0 76 34 108 35 33 109 33 47 0 79-13 32-14 48-45 16-31 16-83v-432h144v432q0 76-24 130-24 53-64 86-41 34-92 49-51 15-107 15"],
		"V": [692, "M414 0h-135l-251-700h156l153 449q3 10 6 19 3 9 5 15 1-5 3-14 3-9 6-20l153-449h154l-250 700"],
		"W": [851, "M315 0h-134l-148-700h148l73 374q3 13 4 24 1 10 3 25 2-13 4-25 2-12 5-25l92-373h125l92 373q3 11 5 24 2 13 4 26 2-12 4-24 2-12 4-22l74-377h148l-151 700h-134l-103-400q-2-9-4-19-2-9-3-23-2 15-4 24-2 8-4 17l-100 401"],
		"X": [703, "M205 0h-168l231-360-217-340h168l133 208 131-208h169l-217 339 231 361h-168l-147-229-146 229"],
		"Y": [698, "M420 0h-142v-272l-263-428h162l172 276 172-276h162l-263 427v273"],
		"Z": [636, "M585 0h-542v-107l351-457h-329v-136h520v107l-355 457h355v136"],
		"[": [399, "M357 130h-255v-842h255v132h-118v578h118v132"],
		"\\": [533, "M522 130h-142l-393-842h142l393 842"],
		"]": [399, "M297 130h-255v-132h116v-578h-116v-132h255v842"],
		"^": [633, "M199-337h-143l210-375h101l210 375h-143l-117-195-118 195"],
		"_": [498, "M513 177h-528v-101h528v101"],
		"`": [499, "M386-576h-130l-178-156h166l142 156"],
		"a": [568, "M229 12q-84 0-133-45-49-45-49-121 0-50 25-88 26-37 72-58 46-21 107-21 33 0 63 6 31 5 53 15v-30q0-38-24-58-23-20-67-20-37 0-77 14-40 13-82 41l-42-107q46-30 101-47 56-16 114-16 106 0 159 50 53 49 53 148v325h-135v-39q-25 25-60 38-35 13-78 13M263-103q29 0 56-10 27-11 48-31v-51q-20-9-44-13-24-5-49-5-44 0-69 15-24 16-24 43 0 25 21 38 22 14 61 14"],
		"b": [582, "M313 12q-34 0-57-12-24-12-42-40v40h-137v-660l137-62v250q18-25 45-38 27-13 61-13 62 0 110 34 48 34 75 94 27 60 27 139 0 127-58 197-58 71-161 71M297-120q47 0 72-35 25-36 25-101 0-65-25-100-25-35-72-35-26 0-48 10-22 10-35 28v196q14 19 34 28 19 9 49 9"],
		"c": [555, "M286 12q-72 0-125-32-53-33-82-93-28-60-28-142 0-82 29-142 29-60 82-93 53-33 125-33 83 0 138 39 55 39 80 115l-131 44q-12-32-34-49-22-17-51-17-44 0-72 37-27 38-27 99 0 61 27 98 26 38 69 38 32 0 55-19 22-19 34-55l131 38q-24 84-80 125-55 42-140 42"],
		"d": [582, "M261 12q-99 0-155-71-55-70-55-197 0-79 26-139 27-60 75-94 48-34 111-34 66 0 105 51v-188l138-62v722h-138v-42q-32 54-107 54M284-120q31 0 51-9 20-9 33-28v-195q-13-18-36-29-23-10-48-10-45 0-71 35-25 35-25 100 0 45 11 75 11 30 33 45 21 16 52 16"],
		"e": [564, "M291 12q-74 0-128-32-54-33-83-93-29-60-29-143 0-82 29-142 30-60 84-92 54-33 127-33 64 0 115 26 52 27 82 80 30 54 30 136 0 14 0 34-1 20-3 39h-330q1 32 14 55 14 23 37 35 24 13 56 13 38 0 64-12 27-12 51-40l79 80q-34 41-83 65-48 24-112 24M187-313h199q-3-29-15-50-12-21-33-32-20-11-50-11-40 0-68 24-28 24-33 69"],
		"f": [372, "M242 0h-138v-390h-69v-121h69v-77q0-61 33-93 33-31 96-31 36 0 64 6 28 7 53 20v111q-20-8-39-13-19-4-34-4-17 0-26 8-9 8-9 24v49h108v121h-108v390"],
		"g": [582, "M265 213l-78-117q75-5 114-15 39-10 53-29 15-18 15-49v-26q-37 35-103 35-68 0-116-32-48-32-74-92-25-60-25-144 0-80 27-140 27-60 75-94 49-33 114-33 32 0 58 9 27 10 44 28v-25h137v455q0 72-12 121-12 49-39 80-28 30-74 46-47 16-116 22M287-120q25 0 45-10 21-9 37-27v-196q-13-17-35-27-21-11-44-11-50 0-76 35-26 34-26 100 0 44 12 74 11 30 33 46 22 16 54 16"],
		"h": [602, "M214 0h-137v-659l137-63v259q25-30 59-45 35-15 80-15 56 0 96 24 39 24 60 68 21 44 21 104v327h-137v-270q0-64-20-92-19-29-66-29-48 0-70 29-23 29-23 90v272"],
		"i": [293, "M215 0h-137v-511h137v511M146-565q-32 0-56-24-23-23-23-56 0-32 23-55 23-23 56-23 35 0 57 22 23 23 23 56 0 33-23 56-23 24-57 24"],
		"j": [293, "M5 214l-70-111q81-17 112-39 31-21 31-57v-518h137v487q0 105-51 160-51 55-159 78M147-565q-33 0-57-24-23-23-23-56 0-32 23-55 23-23 57-23 34 0 56 22 23 23 23 56 0 33-23 56-23 24-56 24"],
		"k": [569, "M214 0h-137v-658l137-64v346l134-135h163l-153 150 187 361h-150l-139-263-42 40v223"],
		"l": [301, "M219 0h-137v-660l137-62v722"],
		"m": [886, "M214 0h-137v-511h137v47q26-31 55-45 30-14 67-14 46 0 77 18 32 18 49 54 26-35 66-53 41-19 92-19 98 0 146 51 48 50 48 154v318h-137v-269q0-64-19-93-19-29-61-29-29 0-48 12-18 13-26 39-9 26-9 68v272h-137v-269q0-64-19-93-19-29-61-29-44 0-63 28-20 27-20 90v273"],
		"n": [602, "M214 0h-137v-511h137v48q25-30 59-45 35-15 80-15 83 0 130 52 47 52 47 144v327h-137v-270q0-64-20-93-20-28-66-28-48 0-70 29-23 29-23 90v272"],
		"o": [569, "M286 12q-109 0-172-71-63-71-63-196 0-82 28-142 29-60 82-93 53-33 125-33 71 0 123 33 53 33 81 93 29 60 29 142 0 83-28 143-28 60-81 92-52 32-124 32M286-120q46 0 71-35 25-36 25-100 0-64-26-100-25-36-70-36-46 0-72 36-26 37-26 100 0 63 26 99 26 36 72 36"],
		"p": [583, "M214 141l-137 62v-714h137v36q38-48 106-48 66 0 114 32 47 33 73 93 25 60 25 143 0 80-27 140-26 60-74 94-48 33-112 33-34 0-60-12-26-12-45-35v176M297-120q47 0 72-35 25-36 25-100 0-65-25-101-25-35-72-35-27 0-47 9-20 9-36 27v197q9 17 32 28 23 10 51 10"],
		"q": [582, "M506 138l-137 62v-235q-19 23-46 35-26 12-60 12-64 0-112-33-47-33-74-93-26-60-26-141 0-83 26-143 27-60 76-92 49-33 116-33 35 0 59 12 23 11 41 36v-36h137v649M284-120q30 0 52-10 23-10 33-28v-197q-17-18-37-27-21-9-48-9-45 0-70 36-26 35-26 100 0 64 25 100 26 35 71 35"],
		"r": [426, "M214 0h-137v-511h137v51q13-26 42-45 30-18 61-18 57 0 96 41l-19 126q-22-19-42-27-20-7-45-7-29 0-50 13-21 13-32 39-11 25-11 61v277"],
		"s": [500, "M249 12q-62 0-118-26-57-26-89-70l88-75q26 26 59 42 34 16 64 16 35 0 54-11 19-11 19-32 0-13-9-24-9-10-33-21-24-12-69-28-87-32-122-69-36-36-36-93 0-64 52-104 52-40 136-40 57 0 105 22 49 21 84 62l-89 74q-45-45-103-45-27 0-44 10-17 11-17 27 0 16 20 29 21 13 78 31 60 18 97 41 38 24 56 55 18 31 18 72 0 74-54 115-54 42-147 42"],
		"t": [397, "M228 12q-64 0-96-34-31-34-31-103v-265h-72v-121h72v-146l137-65v211h112v121h-112v245q0 19 8 29 9 10 28 10 37 0 82-22l-15 117q-24 11-52 17-28 6-61 6"],
		"u": [602, "M249 12q-82 0-130-52-47-52-47-144v-327h137v271q0 64 20 92 20 28 65 28 49 0 71-29 23-28 23-89v-273h137v511h-137v-47q-23 29-59 44-35 15-80 15"],
		"v": [573, "M360 0h-146l-187-511h143l103 292q4 10 7 23 4 13 7 25 3-12 7-25 4-12 7-23l103-292h143l-187 511"],
		"w": [759, "M302 0h-122l-144-511h135l57 226q3 14 7 35 4 21 7 39 4-17 8-39 5-21 9-35l59-226h122l58 226q4 14 9 35 5 22 8 39 3-18 7-39 4-20 8-35l58-226h136l-146 511h-122l-58-240q-4-13-9-38-5-24-9-43-4 19-10 43-6 25-9 38l-59 240"],
		"x": [597, "M187 0h-159l191-264-179-247h159l68 94q8 11 17 24 10 14 14 24 6-10 15-24 8-13 16-24l69-94h159l-179 247 192 264h-160l-81-110q-8-11-16-25l-15-24q-4 10-14 24-9 14-17 24l-80 111"],
		"y": [581, "M284 194h-142l77-201-192-504h142l106 283q4 10 9 23 4 13 7 25 3-12 8-25 4-13 8-23l106-283h142l-271 705"],
		"z": [556, "M494 0h-437v-105l260-283h-242v-123h420v102l-259 286h258v123"],
		"{": [387, "M347 5v125q-55-1-100-17-44-16-76-48-28-29-44-72-16-42-16-97v-68q0-24-7-39-9-17-27-17h-34v-126h34q18 0 26-16 8-15 8-39v-68q0-115 65-173 64-58 171-62v126q-50 4-74 27-24 23-24 66v74q0 53-17 83-17 31-44 43v4q29 13 44 44 8 16 12 36 5 21 5 48v73q0 21 5 37 5 16 16 27 12 13 32 20 19 8 45 9"],
		"|": [311, "M224 378h-137v-1440h137v1440"],
		"}": [387, "M41 130v-126q49-4 74-27 24-23 24-66v-73q0-54 17-85 16-30 43-42v-4q-14-6-26-18-11-12-19-29-7-15-11-36-4-20-4-44v-74q0-41-21-63-12-13-31-21-19-7-46-8v-126q54 1 98 17 44 16 75 46 30 29 46 72 17 43 17 100v67q0 25 8 40 9 16 25 16h35v126h-35q-17 0-25 15-8 16-8 40v68q0 115-65 173-64 58-171 62"],
		"~": [633, "M190-250h-110q0-49 14-92 15-43 47-69 32-26 83-26 36 0 62 10 26 10 48 21 16 8 32 15 17 7 34 7 23 0 31-15 9-15 11-38h111q0 49-14 92-14 43-46 69-31 26-84 26-36 0-64-10-27-10-49-21-17-9-33-16-16-6-31-6-22 0-30 15-9 15-12 38"],
		"¡": [309, "M225 200h-138v-227l28-292h82l28 292v227M156-344q-38 0-65-27-27-27-27-64 0-36 27-62 27-26 65-26 39 0 64 26 25 26 25 62 0 37-25 64-25 27-64 27"],
		"¢": [558, "M342 12h-132v-107q-75-22-117-88-41-65-41-167 0-100 42-168 42-67 116-90v-104h132v99q60 9 102 47 42 38 62 103l-131 43q-11-29-33-48-21-18-52-18-44 0-71 37-28 37-28 99 0 62 27 98 28 37 70 37 32 0 54-19 22-18 34-54l131 38q-18 68-61 109-43 40-104 52v101"],
		"£": [606, "M574 0h-494v-129q24-11 39-30 16-18 25-41 9-22 13-44 1-6 2-12 0-6 0-9h-82v-128h50q-1-4-4-13-3-9-5-17-6-18-10-38-3-20-3-41 0-52 25-100 25-48 78-79 53-31 136-31 72 0 124 19 53 20 104 56l-53 131q-19-15-44-32-25-16-58-28-32-12-73-12-36 0-57 11-22 11-32 28-10 17-10 35 0 11 3 26 4 14 12 37 5 10 10 22 5 12 11 26h170v128h-151q0 2 0 8-1 6-2 13-4 29-13 56-10 27-27 54h316v134"],
		"¤": [659, "M210-112l-70 71-102-102 74-74q-11-26-17-55-6-28-6-61 0-33 7-61 6-29 17-55l-75-75 99-100 71 71q27-13 57-21 30-7 65-7 31 0 61 7 30 7 58 22l69-72 103 103-75 73q11 24 17 54 6 30 6 61 0 32-6 63-5 30-17 56l75 74-100 99-71-72q-26 13-57 21-31 8-63 8-35 0-64-8-29-7-56-20M330-219q30 0 52-15 23-15 35-40 12-26 12-59 0-33-12-59-12-25-35-40-22-15-52-15-30 0-53 15-22 15-35 40-13 26-13 59 0 33 13 59 13 25 35 40 23 15 53 15"],
		"¥": [621, "M379 0h-137v-87h-131v-98h131v-64h-131v-99h109l-203-352h159l135 243 133-243h160l-204 352h112v99h-133v64h133v98h-133v87"],
		"¦": [311, "M224-366h-137v-459h137v459M224 225h-137v-459h137v459"],
		"§": [535, "M270 120q-69 0-125-25-56-25-93-74l99-84q13 12 31 24 18 12 41 19 22 8 49 8 19 0 34-4 16-4 26-14 9-10 9-26 0-15-13-28-14-12-43-26-29-14-76-36-37-16-71-35-33-19-55-49-21-30-21-79 0-35 16-62 17-27 44-46-28-24-44-54-16-30-16-67 0-55 26-94 27-39 72-59 46-21 105-21 67 0 117 24 49 25 81 65l-103 84q-16-16-40-29-23-12-55-12-27 0-43 10-17 11-17 29 0 14 13 24 12 11 38 23 26 12 67 28 41 16 77 36 37 20 60 52 23 33 23 86 0 36-13 63-13 26-40 48 28 24 41 53 12 29 12 69 0 84-56 132-55 47-157 47M325-246q9-4 12-13 4-9 4-19 0-17-14-30-15-13-40-24-24-10-54-21-13 3-20 11-8 9-8 19 0 13 13 23 13 11 39 24 26 13 68 30"],
		"¨": [499, "M346-579q-34 0-55-21-21-21-21-54 0-32 21-54 21-22 55-22 32 0 53 22 22 22 22 54 0 33-22 54-21 21-53 21M153-579q-33 0-54-21-21-21-21-54 0-32 21-54 21-22 54-22 32 0 54 22 21 22 21 54 0 33-21 54-22 21-54 21"],
		"©": [847, "M424 12q-77 0-143-27-66-28-115-77-49-49-77-115-27-66-27-143 0-77 27-143 28-65 77-115 49-49 115-76 66-28 143-28 77 0 142 28 66 27 115 76 50 50 77 115 28 66 28 143 0 77-28 143-27 66-77 115-49 49-115 77-65 27-142 27M427-132q-67 0-106-32-40-32-57-82-17-50-17-104 0-39 10-77 10-38 31-70 22-32 56-52 35-19 84-19 57 0 94 26 38 26 56 68l-85 40q-12-20-27-31-15-11-39-11-31 0-49 19-17 20-25 49-8 29-8 58 0 31 9 60 8 29 26 47 19 19 47 19 23 0 40-12 16-12 26-32l86 30q-21 51-59 78-37 28-93 28M424-69q60 0 110-21 50-21 87-60 37-38 57-89 21-51 21-111 0-60-21-111-20-51-57-89-37-38-87-59-50-21-110-21-80 0-142 36-62 37-98 101-35 64-35 143 0 80 35 144 36 63 98 100 62 37 142 37"],
		"ª": [445, "M179-273q-38 0-71-16-32-15-52-46-19-31-19-77 0-48 22-79 23-31 58-46 36-15 74-15 29 0 50 5 21 6 38 16v-22q0-29-15-45-8-9-21-13-13-4-30-4-33 0-62 10-29 11-57 33l-35-89q30-23 72-37 42-14 95-14 31 0 63 7 33 8 56 30 20 18 32 48 12 31 12 77v267h-110v-30q-11 15-36 28-25 12-64 12M205-371q27 0 44-9 18-10 30-24v-39q-13-6-31-9-17-3-35-3-19 0-35 4-15 4-24 14-9 9-9 25 0 18 15 30 15 11 45 11"],
		"«": [576, "M560 0h-149l-152-256 152-255h149l-152 255 152 256M331 0h-147l-152-256 152-255h147l-152 255 152 256"],
		"¬": [633, "M552-159h-137v-190h-333v-132h470v322"],
		"®": [847, "M424 12q-77 0-143-27-66-28-115-77-49-49-77-115-27-66-27-143 0-77 27-143 28-65 77-115 49-49 115-76 66-28 143-28 77 0 142 28 66 27 115 76 50 50 77 115 28 66 28 143 0 77-28 143-27 66-77 115-49 49-115 77-65 27-142 27M424-69q60 0 110-21 50-21 87-60 37-38 57-89 21-51 21-111 0-60-21-111-20-51-57-89-37-38-87-59-50-21-110-21-80 0-142 36-62 37-98 101-35 64-35 143 0 80 35 144 36 63 98 100 62 37 142 37M369-139h-96v-422h181q53 0 83 19 30 20 42 50 12 30 12 62 0 37-21 71-21 35-68 49l97 171h-102l-88-160h-40v160M369-473v87h80q24 0 34-14 10-14 10-30 0-9-4-19-3-10-13-17-10-7-27-7h-80"],
		"¯": [499, "M414-584h-330v-112h330v112"],
		"°": [419, "M210-445q-51 0-93-24-41-24-66-65-24-41-24-92 0-51 24-92 25-40 66-64 42-23 93-23 51 0 92 23 42 24 66 64 24 41 24 92 0 51-24 92-24 41-66 65-41 24-92 24M210-560q26 0 43-20 16-19 16-46 0-26-16-44-17-18-43-18-26 0-43 18-16 18-16 44 0 27 16 46 17 20 43 20"],
		"±": [633, "M385-191h-137v-141h-166v-134h166v-142h137v142h167v134h-167v141M552 0h-470v-133h470v133"],
		"²": [377, "M336-444h-311q0-66 19-113 19-47 52-80 33-32 76-55 18-9 30-19 13-10 13-27 0-12-8-21-8-8-26-8-19 0-31 10-12 11-20 33l-102-26q17-56 59-89 41-34 104-34 64 0 105 36 41 35 41 94 0 39-16 65-16 27-39 44-24 18-47 30-26 14-45 27-19 13-25 24h171v109"],
		"³": [362, "M179-437q-63 0-104-32-41-33-60-89l105-28q7 23 20 34 14 12 34 12 20 0 29-11 10-11 10-27 0-16-12-29-11-12-39-12h-34v-83h32q23 0 30-12 8-11 8-24 0-13-7-22-8-10-24-10-17 0-28 8-10 9-18 24l-94-35q19-48 60-74 41-26 92-26 63 0 98 35 36 36 36 83 0 33-16 57-16 24-39 35 32 10 50 34 19 25 19 67 0 53-37 89-36 36-111 36"],
		"´": [499, "M259-576h-115l102-156h151l-138 156"],
		"µ": [607, "M214 141l-137 62v-714h137v271q0 59 18 89 18 31 67 31 31 0 52-12 21-13 31-39 11-26 11-67v-273h137v511h-137v-46q-11 25-35 41-24 17-55 17-32 0-54-13-23-14-35-35v177"],
		"¶": [655, "M368 138l-138 62v-474q-55-2-95-22-39-19-65-50-25-31-37-67-11-36-11-71 0-53 22-103 23-49 74-81 51-32 138-32h318v743l-137 63v-674h-69v706"],
		"·": [249, "M124-264q-37 0-62-25-24-25-24-60 0-35 24-60 25-26 62-26 37 0 62 26 26 25 26 60 0 35-26 60-25 25-62 25"],
		"¸": [499, "M234 246q-44 0-71-14-27-15-42-36l57-43q6 8 17 14 11 6 25 6 23 0 35-10 12-10 12-28 0-18-12-28-12-10-35-10-12 0-23 4-11 5-21 11l-29-35 73-87h73l-34 55q58 0 86 26 27 26 27 65 0 48-36 79-35 31-102 31"],
		"¹": [234, "M178-444h-119v-299h-49v-91q35 0 51-8 16-9 24-24h93v422"],
		"º": [466, "M235-273q-88 0-141-58-53-58-53-161 0-102 53-161 53-59 141-59 88 0 139 59 52 59 52 161 0 103-52 161-51 58-139 58M235-381q37 0 59-29 22-29 22-82 0-52-22-83-22-30-59-30-40 0-61 30-21 31-21 83 0 53 21 82 21 29 61 29"],
		"»": [576, "M393 0h-149l152-256-152-255h149l152 255-152 256M164 0h-147l152-256-152-255h147l152 255-152 256"],
		"¼": [733, "M178-283h-119v-299h-49v-91q35 0 51-8 16-9 24-24h93v422M151 12h-135l478-724h135l-478 724M651 0h-109v-80h-202v-77l205-264h106v245h57v96h-57v80M542-284l-81 108h81v-108"],
		"½": [770, "M178-283h-119v-299h-49v-91q35 0 51-8 16-9 24-24h93v422M151 12h-135l478-724h135l-478 724M730 0h-311q0-66 18-113 19-47 52-80 33-32 77-55 17-9 30-19 13-10 13-27 0-12-9-21-8-8-25-8-19 0-32 10-12 11-19 33l-103-26q18-56 59-89 42-34 104-34 65 0 106 36 41 35 41 94 0 39-16 65-16 27-40 44-23 18-46 30-27 14-46 27-19 13-24 24h171v109"],
		"¾": [850, "M179-276q-63 0-104-32-41-33-60-89l105-28q7 23 20 34 14 12 34 12 20 0 29-11 10-11 10-27 0-16-12-29-11-12-39-12h-34v-83h32q23 0 30-12 8-11 8-24 0-13-7-22-8-10-24-10-17 0-28 8-10 9-18 24l-94-35q19-48 60-74 41-26 92-26 63 0 98 35 36 36 36 83 0 33-16 57-16 24-39 35 32 10 50 34 19 25 19 67 0 53-37 89-36 36-111 36M268 12h-134l478-724h135l-479 724M768 0h-108v-80h-202v-77l204-264h106v245h57v96h-57v80M660-284l-82 108h82v-108"],
		"¿": [509, "M255 200q-70 0-119-27-48-27-73-73-25-46-25-104 0-44 12-74 13-29 33-51 21-21 42-38 18-16 34-32 16-16 26-36 10-21 10-49v-41h137v42q0 54-15 89-15 35-38 58-22 23-45 41-24 20-42 40-18 20-18 51 0 31 21 52 21 20 60 20 48 0 72-30 24-29 24-83h138q0 79-30 134-30 55-83 83-52 28-121 28M261-352q-37 0-62-25-25-25-25-61 0-36 25-61 25-24 62-24 37 0 62 24 25 25 25 61 0 36-25 61-25 25-62 25"],
		"À": [730, "M180 0h-157l273-700h137l274 700h-157l-53-140h-265l-52 140M344-436l-64 163h168l-63-163q-3-8-7-18-4-9-8-19-3-10-6-18-2 8-6 18-3 10-7 19-4 10-7 18M453-765h-130l-178-156h166l142 156"],
		"Á": [730, "M180 0h-157l273-700h137l274 700h-157l-53-140h-265l-52 140M344-436l-64 163h168l-63-163q-3-8-7-18-4-9-8-19-3-10-6-18-2 8-6 18-3 10-7 19-4 10-7 18M385-765h-131l142-156h167l-178 156"],
		"Â": [730, "M180 0h-157l273-700h137l274 700h-157l-53-140h-265l-52 140M344-436l-64 163h168l-63-163q-3-8-7-18-4-9-8-19-3-10-6-18-2 8-6 18-3 10-7 19-4 10-7 18M283-765h-124l143-156h128l142 156h-124l-82-67-83 67"],
		"Ã": [730, "M180 0h-157l273-700h137l274 700h-157l-53-140h-265l-52 140M344-436l-64 163h168l-63-163q-3-8-7-18-4-9-8-19-3-10-6-18-2 8-6 18-3 10-7 19-4 10-7 18M444-772q-28 0-52-8-23-8-44-17-17-8-34-15-17-6-35-6-18 0-33 9-14 10-14 33h-64q0-39 11-71 11-31 37-50 26-18 70-18 28 0 51 8 23 7 44 17 17 8 35 14 17 6 35 6 19 0 33-9 14-8 14-32h63q0 39-11 70-11 32-37 50-25 19-69 19"],
		"Ä": [730, "M180 0h-157l273-700h137l274 700h-157l-53-140h-265l-52 140M344-436l-64 163h168l-63-163q-3-8-7-18-4-9-8-19-3-10-6-18-2 8-6 18-3 10-7 19-4 10-7 18M467-768q-33 0-54-21-21-21-21-54 0-32 21-54 21-21 54-21 32 0 54 21 21 22 21 54 0 33-21 54-22 21-54 21M261-768q-32 0-54-21-21-21-21-54 0-32 21-54 22-21 54-21 33 0 54 21 22 22 22 54 0 33-22 54-21 21-54 21"],
		"Å": [730, "M180 0h-157l255-652q-19-17-32-43-13-25-13-54 0-36 18-65 18-30 48-47 30-17 66-17 35 0 65 17 30 17 49 47 18 29 18 65 0 29-12 55-12 26-34 43l256 651h-157l-53-140h-265l-52 140M344-436l-64 163h169l-64-163q-3-9-7-20-4-10-8-21-3-11-6-19-2 8-5 19-4 11-8 21-4 11-7 20M365-710q15 0 26-11 11-11 11-28 0-16-11-27-11-11-26-11-17 0-28 11-10 11-10 27 0 17 10 28 11 11 28 11"],
		"Æ": [923, "M132 0h-155l406-700h477v137h-310v134h163v136h-163v156h331v137h-475v-140h-195l-79 140M367-410l-78 137h117v-211q-2 7-9 21-7 13-15 28-9 15-15 25"],
		"Ç": [636, "M334 246q-43 0-71-14-27-15-42-36l58-43q6 8 17 14 11 6 25 6 23 0 35-10 12-10 12-28 0-18-12-28-12-10-36-10-12 0-23 4-10 5-20 11l-30-35 55-69q-54-6-94-29-56-31-91-84-34-52-50-116-15-63-15-129 0-61 16-124 16-64 50-118 35-54 91-87 57-33 138-33 67 0 117 24 51 23 84 60 34 38 51 79l-128 58q-17-26-35-44-17-19-39-29-21-10-50-10-41 0-69 21-28 20-45 54-17 33-24 72-8 40-8 77 0 39 9 79 8 39 26 72 17 32 45 52 28 20 66 20 40 0 70-26 29-25 53-64l131 49q-24 52-59 92-35 41-83 64-36 17-80 21l-20 36q59 0 86 26 28 26 28 65 0 48-36 79-36 31-103 31"],
		"È": [633, "M591 0h-513v-700h492v137h-348v134h199v136h-199v156h369v137M420-765h-131l-178-156h167l142 156"],
		"É": [633, "M591 0h-513v-700h492v137h-348v134h199v136h-199v156h369v137M351-765h-130l142-156h166l-178 156"],
		"Ê": [633, "M591 0h-513v-700h492v137h-348v134h199v136h-199v156h369v137M250-765h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"Ë": [633, "M591 0h-513v-700h492v137h-348v134h199v136h-199v156h369v137M434-768q-33 0-55-21-21-21-21-54 0-32 21-54 22-21 55-21 32 0 53 21 22 22 22 54 0 33-22 54-21 21-53 21M228-768q-33 0-54-21-21-21-21-54 0-32 21-54 21-21 54-21 32 0 54 21 22 22 22 54 0 33-22 54-22 21-54 21"],
		"Ì": [300, "M222 0h-144v-700h144v700M240-765h-130l-178-156h166l142 156"],
		"Í": [300, "M222 0h-144v-700h144v700M172-765h-131l142-156h167l-178 156"],
		"Î": [300, "M222 0h-144v-700h144v700M70-765h-124l143-156h128l142 156h-124l-82-67-83 67"],
		"Ï": [300, "M222 0h-144v-700h144v700M254-768q-33 0-54-21-21-21-21-54 0-32 21-54 21-21 54-21 32 0 54 21 21 22 21 54 0 33-21 54-22 21-54 21M48-768q-32 0-54-21-21-21-21-54 0-32 21-54 22-21 54-21 33 0 54 21 22 22 22 54 0 33-22 54-21 21-54 21"],
		"Ð": [720, "M78-283h-78v-134h78v-283h251q92 0 156 30 65 29 105 79 41 51 59 113 19 63 19 128 0 60-18 121-18 62-58 114-39 52-105 83-65 32-162 32h-247v-283M222-283v146h117q50 0 84-19 34-19 55-50 21-32 31-69 10-38 10-75 0-39-10-77-10-38-31-69-20-31-52-49-32-19-76-19h-128v147h144v134h-144"],
		"Ñ": [722, "M220 0h-142v-700h132l265 384q5 8 14 24 10 16 15 28-2-11-3-28 0-16 0-25v-383h143v700h-127l-270-386q-5-8-15-25-9-16-14-28 2 13 2 27 0 15 0 26v386M449-772q-28 0-52-8-23-8-44-17-17-8-34-15-17-6-35-6-18 0-33 9-14 10-14 33h-64q0-39 11-71 11-31 37-50 26-18 70-18 28 0 51 8 23 7 44 17 17 8 35 14 17 6 35 6 19 0 33-9 14-8 14-32h63q0 39-11 70-11 32-37 50-25 19-69 19"],
		"Ò": [720, "M360 12q-84 0-143-32-59-31-95-84-36-53-53-117-17-64-17-129 0-65 17-129 17-64 53-117 36-52 95-84 59-32 143-32 85 0 144 32 58 32 94 84 37 53 53 117 17 64 17 129 0 65-17 129-16 64-53 117-36 53-94 84-59 32-144 32M360-127q44 0 74-20 31-21 49-55 19-33 27-72 9-39 9-76 0-39-8-78-8-40-27-73-18-33-48-53-31-20-76-20-45 0-75 21-31 21-49 54-19 34-27 73-8 40-8 76 0 39 8 78 9 39 27 72 19 33 50 53 30 20 74 20M449-765h-131l-178-156h167l142 156"],
		"Ó": [720, "M360 12q-84 0-143-32-59-31-95-84-36-53-53-117-17-64-17-129 0-65 17-129 17-64 53-117 36-52 95-84 59-32 143-32 85 0 144 32 58 32 94 84 37 53 53 117 17 64 17 129 0 65-17 129-16 64-53 117-36 53-94 84-59 32-144 32M360-127q44 0 74-20 31-21 49-55 19-33 27-72 9-39 9-76 0-39-8-78-8-40-27-73-18-33-48-53-31-20-76-20-45 0-75 21-31 21-49 54-19 34-27 73-8 40-8 76 0 39 8 78 9 39 27 72 19 33 50 53 30 20 74 20M380-765h-130l142-156h166l-178 156"],
		"Ô": [720, "M360 12q-84 0-143-32-59-31-95-84-36-53-53-117-17-64-17-129 0-65 17-129 17-64 53-117 36-52 95-84 59-32 143-32 85 0 144 32 58 32 94 84 37 53 53 117 17 64 17 129 0 65-17 129-16 64-53 117-36 53-94 84-59 32-144 32M360-127q44 0 74-20 31-21 49-55 19-33 27-72 9-39 9-76 0-39-8-78-8-40-27-73-18-33-48-53-31-20-76-20-45 0-75 21-31 21-49 54-19 34-27 73-8 40-8 76 0 39 8 78 9 39 27 72 19 33 50 53 30 20 74 20M279-765h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"Õ": [720, "M360 12q-84 0-143-32-59-31-95-84-36-53-53-117-17-64-17-129 0-65 17-129 17-64 53-117 36-52 95-84 59-32 143-32 85 0 144 32 58 32 94 84 37 53 53 117 17 64 17 129 0 65-17 129-16 64-53 117-36 53-94 84-59 32-144 32M360-127q44 0 74-20 31-21 49-55 19-33 27-72 9-39 9-76 0-39-8-78-8-40-27-73-18-33-48-53-31-20-76-20-45 0-75 21-31 21-49 54-19 34-27 73-8 40-8 76 0 39 8 78 9 39 27 72 19 33 50 53 30 20 74 20M440-772q-28 0-52-8-23-8-44-17-17-8-34-15-17-6-35-6-18 0-33 9-14 10-14 33h-64q0-39 11-71 11-31 37-50 26-18 70-18 28 0 51 8 23 7 44 17 17 8 35 14 17 6 35 6 19 0 33-9 14-8 14-32h63q0 39-11 70-11 32-37 50-25 19-69 19"],
		"Ö": [720, "M360 12q-84 0-143-32-59-31-95-84-36-53-53-117-17-64-17-129 0-65 17-129 17-64 53-117 36-52 95-84 59-32 143-32 85 0 144 32 58 32 94 84 37 53 53 117 17 64 17 129 0 65-17 129-16 64-53 117-36 53-94 84-59 32-144 32M360-127q44 0 74-20 31-21 49-55 19-33 27-72 9-39 9-76 0-39-8-78-8-40-27-73-18-33-48-53-31-20-76-20-45 0-75 21-31 21-49 54-19 34-27 73-8 40-8 76 0 39 8 78 9 39 27 72 19 33 50 53 30 20 74 20M463-768q-33 0-55-21-21-21-21-54 0-32 21-54 22-21 55-21 32 0 53 21 22 22 22 54 0 33-22 54-21 21-53 21M257-768q-33 0-54-21-21-21-21-54 0-32 21-54 21-21 54-21 32 0 54 21 22 22 22 54 0 33-22 54-22 21-54 21"],
		"×": [633, "M318-246l-145 147-100-101 145-144-144-145 97-96 145 144 144-145 100 99-146 145 145 144-97 98-144-146"],
		"Ø": [720, "M184 12h-133l74-112q-39-53-56-118-17-65-17-132 0-65 17-129 17-64 53-117 36-52 95-84 59-32 143-32 45 0 82 10 37 9 69 26l24-36h134l-73 112q38 53 55 118 17 65 17 132 0 65-17 129-16 64-52 117-36 53-95 84-59 32-144 32-46 0-83-10-38-9-68-26l-25 36M360-127q44 0 74-20 31-21 49-55 19-33 27-72 9-39 9-76 0-28-4-57-3-28-13-55l-213 318q15 8 32 12 18 5 39 5M217-238l213-318q-14-8-31-13-17-5-39-5-45 0-75 21-31 21-49 54-19 34-27 73-8 40-8 76 0 28 4 56 3 29 12 56"],
		"Ù": [720, "M360 12q-89 0-153-33-65-33-99-96-35-62-35-151v-432h144v432q0 76 34 108 35 33 109 33 47 0 79-13 32-14 48-45 16-31 16-83v-432h144v432q0 76-24 130-24 53-64 86-41 34-92 49-51 15-107 15M448-765h-131l-178-156h167l142 156"],
		"Ú": [720, "M360 12q-89 0-153-33-65-33-99-96-35-62-35-151v-432h144v432q0 76 34 108 35 33 109 33 47 0 79-13 32-14 48-45 16-31 16-83v-432h144v432q0 76-24 130-24 53-64 86-41 34-92 49-51 15-107 15M379-765h-130l142-156h166l-178 156"],
		"Û": [720, "M360 12q-89 0-153-33-65-33-99-96-35-62-35-151v-432h144v432q0 76 34 108 35 33 109 33 47 0 79-13 32-14 48-45 16-31 16-83v-432h144v432q0 76-24 130-24 53-64 86-41 34-92 49-51 15-107 15M278-765h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"Ü": [720, "M360 12q-89 0-153-33-65-33-99-96-35-62-35-151v-432h144v432q0 76 34 108 35 33 109 33 47 0 79-13 32-14 48-45 16-31 16-83v-432h144v432q0 76-24 130-24 53-64 86-41 34-92 49-51 15-107 15M462-768q-33 0-55-21-21-21-21-54 0-32 21-54 22-21 55-21 32 0 53 21 22 22 22 54 0 33-22 54-21 21-53 21M256-768q-33 0-54-21-21-21-21-54 0-32 21-54 21-21 54-21 32 0 54 21 22 22 22 54 0 33-22 54-22 21-54 21"],
		"Ý": [698, "M420 0h-142v-272l-263-428h162l172 276 172-276h162l-263 427v273M369-765h-130l142-156h166l-178 156"],
		"Þ": [650, "M222 0h-144v-700h144v121h163q89 0 141 33 53 33 75 84 23 51 23 106 0 39-13 78-13 39-42 72-29 33-74 53-46 20-110 20h-163v133M222-443v174h167q32 0 51-13 19-13 27-33 9-20 9-41 0-18-8-39-8-20-27-34-19-14-52-14h-167"],
		"ß": [583, "M204 135l-137 66v-669q0-88 32-142 32-53 84-78 51-24 109-24 64 0 112 23 48 23 75 65 27 41 27 97 0 32-10 59-10 27-31 48-20 21-52 35 39 12 68 36 29 24 45 58 16 35 16 79 0 74-29 124-28 50-75 75-47 25-104 25-38 0-65-6-28-7-45-19l58-96q12 4 20 5 9 1 20 1 22 0 41-13 18-14 29-38 12-24 12-57 0-26-12-52-11-26-36-43-24-16-61-16h-41v-115h41q30 0 51-25 22-24 22-57 0-29-19-54-19-24-56-24-43 0-66 29-23 30-23 99v604"],
		"à": [568, "M229 12q-84 0-133-45-49-45-49-121 0-50 25-88 26-37 72-58 46-21 107-21 33 0 63 6 31 5 53 15v-30q0-38-24-58-23-20-67-20-37 0-77 14-40 13-82 41l-42-107q46-30 101-47 56-16 114-16 106 0 159 50 53 49 53 148v325h-135v-39q-25 25-60 38-35 13-78 13M263-103q29 0 56-10 27-11 48-31v-51q-20-9-44-13-24-5-49-5-44 0-69 15-24 16-24 43 0 25 21 38 22 14 61 14M380-576h-131l-178-156h167l142 156"],
		"á": [568, "M229 12q-84 0-133-45-49-45-49-121 0-50 25-88 26-37 72-58 46-21 107-21 33 0 63 6 31 5 53 15v-30q0-38-24-58-23-20-67-20-37 0-77 14-40 13-82 41l-42-107q46-30 101-47 56-16 114-16 106 0 159 50 53 49 53 148v325h-135v-39q-25 25-60 38-35 13-78 13M263-103q29 0 56-10 27-11 48-31v-51q-20-9-44-13-24-5-49-5-44 0-69 15-24 16-24 43 0 25 21 38 22 14 61 14M311-576h-130l142-156h166l-178 156"],
		"â": [568, "M229 12q-84 0-133-45-49-45-49-121 0-50 25-88 26-37 72-58 46-21 107-21 33 0 63 6 31 5 53 15v-30q0-38-24-58-23-20-67-20-37 0-77 14-40 13-82 41l-42-107q46-30 101-47 56-16 114-16 106 0 159 50 53 49 53 148v325h-135v-39q-25 25-60 38-35 13-78 13M263-103q29 0 56-10 27-11 48-31v-51q-20-9-44-13-24-5-49-5-44 0-69 15-24 16-24 43 0 25 21 38 22 14 61 14M210-576h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"ã": [568, "M229 12q-84 0-133-45-49-45-49-121 0-50 25-88 26-37 72-58 46-21 107-21 33 0 63 6 31 5 53 15v-30q0-38-24-58-23-20-67-20-37 0-77 14-40 13-82 41l-42-107q46-30 101-47 56-16 114-16 106 0 159 50 53 49 53 148v325h-135v-39q-25 25-60 38-35 13-78 13M263-103q29 0 56-10 27-11 48-31v-51q-20-9-44-13-24-5-49-5-44 0-69 15-24 16-24 43 0 25 21 38 22 14 61 14M371-583q-28 0-52-8-23-8-44-17-17-8-34-15-17-6-35-6-18 0-33 9-14 10-14 33h-64q0-39 11-71 11-31 37-50 26-18 70-18 28 0 51 8 23 7 44 17 17 8 35 14 17 6 35 6 19 0 33-9 14-8 14-32h63q0 39-11 70-11 32-37 50-25 19-69 19"],
		"ä": [568, "M229 12q-84 0-133-45-49-45-49-121 0-50 25-88 26-37 72-58 46-21 107-21 33 0 63 6 31 5 53 15v-30q0-38-24-58-23-20-67-20-37 0-77 14-40 13-82 41l-42-107q46-30 101-47 56-16 114-16 106 0 159 50 53 49 53 148v325h-135v-39q-25 25-60 38-35 13-78 13M263-103q29 0 56-10 27-11 48-31v-51q-20-9-44-13-24-5-49-5-44 0-69 15-24 16-24 43 0 25 21 38 22 14 61 14M388-569q-34 0-55-22-21-21-21-53 0-33 21-55 21-21 55-21 32 0 53 21 22 22 22 55 0 32-22 53-21 22-53 22M195-569q-33 0-54-22-21-21-21-53 0-33 21-55 21-21 54-21 32 0 54 21 21 22 21 55 0 32-21 53-22 22-54 22"],
		"å": [568, "M229 12q-84 0-133-45-49-45-49-121 0-50 25-88 26-37 72-58 46-21 107-21 33 0 63 6 31 5 53 15v-30q0-38-24-58-23-20-67-20-37 0-77 14-40 13-82 41l-42-107q46-30 101-47 56-16 114-16 106 0 159 50 53 49 53 148v325h-135v-39q-25 25-60 38-35 13-78 13M263-103q29 0 56-10 27-11 48-31v-51q-20-9-44-13-24-5-49-5-44 0-69 15-24 16-24 43 0 25 21 38 22 14 61 14M291-551q-37 0-67-18-29-17-47-47-18-30-18-66 0-37 18-66 18-29 47-46 30-17 67-17 37 0 67 17 30 17 47 46 18 29 18 66 0 36-18 66-17 30-47 47-30 18-67 18M291-643q14 0 26-11 11-11 11-28 0-17-11-28-12-10-26-10-17 0-28 10-10 11-10 28 0 17 10 28 11 11 28 11"],
		"æ": [856, "M220 12q-48 0-87-19-39-18-63-56-23-37-23-92 0-57 28-94 29-37 71-54 43-18 85-18 35 0 63 6 28 6 45 14v-29q0-38-22-58-21-20-54-20-39 0-76 16-37 15-70 39l-42-107q38-24 88-44 51-19 113-19 42 0 84 12 41 11 68 41 28-25 67-39 39-14 88-14 64 0 115 27 52 26 82 80 30 54 30 135 0 14 0 34-1 19-4 39h-329q1 31 14 54 14 24 37 36 24 13 55 13 38 0 64-13 27-12 51-40l80 81q-34 40-82 65-48 24-113 24-62 0-109-22-47-23-77-61-36 42-80 63-44 20-97 20M248-103q30 0 56-14 26-13 42-34-3-8-5-22-2-14-2-22-16-8-37-13-21-5-42-5-22 0-40 7-18 7-29 20-10 13-10 31 0 23 17 37 18 15 50 15M479-313h199q-3-30-15-51-13-20-33-31-21-11-50-11-40 0-68 24-28 24-33 69"],
		"ç": [555, "M270 246q-43 0-71-14-27-15-42-36l58-43q6 8 17 14 11 6 25 6 23 0 35-10 12-10 12-28 0-18-12-28-12-10-36-10-12 0-23 4-10 5-20 11l-30-35 55-69q-43-7-77-28-53-33-82-93-28-60-28-142 0-82 29-142 29-60 82-93 53-33 125-33 83 0 138 39 55 39 80 115l-131 44q-12-32-34-49-22-17-51-17-44 0-72 37-27 38-27 99 0 61 27 98 26 38 69 38 32 0 55-19 22-19 34-55l131 38q-24 84-80 125-46 35-112 41l-19 34q59 0 86 26 28 26 28 65 0 48-36 79-36 31-103 31"],
		"è": [564, "M291 12q-74 0-128-32-54-33-83-93-29-60-29-143 0-82 29-142 30-60 84-92 54-33 127-33 64 0 115 26 52 27 82 80 30 54 30 136 0 14 0 34-1 20-3 39h-330q1 32 14 55 14 23 37 35 24 13 56 13 38 0 64-12 27-12 51-40l79 80q-34 41-83 65-48 24-112 24M187-313h199q-3-29-15-50-12-21-33-32-20-11-50-11-40 0-68 24-28 24-33 69M380-576h-131l-178-156h167l142 156"],
		"é": [564, "M291 12q-74 0-128-32-54-33-83-93-29-60-29-143 0-82 29-142 30-60 84-92 54-33 127-33 64 0 115 26 52 27 82 80 30 54 30 136 0 14 0 34-1 20-3 39h-330q1 32 14 55 14 23 37 35 24 13 56 13 38 0 64-12 27-12 51-40l79 80q-34 41-83 65-48 24-112 24M187-313h199q-3-29-15-50-12-21-33-32-20-11-50-11-40 0-68 24-28 24-33 69M311-576h-130l142-156h166l-178 156"],
		"ê": [564, "M291 12q-74 0-128-32-54-33-83-93-29-60-29-143 0-82 29-142 30-60 84-92 54-33 127-33 64 0 115 26 52 27 82 80 30 54 30 136 0 14 0 34-1 20-3 39h-330q1 32 14 55 14 23 37 35 24 13 56 13 38 0 64-12 27-12 51-40l79 80q-34 41-83 65-48 24-112 24M187-313h199q-3-29-15-50-12-21-33-32-20-11-50-11-40 0-68 24-28 24-33 69M210-576h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"ë": [564, "M291 12q-74 0-128-32-54-33-83-93-29-60-29-143 0-82 29-142 30-60 84-92 54-33 127-33 64 0 115 26 52 27 82 80 30 54 30 136 0 14 0 34-1 20-3 39h-330q1 32 14 55 14 23 37 35 24 13 56 13 38 0 64-12 27-12 51-40l79 80q-34 41-83 65-48 24-112 24M187-313h199q-3-29-15-50-12-21-33-32-20-11-50-11-40 0-68 24-28 24-33 69M388-569q-34 0-55-22-21-21-21-53 0-33 21-55 21-21 55-21 32 0 53 21 22 22 22 55 0 32-22 53-21 22-53 22M195-569q-33 0-54-22-21-21-21-53 0-33 21-55 21-21 54-21 32 0 54 21 21 22 21 55 0 32-21 53-22 22-54 22"],
		"ì": [293, "M215 0h-137v-511h137v511M235-576h-131l-178-156h167l142 156"],
		"í": [293, "M215 0h-137v-511h137v511M166-576h-130l142-156h166l-178 156"],
		"î": [293, "M215 0h-137v-511h137v511M65-576h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"ï": [293, "M215 0h-137v-511h137v511M243-569q-34 0-55-22-21-21-21-53 0-33 21-55 21-21 55-21 32 0 53 21 22 22 22 55 0 32-22 53-21 22-53 22M50-569q-33 0-54-22-21-21-21-53 0-33 21-55 21-21 54-21 32 0 54 21 21 22 21 55 0 32-21 53-22 22-54 22"],
		"ð": [569, "M286 12q-69 0-122-30-53-30-83-83-30-52-30-120 0-63 26-116 26-52 75-84 49-31 117-31 34 0 60 10 25 10 39 26-8-36-23-67-16-31-43-54l-54 56-71-65 33-34q-19-5-41-8-21-3-46-4v-120q53 2 97 11 44 9 82 24l58-60 69 66-42 45q71 59 101 150 31 92 31 201 0 84-27 149-26 65-78 101-52 37-128 37M286-120q27 0 49-13 22-13 35-36 12-22 12-51 0-31-13-55-13-23-35-36-22-13-49-13-27 0-49 13-22 12-35 35-13 24-13 55 0 29 13 52 14 23 36 36 22 13 49 13"],
		"ñ": [602, "M214 0h-137v-511h137v48q25-30 59-45 35-15 80-15 83 0 130 52 47 52 47 144v327h-137v-270q0-64-20-93-20-28-66-28-48 0-70 29-23 29-23 90v272M388-583q-28 0-52-8-23-8-44-17-17-8-34-15-17-6-35-6-18 0-33 9-14 10-14 33h-64q0-39 11-71 11-31 37-50 26-18 70-18 28 0 51 8 23 7 44 17 17 8 35 14 17 6 35 6 19 0 33-9 14-8 14-32h63q0 39-11 70-11 32-37 50-25 19-69 19"],
		"ò": [569, "M286 12q-109 0-172-71-63-71-63-196 0-82 28-142 29-60 82-93 53-33 125-33 71 0 123 33 53 33 81 93 29 60 29 142 0 83-28 143-28 60-81 92-52 32-124 32M286-120q46 0 71-35 25-36 25-100 0-64-26-100-25-36-70-36-46 0-72 36-26 37-26 100 0 63 26 99 26 36 72 36M373-576h-130l-178-156h166l142 156"],
		"ó": [569, "M286 12q-109 0-172-71-63-71-63-196 0-82 28-142 29-60 82-93 53-33 125-33 71 0 123 33 53 33 81 93 29 60 29 142 0 83-28 143-28 60-81 92-52 32-124 32M286-120q46 0 71-35 25-36 25-100 0-64-26-100-25-36-70-36-46 0-72 36-26 37-26 100 0 63 26 99 26 36 72 36M305-576h-131l142-156h167l-178 156"],
		"ô": [569, "M286 12q-109 0-172-71-63-71-63-196 0-82 28-142 29-60 82-93 53-33 125-33 71 0 123 33 53 33 81 93 29 60 29 142 0 83-28 143-28 60-81 92-52 32-124 32M286-120q46 0 71-35 25-36 25-100 0-64-26-100-25-36-70-36-46 0-72 36-26 37-26 100 0 63 26 99 26 36 72 36M203-576h-124l143-156h128l142 156h-124l-82-67-83 67"],
		"õ": [569, "M286 12q-109 0-172-71-63-71-63-196 0-82 28-142 29-60 82-93 53-33 125-33 71 0 123 33 53 33 81 93 29 60 29 142 0 83-28 143-28 60-81 92-52 32-124 32M286-120q46 0 71-35 25-36 25-100 0-64-26-100-25-36-70-36-46 0-72 36-26 37-26 100 0 63 26 99 26 36 72 36M364-583q-28 0-52-8-23-8-44-17-17-8-34-15-17-6-35-6-18 0-33 9-14 10-14 33h-64q0-39 11-71 11-31 37-50 26-18 70-18 28 0 51 8 23 7 44 17 17 8 35 14 17 6 35 6 19 0 33-9 14-8 14-32h63q0 39-11 70-11 32-37 50-25 19-69 19"],
		"ö": [569, "M286 12q-109 0-172-71-63-71-63-196 0-82 28-142 29-60 82-93 53-33 125-33 71 0 123 33 53 33 81 93 29 60 29 142 0 83-28 143-28 60-81 92-52 32-124 32M286-120q46 0 71-35 25-36 25-100 0-64-26-100-25-36-70-36-46 0-72 36-26 37-26 100 0 63 26 99 26 36 72 36M381-569q-33 0-55-22-21-21-21-53 0-33 21-55 22-21 55-21 32 0 54 21 21 22 21 55 0 32-21 53-22 22-54 22M188-569q-32 0-54-22-21-21-21-53 0-33 21-55 22-21 54-21 33 0 54 21 22 22 22 55 0 32-22 53-21 22-54 22"],
		"÷": [633, "M552-276h-470v-134h470v134M317-72q-34 0-58-23-24-24-24-57 0-34 24-56 24-23 58-23 35 0 58 23 23 22 23 56 0 33-23 57-23 23-58 23M317-455q-34 0-58-23-24-24-24-57 0-32 24-56 24-23 58-23 35 0 58 23 23 24 23 56 0 33-23 57-23 23-58 23"],
		"ø": [569, "M174 12h-123l53-83q-25-34-39-80-14-46-14-104 0-83 28-143 29-60 82-92 53-33 125-33 53 0 98 20l14-20h122l-54 85q26 33 39 79 14 47 14 104 0 126-63 197-63 70-170 70-56 0-99-19l-13 19M286-120q46 0 71-36 25-35 25-99 0-13-1-24-2-10-5-20l-113 174q9 5 23 5M194-210l115-176q-10-5-23-5-45 0-71 36-27 36-27 100 0 13 2 24 2 11 4 21"],
		"ù": [602, "M249 12q-82 0-130-52-47-52-47-144v-327h137v271q0 64 20 92 20 28 65 28 49 0 71-29 23-28 23-89v-273h137v511h-137v-47q-23 29-59 44-35 15-80 15M381-576h-130l-178-156h166l142 156"],
		"ú": [602, "M249 12q-82 0-130-52-47-52-47-144v-327h137v271q0 64 20 92 20 28 65 28 49 0 71-29 23-28 23-89v-273h137v511h-137v-47q-23 29-59 44-35 15-80 15M313-576h-131l142-156h167l-178 156"],
		"û": [602, "M249 12q-82 0-130-52-47-52-47-144v-327h137v271q0 64 20 92 20 28 65 28 49 0 71-29 23-28 23-89v-273h137v511h-137v-47q-23 29-59 44-35 15-80 15M212-576h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"ü": [602, "M249 12q-82 0-130-52-47-52-47-144v-327h137v271q0 64 20 92 20 28 65 28 49 0 71-29 23-28 23-89v-273h137v511h-137v-47q-23 29-59 44-35 15-80 15M390-569q-34 0-55-22-21-21-21-53 0-33 21-55 21-21 55-21 32 0 53 21 22 22 22 55 0 32-22 53-21 22-53 22M197-569q-33 0-54-22-21-21-21-53 0-33 21-55 21-21 54-21 32 0 54 21 21 22 21 55 0 32-21 53-22 22-54 22"],
		"ý": [581, "M284 194h-142l77-201-192-504h142l106 283q4 10 9 23 4 13 7 25 3-12 8-25 4-13 8-23l106-283h142l-271 705M311-576h-130l142-156h166l-178 156"],
		"þ": [583, "M214 131l-137 65v-852l137-66v247q17-21 43-35 26-13 63-13 64 0 111 31 48 30 75 90 26 60 26 147 0 84-28 144-27 60-76 91-48 32-109 32-36 0-62-13-26-12-43-34v166M298-120q46 0 71-35 25-36 25-100 0-62-24-99-24-37-72-37-32 0-51 10-19 10-33 26v197q8 14 29 26 22 12 55 12"],
		"ÿ": [581, "M284 194h-142l77-201-192-504h142l106 283q4 10 9 23 4 13 7 25 3-12 8-25 4-13 8-23l106-283h142l-271 705M388-569q-34 0-55-22-21-21-21-53 0-33 21-55 21-21 55-21 32 0 53 21 22 22 22 55 0 32-22 53-21 22-53 22M195-569q-33 0-54-22-21-21-21-53 0-33 21-55 21-21 54-21 32 0 54 21 21 22 21 55 0 32-21 53-22 22-54 22"],
		"Ă": [730, "M180 0h-157l273-700h137l274 700h-157l-53-140h-265l-52 140M344-436l-64 163h168l-63-163q-3-8-7-18-4-9-8-19-3-10-6-18-2 8-6 18-3 10-7 19-4 10-7 18M365-760q-61 0-102-24-40-23-60-62-20-39-20-85h103q0 18 6 35 7 17 24 29 17 11 49 11 31 0 48-11 18-12 24-29 7-17 7-35h103q0 46-20 85-21 39-61 62-41 24-101 24"],
		"ı": [293, "M215 0h-137v-511h137v511"],
		"Œ": [990, "M361 12q-84 0-143-32-59-31-96-84-36-53-53-117-17-64-17-129 0-67 17-132 18-64 54-116 37-52 96-83 59-31 142-31 31 0 58 5 28 5 49 13v-6h460v137h-315v134h165v136h-165v156h335v137h-480v-5q-33 10-58 14-24 3-49 3M361-127q33 0 60-13 28-12 47-35v-352q-20-22-46-35-25-12-61-12-45 0-76 21-30 20-49 54-18 33-27 72-8 40-8 77 0 39 8 79 9 39 27 72 19 33 50 52 31 20 75 20"],
		"œ": [899, "M286 12q-109 0-172-72-63-71-63-195 0-82 29-142 29-60 81-93 53-33 125-33 52 0 92 16 40 17 70 50 29-30 77-48 48-18 100-18 106 0 167 65 61 65 61 177 0 15-2 36-2 21-6 44h-326q3 42 32 67 29 26 74 26 37 0 63-12 26-12 50-40l81 83q-37 44-87 66-49 23-107 23-54 0-102-18-48-18-74-49-32 33-73 50-40 17-90 17M286-120q46 0 71-35 25-36 25-100 0-64-26-100-25-36-70-36-46 0-72 36-26 37-26 100 0 63 26 99 26 36 72 36M520-320h199q-8-28-21-46-13-19-31-28-18-9-42-9-44 0-71 21-26 21-34 62"],
		"–": [498, "M447-227h-395v-120h395v120"],
		"—": [578, "M582-227h-585v-120h585v120"],
		"‘": [257, "M123-413q-35 0-61-26-26-26-26-71 0-41 18-79 17-37 46-69 29-32 62-54l60 46q-9 7-22 23-13 16-26 34-12 18-18 31 24 10 38 30 15 20 15 50 0 39-26 62-26 23-60 23"],
		"’": [257, "M96-413l-60-45q9-8 22-24 13-15 25-33 13-17 19-32-24-10-39-30-15-19-15-50 0-39 26-62 27-23 61-23 36 0 61 25 25 26 25 73 0 38-18 77-17 39-46 71-29 33-61 53"],
		"“": [500, "M123-413q-35 0-61-26-26-26-26-71 0-41 18-79 17-37 46-69 29-32 62-54l60 46q-9 7-22 23-13 16-26 34-12 18-18 31 24 10 38 30 15 20 15 50 0 39-26 62-26 23-60 23M366-413q-36 0-62-26-25-26-25-71 0-40 18-78 18-38 46-70 29-32 62-54l59 46q-9 8-22 23-13 16-25 33-12 18-18 32 23 10 38 30 15 20 15 50 0 39-26 62-26 23-60 23"],
		"”": [500, "M339-413l-60-45q9-8 22-24 13-15 25-33 12-17 19-32-24-10-39-30-15-19-15-50 0-39 26-62 27-23 61-23 37 0 61 25 25 26 25 73 0 38-18 77-17 39-46 72-28 33-61 52M96-413l-60-45q9-8 22-24 13-15 25-33 13-17 19-32-24-10-39-30-15-19-15-50 0-39 26-62 27-23 61-23 36 0 61 25 25 26 25 73 0 38-18 77-17 39-46 71-29 33-61 53"],
		"…": [1095, "M183 12q-39 0-65-25-26-25-26-64 0-38 26-65 26-26 65-26 40 0 66 26 27 27 27 65 0 39-27 64-26 25-66 25M547 12q-39 0-65-25-26-25-26-64 0-38 26-65 26-26 65-26 39 0 66 26 26 27 26 65 0 39-26 64-27 25-66 25M910 12q-39 0-65-25-26-25-26-64 0-38 26-65 26-26 65-26 40 0 67 26 26 27 26 65 0 39-26 64-27 25-67 25"],
		"•": [430, "M213-205q-41 0-74-20-34-20-54-52-19-33-19-73 0-40 19-73 20-32 54-52 33-20 74-20 42 0 76 20 34 20 55 52 20 33 20 73 0 40-20 73-21 32-55 52-34 20-76 20"],
		"↑": [517, "M334 0h-151l10-405-139 49q-6 2-12 4-5 2-9 2-11 0-11-12 0-6 8-17l211-310q8-11 17-11 10 0 17 11l212 310q8 11 8 17 0 12-11 12-3 0-9-2-6-2-12-4l-139-49 10 405"],
		"Ā": [730, "M180 0h-157l273-700h137l274 700h-157l-53-140h-265l-52 140M344-436l-64 163h168l-63-163q-3-8-7-18-4-9-8-19-3-10-6-18-2 8-6 18-3 10-7 19-4 10-7 18M530-773h-330v-112h330v112"],
		"ā": [568, "M229 12q-84 0-133-45-49-45-49-121 0-50 25-88 26-37 72-58 46-21 107-21 33 0 63 6 31 5 53 15v-30q0-38-24-58-23-20-67-20-37 0-77 14-40 13-82 41l-42-107q46-30 101-47 56-16 114-16 106 0 159 50 53 49 53 148v325h-135v-39q-25 25-60 38-35 13-78 13M263-103q29 0 56-10 27-11 48-31v-51q-20-9-44-13-24-5-49-5-44 0-69 15-24 16-24 43 0 25 21 38 22 14 61 14M457-584h-330v-112h330v112"],
		"ă": [568, "M229 12q-84 0-133-45-49-45-49-121 0-50 25-88 26-37 72-58 46-21 107-21 33 0 63 6 31 5 53 15v-30q0-38-24-58-23-20-67-20-37 0-77 14-40 13-82 41l-42-107q46-30 101-47 56-16 114-16 106 0 159 50 53 49 53 148v325h-135v-39q-25 25-60 38-35 13-78 13M263-103q29 0 56-10 27-11 48-31v-51q-20-9-44-13-24-5-49-5-44 0-69 15-24 16-24 43 0 25 21 38 22 14 61 14M291-571q-61 0-101-24-40-23-61-62-20-39-20-85h103q0 18 7 35 6 17 23 29 17 11 49 11 32 0 49-11 17-12 24-29 7-17 7-35h103q0 46-21 85-20 39-61 62-40 24-101 24"],
		"Ą": [730, "M567 246q-57 0-91-31-34-30-34-79 0-44 29-79 29-35 79-57l-54-140h-264l-53 140h-156l273-700h137l274 700q-49 2-83 21-35 19-53 47-18 29-18 57 0 22 11 32 11 9 23 9 13 0 23-6 11-5 17-13l63 44q-10 11-25 24-16 13-40 22-24 9-58 9M344-436l-64 163h168l-63-163q-3-8-7-18-4-9-8-19-3-10-6-18-2 8-6 18-3 10-7 19-4 10-7 18"],
		"ą": [568, "M364 246q-55 0-89-30-34-31-34-80 0-46 32-81 32-34 94-56v-38q-25 25-60 38-35 13-78 13-84 0-133-45-49-45-49-121 0-50 25-88 26-37 72-58 46-21 107-21 33 0 63 6 31 5 53 15v-30q0-38-24-58-23-20-67-20-37 0-77 14-40 13-82 41l-42-107q46-30 101-47 56-16 114-16 106 0 159 50 53 49 53 148v325q-70 18-110 51-40 33-40 74 0 19 9 30 9 11 25 11 24 0 39-19l62 44q-49 55-123 55M263-103q29 0 56-11 27-10 48-30v-51q-20-9-44-13-24-5-49-5-44 0-69 15-24 16-24 43 0 24 21 38 22 14 61 14"],
		"Ć": [636, "M347 11q-82 0-139-32-56-31-91-84-34-52-50-116-15-63-15-129 0-61 16-124 16-64 50-118 35-54 91-87 57-33 138-33 67 0 117 24 51 23 84 60 34 38 51 79l-128 58q-17-26-35-44-17-19-39-29-21-10-50-10-41 0-69 21-28 20-45 54-17 33-24 72-8 40-8 77 0 39 9 79 8 39 26 72 17 32 45 52 28 20 66 20 40 0 70-26 29-25 53-64l131 49q-24 52-59 92-35 41-83 64-48 23-112 23M368-765h-130l142-156h166l-178 156"],
		"ć": [555, "M286 12q-72 0-125-32-53-33-82-93-28-60-28-142 0-82 29-142 29-60 82-93 53-33 125-33 83 0 138 39 55 39 80 115l-131 44q-12-32-34-49-22-17-51-17-44 0-72 37-27 38-27 99 0 61 27 98 26 38 69 38 32 0 55-19 22-19 34-55l131 38q-24 84-80 125-55 42-140 42M308-576h-130l142-156h166l-178 156"],
		"Ĉ": [636, "M347 11q-82 0-139-32-56-31-91-84-34-52-50-116-15-63-15-129 0-61 16-124 16-64 50-118 35-54 91-87 57-33 138-33 67 0 117 24 51 23 84 60 34 38 51 79l-128 58q-17-26-35-44-17-19-39-29-21-10-50-10-41 0-69 21-28 20-45 54-17 33-24 72-8 40-8 77 0 39 9 79 8 39 26 72 17 32 45 52 28 20 66 20 40 0 70-26 29-25 53-64l131 49q-24 52-59 92-35 41-83 64-48 23-112 23M267-765h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"ĉ": [555, "M286 12q-72 0-125-32-53-33-82-93-28-60-28-142 0-82 29-142 29-60 82-93 53-33 125-33 83 0 138 39 55 39 80 115l-131 44q-12-32-34-49-22-17-51-17-44 0-72 37-27 38-27 99 0 61 27 98 26 38 69 38 32 0 55-19 22-19 34-55l131 38q-24 84-80 125-55 42-140 42M207-576h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"Ċ": [636, "M347 11q-82 0-139-32-56-31-91-84-34-52-50-116-15-63-15-129 0-61 16-124 16-64 50-118 35-54 91-87 57-33 138-33 67 0 117 24 51 23 84 60 34 38 51 79l-128 58q-17-26-35-44-17-19-39-29-21-10-50-10-41 0-69 21-28 20-45 54-17 33-24 72-8 40-8 77 0 39 9 79 8 39 26 72 17 32 45 52 28 20 66 20 40 0 70-26 29-25 53-64l131 49q-24 52-59 92-35 41-83 64-48 23-112 23M349-761q-33 0-56-23-24-24-24-56 0-33 24-56 23-23 56-23 34 0 57 23 23 23 23 56 0 32-23 56-23 23-57 23"],
		"ċ": [555, "M286 12q-72 0-125-32-53-33-82-93-28-60-28-142 0-82 29-142 29-60 82-93 53-33 125-33 83 0 138 39 55 39 80 115l-131 44q-12-32-34-49-22-17-51-17-44 0-72 37-27 38-27 99 0 61 27 98 26 38 69 38 32 0 55-19 22-19 34-55l131 38q-24 84-80 125-55 42-140 42M289-572q-33 0-56-23-24-24-24-56 0-33 24-56 23-23 56-23 34 0 57 23 23 23 23 56 0 32-23 56-23 23-57 23"],
		"Č": [636, "M347 11q-82 0-139-32-56-31-91-84-34-52-50-116-15-63-15-129 0-61 16-124 16-64 50-118 35-54 91-87 57-33 138-33 67 0 117 24 51 23 84 60 34 38 51 79l-128 58q-17-26-35-44-17-19-39-29-21-10-50-10-41 0-69 21-28 20-45 54-17 33-24 72-8 40-8 77 0 39 9 79 8 39 26 72 17 32 45 52 28 20 66 20 40 0 70-26 29-25 53-64l131 49q-24 52-59 92-35 41-83 64-48 23-112 23M412-765h-129l-142-156h125l82 67 82-67h124l-142 156"],
		"č": [555, "M286 12q-72 0-125-32-53-33-82-93-28-60-28-142 0-82 29-142 29-60 82-93 53-33 125-33 83 0 138 39 55 39 80 115l-131 44q-12-32-34-49-22-17-51-17-44 0-72 37-27 38-27 99 0 61 27 98 26 38 69 38 32 0 55-19 22-19 34-55l131 38q-24 84-80 125-55 42-140 42M352-576h-128l-142-156h124l83 67 82-67h124l-143 156"],
		"Ď": [720, "M325 0h-247v-700h251q92 0 156 30 65 29 105 79 41 51 59 113 19 63 19 128 0 60-18 121-18 62-58 114-39 52-105 83-65 32-162 32M222-564v427h117q50 0 84-19 34-19 55-50 21-32 31-69 10-38 10-75 0-39-10-77-10-38-31-69-20-31-52-49-32-19-76-19h-128M390-765h-129l-142-156h125l82 67 82-67h124l-142 156"],
		"ď": [750, "M261 12q-99 0-155-71-55-70-55-197 0-79 26-139 27-60 75-94 48-34 111-34 66 0 105 51v-188l138-62v722h-138v-42q-32 54-107 54M284-120q31 0 51-9 20-9 33-28v-195q-13-18-36-29-23-10-48-10-45 0-71 35-25 35-25 100 0 45 11 75 11 30 33 45 21 16 52 16M621-449l-45-35q9-17 16-53 8-35 12-80 4-46 4-95h126v8q0 87-32 147-31 61-81 108"],
		"Đ": [720, "M78-283h-78v-134h78v-283h251q92 0 156 30 65 29 105 79 41 51 59 113 19 63 19 128 0 60-18 121-18 62-58 114-39 52-105 83-65 32-162 32h-247v-283M222-283v146h117q50 0 84-19 34-19 55-50 21-32 31-69 10-38 10-75 0-39-10-77-10-38-31-69-20-31-52-49-32-19-76-19h-128v147h144v134h-144"],
		"đ": [582, "M261 12q-64 0-111-30-47-29-73-86-26-56-26-135 0-75 27-132 28-56 76-87 48-32 109-32 37 0 63 14 26 13 42 36v-96h-113v-102h113v-22l138-62v84h67v102h-67v536h-138v-38q-14 24-41 37-27 13-66 13M284-120q32 0 51-9 20-9 33-28v-162q-6-10-18-19-11-9-28-14-16-6-38-6-45 0-71 33-25 34-25 86 0 34 11 61 10 27 31 42 22 16 54 16"],
		"Ē": [633, "M591 0h-513v-700h492v137h-348v134h199v136h-199v156h369v137M497-773h-330v-112h330v112"],
		"ē": [564, "M291 12q-74 0-128-32-54-33-83-93-29-60-29-143 0-82 29-142 30-60 84-92 54-33 127-33 64 0 115 26 52 27 82 80 30 54 30 136 0 14 0 34-1 20-3 39h-330q1 32 14 55 14 23 37 35 24 13 56 13 38 0 64-12 27-12 51-40l79 80q-34 41-83 65-48 24-112 24M187-313h199q-3-29-15-50-12-21-33-32-20-11-50-11-40 0-68 24-28 24-33 69M457-584h-330v-112h330v112"],
		"Ĕ": [633, "M591 0h-513v-700h492v137h-348v134h199v136h-199v156h369v137M331-760q-61 0-101-24-40-23-61-62-20-39-20-85h103q0 18 7 35 6 17 23 29 17 11 49 11 32 0 49-11 17-12 24-29 7-17 7-35h103q0 46-21 85-20 39-61 62-40 24-101 24"],
		"ĕ": [564, "M291 12q-74 0-128-32-54-33-83-93-29-60-29-143 0-82 29-142 30-60 84-92 54-33 127-33 64 0 115 26 52 27 82 80 30 54 30 136 0 14 0 34-1 20-3 39h-330q1 32 14 55 14 23 37 35 24 13 56 13 38 0 64-12 27-12 51-40l79 80q-34 41-83 65-48 24-112 24M187-313h199q-3-29-15-50-12-21-33-32-20-11-50-11-40 0-68 24-28 24-33 69M291-571q-61 0-101-24-40-23-61-62-20-39-20-85h103q0 18 7 35 6 17 23 29 17 11 49 11 32 0 49-11 17-12 24-29 7-17 7-35h103q0 46-21 85-20 39-61 62-40 24-101 24"],
		"Ė": [633, "M591 0h-513v-700h492v137h-348v134h199v136h-199v156h369v137M332-761q-33 0-56-23-24-24-24-56 0-33 24-56 23-23 56-23 34 0 57 23 23 23 23 56 0 32-23 56-23 23-57 23"],
		"ė": [564, "M291 12q-74 0-128-32-54-33-83-93-29-60-29-143 0-82 29-142 30-60 84-92 54-33 127-33 64 0 115 26 52 27 82 80 30 54 30 136 0 14 0 34-1 20-3 39h-330q1 32 14 55 14 23 37 35 24 13 56 13 38 0 64-12 27-12 51-40l79 80q-34 41-83 65-48 24-112 24M187-313h199q-3-29-15-50-12-21-33-32-20-11-50-11-40 0-68 24-28 24-33 69M292-572q-33 0-56-23-24-24-24-56 0-33 24-56 23-23 56-23 34 0 57 23 23 23 23 56 0 32-23 56-23 23-57 23"],
		"Ę": [633, "M591 0h-513v-700h492v137h-348v134h199v136h-199v156h369v137M420 256q-55 0-90-31-34-30-34-79 0-50 37-88 37-37 100-58h94q-46 19-72 42-26 24-37 48-10 24-10 45 0 22 10 32 10 9 23 9 13 0 23-6 11-5 17-13l62 44q-14 17-42 36-29 19-81 19"],
		"ę": [564, "M295 246q-57 0-91-31-33-30-33-79 0-39 23-70 23-31 70-55-68-6-115-41-48-35-73-93-25-58-25-133 0-82 29-142 30-60 84-92 54-33 127-33 64 0 115 26 52 27 82 80 30 54 30 136 0 14 0 34-1 19-3 39h-330q1 5 1 10 1 5 3 12 9 42 37 61 28 20 66 20 37 0 63-13 27-12 52-40l79 81q-21 25-49 44-27 19-54 35-27 16-50 32-23 17-37 39-14 21-14 52 0 22 10 32 11 9 24 9 15 0 24-6 10-5 16-13l62 44q-9 10-25 23-16 13-40 23-24 9-58 9M187-313h199q0-6-1-12-1-6-3-13-6-22-19-37-12-15-32-23-19-8-45-8-40 0-67 24-27 24-32 69"],
		"Ě": [633, "M591 0h-513v-700h492v137h-348v134h199v136h-199v156h369v137M395-765h-129l-142-156h125l82 67 82-67h124l-142 156"],
		"ě": [564, "M291 12q-74 0-128-32-54-33-83-93-29-60-29-143 0-82 29-142 30-60 84-92 54-33 127-33 64 0 115 26 52 27 82 80 30 54 30 136 0 14 0 34-1 20-3 39h-330q1 32 14 55 14 23 37 35 24 13 56 13 38 0 64-12 27-12 51-40l79 80q-34 41-83 65-48 24-112 24M187-313h199q-3-29-15-50-12-21-33-32-20-11-50-11-40 0-68 24-28 24-33 69M355-576h-128l-142-156h124l83 67 82-67h124l-143 156"],
		"Ĝ": [679, "M360 12q-81 0-140-30-58-30-95-82-37-52-55-117-18-64-18-133 0-64 18-128 19-64 56-117 38-53 96-85 58-32 138-32 67 0 115 22 47 23 80 58 33 36 58 75l-126 72q-23-36-53-63-31-27-74-27-46 0-76 21-31 21-49 55-18 33-26 73-8 39-8 76 0 43 9 83 9 40 28 72 19 32 49 51 30 19 73 19 30 0 56-14 26-14 41-37 16-23 16-51v-8h-116v-137h263v107q0 89-34 151-35 62-94 94-59 32-132 32M279-765h-124l143-156h128l142 156h-124l-82-67-83 67"],
		"ĝ": [582, "M265 213l-78-117q75-5 114-15 39-10 53-29 15-18 15-49v-26q-37 35-103 35-68 0-116-32-48-32-74-92-25-60-25-144 0-80 27-140 27-60 75-94 49-33 114-33 32 0 58 9 27 10 44 28v-25h137v455q0 72-12 121-12 49-39 80-28 30-74 46-47 16-116 22M287-120q25 0 45-10 21-9 37-27v-196q-13-17-35-27-21-11-44-11-50 0-76 35-26 34-26 100 0 44 12 74 11 30 33 46 22 16 54 16M208-576h-124l143-156h128l142 156h-124l-82-67-83 67"],
		"Ğ": [679, "M360 12q-81 0-140-30-58-30-95-82-37-52-55-117-18-64-18-133 0-64 18-128 19-64 56-117 38-53 96-85 58-32 138-32 67 0 115 22 47 23 80 58 33 36 58 75l-126 72q-23-36-53-63-31-27-74-27-46 0-76 21-31 21-49 55-18 33-26 73-8 39-8 76 0 43 9 83 9 40 28 72 19 32 49 51 30 19 73 19 30 0 56-14 26-14 41-37 16-23 16-51v-8h-116v-137h263v107q0 89-34 151-35 62-94 94-59 32-132 32M360-760q-61 0-101-24-40-23-61-62-20-39-20-85h103q0 18 7 35 6 17 23 29 17 11 49 11 32 0 49-11 17-12 24-29 7-17 7-35h103q0 46-21 85-20 39-61 62-40 24-101 24"],
		"ğ": [582, "M265 213l-78-117q75-5 114-15 39-10 53-29 15-18 15-49v-26q-37 35-103 35-68 0-116-32-48-32-74-92-25-60-25-144 0-80 27-140 27-60 75-94 49-33 114-33 32 0 58 9 27 10 44 28v-25h137v455q0 72-12 121-12 49-39 80-28 30-74 46-47 16-116 22M287-120q25 0 45-10 21-9 37-27v-196q-13-17-35-27-21-11-44-11-50 0-76 35-26 34-26 100 0 44 12 74 11 30 33 46 22 16 54 16M290-571q-61 0-102-24-40-23-60-62-20-39-20-85h103q0 18 6 35 7 17 24 29 17 11 49 11 31 0 48-11 18-12 24-29 7-17 7-35h103q0 46-20 85-21 39-61 62-41 24-101 24"],
		"Ġ": [679, "M360 12q-81 0-140-30-58-30-95-82-37-52-55-117-18-64-18-133 0-64 18-128 19-64 56-117 38-53 96-85 58-32 138-32 67 0 115 22 47 23 80 58 33 36 58 75l-126 72q-23-36-53-63-31-27-74-27-46 0-76 21-31 21-49 55-18 33-26 73-8 39-8 76 0 43 9 83 9 40 28 72 19 32 49 51 30 19 73 19 30 0 56-14 26-14 41-37 16-23 16-51v-8h-116v-137h263v107q0 89-34 151-35 62-94 94-59 32-132 32M361-761q-33 0-56-23-24-24-24-56 0-33 24-56 23-23 56-23 34 0 57 23 23 23 23 56 0 32-23 56-23 23-57 23"],
		"ġ": [582, "M265 213l-78-117q75-5 114-15 39-10 53-29 15-18 15-49v-26q-37 35-103 35-68 0-116-32-48-32-74-92-25-60-25-144 0-80 27-140 27-60 75-94 49-33 114-33 32 0 58 9 27 10 44 28v-25h137v455q0 72-12 121-12 49-39 80-28 30-74 46-47 16-116 22M287-120q25 0 45-10 21-9 37-27v-196q-13-17-35-27-21-11-44-11-50 0-76 35-26 34-26 100 0 44 12 74 11 30 33 46 22 16 54 16M290-572q-33 0-56-23-24-24-24-56 0-33 24-56 23-23 56-23 34 0 57 23 23 23 23 56 0 32-23 56-23 23-57 23"],
		"Ģ": [679, "M360 12q-81 0-140-30-58-30-95-82-37-52-55-117-18-64-18-133 0-64 18-128 19-64 56-117 38-53 96-85 58-32 138-32 67 0 115 22 47 23 80 58 33 36 58 75l-126 72q-23-36-53-63-31-27-74-27-46 0-76 21-31 21-49 55-18 33-26 73-8 39-8 76 0 43 9 83 9 40 28 72 19 32 49 51 30 19 73 19 30 0 56-14 26-14 41-37 16-23 16-51v-8h-116v-137h263v107q0 89-34 151-35 62-94 94-59 32-132 32M337 295l-48-30q19-20 31-37 12-17 18-39-25-2-44-21-20-18-20-51 0-32 22-54 22-22 58-22 33 0 55 22 22 22 22 63 0 45-25 89-25 44-69 80"],
		"ģ": [582, "M265 213l-78-117q75-5 114-15 39-10 53-29 15-18 15-49v-26q-37 35-103 35-68 0-116-32-48-32-74-92-25-60-25-144 0-80 27-140 27-60 75-94 49-33 114-33 32 0 58 9 27 10 44 28v-25h137v455q0 72-12 121-12 49-39 80-28 30-74 46-47 16-116 22M287-120q25 0 45-10 21-9 37-27v-196q-13-17-35-27-21-11-44-11-50 0-76 35-26 34-26 100 0 44 12 74 11 30 33 46 22 16 54 16M288-578q-32 0-54-22-22-22-22-63 0-45 25-89 25-44 69-80l47 30q-19 20-31 37-12 17-18 39 26 2 45 20 19 19 19 52 0 31-22 53-22 23-58 23"],
		"Ĥ": [728, "M222 0h-144v-700h144v271h284v-271h144v700h-144v-291h-284v291M283-765h-124l143-156h128l142 156h-124l-82-67-83 67"],
		"ĥ": [602, "M214 0h-137v-659l137-63v259q25-30 59-45 35-15 80-15 56 0 96 24 39 24 60 68 21 44 21 104v327h-137v-270q0-64-20-92-19-29-66-29-48 0-70 29-23 29-23 90v272M227-765h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"Ħ": [721, "M218 0h-143v-492h-77v-137h77v-71h143v71h285v-71h144v71h76v137h-76v492h-144v-291h-285v291M218-492v63h285v-63h-285"],
		"ħ": [616, "M229 0h-138v-536h-56v-102h56v-21l138-63v84h129v102h-129v104q15-19 36-33 20-13 46-20 26-7 56-7 39 0 77 14 38 15 65 50 27 36 34 97 1 9 1 17 1 8 1 18v296h-138v-240q0-35-5-58-7-32-26-47-20-15-54-15-32 0-53 12-20 13-30 39-10 27-10 67v242"],
		"Ĩ": [300, "M222 0h-144v-700h144v700M231-772q-28 0-52-8-23-8-44-17-17-8-34-15-17-6-35-6-18 0-33 9-14 10-14 33h-64q0-39 11-71 11-31 37-50 26-18 70-18 28 0 51 8 23 7 44 17 17 8 35 14 17 6 35 6 19 0 33-9 14-8 14-32h63q0 39-11 70-11 32-37 50-25 19-69 19"],
		"ĩ": [293, "M215 0h-137v-511h137v511M226-583q-28 0-52-8-23-8-44-17-17-8-34-15-17-6-35-6-18 0-33 9-14 10-14 33h-64q0-39 11-71 11-31 37-50 26-18 70-18 28 0 51 8 23 7 44 17 17 8 35 14 17 6 35 6 19 0 33-9 14-8 14-32h63q0 39-11 70-11 32-37 50-25 19-69 19"],
		"Ī": [300, "M222 0h-144v-700h144v700M317-773h-330v-112h330v112"],
		"ī": [293, "M215 0h-137v-511h137v511M262-584h-230v-112h230v112"],
		"Ĭ": [300, "M222 0h-144v-700h144v700M152-760q-61 0-102-24-40-23-60-62-20-39-20-85h103q0 18 6 35 7 17 24 29 17 11 49 11 31 0 48-11 18-12 24-29 7-17 7-35h103q0 46-20 85-21 39-61 62-41 24-101 24"],
		"ĭ": [293, "M215 0h-137v-511h137v511M146-571q-61 0-101-24-40-23-61-62-20-39-20-85h103q0 18 7 35 6 17 23 29 17 11 49 11 32 0 49-11 17-12 24-29 7-17 7-35h103q0 46-21 85-20 39-61 62-40 24-101 24"],
		"Į": [308, "M97 246q-56 0-90-31-33-30-33-79 0-44 29-79 29-35 80-57v-700h143v700q-34 5-66 20-33 16-54 43-21 26-21 62 0 22 10 32 10 9 24 9 15 0 24-6 9-5 15-13l63 44q-10 10-26 23-15 13-40 23-24 9-58 9"],
		"į": [284, "M86 246q-56 0-90-31-33-30-33-79 0-45 29-80 29-35 82-56v-511h136v511q-51 12-81 33-29 22-42 46-13 25-13 46 0 22 10 32 10 9 24 9 15 0 24-6 9-5 15-13l63 44q-10 10-26 23-15 13-40 23-24 9-58 9M142-565q-32 0-56-24-23-23-23-56 0-33 23-56 24-22 56-22 35 0 57 22 22 23 22 56 0 33-22 56-22 24-57 24"],
		"İ": [300, "M222 0h-144v-700h144v700M152-761q-33 0-56-23-24-24-24-56 0-33 24-56 23-23 56-23 34 0 57 23 23 23 23 56 0 32-23 56-23 23-57 23"],
		"Ĳ": [850, "M222 0h-144v-700h144v700M537 12q-75 0-139-43-63-43-97-119l126-58q21 39 46 60 26 21 64 21 19 0 36-5 17-6 30-20 14-13 22-38 8-25 8-63v-447h145v455q0 75-22 125-22 50-58 79-36 29-79 41-42 12-82 12"],
		"ĳ": [614, "M215 0h-137v-511h137v511M146-565q-32 0-56-24-23-23-23-56 0-32 23-55 23-23 56-23 35 0 57 22 23 23 23 56 0 33-23 56-23 24-57 24M327 214l-71-111q82-17 112-39 31-21 31-57v-518h138v487q0 105-51 160-51 55-159 78M468-565q-32 0-56-24-24-23-24-56 0-32 23-55 24-23 57-23 34 0 57 22 23 23 23 56 0 33-23 56-23 24-57 24"],
		"Ĵ": [561, "M248 12q-75 0-139-43-63-43-97-119l126-58q21 39 46 60 26 21 64 21 19 0 36-5 17-6 30-20 14-13 22-38 8-25 8-63v-447h145v455q0 75-22 125-22 50-58 79-36 29-79 41-42 12-82 12M336-765h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"ĵ": [293, "M5 214l-70-111q80-17 111-38 32-21 32-58v-518h137v487q0 107-52 161-52 55-158 77M65-576h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"Ķ": [724, "M222 0h-144v-700h144v333l263-333h172l-207 253 247 447h-168l-176-326-131 163v163M353 295l-48-30q19-20 31-37 12-17 18-39-25-2-44-21-20-18-20-51 0-32 22-54 22-22 58-22 33 0 55 22 22 22 22 63 0 45-25 89-25 44-69 80"],
		"ķ": [569, "M214 0h-137v-658l137-64v346l134-135h163l-153 150 187 361h-150l-139-263-42 40v223M278 295l-47-30q18-20 30-37 13-17 19-39-25-2-45-21-19-18-19-51 0-32 22-54 22-22 57-22 34 0 55 22 22 22 22 63 0 45-25 89-25 44-69 80"],
		"ĸ": [547, "M214 0h-137v-511h137v178l142-178h148l-155 191 174 320h-150l-114-210-45 55v155"],
		"Ĺ": [569, "M559 0h-481v-700h144v561h337v139M168-765h-130l142-156h166l-178 156"],
		"ĺ": [301, "M219 0h-137v-660l137-62v722M171-765h-131l142-156h167l-178 156"],
		"Ļ": [569, "M559 0h-481v-700h144v561h337v139M298 295l-48-30q19-20 31-37 12-17 18-39-25-2-44-21-20-18-20-51 0-32 22-54 22-22 58-22 33 0 55 22 22 22 22 63 0 45-25 89-25 44-69 80"],
		"ļ": [301, "M219 0h-137v-660l137-62v722M134 295l-48-30q19-20 31-37 12-17 18-39-25-2-44-21-20-18-20-51 0-32 22-54 22-22 58-22 33 0 55 22 22 22 22 63 0 45-25 89-25 44-69 80"],
		"Ľ": [569, "M559 0h-481v-700h144v561h337v139M344-437l-45-35q9-17 16-53 8-35 12-80 4-46 4-95h126v8q0 87-32 147-31 61-81 108"],
		"ľ": [464, "M219 0h-137v-660l137-62v722M334-450l-45-35q9-17 16-53 8-35 12-80 4-46 4-95h126v8q0 87-32 147-31 61-81 108"],
		"Ŀ": [569, "M559 0h-481v-700h144v561h337v139M434-264q-37 0-62-25-25-25-25-60 0-35 25-60 25-26 62-26 37 0 62 26 25 25 25 60 0 35-25 60-25 25-62 25"],
		"ŀ": [429, "M219 0h-137v-660l137-62v722M365-231q-37 0-62-25-24-25-24-60 0-35 24-60 25-26 62-26 37 0 62 26 26 25 26 60 0 35-26 60-25 25-62 25"],
		"Ł": [569, "M559 0h-481v-200l-65 50v-158l65-48v-344h144v236l148-113v156l-148 112v170h337v139"],
		"ł": [301, "M218 0h-138v-201l-53 41v-138l53-41v-319l138-64v279l56-42v138l-56 42v305"],
		"Ń": [722, "M220 0h-142v-700h132l265 384q5 8 14 24 10 16 15 28-2-11-3-28 0-16 0-25v-383h143v700h-127l-270-386q-5-8-15-25-9-16-14-28 2 13 2 27 0 15 0 26v386M390-765h-131l142-156h167l-178 156"],
		"ń": [602, "M214 0h-137v-511h137v48q25-30 59-45 35-15 80-15 83 0 130 52 47 52 47 144v327h-137v-270q0-64-20-93-20-28-66-28-48 0-70 29-23 29-23 90v272M328-576h-130l142-156h166l-178 156"],
		"Ņ": [722, "M220 0h-142v-700h132l265 384q5 8 14 24 10 16 15 28-2-11-3-28 0-16 0-25v-383h143v700h-127l-270-386q-5-8-15-25-9-16-14-28 2 13 2 27 0 15 0 26v386M344 295l-48-30q19-20 31-37 12-17 18-39-25-2-44-21-20-18-20-51 0-32 22-54 22-22 58-22 33 0 55 22 22 22 22 63 0 45-25 89-25 44-69 80"],
		"ņ": [602, "M214 0h-137v-511h137v48q25-30 59-45 35-15 80-15 83 0 130 52 47 52 47 144v327h-137v-270q0-64-20-93-20-28-66-28-48 0-70 29-23 29-23 90v272M285 295l-48-30q19-20 31-37 12-17 18-39-25-2-44-21-20-18-20-51 0-32 22-54 22-22 58-22 33 0 55 22 22 22 22 63 0 45-25 89-25 44-69 80"],
		"Ň": [722, "M220 0h-142v-700h132l265 384q5 8 14 24 10 16 15 28-2-11-3-28 0-16 0-25v-383h143v700h-127l-270-386q-5-8-15-25-9-16-14-28 2 13 2 27 0 15 0 26v386M433-765h-128l-142-156h124l83 67 82-67h124l-143 156"],
		"ň": [602, "M214 0h-137v-511h137v48q25-30 59-45 35-15 80-15 83 0 130 52 47 52 47 144v327h-137v-270q0-64-20-93-20-28-66-28-48 0-70 29-23 29-23 90v272M372-576h-128l-142-156h124l83 67 82-67h124l-143 156"],
		"ŉ": [852, "M96-413l-60-45q9-8 22-24 13-15 25-33 13-17 19-32-24-10-39-30-15-19-15-50 0-39 26-62 27-23 61-23 36 0 61 25 25 26 25 73 0 38-18 77-17 39-46 71-29 33-61 53M465 0h-138v-511h138v48q24-30 59-45 35-15 79-15 84 0 131 52 47 52 47 144v327h-138v-270q0-64-20-93-20-28-65-28-48 0-71 29-22 29-22 90v272"],
		"Ŋ": [722, "M427 244l-71-114q85-17 117-41 31-24 31-64v-45l-256-365q-7-10-16-27-9-17-14-27 2 8 2 26 0 19 0 27v386h-142v-700h132l265 384q5 8 14 24 10 16 15 28-2-11-3-28 0-16 0-25v-383h143v699q0 47-10 89-10 42-42 76-33 36-78 54-45 18-87 26"],
		"ŋ": [602, "M320 241l-70-111q79-17 111-38 32-21 32-58v-304q0-59-18-90-18-31-68-31-32 0-52 13-21 13-31 39-10 26-10 67v272h-137v-511h137v48q16-19 36-32 21-14 46-21 26-7 57-7 86 0 132 54 45 53 45 142v330q0 107-52 161-52 55-158 77"],
		"Ō": [720, "M360 12q-84 0-143-32-59-31-95-84-36-53-53-117-17-64-17-129 0-65 17-129 17-64 53-117 36-52 95-84 59-32 143-32 85 0 144 32 58 32 94 84 37 53 53 117 17 64 17 129 0 65-17 129-16 64-53 117-36 53-94 84-59 32-144 32M360-127q44 0 74-20 31-21 49-55 19-33 27-72 9-39 9-76 0-39-8-78-8-40-27-73-18-33-48-53-31-20-76-20-45 0-75 21-31 21-49 54-19 34-27 73-8 40-8 76 0 39 8 78 9 39 27 72 19 33 50 53 30 20 74 20M526-773h-330v-112h330v112"],
		"ō": [569, "M286 12q-109 0-172-71-63-71-63-196 0-82 28-142 29-60 82-93 53-33 125-33 71 0 123 33 53 33 81 93 29 60 29 142 0 83-28 143-28 60-81 92-52 32-124 32M286-120q46 0 71-35 25-36 25-100 0-64-26-100-25-36-70-36-46 0-72 36-26 37-26 100 0 63 26 99 26 36 72 36M450-584h-330v-112h330v112"],
		"Ŏ": [720, "M360 12q-84 0-143-32-59-31-95-84-36-53-53-117-17-64-17-129 0-65 17-129 17-64 53-117 36-52 95-84 59-32 143-32 85 0 144 32 58 32 94 84 37 53 53 117 17 64 17 129 0 65-17 129-16 64-53 117-36 53-94 84-59 32-144 32M360-127q44 0 74-20 31-21 49-55 19-33 27-72 9-39 9-76 0-39-8-78-8-40-27-73-18-33-48-53-31-20-76-20-45 0-75 21-31 21-49 54-19 34-27 73-8 40-8 76 0 39 8 78 9 39 27 72 19 33 50 53 30 20 74 20M360-760q-61 0-101-24-40-23-61-62-20-39-20-85h103q0 18 7 35 6 17 23 29 17 11 49 11 32 0 49-11 17-12 24-29 7-17 7-35h103q0 46-21 85-20 39-61 62-40 24-101 24"],
		"ŏ": [569, "M286 12q-109 0-172-71-63-71-63-196 0-82 28-142 29-60 82-93 53-33 125-33 71 0 123 33 53 33 81 93 29 60 29 142 0 83-28 143-28 60-81 92-52 32-124 32M286-120q46 0 71-35 25-36 25-100 0-64-26-100-25-36-70-36-46 0-72 36-26 37-26 100 0 63 26 99 26 36 72 36M285-571q-61 0-102-24-40-23-60-62-20-39-20-85h103q0 18 6 35 7 17 24 29 17 11 49 11 31 0 48-11 18-12 24-29 7-17 7-35h103q0 46-20 85-21 39-61 62-41 24-101 24"],
		"Ő": [720, "M360 12q-84 0-143-32-59-31-95-84-36-53-53-117-17-64-17-129 0-65 17-129 17-64 53-117 36-52 95-84 59-32 143-32 85 0 144 32 58 32 94 84 37 53 53 117 17 64 17 129 0 65-17 129-16 64-53 117-36 53-94 84-59 32-144 32M360-127q44 0 74-20 31-21 49-55 19-33 27-72 9-39 9-76 0-39-8-78-8-40-27-73-18-33-48-53-31-20-76-20-45 0-75 21-31 21-49 54-19 34-27 73-8 40-8 76 0 39 8 78 9 39 27 72 19 33 50 53 30 20 74 20M505-765h-131l142-156h167l-178 156M282-765h-130l142-156h166l-178 156"],
		"ő": [569, "M286 12q-109 0-172-71-63-71-63-196 0-82 28-142 29-60 82-93 53-33 125-33 71 0 123 33 53 33 81 93 29 60 29 142 0 83-28 143-28 60-81 92-52 32-124 32M286-120q46 0 71-35 25-36 25-100 0-64-26-100-25-36-70-36-46 0-72 36-26 37-26 100 0 63 26 99 26 36 72 36M429-576h-130l142-156h166l-178 156M207-576h-130l142-156h166l-178 156"],
		"Ŕ": [698, "M222 0h-144v-700h333q88 0 140 31 52 31 74 81 22 51 22 110 0 40-15 80-14 41-44 74-29 33-73 49l134 275h-161l-129-253h-137v253M222-564v175h191q32 0 51-12 19-13 26-33 8-20 8-43 0-21-7-41-7-20-26-33-19-13-52-13h-191M362-765h-131l142-156h167l-178 156"],
		"ŕ": [426, "M214 0h-137v-511h137v51q13-26 42-45 30-18 61-18 57 0 96 41l-19 126q-22-19-42-27-20-7-45-7-29 0-50 13-21 13-32 39-11 25-11 61v277M279-576h-130l142-156h166l-178 156"],
		"Ŗ": [698, "M222 0h-144v-700h333q88 0 140 31 52 31 74 81 22 51 22 110 0 40-15 80-14 41-44 74-29 33-73 49l134 275h-161l-129-253h-137v253M222-564v175h191q32 0 51-12 19-13 26-33 8-20 8-43 0-21-7-41-7-20-26-33-19-13-52-13h-191M334 295l-48-30q19-20 31-37 12-17 18-39-25-2-44-21-20-18-20-51 0-32 22-54 22-22 58-22 33 0 55 22 22 22 22 63 0 45-25 89-25 44-69 80"],
		"ŗ": [426, "M214 0h-137v-511h137v51q13-26 42-45 30-18 61-18 57 0 96 41l-19 126q-22-19-42-27-20-7-45-7-29 0-50 13-21 13-32 39-11 25-11 61v277M128 295l-48-30q19-20 31-37 12-17 18-39-25-2-44-21-20-18-20-51 0-32 22-54 22-22 58-22 33 0 55 22 22 22 22 63 0 45-25 89-25 44-69 80"],
		"Ř": [698, "M222 0h-144v-700h333q88 0 140 31 52 31 74 81 22 51 22 110 0 40-15 80-14 41-44 74-29 33-73 49l134 275h-161l-129-253h-137v253M222-564v175h191q32 0 51-12 19-13 26-33 8-20 8-43 0-21-7-41-7-20-26-33-19-13-52-13h-191M406-765h-129l-142-156h125l82 67 82-67h124l-142 156"],
		"ř": [426, "M214 0h-137v-511h137v51q13-26 42-45 30-18 61-18 57 0 96 41l-19 126q-22-19-42-27-20-7-45-7-29 0-50 13-21 13-32 39-11 25-11 61v277M323-576h-128l-142-156h124l83 67 82-67h124l-143 156"],
		"Ś": [618, "M314 12q-67 0-122-24-55-24-94-68-39-45-60-106l129-49q23 49 63 80 39 32 88 32 50 0 80-20 30-20 30-58 0-26-18-43-17-17-48-30-30-13-70-26-39-13-79-29-40-15-73-39-34-23-54-60-20-36-20-89 0-53 28-98 28-44 82-70 54-27 130-27 63 0 112 22 49 23 81 61 32 38 45 85l-128 43q-14-32-42-54-27-21-75-21-43 0-67 15-23 16-23 46 0 20 16 33 16 14 43 25 28 11 64 24 43 14 86 32 42 17 77 43 35 25 55 63 21 38 21 94 0 68-34 115-34 48-92 73-58 25-131 25M327-765h-131l142-156h167l-178 156"],
		"ś": [500, "M249 12q-62 0-118-26-57-26-89-70l88-75q26 26 59 42 34 16 64 16 35 0 54-11 19-11 19-32 0-13-9-24-9-10-33-21-24-12-69-28-87-32-122-69-36-36-36-93 0-64 52-104 52-40 136-40 57 0 105 22 49 21 84 62l-89 74q-45-45-103-45-27 0-44 10-17 11-17 27 0 16 20 29 21 13 78 31 60 18 97 41 38 24 56 55 18 31 18 72 0 74-54 115-54 42-147 42M267-576h-131l142-156h167l-178 156"],
		"Ŝ": [618, "M314 12q-67 0-122-24-55-24-94-68-39-45-60-106l129-49q23 49 63 80 39 32 88 32 50 0 80-20 30-20 30-58 0-26-18-43-17-17-48-30-30-13-70-26-39-13-79-29-40-15-73-39-34-23-54-60-20-36-20-89 0-53 28-98 28-44 82-70 54-27 130-27 63 0 112 22 49 23 81 61 32 38 45 85l-128 43q-14-32-42-54-27-21-75-21-43 0-67 15-23 16-23 46 0 20 16 33 16 14 43 25 28 11 64 24 43 14 86 32 42 17 77 43 35 25 55 63 21 38 21 94 0 68-34 115-34 48-92 73-58 25-131 25M226-765h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"ŝ": [500, "M249 12q-62 0-118-26-57-26-89-70l88-75q26 26 59 42 34 16 64 16 35 0 54-11 19-11 19-32 0-13-9-24-9-10-33-21-24-12-69-28-87-32-122-69-36-36-36-93 0-64 52-104 52-40 136-40 57 0 105 22 49 21 84 62l-89 74q-45-45-103-45-27 0-44 10-17 11-17 27 0 16 20 29 21 13 78 31 60 18 97 41 38 24 56 55 18 31 18 72 0 74-54 115-54 42-147 42M165-576h-124l143-156h128l142 156h-124l-82-67-83 67"],
		"Ş": [618, "M302 246q-44 0-71-14-27-15-42-36l57-43q6 8 17 14 11 6 25 6 23 0 35-10 12-10 12-28 0-18-12-28-12-10-35-10-12 0-23 4-11 5-21 11l-29-35 53-68q-40-5-76-21-55-24-94-68-39-45-60-106l129-49q23 49 63 80 39 32 88 32 50 0 80-20 30-20 30-58 0-26-18-43-17-17-48-30-30-13-70-26-39-13-79-29-40-15-73-39-34-23-54-60-20-36-20-89 0-53 28-98 28-44 82-70 54-27 130-27 63 0 112 22 49 23 81 61 32 38 45 85l-128 43q-14-32-42-54-27-21-75-21-43 0-67 15-23 16-23 46 0 20 16 33 16 14 43 25 28 11 64 24 43 14 86 32 42 17 77 43 35 25 55 63 21 38 21 94 0 68-34 115-34 48-92 73-45 20-100 24l-18 34q58 0 86 26 27 26 27 65 0 48-36 79-35 31-102 31"],
		"ş": [500, "M236 246q-44 0-71-14-27-15-42-36l57-43q6 8 17 14 11 6 25 6 23 0 35-10 12-10 12-28 0-18-12-28-12-10-35-10-12 0-23 4-11 5-21 11l-29-35 54-69q-37-6-72-22-57-26-89-70l88-75q26 26 59 42 34 16 64 16 35 0 54-11 19-11 19-32 0-13-9-24-9-10-33-21-24-12-69-28-87-32-122-69-36-36-36-93 0-64 52-104 52-40 136-40 57 0 105 22 49 21 84 62l-89 74q-45-45-103-45-27 0-44 10-17 11-17 27 0 16 20 29 21 13 78 31 60 18 97 41 38 24 56 55 18 31 18 72 0 74-54 115-45 35-117 41l-18 34q58 0 86 26 27 26 27 65 0 48-36 79-35 31-102 31"],
		"Š": [618, "M314 12q-67 0-122-24-55-24-94-68-39-45-60-106l129-49q23 49 63 80 39 32 88 32 50 0 80-20 30-20 30-58 0-26-18-43-17-17-48-30-30-13-70-26-39-13-79-29-40-15-73-39-34-23-54-60-20-36-20-89 0-53 28-98 28-44 82-70 54-27 130-27 63 0 112 22 49 23 81 61 32 38 45 85l-128 43q-14-32-42-54-27-21-75-21-43 0-67 15-23 16-23 46 0 20 16 33 16 14 43 25 28 11 64 24 43 14 86 32 42 17 77 43 35 25 55 63 21 38 21 94 0 68-34 115-34 48-92 73-58 25-131 25M371-765h-129l-142-156h125l82 67 82-67h124l-142 156"],
		"š": [500, "M249 12q-62 0-118-26-57-26-89-70l88-75q26 26 59 42 34 16 64 16 35 0 54-11 19-11 19-32 0-13-9-24-9-10-33-21-24-12-69-28-87-32-122-69-36-36-36-93 0-64 52-104 52-40 136-40 57 0 105 22 49 21 84 62l-89 74q-45-45-103-45-27 0-44 10-17 11-17 27 0 16 20 29 21 13 78 31 60 18 97 41 38 24 56 55 18 31 18 72 0 74-54 115-54 42-147 42M311-576h-129l-142-156h125l82 67 82-67h124l-142 156"],
		"Ţ": [609, "M376 0h-144v-562h-200v-138h545v138h-201v562M292 246q-43 0-71-14-27-15-42-36l58-43q6 8 17 14 11 6 25 6 23 0 35-10 12-10 12-28 0-18-12-28-12-10-36-10-12 0-23 4-10 5-20 11l-30-35 61-77h76l-25 45q59 0 86 26 28 26 28 65 0 48-36 79-36 31-103 31"],
		"ţ": [397, "M205 246q-43 0-71-14-27-15-42-36l58-43q6 8 17 14 11 6 25 6 23 0 35-10 12-10 12-28 0-18-12-28-12-10-36-10-12 0-23 4-10 5-20 11l-30-35 57-72q-26-9-42-27-32-34-32-103v-265h-72v-121h72v-146l137-65v211h112v121h-112v245q0 19 8 29 9 10 28 10 37 0 82-22l-15 117q-24 11-52 17-19 4-40 6l-19 33q59 0 86 26 28 26 28 65 0 48-36 79-36 31-103 31"],
		"Ť": [609, "M376 0h-144v-562h-200v-138h545v138h-201v562M368-765h-128l-142-156h124l83 67 82-67h124l-143 156"],
		"ť": [464, "M228 12q-64 0-96-34-31-34-31-103v-265h-72v-121h72v-146l137-65v211h112v121h-112v245q0 19 8 29 9 10 28 10 37 0 82-22l-15 117q-24 11-52 17-28 6-61 6M344-556l-45-35q9-17 16-53 8-35 12-80 4-46 4-95h126v8q0 87-32 147-31 61-81 108"],
		"Ŧ": [609, "M232-252h-110v-134h110v-176h-200v-138h545v138h-201v176h112v134h-112v252h-144v-252"],
		"ŧ": [397, "M228 12q-64 0-96-34-31-34-31-103v-63h-71v-122h71v-80h-72v-121h72v-146l137-65v211h112v121h-112v80h112v122h-112v43q0 19 8 29 9 10 28 10 37 0 82-22l-15 117q-24 11-52 17-28 6-61 6"],
		"Ũ": [720, "M360 12q-89 0-153-33-65-33-99-96-35-62-35-151v-432h144v432q0 76 34 108 35 33 109 33 47 0 79-13 32-14 48-45 16-31 16-83v-432h144v432q0 76-24 130-24 53-64 86-41 34-92 49-51 15-107 15M439-772q-28 0-52-8-23-8-44-17-17-8-34-15-17-6-35-6-18 0-33 9-14 10-14 33h-64q0-39 11-71 11-31 37-50 26-18 70-18 28 0 51 8 23 7 44 17 17 8 35 14 17 6 35 6 19 0 33-9 14-8 14-32h63q0 39-11 70-11 32-37 50-25 19-69 19"],
		"ũ": [602, "M249 12q-82 0-130-52-47-52-47-144v-327h137v271q0 64 20 92 20 28 65 28 49 0 71-29 23-28 23-89v-273h137v511h-137v-47q-23 29-59 44-35 15-80 15M373-583q-29 0-52-8-24-8-44-17-18-8-35-15-17-6-34-6-19 0-33 9-14 10-14 33h-65q0-39 11-71 12-31 38-50 26-18 70-18 28 0 51 8 23 7 43 17 18 8 35 14 18 6 36 6 19 0 32-9 14-8 15-32h63q0 39-11 70-11 32-37 50-26 19-69 19"],
		"Ū": [720, "M360 12q-89 0-153-33-65-33-99-96-35-62-35-151v-432h144v432q0 76 34 108 35 33 109 33 47 0 79-13 32-14 48-45 16-31 16-83v-432h144v432q0 76-24 130-24 53-64 86-41 34-92 49-51 15-107 15M525-773h-330v-112h330v112"],
		"ū": [602, "M249 12q-82 0-130-52-47-52-47-144v-327h137v271q0 64 20 92 20 28 65 28 49 0 71-29 23-28 23-89v-273h137v511h-137v-47q-23 29-59 44-35 15-80 15M458-584h-330v-112h330v112"],
		"Ŭ": [720, "M360 12q-89 0-153-33-65-33-99-96-35-62-35-151v-432h144v432q0 76 34 108 35 33 109 33 47 0 79-13 32-14 48-45 16-31 16-83v-432h144v432q0 76-24 130-24 53-64 86-41 34-92 49-51 15-107 15M359-760q-61 0-101-24-40-23-61-62-20-39-20-85h103q0 18 7 35 6 17 23 29 17 11 49 11 32 0 49-11 17-12 24-29 7-17 7-35h103q0 46-21 85-20 39-61 62-40 24-101 24"],
		"ŭ": [602, "M249 12q-82 0-130-52-47-52-47-144v-327h137v271q0 64 20 92 20 28 65 28 49 0 71-29 23-28 23-89v-273h137v511h-137v-47q-23 29-59 44-35 15-80 15M293-571q-61 0-102-24-40-23-60-62-20-39-20-85h103q0 18 6 35 7 17 24 29 17 11 49 11 31 0 48-11 18-12 24-29 7-17 7-35h103q0 46-20 85-21 39-61 62-41 24-101 24"],
		"Ů": [720, "M360 12q-89 0-153-33-65-33-99-96-35-62-35-151v-432h144v432q0 76 34 108 35 33 109 33 47 0 79-13 32-14 48-45 16-31 16-83v-432h144v432q0 76-24 130-24 53-64 86-41 34-92 49-51 15-107 15M359-740q-37 0-67-18-29-17-47-47-18-30-18-66 0-37 18-66 18-29 47-46 30-17 67-17 37 0 67 17 30 17 47 46 18 29 18 66 0 36-18 66-17 30-47 47-30 18-67 18M359-832q14 0 26-11 11-11 11-28 0-17-11-28-12-10-26-10-17 0-28 10-10 11-10 28 0 17 10 28 11 11 28 11"],
		"ů": [602, "M249 12q-82 0-130-52-47-52-47-144v-327h137v271q0 64 20 92 20 28 65 28 49 0 71-29 23-28 23-89v-273h137v511h-137v-47q-23 29-59 44-35 15-80 15M293-551q-37 0-67-18-29-17-47-47-18-30-18-66 0-37 18-66 18-29 47-46 30-17 67-17 37 0 67 17 30 17 47 46 18 29 18 66 0 36-18 66-17 30-47 47-30 18-67 18M293-643q14 0 26-11 11-11 11-28 0-17-11-28-12-10-26-10-17 0-28 10-10 11-10 28 0 17 10 28 11 11 28 11"],
		"Ű": [720, "M360 12q-89 0-153-33-65-33-99-96-35-62-35-151v-432h144v432q0 76 34 108 35 33 109 33 47 0 79-13 32-14 48-45 16-31 16-83v-432h144v432q0 76-24 130-24 53-64 86-41 34-92 49-51 15-107 15M504-765h-131l142-156h167l-178 156M281-765h-130l142-156h166l-178 156"],
		"ű": [602, "M249 12q-82 0-130-52-47-52-47-144v-327h137v271q0 64 20 92 20 28 65 28 49 0 71-29 23-28 23-89v-273h137v511h-137v-47q-23 29-59 44-35 15-80 15M438-576h-131l142-156h167l-178 156M215-576h-130l142-156h166l-178 156"],
		"Ų": [720, "M378 246q-57 0-91-31-34-30-34-79 0-39 23-69 22-31 63-55h-6q-45-2-91-18-46-15-82-46-39-34-63-87-24-53-24-129v-432h144v432q0 40 9 68 10 27 29 44 18 16 44 22 27 7 61 7 45 0 77-12 32-13 49-44 17-31 17-85v-432h144v432q0 77-24 129-23 53-63 86-39 33-89 51-39 15-63 38-23 23-33 47-11 24-11 42 0 22 11 32 11 9 23 9 13 0 23-6 11-5 17-13l63 44q-10 11-25 24-16 13-40 22-24 9-58 9"],
		"ų": [602, "M405 246q-57 0-91-31-34-30-34-79 0-45 28-78 29-34 80-58v-47q-23 28-58 44-36 15-81 15-31 0-63-10-32-10-58-33-25-23-41-61-15-37-15-92v-327h137v271q0 31 5 54 5 23 15 38 10 14 26 21 16 7 39 7 32 0 52-12 21-13 31-39 11-26 11-67v-273h137v511q-49 14-78 35-29 22-42 45-13 24-13 45 0 22 10 32 10 9 23 9 15 0 25-6 9-5 15-13l63 44q-10 10-26 23-16 13-40 23-23 9-57 9"],
		"Ŵ": [851, "M315 0h-134l-148-700h148l73 374q3 13 4 24 1 10 3 25 2-13 4-25 2-12 5-25l92-373h125l92 373q3 11 5 24 2 13 4 26 2-12 4-24 2-12 4-22l74-377h148l-151 700h-134l-103-400q-2-9-4-19-2-9-3-23-2 15-4 24-2 8-4 17l-100 401M343-765h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"ŵ": [759, "M302 0h-122l-144-511h135l57 226q3 14 7 35 4 21 7 39 4-17 8-39 5-21 9-35l59-226h122l58 226q4 14 9 35 5 22 8 39 3-18 7-39 4-20 8-35l58-226h136l-146 511h-122l-58-240q-4-13-9-38-5-24-9-43-4 19-10 43-6 25-9 38l-59 240M299-576h-124l143-156h128l142 156h-124l-82-67-83 67"],
		"Ŷ": [698, "M420 0h-142v-272l-263-428h162l172 276 172-276h162l-263 427v273M268-765h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"ŷ": [581, "M284 194h-142l77-201-192-504h142l106 283q4 10 9 23 4 13 7 25 3-12 8-25 4-13 8-23l106-283h142l-271 705M210-576h-125l143-156h129l142 156h-125l-81-67-83 67"],
		"Ÿ": [698, "M420 0h-142v-272l-263-428h162l172 276 172-276h162l-263 427v273M452-768q-33 0-55-21-21-21-21-54 0-32 21-54 22-21 55-21 32 0 53 21 22 22 22 54 0 33-22 54-21 21-53 21M246-768q-33 0-54-21-21-21-21-54 0-32 21-54 21-21 54-21 32 0 54 21 22 22 22 54 0 33-22 54-22 21-54 21"],
		"Ź": [636, "M585 0h-542v-107l351-457h-329v-136h520v107l-355 457h355v136M356-765h-130l142-156h166l-178 156"],
		"ź": [556, "M494 0h-437v-105l260-283h-242v-123h420v102l-259 286h258v123M311-576h-131l142-156h167l-178 156"],
		"Ż": [636, "M585 0h-542v-107l351-457h-329v-136h520v107l-355 457h355v136M337-761q-33 0-57-23-23-24-23-56 0-33 23-56 24-23 57-23 34 0 56 23 23 23 23 56 0 32-23 56-22 23-56 23"],
		"ż": [556, "M494 0h-437v-105l260-283h-242v-123h420v102l-259 286h258v123M291-572q-33 0-56-23-24-24-24-56 0-33 24-56 23-23 56-23 34 0 57 23 23 23 23 56 0 32-23 56-23 23-57 23"],
		"Ž": [636, "M585 0h-542v-107l351-457h-329v-136h520v107l-355 457h355v136M400-765h-129l-142-156h125l82 67 82-67h124l-142 156"],
		"ž": [556, "M494 0h-437v-105l260-283h-242v-123h420v102l-259 286h258v123M355-576h-129l-142-156h125l82 67 82-67h124l-142 156"],
		"ſ": [334, "M219 0h-137v-588q0-51 19-78 20-26 49-36 30-10 60-10 32 0 60 5 29 6 58 21v111q-23-10-42-14-18-3-31-3-15 0-25 7-11 7-11 25v560"]
	},
	"texto": {
		"0": [653, "M326 12q-73 0-122-32-49-31-77-84-29-53-41-117-12-64-12-129 0-49 7-101 7-51 24-98 17-46 46-83 29-37 72-58 44-22 103-22 74 0 122 32 49 31 78 84 29 53 41 117 12 64 12 129 0 49-7 100-8 52-25 98-17 47-46 84-29 37-72 59-43 21-103 21M326-97q41 0 67-22 27-22 41-59 15-37 21-82 6-45 6-90 0-47-6-92-6-45-21-82-15-36-42-58-26-22-66-22-40 0-67 23-27 22-42 59-15 37-21 82-6 45-6 90 0 47 6 92 7 46 22 82 15 36 42 58 26 21 66 21"],
		"1": [391, "M263 0h-116v-534h-110v-88q34 0 61-7 27-7 46-24 19-17 29-47h90v700"],
		"2": [612, "M544 0h-477q0-74 19-131 19-56 51-99 33-43 75-76 43-33 89-59 31-19 59-39 27-20 44-45 18-25 18-58 0-42-30-70-30-27-81-27-51 0-83 24-31 25-48 65l-102-46q25-68 88-109 63-42 146-42 71 0 121 27 51 26 78 72 27 47 27 105 0 61-24 103-24 42-63 72-40 31-87 59-45 26-78 50-33 25-54 52-22 27-31 61h343v111"],
		"3": [601, "M294 12q-88 0-151-42-63-43-94-122l105-43q45 98 140 98 58 0 91-28 33-28 33-76 0-47-33-75-33-27-90-27h-61v-110h58q46 0 73-26 28-26 28-69 0-43-28-69-27-26-72-26-37 0-68 20-30 19-49 58l-105-41q30-69 89-108 59-38 134-38 63 0 112 25 48 25 76 68 27 43 27 100 0 48-23 88-22 41-63 65 52 21 82 67 29 46 29 106 0 60-31 106-30 46-84 73-54 26-125 26"],
		"4": [636, "M491 0h-114v-155h-357v-71l361-474h110v440h91v105h-91v155M377-539l-207 279h207v-279"],
		"5": [614, "M285 12q-54 0-97-11-43-11-75-28-31-17-50-35l63-89q19 14 42 27 22 13 51 21 28 8 65 8 44 0 77-17 34-17 52-48 19-30 19-70 0-36-14-64-13-27-40-43-26-15-62-15-44 0-74 15-31 16-52 39l-105-47 30-355h389v110h-285l-17 162q25-16 55-25 31-9 65-9 72 0 122 31 51 31 78 83 27 52 27 116 0 71-33 126-33 55-93 87-60 31-138 31"],
		"6": [609, "M311 12q-61 0-107-20-46-21-78-58-31-36-47-85-15-49-15-107 0-109 43-203 44-95 132-161 87-66 219-90v106q-56 12-108 39-52 28-92 71-39 43-56 99 21-19 54-32 33-12 75-12 64 0 114 30 51 29 80 80 29 51 29 114 0 67-32 119-31 52-86 81-55 29-125 29M311-97q37 0 66-14 29-14 46-41 16-26 16-62 0-54-36-86-35-33-92-33-38 0-67 15-29 15-46 42-17 27-17 62 0 36 17 62 17 27 46 41 30 14 67 14"],
		"7": [532, "M284 0h-116q1-113 20-214 20-100 62-193 42-93 109-184h-329v-109h462v97q-60 68-101 149-40 81-63 163-24 82-34 157-10 76-10 134"],
		"8": [623, "M311 12q-74 0-129-28-55-27-85-77-30-49-30-114 0-62 32-108 32-46 86-69-25-12-46-33-20-21-32-49-11-28-11-62 0-53 26-94 27-42 75-66 48-24 114-24 66 0 115 24 49 24 75 66 27 41 27 94 0 34-12 61-12 28-33 49-20 21-45 33 53 23 86 70 33 46 33 108 0 65-30 114-31 50-86 77-55 28-130 28M311-93q38 0 67-15 29-14 46-41 17-26 17-62 0-34-17-61-16-27-46-43-29-15-67-15-38 0-67 15-29 16-45 43-16 27-16 61 0 36 16 62 16 27 45 41 29 15 67 15M311-431q46 0 74-25 28-25 28-63 0-40-28-65-29-25-74-25-45 0-73 25-28 25-28 65 0 38 27 63 28 25 74 25"],
		"9": [609, "M166 12v-106q55-7 106-32 50-25 88-70 37-46 53-113-21 20-55 33-34 14-79 14-65 0-116-28-51-28-81-78-29-50-29-117 0-67 32-119 32-51 87-79 56-29 128-29 84 0 139 35 54 36 81 97 26 61 26 139 0 124-43 223-43 98-128 159-84 61-209 71M297-369q38 0 66-14 29-15 44-41 16-27 16-64 0-34-16-60-16-27-44-42-29-15-65-15-40 0-69 15-29 15-46 41-16 27-16 61 0 37 16 64 16 27 45 41 29 14 69 14"],
		" ": [245, ""],
		"!": [291, "M173-193h-55l-28-296v-223h112v223l-29 296M145 13q-34 0-57-24-22-23-22-55 0-32 22-55 23-24 57-24 35 0 57 24 23 23 23 55 0 32-23 55-22 24-57 24"],
		"\"": [430, "M358-416h-92l-22-284h136l-22 284M163-416h-92l-21-284h135l-22 284"],
		"#": [696, "M230 0h-100l28-184h-111l14-98h111l23-152h-108l14-96h110l25-170h100l-26 170h128l26-170h100l-26 170h111l-14 96h-112l-23 152h109l-14 98h-109l-28 184h-101l28-184h-127l-28 184M296-434l-23 152h127l23-152h-127"],
		"$": [599, "M355 94h-113v-89q-70-15-118-60-47-45-69-108l106-39q21 46 58 75 38 30 87 30 50 0 80-25 30-25 30-73 0-33-19-56-19-23-50-39-31-17-69-31-35-14-71-31-35-16-64-39-28-23-46-57-17-34-17-83 0-63 42-113 42-49 120-62v-80h113v81q61 13 99 50 38 38 52 89l-104 35q-12-30-40-51-28-21-72-21-43 0-67 19-24 19-24 53 0 27 18 45 18 19 47 33 30 14 65 27 34 13 70 31 37 17 67 43 31 25 50 63 19 38 19 93 0 58-24 100-23 43-64 69-40 26-92 35v86"],
		"%": [858, "M247 12h-113l477-724h113l-477 724M216-349q-61 0-97-28-37-27-53-69-17-42-17-84 0-30 9-61 9-32 29-59 19-28 51-45 32-17 78-17 45 0 77 16 32 16 51 43 20 27 29 59 9 32 9 64 0 29-9 61-8 31-28 58-19 28-51 45-31 17-78 17M216-442q23 0 38-12 15-13 23-33 7-20 7-43 0-26-7-46-8-20-23-32-15-11-38-11-24 0-39 12-15 13-22 33-7 20-7 44 0 26 7 45 8 20 23 32 15 11 38 11M642 12q-61 0-97-27-36-28-53-70-16-42-16-84 0-30 9-61 9-32 28-59 20-28 51-45 32-17 78-17 46 0 77 16 32 16 52 43 20 26 29 58 9 32 9 65 0 30-9 61-9 32-28 59-19 28-51 44-32 17-79 17M642-81q24 0 39-12 15-13 22-33 7-20 7-43 0-26-7-46-8-20-23-32-15-11-38-11-23 0-38 12-15 13-23 33-7 20-7 44 0 25 7 45 8 20 23 32 15 11 38 11"],
		"&": [700, "M264 12q-62 0-109-24-47-25-73-69-25-45-25-105 0-51 20-89 21-38 56-67 35-28 78-52-39-47-56-83-16-36-16-76 0-50 23-86 23-35 62-54 39-19 87-19 50 0 88 20 39 19 61 55 22 35 22 83 0 62-34 103-34 42-85 75l99 119q8-22 12-44 4-22 5-39h109q-1 43-13 90-12 47-36 85l136 165h-142l-61-74q-40 42-93 64-53 22-115 22M278-94q36 0 68-16 33-16 61-43l-136-166q-50 29-75 59-25 31-25 70 0 42 29 69 29 27 78 27M303-448q35-20 54-46 20-25 20-56 0-36-20-55-20-18-47-18-28 0-47 17-19 18-19 47 0 26 16 52 16 27 43 59"],
		"'": [235, "M163-416h-92l-21-284h135l-22 284"],
		"(": [363, "M307 130h-110q-30-40-58-98-28-59-46-137-18-78-18-178 0-99 19-182 20-82 50-144 31-62 64-103h110q-15 19-37 58-22 39-44 94-21 56-36 126-14 70-14 151 0 80 14 148 13 68 33 121 20 53 40 90 20 36 33 54"],
		")": [363, "M166 130h-110q13-18 33-55 20-36 40-89 20-53 33-121 14-67 14-148 0-81-14-151-15-70-36-126-22-55-44-94-22-39-37-58h110q34 41 64 103 31 62 50 144 19 83 19 182 0 100-18 178-17 78-45 137-28 58-59 98"],
		"*": [546, "M254-382l-71 96-84-62 69-95 50-32-60-2-105-35 32-101 104 34 49 36-18-58v-115h106v115l-19 57 49-35 105-34 33 101-106 35-60 2 50 32 70 95-85 62-71-96-19-61-19 61"],
		"+": [639, "M376-108h-113v-180h-178v-109h178v-181h113v181h179v109h-179v180"],
		",": [241, "M91 141l-44-30q9-8 22-24 13-16 24-36 11-19 15-39-27-6-45-25-17-19-17-49 0-35 23-57 23-21 54-21 32 0 56 24 25 23 25 69 0 38-16 74-15 37-41 66-26 30-56 48"],
		"-": [410, "M330-243h-250v-107h250v107"],
		".": [237, "M118 13q-33 0-55-23-23-22-23-54 0-31 23-54 22-23 55-23 34 0 56 23 23 23 23 54 0 32-23 54-22 23-56 23"],
		"/": [512, "M104 130h-115l394-842h114l-393 842"],
		":": [237, "M118-332q-33 0-55-22-23-22-23-54 0-31 23-54 22-23 55-23 34 0 56 23 23 23 23 54 0 32-23 54-22 22-56 22M118 13q-33 0-55-23-23-22-23-54 0-31 23-54 22-23 55-23 34 0 56 23 23 23 23 54 0 32-23 54-22 23-56 23"],
		";": [237, "M89 141l-45-30q15-12 34-39 20-27 25-61-24-5-42-24-17-19-17-49 0-35 23-57 23-21 53-21 33 0 57 24 25 23 25 69 0 41-16 77-15 36-41 64-26 29-56 47M121-332q-33 0-55-22-22-22-22-54 0-31 22-54 22-23 55-23 34 0 56 23 22 23 22 54 0 32-22 54-22 22-56 22"],
		"<": [639, "M555-220v115l-470-190v-95l470-191v115l-311 123 311 123"],
		"=": [639, "M555-390h-470v-108h470v108M555-187h-470v-108h470v108"],
		">": [639, "M555-295l-470 190v-115l311-123-311-124v-114l470 191v95"],
		"?": [512, "M303-183h-112v-32q0-53 15-88 15-35 38-59 23-24 47-44 27-23 48-47 21-24 21-62 0-38-27-64-26-26-76-26-57 0-88 33-31 33-31 90h-111q0-71 29-123 29-51 81-79 52-28 120-28 70 0 117 26 48 27 73 71 25 45 25 101 0 44-14 74-13 30-34 51-21 22-43 41-20 17-38 36-17 18-29 41-11 24-11 57v31M247 13q-33 0-56-23-22-22-22-54 0-31 22-54 23-23 56-23 33 0 56 23 23 23 23 54 0 32-23 54-23 23-56 23"],
		"@": [826, "M419 12q-106 0-187-41-82-40-128-118-47-78-47-190 0-83 29-151 29-69 81-119 51-50 119-77 68-28 144-28 103 0 179 40 76 40 118 107 42 68 42 153 0 73-26 131-27 57-72 90-44 33-100 33-19 0-37-7-17-7-31-20-13-13-18-33-12 22-28 35-16 14-36 21-20 6-43 6-42 0-75-21-33-22-51-60-19-39-19-90 0-50 23-98 23-47 65-78 42-31 98-31 35 0 58 16 24 16 33 41l8-44h88l-35 194q-4 19-7 37-2 19-2 25 0 13 6 20 6 7 19 7 25 0 47-21 22-22 35-61 13-39 13-92 0-62-29-110-29-48-84-76-55-27-134-27-64 0-117 22-53 21-90 60-38 39-58 91-20 53-20 116 0 80 33 139 33 58 94 90 62 32 146 32 33 0 68-5 36-5 70-14l-25 96q-28 5-58 8-29 2-59 2M392-243q29 0 51-18 21-18 33-46 11-28 11-58 0-38-18-60-17-22-47-22-29 0-51 17-21 17-33 44-12 28-12 61 0 37 18 60 18 22 48 22"],
		"A": [704, "M161 0h-124l261-700h109l260 700h-122l-57-156h-271l-56 156M331-472l-77 212h196l-77-212q-3-8-7-20-4-11-8-23-4-11-6-20-2 9-6 20-4 12-8 23-4 12-7 20"],
		"B": [679, "M387 0h-299v-700h284q85 0 133 27 49 28 70 70 21 43 21 90 0 48-23 86-23 39-70 60 39 13 65 38 26 25 39 57 13 33 13 68 0 36-12 72-12 37-39 66-27 30-72 48-45 18-110 18M204-309v202h192q42 0 66-15 24-14 33-36 9-22 9-44 0-27-11-52-11-24-41-40-30-15-86-15h-162M204-593v180h152q63 0 93-25 31-25 31-67 0-21-8-41-8-21-30-34-23-13-66-13h-172"],
		"C": [642, "M353 11q-81 0-137-31-56-31-91-83-34-52-49-117-16-64-16-130 0-63 16-127 16-64 51-117 34-53 90-86 56-32 136-32 65 0 113 21 47 21 78 54 32 33 48 70l-103 49q-17-25-36-44-18-19-43-30-24-10-57-10-49 0-82 23-34 23-54 60-19 38-28 82-9 44-9 87 0 46 10 90 10 45 31 81 21 37 53 58 33 22 79 22 49 0 81-25 32-24 56-64l106 40q-21 45-54 81-33 36-80 57-47 21-109 21"],
		"D": [701, "M305 0h-217v-700h221q91 0 154 30 64 30 103 80 39 50 57 113 18 62 18 127 0 60-17 122-17 61-55 113-39 52-103 84-65 31-161 31M204-592v483h114q57 0 96-21 39-21 63-57 24-35 34-78 10-42 10-85 0-45-11-88-11-43-34-78-23-34-60-55-36-21-87-21h-125"],
		"E": [616, "M563 0h-475v-700h454v109h-338v175h207v109h-207v197h359v110"],
		"F": [571, "M204 0h-116v-700h451v109h-335v175h217v109h-217v307"],
		"G": [684, "M362 12q-80 0-137-30-57-30-94-82-36-52-54-117-17-64-17-133 0-66 18-130 18-64 55-117 37-52 94-84 57-31 135-31 67 0 112 20 46 20 76 52 31 32 53 67l-102 58q-24-35-56-61-32-26-83-26-51 0-87 23-35 23-56 60-21 38-30 82-9 45-9 87 0 48 10 93 11 46 32 81 22 36 57 57 35 21 83 21 40 0 70-17 30-17 48-47 17-30 17-67v-18h-121v-109h241v95q0 89-34 150-33 61-91 92-58 31-130 31"],
		"H": [714, "M204 0h-116v-700h116v284h307v-284h115v700h-115v-307h-307v307"],
		"I": [292, "M204 0h-116v-700h116v700"],
		"J": [554, "M239 12q-75 0-132-38-56-37-87-106l99-47q21 39 48 60 27 21 73 21 21 0 42-6 20-6 36-22 17-15 26-43 10-28 10-71v-460h116v463q0 74-21 122-21 48-56 76-35 28-75 40-40 11-79 11"],
		"K": [692, "M204 0h-116v-700h116v338l268-338h135l-200 247 248 453h-134l-192-356-125 155v201"],
		"L": [564, "M544 0h-456v-700h116v589h340v111"],
		"M": [808, "M585-395l-181 407-183-407q-4-11-10-25-5-13-9-25 1 10 1 24 1 15 1 26v395h-116v-700h114l186 422q5 11 9 22 5 11 9 23 4-11 8-23 4-11 9-22l188-422h109v700h-116v-395q0-12 1-27 0-15 1-24-5 11-11 26-5 14-10 25"],
		"N": [715, "M203 0h-115v-700h110l287 441q7 10 15 24 8 15 14 28 0-12-1-27-1-15-1-25v-441h115v700h-105l-293-443q-6-10-14-24-8-15-15-27 2 12 2 26 1 14 1 25v443"],
		"O": [725, "M363 12q-83 0-141-32-58-31-94-84-35-53-52-117-16-64-16-129 0-65 16-129 17-64 52-117 36-52 94-84 58-32 141-32 84 0 141 32 58 32 94 84 35 53 51 117 16 64 16 129 0 65-16 129-16 64-51 117-36 53-94 84-57 32-141 32M363-98q51 0 85-23 35-23 57-61 21-38 31-82 9-44 9-86 0-45-9-90-9-44-31-81-21-37-56-59-35-22-86-22-51 0-86 23-35 23-57 61-21 37-31 82-9 44-9 86 0 45 9 90 10 44 31 81 22 37 57 59 35 22 86 22"],
		"P": [636, "M204 0h-116v-700h287q87 0 138 32 51 32 73 81 22 50 22 104 0 37-13 75-12 38-40 70-28 32-73 51-44 19-107 19h-171v268M204-592v216h177q40 0 64-16 24-16 35-41 10-25 10-50 0-23-9-49-9-25-33-42-24-18-67-18h-177"],
		"Q": [725, "M616 16l-84 57-55-81q-25 9-53 15-28 5-61 5-83 0-141-32-58-31-94-84-35-53-52-117-16-64-16-129 0-65 16-129 17-64 52-117 36-52 94-84 58-32 141-32 84 0 142 32 58 32 93 84 35 53 51 117 16 64 16 129 0 53-10 106-10 52-33 99-22 47-59 83l53 78M363-98q13 0 25-3 12-2 22-7l-53-78 87-57 51 77q27-37 39-87 12-51 12-97 0-45-10-90-9-44-30-81-21-37-56-59-35-22-87-22-51 0-86 23-35 23-57 61-21 37-31 82-9 44-9 86 0 45 9 90 10 44 31 81 22 37 57 59 35 22 86 22"],
		"R": [682, "M204 0h-116v-700h305q86 0 136 30 50 30 71 78 21 49 21 103 0 40-15 81-16 40-49 72-32 32-83 46l142 290h-130l-136-277h-146v277M204-592v207h191q40 0 64-15 24-15 34-38 10-24 10-50 0-24-10-48-9-23-33-40-23-16-65-16h-191"],
		"S": [609, "M308 12q-64 0-116-22-52-22-89-62-37-40-55-93l106-39q22 48 63 77 41 30 94 30 56 0 90-25 34-25 34-73 0-33-20-55-20-22-53-38-34-16-74-30-37-13-76-29-38-16-70-40-31-23-51-57-19-34-19-84 0-50 27-92 27-41 78-67 51-25 123-25 60 0 105 19 46 20 75 53 30 33 42 75l-104 34q-14-30-44-52-30-21-81-21-49 0-76 20-28 21-28 57 0 26 19 44 18 18 49 31 32 14 69 27 40 15 80 32 40 18 73 43 33 26 53 63 20 38 20 92 0 66-32 112-32 46-88 71-55 24-124 24"],
		"T": [596, "M356 0h-116v-589h-197v-111h510v111h-197v589"],
		"U": [704, "M352 12q-87 0-147-32-60-33-91-95-31-62-31-151v-434h116v434q0 84 36 126 36 42 117 42 52 0 86-18 34-17 51-54 17-37 17-96v-434h115v434q0 73-20 125-19 53-55 87-36 34-86 50-49 16-108 16"],
		"V": [672, "M390 0h-106l-246-700h124l161 478q4 11 8 25 4 14 7 27 3-12 7-26 4-13 8-26l158-478h123l-244 700"],
		"W": [845, "M290 0h-103l-146-700h120l79 415q4 18 6 32 3 15 5 30 2-15 6-30 3-15 8-32l107-415h97l109 414q5 17 8 31 3 15 4 29 3-14 5-28 3-14 6-30l85-416h118l-151 700h-102l-119-439q-4-15-7-28-3-13-6-27-2 15-5 27-3 12-7 28l-117 439"],
		"X": [653, "M174 0h-133l219-361-205-339h134l138 231 137-231h132l-204 336 220 364h-133l-154-256-151 256"],
		"Y": [670, "M393 0h-115v-274l-250-426h130l177 308 178-308h129l-249 425v275"],
		"Z": [643, "M583 0h-530v-87l379-503h-357v-110h508v87l-379 504h379v109"],
		"[": [387, "M343 130h-238v-842h238v106h-126v630h126v106"],
		"\\": [512, "M497 130h-114l-394-842h115l393 842"],
		"]": [387, "M283 130h-238v-106h125v-630h-125v-106h238v842"],
		"^": [639, "M187-347h-116l203-365h91l204 365h-116l-133-221-133 221"],
		"_": [494, "M509 178h-524v-93h524v93"],
		"`": [433, "M342-576h-109l-178-156h145l142 156"],
		"a": [547, "M230 12q-84 0-132-45-48-46-48-124 0-51 25-89 24-37 69-58 44-21 104-21 35 0 66 7 32 7 57 20v-33q0-49-25-73-25-23-75-23-37 0-77 13-39 14-77 39l-34-89q42-28 95-44 52-15 105-15 99 0 148 48 49 48 49 143v332h-109v-43q-27 27-63 41-37 14-78 14M253-83q33 0 63-14 31-14 55-40v-70q-22-12-51-19-28-7-55-7-50 0-78 20-29 21-29 56 0 34 25 54 25 20 70 20"],
		"b": [572, "M307 12q-36 0-63-13-27-13-52-41v42h-112v-670l112-52v252q21-25 51-39 31-14 66-14 64 0 111 33 48 34 75 94 26 60 26 140 0 127-56 198-57 70-158 70M293-94q55 0 85-42 30-42 30-120 0-78-30-120-29-41-85-41-30 0-58 15-28 15-43 38v217q17 25 42 39 26 14 59 14"],
		"c": [528, "M276 12q-70 0-120-32-50-32-77-92-27-60-27-143 0-82 28-143 27-60 78-92 50-33 120-33 75 0 125 35 51 35 74 102l-107 37q-12-33-36-50-23-18-55-18-53 0-83 43-30 43-30 119 0 75 30 118 29 42 81 42 35 0 60-19 25-19 36-55l106 32q-21 73-74 111-52 38-129 38"],
		"d": [572, "M263 12q-99 0-155-71-56-72-56-197 0-80 26-141 27-60 74-93 47-33 111-33 71 0 118 49v-196l112-52v722h-112v-41q-41 53-118 53M280-94q34 0 59-14 25-13 42-39v-218q-17-24-44-38-26-14-57-14-55 0-85 42-30 41-30 119 0 50 14 86 14 36 40 56 26 20 61 20"],
		"e": [551, "M286 12q-73 0-125-33-53-34-81-94-28-60-28-141 0-83 29-143 29-60 82-92 52-32 123-32 60 0 110 26 50 26 79 80 30 54 30 137 0 13-1 30 0 18-3 36h-337q3 39 18 68 16 29 43 45 26 17 62 17 35 0 62-12 27-12 52-38l65 69q-32 34-77 56-45 21-103 21M164-304h231q-2-37-15-64-13-28-37-43-24-15-59-15-48 0-82 30-33 30-38 92"],
		"f": [352, "M220 0h-112v-412h-74v-99h74v-81q0-58 31-89 31-31 89-31 31 0 56 6 26 6 50 19v92q-21-9-39-13-17-5-34-5-21 0-31 10-10 10-10 33v59h114v99h-114v412"],
		"g": [573, "M253 213l-60-92q71-5 112-17 42-13 59-35 17-22 17-58v-48q-41 49-117 49-65 0-113-33-47-32-73-92-26-60-26-143 0-81 27-141 26-60 74-93 48-33 113-33 36 0 65 12 30 12 50 33v-33h113v476q0 63-14 108-13 46-42 75-28 29-74 45-46 15-111 20M284-94q28 0 54-15 26-15 43-40v-215q-15-23-42-38-27-15-54-15-58 0-89 41-31 42-31 120 0 51 14 87 15 36 41 55 27 20 64 20"],
		"h": [582, "M192 0h-112v-670l112-52v262q24-31 58-47 34-16 77-16 62 0 102 26 40 25 59 73 20 48 20 114v310h-113v-290q0-61-23-94-23-33-74-33-53 0-80 31-26 31-26 94v292"],
		"i": [273, "M193 0h-112v-511h112v511M137-585q-28 0-47-19-20-20-20-47 0-28 19-48 20-20 48-20 29 0 48 20 19 19 19 48 0 28-19 47-20 19-48 19"],
		"j": [273, "M0 214l-56-88q77-15 107-38 30-23 30-67v-532h112v501q0 99-47 152-46 54-146 72M137-585q-27 0-47-19-20-20-20-47 0-28 20-48 19-20 47-20 29 0 48 20 19 19 19 48 0 28-19 47-19 19-48 19"],
		"k": [550, "M192 0h-112v-669l112-53v367l150-156h133l-143 144 189 367h-122l-148-286-59 59v227"],
		"l": [281, "M197 0h-112v-670l112-52v722"],
		"m": [866, "M192 0h-112v-511h112v48q24-30 56-45 32-15 72-15 45 0 79 19 34 19 53 55 24-36 64-55 40-19 89-19 90 0 138 51 49 51 49 146v326h-113v-289q0-64-23-96-22-32-68-32-31 0-53 15-21 14-32 43-11 28-11 69v290h-113v-289q0-65-22-97-22-31-68-31-48 0-72 32-25 31-25 93v292"],
		"n": [582, "M192 0h-112v-511h112v50q24-31 58-47 34-15 77-15 89 0 135 54 46 54 46 159v310h-113v-290q0-64-24-95-24-32-73-32-53 0-80 31-26 31-26 94v292"],
		"o": [564, "M282 12q-107 0-168-71-62-72-62-196 0-82 28-142 28-60 80-93 52-33 122-33 71 0 123 33 51 32 79 92 28 60 28 143 0 82-28 142-28 60-79 93-52 32-123 32M282-94q56 0 87-43 31-42 31-118 0-77-32-119-31-43-86-43-55 0-86 43-31 43-31 119 0 76 31 118 31 43 86 43"],
		"p": [574, "M192 152l-112 51v-714h112v40q47-52 119-52 65 0 112 33 48 32 73 92 26 60 26 143 0 81-26 141-27 60-74 93-48 33-112 33-37 0-67-13-29-13-51-40v193M294-94q55 0 85-42 30-42 30-119 0-76-31-119-30-43-84-43-33 0-59 14-25 13-43 39v216q18 26 44 40 27 14 58 14"],
		"q": [573, "M494 150l-113 50v-241q-23 27-52 40-29 13-65 13-65 0-112-33-48-33-74-93-26-60-26-141 0-83 26-143 26-60 74-92 48-33 114-33 36 0 63 12 28 13 52 40v-40h113v661M279-94q31 0 58-14 26-14 44-40v-216q-18-27-44-40-25-13-58-13-52 0-83 44-31 43-31 118 0 77 29 119 30 42 85 42"],
		"r": [408, "M192 0h-112v-511h112v59q15-33 45-52 31-19 67-19 52 0 87 34l-15 103q-19-15-38-21-19-7-42-7-32 0-55 16-23 16-36 46-13 29-13 70v282"],
		"s": [485, "M241 12q-57 0-110-25-53-24-85-66l75-64q26 28 59 44 33 16 65 16 40 0 62-15 22-14 22-40 0-16-10-29-10-13-35-26-25-13-69-30-86-31-122-68-36-37-36-92 0-63 50-101 50-39 130-39 54 0 100 21 47 21 80 60l-74 61q-46-46-108-46-34 0-54 12-20 13-20 34 0 21 23 37 24 17 86 38 57 19 93 43 37 23 53 54 17 30 17 70 0 71-51 111-51 40-141 40"],
		"t": [388, "M226 12q-58 0-87-33-30-33-30-96v-295h-77v-99h77v-157l112-54v211h119v99h-119v270q0 28 11 41 11 13 33 13 37 0 80-24l-13 101q-23 12-49 17-26 6-57 6"],
		"u": [582, "M257 12q-89 0-135-54-47-54-47-158v-311h112v289q0 65 24 96 25 32 74 32 53 0 79-32 26-31 26-94v-291h113v511h-113v-48q-23 30-57 45-33 15-76 15"],
		"v": [543, "M326 0h-109l-187-511h115l112 316q4 12 8 24 4 13 7 26 4-13 7-26 4-12 9-24l110-316h115l-187 511"],
		"w": [737, "M275 0h-100l-138-511h111l67 285q3 14 6 31 4 17 6 32 3-15 7-32 5-18 8-31l78-285h97l77 285q4 14 8 32 4 17 8 33 2-16 5-33 4-18 7-32l68-285h111l-139 511h-99l-76-271q-4-14-10-36-5-22-9-38-3 16-9 38-5 22-9 36l-75 271"],
		"x": [557, "M161 0h-128l181-265-168-246h128l74 109q9 12 17 25 8 13 13 24 7-12 15-25 8-12 16-24l74-109h129l-169 246 181 265h-128l-88-128q-8-12-16-25-7-12-14-23-5 11-13 23l-17 25-87 128"],
		"y": [555, "M258 194h-115l77-204-190-501h114l117 315q5 12 9 24 4 12 7 25 4-13 8-25l8-24 117-315h116l-268 705"],
		"z": [531, "M466 0h-406v-84l263-327h-244v-100h388v82l-263 329h262v100"],
		"{": [380, "M339 30v100q-51-1-93-17-41-16-70-48-27-29-41-71-14-42-14-97v-61q0-31-10-50-14-28-41-28h-22v-99h22q25 0 38-22 13-21 13-54v-61q0-115 59-173 60-58 159-61v101q-53 2-80 32-26 30-26 83v67q0 65-21 96-20 31-58 41v3q36 8 54 35 13 16 19 40 6 25 6 61v67q0 27 6 48 7 21 20 36 14 14 34 23 20 8 46 9"],
		"|": [291, "M202 378h-112v-1440h112v1440"],
		"}": [380, "M42 130v-100q53-3 79-33 26-29 26-83v-67q0-66 20-96 20-31 56-40v-4q-20-5-34-16-14-10-24-28-9-16-14-39-4-22-4-53v-67q0-54-25-82-13-15-33-24-20-9-47-10v-100q49 1 88 15 40 15 68 44 29 29 45 72 16 44 16 102v61q0 34 13 54 14 23 38 23h23v99h-23q-24 0-38 22-13 22-13 55v62q0 115-59 172-60 58-158 61"],
		"~": [639, "M168-260h-84q0-44 14-82 14-37 44-61 30-23 79-23 36 0 64 11 29 10 54 22 20 10 38 17 19 7 38 7 26 0 40-16 14-16 16-41h84q0 44-13 81-13 38-44 61-30 24-79 24-35 0-64-11-29-10-54-22-21-9-40-17-19-7-37-7-26 0-40 16-13 16-16 41"],
		"¡": [290, "M203 200h-113v-223l29-295h54l30 295v223M147-366q-34 0-58-23-23-24-23-56 0-32 23-55 24-23 58-23 34 0 56 23 22 23 22 55 0 32-22 56-22 23-56 23"],
		"¢": [537, "M324 12h-108v-103q-76-20-118-87-43-66-43-172 0-105 43-172 42-67 118-87v-103h108v98q57 8 97 41 40 33 60 93l-108 37q-11-30-33-48-23-18-55-18-55 0-85 42-31 43-31 117 0 74 30 117 30 42 82 42 35 0 59-19 24-20 35-56l107 33q-17 64-58 100-40 37-100 46v99"],
		"£": [602, "M567 0h-483v-111q28-12 46-37 17-25 26-55 9-29 11-55 0-6 0-11 1-5 1-10h-88v-100h62q-2-5-5-12-2-6-5-12-8-22-16-47-7-24-7-58 0-52 25-98 25-47 77-76 51-30 132-30 70 0 120 19 51 18 97 52l-43 107q-18-15-42-31-24-16-56-27-32-11-76-11-42 0-68 14-25 14-37 35-12 22-12 45 0 21 6 41 7 21 16 43 6 12 11 23 4 11 8 23h168v100h-151q0 4 0 9 0 5-1 11-2 41-18 79-16 37-47 72h349v108"],
		"¤": [646, "M192-119l-68 68-83-84 71-71q-13-28-20-59-7-32-7-68 0-36 7-68 8-31 21-59l-72-72 80-82 69 69q28-17 61-27 33-9 72-9 36 0 69 9 34 9 61 26l68-68 84 85-71 70q13 27 20 58 8 32 8 68 0 37-8 70-7 33-22 60l73 71-81 81-70-69q-27 16-60 26-34 9-71 9-38 0-70-9-33-9-61-25M323-195q38 0 66-18 28-17 43-48 16-31 16-72 0-40-16-71-15-32-43-50-28-18-66-18-37 0-65 18-28 18-44 50-15 31-15 71 0 41 15 72 16 31 44 48 28 18 65 18"],
		"¥": [593, "M353 0h-112v-95h-144v-86h144v-66h-144v-86h132l-209-367h128l149 271 149-271h128l-210 367h129v86h-140v66h140v86h-140v95"],
		"¦": [291, "M202-366h-112v-459h112v459M202 225h-112v-459h112v459"],
		"§": [534, "M270 120q-71 0-127-26-56-25-88-68l82-71q12 12 30 25 19 14 45 23 26 9 58 9 26 0 47-6 22-5 34-19 12-13 12-37 0-22-20-39-19-18-54-34-34-16-78-34-37-16-71-34-33-19-53-48-21-29-21-75 0-37 18-64 18-28 48-44-32-23-49-55-17-31-17-72 0-52 26-89 27-36 71-55 45-19 101-19 71 0 119 25 49 25 77 60l-85 68q-16-16-42-30-27-14-69-14-37 0-59 13-22 14-22 41 0 19 17 34 17 15 48 28 31 14 72 29 41 16 78 36 37 19 59 51 23 31 23 83 0 37-14 64-14 27-43 45 30 25 43 56 14 31 14 70 0 83-56 128-55 45-154 45M333-230q14-7 22-19 8-12 8-28 0-22-18-38-17-16-47-29-30-12-66-25-22 4-36 17-13 12-13 30 0 17 17 31 17 14 50 28 34 14 83 33"],
		"¨": [433, "M308-589q-27 0-46-18-19-19-19-47 0-28 19-47 19-18 46-18 28 0 47 18 18 19 18 47 0 28-18 47-19 18-47 18M125-589q-27 0-46-18-19-19-19-47 0-28 19-47 19-18 46-18 28 0 47 18 19 19 19 47 0 28-19 47-19 18-47 18"],
		"©": [853, "M427 12q-77 0-143-27-65-28-115-77-49-49-76-115-28-66-28-143 0-77 28-143 27-65 76-115 50-49 115-76 66-28 143-28 77 0 143 28 66 27 115 76 49 50 77 115 27 66 27 143 0 77-27 143-28 66-77 115-49 49-115 77-66 27-143 27M431-134q-64 0-104-30-39-30-58-80-18-50-18-107 0-41 11-80 10-39 32-70 22-31 57-50 34-19 83-19 56 0 94 28 37 28 54 70l-75 34q-11-24-30-37-18-14-46-14-36 0-57 20-20 20-29 52-8 31-8 65 0 37 9 69 10 31 31 50 21 19 55 19 27 0 47-14 20-13 31-40l74 26q-20 52-58 80-39 28-95 28M427-60q62 0 114-22 52-22 90-61 38-39 59-92 21-53 21-115 0-62-21-115-21-52-59-92-38-39-90-61-52-22-114-22-82 0-147 38-64 39-101 104-37 66-37 148 0 83 37 148 37 66 101 104 65 38 147 38"],
		"ª": [448, "M187-273q-41 0-75-16-33-16-52-47-20-31-20-77 0-48 24-79 23-31 60-46 36-15 75-15 27 0 51 5 25 6 44 16v-19q0-40-18-58-9-10-25-15-15-5-36-5-35 0-64 11-29 10-54 30l-28-78q27-20 67-33 40-13 90-13 36 0 66 8 31 8 53 28 21 19 32 49 11 30 11 74v270h-94v-30q-15 15-43 28-28 12-64 12M205-356q29 0 52-12 23-11 37-26v-59q-16-8-38-13-22-5-41-5-21 0-40 6-18 6-29 18-11 13-11 34 0 26 18 41 19 16 52 16"],
		"«": [546, "M526 0h-122l-152-256 152-255h122l-152 255 152 256M308 0h-121l-152-256 152-255h121l-152 255 152 256"],
		"¬": [639, "M555-165h-112v-202h-358v-108h470v310"],
		"®": [853, "M427 12q-77 0-143-27-65-28-115-77-49-49-76-115-28-66-28-143 0-77 28-143 27-65 76-115 50-49 115-76 66-28 143-28 77 0 143 28 66 27 115 76 49 50 77 115 27 66 27 143 0 77-27 143-28 66-77 115-49 49-115 77-66 27-143 27M427-60q62 0 114-22 52-22 90-61 38-39 59-92 21-53 21-115 0-62-21-115-21-52-59-92-38-39-90-61-52-22-114-22-82 0-147 38-64 39-101 104-37 66-37 148 0 83 37 148 37 66 101 104 65 38 147 38M361-138h-83v-423h184q50 0 78 19 29 19 41 49 12 29 12 59 0 39-22 75-22 35-70 48l98 173h-91l-89-166h-58v166M361-484v105h99q27 0 38-16 12-17 12-38 0-11-5-23-4-12-15-20-11-8-30-8h-99"],
		"¯": [433, "M382-594h-330v-92h330v92"],
		"°": [414, "M208-448q-50 0-90-24-41-23-65-63-23-39-23-89 0-50 23-89 24-40 65-63 40-23 90-23 49 0 89 23 40 23 64 63 24 39 24 89 0 50-24 89-24 40-64 63-40 24-89 24M208-547q31 0 51-22 20-22 20-55 0-33-20-54-20-21-51-21-31 0-52 21-21 21-21 54 0 33 21 55 21 22 52 22"],
		"±": [639, "M376-196h-113v-152h-178v-108h178v-152h113v152h179v108h-179v152M555 0h-470v-109h470v109"],
		"²": [369, "M327-444h-298q0-62 19-105 19-44 52-75 34-31 76-54 23-13 38-28 16-14 16-38 0-16-13-30-12-14-38-14-26 0-41 14-16 14-23 42l-85-23q15-52 55-85 40-33 100-33 64 0 103 35 40 35 40 93 0 38-15 64-15 26-40 44-24 19-54 35-31 18-51 35-20 17-28 35h187v88"],
		"³": [363, "M178-435q-60 0-100-32-40-31-59-85l87-26q10 30 28 44 18 15 42 15 26 0 40-14 14-15 14-37 0-21-14-37-14-16-45-16h-33v-74h29q27 0 37-15 11-14 11-32 0-18-11-32-11-13-34-13-21 0-35 12-14 12-23 32l-81-29q19-46 57-72 39-27 89-27 62 0 97 34 36 34 36 84 0 29-16 54-15 25-38 37 31 11 50 36 19 25 19 64 0 57-39 93-39 36-108 36"],
		"´": [433, "M227-576h-97l102-156h133l-138 156"],
		"µ": [587, "M192 152l-112 51v-714h112v289q0 60 22 94 22 34 75 34 33 0 57-13 24-12 36-40 13-27 13-73v-291h113v511h-113v-48q-17 29-45 45-27 15-59 15-30 0-57-13-26-12-42-38v191"],
		"¶": [643, "M365 150l-113 50v-475q-61-1-105-21-43-19-70-50-27-31-40-68-12-37-12-73 0-53 22-102 22-48 73-80 50-31 136-31h302v765l-111 51v-707h-82v741"],
		"·": [237, "M118-272q-33 0-55-23-23-23-23-54 0-31 23-54 22-23 55-23 34 0 56 23 23 23 23 54 0 31-23 54-22 23-56 23"],
		"¸": [433, "M209 242q-38 0-63-12-26-12-41-30l54-39q6 9 15 13 10 4 24 4 23 0 36-12 14-11 14-31 0-18-15-30-14-11-38-11-12 0-22 2-10 3-19 9l-23-28 71-87h62l-37 59q59 0 85 26 26 26 26 61 0 46-34 76-35 30-95 30"],
		"¹": [216, "M163-444h-95v-314h-50v-71q32 0 48-10 16-9 23-27h74v422"],
		"º": [467, "M234-273q-87 0-140-58-52-58-52-161 0-103 52-161 53-59 140-59 88 0 140 59 51 58 51 161 0 103-51 161-52 58-140 58M234-365q46 0 71-33 25-34 25-94 0-61-25-95-25-34-71-34-45 0-71 34-25 34-25 95 0 60 25 94 26 33 71 33"],
		"»": [546, "M359 0h-122l152-256-152-255h122l152 255-152 256M141 0h-121l152-256-152-255h121l152 255-152 256"],
		"¼": [707, "M163-283h-95v-314h-50v-71q32 0 48-10 16-9 23-27h74v422M123 12h-109l479-724h108l-478 724M624 0h-89v-88h-207v-60l212-274h84v253h55v81h-55v88M535-302l-100 133h100v-133"],
		"½": [748, "M163-283h-95v-314h-50v-71q32 0 48-10 16-9 23-27h74v422M123 12h-109l479-724h108l-478 724M706 0h-298q0-62 19-105 19-44 52-75 34-31 76-54 23-13 38-28 16-14 16-38 0-16-13-30-12-14-38-14-26 0-41 14-16 14-23 42l-85-23q15-52 55-85 40-33 100-33 64 0 103 35 40 35 40 93 0 38-15 64-15 26-40 44-24 19-54 35-31 18-51 35-20 17-28 35h187v88"],
		"¾": [832, "M178-274q-60 0-100-32-40-31-59-85l87-26q10 30 28 44 18 15 42 15 26 0 40-14 14-15 14-37 0-21-14-37-14-16-45-16h-33v-74h29q27 0 37-15 11-14 11-32 0-18-11-32-11-13-34-13-21 0-35 12-14 12-23 32l-81-29q19-46 57-72 39-27 89-27 62 0 97 34 36 34 36 84 0 29-16 54-15 25-38 37 31 11 50 36 19 25 19 64 0 57-39 93-39 36-108 36M247 12h-108l478-724h109l-479 724M748 0h-89v-88h-207v-60l212-274h84v253h55v81h-55v88M659-302l-100 133h100v-133"],
		"¿": [512, "M255 200q-70 0-118-26-47-26-72-71-25-45-25-102 0-43 13-72 14-29 34-51 21-21 43-40 20-17 38-36 18-18 30-42 11-24 11-58v-31h113v32q0 53-16 88-15 34-38 58-23 23-46 42-28 22-49 46-21 25-21 64 0 41 27 67 26 26 76 26 58 0 89-34 31-35 31-97h112q0 75-30 128-29 53-82 81-52 28-120 28M265-370q-33 0-56-22-22-23-22-54 0-32 22-54 23-23 56-23 33 0 56 23 23 22 23 54 0 31-23 54-23 22-56 22"],
		"À": [704, "M161 0h-124l261-700h109l260 700h-122l-57-156h-271l-56 156M331-472l-77 212h196l-77-212q-3-8-7-20-4-11-8-23-4-11-6-20-2 9-6 20-4 12-8 23-4 12-7 20M427-765h-109l-178-156h145l142 156"],
		"Á": [704, "M161 0h-124l261-700h109l260 700h-122l-57-156h-271l-56 156M331-472l-77 212h196l-77-212q-3-8-7-20-4-11-8-23-4-11-6-20-2 9-6 20-4 12-8 23-4 12-7 20M375-765h-109l142-156h145l-178 156"],
		"Â": [704, "M161 0h-124l261-700h109l260 700h-122l-57-156h-271l-56 156M331-472l-77 212h196l-77-212q-3-8-7-20-4-11-8-23-4-11-6-20-2 9-6 20-4 12-8 23-4 12-7 20M259-765h-103l145-156h105l144 156h-103l-94-79-94 79"],
		"Ã": [704, "M161 0h-124l261-700h109l260 700h-122l-57-156h-271l-56 156M331-472l-77 212h196l-77-212q-3-8-7-20-4-11-8-23-4-11-6-20-2 9-6 20-4 12-8 23-4 12-7 20M431-778q-28 0-52-8-23-9-44-18-17-9-34-15-17-6-35-6-18 0-32 10-14 10-15 33h-54q0-38 10-68 11-29 35-45 24-16 63-16 29 0 52 8 24 9 45 18 17 8 34 15 17 6 34 6 19 0 33-10 13-10 14-33h54q0 38-10 67-11 29-35 46-23 16-63 16"],
		"Ä": [704, "M161 0h-124l261-700h109l260 700h-122l-57-156h-271l-56 156M331-472l-77 212h196l-77-212q-3-8-7-20-4-11-8-23-4-11-6-20-2 9-6 20-4 12-8 23-4 12-7 20M450-778q-28 0-47-18-19-19-19-47 0-28 19-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18M254-778q-28 0-47-18-18-19-18-47 0-28 18-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18"],
		"Å": [704, "M161 0h-124l242-648q-22-16-37-43-14-26-14-56 0-34 17-62 17-27 45-44 29-17 63-17 34 0 62 17 29 17 46 44 18 28 18 62 0 30-15 57-14 26-38 43l241 647h-122l-57-156h-271l-56 156M331-472l-77 212h197l-77-212q-4-9-8-21-4-12-8-24-4-11-6-20-2 9-6 20-3 12-7 24-4 12-8 21M353-700q18 0 31-14 13-13 13-33 0-19-13-33-13-13-31-13-19 0-31 13-13 14-13 33 0 20 13 33 12 14 31 14"],
		"Æ": [892, "M107 0h-126l407-700h430v109h-292v175h167v109h-167v197h313v110h-428v-156h-216l-88 156M374-468l-118 207h155v-278q-4 9-10 22-6 13-14 26-7 13-13 23"],
		"Ç": [642, "M339 242q-38 0-63-12-26-12-41-30l54-39q6 9 15 13 10 4 24 4 23 0 36-12 14-11 14-31 0-18-15-30-14-11-38-11-12 0-22 2-10 3-19 9l-23-28 52-68q-56-6-97-29-56-31-91-83-34-52-49-117-16-64-16-130 0-63 16-127 16-64 51-117 34-53 90-86 56-32 136-32 65 0 113 21 47 21 78 54 32 33 48 70l-103 49q-17-25-36-44-18-19-43-30-24-10-57-10-49 0-82 23-34 23-54 60-19 38-28 82-9 44-9 87 0 46 10 90 10 45 31 81 21 37 53 58 33 22 79 22 49 0 81-25 32-24 56-64l106 40q-21 45-54 81-33 36-80 57-37 17-84 20l-21 39q59 0 85 26 26 26 26 61 0 46-34 76-35 30-95 30"],
		"È": [616, "M563 0h-475v-700h454v109h-338v175h207v109h-207v197h359v110M398-765h-109l-178-156h145l142 156"],
		"É": [616, "M563 0h-475v-700h454v109h-338v175h207v109h-207v197h359v110M347-765h-109l142-156h145l-178 156"],
		"Ê": [616, "M563 0h-475v-700h454v109h-338v175h207v109h-207v197h359v110M231-765h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"Ë": [616, "M563 0h-475v-700h454v109h-338v175h207v109h-207v197h359v110M422-778q-28 0-47-18-19-19-19-47 0-28 19-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18M226-778q-28 0-47-18-18-19-18-47 0-28 18-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18"],
		"Ì": [292, "M204 0h-116v-700h116v700M224-765h-109l-178-156h145l142 156"],
		"Í": [292, "M204 0h-116v-700h116v700M172-765h-109l142-156h145l-178 156"],
		"Î": [292, "M204 0h-116v-700h116v700M56-765h-103l145-156h105l144 156h-103l-94-79-94 79"],
		"Ï": [292, "M204 0h-116v-700h116v700M247-778q-28 0-47-18-19-19-19-47 0-28 19-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18M51-778q-28 0-47-18-18-19-18-47 0-28 18-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18"],
		"Ð": [701, "M88-296h-78v-107h78v-297h221q91 0 154 30 64 30 103 80 39 50 57 113 18 62 18 127 0 60-17 122-17 61-55 113-39 52-103 84-65 31-161 31h-217v-296M204-296v187h114q57 0 96-21 39-21 63-57 24-35 34-78 10-42 10-85 0-45-11-88-11-43-34-78-23-34-60-55-36-21-87-21h-125v189h155v107h-155"],
		"Ñ": [715, "M203 0h-115v-700h110l287 441q7 10 15 24 8 15 14 28 0-12-1-27-1-15-1-25v-441h115v700h-105l-293-443q-6-10-14-24-8-15-15-27 2 12 2 26 1 14 1 25v443M444-778q-29 0-52-8-24-9-44-18-18-9-35-15-17-6-34-6-19 0-33 10-13 10-14 33h-55q0-38 11-68 11-29 34-45 24-16 64-16 28 0 52 8 24 9 44 18 18 8 35 15 17 6 34 6 19 0 32-10 14-10 15-33h54q0 38-11 67-10 29-34 46-24 16-63 16"],
		"Ò": [725, "M363 12q-83 0-141-32-58-31-94-84-35-53-52-117-16-64-16-129 0-65 16-129 17-64 52-117 36-52 94-84 58-32 141-32 84 0 141 32 58 32 94 84 35 53 51 117 16 64 16 129 0 65-16 129-16 64-51 117-36 53-94 84-57 32-141 32M363-98q51 0 85-23 35-23 57-61 21-38 31-82 9-44 9-86 0-45-9-90-9-44-31-81-21-37-56-59-35-22-86-22-51 0-86 23-35 23-57 61-21 37-31 82-9 44-9 86 0 45 9 90 10 44 31 81 22 37 57 59 35 22 86 22M437-765h-109l-178-156h145l142 156"],
		"Ó": [725, "M363 12q-83 0-141-32-58-31-94-84-35-53-52-117-16-64-16-129 0-65 16-129 17-64 52-117 36-52 94-84 58-32 141-32 84 0 141 32 58 32 94 84 35 53 51 117 16 64 16 129 0 65-16 129-16 64-51 117-36 53-94 84-57 32-141 32M363-98q51 0 85-23 35-23 57-61 21-38 31-82 9-44 9-86 0-45-9-90-9-44-31-81-21-37-56-59-35-22-86-22-51 0-86 23-35 23-57 61-21 37-31 82-9 44-9 86 0 45 9 90 10 44 31 81 22 37 57 59 35 22 86 22M386-765h-109l142-156h145l-178 156"],
		"Ô": [725, "M363 12q-83 0-141-32-58-31-94-84-35-53-52-117-16-64-16-129 0-65 16-129 17-64 52-117 36-52 94-84 58-32 141-32 84 0 141 32 58 32 94 84 35 53 51 117 16 64 16 129 0 65-16 129-16 64-51 117-36 53-94 84-57 32-141 32M363-98q51 0 85-23 35-23 57-61 21-38 31-82 9-44 9-86 0-45-9-90-9-44-31-81-21-37-56-59-35-22-86-22-51 0-86 23-35 23-57 61-21 37-31 82-9 44-9 86 0 45 9 90 10 44 31 81 22 37 57 59 35 22 86 22M270-765h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"Õ": [725, "M363 12q-83 0-141-32-58-31-94-84-35-53-52-117-16-64-16-129 0-65 16-129 17-64 52-117 36-52 94-84 58-32 141-32 84 0 141 32 58 32 94 84 35 53 51 117 16 64 16 129 0 65-16 129-16 64-51 117-36 53-94 84-57 32-141 32M363-98q51 0 85-23 35-23 57-61 21-38 31-82 9-44 9-86 0-45-9-90-9-44-31-81-21-37-56-59-35-22-86-22-51 0-86 23-35 23-57 61-21 37-31 82-9 44-9 86 0 45 9 90 10 44 31 81 22 37 57 59 35 22 86 22M442-778q-28 0-52-8-23-9-44-18-17-9-34-15-17-6-35-6-18 0-32 10-14 10-15 33h-54q0-38 10-68 11-29 35-45 24-16 63-16 29 0 52 8 24 9 45 18 17 8 34 15 17 6 34 6 19 0 33-10 13-10 14-33h54q0 38-10 67-11 29-35 46-23 16-63 16"],
		"Ö": [725, "M363 12q-83 0-141-32-58-31-94-84-35-53-52-117-16-64-16-129 0-65 16-129 17-64 52-117 36-52 94-84 58-32 141-32 84 0 141 32 58 32 94 84 35 53 51 117 16 64 16 129 0 65-16 129-16 64-51 117-36 53-94 84-57 32-141 32M363-98q51 0 85-23 35-23 57-61 21-38 31-82 9-44 9-86 0-45-9-90-9-44-31-81-21-37-56-59-35-22-86-22-51 0-86 23-35 23-57 61-21 37-31 82-9 44-9 86 0 45 9 90 10 44 31 81 22 37 57 59 35 22 86 22M461-778q-28 0-47-18-19-19-19-47 0-28 19-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18M265-778q-28 0-47-18-18-19-18-47 0-28 18-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18"],
		"×": [639, "M321-264l-155 157-81-82 155-155-154-155 78-78 155 154 154-155 82 81-157 155 156 155-79 79-154-156"],
		"Ø": [725, "M174 12h-111l72-106q-40-53-58-121-17-67-17-135 0-65 16-129 16-64 52-117 35-52 93-84 58-32 142-32 48 0 87 11 39 12 71 32l29-43h112l-72 106q40 53 58 120 17 67 17 136 0 65-16 129-16 64-52 117-35 53-93 84-58 32-141 32-49 0-89-11-39-12-71-32l-29 43M363-98q51 0 85-23 35-23 57-61 21-38 31-82 9-44 9-86 0-38-6-76-7-38-22-70l-249 370q18 12 42 20 24 8 53 8M208-204l249-369q-19-14-42-22-24-7-52-7-51 0-87 23-35 23-56 61-21 37-31 82-9 44-9 86 0 38 6 76 7 38 22 70"],
		"Ù": [704, "M352 12q-87 0-147-32-60-33-91-95-31-62-31-151v-434h116v434q0 84 36 126 36 42 117 42 52 0 86-18 34-17 51-54 17-37 17-96v-434h115v434q0 73-20 125-19 53-55 87-36 34-86 50-49 16-108 16M426-765h-109l-178-156h145l142 156"],
		"Ú": [704, "M352 12q-87 0-147-32-60-33-91-95-31-62-31-151v-434h116v434q0 84 36 126 36 42 117 42 52 0 86-18 34-17 51-54 17-37 17-96v-434h115v434q0 73-20 125-19 53-55 87-36 34-86 50-49 16-108 16M375-765h-109l142-156h145l-178 156"],
		"Û": [704, "M352 12q-87 0-147-32-60-33-91-95-31-62-31-151v-434h116v434q0 84 36 126 36 42 117 42 52 0 86-18 34-17 51-54 17-37 17-96v-434h115v434q0 73-20 125-19 53-55 87-36 34-86 50-49 16-108 16M259-765h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"Ü": [704, "M352 12q-87 0-147-32-60-33-91-95-31-62-31-151v-434h116v434q0 84 36 126 36 42 117 42 52 0 86-18 34-17 51-54 17-37 17-96v-434h115v434q0 73-20 125-19 53-55 87-36 34-86 50-49 16-108 16M450-778q-28 0-47-18-19-19-19-47 0-28 19-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18M254-778q-28 0-47-18-18-19-18-47 0-28 18-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18"],
		"Ý": [670, "M393 0h-115v-274l-250-426h130l177 308 178-308h129l-249 425v275M358-765h-109l142-156h145l-178 156"],
		"Þ": [641, "M204 0h-116v-700h116v128h171q87 0 138 31 51 32 73 82 22 50 22 103 0 38-13 76-12 38-40 70-28 32-72 51-44 20-108 20h-171v139M204-463v215h177q40 0 64-17 24-16 35-41 10-24 10-50 0-23-9-48-9-24-33-42-24-17-67-17h-177"],
		"ß": [573, "M182 148l-112 53v-673q0-87 31-140 32-52 81-76 49-24 103-24 62 0 108 23 47 23 73 64 26 42 26 97 0 32-10 59-9 28-30 50-21 22-53 34 41 13 70 37 29 25 44 60 15 34 15 77 0 72-28 121-27 50-75 76-47 26-106 26-31 0-56-5-25-5-43-16l51-82q11 3 21 4 10 2 22 2 25 0 48-14 23-14 38-42 15-27 15-68 0-30-13-58-13-28-42-46-28-18-75-18h-27v-98h27q41 0 67-25 27-24 27-68 0-39-24-66-24-27-69-27-47 0-75 33-29 32-29 108v622"],
		"à": [547, "M230 12q-84 0-132-45-48-46-48-124 0-51 25-89 24-37 69-58 44-21 104-21 35 0 66 7 32 7 57 20v-33q0-49-25-73-25-23-75-23-37 0-77 13-39 14-77 39l-34-89q42-28 95-44 52-15 105-15 99 0 148 48 49 48 49 143v332h-109v-43q-27 27-63 41-37 14-78 14M253-83q33 0 63-14 31-14 55-40v-70q-22-12-51-19-28-7-55-7-50 0-78 20-29 21-29 56 0 34 25 54 25 20 70 20M358-576h-109l-178-156h145l142 156"],
		"á": [547, "M230 12q-84 0-132-45-48-46-48-124 0-51 25-89 24-37 69-58 44-21 104-21 35 0 66 7 32 7 57 20v-33q0-49-25-73-25-23-75-23-37 0-77 13-39 14-77 39l-34-89q42-28 95-44 52-15 105-15 99 0 148 48 49 48 49 143v332h-109v-43q-27 27-63 41-37 14-78 14M253-83q33 0 63-14 31-14 55-40v-70q-22-12-51-19-28-7-55-7-50 0-78 20-29 21-29 56 0 34 25 54 25 20 70 20M307-576h-109l142-156h145l-178 156"],
		"â": [547, "M230 12q-84 0-132-45-48-46-48-124 0-51 25-89 24-37 69-58 44-21 104-21 35 0 66 7 32 7 57 20v-33q0-49-25-73-25-23-75-23-37 0-77 13-39 14-77 39l-34-89q42-28 95-44 52-15 105-15 99 0 148 48 49 48 49 143v332h-109v-43q-27 27-63 41-37 14-78 14M253-83q33 0 63-14 31-14 55-40v-70q-22-12-51-19-28-7-55-7-50 0-78 20-29 21-29 56 0 34 25 54 25 20 70 20M191-576h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"ã": [547, "M230 12q-84 0-132-45-48-46-48-124 0-51 25-89 24-37 69-58 44-21 104-21 35 0 66 7 32 7 57 20v-33q0-49-25-73-25-23-75-23-37 0-77 13-39 14-77 39l-34-89q42-28 95-44 52-15 105-15 99 0 148 48 49 48 49 143v332h-109v-43q-27 27-63 41-37 14-78 14M253-83q33 0 63-14 31-14 55-40v-70q-22-12-51-19-28-7-55-7-50 0-78 20-29 21-29 56 0 34 25 54 25 20 70 20M363-589q-28 0-52-8-23-9-44-18-17-9-34-15-17-6-35-6-18 0-32 10-14 10-15 33h-54q0-38 10-68 11-29 35-45 24-16 63-16 29 0 52 8 24 9 45 18 17 8 34 15 17 6 34 6 19 0 33-10 13-10 14-33h54q0 38-10 67-11 29-35 46-23 16-63 16"],
		"ä": [547, "M230 12q-84 0-132-45-48-46-48-124 0-51 25-89 24-37 69-58 44-21 104-21 35 0 66 7 32 7 57 20v-33q0-49-25-73-25-23-75-23-37 0-77 13-39 14-77 39l-34-89q42-28 95-44 52-15 105-15 99 0 148 48 49 48 49 143v332h-109v-43q-27 27-63 41-37 14-78 14M253-83q33 0 63-14 31-14 55-40v-70q-22-12-51-19-28-7-55-7-50 0-78 20-29 21-29 56 0 34 25 54 25 20 70 20M375-587q-28 0-47-18-18-19-18-47 0-27 18-46 19-19 47-19 28 0 46 19 19 19 19 46 0 28-19 47-18 18-46 18M192-587q-28 0-47-18-18-19-18-47 0-27 18-46 19-19 47-19 28 0 46 19 19 19 19 46 0 28-19 47-18 18-46 18"],
		"å": [547, "M230 12q-84 0-132-45-48-46-48-124 0-51 25-89 24-37 69-58 44-21 104-21 35 0 66 7 32 7 57 20v-33q0-49-25-73-25-23-75-23-37 0-77 13-39 14-77 39l-34-89q42-28 95-44 52-15 105-15 99 0 148 48 49 48 49 143v332h-109v-43q-27 27-63 41-37 14-78 14M253-83q33 0 63-14 31-14 55-40v-70q-22-12-51-19-28-7-55-7-50 0-78 20-29 21-29 56 0 34 25 54 25 20 70 20M284-553q-35 0-63-17-29-17-46-46-17-28-17-62 0-34 17-62 17-28 46-44 28-17 63-17 34 0 62 17 29 16 46 44 17 28 17 62 0 34-17 62-17 29-46 46-28 17-62 17M284-631q17 0 30-14 13-13 13-33 0-20-13-33-13-13-30-13-19 0-32 13-13 13-13 33 0 20 13 33 13 14 32 14"],
		"æ": [856, "M226 12q-50 0-90-19-40-19-63-57-23-37-23-93 0-58 28-95 27-37 70-55 43-18 90-18 34 0 65 7 30 7 54 20v-33q0-50-24-73-24-23-69-23-40 0-78 15-38 16-69 37l-34-89q34-23 84-41 50-18 109-18 45 0 86 14 42 15 67 51 29-32 70-49 42-16 92-16 62 0 111 27 50 27 79 80 29 54 29 136 0 13-1 30 0 18-2 35h-338q2 39 18 68 16 29 43 45 27 16 62 16 33 0 61-12 28-11 52-37l66 70q-31 33-76 55-45 22-104 22-61 0-108-25-47-24-75-64-39 48-87 68-48 21-95 21M246-84q38 0 69-19 32-19 51-46-3-11-6-30-2-18-3-28-20-12-47-19-27-7-52-7-27 0-50 8-23 8-36 25-14 17-14 43 0 32 23 53 23 20 65 20M469-305h231q-1-37-15-64-13-27-37-42-24-15-58-15-48 0-82 30-34 29-39 91"],
		"ç": [528, "M261 242q-38 0-63-12-26-12-41-30l54-39q6 9 15 13 10 4 24 4 23 0 36-12 14-11 14-31 0-18-15-30-14-11-38-11-12 0-22 2-10 3-19 9l-23-28 52-68q-44-7-79-29-50-32-77-92-27-60-27-143 0-82 28-143 27-60 78-92 50-33 120-33 75 0 125 35 51 35 74 102l-107 37q-12-33-36-50-23-18-55-18-53 0-83 43-30 43-30 119 0 75 30 118 29 42 81 42 35 0 60-19 25-19 36-55l106 32q-21 73-73 111-45 32-107 37l-20 38q59 0 85 26 26 26 26 61 0 46-34 76-35 30-95 30"],
		"è": [551, "M286 12q-73 0-125-33-53-34-81-94-28-60-28-141 0-83 29-143 29-60 82-92 52-32 123-32 60 0 110 26 50 26 79 80 30 54 30 137 0 13-1 30 0 18-3 36h-337q3 39 18 68 16 29 43 45 26 17 62 17 35 0 62-12 27-12 52-38l65 69q-32 34-77 56-45 21-103 21M164-304h231q-2-37-15-64-13-28-37-43-24-15-59-15-48 0-82 30-33 30-38 92M360-576h-109l-178-156h145l142 156"],
		"é": [551, "M286 12q-73 0-125-33-53-34-81-94-28-60-28-141 0-83 29-143 29-60 82-92 52-32 123-32 60 0 110 26 50 26 79 80 30 54 30 137 0 13-1 30 0 18-3 36h-337q3 39 18 68 16 29 43 45 26 17 62 17 35 0 62-12 27-12 52-38l65 69q-32 34-77 56-45 21-103 21M164-304h231q-2-37-15-64-13-28-37-43-24-15-59-15-48 0-82 30-33 30-38 92M309-576h-109l142-156h145l-178 156"],
		"ê": [551, "M286 12q-73 0-125-33-53-34-81-94-28-60-28-141 0-83 29-143 29-60 82-92 52-32 123-32 60 0 110 26 50 26 79 80 30 54 30 137 0 13-1 30 0 18-3 36h-337q3 39 18 68 16 29 43 45 26 17 62 17 35 0 62-12 27-12 52-38l65 69q-32 34-77 56-45 21-103 21M164-304h231q-2-37-15-64-13-28-37-43-24-15-59-15-48 0-82 30-33 30-38 92M193-576h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"ë": [551, "M286 12q-73 0-125-33-53-34-81-94-28-60-28-141 0-83 29-143 29-60 82-92 52-32 123-32 60 0 110 26 50 26 79 80 30 54 30 137 0 13-1 30 0 18-3 36h-337q3 39 18 68 16 29 43 45 26 17 62 17 35 0 62-12 27-12 52-38l65 69q-32 34-77 56-45 21-103 21M164-304h231q-2-37-15-64-13-28-37-43-24-15-59-15-48 0-82 30-33 30-38 92M377-587q-28 0-47-18-18-19-18-47 0-27 18-46 19-19 47-19 28 0 46 19 19 19 19 46 0 28-19 47-18 18-46 18M194-587q-28 0-47-18-18-19-18-47 0-27 18-46 19-19 47-19 28 0 46 19 19 19 19 46 0 28-19 47-18 18-46 18"],
		"ì": [273, "M193 0h-112v-511h112v511M211-576h-109l-178-156h145l142 156"],
		"í": [273, "M193 0h-112v-511h112v511M160-576h-109l142-156h145l-178 156"],
		"î": [273, "M193 0h-112v-511h112v511M44-576h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"ï": [273, "M193 0h-112v-511h112v511M228-587q-28 0-47-18-18-19-18-47 0-27 18-46 19-19 47-19 28 0 46 19 19 19 19 46 0 28-19 47-18 18-46 18M45-587q-28 0-47-18-18-19-18-47 0-27 18-46 19-19 47-19 28 0 46 19 19 19 19 46 0 28-19 47-18 18-46 18"],
		"ð": [564, "M282 12q-68 0-120-30-52-30-81-83-29-53-29-120 0-66 28-119 28-53 77-83 50-31 114-31 45 0 75 17 31 17 46 40-8-49-30-90-22-42-58-72l-59 63-58-54 43-46q-22-9-47-14-26-6-54-7v-95q49 2 93 12 44 10 80 27l58-60 58 55-46 48q71 58 105 150 35 92 35 208 0 84-26 148-26 64-77 100-51 36-127 36M282-94q34 0 60-17 27-16 42-45 16-28 16-64 0-38-16-67-15-30-42-46-27-17-61-17-32 0-59 16-26 17-42 46-15 29-15 67 0 37 16 65 16 28 42 45 27 17 59 17"],
		"ñ": [582, "M192 0h-112v-511h112v50q24-31 58-47 34-15 77-15 89 0 135 54 46 54 46 159v310h-113v-290q0-64-24-95-24-32-73-32-53 0-80 31-26 31-26 94v292M380-589q-28 0-52-8-23-9-44-18-17-9-34-15-17-6-35-6-18 0-32 10-14 10-15 33h-54q0-38 10-68 11-29 35-45 24-16 63-16 29 0 52 8 24 9 45 18 17 8 34 15 17 6 34 6 19 0 33-10 13-10 14-33h54q0 38-10 67-11 29-35 46-23 16-63 16"],
		"ò": [564, "M282 12q-107 0-168-71-62-72-62-196 0-82 28-142 28-60 80-93 52-33 122-33 71 0 123 33 51 32 79 92 28 60 28 143 0 82-28 142-28 60-79 93-52 32-123 32M282-94q56 0 87-43 31-42 31-118 0-77-32-119-31-43-86-43-55 0-86 43-31 43-31 119 0 76 31 118 31 43 86 43M357-576h-109l-178-156h145l142 156"],
		"ó": [564, "M282 12q-107 0-168-71-62-72-62-196 0-82 28-142 28-60 80-93 52-33 122-33 71 0 123 33 51 32 79 92 28 60 28 143 0 82-28 142-28 60-79 93-52 32-123 32M282-94q56 0 87-43 31-42 31-118 0-77-32-119-31-43-86-43-55 0-86 43-31 43-31 119 0 76 31 118 31 43 86 43M305-576h-109l142-156h145l-178 156"],
		"ô": [564, "M282 12q-107 0-168-71-62-72-62-196 0-82 28-142 28-60 80-93 52-33 122-33 71 0 123 33 51 32 79 92 28 60 28 143 0 82-28 142-28 60-79 93-52 32-123 32M282-94q56 0 87-43 31-42 31-118 0-77-32-119-31-43-86-43-55 0-86 43-31 43-31 119 0 76 31 118 31 43 86 43M189-576h-103l145-156h105l144 156h-103l-94-79-94 79"],
		"õ": [564, "M282 12q-107 0-168-71-62-72-62-196 0-82 28-142 28-60 80-93 52-33 122-33 71 0 123 33 51 32 79 92 28 60 28 143 0 82-28 142-28 60-79 93-52 32-123 32M282-94q56 0 87-43 31-42 31-118 0-77-32-119-31-43-86-43-55 0-86 43-31 43-31 119 0 76 31 118 31 43 86 43M361-589q-28 0-52-8-23-9-44-18-17-9-34-15-17-6-35-6-18 0-32 10-14 10-15 33h-54q0-38 10-68 11-29 35-45 24-16 63-16 29 0 52 8 24 9 45 18 17 8 34 15 17 6 34 6 19 0 33-10 13-10 14-33h54q0 38-10 67-11 29-35 46-23 16-63 16"],
		"ö": [564, "M282 12q-107 0-168-71-62-72-62-196 0-82 28-142 28-60 80-93 52-33 122-33 71 0 123 33 51 32 79 92 28 60 28 143 0 82-28 142-28 60-79 93-52 32-123 32M282-94q56 0 87-43 31-42 31-118 0-77-32-119-31-43-86-43-55 0-86 43-31 43-31 119 0 76 31 118 31 43 86 43M373-587q-27 0-46-18-19-19-19-47 0-27 19-46 19-19 46-19 28 0 47 19 18 19 18 46 0 28-18 47-19 18-47 18M190-587q-27 0-46-18-19-19-19-47 0-27 19-46 19-19 46-19 28 0 47 19 19 19 19 46 0 28-19 47-19 18-47 18"],
		"÷": [639, "M555-288h-470v-109h470v109M319-80q-29 0-49-20-20-19-20-47 0-29 20-49 20-19 49-19 30 0 50 19 20 20 20 49 0 28-20 47-20 20-50 20M319-470q-29 0-49-20-20-20-20-48 0-28 20-48 20-20 49-20 30 0 50 20 20 20 20 48 0 28-20 48-20 20-50 20"],
		"ø": [564, "M153 12h-101l54-81q-26-34-40-81-14-47-14-105 0-83 28-143 29-60 80-93 52-32 122-32 63 0 111 27l18-27h102l-55 82q26 34 40 80 14 47 14 106 0 126-62 196-63 71-168 71-63 0-111-27l-18 27M282-94q56 0 87-43 31-43 31-118 0-23-4-43-3-19-10-35l-153 224q21 15 49 15M178-177l153-226q-21-14-49-14-54 0-86 43-31 42-31 119 0 23 3 42 4 20 10 36"],
		"ù": [582, "M257 12q-89 0-135-54-47-54-47-158v-311h112v289q0 65 24 96 25 32 74 32 53 0 79-32 26-31 26-94v-291h113v511h-113v-48q-23 30-57 45-33 15-76 15M359-576h-109l-178-156h145l142 156"],
		"ú": [582, "M257 12q-89 0-135-54-47-54-47-158v-311h112v289q0 65 24 96 25 32 74 32 53 0 79-32 26-31 26-94v-291h113v511h-113v-48q-23 30-57 45-33 15-76 15M308-576h-109l142-156h145l-178 156"],
		"û": [582, "M257 12q-89 0-135-54-47-54-47-158v-311h112v289q0 65 24 96 25 32 74 32 53 0 79-32 26-31 26-94v-291h113v511h-113v-48q-23 30-57 45-33 15-76 15M192-576h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"ü": [582, "M257 12q-89 0-135-54-47-54-47-158v-311h112v289q0 65 24 96 25 32 74 32 53 0 79-32 26-31 26-94v-291h113v511h-113v-48q-23 30-57 45-33 15-76 15M376-587q-28 0-47-18-18-19-18-47 0-27 18-46 19-19 47-19 28 0 46 19 19 19 19 46 0 28-19 47-18 18-46 18M193-587q-28 0-47-18-18-19-18-47 0-27 18-46 19-19 47-19 28 0 46 19 19 19 19 46 0 28-19 47-18 18-46 18"],
		"ý": [555, "M258 194h-115l77-204-190-501h114l117 315q5 12 9 24 4 12 7 25 4-13 8-25l8-24 117-315h116l-268 705M300-576h-109l142-156h145l-178 156"],
		"þ": [574, "M192 146l-112 53v-867l112-54v251q20-22 48-37 28-15 71-15 64 0 111 32 48 31 74 91 26 60 26 145 0 84-27 144-27 60-75 91-48 32-110 32-43 0-71-15-28-16-47-38v187M294-94q56 0 85-42 30-42 30-119 0-73-30-118-29-44-85-44-35 0-61 14-25 14-41 39v216q15 22 40 38 26 16 62 16"],
		"ÿ": [555, "M258 194h-115l77-204-190-501h114l117 315q5 12 9 24 4 12 7 25 4-13 8-25l8-24 117-315h116l-268 705M368-587q-28 0-47-18-18-19-18-47 0-27 18-46 19-19 47-19 28 0 46 19 19 19 19 46 0 28-19 47-18 18-46 18M185-587q-28 0-47-18-18-19-18-47 0-27 18-46 19-19 47-19 28 0 46 19 19 19 19 46 0 28-19 47-18 18-46 18"],
		"Ă": [704, "M161 0h-124l261-700h109l260 700h-122l-57-156h-271l-56 156M331-472l-77 212h196l-77-212q-3-8-7-20-4-11-8-23-4-11-6-20-2 9-6 20-4 12-8 23-4 12-7 20M352-764q-60 0-99-23-39-23-59-61-19-38-19-83h90q0 23 9 41 8 19 27 30 19 12 51 12 31 0 50-12 20-11 28-30 9-18 9-41h90q0 45-19 83-20 38-59 61-40 23-99 23"],
		"ı": [273, "M193 0h-112v-511h112v511"],
		"Œ": [957, "M363 12q-83 0-141-31-58-32-94-85-35-52-52-117-16-64-16-129 0-65 16-129 17-64 52-117 36-53 94-84 58-32 141-32 32 0 60 5 27 6 49 14v-7h411v109h-296v175h165v109h-165v197h317v110h-432v-7q-29 11-55 15-26 4-54 4M363-98q34 0 60-11 27-11 49-30v-424q-21-19-48-29-26-10-61-10-51 0-87 23-35 23-56 60-21 38-31 82-9 45-9 87 0 46 9 90 10 45 31 82 22 36 57 58 35 22 86 22"],
		"œ": [900, "M282 12q-107 0-168-71-62-72-62-196 0-82 28-142 28-60 80-93 52-33 122-33 56 0 99 20 43 20 74 61 28-38 76-60 47-21 102-21 103 0 162 65 59 65 59 178 0 14-2 32-1 18-4 37h-336q5 57 38 90 33 33 85 33 35 0 61-12 27-11 50-36l68 71q-35 37-81 57-46 20-100 20-55 0-102-21-47-22-76-61-30 40-74 61-44 21-99 21M282-94q56 0 87-43 31-42 31-118 0-77-32-119-31-43-86-43-55 0-86 43-31 43-31 119 0 76 31 118 31 43 86 43M512-308h231q-4-36-19-63-14-26-37-40-23-14-54-14-52 0-84 31-32 30-37 86"],
		"–": [504, "M450-238h-395v-98h395v98"],
		"—": [584, "M585-238h-585v-98h585v98"],
		"‘": [241, "M119-431q-32 0-57-24-24-23-24-69 0-39 15-75 16-35 41-64 26-29 57-49l44 30q-9 8-22 24-13 16-24 36-11 20-15 40 27 6 44 24 18 19 18 49 0 35-23 56-23 22-54 22"],
		"’": [241, "M91-431l-44-31q9-8 22-24 13-15 24-35 11-20 15-40-27-6-45-25-17-18-17-48 0-36 23-57 23-21 54-21 32 0 56 23 25 23 25 69 0 39-16 75-15 36-41 66-26 29-56 48"],
		"“": [467, "M119-431q-32 0-57-24-24-23-24-69 0-39 15-75 16-35 41-64 26-29 57-49l44 30q-9 8-22 24-13 16-24 36-11 20-15 40 27 6 44 24 18 19 18 49 0 35-23 56-23 22-54 22M345-431q-32 0-57-24-24-23-24-69 0-39 16-75 15-35 41-64 26-29 56-49l44 30q-9 8-22 24-13 16-24 36-11 20-14 40 26 6 43 24 18 19 18 49 0 35-23 56-24 22-54 22"],
		"”": [467, "M317-431l-44-31q9-8 22-24 13-15 24-35 11-20 14-40-26-6-44-25-18-18-18-48 0-36 24-57 23-21 54-21 33 0 57 23 24 23 24 69 0 39-16 75-15 37-41 66-25 29-56 48M91-431l-44-31q9-8 22-24 13-15 24-35 11-20 15-40-27-6-45-25-17-18-17-48 0-36 23-57 23-21 54-21 32 0 56 23 25 23 25 69 0 39-16 75-15 36-41 66-26 29-56 48"],
		"…": [1018, "M173 13q-34 0-56-23-22-22-22-53 0-32 22-55 22-23 56-23 33 0 56 23 22 23 22 55 0 31-22 53-23 23-56 23M509 13q-33 0-56-23-22-22-22-53 0-32 22-55 23-23 56-23 33 0 56 23 22 23 22 55 0 31-22 53-23 23-56 23M845 13q-33 0-56-23-22-22-22-53 0-32 22-55 23-23 56-23 34 0 56 23 23 23 23 55 0 31-23 53-22 23-56 23"],
		"•": [425, "M211-219q-37 0-68-18-30-17-48-47-18-30-18-66 0-36 18-66 18-30 48-48 31-18 68-18 38 0 69 18 31 18 50 48 18 30 18 66 0 36-18 66-19 30-50 47-31 18-69 18"],
		"↑": [488, "M308 0h-128l11-433-131 46q-6 2-11 4-6 2-10 2-11 0-11-12 0-6 8-17l191-279q8-11 17-11 10 0 17 11l191 279q8 11 8 17 0 12-11 12-4 0-10-2-5-2-11-4l-131-46 11 433"],
		"Ā": [704, "M161 0h-124l261-700h109l260 700h-122l-57-156h-271l-56 156M331-472l-77 212h196l-77-212q-3-8-7-20-4-11-8-23-4-11-6-20-2 9-6 20-4 12-8 23-4 12-7 20M517-783h-330v-92h330v92"],
		"ā": [547, "M230 12q-84 0-132-45-48-46-48-124 0-51 25-89 24-37 69-58 44-21 104-21 35 0 66 7 32 7 57 20v-33q0-49-25-73-25-23-75-23-37 0-77 13-39 14-77 39l-34-89q42-28 95-44 52-15 105-15 99 0 148 48 49 48 49 143v332h-109v-43q-27 27-63 41-37 14-78 14M253-83q33 0 63-14 31-14 55-40v-70q-22-12-51-19-28-7-55-7-50 0-78 20-29 21-29 56 0 34 25 54 25 20 70 20M449-594h-330v-92h330v92"],
		"ă": [547, "M230 12q-84 0-132-45-48-46-48-124 0-51 25-89 24-37 69-58 44-21 104-21 35 0 66 7 32 7 57 20v-33q0-49-25-73-25-23-75-23-37 0-77 13-39 14-77 39l-34-89q42-28 95-44 52-15 105-15 99 0 148 48 49 48 49 143v332h-109v-43q-27 27-63 41-37 14-78 14M253-83q33 0 63-14 31-14 55-40v-70q-22-12-51-19-28-7-55-7-50 0-78 20-29 21-29 56 0 34 25 54 25 20 70 20M283-575q-60 0-99-23-39-23-58-61-20-38-20-83h91q0 23 8 41 9 19 28 30 19 12 50 12 32 0 51-12 19-11 28-30 9-18 9-41h90q0 45-20 83-19 38-59 61-39 23-99 23"],
		"Ą": [704, "M545 242q-52 0-86-29-33-28-33-77 0-44 30-79 30-34 89-57l-57-156h-271l-56 156h-124l261-700h109l260 700q-47 6-81 25-33 20-51 46-17 27-17 55 0 26 13 37 13 11 30 11 15 0 26-6 11-6 18-14l53 39q-9 11-24 22-15 11-37 19-22 8-52 8M331-472l-77 212h196l-77-212q-3-8-7-20-4-11-8-23-4-11-6-20-2 9-6 20-4 12-8 23-4 12-7 20"],
		"ą": [547, "M357 242q-54 0-87-29-33-29-33-77 0-47 35-83 36-36 99-54v-42q-27 27-63 41-37 14-78 14-84 0-132-45-48-46-48-124 0-51 25-89 24-37 69-58 44-21 104-21 35 0 66 7 32 7 57 20v-33q0-49-25-73-25-23-75-23-37 0-77 13-39 14-77 39l-34-89q42-28 94-44 53-15 106-15 99 0 148 48 49 48 49 143v332q-69 17-110 51-40 34-40 75 0 22 11 35 12 13 31 13 27 0 44-20l54 39q-44 49-113 49M253-84q33 0 64-14 31-14 54-40v-69q-22-13-51-20-28-6-55-6-50 0-78 20-29 20-29 56 0 34 25 53 25 20 70 20"],
		"Ć": [642, "M353 11q-81 0-137-31-56-31-91-83-34-52-49-117-16-64-16-130 0-63 16-127 16-64 51-117 34-53 90-86 56-32 136-32 65 0 113 21 47 21 78 54 32 33 48 70l-103 49q-17-25-36-44-18-19-43-30-24-10-57-10-49 0-82 23-34 23-54 60-19 38-28 82-9 44-9 87 0 46 10 90 10 45 31 81 21 37 53 58 33 22 79 22 49 0 81-25 32-24 56-64l106 40q-21 45-54 81-33 36-80 57-47 21-109 21M376-765h-109l142-156h145l-178 156"],
		"ć": [528, "M276 12q-70 0-120-32-50-32-77-92-27-60-27-143 0-82 28-143 27-60 78-92 50-33 120-33 75 0 125 35 51 35 74 102l-107 37q-12-33-36-50-23-18-55-18-53 0-83 43-30 43-30 119 0 75 30 118 29 42 81 42 35 0 60-19 25-19 36-55l106 32q-21 73-74 111-52 38-129 38M302-576h-109l142-156h145l-178 156"],
		"Ĉ": [642, "M353 11q-81 0-137-31-56-31-91-83-34-52-49-117-16-64-16-130 0-63 16-127 16-64 51-117 34-53 90-86 56-32 136-32 65 0 113 21 47 21 78 54 32 33 48 70l-103 49q-17-25-36-44-18-19-43-30-24-10-57-10-49 0-82 23-34 23-54 60-19 38-28 82-9 44-9 87 0 46 10 90 10 45 31 81 21 37 53 58 33 22 79 22 49 0 81-25 32-24 56-64l106 40q-21 45-54 81-33 36-80 57-47 21-109 21M260-765h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"ĉ": [528, "M276 12q-70 0-120-32-50-32-77-92-27-60-27-143 0-82 28-143 27-60 78-92 50-33 120-33 75 0 125 35 51 35 74 102l-107 37q-12-33-36-50-23-18-55-18-53 0-83 43-30 43-30 119 0 75 30 118 29 42 81 42 35 0 60-19 25-19 36-55l106 32q-21 73-74 111-52 38-129 38M186-576h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"Ċ": [642, "M353 11q-81 0-137-31-56-31-91-83-34-52-49-117-16-64-16-130 0-63 16-127 16-64 51-117 34-53 90-86 56-32 136-32 65 0 113 21 47 21 78 54 32 33 48 70l-103 49q-17-25-36-44-18-19-43-30-24-10-57-10-49 0-82 23-34 23-54 60-19 38-28 82-9 44-9 87 0 46 10 90 10 45 31 81 21 37 53 58 33 22 79 22 49 0 81-25 32-24 56-64l106 40q-21 45-54 81-33 36-80 57-47 21-109 21M353-774q-28 0-48-20-19-20-19-48 0-28 19-47 20-19 48-19 29 0 48 19 20 19 20 47 0 28-20 48-19 20-48 20"],
		"ċ": [528, "M276 12q-70 0-120-32-50-32-77-92-27-60-27-143 0-82 28-143 27-60 78-92 50-33 120-33 75 0 125 35 51 35 74 102l-107 37q-12-33-36-50-23-18-55-18-53 0-83 43-30 43-30 119 0 75 30 118 29 42 81 42 35 0 60-19 25-19 36-55l106 32q-21 73-74 111-52 38-129 38M279-585q-28 0-48-20-19-20-19-48 0-28 19-47 20-19 48-19 29 0 48 19 20 19 20 47 0 28-20 48-19 20-48 20"],
		"Č": [642, "M353 11q-81 0-137-31-56-31-91-83-34-52-49-117-16-64-16-130 0-63 16-127 16-64 51-117 34-53 90-86 56-32 136-32 65 0 113 21 47 21 78 54 32 33 48 70l-103 49q-17-25-36-44-18-19-43-30-24-10-57-10-49 0-82 23-34 23-54 60-19 38-28 82-9 44-9 87 0 46 10 90 10 45 31 81 21 37 53 58 33 22 79 22 49 0 81-25 32-24 56-64l106 40q-21 45-54 81-33 36-80 57-47 21-109 21M405-765h-106l-144-156h104l94 79 93-79h103l-144 156"],
		"č": [528, "M276 12q-70 0-120-32-50-32-77-92-27-60-27-143 0-82 28-143 27-60 78-92 50-33 120-33 75 0 125 35 51 35 74 102l-107 37q-12-33-36-50-23-18-55-18-53 0-83 43-30 43-30 119 0 75 30 118 29 42 81 42 35 0 60-19 25-19 36-55l106 32q-21 73-74 111-52 38-129 38M331-576h-105l-144-156h103l94 79 94-79h103l-145 156"],
		"Ď": [701, "M305 0h-217v-700h221q91 0 154 30 64 30 103 80 39 50 57 113 18 62 18 127 0 60-17 122-17 61-55 113-39 52-103 84-65 31-161 31M204-592v483h114q57 0 96-21 39-21 63-57 24-35 34-78 10-42 10-85 0-45-11-88-11-43-34-78-23-34-60-55-36-21-87-21h-125M370-765h-106l-144-156h104l94 79 93-79h103l-144 156"],
		"ď": [719, "M263 12q-99 0-155-71-56-72-56-197 0-80 26-141 27-60 74-93 47-33 111-33 71 0 118 49v-196l112-52v722h-112v-41q-41 53-118 53M280-94q34 0 59-14 25-13 42-39v-218q-17-24-44-38-26-14-57-14-55 0-85 42-30 41-30 119 0 50 14 86 14 36 40 56 26 20 61 20M597-463l-35-26q9-19 16-54 7-36 11-80 4-44 4-89h105v8q0 77-26 135-25 59-75 106"],
		"Đ": [701, "M88-296h-78v-107h78v-297h221q91 0 154 30 64 30 103 80 39 50 57 113 18 62 18 127 0 60-17 122-17 61-55 113-39 52-103 84-65 31-161 31h-217v-296M204-296v187h114q57 0 96-21 39-21 63-57 24-35 34-78 10-42 10-85 0-45-11-88-11-43-34-78-23-34-60-55-36-21-87-21h-125v189h155v107h-155"],
		"đ": [572, "M263 12q-65 0-112-31-47-30-73-87-26-56-26-134 0-76 27-132 27-56 74-87 48-31 110-31 42 0 70 14 29 14 48 35v-101h-124v-88h124v-40l112-52v92h64v88h-64v542h-112v-39q-19 23-47 37-29 14-71 14M280-94q34 0 59-14 25-14 42-39v-185q-8-13-22-25-14-11-34-19-19-8-45-8-55 0-85 39-30 39-30 105 0 40 13 73 14 33 39 53 26 20 63 20"],
		"Ē": [616, "M563 0h-475v-700h454v109h-338v175h207v109h-207v197h359v110M489-783h-330v-92h330v92"],
		"ē": [551, "M286 12q-73 0-125-33-53-34-81-94-28-60-28-141 0-83 29-143 29-60 82-92 52-32 123-32 60 0 110 26 50 26 79 80 30 54 30 137 0 13-1 30 0 18-3 36h-337q3 39 18 68 16 29 43 45 26 17 62 17 35 0 62-12 27-12 52-38l65 69q-32 34-77 56-45 21-103 21M164-304h231q-2-37-15-64-13-28-37-43-24-15-59-15-48 0-82 30-33 30-38 92M451-594h-330v-92h330v92"],
		"Ĕ": [616, "M563 0h-475v-700h454v109h-338v175h207v109h-207v197h359v110M323-764q-60 0-99-23-39-23-58-61-20-38-20-83h91q0 23 8 41 9 19 28 30 19 12 50 12 32 0 51-12 19-11 28-30 9-18 9-41h90q0 45-20 83-19 38-59 61-39 23-99 23"],
		"ĕ": [551, "M286 12q-73 0-125-33-53-34-81-94-28-60-28-141 0-83 29-143 29-60 82-92 52-32 123-32 60 0 110 26 50 26 79 80 30 54 30 137 0 13-1 30 0 18-3 36h-337q3 39 18 68 16 29 43 45 26 17 62 17 35 0 62-12 27-12 52-38l65 69q-32 34-77 56-45 21-103 21M164-304h231q-2-37-15-64-13-28-37-43-24-15-59-15-48 0-82 30-33 30-38 92M285-575q-60 0-99-23-39-23-58-61-20-38-20-83h91q0 23 8 41 9 19 28 30 19 12 50 12 32 0 51-12 19-11 28-30 9-18 9-41h90q0 45-20 83-19 38-59 61-39 23-99 23"],
		"Ė": [616, "M563 0h-475v-700h454v109h-338v175h207v109h-207v197h359v110M324-774q-28 0-48-20-19-20-19-48 0-28 19-47 20-19 48-19 29 0 48 19 20 19 20 47 0 28-20 48-19 20-48 20"],
		"ė": [551, "M286 12q-73 0-125-33-53-34-81-94-28-60-28-141 0-83 29-143 29-60 82-92 52-32 123-32 60 0 110 26 50 26 79 80 30 54 30 137 0 13-1 30 0 18-3 36h-337q3 39 18 68 16 29 43 45 26 17 62 17 35 0 62-12 27-12 52-38l65 69q-32 34-77 56-45 21-103 21M164-304h231q-2-37-15-64-13-28-37-43-24-15-59-15-48 0-82 30-33 30-38 92M286-585q-28 0-48-20-19-20-19-48 0-28 19-47 20-19 48-19 29 0 48 19 20 19 20 47 0 28-20 48-19 20-48 20"],
		"Ę": [616, "M563 0h-475v-700h454v109h-338v175h207v109h-207v197h359v110M411 252q-52 0-86-29-34-28-34-77 0-50 37-87 37-38 100-59h80q-46 19-73 42-27 23-39 47-12 25-12 47 0 26 13 37 13 11 29 11 16 0 27-6 11-6 17-14l54 39q-15 16-42 32-27 17-71 17"],
		"ę": [551, "M295 242q-52 0-86-29-34-28-34-77 0-39 23-70 23-31 67-55-67-4-115-39-47-35-73-94-25-58-25-134 0-83 29-143 29-60 82-92 52-32 123-32 60 0 110 26 50 26 79 80 30 54 30 137 0 13-1 30 0 18-3 35h-337q0 6 1 12 1 6 2 13 12 51 43 77 32 27 77 27 33 0 61-12 27-11 51-37l67 70q-19 20-42 36-24 16-49 31-28 15-52 32-25 17-40 39-15 22-15 53 0 26 13 37 13 11 29 11 17 0 28-6 10-6 16-14l54 39q-10 10-25 21-15 12-37 20-21 8-51 8M164-304h231q0-9-1-17-1-7-3-15-6-33-23-52-16-20-38-29-22-9-47-9-48 0-81 30-33 30-38 92"],
		"Ě": [616, "M563 0h-475v-700h454v109h-338v175h207v109h-207v197h359v110M376-765h-106l-144-156h104l94 79 93-79h103l-144 156"],
		"ě": [551, "M286 12q-73 0-125-33-53-34-81-94-28-60-28-141 0-83 29-143 29-60 82-92 52-32 123-32 60 0 110 26 50 26 79 80 30 54 30 137 0 13-1 30 0 18-3 36h-337q3 39 18 68 16 29 43 45 26 17 62 17 35 0 62-12 27-12 52-38l65 69q-32 34-77 56-45 21-103 21M164-304h231q-2-37-15-64-13-28-37-43-24-15-59-15-48 0-82 30-33 30-38 92M338-576h-105l-144-156h103l94 79 94-79h103l-145 156"],
		"Ĝ": [684, "M362 12q-80 0-137-30-57-30-94-82-36-52-54-117-17-64-17-133 0-66 18-130 18-64 55-117 37-52 94-84 57-31 135-31 67 0 112 20 46 20 76 52 31 32 53 67l-102 58q-24-35-56-61-32-26-83-26-51 0-87 23-35 23-56 60-21 38-30 82-9 45-9 87 0 48 10 93 11 46 32 81 22 36 57 57 35 21 83 21 40 0 70-17 30-17 48-47 17-30 17-67v-18h-121v-109h241v95q0 89-34 150-33 61-91 92-58 31-130 31M272-765h-103l145-156h105l144 156h-103l-94-79-94 79"],
		"ĝ": [573, "M253 213l-60-92q71-5 112-17 42-13 59-35 17-22 17-58v-48q-41 49-117 49-65 0-113-33-47-32-73-92-26-60-26-143 0-81 27-141 26-60 74-93 48-33 113-33 36 0 65 12 30 12 50 33v-33h113v476q0 63-14 108-13 46-42 75-28 29-74 45-46 15-111 20M284-94q28 0 54-15 26-15 43-40v-215q-15-23-42-38-27-15-54-15-58 0-89 41-31 42-31 120 0 51 14 87 15 36 41 55 27 20 64 20M190-576h-103l145-156h105l144 156h-103l-94-79-94 79"],
		"Ğ": [684, "M362 12q-80 0-137-30-57-30-94-82-36-52-54-117-17-64-17-133 0-66 18-130 18-64 55-117 37-52 94-84 57-31 135-31 67 0 112 20 46 20 76 52 31 32 53 67l-102 58q-24-35-56-61-32-26-83-26-51 0-87 23-35 23-56 60-21 38-30 82-9 45-9 87 0 48 10 93 11 46 32 81 22 36 57 57 35 21 83 21 40 0 70-17 30-17 48-47 17-30 17-67v-18h-121v-109h241v95q0 89-34 150-33 61-91 92-58 31-130 31M365-764q-60 0-99-23-39-23-58-61-20-38-20-83h91q0 23 8 41 9 19 28 30 19 12 50 12 32 0 51-12 19-11 28-30 9-18 9-41h90q0 45-20 83-19 38-59 61-39 23-99 23"],
		"ğ": [573, "M253 213l-60-92q71-5 112-17 42-13 59-35 17-22 17-58v-48q-41 49-117 49-65 0-113-33-47-32-73-92-26-60-26-143 0-81 27-141 26-60 74-93 48-33 113-33 36 0 65 12 30 12 50 33v-33h113v476q0 63-14 108-13 46-42 75-28 29-74 45-46 15-111 20M284-94q28 0 54-15 26-15 43-40v-215q-15-23-42-38-27-15-54-15-58 0-89 41-31 42-31 120 0 51 14 87 15 36 41 55 27 20 64 20M283-575q-60 0-99-23-39-23-59-61-19-38-19-83h90q0 23 9 41 8 19 27 30 19 12 51 12 31 0 50-12 20-11 28-30 9-18 9-41h90q0 45-19 83-20 38-59 61-40 23-99 23"],
		"Ġ": [684, "M362 12q-80 0-137-30-57-30-94-82-36-52-54-117-17-64-17-133 0-66 18-130 18-64 55-117 37-52 94-84 57-31 135-31 67 0 112 20 46 20 76 52 31 32 53 67l-102 58q-24-35-56-61-32-26-83-26-51 0-87 23-35 23-56 60-21 38-30 82-9 45-9 87 0 48 10 93 11 46 32 81 22 36 57 57 35 21 83 21 40 0 70-17 30-17 48-47 17-30 17-67v-18h-121v-109h241v95q0 89-34 150-33 61-91 92-58 31-130 31M366-774q-28 0-48-20-20-20-20-48 0-28 20-47 20-19 48-19 29 0 48 19 19 19 19 47 0 28-19 48-19 20-48 20"],
		"ġ": [573, "M253 213l-60-92q71-5 112-17 42-13 59-35 17-22 17-58v-48q-41 49-117 49-65 0-113-33-47-32-73-92-26-60-26-143 0-81 27-141 26-60 74-93 48-33 113-33 36 0 65 12 30 12 50 33v-33h113v476q0 63-14 108-13 46-42 75-28 29-74 45-46 15-111 20M284-94q28 0 54-15 26-15 43-40v-215q-15-23-42-38-27-15-54-15-58 0-89 41-31 42-31 120 0 51 14 87 15 36 41 55 27 20 64 20M283-585q-28 0-48-20-19-20-19-48 0-28 19-47 20-19 48-19 29 0 48 19 20 19 20 47 0 28-20 48-19 20-48 20"],
		"Ģ": [684, "M362 12q-80 0-137-30-57-30-94-82-36-52-54-117-17-64-17-133 0-66 18-130 18-64 55-117 37-52 94-84 57-31 135-31 67 0 112 20 46 20 76 52 31 32 53 67l-102 58q-24-35-56-61-32-26-83-26-51 0-87 23-35 23-56 60-21 38-30 82-9 45-9 87 0 48 10 93 11 46 32 81 22 36 57 57 35 21 83 21 40 0 70-17 30-17 48-47 17-30 17-67v-18h-121v-109h241v95q0 89-34 150-33 61-91 92-58 31-130 31M343 271l-37-21q14-14 27-32 14-18 19-42-26-1-44-19-17-17-17-46 0-29 19-49 20-19 50-19 28 0 48 20 21 19 21 55 0 43-23 83-22 39-63 70"],
		"ģ": [573, "M253 213l-60-92q71-5 112-17 42-13 59-35 17-22 17-58v-48q-41 49-117 49-65 0-113-33-47-32-73-92-26-60-26-143 0-81 27-141 26-60 74-93 48-33 113-33 36 0 65 12 30 12 50 33v-33h113v476q0 63-14 108-13 46-42 75-28 29-74 45-46 15-111 20M284-94q28 0 54-15 26-15 43-40v-215q-15-23-42-38-27-15-54-15-58 0-89 41-31 42-31 120 0 51 14 87 15 36 41 55 27 20 64 20M283-588q-28 0-49-19-20-20-20-55 0-43 22-83 23-39 64-70l36 21q-13 14-27 32-13 18-19 42 27 1 44 19 17 17 17 46 0 29-20 48-19 19-48 19"],
		"Ĥ": [714, "M204 0h-116v-700h116v284h307v-284h115v700h-115v-307h-307v307M264-765h-103l145-156h105l144 156h-103l-94-79-94 79"],
		"ĥ": [582, "M192 0h-112v-670l112-52v262q24-31 58-47 34-16 77-16 62 0 102 26 40 25 59 73 20 48 20 114v310h-113v-290q0-61-23-94-23-33-74-33-53 0-80 31-26 31-26 94v292M207-765h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"Ħ": [723, "M208 0h-116v-507h-83v-110h83v-83h116v83h307v-83h116v83h83v110h-83v507h-116v-307h-307v307M208-507v91h307v-91h-307"],
		"ħ": [596, "M206 0h-112v-542h-60v-88h60v-40l112-52v92h139v88h-139v113q16-21 36-35 21-14 45-21 25-7 54-7 46 0 83 17 37 17 62 52 25 36 33 95 2 11 2 23 0 13 0 26v279h-112v-258q0-27-4-48-7-39-31-60-23-20-62-20-33 0-57 13-24 13-36 40-13 28-13 73v260"],
		"Ĩ": [292, "M204 0h-116v-700h116v700M228-778q-28 0-52-8-23-9-44-18-17-9-34-15-17-6-35-6-18 0-32 10-14 10-15 33h-54q0-38 10-68 11-29 35-45 24-16 63-16 29 0 52 8 24 9 45 18 17 8 34 15 17 6 34 6 19 0 33-10 13-10 14-33h54q0 38-10 67-11 29-35 46-23 16-63 16"],
		"ĩ": [273, "M193 0h-112v-511h112v511M216-589q-28 0-52-8-23-9-44-18-17-9-34-15-17-6-35-6-18 0-32 10-14 10-15 33h-54q0-38 10-68 11-29 35-45 24-16 63-16 29 0 52 8 24 9 45 18 17 8 34 15 17 6 34 6 19 0 33-10 13-10 14-33h54q0 38-10 67-11 29-35 46-23 16-63 16"],
		"Ī": [292, "M204 0h-116v-700h116v700M314-783h-330v-92h330v92"],
		"ī": [273, "M193 0h-112v-511h112v511M252-594h-230v-92h230v92"],
		"Ĭ": [292, "M204 0h-116v-700h116v700M149-764q-60 0-99-23-39-23-59-61-19-38-19-83h90q0 23 9 41 8 19 27 30 19 12 51 12 31 0 50-12 20-11 28-30 9-18 9-41h90q0 45-19 83-20 38-59 61-40 23-99 23"],
		"ĭ": [273, "M193 0h-112v-511h112v511M136-575q-60 0-99-23-39-23-58-61-20-38-20-83h91q0 23 8 41 9 19 28 30 19 12 50 12 32 0 51-12 19-11 28-30 9-18 9-41h90q0 45-20 83-19 38-59 61-39 23-99 23"],
		"Į": [298, "M100 242q-53 0-86-29-34-28-34-77 0-46 31-80 30-35 80-56v-700h116v700q-39 9-69 27-30 19-48 44-17 25-17 55 0 26 13 37 13 11 30 11 16 0 26-6 11-6 18-14l53 39q-9 10-25 21-15 12-37 20-21 8-51 8"],
		"į": [269, "M87 242q-53 0-86-29-34-28-34-77 0-45 30-80 30-35 82-56v-511h112v511q-47 13-76 34-29 21-42 45-13 25-13 47 0 26 13 37 13 11 30 11 16 0 26-6 11-6 18-14l53 39q-9 10-25 21-15 12-37 20-21 8-51 8M135-585q-27 0-47-19-20-20-20-47 0-29 20-48 20-20 47-20 29 0 48 20 19 19 19 48 0 27-19 47-19 19-48 19"],
		"İ": [292, "M204 0h-116v-700h116v700M149-774q-28 0-48-20-19-20-19-48 0-28 19-47 20-19 48-19 29 0 48 19 20 19 20 47 0 28-20 48-19 20-48 20"],
		"Ĳ": [835, "M204 0h-116v-700h116v700M520 12q-75 0-132-38-56-37-87-106l99-47q21 39 48 60 27 21 73 21 21 0 42-6 20-6 36-22 17-15 26-43 10-28 10-71v-460h116v463q0 74-21 122-21 48-56 76-35 28-75 40-40 11-79 11"],
		"ĳ": [576, "M193 0h-112v-511h112v511M137-585q-28 0-47-19-20-20-20-47 0-28 19-48 20-20 48-20 29 0 48 20 19 19 19 48 0 28-19 47-20 19-48 19M303 214l-56-88q77-15 107-38 30-23 30-67v-532h112v501q0 99-47 152-46 54-146 72M440-585q-27 0-47-19-20-20-20-47 0-28 20-48 19-20 47-20 29 0 48 20 19 19 19 48 0 28-19 47-19 19-48 19"],
		"Ĵ": [554, "M239 12q-75 0-132-38-56-37-87-106l99-47q21 39 48 60 27 21 73 21 21 0 42-6 20-6 36-22 17-15 26-43 10-28 10-71v-460h116v463q0 74-21 122-21 48-56 76-35 28-75 40-40 11-79 11M320-765h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"ĵ": [273, "M0 214l-56-88q78-15 108-39 29-24 29-66v-532h112v501q0 100-47 153-47 53-146 71M44-576h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"Ķ": [692, "M204 0h-116v-700h116v338l268-338h135l-200 247 248 453h-134l-192-356-125 155v201M338 271l-37-21q14-14 28-32 13-18 19-42-26-1-44-19-18-17-18-46 0-29 20-49 20-19 49-19 29 0 49 20 20 19 20 55 0 43-22 83-23 39-64 70"],
		"ķ": [550, "M192 0h-112v-669l112-53v367l150-156h133l-143 144 189 367h-122l-148-286-59 59v227M270 271l-37-21q14-14 28-32 13-18 19-42-26-1-44-19-18-17-18-46 0-29 20-49 20-19 49-19 29 0 49 20 20 19 20 55 0 43-22 83-23 39-64 70"],
		"ĸ": [541, "M192 0h-112v-511h112v224l178-224h122l-153 190 175 321h-125l-124-230-73 90v140"],
		"Ĺ": [564, "M544 0h-456v-700h116v589h340v111M168-765h-109l142-156h145l-178 156"],
		"ĺ": [281, "M197 0h-112v-670l112-52v722M165-765h-109l142-156h145l-178 156"],
		"Ļ": [564, "M544 0h-456v-700h116v589h340v111M297 271l-37-21q14-14 28-32 13-18 19-42-26-1-44-19-18-17-18-46 0-29 20-49 20-19 49-19 29 0 49 20 20 19 20 55 0 43-22 83-23 39-64 70"],
		"ļ": [281, "M197 0h-112v-670l112-52v722M125 271l-37-21q14-14 27-32 14-18 19-42-26-1-44-19-17-17-17-46 0-29 19-49 20-19 50-19 28 0 48 20 21 19 21 55 0 43-23 83-22 39-63 70"],
		"Ľ": [564, "M544 0h-456v-700h116v589h340v111M323-451l-35-26q9-19 16-54 7-36 11-80 4-44 4-89h105v8q0 77-26 135-25 59-75 106"],
		"ľ": [423, "M197 0h-112v-670l112-52v722M301-463l-35-27q9-18 16-54 7-35 11-80 4-44 4-88h105v8q0 76-26 135-25 59-75 106"],
		"Ŀ": [564, "M544 0h-456v-700h116v589h340v111M427-272q-33 0-55-23-23-23-23-54 0-31 23-54 22-23 55-23 34 0 56 23 23 23 23 54 0 31-23 54-22 23-56 23"],
		"ŀ": [399, "M197 0h-112v-670l112-52v722M344-239q-33 0-56-23-22-23-22-54 0-31 22-54 23-23 56-23 33 0 56 23 23 23 23 54 0 31-23 54-23 23-56 23"],
		"Ł": [564, "M544 0h-456v-228l-69 52v-126l69-52v-346h116v258l133-102v126l-133 101v206h340v111"],
		"ł": [282, "M196 0h-112v-229l-58 45v-108l58-45v-332l112-53v300l60-45v108l-60 45v314"],
		"Ń": [715, "M203 0h-115v-700h110l287 441q7 10 15 24 8 15 14 28 0-12-1-27-1-15-1-25v-441h115v700h-105l-293-443q-6-10-14-24-8-15-15-27 2 12 2 26 1 14 1 25v443M388-765h-109l142-156h145l-178 156"],
		"ń": [582, "M192 0h-112v-511h112v50q24-31 58-47 34-15 77-15 89 0 135 54 46 54 46 159v310h-113v-290q0-64-24-95-24-32-73-32-53 0-80 31-26 31-26 94v292M324-576h-109l142-156h145l-178 156"],
		"Ņ": [715, "M203 0h-115v-700h110l287 441q7 10 15 24 8 15 14 28 0-12-1-27-1-15-1-25v-441h115v700h-105l-293-443q-6-10-14-24-8-15-15-27 2 12 2 26 1 14 1 25v443M341 271l-37-21q14-14 28-32 13-18 19-42-26-1-44-19-18-17-18-46 0-29 20-49 20-19 49-19 29 0 49 20 20 19 20 55 0 43-22 83-23 39-64 70"],
		"ņ": [582, "M192 0h-112v-511h112v50q24-31 58-47 34-15 77-15 89 0 135 54 46 54 46 159v310h-113v-290q0-64-24-95-24-32-73-32-53 0-80 31-26 31-26 94v292M276 271l-37-21q14-14 28-32 13-18 19-42-26-1-44-19-18-17-18-46 0-29 20-49 20-19 49-19 29 0 49 20 20 19 20 55 0 43-22 83-23 39-64 70"],
		"Ň": [715, "M203 0h-115v-700h110l287 441q7 10 15 24 8 15 14 28 0-12-1-27-1-15-1-25v-441h115v700h-105l-293-443q-6-10-14-24-8-15-15-27 2 12 2 26 1 14 1 25v443M416-765h-105l-144-156h103l94 79 94-79h103l-145 156"],
		"ň": [582, "M192 0h-112v-511h112v50q24-31 58-47 34-15 77-15 89 0 135 54 46 54 46 159v310h-113v-290q0-64-24-95-24-32-73-32-53 0-80 31-26 31-26 94v292M353-576h-105l-144-156h103l94 79 94-79h103l-145 156"],
		"ŉ": [804, "M91-431l-44-31q9-8 22-24 13-15 24-35 11-20 15-40-27-6-45-25-17-18-17-48 0-36 23-57 23-21 54-21 32 0 56 23 25 23 25 69 0 39-16 75-15 36-41 66-26 29-56 48M413 0h-112v-511h112v50q24-31 58-47 34-15 77-15 89 0 135 54 46 54 46 159v310h-113v-290q0-64-24-95-24-32-73-32-53 0-80 31-26 31-26 94v292"],
		"Ŋ": [715, "M429 244l-57-90q82-15 111-43 29-29 29-73v-52l-282-429q-7-11-16-25-8-15-14-26 2 10 2 25 1 16 1 26v443h-115v-700h110l287 441q7 10 15 24 8 15 14 28 0-12-1-27-1-15-1-25v-441h115v713q0 46-11 88-11 42-42 74-30 31-69 46-38 16-76 23"],
		"ŋ": [582, "M315 235l-56-88q78-15 107-39 29-24 29-66v-332q0-58-22-93-22-34-75-34-33 0-57 13-23 12-36 40-13 28-13 72v292h-112v-511h112v50q16-20 36-34 21-14 45-21 25-7 54-7 94 0 137 57 44 58 44 156v321q0 100-47 153-47 53-146 71"],
		"Ō": [725, "M363 12q-83 0-141-32-58-31-94-84-35-53-52-117-16-64-16-129 0-65 16-129 17-64 52-117 36-52 94-84 58-32 141-32 84 0 141 32 58 32 94 84 35 53 51 117 16 64 16 129 0 65-16 129-16 64-51 117-36 53-94 84-57 32-141 32M363-98q51 0 85-23 35-23 57-61 21-38 31-82 9-44 9-86 0-45-9-90-9-44-31-81-21-37-56-59-35-22-86-22-51 0-86 23-35 23-57 61-21 37-31 82-9 44-9 86 0 45 9 90 10 44 31 81 22 37 57 59 35 22 86 22M528-783h-330v-92h330v92"],
		"ō": [564, "M282 12q-107 0-168-71-62-72-62-196 0-82 28-142 28-60 80-93 52-33 122-33 71 0 123 33 51 32 79 92 28 60 28 143 0 82-28 142-28 60-79 93-52 32-123 32M282-94q56 0 87-43 31-42 31-118 0-77-32-119-31-43-86-43-55 0-86 43-31 43-31 119 0 76 31 118 31 43 86 43M447-594h-330v-92h330v92"],
		"Ŏ": [725, "M363 12q-83 0-141-32-58-31-94-84-35-53-52-117-16-64-16-129 0-65 16-129 17-64 52-117 36-52 94-84 58-32 141-32 84 0 141 32 58 32 94 84 35 53 51 117 16 64 16 129 0 65-16 129-16 64-51 117-36 53-94 84-57 32-141 32M363-98q51 0 85-23 35-23 57-61 21-38 31-82 9-44 9-86 0-45-9-90-9-44-31-81-21-37-56-59-35-22-86-22-51 0-86 23-35 23-57 61-21 37-31 82-9 44-9 86 0 45 9 90 10 44 31 81 22 37 57 59 35 22 86 22M362-764q-60 0-99-23-39-23-58-61-20-38-20-83h91q0 23 8 41 9 19 28 30 19 12 50 12 32 0 51-12 19-11 28-30 9-18 9-41h90q0 45-20 83-19 38-59 61-39 23-99 23"],
		"ŏ": [564, "M282 12q-107 0-168-71-62-72-62-196 0-82 28-142 28-60 80-93 52-33 122-33 71 0 123 33 51 32 79 92 28 60 28 143 0 82-28 142-28 60-79 93-52 32-123 32M282-94q56 0 87-43 31-42 31-118 0-77-32-119-31-43-86-43-55 0-86 43-31 43-31 119 0 76 31 118 31 43 86 43M282-575q-60 0-99-23-39-23-59-61-19-38-19-83h90q0 23 9 41 8 19 27 30 19 12 51 12 31 0 50-12 20-11 28-30 9-18 9-41h90q0 45-19 83-20 38-59 61-40 23-99 23"],
		"Ő": [725, "M363 12q-83 0-141-32-58-31-94-84-35-53-52-117-16-64-16-129 0-65 16-129 17-64 52-117 36-52 94-84 58-32 141-32 84 0 141 32 58 32 94 84 35 53 51 117 16 64 16 129 0 65-16 129-16 64-51 117-36 53-94 84-57 32-141 32M363-98q51 0 85-23 35-23 57-61 21-38 31-82 9-44 9-86 0-45-9-90-9-44-31-81-21-37-56-59-35-22-86-22-51 0-86 23-35 23-57 61-21 37-31 82-9 44-9 86 0 45 9 90 10 44 31 81 22 37 57 59 35 22 86 22M501-765h-110l142-156h146l-178 156M287-765h-109l142-156h145l-178 156"],
		"ő": [564, "M282 12q-107 0-168-71-62-72-62-196 0-82 28-142 28-60 80-93 52-33 122-33 71 0 123 33 51 32 79 92 28 60 28 143 0 82-28 142-28 60-79 93-52 32-123 32M282-94q56 0 87-43 31-42 31-118 0-77-32-119-31-43-86-43-55 0-86 43-31 43-31 119 0 76 31 118 31 43 86 43M420-576h-109l142-156h145l-178 156M207-576h-109l142-156h145l-178 156"],
		"Ŕ": [682, "M204 0h-116v-700h305q86 0 136 30 50 30 71 78 21 49 21 103 0 40-15 81-16 40-49 72-32 32-83 46l142 290h-130l-136-277h-146v277M204-592v207h191q40 0 64-15 24-15 34-38 10-24 10-50 0-24-10-48-9-23-33-40-23-16-65-16h-191M355-765h-109l142-156h145l-178 156"],
		"ŕ": [408, "M192 0h-112v-511h112v59q15-33 45-52 31-19 67-19 52 0 87 34l-15 103q-19-15-38-21-19-7-42-7-32 0-55 16-23 16-36 46-13 29-13 70v282M272-576h-109l142-156h145l-178 156"],
		"Ŗ": [682, "M204 0h-116v-700h305q86 0 136 30 50 30 71 78 21 49 21 103 0 40-15 81-16 40-49 72-32 32-83 46l142 290h-130l-136-277h-146v277M204-592v207h191q40 0 64-15 24-15 34-38 10-24 10-50 0-24-10-48-9-23-33-40-23-16-65-16h-191M327 271l-37-21q14-14 27-32 14-18 19-42-26-1-44-19-17-17-17-46 0-29 19-49 20-19 50-19 28 0 48 20 21 19 21 55 0 43-23 83-22 39-63 70"],
		"ŗ": [408, "M192 0h-112v-511h112v59q15-33 45-52 31-19 67-19 52 0 87 34l-15 103q-19-15-38-21-19-7-42-7-32 0-55 16-23 16-36 46-13 29-13 70v282M119 271l-37-21q14-14 27-32 14-18 19-42-26-1-44-19-17-17-17-46 0-29 19-49 20-19 50-19 28 0 48 20 21 19 21 55 0 43-23 83-22 39-63 70"],
		"Ř": [682, "M204 0h-116v-700h305q86 0 136 30 50 30 71 78 21 49 21 103 0 40-15 81-16 40-49 72-32 32-83 46l142 290h-130l-136-277h-146v277M204-592v207h191q40 0 64-15 24-15 34-38 10-24 10-50 0-24-10-48-9-23-33-40-23-16-65-16h-191M384-765h-106l-144-156h104l94 79 93-79h103l-144 156"],
		"ř": [408, "M192 0h-112v-511h112v59q15-33 45-52 31-19 67-19 52 0 87 34l-15 103q-19-15-38-21-19-7-42-7-32 0-55 16-23 16-36 46-13 29-13 70v282M302-576h-106l-144-156h104l94 79 93-79h103l-144 156"],
		"Ś": [609, "M308 12q-64 0-116-22-52-22-89-62-37-40-55-93l106-39q22 48 63 77 41 30 94 30 56 0 90-25 34-25 34-73 0-33-20-55-20-22-53-38-34-16-74-30-37-13-76-29-38-16-70-40-31-23-51-57-19-34-19-84 0-50 27-92 27-41 78-67 51-25 123-25 60 0 105 19 46 20 75 53 30 33 42 75l-104 34q-14-30-44-52-30-21-81-21-49 0-76 20-28 21-28 57 0 26 19 44 18 18 49 31 32 14 69 27 40 15 80 32 40 18 73 43 33 26 53 63 20 38 20 92 0 66-32 112-32 46-88 71-55 24-124 24M324-765h-109l142-156h145l-178 156"],
		"ś": [485, "M241 12q-57 0-110-25-53-24-85-66l75-64q26 28 59 44 33 16 65 16 40 0 62-15 22-14 22-40 0-16-10-29-10-13-35-26-25-13-69-30-86-31-122-68-36-37-36-92 0-63 50-101 50-39 130-39 54 0 100 21 47 21 80 60l-74 61q-46-46-108-46-34 0-54 12-20 13-20 34 0 21 23 37 24 17 86 38 57 19 93 43 37 23 53 54 17 30 17 70 0 71-51 111-51 40-141 40M261-576h-109l142-156h145l-178 156"],
		"Ŝ": [609, "M308 12q-64 0-116-22-52-22-89-62-37-40-55-93l106-39q22 48 63 77 41 30 94 30 56 0 90-25 34-25 34-73 0-33-20-55-20-22-53-38-34-16-74-30-37-13-76-29-38-16-70-40-31-23-51-57-19-34-19-84 0-50 27-92 27-41 78-67 51-25 123-25 60 0 105 19 46 20 75 53 30 33 42 75l-104 34q-14-30-44-52-30-21-81-21-49 0-76 20-28 21-28 57 0 26 19 44 18 18 49 31 32 14 69 27 40 15 80 32 40 18 73 43 33 26 53 63 20 38 20 92 0 66-32 112-32 46-88 71-55 24-124 24M208-765h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"ŝ": [485, "M241 12q-57 0-110-25-53-24-85-66l75-64q26 28 59 44 33 16 65 16 40 0 62-15 22-14 22-40 0-16-10-29-10-13-35-26-25-13-69-30-86-31-122-68-36-37-36-92 0-63 50-101 50-39 130-39 54 0 100 21 47 21 80 60l-74 61q-46-46-108-46-34 0-54 12-20 13-20 34 0 21 23 37 24 17 86 38 57 19 93 43 37 23 53 54 17 30 17 70 0 71-51 111-51 40-141 40M144-576h-103l145-156h105l144 156h-103l-94-79-94 79"],
		"Ş": [609, "M295 242q-38 0-64-12-25-12-40-30l53-39q6 9 16 13 10 4 24 4 22 0 36-12 13-11 13-31 0-18-14-30-15-11-38-11-12 0-23 2-10 3-18 9l-23-28 51-67q-41-5-76-20-52-22-89-62-37-40-55-93l106-39q22 48 63 77 41 30 94 30 56 0 90-25 34-25 34-73 0-33-20-55-20-22-53-38-34-16-74-30-37-13-76-29-38-16-70-40-31-23-51-57-19-34-19-84 0-50 27-92 27-41 78-67 51-25 123-25 60 0 105 19 46 20 75 53 30 33 42 75l-104 34q-14-30-44-52-30-21-81-21-49 0-76 20-28 21-28 57 0 26 19 44 18 18 49 31 32 14 69 27 40 15 80 32 40 18 73 43 33 26 53 63 20 38 20 92 0 66-32 112-32 46-87 71-46 20-100 23l-20 38q58 0 84 26 27 26 27 61 0 46-35 76-34 30-94 30"],
		"ş": [485, "M227 242q-38 0-63-12-26-12-41-30l54-39q6 9 15 13 10 4 24 4 23 0 36-12 14-11 14-31 0-18-15-30-14-11-38-11-12 0-22 2-10 3-19 9l-23-28 52-68q-36-6-70-22-53-24-85-66l75-64q26 28 59 44 33 16 65 16 40 0 62-15 22-14 22-40 0-16-10-29-10-13-35-26-25-13-69-30-86-31-122-68-36-37-36-92 0-63 50-101 50-39 130-39 54 0 100 21 47 21 80 60l-74 61q-46-46-108-46-34 0-54 12-20 13-20 34 0 21 23 37 24 17 86 38 57 19 93 43 37 23 53 54 17 30 17 70 0 71-51 111-44 35-117 39l-20 38q59 0 85 26 26 26 26 61 0 46-34 76-35 30-95 30"],
		"Š": [609, "M308 12q-64 0-116-22-52-22-89-62-37-40-55-93l106-39q22 48 63 77 41 30 94 30 56 0 90-25 34-25 34-73 0-33-20-55-20-22-53-38-34-16-74-30-37-13-76-29-38-16-70-40-31-23-51-57-19-34-19-84 0-50 27-92 27-41 78-67 51-25 123-25 60 0 105 19 46 20 75 53 30 33 42 75l-104 34q-14-30-44-52-30-21-81-21-49 0-76 20-28 21-28 57 0 26 19 44 18 18 49 31 32 14 69 27 40 15 80 32 40 18 73 43 33 26 53 63 20 38 20 92 0 66-32 112-32 46-88 71-55 24-124 24M353-765h-106l-144-156h104l94 79 93-79h103l-144 156"],
		"š": [485, "M241 12q-57 0-110-25-53-24-85-66l75-64q26 28 59 44 33 16 65 16 40 0 62-15 22-14 22-40 0-16-10-29-10-13-35-26-25-13-69-30-86-31-122-68-36-37-36-92 0-63 50-101 50-39 130-39 54 0 100 21 47 21 80 60l-74 61q-46-46-108-46-34 0-54 12-20 13-20 34 0 21 23 37 24 17 86 38 57 19 93 43 37 23 53 54 17 30 17 70 0 71-51 111-51 40-141 40M290-576h-106l-144-156h104l94 79 93-79h103l-144 156"],
		"Ţ": [596, "M356 0h-116v-589h-197v-111h510v111h-197v589M284 242q-38 0-63-12-26-12-41-30l54-39q6 9 15 13 10 4 24 4 23 0 36-12 14-11 14-31 0-18-15-30-14-11-38-11-12 0-22 2-10 3-19 9l-23-28 59-77h63l-26 49q59 0 85 26 26 26 26 61 0 46-34 76-35 30-95 30"],
		"ţ": [388, "M201 242q-38 0-63-12-26-12-41-30l54-39q6 9 15 13 10 4 24 4 23 0 36-12 14-11 14-31 0-18-15-30-14-11-38-11-12 0-22 2-10 3-19 9l-23-28 55-72q-24-8-39-26-30-33-30-96v-295h-77v-99h77v-157l112-54v211h119v99h-119v270q0 28 11 41 11 13 33 13 37 0 80-24l-13 101q-23 12-49 17-21 5-44 6l-20 37q59 0 85 26 26 26 26 61 0 46-34 76-35 30-95 30"],
		"Ť": [596, "M356 0h-116v-589h-197v-111h510v111h-197v589M350-765h-105l-144-156h103l94 79 94-79h103l-145 156"],
		"ť": [435, "M226 12q-58 0-87-33-30-33-30-96v-295h-77v-99h77v-157l112-54v211h119v99h-119v270q0 28 11 41 11 13 33 13 37 0 80-24l-13 101q-23 12-49 17-26 6-57 6M323-570l-35-26q9-19 16-54 7-36 11-80 4-44 4-89h105v8q0 77-26 135-25 59-75 106"],
		"Ŧ": [596, "M240-265h-117v-107h117v-217h-197v-111h510v111h-197v217h117v107h-117v265h-116v-265"],
		"ŧ": [388, "M226 12q-58 0-87-33-30-33-30-96v-90h-77v-101h77v-104h-77v-99h77v-157l112-54v211h119v99h-119v104h119v101h-119v65q0 28 11 41 11 13 33 13 37 0 80-24l-13 101q-23 12-49 17-26 6-57 6"],
		"Ũ": [704, "M352 12q-87 0-147-32-60-33-91-95-31-62-31-151v-434h116v434q0 84 36 126 36 42 117 42 52 0 86-18 34-17 51-54 17-37 17-96v-434h115v434q0 73-20 125-19 53-55 87-36 34-86 50-49 16-108 16M431-778q-28 0-52-8-23-9-44-18-17-9-34-15-17-6-35-6-18 0-32 10-14 10-15 33h-54q0-38 10-68 11-29 35-45 24-16 63-16 29 0 52 8 24 9 45 18 17 8 34 15 17 6 34 6 19 0 33-10 13-10 14-33h54q0 38-10 67-11 29-35 46-23 16-63 16"],
		"ũ": [582, "M257 12q-89 0-135-54-47-54-47-158v-311h112v289q0 65 24 96 25 32 74 32 53 0 79-32 26-31 26-94v-291h113v511h-113v-48q-23 30-57 45-33 15-76 15M364-589q-29 0-52-8-24-9-44-18-18-9-35-15-17-6-34-6-19 0-33 10-13 10-14 33h-55q0-38 11-68 11-29 34-45 24-16 64-16 28 0 52 8 24 9 44 18 18 8 35 15 17 6 34 6 19 0 32-10 14-10 15-33h54q0 38-11 67-10 29-34 46-24 16-63 16"],
		"Ū": [704, "M352 12q-87 0-147-32-60-33-91-95-31-62-31-151v-434h116v434q0 84 36 126 36 42 117 42 52 0 86-18 34-17 51-54 17-37 17-96v-434h115v434q0 73-20 125-19 53-55 87-36 34-86 50-49 16-108 16M517-783h-330v-92h330v92"],
		"ū": [582, "M257 12q-89 0-135-54-47-54-47-158v-311h112v289q0 65 24 96 25 32 74 32 53 0 79-32 26-31 26-94v-291h113v511h-113v-48q-23 30-57 45-33 15-76 15M450-594h-330v-92h330v92"],
		"Ŭ": [704, "M352 12q-87 0-147-32-60-33-91-95-31-62-31-151v-434h116v434q0 84 36 126 36 42 117 42 52 0 86-18 34-17 51-54 17-37 17-96v-434h115v434q0 73-20 125-19 53-55 87-36 34-86 50-49 16-108 16M351-764q-60 0-99-23-39-23-58-61-20-38-20-83h91q0 23 8 41 9 19 28 30 19 12 50 12 32 0 51-12 19-11 28-30 9-18 9-41h90q0 45-20 83-19 38-59 61-39 23-99 23"],
		"ŭ": [582, "M257 12q-89 0-135-54-47-54-47-158v-311h112v289q0 65 24 96 25 32 74 32 53 0 79-32 26-31 26-94v-291h113v511h-113v-48q-23 30-57 45-33 15-76 15M284-575q-60 0-99-23-39-23-58-61-20-38-20-83h91q0 23 8 41 9 19 28 30 19 12 50 12 32 0 51-12 19-11 28-30 9-18 9-41h90q0 45-20 83-19 38-59 61-39 23-99 23"],
		"Ů": [704, "M352 12q-87 0-147-32-60-33-91-95-31-62-31-151v-434h116v434q0 84 36 126 36 42 117 42 52 0 86-18 34-17 51-54 17-37 17-96v-434h115v434q0 73-20 125-19 53-55 87-36 34-86 50-49 16-108 16M352-742q-35 0-63-17-29-17-46-46-17-28-17-62 0-34 17-62 17-28 46-44 28-17 63-17 34 0 62 17 29 16 46 44 17 28 17 62 0 34-17 62-17 29-46 46-28 17-62 17M352-820q17 0 30-14 13-13 13-33 0-20-13-33-13-13-30-13-19 0-32 13-13 13-13 33 0 20 13 33 13 14 32 14"],
		"ů": [582, "M257 12q-89 0-135-54-47-54-47-158v-311h112v289q0 65 24 96 25 32 74 32 53 0 79-32 26-31 26-94v-291h113v511h-113v-48q-23 30-57 45-33 15-76 15M285-553q-35 0-63-17-29-17-46-46-17-28-17-62 0-34 17-62 17-28 46-44 28-17 63-17 34 0 62 17 29 16 46 44 17 28 17 62 0 34-17 62-17 29-46 46-28 17-62 17M285-631q17 0 30-14 13-13 13-33 0-20-13-33-13-13-30-13-19 0-32 13-13 13-13 33 0 20 13 33 13 14 32 14"],
		"Ű": [704, "M352 12q-87 0-147-32-60-33-91-95-31-62-31-151v-434h116v434q0 84 36 126 36 42 117 42 52 0 86-18 34-17 51-54 17-37 17-96v-434h115v434q0 73-20 125-19 53-55 87-36 34-86 50-49 16-108 16M490-765h-110l142-156h146l-178 156M276-765h-109l142-156h145l-178 156"],
		"ű": [582, "M257 12q-89 0-135-54-47-54-47-158v-311h112v289q0 65 24 96 25 32 74 32 53 0 79-32 26-31 26-94v-291h113v511h-113v-48q-23 30-57 45-33 15-76 15M423-576h-110l142-156h146l-178 156M209-576h-109l142-156h145l-178 156"],
		"Ų": [704, "M374 242q-52 0-86-29-33-28-33-77 0-39 23-70 23-31 63-54h-7q-49-1-94-17-45-16-79-47-36-34-57-87-21-53-21-127v-434h116v434q0 47 10 79 10 33 31 53 20 18 47 27 28 9 65 9 45 0 79-15 35-14 55-50 20-36 20-103v-434h115v434q0 78-20 130-21 51-56 83-36 31-82 50-40 17-66 38-25 21-38 45-12 23-12 46 0 26 13 37 13 11 30 11 15 0 26-6 11-6 18-14l53 39q-9 11-24 22-15 11-37 19-22 8-52 8"],
		"ų": [582, "M400 242q-53 0-86-29-34-28-34-77 0-45 30-79 29-34 80-57v-48q-23 31-57 45-33 15-76 15-38 0-71-11-33-11-57-34-25-26-40-67-14-41-14-100v-311h112v289q0 33 7 58 6 24 19 41 12 14 30 21 18 8 42 8 32 0 56-13 24-12 36-40 13-27 13-73v-291h113v511q-47 14-76 35-29 21-42 45-13 24-13 46 0 26 13 37 14 11 30 11 17 0 27-6 11-6 17-14l54 39q-10 10-25 21-15 12-37 20-22 8-51 8"],
		"Ŵ": [845, "M290 0h-103l-146-700h120l79 415q4 18 6 32 3 15 5 30 2-15 6-30 3-15 8-32l107-415h97l109 414q5 17 8 31 3 15 4 29 3-14 5-28 3-14 6-30l85-416h118l-151 700h-102l-119-439q-4-15-7-28-3-13-6-27-2 15-5 27-3 12-7 28l-117 439M327-765h-103l145-156h105l144 156h-103l-94-79-94 79"],
		"ŵ": [737, "M275 0h-100l-138-511h111l67 285q3 14 6 31 4 17 6 32 3-15 7-32 5-18 8-31l78-285h97l77 285q4 14 8 32 4 17 8 33 2-16 5-33 4-18 7-32l68-285h111l-139 511h-99l-76-271q-4-14-10-36-5-22-9-38-3 16-9 38-5 22-9 36l-75 271M276-576h-103l145-156h105l144 156h-103l-94-79-94 79"],
		"Ŷ": [670, "M393 0h-115v-274l-250-426h130l177 308 178-308h129l-249 425v275M242-765h-103l145-156h105l144 156h-103l-94-79-94 79"],
		"ŷ": [555, "M258 194h-115l77-204-190-501h114l117 315q5 12 9 24 4 12 7 25 4-13 8-25l8-24 117-315h116l-268 705M184-576h-104l145-156h105l144 156h-103l-93-79-94 79"],
		"Ÿ": [670, "M393 0h-115v-274l-250-426h130l177 308 178-308h129l-249 425v275M433-778q-28 0-47-18-19-19-19-47 0-28 19-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18M237-778q-28 0-47-18-18-19-18-47 0-28 18-46 19-19 47-19 28 0 46 19 19 18 19 46 0 28-19 47-18 18-46 18"],
		"Ź": [643, "M583 0h-530v-87l379-503h-357v-110h508v87l-379 504h379v109M363-765h-109l142-156h145l-178 156"],
		"ź": [531, "M466 0h-406v-84l263-327h-244v-100h388v82l-263 329h262v100M299-576h-109l142-156h145l-178 156"],
		"Ż": [643, "M583 0h-530v-87l379-503h-357v-110h508v87l-379 504h379v109M341-774q-28 0-48-20-20-20-20-48 0-28 20-47 20-19 48-19 29 0 48 19 19 19 19 47 0 28-19 48-19 20-48 20"],
		"ż": [531, "M466 0h-406v-84l263-327h-244v-100h388v82l-263 329h262v100M276-585q-28 0-48-20-20-20-20-48 0-28 20-47 20-19 48-19 29 0 48 19 19 19 19 47 0 28-19 48-19 20-48 20"],
		"Ž": [643, "M583 0h-530v-87l379-503h-357v-110h508v87l-379 504h379v109M392-765h-105l-144-156h103l94 79 94-79h103l-145 156"],
		"ž": [531, "M466 0h-406v-84l263-327h-244v-100h388v82l-263 329h262v100M328-576h-106l-144-156h104l94 79 93-79h103l-144 156"],
		"ſ": [320, "M197 0h-112v-592q0-48 18-74 17-26 45-36 27-10 57-10 30 0 56 6 26 6 50 19v92q-21-9-39-14-18-4-34-4-22 0-32 11-9 12-9 32v570"]
	},
	"mono": {
		"0": [600, "M300 10q-69 0-119-27-51-27-79-75-28-49-28-114v-318q0-66 28-114 27-48 78-75 51-27 120-27 70 0 121 27 50 27 78 75 27 48 27 114v318q0 65-28 114-28 48-78 75-51 27-120 27M300-83q56 0 90-34 33-34 33-89v-318q0-55-33-89-34-34-90-34-56 0-89 34-34 34-34 89v318q0 55 34 89 33 34 89 34M300-303q-28 0-45-18-18-18-18-47 0-28 18-45 17-18 45-18 28 0 46 18 17 17 17 45 0 29-17 47-18 18-46 18"],
		"1": [600, "M546 0h-459v-96h194v-540l-195 145v-117l167-122h136v634h157v96"],
		"2": [600, "M531 0h-446v-107l226-233q52-54 77-97 24-44 24-87 0-56-30-88-31-32-84-32-58 0-91 34-34 33-34 91h-108q2-68 31-117 29-50 81-77 52-27 122-27 67 0 117 26 50 26 77 73 27 47 27 111 0 65-33 127-34 62-110 138l-165 167h319v98"],
		"3": [600, "M291 10q-69 0-120-26-51-26-78-73-28-48-28-111h108q0 55 32 86 31 31 87 31 57 0 88-32 31-32 31-85v-54q0-56-31-86-31-31-88-31h-78v-102l170-162h-288v-95h398v102l-174 164q85 6 138 56 61 57 61 153v55q0 63-28 111-28 47-79 73-52 26-121 26"],
		"4": [600, "M507 0h-107v-152h-327v-162l284-416h120l-300 442v39h223v-171h107v420"],
		"5": [600, "M298 10q-95 0-154-48-59-49-66-131h107q5 40 34 62 29 22 80 22 57 0 87-30 29-31 29-86v-71q0-56-29-86-29-31-86-31-36 0-62 17-26 16-38 45h-107l5-403h398v98h-295l-2 227h2q8-29 34-48 37-27 99-27 89 0 139 55 49 54 49 153v71q0 97-59 154-59 57-165 57"],
		"6": [600, "M301 10q-72 0-126-30-54-30-84-84-30-55-30-126 0-54 17-108 16-55 47-105l178-287h120l-212 336 5 3q20-29 54-44 33-16 74-16 59 0 103 28 44 28 68 79 24 50 24 119 0 70-30 123-30 53-83 83-53 29-125 29M300-83q60 0 96-39 36-39 36-103 0-64-36-103-36-39-96-39-60 0-96 39-36 39-36 103 0 64 36 103 36 39 96 39"],
		"7": [600, "M286 0h-116l262-631h-255v107h-107v-206h469v104l-253 626"],
		"8": [600, "M300 10q-70 0-121-24-51-24-79-68-28-45-28-104 0-66 36-113 34-44 103-78-59-31-90-70-36-45-36-108 0-55 27-97 26-42 74-65 48-24 114-24 66 0 114 24 48 23 74 65 26 42 26 97 0 64-35 108-31 37-89 70 70 35 103 78 35 48 35 113 0 90-61 143-62 53-167 53M300-84q56 0 89-29 33-30 33-78 0-39-22-72-22-34-61-53l-39-18-41 19q-38 18-59 51-22 33-22 71 0 49 33 79 33 30 89 30M273-431l27 12 24-11q40-19 62-50 22-32 22-70 0-45-29-71-29-26-79-26-50 0-79 27-30 26-30 71 0 37 22 69 22 31 60 49"],
		"9": [600, "M297 0h-120l212-336-5-3q-20 29-53 45-34 15-75 15-59 0-103-28-44-28-68-79-24-51-24-119 0-71 30-123 30-53 84-82 53-30 124-30 72 0 126 30 54 30 84 84 30 54 30 126 0 53-16 108-17 55-48 105l-178 287M300-363q60 0 96-39 36-39 36-103 0-64-36-103-36-39-96-39-60 0-96 39-36 39-36 103 0 64 36 103 36 39 96 39"],
		" ": [600, ""],
		"!": [600, "M339-224h-78l-22-377v-129h122v129l-22 377M315 5h-30q-28 0-46-17-18-18-18-46 0-28 18-45 18-18 46-18h30q30 0 47 18 17 17 17 44 0 28-18 46-18 18-46 18"],
		"\"": [600, "M450-430h-88l-12-189v-111h112v111l-12 189M239-430h-88l-13-189v-111h112v111l-11 189"],
		"#": [600, "M160 0h-81l35-191h-83v-75h96l35-198h-98v-75h112l34-191h81l-35 191h150l34-191h81l-35 191h83v75h-96l-35 198h98v75h-112l-34 191h-81l35-191h-150l-34 191M243-464l-35 198h149l35-198h-149"],
		"$": [600, "M333 140h-61v-131q-96-8-151-61-55-54-56-141h107q0 43 27 71 26 27 73 34v-236l-23-6q-80-23-123-78-44-56-44-133 0-83 51-136 51-53 139-61v-132h61v131q88 8 140 61 52 52 53 136h-108q0-41-22-67-22-27-63-34v225l36 11q80 22 123 78 43 56 43 134 0 85-54 140-55 55-148 64v131M333-303v216q45-7 70-34 25-27 25-70 0-44-27-75-25-28-68-37M272-437v-206q-40 7-61 32-22 24-22 63 0 48 32 80 20 21 51 31"],
		"%": [600, "M88 0h-83l507-730h83l-507 730M444 5q-64 0-103-36-40-37-40-99v-65q0-62 40-98 39-37 103-37 63 0 103 37 39 36 39 98v65q0 62-39 99-40 36-103 36M444-68q60 0 60-62v-65q0-63-60-63-61 0-61 63v65q0 62 61 62M156-400q-63 0-102-36-40-36-40-99v-65q0-63 40-99 39-36 102-36 63 0 103 36 40 36 40 99v65q0 63-40 99-40 36-103 36M156-472q61 0 61-63v-65q0-63-61-63-29 0-44 16-16 15-16 47v65q0 32 16 48 15 15 44 15"],
		"&": [600, "M231 10q-86 0-134-47-48-47-48-130v-109q0-60 31-100 26-34 72-48-28-39-42-76-15-38-15-76 0-49 23-86 23-37 65-57 42-21 98-21 59 0 103 22 43 22 67 61 24 39 24 94h-104q0-27-11-46-11-20-31-30-20-10-48-10-25 0-44 10-20 9-30 27-10 17-10 42 0 24 12 53 11 29 31 57l155 216 63-116h108l-110 201 114 159h-112l-55-76q-72 86-172 86M239-82q31 0 60-19 28-19 48-53l-142-197q-26 6-38 26-13 19-13 49v109q0 40 23 63 22 22 62 22"],
		"'": [600, "M341-430h-88l-13-147v-153h112v153l-11 147"],
		"(": [600, "M485 12v108q-147-37-228-139-81-103-81-251v-180q0-97 38-176 37-79 107-134 69-56 164-80v104q-62 15-107 55-45 39-69 98-25 59-25 133v180q0 72 25 131 24 59 69 98 45 38 107 53"],
		")": [600, "M115 120v-108q62-15 107-53 45-39 70-98 24-59 24-131v-180q0-74-24-133-25-59-70-98-45-40-107-55v-104q96 24 165 80 69 55 107 134 37 79 37 176v180q0 148-81 251-81 102-228 139"],
		"*": [600, "M233-159l-47 69-82-58 47-68q14-20 34-40 20-20 41-37 20-18 36-30l-3-6q-20-1-46-3-27-3-54-8-27-5-49-13l-77-28 34-95 77 28q23 8 47 22 24 14 47 30 22 15 37 28l5-4q-5-20-12-46-8-27-13-55-5-29-5-54v-83h100v83q0 25-5 54-5 28-12 55-7 26-14 46l5 4q16-13 38-28 22-16 46-30 24-14 47-22l78-28 34 95-78 28q-21 8-48 13-27 5-53 8-27 2-47 3l-3 7q16 12 37 30 20 17 40 37 20 19 33 39l48 68-82 58-49-69q-13-19-25-45-12-26-21-51-10-26-16-45h-7q-5 19-15 45-10 25-22 51-12 26-26 45"],
		"+": [600, "M353-94h-106v-187h-185v-98h185v-187h106v187h185v98h-185v187"],
		",": [600, "M252 160h-94l80-311h144l-130 311"],
		"-": [600, "M460-281h-320v-98h320v98"],
		".": [600, "M300 10q-40 0-64-23-24-24-24-64 0-41 24-65 24-25 64-25 41 0 65 25 23 24 23 65 0 40-23 64-24 23-65 23"],
		"/": [600, "M180 110h-112l352-940h112l-352 940"],
		":": [600, "M300-401q-39 0-63-22-25-22-25-58 0-36 25-57 24-22 63-22 40 0 64 22 24 21 24 57 0 36-24 58-24 22-64 22M300 10q-39 0-63-22-25-22-25-57 0-37 25-58 24-22 63-22 40 0 64 22 24 21 24 58 0 35-24 57-24 22-64 22"],
		";": [600, "M257 160h-94l80-311h144l-130 311M310-401h-20q-35 0-57-22-22-23-22-58 0-34 23-56 22-23 56-23h20q34 0 57 23 22 22 22 56 0 35-22 58-22 22-57 22"],
		"<": [600, "M519-164v104l-438-213v-113l438-213v101l-299 143q-20 9-38 16-18 6-27 8 10 2 29 8 18 6 36 15l299 144"],
		"=": [600, "M516-403h-432v-97h432v97M516-160h-432v-97h432v97"],
		">": [600, "M519-273l-438 213v-102l299-143q20-9 38-15 18-6 27-8-10-2-28-8-19-7-37-16l-299-143v-104l438 213v113"],
		"?": [600, "M302-211h-100l-1-190h64q58 0 92-31 33-31 33-83 0-52-34-83-34-31-92-31h-136v-101h133q73 0 126 27 52 26 81 74 29 48 29 114 0 59-24 105-25 46-68 73-44 26-103 28v98M266 5h-29q-29 0-47-17-18-18-18-46 0-28 18-45 18-18 47-18h30q30 0 47 18 17 17 17 44 0 28-18 46-18 18-47 18"],
		"@": [600, "M395 180h-70q-87 0-151-35-65-36-100-101-35-66-35-154v-340q0-90 34-155 33-65 95-100 61-35 147-35 78 0 135 30 56 30 86 85 30 55 30 129v431h-83l3-55h-15q-6 24-26 40-30 25-78 25-64 0-98-40-35-41-35-118v-117q0-77 35-117 34-41 98-41 48 0 78 24 21 18 27 44h15l-13-69v-7q0-51-18-87-19-37-54-57-35-20-87-20-87 0-135 55-49 55-49 155v340q0 96 52 150 51 54 142 54h70v86M400-125q38 0 56-22 18-23 18-73v-111q0-44-18-65-19-22-56-22-37 0-55 22-19 22-19 66v117q0 46 19 67 18 21 55 21"],
		"A": [600, "M153 0h-110l186-730h142l186 730h-109l-44-185h-207l-44 185M267-486l-50 212h166l-50-211q-13-56-21-97-9-42-12-57-3 15-11 57-8 41-22 96"],
		"B": [600, "M314 0h-229v-730h215q104 0 163 50 59 50 59 138 0 50-21 87-22 36-60 56-18 9-39 14 25 5 47 16 42 22 66 64 24 42 24 100 0 62-27 109-28 46-78 71-51 25-120 25M190-334v241h115q58 0 92-31 34-31 34-86 0-56-34-90-34-34-92-34h-115M190-637v213h109q54 0 85-29 31-29 31-78 0-49-31-77-31-29-84-29h-110"],
		"C": [600, "M304 10q-68 0-118-25-51-26-78-74-28-49-28-114v-324q0-66 28-114 27-48 78-73 50-26 118-26 68 0 118 26 50 26 78 74 27 47 27 113h-108q0-57-30-87-30-30-85-30-55 0-85 30-31 30-31 86v325q0 56 31 87 30 30 85 30 55 0 85-30 30-31 30-87h108q0 65-27 113-28 48-78 74-50 26-118 26"],
		"D": [600, "M287 0h-204v-730h204q72 0 125 28 53 27 83 77 29 50 29 118v283q0 67-29 118-30 51-83 79-53 27-125 27M191-632v534h96q60 0 95-33 34-34 34-93v-283q0-58-34-91-35-34-95-34h-96"],
		"E": [600, "M523 0h-429v-730h429v96h-323v207h288v95h-288v236h323v96"],
		"F": [600, "M195 0h-107v-731h441v100h-336v218h310v100h-308v313"],
		"G": [600, "M304 10q-68 0-118-25-51-26-78-74-28-49-28-114v-324q0-66 28-114 27-48 78-73 50-26 118-26 68 0 118 26 50 26 78 74 27 47 27 113h-108q0-57-30-87-30-30-85-30-55 0-85 30-31 30-31 86v325q0 56 31 87 30 31 85 31 55 0 85-31 30-31 30-87v-82h-136v-95h244v177q0 65-27 113-28 48-78 74-50 26-118 26"],
		"H": [600, "M193 0h-108v-730h108v302h214v-302h108v730h-108v-328h-214v328"],
		"I": [600, "M502 0h-404v-96h147v-538h-147v-96h404v96h-147v538h147v96"],
		"J": [600, "M270 10q-108 0-170-60-62-60-62-163h107q0 61 33 95 33 33 92 33 59 0 92-33 33-34 33-94v-419h-172v-99h279v518q0 103-62 163-63 59-170 59"],
		"K": [600, "M192 0h-108v-730h108v304h97l149-304h118l-172 350 180 380h-121l-156-329h-95v329"],
		"L": [600, "M536 0h-427v-730h108v631h319v99"],
		"M": [600, "M168 0h-102v-730h133l73 234q11 33 19 64 8 30 11 45 4-15 12-45 7-31 17-64l70-234h133v730h-102v-246q0-47 3-104 2-58 7-116 5-59 10-112 5-54 9-94l-108 355h-104l-110-355q5 39 10 91 5 51 9 109 4 58 7 117 3 58 3 109v246"],
		"N": [600, "M181 0h-100v-730h136l213 607q-2-29-5-69-3-40-4-83-2-43-2-78v-377h100v730h-136l-212-607q2 26 5 65 2 39 4 81 1 42 1 78v383"],
		"O": [600, "M300 10q-68 0-117-25-50-26-76-74-27-49-27-114v-324q0-66 27-114 26-48 76-73 49-26 117-26 68 0 118 26 49 25 76 73 26 48 26 113v325q0 65-26 114-27 48-76 74-50 25-118 25M300-86q55 0 84-30 28-31 28-87v-324q0-57-28-87-29-30-84-30-54 0-83 30-29 30-29 87v324q0 56 29 87 29 30 83 30"],
		"P": [600, "M192 0h-108v-730h239q71 0 124 27 52 27 81 77 28 49 28 116 0 66-29 116-29 50-81 77-52 27-123 27h-131v290M192-633v246h131q56 0 90-33 33-34 33-90 0-57-33-90-34-33-90-33h-131"],
		"Q": [600, "M535 180h-120l-103-170q-5 0-12 0-68 0-119-27-51-27-79-75-28-49-28-114v-318q0-66 28-114 28-48 79-75 51-27 119-27 69 0 120 27 50 27 78 75 28 48 28 114v318q0 66-28 116-29 50-82 75l119 195M300-85q55 0 87-33 31-33 31-88v-318q0-56-31-88-32-33-87-33-54 0-86 33-32 32-32 88v318q0 55 32 88 31 33 86 33"],
		"R": [600, "M192 0h-108v-730h229q69 0 120 27 51 26 80 74 28 48 28 113 0 73-37 127-38 53-102 75l149 314h-123l-133-300h-103v300M192-634v239h121q54 0 86-32 32-33 32-87 0-56-32-88-32-32-86-32h-121"],
		"S": [600, "M303 10q-74 0-127-24-53-25-82-70-29-46-29-109h107q0 50 35 79 35 28 97 28 58 0 91-28 33-28 33-77 0-41-22-71-23-30-65-41l-92-27q-80-23-123-78-44-56-44-133 0-60 27-105 27-45 77-70 50-25 118-25 100 0 161 54 60 54 61 145h-108q0-48-30-75-31-28-86-28-53 0-83 26-30 25-30 71 0 41 23 71 22 30 64 42l93 28q80 22 123 78 43 56 43 134 0 61-29 108-29 46-81 72-52 25-122 25"],
		"T": [600, "M354 0h-108v-631h-195v-100h498v100h-195v631"],
		"U": [600, "M300 10q-105 0-162-57-57-58-57-157v-526h108v526q0 55 28 87 27 32 83 32 55 0 83-32 28-32 28-87v-526h108v526q0 99-57 157-57 57-162 57"],
		"V": [600, "M371 0h-143l-185-730h111l117 486q11 43 20 86 8 42 12 66 4-24 12-66 7-43 18-87l116-485h108l-186 730"],
		"W": [600, "M226 0h-126l-79-730h97l49 524q2 20 4 44 1 24 3 47 1 23 1 40 2-17 4-40 2-23 5-47 2-24 5-44l63-524h100l59 524q2 20 5 44 2 24 5 47 3 23 4 40 1-17 3-40 1-23 3-47 2-24 4-44l50-524h94l-82 730h-125l-59-531q-2-21-4-44-2-24-4-46-2-23-4-38-1 15-3 38-2 22-4 46-2 23-5 44l-63 531"],
		"X": [600, "M152 0h-118l206-372-194-358h122l102 199 18 38q9 19 14 29 4-10 13-29l18-38 104-199h117l-194 354 206 376h-122l-113-216q-10-19-19-38-9-20-14-31-4 11-13 30l-18 38-115 217"],
		"Y": [600, "M354 0h-108v-269l-217-461h112l129 276q13 27 21 51 8 23 11 36 2-13 11-36 8-24 20-51l126-276h112l-217 461v269"],
		"Z": [600, "M518 0h-436v-105l311-526h-305v-99h420v105l-311 526h321v99"],
		"[": [600, "M457 110h-262v-940h262v98h-155v744h155v98"],
		"\\": [600, "M532 110h-113l-352-940h113l352 940"],
		"]": [600, "M405 110h-262v-98h155v-744h-155v-98h262v940"],
		"^": [600, "M173-340h-99l176-390h102l174 390h-99l-102-244q-8-21-14-39-6-19-9-29-3 10-9 29-7 18-16 39l-104 244"],
		"_": [600, "M540 119h-480v-94h480v94"],
		"`": [600, "M400-645h-112l-116-140h120l108 140"],
		"a": [600, "M245 10q-86 0-135-44-50-45-50-122 0-78 53-122 52-45 144-45h153v-51q0-45-28-70-28-25-79-25-45 0-75 20-30 19-35 51h-106q9-74 69-118 59-44 150-44 98 0 155 50 57 49 57 134v376h-105v-101h-1q-7 46-45 75-46 36-122 36M277-73q58 0 96-29 37-30 37-76v-72h-151q-42 0-66 23-25 23-25 63 0 42 29 67 29 24 80 24"],
		"b": [600, "M339 10q-68 0-108-38-32-29-38-77h-2v105h-107v-730h108v157l-3 128h4q6-48 39-78 40-37 107-37 83 0 133 56 50 56 50 152v155q0 95-50 151-50 56-133 56M302-84q53 0 83-30 30-31 30-89v-144q0-58-30-88-30-31-83-31-51 0-80 32-30 31-30 87v144q0 56 30 88 29 31 80 31"],
		"c": [600, "M304 10q-68 0-119-25-52-26-79-74-28-49-28-114v-144q0-66 28-114 27-48 79-73 51-26 119-26 99 0 159 52 60 52 63 142h-108q-3-47-33-73-30-26-81-26-55 0-87 31-32 30-32 86v145q0 56 32 87 32 31 87 31 51 0 81-26 30-26 33-73h108q-3 90-63 142-60 52-159 52"],
		"d": [600, "M261 10q-83 0-133-56-50-56-50-151v-155q0-96 50-152 50-56 133-56 68 0 108 37 32 30 38 78h4l-3-128v-157h108v730h-107v-105h-2q-6 48-38 77-40 38-108 38M298-84q51 0 81-31 29-32 29-88v-144q0-56-29-87-30-32-81-32-53 0-83 31-30 30-30 88v144q0 58 30 89 30 30 83 30"],
		"e": [600, "M300 10q-67 0-117-26-51-27-78-75-27-48-27-112v-144q0-65 27-112 27-48 78-74 50-27 117-27 68 0 118 27 50 26 77 74 27 47 27 112v98h-340v46q0 61 31 93 30 32 88 32 47 0 76-16 29-17 36-49h107q-12 70-72 112-60 41-148 41M182-322l236-1v-25q0-60-30-93-30-33-88-33-57 0-87 33-31 33-31 94v25"],
		"f": [600, "M320 0h-107v-394h-156v-98h156v-89q0-69 44-109 44-40 120-40h161v96h-159q-28 0-43 14-16 14-16 40v88h218v98h-218v394"],
		"g": [600, "M326 180h-170v-93h169q42 0 63-20 20-20 20-59v-55l2-102h-2q-5 49-38 79-40 36-107 36-85 0-134-56-49-56-49-151v-112q0-95 49-151 49-56 134-56 67 0 107 36 32 31 38 79h1l-1-105h107v560q0 79-50 125-50 45-139 45M298-127q51 0 81-31 29-32 29-88v-101q0-56-29-87-30-32-81-32-53 0-81 31-29 30-29 88v101q0 57 29 88 28 31 81 31"],
		"h": [600, "M192 0h-108v-730h108v180l-1 105h2q6-48 37-78 39-37 108-37 82 0 131 53 49 52 49 141v366h-108v-354q0-54-29-84-29-30-79-30-51 0-80 32-30 31-30 89v347"],
		"i": [600, "M556 0h-475v-98h193v-354h-168v-98h273v452h177v98M316-645q-35 0-56-18-21-19-21-50 0-32 21-50 21-19 56-19 35 0 56 19 21 18 21 50 0 31-21 50-21 18-56 18"],
		"j": [600, "M225 180h-141v-100h138q55 0 86-30 31-30 31-85v-416h-225v-99h333v516q0 99-60 157-60 57-162 57M388-645q-35 0-56-18-21-19-21-50 0-32 21-50 21-19 56-19 35 0 56 19 21 18 21 50 0 31-21 50-21 18-56 18"],
		"k": [600, "M195 0h-108v-730h108v401h97l146-221h122l-175 264 178 286h-124l-147-236h-97v236"],
		"l": [600, "M554 0h-175q-51 0-89-20-38-21-59-59-22-38-22-88v-465h-180v-98h288v563q0 32 18 51 18 18 49 18h170v98"],
		"m": [600, "M156 0h-97v-550h90v70h6q5-32 24-53 25-27 67-27 45 0 70 35 13 19 19 45h4q5-32 25-53 25-27 68-27 51 0 80 39 29 38 29 102v419h-96v-416q0-31-13-48-14-17-39-17-25 0-38 17-14 16-14 47v417h-81v-416q0-32-14-48-14-17-40-17-25 0-37 17-13 16-13 47v417"],
		"n": [600, "M192 0h-108v-550h107v105h2q6-48 37-78 39-37 108-37 82 0 131 53 49 52 49 141v366h-108v-354q0-54-29-83-29-29-79-29-51 0-80 31-30 30-30 88v347"],
		"o": [600, "M300 9q-68 0-118-26-50-26-77-74-27-48-27-113v-142q0-66 27-113 27-48 77-74 50-26 118-26 68 0 118 26 50 26 77 74 27 47 27 113v142q0 65-27 113-27 48-77 74-50 26-118 26M300-86q55 0 85-30 30-31 30-88v-142q0-58-30-88-30-30-85-30-54 0-84 30-31 30-31 88v142q0 57 31 88 30 30 84 30"],
		"p": [600, "M192 180h-108v-730h107v105h2q6-48 39-78 40-37 108-37 83 0 133 56 49 55 49 151v155q0 64-22 111-23 46-63 72-41 25-97 25-67 0-108-38-33-29-39-77h-4l3 128v157M303-84q53 0 83-30 29-31 29-89v-144q0-58-29-88-30-31-83-31-51 0-81 32-30 31-30 87v144q0 56 30 88 30 31 81 31"],
		"q": [600, "M516 180h-108v-157l3-128h-4q-6 48-38 77-40 38-108 38-83 0-132-56-49-56-49-152v-155q0-96 49-151 49-56 132-56 68 0 108 37 32 30 38 78h2v-105h107v730M298-84q51 0 81-31 29-32 29-88v-144q0-56-29-87-30-32-81-32-53 0-81 31-29 30-29 88v144q0 58 29 89 28 30 81 30"],
		"r": [600, "M210 0h-108v-550h104v102q10-40 32-67 39-45 116-45 88 0 140 55 51 54 51 149v37h-111v-28q0-59-29-90-30-32-83-32-53 0-82 32-30 32-30 90v347"],
		"s": [600, "M324 9h-43q-59 0-103-19-45-19-70-52-26-34-30-80h108q4 27 29 44 25 16 66 16h43q49 0 74-20 25-20 25-53 0-32-22-50-23-19-67-25l-71-11q-88-14-129-50-42-37-42-109 0-76 50-117 49-42 146-42h38q86 0 138 40 51 39 58 105h-108q-4-24-26-39-23-15-62-15h-38q-47 0-68 18-22 17-22 51 0 30 19 45 19 15 59 21l73 12q93 13 137 52 43 38 43 111 0 79-51 123-52 44-154 44"],
		"t": [600, "M514 0h-154q-75 0-117-41-42-41-42-114v-297h-152v-98h152v-155h108v155h215v98h-215v297q0 57 55 57h150v98"],
		"u": [600, "M299 10q-99 0-158-57-59-58-59-157v-346h108v346q0 57 29 89 29 31 80 31 52 0 82-31 29-32 29-89v-346h108v346q0 99-59 157-60 57-160 57"],
		"v": [600, "M371 0h-142l-182-550h110l113 352q11 31 20 63 8 31 12 49 5-18 14-49 8-32 17-63l111-352h109l-182 550"],
		"w": [600, "M228 0h-115l-85-550h91l51 363q4 25 8 56 3 30 5 50 2-20 7-50 4-30 8-56l57-363h91l56 363q4 26 9 57 4 30 6 50 2-21 7-51 4-31 8-56l52-363h88l-88 550h-114l-54-359q-4-28-9-59-5-32-7-51-3 19-7 50l-9 60-56 359"],
		"x": [600, "M166 0h-123l193-284-181-266h124l97 152q7 12 14 26 7 13 11 22 3-9 10-22 7-14 14-26l97-152h124l-181 267 192 283h-124l-107-165q-7-12-14-27-7-15-11-24-4 9-11 24-8 15-16 27l-108 165"],
		"y": [600, "M286 180h-114l79-212-205-518h119l115 310q7 20 14 48 7 28 12 46 4-18 11-46 7-28 14-48l108-310h115l-268 730"],
		"z": [600, "M516 0h-432v-102l297-352h-288v-96h412v102l-301 352h312v96"],
		"{": [600, "M518 110h-57q-57 0-99-20-43-21-65-59-23-39-19-92l10-159q2-46-17-68-19-23-75-23h-114v-98h114q56 0 75-22 19-22 17-69l-10-160q-3-53 19-91 22-39 64-59 42-20 100-20h57v98h-48q-41 0-64 19-23 19-21 59l10 160q4 62-33 99-27 27-72 35 44 7 72 34 37 38 33 100l-10 160q-1 38 22 58 22 20 63 20h48v98"],
		"|": [600, "M354 110h-108v-940h108v940"],
		"}": [600, "M139 110h-57v-98h48q41 0 64-20 23-20 21-58l-10-160q-4-62 34-100 27-27 71-34-45-8-72-35-37-37-33-99l10-160q2-40-20-59-23-19-65-19h-48v-98h57q58 0 100 20 42 20 65 59 22 38 18 91l-10 160q-2 47 18 69 19 22 74 22h114v98h-114q-55 0-74 23-20 22-18 68l10 159q4 53-18 92-23 38-65 59-42 20-100 20"],
		"~": [600, "M153-255h-95v-74q0-61 38-97 37-36 99-36 39 0 66 13 26 13 45 33 18 20 33 40 14 20 30 34 15 13 35 13 21 0 32-13 11-13 11-37v-71h95v74q0 60-37 97-37 36-100 36-39 0-65-13-27-13-45-33-19-20-33-40-15-20-30-33-16-14-36-14-21 0-32 13-11 12-11 37v71"],
		"¡": [600, "M361 180h-122v-135l22-372h78l22 372v135M311-430h-22q-31 0-49-17-19-18-19-47 0-28 19-45 18-17 49-17h22q31 0 50 17 18 16 18 45 0 29-18 47-19 17-50 17"],
		"¢": [600, "M339 140h-61v-131q-52-4-93-25-52-25-79-73-28-49-28-114v-144q0-66 28-114 27-48 79-74 41-20 93-24v-131h61v132q75 8 124 50 60 52 63 142h-108q-3-47-33-73-19-16-46-22v372q27-6 46-22 30-26 33-73h108q-3 90-63 142-49 42-124 50v132M278-87v-376q-37 6-61 28-32 31-32 87v145q0 56 32 87 24 23 61 29"],
		"£": [600, "M535 0h-460v-118q24-16 49-40 25-24 43-50 17-27 17-52 0-21-3-39h-109v-92h71q-14-22-29-43-16-23-27-51-11-28-11-66 0-56 28-99 27-43 77-66 50-24 119-24 67 0 117 24 49 23 77 67 27 44 29 105h-111q-1-45-32-73-31-28-82-28-53 0-83 27-30 27-30 73 0 30 11 52 10 21 25 42 15 20 30 44 5 8 9 16h175v92h-149q1 14 1 30 0 43-19 78-20 34-48 58-28 24-55 35h370v98"],
		"¤": [600, "M560-177l-66 65-87-87q-22 14-49 21-27 7-57 7-30 0-57-7-28-7-51-21l-85 85-64-64 83-84q-15-23-23-51-9-29-9-60 0-31 9-59 8-28 24-52l-86-86 65-65 88 88q23-14 50-21 26-7 56-7 62 0 110 30l84-84 63 63-83 84q15 23 23 51 7 28 7 58 0 30-8 59-8 28-23 51l86 86M301-248q35 0 63-16 27-17 43-45 16-28 16-64 0-36-16-64-16-28-43-44-28-17-63-17-35 0-63 17-28 16-44 44-17 28-17 64 0 36 17 64 16 28 44 45 28 16 63 16"],
		"¥": [600, "M246-267h-186v-84h147l-178-379h112l129 276q13 27 21 51 8 23 11 36 2-13 11-36 8-24 20-51l126-276h112l-178 379h147v84h-186v69h186v84h-186v114h-108v-114h-186v-84h186v-69"],
		"¦": [600, "M354-450h-108v-380h108v380M354 110h-108v-380h108v380"],
		"§": [600, "M315 154h-30q-59 0-105-19-47-19-76-53-29-35-37-83h112q8 30 37 48 29 18 69 18h30q53 0 82-22 28-22 28-58 0-33-23-54-24-21-71-31l-93-19q-73-15-117-59-44-44-44-103 0-57 37-96 36-39 95-44v-7q-28-2-58-17-30-16-50-48-21-32-21-82 0-76 55-120 54-45 153-45h30q85 0 142 40 56 40 66 107h-112q-6-25-32-41-27-16-64-16h-30q-49 0-75 20-26 20-26 54 0 30 23 51 22 21 65 31l94 20q76 16 119 60 43 43 43 104 0 58-36 97-37 38-100 39v7q30 2 62 19 32 17 54 49 22 32 22 83 0 78-57 124-58 46-161 46M255-205l70 13q30 6 52-6 22-12 35-38 12-26 12-60 0-34-21-59-21-26-55-33l-69-14q-28-6-50 6-22 12-33 37-12 25-12 58 0 37 20 63 20 26 51 33"],
		"¨": [600, "M414-645q-31 0-49-18-19-19-19-50 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 50-19 18-51 18M186-645q-32 0-50-18-19-19-19-50 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 50-19 18-50 18"],
		"©": [600, "M300-110q-76 0-133-30-58-30-90-84-32-54-32-126v-150q0-72 32-126 32-54 90-84 57-30 133-30 77 0 134 30 57 30 89 84 32 54 32 126v150q0 72-32 126-32 54-89 84-57 30-134 30M300-160q60 0 105-23 45-24 70-67 25-43 25-100v-150q0-57-25-99-25-43-70-67-45-24-105-24-60 0-105 24-45 24-70 67-25 42-25 99v150q0 57 25 100 25 43 70 67 45 23 105 23M305-245q-57 0-92-32-36-33-36-86v-124q0-53 36-85 35-33 92-33 57 0 92 33 35 32 35 85h-71q0-26-15-41-16-16-41-16-26 0-41 16-16 15-16 41v124q0 26 16 42 15 15 41 15 25 0 41-15 15-16 15-42h71q0 53-35 86-35 32-92 32"],
		"ª": [600, "M423-455h-56v-55h-3q-10 28-35 44-25 16-58 16-45 0-72-23-27-24-27-64 0-39 29-62 29-23 79-23h84v-28q0-20-16-32-16-12-43-12-24 0-40 10-16 10-19 25h-59q6-38 38-59 31-22 80-22 54 0 86 24 32 24 32 66v195M364-555v-24h-84q-23 0-36 11-13 11-13 31 0 20 16 32 15 12 40 12 36 0 57-17 20-17 20-45"],
		"«": [600, "M574-40h-120l-190-240 190-240h120l-194 238 194 242M336-40h-120l-190-240 190-240h120l-194 238 194 242"],
		"¬": [600, "M530-196h-104v-132h-356v-97h460v229"],
		"®": [600, "M300-110q-76 0-133-30-58-30-90-84-32-54-32-126v-150q0-72 32-126 32-54 90-84 57-30 133-30 77 0 134 30 57 30 89 84 32 54 32 126v150q0 72-32 126-32 54-89 84-57 30-134 30M300-160q60 0 105-23 45-24 70-67 25-43 25-100v-150q0-57-25-99-25-43-70-67-45-24-105-24-60 0-105 24-45 24-70 67-25 42-25 99v150q0 57 25 100 25 43 70 67 45 23 105 23M430-250h-70l-57-139h-50v139h-66v-350h117q55 0 88 29 32 29 32 77 0 49-32 77-12 10-27 16l65 151M253-547v104h51q25 0 39-14 14-14 14-38 0-24-14-38-14-14-39-14h-51"],
		"¯": [600, "M466-666h-332v-85h332v85"],
		"°": [600, "M300-450q-67 0-108-40-42-40-42-105 0-65 42-105 41-40 108-40 68 0 109 40 41 40 41 105 0 65-41 105-41 40-109 40M299-505q39 0 63-25 24-25 24-65 0-41-24-66-24-25-63-25-38 0-61 25-24 25-24 66 0 40 24 65 23 25 61 25"],
		"±": [600, "M531 0h-462v-82h179v-203h-184v-97h184v-188h107v188h184v97h-184v203h176v82"],
		"²": [600, "M459-405h-297v-90l166-120q21-15 33-36 12-22 12-44 0-36-20-56-21-20-54-20-33 0-53 20-20 20-20 56h-78q2-67 44-106 41-39 107-39 70 0 110 39 40 39 40 104 0 36-21 73-22 36-60 62l-123 87h214v70"],
		"³": [600, "M284-395q-69 0-111-38-42-39-42-103h77q0 33 21 53 20 19 55 19 34 0 54-19 19-20 19-54 0-34-19-53-19-20-53-20h-30v-67l89-84h-183v-70h248v82l-86 81q44 7 74 34 39 36 39 97 0 65-41 104-42 38-111 38"],
		"´": [600, "M312-645h-109l106-140h116l-113 140"],
		"µ": [600, "M186 180h-103v-730h107v350q0 56 27 86 26 30 82 30 57 0 84-30 27-30 27-86v-350h107v350q0 98-54 154-55 56-152 56-47 0-79-13-32-13-50-32-19-20-24-37h-6q1 0 6 15 5 14 9 34 4 19 6 36l13 167"],
		"¶": [600, "M339 180h-88v-490q-85 0-137-47-53-47-53-123v-80q0-77 53-123 52-47 137-47h88v910M512 180h-88v-910h88v910"],
		"·": [600, "M300-258q-40 0-64-23-24-24-24-64 0-41 24-65 24-25 64-25 41 0 65 25 23 24 23 65 0 40-23 64-24 23-65 23"],
		"¸": [600, "M293 210h-92v-60h73q22 0 36-11 14-12 14-25 0-19-28-32-28-13-80-13l35-92h62l-21 59q28 3 58 13 29 10 49 29 20 18 20 46 0 35-34 61-35 25-92 25"],
		"¹": [600, "M464-405h-312v-70h132v-286l-123 88v-85l98-72h102v355h103v70"],
		"º": [600, "M300-446q-55 0-88-31-33-31-33-79v-71q0-49 33-79 33-30 88-30 55 0 88 30 33 30 33 79v71q0 48-33 79-33 31-88 31M300-495q28 0 45-17 17-17 17-44v-71q0-27-17-44-17-17-45-17-28 0-45 17-17 17-17 44v71q0 27 17 44 17 17 45 17"],
		"»": [600, "M384-40h-120l192-241-192-239h120l190 240-190 240M146-40h-120l192-241-192-239h120l190 240-190 240"],
		"¼": [600, "M286-405h-254v-57h117v-222q-5 8-14 19-10 11-21 21l-62 52v-79l72-59h94v268h95v3l135-271h68l-364 730h-68l202-405M543 0h-69v-67h-172v-86l126-172h78l-135 186v16h103v-85h69v208"],
		"½": [600, "M286-405h-254v-57h117v-222q-5 7-14 19-10 11-21 20l-62 52v-78l72-59h94v268h96l134-268h68l-364 730h-68l202-405M574 0h-260v-71l126-73q31-17 46-35 15-18 15-38 0-26-16-41-17-16-43-16-27 0-43 16-17 16-17 42h-68q1-51 37-82 35-32 91-32 57 0 92 30 35 30 35 79 0 33-22 62-23 29-67 53l-82 46v10q11-2 31-4 20-3 39-3h106v57"],
		"¾": [600, "M152 0h-68l364-730h68l-364 730M154-400q-59 0-95-29-36-29-36-76h69q0 22 17 36 17 13 45 13 28 0 45-14 16-14 16-36 0-23-16-37-17-14-44-14h-30v-60l76-59h-154v-54h221v57l-82 64q38 5 65 27 33 29 33 76 0 47-35 77-36 29-95 29M543 0h-69v-67h-172v-86l126-172h78l-135 186v16h103v-85h69v208"],
		"¿": [600, "M471 170h-134q-72 0-125-26-53-26-82-73-29-47-29-111 0-58 25-103 24-45 68-70 44-26 102-28v-98h100l2 190h-65q-57 0-90 29-34 29-34 80 0 51 34 80 33 29 91 29h137v101M360-429h-23q-31 0-49-18-19-18-19-46 0-29 19-45 19-17 49-17h23q30 0 49 17 19 16 19 45 0 28-19 46-19 18-49 18"],
		"À": [600, "M153 0h-110l186-730h142l186 730h-109l-44-185h-207l-44 185M267-486l-50 212h166l-50-211q-13-56-21-97-9-42-12-57-3 15-11 57-8 41-22 96M370-810h-112l-116-140h120l108 140"],
		"Á": [600, "M153 0h-110l186-730h142l186 730h-109l-44-185h-207l-44 185M267-486l-50 212h166l-50-211q-13-56-21-97-9-42-12-57-3 15-11 57-8 41-22 96M342-810h-109l106-140h116l-113 140"],
		"Â": [600, "M153 0h-110l186-730h142l186 730h-109l-44-185h-207l-44 185M267-486l-50 212h166l-50-211q-13-56-21-97-9-42-12-57-3 15-11 57-8 41-22 96M223-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Ã": [600, "M153 0h-110l186-730h142l186 730h-109l-44-185h-207l-44 185M267-486l-50 212h166l-50-211q-13-56-21-97-9-42-12-57-3 15-11 57-8 41-22 96M370-811q-31 0-50-10-19-10-32-23-13-13-25-23-12-11-28-11-13 0-21 9-9 9-9 26v27h-71v-31q0-47 27-74 26-28 69-28 31 0 50 10 19 10 32 23 13 13 25 24 12 10 28 10 14 0 22-8 8-9 8-25v-29h71v31q0 47-26 75-26 27-70 27"],
		"Ä": [600, "M153 0h-110l186-730h142l186 730h-109l-44-185h-207l-44 185M267-486l-50 212h166l-50-211q-13-56-21-97-9-42-12-57-3 15-11 57-8 41-22 96M414-813q-31 0-49-18-19-18-19-49 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 49-19 18-51 18M186-813q-32 0-50-18-19-18-19-49 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 49-19 18-50 18"],
		"Å": [600, "M153 0h-110l186-730h142l186 730h-109l-44-185h-207l-44 185M267-486l-50 212h166l-50-211q-13-56-21-97-9-42-12-57-3 15-11 57-8 41-22 96M300-762q-57 0-91-32-35-33-35-86 0-53 35-85 34-33 91-33 57 0 92 33 34 32 34 85 0 53-34 86-35 32-92 32M300-820q27 0 44-16 16-17 16-44 0-27-16-44-17-17-44-17-27 0-43 17-17 17-17 44 0 27 17 44 16 16 43 16"],
		"Æ": [600, "M128 0h-107l143-730h409v95h-177v210h152v97h-152v233h177v95h-274v-192h-136l-35 192M245-635l-67 359h121v-359h-54"],
		"Ç": [600, "M299 210h-92v-60h73q23 0 37-11 14-12 14-25 0-19-28-32-29-13-80-13l24-64q-33-6-61-21-51-25-78-73-28-49-28-114v-324q0-66 28-114 27-48 78-73 50-26 118-26 68 0 118 26 50 26 78 74 27 47 27 113h-108q0-57-30-87-30-30-85-30-55 0-85 30-31 30-31 86v325q0 56 31 87 30 30 85 30 55 0 85-30 30-31 30-87h108q0 65-27 113-28 48-78 74-49 25-114 26l-9 26q27 3 57 13 29 10 49 29 20 18 20 46 0 35-34 61-35 25-92 25"],
		"È": [600, "M523 0h-429v-730h429v96h-323v207h288v95h-288v236h323v96M390-810h-112l-116-140h120l108 140"],
		"É": [600, "M523 0h-429v-730h429v96h-323v207h288v95h-288v236h323v96M362-810h-109l106-140h116l-113 140"],
		"Ê": [600, "M523 0h-429v-730h429v96h-323v207h288v95h-288v236h323v96M243-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Ë": [600, "M523 0h-429v-730h429v96h-323v207h288v95h-288v236h323v96M434-813q-31 0-49-18-19-18-19-49 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 49-19 18-51 18M206-813q-32 0-50-18-19-18-19-49 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 49-19 18-50 18"],
		"Ì": [600, "M502 0h-404v-96h147v-538h-147v-96h404v96h-147v538h147v96M370-810h-112l-116-140h120l108 140"],
		"Í": [600, "M502 0h-404v-96h147v-538h-147v-96h404v96h-147v538h147v96M342-810h-109l106-140h116l-113 140"],
		"Î": [600, "M502 0h-404v-96h147v-538h-147v-96h404v96h-147v538h147v96M223-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Ï": [600, "M502 0h-404v-96h147v-538h-147v-96h404v96h-147v538h147v96M414-813q-31 0-49-18-19-18-19-49 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 49-19 18-51 18M186-813q-32 0-50-18-19-18-19-49 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 49-19 18-50 18"],
		"Ð": [600, "M83-332h-73v-81h73v-317h204q72 0 125 28 53 27 83 77 29 50 29 118v283q0 67-29 118-30 51-83 79-53 27-125 27h-204v-332M191-332v234h96q60 0 95-33 34-34 34-93v-283q0-58-34-91-35-34-95-34h-96v219h99v81h-99"],
		"Ñ": [600, "M181 0h-100v-730h136l213 607q-2-29-5-69-3-40-4-83-2-43-2-78v-377h100v730h-136l-212-607q2 26 5 65 2 39 4 81 1 42 1 78v383M370-811q-31 0-50-10-19-10-32-23-13-13-25-23-12-11-28-11-13 0-21 9-9 9-9 26v27h-71v-31q0-47 27-74 26-28 69-28 31 0 50 10 19 10 32 23 13 13 25 24 12 10 28 10 14 0 22-8 8-9 8-25v-29h71v31q0 47-26 75-26 27-70 27"],
		"Ò": [600, "M300 10q-68 0-117-25-50-26-76-74-27-49-27-114v-324q0-66 27-114 26-48 76-73 49-26 117-26 68 0 118 26 49 25 76 73 26 48 26 113v325q0 65-26 114-27 48-76 74-50 25-118 25M300-86q55 0 84-30 28-31 28-87v-324q0-57-28-87-29-30-84-30-54 0-83 30-29 30-29 87v324q0 56 29 87 29 30 83 30M370-810h-112l-116-140h120l108 140"],
		"Ó": [600, "M300 10q-68 0-117-25-50-26-76-74-27-49-27-114v-324q0-66 27-114 26-48 76-73 49-26 117-26 68 0 118 26 49 25 76 73 26 48 26 113v325q0 65-26 114-27 48-76 74-50 25-118 25M300-86q55 0 84-30 28-31 28-87v-324q0-57-28-87-29-30-84-30-54 0-83 30-29 30-29 87v324q0 56 29 87 29 30 83 30M342-810h-109l106-140h116l-113 140"],
		"Ô": [600, "M300 10q-68 0-117-25-50-26-76-74-27-49-27-114v-324q0-66 27-114 26-48 76-73 49-26 117-26 68 0 118 26 49 25 76 73 26 48 26 113v325q0 65-26 114-27 48-76 74-50 25-118 25M300-86q55 0 84-30 28-31 28-87v-324q0-57-28-87-29-30-84-30-54 0-83 30-29 30-29 87v324q0 56 29 87 29 30 83 30M223-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Õ": [600, "M300 10q-68 0-117-25-50-26-76-74-27-49-27-114v-324q0-66 27-114 26-48 76-73 49-26 117-26 68 0 118 26 49 25 76 73 26 48 26 113v325q0 65-26 114-27 48-76 74-50 25-118 25M300-86q55 0 84-30 28-31 28-87v-324q0-57-28-87-29-30-84-30-54 0-83 30-29 30-29 87v324q0 56 29 87 29 30 83 30M370-811q-31 0-50-10-19-10-32-23-13-13-25-23-12-11-28-11-13 0-21 9-9 9-9 26v27h-71v-31q0-47 27-74 26-28 69-28 31 0 50 10 19 10 32 23 13 13 25 24 12 10 28 10 14 0 22-8 8-9 8-25v-29h71v31q0 47-26 75-26 27-70 27"],
		"Ö": [600, "M300 10q-68 0-117-25-50-26-76-74-27-49-27-114v-324q0-66 27-114 26-48 76-73 49-26 117-26 68 0 118 26 49 25 76 73 26 48 26 113v325q0 65-26 114-27 48-76 74-50 25-118 25M300-86q55 0 84-30 28-31 28-87v-324q0-57-28-87-29-30-84-30-54 0-83 30-29 30-29 87v324q0 56 29 87 29 30 83 30M414-813q-31 0-49-18-19-18-19-49 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 49-19 18-51 18M186-813q-32 0-50-18-19-18-19-49 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 49-19 18-50 18"],
		"×": [600, "M299-261l-136 136-66-67 134-135-134-136 66-66 136 135 137-138 67 67-138 138 136 135-68 67-134-136"],
		"Ø": [600, "M123 40h-94l76-133q-25-47-25-110v-324q0-66 27-114 26-48 76-73 49-26 117-26 68 0 118 25 15 9 28 19l31-54h94l-70 124q19 43 19 98v325q0 65-26 114-27 48-76 74-50 25-118 25-68 0-117-26-12-5-21-12l-39 68M186-527v290l208-366q-4-6-9-11-30-30-85-30-54 0-84 30-30 30-30 87M300-86q55 0 85-30 29-31 29-87v-270l-201 354q2 1 3 2 30 31 84 31"],
		"Ù": [600, "M300 10q-105 0-162-57-57-58-57-157v-526h108v526q0 55 28 87 27 32 83 32 55 0 83-32 28-32 28-87v-526h108v526q0 99-57 157-57 57-162 57M370-810h-112l-116-140h120l108 140"],
		"Ú": [600, "M300 10q-105 0-162-57-57-58-57-157v-526h108v526q0 55 28 87 27 32 83 32 55 0 83-32 28-32 28-87v-526h108v526q0 99-57 157-57 57-162 57M342-810h-109l106-140h116l-113 140"],
		"Û": [600, "M300 10q-105 0-162-57-57-58-57-157v-526h108v526q0 55 28 87 27 32 83 32 55 0 83-32 28-32 28-87v-526h108v526q0 99-57 157-57 57-162 57M223-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Ü": [600, "M300 10q-105 0-162-57-57-58-57-157v-526h108v526q0 55 28 87 27 32 83 32 55 0 83-32 28-32 28-87v-526h108v526q0 99-57 157-57 57-162 57M414-813q-31 0-49-18-19-18-19-49 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 49-19 18-51 18M186-813q-32 0-50-18-19-18-19-49 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 49-19 18-50 18"],
		"Ý": [600, "M354 0h-108v-269l-217-461h112l129 276q13 27 21 51 8 23 11 36 2-13 11-36 8-24 20-51l126-276h112l-217 461v269M342-810h-109l106-140h116l-113 140"],
		"Þ": [600, "M192 0h-108v-730h108v146h143q68 0 118 25 49 25 76 71 27 46 27 108 0 94-60 149-60 55-161 55h-143v176M192-491v222h136q56 0 87-30 31-30 31-81 0-52-31-81-32-30-87-30h-136"],
		"ß": [600, "M186 0h-104v-529q0-63 28-111 27-48 76-74 49-26 115-26 67 0 118 23 50 22 78 64 28 42 28 102 0 50-22 89-22 38-62 59-16 8-33 13 20 6 38 15 44 23 69 66 24 42 24 101 0 61-28 108-28 47-78 74-51 26-119 26h-62v-95h54q56 0 89-32 32-33 32-87 0-54-32-85-33-31-89-31h-45v-87h43q51 0 81-32 29-32 29-81 0-54-30-84-31-31-83-31-53 0-84 31-31 31-31 85v529"],
		"à": [600, "M245 10q-86 0-135-44-50-45-50-122 0-78 53-122 52-45 144-45h153v-51q0-45-28-70-28-25-79-25-45 0-75 20-30 19-35 51h-106q9-74 69-118 59-44 150-44 98 0 155 50 57 49 57 134v376h-105v-101h-1q-7 46-45 75-46 36-122 36M277-73q58 0 96-29 37-30 37-76v-72h-151q-42 0-66 23-25 23-25 63 0 42 29 67 29 24 80 24M375-645h-112l-116-140h120l108 140"],
		"á": [600, "M245 10q-86 0-135-44-50-45-50-122 0-78 53-122 52-45 144-45h153v-51q0-45-28-70-28-25-79-25-45 0-75 20-30 19-35 51h-106q9-74 69-118 59-44 150-44 98 0 155 50 57 49 57 134v376h-105v-101h-1q-7 46-45 75-46 36-122 36M277-73q58 0 96-29 37-30 37-76v-72h-151q-42 0-66 23-25 23-25 63 0 42 29 67 29 24 80 24M347-645h-109l106-140h116l-113 140"],
		"â": [600, "M245 10q-86 0-135-44-50-45-50-122 0-78 53-122 52-45 144-45h153v-51q0-45-28-70-28-25-79-25-45 0-75 20-30 19-35 51h-106q9-74 69-118 59-44 150-44 98 0 155 50 57 49 57 134v376h-105v-101h-1q-7 46-45 75-46 36-122 36M277-73q58 0 96-29 37-30 37-76v-72h-151q-42 0-66 23-25 23-25 63 0 42 29 67 29 24 80 24M228-645h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"ã": [600, "M245 10q-86 0-135-44-50-45-50-122 0-78 53-122 52-45 144-45h153v-51q0-45-28-70-28-25-79-25-45 0-75 20-30 19-35 51h-106q9-74 69-118 59-44 150-44 98 0 155 50 57 49 57 134v376h-105v-101h-1q-7 46-45 75-46 36-122 36M277-73q58 0 96-29 37-30 37-76v-72h-151q-42 0-66 23-25 23-25 63 0 42 29 67 29 24 80 24M375-646q-31 0-50-10-19-10-32-23-13-13-25-23-12-11-28-11-13 0-21 9-9 9-9 26v27h-71v-31q0-47 27-74 26-28 69-28 31 0 50 10 19 10 32 23 13 13 25 24 12 10 28 10 14 0 22-8 8-9 8-25v-29h71v31q0 47-26 75-26 27-70 27"],
		"ä": [600, "M245 10q-86 0-135-44-50-45-50-122 0-78 53-122 52-45 144-45h153v-51q0-45-28-70-28-25-79-25-45 0-75 20-30 19-35 51h-106q9-74 69-118 59-44 150-44 98 0 155 50 57 49 57 134v376h-105v-101h-1q-7 46-45 75-46 36-122 36M277-73q58 0 96-29 37-30 37-76v-72h-151q-42 0-66 23-25 23-25 63 0 42 29 67 29 24 80 24M419-645q-31 0-49-18-19-19-19-50 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 50-19 18-51 18M191-645q-32 0-50-18-19-19-19-50 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 50-19 18-50 18"],
		"å": [600, "M245 10q-86 0-135-44-50-45-50-122 0-78 53-122 52-45 144-45h153v-51q0-45-28-70-28-25-79-25-45 0-75 20-30 19-35 51h-106q9-74 69-118 59-44 150-44 98 0 155 50 57 49 57 134v376h-105v-101h-1q-7 46-45 75-46 36-122 36M277-73q58 0 96-29 37-30 37-76v-72h-151q-42 0-66 23-25 23-25 63 0 42 29 67 29 24 80 24M305-605q-57 0-91-32-35-33-35-86 0-53 35-85 34-33 91-33 57 0 92 33 34 32 34 85 0 53-34 86-35 32-92 32M305-663q27 0 44-16 16-17 16-44 0-28-16-44-17-17-44-17-27 0-43 17-17 16-17 44 0 27 17 44 16 16 43 16"],
		"æ": [600, "M171 10q-62 0-99-39-37-39-37-104v-57q0-62 43-99 42-37 114-37h64v-76q0-39-14-57-15-18-46-18-26 0-42 17-17 17-17 46h-94q0-66 38-106 38-40 99-40 39 0 65 13 25 12 39 31 13 18 16 35h5q3-17 16-35 12-19 37-31 25-13 62-13 67 0 106 43 39 42 39 114v149h-218v107q0 33 17 54 17 20 44 20 29 0 46-16 17-16 17-44h94q0 64-40 104-40 39-105 39-37 0-62-12-25-13-37-31-13-19-16-36h-5q-3 17-18 36-15 18-42 31-27 12-69 12M193-73q28 0 46-20 17-21 17-54v-107h-63q-29 0-45 17-16 17-16 47v57q0 28 17 44 16 16 44 16M347-403v77h124v-77q0-34-16-54-17-20-47-20-28 0-44 20-17 20-17 54"],
		"ç": [600, "M297 210h-93v-60h73q23 0 37-11 14-12 14-25 0-19-28-32-29-13-80-13l25-64q-33-7-60-21-52-25-79-73-28-49-28-114v-144q0-66 28-114 27-48 79-73 51-26 119-26 99 0 159 52 60 52 63 142h-108q-3-47-33-73-30-26-81-26-55 0-87 31-32 30-32 86v145q0 56 32 87 32 31 87 31 51 0 81-26 30-26 33-73h108q-3 90-63 142-60 52-158 52l-9 26q28 3 57 13 29 10 50 29 20 18 20 46 0 35-35 61-35 25-91 25"],
		"è": [600, "M300 10q-67 0-117-26-51-27-78-75-27-48-27-112v-144q0-65 27-112 27-48 78-74 50-27 117-27 68 0 118 27 50 26 77 74 27 47 27 112v98h-340v46q0 61 31 93 30 32 88 32 47 0 76-16 29-17 36-49h107q-12 70-72 112-60 41-148 41M182-322l236-1v-25q0-60-30-93-30-33-88-33-57 0-87 33-31 33-31 94v25M370-645h-112l-116-140h120l108 140"],
		"é": [600, "M300 10q-67 0-117-26-51-27-78-75-27-48-27-112v-144q0-65 27-112 27-48 78-74 50-27 117-27 68 0 118 27 50 26 77 74 27 47 27 112v98h-340v46q0 61 31 93 30 32 88 32 47 0 76-16 29-17 36-49h107q-12 70-72 112-60 41-148 41M182-322l236-1v-25q0-60-30-93-30-33-88-33-57 0-87 33-31 33-31 94v25M342-645h-109l106-140h116l-113 140"],
		"ê": [600, "M300 10q-67 0-117-26-51-27-78-75-27-48-27-112v-144q0-65 27-112 27-48 78-74 50-27 117-27 68 0 118 27 50 26 77 74 27 47 27 112v98h-340v46q0 61 31 93 30 32 88 32 47 0 76-16 29-17 36-49h107q-12 70-72 112-60 41-148 41M182-322l236-1v-25q0-60-30-93-30-33-88-33-57 0-87 33-31 33-31 94v25M223-645h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"ë": [600, "M300 10q-67 0-117-26-51-27-78-75-27-48-27-112v-144q0-65 27-112 27-48 78-74 50-27 117-27 68 0 118 27 50 26 77 74 27 47 27 112v98h-340v46q0 61 31 93 30 32 88 32 47 0 76-16 29-17 36-49h107q-12 70-72 112-60 41-148 41M182-322l236-1v-25q0-60-30-93-30-33-88-33-57 0-87 33-31 33-31 94v25M414-645q-31 0-49-18-19-19-19-50 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 50-19 18-51 18M186-645q-32 0-50-18-19-19-19-50 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 50-19 18-50 18"],
		"ì": [600, "M556 0h-475v-98h193v-354h-168v-98h273v452h177v98M386-645h-112l-116-140h120l108 140"],
		"í": [600, "M556 0h-475v-98h193v-354h-168v-98h273v452h177v98M358-645h-109l106-140h116l-113 140"],
		"î": [600, "M556 0h-475v-98h193v-354h-168v-98h273v452h177v98M239-645h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"ï": [600, "M556 0h-475v-98h193v-354h-168v-98h273v452h177v98M430-645q-31 0-49-18-19-19-19-50 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 50-19 18-51 18M202-645q-32 0-50-18-19-19-19-50 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 50-19 18-50 18"],
		"ð": [600, "M299 7q-71 0-125-28-54-29-83-80-30-52-30-120 0-67 26-116 26-50 74-77 47-28 109-28 30 0 55 10 24 10 42 25 17 15 25 28h12q-3-8-19-34-16-27-49-70l-62-84-160 70v-88l111-49-71-96h123l41 57 153-66v88l-105 45 71 100q49 69 76 140 26 70 26 135 0 72-30 126-30 53-83 83-54 29-127 29M299-86q60 0 96-37 36-37 36-98 0-41-16-71-17-30-46-47-30-17-70-17-58 0-94 38-36 37-36 97 0 61 36 98 36 37 94 37"],
		"ñ": [600, "M192 0h-108v-550h107v105h2q6-48 37-78 39-37 108-37 82 0 131 53 49 52 49 141v366h-108v-354q0-54-29-83-29-29-79-29-51 0-80 31-30 30-30 88v347M375-646q-31 0-50-10-19-10-32-23-13-13-25-23-12-11-28-11-13 0-21 9-9 9-9 26v27h-71v-31q0-47 27-74 26-28 69-28 31 0 50 10 19 10 32 23 13 13 25 24 12 10 28 10 14 0 22-8 8-9 8-25v-29h71v31q0 47-26 75-26 27-70 27"],
		"ò": [600, "M300 9q-68 0-118-26-50-26-77-74-27-48-27-113v-142q0-66 27-113 27-48 77-74 50-26 118-26 68 0 118 26 50 26 77 74 27 47 27 113v142q0 65-27 113-27 48-77 74-50 26-118 26M300-86q55 0 85-30 30-31 30-88v-142q0-58-30-88-30-30-85-30-54 0-84 30-31 30-31 88v142q0 57 31 88 30 30 84 30M370-645h-112l-116-140h120l108 140"],
		"ó": [600, "M300 9q-68 0-118-26-50-26-77-74-27-48-27-113v-142q0-66 27-113 27-48 77-74 50-26 118-26 68 0 118 26 50 26 77 74 27 47 27 113v142q0 65-27 113-27 48-77 74-50 26-118 26M300-86q55 0 85-30 30-31 30-88v-142q0-58-30-88-30-30-85-30-54 0-84 30-31 30-31 88v142q0 57 31 88 30 30 84 30M342-645h-109l106-140h116l-113 140"],
		"ô": [600, "M300 9q-68 0-118-26-50-26-77-74-27-48-27-113v-142q0-66 27-113 27-48 77-74 50-26 118-26 68 0 118 26 50 26 77 74 27 47 27 113v142q0 65-27 113-27 48-77 74-50 26-118 26M300-86q55 0 85-30 30-31 30-88v-142q0-58-30-88-30-30-85-30-54 0-84 30-31 30-31 88v142q0 57 31 88 30 30 84 30M223-645h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"õ": [600, "M300 9q-68 0-118-26-50-26-77-74-27-48-27-113v-142q0-66 27-113 27-48 77-74 50-26 118-26 68 0 118 26 50 26 77 74 27 47 27 113v142q0 65-27 113-27 48-77 74-50 26-118 26M300-86q55 0 85-30 30-31 30-88v-142q0-58-30-88-30-30-85-30-54 0-84 30-31 30-31 88v142q0 57 31 88 30 30 84 30M370-646q-31 0-50-10-19-10-32-23-13-13-25-23-12-11-28-11-13 0-21 9-9 9-9 26v27h-71v-31q0-47 27-74 26-28 69-28 31 0 50 10 19 10 32 23 13 13 25 24 12 10 28 10 14 0 22-8 8-9 8-25v-29h71v31q0 47-26 75-26 27-70 27"],
		"ö": [600, "M300 9q-68 0-118-26-50-26-77-74-27-48-27-113v-142q0-66 27-113 27-48 77-74 50-26 118-26 68 0 118 26 50 26 77 74 27 47 27 113v142q0 65-27 113-27 48-77 74-50 26-118 26M300-86q55 0 85-30 30-31 30-88v-142q0-58-30-88-30-30-85-30-54 0-84 30-31 30-31 88v142q0 57 31 88 30 30 84 30M414-645q-31 0-49-18-19-19-19-50 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 50-19 18-51 18M186-645q-32 0-50-18-19-19-19-50 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 50-19 18-50 18"],
		"÷": [600, "M500-285h-400v-94h400v94M311-78h-22q-31 0-49-16-19-17-19-46 0-28 19-46 18-18 49-18h22q31 0 50 18 18 18 18 46 0 29-18 46-19 16-50 16M311-460h-22q-31 0-49-16-19-17-19-46 0-29 19-46 18-18 49-18h22q31 0 50 18 18 17 18 46 0 28-18 45-19 17-50 17"],
		"ø": [600, "M129 30h-97l79-112q-2-4-4-8-27-48-27-113v-144q0-66 27-114 26-48 76-73 49-26 117-26 68 0 118 25 4 3 9 6l43-61h98l-82 116q4 6 8 13 26 48 26 113v145q0 65-26 114-27 48-76 74-50 25-118 25-68 0-117-26-8-4-16-8l-38 54M300-85q56 0 88-31 31-32 31-87v-144q0-16-2-29l-192 270q29 21 75 21M182-183l188-265q-28-17-70-17-56 0-87 31-32 31-32 87v144q0 11 1 20"],
		"ù": [600, "M299 10q-99 0-158-57-59-58-59-157v-346h108v346q0 57 29 89 29 31 80 31 52 0 82-31 29-32 29-89v-346h108v346q0 99-59 157-60 57-160 57M370-645h-112l-116-140h120l108 140"],
		"ú": [600, "M299 10q-99 0-158-57-59-58-59-157v-346h108v346q0 57 29 89 29 31 80 31 52 0 82-31 29-32 29-89v-346h108v346q0 99-59 157-60 57-160 57M342-645h-109l106-140h116l-113 140"],
		"û": [600, "M299 10q-99 0-158-57-59-58-59-157v-346h108v346q0 57 29 89 29 31 80 31 52 0 82-31 29-32 29-89v-346h108v346q0 99-59 157-60 57-160 57M223-645h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"ü": [600, "M299 10q-99 0-158-57-59-58-59-157v-346h108v346q0 57 29 89 29 31 80 31 52 0 82-31 29-32 29-89v-346h108v346q0 99-59 157-60 57-160 57M414-645q-31 0-49-18-19-19-19-50 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 50-19 18-51 18M186-645q-32 0-50-18-19-19-19-50 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 50-19 18-50 18"],
		"ý": [600, "M286 180h-114l79-212-205-518h119l115 310q7 20 14 48 7 28 12 46 4-18 11-46 7-28 14-48l108-310h115l-268 730M342-645h-109l106-140h116l-113 140"],
		"þ": [600, "M187 170h-106v-900h108v157l-3 128h3q6-48 39-78 41-37 108-37 83 0 133 56 50 56 50 152v155q0 95-50 151-50 56-133 56-68 0-108-38-33-29-39-77h-2v275M299-84q52 0 82-30 30-31 30-89v-144q0-58-30-88-30-31-82-31-51 0-80 32-30 31-30 87v144q0 56 30 88 29 31 80 31"],
		"ÿ": [600, "M286 180h-114l79-212-205-518h119l115 310q7 20 14 48 7 28 12 46 4-18 11-46 7-28 14-48l108-310h115l-268 730M414-645q-31 0-49-18-19-19-19-50 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 50-19 18-51 18M186-645q-32 0-50-18-19-19-19-50 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 50-19 18-50 18"],
		"Ă": [600, "M153 0h-110l186-730h142l186 730h-109l-44-185h-207l-44 185M267-486l-50 212h166l-50-211q-13-56-21-97-9-42-12-57-3 15-11 57-8 41-22 96M300-804q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"ı": [600, "M556 0h-475v-98h193v-354h-168v-98h273v452h177v98"],
		"Œ": [600, "M189 8q-47 0-81-23-35-23-53-66-18-44-18-103v-363q0-61 18-104 18-43 53-66 34-23 81-23 35 0 59 15 23 14 36 35 12 20 15 40h5v-80h272v95h-172v211h147v95h-147v234h172v95h-272v-82h-5q-3 19-15 40-13 21-36 36-24 14-59 14M222-85q38 0 59-26 21-27 21-73v-363q0-47-21-73-21-27-59-27-37 0-58 27-22 26-22 73v363q0 45 22 72 21 27 58 27"],
		"œ": [600, "M180 10q-66 0-105-43-40-43-40-114v-256q0-72 40-114 39-43 105-43 39 0 65 13 25 12 38 31 13 18 14 35h6q2-17 15-35 12-19 38-31 25-13 64-13 66 0 106 43 39 42 39 114v153h-218v103q0 34 17 54 16 20 44 20 25 0 42-15 16-16 19-41h94q-7 63-45 101-39 38-98 38-39 0-64-12-26-13-38-31-13-19-15-36h-6q-1 17-14 36-13 18-38 31-26 12-65 12M192-73q28 0 45-20 16-20 16-54v-256q0-34-16-54-17-20-45-20-29 0-46 20-17 20-17 54v256q0 34 17 54 17 20 46 20M347-403v78h124v-78q0-34-17-54-17-20-46-20-28 0-44 20-17 20-17 54"],
		"–": [600, "M521-281h-442v-98h442v98"],
		"—": [600, "M600-281h-600v-98h600v98"],
		"‘": [600, "M353-775h94l-80 311h-144l130-311"],
		"’": [600, "M247-465h-94l80-311h144l-130 311"],
		"“": [600, "M447-465h-145l130-311h95l-80 311M208-465h-145l130-311h95l-80 311"],
		"”": [600, "M407-465h-95l80-311h145l-130 311M168-465h-95l80-311h145l-130 311"],
		"…": [600, "M490 10q-24 0-39-16-15-16-15-42v-67q0-26 15-42 15-16 39-16 25 0 40 16 14 16 14 42v67q0 26-14 42-15 16-40 16M110 10q-24 0-39-16-15-16-15-42v-67q0-26 15-42 15-16 39-16 25 0 40 16 14 16 14 42v67q0 26-14 42-15 16-40 16M300 10q-24 0-39-16-15-16-15-42v-67q0-26 15-42 15-16 39-16 25 0 40 16 14 16 14 42v67q0 26-14 42-15 16-40 16"],
		"•": [600, "M300-241q-54 0-89-35-35-35-35-89 0-55 35-89 35-35 89-35 55 0 90 35 34 34 34 89 0 54-34 89-35 35-90 35"],
		"↑": [600, "M345 0h-90v-520q0-22 2-44 2-23 3-36h-10q-10 15-55 54l-185 158v-105l291-247 289 246v105l-186-158q-22-19-35-33-14-14-19-20h-10q2 13 4 36 1 22 1 44v520"],
		"Ā": [600, "M153 0h-110l186-730h142l186 730h-109l-44-185h-207l-44 185M267-486l-50 212h166l-50-211q-13-56-21-97-9-42-12-57-3 15-11 57-8 41-22 96M466-834h-332v-85h332v85"],
		"ā": [600, "M245 10q-86 0-135-44-50-45-50-122 0-78 53-122 52-45 144-45h153v-51q0-45-28-70-28-25-79-25-45 0-75 20-30 19-35 51h-106q9-74 69-118 59-44 150-44 98 0 155 50 57 49 57 134v376h-105v-101h-1q-7 46-45 75-46 36-122 36M277-73q58 0 96-29 37-30 37-76v-72h-151q-42 0-66 23-25 23-25 63 0 42 29 67 29 24 80 24M471-666h-332v-85h332v85"],
		"ă": [600, "M245 10q-86 0-135-44-50-45-50-122 0-78 53-122 52-45 144-45h153v-51q0-45-28-70-28-25-79-25-45 0-75 20-30 19-35 51h-106q9-74 69-118 59-44 150-44 98 0 155 50 57 49 57 134v376h-105v-101h-1q-7 46-45 75-46 36-122 36M277-73q58 0 96-29 37-30 37-76v-72h-151q-42 0-66 23-25 23-25 63 0 42 29 67 29 24 80 24M305-639q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"Ą": [600, "M581 210h-87q-57 0-91-28-34-28-34-71 0-30 23-61 19-26 56-51l-44-184h-207l-44 185h-110l186-730h142l186 730h-28l-6 5q-29 25-43 46-14 20-14 39 0 20 14 33 14 13 38 13h63v74M267-486l-50 212h166l-50-211q-13-56-21-97-9-42-12-57-3 15-11 57-8 41-22 96"],
		"ą": [600, "M570 210h-87q-57 0-91-28-34-28-34-71 0-30 23-61 18-26 54-50h-22v-101h-1q-7 46-45 75-46 36-122 36-86 0-135-44-50-45-50-122 0-78 53-122 52-45 144-45h153v-51q0-45-28-70-28-25-79-25-45 0-75 20-30 19-35 51h-106q9-74 69-118 59-44 150-44 98 0 155 50 57 49 57 134v376q-34 29-48 50-15 21-15 40 0 20 14 33 14 13 38 13h63v74M277-73q58 0 96-29 37-30 37-76v-72h-151q-42 0-66 23-25 23-25 63 0 43 29 67 29 24 80 24"],
		"Ć": [600, "M304 10q-68 0-118-25-51-26-78-74-28-49-28-114v-324q0-66 28-114 27-48 78-73 50-26 118-26 68 0 118 26 50 26 78 74 27 47 27 113h-108q0-57-30-87-30-30-85-30-55 0-85 30-31 30-31 86v325q0 56 31 87 30 30 85 30 55 0 85-30 30-31 30-87h108q0 65-27 113-28 48-78 74-50 26-118 26M347-810h-109l106-140h116l-113 140"],
		"ć": [600, "M304 10q-68 0-119-25-52-26-79-74-28-49-28-114v-144q0-66 28-114 27-48 79-73 51-26 119-26 99 0 159 52 60 52 63 142h-108q-3-47-33-73-30-26-81-26-55 0-87 31-32 30-32 86v145q0 56 32 87 32 31 87 31 51 0 81-26 30-26 33-73h108q-3 90-63 142-60 52-159 52M346-645h-109l106-140h116l-113 140"],
		"Ĉ": [600, "M304 10q-68 0-118-25-51-26-78-74-28-49-28-114v-324q0-66 28-114 27-48 78-73 50-26 118-26 68 0 118 26 50 26 78 74 27 47 27 113h-108q0-57-30-87-30-30-85-30-55 0-85 30-31 30-31 86v325q0 56 31 87 30 30 85 30 55 0 85-30 30-31 30-87h108q0 65-27 113-28 48-78 74-50 26-118 26M228-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"ĉ": [600, "M304 10q-68 0-119-25-52-26-79-74-28-49-28-114v-144q0-66 28-114 27-48 79-73 51-26 119-26 99 0 159 52 60 52 63 142h-108q-3-47-33-73-30-26-81-26-55 0-87 31-32 30-32 86v145q0 56 32 87 32 31 87 31 51 0 81-26 30-26 33-73h108q-3 90-63 142-60 52-159 52M223-645h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Ċ": [600, "M304 10q-68 0-118-25-51-26-78-74-28-49-28-114v-324q0-66 28-114 27-48 78-73 50-26 118-26 68 0 118 26 50 26 78 74 27 47 27 113h-108q0-57-30-87-30-30-85-30-55 0-85 30-31 30-31 86v325q0 56 31 87 30 30 85 30 55 0 85-30 30-31 30-87h108q0 65-27 113-28 48-78 74-50 26-118 26M305-812q-35 0-56-18-21-19-21-50 0-31 21-49 21-19 56-19 35 0 56 19 21 18 21 49 0 31-21 50-21 18-56 18"],
		"ċ": [600, "M304 10q-68 0-119-25-52-26-79-74-28-49-28-114v-144q0-66 28-114 27-48 79-73 51-26 119-26 99 0 159 52 60 52 63 142h-108q-3-47-33-73-30-26-81-26-55 0-87 31-32 30-32 86v145q0 56 32 87 32 31 87 31 51 0 81-26 30-26 33-73h108q-3 90-63 142-60 52-159 52M300-645q-35 0-56-18-21-19-21-50 0-32 21-50 21-19 56-19 35 0 56 19 21 18 21 50 0 31-21 50-21 18-56 18"],
		"Č": [600, "M304 10q-68 0-118-25-51-26-78-74-28-49-28-114v-324q0-66 28-114 27-48 78-73 50-26 118-26 68 0 118 26 50 26 78 74 27 47 27 113h-108q0-57-30-87-30-30-85-30-55 0-85 30-31 30-31 86v325q0 56 31 87 30 30 85 30 55 0 85-30 30-31 30-87h108q0 65-27 113-28 48-78 74-50 26-118 26M355-810h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"č": [600, "M304 10q-68 0-119-25-52-26-79-74-28-49-28-114v-144q0-66 28-114 27-48 79-73 51-26 119-26 99 0 159 52 60 52 63 142h-108q-3-47-33-73-30-26-81-26-55 0-87 31-32 30-32 86v145q0 56 32 87 32 31 87 31 51 0 81-26 30-26 33-73h108q-3 90-63 142-60 52-159 52M354-645h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"Ď": [600, "M287 0h-204v-730h204q72 0 125 28 53 27 83 77 29 50 29 118v283q0 67-29 118-30 51-83 79-53 27-125 27M191-632v534h96q60 0 95-33 34-34 34-93v-283q0-58-34-91-35-34-95-34h-96M350-810h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"ď": [600, "M221 10q-76 0-120-54-45-55-45-148v-165q0-94 45-148 44-55 120-55 60 0 96 38 29 30 35 77h2l-3-128v-157h105v730h-103v-105h-1q-6 47-35 77-36 38-96 38M258-81q44 0 69-31 24-31 24-86v-154q0-56-24-86-25-31-69-31-45 0-71 31-26 30-26 86v154q0 55 26 86 26 31 71 31M594-550h-85v-180h95l-10 180"],
		"Đ": [600, "M83-332h-73v-81h73v-317h204q72 0 125 28 53 27 83 77 29 50 29 118v283q0 67-29 118-30 51-83 79-53 27-125 27h-204v-332M191-332v234h96q60 0 95-33 34-34 34-93v-283q0-58-34-91-35-34-95-34h-96v219h99v81h-99"],
		"đ": [600, "M261 10q-83 0-131-56-49-56-49-151v-95q0-96 49-152 48-56 131-56 68 0 108 37 31 30 37 78h3l-3-128v-53h-159v-79h159v-85h108v85h86v79h-86v566h-106v-105h-2q-6 48-37 77-40 38-108 38M298-84q51 0 80-31 28-32 28-88v-84q0-56-28-87-29-32-80-32-53 0-81 31-28 30-28 88v84q0 58 28 89 28 30 81 30"],
		"Ē": [600, "M523 0h-429v-730h429v96h-323v207h288v95h-288v236h323v96M486-834h-332v-85h332v85"],
		"ē": [600, "M300 10q-67 0-117-26-51-27-78-75-27-48-27-112v-144q0-65 27-112 27-48 78-74 50-27 117-27 68 0 118 27 50 26 77 74 27 47 27 112v98h-340v46q0 61 31 93 30 32 88 32 47 0 76-16 29-17 36-49h107q-12 70-72 112-60 41-148 41M182-322l236-1v-25q0-60-30-93-30-33-88-33-57 0-87 33-31 33-31 94v25M466-666h-332v-85h332v85"],
		"Ĕ": [600, "M523 0h-429v-730h429v96h-323v207h288v95h-288v236h323v96M320-804q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"ĕ": [600, "M300 10q-67 0-117-26-51-27-78-75-27-48-27-112v-144q0-65 27-112 27-48 78-74 50-27 117-27 68 0 118 27 50 26 77 74 27 47 27 112v98h-340v46q0 61 31 93 30 32 88 32 47 0 76-16 29-17 36-49h107q-12 70-72 112-60 41-148 41M182-322l236-1v-25q0-60-30-93-30-33-88-33-57 0-87 33-31 33-31 94v25M300-639q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"Ė": [600, "M523 0h-429v-730h429v96h-323v207h288v95h-288v236h323v96M320-812q-35 0-56-18-21-19-21-50 0-31 21-49 21-19 56-19 35 0 56 19 21 18 21 49 0 31-21 50-21 18-56 18"],
		"ė": [600, "M300 10q-67 0-117-26-51-27-78-75-27-48-27-112v-144q0-65 27-112 27-48 78-74 50-27 117-27 68 0 118 27 50 26 77 74 27 47 27 112v98h-340v46q0 61 31 93 30 32 88 32 47 0 76-16 29-17 36-49h107q-12 70-72 112-60 41-148 41M182-322l236-1v-25q0-60-30-93-30-33-88-33-57 0-87 33-31 33-31 94v25M300-645q-35 0-56-18-21-19-21-50 0-32 21-50 21-19 56-19 35 0 56 19 21 18 21 50 0 31-21 50-21 18-56 18"],
		"Ę": [600, "M528 210h-87q-57 0-91-28-34-28-34-71 0-30 23-61 18-26 54-50h-299v-730h429v96h-323v207h288v95h-288v236h323v96h-47l-6 5q-30 25-43 46-14 20-14 39 0 20 14 33 14 13 38 13h63v74"],
		"ę": [600, "M456 210h-87q-57 0-91-28-34-28-34-71 0-26 21-55 16-24 46-48-5 2-11 2-67 0-116-26-50-27-77-75-27-48-27-112v-144q0-65 27-112 27-48 77-74 49-27 116-27 68 0 117 27 49 26 76 74 27 47 27 112v98h-336v46q0 61 30 93 29 32 87 32 47 0 75-16 27-17 34-49h107q-6 42-30 74-25 31-62 51l-27 23q-29 25-43 46-14 20-14 39 0 20 14 33 14 13 38 13h63v74M184-322l232-1v-25q0-60-29-93-29-33-87-33-57 0-86 33-30 33-30 94v25"],
		"Ě": [600, "M523 0h-429v-730h429v96h-323v207h288v95h-288v236h323v96M370-810h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"ě": [600, "M300 10q-67 0-117-26-51-27-78-75-27-48-27-112v-144q0-65 27-112 27-48 78-74 50-27 117-27 68 0 118 27 50 26 77 74 27 47 27 112v98h-340v46q0 61 31 93 30 32 88 32 47 0 76-16 29-17 36-49h107q-12 70-72 112-60 41-148 41M182-322l236-1v-25q0-60-30-93-30-33-88-33-57 0-87 33-31 33-31 94v25M350-645h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"Ĝ": [600, "M304 10q-68 0-118-25-51-26-78-74-28-49-28-114v-324q0-66 28-114 27-48 78-73 50-26 118-26 68 0 118 26 50 26 78 74 27 47 27 113h-108q0-57-30-87-30-30-85-30-55 0-85 30-31 30-31 86v325q0 56 31 87 30 31 85 31 55 0 85-31 30-31 30-87v-82h-136v-95h244v177q0 65-27 113-28 48-78 74-50 26-118 26M223-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"ĝ": [600, "M326 180h-170v-93h169q42 0 63-20 20-20 20-59v-55l2-102h-2q-5 49-38 79-40 36-107 36-85 0-134-56-49-56-49-151v-112q0-95 49-151 49-56 134-56 67 0 107 36 32 31 38 79h1l-1-105h107v560q0 79-50 125-50 45-139 45M298-127q51 0 81-31 29-32 29-88v-101q0-56-29-87-30-32-81-32-53 0-81 31-29 30-29 88v101q0 57 29 88 28 31 81 31M220-645h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Ğ": [600, "M304 10q-68 0-118-25-51-26-78-74-28-49-28-114v-324q0-66 28-114 27-48 78-73 50-26 118-26 68 0 118 26 50 26 78 74 27 47 27 113h-108q0-57-30-87-30-30-85-30-55 0-85 30-31 30-31 86v325q0 56 31 87 30 31 85 31 55 0 85-31 30-31 30-87v-82h-136v-95h244v177q0 65-27 113-28 48-78 74-50 26-118 26M300-804q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"ğ": [600, "M326 180h-170v-93h169q42 0 63-20 20-20 20-59v-55l2-102h-2q-5 49-38 79-40 36-107 36-85 0-134-56-49-56-49-151v-112q0-95 49-151 49-56 134-56 67 0 107 36 32 31 38 79h1l-1-105h107v560q0 79-50 125-50 45-139 45M298-127q51 0 81-31 29-32 29-88v-101q0-56-29-87-30-32-81-32-53 0-81 31-29 30-29 88v101q0 57 29 88 28 31 81 31M297-639q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"Ġ": [600, "M304 10q-68 0-118-25-51-26-78-74-28-49-28-114v-324q0-66 28-114 27-48 78-73 50-26 118-26 68 0 118 26 50 26 78 74 27 47 27 113h-108q0-57-30-87-30-30-85-30-55 0-85 30-31 30-31 86v325q0 56 31 87 30 31 85 31 55 0 85-31 30-31 30-87v-82h-136v-95h244v177q0 65-27 113-28 48-78 74-50 26-118 26M300-812q-35 0-56-18-21-19-21-50 0-31 21-49 21-19 56-19 35 0 56 19 21 18 21 49 0 31-21 50-21 18-56 18"],
		"ġ": [600, "M326 180h-170v-93h169q42 0 63-20 20-20 20-59v-55l2-102h-2q-5 49-38 79-40 36-107 36-85 0-134-56-49-56-49-151v-112q0-95 49-151 49-56 134-56 67 0 107 36 32 31 38 79h1l-1-105h107v560q0 79-50 125-50 45-139 45M298-127q51 0 81-31 29-32 29-88v-101q0-56-29-87-30-32-81-32-53 0-81 31-29 30-29 88v101q0 57 29 88 28 31 81 31M297-645q-35 0-56-18-21-19-21-50 0-32 21-50 21-19 56-19 35 0 56 19 21 18 21 50 0 31-21 50-21 18-56 18"],
		"Ģ": [600, "M304 10q-68 0-118-25-51-26-78-74-28-49-28-114v-324q0-66 28-114 27-48 78-73 50-26 118-26 68 0 118 26 50 26 78 74 27 47 27 113h-108q0-57-30-87-30-30-85-30-55 0-85 30-31 30-31 86v325q0 56 31 87 30 31 85 31 55 0 85-31 30-31 30-87v-82h-136v-95h244v177q0 65-27 113-28 48-78 74-50 26-118 26M295 240h-105l95-145h118l-108 145"],
		"ģ": [600, "M326 180h-170v-93h169q42 0 63-20 20-20 20-59v-55l2-102h-2q-5 49-38 79-40 36-107 36-85 0-134-56-49-56-49-151v-112q0-95 49-151 49-56 134-56 67 0 107 36 32 31 38 79h1l-1-105h107v560q0 79-50 125-50 45-139 45M298-127q51 0 81-31 29-32 29-88v-101q0-56-29-87-30-32-81-32-53 0-81 31-29 30-29 88v101q0 57 29 88 28 31 81 31M331-880h88l-80 235h-138l130-235"],
		"Ĥ": [600, "M193 0h-108v-730h108v302h214v-302h108v730h-108v-328h-214v328M223-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"ĥ": [600, "M192 0h-108v-730h108v180l-1 105h2q6-48 37-78 39-37 108-37 82 0 131 53 49 52 49 141v366h-108v-354q0-54-29-84-29-30-79-30-51 0-80 32-30 31-30 89v347M73-805h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Ħ": [600, "M85-525h-75v-81h75v-124h108v124h214v-124h108v124h75v81h-75v525h-108v-328h-214v328h-108v-525M407-525h-214v97h214v-97"],
		"ħ": [600, "M84-566h-84v-79h84v-85h108v85h161v79h-161v76l-1 105h1q8-55 46-85 38-30 100-30 82 0 131 53 49 52 49 141v306h-108v-294q0-54-29-84-29-30-79-30-51 0-80 32-30 31-30 89v287h-108v-566"],
		"Ĩ": [600, "M502 0h-404v-96h147v-538h-147v-96h404v96h-147v538h147v96M370-811q-31 0-50-10-19-10-32-23-13-13-25-23-12-11-28-11-13 0-21 9-9 9-9 26v27h-71v-31q0-47 27-74 26-28 69-28 31 0 50 10 19 10 32 23 13 13 25 24 12 10 28 10 14 0 22-8 8-9 8-25v-29h71v31q0 47-26 75-26 27-70 27"],
		"ĩ": [600, "M556 0h-475v-98h193v-354h-168v-98h273v452h177v98M386-646q-31 0-50-10-19-10-32-23-13-13-25-23-12-11-28-11-13 0-21 9-9 9-9 26v27h-71v-31q0-47 27-74 26-28 69-28 31 0 50 10 19 10 32 23 13 13 25 24 12 10 28 10 14 0 22-8 8-9 8-25v-29h71v31q0 47-26 75-26 27-70 27"],
		"Ī": [600, "M502 0h-404v-96h147v-538h-147v-96h404v96h-147v538h147v96M466-834h-332v-85h332v85"],
		"ī": [600, "M556 0h-475v-98h193v-354h-168v-98h273v452h177v98M482-666h-332v-85h332v85"],
		"Ĭ": [600, "M502 0h-404v-96h147v-538h-147v-96h404v96h-147v538h147v96M300-804q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"ĭ": [600, "M556 0h-475v-98h193v-354h-168v-98h273v452h177v98M316-639q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"Į": [600, "M391 210h-87q-57 0-91-28-34-28-34-71 0-30 23-61 18-26 54-50h-158v-96h147v-538h-147v-96h404v96h-147v538h147v96h-163l-6 5q-30 25-43 46-14 20-14 39 0 20 14 33 14 13 38 13h63v74"],
		"į": [600, "M407 210h-87q-57 0-90-28-34-28-34-70 0-31 22-62 18-26 54-50h-191v-98h193v-354h-168v-98h273v452h177v98h-201l-6 5q-29 25-43 46-14 20-14 39 0 20 14 33 14 13 38 13h63v74M316-645q-35 0-55-18-21-19-21-50 0-32 21-50 20-19 55-19 36 0 57 19 20 18 20 50 0 31-20 50-21 18-57 18"],
		"İ": [600, "M502 0h-404v-96h147v-538h-147v-96h404v96h-147v538h147v96M300-812q-35 0-56-18-21-19-21-50 0-31 21-49 21-19 56-19 35 0 56 19 21 18 21 49 0 31-21 50-21 18-56 18"],
		"Ĵ": [600, "M270 10q-108 0-170-60-62-60-62-163h107q0 61 33 95 33 33 92 33 59 0 92-33 33-34 33-94v-419h-172v-99h279v518q0 103-62 163-63 59-170 59M283-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"ĵ": [600, "M225 180h-141v-100h138q55 0 86-30 31-30 31-85v-416h-225v-99h333v516q0 99-60 157-60 57-162 57M251-645h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Ķ": [600, "M192 0h-108v-730h108v304h97l149-304h118l-172 350 180 380h-121l-156-329h-95v329M291 240h-105l95-145h118l-108 145"],
		"ķ": [600, "M195 0h-108v-730h108v401h97l146-221h122l-175 264 178 286h-124l-147-236h-97v236M291 240h-105l95-145h118l-108 145"],
		"ĸ": [600, "M197 0h-108v-550h108v221h88l146-221h122l-175 264 178 286h-124l-147-236h-88v236"],
		"Ĺ": [600, "M536 0h-427v-730h108v631h319v99M206-810h-109l106-140h116l-113 140"],
		"ĺ": [600, "M554 0h-175q-51 0-89-20-38-21-59-59-22-38-22-88v-465h-180v-98h288v563q0 32 18 51 18 18 49 18h170v98M298-810h-109l106-140h116l-113 140"],
		"Ļ": [600, "M536 0h-427v-730h108v631h319v99M311 240h-105l95-145h118l-108 145"],
		"ļ": [600, "M554 0h-175q-51 0-89-20-38-21-59-59-22-38-22-88v-465h-180v-98h288v563q0 32 18 51 18 18 49 18h170v98M311 240h-105l95-145h118l-108 145"],
		"Ľ": [600, "M536 0h-427v-730h108v631h319v99M444-550h-91l10-180h101l-20 180"],
		"ľ": [600, "M554 0h-175q-51 0-89-20-38-21-59-59-22-38-22-88v-465h-180v-98h288v563q0 32 18 51 18 18 49 18h170v98M536-550h-91l10-180h101l-20 180"],
		"Ŀ": [600, "M536 0h-427v-730h108v631h319v99M452-258q-40 0-64-23-24-24-24-64 0-41 24-65 24-25 64-25 41 0 65 25 23 24 23 65 0 40-23 64-24 23-65 23"],
		"ŀ": [600, "M534 0h-175q-51 0-89-20-38-21-59-59-22-38-22-88v-465h-180v-98h288v563q0 32 18 51 18 18 49 18h170v98M554-258q-40 0-64-23-24-24-24-64 0-41 24-65 24-25 64-25 41 0 65 25 23 24 23 65 0 40-23 64-24 23-65 23"],
		"Ł": [600, "M112-287l-92 57v-98l92-57v-345h108v278l173-108v98l-173 108v255h319v99h-427v-287"],
		"ł": [600, "M209-298l-109 68v-98l109-68v-236h-180v-98h288v267l156-97v98l-156 97v198q0 32 18 51 18 18 49 18h170v98h-175q-51 0-89-20-38-21-59-59-22-38-22-88v-131"],
		"Ń": [600, "M181 0h-100v-730h136l213 607q-2-29-5-69-3-40-4-83-2-43-2-78v-377h100v730h-136l-212-607q2 26 5 65 2 39 4 81 1 42 1 78v383M342-810h-109l106-140h116l-113 140"],
		"ń": [600, "M192 0h-108v-550h107v105h2q6-48 37-78 39-37 108-37 82 0 131 53 49 52 49 141v366h-108v-354q0-54-29-83-29-29-79-29-51 0-80 31-30 30-30 88v347M347-645h-109l106-140h116l-113 140"],
		"Ņ": [600, "M181 0h-100v-730h136l213 607q-2-29-5-69-3-40-4-83-2-43-2-78v-377h100v730h-136l-212-607q2 26 5 65 2 39 4 81 1 42 1 78v383M291 240h-105l95-145h118l-108 145"],
		"ņ": [600, "M192 0h-108v-550h107v105h2q6-48 37-78 39-37 108-37 82 0 131 53 49 52 49 141v366h-108v-354q0-54-29-83-29-29-79-29-51 0-80 31-30 30-30 88v347M291 240h-105l95-145h118l-108 145"],
		"Ň": [600, "M181 0h-100v-730h136l213 607q-2-29-5-69-3-40-4-83-2-43-2-78v-377h100v730h-136l-212-607q2 26 5 65 2 39 4 81 1 42 1 78v383M350-810h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"ň": [600, "M192 0h-108v-550h107v105h2q6-48 37-78 39-37 108-37 82 0 131 53 49 52 49 141v366h-108v-354q0-54-29-83-29-29-79-29-51 0-80 31-30 30-30 88v347M355-645h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"ŉ": [600, "M192 0h-108v-550h107v105h2q6-48 37-78 39-37 108-37 82 0 131 53 49 52 49 141v366h-108v-354q0-54-29-83-29-29-79-29-51 0-80 31-30 30-30 88v347M101-645h-105l95-145h118l-108 145"],
		"Ŋ": [600, "M304 180h-61v-101h63q49 0 77-27 28-28 28-75l-240-584q2 26 5 65 2 39 4 81 1 42 1 78v383h-100v-730h136l213 525q-2-29-5-69-3-40-4-83-2-43-2-79v-294h100v712q0 59-27 104-27 45-75 70-49 24-113 24"],
		"ŋ": [600, "M301 180h-59v-101h62q48 0 76-27 28-28 28-75v-331q0-54-28-84-28-30-78-30-51 0-79 32-29 31-29 89v347h-108v-550h106v105h2q6-48 37-78 38-37 107-37 82 0 130 53 48 52 48 141v348q0 59-27 104-27 45-75 70-48 24-113 24"],
		"Ō": [600, "M300 10q-68 0-117-25-50-26-76-74-27-49-27-114v-324q0-66 27-114 26-48 76-73 49-26 117-26 68 0 118 26 49 25 76 73 26 48 26 113v325q0 65-26 114-27 48-76 74-50 25-118 25M300-86q55 0 84-30 28-31 28-87v-324q0-57-28-87-29-30-84-30-54 0-83 30-29 30-29 87v324q0 56 29 87 29 30 83 30M466-834h-332v-85h332v85"],
		"ō": [600, "M300 9q-68 0-118-26-50-26-77-74-27-48-27-113v-142q0-66 27-113 27-48 77-74 50-26 118-26 68 0 118 26 50 26 77 74 27 47 27 113v142q0 65-27 113-27 48-77 74-50 26-118 26M300-86q55 0 85-30 30-31 30-88v-142q0-58-30-88-30-30-85-30-54 0-84 30-31 30-31 88v142q0 57 31 88 30 30 84 30M466-666h-332v-85h332v85"],
		"Ŏ": [600, "M300 10q-68 0-117-25-50-26-76-74-27-49-27-114v-324q0-66 27-114 26-48 76-73 49-26 117-26 68 0 118 26 49 25 76 73 26 48 26 113v325q0 65-26 114-27 48-76 74-50 25-118 25M300-86q55 0 84-30 28-31 28-87v-324q0-57-28-87-29-30-84-30-54 0-83 30-29 30-29 87v324q0 56 29 87 29 30 83 30M300-804q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"ŏ": [600, "M300 9q-68 0-118-26-50-26-77-74-27-48-27-113v-142q0-66 27-113 27-48 77-74 50-26 118-26 68 0 118 26 50 26 77 74 27 47 27 113v142q0 65-27 113-27 48-77 74-50 26-118 26M300-86q55 0 85-30 30-31 30-88v-142q0-58-30-88-30-30-85-30-54 0-84 30-31 30-31 88v142q0 57 31 88 30 30 84 30M300-639q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"Ő": [600, "M300 10q-68 0-117-25-50-26-76-74-27-49-27-114v-324q0-66 27-114 26-48 76-73 49-26 117-26 68 0 118 26 49 25 76 73 26 48 26 113v325q0 65-26 114-27 48-76 74-50 25-118 25M300-86q55 0 84-30 28-31 28-87v-324q0-57-28-87-29-30-84-30-54 0-83 30-29 30-29 87v324q0 56 29 87 29 30 83 30M426-810h-101l108-140h108l-115 140M235-810h-101l109-140h107l-115 140"],
		"ő": [600, "M300 9q-68 0-118-26-50-26-77-74-27-48-27-113v-142q0-66 27-113 27-48 77-74 50-26 118-26 68 0 118 26 50 26 77 74 27 47 27 113v142q0 65-27 113-27 48-77 74-50 26-118 26M300-86q55 0 85-30 30-31 30-88v-142q0-58-30-88-30-30-85-30-54 0-84 30-31 30-31 88v142q0 57 31 88 30 30 84 30M426-645h-101l108-140h108l-115 140M235-645h-101l109-140h107l-115 140"],
		"Ŕ": [600, "M192 0h-108v-730h229q69 0 120 27 51 26 80 74 28 48 28 113 0 73-37 127-38 53-102 75l149 314h-123l-133-300h-103v300M192-634v239h121q54 0 86-32 32-33 32-87 0-56-32-88-32-32-86-32h-121M342-810h-109l106-140h116l-113 140"],
		"ŕ": [600, "M210 0h-108v-550h104v102q10-40 32-67 39-45 116-45 88 0 140 55 51 54 51 149v37h-111v-28q0-59-29-90-30-32-83-32-53 0-82 32-30 32-30 90v347M362-645h-109l106-140h116l-113 140"],
		"Ŗ": [600, "M192 0h-108v-730h229q69 0 120 27 51 26 80 74 28 48 28 113 0 73-37 127-38 53-102 75l149 314h-123l-133-300h-103v300M192-634v239h121q54 0 86-32 32-33 32-87 0-56-32-88-32-32-86-32h-121M291 240h-105l95-145h118l-108 145"],
		"ŗ": [600, "M210 0h-108v-550h104v102q10-40 32-67 39-45 116-45 88 0 140 55 51 54 51 149v37h-111v-28q0-59-29-90-30-32-83-32-53 0-82 32-30 32-30 90v347M126 240h-105l95-145h118l-108 145"],
		"Ř": [600, "M192 0h-108v-730h229q69 0 120 27 51 26 80 74 28 48 28 113 0 73-37 127-38 53-102 75l149 314h-123l-133-300h-103v300M192-634v239h121q54 0 86-32 32-33 32-87 0-56-32-88-32-32-86-32h-121M350-810h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"ř": [600, "M210 0h-108v-550h104v102q10-40 32-67 39-45 116-45 88 0 140 55 51 54 51 149v37h-111v-28q0-59-29-90-30-32-83-32-53 0-82 32-30 32-30 90v347M370-645h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"Ś": [600, "M303 10q-74 0-127-24-53-25-82-70-29-46-29-109h107q0 50 35 79 35 28 97 28 58 0 91-28 33-28 33-77 0-41-22-71-23-30-65-41l-92-27q-80-23-123-78-44-56-44-133 0-60 27-105 27-45 77-70 50-25 118-25 100 0 161 54 60 54 61 145h-108q0-48-30-75-31-28-86-28-53 0-83 26-30 25-30 71 0 41 23 71 22 30 64 42l93 28q80 22 123 78 43 56 43 134 0 61-29 108-29 46-81 72-52 25-122 25M342-810h-109l106-140h116l-113 140"],
		"ś": [600, "M324 9h-43q-59 0-103-19-45-19-70-52-26-34-30-80h108q4 27 29 44 25 16 66 16h43q49 0 74-20 25-20 25-53 0-32-22-50-23-19-67-25l-71-11q-88-14-129-50-42-37-42-109 0-76 50-117 49-42 146-42h38q86 0 138 40 51 39 58 105h-108q-4-24-26-39-23-15-62-15h-38q-47 0-68 18-22 17-22 51 0 30 19 45 19 15 59 21l73 12q93 13 137 52 43 38 43 111 0 79-51 123-52 44-154 44M352-645h-109l106-140h116l-113 140"],
		"Ŝ": [600, "M303 10q-74 0-127-24-53-25-82-70-29-46-29-109h107q0 50 35 79 35 28 97 28 58 0 91-28 33-28 33-77 0-41-22-71-23-30-65-41l-92-27q-80-23-123-78-44-56-44-133 0-60 27-105 27-45 77-70 50-25 118-25 100 0 161 54 60 54 61 145h-108q0-48-30-75-31-28-86-28-53 0-83 26-30 25-30 71 0 41 23 71 22 30 64 42l93 28q80 22 123 78 43 56 43 134 0 61-29 108-29 46-81 72-52 25-122 25M223-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"ŝ": [600, "M324 9h-43q-59 0-103-19-45-19-70-52-26-34-30-80h108q4 27 29 44 25 16 66 16h43q49 0 74-20 25-20 25-53 0-32-22-50-23-19-67-25l-71-11q-88-14-129-50-42-37-42-109 0-76 50-117 49-42 146-42h38q86 0 138 40 51 39 58 105h-108q-4-24-26-39-23-15-62-15h-38q-47 0-68 18-22 17-22 51 0 30 19 45 19 15 59 21l73 12q93 13 137 52 43 38 43 111 0 79-51 123-52 44-154 44M233-645h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Ş": [600, "M294 210h-92v-60h73q23 0 37-11 14-12 14-25 0-19-28-32-29-13-80-13l24-64q-36-6-66-20-53-24-82-69-29-46-29-109h107q0 50 35 79 35 28 97 28 58 0 91-28 33-28 33-77 0-41-22-71-23-30-65-41l-92-27q-80-23-123-78-44-56-44-133 0-60 27-105 27-45 77-70 50-25 118-25 100 0 161 54 60 54 61 145h-108q0-48-30-75-31-28-86-28-53 0-83 26-30 25-30 71 0 41 23 71 22 30 64 42l93 28q80 22 123 78 43 56 43 134 0 61-29 108-29 46-81 72-52 25-122 25 0 0 0 0l-9 26q27 3 57 13 29 10 49 29 20 18 20 46 0 35-34 61-35 25-92 25"],
		"ş": [600, "M303 210h-92v-60h73q22 0 36-11 14-12 14-25 0-19-28-32-28-13-80-13l23-61q-39-4-71-18-45-19-70-52-26-34-30-80h108q4 27 29 44 25 16 66 16h43q49 0 74-20 25-20 25-53 0-32-22-50-23-19-67-25l-71-11q-88-14-129-50-42-37-42-109 0-76 50-117 49-42 146-42h38q86 0 138 40 51 39 58 105h-108q-4-24-26-39-23-15-62-15h-38q-47 0-68 18-22 17-22 51 0 30 19 45 19 15 59 21l73 12q93 13 137 52 43 38 43 111 0 79-51 123-52 44-154 44h-12l-10 27q28 3 58 13 29 10 49 29 20 18 20 46 0 35-34 61-35 25-92 25"],
		"Š": [600, "M303 10q-74 0-127-24-53-25-82-70-29-46-29-109h107q0 50 35 79 35 28 97 28 58 0 91-28 33-28 33-77 0-41-22-71-23-30-65-41l-92-27q-80-23-123-78-44-56-44-133 0-60 27-105 27-45 77-70 50-25 118-25 100 0 161 54 60 54 61 145h-108q0-48-30-75-31-28-86-28-53 0-83 26-30 25-30 71 0 41 23 71 22 30 64 42l93 28q80 22 123 78 43 56 43 134 0 61-29 108-29 46-81 72-52 25-122 25M350-810h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"š": [600, "M324 9h-43q-59 0-103-19-45-19-70-52-26-34-30-80h108q4 27 29 44 25 16 66 16h43q49 0 74-20 25-20 25-53 0-32-22-50-23-19-67-25l-71-11q-88-14-129-50-42-37-42-109 0-76 50-117 49-42 146-42h38q86 0 138 40 51 39 58 105h-108q-4-24-26-39-23-15-62-15h-38q-47 0-68 18-22 17-22 51 0 30 19 45 19 15 59 21l73 12q93 13 137 52 43 38 43 111 0 79-51 123-52 44-154 44M360-645h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"Ţ": [600, "M342 210h-92v-60h73q23 0 37-11 14-12 14-25 0-19-28-32-29-13-81-13l26-69h-45v-631h-195v-100h498v100h-195v631l-12 36q27 3 57 13 29 10 49 29 20 18 20 46 0 35-34 61-35 25-92 25"],
		"ţ": [600, "M353 210h-92v-60h73q22 0 36-11 14-12 14-25 0-19-28-32-28-13-80-13l29-76q-37-10-62-34-42-41-42-114v-297h-152v-98h152v-155h108v155h215v98h-215v297q0 57 55 57h150v98h-149l-13 36q28 3 58 13 29 10 49 29 20 18 20 46 0 35-34 61-35 25-92 25"],
		"Ť": [600, "M354 0h-108v-631h-195v-100h498v100h-195v631M350-810h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"ť": [600, "M463-620h-89l87-156h99l-97 156M514 0h-154q-75 0-117-41-42-41-42-114v-297h-152v-98h152v-155h108v155h215v98h-215v297q0 57 55 57h150v98"],
		"Ŧ": [600, "M246-289h-139v-87h139v-255h-195v-100h498v100h-195v255h139v87h-139v289h-108v-289"],
		"ŧ": [600, "M201-233h-120v-87h120v-132h-152v-98h152v-155h108v155h215v98h-215v132h170v87h-170v78q0 57 55 57h150v98h-154q-75 0-117-41-42-41-42-114v-78"],
		"Ũ": [600, "M300 10q-105 0-162-57-57-58-57-157v-526h108v526q0 55 28 87 27 32 83 32 55 0 83-32 28-32 28-87v-526h108v526q0 99-57 157-57 57-162 57M370-811q-31 0-50-10-19-10-32-23-13-13-25-23-12-11-28-11-13 0-21 9-9 9-9 26v27h-71v-31q0-47 27-74 26-28 69-28 31 0 50 10 19 10 32 23 13 13 25 24 12 10 28 10 14 0 22-8 8-9 8-25v-29h71v31q0 47-26 75-26 27-70 27"],
		"ũ": [600, "M299 10q-99 0-158-57-59-58-59-157v-346h108v346q0 57 29 89 29 31 80 31 52 0 82-31 29-32 29-89v-346h108v346q0 99-59 157-60 57-160 57M370-646q-31 0-50-10-19-10-32-23-13-13-25-23-12-11-28-11-13 0-21 9-9 9-9 26v27h-71v-31q0-47 27-74 26-28 69-28 31 0 50 10 19 10 32 23 13 13 25 24 12 10 28 10 14 0 22-8 8-9 8-25v-29h71v31q0 47-26 75-26 27-70 27"],
		"Ū": [600, "M300 10q-105 0-162-57-57-58-57-157v-526h108v526q0 55 28 87 27 32 83 32 55 0 83-32 28-32 28-87v-526h108v526q0 99-57 157-57 57-162 57M466-834h-332v-85h332v85"],
		"ū": [600, "M299 10q-99 0-158-57-59-58-59-157v-346h108v346q0 57 29 89 29 31 80 31 52 0 82-31 29-32 29-89v-346h108v346q0 99-59 157-60 57-160 57M466-666h-332v-85h332v85"],
		"Ŭ": [600, "M300 10q-105 0-162-57-57-58-57-157v-526h108v526q0 55 28 87 27 32 83 32 55 0 83-32 28-32 28-87v-526h108v526q0 99-57 157-57 57-162 57M300-804q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"ŭ": [600, "M299 10q-99 0-158-57-59-58-59-157v-346h108v346q0 57 29 89 29 31 80 31 52 0 82-31 29-32 29-89v-346h108v346q0 99-59 157-60 57-160 57M300-639q-75 0-121-40-46-40-46-106h84q0 36 23 58 22 22 59 22 39 0 62-22 22-22 22-58h84q0 66-46 106-46 40-121 40"],
		"Ů": [600, "M300 10q-105 0-162-57-57-58-57-157v-526h108v526q0 55 28 87 27 32 83 32 55 0 83-32 28-32 28-87v-526h108v526q0 99-57 157-57 57-162 57M300-762q-57 0-91-32-35-33-35-86 0-53 35-85 34-33 91-33 57 0 92 33 34 32 34 85 0 53-34 86-35 32-92 32M300-820q27 0 44-16 16-17 16-44 0-27-16-44-17-17-44-17-27 0-43 17-17 17-17 44 0 27 17 44 16 16 43 16"],
		"ů": [600, "M299 10q-99 0-158-57-59-58-59-157v-346h108v346q0 57 29 89 29 31 80 31 52 0 82-31 29-32 29-89v-346h108v346q0 99-59 157-60 57-160 57M300-605q-57 0-91-32-35-33-35-86 0-53 35-85 34-33 91-33 57 0 92 33 34 32 34 85 0 53-34 86-35 32-92 32M300-663q27 0 44-16 16-17 16-44 0-28-16-44-17-17-44-17-27 0-43 17-17 16-17 44 0 27 17 44 16 16 43 16"],
		"Ű": [600, "M300 10q-105 0-162-57-57-58-57-157v-526h108v526q0 55 28 87 27 32 83 32 55 0 83-32 28-32 28-87v-526h108v526q0 99-57 157-57 57-162 57M426-810h-101l108-140h108l-115 140M235-810h-101l109-140h107l-115 140"],
		"ű": [600, "M299 10q-99 0-158-57-59-58-59-157v-346h108v346q0 57 29 89 29 31 80 31 52 0 82-31 29-32 29-89v-346h108v346q0 99-59 157-60 57-160 57M426-645h-101l108-140h108l-115 140M235-645h-101l109-140h107l-115 140"],
		"Ų": [600, "M458 210h-86q-57 0-91-28-34-28-34-71 0-16 10-35 9-20 27-40 14-16 33-30-1 0-1 0-6 4-16 4-68 0-117-25-49-26-75-74-27-49-27-114v-527h108v527q0 56 29 87 28 30 82 30 55 0 83-30 28-31 28-87v-527h108v527q0 60-23 107-23 46-65 72l-34 28q-30 25-42 46-12 21-12 40 0 20 15 33 14 13 38 13h62v74"],
		"ų": [600, "M455 210h-87q-57 0-91-28-34-28-34-71 0-25 19-53 17-24 53-52-2 1-5 2-5 2-10 2-102 0-160-57-58-58-58-156v-347h108v347q0 58 28 88 28 30 82 30 55 0 83-30 27-30 27-88v-347h108v347q0 60-22 106-23 46-65 73l-34 29q-30 24-43 45-14 21-14 40 0 20 14 33 14 13 38 13h63v74"],
		"Ŵ": [600, "M226 0h-126l-79-730h97l49 524q2 20 4 44 1 24 3 47 1 23 1 40 2-17 4-40 2-23 5-47 2-24 5-44l63-524h100l59 524q2 20 5 44 2 24 5 47 3 23 4 40 1-17 3-40 1-23 3-47 2-24 4-44l50-524h94l-82 730h-125l-59-531q-2-21-4-44-2-24-4-46-2-23-4-38-1 15-3 38-2 22-4 46-2 23-5 44l-63 531M223-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"ŵ": [600, "M228 0h-115l-85-550h91l51 363q4 25 8 56 3 30 5 50 2-20 7-50 4-30 8-56l57-363h91l56 363q4 26 9 57 4 30 6 50 2-21 7-51 4-31 8-56l52-363h88l-88 550h-114l-54-359q-4-28-9-59-5-32-7-51-3 19-7 50l-9 60-56 359M223-645h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Ŷ": [600, "M354 0h-108v-269l-217-461h112l129 276q13 27 21 51 8 23 11 36 2-13 11-36 8-24 20-51l126-276h112l-217 461v269M223-810h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"ŷ": [600, "M286 180h-114l79-212-205-518h119l115 310q7 20 14 48 7 28 12 46 4-18 11-46 7-28 14-48l108-310h115l-268 730M223-645h-111l138-140h100l138 140h-110l-79-76-76 76"],
		"Ÿ": [600, "M354 0h-108v-269l-217-461h112l129 276q13 27 21 51 8 23 11 36 2-13 11-36 8-24 20-51l126-276h112l-217 461v269M414-813q-31 0-49-18-19-18-19-49 0-32 19-50 18-19 49-19 32 0 51 19 18 18 18 50 0 31-18 49-19 18-51 18M186-813q-32 0-50-18-19-18-19-49 0-32 19-50 18-19 50-19 31 0 50 19 18 18 18 50 0 31-18 49-19 18-50 18"],
		"Ź": [600, "M518 0h-436v-105l311-526h-305v-99h420v105l-311 526h321v99M342-810h-109l106-140h116l-113 140"],
		"ź": [600, "M516 0h-432v-102l297-352h-288v-96h412v102l-301 352h312v96M342-645h-109l106-140h116l-113 140"],
		"Ż": [600, "M518 0h-436v-105l311-526h-305v-99h420v105l-311 526h321v99M300-812q-35 0-56-18-21-19-21-50 0-31 21-49 21-19 56-19 35 0 56 19 21 18 21 49 0 31-21 50-21 18-56 18"],
		"ż": [600, "M516 0h-432v-102l297-352h-288v-96h412v102l-301 352h312v96M300-645q-35 0-56-18-21-19-21-50 0-32 21-50 21-19 56-19 35 0 56 19 21 18 21 50 0 31-21 50-21 18-56 18"],
		"Ž": [600, "M518 0h-436v-105l311-526h-305v-99h420v105l-311 526h321v99M350-810h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"ž": [600, "M516 0h-432v-102l297-352h-288v-96h412v102l-301 352h312v96M350-645h-100l-138-140h110l79 76 76-76h111l-138 140"],
		"ſ": [600, "M264 0h-108v-557q0-78 50-125 50-48 133-48h178v95h-175q-35 0-56 22-22 21-22 56v557"]
	},
	"monoForte": {
		"0": [600, "M300 10q-71 0-123-27-52-27-80-76-29-49-29-115v-314q0-66 29-115 28-49 80-76 52-27 123-27 72 0 124 27 51 27 80 76 28 49 28 115v314q0 66-28 115-29 49-81 76-52 27-123 27M300-98q52 0 83-30 31-30 31-80v-314q0-50-31-80-31-30-83-30-52 0-83 30-31 30-31 80v314q0 50 31 80 31 30 83 30M300-300q-29 0-47-19-19-19-19-49 0-30 18-48 18-18 48-18 30 0 48 18 18 18 18 48 0 30-18 49-18 19-48 19"],
		"1": [600, "M552 0h-468v-110h190v-509l-191 142v-132l168-121h148v620h153v110"],
		"2": [600, "M535 0h-456v-121l228-229q48-49 71-88 23-40 23-82 0-51-28-79-28-29-76-29-53 0-83 31-30 30-30 84h-125q1-70 31-120 29-51 83-79 54-28 126-28 69 0 120 26 51 26 79 73 28 47 28 112 0 67-34 131-35 63-111 136l-152 149h306v113"],
		"3": [600, "M293 10q-71 0-123-26-53-26-82-73-29-47-29-111h126q0 49 29 77 28 27 80 27 52 0 80-28 28-28 28-76v-57q0-49-28-76-28-28-80-28h-82v-113l161-149h-281v-107h408v113l-165 151q80 9 130 55 63 57 63 154v57q0 64-29 111-29 47-82 73-53 26-124 26"],
		"4": [600, "M515 0h-125v-145h-325v-181l281-404h140l-301 437v38h205v-165h125v420"],
		"5": [600, "M299 10q-101 0-162-50-61-51-67-138h125q4 38 31 59 26 20 73 20 52 0 79-27 27-28 27-77v-71q0-50-27-76-27-27-79-27-32 0-55 13-23 13-35 36h-122l5-402h411v113h-293l-2 212h2q8-29 34-48 36-26 98-26 89-1 139 54 49 54 49 151v71q0 99-61 156-62 57-170 57"],
		"6": [600, "M300 10q-73 0-128-30-56-31-86-86-31-56-31-129 0-52 18-109 17-57 48-107l172-279h139l-216 340 6 4q20-31 54-47 34-16 76-16 59 0 102 28 43 28 67 78 24 50 24 117 0 71-30 124-31 53-85 83-55 29-130 29M300-96q55 0 89-35 34-36 34-93 0-59-34-94-34-36-89-36-55 0-89 36-34 35-34 94 0 57 34 93 34 35 89 35"],
		"7": [600, "M289 0h-134l264-614h-234v106h-125v-222h484v118l-255 612"],
		"8": [600, "M300 10q-72 0-125-24-53-25-82-70-29-45-29-105 0-66 37-113 34-43 97-74-56-29-86-68-36-44-36-106 0-56 27-99 27-43 78-67 50-24 119-24 69 0 119 24 49 24 77 67 27 43 27 99 0 63-35 107-30 38-85 67 67 33 98 75 35 48 35 112 0 92-63 146-64 53-173 53M300-97q52 0 83-27 30-28 30-73 0-35-21-66-21-32-58-49l-34-16-35 17q-36 16-57 47-21 31-21 66 0 45 31 73 30 28 82 28M276-434l24 11 23-10q36-17 57-46 20-29 20-65 0-41-27-65-27-25-73-25-46 0-73 25-28 25-28 66 0 35 21 64 21 29 56 45"],
		"9": [600, "M307 0h-139l216-340-6-4q-20 31-54 47-34 16-76 16-58 0-101-28-44-28-68-78-24-50-24-117 0-72 31-124 30-53 85-82 55-30 128-30 75 0 130 31 55 30 86 85 30 55 30 129 0 51-17 109-17 57-49 107l-172 279M300-376q55 0 89-35 34-36 34-95 0-57-34-92-34-36-89-36-55 0-89 36-34 35-34 92 0 59 34 95 34 35 89 35"],
		" ": [600, ""],
		"!": [600, "M346-233h-92l-22-359v-138h136v138l-22 359M314 5h-29q-31 0-50-18-19-19-19-48 0-29 19-47 19-19 50-19h30q32 0 51 18 18 18 18 48 0 29-19 48-19 18-51 18"],
		"\"": [600, "M461-430h-101l-13-169v-131h126v131l-12 169M241-430h-101l-13-169v-131h126v131l-12 169"],
		"#": [600, "M166 0h-91l33-182h-82v-86h97l34-194h-99v-86h114l32-182h91l-33 182h140l32-182h91l-33 182h82v86h-97l-34 194h99v86h-114l-32 182h-91l33-182h-140l-32 182M247-462l-34 194h140l34-194h-140"],
		"$": [600, "M331 140h-62v-132q-98-8-154-62-57-55-58-142h125q0 37 23 62 23 24 64 32v-212l-18-5q-86-22-132-79-47-57-47-138 0-85 53-139 53-55 144-63v-132h62v131q92 8 146 62 54 53 55 138h-125q0-36-19-59-20-23-57-30v202l33 9q87 22 133 79 46 56 46 139 0 87-57 144-58 56-155 64v131M331-295v194q41-6 64-30 23-25 23-63 0-44-31-73-22-21-56-28M269-444v-184q-35 7-53 29-19 21-19 56 0 45 31 74 16 17 41 25"],
		"%": [600, "M87 0h-90l516-730h90l-516 730M442 5q-64 0-104-36-41-37-41-99v-65q0-62 41-98 40-37 104-37 64 0 105 37 41 36 41 98v65q0 62-41 99-41 36-105 36M442-73q57 0 57-57v-65q0-58-57-58-57 0-57 58v65q0 57 57 57M158-400q-63 0-104-36-42-36-42-99v-65q0-63 42-99 41-36 104-36 63 0 104 36 41 36 41 99v65q0 63-41 99-41 36-104 36M158-477q57 0 57-58v-65q0-58-57-58-28 0-42 14-15 14-15 44v65q0 30 15 44 14 14 42 14"],
		"&": [600, "M233 10q-90 0-140-50-50-50-50-138v-93q0-67 34-110 25-33 68-47-21-32-33-63-17-41-17-81 0-50 24-87 24-38 67-59 43-22 101-22 60 0 105 23 44 23 69 64 24 40 24 95h-116q0-24-10-42-10-18-28-27-19-10-44-10-24 0-42 9-18 9-27 26-10 17-10 40 0 24 13 53 12 29 34 59l138 195 55-105h121l-107 203 112 157h-125l-47-66q-70 76-169 76M243-93q29 0 54-16 25-16 43-44l-137-192q-21 8-31 27-10 18-10 47v93q0 40 22 63 21 22 59 22"],
		"'": [600, "M349-430h-102l-13-144v-156h127v156l-12 144"],
		"(": [600, "M485-6v126q-152-40-235-141-83-102-83-248v-181q0-96 39-174 38-79 110-134 71-56 169-82v123q-59 14-102 51-44 37-67 92-23 55-23 124v181q0 67 23 122 23 54 67 91 43 36 102 50"],
		")": [600, "M115 120v-126q60-14 103-50 43-37 66-91 23-55 23-122v-181q0-69-23-124-23-55-66-92-43-37-103-51v-123q99 26 170 82 71 55 110 134 38 78 38 174v181q0 146-83 248-83 101-235 141"],
		"*": [600, "M231-146l-41 59-92-64 41-59q15-22 38-43 22-21 45-39 22-18 38-30l-2-6q-21 0-49-2-29-2-58-7-30-6-54-14l-67-24 39-106 66 24q24 8 50 24 26 16 50 33 23 17 39 31l5-4q-6-21-14-49-9-28-15-59-6-31-6-57v-72h112v72q0 26-6 57-6 31-14 59-8 28-16 49l5 3q16-14 40-30 23-17 49-33 26-16 50-24l67-24 39 106-68 24q-23 8-52 14-30 5-58 7-28 2-50 2l-2 6q16 12 39 31 22 18 45 39 22 21 36 42l41 59-92 64-41-59q-15-21-27-49-13-29-22-57-10-28-16-47h-6q-6 19-15 47-10 28-22 57-13 28-29 49"],
		"+": [600, "M362-92h-124v-180h-179v-116h179v-180h124v180h179v116h-179v180"],
		",": [600, "M260 160h-110l80-311h160l-130 311"],
		"-": [600, "M460-272h-320v-116h320v116"],
		".": [600, "M300 10q-43 0-68-25-26-25-26-68 0-43 26-68 25-26 68-26 43 0 69 26 25 25 25 68 0 43-25 68-26 25-69 25"],
		"/": [600, "M190 110h-130l350-940h130l-350 940"],
		":": [600, "M300-392q-42 0-67-23-26-24-26-61 0-38 26-61 25-23 67-23 42 0 68 23 25 23 25 61 0 37-25 61-26 23-68 23M300 10q-42 0-67-23-26-23-26-61 0-38 26-61 25-23 67-23 42 0 68 23 25 23 25 61 0 38-25 61-26 23-68 23"],
		";": [600, "M265 160h-110l80-311h160l-130 311M310-392h-20q-37 0-60-24-24-24-24-60 0-36 24-60 24-24 60-24h20q36 0 60 24 24 24 24 60 0 36-23 60-24 24-61 24"],
		"<": [600, "M524-173v117l-448-211v-125l448-211v115l-290 134q-20 9-39 16-20 6-31 8 11 2 31 8 20 6 39 15l290 134"],
		"=": [600, "M518-395h-436v-115h436v115M518-150h-436v-115h436v115"],
		">": [600, "M524-267l-448 211v-115l290-134q20-9 40-15 19-7 30-9-11-2-31-7-20-6-39-15l-290-135v-117l448 211v125"],
		"?": [600, "M304-217h-111l-2-200h79q50 0 80-27 30-27 30-71 0-45-30-71-30-27-81-27h-149v-117h143q74 0 128 27 54 26 84 74 30 48 30 114 0 61-25 107-26 46-71 73-45 27-105 28v90M263 5h-29q-31 0-50-18-19-19-19-48 0-29 19-47 19-19 50-19h30q31 0 50 18 18 18 18 48 0 29-19 48-19 18-50 18"],
		"@": [600, "M395 179h-70q-90 0-155-35-65-35-101-100-36-65-36-155v-339q0-90 34-155 34-65 97-100 63-35 151-35 80 0 138 31 57 30 88 85 31 54 31 126v433h-95l6-55h-19q-6 23-25 39-30 26-79 26-63 0-97-42-35-42-35-119v-114q0-77 35-119 34-42 97-42 49 0 79 25 21 19 27 46h18l-16-68v-10q0-45-18-79-18-34-52-53-34-20-83-20-85 0-131 53-47 52-47 147v339q0 93 50 144 49 51 138 51h70v95M400-131q36 0 52-21 16-21 16-68v-110q0-42-17-63-17-22-51-22-34 0-51 22-17 21-17 63v114q0 45 17 65 17 20 51 20"],
		"A": [600, "M163 0h-128l184-730h161l185 730h-128l-40-177h-194l-40 177M270-476l-44 197h148l-44-196q-11-49-19-88-8-40-11-58-3 18-10 58-8 39-20 87"],
		"B": [600, "M312 0h-235v-730h224q106 0 168 51 62 50 62 137 0 49-22 85-22 36-59 56-25 13-54 18 33 4 62 17 41 21 66 61 24 40 24 97 0 63-29 110-29 47-81 73-53 25-126 25M199-328v224h105q55 0 87-29 31-30 31-81 0-51-31-82-32-32-87-32h-105M199-626v197h100q50 0 79-26 28-27 28-73 0-46-28-72-29-26-79-26h-100"],
		"C": [600, "M304 10q-70 0-122-26-53-27-81-75-29-49-29-115v-318q0-67 29-115 28-48 81-74 52-27 122-27 71 0 123 27 51 26 80 74 29 48 29 115h-126q0-52-27-79-28-27-79-27-51 0-79 27-28 27-28 78v319q0 51 28 79 28 27 79 27 51 0 79-27 27-28 27-79h126q0 65-29 114-29 49-80 76-52 26-123 26"],
		"D": [600, "M292 0h-217v-730h217q74 0 129 28 54 28 84 79 30 51 30 121v273q0 69-30 121-30 51-84 80-55 28-129 28M200-615v500h92q54 0 86-30 32-31 32-84v-273q0-52-32-82-32-31-86-31h-92"],
		"E": [600, "M526 0h-438v-730h438v109h-315v190h280v108h-280v214h315v109"],
		"F": [600, "M205 0h-125v-730h454v116h-331v195h305v116h-303v303"],
		"G": [600, "M304 10q-70 0-122-26-53-27-81-75-29-49-29-115v-318q0-67 29-115 28-48 81-74 52-27 122-27 71 0 123 27 51 26 80 74 29 48 29 115h-126q0-52-27-79-28-27-79-27-51 0-79 27-28 27-28 78v319q0 51 28 79 28 28 79 28 51 0 79-28 27-28 27-79v-74h-124v-108h250v182q0 66-29 115-29 48-80 75-52 26-123 26"],
		"H": [600, "M202 0h-125v-730h125v293h196v-293h125v730h-125v-321h-196v321"],
		"I": [600, "M510 0h-420v-110h147v-510h-147v-110h420v110h-147v510h147v110"],
		"J": [600, "M270 11q-111 0-175-61-65-62-65-166h125q0 55 31 86 31 31 84 31 53 0 84-30 31-31 31-86v-399h-170v-116h295v515q0 105-64 166-65 60-176 60"],
		"K": [600, "M201 0h-125v-730h125v295h87l137-295h136l-163 350 171 380h-139l-144-321h-85v321"],
		"L": [600, "M538 0h-435v-730h125v614h310v116"],
		"M": [600, "M173 0h-117v-730h148l71 232q11 35 18 64 7 29 9 42 2-13 9-42 7-29 17-64l68-232h148v730h-117v-227q0-50 3-109 3-59 7-118 4-59 10-112 5-53 9-93l-98 345h-114l-101-345q5 38 10 90 5 51 10 110 4 58 7 118 3 60 3 114v227"],
		"N": [600, "M186 0h-114v-730h153l203 590q-3-32-6-75-4-44-6-89-2-46-2-80v-346h114v730h-153l-201-590q2 29 5 70 3 41 5 84 2 43 2 79v357"],
		"O": [600, "M300 10q-70 0-121-26-52-27-79-75-28-49-28-115v-318q0-66 28-114 27-49 79-75 51-27 121-27 71 0 122 27 51 26 79 75 27 48 27 113v319q0 66-27 115-28 48-79 75-51 26-122 26M300-100q51 0 77-27 26-28 26-79v-318q0-52-26-79-26-27-77-27-51 0-77 27-26 27-26 79v318q0 51 27 79 26 27 76 27"],
		"P": [600, "M202 0h-125v-730h243q73 0 128 28 54 28 84 79 30 50 30 118 0 67-30 118-31 51-85 79-54 28-127 28h-118v280M202-617v224h118q52 0 84-30 31-31 31-82 0-52-31-82-32-30-84-30h-118"],
		"Q": [600, "M544 180h-135l-103-170q-3 0-6 0-70 0-122-27-52-27-81-76-29-50-29-115v-314q0-67 29-115 29-49 81-76 52-27 122-27 70 0 122 27 52 27 81 76 29 49 29 115v314q0 66-28 116-29 49-81 75l121 197M300-100q52 0 80-28 27-29 27-80v-314q0-52-28-80-29-29-79-29-50 0-78 29-29 28-29 80v314q0 51 28 80 28 28 79 28"],
		"R": [600, "M201 0h-125v-730h231q73 0 127 27 53 27 83 76 30 48 30 114 0 72-36 127-37 55-99 78l145 308h-140l-127-290h-89v290M201-620v220h106q53 0 83-29 30-29 30-80 0-52-30-81-30-30-83-30h-106"],
		"S": [600, "M302 10q-75 0-130-25-55-25-84-71-30-47-31-110h125q0 45 33 71 32 25 88 25 54 0 85-25 30-25 30-69 0-37-21-64-22-28-62-38l-84-23q-86-22-132-79-47-57-47-138 0-62 28-108 28-46 80-71 51-25 121-25 106 0 168 55 62 54 63 146h-125q0-43-28-67-28-25-79-25-49 0-76 23-27 23-27 65 0 38 21 65 20 26 59 37l87 24q87 22 133 79 46 56 46 139 0 62-30 110-30 47-84 73-54 26-127 26"],
		"T": [600, "M363 0h-126v-614h-191v-116h508v116h-191v614"],
		"U": [600, "M300 10q-107 0-167-58-61-59-61-160v-522h126v521q0 52 26 81 26 29 76 29 49 0 76-29 26-29 26-81v-521h126v522q0 101-60 160-60 58-168 58"],
		"V": [600, "M381 0h-162l-184-730h130l110 476q9 35 17 75 8 40 12 65 4-25 11-65 7-40 15-76l109-475h126l-184 730"],
		"W": [600, "M230 0h-139l-75-730h108l44 510q2 17 4 42 1 24 3 49 1 25 1 44 2-19 4-44 2-25 5-49 2-25 4-42l60-510h105l56 510q3 17 6 42 2 24 5 49 3 25 5 44 1-19 2-44 1-25 3-49 1-25 3-42l43-510h107l-79 730h-138l-54-512q-2-19-4-44-3-26-5-51-2-26-3-44-1 18-3 44-3 25-5 51-2 25-4 44l-59 512"],
		"X": [600, "M164 0h-136l202-374-190-356h140l92 183q10 20 18 39 8 18 12 28 3-10 11-28 8-19 18-39l93-183h136l-190 353 202 377h-140l-103-202q-10-20-18-39-9-19-13-30-4 11-12 30-8 19-18 39l-104 202"],
		"Y": [600, "M363 0h-126v-265l-214-465h131l114 253q13 30 22 59 9 29 12 45 4-16 13-45 8-29 21-59l111-253h130l-214 465v265"],
		"Z": [600, "M521 0h-442v-119l293-495h-286v-116h424v119l-294 495h305v116"],
		"[": [600, "M465 110h-280v-940h280v115h-155v710h155v115"],
		"\\": [600, "M539 110h-130l-349-940h130l349 940"],
		"]": [600, "M415 110h-280v-115h155v-710h-155v-115h280v940"],
		"^": [600, "M184-340h-116l173-390h120l171 390h-117l-92-230q-8-22-13-41-6-19-8-29-2 10-8 29-7 19-15 41l-95 230"],
		"_": [600, "M540 138h-480v-113h480v113"],
		"`": [600, "M408-645h-129l-116-140h138l107 140"],
		"a": [600, "M239 10q-85 0-134-45-49-45-49-121 0-81 54-125 54-44 153-44h137v-47q0-40-26-62-26-23-71-23-41 0-68 18-27 18-32 49h-122q9-78 70-124 61-46 156-46 101 0 160 51 58 50 58 136v373h-121v-96h-2q-8 42-43 70-45 36-120 36M280-84q53 0 87-27 33-27 33-70v-67h-135q-38 0-61 22-23 22-23 58 0 39 27 62 26 22 72 22"],
		"b": [600, "M347 10q-68 0-108-39-31-29-38-76h-2v105h-122v-730h125v154l-4 131h3q7-47 38-77 40-38 108-38 83 0 133 57 50 57 50 154v149q0 96-50 153-50 57-133 57M303-98q48 0 75-28 27-28 27-80v-138q0-52-27-80-27-28-75-28-47 0-74 29-27 28-27 79v138q0 51 27 80 27 28 74 28"],
		"c": [600, "M303 10q-70 0-122-26-53-27-82-75-29-49-29-115v-138q0-67 29-115 29-48 82-74 52-27 122-27 104 0 166 54 62 53 65 145h-125q-3-43-30-66-28-24-76-24-50 0-79 28-29 27-29 78v139q0 51 29 79 29 28 79 28 48 0 76-23 27-24 30-67h125q-3 92-65 146-62 53-166 53"],
		"d": [600, "M253 10q-82 0-132-57-51-57-51-153v-149q0-97 50-154 50-57 133-57 68 0 108 38 31 30 38 77h3l-4-131v-154h125v730h-122v-105h-2q-7 47-38 76-40 39-108 39M297-98q48 0 75-28 26-29 26-80v-138q0-51-26-79-27-29-75-29-48 0-75 28-27 28-27 80v138q0 52 27 80 27 28 75 28"],
		"e": [600, "M301 10q-70 0-122-27-52-27-80-75-29-49-29-114v-138q0-65 29-113 28-49 80-76 52-27 122-27 69 0 121 27 51 27 80 76 28 48 28 113v99h-339v39q0 58 28 88 28 29 83 29 42 0 68-14 26-15 33-43h123q-14 71-75 114-62 42-150 42M191-323l218-2v-20q0-57-27-87-27-31-81-31-54 0-82 31-28 31-28 88v21"],
		"f": [600, "M330 0h-125v-376h-151v-113h151v-83q0-72 48-115 48-43 127-43h161v110h-158q-24 0-38 14-15 13-15 36v81h211v113h-211v376"],
		"g": [600, "M317 180h-165v-104h163q42 0 63-20 21-21 21-59v-41l2-103h-2q-6 48-37 77-40 38-107 38-84 0-133-57-50-57-50-154v-107q0-96 50-153 49-57 133-57 67 0 107 37 31 30 37 78h2l-3-105h125v550q0 83-55 132-55 48-151 48M297-140q48 0 75-28 26-29 26-80v-96q0-51-26-79-27-29-75-29-48 0-74 28-26 28-26 80v96q0 52 26 80 26 28 74 28"],
		"h": [600, "M202 0h-125v-730h125v180l-3 105h2q7-48 38-77 39-38 108-38 81 0 130 54 48 54 48 145v361h-125v-348q0-50-26-77-26-27-73-27-46 0-72 28-27 28-27 80v344"],
		"i": [600, "M558 0h-482v-114h192v-323h-167v-113h287v436h170v114M318-642q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"j": [600, "M236 180h-154v-116h147q50 0 77-27 27-27 27-76v-395h-221v-116h346v514q0 100-60 158-60 58-162 58M391-642q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"k": [600, "M205 0h-125v-730h125v396h87l134-216h140l-166 266 169 284h-143l-134-228h-87v228"],
		"l": [600, "M559 0h-175q-54 0-94-22-41-22-64-62-23-41-23-94v-439h-176v-113h301v552q0 30 18 48 17 17 47 17h166v113"],
		"m": [600, "M162 0h-110v-550h102v74h5q4-34 25-56 26-28 67-28 44 0 69 36 13 20 19 48h5q4-34 25-56 26-28 69-28 51 0 81 38 30 38 30 103v419h-110v-414q0-27-12-42-12-16-35-16-22 0-34 15-13 15-13 43v414h-90v-414q0-28-12-43-12-15-35-15-23 0-34 15-12 15-12 43v414"],
		"n": [600, "M202 0h-125v-550h122v105h2q7-48 38-77 39-38 108-38 81 0 130 54 48 54 48 145v361h-125v-348q0-50-26-77-26-27-73-27-46 0-72 28-27 28-27 80v344"],
		"o": [600, "M300 9q-70 0-121-26-52-27-80-75-29-49-29-115v-136q0-66 29-114 28-49 80-75 51-27 121-27 71 0 122 27 51 26 80 75 28 48 28 113v137q0 66-28 115-29 48-80 75-51 26-122 26M300-100q50 0 78-27 27-28 27-80v-136q0-53-27-80-28-27-78-27-49 0-77 27-28 27-28 80v136q0 52 28 80 28 27 77 27"],
		"p": [600, "M202 180h-125v-730h122v105h2q7-47 38-77 40-38 108-38 83 0 133 57 50 57 50 153v149q0 64-22 112-23 47-64 73-41 26-97 26-68 0-108-39-31-29-38-76h-3l4 131v154M303-98q48 0 75-28 27-28 27-80v-138q0-52-27-80-27-28-75-28-47 0-74 29-27 28-27 79v138q0 51 27 80 27 28 74 28"],
		"q": [600, "M523 180h-125v-154l4-131h-4q-7 47-37 76-40 39-108 39-83 0-132-57-49-57-49-154v-149q0-96 50-153 49-57 131-57 68 0 108 38 30 30 37 77h3v-105h122v730M297-98q48 0 75-28 26-29 26-80v-138q0-51-26-79-27-29-75-29-48 0-74 28-26 28-26 80v138q0 52 26 80 26 28 74 28"],
		"r": [600, "M219 0h-125v-550h118v105q10-43 34-70 40-45 118-45 89 0 140 55 51 55 51 152v40h-131v-31q0-53-27-82-28-29-76-29-49 0-75 29-27 29-27 82v344"],
		"s": [600, "M323 9h-44q-63 0-110-20-47-20-73-55-27-36-29-84h125q2 26 26 42 23 16 61 16h44q46 0 69-18 23-18 23-49 0-29-20-45-21-17-64-22l-68-10q-94-13-138-50-44-37-44-111 0-77 52-119 52-43 153-43h38q92 0 147 41 55 41 59 110h-125q-3-22-24-36-22-14-57-14h-38q-43 0-62 16-20 15-20 45 0 28 17 42 17 13 55 19l71 10q98 14 145 53 46 38 46 113 0 80-54 125-55 44-161 44"],
		"t": [600, "M519 0h-159q-79 0-123-44-45-44-45-121v-272h-149v-113h149v-155h126v155h211v113h-211v272q0 52 51 52h150v113"],
		"u": [600, "M300 10q-105 0-165-58-60-59-60-160v-342h125v341q0 53 26 82 26 28 74 28 47 0 74-28 26-29 26-82v-341h125v342q0 101-61 160-61 58-164 58"],
		"v": [600, "M381 0h-161l-181-550h128l105 334q9 30 18 62 8 32 12 51 5-19 13-51 8-32 16-61l103-335h127l-180 550"],
		"w": [600, "M233 0h-129l-84-550h104l46 337q4 29 8 64 3 35 5 58 3-23 8-58 5-35 9-64l52-337h97l51 337q4 29 9 65 5 35 8 58 2-24 7-59 4-36 7-64l49-337h100l-86 550h-129l-48-339q-4-28-9-62-5-35-8-57-3 22-7 57-5 34-10 62l-50 339"],
		"x": [600, "M177 0h-141l192-284-179-266h141l85 135q8 12 15 27 6 15 10 24 4-9 11-24 7-15 14-27l86-135h141l-179 266 191 284h-142l-95-151q-8-13-15-28-7-15-12-24-4 9-11 24-7 15-15 28l-97 151"],
		"y": [600, "M297 180h-131l77-210-205-520h137l102 281q8 23 16 56 8 32 12 53 5-21 13-53 8-33 16-56l96-281h132l-265 730"],
		"z": [600, "M522 0h-444v-113l287-327h-278v-110h424v113l-290 327h301v110"],
		"{": [600, "M521 111h-69q-56 0-98-22-43-22-65-61-22-40-19-95l10-152q3-41-16-62-20-21-66-21h-119v-115h119q46 0 66-21 19-21 16-61l-10-157q-3-54 19-93 22-39 65-60 42-21 98-21h69v115h-51q-36 0-56 17-21 17-19 54l10 156q4 59-35 95-27 25-69 33 41 7 69 32 39 37 35 97l-10 156q-1 33 20 52 20 18 55 18h51v116"],
		"|": [600, "M363 110h-126v-940h126v940"],
		"}": [600, "M148 111h-69v-116h51q35 0 56-18 21-19 19-52l-10-156q-4-60 36-97 27-25 68-32-41-8-68-33-40-36-36-95l10-156q2-37-18-54-21-17-57-17h-51v-115h69q56 0 99 21 42 21 64 60 22 39 19 93l-10 157q-3 40 17 61 20 21 65 21h119v115h-119q-45 0-65 21-20 21-17 62l10 152q3 55-19 95-22 39-64 61-43 22-99 22"],
		"~": [600, "M156-255h-106v-79q0-62 40-99 40-37 105-37 41 0 68 14 27 14 46 34 18 20 33 41 14 20 29 34 15 13 35 13 19 0 29-11 9-12 9-32v-73h106v79q0 61-39 99-40 37-106 37-41 0-68-14-27-14-45-34-19-20-33-40-15-21-30-34-15-14-35-14-18 0-28 11-10 11-10 32v73"],
		"¡": [600, "M368 180h-136v-145l22-353h92l22 353v145M313-424h-26q-32 0-51-18-20-19-20-49 0-29 20-46 20-18 52-18h25q32 0 52 18 19 17 19 47 0 29-19 48-20 18-52 18"],
		"¢": [600, "M338 140h-63v-131q-53-4-94-26-53-26-82-74-29-49-29-115v-138q0-67 29-115 29-48 82-75 41-21 94-25v-131h63v132q80 7 131 51 62 54 65 146h-125q-3-43-30-67-17-14-41-19v344q24-5 41-20 27-23 30-66h125q-3 92-65 145-51 45-131 52v132M275-101v-348q-31 6-51 25-29 28-29 79v139q0 51 29 79 20 20 51 26"],
		"£": [600, "M535 0h-460v-135q24-14 49-35 25-21 43-46 17-25 17-50 0-14-1-27h-114v-104h67q-14-18-28-36-18-21-29-48-12-27-12-65 0-57 29-100 28-44 81-69 52-25 123-25 69 0 120 25 51 25 80 71 29 45 31 106h-127q-2-40-30-66-29-27-77-27-49 0-77 26-28 25-28 66 0 27 11 48 11 20 27 39 15 19 31 42 4 6 8 13h166v104h-137q0 9 0 18 0 43-21 76-21 33-52 54-31 21-60 30h370v115"],
		"¤": [600, "M562-178l-68 67-88-87q-22 13-49 20-27 7-56 7-29 0-56-7-27-7-50-20l-86 86-67-67 84-84q-15-23-23-51-8-29-8-59 0-30 8-57 8-28 23-51l-86-87 67-68 88 88q23-13 50-20 27-7 56-7 61 0 109 29l84-84 66 66-84 84q14 23 22 50 7 27 7 57 0 30-7 58-8 27-23 50l87 87M301-255q33 0 59-15 26-16 41-43 15-27 15-60 0-34-15-60-15-27-41-42-26-16-59-16-33 0-59 16-27 15-42 42-16 26-16 60 0 33 16 60 15 27 42 43 26 15 59 15"],
		"¥": [600, "M237-264h-177v-93h135l-172-373h131l114 253q13 30 22 59 9 29 12 45 4-16 13-45 8-29 21-59l111-253h130l-172 373h135v93h-177v63h177v93h-177v108h-126v-108h-177v-93h177v-63"],
		"¦": [600, "M363-450h-126v-380h126v380M363 110h-126v-380h126v380"],
		"§": [600, "M314 155h-30q-63 0-111-19-49-19-78-54-29-35-37-83h127q8 25 35 41 27 16 64 16h30q50 0 78-20 27-21 27-54 0-29-21-48-22-20-68-29l-92-20q-79-16-124-59-46-44-46-103 0-58 37-94 36-37 99-43v-7q-29-4-60-21-32-17-53-49-21-32-21-80 0-78 57-123 57-46 159-46h30q93 0 151 40 58 39 67 109h-127q-5-21-29-35-25-15-62-15h-30q-46 0-70 19-24 18-24 49 0 26 21 46 20 19 59 27l98 21q81 18 126 62 45 44 45 105 0 58-37 95-37 37-101 40v7q30 3 62 20 32 17 55 50 22 32 22 83 0 79-60 126-60 46-168 46M257-211l64 13q29 6 51-4 22-11 34-34 12-24 12-57 0-33-20-58-20-25-53-32l-63-13q-28-6-48 5-21 10-32 33-12 23-12 56 0 35 19 61 18 25 48 30"],
		"¨": [600, "M417-642q-33 0-53-19-20-20-20-53 0-33 20-52 20-20 53-20 34 0 54 20 20 19 20 52 0 33-20 53-20 19-54 19M183-642q-34 0-54-19-20-20-20-53 0-33 20-52 20-20 54-20 33 0 53 20 20 19 20 52 0 33-20 53-20 19-53 19"],
		"©": [600, "M300-110q-76 0-133-30-58-30-90-84-32-54-32-126v-150q0-72 32-126 32-54 90-84 57-30 133-30 77 0 134 30 57 30 89 84 32 54 32 126v150q0 72-32 126-32 54-89 84-57 30-134 30M300-160q60 0 105-23 45-24 70-67 25-43 25-100v-150q0-57-25-99-25-43-70-67-45-24-105-24-60 0-105 24-45 24-70 67-25 42-25 99v150q0 57 25 100 25 43 70 67 45 23 105 23M305-245q-59 0-95-33-36-34-36-88v-118q0-54 36-87 36-34 95-34 58 0 94 34 36 33 36 87h-77q0-25-14-39-15-15-39-15-24 0-39 15-15 14-15 39v118q0 25 15 40 15 14 39 14 24 0 39-14 14-15 14-40h77q0 54-35 88-36 33-95 33"],
		"ª": [600, "M426-455h-65v-55h-3q-10 28-34 44-24 16-56 16-44 0-71-24-28-24-28-63 0-39 30-62 30-24 81-24h78v-27q0-18-14-28-15-10-39-10-22 0-36 9-15 8-17 22h-68q7-38 40-60 32-23 81-23 55 0 88 25 33 24 33 65v195M358-555v-22h-78q-20 0-31 10-12 10-12 29 0 18 14 29 14 11 36 11 33 0 52-15 19-16 19-42"],
		"«": [600, "M579-40h-136l-179-240 180-240h135l-184 238 184 242M336-40h-136l-179-240 180-240h135l-184 238 184 242"],
		"¬": [600, "M530-187h-123v-133h-337v-115h460v248"],
		"®": [600, "M300-110q-76 0-133-30-58-30-90-84-32-54-32-126v-150q0-72 32-126 32-54 90-84 57-30 133-30 77 0 134 30 57 30 89 84 32 54 32 126v150q0 72-32 126-32 54-89 84-57 30-134 30M300-160q60 0 105-23 45-24 70-67 25-43 25-100v-150q0-57-25-99-25-43-70-67-45-24-105-24-60 0-105 24-45 24-70 67-25 42-25 99v150q0 57 25 100 25 43 70 67 45 23 105 23M433-250h-76l-55-137h-46v137h-72v-350h120q56 0 90 30 33 29 33 78 0 49-33 77-11 9-24 15l63 150M256-544v98h48q23 0 37-13 13-14 13-36 0-22-13-35-14-14-37-14h-48"],
		"¯": [600, "M472-661h-344v-96h344v96"],
		"°": [600, "M300-450q-67 0-108-40-42-40-42-105 0-65 42-105 41-40 108-40 68 0 109 40 41 40 41 105 0 65-41 105-41 40-109 40M299-509q37 0 60-24 22-24 22-62 0-39-22-62-23-24-59-24-37 0-59 24-22 23-22 62 0 38 22 62 22 24 58 24"],
		"±": [600, "M533 0h-466v-94h174v-181h-179v-115h179v-180h124v180h179v115h-179v181h168v94"],
		"²": [600, "M463-405h-305v-93l169-119q20-13 32-34 11-22 11-44 0-33-19-52-19-19-51-19-31 0-50 19-20 19-20 52h-84q1-66 43-105 42-40 111-40 71 0 113 39 42 39 42 105 0 37-23 74-23 37-62 63l-117 79h210v75"],
		"³": [600, "M284-395q-71 0-114-38-43-39-43-105h84q0 33 20 51 20 18 53 18 33 0 52-18 18-18 18-52 0-33-18-52-19-19-51-19h-30v-66l85-79h-182v-75h254v84l-82 76q42 7 71 34 39 36 39 97 0 66-43 105-43 39-113 39"],
		"´": [600, "M320-645h-126l106-140h134l-114 140"],
		"µ": [600, "M194 180h-119v-730h125v344q0 52 25 80 24 27 75 27 50 0 75-27 25-28 25-80v-344h125v344q0 101-56 159-57 57-156 57-46 0-78-14-32-14-50-34-19-20-24-38h-7q1 0 6 15 5 15 11 36 5 21 6 38l17 167"],
		"¶": [600, "M344 180h-98v-490q-85 0-137-47-53-47-53-123v-80q0-77 53-123 52-47 137-47h98v910M520 180h-98v-910h98v910"],
		"·": [600, "M300-255q-43 0-68-25-26-25-26-68 0-43 26-68 25-26 68-26 43 0 69 26 25 25 25 68 0 43-25 68-26 25-69 25"],
		"¸": [600, "M296 216h-100v-64h76q24 0 39-11 14-12 14-25 0-20-29-33-30-14-83-14l35-89h67l-20 57q29 3 60 13 30 10 52 30 21 19 21 48 0 35-36 62-37 26-96 26"],
		"¹": [600, "M469-405h-320v-76h132v-274l-123 88v-90l98-73h110v349h103v76"],
		"º": [600, "M300-448q-57 0-92-32-35-32-35-82v-62q0-51 35-82 35-32 92-32 57 0 92 32 35 31 35 82v62q0 50-35 82-35 32-92 32M300-505q26 0 43-16 16-16 16-41v-62q0-26-16-41-17-15-43-15-26 0-42 15-17 15-17 41v62q0 25 17 41 16 16 42 16"],
		"»": [600, "M399-40h-134l181-240-182-240h136l179 240-180 240M156-40h-134l181-240-182-240h136l179 240-180 240"],
		"¼": [600, "M283-404h-249v-65h116v-208q-5 8-15 20-11 12-22 21l-61 50v-87l73-56h102v260h89l132-261h74l-370 730h-74l205-404M545 0h-77v-64h-169v-92l126-169h86l-135 183v16h92v-81h77v207"],
		"½": [600, "M283-405h-249v-65h116v-208q-5 9-15 21-11 11-22 20l-61 50v-86l73-57h102v260h89l132-260h74l-370 730h-74l205-405M579 0h-267v-79l134-75q26-15 38-30 12-16 12-34 0-23-14-36-14-14-37-14-25 0-40 14-15 14-15 38h-78q1-51 38-82 37-32 95-32 57 0 93 29 36 29 36 78 0 33-23 62-23 29-70 53l-72 40v10q11-2 30-4 19-3 36-3h104v65"],
		"¾": [600, "M152 0h-74l370-730h74l-370 730M155-400q-61 0-97-29-37-29-37-76h77q0 20 16 32 15 11 41 11 24 0 39-12 15-13 15-34 0-21-15-33-15-13-38-13h-30v-62l69-55h-150v-59h226v59l-80 62q38 5 64 27 32 28 32 74 0 48-36 78-36 30-96 30M545 0h-77v-64h-169v-92l126-169h86l-135 183v16h92v-81h77v207"],
		"¿": [600, "M477 170h-143q-73 0-127-26-54-26-84-73-31-48-31-111 0-60 25-105 25-45 71-71 45-26 105-27v-90h111l3 200h-80q-50 0-79 25-30 24-30 68 0 43 30 68 29 25 80 25h149v117M364-423h-25q-32 0-51-18-20-19-20-49 0-30 20-47 19-18 51-18h25q32 0 52 18 19 17 19 47 0 30-19 49-20 18-52 18"],
		"À": [600, "M163 0h-128l184-730h161l185 730h-128l-40-177h-194l-40 177M270-476l-44 197h148l-44-196q-11-49-19-88-8-40-11-58-3 18-10 58-8 39-20 87M378-810h-129l-116-140h138l107 140"],
		"Á": [600, "M163 0h-128l184-730h161l185 730h-128l-40-177h-194l-40 177M270-476l-44 197h148l-44-196q-11-49-19-88-8-40-11-58-3 18-10 58-8 39-20 87M350-810h-126l106-140h134l-114 140"],
		"Â": [600, "M163 0h-128l184-730h161l185 730h-128l-40-177h-194l-40 177M270-476l-44 197h148l-44-196q-11-49-19-88-8-40-11-58-3 18-10 58-8 39-20 87M226-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Ã": [600, "M163 0h-128l184-730h161l185 730h-128l-40-177h-194l-40 177M270-476l-44 197h148l-44-196q-11-49-19-88-8-40-11-58-3 18-10 58-8 39-20 87M370-806q-31 0-50-9-20-10-33-23-13-13-24-22-12-10-28-10-13 0-21 9-9 8-9 24v26h-77v-33q0-49 29-79 28-31 73-31 31 0 51 10 19 9 32 22 13 13 25 23 11 9 27 9 14 0 22-7 8-8 8-24v-28h77v33q0 49-28 80-28 30-74 30"],
		"Ä": [600, "M163 0h-128l184-730h161l185 730h-128l-40-177h-194l-40 177M270-476l-44 197h148l-44-196q-11-49-19-88-8-40-11-58-3 18-10 58-8 39-20 87M417-808q-33 0-53-19-20-20-20-53 0-34 20-53 20-20 53-20 34 0 54 20 20 19 20 53 0 33-20 53-20 19-54 19M183-808q-34 0-54-19-20-20-20-53 0-34 20-53 20-20 54-20 33 0 53 20 20 19 20 53 0 33-20 53-20 19-53 19"],
		"Å": [600, "M163 0h-128l184-730h161l185 730h-128l-40-177h-194l-40 177M270-476l-44 197h148l-44-196q-11-49-19-88-8-40-11-58-3 18-10 58-8 39-20 87M300-758q-59 0-95-34-37-34-37-88 0-55 37-88 36-34 95-34 59 0 96 34 36 34 36 88 0 55-36 89-37 33-96 33M300-821q27 0 44-16 16-17 16-43 0-27-16-43-17-16-44-16-27 0-43 16-17 16-17 43 0 26 17 43 16 16 43 16"],
		"Æ": [600, "M134 0h-122l141-730h423v107h-172v194h147v110h-147v211h172v108h-280v-181h-130l-32 181M244-623l-63 350h115v-350h-52"],
		"Ç": [600, "M304 216h-100v-64h76q24 0 39-11 14-12 14-25 0-20-29-33-30-14-83-14l25-64q-35-7-64-22-53-26-81-74-29-49-29-115v-318q0-67 29-115 28-48 81-74 52-27 122-27 71 0 123 27 51 26 80 75 29 48 29 114h-126q0-52-27-79-28-27-79-27-51 0-79 27-28 27-28 78v319q0 51 28 79 28 27 79 27 51 0 79-27 27-28 27-79h126q0 65-29 114-29 49-80 75-49 25-115 27l-9 27q29 3 60 13 30 10 51 30 21 19 21 48 0 35-36 62-36 26-95 26"],
		"È": [600, "M526 0h-438v-730h438v109h-315v190h280v108h-280v214h315v109M398-810h-129l-116-140h138l107 140"],
		"É": [600, "M526 0h-438v-730h438v109h-315v190h280v108h-280v214h315v109M370-810h-126l106-140h134l-114 140"],
		"Ê": [600, "M526 0h-438v-730h438v109h-315v190h280v108h-280v214h315v109M246-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Ë": [600, "M526 0h-438v-730h438v109h-315v190h280v108h-280v214h315v109M437-808q-33 0-53-19-20-20-20-53 0-34 20-53 20-20 53-20 34 0 54 20 20 19 20 53 0 33-20 53-20 19-54 19M203-808q-34 0-54-19-20-20-20-53 0-34 20-53 20-20 54-20 33 0 53 20 20 19 20 53 0 33-20 53-20 19-53 19"],
		"Ì": [600, "M510 0h-420v-110h147v-510h-147v-110h420v110h-147v510h147v110M378-810h-129l-116-140h138l107 140"],
		"Í": [600, "M510 0h-420v-110h147v-510h-147v-110h420v110h-147v510h147v110M350-810h-126l106-140h134l-114 140"],
		"Î": [600, "M510 0h-420v-110h147v-510h-147v-110h420v110h-147v510h147v110M226-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Ï": [600, "M510 0h-420v-110h147v-510h-147v-110h420v110h-147v510h147v110M417-808q-33 0-53-19-20-20-20-53 0-34 20-53 20-20 53-20 34 0 54 20 20 19 20 53 0 33-20 53-20 19-54 19M183-808q-34 0-54-19-20-20-20-53 0-34 20-53 20-20 54-20 33 0 53 20 20 19 20 53 0 33-20 53-20 19-53 19"],
		"Ð": [600, "M75-329h-65v-87h65v-314h217q74 0 129 28 54 28 84 79 30 51 30 121v273q0 69-30 121-30 51-84 80-55 28-129 28h-217v-329M200-329v214h92q54 0 86-30 32-31 32-84v-273q0-52-32-82-32-31-86-31h-92v199h90v87h-90"],
		"Ñ": [600, "M186 0h-114v-730h153l203 590q-3-32-6-75-4-44-6-89-2-46-2-80v-346h114v730h-153l-201-590q2 29 5 70 3 41 5 84 2 43 2 79v357M370-806q-31 0-50-9-20-10-33-23-13-13-24-22-12-10-28-10-13 0-21 9-9 8-9 24v26h-77v-33q0-49 29-79 28-31 73-31 31 0 51 10 19 9 32 22 13 13 25 23 11 9 27 9 14 0 22-7 8-8 8-24v-28h77v33q0 49-28 80-28 30-74 30"],
		"Ò": [600, "M300 10q-70 0-121-26-52-27-79-75-28-49-28-115v-318q0-66 28-114 27-49 79-75 51-27 121-27 71 0 122 27 51 26 79 75 27 48 27 113v319q0 66-27 115-28 48-79 75-51 26-122 26M300-100q51 0 77-27 26-28 26-79v-318q0-52-26-79-26-27-77-27-51 0-77 27-26 27-26 79v318q0 51 27 79 26 27 76 27M378-810h-129l-116-140h138l107 140"],
		"Ó": [600, "M300 10q-70 0-121-26-52-27-79-75-28-49-28-115v-318q0-66 28-114 27-49 79-75 51-27 121-27 71 0 122 27 51 26 79 75 27 48 27 113v319q0 66-27 115-28 48-79 75-51 26-122 26M300-100q51 0 77-27 26-28 26-79v-318q0-52-26-79-26-27-77-27-51 0-77 27-26 27-26 79v318q0 51 27 79 26 27 76 27M350-810h-126l106-140h134l-114 140"],
		"Ô": [600, "M300 10q-70 0-121-26-52-27-79-75-28-49-28-115v-318q0-66 28-114 27-49 79-75 51-27 121-27 71 0 122 27 51 26 79 75 27 48 27 113v319q0 66-27 115-28 48-79 75-51 26-122 26M300-100q51 0 77-27 26-28 26-79v-318q0-52-26-79-26-27-77-27-51 0-77 27-26 27-26 79v318q0 51 27 79 26 27 76 27M226-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Õ": [600, "M300 10q-70 0-121-26-52-27-79-75-28-49-28-115v-318q0-66 28-114 27-49 79-75 51-27 121-27 71 0 122 27 51 26 79 75 27 48 27 113v319q0 66-27 115-28 48-79 75-51 26-122 26M300-100q51 0 77-27 26-28 26-79v-318q0-52-26-79-26-27-77-27-51 0-77 27-26 27-26 79v318q0 51 27 79 26 27 76 27M370-806q-31 0-50-9-20-10-33-23-13-13-24-22-12-10-28-10-13 0-21 9-9 8-9 24v26h-77v-33q0-49 29-79 28-31 73-31 31 0 51 10 19 9 32 22 13 13 25 23 11 9 27 9 14 0 22-7 8-8 8-24v-28h77v33q0 49-28 80-28 30-74 30"],
		"Ö": [600, "M300 10q-70 0-121-26-52-27-79-75-28-49-28-115v-318q0-66 28-114 27-49 79-75 51-27 121-27 71 0 122 27 51 26 79 75 27 48 27 113v319q0 66-27 115-28 48-79 75-51 26-122 26M300-100q51 0 77-27 26-28 26-79v-318q0-52-26-79-26-27-77-27-51 0-77 27-26 27-26 79v318q0 51 27 79 26 27 76 27M417-808q-33 0-53-19-20-20-20-53 0-34 20-53 20-20 53-20 34 0 54 20 20 19 20 53 0 33-20 53-20 19-54 19M183-808q-34 0-54-19-20-20-20-53 0-34 20-53 20-20 54-20 33 0 53 20 20 19 20 53 0 33-20 53-20 19-53 19"],
		"×": [600, "M299-245l-129 130-81-82 128-128-128-130 81-81 129 129 131-131 81 82-131 131 130 128-82 82-129-130"],
		"Ø": [600, "M127 40h-104l76-133q-27-48-27-113v-318q0-66 28-114 27-49 79-75 51-27 121-27 71 0 122 26 12 7 22 14l29-50h104l-70 123q21 45 21 102v319q0 66-27 115-28 48-79 75-51 26-122 26-70 0-121-27-8-3-15-8l-37 65M194-524v264l191-336q-3-4-6-7-28-27-79-27-51 0-78 27-28 27-28 79M300-100q51 0 79-27 27-28 27-79v-244l-184 323q28 27 78 27"],
		"Ù": [600, "M300 10q-107 0-167-58-61-59-61-160v-522h126v521q0 52 26 81 26 29 76 29 49 0 76-29 26-29 26-81v-521h126v522q0 101-60 160-60 58-168 58M378-810h-129l-116-140h138l107 140"],
		"Ú": [600, "M300 10q-107 0-167-58-61-59-61-160v-522h126v521q0 52 26 81 26 29 76 29 49 0 76-29 26-29 26-81v-521h126v522q0 101-60 160-60 58-168 58M350-810h-126l106-140h134l-114 140"],
		"Û": [600, "M300 10q-107 0-167-58-61-59-61-160v-522h126v521q0 52 26 81 26 29 76 29 49 0 76-29 26-29 26-81v-521h126v522q0 101-60 160-60 58-168 58M226-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Ü": [600, "M300 10q-107 0-167-58-61-59-61-160v-522h126v521q0 52 26 81 26 29 76 29 49 0 76-29 26-29 26-81v-521h126v522q0 101-60 160-60 58-168 58M417-808q-33 0-53-19-20-20-20-53 0-34 20-53 20-20 53-20 34 0 54 20 20 19 20 53 0 33-20 53-20 19-54 19M183-808q-34 0-54-19-20-20-20-53 0-34 20-53 20-20 54-20 33 0 53 20 20 19 20 53 0 33-20 53-20 19-53 19"],
		"Ý": [600, "M363 0h-126v-265l-214-465h131l114 253q13 30 22 59 9 29 12 45 4-16 13-45 8-29 21-59l111-253h130l-214 465v265M350-810h-126l106-140h134l-114 140"],
		"Þ": [600, "M203 0h-125v-730h125v141h134q70 0 120 26 50 25 78 72 27 46 27 111 0 96-60 153-61 56-165 56h-134v171M203-482v204h119q54 0 84-27 29-27 29-75 0-49-29-75-30-27-84-27h-119"],
		"ß": [600, "M190 0h-117v-523q0-65 28-114 28-49 79-76 51-27 119-27 71 0 124 24 52 23 82 66 29 42 29 101 0 51-22 89-23 38-65 58-16 8-35 13 22 6 40 15 45 23 71 66 25 42 25 99 0 62-29 110-30 47-82 73-53 26-124 26h-58v-107h51q53 0 84-29 30-30 30-81 0-50-30-79-31-29-84-29h-46v-97h44q48 0 76-28 27-29 27-75 0-50-29-79-29-29-80-29-49 0-78 30-30 29-30 80v523"],
		"à": [600, "M239 10q-85 0-134-45-49-45-49-121 0-81 54-125 54-44 153-44h137v-47q0-40-26-62-26-23-71-23-41 0-68 18-27 18-32 49h-122q9-78 70-124 61-46 156-46 101 0 160 51 58 50 58 136v373h-121v-96h-2q-8 42-43 70-45 36-120 36M280-84q53 0 87-27 33-27 33-70v-67h-135q-38 0-61 22-23 22-23 58 0 39 27 62 26 22 72 22M383-645h-129l-116-140h138l107 140"],
		"á": [600, "M239 10q-85 0-134-45-49-45-49-121 0-81 54-125 54-44 153-44h137v-47q0-40-26-62-26-23-71-23-41 0-68 18-27 18-32 49h-122q9-78 70-124 61-46 156-46 101 0 160 51 58 50 58 136v373h-121v-96h-2q-8 42-43 70-45 36-120 36M280-84q53 0 87-27 33-27 33-70v-67h-135q-38 0-61 22-23 22-23 58 0 39 27 62 26 22 72 22M355-645h-126l106-140h134l-114 140"],
		"â": [600, "M239 10q-85 0-134-45-49-45-49-121 0-81 54-125 54-44 153-44h137v-47q0-40-26-62-26-23-71-23-41 0-68 18-27 18-32 49h-122q9-78 70-124 61-46 156-46 101 0 160 51 58 50 58 136v373h-121v-96h-2q-8 42-43 70-45 36-120 36M280-84q53 0 87-27 33-27 33-70v-67h-135q-38 0-61 22-23 22-23 58 0 39 27 62 26 22 72 22M231-645h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"ã": [600, "M239 10q-85 0-134-45-49-45-49-121 0-81 54-125 54-44 153-44h137v-47q0-40-26-62-26-23-71-23-41 0-68 18-27 18-32 49h-122q9-78 70-124 61-46 156-46 101 0 160 51 58 50 58 136v373h-121v-96h-2q-8 42-43 70-45 36-120 36M280-84q53 0 87-27 33-27 33-70v-67h-135q-38 0-61 22-23 22-23 58 0 39 27 62 26 22 72 22M375-641q-31 0-50-9-20-10-33-23-13-13-24-22-12-10-28-10-13 0-21 9-9 8-9 24v26h-77v-33q0-49 29-79 28-31 73-31 31 0 51 10 19 9 32 22 13 13 25 23 11 9 27 9 14 0 22-7 8-8 8-24v-28h77v33q0 49-28 80-28 30-74 30"],
		"ä": [600, "M239 10q-85 0-134-45-49-45-49-121 0-81 54-125 54-44 153-44h137v-47q0-40-26-62-26-23-71-23-41 0-68 18-27 18-32 49h-122q9-78 70-124 61-46 156-46 101 0 160 51 58 50 58 136v373h-121v-96h-2q-8 42-43 70-45 36-120 36M280-84q53 0 87-27 33-27 33-70v-67h-135q-38 0-61 22-23 22-23 58 0 39 27 62 26 22 72 22M422-642q-33 0-53-19-20-20-20-53 0-33 20-52 20-20 53-20 34 0 54 20 20 19 20 52 0 33-20 53-20 19-54 19M188-642q-34 0-54-19-20-20-20-53 0-33 20-52 20-20 54-20 33 0 53 20 20 19 20 52 0 33-20 53-20 19-53 19"],
		"å": [600, "M239 10q-85 0-134-45-49-45-49-121 0-81 54-125 54-44 153-44h137v-47q0-40-26-62-26-23-71-23-41 0-68 18-27 18-32 49h-122q9-78 70-124 61-46 156-46 101 0 160 51 58 50 58 136v373h-121v-96h-2q-8 42-43 70-45 36-120 36M280-84q53 0 87-27 33-27 33-70v-67h-135q-38 0-61 22-23 22-23 58 0 39 27 62 26 22 72 22M305-603q-59 0-95-33-37-34-37-88 0-55 37-88 36-34 95-34 59 0 96 34 36 33 36 88 0 54-36 88-37 33-96 33M305-666q27 0 44-16 16-16 16-43 0-26-16-42-17-16-44-16-27 0-43 16-17 16-17 43 0 26 17 42 16 16 43 16"],
		"æ": [600, "M171 10q-61 0-98-40-38-40-38-106v-54q0-63 44-100 44-38 116-38h56v-77q0-33-13-49-14-17-41-17-25 0-39 17-15 16-15 46h-103q0-69 39-110 38-42 102-42 38 0 63 13 25 12 39 30 13 18 15 34h6q3-16 16-34 13-18 38-30 24-13 62-13 66 0 106 42 39 42 39 112v154h-214v108q0 30 15 48 15 17 40 17 27 0 42-15 14-15 14-42h103q0 65-40 106-40 40-105 40-38 0-63-12-25-13-37-31-13-18-16-34h-6q-3 16-17 34-15 18-41 31-27 12-69 12M195-79q26 0 41-17 15-18 15-48v-108h-55q-26 0-41 17-15 16-15 45v54q0 27 15 42 14 15 40 15M351-406v78h111v-78q0-31-14-48-15-17-42-17-25 0-40 18-15 17-15 47"],
		"ç": [600, "M299 216h-99v-64h75q24 0 39-11 14-12 14-25 0-20-29-33-30-14-82-14l25-65q-33-6-61-21-53-26-82-74-29-49-29-115v-138q0-67 29-115 29-48 82-74 52-27 122-27 104 0 166 54 62 53 65 145h-125q-3-43-30-66-28-24-76-24-50 0-79 28-29 27-29 78v139q0 51 29 79 29 28 79 28 48 0 76-23 27-24 30-67h125q-3 92-65 145-61 53-162 54l-9 27q29 3 60 13 30 10 52 30 21 19 21 48 0 35-36 62-36 26-96 26"],
		"è": [600, "M301 10q-70 0-122-27-52-27-80-75-29-49-29-114v-138q0-65 29-113 28-49 80-76 52-27 122-27 69 0 121 27 51 27 80 76 28 48 28 113v99h-339v39q0 58 28 88 28 29 83 29 42 0 68-14 26-15 33-43h123q-14 71-75 114-62 42-150 42M191-323l218-2v-20q0-57-27-87-27-31-81-31-54 0-82 31-28 31-28 88v21M378-645h-129l-116-140h138l107 140"],
		"é": [600, "M301 10q-70 0-122-27-52-27-80-75-29-49-29-114v-138q0-65 29-113 28-49 80-76 52-27 122-27 69 0 121 27 51 27 80 76 28 48 28 113v99h-339v39q0 58 28 88 28 29 83 29 42 0 68-14 26-15 33-43h123q-14 71-75 114-62 42-150 42M191-323l218-2v-20q0-57-27-87-27-31-81-31-54 0-82 31-28 31-28 88v21M350-645h-126l106-140h134l-114 140"],
		"ê": [600, "M301 10q-70 0-122-27-52-27-80-75-29-49-29-114v-138q0-65 29-113 28-49 80-76 52-27 122-27 69 0 121 27 51 27 80 76 28 48 28 113v99h-339v39q0 58 28 88 28 29 83 29 42 0 68-14 26-15 33-43h123q-14 71-75 114-62 42-150 42M191-323l218-2v-20q0-57-27-87-27-31-81-31-54 0-82 31-28 31-28 88v21M226-645h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"ë": [600, "M301 10q-70 0-122-27-52-27-80-75-29-49-29-114v-138q0-65 29-113 28-49 80-76 52-27 122-27 69 0 121 27 51 27 80 76 28 48 28 113v99h-339v39q0 58 28 88 28 29 83 29 42 0 68-14 26-15 33-43h123q-14 71-75 114-62 42-150 42M191-323l218-2v-20q0-57-27-87-27-31-81-31-54 0-82 31-28 31-28 88v21M417-642q-33 0-53-19-20-20-20-53 0-33 20-52 20-20 53-20 34 0 54 20 20 19 20 52 0 33-20 53-20 19-54 19M183-642q-34 0-54-19-20-20-20-53 0-33 20-52 20-20 54-20 33 0 53 20 20 19 20 52 0 33-20 53-20 19-53 19"],
		"ì": [600, "M558 0h-482v-114h192v-323h-167v-113h287v436h170v114M396-645h-129l-116-140h138l107 140"],
		"í": [600, "M558 0h-482v-114h192v-323h-167v-113h287v436h170v114M368-645h-126l106-140h134l-114 140"],
		"î": [600, "M558 0h-482v-114h192v-323h-167v-113h287v436h170v114M244-645h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"ï": [600, "M558 0h-482v-114h192v-323h-167v-113h287v436h170v114M435-642q-33 0-53-19-20-20-20-53 0-33 20-52 20-20 53-20 34 0 54 20 20 19 20 52 0 33-20 53-20 19-54 19M201-642q-34 0-54-19-20-20-20-53 0-33 20-52 20-20 54-20 33 0 53 20 20 19 20 52 0 33-20 53-20 19-53 19"],
		"ð": [600, "M300 4q-74 0-130-29-56-29-87-81-31-52-31-121 0-67 26-116 26-50 73-77 47-28 108-28 32 0 58 12 26 11 45 27 18 16 27 32h9q-1-7-17-33-17-27-54-75l-58-78-158 64v-95l103-42-70-94h141l37 51 158-63v95l-103 41 64 87q54 74 81 145 26 70 26 135 0 74-31 129-31 54-86 84-56 30-131 30M300-102q55 0 89-34 33-34 33-91 0-37-15-65-15-28-42-43-28-16-65-16-55 0-88 34-34 34-34 90 0 57 34 91 33 34 88 34"],
		"ñ": [600, "M202 0h-125v-550h122v105h2q7-48 38-77 39-38 108-38 81 0 130 54 48 54 48 145v361h-125v-348q0-50-26-77-26-27-73-27-46 0-72 28-27 28-27 80v344M375-641q-31 0-50-9-20-10-33-23-13-13-24-22-12-10-28-10-13 0-21 9-9 8-9 24v26h-77v-33q0-49 29-79 28-31 73-31 31 0 51 10 19 9 32 22 13 13 25 23 11 9 27 9 14 0 22-7 8-8 8-24v-28h77v33q0 49-28 80-28 30-74 30"],
		"ò": [600, "M300 9q-70 0-121-26-52-27-80-75-29-49-29-115v-136q0-66 29-114 28-49 80-75 51-27 121-27 71 0 122 27 51 26 80 75 28 48 28 113v137q0 66-28 115-29 48-80 75-51 26-122 26M300-100q50 0 78-27 27-28 27-80v-136q0-53-27-80-28-27-78-27-49 0-77 27-28 27-28 80v136q0 52 28 80 28 27 77 27M378-645h-129l-116-140h138l107 140"],
		"ó": [600, "M300 9q-70 0-121-26-52-27-80-75-29-49-29-115v-136q0-66 29-114 28-49 80-75 51-27 121-27 71 0 122 27 51 26 80 75 28 48 28 113v137q0 66-28 115-29 48-80 75-51 26-122 26M300-100q50 0 78-27 27-28 27-80v-136q0-53-27-80-28-27-78-27-49 0-77 27-28 27-28 80v136q0 52 28 80 28 27 77 27M350-645h-126l106-140h134l-114 140"],
		"ô": [600, "M300 9q-70 0-121-26-52-27-80-75-29-49-29-115v-136q0-66 29-114 28-49 80-75 51-27 121-27 71 0 122 27 51 26 80 75 28 48 28 113v137q0 66-28 115-29 48-80 75-51 26-122 26M300-100q50 0 78-27 27-28 27-80v-136q0-53-27-80-28-27-78-27-49 0-77 27-28 27-28 80v136q0 52 28 80 28 27 77 27M226-645h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"õ": [600, "M300 9q-70 0-121-26-52-27-80-75-29-49-29-115v-136q0-66 29-114 28-49 80-75 51-27 121-27 71 0 122 27 51 26 80 75 28 48 28 113v137q0 66-28 115-29 48-80 75-51 26-122 26M300-100q50 0 78-27 27-28 27-80v-136q0-53-27-80-28-27-78-27-49 0-77 27-28 27-28 80v136q0 52 28 80 28 27 77 27M370-641q-31 0-50-9-20-10-33-23-13-13-24-22-12-10-28-10-13 0-21 9-9 8-9 24v26h-77v-33q0-49 29-79 28-31 73-31 31 0 51 10 19 9 32 22 13 13 25 23 11 9 27 9 14 0 22-7 8-8 8-24v-28h77v33q0 49-28 80-28 30-74 30"],
		"ö": [600, "M300 9q-70 0-121-26-52-27-80-75-29-49-29-115v-136q0-66 29-114 28-49 80-75 51-27 121-27 71 0 122 27 51 26 80 75 28 48 28 113v137q0 66-28 115-29 48-80 75-51 26-122 26M300-100q50 0 78-27 27-28 27-80v-136q0-53-27-80-28-27-78-27-49 0-77 27-28 27-28 80v136q0 52 28 80 28 27 77 27M417-642q-33 0-53-19-20-20-20-53 0-33 20-52 20-20 53-20 34 0 54 20 20 19 20 52 0 33-20 53-20 19-54 19M183-642q-34 0-54-19-20-20-20-53 0-33 20-52 20-20 54-20 33 0 53 20 20 19 20 52 0 33-20 53-20 19-53 19"],
		"÷": [600, "M500-275h-400v-113h400v113M312-70h-25q-32 0-51-18-20-18-20-48 0-30 20-48 19-18 51-18h26q32 0 52 18 19 18 19 48 0 30-19 48-20 18-53 18M312-460h-25q-32 0-51-18-20-18-20-47 0-30 20-48 19-19 51-19h26q32 0 52 19 19 18 19 48 0 29-19 47-20 18-53 18"],
		"ø": [600, "M134 30h-105l78-110q-4-6-7-12-28-48-28-114v-138q0-66 28-114 27-49 79-75 51-27 121-27 71 0 122 26 2 1 3 2l41-58h105l-81 115q6 8 11 16 27 49 27 114v139q0 66-27 115-28 48-79 75-51 26-122 26-70 0-121-27-5-2-9-4l-36 51M300-99q52 0 82-28 29-29 29-79v-138q0-9-1-18l-174 248q26 15 64 15M189-197l170-241q-24-13-59-13-52 0-81 29-30 28-30 78v138q0 4 0 9"],
		"ù": [600, "M300 10q-105 0-165-58-60-59-60-160v-342h125v341q0 53 26 82 26 28 74 28 47 0 74-28 26-29 26-82v-341h125v342q0 101-61 160-61 58-164 58M378-645h-129l-116-140h138l107 140"],
		"ú": [600, "M300 10q-105 0-165-58-60-59-60-160v-342h125v341q0 53 26 82 26 28 74 28 47 0 74-28 26-29 26-82v-341h125v342q0 101-61 160-61 58-164 58M350-645h-126l106-140h134l-114 140"],
		"û": [600, "M300 10q-105 0-165-58-60-59-60-160v-342h125v341q0 53 26 82 26 28 74 28 47 0 74-28 26-29 26-82v-341h125v342q0 101-61 160-61 58-164 58M226-645h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"ü": [600, "M300 10q-105 0-165-58-60-59-60-160v-342h125v341q0 53 26 82 26 28 74 28 47 0 74-28 26-29 26-82v-341h125v342q0 101-61 160-61 58-164 58M417-642q-33 0-53-19-20-20-20-53 0-33 20-52 20-20 53-20 34 0 54 20 20 19 20 52 0 33-20 53-20 19-54 19M183-642q-34 0-54-19-20-20-20-53 0-33 20-52 20-20 54-20 33 0 53 20 20 19 20 52 0 33-20 53-20 19-53 19"],
		"ý": [600, "M297 180h-131l77-210-205-520h137l102 281q8 23 16 56 8 32 12 53 5-21 13-53 8-33 16-56l96-281h132l-265 730M350-645h-126l106-140h134l-114 140"],
		"þ": [600, "M197 170h-122v-900h125v154l-4 131h3q7-47 38-77 40-38 108-38 83 0 133 57 50 57 50 154v149q0 96-50 153-50 57-133 57-68 0-108-39-31-29-38-76h-2v275M301-98q48 0 75-28 26-28 26-80v-138q0-52-26-80-27-28-75-28-47 0-74 29-27 28-27 79v138q0 51 27 80 27 28 74 28"],
		"ÿ": [600, "M297 180h-131l77-210-205-520h137l102 281q8 23 16 56 8 32 12 53 5-21 13-53 8-33 16-56l96-281h132l-265 730M417-642q-33 0-53-19-20-20-20-53 0-33 20-52 20-20 53-20 34 0 54 20 20 19 20 52 0 33-20 53-20 19-54 19M183-642q-34 0-54-19-20-20-20-53 0-33 20-52 20-20 54-20 33 0 53 20 20 19 20 52 0 33-20 53-20 19-53 19"],
		"Ă": [600, "M163 0h-128l184-730h161l185 730h-128l-40-177h-194l-40 177M270-476l-44 197h148l-44-196q-11-49-19-88-8-40-11-58-3 18-10 58-8 39-20 87M300-802q-78 0-126-41-48-41-48-107h97q0 33 21 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"ı": [600, "M558 0h-482v-114h192v-323h-167v-113h287v436h170v114"],
		"Œ": [600, "M183 6q-46 0-79-23-34-23-52-67-18-44-18-105v-356q0-61 18-104 18-44 52-67 33-24 79-24 36 0 59 15 23 14 36 35 13 20 15 40h6v-80h279v107h-168v194h143v108h-143v213h168v108h-279v-84h-6q-2 19-15 40-13 21-36 36-23 14-59 14M224-100q33 0 52-23 19-24 19-66v-356q0-41-19-65-19-24-52-24-33 0-52 24-19 24-19 65v356q0 41 19 65 19 24 52 24"],
		"œ": [600, "M180 10q-66 0-105-42-40-43-40-112v-262q0-70 40-112 39-42 105-42 38 0 63 13 25 12 39 30 13 18 15 34h6q3-16 16-34 12-18 37-30 25-13 64-13 66 0 106 42 39 42 39 112v156h-214v106q0 30 15 48 15 17 40 17 24 0 39-14 15-15 16-41h103q-4 65-43 105-40 39-101 39-39 0-64-12-25-13-37-31-13-18-16-34h-6q-2 16-15 34-14 18-39 31-25 12-63 12M194-79q26 0 41-17 14-18 14-48v-262q0-31-14-48-15-17-41-17-26 0-41 18-15 17-15 47v262q0 30 15 48 15 17 41 17M351-406v79h111v-79q0-31-14-48-15-17-42-17-25 0-40 18-15 17-15 47"],
		"–": [600, "M523-272h-446v-116h446v116"],
		"—": [600, "M600-272h-600v-116h600v116"],
		"‘": [600, "M345-775h110l-80 311h-160l130-311"],
		"’": [600, "M255-465h-110l80-311h160l-130 311"],
		"“": [600, "M458-465h-159l130-311h109l-80 311M211-465h-159l130-311h109l-80 311"],
		"”": [600, "M418-465h-109l80-311h159l-130 311M171-465h-109l80-311h159l-130 311"],
		"…": [600, "M489 10q-25 0-41-17-17-17-17-44v-64q0-27 17-44 16-17 41-17 28 0 44 17 16 17 16 44v64q0 27-16 44-16 17-44 17M109 10q-25 0-41-17-17-17-17-44v-64q0-27 17-44 16-17 41-17 28 0 44 17 16 17 16 44v64q0 27-16 44-16 17-44 17M299 10q-25 0-41-17-17-17-17-44v-64q0-27 17-44 16-17 41-17 28 0 44 17 16 17 16 44v64q0 27-16 44-16 17-44 17"],
		"•": [600, "M300-236q-57 0-93-36-36-36-36-93 0-57 36-93 36-36 93-36 57 0 93 36 36 36 36 93 0 57-36 93-36 36-93 36"],
		"↑": [600, "M345 0h-90v-520q0-22 2-44 2-23 3-36h-10q-10 15-55 54l-185 158v-105l291-247 289 246v105l-186-158q-22-19-35-33-14-14-19-20h-10q2 13 4 36 1 22 1 44v520"],
		"Ā": [600, "M163 0h-128l184-730h161l185 730h-128l-40-177h-194l-40 177M270-476l-44 197h148l-44-196q-11-49-19-88-8-40-11-58-3 18-10 58-8 39-20 87M472-828h-344v-96h344v96"],
		"ā": [600, "M239 10q-85 0-134-45-49-45-49-121 0-81 54-125 54-44 153-44h137v-47q0-40-26-62-26-23-71-23-41 0-68 18-27 18-32 49h-122q9-78 70-124 61-46 156-46 101 0 160 51 58 50 58 136v373h-121v-96h-2q-8 42-43 70-45 36-120 36M280-84q53 0 87-27 33-27 33-70v-67h-135q-38 0-61 22-23 22-23 58 0 39 27 62 26 22 72 22M477-661h-344v-96h344v96"],
		"ă": [600, "M239 10q-85 0-134-45-49-45-49-121 0-81 54-125 54-44 153-44h137v-47q0-40-26-62-26-23-71-23-41 0-68 18-27 18-32 49h-122q9-78 70-124 61-46 156-46 101 0 160 51 58 50 58 136v373h-121v-96h-2q-8 42-43 70-45 36-120 36M280-84q53 0 87-27 33-27 33-70v-67h-135q-38 0-61 22-23 22-23 58 0 39 27 62 26 22 72 22M305-637q-78 0-126-41-49-41-49-107h97q0 33 22 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"Ą": [600, "M577 216h-95q-59 0-93-29-34-29-34-74 0-33 25-65 20-26 57-49l-40-176h-194l-40 177h-128l184-730h161l185 730h-41l-11 10q-25 22-38 42-13 19-13 35 0 18 14 31 13 12 36 12h65v86M270-476l-44 197h148l-44-196q-11-49-19-88-8-40-11-58-3 18-10 58-8 39-20 87"],
		"ą": [600, "M578 216h-96q-58 0-92-29-35-29-35-74 0-33 26-65 20-26 55-48h-32v-96h-2q-8 42-43 70-45 36-120 36-85 0-134-45-49-45-49-121 0-81 54-125 54-44 153-44h137v-47q0-40-26-62-26-23-71-23-41 0-68 18-27 18-32 49h-122q9-78 70-124 61-46 156-46 101 0 160 51 58 50 58 136v373q-34 30-48 51-14 20-14 36 0 18 13 31 13 12 37 12h65v86M280-84q53 0 87-27 33-27 33-70v-67h-135q-38 0-61 22-23 22-23 58 0 39 27 62 26 22 72 22"],
		"Ć": [600, "M304 10q-70 0-122-26-53-27-81-75-29-49-29-115v-318q0-67 29-115 28-48 81-74 52-27 122-27 71 0 123 27 51 26 80 74 29 48 29 115h-126q0-52-27-79-28-27-79-27-51 0-79 27-28 27-28 78v319q0 51 28 79 28 27 79 27 51 0 79-27 27-28 27-79h126q0 65-29 114-29 49-80 76-52 26-123 26M355-810h-126l106-140h134l-114 140"],
		"ć": [600, "M303 10q-70 0-122-26-53-27-82-75-29-49-29-115v-138q0-67 29-115 29-48 82-74 52-27 122-27 104 0 166 54 62 53 65 145h-125q-3-43-30-66-28-24-76-24-50 0-79 28-29 27-29 78v139q0 51 29 79 29 28 79 28 48 0 76-23 27-24 30-67h125q-3 92-65 146-62 53-166 53M353-645h-126l106-140h134l-114 140"],
		"Ĉ": [600, "M304 10q-70 0-122-26-53-27-81-75-29-49-29-115v-318q0-67 29-115 28-48 81-74 52-27 122-27 71 0 123 27 51 26 80 74 29 48 29 115h-126q0-52-27-79-28-27-79-27-51 0-79 27-28 27-28 78v319q0 51 28 79 28 27 79 27 51 0 79-27 27-28 27-79h126q0 65-29 114-29 49-80 76-52 26-123 26M231-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"ĉ": [600, "M303 10q-70 0-122-26-53-27-82-75-29-49-29-115v-138q0-67 29-115 29-48 82-74 52-27 122-27 104 0 166 54 62 53 65 145h-125q-3-43-30-66-28-24-76-24-50 0-79 28-29 27-29 78v139q0 51 29 79 29 28 79 28 48 0 76-23 27-24 30-67h125q-3 92-65 146-62 53-166 53M226-645h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Ċ": [600, "M304 10q-70 0-122-26-53-27-81-75-29-49-29-115v-318q0-67 29-115 28-48 81-74 52-27 122-27 71 0 123 27 51 26 80 74 29 48 29 115h-126q0-52-27-79-28-27-79-27-51 0-79 27-28 27-28 78v319q0 51 28 79 28 27 79 27 51 0 79-27 27-28 27-79h126q0 65-29 114-29 49-80 76-52 26-123 26M305-808q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"ċ": [600, "M303 10q-70 0-122-26-53-27-82-75-29-49-29-115v-138q0-67 29-115 29-48 82-74 52-27 122-27 104 0 166 54 62 53 65 145h-125q-3-43-30-66-28-24-76-24-50 0-79 28-29 27-29 78v139q0 51 29 79 29 28 79 28 48 0 76-23 27-24 30-67h125q-3 92-65 146-62 53-166 53M300-642q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"Č": [600, "M304 10q-70 0-122-26-53-27-81-75-29-49-29-115v-318q0-67 29-115 28-48 81-74 52-27 122-27 71 0 123 27 51 26 80 74 29 48 29 115h-126q0-52-27-79-28-27-79-27-51 0-79 27-28 27-28 78v319q0 51 28 79 28 27 79 27 51 0 79-27 27-28 27-79h126q0 65-29 114-29 49-80 76-52 26-123 26M363-810h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"č": [600, "M303 10q-70 0-122-26-53-27-82-75-29-49-29-115v-138q0-67 29-115 29-48 82-74 52-27 122-27 104 0 166 54 62 53 65 145h-125q-3-43-30-66-28-24-76-24-50 0-79 28-29 27-29 78v139q0 51 29 79 29 28 79 28 48 0 76-23 27-24 30-67h125q-3 92-65 146-62 53-166 53M361-645h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"Ď": [600, "M292 0h-217v-730h217q74 0 129 28 54 28 84 79 30 51 30 121v273q0 69-30 121-30 51-84 80-55 28-129 28M200-615v500h92q54 0 86-30 32-31 32-84v-273q0-52-32-82-32-31-86-31h-92M358-810h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"ď": [600, "M213 10q-75 0-119-55-44-56-44-150v-160q0-94 44-149 44-56 119-56 60 0 95 39 27 30 33 76h3l-4-131v-154h119v730h-116v-105h-2q-6 46-33 76-35 39-95 39M257-93q40 0 62-28 21-29 21-80v-149q0-51-21-79-22-28-62-28-41 0-64 28-24 28-24 79v149q0 51 24 80 23 28 64 28M599-550h-92v-180h102l-10 180"],
		"Đ": [600, "M75-329h-65v-87h65v-314h217q74 0 129 28 54 28 84 79 30 51 30 121v273q0 69-30 121-30 51-84 80-55 28-129 28h-217v-329M200-329v214h92q54 0 86-30 32-31 32-84v-273q0-52-32-82-32-31-86-31h-92v199h90v87h-90"],
		"đ": [600, "M253 10q-82 0-131-57-50-57-50-153v-89q0-97 49-154 49-57 132-57 68 0 108 38 30 30 37 77h3l-4-131v-45h-153v-84h153v-85h125v85h78v84h-78v561h-122v-105h-2q-7 47-37 76-40 39-108 39M297-98q48 0 74-28 26-29 26-80v-78q0-51-26-79-26-29-74-29-48 0-73 28-26 28-26 80v78q0 52 26 80 25 28 73 28"],
		"Ē": [600, "M526 0h-438v-730h438v109h-315v190h280v108h-280v214h315v109M492-828h-344v-96h344v96"],
		"ē": [600, "M301 10q-70 0-122-27-52-27-80-75-29-49-29-114v-138q0-65 29-113 28-49 80-76 52-27 122-27 69 0 121 27 51 27 80 76 28 48 28 113v99h-339v39q0 58 28 88 28 29 83 29 42 0 68-14 26-15 33-43h123q-14 71-75 114-62 42-150 42M191-323l218-2v-20q0-57-27-87-27-31-81-31-54 0-82 31-28 31-28 88v21M472-661h-344v-96h344v96"],
		"Ĕ": [600, "M526 0h-438v-730h438v109h-315v190h280v108h-280v214h315v109M320-802q-78 0-126-41-48-41-48-107h97q0 33 21 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"ĕ": [600, "M301 10q-70 0-122-27-52-27-80-75-29-49-29-114v-138q0-65 29-113 28-49 80-76 52-27 122-27 69 0 121 27 51 27 80 76 28 48 28 113v99h-339v39q0 58 28 88 28 29 83 29 42 0 68-14 26-15 33-43h123q-14 71-75 114-62 42-150 42M191-323l218-2v-20q0-57-27-87-27-31-81-31-54 0-82 31-28 31-28 88v21M300-637q-78 0-126-41-49-41-49-107h97q0 33 22 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"Ė": [600, "M526 0h-438v-730h438v109h-315v190h280v108h-280v214h315v109M320-808q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"ė": [600, "M301 10q-70 0-122-27-52-27-80-75-29-49-29-114v-138q0-65 29-113 28-49 80-76 52-27 122-27 69 0 121 27 51 27 80 76 28 48 28 113v99h-339v39q0 58 28 88 28 29 83 29 42 0 68-14 26-15 33-43h123q-14 71-75 114-62 42-150 42M191-323l218-2v-20q0-57-27-87-27-31-81-31-54 0-82 31-28 31-28 88v21M300-642q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"Ę": [600, "M530 216h-95q-59 0-93-29-35-29-35-74 0-33 26-65 20-26 56-48h-301v-730h438v109h-315v190h280v108h-280v214h315v109h-49l-11 10q-25 22-38 42-13 19-13 35 0 18 14 31 13 12 36 12h65v86"],
		"ę": [600, "M461 216h-96q-58 0-92-29-35-29-35-74 0-30 26-62 16-21 43-41-3 0-6 0-70 0-121-27-52-27-80-75-28-49-28-114v-138q0-65 28-113 28-49 80-76 51-27 121-27 69 0 120 27 51 27 79 76 28 48 28 113v99h-336v39q0 58 28 88 27 29 82 29 42 0 67-14 25-15 32-43h124q-8 40-32 71-25 31-60 52l-37 33q-25 22-37 42-13 19-13 35 0 18 13 31 13 12 37 12h65v86M192-323l216-2v-20q0-57-26-87-27-31-81-31-54 0-81 31-28 31-28 88v21"],
		"Ě": [600, "M526 0h-438v-730h438v109h-315v190h280v108h-280v214h315v109M378-810h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"ě": [600, "M301 10q-70 0-122-27-52-27-80-75-29-49-29-114v-138q0-65 29-113 28-49 80-76 52-27 122-27 69 0 121 27 51 27 80 76 28 48 28 113v99h-339v39q0 58 28 88 28 29 83 29 42 0 68-14 26-15 33-43h123q-14 71-75 114-62 42-150 42M191-323l218-2v-20q0-57-27-87-27-31-81-31-54 0-82 31-28 31-28 88v21M358-645h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"Ĝ": [600, "M304 10q-70 0-122-26-53-27-81-75-29-49-29-115v-318q0-67 29-115 28-48 81-74 52-27 122-27 71 0 123 27 51 26 80 74 29 48 29 115h-126q0-52-27-79-28-27-79-27-51 0-79 27-28 27-28 78v319q0 51 28 79 28 28 79 28 51 0 79-28 27-28 27-79v-74h-124v-108h250v182q0 66-29 115-29 48-80 75-52 26-123 26M226-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"ĝ": [600, "M317 180h-165v-104h163q42 0 63-20 21-21 21-59v-41l2-103h-2q-6 48-37 77-40 38-107 38-84 0-133-57-50-57-50-154v-107q0-96 50-153 49-57 133-57 67 0 107 37 31 30 37 78h2l-3-105h125v550q0 83-55 132-55 48-151 48M297-140q48 0 75-28 26-29 26-80v-96q0-51-26-79-27-29-75-29-48 0-74 28-26 28-26 80v96q0 52 26 80 26 28 74 28M223-645h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Ğ": [600, "M304 10q-70 0-122-26-53-27-81-75-29-49-29-115v-318q0-67 29-115 28-48 81-74 52-27 122-27 71 0 123 27 51 26 80 74 29 48 29 115h-126q0-52-27-79-28-27-79-27-51 0-79 27-28 27-28 78v319q0 51 28 79 28 28 79 28 51 0 79-28 27-28 27-79v-74h-124v-108h250v182q0 66-29 115-29 48-80 75-52 26-123 26M300-802q-78 0-126-41-48-41-48-107h97q0 33 21 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"ğ": [600, "M317 180h-165v-104h163q42 0 63-20 21-21 21-59v-41l2-103h-2q-6 48-37 77-40 38-107 38-84 0-133-57-50-57-50-154v-107q0-96 50-153 49-57 133-57 67 0 107 37 31 30 37 78h2l-3-105h125v550q0 83-55 132-55 48-151 48M297-140q48 0 75-28 26-29 26-80v-96q0-51-26-79-27-29-75-29-48 0-74 28-26 28-26 80v96q0 52 26 80 26 28 74 28M297-637q-78 0-126-41-49-41-49-107h97q0 33 22 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"Ġ": [600, "M304 10q-70 0-122-26-53-27-81-75-29-49-29-115v-318q0-67 29-115 28-48 81-74 52-27 122-27 71 0 123 27 51 26 80 74 29 48 29 115h-126q0-52-27-79-28-27-79-27-51 0-79 27-28 27-28 78v319q0 51 28 79 28 28 79 28 51 0 79-28 27-28 27-79v-74h-124v-108h250v182q0 66-29 115-29 48-80 75-52 26-123 26M300-808q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"ġ": [600, "M317 180h-165v-104h163q42 0 63-20 21-21 21-59v-41l2-103h-2q-6 48-37 77-40 38-107 38-84 0-133-57-50-57-50-154v-107q0-96 50-153 49-57 133-57 67 0 107 37 31 30 37 78h2l-3-105h125v550q0 83-55 132-55 48-151 48M297-140q48 0 75-28 26-29 26-80v-96q0-51-26-79-27-29-75-29-48 0-74 28-26 28-26 80v96q0 52 26 80 26 28 74 28M297-642q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"Ģ": [600, "M304 10q-70 0-122-26-53-27-81-75-29-49-29-115v-318q0-67 29-115 28-48 81-74 52-27 122-27 71 0 123 27 51 26 80 74 29 48 29 115h-126q0-52-27-79-28-27-79-27-51 0-79 27-28 27-28 78v319q0 51 28 79 28 28 79 28 51 0 79-28 27-28 27-79v-74h-124v-108h250v182q0 66-29 115-29 48-80 75-52 26-123 26M301 240h-116l95-145h132l-111 145"],
		"ģ": [600, "M317 180h-165v-104h163q42 0 63-20 21-21 21-59v-41l2-103h-2q-6 48-37 77-40 38-107 38-84 0-133-57-50-57-50-154v-107q0-96 50-153 49-57 133-57 67 0 107 37 31 30 37 78h2l-3-105h125v550q0 83-55 132-55 48-151 48M297-140q48 0 75-28 26-29 26-80v-96q0-51-26-79-27-29-75-29-48 0-74 28-26 28-26 80v96q0 52 26 80 26 28 74 28M325-880h102l-80 235h-152l130-235"],
		"Ĥ": [600, "M202 0h-125v-730h125v293h196v-293h125v730h-125v-321h-196v321M226-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"ĥ": [600, "M202 0h-125v-730h125v180l-3 105h2q7-48 38-77 39-38 108-38 81 0 130 54 48 54 48 145v361h-125v-348q0-50-26-77-26-27-73-27-46 0-72 28-27 28-27 80v344M76-805h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Ħ": [600, "M77-525h-67v-87h67v-118h125v118h196v-118h125v118h67v87h-67v525h-125v-321h-196v321h-125v-525M398-525h-196v88h196v-88"],
		"ħ": [600, "M77-561h-77v-84h77v-85h125v85h154v84h-154v71l-3 105h2q9-54 47-84 38-31 99-31 81 0 130 54 48 54 48 145v301h-125v-288q0-50-26-77-26-27-73-27-46 0-72 28-27 28-27 80v284h-125v-561"],
		"Ĩ": [600, "M510 0h-420v-110h147v-510h-147v-110h420v110h-147v510h147v110M370-806q-31 0-50-9-20-10-33-23-13-13-24-22-12-10-28-10-13 0-21 9-9 8-9 24v26h-77v-33q0-49 29-79 28-31 73-31 31 0 51 10 19 9 32 22 13 13 25 23 11 9 27 9 14 0 22-7 8-8 8-24v-28h77v33q0 49-28 80-28 30-74 30"],
		"ĩ": [600, "M558 0h-482v-114h192v-323h-167v-113h287v436h170v114M388-641q-31 0-50-9-20-10-33-23-13-13-24-22-12-10-28-10-13 0-21 9-9 8-9 24v26h-77v-33q0-49 29-79 28-31 73-31 31 0 51 10 19 9 32 22 13 13 25 23 11 9 27 9 14 0 22-7 8-8 8-24v-28h77v33q0 49-28 80-28 30-74 30"],
		"Ī": [600, "M510 0h-420v-110h147v-510h-147v-110h420v110h-147v510h147v110M472-828h-344v-96h344v96"],
		"ī": [600, "M558 0h-482v-114h192v-323h-167v-113h287v436h170v114M490-661h-344v-96h344v96"],
		"Ĭ": [600, "M510 0h-420v-110h147v-510h-147v-110h420v110h-147v510h147v110M300-802q-78 0-126-41-48-41-48-107h97q0 33 21 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"ĭ": [600, "M558 0h-482v-114h192v-323h-167v-113h287v436h170v114M318-637q-78 0-126-41-49-41-49-107h97q0 33 22 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"Į": [600, "M396 216h-95q-59 0-93-29-35-29-35-74 0-33 26-65 20-26 56-48h-165v-110h147v-510h-147v-110h420v110h-147v510h147v110h-167l-11 10q-26 22-38 42-13 19-13 35 0 18 14 31 13 12 36 12h65v86"],
		"į": [600, "M414 216h-96q-58 0-92-29-35-29-35-74 0-33 26-65 20-26 55-48h-196v-114h192v-323h-167v-113h287v436h170v114h-197l-11 10q-26 22-38 42-13 19-13 35 0 18 14 31 13 12 36 12h65v86M318-642q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"İ": [600, "M510 0h-420v-110h147v-510h-147v-110h420v110h-147v510h147v110M300-808q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"Ĵ": [600, "M270 11q-111 0-175-61-65-62-65-166h125q0 55 31 86 31 31 84 31 53 0 84-30 31-31 31-86v-399h-170v-116h295v515q0 105-64 166-65 60-176 60M286-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"ĵ": [600, "M236 180h-154v-116h147q50 0 77-27 27-27 27-76v-395h-221v-116h346v514q0 100-60 158-60 58-162 58M257-645h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Ķ": [600, "M201 0h-125v-730h125v295h87l137-295h136l-163 350 171 380h-139l-144-321h-85v321M297 240h-116l95-145h132l-111 145"],
		"ķ": [600, "M205 0h-125v-730h125v396h87l134-216h140l-166 266 169 284h-143l-134-228h-87v228M297 240h-116l95-145h132l-111 145"],
		"ĸ": [600, "M206 0h-125v-550h125v216h82l134-216h140l-166 266 169 284h-143l-134-228h-82v228"],
		"Ĺ": [600, "M538 0h-435v-730h125v614h310v116M216-810h-126l106-140h134l-114 140"],
		"ĺ": [600, "M559 0h-175q-54 0-94-22-41-22-64-62-23-41-23-94v-439h-176v-113h301v552q0 30 18 48 17 17 47 17h166v113M312-810h-126l106-140h134l-114 140"],
		"Ļ": [600, "M538 0h-435v-730h125v614h310v116M317 240h-116l95-145h132l-111 145"],
		"ļ": [600, "M559 0h-175q-54 0-94-22-41-22-64-62-23-41-23-94v-439h-176v-113h301v552q0 30 18 48 17 17 47 17h166v113M317 240h-116l95-145h132l-111 145"],
		"Ľ": [600, "M538 0h-435v-730h125v614h310v116M456-550h-107l10-180h117l-20 180"],
		"ľ": [600, "M559 0h-175q-54 0-94-22-41-22-64-62-23-41-23-94v-439h-176v-113h301v552q0 30 18 48 17 17 47 17h166v113M552-550h-107l10-180h117l-20 180"],
		"Ŀ": [600, "M538 0h-435v-730h125v614h310v116M459-255q-43 0-68-25-26-25-26-68 0-43 26-68 25-26 68-26 43 0 69 26 25 25 25 68 0 43-25 68-26 25-69 25"],
		"ŀ": [600, "M539 0h-175q-54 0-94-22-41-22-64-62-23-41-23-94v-439h-176v-113h301v552q0 30 18 48 17 17 47 17h166v113M560-255q-43 0-68-25-26-25-26-68 0-43 26-68 25-26 68-26 43 0 69 26 25 25 25 68 0 43-25 68-26 25-69 25"],
		"Ł": [600, "M109-281l-89 51v-115l89-51v-334h125v263l162-93v115l-162 93v236h310v116h-435v-281"],
		"ł": [600, "M203-289l-103 59v-115l103-59v-213h-176v-113h301v255l148-85v115l-148 85v182q0 30 18 48 17 17 47 17h166v113h-175q-54 0-94-22-41-22-64-62-23-41-23-94v-111"],
		"Ń": [600, "M186 0h-114v-730h153l203 590q-3-32-6-75-4-44-6-89-2-46-2-80v-346h114v730h-153l-201-590q2 29 5 70 3 41 5 84 2 43 2 79v357M350-810h-126l106-140h134l-114 140"],
		"ń": [600, "M202 0h-125v-550h122v105h2q7-48 38-77 39-38 108-38 81 0 130 54 48 54 48 145v361h-125v-348q0-50-26-77-26-27-73-27-46 0-72 28-27 28-27 80v344M355-645h-126l106-140h134l-114 140"],
		"Ņ": [600, "M186 0h-114v-730h153l203 590q-3-32-6-75-4-44-6-89-2-46-2-80v-346h114v730h-153l-201-590q2 29 5 70 3 41 5 84 2 43 2 79v357M297 240h-116l95-145h132l-111 145"],
		"ņ": [600, "M202 0h-125v-550h122v105h2q7-48 38-77 39-38 108-38 81 0 130 54 48 54 48 145v361h-125v-348q0-50-26-77-26-27-73-27-46 0-72 28-27 28-27 80v344M297 240h-116l95-145h132l-111 145"],
		"Ň": [600, "M186 0h-114v-730h153l203 590q-3-32-6-75-4-44-6-89-2-46-2-80v-346h114v730h-153l-201-590q2 29 5 70 3 41 5 84 2 43 2 79v357M358-810h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"ň": [600, "M202 0h-125v-550h122v105h2q7-48 38-77 39-38 108-38 81 0 130 54 48 54 48 145v361h-125v-348q0-50-26-77-26-27-73-27-46 0-72 28-27 28-27 80v344M363-645h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"ŉ": [600, "M202 0h-125v-550h122v105h2q7-48 38-77 39-38 108-38 81 0 130 54 48 54 48 145v361h-125v-348q0-50-26-77-26-27-73-27-46 0-72 28-27 28-27 80v344M107-645h-116l95-145h132l-111 145"],
		"Ŋ": [600, "M302 180h-56v-119h62q44 0 69-24 25-25 25-67l-228-560q2 29 5 70 3 41 5 84 2 43 2 79v357h-114v-730h153l203 502q-3-32-6-75-4-44-6-89-2-46-2-80v-258h114v709q0 60-28 106-29 45-80 70-51 25-118 25"],
		"ŋ": [600, "M299 180h-55v-119h61q44 0 69-24 25-25 25-67v-318q0-50-25-77-26-27-73-27-46 0-72 28-26 28-26 80v344h-125v-550h122v105h2q7-48 37-77 39-38 108-38 81 0 129 54 48 54 48 145v340q0 60-28 106-28 45-79 70-51 25-118 25"],
		"Ō": [600, "M300 10q-70 0-121-26-52-27-79-75-28-49-28-115v-318q0-66 28-114 27-49 79-75 51-27 121-27 71 0 122 27 51 26 79 75 27 48 27 113v319q0 66-27 115-28 48-79 75-51 26-122 26M300-100q51 0 77-27 26-28 26-79v-318q0-52-26-79-26-27-77-27-51 0-77 27-26 27-26 79v318q0 51 27 79 26 27 76 27M472-828h-344v-96h344v96"],
		"ō": [600, "M300 9q-70 0-121-26-52-27-80-75-29-49-29-115v-136q0-66 29-114 28-49 80-75 51-27 121-27 71 0 122 27 51 26 80 75 28 48 28 113v137q0 66-28 115-29 48-80 75-51 26-122 26M300-100q50 0 78-27 27-28 27-80v-136q0-53-27-80-28-27-78-27-49 0-77 27-28 27-28 80v136q0 52 28 80 28 27 77 27M472-661h-344v-96h344v96"],
		"Ŏ": [600, "M300 10q-70 0-121-26-52-27-79-75-28-49-28-115v-318q0-66 28-114 27-49 79-75 51-27 121-27 71 0 122 27 51 26 79 75 27 48 27 113v319q0 66-27 115-28 48-79 75-51 26-122 26M300-100q51 0 77-27 26-28 26-79v-318q0-52-26-79-26-27-77-27-51 0-77 27-26 27-26 79v318q0 51 27 79 26 27 76 27M300-802q-78 0-126-41-48-41-48-107h97q0 33 21 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"ŏ": [600, "M300 9q-70 0-121-26-52-27-80-75-29-49-29-115v-136q0-66 29-114 28-49 80-75 51-27 121-27 71 0 122 27 51 26 80 75 28 48 28 113v137q0 66-28 115-29 48-80 75-51 26-122 26M300-100q50 0 78-27 27-28 27-80v-136q0-53-27-80-28-27-78-27-49 0-77 27-28 27-28 80v136q0 52 28 80 28 27 77 27M300-637q-78 0-126-41-49-41-49-107h97q0 33 22 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"Ő": [600, "M300 10q-70 0-121-26-52-27-79-75-28-49-28-115v-318q0-66 28-114 27-49 79-75 51-27 121-27 71 0 122 27 51 26 79 75 27 48 27 113v319q0 66-27 115-28 48-79 75-51 26-122 26M300-100q51 0 77-27 26-28 26-79v-318q0-52-26-79-26-27-77-27-51 0-77 27-26 27-26 79v318q0 51 27 79 26 27 76 27M438-810h-114l107-140h122l-115 140M236-810h-114l108-140h121l-115 140"],
		"ő": [600, "M300 9q-70 0-121-26-52-27-80-75-29-49-29-115v-136q0-66 29-114 28-49 80-75 51-27 121-27 71 0 122 27 51 26 80 75 28 48 28 113v137q0 66-28 115-29 48-80 75-51 26-122 26M300-100q50 0 78-27 27-28 27-80v-136q0-53-27-80-28-27-78-27-49 0-77 27-28 27-28 80v136q0 52 28 80 28 27 77 27M438-645h-114l107-140h122l-115 140M236-645h-114l108-140h121l-115 140"],
		"Ŕ": [600, "M201 0h-125v-730h231q73 0 127 27 53 27 83 76 30 48 30 114 0 72-36 127-37 55-99 78l145 308h-140l-127-290h-89v290M201-620v220h106q53 0 83-29 30-29 30-80 0-52-30-81-30-30-83-30h-106M350-810h-126l106-140h134l-114 140"],
		"ŕ": [600, "M219 0h-125v-550h118v105q10-43 34-70 40-45 118-45 89 0 140 55 51 55 51 152v40h-131v-31q0-53-27-82-28-29-76-29-49 0-75 29-27 29-27 82v344M370-645h-126l106-140h134l-114 140"],
		"Ŗ": [600, "M201 0h-125v-730h231q73 0 127 27 53 27 83 76 30 48 30 114 0 72-36 127-37 55-99 78l145 308h-140l-127-290h-89v290M201-620v220h106q53 0 83-29 30-29 30-80 0-52-30-81-30-30-83-30h-106M297 240h-116l95-145h132l-111 145"],
		"ŗ": [600, "M219 0h-125v-550h118v105q10-43 34-70 40-45 118-45 89 0 140 55 51 55 51 152v40h-131v-31q0-53-27-82-28-29-76-29-49 0-75 29-27 29-27 82v344M132 240h-116l95-145h132l-111 145"],
		"Ř": [600, "M201 0h-125v-730h231q73 0 127 27 53 27 83 76 30 48 30 114 0 72-36 127-37 55-99 78l145 308h-140l-127-290h-89v290M201-620v220h106q53 0 83-29 30-29 30-80 0-52-30-81-30-30-83-30h-106M358-810h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"ř": [600, "M219 0h-125v-550h118v105q10-43 34-70 40-45 118-45 89 0 140 55 51 55 51 152v40h-131v-31q0-53-27-82-28-29-76-29-49 0-75 29-27 29-27 82v344M378-645h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"Ś": [600, "M302 10q-75 0-130-25-55-25-84-71-30-47-31-110h125q0 45 33 71 32 25 88 25 54 0 85-25 30-25 30-69 0-37-21-64-22-28-62-38l-84-23q-86-22-132-79-47-57-47-138 0-62 28-108 28-46 80-71 51-25 121-25 106 0 168 55 62 54 63 146h-125q0-43-28-67-28-25-79-25-49 0-76 23-27 23-27 65 0 38 21 65 20 26 59 37l87 24q87 22 133 79 46 56 46 139 0 62-30 110-30 47-84 73-54 26-127 26M350-810h-126l106-140h134l-114 140"],
		"ś": [600, "M323 9h-44q-63 0-110-20-47-20-73-55-27-36-29-84h125q2 26 26 42 23 16 61 16h44q46 0 69-18 23-18 23-49 0-29-20-45-21-17-64-22l-68-10q-94-13-138-50-44-37-44-111 0-77 52-119 52-43 153-43h38q92 0 147 41 55 41 59 110h-125q-3-22-24-36-22-14-57-14h-38q-43 0-62 16-20 15-20 45 0 28 17 42 17 13 55 19l71 10q98 14 145 53 46 38 46 113 0 80-54 125-55 44-161 44M360-645h-126l106-140h134l-114 140"],
		"Ŝ": [600, "M302 10q-75 0-130-25-55-25-84-71-30-47-31-110h125q0 45 33 71 32 25 88 25 54 0 85-25 30-25 30-69 0-37-21-64-22-28-62-38l-84-23q-86-22-132-79-47-57-47-138 0-62 28-108 28-46 80-71 51-25 121-25 106 0 168 55 62 54 63 146h-125q0-43-28-67-28-25-79-25-49 0-76 23-27 23-27 65 0 38 21 65 20 26 59 37l87 24q87 22 133 79 46 56 46 139 0 62-30 110-30 47-84 73-54 26-127 26M226-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"ŝ": [600, "M323 9h-44q-63 0-110-20-47-20-73-55-27-36-29-84h125q2 26 26 42 23 16 61 16h44q46 0 69-18 23-18 23-49 0-29-20-45-21-17-64-22l-68-10q-94-13-138-50-44-37-44-111 0-77 52-119 52-43 153-43h38q92 0 147 41 55 41 59 110h-125q-3-22-24-36-22-14-57-14h-38q-43 0-62 16-20 15-20 45 0 28 17 42 17 13 55 19l71 10q98 14 145 53 46 38 46 113 0 80-54 125-55 44-161 44M236-645h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Ş": [600, "M299 216h-100v-64h76q24 0 39-11 14-12 14-25 0-20-29-33-30-14-83-14l25-64q-38-6-69-20-55-25-84-71-30-47-31-110h125q0 45 33 71 32 25 88 25 54 0 85-25 30-25 30-69 0-37-21-64-22-28-62-38l-84-23q-86-22-132-79-47-57-47-138 0-62 28-108 28-46 80-71 51-25 121-25 106 0 168 55 62 54 63 146h-125q0-43-28-67-28-25-79-25-49 0-76 23-27 23-27 65 0 38 21 65 20 26 59 37l87 24q87 22 133 79 46 56 46 139 0 62-30 110-30 47-84 73-52 25-122 26l-9 27q29 3 60 13 30 10 51 30 21 19 21 48 0 35-36 62-36 26-95 26"],
		"ş": [600, "M306 216h-100v-64h76q24 0 39-11 14-12 14-25 0-20-29-33-30-14-83-14l24-61q-43-4-78-19-47-20-73-55-27-36-29-84h125q2 26 26 42 23 16 61 16h44q46 0 69-18 23-18 23-49 0-29-20-45-21-17-64-22l-68-10q-94-13-138-50-44-37-44-111 0-77 52-119 52-43 153-43h38q92 0 147 41 55 41 59 110h-125q-3-22-24-36-22-14-57-14h-38q-43 0-62 16-20 15-20 45 0 28 17 42 17 13 55 19l71 10q98 14 145 53 46 38 46 113 0 80-54 125-55 44-161 44h-8l-10 28q29 3 60 13 30 10 52 30 21 19 21 48 0 35-36 62-37 26-96 26"],
		"Š": [600, "M302 10q-75 0-130-25-55-25-84-71-30-47-31-110h125q0 45 33 71 32 25 88 25 54 0 85-25 30-25 30-69 0-37-21-64-22-28-62-38l-84-23q-86-22-132-79-47-57-47-138 0-62 28-108 28-46 80-71 51-25 121-25 106 0 168 55 62 54 63 146h-125q0-43-28-67-28-25-79-25-49 0-76 23-27 23-27 65 0 38 21 65 20 26 59 37l87 24q87 22 133 79 46 56 46 139 0 62-30 110-30 47-84 73-54 26-127 26M358-810h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"š": [600, "M323 9h-44q-63 0-110-20-47-20-73-55-27-36-29-84h125q2 26 26 42 23 16 61 16h44q46 0 69-18 23-18 23-49 0-29-20-45-21-17-64-22l-68-10q-94-13-138-50-44-37-44-111 0-77 52-119 52-43 153-43h38q92 0 147 41 55 41 59 110h-125q-3-22-24-36-22-14-57-14h-38q-43 0-62 16-20 15-20 45 0 28 17 42 17 13 55 19l71 10q98 14 145 53 46 38 46 113 0 80-54 125-55 44-161 44M368-645h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"Ţ": [600, "M351 216h-99v-64h75q24 0 39-11 14-12 14-25 0-20-29-33-30-14-83-14l27-69h-58v-614h-191v-116h508v116h-191v614l-13 37q29 3 60 13 30 10 52 30 21 19 21 48 0 35-36 62-37 26-96 26"],
		"ţ": [600, "M356 216h-100v-64h76q24 0 39-11 14-12 14-25 0-20-29-33-30-14-83-14l30-76q-40-10-66-37-45-44-45-121v-272h-149v-113h149v-155h126v155h211v113h-211v272q0 52 51 52h150v113h-151l-13 37q29 3 60 13 30 10 52 30 21 19 21 48 0 35-36 62-37 26-96 26"],
		"Ť": [600, "M363 0h-126v-614h-191v-116h508v116h-191v614M358-810h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"ť": [600, "M474-620h-97l84-155h107l-94 155M519 0h-159q-79 0-123-44-45-44-45-121v-272h-149v-113h149v-155h126v155h211v113h-211v272q0 52 51 52h150v113"],
		"Ŧ": [600, "M237-283h-133v-99h133v-232h-191v-116h508v116h-191v232h133v99h-133v283h-126v-283"],
		"ŧ": [600, "M192-228h-116v-98h116v-111h-149v-113h149v-155h126v155h211v113h-211v111h166v98h-166v63q0 52 51 52h150v113h-159q-79 0-123-44-45-44-45-121v-63"],
		"Ũ": [600, "M300 10q-107 0-167-58-61-59-61-160v-522h126v521q0 52 26 81 26 29 76 29 49 0 76-29 26-29 26-81v-521h126v522q0 101-60 160-60 58-168 58M370-806q-31 0-50-9-20-10-33-23-13-13-24-22-12-10-28-10-13 0-21 9-9 8-9 24v26h-77v-33q0-49 29-79 28-31 73-31 31 0 51 10 19 9 32 22 13 13 25 23 11 9 27 9 14 0 22-7 8-8 8-24v-28h77v33q0 49-28 80-28 30-74 30"],
		"ũ": [600, "M300 10q-105 0-165-58-60-59-60-160v-342h125v341q0 53 26 82 26 28 74 28 47 0 74-28 26-29 26-82v-341h125v342q0 101-61 160-61 58-164 58M370-641q-31 0-50-9-20-10-33-23-13-13-24-22-12-10-28-10-13 0-21 9-9 8-9 24v26h-77v-33q0-49 29-79 28-31 73-31 31 0 51 10 19 9 32 22 13 13 25 23 11 9 27 9 14 0 22-7 8-8 8-24v-28h77v33q0 49-28 80-28 30-74 30"],
		"Ū": [600, "M300 10q-107 0-167-58-61-59-61-160v-522h126v521q0 52 26 81 26 29 76 29 49 0 76-29 26-29 26-81v-521h126v522q0 101-60 160-60 58-168 58M472-828h-344v-96h344v96"],
		"ū": [600, "M300 10q-105 0-165-58-60-59-60-160v-342h125v341q0 53 26 82 26 28 74 28 47 0 74-28 26-29 26-82v-341h125v342q0 101-61 160-61 58-164 58M472-661h-344v-96h344v96"],
		"Ŭ": [600, "M300 10q-107 0-167-58-61-59-61-160v-522h126v521q0 52 26 81 26 29 76 29 49 0 76-29 26-29 26-81v-521h126v522q0 101-60 160-60 58-168 58M300-802q-78 0-126-41-48-41-48-107h97q0 33 21 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"ŭ": [600, "M300 10q-105 0-165-58-60-59-60-160v-342h125v341q0 53 26 82 26 28 74 28 47 0 74-28 26-29 26-82v-341h125v342q0 101-61 160-61 58-164 58M300-637q-78 0-126-41-49-41-49-107h97q0 33 22 53 21 20 56 20 35 0 57-20 21-20 21-53h97q0 66-48 107-48 41-127 41"],
		"Ů": [600, "M300 10q-107 0-167-58-61-59-61-160v-522h126v521q0 52 26 81 26 29 76 29 49 0 76-29 26-29 26-81v-521h126v522q0 101-60 160-60 58-168 58M300-758q-59 0-95-34-37-34-37-88 0-55 37-88 36-34 95-34 59 0 96 34 36 34 36 88 0 55-36 89-37 33-96 33M300-821q27 0 44-16 16-17 16-43 0-27-16-43-17-16-44-16-27 0-43 16-17 16-17 43 0 26 17 43 16 16 43 16"],
		"ů": [600, "M300 10q-105 0-165-58-60-59-60-160v-342h125v341q0 53 26 82 26 28 74 28 47 0 74-28 26-29 26-82v-341h125v342q0 101-61 160-61 58-164 58M300-603q-59 0-95-33-37-34-37-88 0-55 37-88 36-34 95-34 59 0 96 34 36 33 36 88 0 54-36 88-37 33-96 33M300-666q27 0 44-16 16-16 16-43 0-26-16-42-17-16-44-16-27 0-43 16-17 16-17 43 0 26 17 42 16 16 43 16"],
		"Ű": [600, "M300 10q-107 0-167-58-61-59-61-160v-522h126v521q0 52 26 81 26 29 76 29 49 0 76-29 26-29 26-81v-521h126v522q0 101-60 160-60 58-168 58M438-810h-114l107-140h122l-115 140M236-810h-114l108-140h121l-115 140"],
		"ű": [600, "M300 10q-105 0-165-58-60-59-60-160v-342h125v341q0 53 26 82 26 28 74 28 47 0 74-28 26-29 26-82v-341h125v342q0 101-61 160-61 58-164 58M438-645h-114l107-140h122l-115 140M236-645h-114l108-140h121l-115 140"],
		"Ų": [600, "M460 216h-96q-58 0-92-29-35-29-35-74 0-20 13-41 12-22 34-43 11-10 23-19-3 0-7 0-70 0-121-26-51-27-79-75-28-49-28-115v-524h126v524q0 51 26 79 26 27 76 27 51 0 77-27 25-28 25-79v-524h126v524q0 61-25 109-26 47-71 74l-40 33q-25 21-36 41-11 19-11 36 0 18 13 31 13 12 37 12h65v86"],
		"ų": [600, "M460 216h-96q-58 0-92-29-35-29-35-74 0-30 25-61 16-21 46-43-4 1-8 1-105 0-165-58-60-59-60-158v-344h125v344q0 52 26 80 25 27 74 27 50 0 75-27 25-28 25-80v-344h125v344q0 59-22 105-23 46-65 74l-43 37q-25 22-37 42-13 19-13 35 0 18 13 31 13 12 37 12h65v86"],
		"Ŵ": [600, "M230 0h-139l-75-730h108l44 510q2 17 4 42 1 24 3 49 1 25 1 44 2-19 4-44 2-25 5-49 2-25 4-42l60-510h105l56 510q3 17 6 42 2 24 5 49 3 25 5 44 1-19 2-44 1-25 3-49 1-25 3-42l43-510h107l-79 730h-138l-54-512q-2-19-4-44-3-26-5-51-2-26-3-44-1 18-3 44-3 25-5 51-2 25-4 44l-59 512M226-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"ŵ": [600, "M233 0h-129l-84-550h104l46 337q4 29 8 64 3 35 5 58 3-23 8-58 5-35 9-64l52-337h97l51 337q4 29 9 65 5 35 8 58 2-24 7-59 4-36 7-64l49-337h100l-86 550h-129l-48-339q-4-28-9-62-5-35-8-57-3 22-7 57-5 34-10 62l-50 339M226-645h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Ŷ": [600, "M363 0h-126v-265l-214-465h131l114 253q13 30 22 59 9 29 12 45 4-16 13-45 8-29 21-59l111-253h130l-214 465v265M226-810h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"ŷ": [600, "M297 180h-131l77-210-205-520h137l102 281q8 23 16 56 8 32 12 53 5-21 13-53 8-33 16-56l96-281h132l-265 730M226-645h-121l137-140h116l137 140h-120l-76-73-73 73"],
		"Ÿ": [600, "M363 0h-126v-265l-214-465h131l114 253q13 30 22 59 9 29 12 45 4-16 13-45 8-29 21-59l111-253h130l-214 465v265M417-808q-33 0-53-19-20-20-20-53 0-34 20-53 20-20 53-20 34 0 54 20 20 19 20 53 0 33-20 53-20 19-54 19M183-808q-34 0-54-19-20-20-20-53 0-34 20-53 20-20 54-20 33 0 53 20 20 19 20 53 0 33-20 53-20 19-53 19"],
		"Ź": [600, "M521 0h-442v-119l293-495h-286v-116h424v119l-294 495h305v116M350-810h-126l106-140h134l-114 140"],
		"ź": [600, "M522 0h-444v-113l287-327h-278v-110h424v113l-290 327h301v110M350-645h-126l106-140h134l-114 140"],
		"Ż": [600, "M521 0h-442v-119l293-495h-286v-116h424v119l-294 495h305v116M300-808q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"ż": [600, "M522 0h-444v-113l287-327h-278v-110h424v113l-290 327h301v110M300-642q-38 0-60-19-22-20-22-53 0-33 22-52 22-20 60-20 38 0 60 20 22 19 22 52 0 33-22 53-22 19-60 19"],
		"Ž": [600, "M521 0h-442v-119l293-495h-286v-116h424v119l-294 495h305v116M358-810h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"ž": [600, "M522 0h-444v-113l287-327h-278v-110h424v113l-290 327h301v110M358-645h-116l-137-140h120l76 73 73-73h121l-137 140"],
		"ſ": [600, "M273 0h-126v-544q0-85 54-135 53-51 142-51h182v109h-176q-34 0-55 21-21 21-21 56v544"]
	}
};
// ../motor/src/pincel.ts
var larguraReserva = (ch) => ch.codePointAt(0) >= 4352 ? 1e3 : 600;
/**
* Escreve sem fonte: cada letra é um traço guardado uma vez em <defs> e repetido com <use>.
* Letra que a tabela não tem (japonês, cirílico, emoji) vira <text> com a fonte do aparelho.
*/
var Pincel = class {
	ids = /* @__PURE__ */ new Map();
	defs = [];
	medir(texto, face, tam, espaco = 0) {
		let l = 0;
		for (const ch of limpar(texto)) l += (GLIFOS[face][ch]?.[0] ?? larguraReserva(ch)) / 1e3 + espaco;
		return l * tam;
	}
	/** Diminui a letra até `minimo`; se ainda não couber, corta com reticências. */
	caber(texto, face, tam, largura, minimo = tam * .6, espaco = 0) {
		let t = limpar(texto);
		const l = this.medir(t, face, tam, espaco);
		if (l <= largura) return {
			texto: t,
			tam
		};
		const menor = Math.max(minimo, Math.floor(tam * largura * 10 / l) / 10);
		const letras = [...t];
		while (letras.length > 1 && this.medir(t, face, menor, espaco) > largura) {
			letras.pop();
			t = letras.join("").trimEnd() + "…";
		}
		return {
			texto: t,
			tam: menor
		};
	}
	letra(face, ch, traco) {
		const chave = face + ch;
		let id = this.ids.get(chave);
		if (!id) {
			id = "l" + this.ids.size.toString(36);
			this.ids.set(chave, id);
			this.defs.push(`<path id="${id}" d="${traco}"/>`);
		}
		return id;
	}
	/** `matriz` gira ou deita o texto. */
	escrever(x, y, texto, face, tam, cor, { ancora = "inicio", espaco = 0, matriz = "" } = {}) {
		const t = limpar(texto);
		const total = this.medir(t, face, tam, espaco);
		const x0 = ancora === "meio" ? -total / 2 : ancora === "fim" ? -total : 0;
		const reserva = [];
		let letras = "", dx = 0, corrida = "", xCorrida = 0;
		const soltar = () => {
			if (corrida) reserva.push(`<text x="${n1(xCorrida * tam / 1e3 + x0)}" font-size="${n1(tam * .92)}">${escapar(corrida)}</text>`);
			corrida = "";
		};
		for (const ch of t) {
			const g = GLIFOS[face][ch];
			if (!g) {
				if (!corrida) xCorrida = dx;
				corrida += ch;
				dx += larguraReserva(ch) + espaco * 1e3;
				continue;
			}
			soltar();
			if (g[1]) letras += `<use href="#${this.letra(face, ch, g[1])}"${dx ? ` x="${Math.round(dx)}"` : ""}/>`;
			dx += g[0] + espaco * 1e3;
		}
		soltar();
		const base = matriz ? `matrix(${matriz} ${n1(x)} ${n1(y)})` : `translate(${n1(x)} ${n1(y)})`;
		const dentro = `${letras ? `<g transform="translate(${n1(x0)} 0)scale(${+(tam / 1e3).toFixed(4)})">${letras}</g>` : ""}${reserva.join("")}`;
		return `<g transform="${base}" fill="${cor}"${reserva.length ? " font-family=\"system-ui,sans-serif\" font-weight=\"700\"" : ""}>${dentro}</g>`;
	}
	definicoes() {
		return this.defs.join("");
	}
};
// ../motor/src/temas.ts
var montar$1 = (id, b) => ({
	id,
	...b,
	texto2: misturar(b.texto, b.fundo, .2),
	suave: misturar(b.texto, b.fundo, .34),
	borda: misturar(b.texto, b.fundo, .84)
});
var BASES = {
	porto: {
		noite: {
			fundo: "#151c3f",
			texto: "#f5efe2",
			destaque: "#ff7a6b",
			agua: ["#34509c", "#10173a"],
			areia: "#0b1029",
			linhas: [
				"#ff7a6b",
				"#8fcbf7",
				"#f6d57a",
				"#f6abc9",
				"#a9e0a0",
				"#c3b4f7"
			]
		},
		dia: {
			fundo: "#d8e6f6",
			texto: "#16204a",
			destaque: "#b3232a",
			agua: ["#6ea6dd", "#2f5fa8"],
			areia: "#e9d9b0",
			linhas: [
				"#b3232a",
				"#1c5fb0",
				"#a86800",
				"#b83c78",
				"#2c7d3c",
				"#6646b4"
			]
		}
	},
	mata: {
		noite: {
			fundo: "#12301f",
			texto: "#f1f4dc",
			destaque: "#d9ef62",
			agua: ["#2f7d58", "#0c2417"],
			areia: "#081a10",
			linhas: [
				"#d9ef62",
				"#ff9db5",
				"#8adfae",
				"#f7c667",
				"#c0aef5",
				"#93d8ea"
			]
		},
		dia: {
			fundo: "#d7e8c6",
			texto: "#17321f",
			destaque: "#ad1f5c",
			agua: ["#6fb287", "#2b6b4a"],
			areia: "#e8dfae",
			linhas: [
				"#ad1f5c",
				"#256f3e",
				"#a86400",
				"#5a45a8",
				"#1a6c86",
				"#8a4b1f"
			]
		}
	},
	uva: {
		noite: {
			fundo: "#2d1440",
			texto: "#fbebf5",
			destaque: "#ff93c8",
			agua: ["#7a3f9e", "#210d31"],
			areia: "#180824",
			linhas: [
				"#ff93c8",
				"#c9f07a",
				"#9fb8ff",
				"#ffc27a",
				"#86e3d0",
				"#e2b0ff"
			]
		},
		dia: {
			fundo: "#f0d9ee",
			texto: "#34123f",
			destaque: "#8d1b86",
			agua: ["#b987cf", "#6a3690"],
			areia: "#f5e3c4",
			linhas: [
				"#8d1b86",
				"#3d56bd",
				"#b3322f",
				"#5c7300",
				"#0e7468",
				"#9a5200"
			]
		}
	},
	tijolo: {
		noite: {
			fundo: "#431619",
			texto: "#ffece2",
			destaque: "#ffc2a6",
			agua: ["#a04740", "#2e0d10"],
			areia: "#22080a",
			linhas: [
				"#ffc2a6",
				"#8fd6e8",
				"#f5de83",
				"#ff8f9e",
				"#b9e08c",
				"#d9bcf2"
			]
		},
		dia: {
			fundo: "#f5c6b0",
			texto: "#42120f",
			destaque: "#a31a1c",
			agua: ["#e08a6c", "#9c3a30"],
			areia: "#fbe6c6",
			linhas: [
				"#a31a1c",
				"#175a78",
				"#7c5200",
				"#8c2a68",
				"#33661f",
				"#5a3c9c"
			]
		}
	},
	asfalto: {
		noite: {
			fundo: "#0f1a24",
			texto: "#f3efe4",
			destaque: "#ffc24b",
			agua: ["#2c5a6b", "#0c1822"],
			areia: "#081017",
			linhas: [
				"#ff6b5a",
				"#3fb6e8",
				"#ffc24b",
				"#57c98a",
				"#c08cf0",
				"#f291b8"
			],
			predios: [
				"#3b5566",
				"#4b7480",
				"#b4654a",
				"#e0913f"
			]
		},
		dia: {
			fundo: "#eef1ec",
			texto: "#17262b",
			destaque: "#b23a1c",
			agua: ["#7db4c6", "#2f6a80"],
			areia: "#e6dcbc",
			linhas: [
				"#d63a2b",
				"#0b76b8",
				"#a87000",
				"#1f8f55",
				"#7b4bb5",
				"#c2437d"
			],
			predios: [
				"#f4e3c1",
				"#eebb78",
				"#dd7750",
				"#bf4432"
			]
		}
	},
	jornal: {
		noite: {
			fundo: "#1b1b1b",
			texto: "#f4f4f2",
			destaque: "#ff5548",
			agua: ["#5a5a5a", "#141414"],
			areia: "#0c0c0c",
			linhas: [
				"#ff5548",
				"#cfcfcd",
				"#8f8f8d",
				"#ffa69f",
				"#b0b0ae",
				"#777775"
			]
		},
		dia: {
			fundo: "#f7f7f5",
			texto: "#171717",
			destaque: "#cf2317",
			agua: ["#b4b4b2", "#4c4c4b"],
			areia: "#dededb",
			linhas: [
				"#cf2317",
				"#4a4a49",
				"#7d7d7b",
				"#8f1a12",
				"#666664",
				"#85615d"
			]
		}
	}
};
var CORES = Object.keys(BASES);
var TEMAS = Object.fromEntries(CORES.map((c) => [c, {
	noite: montar$1("noite", BASES[c].noite),
	dia: montar$1("dia", BASES[c].dia)
}]));
// ../motor/src/motor.ts
var CARDS = {
	mar,
	cidade,
	disco,
	album,
	retrato,
	metro
};
function contexto(card, perfil, o) {
	const { movimentos } = CARDS[card];
	return {
		tema: (TEMAS[o.cor ?? "porto"] ?? TEMAS.porto)[o.tema === "dia" ? "dia" : "noite"],
		movimento: movimentos.includes(o.movimento ?? "") ? o.movimento : movimentos[0],
		foto: Object.hasOwn(FOTOS, o.foto ?? "") ? o.foto : "vitral",
		celular: !!o.celular,
		idioma: o.idioma ?? "pt",
		pincel: new Pincel(),
		sorteio: sortear(`${card}:${perfil.login.toLowerCase()}`)
	};
}
var PARADO = "@media (prefers-reduced-motion:reduce){*{animation:none!important}.movel{display:none}}";
function montar(w, h, descricao, css, corpo, ctx) {
	const d = escapar(descricao);
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${d}"><title>${d}</title><style>${css}</style><defs><clipPath id="moldura"><rect width="${w}" height="${h}" rx="${ctx.celular ? 22 : 18}"/></clipPath>${ctx.pincel.definicoes()}</defs><g clip-path="url(#moldura)">${corpo}</g></svg>`;
}
/** O perfil entra, o SVG sai. Sem rede, sem relógio e sem sorteio solto: a mesma entrada dá sempre os mesmos bytes. */
function gerar(id, perfil, opcoes = {}) {
	const card = CARDS[id];
	const ctx = contexto(id, perfil, opcoes);
	const dados = card.dados(perfil, ctx);
	const pos = card.posicoes(dados, ctx);
	const { pecas, css } = card.formas(dados, pos, ctx);
	const desc = card.descricao(dados, ctx);
	if (opcoes.animado === false) return montar(pos.w, pos.h, desc, css, pecas.map((p) => p.svg).join(""), ctx);
	const anim = card.animacao(dados, pos, ctx);
	return montar(pos.w, pos.h, desc, css + anim.css + PARADO, pecas.map(anim.vestir).join(""), ctx);
}
// ../motor/src/readme.ts
var INICIO = "<!-- perfil-vivo:inicio -->";
var FIM = "<!-- perfil-vivo:fim -->";
var caminho = (r, id, tema, celular) => `${r.pasta}/${id}-${tema}${celular ? "-cel" : ""}.svg`;
function arquivos(perfil, r) {
	return r.cards.flatMap(({ id, movimento }) => r.temas.flatMap((tema) => [false, true].map((celular) => ({
		nome: caminho(r, id, tema, celular),
		texto: gerar(id, perfil, {
			tema,
			cor: r.cor,
			movimento,
			foto: r.foto,
			celular,
			idioma: r.idioma
		})
	}))));
}
/** O trecho do README, entre duas marcas. A Action troca só o que está entre elas. */
function codigoReadme(perfil, r) {
	return [
		INICIO,
		...r.cards.map(({ id }) => {
			const alt = /<title>([^<]*)/.exec(gerar(id, perfil, {
				idioma: r.idioma,
				animado: false
			}))[1];
			const base = r.temas.includes("dia") ? "dia" : "noite";
			return `<p>\n<picture>\n${(r.temas.length > 1 ? [
				["(prefers-color-scheme: dark) and (max-width: 600px)", caminho(r, id, "noite", true)],
				["(prefers-color-scheme: dark)", caminho(r, id, "noite", false)],
				["(max-width: 600px)", caminho(r, id, "dia", true)]
			] : [["(max-width: 600px)", caminho(r, id, base, true)]]).map(([m, s]) => `  <source media="${m}" srcset="${s}">`).join("\n")}\n  <img src="${caminho(r, id, base, false)}" width="100%" alt="${alt}">\n</picture>\n</p>`;
		}),
		FIM
	].join("\n\n");
}
/** Troca o trecho entre as marcas. Devolve null se o README não tem as duas, na ordem. */
function trocarNoReadme(readme, trecho) {
	const a = readme.indexOf(INICIO), b = readme.indexOf(FIM, a);
	return a < 0 || b < 0 ? null : readme.slice(0, a) + trecho + readme.slice(b + 24);
}
// src/entradas.ts
var lista = (v) => v.join(", ");
/** Lê e confere o que veio do workflow. Nome errado para tudo com uma mensagem que diz o que vale. */
function lerEntradas(env) {
	const ler = (nome, padrao = "") => env[`INPUT_${nome.toUpperCase()}`]?.trim() || padrao;
	const um = (nome, padrao, aceitos) => {
		const v = ler(nome, padrao).toLowerCase();
		if (!aceitos.includes(v)) throw new Error(`"${nome}: ${v}" não existe. Use: ${lista(aceitos)}.`);
		return v;
	};
	const ids = Object.keys(CARDS);
	const cards = ler("cards", lista(ids)).toLowerCase().split(/[\s,]+/).filter(Boolean).map((t) => {
		const [id, movimento] = t.split(":");
		if (!ids.includes(id)) throw new Error(`O card "${id}" não existe. Use: ${lista(ids)}.`);
		if (movimento !== void 0 && !CARDS[id].movimentos.includes(movimento)) throw new Error(`O card ${id} não tem o movimento "${movimento}". Use: ${lista(CARDS[id].movimentos)}.`);
		return {
			id,
			movimento
		};
	});
	const repetido = cards.find((c, i) => cards.findIndex((d) => d.id === c.id) !== i);
	if (repetido) throw new Error(`O card ${repetido.id} aparece duas vezes.`);
	const luz = um("luz", "ambas", [
		"ambas",
		"dia",
		"noite"
	]);
	const usuario = ler("usuario", env.GITHUB_REPOSITORY_OWNER);
	if (!usuario) throw new Error("Faltou dizer o usuário.");
	const readme = ler("readme", "README.md");
	return {
		usuario,
		token: ler("token") || void 0,
		readme: readme === "nenhum" ? null : caminhoDentro(readme, "readme"),
		receita: {
			cards,
			cor: um("cor", "porto", CORES),
			foto: um("foto", "vitral", Object.keys(FOTOS)),
			idioma: um("idioma", "pt", ["pt", "en"]),
			temas: luz === "ambas" ? ["dia", "noite"] : [luz],
			pasta: caminhoDentro(ler("pasta", "assets"), "pasta")
		}
	};
}
/** Só caminho simples e dentro do repositório: ele também vai parar no README. */
function caminhoDentro(v, nome) {
	const limpo = v.replace(/^\.\//, "").replace(/\/+$/, "");
	if (!/^[\w.-]+(\/[\w.-]+)*$/.test(limpo) || limpo.split("/").some((x) => /^(\.+|\.git)$/i.test(x))) throw new Error(`"${nome}: ${v}" precisa ser um caminho simples dentro do repositório, como assets ou img/cards.`);
	return limpo;
}
// ../../node_modules/jpeg-js/lib/encoder.js
var require_encoder = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	function JPEGEncoder(quality) {
		var ffloor = Math.floor;
		var YTable = new Array(64);
		var UVTable = new Array(64);
		var fdtbl_Y = new Array(64);
		var fdtbl_UV = new Array(64);
		var YDC_HT;
		var UVDC_HT;
		var YAC_HT;
		var UVAC_HT;
		var bitcode = new Array(65535);
		var category = new Array(65535);
		var outputfDCTQuant = new Array(64);
		var DU = new Array(64);
		var byteout = [];
		var bytenew = 0;
		var bytepos = 7;
		var YDU = new Array(64);
		var UDU = new Array(64);
		var VDU = new Array(64);
		var clt = new Array(256);
		var RGB_YUV_TABLE = new Array(2048);
		var currentQuality;
		var ZigZag = [
			0,
			1,
			5,
			6,
			14,
			15,
			27,
			28,
			2,
			4,
			7,
			13,
			16,
			26,
			29,
			42,
			3,
			8,
			12,
			17,
			25,
			30,
			41,
			43,
			9,
			11,
			18,
			24,
			31,
			40,
			44,
			53,
			10,
			19,
			23,
			32,
			39,
			45,
			52,
			54,
			20,
			22,
			33,
			38,
			46,
			51,
			55,
			60,
			21,
			34,
			37,
			47,
			50,
			56,
			59,
			61,
			35,
			36,
			48,
			49,
			57,
			58,
			62,
			63
		];
		var std_dc_luminance_nrcodes = [
			0,
			0,
			1,
			5,
			1,
			1,
			1,
			1,
			1,
			1,
			0,
			0,
			0,
			0,
			0,
			0,
			0
		];
		var std_dc_luminance_values = [
			0,
			1,
			2,
			3,
			4,
			5,
			6,
			7,
			8,
			9,
			10,
			11
		];
		var std_ac_luminance_nrcodes = [
			0,
			0,
			2,
			1,
			3,
			3,
			2,
			4,
			3,
			5,
			5,
			4,
			4,
			0,
			0,
			1,
			125
		];
		var std_ac_luminance_values = [
			1,
			2,
			3,
			0,
			4,
			17,
			5,
			18,
			33,
			49,
			65,
			6,
			19,
			81,
			97,
			7,
			34,
			113,
			20,
			50,
			129,
			145,
			161,
			8,
			35,
			66,
			177,
			193,
			21,
			82,
			209,
			240,
			36,
			51,
			98,
			114,
			130,
			9,
			10,
			22,
			23,
			24,
			25,
			26,
			37,
			38,
			39,
			40,
			41,
			42,
			52,
			53,
			54,
			55,
			56,
			57,
			58,
			67,
			68,
			69,
			70,
			71,
			72,
			73,
			74,
			83,
			84,
			85,
			86,
			87,
			88,
			89,
			90,
			99,
			100,
			101,
			102,
			103,
			104,
			105,
			106,
			115,
			116,
			117,
			118,
			119,
			120,
			121,
			122,
			131,
			132,
			133,
			134,
			135,
			136,
			137,
			138,
			146,
			147,
			148,
			149,
			150,
			151,
			152,
			153,
			154,
			162,
			163,
			164,
			165,
			166,
			167,
			168,
			169,
			170,
			178,
			179,
			180,
			181,
			182,
			183,
			184,
			185,
			186,
			194,
			195,
			196,
			197,
			198,
			199,
			200,
			201,
			202,
			210,
			211,
			212,
			213,
			214,
			215,
			216,
			217,
			218,
			225,
			226,
			227,
			228,
			229,
			230,
			231,
			232,
			233,
			234,
			241,
			242,
			243,
			244,
			245,
			246,
			247,
			248,
			249,
			250
		];
		var std_dc_chrominance_nrcodes = [
			0,
			0,
			3,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			1,
			0,
			0,
			0,
			0,
			0
		];
		var std_dc_chrominance_values = [
			0,
			1,
			2,
			3,
			4,
			5,
			6,
			7,
			8,
			9,
			10,
			11
		];
		var std_ac_chrominance_nrcodes = [
			0,
			0,
			2,
			1,
			2,
			4,
			4,
			3,
			4,
			7,
			5,
			4,
			4,
			0,
			1,
			2,
			119
		];
		var std_ac_chrominance_values = [
			0,
			1,
			2,
			3,
			17,
			4,
			5,
			33,
			49,
			6,
			18,
			65,
			81,
			7,
			97,
			113,
			19,
			34,
			50,
			129,
			8,
			20,
			66,
			145,
			161,
			177,
			193,
			9,
			35,
			51,
			82,
			240,
			21,
			98,
			114,
			209,
			10,
			22,
			36,
			52,
			225,
			37,
			241,
			23,
			24,
			25,
			26,
			38,
			39,
			40,
			41,
			42,
			53,
			54,
			55,
			56,
			57,
			58,
			67,
			68,
			69,
			70,
			71,
			72,
			73,
			74,
			83,
			84,
			85,
			86,
			87,
			88,
			89,
			90,
			99,
			100,
			101,
			102,
			103,
			104,
			105,
			106,
			115,
			116,
			117,
			118,
			119,
			120,
			121,
			122,
			130,
			131,
			132,
			133,
			134,
			135,
			136,
			137,
			138,
			146,
			147,
			148,
			149,
			150,
			151,
			152,
			153,
			154,
			162,
			163,
			164,
			165,
			166,
			167,
			168,
			169,
			170,
			178,
			179,
			180,
			181,
			182,
			183,
			184,
			185,
			186,
			194,
			195,
			196,
			197,
			198,
			199,
			200,
			201,
			202,
			210,
			211,
			212,
			213,
			214,
			215,
			216,
			217,
			218,
			226,
			227,
			228,
			229,
			230,
			231,
			232,
			233,
			234,
			242,
			243,
			244,
			245,
			246,
			247,
			248,
			249,
			250
		];
		function initQuantTables(sf) {
			var YQT = [
				16,
				11,
				10,
				16,
				24,
				40,
				51,
				61,
				12,
				12,
				14,
				19,
				26,
				58,
				60,
				55,
				14,
				13,
				16,
				24,
				40,
				57,
				69,
				56,
				14,
				17,
				22,
				29,
				51,
				87,
				80,
				62,
				18,
				22,
				37,
				56,
				68,
				109,
				103,
				77,
				24,
				35,
				55,
				64,
				81,
				104,
				113,
				92,
				49,
				64,
				78,
				87,
				103,
				121,
				120,
				101,
				72,
				92,
				95,
				98,
				112,
				100,
				103,
				99
			];
			for (var i = 0; i < 64; i++) {
				var t = ffloor((YQT[i] * sf + 50) / 100);
				if (t < 1) t = 1;
				else if (t > 255) t = 255;
				YTable[ZigZag[i]] = t;
			}
			var UVQT = [
				17,
				18,
				24,
				47,
				99,
				99,
				99,
				99,
				18,
				21,
				26,
				66,
				99,
				99,
				99,
				99,
				24,
				26,
				56,
				99,
				99,
				99,
				99,
				99,
				47,
				66,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99,
				99
			];
			for (var j = 0; j < 64; j++) {
				var u = ffloor((UVQT[j] * sf + 50) / 100);
				if (u < 1) u = 1;
				else if (u > 255) u = 255;
				UVTable[ZigZag[j]] = u;
			}
			var aasf = [
				1,
				1.387039845,
				1.306562965,
				1.175875602,
				1,
				.785694958,
				.5411961,
				.275899379
			];
			var k = 0;
			for (var row = 0; row < 8; row++) for (var col = 0; col < 8; col++) {
				fdtbl_Y[k] = 1 / (YTable[ZigZag[k]] * aasf[row] * aasf[col] * 8);
				fdtbl_UV[k] = 1 / (UVTable[ZigZag[k]] * aasf[row] * aasf[col] * 8);
				k++;
			}
		}
		function computeHuffmanTbl(nrcodes, std_table) {
			var codevalue = 0;
			var pos_in_table = 0;
			var HT = new Array();
			for (var k = 1; k <= 16; k++) {
				for (var j = 1; j <= nrcodes[k]; j++) {
					HT[std_table[pos_in_table]] = [];
					HT[std_table[pos_in_table]][0] = codevalue;
					HT[std_table[pos_in_table]][1] = k;
					pos_in_table++;
					codevalue++;
				}
				codevalue *= 2;
			}
			return HT;
		}
		function initHuffmanTbl() {
			YDC_HT = computeHuffmanTbl(std_dc_luminance_nrcodes, std_dc_luminance_values);
			UVDC_HT = computeHuffmanTbl(std_dc_chrominance_nrcodes, std_dc_chrominance_values);
			YAC_HT = computeHuffmanTbl(std_ac_luminance_nrcodes, std_ac_luminance_values);
			UVAC_HT = computeHuffmanTbl(std_ac_chrominance_nrcodes, std_ac_chrominance_values);
		}
		function initCategoryNumber() {
			var nrlower = 1;
			var nrupper = 2;
			for (var cat = 1; cat <= 15; cat++) {
				for (var nr = nrlower; nr < nrupper; nr++) {
					category[32767 + nr] = cat;
					bitcode[32767 + nr] = [];
					bitcode[32767 + nr][1] = cat;
					bitcode[32767 + nr][0] = nr;
				}
				for (var nrneg = -(nrupper - 1); nrneg <= -nrlower; nrneg++) {
					category[32767 + nrneg] = cat;
					bitcode[32767 + nrneg] = [];
					bitcode[32767 + nrneg][1] = cat;
					bitcode[32767 + nrneg][0] = nrupper - 1 + nrneg;
				}
				nrlower <<= 1;
				nrupper <<= 1;
			}
		}
		function initRGBYUVTable() {
			for (var i = 0; i < 256; i++) {
				RGB_YUV_TABLE[i] = 19595 * i;
				RGB_YUV_TABLE[i + 256 >> 0] = 38470 * i;
				RGB_YUV_TABLE[i + 512 >> 0] = 7471 * i + 32768;
				RGB_YUV_TABLE[i + 768 >> 0] = -11059 * i;
				RGB_YUV_TABLE[i + 1024 >> 0] = -21709 * i;
				RGB_YUV_TABLE[i + 1280 >> 0] = 32768 * i + 8421375;
				RGB_YUV_TABLE[i + 1536 >> 0] = -27439 * i;
				RGB_YUV_TABLE[i + 1792 >> 0] = -5329 * i;
			}
		}
		function writeBits(bs) {
			var value = bs[0];
			var posval = bs[1] - 1;
			while (posval >= 0) {
				if (value & 1 << posval) bytenew |= 1 << bytepos;
				posval--;
				bytepos--;
				if (bytepos < 0) {
					if (bytenew == 255) {
						writeByte(255);
						writeByte(0);
					} else writeByte(bytenew);
					bytepos = 7;
					bytenew = 0;
				}
			}
		}
		function writeByte(value) {
			byteout.push(value);
		}
		function writeWord(value) {
			writeByte(value >> 8 & 255);
			writeByte(value & 255);
		}
		function fDCTQuant(data, fdtbl) {
			var d0, d1, d2, d3, d4, d5, d6, d7;
			var dataOff = 0;
			var i;
			var I8 = 8;
			var I64 = 64;
			for (i = 0; i < I8; ++i) {
				d0 = data[dataOff];
				d1 = data[dataOff + 1];
				d2 = data[dataOff + 2];
				d3 = data[dataOff + 3];
				d4 = data[dataOff + 4];
				d5 = data[dataOff + 5];
				d6 = data[dataOff + 6];
				d7 = data[dataOff + 7];
				var tmp0 = d0 + d7;
				var tmp7 = d0 - d7;
				var tmp1 = d1 + d6;
				var tmp6 = d1 - d6;
				var tmp2 = d2 + d5;
				var tmp5 = d2 - d5;
				var tmp3 = d3 + d4;
				var tmp4 = d3 - d4;
				var tmp10 = tmp0 + tmp3;
				var tmp13 = tmp0 - tmp3;
				var tmp11 = tmp1 + tmp2;
				var tmp12 = tmp1 - tmp2;
				data[dataOff] = tmp10 + tmp11;
				data[dataOff + 4] = tmp10 - tmp11;
				var z1 = (tmp12 + tmp13) * .707106781;
				data[dataOff + 2] = tmp13 + z1;
				data[dataOff + 6] = tmp13 - z1;
				tmp10 = tmp4 + tmp5;
				tmp11 = tmp5 + tmp6;
				tmp12 = tmp6 + tmp7;
				var z5 = (tmp10 - tmp12) * .382683433;
				var z2 = .5411961 * tmp10 + z5;
				var z4 = 1.306562965 * tmp12 + z5;
				var z3 = tmp11 * .707106781;
				var z11 = tmp7 + z3;
				var z13 = tmp7 - z3;
				data[dataOff + 5] = z13 + z2;
				data[dataOff + 3] = z13 - z2;
				data[dataOff + 1] = z11 + z4;
				data[dataOff + 7] = z11 - z4;
				dataOff += 8;
			}
			dataOff = 0;
			for (i = 0; i < I8; ++i) {
				d0 = data[dataOff];
				d1 = data[dataOff + 8];
				d2 = data[dataOff + 16];
				d3 = data[dataOff + 24];
				d4 = data[dataOff + 32];
				d5 = data[dataOff + 40];
				d6 = data[dataOff + 48];
				d7 = data[dataOff + 56];
				var tmp0p2 = d0 + d7;
				var tmp7p2 = d0 - d7;
				var tmp1p2 = d1 + d6;
				var tmp6p2 = d1 - d6;
				var tmp2p2 = d2 + d5;
				var tmp5p2 = d2 - d5;
				var tmp3p2 = d3 + d4;
				var tmp4p2 = d3 - d4;
				var tmp10p2 = tmp0p2 + tmp3p2;
				var tmp13p2 = tmp0p2 - tmp3p2;
				var tmp11p2 = tmp1p2 + tmp2p2;
				var tmp12p2 = tmp1p2 - tmp2p2;
				data[dataOff] = tmp10p2 + tmp11p2;
				data[dataOff + 32] = tmp10p2 - tmp11p2;
				var z1p2 = (tmp12p2 + tmp13p2) * .707106781;
				data[dataOff + 16] = tmp13p2 + z1p2;
				data[dataOff + 48] = tmp13p2 - z1p2;
				tmp10p2 = tmp4p2 + tmp5p2;
				tmp11p2 = tmp5p2 + tmp6p2;
				tmp12p2 = tmp6p2 + tmp7p2;
				var z5p2 = (tmp10p2 - tmp12p2) * .382683433;
				var z2p2 = .5411961 * tmp10p2 + z5p2;
				var z4p2 = 1.306562965 * tmp12p2 + z5p2;
				var z3p2 = tmp11p2 * .707106781;
				var z11p2 = tmp7p2 + z3p2;
				var z13p2 = tmp7p2 - z3p2;
				data[dataOff + 40] = z13p2 + z2p2;
				data[dataOff + 24] = z13p2 - z2p2;
				data[dataOff + 8] = z11p2 + z4p2;
				data[dataOff + 56] = z11p2 - z4p2;
				dataOff++;
			}
			var fDCTQuant;
			for (i = 0; i < I64; ++i) {
				fDCTQuant = data[i] * fdtbl[i];
				outputfDCTQuant[i] = fDCTQuant > 0 ? fDCTQuant + .5 | 0 : fDCTQuant - .5 | 0;
			}
			return outputfDCTQuant;
		}
		function writeAPP0() {
			writeWord(65504);
			writeWord(16);
			writeByte(74);
			writeByte(70);
			writeByte(73);
			writeByte(70);
			writeByte(0);
			writeByte(1);
			writeByte(1);
			writeByte(0);
			writeWord(1);
			writeWord(1);
			writeByte(0);
			writeByte(0);
		}
		function writeAPP1(exifBuffer) {
			if (!exifBuffer) return;
			writeWord(65505);
			if (exifBuffer[0] === 69 && exifBuffer[1] === 120 && exifBuffer[2] === 105 && exifBuffer[3] === 102) writeWord(exifBuffer.length + 2);
			else {
				writeWord(exifBuffer.length + 5 + 2);
				writeByte(69);
				writeByte(120);
				writeByte(105);
				writeByte(102);
				writeByte(0);
			}
			for (var i = 0; i < exifBuffer.length; i++) writeByte(exifBuffer[i]);
		}
		function writeSOF0(width, height) {
			writeWord(65472);
			writeWord(17);
			writeByte(8);
			writeWord(height);
			writeWord(width);
			writeByte(3);
			writeByte(1);
			writeByte(17);
			writeByte(0);
			writeByte(2);
			writeByte(17);
			writeByte(1);
			writeByte(3);
			writeByte(17);
			writeByte(1);
		}
		function writeDQT() {
			writeWord(65499);
			writeWord(132);
			writeByte(0);
			for (var i = 0; i < 64; i++) writeByte(YTable[i]);
			writeByte(1);
			for (var j = 0; j < 64; j++) writeByte(UVTable[j]);
		}
		function writeDHT() {
			writeWord(65476);
			writeWord(418);
			writeByte(0);
			for (var i = 0; i < 16; i++) writeByte(std_dc_luminance_nrcodes[i + 1]);
			for (var j = 0; j <= 11; j++) writeByte(std_dc_luminance_values[j]);
			writeByte(16);
			for (var k = 0; k < 16; k++) writeByte(std_ac_luminance_nrcodes[k + 1]);
			for (var l = 0; l <= 161; l++) writeByte(std_ac_luminance_values[l]);
			writeByte(1);
			for (var m = 0; m < 16; m++) writeByte(std_dc_chrominance_nrcodes[m + 1]);
			for (var n = 0; n <= 11; n++) writeByte(std_dc_chrominance_values[n]);
			writeByte(17);
			for (var o = 0; o < 16; o++) writeByte(std_ac_chrominance_nrcodes[o + 1]);
			for (var p = 0; p <= 161; p++) writeByte(std_ac_chrominance_values[p]);
		}
		function writeCOM(comments) {
			if (typeof comments === "undefined" || comments.constructor !== Array) return;
			comments.forEach((e) => {
				if (typeof e !== "string") return;
				writeWord(65534);
				var l = e.length;
				writeWord(l + 2);
				var i = 0;
				for (; i < l; i++) writeByte(e.charCodeAt(i));
			});
		}
		function writeSOS() {
			writeWord(65498);
			writeWord(12);
			writeByte(3);
			writeByte(1);
			writeByte(0);
			writeByte(2);
			writeByte(17);
			writeByte(3);
			writeByte(17);
			writeByte(0);
			writeByte(63);
			writeByte(0);
		}
		function processDU(CDU, fdtbl, DC, HTDC, HTAC) {
			var EOB = HTAC[0];
			var M16zeroes = HTAC[240];
			var pos;
			var I16 = 16;
			var I63 = 63;
			var I64 = 64;
			var DU_DCT = fDCTQuant(CDU, fdtbl);
			for (var j = 0; j < I64; ++j) DU[ZigZag[j]] = DU_DCT[j];
			var Diff = DU[0] - DC;
			DC = DU[0];
			if (Diff == 0) writeBits(HTDC[0]);
			else {
				pos = 32767 + Diff;
				writeBits(HTDC[category[pos]]);
				writeBits(bitcode[pos]);
			}
			var end0pos = 63;
			for (; end0pos > 0 && DU[end0pos] == 0; end0pos--);
			if (end0pos == 0) {
				writeBits(EOB);
				return DC;
			}
			var i = 1;
			var lng;
			while (i <= end0pos) {
				var startpos = i;
				for (; DU[i] == 0 && i <= end0pos; ++i);
				var nrzeroes = i - startpos;
				if (nrzeroes >= I16) {
					lng = nrzeroes >> 4;
					for (var nrmarker = 1; nrmarker <= lng; ++nrmarker) writeBits(M16zeroes);
					nrzeroes = nrzeroes & 15;
				}
				pos = 32767 + DU[i];
				writeBits(HTAC[(nrzeroes << 4) + category[pos]]);
				writeBits(bitcode[pos]);
				i++;
			}
			if (end0pos != I63) writeBits(EOB);
			return DC;
		}
		function initCharLookupTable() {
			var sfcc = String.fromCharCode;
			for (var i = 0; i < 256; i++) clt[i] = sfcc(i);
		}
		this.encode = function(image, quality) {
			(/* @__PURE__ */ new Date()).getTime();
			if (quality) setQuality(quality);
			byteout = new Array();
			bytenew = 0;
			bytepos = 7;
			writeWord(65496);
			writeAPP0();
			writeCOM(image.comments);
			writeAPP1(image.exifBuffer);
			writeDQT();
			writeSOF0(image.width, image.height);
			writeDHT();
			writeSOS();
			var DCY = 0;
			var DCU = 0;
			var DCV = 0;
			bytenew = 0;
			bytepos = 7;
			this.encode.displayName = "_encode_";
			var imageData = image.data;
			var width = image.width;
			var height = image.height;
			var quadWidth = width * 4;
			width * 3;
			var x, y = 0;
			var r, g, b;
			var start, p, col, row, pos;
			while (y < height) {
				x = 0;
				while (x < quadWidth) {
					start = quadWidth * y + x;
					p = start;
					col = -1;
					row = 0;
					for (pos = 0; pos < 64; pos++) {
						row = pos >> 3;
						col = (pos & 7) * 4;
						p = start + row * quadWidth + col;
						if (y + row >= height) p -= quadWidth * (y + 1 + row - height);
						if (x + col >= quadWidth) p -= x + col - quadWidth + 4;
						r = imageData[p++];
						g = imageData[p++];
						b = imageData[p++];
						YDU[pos] = (RGB_YUV_TABLE[r] + RGB_YUV_TABLE[g + 256 >> 0] + RGB_YUV_TABLE[b + 512 >> 0] >> 16) - 128;
						UDU[pos] = (RGB_YUV_TABLE[r + 768 >> 0] + RGB_YUV_TABLE[g + 1024 >> 0] + RGB_YUV_TABLE[b + 1280 >> 0] >> 16) - 128;
						VDU[pos] = (RGB_YUV_TABLE[r + 1280 >> 0] + RGB_YUV_TABLE[g + 1536 >> 0] + RGB_YUV_TABLE[b + 1792 >> 0] >> 16) - 128;
					}
					DCY = processDU(YDU, fdtbl_Y, DCY, YDC_HT, YAC_HT);
					DCU = processDU(UDU, fdtbl_UV, DCU, UVDC_HT, UVAC_HT);
					DCV = processDU(VDU, fdtbl_UV, DCV, UVDC_HT, UVAC_HT);
					x += 32;
				}
				y += 8;
			}
			if (bytepos >= 0) {
				var fillbits = [];
				fillbits[1] = bytepos + 1;
				fillbits[0] = (1 << bytepos + 1) - 1;
				writeBits(fillbits);
			}
			writeWord(65497);
			if (typeof module === "undefined") return new Uint8Array(byteout);
			return Buffer.from(byteout);
		};
		function setQuality(quality) {
			if (quality <= 0) quality = 1;
			if (quality > 100) quality = 100;
			if (currentQuality == quality) return;
			var sf = 0;
			if (quality < 50) sf = Math.floor(5e3 / quality);
			else sf = Math.floor(200 - quality * 2);
			initQuantTables(sf);
			currentQuality = quality;
		}
		function init() {
			var time_start = (/* @__PURE__ */ new Date()).getTime();
			if (!quality) quality = 50;
			initCharLookupTable();
			initHuffmanTbl();
			initCategoryNumber();
			initRGBYUVTable();
			setQuality(quality);
			(/* @__PURE__ */ new Date()).getTime() - time_start;
		}
		init();
	}
	if (typeof module !== "undefined") module.exports = encode;
	else if (typeof window !== "undefined") {
		window["jpeg-js"] = window["jpeg-js"] || {};
		window["jpeg-js"].encode = encode;
	}
	function encode(imgData, qu) {
		if (typeof qu === "undefined") qu = 50;
		return {
			data: new JPEGEncoder(qu).encode(imgData, qu),
			width: imgData.width,
			height: imgData.height
		};
	}
}));
// ../../node_modules/jpeg-js/lib/decoder.js
var require_decoder = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var JpegImage = (function jpegImage() {
		"use strict";
		var dctZigZag = new Int32Array([
			0,
			1,
			8,
			16,
			9,
			2,
			3,
			10,
			17,
			24,
			32,
			25,
			18,
			11,
			4,
			5,
			12,
			19,
			26,
			33,
			40,
			48,
			41,
			34,
			27,
			20,
			13,
			6,
			7,
			14,
			21,
			28,
			35,
			42,
			49,
			56,
			57,
			50,
			43,
			36,
			29,
			22,
			15,
			23,
			30,
			37,
			44,
			51,
			58,
			59,
			52,
			45,
			38,
			31,
			39,
			46,
			53,
			60,
			61,
			54,
			47,
			55,
			62,
			63
		]);
		var dctCos1 = 4017;
		var dctSin1 = 799;
		var dctCos3 = 3406;
		var dctSin3 = 2276;
		var dctCos6 = 1567;
		var dctSin6 = 3784;
		var dctSqrt2 = 5793;
		var dctSqrt1d2 = 2896;
		function constructor() {}
		function buildHuffmanTable(codeLengths, values) {
			var k = 0, code = [], i, j, length = 16;
			while (length > 0 && !codeLengths[length - 1]) length--;
			code.push({
				children: [],
				index: 0
			});
			var p = code[0], q;
			for (i = 0; i < length; i++) {
				for (j = 0; j < codeLengths[i]; j++) {
					p = code.pop();
					p.children[p.index] = values[k];
					while (p.index > 0) {
						if (code.length === 0) throw new Error("Could not recreate Huffman Table");
						p = code.pop();
					}
					p.index++;
					code.push(p);
					while (code.length <= i) {
						code.push(q = {
							children: [],
							index: 0
						});
						p.children[p.index] = q.children;
						p = q;
					}
					k++;
				}
				if (i + 1 < length) {
					code.push(q = {
						children: [],
						index: 0
					});
					p.children[p.index] = q.children;
					p = q;
				}
			}
			return code[0].children;
		}
		function decodeScan(data, offset, frame, components, resetInterval, spectralStart, spectralEnd, successivePrev, successive, opts) {
			frame.precision;
			frame.samplesPerLine;
			frame.scanLines;
			var mcusPerLine = frame.mcusPerLine;
			var progressive = frame.progressive;
			frame.maxH;
			frame.maxV;
			var startOffset = offset, bitsData = 0, bitsCount = 0;
			function readBit() {
				if (bitsCount > 0) {
					bitsCount--;
					return bitsData >> bitsCount & 1;
				}
				bitsData = data[offset++];
				if (bitsData == 255) {
					var nextByte = data[offset++];
					if (nextByte) throw new Error("unexpected marker: " + (bitsData << 8 | nextByte).toString(16));
				}
				bitsCount = 7;
				return bitsData >>> 7;
			}
			function decodeHuffman(tree) {
				var node = tree, bit;
				while ((bit = readBit()) !== null) {
					node = node[bit];
					if (typeof node === "number") return node;
					if (typeof node !== "object") throw new Error("invalid huffman sequence");
				}
				return null;
			}
			function receive(length) {
				var n = 0;
				while (length > 0) {
					var bit = readBit();
					if (bit === null) return;
					n = n << 1 | bit;
					length--;
				}
				return n;
			}
			function receiveAndExtend(length) {
				var n = receive(length);
				if (n >= 1 << length - 1) return n;
				return n + (-1 << length) + 1;
			}
			function decodeBaseline(component, zz) {
				var t = decodeHuffman(component.huffmanTableDC);
				var diff = t === 0 ? 0 : receiveAndExtend(t);
				zz[0] = component.pred += diff;
				var k = 1;
				while (k < 64) {
					var rs = decodeHuffman(component.huffmanTableAC);
					var s = rs & 15, r = rs >> 4;
					if (s === 0) {
						if (r < 15) break;
						k += 16;
						continue;
					}
					k += r;
					var z = dctZigZag[k];
					zz[z] = receiveAndExtend(s);
					k++;
				}
			}
			function decodeDCFirst(component, zz) {
				var t = decodeHuffman(component.huffmanTableDC);
				var diff = t === 0 ? 0 : receiveAndExtend(t) << successive;
				zz[0] = component.pred += diff;
			}
			function decodeDCSuccessive(component, zz) {
				zz[0] |= readBit() << successive;
			}
			var eobrun = 0;
			function decodeACFirst(component, zz) {
				if (eobrun > 0) {
					eobrun--;
					return;
				}
				var k = spectralStart, e = spectralEnd;
				while (k <= e) {
					var rs = decodeHuffman(component.huffmanTableAC);
					var s = rs & 15, r = rs >> 4;
					if (s === 0) {
						if (r < 15) {
							eobrun = receive(r) + (1 << r) - 1;
							break;
						}
						k += 16;
						continue;
					}
					k += r;
					var z = dctZigZag[k];
					zz[z] = receiveAndExtend(s) * (1 << successive);
					k++;
				}
			}
			var successiveACState = 0, successiveACNextValue;
			function decodeACSuccessive(component, zz) {
				var k = spectralStart, e = spectralEnd, r = 0;
				while (k <= e) {
					var z = dctZigZag[k];
					var direction = zz[z] < 0 ? -1 : 1;
					switch (successiveACState) {
						case 0:
							var rs = decodeHuffman(component.huffmanTableAC);
							var s = rs & 15, r = rs >> 4;
							if (s === 0) {
								if (r < 15) {
									eobrun = receive(r) + (1 << r);
									successiveACState = 4;
								} else {
									r = 16;
									successiveACState = 1;
								}
							} else {
								if (s !== 1) throw new Error("invalid ACn encoding");
								successiveACNextValue = receiveAndExtend(s);
								successiveACState = r ? 2 : 3;
							}
							continue;
						case 1:
						case 2:
							if (zz[z]) zz[z] += (readBit() << successive) * direction;
							else {
								r--;
								if (r === 0) successiveACState = successiveACState == 2 ? 3 : 0;
							}
							break;
						case 3:
							if (zz[z]) zz[z] += (readBit() << successive) * direction;
							else {
								zz[z] = successiveACNextValue << successive;
								successiveACState = 0;
							}
							break;
						case 4: if (zz[z]) zz[z] += (readBit() << successive) * direction;
					}
					k++;
				}
				if (successiveACState === 4) {
					eobrun--;
					if (eobrun === 0) successiveACState = 0;
				}
			}
			function decodeMcu(component, decode, mcu, row, col) {
				var mcuRow = mcu / mcusPerLine | 0;
				var mcuCol = mcu % mcusPerLine;
				var blockRow = mcuRow * component.v + row;
				var blockCol = mcuCol * component.h + col;
				if (component.blocks[blockRow] === void 0 && opts.tolerantDecoding) return;
				decode(component, component.blocks[blockRow][blockCol]);
			}
			function decodeBlock(component, decode, mcu) {
				var blockRow = mcu / component.blocksPerLine | 0;
				var blockCol = mcu % component.blocksPerLine;
				if (component.blocks[blockRow] === void 0 && opts.tolerantDecoding) return;
				decode(component, component.blocks[blockRow][blockCol]);
			}
			var componentsLength = components.length;
			var component, i, j, k, n;
			var decodeFn;
			if (progressive) {
				if (spectralStart === 0) decodeFn = successivePrev === 0 ? decodeDCFirst : decodeDCSuccessive;
				else decodeFn = successivePrev === 0 ? decodeACFirst : decodeACSuccessive;
			} else decodeFn = decodeBaseline;
			var mcu = 0, marker;
			var mcuExpected;
			if (componentsLength == 1) mcuExpected = components[0].blocksPerLine * components[0].blocksPerColumn;
			else mcuExpected = mcusPerLine * frame.mcusPerColumn;
			if (!resetInterval) resetInterval = mcuExpected;
			var h, v;
			while (mcu < mcuExpected) {
				for (i = 0; i < componentsLength; i++) components[i].pred = 0;
				eobrun = 0;
				if (componentsLength == 1) {
					component = components[0];
					for (n = 0; n < resetInterval; n++) {
						decodeBlock(component, decodeFn, mcu);
						mcu++;
					}
				} else for (n = 0; n < resetInterval; n++) {
					for (i = 0; i < componentsLength; i++) {
						component = components[i];
						h = component.h;
						v = component.v;
						for (j = 0; j < v; j++) for (k = 0; k < h; k++) decodeMcu(component, decodeFn, mcu, j, k);
					}
					mcu++;
					if (mcu === mcuExpected) break;
				}
				if (mcu === mcuExpected) do {
					if (data[offset] === 255) {
						if (data[offset + 1] !== 0) break;
					}
					offset += 1;
				} while (offset < data.length - 2);
				bitsCount = 0;
				marker = data[offset] << 8 | data[offset + 1];
				if (marker < 65280) throw new Error("marker was not found");
				if (marker >= 65488 && marker <= 65495) offset += 2;
				else break;
			}
			return offset - startOffset;
		}
		function buildComponentData(frame, component) {
			var lines = [];
			var blocksPerLine = component.blocksPerLine;
			var blocksPerColumn = component.blocksPerColumn;
			var samplesPerLine = blocksPerLine << 3;
			var R = /* @__PURE__ */ new Int32Array(64), r = /* @__PURE__ */ new Uint8Array(64);
			function quantizeAndInverse(zz, dataOut, dataIn) {
				var qt = component.quantizationTable;
				var v0, v1, v2, v3, v4, v5, v6, v7, t;
				var p = dataIn;
				var i = 0;
				for (; i < 64; i++) p[i] = zz[i] * qt[i];
				for (i = 0; i < 8; ++i) {
					var row = 8 * i;
					if (p[1 + row] == 0 && p[2 + row] == 0 && p[3 + row] == 0 && p[4 + row] == 0 && p[5 + row] == 0 && p[6 + row] == 0 && p[7 + row] == 0) {
						t = dctSqrt2 * p[0 + row] + 512 >> 10;
						p[0 + row] = t;
						p[1 + row] = t;
						p[2 + row] = t;
						p[3 + row] = t;
						p[4 + row] = t;
						p[5 + row] = t;
						p[6 + row] = t;
						p[7 + row] = t;
						continue;
					}
					v0 = dctSqrt2 * p[0 + row] + 128 >> 8;
					v1 = dctSqrt2 * p[4 + row] + 128 >> 8;
					v2 = p[2 + row];
					v3 = p[6 + row];
					v4 = dctSqrt1d2 * (p[1 + row] - p[7 + row]) + 128 >> 8;
					v7 = dctSqrt1d2 * (p[1 + row] + p[7 + row]) + 128 >> 8;
					v5 = p[3 + row] << 4;
					v6 = p[5 + row] << 4;
					t = v0 - v1 + 1 >> 1;
					v0 = v0 + v1 + 1 >> 1;
					v1 = t;
					t = v2 * dctSin6 + v3 * dctCos6 + 128 >> 8;
					v2 = v2 * dctCos6 - v3 * dctSin6 + 128 >> 8;
					v3 = t;
					t = v4 - v6 + 1 >> 1;
					v4 = v4 + v6 + 1 >> 1;
					v6 = t;
					t = v7 + v5 + 1 >> 1;
					v5 = v7 - v5 + 1 >> 1;
					v7 = t;
					t = v0 - v3 + 1 >> 1;
					v0 = v0 + v3 + 1 >> 1;
					v3 = t;
					t = v1 - v2 + 1 >> 1;
					v1 = v1 + v2 + 1 >> 1;
					v2 = t;
					t = v4 * dctSin3 + v7 * dctCos3 + 2048 >> 12;
					v4 = v4 * dctCos3 - v7 * dctSin3 + 2048 >> 12;
					v7 = t;
					t = v5 * dctSin1 + v6 * dctCos1 + 2048 >> 12;
					v5 = v5 * dctCos1 - v6 * dctSin1 + 2048 >> 12;
					v6 = t;
					p[0 + row] = v0 + v7;
					p[7 + row] = v0 - v7;
					p[1 + row] = v1 + v6;
					p[6 + row] = v1 - v6;
					p[2 + row] = v2 + v5;
					p[5 + row] = v2 - v5;
					p[3 + row] = v3 + v4;
					p[4 + row] = v3 - v4;
				}
				for (i = 0; i < 8; ++i) {
					var col = i;
					if (p[8 + col] == 0 && p[16 + col] == 0 && p[24 + col] == 0 && p[32 + col] == 0 && p[40 + col] == 0 && p[48 + col] == 0 && p[56 + col] == 0) {
						t = dctSqrt2 * dataIn[i + 0] + 8192 >> 14;
						p[0 + col] = t;
						p[8 + col] = t;
						p[16 + col] = t;
						p[24 + col] = t;
						p[32 + col] = t;
						p[40 + col] = t;
						p[48 + col] = t;
						p[56 + col] = t;
						continue;
					}
					v0 = dctSqrt2 * p[0 + col] + 2048 >> 12;
					v1 = dctSqrt2 * p[32 + col] + 2048 >> 12;
					v2 = p[16 + col];
					v3 = p[48 + col];
					v4 = dctSqrt1d2 * (p[8 + col] - p[56 + col]) + 2048 >> 12;
					v7 = dctSqrt1d2 * (p[8 + col] + p[56 + col]) + 2048 >> 12;
					v5 = p[24 + col];
					v6 = p[40 + col];
					t = v0 - v1 + 1 >> 1;
					v0 = v0 + v1 + 1 >> 1;
					v1 = t;
					t = v2 * dctSin6 + v3 * dctCos6 + 2048 >> 12;
					v2 = v2 * dctCos6 - v3 * dctSin6 + 2048 >> 12;
					v3 = t;
					t = v4 - v6 + 1 >> 1;
					v4 = v4 + v6 + 1 >> 1;
					v6 = t;
					t = v7 + v5 + 1 >> 1;
					v5 = v7 - v5 + 1 >> 1;
					v7 = t;
					t = v0 - v3 + 1 >> 1;
					v0 = v0 + v3 + 1 >> 1;
					v3 = t;
					t = v1 - v2 + 1 >> 1;
					v1 = v1 + v2 + 1 >> 1;
					v2 = t;
					t = v4 * dctSin3 + v7 * dctCos3 + 2048 >> 12;
					v4 = v4 * dctCos3 - v7 * dctSin3 + 2048 >> 12;
					v7 = t;
					t = v5 * dctSin1 + v6 * dctCos1 + 2048 >> 12;
					v5 = v5 * dctCos1 - v6 * dctSin1 + 2048 >> 12;
					v6 = t;
					p[0 + col] = v0 + v7;
					p[56 + col] = v0 - v7;
					p[8 + col] = v1 + v6;
					p[48 + col] = v1 - v6;
					p[16 + col] = v2 + v5;
					p[40 + col] = v2 - v5;
					p[24 + col] = v3 + v4;
					p[32 + col] = v3 - v4;
				}
				for (i = 0; i < 64; ++i) {
					var sample = 128 + (p[i] + 8 >> 4);
					dataOut[i] = sample < 0 ? 0 : sample > 255 ? 255 : sample;
				}
			}
			requestMemoryAllocation(samplesPerLine * blocksPerColumn * 8);
			var i, j;
			for (var blockRow = 0; blockRow < blocksPerColumn; blockRow++) {
				var scanLine = blockRow << 3;
				for (i = 0; i < 8; i++) lines.push(new Uint8Array(samplesPerLine));
				for (var blockCol = 0; blockCol < blocksPerLine; blockCol++) {
					quantizeAndInverse(component.blocks[blockRow][blockCol], r, R);
					var offset = 0, sample = blockCol << 3;
					for (j = 0; j < 8; j++) {
						var line = lines[scanLine + j];
						for (i = 0; i < 8; i++) line[sample + i] = r[offset++];
					}
				}
			}
			return lines;
		}
		function clampTo8bit(a) {
			return a < 0 ? 0 : a > 255 ? 255 : a;
		}
		constructor.prototype = {
			load: function load(path) {
				var xhr = new XMLHttpRequest();
				xhr.open("GET", path, true);
				xhr.responseType = "arraybuffer";
				xhr.onload = (function() {
					var data = new Uint8Array(xhr.response || xhr.mozResponseArrayBuffer);
					this.parse(data);
					if (this.onload) this.onload();
				}).bind(this);
				xhr.send(null);
			},
			parse: function parse(data) {
				var maxResolutionInPixels = this.opts.maxResolutionInMP * 1e3 * 1e3, offset = 0;
				data.length;
				function readUint16() {
					var value = data[offset] << 8 | data[offset + 1];
					offset += 2;
					return value;
				}
				function readDataBlock() {
					var length = readUint16();
					var array = data.subarray(offset, offset + length - 2);
					offset += array.length;
					return array;
				}
				function prepareComponents(frame) {
					var maxH = 1, maxV = 1;
					var component, componentId;
					for (componentId in frame.components) if (frame.components.hasOwnProperty(componentId)) {
						component = frame.components[componentId];
						if (maxH < component.h) maxH = component.h;
						if (maxV < component.v) maxV = component.v;
					}
					var mcusPerLine = Math.ceil(frame.samplesPerLine / 8 / maxH);
					var mcusPerColumn = Math.ceil(frame.scanLines / 8 / maxV);
					for (componentId in frame.components) if (frame.components.hasOwnProperty(componentId)) {
						component = frame.components[componentId];
						var blocksPerLine = Math.ceil(Math.ceil(frame.samplesPerLine / 8) * component.h / maxH);
						var blocksPerColumn = Math.ceil(Math.ceil(frame.scanLines / 8) * component.v / maxV);
						var blocksPerLineForMcu = mcusPerLine * component.h;
						var blocksPerColumnForMcu = mcusPerColumn * component.v;
						var blocksToAllocate = blocksPerColumnForMcu * blocksPerLineForMcu;
						var blocks = [];
						requestMemoryAllocation(blocksToAllocate * 256);
						for (var i = 0; i < blocksPerColumnForMcu; i++) {
							var row = [];
							for (var j = 0; j < blocksPerLineForMcu; j++) row.push(/* @__PURE__ */ new Int32Array(64));
							blocks.push(row);
						}
						component.blocksPerLine = blocksPerLine;
						component.blocksPerColumn = blocksPerColumn;
						component.blocks = blocks;
					}
					frame.maxH = maxH;
					frame.maxV = maxV;
					frame.mcusPerLine = mcusPerLine;
					frame.mcusPerColumn = mcusPerColumn;
				}
				var jfif = null;
				var adobe = null;
				var frame, resetInterval;
				var quantizationTables = [], frames = [];
				var huffmanTablesAC = [], huffmanTablesDC = [];
				var fileMarker = readUint16();
				var malformedDataOffset = -1;
				this.comments = [];
				if (fileMarker != 65496) throw new Error("SOI not found");
				fileMarker = readUint16();
				while (fileMarker != 65497) {
					var i, j;
					switch (fileMarker) {
						case 65280: break;
						case 65504:
						case 65505:
						case 65506:
						case 65507:
						case 65508:
						case 65509:
						case 65510:
						case 65511:
						case 65512:
						case 65513:
						case 65514:
						case 65515:
						case 65516:
						case 65517:
						case 65518:
						case 65519:
						case 65534:
							var appData = readDataBlock();
							if (fileMarker === 65534) {
								var comment = String.fromCharCode.apply(null, appData);
								this.comments.push(comment);
							}
							if (fileMarker === 65504) {
								if (appData[0] === 74 && appData[1] === 70 && appData[2] === 73 && appData[3] === 70 && appData[4] === 0) jfif = {
									version: {
										major: appData[5],
										minor: appData[6]
									},
									densityUnits: appData[7],
									xDensity: appData[8] << 8 | appData[9],
									yDensity: appData[10] << 8 | appData[11],
									thumbWidth: appData[12],
									thumbHeight: appData[13],
									thumbData: appData.subarray(14, 14 + 3 * appData[12] * appData[13])
								};
							}
							if (fileMarker === 65505) {
								if (appData[0] === 69 && appData[1] === 120 && appData[2] === 105 && appData[3] === 102 && appData[4] === 0) this.exifBuffer = appData.subarray(5, appData.length);
							}
							if (fileMarker === 65518) {
								if (appData[0] === 65 && appData[1] === 100 && appData[2] === 111 && appData[3] === 98 && appData[4] === 101 && appData[5] === 0) adobe = {
									version: appData[6],
									flags0: appData[7] << 8 | appData[8],
									flags1: appData[9] << 8 | appData[10],
									transformCode: appData[11]
								};
							}
							break;
						case 65499:
							var quantizationTablesEnd = readUint16() + offset - 2;
							while (offset < quantizationTablesEnd) {
								var quantizationTableSpec = data[offset++];
								requestMemoryAllocation(256);
								var tableData = /* @__PURE__ */ new Int32Array(64);
								if (quantizationTableSpec >> 4 === 0) for (j = 0; j < 64; j++) {
									var z = dctZigZag[j];
									tableData[z] = data[offset++];
								}
								else if (quantizationTableSpec >> 4 === 1) for (j = 0; j < 64; j++) {
									var z = dctZigZag[j];
									tableData[z] = readUint16();
								}
								else throw new Error("DQT: invalid table spec");
								quantizationTables[quantizationTableSpec & 15] = tableData;
							}
							break;
						case 65472:
						case 65473:
						case 65474:
							readUint16();
							frame = {};
							frame.extended = fileMarker === 65473;
							frame.progressive = fileMarker === 65474;
							frame.precision = data[offset++];
							frame.scanLines = readUint16();
							frame.samplesPerLine = readUint16();
							frame.components = {};
							frame.componentsOrder = [];
							var pixelsInFrame = frame.scanLines * frame.samplesPerLine;
							if (pixelsInFrame > maxResolutionInPixels) {
								var exceededAmount = Math.ceil((pixelsInFrame - maxResolutionInPixels) / 1e6);
								throw new Error(`maxResolutionInMP limit exceeded by ${exceededAmount}MP`);
							}
							var componentsCount = data[offset++], componentId;
							for (i = 0; i < componentsCount; i++) {
								componentId = data[offset];
								var h = data[offset + 1] >> 4;
								var v = data[offset + 1] & 15;
								var qId = data[offset + 2];
								if (h <= 0 || v <= 0) throw new Error("Invalid sampling factor, expected values above 0");
								frame.componentsOrder.push(componentId);
								frame.components[componentId] = {
									h,
									v,
									quantizationIdx: qId
								};
								offset += 3;
							}
							prepareComponents(frame);
							frames.push(frame);
							break;
						case 65476:
							var huffmanLength = readUint16();
							for (i = 2; i < huffmanLength;) {
								var huffmanTableSpec = data[offset++];
								var codeLengths = /* @__PURE__ */ new Uint8Array(16);
								var codeLengthSum = 0;
								for (j = 0; j < 16; j++, offset++) codeLengthSum += codeLengths[j] = data[offset];
								requestMemoryAllocation(16 + codeLengthSum);
								var huffmanValues = new Uint8Array(codeLengthSum);
								for (j = 0; j < codeLengthSum; j++, offset++) huffmanValues[j] = data[offset];
								i += 17 + codeLengthSum;
								(huffmanTableSpec >> 4 === 0 ? huffmanTablesDC : huffmanTablesAC)[huffmanTableSpec & 15] = buildHuffmanTable(codeLengths, huffmanValues);
							}
							break;
						case 65501:
							readUint16();
							resetInterval = readUint16();
							break;
						case 65500:
							readUint16();
							readUint16();
							break;
						case 65498:
							readUint16();
							var selectorsCount = data[offset++];
							var components = [], component;
							for (i = 0; i < selectorsCount; i++) {
								component = frame.components[data[offset++]];
								var tableSpec = data[offset++];
								component.huffmanTableDC = huffmanTablesDC[tableSpec >> 4];
								component.huffmanTableAC = huffmanTablesAC[tableSpec & 15];
								components.push(component);
							}
							var spectralStart = data[offset++];
							var spectralEnd = data[offset++];
							var successiveApproximation = data[offset++];
							var processed = decodeScan(data, offset, frame, components, resetInterval, spectralStart, spectralEnd, successiveApproximation >> 4, successiveApproximation & 15, this.opts);
							offset += processed;
							break;
						case 65535:
							if (data[offset] !== 255) offset--;
							break;
						default:
							if (data[offset - 3] == 255 && data[offset - 2] >= 192 && data[offset - 2] <= 254) {
								offset -= 3;
								break;
							} else if (fileMarker === 224 || fileMarker == 225) {
								if (malformedDataOffset !== -1) throw new Error(`first unknown JPEG marker at offset ${malformedDataOffset.toString(16)}, second unknown JPEG marker ${fileMarker.toString(16)} at offset ${(offset - 1).toString(16)}`);
								malformedDataOffset = offset - 1;
								const nextOffset = readUint16();
								if (data[offset + nextOffset - 2] === 255) {
									offset += nextOffset - 2;
									break;
								}
							}
							throw new Error("unknown JPEG marker " + fileMarker.toString(16));
					}
					fileMarker = readUint16();
				}
				if (frames.length != 1) throw new Error("only single frame JPEGs supported");
				for (var i = 0; i < frames.length; i++) {
					var cp = frames[i].components;
					for (var j in cp) {
						cp[j].quantizationTable = quantizationTables[cp[j].quantizationIdx];
						delete cp[j].quantizationIdx;
					}
				}
				this.width = frame.samplesPerLine;
				this.height = frame.scanLines;
				this.jfif = jfif;
				this.adobe = adobe;
				this.components = [];
				for (var i = 0; i < frame.componentsOrder.length; i++) {
					var component = frame.components[frame.componentsOrder[i]];
					this.components.push({
						lines: buildComponentData(frame, component),
						scaleX: component.h / frame.maxH,
						scaleY: component.v / frame.maxV
					});
				}
			},
			getData: function getData(width, height) {
				var scaleX = this.width / width, scaleY = this.height / height;
				var component1, component2, component3, component4;
				var component1Line, component2Line, component3Line, component4Line;
				var x, y;
				var offset = 0;
				var Y, Cb, Cr, K, C, M, Ye, R, G, B;
				var colorTransform;
				var dataLength = width * height * this.components.length;
				requestMemoryAllocation(dataLength);
				var data = new Uint8Array(dataLength);
				switch (this.components.length) {
					case 1:
						component1 = this.components[0];
						for (y = 0; y < height; y++) {
							component1Line = component1.lines[0 | y * component1.scaleY * scaleY];
							for (x = 0; x < width; x++) {
								Y = component1Line[0 | x * component1.scaleX * scaleX];
								data[offset++] = Y;
							}
						}
						break;
					case 2:
						component1 = this.components[0];
						component2 = this.components[1];
						for (y = 0; y < height; y++) {
							component1Line = component1.lines[0 | y * component1.scaleY * scaleY];
							component2Line = component2.lines[0 | y * component2.scaleY * scaleY];
							for (x = 0; x < width; x++) {
								Y = component1Line[0 | x * component1.scaleX * scaleX];
								data[offset++] = Y;
								Y = component2Line[0 | x * component2.scaleX * scaleX];
								data[offset++] = Y;
							}
						}
						break;
					case 3:
						colorTransform = true;
						if (this.adobe && this.adobe.transformCode) colorTransform = true;
						else if (typeof this.opts.colorTransform !== "undefined") colorTransform = !!this.opts.colorTransform;
						component1 = this.components[0];
						component2 = this.components[1];
						component3 = this.components[2];
						for (y = 0; y < height; y++) {
							component1Line = component1.lines[0 | y * component1.scaleY * scaleY];
							component2Line = component2.lines[0 | y * component2.scaleY * scaleY];
							component3Line = component3.lines[0 | y * component3.scaleY * scaleY];
							for (x = 0; x < width; x++) {
								if (!colorTransform) {
									R = component1Line[0 | x * component1.scaleX * scaleX];
									G = component2Line[0 | x * component2.scaleX * scaleX];
									B = component3Line[0 | x * component3.scaleX * scaleX];
								} else {
									Y = component1Line[0 | x * component1.scaleX * scaleX];
									Cb = component2Line[0 | x * component2.scaleX * scaleX];
									Cr = component3Line[0 | x * component3.scaleX * scaleX];
									R = clampTo8bit(Y + 1.402 * (Cr - 128));
									G = clampTo8bit(Y - .3441363 * (Cb - 128) - .71413636 * (Cr - 128));
									B = clampTo8bit(Y + 1.772 * (Cb - 128));
								}
								data[offset++] = R;
								data[offset++] = G;
								data[offset++] = B;
							}
						}
						break;
					case 4:
						if (!this.adobe) throw new Error("Unsupported color mode (4 components)");
						colorTransform = false;
						if (this.adobe && this.adobe.transformCode) colorTransform = true;
						else if (typeof this.opts.colorTransform !== "undefined") colorTransform = !!this.opts.colorTransform;
						component1 = this.components[0];
						component2 = this.components[1];
						component3 = this.components[2];
						component4 = this.components[3];
						for (y = 0; y < height; y++) {
							component1Line = component1.lines[0 | y * component1.scaleY * scaleY];
							component2Line = component2.lines[0 | y * component2.scaleY * scaleY];
							component3Line = component3.lines[0 | y * component3.scaleY * scaleY];
							component4Line = component4.lines[0 | y * component4.scaleY * scaleY];
							for (x = 0; x < width; x++) {
								if (!colorTransform) {
									C = component1Line[0 | x * component1.scaleX * scaleX];
									M = component2Line[0 | x * component2.scaleX * scaleX];
									Ye = component3Line[0 | x * component3.scaleX * scaleX];
									K = component4Line[0 | x * component4.scaleX * scaleX];
								} else {
									Y = component1Line[0 | x * component1.scaleX * scaleX];
									Cb = component2Line[0 | x * component2.scaleX * scaleX];
									Cr = component3Line[0 | x * component3.scaleX * scaleX];
									K = component4Line[0 | x * component4.scaleX * scaleX];
									C = 255 - clampTo8bit(Y + 1.402 * (Cr - 128));
									M = 255 - clampTo8bit(Y - .3441363 * (Cb - 128) - .71413636 * (Cr - 128));
									Ye = 255 - clampTo8bit(Y + 1.772 * (Cb - 128));
								}
								data[offset++] = 255 - C;
								data[offset++] = 255 - M;
								data[offset++] = 255 - Ye;
								data[offset++] = 255 - K;
							}
						}
						break;
					default: throw new Error("Unsupported color mode");
				}
				return data;
			},
			copyToImageData: function copyToImageData(imageData, formatAsRGBA) {
				var width = imageData.width, height = imageData.height;
				var imageDataArray = imageData.data;
				var data = this.getData(width, height);
				var i = 0, j = 0, x, y;
				var Y, K, C, M, R, G, B;
				switch (this.components.length) {
					case 1:
						for (y = 0; y < height; y++) for (x = 0; x < width; x++) {
							Y = data[i++];
							imageDataArray[j++] = Y;
							imageDataArray[j++] = Y;
							imageDataArray[j++] = Y;
							if (formatAsRGBA) imageDataArray[j++] = 255;
						}
						break;
					case 3:
						for (y = 0; y < height; y++) for (x = 0; x < width; x++) {
							R = data[i++];
							G = data[i++];
							B = data[i++];
							imageDataArray[j++] = R;
							imageDataArray[j++] = G;
							imageDataArray[j++] = B;
							if (formatAsRGBA) imageDataArray[j++] = 255;
						}
						break;
					case 4:
						for (y = 0; y < height; y++) for (x = 0; x < width; x++) {
							C = data[i++];
							M = data[i++];
							Y = data[i++];
							K = data[i++];
							R = 255 - clampTo8bit(C * (1 - K / 255) + K);
							G = 255 - clampTo8bit(M * (1 - K / 255) + K);
							B = 255 - clampTo8bit(Y * (1 - K / 255) + K);
							imageDataArray[j++] = R;
							imageDataArray[j++] = G;
							imageDataArray[j++] = B;
							if (formatAsRGBA) imageDataArray[j++] = 255;
						}
						break;
					default: throw new Error("Unsupported color mode");
				}
			}
		};
		var totalBytesAllocated = 0;
		var maxMemoryUsageBytes = 0;
		function requestMemoryAllocation(increaseAmount = 0) {
			var totalMemoryImpactBytes = totalBytesAllocated + increaseAmount;
			if (totalMemoryImpactBytes > maxMemoryUsageBytes) {
				var exceededAmount = Math.ceil((totalMemoryImpactBytes - maxMemoryUsageBytes) / 1024 / 1024);
				throw new Error(`maxMemoryUsageInMB limit exceeded by at least ${exceededAmount}MB`);
			}
			totalBytesAllocated = totalMemoryImpactBytes;
		}
		constructor.resetMaxMemoryUsage = function(maxMemoryUsageBytes_) {
			totalBytesAllocated = 0;
			maxMemoryUsageBytes = maxMemoryUsageBytes_;
		};
		constructor.getBytesAllocated = function() {
			return totalBytesAllocated;
		};
		constructor.requestMemoryAllocation = requestMemoryAllocation;
		return constructor;
	})();
	if (typeof module !== "undefined") module.exports = decode;
	else if (typeof window !== "undefined") {
		window["jpeg-js"] = window["jpeg-js"] || {};
		window["jpeg-js"].decode = decode;
	}
	function decode(jpegData, userOpts = {}) {
		var opts = {
			colorTransform: void 0,
			useTArray: false,
			formatAsRGBA: true,
			tolerantDecoding: true,
			maxResolutionInMP: 100,
			maxMemoryUsageInMB: 512,
			...userOpts
		};
		var arr = new Uint8Array(jpegData);
		var decoder = new JpegImage();
		decoder.opts = opts;
		JpegImage.resetMaxMemoryUsage(opts.maxMemoryUsageInMB * 1024 * 1024);
		decoder.parse(arr);
		var channels = opts.formatAsRGBA ? 4 : 3;
		var bytesNeeded = decoder.width * decoder.height * channels;
		try {
			JpegImage.requestMemoryAllocation(bytesNeeded);
			var image = {
				width: decoder.width,
				height: decoder.height,
				exifBuffer: decoder.exifBuffer,
				data: opts.useTArray ? new Uint8Array(bytesNeeded) : Buffer.alloc(bytesNeeded)
			};
			if (decoder.comments.length > 0) image["comments"] = decoder.comments;
		} catch (err) {
			if (err instanceof RangeError) throw new Error("Could not allocate enough memory for the image. Required: " + bytesNeeded);
			if (err instanceof ReferenceError) {
				if (err.message === "Buffer is not defined") throw new Error("Buffer is not globally defined in this environment. Consider setting useTArray to true");
			}
			throw err;
		}
		decoder.copyToImageData(image, opts.formatAsRGBA);
		return image;
	}
}));
// ../../node_modules/jpeg-js/index.js
var require_jpeg_js = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	module.exports = {
		encode: require_encoder(),
		decode: require_decoder()
	};
}));
// ../../node_modules/pngjs/lib/chunkstream.js
var require_chunkstream = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var util = __require("util");
	var Stream = __require("stream");
	var ChunkStream = module.exports = function() {
		Stream.call(this);
		this._buffers = [];
		this._buffered = 0;
		this._reads = [];
		this._paused = false;
		this._encoding = "utf8";
		this.writable = true;
	};
	util.inherits(ChunkStream, Stream);
	ChunkStream.prototype.read = function(length, callback) {
		this._reads.push({
			length: Math.abs(length),
			allowLess: length < 0,
			func: callback
		});
		process.nextTick(function() {
			this._process();
			if (this._paused && this._reads && this._reads.length > 0) {
				this._paused = false;
				this.emit("drain");
			}
		}.bind(this));
	};
	ChunkStream.prototype.write = function(data, encoding) {
		if (!this.writable) {
			this.emit("error", /* @__PURE__ */ new Error("Stream not writable"));
			return false;
		}
		let dataBuffer;
		if (Buffer.isBuffer(data)) dataBuffer = data;
		else dataBuffer = Buffer.from(data, encoding || this._encoding);
		this._buffers.push(dataBuffer);
		this._buffered += dataBuffer.length;
		this._process();
		if (this._reads && this._reads.length === 0) this._paused = true;
		return this.writable && !this._paused;
	};
	ChunkStream.prototype.end = function(data, encoding) {
		if (data) this.write(data, encoding);
		this.writable = false;
		if (!this._buffers) return;
		if (this._buffers.length === 0) this._end();
		else {
			this._buffers.push(null);
			this._process();
		}
	};
	ChunkStream.prototype.destroySoon = ChunkStream.prototype.end;
	ChunkStream.prototype._end = function() {
		if (this._reads.length > 0) this.emit("error", /* @__PURE__ */ new Error("Unexpected end of input"));
		this.destroy();
	};
	ChunkStream.prototype.destroy = function() {
		if (!this._buffers) return;
		this.writable = false;
		this._reads = null;
		this._buffers = null;
		this.emit("close");
	};
	ChunkStream.prototype._processReadAllowingLess = function(read) {
		this._reads.shift();
		let smallerBuf = this._buffers[0];
		if (smallerBuf.length > read.length) {
			this._buffered -= read.length;
			this._buffers[0] = smallerBuf.slice(read.length);
			read.func.call(this, smallerBuf.slice(0, read.length));
		} else {
			this._buffered -= smallerBuf.length;
			this._buffers.shift();
			read.func.call(this, smallerBuf);
		}
	};
	ChunkStream.prototype._processRead = function(read) {
		this._reads.shift();
		let pos = 0;
		let count = 0;
		let data = Buffer.alloc(read.length);
		while (pos < read.length) {
			let buf = this._buffers[count++];
			let len = Math.min(buf.length, read.length - pos);
			buf.copy(data, pos, 0, len);
			pos += len;
			if (len !== buf.length) this._buffers[--count] = buf.slice(len);
		}
		if (count > 0) this._buffers.splice(0, count);
		this._buffered -= read.length;
		read.func.call(this, data);
	};
	ChunkStream.prototype._process = function() {
		try {
			while (this._buffered > 0 && this._reads && this._reads.length > 0) {
				let read = this._reads[0];
				if (read.allowLess) this._processReadAllowingLess(read);
				else if (this._buffered >= read.length) this._processRead(read);
				else break;
			}
			if (this._buffers && !this.writable) this._end();
		} catch (ex) {
			this.emit("error", ex);
		}
	};
}));
// ../../node_modules/pngjs/lib/interlace.js
var require_interlace = /* @__PURE__ */ __commonJSMin(((exports) => {
	var imagePasses = [
		{
			x: [0],
			y: [0]
		},
		{
			x: [4],
			y: [0]
		},
		{
			x: [0, 4],
			y: [4]
		},
		{
			x: [2, 6],
			y: [0, 4]
		},
		{
			x: [
				0,
				2,
				4,
				6
			],
			y: [2, 6]
		},
		{
			x: [
				1,
				3,
				5,
				7
			],
			y: [
				0,
				2,
				4,
				6
			]
		},
		{
			x: [
				0,
				1,
				2,
				3,
				4,
				5,
				6,
				7
			],
			y: [
				1,
				3,
				5,
				7
			]
		}
	];
	exports.getImagePasses = function(width, height) {
		let images = [];
		let xLeftOver = width % 8;
		let yLeftOver = height % 8;
		let xRepeats = (width - xLeftOver) / 8;
		let yRepeats = (height - yLeftOver) / 8;
		for (let i = 0; i < imagePasses.length; i++) {
			let pass = imagePasses[i];
			let passWidth = xRepeats * pass.x.length;
			let passHeight = yRepeats * pass.y.length;
			for (let j = 0; j < pass.x.length; j++) if (pass.x[j] < xLeftOver) passWidth++;
			else break;
			for (let j = 0; j < pass.y.length; j++) if (pass.y[j] < yLeftOver) passHeight++;
			else break;
			if (passWidth > 0 && passHeight > 0) images.push({
				width: passWidth,
				height: passHeight,
				index: i
			});
		}
		return images;
	};
	exports.getInterlaceIterator = function(width) {
		return function(x, y, pass) {
			let outerXLeftOver = x % imagePasses[pass].x.length;
			let outerX = (x - outerXLeftOver) / imagePasses[pass].x.length * 8 + imagePasses[pass].x[outerXLeftOver];
			let outerYLeftOver = y % imagePasses[pass].y.length;
			let outerY = (y - outerYLeftOver) / imagePasses[pass].y.length * 8 + imagePasses[pass].y[outerYLeftOver];
			return outerX * 4 + outerY * width * 4;
		};
	};
}));
// ../../node_modules/pngjs/lib/paeth-predictor.js
var require_paeth_predictor = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	module.exports = function paethPredictor(left, above, upLeft) {
		let paeth = left + above - upLeft;
		let pLeft = Math.abs(paeth - left);
		let pAbove = Math.abs(paeth - above);
		let pUpLeft = Math.abs(paeth - upLeft);
		if (pLeft <= pAbove && pLeft <= pUpLeft) return left;
		if (pAbove <= pUpLeft) return above;
		return upLeft;
	};
}));
// ../../node_modules/pngjs/lib/filter-parse.js
var require_filter_parse = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var interlaceUtils = require_interlace();
	var paethPredictor = require_paeth_predictor();
	function getByteWidth(width, bpp, depth) {
		let byteWidth = width * bpp;
		if (depth !== 8) byteWidth = Math.ceil(byteWidth / (8 / depth));
		return byteWidth;
	}
	var Filter = module.exports = function(bitmapInfo, dependencies) {
		let width = bitmapInfo.width;
		let height = bitmapInfo.height;
		let interlace = bitmapInfo.interlace;
		let bpp = bitmapInfo.bpp;
		let depth = bitmapInfo.depth;
		this.read = dependencies.read;
		this.write = dependencies.write;
		this.complete = dependencies.complete;
		this._imageIndex = 0;
		this._images = [];
		if (interlace) {
			let passes = interlaceUtils.getImagePasses(width, height);
			for (let i = 0; i < passes.length; i++) this._images.push({
				byteWidth: getByteWidth(passes[i].width, bpp, depth),
				height: passes[i].height,
				lineIndex: 0
			});
		} else this._images.push({
			byteWidth: getByteWidth(width, bpp, depth),
			height,
			lineIndex: 0
		});
		if (depth === 8) this._xComparison = bpp;
		else if (depth === 16) this._xComparison = bpp * 2;
		else this._xComparison = 1;
	};
	Filter.prototype.start = function() {
		this.read(this._images[this._imageIndex].byteWidth + 1, this._reverseFilterLine.bind(this));
	};
	Filter.prototype._unFilterType1 = function(rawData, unfilteredLine, byteWidth) {
		let xComparison = this._xComparison;
		let xBiggerThan = xComparison - 1;
		for (let x = 0; x < byteWidth; x++) {
			let rawByte = rawData[1 + x];
			let f1Left = x > xBiggerThan ? unfilteredLine[x - xComparison] : 0;
			unfilteredLine[x] = rawByte + f1Left;
		}
	};
	Filter.prototype._unFilterType2 = function(rawData, unfilteredLine, byteWidth) {
		let lastLine = this._lastLine;
		for (let x = 0; x < byteWidth; x++) {
			let rawByte = rawData[1 + x];
			let f2Up = lastLine ? lastLine[x] : 0;
			unfilteredLine[x] = rawByte + f2Up;
		}
	};
	Filter.prototype._unFilterType3 = function(rawData, unfilteredLine, byteWidth) {
		let xComparison = this._xComparison;
		let xBiggerThan = xComparison - 1;
		let lastLine = this._lastLine;
		for (let x = 0; x < byteWidth; x++) {
			let rawByte = rawData[1 + x];
			let f3Up = lastLine ? lastLine[x] : 0;
			let f3Left = x > xBiggerThan ? unfilteredLine[x - xComparison] : 0;
			let f3Add = Math.floor((f3Left + f3Up) / 2);
			unfilteredLine[x] = rawByte + f3Add;
		}
	};
	Filter.prototype._unFilterType4 = function(rawData, unfilteredLine, byteWidth) {
		let xComparison = this._xComparison;
		let xBiggerThan = xComparison - 1;
		let lastLine = this._lastLine;
		for (let x = 0; x < byteWidth; x++) {
			let rawByte = rawData[1 + x];
			let f4Up = lastLine ? lastLine[x] : 0;
			let f4Add = paethPredictor(x > xBiggerThan ? unfilteredLine[x - xComparison] : 0, f4Up, x > xBiggerThan && lastLine ? lastLine[x - xComparison] : 0);
			unfilteredLine[x] = rawByte + f4Add;
		}
	};
	Filter.prototype._reverseFilterLine = function(rawData) {
		let filter = rawData[0];
		let unfilteredLine;
		let currentImage = this._images[this._imageIndex];
		let byteWidth = currentImage.byteWidth;
		if (filter === 0) unfilteredLine = rawData.slice(1, byteWidth + 1);
		else {
			unfilteredLine = Buffer.alloc(byteWidth);
			switch (filter) {
				case 1:
					this._unFilterType1(rawData, unfilteredLine, byteWidth);
					break;
				case 2:
					this._unFilterType2(rawData, unfilteredLine, byteWidth);
					break;
				case 3:
					this._unFilterType3(rawData, unfilteredLine, byteWidth);
					break;
				case 4:
					this._unFilterType4(rawData, unfilteredLine, byteWidth);
					break;
				default: throw new Error("Unrecognised filter type - " + filter);
			}
		}
		this.write(unfilteredLine);
		currentImage.lineIndex++;
		if (currentImage.lineIndex >= currentImage.height) {
			this._lastLine = null;
			this._imageIndex++;
			currentImage = this._images[this._imageIndex];
		} else this._lastLine = unfilteredLine;
		if (currentImage) this.read(currentImage.byteWidth + 1, this._reverseFilterLine.bind(this));
		else {
			this._lastLine = null;
			this.complete();
		}
	};
}));
// ../../node_modules/pngjs/lib/filter-parse-async.js
var require_filter_parse_async = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var util = __require("util");
	var ChunkStream = require_chunkstream();
	var Filter = require_filter_parse();
	var FilterAsync = module.exports = function(bitmapInfo) {
		ChunkStream.call(this);
		let buffers = [];
		let that = this;
		this._filter = new Filter(bitmapInfo, {
			read: this.read.bind(this),
			write: function(buffer) {
				buffers.push(buffer);
			},
			complete: function() {
				that.emit("complete", Buffer.concat(buffers));
			}
		});
		this._filter.start();
	};
	util.inherits(FilterAsync, ChunkStream);
}));
// ../../node_modules/pngjs/lib/constants.js
var require_constants = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	module.exports = {
		PNG_SIGNATURE: [
			137,
			80,
			78,
			71,
			13,
			10,
			26,
			10
		],
		TYPE_IHDR: 0x49484452,
		TYPE_IEND: 0x49454e44,
		TYPE_IDAT: 0x49444154,
		TYPE_PLTE: 0x504c5445,
		TYPE_tRNS: 0x74524e53,
		TYPE_gAMA: 0x67414d41,
		COLORTYPE_GRAYSCALE: 0,
		COLORTYPE_PALETTE: 1,
		COLORTYPE_COLOR: 2,
		COLORTYPE_ALPHA: 4,
		COLORTYPE_PALETTE_COLOR: 3,
		COLORTYPE_COLOR_ALPHA: 6,
		COLORTYPE_TO_BPP_MAP: {
			0: 1,
			2: 3,
			3: 1,
			4: 2,
			6: 4
		},
		GAMMA_DIVISION: 1e5
	};
}));
// ../../node_modules/pngjs/lib/crc.js
var require_crc = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var crcTable = [];
	(function() {
		for (let i = 0; i < 256; i++) {
			let currentCrc = i;
			for (let j = 0; j < 8; j++) if (currentCrc & 1) currentCrc = 0xedb88320 ^ currentCrc >>> 1;
			else currentCrc = currentCrc >>> 1;
			crcTable[i] = currentCrc;
		}
	})();
	var CrcCalculator = module.exports = function() {
		this._crc = -1;
	};
	CrcCalculator.prototype.write = function(data) {
		for (let i = 0; i < data.length; i++) this._crc = crcTable[(this._crc ^ data[i]) & 255] ^ this._crc >>> 8;
		return true;
	};
	CrcCalculator.prototype.crc32 = function() {
		return this._crc ^ -1;
	};
	CrcCalculator.crc32 = function(buf) {
		let crc = -1;
		for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 255] ^ crc >>> 8;
		return crc ^ -1;
	};
}));
// ../../node_modules/pngjs/lib/parser.js
var require_parser = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var constants = require_constants();
	var CrcCalculator = require_crc();
	var Parser = module.exports = function(options, dependencies) {
		this._options = options;
		options.checkCRC = options.checkCRC !== false;
		this._hasIHDR = false;
		this._hasIEND = false;
		this._emittedHeadersFinished = false;
		this._palette = [];
		this._colorType = 0;
		this._chunks = {};
		this._chunks[constants.TYPE_IHDR] = this._handleIHDR.bind(this);
		this._chunks[constants.TYPE_IEND] = this._handleIEND.bind(this);
		this._chunks[constants.TYPE_IDAT] = this._handleIDAT.bind(this);
		this._chunks[constants.TYPE_PLTE] = this._handlePLTE.bind(this);
		this._chunks[constants.TYPE_tRNS] = this._handleTRNS.bind(this);
		this._chunks[constants.TYPE_gAMA] = this._handleGAMA.bind(this);
		this.read = dependencies.read;
		this.error = dependencies.error;
		this.metadata = dependencies.metadata;
		this.gamma = dependencies.gamma;
		this.transColor = dependencies.transColor;
		this.palette = dependencies.palette;
		this.parsed = dependencies.parsed;
		this.inflateData = dependencies.inflateData;
		this.finished = dependencies.finished;
		this.simpleTransparency = dependencies.simpleTransparency;
		this.headersFinished = dependencies.headersFinished || function() {};
	};
	Parser.prototype.start = function() {
		this.read(constants.PNG_SIGNATURE.length, this._parseSignature.bind(this));
	};
	Parser.prototype._parseSignature = function(data) {
		let signature = constants.PNG_SIGNATURE;
		for (let i = 0; i < signature.length; i++) if (data[i] !== signature[i]) {
			this.error(/* @__PURE__ */ new Error("Invalid file signature"));
			return;
		}
		this.read(8, this._parseChunkBegin.bind(this));
	};
	Parser.prototype._parseChunkBegin = function(data) {
		let length = data.readUInt32BE(0);
		let type = data.readUInt32BE(4);
		let name = "";
		for (let i = 4; i < 8; i++) name += String.fromCharCode(data[i]);
		let ancillary = Boolean(data[4] & 32);
		if (!this._hasIHDR && type !== constants.TYPE_IHDR) {
			this.error(/* @__PURE__ */ new Error("Expected IHDR on beggining"));
			return;
		}
		this._crc = new CrcCalculator();
		this._crc.write(Buffer.from(name));
		if (this._chunks[type]) return this._chunks[type](length);
		if (!ancillary) {
			this.error(/* @__PURE__ */ new Error("Unsupported critical chunk type " + name));
			return;
		}
		this.read(length + 4, this._skipChunk.bind(this));
	};
	Parser.prototype._skipChunk = function() {
		this.read(8, this._parseChunkBegin.bind(this));
	};
	Parser.prototype._handleChunkEnd = function() {
		this.read(4, this._parseChunkEnd.bind(this));
	};
	Parser.prototype._parseChunkEnd = function(data) {
		let fileCrc = data.readInt32BE(0);
		let calcCrc = this._crc.crc32();
		if (this._options.checkCRC && calcCrc !== fileCrc) {
			this.error(/* @__PURE__ */ new Error("Crc error - " + fileCrc + " - " + calcCrc));
			return;
		}
		if (!this._hasIEND) this.read(8, this._parseChunkBegin.bind(this));
	};
	Parser.prototype._handleIHDR = function(length) {
		this.read(length, this._parseIHDR.bind(this));
	};
	Parser.prototype._parseIHDR = function(data) {
		this._crc.write(data);
		let width = data.readUInt32BE(0);
		let height = data.readUInt32BE(4);
		let depth = data[8];
		let colorType = data[9];
		let compr = data[10];
		let filter = data[11];
		let interlace = data[12];
		if (depth !== 8 && depth !== 4 && depth !== 2 && depth !== 1 && depth !== 16) {
			this.error(/* @__PURE__ */ new Error("Unsupported bit depth " + depth));
			return;
		}
		if (!(colorType in constants.COLORTYPE_TO_BPP_MAP)) {
			this.error(/* @__PURE__ */ new Error("Unsupported color type"));
			return;
		}
		if (compr !== 0) {
			this.error(/* @__PURE__ */ new Error("Unsupported compression method"));
			return;
		}
		if (filter !== 0) {
			this.error(/* @__PURE__ */ new Error("Unsupported filter method"));
			return;
		}
		if (interlace !== 0 && interlace !== 1) {
			this.error(/* @__PURE__ */ new Error("Unsupported interlace method"));
			return;
		}
		this._colorType = colorType;
		let bpp = constants.COLORTYPE_TO_BPP_MAP[this._colorType];
		this._hasIHDR = true;
		this.metadata({
			width,
			height,
			depth,
			interlace: Boolean(interlace),
			palette: Boolean(colorType & constants.COLORTYPE_PALETTE),
			color: Boolean(colorType & constants.COLORTYPE_COLOR),
			alpha: Boolean(colorType & constants.COLORTYPE_ALPHA),
			bpp,
			colorType
		});
		this._handleChunkEnd();
	};
	Parser.prototype._handlePLTE = function(length) {
		this.read(length, this._parsePLTE.bind(this));
	};
	Parser.prototype._parsePLTE = function(data) {
		this._crc.write(data);
		let entries = Math.floor(data.length / 3);
		for (let i = 0; i < entries; i++) this._palette.push([
			data[i * 3],
			data[i * 3 + 1],
			data[i * 3 + 2],
			255
		]);
		this.palette(this._palette);
		this._handleChunkEnd();
	};
	Parser.prototype._handleTRNS = function(length) {
		this.simpleTransparency();
		this.read(length, this._parseTRNS.bind(this));
	};
	Parser.prototype._parseTRNS = function(data) {
		this._crc.write(data);
		if (this._colorType === constants.COLORTYPE_PALETTE_COLOR) {
			if (this._palette.length === 0) {
				this.error(/* @__PURE__ */ new Error("Transparency chunk must be after palette"));
				return;
			}
			if (data.length > this._palette.length) {
				this.error(/* @__PURE__ */ new Error("More transparent colors than palette size"));
				return;
			}
			for (let i = 0; i < data.length; i++) this._palette[i][3] = data[i];
			this.palette(this._palette);
		}
		if (this._colorType === constants.COLORTYPE_GRAYSCALE) this.transColor([data.readUInt16BE(0)]);
		if (this._colorType === constants.COLORTYPE_COLOR) this.transColor([
			data.readUInt16BE(0),
			data.readUInt16BE(2),
			data.readUInt16BE(4)
		]);
		this._handleChunkEnd();
	};
	Parser.prototype._handleGAMA = function(length) {
		this.read(length, this._parseGAMA.bind(this));
	};
	Parser.prototype._parseGAMA = function(data) {
		this._crc.write(data);
		this.gamma(data.readUInt32BE(0) / constants.GAMMA_DIVISION);
		this._handleChunkEnd();
	};
	Parser.prototype._handleIDAT = function(length) {
		if (!this._emittedHeadersFinished) {
			this._emittedHeadersFinished = true;
			this.headersFinished();
		}
		this.read(-length, this._parseIDAT.bind(this, length));
	};
	Parser.prototype._parseIDAT = function(length, data) {
		this._crc.write(data);
		if (this._colorType === constants.COLORTYPE_PALETTE_COLOR && this._palette.length === 0) throw new Error("Expected palette not found");
		this.inflateData(data);
		let leftOverLength = length - data.length;
		if (leftOverLength > 0) this._handleIDAT(leftOverLength);
		else this._handleChunkEnd();
	};
	Parser.prototype._handleIEND = function(length) {
		this.read(length, this._parseIEND.bind(this));
	};
	Parser.prototype._parseIEND = function(data) {
		this._crc.write(data);
		this._hasIEND = true;
		this._handleChunkEnd();
		if (this.finished) this.finished();
	};
}));
// ../../node_modules/pngjs/lib/bitmapper.js
var require_bitmapper = /* @__PURE__ */ __commonJSMin(((exports) => {
	var interlaceUtils = require_interlace();
	var pixelBppMapper = [
		function() {},
		function(pxData, data, pxPos, rawPos) {
			if (rawPos === data.length) throw new Error("Ran out of data");
			let pixel = data[rawPos];
			pxData[pxPos] = pixel;
			pxData[pxPos + 1] = pixel;
			pxData[pxPos + 2] = pixel;
			pxData[pxPos + 3] = 255;
		},
		function(pxData, data, pxPos, rawPos) {
			if (rawPos + 1 >= data.length) throw new Error("Ran out of data");
			let pixel = data[rawPos];
			pxData[pxPos] = pixel;
			pxData[pxPos + 1] = pixel;
			pxData[pxPos + 2] = pixel;
			pxData[pxPos + 3] = data[rawPos + 1];
		},
		function(pxData, data, pxPos, rawPos) {
			if (rawPos + 2 >= data.length) throw new Error("Ran out of data");
			pxData[pxPos] = data[rawPos];
			pxData[pxPos + 1] = data[rawPos + 1];
			pxData[pxPos + 2] = data[rawPos + 2];
			pxData[pxPos + 3] = 255;
		},
		function(pxData, data, pxPos, rawPos) {
			if (rawPos + 3 >= data.length) throw new Error("Ran out of data");
			pxData[pxPos] = data[rawPos];
			pxData[pxPos + 1] = data[rawPos + 1];
			pxData[pxPos + 2] = data[rawPos + 2];
			pxData[pxPos + 3] = data[rawPos + 3];
		}
	];
	var pixelBppCustomMapper = [
		function() {},
		function(pxData, pixelData, pxPos, maxBit) {
			let pixel = pixelData[0];
			pxData[pxPos] = pixel;
			pxData[pxPos + 1] = pixel;
			pxData[pxPos + 2] = pixel;
			pxData[pxPos + 3] = maxBit;
		},
		function(pxData, pixelData, pxPos) {
			let pixel = pixelData[0];
			pxData[pxPos] = pixel;
			pxData[pxPos + 1] = pixel;
			pxData[pxPos + 2] = pixel;
			pxData[pxPos + 3] = pixelData[1];
		},
		function(pxData, pixelData, pxPos, maxBit) {
			pxData[pxPos] = pixelData[0];
			pxData[pxPos + 1] = pixelData[1];
			pxData[pxPos + 2] = pixelData[2];
			pxData[pxPos + 3] = maxBit;
		},
		function(pxData, pixelData, pxPos) {
			pxData[pxPos] = pixelData[0];
			pxData[pxPos + 1] = pixelData[1];
			pxData[pxPos + 2] = pixelData[2];
			pxData[pxPos + 3] = pixelData[3];
		}
	];
	function bitRetriever(data, depth) {
		let leftOver = [];
		let i = 0;
		function split() {
			if (i === data.length) throw new Error("Ran out of data");
			let byte = data[i];
			i++;
			let byte8, byte7, byte6, byte5, byte4, byte3, byte2, byte1;
			switch (depth) {
				default: throw new Error("unrecognised depth");
				case 16:
					byte2 = data[i];
					i++;
					leftOver.push((byte << 8) + byte2);
					break;
				case 4:
					byte2 = byte & 15;
					byte1 = byte >> 4;
					leftOver.push(byte1, byte2);
					break;
				case 2:
					byte4 = byte & 3;
					byte3 = byte >> 2 & 3;
					byte2 = byte >> 4 & 3;
					byte1 = byte >> 6 & 3;
					leftOver.push(byte1, byte2, byte3, byte4);
					break;
				case 1:
					byte8 = byte & 1;
					byte7 = byte >> 1 & 1;
					byte6 = byte >> 2 & 1;
					byte5 = byte >> 3 & 1;
					byte4 = byte >> 4 & 1;
					byte3 = byte >> 5 & 1;
					byte2 = byte >> 6 & 1;
					byte1 = byte >> 7 & 1;
					leftOver.push(byte1, byte2, byte3, byte4, byte5, byte6, byte7, byte8);
			}
		}
		return {
			get: function(count) {
				while (leftOver.length < count) split();
				let returner = leftOver.slice(0, count);
				leftOver = leftOver.slice(count);
				return returner;
			},
			resetAfterLine: function() {
				leftOver.length = 0;
			},
			end: function() {
				if (i !== data.length) throw new Error("extra data found");
			}
		};
	}
	function mapImage8Bit(image, pxData, getPxPos, bpp, data, rawPos) {
		let imageWidth = image.width;
		let imageHeight = image.height;
		let imagePass = image.index;
		for (let y = 0; y < imageHeight; y++) for (let x = 0; x < imageWidth; x++) {
			let pxPos = getPxPos(x, y, imagePass);
			pixelBppMapper[bpp](pxData, data, pxPos, rawPos);
			rawPos += bpp;
		}
		return rawPos;
	}
	function mapImageCustomBit(image, pxData, getPxPos, bpp, bits, maxBit) {
		let imageWidth = image.width;
		let imageHeight = image.height;
		let imagePass = image.index;
		for (let y = 0; y < imageHeight; y++) {
			for (let x = 0; x < imageWidth; x++) {
				let pixelData = bits.get(bpp);
				let pxPos = getPxPos(x, y, imagePass);
				pixelBppCustomMapper[bpp](pxData, pixelData, pxPos, maxBit);
			}
			bits.resetAfterLine();
		}
	}
	exports.dataToBitMap = function(data, bitmapInfo) {
		let width = bitmapInfo.width;
		let height = bitmapInfo.height;
		let depth = bitmapInfo.depth;
		let bpp = bitmapInfo.bpp;
		let interlace = bitmapInfo.interlace;
		let bits;
		if (depth !== 8) bits = bitRetriever(data, depth);
		let pxData;
		if (depth <= 8) pxData = Buffer.alloc(width * height * 4);
		else pxData = new Uint16Array(width * height * 4);
		let maxBit = Math.pow(2, depth) - 1;
		let rawPos = 0;
		let images;
		let getPxPos;
		if (interlace) {
			images = interlaceUtils.getImagePasses(width, height);
			getPxPos = interlaceUtils.getInterlaceIterator(width, height);
		} else {
			let nonInterlacedPxPos = 0;
			getPxPos = function() {
				let returner = nonInterlacedPxPos;
				nonInterlacedPxPos += 4;
				return returner;
			};
			images = [{
				width,
				height
			}];
		}
		for (let imageIndex = 0; imageIndex < images.length; imageIndex++) if (depth === 8) rawPos = mapImage8Bit(images[imageIndex], pxData, getPxPos, bpp, data, rawPos);
		else mapImageCustomBit(images[imageIndex], pxData, getPxPos, bpp, bits, maxBit);
		if (depth === 8) {
			if (rawPos !== data.length) throw new Error("extra data found");
		} else bits.end();
		return pxData;
	};
}));
// ../../node_modules/pngjs/lib/format-normaliser.js
var require_format_normaliser = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	function dePalette(indata, outdata, width, height, palette) {
		let pxPos = 0;
		for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
			let color = palette[indata[pxPos]];
			if (!color) throw new Error("index " + indata[pxPos] + " not in palette");
			for (let i = 0; i < 4; i++) outdata[pxPos + i] = color[i];
			pxPos += 4;
		}
	}
	function replaceTransparentColor(indata, outdata, width, height, transColor) {
		let pxPos = 0;
		for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
			let makeTrans = false;
			if (transColor.length === 1) {
				if (transColor[0] === indata[pxPos]) makeTrans = true;
			} else if (transColor[0] === indata[pxPos] && transColor[1] === indata[pxPos + 1] && transColor[2] === indata[pxPos + 2]) makeTrans = true;
			if (makeTrans) for (let i = 0; i < 4; i++) outdata[pxPos + i] = 0;
			pxPos += 4;
		}
	}
	function scaleDepth(indata, outdata, width, height, depth) {
		let maxOutSample = 255;
		let maxInSample = Math.pow(2, depth) - 1;
		let pxPos = 0;
		for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
			for (let i = 0; i < 4; i++) outdata[pxPos + i] = Math.floor(indata[pxPos + i] * maxOutSample / maxInSample + .5);
			pxPos += 4;
		}
	}
	module.exports = function(indata, imageData, skipRescale = false) {
		let depth = imageData.depth;
		let width = imageData.width;
		let height = imageData.height;
		let colorType = imageData.colorType;
		let transColor = imageData.transColor;
		let palette = imageData.palette;
		let outdata = indata;
		if (colorType === 3) dePalette(indata, outdata, width, height, palette);
		else {
			if (transColor) replaceTransparentColor(indata, outdata, width, height, transColor);
			if (depth !== 8 && !skipRescale) {
				if (depth === 16) outdata = Buffer.alloc(width * height * 4);
				scaleDepth(indata, outdata, width, height, depth);
			}
		}
		return outdata;
	};
}));
// ../../node_modules/pngjs/lib/parser-async.js
var require_parser_async = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var util = __require("util");
	var zlib = __require("zlib");
	var ChunkStream = require_chunkstream();
	var FilterAsync = require_filter_parse_async();
	var Parser = require_parser();
	var bitmapper = require_bitmapper();
	var formatNormaliser = require_format_normaliser();
	var ParserAsync = module.exports = function(options) {
		ChunkStream.call(this);
		this._parser = new Parser(options, {
			read: this.read.bind(this),
			error: this._handleError.bind(this),
			metadata: this._handleMetaData.bind(this),
			gamma: this.emit.bind(this, "gamma"),
			palette: this._handlePalette.bind(this),
			transColor: this._handleTransColor.bind(this),
			finished: this._finished.bind(this),
			inflateData: this._inflateData.bind(this),
			simpleTransparency: this._simpleTransparency.bind(this),
			headersFinished: this._headersFinished.bind(this)
		});
		this._options = options;
		this.writable = true;
		this._parser.start();
	};
	util.inherits(ParserAsync, ChunkStream);
	ParserAsync.prototype._handleError = function(err) {
		this.emit("error", err);
		this.writable = false;
		this.destroy();
		if (this._inflate && this._inflate.destroy) this._inflate.destroy();
		if (this._filter) {
			this._filter.destroy();
			this._filter.on("error", function() {});
		}
		this.errord = true;
	};
	ParserAsync.prototype._inflateData = function(data) {
		if (!this._inflate) {
			if (this._bitmapInfo.interlace) {
				this._inflate = zlib.createInflate();
				this._inflate.on("error", this.emit.bind(this, "error"));
				this._filter.on("complete", this._complete.bind(this));
				this._inflate.pipe(this._filter);
			} else {
				let imageSize = ((this._bitmapInfo.width * this._bitmapInfo.bpp * this._bitmapInfo.depth + 7 >> 3) + 1) * this._bitmapInfo.height;
				let chunkSize = Math.max(imageSize, zlib.Z_MIN_CHUNK);
				this._inflate = zlib.createInflate({ chunkSize });
				let leftToInflate = imageSize;
				let emitError = this.emit.bind(this, "error");
				this._inflate.on("error", function(err) {
					if (!leftToInflate) return;
					emitError(err);
				});
				this._filter.on("complete", this._complete.bind(this));
				let filterWrite = this._filter.write.bind(this._filter);
				this._inflate.on("data", function(chunk) {
					if (!leftToInflate) return;
					if (chunk.length > leftToInflate) chunk = chunk.slice(0, leftToInflate);
					leftToInflate -= chunk.length;
					filterWrite(chunk);
				});
				this._inflate.on("end", this._filter.end.bind(this._filter));
			}
		}
		this._inflate.write(data);
	};
	ParserAsync.prototype._handleMetaData = function(metaData) {
		this._metaData = metaData;
		this._bitmapInfo = Object.create(metaData);
		this._filter = new FilterAsync(this._bitmapInfo);
	};
	ParserAsync.prototype._handleTransColor = function(transColor) {
		this._bitmapInfo.transColor = transColor;
	};
	ParserAsync.prototype._handlePalette = function(palette) {
		this._bitmapInfo.palette = palette;
	};
	ParserAsync.prototype._simpleTransparency = function() {
		this._metaData.alpha = true;
	};
	ParserAsync.prototype._headersFinished = function() {
		this.emit("metadata", this._metaData);
	};
	ParserAsync.prototype._finished = function() {
		if (this.errord) return;
		if (!this._inflate) this.emit("error", "No Inflate block");
		else this._inflate.end();
	};
	ParserAsync.prototype._complete = function(filteredData) {
		if (this.errord) return;
		let normalisedBitmapData;
		try {
			let bitmapData = bitmapper.dataToBitMap(filteredData, this._bitmapInfo);
			normalisedBitmapData = formatNormaliser(bitmapData, this._bitmapInfo, this._options.skipRescale);
			bitmapData = null;
		} catch (ex) {
			this._handleError(ex);
			return;
		}
		this.emit("parsed", normalisedBitmapData);
	};
}));
// ../../node_modules/pngjs/lib/bitpacker.js
var require_bitpacker = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var constants = require_constants();
	module.exports = function(dataIn, width, height, options) {
		let outHasAlpha = [constants.COLORTYPE_COLOR_ALPHA, constants.COLORTYPE_ALPHA].indexOf(options.colorType) !== -1;
		if (options.colorType === options.inputColorType) {
			let bigEndian = (function() {
				let buffer = /* @__PURE__ */ new ArrayBuffer(2);
				new DataView(buffer).setInt16(0, 256, true);
				return new Int16Array(buffer)[0] !== 256;
			})();
			if (options.bitDepth === 8 || options.bitDepth === 16 && bigEndian) return dataIn;
		}
		let data = options.bitDepth !== 16 ? dataIn : new Uint16Array(dataIn.buffer);
		let maxValue = 255;
		let inBpp = constants.COLORTYPE_TO_BPP_MAP[options.inputColorType];
		if (inBpp === 4 && !options.inputHasAlpha) inBpp = 3;
		let outBpp = constants.COLORTYPE_TO_BPP_MAP[options.colorType];
		if (options.bitDepth === 16) {
			maxValue = 65535;
			outBpp *= 2;
		}
		let outData = Buffer.alloc(width * height * outBpp);
		let inIndex = 0;
		let outIndex = 0;
		let bgColor = options.bgColor || {};
		if (bgColor.red === void 0) bgColor.red = maxValue;
		if (bgColor.green === void 0) bgColor.green = maxValue;
		if (bgColor.blue === void 0) bgColor.blue = maxValue;
		function getRGBA() {
			let red;
			let green;
			let blue;
			let alpha = maxValue;
			switch (options.inputColorType) {
				case constants.COLORTYPE_COLOR_ALPHA:
					alpha = data[inIndex + 3];
					red = data[inIndex];
					green = data[inIndex + 1];
					blue = data[inIndex + 2];
					break;
				case constants.COLORTYPE_COLOR:
					red = data[inIndex];
					green = data[inIndex + 1];
					blue = data[inIndex + 2];
					break;
				case constants.COLORTYPE_ALPHA:
					alpha = data[inIndex + 1];
					red = data[inIndex];
					green = red;
					blue = red;
					break;
				case constants.COLORTYPE_GRAYSCALE:
					red = data[inIndex];
					green = red;
					blue = red;
					break;
				default: throw new Error("input color type:" + options.inputColorType + " is not supported at present");
			}
			if (options.inputHasAlpha) {
				if (!outHasAlpha) {
					alpha /= maxValue;
					red = Math.min(Math.max(Math.round((1 - alpha) * bgColor.red + alpha * red), 0), maxValue);
					green = Math.min(Math.max(Math.round((1 - alpha) * bgColor.green + alpha * green), 0), maxValue);
					blue = Math.min(Math.max(Math.round((1 - alpha) * bgColor.blue + alpha * blue), 0), maxValue);
				}
			}
			return {
				red,
				green,
				blue,
				alpha
			};
		}
		for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
			let rgba = getRGBA(data, inIndex);
			switch (options.colorType) {
				case constants.COLORTYPE_COLOR_ALPHA:
				case constants.COLORTYPE_COLOR:
					if (options.bitDepth === 8) {
						outData[outIndex] = rgba.red;
						outData[outIndex + 1] = rgba.green;
						outData[outIndex + 2] = rgba.blue;
						if (outHasAlpha) outData[outIndex + 3] = rgba.alpha;
					} else {
						outData.writeUInt16BE(rgba.red, outIndex);
						outData.writeUInt16BE(rgba.green, outIndex + 2);
						outData.writeUInt16BE(rgba.blue, outIndex + 4);
						if (outHasAlpha) outData.writeUInt16BE(rgba.alpha, outIndex + 6);
					}
					break;
				case constants.COLORTYPE_ALPHA:
				case constants.COLORTYPE_GRAYSCALE: {
					let grayscale = (rgba.red + rgba.green + rgba.blue) / 3;
					if (options.bitDepth === 8) {
						outData[outIndex] = grayscale;
						if (outHasAlpha) outData[outIndex + 1] = rgba.alpha;
					} else {
						outData.writeUInt16BE(grayscale, outIndex);
						if (outHasAlpha) outData.writeUInt16BE(rgba.alpha, outIndex + 2);
					}
					break;
				}
				default: throw new Error("unrecognised color Type " + options.colorType);
			}
			inIndex += inBpp;
			outIndex += outBpp;
		}
		return outData;
	};
}));
// ../../node_modules/pngjs/lib/filter-pack.js
var require_filter_pack = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var paethPredictor = require_paeth_predictor();
	function filterNone(pxData, pxPos, byteWidth, rawData, rawPos) {
		for (let x = 0; x < byteWidth; x++) rawData[rawPos + x] = pxData[pxPos + x];
	}
	function filterSumNone(pxData, pxPos, byteWidth) {
		let sum = 0;
		let length = pxPos + byteWidth;
		for (let i = pxPos; i < length; i++) sum += Math.abs(pxData[i]);
		return sum;
	}
	function filterSub(pxData, pxPos, byteWidth, rawData, rawPos, bpp) {
		for (let x = 0; x < byteWidth; x++) {
			let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
			let val = pxData[pxPos + x] - left;
			rawData[rawPos + x] = val;
		}
	}
	function filterSumSub(pxData, pxPos, byteWidth, bpp) {
		let sum = 0;
		for (let x = 0; x < byteWidth; x++) {
			let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
			let val = pxData[pxPos + x] - left;
			sum += Math.abs(val);
		}
		return sum;
	}
	function filterUp(pxData, pxPos, byteWidth, rawData, rawPos) {
		for (let x = 0; x < byteWidth; x++) {
			let up = pxPos > 0 ? pxData[pxPos + x - byteWidth] : 0;
			let val = pxData[pxPos + x] - up;
			rawData[rawPos + x] = val;
		}
	}
	function filterSumUp(pxData, pxPos, byteWidth) {
		let sum = 0;
		let length = pxPos + byteWidth;
		for (let x = pxPos; x < length; x++) {
			let up = pxPos > 0 ? pxData[x - byteWidth] : 0;
			let val = pxData[x] - up;
			sum += Math.abs(val);
		}
		return sum;
	}
	function filterAvg(pxData, pxPos, byteWidth, rawData, rawPos, bpp) {
		for (let x = 0; x < byteWidth; x++) {
			let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
			let up = pxPos > 0 ? pxData[pxPos + x - byteWidth] : 0;
			let val = pxData[pxPos + x] - (left + up >> 1);
			rawData[rawPos + x] = val;
		}
	}
	function filterSumAvg(pxData, pxPos, byteWidth, bpp) {
		let sum = 0;
		for (let x = 0; x < byteWidth; x++) {
			let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
			let up = pxPos > 0 ? pxData[pxPos + x - byteWidth] : 0;
			let val = pxData[pxPos + x] - (left + up >> 1);
			sum += Math.abs(val);
		}
		return sum;
	}
	function filterPaeth(pxData, pxPos, byteWidth, rawData, rawPos, bpp) {
		for (let x = 0; x < byteWidth; x++) {
			let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
			let up = pxPos > 0 ? pxData[pxPos + x - byteWidth] : 0;
			let upleft = pxPos > 0 && x >= bpp ? pxData[pxPos + x - (byteWidth + bpp)] : 0;
			let val = pxData[pxPos + x] - paethPredictor(left, up, upleft);
			rawData[rawPos + x] = val;
		}
	}
	function filterSumPaeth(pxData, pxPos, byteWidth, bpp) {
		let sum = 0;
		for (let x = 0; x < byteWidth; x++) {
			let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
			let up = pxPos > 0 ? pxData[pxPos + x - byteWidth] : 0;
			let upleft = pxPos > 0 && x >= bpp ? pxData[pxPos + x - (byteWidth + bpp)] : 0;
			let val = pxData[pxPos + x] - paethPredictor(left, up, upleft);
			sum += Math.abs(val);
		}
		return sum;
	}
	var filters = {
		0: filterNone,
		1: filterSub,
		2: filterUp,
		3: filterAvg,
		4: filterPaeth
	};
	var filterSums = {
		0: filterSumNone,
		1: filterSumSub,
		2: filterSumUp,
		3: filterSumAvg,
		4: filterSumPaeth
	};
	module.exports = function(pxData, width, height, options, bpp) {
		let filterTypes;
		if (!("filterType" in options) || options.filterType === -1) filterTypes = [
			0,
			1,
			2,
			3,
			4
		];
		else if (typeof options.filterType === "number") filterTypes = [options.filterType];
		else throw new Error("unrecognised filter types");
		if (options.bitDepth === 16) bpp *= 2;
		let byteWidth = width * bpp;
		let rawPos = 0;
		let pxPos = 0;
		let rawData = Buffer.alloc((byteWidth + 1) * height);
		let sel = filterTypes[0];
		for (let y = 0; y < height; y++) {
			if (filterTypes.length > 1) {
				let min = 1e400;
				for (let i = 0; i < filterTypes.length; i++) {
					let sum = filterSums[filterTypes[i]](pxData, pxPos, byteWidth, bpp);
					if (sum < min) {
						sel = filterTypes[i];
						min = sum;
					}
				}
			}
			rawData[rawPos] = sel;
			rawPos++;
			filters[sel](pxData, pxPos, byteWidth, rawData, rawPos, bpp);
			rawPos += byteWidth;
			pxPos += byteWidth;
		}
		return rawData;
	};
}));
// ../../node_modules/pngjs/lib/packer.js
var require_packer = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var constants = require_constants();
	var CrcStream = require_crc();
	var bitPacker = require_bitpacker();
	var filter = require_filter_pack();
	var zlib = __require("zlib");
	var Packer = module.exports = function(options) {
		this._options = options;
		options.deflateChunkSize = options.deflateChunkSize || 32768;
		options.deflateLevel = options.deflateLevel != null ? options.deflateLevel : 9;
		options.deflateStrategy = options.deflateStrategy != null ? options.deflateStrategy : 3;
		options.inputHasAlpha = options.inputHasAlpha != null ? options.inputHasAlpha : true;
		options.deflateFactory = options.deflateFactory || zlib.createDeflate;
		options.bitDepth = options.bitDepth || 8;
		options.colorType = typeof options.colorType === "number" ? options.colorType : constants.COLORTYPE_COLOR_ALPHA;
		options.inputColorType = typeof options.inputColorType === "number" ? options.inputColorType : constants.COLORTYPE_COLOR_ALPHA;
		if ([
			constants.COLORTYPE_GRAYSCALE,
			constants.COLORTYPE_COLOR,
			constants.COLORTYPE_COLOR_ALPHA,
			constants.COLORTYPE_ALPHA
		].indexOf(options.colorType) === -1) throw new Error("option color type:" + options.colorType + " is not supported at present");
		if ([
			constants.COLORTYPE_GRAYSCALE,
			constants.COLORTYPE_COLOR,
			constants.COLORTYPE_COLOR_ALPHA,
			constants.COLORTYPE_ALPHA
		].indexOf(options.inputColorType) === -1) throw new Error("option input color type:" + options.inputColorType + " is not supported at present");
		if (options.bitDepth !== 8 && options.bitDepth !== 16) throw new Error("option bit depth:" + options.bitDepth + " is not supported at present");
	};
	Packer.prototype.getDeflateOptions = function() {
		return {
			chunkSize: this._options.deflateChunkSize,
			level: this._options.deflateLevel,
			strategy: this._options.deflateStrategy
		};
	};
	Packer.prototype.createDeflate = function() {
		return this._options.deflateFactory(this.getDeflateOptions());
	};
	Packer.prototype.filterData = function(data, width, height) {
		let packedData = bitPacker(data, width, height, this._options);
		let bpp = constants.COLORTYPE_TO_BPP_MAP[this._options.colorType];
		return filter(packedData, width, height, this._options, bpp);
	};
	Packer.prototype._packChunk = function(type, data) {
		let len = data ? data.length : 0;
		let buf = Buffer.alloc(len + 12);
		buf.writeUInt32BE(len, 0);
		buf.writeUInt32BE(type, 4);
		if (data) data.copy(buf, 8);
		buf.writeInt32BE(CrcStream.crc32(buf.slice(4, buf.length - 4)), buf.length - 4);
		return buf;
	};
	Packer.prototype.packGAMA = function(gamma) {
		let buf = Buffer.alloc(4);
		buf.writeUInt32BE(Math.floor(gamma * constants.GAMMA_DIVISION), 0);
		return this._packChunk(constants.TYPE_gAMA, buf);
	};
	Packer.prototype.packIHDR = function(width, height) {
		let buf = Buffer.alloc(13);
		buf.writeUInt32BE(width, 0);
		buf.writeUInt32BE(height, 4);
		buf[8] = this._options.bitDepth;
		buf[9] = this._options.colorType;
		buf[10] = 0;
		buf[11] = 0;
		buf[12] = 0;
		return this._packChunk(constants.TYPE_IHDR, buf);
	};
	Packer.prototype.packIDAT = function(data) {
		return this._packChunk(constants.TYPE_IDAT, data);
	};
	Packer.prototype.packIEND = function() {
		return this._packChunk(constants.TYPE_IEND, null);
	};
}));
// ../../node_modules/pngjs/lib/packer-async.js
var require_packer_async = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var util = __require("util");
	var Stream = __require("stream");
	var constants = require_constants();
	var Packer = require_packer();
	var PackerAsync = module.exports = function(opt) {
		Stream.call(this);
		let options = opt || {};
		this._packer = new Packer(options);
		this._deflate = this._packer.createDeflate();
		this.readable = true;
	};
	util.inherits(PackerAsync, Stream);
	PackerAsync.prototype.pack = function(data, width, height, gamma) {
		this.emit("data", Buffer.from(constants.PNG_SIGNATURE));
		this.emit("data", this._packer.packIHDR(width, height));
		if (gamma) this.emit("data", this._packer.packGAMA(gamma));
		let filteredData = this._packer.filterData(data, width, height);
		this._deflate.on("error", this.emit.bind(this, "error"));
		this._deflate.on("data", function(compressedData) {
			this.emit("data", this._packer.packIDAT(compressedData));
		}.bind(this));
		this._deflate.on("end", function() {
			this.emit("data", this._packer.packIEND());
			this.emit("end");
		}.bind(this));
		this._deflate.end(filteredData);
	};
}));
// ../../node_modules/pngjs/lib/sync-inflate.js
var require_sync_inflate = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var assert = __require("assert").ok;
	var zlib = __require("zlib");
	var util = __require("util");
	var kMaxLength = __require("buffer").kMaxLength;
	function Inflate(opts) {
		if (!(this instanceof Inflate)) return new Inflate(opts);
		if (opts && opts.chunkSize < zlib.Z_MIN_CHUNK) opts.chunkSize = zlib.Z_MIN_CHUNK;
		zlib.Inflate.call(this, opts);
		this._offset = this._offset === void 0 ? this._outOffset : this._offset;
		this._buffer = this._buffer || this._outBuffer;
		if (opts && opts.maxLength != null) this._maxLength = opts.maxLength;
	}
	function createInflate(opts) {
		return new Inflate(opts);
	}
	function _close(engine, callback) {
		if (callback) process.nextTick(callback);
		if (!engine._handle) return;
		engine._handle.close();
		engine._handle = null;
	}
	Inflate.prototype._processChunk = function(chunk, flushFlag, asyncCb) {
		if (typeof asyncCb === "function") return zlib.Inflate._processChunk.call(this, chunk, flushFlag, asyncCb);
		let self = this;
		let availInBefore = chunk && chunk.length;
		let availOutBefore = this._chunkSize - this._offset;
		let leftToInflate = this._maxLength;
		let inOff = 0;
		let buffers = [];
		let nread = 0;
		let error;
		this.on("error", function(err) {
			error = err;
		});
		function handleChunk(availInAfter, availOutAfter) {
			if (self._hadError) return;
			let have = availOutBefore - availOutAfter;
			assert(have >= 0, "have should not go down");
			if (have > 0) {
				let out = self._buffer.slice(self._offset, self._offset + have);
				self._offset += have;
				if (out.length > leftToInflate) out = out.slice(0, leftToInflate);
				buffers.push(out);
				nread += out.length;
				leftToInflate -= out.length;
				if (leftToInflate === 0) return false;
			}
			if (availOutAfter === 0 || self._offset >= self._chunkSize) {
				availOutBefore = self._chunkSize;
				self._offset = 0;
				self._buffer = Buffer.allocUnsafe(self._chunkSize);
			}
			if (availOutAfter === 0) {
				inOff += availInBefore - availInAfter;
				availInBefore = availInAfter;
				return true;
			}
			return false;
		}
		assert(this._handle, "zlib binding closed");
		let res;
		do {
			res = this._handle.writeSync(flushFlag, chunk, inOff, availInBefore, this._buffer, this._offset, availOutBefore);
			res = res || this._writeState;
		} while (!this._hadError && handleChunk(res[0], res[1]));
		if (this._hadError) throw error;
		if (nread >= kMaxLength) {
			_close(this);
			throw new RangeError("Cannot create final Buffer. It would be larger than 0x" + kMaxLength.toString(16) + " bytes");
		}
		let buf = Buffer.concat(buffers, nread);
		_close(this);
		return buf;
	};
	util.inherits(Inflate, zlib.Inflate);
	function zlibBufferSync(engine, buffer) {
		if (typeof buffer === "string") buffer = Buffer.from(buffer);
		if (!(buffer instanceof Buffer)) throw new TypeError("Not a string or buffer");
		let flushFlag = engine._finishFlushFlag;
		if (flushFlag == null) flushFlag = zlib.Z_FINISH;
		return engine._processChunk(buffer, flushFlag);
	}
	function inflateSync(buffer, opts) {
		return zlibBufferSync(new Inflate(opts), buffer);
	}
	module.exports = exports = inflateSync;
	exports.Inflate = Inflate;
	exports.createInflate = createInflate;
	exports.inflateSync = inflateSync;
}));
// ../../node_modules/pngjs/lib/sync-reader.js
var require_sync_reader = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var SyncReader = module.exports = function(buffer) {
		this._buffer = buffer;
		this._reads = [];
	};
	SyncReader.prototype.read = function(length, callback) {
		this._reads.push({
			length: Math.abs(length),
			allowLess: length < 0,
			func: callback
		});
	};
	SyncReader.prototype.process = function() {
		while (this._reads.length > 0 && this._buffer.length) {
			let read = this._reads[0];
			if (this._buffer.length && (this._buffer.length >= read.length || read.allowLess)) {
				this._reads.shift();
				let buf = this._buffer;
				this._buffer = buf.slice(read.length);
				read.func.call(this, buf.slice(0, read.length));
			} else break;
		}
		if (this._reads.length > 0) throw new Error("There are some read requests waitng on finished stream");
		if (this._buffer.length > 0) throw new Error("unrecognised content at end of stream");
	};
}));
// ../../node_modules/pngjs/lib/filter-parse-sync.js
var require_filter_parse_sync = /* @__PURE__ */ __commonJSMin(((exports) => {
	var SyncReader = require_sync_reader();
	var Filter = require_filter_parse();
	exports.process = function(inBuffer, bitmapInfo) {
		let outBuffers = [];
		let reader = new SyncReader(inBuffer);
		new Filter(bitmapInfo, {
			read: reader.read.bind(reader),
			write: function(bufferPart) {
				outBuffers.push(bufferPart);
			},
			complete: function() {}
		}).start();
		reader.process();
		return Buffer.concat(outBuffers);
	};
}));
// ../../node_modules/pngjs/lib/parser-sync.js
var require_parser_sync = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var hasSyncZlib = true;
	var zlib = __require("zlib");
	var inflateSync = require_sync_inflate();
	if (!zlib.deflateSync) hasSyncZlib = false;
	var SyncReader = require_sync_reader();
	var FilterSync = require_filter_parse_sync();
	var Parser = require_parser();
	var bitmapper = require_bitmapper();
	var formatNormaliser = require_format_normaliser();
	module.exports = function(buffer, options) {
		if (!hasSyncZlib) throw new Error("To use the sync capability of this library in old node versions, please pin pngjs to v2.3.0");
		let err;
		function handleError(_err_) {
			err = _err_;
		}
		let metaData;
		function handleMetaData(_metaData_) {
			metaData = _metaData_;
		}
		function handleTransColor(transColor) {
			metaData.transColor = transColor;
		}
		function handlePalette(palette) {
			metaData.palette = palette;
		}
		function handleSimpleTransparency() {
			metaData.alpha = true;
		}
		let gamma;
		function handleGamma(_gamma_) {
			gamma = _gamma_;
		}
		let inflateDataList = [];
		function handleInflateData(inflatedData) {
			inflateDataList.push(inflatedData);
		}
		let reader = new SyncReader(buffer);
		new Parser(options, {
			read: reader.read.bind(reader),
			error: handleError,
			metadata: handleMetaData,
			gamma: handleGamma,
			palette: handlePalette,
			transColor: handleTransColor,
			inflateData: handleInflateData,
			simpleTransparency: handleSimpleTransparency
		}).start();
		reader.process();
		if (err) throw err;
		let inflateData = Buffer.concat(inflateDataList);
		inflateDataList.length = 0;
		let inflatedData;
		if (metaData.interlace) inflatedData = zlib.inflateSync(inflateData);
		else {
			let imageSize = ((metaData.width * metaData.bpp * metaData.depth + 7 >> 3) + 1) * metaData.height;
			inflatedData = inflateSync(inflateData, {
				chunkSize: imageSize,
				maxLength: imageSize
			});
		}
		inflateData = null;
		if (!inflatedData || !inflatedData.length) throw new Error("bad png - invalid inflate data response");
		let unfilteredData = FilterSync.process(inflatedData, metaData);
		inflateData = null;
		let bitmapData = bitmapper.dataToBitMap(unfilteredData, metaData);
		unfilteredData = null;
		let normalisedBitmapData = formatNormaliser(bitmapData, metaData, options.skipRescale);
		metaData.data = normalisedBitmapData;
		metaData.gamma = gamma || 0;
		return metaData;
	};
}));
// ../../node_modules/pngjs/lib/packer-sync.js
var require_packer_sync = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var hasSyncZlib = true;
	var zlib = __require("zlib");
	if (!zlib.deflateSync) hasSyncZlib = false;
	var constants = require_constants();
	var Packer = require_packer();
	module.exports = function(metaData, opt) {
		if (!hasSyncZlib) throw new Error("To use the sync capability of this library in old node versions, please pin pngjs to v2.3.0");
		let packer = new Packer(opt || {});
		let chunks = [];
		chunks.push(Buffer.from(constants.PNG_SIGNATURE));
		chunks.push(packer.packIHDR(metaData.width, metaData.height));
		if (metaData.gamma) chunks.push(packer.packGAMA(metaData.gamma));
		let filteredData = packer.filterData(metaData.data, metaData.width, metaData.height);
		let compressedData = zlib.deflateSync(filteredData, packer.getDeflateOptions());
		filteredData = null;
		if (!compressedData || !compressedData.length) throw new Error("bad png - invalid compressed data response");
		chunks.push(packer.packIDAT(compressedData));
		chunks.push(packer.packIEND());
		return Buffer.concat(chunks);
	};
}));
// ../../node_modules/pngjs/lib/png-sync.js
var require_png_sync = /* @__PURE__ */ __commonJSMin(((exports) => {
	var parse = require_parser_sync();
	var pack = require_packer_sync();
	exports.read = function(buffer, options) {
		return parse(buffer, options || {});
	};
	exports.write = function(png, options) {
		return pack(png, options);
	};
}));
// ../../node_modules/pngjs/lib/png.js
var require_png = /* @__PURE__ */ __commonJSMin(((exports) => {
	var util = __require("util");
	var Stream = __require("stream");
	var Parser = require_parser_async();
	var Packer = require_packer_async();
	var PNGSync = require_png_sync();
	var PNG = exports.PNG = function(options) {
		Stream.call(this);
		options = options || {};
		this.width = options.width | 0;
		this.height = options.height | 0;
		this.data = this.width > 0 && this.height > 0 ? Buffer.alloc(4 * this.width * this.height) : null;
		if (options.fill && this.data) this.data.fill(0);
		this.gamma = 0;
		this.readable = this.writable = true;
		this._parser = new Parser(options);
		this._parser.on("error", this.emit.bind(this, "error"));
		this._parser.on("close", this._handleClose.bind(this));
		this._parser.on("metadata", this._metadata.bind(this));
		this._parser.on("gamma", this._gamma.bind(this));
		this._parser.on("parsed", function(data) {
			this.data = data;
			this.emit("parsed", data);
		}.bind(this));
		this._packer = new Packer(options);
		this._packer.on("data", this.emit.bind(this, "data"));
		this._packer.on("end", this.emit.bind(this, "end"));
		this._parser.on("close", this._handleClose.bind(this));
		this._packer.on("error", this.emit.bind(this, "error"));
	};
	util.inherits(PNG, Stream);
	PNG.sync = PNGSync;
	PNG.prototype.pack = function() {
		if (!this.data || !this.data.length) {
			this.emit("error", "No data provided");
			return this;
		}
		process.nextTick(function() {
			this._packer.pack(this.data, this.width, this.height, this.gamma);
		}.bind(this));
		return this;
	};
	PNG.prototype.parse = function(data, callback) {
		if (callback) {
			let onParsed, onError;
			onParsed = function(parsedData) {
				this.removeListener("error", onError);
				this.data = parsedData;
				callback(null, this);
			}.bind(this);
			onError = function(err) {
				this.removeListener("parsed", onParsed);
				callback(err, null);
			}.bind(this);
			this.once("parsed", onParsed);
			this.once("error", onError);
		}
		this.end(data);
		return this;
	};
	PNG.prototype.write = function(data) {
		this._parser.write(data);
		return true;
	};
	PNG.prototype.end = function(data) {
		this._parser.end(data);
	};
	PNG.prototype._metadata = function(metadata) {
		this.width = metadata.width;
		this.height = metadata.height;
		this.emit("metadata", metadata);
	};
	PNG.prototype._gamma = function(gamma) {
		this.gamma = gamma;
	};
	PNG.prototype._handleClose = function() {
		if (!this._parser.writable && !this._packer.readable) this.emit("close");
	};
	PNG.bitblt = function(src, dst, srcX, srcY, width, height, deltaX, deltaY) {
		srcX |= 0;
		srcY |= 0;
		width |= 0;
		height |= 0;
		deltaX |= 0;
		deltaY |= 0;
		if (srcX > src.width || srcY > src.height || srcX + width > src.width || srcY + height > src.height) throw new Error("bitblt reading outside image");
		if (deltaX > dst.width || deltaY > dst.height || deltaX + width > dst.width || deltaY + height > dst.height) throw new Error("bitblt writing outside image");
		for (let y = 0; y < height; y++) src.data.copy(dst.data, (deltaY + y) * dst.width + deltaX << 2, (srcY + y) * src.width + srcX << 2, (srcY + y) * src.width + srcX + width << 2);
	};
	PNG.prototype.bitblt = function(dst, srcX, srcY, width, height, deltaX, deltaY) {
		PNG.bitblt(this, dst, srcX, srcY, width, height, deltaX, deltaY);
		return this;
	};
	PNG.adjustGamma = function(src) {
		if (src.gamma) {
			for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
				let idx = src.width * y + x << 2;
				for (let i = 0; i < 3; i++) {
					let sample = src.data[idx + i] / 255;
					sample = Math.pow(sample, 1 / 2.2 / src.gamma);
					src.data[idx + i] = Math.round(sample * 255);
				}
			}
			src.gamma = 0;
		}
	};
	PNG.prototype.adjustGamma = function() {
		PNG.adjustGamma(this);
	};
}));
// src/foto.ts
var import_jpeg_js = /* @__PURE__ */ __toESM(require_jpeg_js(), 1);
var import_png = require_png();
var MAXIMO = 4194304;
/** Abre PNG ou JPEG e devolve os pontos que o motor usa. Corta no quadrado do meio se a imagem não for quadrada. */
function pontosDaImagem(b) {
	if (b.length > MAXIMO) throw new Error("imagem grande demais");
	const png = b[0] === 137 && b[1] === 80, jpg = b[0] === 255 && b[1] === 216;
	if (!png && !jpg) throw new Error("a imagem não é PNG nem JPEG");
	const { width: w, height: h, data } = png ? import_png.PNG.sync.read(Buffer.from(b)) : import_jpeg_js.default.decode(b, {
		useTArray: true,
		maxResolutionInMP: 16,
		maxMemoryUsageInMB: 128
	});
	const lado = Math.min(w, h), x0 = w - lado >> 1, y0 = h - lado >> 1;
	const quadro = new Uint8Array(lado * lado * 4);
	for (let y = 0; y < lado; y++) quadro.set(data.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x0 + lado) * 4), y * lado * 4);
	return pontilhar(quadro, lado, 64);
}
async function baixarFoto(url) {
	const u = new URL(url);
	u.searchParams.set("s", "128");
	const r = await fetch(u);
	if (!r.ok) throw new Error(`resposta ${r.status}`);
	return pontosDaImagem(new Uint8Array(await r.arrayBuffer()));
}
// src/index.ts
var aviso = (tipo, texto) => console.log(`::${tipo} title=Perfil Vivo::${texto.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}`);
var PAUSA = Number(process.env.PERFIL_VIVO_PAUSA ?? 5e3);
var PACIENCIA = 12e4;
/**
* Rede falha de vez em quando: tenta três vezes, com pausa maior a cada uma. Limite de consultas que volta em até dois
* minutos (o da busca, usado em quem tem mais de 100 projetos) também vale a espera. Erro que não vai mudar sai na hora.
*/
async function insistir(f) {
	for (let k = 1;; k++) try {
		return await f();
	} catch (e) {
		let pausa = PAUSA * k;
		if (e instanceof ErroColeta && e.motivo !== "rede") {
			const falta = e.motivo === "limite" && e.voltaEm ? e.voltaEm.getTime() - Date.now() : 1e400;
			if (falta > PACIENCIA) throw e;
			pausa = Math.max(falta, 0) + 1e3;
		}
		if (k === 3) throw e;
		await new Promise((ok) => setTimeout(ok, pausa));
	}
}
async function principal() {
	const raiz = process.env.GITHUB_WORKSPACE ?? process.cwd();
	const { usuario, token, readme, receita } = lerEntradas(process.env);
	const { perfil, fotoUrl } = await insistir(() => coletar(usuario, {
		token,
		api: process.env.GITHUB_API_URL,
		site: process.env.GITHUB_SERVER_URL
	}));
	const { cards } = receita;
	if (cards.some((c) => c.id === "album" || c.id === "retrato")) perfil.foto = await insistir(() => baixarFoto(fotoUrl)).catch((e) => {
		throw new Error(`Não deu para abrir a foto do perfil (${e.message}).`);
	});
	const prontos = arquivos(perfil, receita);
	if (readme && existsSync(join(raiz, readme))) {
		const depois = trocarNoReadme(readFileSync(join(raiz, readme), "utf8"), codigoReadme(perfil, receita));
		if (depois === null) aviso("notice", `O ${readme} não tem as marcas ${INICIO} e ${FIM}, então só os arquivos da pasta ${receita.pasta} foram atualizados.`);
		else prontos.push({
			nome: readme,
			texto: depois
		});
	}
	for (const { nome } of prontos) nome.split("/").reduce((pai, parte) => {
		const aqui = join(pai, parte);
		if (lstatSync(aqui, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${nome} passa por um link simbólico.`);
		return aqui;
	}, raiz);
	const mudaram = prontos.filter(({ nome, texto }) => !existsSync(join(raiz, nome)) || readFileSync(join(raiz, nome), "utf8") !== texto);
	for (const { nome, texto } of mudaram) {
		mkdirSync(dirname(join(raiz, nome)), { recursive: true });
		writeFileSync(join(raiz, nome), texto);
	}
	console.log(`${perfil.login}: ${cards.length} ${cards.length === 1 ? "card" : "cards"}, ${prontos.length} arquivos conferidos, ${mudaram.length} com mudança.`);
}
principal().catch((e) => {
	const volta = e instanceof ErroColeta && e.voltaEm ? ` Volta às ${e.voltaEm.toISOString().slice(11, 16)} (UTC).` : "";
	aviso("error", `${e instanceof Error ? e.message : e}${volta} Nenhum card foi alterado.`);
	process.exitCode = 1;
});
export {};
