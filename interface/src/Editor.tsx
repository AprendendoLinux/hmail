import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { paraEditor } from "./citacao";
import { Botao, Icone, Menu } from "./pecas";
import { PAPEL_ESCURO, temCores, useEscuro } from "./tema";

export interface EditorApi { cmd: (c: string, v?: string) => void; html: () => string; foco: (inicio?: boolean) => void; doc: () => Document | null; trocou: () => void }
export type Estado = Record<string, boolean | string>;

const LIGAVEIS = ["bold", "italic", "underline", "strikeThrough", "insertOrderedList", "insertUnorderedList", "justifyCenter", "justifyRight"];
const FONTES: [string, string][] = [["Sem serifa", "Arial, Helvetica, sans-serif"], ["Com serifa", "times new roman, serif"], ["Largura fixa", "monospace"], ["Largo", "arial black, sans-serif"], ["Estreito", "arial narrow, sans-serif"],
  ["Comic Sans MS", "comic sans ms, sans-serif"], ["Garamond", "garamond, times new roman, serif"], ["Georgia", "georgia, serif"], ["Tahoma", "tahoma, sans-serif"], ["Trebuchet MS", "trebuchet ms, sans-serif"], ["Verdana", "verdana, sans-serif"]];
const TAMANHOS: [string, string, string][] = [["Pequeno", "1", "x-small"], ["Normal", "2", "small"], ["Grande", "4", "large"], ["Enorme", "6", "xx-large"]];
const PALETA = ["#000000", "#444444", "#666666", "#999999", "#cccccc", "#eeeeee", "#f3f3f3", "#ffffff", "#ff0000", "#ff9900", "#ffff00", "#00ff00", "#00ffff", "#0000ff", "#9900ff", "#ff00ff",
  "#f4cccc", "#fce5cd", "#fff2cc", "#d9ead3", "#d0e0e3", "#cfe2f3", "#d9d2e9", "#ead1dc", "#e06666", "#f6b26b", "#ffd966", "#93c47d", "#76a5af", "#6fa8dc", "#8e7cc3", "#c27ba0",
  "#cc0000", "#e69138", "#f1c232", "#6aa84f", "#45818e", "#3d85c6", "#674ea7", "#a64d79", "#990000", "#b45f06", "#bf9000", "#38761d", "#134f5c", "#0b5394", "#351c75", "#741b47"];

interface Props {
  ref: Ref<EditorApi>; inicial: string; rotulo: string; cresce?: boolean; aoMudar: (html: string) => void; aoTecla?: (e: KeyboardEvent) => void;
  aoArquivos?: (fs: File[], noCorpo: boolean) => void; aoEstado?: (e: Estado) => void; focar?: boolean;
}

/**
 * O texto fica num iframe próprio: o estilo dos e-mails citados não vaza para o Hmail, e a
 * CSP dele não deixa rodar nada nem buscar imagens fora do Hmail.
 */
export function Editor({ ref, inicial, rotulo, cresce, aoMudar, aoTecla, aoArquivos, aoEstado, focar }: Props) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const f = useRef({ aoMudar, aoTecla, aoArquivos, aoEstado });
  f.current = { aoMudar, aoTecla, aoArquivos, aoEstado };
  const [foto, setFoto] = useState<HTMLImageElement>();
  const doc = () => quadro.current?.contentDocument ?? null;
  const html = () => doc()?.body?.innerHTML ?? "";
  const trocou = () => f.current.aoMudar(html());
  const foco = (inicio?: boolean) => {
    const d = doc();
    if (!d?.body) return;
    quadro.current!.contentWindow!.focus();
    d.body.focus();
    if (inicio) { const s = d.getSelection(); s?.removeAllRanges(); const r = d.createRange(); r.setStart(d.body.firstChild ?? d.body, 0); r.collapse(true); s?.addRange(r); }
  };
  const cmd = (c: string, v?: string) => { const d = doc(); if (!d) return; quadro.current!.contentWindow!.focus(); d.execCommand("styleWithCSS", false, "true"); d.execCommand(c, false, v); trocou(); estado(); };
  useImperativeHandle(ref, () => ({ cmd, html, foco, doc, trocou }));

  const estado = () => {
    const d = doc();
    if (!d || !f.current.aoEstado) return;
    const e: Estado = {};
    for (const c of LIGAVEIS) try { e[c] = d.queryCommandState(c); } catch { /* o navegador não conhece */ }
    try { e.fonte = d.queryCommandValue("fontName").replace(/["']/g, "").toLowerCase(); e.tamanho = d.queryCommandValue("fontSize"); } catch { /* idem */ }
    f.current.aoEstado(e);
  };

  const srcDoc = useMemo(() => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${location.origin}/api/ data: blob:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">`
    + `<meta name="referrer" content="no-referrer"><style>html{height:100%}body{margin:0;padding:${cresce ? "2px 0 8px" : "10px 16px"};box-sizing:border-box;min-height:${cresce ? "110px" : "100%"};font:small/1.5 Arial,Helvetica,sans-serif;color:#222;outline:0;overflow-wrap:anywhere;${cresce ? "display:flow-root;" : ""}}img{max-width:100%}a{color:#15c}.gmail_signature{color:#666}p{margin:0 0 1em}html.escuro{color-scheme:dark}.escuro body{color:${PAPEL_ESCURO.texto};background:${PAPEL_ESCURO.fundo}}.escuro a{color:#aab2ff}.escuro .gmail_signature{color:#a3a7b5}</style></head>`
    + `<body contenteditable="true" role="textbox" aria-multiline="true" aria-label="${rotulo}" spellcheck="true">${inicial}</body></html>`, []); // eslint-disable-line -- o conteúdo inicial só vale na montagem

  // No escuro, um texto que já traz cores (citação, assinatura, algo colado) fica sobre branco.
  const escuro = useEscuro();
  const pintar = () => doc()?.documentElement?.classList.toggle("escuro", document.documentElement.dataset.tema === "escuro" && !temCores(html()));
  useEffect(() => { pintar(); }, [escuro]); // eslint-disable-line
  const semTema = (h: string) => h.replace(/(?:background-)?color:\s*rgb\((?:228, 229, 236|29, 30, 38)\);?/g, "");

  const ligar = () => {
    const d = doc();
    if (!d?.body || d.body.dataset.ligado) return;
    d.body.dataset.ligado = "1";
    pintar();
    try { d.execCommand("defaultParagraphSeparator", false, "div"); } catch { /* o padrão serve */ }
    d.addEventListener("input", () => { setFoto(undefined); f.current.aoMudar(html()); });
    d.addEventListener("keydown", (e) => f.current.aoTecla?.(e));
    d.addEventListener("selectionchange", () => requestAnimationFrame(estado));
    d.addEventListener("pointerdown", () => document.dispatchEvent(new Event("pointerdown"))); // fecha os menus abertos
    d.addEventListener("click", (e) => {
      const a = e.target as HTMLElement;
      setFoto(a.tagName === "IMG" ? (a as HTMLImageElement) : undefined);
      if (a.closest("a")) e.preventDefault();
    });
    d.addEventListener("paste", (e) => {
      const fs = [...(e.clipboardData?.files ?? [])], h = e.clipboardData?.getData("text/html") ?? "";
      if (fs.length && !/<(p|div|span|table|td)\b/i.test(h)) { e.preventDefault(); f.current.aoArquivos?.(fs, true); }
      else if (h) { e.preventDefault(); cmd("insertHTML", paraEditor(semTema(h), {}, true)); pintar(); }
    });
    d.addEventListener("dragenter", (e) => { if (e.dataTransfer?.types.includes("Files")) document.dispatchEvent(new CustomEvent("hmail-arrasto")); });
    d.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
    d.addEventListener("drop", (e) => { const fs = [...(e.dataTransfer?.files ?? [])]; if (fs.length) { e.preventDefault(); f.current.aoArquivos?.(fs, true); } });
    if (cresce) {
      const medir = () => { if (quadro.current) quadro.current.style.height = Math.ceil(d.body.getBoundingClientRect().height) + "px"; };
      medir();
      new ResizeObserver(medir).observe(d.body);
    }
    if (focar) foco(true);
  };
  const tamanhoFoto = (l: string) => { if (!foto) return; foto.style.width = l; foto.style.height = "auto"; foto.removeAttribute("width"); foto.removeAttribute("height"); trocou(); };
  return (
    <div className={"editor" + (cresce ? " cresce" : "")}>
      <iframe ref={quadro} title={rotulo} srcDoc={srcDoc} onLoad={ligar} />
      {foto?.isConnected && (
        <div className="barra-foto" role="toolbar" aria-label="Tamanho da imagem">
          {([["Pequeno", "160px"], ["Melhor ajuste", "min(100%, 480px)"], ["Tamanho original", "auto"]] as const).map(([t, l]) => <button key={t} type="button" onClick={() => tamanhoFoto(l)}>{t}</button>)}
          <button type="button" onClick={() => { foto.remove(); setFoto(undefined); trocou(); }}>Remover</button>
        </div>
      )}
    </div>
  );
}

/** A barra que aparece com o botão "Aa", na ordem do Gmail. */
export function BarraFormatar({ ed, estado }: { ed: EditorApi | null; estado: Estado }) {
  const [alvo, setAlvo] = useState<"foreColor" | "hiliteColor">("foreColor");
  const b = (c: string, n: string, dica: string) => <Botao key={c} n={n} dica={dica} t={18} className={estado[c] ? "ligado" : ""} onClick={() => ed?.cmd(c)} />;
  const fonte = FONTES.find(([, v]) => String(estado.fonte ?? "").startsWith(v.split(",")[0].toLowerCase()))?.[0] ?? "Sem serifa";
  return (
    <div className="barra-formatar" role="toolbar" aria-label="Formatação" onMouseDown={(e) => e.preventDefault()}>
      {b("undo", "undo", "Desfazer (Ctrl-Z)")}{b("redo", "redo", "Refazer (Ctrl-Y)")}<i />
      <Menu alinhar="esquerda cima" botao={(abrir) => <button type="button" className="fonte" aria-label="Fonte" onClick={abrir}><span>{fonte}</span><Icone n="arrow_drop_down" t={16} /></button>}>
        {(fechar) => FONTES.map(([n, v]) => <button key={n} type="button" role="menuitem" className="menu-item" style={{ fontFamily: v }} onClick={() => { fechar(); ed?.cmd("fontName", v); }}>{n}{n === fonte && <Icone n="check" t={16} />}</button>)}
      </Menu>
      <Menu alinhar="esquerda cima" botao={(abrir) => <Botao n="format_size" dica="Tamanho" t={18} className="com-seta" onClick={abrir} />}>
        {(fechar) => TAMANHOS.map(([n, v, css]) => <button key={n} type="button" role="menuitem" className="menu-item" style={{ fontSize: css }} onClick={() => { fechar(); ed?.cmd("fontSize", v); }}>{n}{(estado.tamanho || "2") === v && <Icone n="check" t={16} />}</button>)}
      </Menu><i />
      {b("bold", "format_bold", "Negrito (Ctrl-B)")}{b("italic", "format_italic", "Itálico (Ctrl-I)")}{b("underline", "format_underlined", "Sublinhado (Ctrl-U)")}
      <Menu alinhar="esquerda cima" botao={(abrir) => <Botao n="format_color_text" dica="Cor do texto" t={18} className="com-seta" onClick={abrir} />}>
        {(fechar) => (
          <div className="paleta">
            <div role="tablist">{([["foreColor", "Cor do texto"], ["hiliteColor", "Cor de fundo"]] as const).map(([a, t]) => <button key={a} type="button" role="tab" aria-selected={alvo === a} onClick={() => setAlvo(a)}>{t}</button>)}</div>
            <div className="paleta-cores">{PALETA.map((c) => <button key={c} type="button" aria-label={c} title={c} style={{ background: c }} onClick={() => { fechar(); ed?.cmd(alvo, c); }} />)}</div>
          </div>
        )}
      </Menu><i />
      <Menu alinhar="esquerda cima" botao={(abrir) => <Botao n={estado.justifyCenter ? "format_align_center" : estado.justifyRight ? "format_align_right" : "format_align_left"} dica="Alinhar" t={18} className="com-seta" onClick={abrir} />}>
        {(fechar) => <div className="em-linha">{([["justifyLeft", "format_align_left", "Alinhar à esquerda"], ["justifyCenter", "format_align_center", "Centralizar"], ["justifyRight", "format_align_right", "Alinhar à direita"]] as const).map(([c, n, d]) => <Botao key={c} n={n} dica={d} t={18} onClick={() => { fechar(); ed?.cmd(c); }} />)}</div>}
      </Menu>
      {b("insertOrderedList", "format_list_numbered", "Lista numerada (Ctrl-Shift-7)")}{b("insertUnorderedList", "format_list_bulleted", "Lista com marcadores (Ctrl-Shift-8)")}
      {b("outdent", "format_indent_decrease", "Diminuir recuo (Ctrl-[)")}{b("indent", "format_indent_increase", "Aumentar recuo (Ctrl-])")}
      <Botao n="format_quote" dica="Citação (Ctrl-Shift-9)" t={18} onClick={() => ed && citar(ed)} />
      {b("strikeThrough", "strikethrough_s", "Tachado (Alt-Shift-5)")}{b("removeFormat", "format_clear", "Remover formatação (Ctrl-\\)")}
    </div>
  );
}

export function citar(ed: EditorApi) {
  ed.cmd("formatBlock", "blockquote");
  ed.doc()?.querySelectorAll("blockquote:not([style]):not([class])").forEach((q) => { q.className = "gmail_quote"; q.setAttribute("style", "margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex"); });
  ed.trocou();
}

/** Atalhos de teclado do Gmail dentro do texto. Devolve verdadeiro se usou a tecla. */
export function atalhoEditor(e: KeyboardEvent, ed: EditorApi | null) {
  if (!ed) return false;
  const c = e.ctrlKey || e.metaKey;
  const so = c && !e.shiftKey && !e.altKey, t = e.key.toLowerCase();
  const mapa: [boolean, () => void][] = [
    [so && t === "b", () => ed.cmd("bold")], [so && t === "i", () => ed.cmd("italic")], [so && t === "u", () => ed.cmd("underline")],
    [c && e.shiftKey && e.code === "Digit7", () => ed.cmd("insertOrderedList")], [c && e.shiftKey && e.code === "Digit8", () => ed.cmd("insertUnorderedList")], [c && e.shiftKey && e.code === "Digit9", () => citar(ed)],
    [c && !e.shiftKey && e.key === "[", () => ed.cmd("outdent")], [c && !e.shiftKey && e.key === "]", () => ed.cmd("indent")], [c && e.key === "\\", () => ed.cmd("removeFormat")],
    [e.altKey && e.shiftKey && e.code === "Digit5", () => ed.cmd("strikeThrough")],
  ];
  const a = mapa.find(([sim]) => sim);
  if (a) { e.preventDefault(); a[1](); }
  return !!a;
}
