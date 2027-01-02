/** Os textos do programa são escritos em português, e a frase em português é a chave da tradução. */
export type Idioma = "pt-BR" | "en" | "de";
const CHAVE = "hmail-idioma", IDIOMAS: readonly string[] = ["pt-BR", "en", "de"] satisfies Idioma[];
const conhecido = (x: unknown): x is Idioma => IDIOMAS.includes(x as string);

/** O idioma do navegador (que segue o do sistema): o primeiro da lista que o Hmail fala. Sem nenhum deles, inglês. */
export function doNavegador(): Idioma {
  for (const l of navigator.languages ?? [navigator.language]) { if (/^pt\b/i.test(l)) return "pt-BR"; if (/^en\b/i.test(l)) return "en"; if (/^de\b/i.test(l)) return "de"; }
  return "en";
}
const escolhido = () => { try { const x = localStorage.getItem(CHAVE); return conhecido(x) ? x : ""; } catch { return ""; } };
export const idioma: Idioma = escolhido() || doNavegador(), ingles = idioma === "en", alemao = idioma === "de";
/** Para datas e números. */
export const local = alemao ? "de-DE" : ingles ? "en-US" : "pt-BR";
document.documentElement.lang = idioma;

/** Aplica a preferência da conta ("" segue o navegador). Quando muda, a página recarrega para tudo trocar de uma vez. */
export function usarIdioma(pref: "" | Idioma) {
  if (!conhecido(pref)) pref = ""; // gravada por uma versão que fala mais línguas
  try { if (pref) localStorage.setItem(CHAVE, pref); else localStorage.removeItem(CHAVE); } catch { return false; }
  if ((pref || doNavegador()) === idioma) return false;
  location.reload(); return true;
}

// Só o dicionário da língua da pessoa é baixado, e antes do resto do programa (inicio.ts).
let dic: Record<string, string> = {};
export async function carregarIdioma() { if (ingles) dic = (await import("./en")).default; else if (alemao) dic = (await import("./de")).default; }

/** Para o que não cabe no dicionário: a mesma frase em português com dois sentidos, ou uma regra da língua. */
export const conforme = <T>(pt: T, en: T, de: T) => (alemao ? de : ingles ? en : pt);

/** tr("Enviar") ou tr`${n} mensagens` (na tradução, os valores são {0}, {1}...). */
export function tr(texto: string | TemplateStringsArray, ...v: unknown[]): string {
  const k = typeof texto === "string" ? texto : texto.reduce((r, x, i) => r + `{${i - 1}}` + x), r = dic[k] ?? k;
  return v.length ? r.replace(/\{(\d+)\}/g, (_, i) => String(v[i] ?? "")) : r;
}

// As respostas do servidor vêm em português. As que têm um pedaço variável são achadas pelo molde.
let moldes: [RegExp, string][] | undefined;
export function trServidor(s: string): string {
  if (idioma === "pt-BR" || !s) return s;
  if (dic[s]) return dic[s];
  moldes ??= Object.keys(dic).filter((k) => k.includes("{0}")).sort((a, b) => b.length - a.length)
    .map((k) => [new RegExp("^" + k.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d\}/g, "([\\s\\S]+?)") + "$"), k]);
  for (const [r, k] of moldes) { const m = r.exec(s); if (m) return dic[k].replace(/\{(\d)\}/g, (_, i) => trServidor(m[Number(i) + 1])); }
  return s;
}
