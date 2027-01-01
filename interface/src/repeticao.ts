import { alemao, ingles, local, tr } from "./idioma";

/** A repetição como a tela a mostra; no arquivo ela é uma RRULE. */
export interface Regra { freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY"; cada: number; dias: string[]; mes: "dia" | "semana" | ""; ate: string; vezes: number }
export const DIAS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const nomeDia = new Intl.DateTimeFormat(local, { weekday: "long" }), diaMes = new Intl.DateTimeFormat(local, { day: "numeric", month: "long" }), completa = new Intl.DateTimeFormat(local, { day: "numeric", month: "short", year: "numeric" });
export const nomeDoDia = (i: number) => nomeDia.format(new Date(2027, 0, 3 + i)); // 3/1/2027 é domingo
const partes = (r: string) => Object.fromEntries(r.split(";").map((p) => p.split("=") as [string, string]));

export function lerRegra(r: string): Regra {
  const p = partes(r), dias = (p.BYDAY ?? "").split(",").filter(Boolean), u = p.UNTIL ?? "";
  let ate = u && `${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`;
  if (u.length > 8) { const d = new Date(`${ate}T${u.slice(9, 11)}:${u.slice(11, 13)}:${u.slice(13, 15)}Z`); ate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
  return { freq: (p.FREQ as Regra["freq"]) || "DAILY", cada: Number(p.INTERVAL) || 1, dias, mes: p.FREQ !== "MONTHLY" ? "" : dias.length || p.BYSETPOS ? "semana" : "dia", ate, vezes: Number(p.COUNT) || 0 };
}

/** "Na terceira quinta": a posição do dia no mês; -1 é a última. */
export function posicao(d: Date) { const n = Math.ceil(d.getDate() / 7); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7).getMonth() !== d.getMonth() ? (n > 4 ? -1 : n) : n; }

export function escreverRegra(r: Regra, ini: Date, diaInteiro: boolean): string {
  const p = ["FREQ=" + r.freq];
  if (r.cada > 1) p.push("INTERVAL=" + r.cada);
  if (r.freq === "WEEKLY") p.push("BYDAY=" + (r.dias.length ? DIAS.filter((d) => r.dias.includes(d)) : [DIAS[ini.getDay()]]).join(","));
  if (r.freq === "MONTHLY") p.push(r.mes === "semana" ? `BYDAY=${posicao(ini)}${DIAS[ini.getDay()]}` : "BYMONTHDAY=" + ini.getDate());
  if (r.vezes) p.push("COUNT=" + r.vezes);
  else if (r.ate) {
    const [a, m, d] = r.ate.split("-").map(Number);
    p.push("UNTIL=" + (diaInteiro ? r.ate.replaceAll("-", "") : new Date(a, m - 1, d, 23, 59, 59).toISOString().replace(/[-:]|\.\d+/g, "")));
  }
  return p.join(";");
}

/** As repetições oferecidas para um dia, e a que já está escolhida. */
export const repeticoesProntas = (ini: Date, atual: string) => [...new Set(["", "FREQ=DAILY", `FREQ=WEEKLY;BYDAY=${DIAS[ini.getDay()]}`, `FREQ=MONTHLY;BYMONTHDAY=${ini.getDate()}`, `FREQ=MONTHLY;BYDAY=${posicao(ini)}${DIAS[ini.getDay()]}`, "FREQ=YEARLY", "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", atual])];
/** A repetição simples segue o dia escolhido. */
export function seguirDia(regra: string, ini: Date, diaInteiro: boolean) {
  if (!regra) return regra;
  const r = lerRegra(regra);
  return (r.freq === "WEEKLY" && r.dias.length === 1) || r.freq === "MONTHLY" ? escreverRegra({ ...r, dias: r.freq === "WEEKLY" ? [DIAS[ini.getDay()]] : r.dias }, ini, diaInteiro) : regra;
}

const ordem = (n: number, d: number) => {
  const mulher = d >= 1 && d <= 5; // segunda a sexta-feira
  if (ingles) return n < 0 ? "last" : ["first", "second", "third", "fourth", "fifth"][n - 1];
  if (alemao) return n < 0 ? "letzten" : ["ersten", "zweiten", "dritten", "vierten", "fünften"][n - 1];
  return n < 0 ? (mulher ? "última" : "último") : (mulher ? ["primeira", "segunda", "terceira", "quarta", "quinta"] : ["primeiro", "segundo", "terceiro", "quarto", "quinto"])[n - 1];
};
export function noMes(n: number, d: number) { return ingles ? `on the ${ordem(n, d)} ${nomeDoDia(d)}` : alemao ? `am ${ordem(n, d)} ${nomeDoDia(d)}` : `${d >= 1 && d <= 5 ? "na" : "no"} ${ordem(n, d)} ${nomeDoDia(d)}`; }
const juntar = (l: string[]) => new Intl.ListFormat(local).format(l);

export function textoDaRegra(regra: string, ini: Date): string {
  if (!regra) return tr("Não se repete");
  const r = lerRegra(regra), c = r.cada;
  let t = "";
  if (r.freq === "DAILY") t = c > 1 ? tr`A cada ${c} dias` : tr("Todos os dias");
  else if (r.freq === "WEEKLY") {
    const d = r.dias.length ? DIAS.map((x, i) => (r.dias.includes(x) ? i : -1)).filter((i) => i >= 0) : [ini.getDay()], uteis = d.join() === "1,2,3,4,5";
    t = d.length === 7 && c === 1 ? tr("Todos os dias") : uteis && c === 1 ? tr("Todos os dias da semana (segunda a sexta-feira)") : c > 1 ? tr`A cada ${c} semanas: ${juntar(d.map(nomeDoDia))}` : tr`Semanal: ${juntar(d.map(nomeDoDia))}`;
  } else if (r.freq === "MONTHLY") {
    const m = /^(-?\d)([A-Z]{2})$/.exec(r.dias[0] ?? ""), onde = m ? noMes(Number(m[1]), DIAS.indexOf(m[2])) : tr`no dia ${ini.getDate()}`;
    t = c > 1 ? tr`A cada ${c} meses ${onde}` : tr`Mensal ${onde}`;
  } else t = c > 1 ? tr`A cada ${c} anos em ${diaMes.format(ini)}` : tr`Anual em ${diaMes.format(ini)}`;
  if (r.vezes) t += tr`, ${r.vezes} vezes`;
  else if (r.ate) { const [a, m, d] = r.ate.split("-").map(Number); t += tr`, até ${completa.format(new Date(a, m - 1, d))}`; }
  return t;
}
