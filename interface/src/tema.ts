import { useSyncExternalStore } from "react";
import type { Visual } from "./api";
import { fundoValido, temaDe } from "./temas";

export type Tema = "claro" | "escuro" | "auto";
const sistema = matchMedia("(prefers-color-scheme: dark)");
const ouvintes = new Set<() => void>();
const escuro = () => document.documentElement.dataset.tema === "escuro";

export function aplicarTema(t?: Tema, v?: Visual) {
  if (t) localStorage.setItem("hmail.tema", t);
  const q = t ?? localStorage.getItem("hmail.tema"), e = q === "escuro" || (q === "auto" && sistema.matches), raiz = document.documentElement;
  if (escuro() !== e) { raiz.dataset.tema = e ? "escuro" : "claro"; ouvintes.forEach((f) => f()); }
  if (v) {
    const fundo = fundoValido(v), p = temaDe(fundo);
    if (fundo) { raiz.dataset.fundo = p?.id ?? "foto"; raiz.dataset.letra = p?.letra ?? "clara"; raiz.dataset.grupo = p?.grupo ?? "fotos"; raiz.style.setProperty("--a", p?.cor ?? "#3b46c4"); }
    else { for (const x of ["fundo", "letra", "grupo"]) delete raiz.dataset[x]; raiz.style.removeProperty("--a"); }
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", e ? "#111111" : "#f6f7fc");
}
sistema.addEventListener("change", () => aplicarTema());
export const useEscuro = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, escuro);
