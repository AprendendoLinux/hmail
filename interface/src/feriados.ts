import { alemao, conforme, ingles, tr } from "./idioma";

/** A Páscoa do ano, pelo cálculo de Meeus. */
function pascoa(a: number) {
  const b = a % 19, c = Math.floor(a / 100), d = a % 100, e = Math.floor(c / 4), f = c % 4, g = Math.floor((c + 8) / 25), h = Math.floor((c - g + 1) / 3);
  const i = (19 * b + c - e - h + 15) % 30, k = Math.floor(d / 4), l = d % 4, m = (32 + 2 * f + 2 * k - i - l) % 7, n = Math.floor((b + 11 * i + 22 * m) / 451), p = i + m - 7 * n + 114;
  return new Date(a, Math.floor(p / 31) - 1, (p % 31) + 1);
}

export interface Feriado { dia: Date; nome: string; facultativo?: boolean }
const guardados = new Map<number, Feriado[]>();

/** O país dos feriados acompanha o idioma: os do Brasil, os dos Estados Unidos (inglês) ou os da Alemanha (alemão). */
export const nomeDosFeriados = () => conforme(tr("Feriados no Brasil"), "Holidays in the United States", "Feiertage in Deutschland");

/** Alemanha: só os nove que valem no país inteiro. Estados Unidos: os federais. Brasil: os nacionais e os pontos facultativos de todo ano. */
export function feriados(a: number): Feriado[] {
  const tem = guardados.get(a);
  if (tem) return tem;
  const p = pascoa(a), da = (n: number) => new Date(a, p.getMonth(), p.getDate() + n), em = (m: number, d: number) => new Date(a, m - 1, d);
  /** O n-ésimo dia da semana s do mês; com n = 0, o último. */
  const vez = (m: number, s: number, n: number) => { const d = n ? em(m, 1) : em(m + 1, 0); return new Date(a, d.getMonth(), d.getDate() + (n ? (s - d.getDay() + 7) % 7 + 7 * (n - 1) : -((d.getDay() - s + 7) % 7))); };
  const r: Feriado[] = alemao ? [
    { dia: em(1, 1), nome: "Neujahr" }, { dia: da(-2), nome: "Karfreitag" }, { dia: da(1), nome: "Ostermontag" }, { dia: em(5, 1), nome: "Tag der Arbeit" }, { dia: da(39), nome: "Christi Himmelfahrt" }, { dia: da(50), nome: "Pfingstmontag" },
    { dia: em(10, 3), nome: "Tag der Deutschen Einheit" }, { dia: em(12, 25), nome: "1. Weihnachtstag" }, { dia: em(12, 26), nome: "2. Weihnachtstag" },
  ] : ingles ? [
    { dia: em(1, 1), nome: "New Year's Day" }, { dia: vez(1, 1, 3), nome: "Martin Luther King Jr. Day" }, { dia: vez(2, 1, 3), nome: "Presidents' Day" }, { dia: vez(5, 1, 0), nome: "Memorial Day" }, ...(a >= 2021 ? [{ dia: em(6, 19), nome: "Juneteenth" }] : []), { dia: em(7, 4), nome: "Independence Day" },
    { dia: vez(9, 1, 1), nome: "Labor Day" }, { dia: vez(10, 1, 2), nome: "Columbus Day" }, { dia: em(11, 11), nome: "Veterans Day" }, { dia: vez(11, 4, 4), nome: "Thanksgiving Day" }, { dia: em(12, 25), nome: "Christmas Day" },
  ] : [
    { dia: em(1, 1), nome: tr("Ano Novo") }, { dia: da(-48), nome: tr("Carnaval"), facultativo: true }, { dia: da(-47), nome: tr("Carnaval"), facultativo: true }, { dia: da(-46), nome: tr("Quarta-feira de Cinzas (até as 14 horas)"), facultativo: true },
    { dia: da(-2), nome: tr("Sexta-feira Santa") }, { dia: p, nome: tr("Páscoa"), facultativo: true }, { dia: em(4, 21), nome: tr("Tiradentes") }, { dia: em(5, 1), nome: tr("Dia do Trabalho") }, { dia: da(60), nome: tr("Corpus Christi"), facultativo: true },
    { dia: em(9, 7), nome: tr("Independência do Brasil") }, { dia: em(10, 12), nome: tr("Nossa Senhora Aparecida") }, { dia: em(10, 28), nome: tr("Dia do Servidor Público"), facultativo: true }, { dia: em(11, 2), nome: tr("Finados") }, { dia: em(11, 15), nome: tr("Proclamação da República") },
    ...(a >= 2024 ? [{ dia: em(11, 20), nome: tr("Dia da Consciência Negra") }] : []), { dia: em(12, 24), nome: tr("Véspera de Natal (após as 13 horas)"), facultativo: true }, { dia: em(12, 25), nome: tr("Natal") }, { dia: em(12, 31), nome: tr("Véspera de Ano Novo (após as 13 horas)"), facultativo: true },
  ];
  guardados.set(a, r);
  return r;
}
