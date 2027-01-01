import type { Nota } from "./notas";
import { tr } from "./idioma";

const MARCAS: Record<string, string> = { B: "b", STRONG: "b", I: "i", EM: "i", U: "u", S: "s", STRIKE: "s", H1: "h1", H2: "h2", DIV: "div", P: "div", LI: "div", TR: "div" };
const FORA = /^(SCRIPT|STYLE|HEAD|TEMPLATE|IFRAME|OBJECT|SVG|MATH|NOSCRIPT|TEXTAREA|TITLE|SELECT)$/i;
const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Deixa só a formatação que as notas têm, como o servidor faz. Nada colado chega à tela de outro jeito. */
export function limpar(html: string) {
  const andar = (n: Node, fundo: number): string => {
    if (n.nodeType === 3) return escapar(n.nodeValue!.replace(/\u200b/g, ""));
    if (n.nodeType !== 1 && n.nodeType !== 9 || n.nodeType === 1 && FORA.test(n.nodeName)) return "";
    if (n.nodeName === "BR") return "<br>";
    const t = fundo < 60 ? MARCAS[n.nodeName] : "", d = [...n.childNodes].map((f) => andar(f, fundo + 1)).join("");
    return t ? `<${t}>${d}</${t}>` : d;
  };
  return andar(new DOMParser().parseFromString(html, "text/html").body, 0).trim();
}
export const deTexto = (t: string) => t.replace(/\r/g, "").split("\n").map((l) => `<div>${escapar(l) || "<br>"}</div>`).join("");
/** As linhas de uma nota, sem a formatação. */
export function linhas(html: string) {
  const d = new DOMParser().parseFromString(html.replace(/<(div|h1|h2)>/g, "\n$&").replace(/<br>/g, "\n"), "text/html");
  return d.body.textContent!.replace(/\u00a0/g, " ").replace(/\n{2,}/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);
}
export const linksDe = (n: Nota) => [...new Set((n.titulo + "\n" + (n.lista ? n.itens.map((i) => i.texto).join("\n") : linhas(n.texto).join("\n"))).match(/\bhttps?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g) ?? [])];

export const semAcento = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const textoDaNota = (n: Nota) => semAcento([n.titulo, n.lista ? n.itens.map((i) => i.texto).join("\n") : linhas(n.texto).join("\n"), n.assunto].join("\n"));

export const CORES: [string, string][] = [["", tr("Padrão")], ["coral", tr("Coral")], ["pessego", tr("Pêssego")], ["areia", tr("Areia")], ["menta", tr("Menta")], ["salvia", tr("Sálvia")], ["nevoa", tr("Névoa")], ["tempestade", tr("Tempestade")], ["crepusculo", tr("Crepúsculo")], ["flor", tr("Flor")], ["argila", tr("Argila")], ["giz", tr("Giz")]];
export const FUNDOS: [string, string][] = [["", tr("Sem imagem")], ["mercado", tr("Mercado")], ["comida", tr("Comida")], ["musica", tr("Música")], ["receitas", tr("Receitas")], ["estudo", tr("Estudo")], ["lugares", tr("Lugares")], ["viagem", tr("Viagem")], ["video", tr("Vídeo")], ["festa", tr("Festa")]];
