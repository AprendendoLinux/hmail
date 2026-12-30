import type { Visual } from "./api";
import { tr } from "./idioma";

export type Hora = "manha" | "dia" | "tarde" | "noite";
/**
 * Os temas. Os desenhos são nossos
 * (ferramentas/temas.py). `letra` é a cor do menu e do topo; `cor`, a dos botões e links.
 */
export interface TemaPronto { id: string; nome: string; grupo: "cores" | "desenhos" | "fotos"; texto: "claro" | "escuro"; letra: "clara" | "escura"; cor: string; fundo?: string; horas?: boolean; arquivo?: string }

const cor = (id: string, nome: string, letra: "clara" | "escura", c: string, fundo: string, texto: "claro" | "escuro" = "claro"): TemaPronto => ({ id, nome, grupo: "cores", texto, letra, cor: c, fundo });
const desenho = (id: string, nome: string, c: string, x: Partial<TemaPronto> = {}): TemaPronto => ({ id, nome, grupo: "desenhos", texto: "claro", letra: "clara", cor: c, arquivo: id + ".svg", ...x });
const foto = (id: string, nome: string, c: string): TemaPronto => ({ id, nome, grupo: "fotos", texto: "claro", letra: "clara", cor: c, arquivo: id + ".webp" });

export const TEMAS: TemaPronto[] = [
  foto("aurora", tr("Aurora boreal"), "#1f7a4d"), foto("cachoeira", tr("Cachoeira"), "#2f7a3a"), foto("iguacu", tr("Cataratas"), "#1f5fa8"), foto("dunas", tr("Dunas"), "#a8521c"), foto("cidade", tr("Cidade ao anoitecer"), "#2c5a94"), foto("baia", tr("Baía à noite"), "#1c5c9c"), foto("floresta", tr("Floresta"), "#2f6b57"), foto("inverno", tr("Pinheiros de inverno"), "#5a45a8"), foto("outono", tr("Folhas de outono"), "#a63c14"), foto("ondas", tr("Ondas"), "#0f6573"), foto("tulipas", tr("Tulipas"), "#c01f35"), foto("terra", tr("Terra vista do espaço"), "#2b5f9e"), foto("via-lactea", tr("Via Láctea"), "#3a4fa8"),
  cor("classico", tr("Clássico"), "escura", "#1a53c5", "#c3d9ff"),
  cor("azul", tr("Azul novo"), "clara", "#0b5cad", "#0b5cad"),
  cor("banho-frio", tr("Banho frio"), "escura", "#0f6a94", "linear-gradient(#d6edf9, #8fc6e4)"),
  cor("aco", tr("Aço"), "clara", "#475766", "linear-gradient(#5f6b78, #3a444f)"),
  cor("minimalista", tr("Minimalista"), "escura", "#444746", "#fff"),
  cor("ceu-verde", tr("Céu verde"), "escura", "#3c7a1e", "linear-gradient(#e2f4cd, #a9d98b)"),
  cor("chiclete", tr("Chiclete"), "escura", "#c2185b", "linear-gradient(#ffb3d6, #f985ba)"),
  cor("cerejeira", tr("Flor de cerejeira"), "escura", "#a82c5a", "linear-gradient(#fdeaf0, #f7bfd1)"),
  cor("sombra-da-noite", tr("Sombra da noite"), "clara", "#6a4fc4", "linear-gradient(#2f2557, #17122e)", "escuro"),
  cor("marina", tr("Marina"), "clara", "#11607f", "linear-gradient(#0c3552, #19637f)"),
  cor("crepusculo", tr("Crepúsculo"), "clara", "#6a4470", "linear-gradient(#2f2c55, #6a4470, #8a5169)"),
  cor("por-do-sol", tr("Pôr do sol"), "clara", "#a8401f", "linear-gradient(#5b1f4e, #a5333a, #b5531d)"),
  cor("prateado", tr("Contorno prateado"), "escura", "#4b5b70", "linear-gradient(#f6f8fa, #c6ced8)"),
  cor("alto-contraste", tr("Alto contraste"), "clara", "#ffe45c", "#000", "escuro"),
  cor("brilhante", tr("Brilhante"), "clara", "#2f5fd0", "linear-gradient(#4a505a, #1b1e23 48%, #0e1013 50%, #2b3038)"),
  cor("terminal", tr("Terminal"), "clara", "#3dff7c", "#000", "escuro"),
  desenho("praia", tr("Praia"), "#0f7395", { horas: true }), desenho("montanhas", tr("Montanhas"), "#2f638a", { horas: true }), desenho("arvore", tr("Árvore"), "#3c7a2c", { horas: true }), desenho("cha", tr("Casa de chá"), "#8f3f2e", { horas: true }), desenho("onibus", tr("Ponto de ônibus"), "#a8322b", { horas: true }),
  desenho("escrivaninha", tr("Escrivaninha"), "#8a5528"), desenho("seixos", tr("Seixos"), "#4f5b62"), desenho("oceano", tr("Oceano de verão"), "#0c6a9c"), desenho("fantasia", tr("Fantasia"), "#7a3fa0"), desenho("grafite", tr("Grafite"), "#b34700"), desenho("planetas", tr("Planetas"), "#5a55c9", { texto: "escuro" }),
  desenho("bichinhos", tr("Bichinhos"), "#2f7a3d", { letra: "escura" }), desenho("doces", tr("Doces"), "#c2255c", { letra: "escura" }), desenho("ninja", tr("Ninja"), "#a3263a"),
];
export const GRUPOS: [TemaPronto["grupo"], string][] = [["fotos", tr("Paisagens")], ["desenhos", tr("Ilustrados")], ["cores", tr("Cores")]];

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
export const nomeDoTema = (tema: string, v: Visual) => fundoValido(v) ? temaDe(v.fundo)?.nome ?? tr("Minha foto") : tema === "escuro" ? tr("Escuro") : tema === "auto" ? tr("Automático") : tr("Padrão");
