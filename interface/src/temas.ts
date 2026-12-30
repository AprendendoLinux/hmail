import type { Visual } from "./api";

export type Hora = "manha" | "dia" | "tarde" | "noite";
/**
 * Os temas do Gmail, refeitos para o Hmail: os nomes seguem os dele, e os desenhos são nossos
 * (ferramentas/temas.py). `letra` é a cor do menu e do topo; `cor`, a dos botões e links.
 */
export interface TemaPronto { id: string; nome: string; grupo: "cores" | "desenhos" | "fotos"; texto: "claro" | "escuro"; letra: "clara" | "escura"; cor: string; fundo?: string; horas?: boolean; arquivo?: string }

const cor = (id: string, nome: string, letra: "clara" | "escura", c: string, fundo: string, texto: "claro" | "escuro" = "claro"): TemaPronto => ({ id, nome, grupo: "cores", texto, letra, cor: c, fundo });
const desenho = (id: string, nome: string, c: string, x: Partial<TemaPronto> = {}): TemaPronto => ({ id, nome, grupo: "desenhos", texto: "claro", letra: "clara", cor: c, arquivo: id + ".svg", ...x });
const foto = (id: string, nome: string, c: string): TemaPronto => ({ id, nome, grupo: "fotos", texto: "claro", letra: "clara", cor: c, arquivo: id + ".webp" });

export const TEMAS: TemaPronto[] = [
  foto("aurora", "Aurora boreal", "#1f7a4d"), foto("cachoeira", "Cachoeira", "#2f7a3a"), foto("iguacu", "Cataratas", "#1f5fa8"), foto("dunas", "Dunas", "#a8521c"), foto("cidade", "Cidade ao anoitecer", "#2c5a94"), foto("baia", "Baía à noite", "#1c5c9c"), foto("floresta", "Floresta", "#2f6b57"), foto("inverno", "Pinheiros de inverno", "#5a45a8"), foto("outono", "Folhas de outono", "#a63c14"), foto("ondas", "Ondas", "#0f6573"), foto("tulipas", "Tulipas", "#c01f35"), foto("terra", "Terra vista do espaço", "#2b5f9e"), foto("via-lactea", "Via Láctea", "#3a4fa8"),
  cor("classico", "Clássico", "escura", "#1a53c5", "#c3d9ff"),
  cor("azul", "Azul novo", "clara", "#0b5cad", "#0b5cad"),
  cor("banho-frio", "Banho frio", "escura", "#0f6a94", "linear-gradient(#d6edf9, #8fc6e4)"),
  cor("aco", "Aço", "clara", "#475766", "linear-gradient(#5f6b78, #3a444f)"),
  cor("minimalista", "Minimalista", "escura", "#444746", "#fff"),
  cor("ceu-verde", "Céu verde", "escura", "#3c7a1e", "linear-gradient(#e2f4cd, #a9d98b)"),
  cor("chiclete", "Chiclete", "escura", "#c2185b", "linear-gradient(#ffb3d6, #f985ba)"),
  cor("cerejeira", "Flor de cerejeira", "escura", "#a82c5a", "linear-gradient(#fdeaf0, #f7bfd1)"),
  cor("sombra-da-noite", "Sombra da noite", "clara", "#6a4fc4", "linear-gradient(#2f2557, #17122e)", "escuro"),
  cor("marina", "Marina", "clara", "#11607f", "linear-gradient(#0c3552, #19637f)"),
  cor("crepusculo", "Crepúsculo", "clara", "#6a4470", "linear-gradient(#2f2c55, #6a4470, #8a5169)"),
  cor("por-do-sol", "Pôr do sol", "clara", "#a8401f", "linear-gradient(#5b1f4e, #a5333a, #b5531d)"),
  cor("prateado", "Contorno prateado", "escura", "#4b5b70", "linear-gradient(#f6f8fa, #c6ced8)"),
  cor("alto-contraste", "Alto contraste", "clara", "#ffe45c", "#000", "escuro"),
  cor("brilhante", "Brilhante", "clara", "#2f5fd0", "linear-gradient(#4a505a, #1b1e23 48%, #0e1013 50%, #2b3038)"),
  cor("terminal", "Terminal", "clara", "#3dff7c", "#000", "escuro"),
  desenho("praia", "Praia", "#0f7395", { horas: true }), desenho("montanhas", "Montanhas", "#2f638a", { horas: true }), desenho("arvore", "Árvore", "#3c7a2c", { horas: true }), desenho("cha", "Casa de chá", "#8f3f2e", { horas: true }), desenho("onibus", "Ponto de ônibus", "#a8322b", { horas: true }),
  desenho("escrivaninha", "Escrivaninha", "#8a5528"), desenho("seixos", "Seixos", "#4f5b62"), desenho("oceano", "Oceano de verão", "#0c6a9c"), desenho("fantasia", "Fantasia", "#7a3fa0"), desenho("grafite", "Grafite", "#b34700"), desenho("planetas", "Planetas", "#5a55c9", { texto: "escuro" }),
  desenho("bichinhos", "Bichinhos", "#2f7a3d", { letra: "escura" }), desenho("doces", "Doces", "#c2255c", { letra: "escura" }), desenho("ninja", "Ninja", "#a3263a"),
];
export const GRUPOS: [TemaPronto["grupo"], string][] = [["fotos", "Paisagens"], ["desenhos", "Ilustrados"], ["cores", "Cores"]];

export const temaDe = (fundo: string) => TEMAS.find((t) => t.id === fundo);
export const horaAgora = (h = new Date().getHours()): Hora => (h < 5 || h >= 19 ? "noite" : h < 9 ? "manha" : h < 17 ? "dia" : "tarde");
/** O que vai no `background` do tema. Na escolha, os que mudam com a hora aparecem como de dia. */
export function pintura(fundo: string, hora: Hora, pequena = false) {
  if (fundo.startsWith("foto:")) return { imagem: "/api/fundos/" + fundo.slice(5) };
  const t = temaDe(fundo);
  if (!t) return {};
  if (!t.arquivo) return { cor: t.fundo };
  const a = t.horas ? t.arquivo.replace(".", `-${hora}.`) : t.arquivo;
  return { imagem: "/temas/" + (pequena ? a.replace(/\.\w+$/, "-mini.webp") : a) };
}
/** Só vale o que existe: um tema de uma versão mais nova, por exemplo, não deixa a tela sem fundo. */
export const fundoValido = (v?: Visual) => (v && (v.fundo.startsWith("foto:") || temaDe(v.fundo)) ? v.fundo : "");
export const nomeDoTema = (tema: string, v: Visual) => fundoValido(v) ? temaDe(v.fundo)?.nome ?? "Minha foto" : tema === "escuro" ? "Escuro" : tema === "auto" ? "Automático" : "Padrão";
