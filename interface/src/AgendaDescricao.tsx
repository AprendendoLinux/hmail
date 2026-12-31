import DOMPurify from "dompurify";
import { useEffect, useMemo, useRef, useState } from "react";
import { Botao, Dialogo } from "./pecas";
import { tr } from "./idioma";

const TAGS = ["b", "strong", "i", "em", "u", "s", "ul", "ol", "li", "a", "br", "div", "p"], puro = DOMPurify();
const limpar = (h: string) => puro.sanitize(h, { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ["href"], ALLOWED_URI_REGEXP: /^(https?:\/\/|mailto:)/i });
const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const deTexto = (t: string) => escapar(t).replace(/\r?\n/g, "<br>");

/** A descrição formatada, só para ler. Os endereços escritos no texto também viram links. */
export function DescricaoFormatada({ h }: { h: string }) {
  const pronto = useMemo(() => {
    const d = new DOMParser().parseFromString(limpar(h), "text/html"), w = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT), ts: Text[] = [];
    while (w.nextNode()) if (!w.currentNode.parentElement?.closest("a")) ts.push(w.currentNode as Text);
    for (const t of ts) {
      const p = t.data.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g);
      if (p.length > 1) t.replaceWith(...p.map((x, i) => (i % 2 ? Object.assign(d.createElement("a"), { href: x, textContent: x }) : x)));
    }
    d.querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
    return d.body.innerHTML;
  }, [h]);
  return <div className="rica-texto" dangerouslySetInnerHTML={{ __html: pronto }} />;
}

const COMANDOS = [["bold", "format_bold", tr("Negrito (Ctrl-B)")], ["italic", "format_italic", tr("Itálico (Ctrl-I)")], ["underline", "format_underlined", tr("Sublinhado (Ctrl-U)")], null, ["insertOrderedList", "format_list_numbered", tr("Lista numerada")], ["insertUnorderedList", "format_list_bulleted", tr("Lista com marcadores")], null] as const;

/** O campo de descrição com a barra de formatação. `mudar` recebe o HTML e o texto. */
export function DescricaoRica({ inicial, mudar }: { inicial: string; mudar: (html: string, texto: string) => void }) {
  const ref = useRef<HTMLDivElement>(null), [ligado, setLigado] = useState<Record<string, boolean>>({}), [vazio, setVazio] = useState(!inicial), [elo, setElo] = useState<{ faixa?: Range; texto: string; href: string; a?: HTMLAnchorElement | null }>();
  useEffect(() => {
    ref.current!.innerHTML = limpar(inicial);
    const f = () => { const s = getSelection(); if (s?.anchorNode && ref.current?.contains(s.anchorNode)) setLigado(Object.fromEntries(COMANDOS.flatMap((c) => (c ? [[c[0], document.queryCommandState(c[0])]] : [])))); };
    document.addEventListener("selectionchange", f); return () => document.removeEventListener("selectionchange", f);
  }, []); // eslint-disable-line
  const mudou = () => { const el = ref.current!, t = el.innerText.replace(/\u00a0/g, " ").trim(), v = !t && !el.querySelector("li"); setVazio(v); mudar(t ? limpar(el.innerHTML) : "", t); };
  const cmd = (c: string, v?: string) => { ref.current!.focus(); document.execCommand("styleWithCSS", false, "false"); document.execCommand(c, false, v); if (c === "removeFormat") document.execCommand("unlink"); mudou(); };
  const abrirElo = () => {
    const s = getSelection(), dentro = s?.rangeCount && ref.current!.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : undefined, no = dentro?.commonAncestorContainer, a = (no instanceof Element ? no : no?.parentElement)?.closest("a");
    setElo({ faixa: dentro, texto: a?.textContent ?? dentro?.toString() ?? "", href: a?.getAttribute("href") ?? "", a });
  };
  const porElo = (texto: string, href: string) => {
    const h = /^(https?:\/\/|mailto:)/i.test(href) ? href : /^[^\s/@]+@[^\s/@]+$/.test(href) ? "mailto:" + href : "https://" + href, el = ref.current!, x = elo!;
    setElo(undefined);
    setTimeout(() => {
      el.focus(); const s = getSelection()!, r = document.createRange();
      if (x.a?.isConnected) r.selectNode(x.a); else if (x.faixa) { r.setStart(x.faixa.startContainer, x.faixa.startOffset); r.setEnd(x.faixa.endContainer, x.faixa.endOffset); } else { r.selectNodeContents(el); r.collapse(false); }
      s.removeAllRanges(); s.addRange(r); document.execCommand("insertHTML", false, `<a href="${escapar(h).replace(/"/g, "&quot;")}">${escapar(texto || href)}</a>`); mudou();
    });
  };
  return (
    <div className="rica">
      <div className="rica-barra" role="toolbar" aria-label={tr("Formatação")} onMouseDown={(e) => e.preventDefault()}>
        {COMANDOS.map((c, i) => (c ? <Botao key={c[0]} n={c[1]} dica={c[2]} t={18} className={ligado[c[0]] ? "ligado" : ""} onClick={() => cmd(c[0])} /> : <i key={i} />))}
        <Botao n="link" dica={tr("Inserir link")} t={18} onClick={abrirElo} /><Botao n="format_clear" dica={tr("Remover formatação")} t={18} onClick={() => cmd("removeFormat")} /></div>
      <div ref={ref} className="rica-texto" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={tr("Descrição")} data-vazio={vazio ? tr("Adicionar uma descrição") : undefined} onInput={mudou}
        onPaste={(e) => { const h = e.clipboardData.getData("text/html"), t = e.clipboardData.getData("text/plain"); if (!h && !t) return; e.preventDefault(); document.execCommand("insertHTML", false, h ? limpar(h) : deTexto(t)); mudou(); }} onDrop={(e) => e.preventDefault()} />
      {elo && <Elo {...elo} fechar={() => setElo(undefined)} por={porElo} />}
    </div>
  );
}

function Elo({ texto, href, fechar, por }: { texto: string; href: string; fechar: () => void; por: (texto: string, href: string) => void }) {
  const [t, setT] = useState(texto), [h, setH] = useState(href), pronto = () => { if (h.trim() && !/\s/.test(h.trim())) por(t.trim(), h.trim()); };
  const enter = (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); pronto(); } };
  return (
    <Dialogo firme titulo={tr("Inserir link")} fechar={fechar} classe="elo-descricao">
      <label htmlFor="elo-texto">{tr("Texto")}</label><div className="campo"><input id="elo-texto" autoFocus={!texto} value={t} onChange={(e) => setT(e.target.value)} onKeyDown={enter} /></div>
      <label htmlFor="elo-href">{tr("Link")}</label><div className="campo"><input id="elo-href" autoFocus={!!texto} autoCapitalize="off" spellCheck={false} placeholder="https://" value={h} onChange={(e) => setH(e.target.value)} onKeyDown={enter} /></div>
      <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button type="button" className="cheio" disabled={!h.trim() || /\s/.test(h.trim())} onClick={pronto}>{tr("Aplicar")}</button></div>
    </Dialogo>
  );
}
