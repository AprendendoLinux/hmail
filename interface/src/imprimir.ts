import { ler, type Corpo, type Mensagem, type Pessoa } from "./api";
import { escapar } from "./citacao";
import { corpoLimpo } from "./conteudo";
import { dataCompleta, tamanho } from "./util";
import { idioma, tr } from "./idioma";

const ender = (p: Pessoa) => (p.nome ? `${escapar(p.nome)} &lt;${escapar(p.email)}&gt;` : escapar(p.email));

/**
 * A folha: assunto, quantas mensagens e cada uma com quem, quando e para quem.
 * Cada corpo fica num shadow DOM: o estilo de um e-mail não mexe nos outros, e o texto
 * continua podendo quebrar de uma página para a outra (dentro de um iframe, não quebraria).
 */
export async function montarImpressao(assunto: string, ms: Mensagem[], eu: Pessoa, comImagens: (m: Mensagem) => boolean) {
  const corpos = await Promise.all(ms.map((m) => ler<Corpo>(`/mensagens/${m.id}/corpo`))), o = location.origin;
  const partes = ms.map((m, i) => {
    const c = corpos[i], d = new DOMParser().parseFromString(corpoLimpo(c, m.id, comImagens(m)).html, "text/html");
    for (const x of d.querySelectorAll("details")) {
      if (ms.length > 1) x.outerHTML = tr("<p style=\"color:#666\">[Texto das mensagens anteriores oculto]</p>");
      else { x.querySelector("summary")?.remove(); x.replaceWith(...x.childNodes); }
    }
    const anexos = c.partes.filter((p) => !p.embutida);
    return `<section><header><div><strong>${escapar(m.de.nome || m.de.email)}</strong>${m.de.nome ? ` &lt;${escapar(m.de.email)}&gt;` : ""}</div><time>${escapar(dataCompleta(m.data))}</time></header>`
      + (m.para.length ? `<div>Para: ${m.para.map(ender).join(", ")}</div>` : "") + (m.cc.length ? `<div>Cc: ${m.cc.map(ender).join(", ")}</div>` : "")
      + `<div class="corpo"><template shadowrootmode="open"><style>:host{display:block;font:13px/1.5 Arial,Helvetica,sans-serif;color:#222;overflow-wrap:anywhere}img{max-width:100%;height:auto}.tx{white-space:pre-wrap}table{max-width:100%}</style>${d.head.innerHTML}${d.body.innerHTML}</template></div>`
      + (anexos.length ? `<div class="anexos"><strong>${anexos.length === 1 ? tr("Um anexo") : tr`${anexos.length} anexos`}</strong>${anexos.map((a) => `<div>${escapar(a.nome)} (${tamanho(a.tamanho)})</div>`).join("")}</div>` : "") + "</section>";
  });
  return `<!doctype html><html lang="${idioma}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${o}/api/ ${o}/hmail.svg data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><meta name="referrer" content="no-referrer"><title>Hmail - ${escapar(assunto || tr("(sem assunto)"))}</title>`
    + "<style>@page{margin:14mm 12mm}body{margin:0;font:12px/1.5 Arial,Helvetica,sans-serif;color:#222;background:#fff}.topo{display:flex;justify-content:space-between;align-items:center;font-size:12px}.topo span{display:flex;align-items:center;gap:7px;font-size:19px;color:#3f4350}h1{font-size:18px;margin:12px 0 2px;overflow-wrap:anywhere}hr{border:0;border-top:1px solid #bbb;margin:8px 0}section{border-top:1px solid #bbb;padding:10px 0 14px}h1+div+section{margin-top:10px}section header{display:flex;justify-content:space-between;gap:20px;break-after:avoid}time{white-space:nowrap}.corpo{padding:14px 0 4px}.anexos{border-top:1px solid #ddd;margin-top:10px;padding-top:8px;break-inside:avoid}</style></head>"
    + `<body><div class="topo"><span><img src="${o}/hmail.svg" width="26" height="26" alt="">Hmail</span><strong>${ender(eu)}</strong></div><hr><h1>${escapar(assunto || tr("(sem assunto)"))}</h1><div>${ms.length === 1 ? tr("Uma mensagem") : tr`${ms.length} mensagens`}</div>${partes.join("")}</body></html>`;
}

export async function imprimir(...a: Parameters<typeof montarImpressao>) {
  return imprimirDocumento(await montarImpressao(...a));
}

/** Uma lista de tarefas no papel, com um quadradinho para marcar à caneta. */
export function imprimirTarefas(nome: string, linhas: { titulo: string; notas: string; quando: string; feita: boolean; parte: boolean }[]) {
  return imprimirDocumento(`<!doctype html><html lang="${idioma}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><title>Hmail - ${escapar(nome)}</title>`
    + "<style>@page{margin:14mm 12mm}body{margin:0;font:13px/1.5 Arial,Helvetica,sans-serif;color:#222;background:#fff}h1{font-size:20px;font-weight:400;margin:0 0 12px;overflow-wrap:anywhere}ul{list-style:none;margin:0;padding:0}li{position:relative;padding:8px 0 8px 28px;border-top:1px solid #ddd;break-inside:avoid;overflow-wrap:anywhere}li::before{content:'';position:absolute;left:2px;top:11px;width:12px;height:12px;border:1px solid #555;border-radius:50%}.parte{margin-left:28px}.feita{text-decoration:line-through;color:#666}.feita::before{background:#777}p{margin:2px 0 0;white-space:pre-wrap;color:#555;font-size:12px}</style></head>"
    + `<body><h1>${escapar(nome)}</h1><ul>${linhas.map((l) => `<li class="${l.feita ? "feita " : ""}${l.parte ? "parte" : ""}">${escapar(l.titulo)}${l.notas ? `<p>${escapar(l.notas)}</p>` : ""}${l.quando ? `<p>${escapar(l.quando)}</p>` : ""}</li>`).join("")}</ul></body></html>`);
}

/** Imprime uma página HTML inteira, sem sair do Hmail. */
export async function imprimirDocumento(doc: string) {
  const f = document.createElement("iframe"), titulo = document.title;
  f.className = "folha";
  f.setAttribute("sandbox", "allow-same-origin allow-modals");
  f.srcdoc = doc;
  await new Promise((ok) => { f.onload = ok; (document.querySelector("dialog[open]") ?? document.body).append(f); });
  const d = f.contentDocument!, fotos = [...d.querySelectorAll(".corpo")].flatMap((x) => [...(x.shadowRoot?.querySelectorAll("img") ?? [])]).concat([...d.images]);
  await Promise.race([Promise.all(fotos.map((i) => i.complete || new Promise((ok) => { i.onload = i.onerror = ok; }))), new Promise((ok) => setTimeout(ok, 8000))]);
  document.title = d.title; // é o nome sugerido para o PDF
  // O Firefox avisa "afterprint" com a janela de impressão ainda aberta, e o Safari volta de print() antes dela
  // fechar. A folha só pode sair depois dos dois.
  let faltam = 2;
  const fim = () => { if (--faltam) return; document.title = titulo; f.remove(); window.focus(); };
  f.contentWindow!.addEventListener("afterprint", () => setTimeout(fim));
  f.contentWindow!.focus();
  f.contentWindow!.print();
  fim();
  setTimeout(() => { document.title = titulo; }, 1000);
}
