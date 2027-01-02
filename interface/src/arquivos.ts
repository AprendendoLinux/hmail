import DOMPurify from "dompurify";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { escapar } from "./citacao";
import { idioma, tr, local } from "./idioma";

/** Um anexo que se pode ver: de uma mensagem ou de uma que está sendo escrita. */
export interface Arquivo { url: string; nome: string; tipo?: string; tamanho?: number }
export type Forma = "imagem" | "pdf" | "texto" | "tabela" | "word" | "planilha" | "video" | "audio" | "";

const EXT: [RegExp, Forma][] = [
  [/^(png|jpe?g|jfif|gif|webp|bmp|ico|svg)$/, "imagem"], [/^pdf$/, "pdf"], [/^(csv|tsv)$/, "tabela"], [/^docx$/, "word"], [/^xls[xm]$/, "planilha"],
  [/^(mp4|m4v|mov|webm)$/, "video"], [/^(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/, "audio"],
  [/^(txt|log|md|json|xml|ya?ml|ini|conf|cfg|sql|js|ts|css|html?|py|php|sh|go|c|h|cpp|java|rsc|ics|vcf|eml|srt)$/, "texto"],
];
const TIPOS: [RegExp, Forma][] = [
  [/^image\/(png|jpeg|gif|webp|bmp|svg\+xml)$/, "imagem"], [/^application\/pdf$/, "pdf"], [/^text\/csv$/, "tabela"], [/wordprocessingml\.document$/, "word"], [/spreadsheetml\.sheet$/, "planilha"],
  [/^video\/(mp4|webm)$/, "video"], [/^audio\//, "audio"], [/^text\//, "texto"],
];
const extensao = (nome: string) => nome.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
/** Vale a extensão; sem uma conhecida, o tipo que veio na mensagem. */
export const forma = (a: Arquivo): Forma => EXT.find(([r]) => r.test(extensao(a.nome)))?.[1] ?? TIPOS.find(([r]) => r.test(a.tipo ?? ""))?.[1] ?? "";
export const paraBaixar = (a: Arquivo) => a.url + (a.url.includes("?") ? "&" : "?") + "baixar=1";

export class ErroArquivo extends Error {}
export async function ler(a: Arquivo, sinal?: AbortSignal) {
  const r = await fetch(a.url, { signal: sinal, credentials: "same-origin" }).catch((e) => { if (sinal?.aborted) throw e; throw new ErroArquivo(tr("Sem conexão. Confira a internet e tente de novo.")); });
  if (!r.ok) throw new ErroArquivo(r.status === 404 ? tr("Este anexo não existe mais.") : tr("Não deu para abrir o anexo. Tente de novo."));
  return r.arrayBuffer();
}

// ---- PDF ----
let leitor: Promise<typeof import("pdfjs-dist")> | undefined;
/** O pdf.js só é baixado quando aparece o primeiro PDF. */
export function pdfjs() {
  return leitor ??= Promise.all([import("pdfjs-dist/legacy/build/pdf.min.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")]).then(([m, w]) => { m.GlobalWorkerOptions.workerSrc = w.default; return m; })
    .catch((e) => { leitor = undefined; throw e; });
}
/** Abre o PDF. Se tiver senha, pergunta com pedirSenha; sem ela, desiste. */
export async function abrirPDF(dados: ArrayBuffer, pedirSenha?: (tentar: (s: string) => void, errada: boolean) => void) {
  const m = await pdfjs(), base = `/assets/pdfjs-${m.version}/`;
  // useWasm desligado: a política da página não deixa rodar WebAssembly, e as versões em JavaScript bastam.
  const t = m.getDocument({ data: dados, cMapUrl: base + "cmaps/", cMapPacked: true, standardFontDataUrl: base + "standard_fonts/", iccUrl: base + "iccs/", wasmUrl: base + "wasm/", useWasm: false, enableXfa: false, verbosity: 0 });
  t.onPassword = (tentar: (s: string) => void, motivo: number) => { if (pedirSenha) pedirSenha(tentar, motivo === m.PasswordResponses.INCORRECT_PASSWORD); else t.destroy(); };
  return { doc: await t.promise as PDFDocumentProxy, fechar: () => { t.destroy(); } };
}
/** Um ponto do PDF é 1/72 de polegada; um pixel da tela, 1/96. */
export const PONTO = 96 / 72;
export async function paginaEmImagem(doc: PDFDocumentProxy, n: number, largura: number, tipo = "image/jpeg") {
  const p = await doc.getPage(n), v = p.getViewport({ scale: largura / p.getViewport({ scale: 1 }).width }), c = document.createElement("canvas");
  c.width = Math.ceil(v.width); c.height = Math.ceil(v.height);
  await p.render({ canvas: c, viewport: v, background: "#fff" }).promise;
  const u = c.toDataURL(tipo, 0.9);
  c.width = c.height = 0; // devolve a memória já
  return u;
}

// ---- Texto, planilhas e Word viram uma página HTML ----
const decodificar = (d: ArrayBuffer) => { try { return new TextDecoder("utf-8", { fatal: true }).decode(d); } catch { return new TextDecoder("windows-1252").decode(d); } };
const MAXIMO = 2 << 20, LINHAS = 2000, COLUNAS = 100;

/** Mesma defesa dos e-mails: sem nada ativo, e a página só carrega o que já está nela. */
function pagina(corpo: string, estilo: string) {
  const p = DOMPurify();
  p.addHook("afterSanitizeAttributes", (n) => {
    if (!(n instanceof Element)) return;
    if (n.hasAttribute("src") && !/^data:image\//i.test(n.getAttribute("src")!)) n.removeAttribute("src");
    if (n.tagName === "A") {
      const h = n.getAttribute("href") ?? "";
      if (/^(https?:|mailto:|tel:)/i.test(h)) { n.setAttribute("target", "_blank"); n.setAttribute("rel", "noopener noreferrer"); n.setAttribute("title", h); } else if (!h.startsWith("#")) n.removeAttribute("href");
    }
  });
  const limpo = p.sanitize(`<body>${corpo}</body>`, { ADD_TAGS: ["style"], ADD_ATTR: ["target"], FORBID_TAGS: ["form", "input", "button", "select", "textarea", "meta", "link", "base", "iframe", "object", "embed", "video", "audio", "source", "template"] });
  return "<!doctype html><html lang=\"" + idioma + "\"><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'\"><meta name=\"referrer\" content=\"no-referrer\">"
    + `<style>html{color-scheme:light}body{margin:0;padding:16px;color:#1f1f1f;font:14px/1.5 Roboto,Arial,sans-serif}${estilo}@media print{body{padding:0!important}}</style></head><body>${limpo}</body></html>`;
}
const FOLHA = ".folha{box-sizing:border-box;width:max-content;min-width:min(800px,100%);max-width:100%;margin:0 auto;background:#fff;padding:40px 48px;overflow-wrap:anywhere}@media(max-width:700px){.folha{padding:16px}}@media print{.folha{padding:0;max-width:none}}";
const TABELA = "h2{font:500 15px Roboto,Arial,sans-serif;margin:0 auto 8px;color:#fff;width:max-content;min-width:min(800px,100%)}section+section{margin-top:28px}.grade{width:max-content;min-width:min(800px,100%);margin:0 auto;background:#fff}table{border-collapse:collapse;font-size:13px;background:#fff;min-width:100%}td,th{border:1px solid #d9dce3;padding:3px 8px;white-space:pre-wrap;max-width:420px;min-width:40px;height:20px;vertical-align:bottom}th{background:#f3f4f7;color:#5f6368;font-weight:400;text-align:center;min-width:32px}.n{text-align:right}.mais{background:#fff;margin:0;padding:10px;color:#5f6368}@media print{h2{color:#000}}";

const letra = (i: number): string => (i < 26 ? "" : letra(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
interface Celula { t: string; n?: boolean }
function grade(linhas: Celula[][], total: number) {
  const larg = Math.min(COLUNAS, linhas.reduce((m, l) => Math.max(m, l.length), 0)), cols = Array.from({ length: larg }, (_, i) => i);
  return `<div class="grade"><table><tr><th></th>${cols.map((i) => `<th>${letra(i)}</th>`).join("")}</tr>${linhas.map((l, k) => `<tr><th>${k + 1}</th>${cols.map((i) => `<td${l[i]?.n ? ' class="n"' : ""}>${escapar(l[i]?.t ?? "")}</td>`).join("")}</tr>`).join("")}</table>`
    + (total > linhas.length ? `<p class="mais">${tr`Mostrando as primeiras ${linhas.length.toLocaleString(local)} linhas de ${total.toLocaleString(local)}. Baixe o arquivo para ver tudo.`}</p>` : "") + "</div>";
}

/** CSV separado por vírgula, ponto e vírgula ou tabulação, com aspas. */
export function lerCSV(t: string) {
  const inicio = t.slice(0, 5000).split("\n", 5).join("\n"), sep = [";", "\t", ","].map((s) => [s, inicio.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const r: string[][] = [[]];
  let c = "", aspas = false;
  for (let i = 0; i < t.length; i++) {
    const x = t[i];
    if (aspas) { if (x !== '"') c += x; else if (t[i + 1] === '"') { c += x; i++; } else aspas = false; }
    else if (x === '"' && !c) aspas = true;
    else if (x === sep) { r.at(-1)!.push(c); c = ""; }
    else if (x === "\n") { r.at(-1)!.push(c.replace(/\r$/, "")); c = ""; r.push([]); }
    else c += x;
  }
  if (c || r.at(-1)!.length) r.at(-1)!.push(c); else r.pop();
  return r;
}

const TAMANHO_ABERTO = 200 << 20;
/** Word e Excel são zips. Um zip pequeno pode abrir em gigabytes: confere antes. */
async function abrirZip(d: ArrayBuffer) {
  const { default: JSZip } = await import("jszip"), z = await JSZip.loadAsync(d);
  let n = 0;
  z.forEach((_, f) => { n += (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0; });
  if (n > TAMANHO_ABERTO) throw new ErroArquivo(tr("O arquivo é grande demais para ver aqui. Baixe para abrir."));
  return z;
}

const xml = (t: string) => new DOMParser().parseFromString(t, "text/xml");
const filhos = (n: Document | Element, nome: string) => [...n.getElementsByTagNameNS("*", nome)];
const DATAS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
function mostrarNumero(v: string, id: number, codigo: string, de1904: boolean) {
  const x = Number(v), limpo = codigo.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, "");
  if (!Number.isFinite(x)) return v;
  if (DATAS.has(id) || /[dyhs]|mm/i.test(limpo)) {
    const d = new Date(Math.round((x + (de1904 ? 1462 : 0) - 25569) * 86400) * 1000);
    if (Number.isNaN(+d)) return v;
    const temHora = [18, 19, 20, 21, 22, 45, 46, 47].includes(id) || /[hs]/i.test(limpo), temDia = ([14, 15, 16, 17, 22].includes(id) || /[dy]/i.test(limpo)) && x >= 1;
    return [temDia && d.toLocaleDateString(local, { timeZone: "UTC" }), temHora && d.toLocaleTimeString(local, { timeZone: "UTC", hour: "2-digit", minute: "2-digit" })].filter(Boolean).join(" ") || v;
  }
  const casas = limpo.split(";")[0].match(/\.([0#]+)/)?.[1].length ?? 0, porcento = id === 9 || id === 10 || limpo.includes("%");
  if (porcento) return (x * 100).toLocaleString(local, { maximumFractionDigits: id === 10 ? 2 : casas, minimumFractionDigits: id === 10 ? 2 : casas }) + "%";
  if ([2, 4].includes(id) || casas) return x.toLocaleString(local, { minimumFractionDigits: casas || 2, maximumFractionDigits: casas || 2, useGrouping: id === 4 || limpo.includes(",") });
  if (id === 1 || id === 3 || /^[#,0 ]+$/.test(limpo)) return x.toLocaleString(local, { maximumFractionDigits: 0, useGrouping: id === 3 || limpo.includes(",") });
  return x.toLocaleString(local, { maximumFractionDigits: 10, useGrouping: false });
}

export async function lerPlanilha(d: ArrayBuffer) {
  const z = await abrirZip(d), abrir = async (n: string) => { const t = await z.file(n.replace(/^\//, ""))?.async("string"); return t ? xml(t) : undefined; };
  const livro = await abrir("xl/workbook.xml"), rels = await abrir("xl/_rels/workbook.xml.rels"), textos = await abrir("xl/sharedStrings.xml"), estilos = await abrir("xl/styles.xml");
  if (!livro || !rels) throw new ErroArquivo(tr("Não deu para ler esta planilha."));
  const juntar = (n: Element) => filhos(n, "t").filter((t) => (t.parentNode as Element).localName !== "rPh").map((t) => t.textContent).join("");
  const comuns = textos ? filhos(textos, "si").map(juntar) : [];
  const codigos = new Map(estilos ? filhos(estilos, "numFmt").map((n) => [Number(n.getAttribute("numFmtId")), n.getAttribute("formatCode") ?? ""]) : []);
  const xfs = estilos ? filhos(filhos(estilos, "cellXfs")[0] ?? estilos, "xf").map((n) => Number(n.getAttribute("numFmtId"))) : [];
  const alvos = new Map(filhos(rels, "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target") ?? ""])), de1904 = /^(1|true)$/.test(filhos(livro, "workbookPr")[0]?.getAttribute("date1904") ?? "");
  const abas: { nome: string; linhas: Celula[][]; total: number }[] = [];
  for (const s of filhos(livro, "sheet").filter((x) => !/hidden/i.test(x.getAttribute("state") ?? "")).slice(0, 30)) {
    const alvo = alvos.get([...s.attributes].find((a) => a.localName === "id" && a.name !== "id")?.value ?? "") ?? "", f = await abrir(alvo.startsWith("/") ? alvo : "xl/" + alvo);
    if (!f) continue;
    const linhas: Celula[][] = [];
    let total = 0;
    for (const r of filhos(f, "row")) {
      const n = Number(r.getAttribute("r")) || total + 1, l: Celula[] = [];
      const cs = filhos(r, "c");
      if (cs.length) total = n;
      if (n > LINHAS) continue;
      cs.forEach((c, i) => {
        const col = c.getAttribute("r")?.match(/^[A-Z]+/)?.[0], k = col ? [...col].reduce((x, y) => x * 26 + y.charCodeAt(0) - 64, 0) - 1 : i;
        if (k >= COLUNAS) return;
        const v = filhos(c, "v")[0]?.textContent ?? "", t = c.getAttribute("t"), id = xfs[Number(c.getAttribute("s"))] ?? 0;
        l[k] = t === "s" ? { t: comuns[Number(v)] ?? "" } : t === "inlineStr" ? { t: juntar(c) } : t === "b" ? { t: v === "1" ? "VERDADEIRO" : "FALSO" } : t === "str" || t === "e" || t === "d" ? { t: v } : v ? { t: mostrarNumero(v, id, codigos.get(id) ?? "", de1904), n: true } : { t: "" };
      });
      while (linhas.length < n - 1) linhas.push([]);
      linhas[n - 1] = l;
    }
    abas.push({ nome: s.getAttribute("name") ?? "", linhas, total });
  }
  return abas;
}

async function word(d: ArrayBuffer) {
  await abrirZip(d);
  const { renderAsync } = await import("docx-preview"), corpo = document.createElement("div"), estilos = document.createElement("div");
  await renderAsync(d, corpo, estilos, { useBase64URL: true, renderAltChunks: false, inWrapper: true, ignoreLastRenderedPageBreak: false });
  return pagina(estilos.innerHTML + corpo.innerHTML, ".docx-wrapper{background:none!important;padding:0!important}.docx-wrapper>section.docx{box-shadow:none!important;margin:0 auto 16px!important;box-sizing:border-box}@media print{.docx-wrapper>section.docx{margin:0!important;break-after:page}}");
}

/** A página HTML que mostra o arquivo. */
export async function emPagina(f: Forma, d: ArrayBuffer) {
  if (f === "word") return word(d);
  if (f === "planilha") {
    const abas = await lerPlanilha(d);
    return pagina(abas.map((a) => `<section>${abas.length > 1 ? `<h2>${escapar(a.nome)}</h2>` : ""}${grade(a.linhas, a.total)}</section>`).join(""), TABELA);
  }
  const t = decodificar(d.slice(0, MAXIMO)).replace(/\0/g, ""), cortado = d.byteLength > MAXIMO ? `<p class="mais">${tr("Mostrando só o começo. Baixe o arquivo para ver tudo.")}</p>` : "";
  if (f === "tabela") { const l = lerCSV(t); return pagina(grade(l.slice(0, LINHAS).map((x) => x.map((c) => ({ t: c, n: /^-?[\d.,]+%?$/.test(c) }))), l.length) + cortado, TABELA); }
  return pagina(`<div class="folha"><pre>${escapar(t)}</pre>${cortado}</div>`, FOLHA + "pre{margin:0;white-space:pre-wrap;font:13px/1.5 'Roboto Mono',Consolas,monospace}");
}

/** SVG não pode ser aberto direto do servidor; dentro de uma imagem, ele não roda nada. */
export async function enderecoImagem(a: Arquivo, sinal?: AbortSignal) {
  if (extensao(a.nome) !== "svg" && a.tipo !== "image/svg+xml") return a.url;
  const b = new Uint8Array(await ler(a, sinal));
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return "data:image/svg+xml;base64," + btoa(s);
}

// ---- Miniaturas ----
export type Amostra = { img: string } | { pagina: string } | null;
const amostras = new Map<string, Promise<Amostra>>();
const LIMITE_AMOSTRA = 12 << 20;
/** A amostra do cartão: a primeira página do PDF ou o começo do documento. Uma de cada vez, para não pesar. */
let fila: Promise<unknown> = Promise.resolve();
export function amostra(a: Arquivo): Promise<Amostra> {
  const f = forma(a), pronta = amostras.get(a.url);
  if (pronta) return pronta;
  if (f === "imagem") return enderecoImagem(a).then((img) => ({ img }), () => null);
  if (!["pdf", "word", "planilha", "tabela", "texto"].includes(f) || (a.tamanho ?? 0) > LIMITE_AMOSTRA) return Promise.resolve(null);
  const p = fila.then(async (): Promise<Amostra> => {
    try {
      const d = await ler(a);
      if (f !== "pdf") return { pagina: await emPagina(f, d) };
      const { doc, fechar } = await abrirPDF(d);
      try { return { img: await paginaEmImagem(doc, 1, 360) }; } finally { fechar(); }
    } catch { return null; }
  });
  fila = p;
  if (amostras.size > 60) amostras.clear();
  amostras.set(a.url, p);
  return p;
}
