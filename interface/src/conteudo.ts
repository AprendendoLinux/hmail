import DOMPurify from "dompurify";
import type { Corpo, Parte } from "./api";
import { escapar } from "./citacao";
import { tr } from "./idioma";

/**
 * O HTML do e-mail é tratado como hostil, em três camadas: DOMPurify tira o que é ativo;
 * o iframe não tem permissão para rodar scripts nem enviar formulários; e a CSP dele só
 * deixa carregar imagens pelo próprio Hmail. Imagens de fora esperam a pessoa pedir.
 */
function preparar(html: string, id: number, partes: Parte[], imagens: boolean) {
  let bloqueadas = 0;
  const cid = new Map(partes.filter((p) => p.cid).map((p) => [p.cid!, `${location.origin}/api/mensagens/${id}/partes/${p.n}`]));
  const trocar = (u: string): string | null => {
    u = u.trim();
    if (/^cid:/i.test(u)) { let c = u.slice(4); try { c = decodeURIComponent(c); } catch { /* fica como veio */ } return cid.get(c) ?? null; }
    if (/^data:image\/(png|jpe?g|gif|webp);/i.test(u)) return u;
    if (u.startsWith("//")) u = "https:" + u;
    if (/^https?:\/\//i.test(u)) {
      if (imagens) return `${location.origin}/api/imagem?u=${encodeURIComponent(u)}`;
      bloqueadas++;
    }
    return null;
  };
  // "u\\72l(" também é "url(" em CSS. Só letras são decodificadas: decodificar "<" abriria outra brecha.
  const letras = (t: string) => t.replace(/\\(?:0000([46][1-9a-f]|[57][0-9a])\s?|0{0,3}([46][1-9a-f]|[57][0-9a])(?![0-9a-f])\s?|([g-z]))/gi, (_, a, b, l) => l ?? String.fromCharCode(parseInt(a ?? b, 16)));
  const css = (t: string) => letras(t).replace(/@import[^;]*;?/gi, "").replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_, _a, u) => { const n = trocar(u); return n ? `url("${n.replace(/["\\\n]/g, encodeURIComponent)}")` : "none"; });
  const p = DOMPurify();
  p.addHook("uponSanitizeElement", (n, d) => { if (d.tagName === "style" && n.textContent) n.textContent = css(n.textContent); });
  p.addHook("afterSanitizeAttributes", (n) => {
    if (!(n instanceof Element)) return;
    for (const a of ["src", "background", "poster"]) if (n.hasAttribute(a)) { const v = trocar(n.getAttribute(a)!); if (v) n.setAttribute(a, v); else n.removeAttribute(a); }
    if (n.hasAttribute("style")) n.setAttribute("style", css(n.getAttribute("style")!));
    n.removeAttribute("srcset");
    if (n.tagName === "A" || n.tagName === "AREA") {
      const h = n.getAttribute("href") ?? "";
      if (/^(https?:|mailto:|tel:)/i.test(h.trim())) { n.setAttribute("target", "_blank"); n.setAttribute("rel", "noopener noreferrer"); if (!n.getAttribute("title")) n.setAttribute("title", h); }
      else n.removeAttribute("href");
    }
  });
  const limpo = p.sanitize(html, { WHOLE_DOCUMENT: true, FORCE_BODY: false, ADD_TAGS: ["style", "center", "font"], ADD_ATTR: ["target", "background", "bgcolor"],
    FORBID_TAGS: ["form", "input", "button", "select", "textarea", "meta", "link", "base", "iframe", "object", "embed", "svg", "math", "video", "audio", "source", "title", "template"], ALLOW_UNKNOWN_PROTOCOLS: true });
  return { limpo: recolherCitacao(limpo), bloqueadas };
}

/** O trecho citado no fim vira "•••". O encaminhado fica à mostra. */
function recolherCitacao(html: string) {
  const d = new DOMParser().parseFromString(html, "text/html");
  const q = [...d.querySelectorAll("div.gmail_quote, div.hmail_quote, blockquote[type=cite]")].find((x) => !x.parentElement?.closest("blockquote, .gmail_quote, .hmail_quote"));
  if (!q || /^\s*-{5,}/.test(q.textContent ?? "")) return html;
  const antes = d.createRange(); antes.setStart(d.body, 0); antes.setEndBefore(q);
  if (!antes.toString().trim() && !antes.cloneContents().querySelector("img")) return html;
  const x = d.createElement("details"), s = d.createElement("summary"); s.title = tr("Mostrar conteúdo cortado"); s.textContent = "•••";
  q.replaceWith(x); x.append(s, q);
  return d.documentElement.outerHTML;
}

/** Texto puro: links clicáveis e o trecho citado no fim recolhido. */
function textoEmHTML(t: string) {
  const link = (s: string) => escapar(s).replace(/\bhttps?:\/\/[^\s<>]+[^\s<>.,;:!?)\]'"]/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
  const ls = t.replace(/\r\n?/g, "\n").trimEnd().split("\n");
  let f = ls.length;
  while (f > 0 && (/^\s*>/.test(ls[f - 1]) || !ls[f - 1].trim())) f--;
  const temCitacao = ls.slice(f).some((l) => /^\s*>/.test(l));
  if (temCitacao && f > 0 && /(escreveu|wrote):\s*$/.test(ls[f - 1])) f--;
  const cita = temCitacao && f > 0 ? ls.slice(f).join("\n") : "";
  return `<div class="tx">${link((cita ? ls.slice(0, f) : ls).join("\n").trimEnd())}</div>` + (cita ? `<details><summary title="${tr("Mostrar o texto citado")}">•••</summary><div class="tx cit">${link(cita)}</div></details>` : "");
}

export const permitidos = () => new Set<string>(JSON.parse(localStorage.getItem("hmail.imagens") ?? "[]"));
/** Mensagens cujas imagens a pessoa mandou exibir nesta visita. */
export const exibidas = new Set<number>();
/** Se as imagens de fora desta mensagem aparecem sem perguntar. No spam, só pedindo na própria mensagem. */
export const mostraImagens = (id: number, remetente: string, spam: boolean, sempre: boolean) => exibidas.has(id) || (!spam && (sempre || permitidos().has(remetente)));

/** O corpo pronto para mostrar, seja HTML ou texto, e quantas imagens de fora ficaram bloqueadas. */
export function corpoLimpo(corpo: Corpo, id: number, imagens: boolean) {
  const r = corpo.html.trim() ? preparar(corpo.html, id, corpo.partes, imagens) : { limpo: textoEmHTML(corpo.texto || tr("(mensagem sem texto)")), bloqueadas: 0 };
  // O corpo do e-mail vira um bloco, para manter a cor de fundo e o estilo dele.
  const html = r.limpo.replace(/<\/?(html|head|body)\b[^>]*>/gi, (t) => (/^<body/i.test(t) ? t.replace(/^<body/i, "<div data-corpo") : /^<\/body/i.test(t) ? "</div>" : ""));
  return { html, bloqueadas: r.bloqueadas };
}
