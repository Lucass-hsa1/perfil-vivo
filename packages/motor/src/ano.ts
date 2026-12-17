import { dia, diaDaSemana } from './texto.ts';
import type { Perfil } from './tipos.ts';

export interface Dia { data: string; n: number; semana: number; dia: number }
export interface Ano { dias: Dia[]; semanas: number; total: number; maximo: number; recorde: number; sequencia: number; ativos: number }

/** O que todo card quer saber do último ano. `recorde` é a posição do dia mais cheio, ou -1. */
export function lerAno(perfil: Perfil): Ano {
  const bruto = perfil.dias, desloc = bruto.length ? diaDaSemana(bruto[0][0]) : 0, base = bruto.length ? dia(bruto[0][0]) : 0;
  let total = 0, ativos = 0, seguidos = 0, sequencia = 0, recorde = -1, maximo = 0;
  const dias = bruto.map(([data, n], i): Dia => {
    total += n;
    if (n) { ativos++; seguidos++; } else seguidos = 0;
    sequencia = Math.max(sequencia, seguidos);
    if (n > maximo) { maximo = n; recorde = i; }
    const j = dia(data) - base + desloc;
    return { data, n, semana: Math.floor(j / 7), dia: j % 7 };
  });
  return { dias, semanas: (dias.at(-1)?.semana ?? 52) + 1, total, maximo, recorde, sequencia, ativos };
}
