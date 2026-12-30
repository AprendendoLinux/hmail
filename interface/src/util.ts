import { useEffect, useRef, useState } from "react";
import { incluiDescarte } from "./consulta";
import { souEu } from "./avatares";
import type { Etiqueta, Pasta, Pessoa } from "./api";

const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const diaMes = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" });
const curta = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
const longa = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Como no Gmail: hora se for hoje, "25 de dez." no mesmo ano, senão a data. */
export function dataLista(iso: string) {
  const d = new Date(iso), h = new Date();
  if (d.toDateString() === h.toDateString()) return hora.format(d);
  if (d.getFullYear() === h.getFullYear()) return diaMes.format(d);
  return curta.format(d);
}
export const dataCompleta = (iso: string) => longa.format(new Date(iso));
export function dataMensagem(iso: string) {
  const min = Math.round((Date.now() - +new Date(iso)) / 60000);
  const rel = min < 1 ? "agora" : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.floor(min / 60)} h` : min < 14400 ? `há ${Math.floor(min / 1440)} ${min < 2880 ? "dia" : "dias"}` : "";
  return dataCompleta(iso) + (rel ? ` (${rel})` : "");
}

const horaMarcada = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const horaMarcadaLonga = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const marcadaCurta = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
/** "ter., 29 de dez., 08:00"; em outro ano, com o ano. */
export const dataProgramada = (d: Date) => (d.getFullYear() === new Date().getFullYear() ? horaMarcada : horaMarcadaLonga).format(d);
export function dataProgramadaCurta(iso: string) { const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? "hoje, " + hora.format(d) : d.getFullYear() === new Date().getFullYear() ? marcadaCurta.format(d) : `${curta.format(d)} ${hora.format(d)}`; }

export function tamanho(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1048576).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

export const FUSO = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);

export const nomeDe = (p: Pessoa, eu: string) => (p.email === eu || souEu(p.email) ? "eu" : p.nome || p.email.split("@")[0] || "(sem remetente)");
export const primeiroNome = (n: string) => n.split(/\s+/)[0];

/** Cor estável por pessoa, para o círculo com a inicial. */
export function corPessoa(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `oklch(0.53 0.13 ${(h % 24) * 15})`;
}

export const nomesPapel: Record<string, string> = {
  entrada: "Caixa de entrada", enviados: "Enviados", rascunhos: "Rascunhos", programados: "Programados", spam: "Spam", lixeira: "Lixeira", arquivo: "Arquivo",
};
export const rotulo = (p: Etiqueta | Pasta) => nomesPapel[p.papel] ?? p.nome;
export const CORES = ["", "cinza", "vermelho", "laranja", "amarelo", "verde", "turquesa", "azul", "roxo", "rosa", "marrom"];

export type Rota = { tela: "correio"; visao: string; busca: string; pagina: number; conversa: number } | { tela: "contatos" } | { tela: "configuracoes"; aba: Aba };
export type Aba = "geral" | "caixa" | "perfil" | "filtros";

export function lerRota(): Rota {
  const [caminho, q] = location.hash.slice(1).split("?");
  const p = caminho.split("/").filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (p[0] === "contatos") return { tela: "contatos" };
  if (p[0] === "configuracoes") return { tela: "configuracoes", aba: p[1] === "filtros" || p[1] === "perfil" || p[1] === "caixa" ? p[1] : "geral" };
  const pagina = Math.max(1, Number(new URLSearchParams(q).get("p")) || 1);
  if (p[0] === "marcador") return { tela: "correio", visao: "marcador:" + p[1], busca: "", pagina, conversa: Number(p[2]) || 0 };
  if (p[0] === "busca") return { tela: "correio", visao: incluiDescarte(p[1] ?? "") ? "qualquer" : "todos", busca: p[1] ?? "", pagina, conversa: Number(p[2]) || 0 };
  const v = ["entrada", "estrela", "importante", "enviados", "rascunhos", "programados", "todos", "spam", "lixeira"].includes(p[0]) ? p[0] : "entrada";
  return { tela: "correio", visao: v, busca: "", pagina, conversa: Number(p[1]) || 0 };
}
export function linkRota(visao: string, busca = "", pagina = 1, conversa = 0) {
  let h = busca ? "#busca/" + encodeURIComponent(busca) : "#" + visao.replace(":", "/");
  if (conversa) h += "/" + conversa;
  return pagina > 1 ? `${h}?p=${pagina}` : h;
}
export function useRota() {
  const [r, setR] = useState(lerRota);
  useEffect(() => {
    const f = () => setR(lerRota());
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  return r;
}

export function useCelular() {
  const [c, setC] = useState(() => matchMedia("(max-width: 860px)").matches);
  useEffect(() => { const m = matchMedia("(max-width: 860px)"), f = () => setC(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  return c;
}

/** Fecha menus ao clicar fora ou apertar Esc. */
export function useFora<T extends HTMLElement>(aberto: boolean, fechar: () => void) {
  const ref = useRef<T>(null);
  const f = useRef(fechar);
  f.current = fechar;
  useEffect(() => {
    if (!aberto) return;
    const clique = (e: Event) => { if (!ref.current?.contains(e.target as Node)) f.current(); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); f.current(); } };
    document.addEventListener("pointerdown", clique);
    document.addEventListener("keydown", tecla, true);
    return () => { document.removeEventListener("pointerdown", clique); document.removeEventListener("keydown", tecla, true); };
  }, [aberto]);
  return ref;
}
