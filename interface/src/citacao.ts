import DOMPurify from "dompurify";
import type { Mensagem, Pessoa } from "./api";
import { alemao, ingles, tr, local } from "./idioma";

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
export const escapar = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const textoParaHTML = (t: string) => t.replace(/\r\n?/g, "\n").split("\n").map((l) => `<div>${escapar(l).replace(/ {2}/g, " &nbsp;") || "<br>"}</div>`).join("");

function peso(sel: string) {
  const s = sel.replace(/:not\(([^)]*)\)/g, " $1 "), n = (r: RegExp) => s.match(r)?.length ?? 0;
  return n(/#[\w-]+/g) * 10000 + n(/\.[\w-]+|\[[^\]]*\]|(?<!:):[\w-]+/g) * 100 + n(/(?:^|[\s>+~])[a-z][\w-]*/gi);
}

/** Passa as regras de <style> para cada elemento: soltas, elas mudariam também o texto que a pessoa escreve. */
function embutirEstilos(doc: Document) {
  const es = [...doc.querySelectorAll("style")], css = es.map((e) => e.textContent ?? "").join("\n").replace(/<!--|-->/g, "");
  es.forEach((e) => e.remove());
  if (!css.trim()) return;
  const folha = new CSSStyleSheet();
  try { folha.replaceSync(css.replace(/@import[^;]*;?/gi, "")); } catch { return; }
  const regras: { sel: string; peso: number; estilo: CSSStyleDeclaration }[] = [];
  for (const r of folha.cssRules) if (r instanceof CSSStyleRule) for (const sel of r.selectorText.split(/,(?![^(]*\))/)) regras.push({ sel, peso: peso(sel), estilo: r.style });
  if (regras.length > 4000) return;
  const valores = new Map<HTMLElement, Map<string, [string, string]>>();
  const por = (el: HTMLElement, e: CSSStyleDeclaration) => {
    const v = valores.get(el) ?? new Map<string, [string, string]>();
    valores.set(el, v);
    for (const p of e) { const pri = e.getPropertyPriority(p); if (pri || !v.get(p)?.[1]) v.set(p, [e.getPropertyValue(p), pri]); }
  };
  for (const r of regras.sort((a, b) => a.peso - b.peso)) {
    let els: Iterable<HTMLElement> = [];
    try { els = doc.querySelectorAll<HTMLElement>(r.sel); } catch { /* seletor que o navegador não conhece */ }
    for (const el of els) if (el.style) por(el, r.estilo);
  }
  for (const [el, v] of valores) {
    por(el, el.style);
    for (const [p, [x]] of v) el.style.setProperty(p, x);
  }
}

/**
 * Prepara o HTML de uma mensagem para o editor. Imagens de fora só aparecem se a pessoa já
 * as aceitou; o endereço original fica guardado e o servidor o devolve na hora de enviar.
 */
export function paraEditor(html: string, cids: Record<string, string>, imagens: boolean): string {
  const limpo = DOMPurify().sanitize(html, { WHOLE_DOCUMENT: true, ADD_TAGS: ["style", "center", "font"], ADD_ATTR: ["background", "bgcolor", "target"], ALLOW_UNKNOWN_PROTOCOLS: true,
    FORBID_TAGS: ["form", "input", "button", "select", "textarea", "meta", "link", "base", "iframe", "object", "embed", "svg", "math", "video", "audio", "source", "title"], FORBID_ATTR: ["id", "srcset", "contenteditable"] });
  const doc = new DOMParser().parseFromString(limpo, "text/html");
  embutirEstilos(doc);
  for (const i of doc.querySelectorAll("img")) {
    let u = (i.getAttribute("src") ?? "").trim();
    if (/^cid:/i.test(u)) { u = u.slice(4); try { u = decodeURIComponent(u); } catch { /* fica como veio */ } if (cids[u]) i.src = "/api/anexos/" + cids[u]; else i.remove(); }
    else if (/^(https?:)?\/\//i.test(u)) {
      if (u.startsWith("//")) u = "https:" + u;
      i.setAttribute("data-hmail-src", u);
      i.setAttribute("src", imagens ? "/api/imagem?u=" + encodeURIComponent(u) : PIXEL);
    } else if (!/^data:image\//i.test(u) && !/^\/api\/anexos\//.test(u)) i.remove();
  }
  for (const a of doc.querySelectorAll("a[href], area[href]")) if (!/^(https?:|mailto:|tel:)/i.test(a.getAttribute("href")!.trim())) a.removeAttribute("href");
  const meu = doc.body.querySelector<HTMLElement>(":scope > .hmail_msg");
  if (meu) return meu.innerHTML;
  if (doc.body.getAttribute("style") || doc.body.getAttribute("bgcolor")) {
    const d = doc.createElement("div");
    d.setAttribute("style", doc.body.getAttribute("style") ?? "");
    if (doc.body.getAttribute("bgcolor")) d.style.backgroundColor ||= doc.body.getAttribute("bgcolor")!;
    d.append(...doc.body.childNodes);
    return d.outerHTML;
  }
  return doc.body.innerHTML;
}

/** Num rascunho reaberto, separa o que a pessoa escreveu do texto citado no fim. */
export function separarCitacao(html: string): [string, string] {
  const b = new DOMParser().parseFromString(html, "text/html").body, u = b.lastElementChild;
  if (!u?.matches("div.hmail_quote, div.gmail_quote")) return [html, ""];
  u.remove();
  return [b.innerHTML, u.outerHTML];
}
export function semCitacao(html: string) {
  const b = new DOMParser().parseFromString(html, "text/html").body;
  b.querySelectorAll(":scope > .hmail_quote").forEach((x) => x.remove());
  return b.innerHTML;
}
export function textoDe(html: string): string {
  const b = new DOMParser().parseFromString(html, "text/html").body, ls: string[] = [""];
  const nova = () => { if (ls[ls.length - 1]) ls.push(""); };
  const andar = (n: Node) => {
    if (n.nodeType === 3) { ls[ls.length - 1] += n.textContent!.replace(/[\s\u200b]+/g, " "); return; }
    if (!(n instanceof Element)) return;
    if (n.tagName === "BR") { ls.push(""); return; }
    const bloco = /^(DIV|P|LI|UL|OL|TR|TABLE|BLOCKQUOTE|H[1-6]|PRE)$/.test(n.tagName), i = ls.length;
    if (bloco) nova();
    if (n.tagName === "LI") ls[ls.length - 1] += "- ";
    n.childNodes.forEach(andar);
    if (bloco) nova();
    if (n.matches("blockquote[class*=quote]")) for (let k = i; k < ls.length - 1; k++) ls[k] = (ls[k].startsWith(">") ? ">" : "> ") + ls[k];
  };
  b.childNodes.forEach(andar);
  return ls.map((l) => l.trimEnd()).join("\n").trimEnd();
}

const partes = new Intl.DateTimeFormat(local, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: ingles ? "numeric" : "2-digit", minute: "2-digit" });
/** "seg., 28 de dez. de 2026 às 10:30". */
export function dataCitacao(iso: string) {
  const p = Object.fromEntries(partes.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  if (alemao) return `${p.weekday.replace(/\.?$/, ".")}, ${p.day}. ${p.month} ${p.year} um ${p.hour}:${p.minute} Uhr`;
  if (ingles) return `${p.weekday}, ${p.month} ${p.day}, ${p.year} at ${p.hour}:${p.minute} ${p.dayPeriod}`;
  return `${p.weekday}, ${p.day} de ${p.month} de ${p.year} às ${p.hour}:${p.minute}`;
}
const ender = (p: Pessoa) => `${p.nome ? escapar(p.nome) + " " : ""}&lt;<a href="mailto:${escapar(p.email)}">${escapar(p.email)}</a>&gt;`;

export function citarResposta(m: Mensagem, corpo: string) {
  return `<div class="hmail_quote gmail_quote"><div dir="ltr" class="gmail_attr">${tr`Em ${dataCitacao(m.data)}, ${ender(m.de)} escreveu:`}<br></div>`
    + `<blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex">${corpo}</blockquote></div>`;
}
export function citarEncaminhada(m: Mensagem, corpo: string) {
  return `<div class="hmail_quote gmail_quote"><div dir="ltr" class="gmail_attr">---------- ${tr("Mensagem encaminhada")} ---------<br>${tr("De:")} ${m.de.nome ? `<strong>${escapar(m.de.nome)}</strong> ` : ""}&lt;<a href="mailto:${escapar(m.de.email)}">${escapar(m.de.email)}</a>&gt;<br>`
    + `${tr("Data:")} ${dataCitacao(m.data)}<br>${tr("Assunto:")} ${escapar(m.assunto)}<br>${tr("Para:")} ${m.para.map(ender).join(", ")}<br>${m.cc.length ? `${tr("Cc:")} ${m.cc.map(ender).join(", ")}<br>` : ""}</div><br><br>${corpo}</div>`;
}
export const blocoAssinatura = (html: string) => `<div class="hmail_signature gmail_signature" data-assinatura="1"><span class="gmail_signature_prefix">-- </span><br>${html}</div>`;
