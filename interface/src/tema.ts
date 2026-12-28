import { useSyncExternalStore } from "react";

export type Tema = "claro" | "escuro" | "auto";
const sistema = matchMedia("(prefers-color-scheme: dark)");
const ouvintes = new Set<() => void>();
const escuro = () => document.documentElement.dataset.tema === "escuro";

export function aplicarTema(t?: Tema) {
  if (t) localStorage.setItem("hmail.tema", t);
  const q = t ?? localStorage.getItem("hmail.tema"), e = q === "escuro" || (q === "auto" && sistema.matches);
  if (escuro() !== e) { document.documentElement.dataset.tema = e ? "escuro" : "claro"; ouvintes.forEach((f) => f()); }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", e ? "#14151b" : "#f6f7fc");
}
sistema.addEventListener("change", () => aplicarTema());
export const useEscuro = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, escuro);

/**
 * Um e-mail que escolhe as próprias cores (ou tem imagens, muitas vezes transparentes) foi
 * pensado para papel branco: no tema escuro ele aparece sobre branco, sem adivinhar cores.
 */
export const temCores = (html: string) => /<img\b|\bbgcolor\s*=|<font\b[^>]*\bcolor\s*=|\bbackground\s*=|(?:^|[;"'\s{])(?:background(?:-color|-image)?|color)\s*:/i.test(html);
export const PAPEL_ESCURO = { fundo: "#1d1e26", texto: "#e4e5ec" };
