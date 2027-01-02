import en from "./en";
import de from "./de";

/** Os textos do programa são escritos em português, e a frase em português é a chave da tradução. */
export type Idioma = "pt-BR" | "en" | "de";
const CHAVE = "hmail-idioma";

/** O idioma do navegador (que segue o do sistema): o primeiro da lista que o Hmail fala. Sem nenhum, inglês. */
export function doNavegador(): Idioma {
  for (const l of navigator.languages ?? [navigator.language]) { if (/^pt\b/i.test(l)) return "pt-BR"; if (/^de\b/i.test(l)) return "de"; if (/^en\b/i.test(l)) return "en"; }
  return "en";
}
const escolhido = () => { try { const x = localStorage.getItem(CHAVE); return x === "pt-BR" || x === "en" || x === "de" ? x : ""; } catch { return ""; } };
export const idioma: Idioma = escolhido() || doNavegador();
/** Só vale para o formato dos Estados Unidos (hora de 12, data mês/dia); as outras línguas usam o formato europeu. */
export const ingles = idioma === "en";
/** Só o alemão, para os textos que têm uma forma própria. */
export const alemao = idioma === "de";
/** Para datas e números. */
export const local = idioma === "en" ? "en-US" : idioma === "de" ? "de-DE" : "pt-BR";
document.documentElement.lang = idioma;

/** Aplica a preferência da conta ("" segue o navegador). Quando muda, a página recarrega para tudo trocar de uma vez. */
export function usarIdioma(pref: "" | Idioma) {
  try { if (pref) localStorage.setItem(CHAVE, pref); else localStorage.removeItem(CHAVE); } catch { return false; }
  if ((pref || doNavegador()) === idioma) return false;
  location.reload(); return true;
}

// A tradução da língua escolhida; no português (língua em que os textos estão escritos) não há tradução.
const traducoes: Partial<Record<Idioma, Record<string, string>>> = { en, de };
const dic = () => traducoes[idioma];

/** tr("Enviar") ou tr`${n} mensagens` (na tradução, os valores são {0}, {1}...). */
export function tr(texto: string | TemplateStringsArray, ...v: unknown[]): string {
  const k = typeof texto === "string" ? texto : texto.reduce((r, x, i) => r + `{${i - 1}}` + x);
  const d = dic(), r = d ? d[k] ?? k : k;
  return v.length ? r.replace(/\{(\d+)\}/g, (_, i) => String(v[i] ?? "")) : r;
}

// As respostas do servidor vêm em português. As que têm um pedaço variável são achadas pelo molde.
let moldes: [RegExp, string][] | undefined;
export function trServidor(s: string): string {
  const d = dic();
  if (!d || !s) return s;
  if (d[s]) return d[s];
  moldes ??= Object.keys(d).filter((k) => k.includes("{0}")).sort((a, b) => b.length - a.length)
    .map((k) => [new RegExp("^" + k.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d\}/g, "([\\s\\S]+?)") + "$"), k]);
  for (const [r, k] of moldes) { const m = r.exec(s); if (m) return d[k].replace(/\{(\d)\}/g, (_, i) => trServidor(m[Number(i) + 1])); }
  return s;
}
