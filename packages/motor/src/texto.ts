import type { Idioma } from './tipos.ts';

/** Tira o que o XML não aceita (controles, pares quebrados) e o que bagunça a direção do texto. */
export function limpar(s: string): string {
  return s
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(/[\u0000-\u001F\u007F-\u009F​‎‏‪-‮⁠-⁩﻿￾￿]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const TROCAS: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Todo texto que vem de fora passa por aqui antes de entrar no SVG. */
export const escapar = (s: string): string => limpar(s).replace(/[&<>"']/g, (c) => TROCAS[c]);

/** Número com separador de milhar. Feito à mão: o Intl muda de resultado entre navegador e Node. */
export function numero(n: number, idioma: Idioma): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, idioma === 'pt' ? '.' : ',');
}

/** 334155 vira "334 mil" ou "334k". Sempre arredonda para baixo. */
export function curto(n: number, idioma: Idioma): string {
  const [mil, mi] = idioma === 'pt' ? [' mil', ' mi'] : ['k', 'M'];
  const casa = (v: number) => {
    const d = Math.floor(v * 10) / 10;
    return (v >= 100 || d % 1 === 0 ? String(Math.floor(d)) : d.toFixed(1)).replace('.', idioma === 'pt' ? ',' : '.');
  };
  if (n >= 1e6) return casa(n / 1e6) + mi;
  if (n >= 1e4 || (n >= 1e3 && idioma === 'en')) return casa(n / 1e3) + mil;
  return numero(n, idioma);
}

const MESES = {
  pt: ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};
export const mes = (iso: string, idioma: Idioma): string => MESES[idioma][Number(iso.slice(5, 7)) - 1];
export const diaMes = (iso: string, idioma: Idioma): string =>
  idioma === 'pt' ? `${Number(iso.slice(8, 10))} de ${mes(iso, idioma)}` : `${mes(iso, idioma)} ${Number(iso.slice(8, 10))}`;

/** Dias desde 1970, em UTC. */
export const dia = (iso: string): number =>
  Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5);
/** Domingo = 0, como no calendário do GitHub. */
export const diaDaSemana = (iso: string): number => (dia(iso) + 4) % 7;

/** Uma casa decimal, sem zero à toa: o SVG fica bem menor. */
export const n1 = (v: number): string => {
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r).replace(/^(-?)0\./, '$1.');
};
