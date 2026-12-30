import en from "./en";

/** Os textos do programa são escritos em português, e a frase em português é a chave da tradução. */
export type Idioma = "pt-BR" | "en";
const CHAVE = "hmail-idioma";

/** O idioma do navegador (que segue o do sistema): o primeiro da lista que o Hmail fala. Sem nenhum dos dois, inglês. */
export function doNavegador(): Idioma {
  for (const l of navigator.languages ?? [navigator.language]) { if (/^pt\b/i.test(l)) return "pt-BR"; if (/^en\b/i.test(l)) return "en"; }
  return "en";
}
const escolhido = () => { try { const x = localStorage.getItem(CHAVE); return x === "pt-BR" || x === "en" ? x : ""; } catch { return ""; } };
export const idioma: Idioma = escolhido() || doNavegador(), ingles = idioma === "en";
/** Para datas e números. */
export const local = ingles ? "en-US" : "pt-BR";
document.documentElement.lang = idioma;

/** Aplica a preferência da conta ("" segue o navegador). Quando muda, a página recarrega para tudo trocar de uma vez. */
export function usarIdioma(pref: "" | Idioma) {
  try { if (pref) localStorage.setItem(CHAVE, pref); else localStorage.removeItem(CHAVE); } catch { return false; }
  if ((pref || doNavegador()) === idioma) return false;
  location.reload(); return true;
}

/** tr("Enviar") ou tr`${n} mensagens` (na tradução, os valores são {0}, {1}...). */
export function tr(texto: string | TemplateStringsArray, ...v: unknown[]): string {
  const k = typeof texto === "string" ? texto : texto.reduce((r, x, i) => r + `{${i - 1}}` + x), r = ingles ? en[k] ?? k : k;
  return v.length ? r.replace(/\{(\d+)\}/g, (_, i) => String(v[i] ?? "")) : r;
}

// As respostas do servidor vêm em português. As que têm um pedaço variável são achadas pelo molde.
let moldes: [RegExp, string][] | undefined;
export function trServidor(s: string): string {
  if (!ingles || !s) return s;
  if (en[s]) return en[s];
  moldes ??= Object.keys(en).filter((k) => k.includes("{0}")).sort((a, b) => b.length - a.length)
    .map((k) => [new RegExp("^" + k.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d\}/g, "([\\s\\S]+?)") + "$"), k]);
  for (const [r, k] of moldes) { const m = r.exec(s); if (m) return en[k].replace(/\{(\d)\}/g, (_, i) => trServidor(m[Number(i) + 1])); }
  return s;
}
