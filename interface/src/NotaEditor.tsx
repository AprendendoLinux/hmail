import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ler } from "./api";
import { NotaDesenho, type Desenho } from "./NotaDesenho";
import { Ferramentas, Fichas, porFotos, tentar, useVisual, type Comum } from "./NotaPecas";
import { enviarTudo, mudarNota, nota, novoItem, porImagem, tirarImagem, type Imagem, type Item, type Mudanca, type Nota } from "./notas";
import { deTexto, limpar, linhas } from "./notasTexto";
import { Botao, Icone } from "./pecas";
import { dataLista } from "./util";
import { tr } from "./idioma";

// --- Listas ---------------------------------------------------------------------------------------------

/** O item e os que estão recuados logo abaixo dele. */
export function grupo(itens: Item[], i: number) { let f = i + 1; if (!itens[i].recuo) while (itens[f]?.recuo) f++; return itens.slice(i, f); }
const arrumar = (itens: Item[]) => (itens[0]?.recuo ? [{ ...itens[0], recuo: false }, ...itens.slice(1)] : itens);
/** Marca ou desmarca. Marcar leva junto os itens de dentro; desmarcar um deles traz de volta o de cima. */
export function marcarItem(itens: Item[], id: string, feito: boolean) {
  const i = itens.findIndex((x) => x.id === id); if (i < 0) return itens;
  const vao = new Set([id]);
  if (!itens[i].recuo) grupo(itens, i).forEach((x) => vao.add(x.id)); else if (!feito) for (let k = i; k >= 0; k--) if (!itens[k].recuo) { vao.add(itens[k].id); break; }
  if (!feito && !itens[i].recuo) return itens.map((x) => (x.id === id ? { ...x, feito } : x));
  return itens.map((x) => (vao.has(x.id) ? { ...x, feito } : x));
}
const porAntes = (itens: Item[], vao: Set<string>, antesDe: string | undefined) => {
  const g = itens.filter((x) => vao.has(x.id)), sem = itens.filter((x) => !g.includes(x)), para = antesDe ? sem.findIndex((x) => x.id === antesDe) : sem.length;
  return arrumar([...sem.slice(0, para), ...g, ...sem.slice(para)]);
};

/** Um campo de texto da altura do que está escrito. */
function Campo({ valor, mudar, rotulo, dica, classe, item, tecla, colar, max, travado, pronto }: { valor: string; mudar: (v: string) => void; rotulo: string; dica: string; classe?: string; item?: string; tecla?: (e: KeyboardEvent<HTMLTextAreaElement>) => void; colar?: (e: ClipboardEvent<HTMLTextAreaElement>) => void; max: number; travado?: boolean; pronto?: (c: HTMLTextAreaElement | null) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const c = ref.current!, f = () => { c.style.height = "auto"; c.style.height = c.scrollHeight + "px"; }; f(); let w = c.offsetWidth; const o = new ResizeObserver(() => { if (c.offsetWidth !== w) { w = c.offsetWidth; requestAnimationFrame(f); } }); o.observe(c); return () => o.disconnect(); }, [valor]);
  return <textarea ref={(c) => { ref.current = c; pronto?.(c); }} rows={1} className={classe} data-item={item} maxLength={max} readOnly={travado} aria-label={rotulo} placeholder={dica} value={valor} onChange={(e) => mudar(e.target.value.replace(/\n/g, " "))} onKeyDown={tecla} onPaste={colar} />;
}

function ListaItens({ n, c, mudar, focar, colarFotos }: { n: Nota; c: Comum; mudar: (x: Mudanca, ja?: boolean) => void; focar: (id: string, pos?: number) => void; colarFotos: (e: ClipboardEvent) => boolean }) {
  const p = c.pref.notas, itens = n.itens, travado = !!n.excluida, [aberta, setAberta] = useState(true), ul = useRef<HTMLUListElement>(null), [levando, setLevando] = useState("");
  const abertos = p.feitosNoFim ? itens.filter((i) => !i.feito) : itens, feitos = p.feitosNoFim ? itens.filter((i) => i.feito) : [], por = (x: Item[], ja?: boolean) => mudar({ itens: arrumar(x) }, ja), atual = () => nota(n.id)?.itens ?? itens;
  const novo = (texto: string) => { const x = novoItem(texto); por(p.novosNoFim ? [...itens, x] : [x, ...itens]); focar(x.id, texto.length); };
  /** Várias linhas coladas viram vários itens. */
  const colar = (i?: Item) => (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (colarFotos(e)) return;
    const ls = e.clipboardData.getData("text/plain").split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\[[ x]?\])\s+/i, "").trim()).filter(Boolean); if (ls.length < 2) return;
    e.preventDefault(); const novos = ls.map((l) => novoItem(l, i?.recuo)), k = i ? itens.indexOf(i) : -1;
    por(!i ? [...itens, ...novos] : i.texto ? itens.toSpliced(k + 1, 0, ...novos) : itens.toSpliced(k, 1, ...novos)); focar(novos.at(-1)!.id);
  };
  const tecla = (i: Item, vis: Item[]) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    const c = e.currentTarget, k = itens.indexOf(i), v = vis.indexOf(i), ctrl = e.ctrlKey || e.metaKey, ini = c.selectionStart, liso = ini === c.selectionEnd;
    if (ctrl && (e.key === "]" || e.key === "[")) { e.preventDefault(); if (k > 0) por(itens.map((x) => (x === i ? { ...x, recuo: e.key === "]" } : x))); }
    else if (e.key === "Enter" && !ctrl) { e.preventDefault(); const x = novoItem(i.texto.slice(c.selectionEnd), i.recuo || !!itens[k + 1]?.recuo && !i.recuo && ini === i.texto.length); por(itens.toSpliced(k, 1, { ...i, texto: i.texto.slice(0, ini) }, x)); focar(x.id, 0); }
    else if (e.key === "Backspace" && liso && !ini && vis.length > 1) { e.preventDefault(); const a = vis[v - 1] ?? vis[1], juntar = v > 0; if (!juntar && i.texto) return; por(itens.filter((x) => x !== i).map((x) => (x === a && juntar ? { ...x, texto: x.texto + i.texto } : x))); focar(a.id, juntar ? a.texto.length : 0); }
    else if (e.key === "Delete" && liso && ini === i.texto.length && vis[v + 1]) { e.preventDefault(); const d = vis[v + 1]; por(itens.filter((x) => x !== d).map((x) => (x === i ? { ...x, texto: i.texto + d.texto } : x))); focar(i.id, ini); }
    else if (e.key === "ArrowUp" && liso && !ini && vis[v - 1]) { e.preventDefault(); focar(vis[v - 1].id); }
    else if (e.key === "ArrowDown" && liso && ini === i.texto.length) { e.preventDefault(); if (vis[v + 1]) focar(vis[v + 1].id); else ul.current?.parentElement?.querySelector<HTMLElement>(".nt-item-novo textarea")?.focus(); }
  };
  /** Segurar pela alça: para cima e para baixo muda a ordem; para o lado, o recuo. */
  const pegar = (i: Item) => (e: PointerEvent) => {
    if (e.button) return; e.preventDefault(); const x0 = e.clientX, era = i.recuo, g = new Set(grupo(itens, itens.indexOf(i)).map((x) => x.id)); setLevando(i.id); // só vão com ele os que já eram dele
    const move = (z: globalThis.PointerEvent) => {
      const agora = atual(), lis = [...ul.current!.querySelectorAll<HTMLElement>(":scope > li")].filter((l) => !g.has(l.dataset.linha!));
      const antes = lis.find((l) => { const r = l.getBoundingClientRect(); return z.clientY < r.top + r.height / 2; })?.dataset.linha, dx = z.clientX - x0, recuo = dx > 24 ? true : dx < -24 ? false : era;
      let novos = porAntes(agora, g, antes ?? agora.find((x) => p.feitosNoFim && x.feito && !g.has(x.id) && agora.slice(agora.indexOf(x)).every((y) => y.feito || g.has(y.id)))?.id);
      novos = arrumar(novos.map((x) => (x.id === i.id ? { ...x, recuo: recuo && !(g.size > 1) } : x)));
      if (novos.some((x, k) => x.id !== agora[k].id || x.recuo !== agora[k].recuo)) mudar({ itens: novos });
    };
    const solta = () => { setLevando(""); document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", solta); document.removeEventListener("pointercancel", solta); };
    document.addEventListener("pointermove", move); document.addEventListener("pointerup", solta); document.addEventListener("pointercancel", solta);
  };
  const linha = (i: Item, vis: Item[]) => (
    <li key={i.id} data-linha={i.id} className={"nt-item" + (i.recuo ? " nt-recuo" : "") + (i.feito ? " nt-feito" : "") + (levando === i.id ? " nt-leva" : "")}>
      {!travado && <span className="nt-alca" aria-hidden="true" data-dica={tr("Mover")} onPointerDown={pegar(i)}><Icone n="drag_indicator" t={18} /></span>}
      <button type="button" role="checkbox" aria-checked={i.feito} aria-label={i.texto || tr("Item em branco")} disabled={travado} className="nt-caixa" onClick={() => mudar({ itens: marcarItem(itens, i.id, !i.feito) }, true)}><Icone n={i.feito ? "check_box" : "check_box_outline_blank"} t={18} /></button>
      <Campo valor={i.texto} rotulo={tr("Item da lista")} dica="" item={i.id} max={2000} travado={travado} mudar={(texto) => por(itens.map((x) => (x === i ? { ...x, texto } : x)))} tecla={tecla(i, vis)} colar={colar(i)} />
      {!travado && <Botao n="close" t={18} dica={tr("Excluir item")} onClick={() => { const v = vis.indexOf(i), perto = vis[v + 1] ?? vis[v - 1]; por(itens.filter((x) => x !== i)); if (perto) focar(perto.id); }} />}
    </li>
  );
  const nova = !travado && <div className="nt-item nt-item-novo"><Icone n="add" t={18} /><Campo valor="" rotulo={tr("Novo item da lista")} dica={tr("Item da lista")} max={2000} mudar={(t) => { if (t) novo(t); }} colar={colar()} tecla={(e) => { if (e.key === "Backspace" && abertos.length) { e.preventDefault(); focar(abertos.at(-1)!.id); } else if (e.key === "ArrowUp" && abertos.length) { e.preventDefault(); focar(abertos.at(-1)!.id); } else if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) e.preventDefault(); }} /></div>;
  return (
    <div className="nt-lista">
      {!p.novosNoFim && nova}<ul ref={ul}>{abertos.map((i) => linha(i, abertos))}</ul>{p.novosNoFim && nova}
      {feitos.length > 0 && <div className="nt-feitos"><button type="button" aria-expanded={aberta} onClick={() => setAberta(!aberta)}><Icone n={aberta ? "keyboard_arrow_down" : "chevron_right"} />{feitos.length === 1 ? tr("1 item concluído") : tr`${feitos.length} itens concluídos`}</button>{aberta && <ul>{feitos.map((i) => linha(i, feitos))}</ul>}</div>}
    </div>
  );
}

// --- Texto ----------------------------------------------------------------------------------------------

function TextoRico({ valor, mudar, travado, colarFotos }: { valor: string; mudar: (t: string) => void; travado: boolean; colarFotos: (e: ClipboardEvent) => boolean }) {
  const ref = useRef<HTMLDivElement>(null), [semTexto, setSem] = useState(!valor), conferir = () => { const d = ref.current!; setSem(!d.textContent && !d.querySelector("h1, h2") && d.querySelectorAll("div, br").length < 2); };
  // Só troca o que está na tela se for outra coisa: trocar tiraria o cursor do lugar.
  useLayoutEffect(() => { const d = ref.current!, v = limpar(valor); if (limpar(d.innerHTML) !== v) d.innerHTML = v; conferir(); }, [valor]);
  return <div ref={ref} className={"nt-texto" + (semTexto ? " nt-sem" : "")} contentEditable={!travado} role="textbox" aria-multiline="true" aria-label={tr("Nota")} data-dica-vazio={tr("Criar uma nota…")} suppressContentEditableWarning spellCheck
    onFocus={() => { try { document.execCommand("defaultParagraphSeparator", false, "div"); document.execCommand("styleWithCSS", false, "false"); } catch { /* o padrão serve */ } }}
    onInput={() => { conferir(); mudar(limpar(ref.current!.innerHTML)); }}
    onPaste={(e) => { if (colarFotos(e)) return; const h = e.clipboardData.getData("text/html"), t = e.clipboardData.getData("text/plain"); e.preventDefault(); const v = h ? limpar(h) : ""; if (v) document.execCommand("insertHTML", false, v); else if (t) document.execCommand(t.includes("\n") ? "insertHTML" : "insertText", false, t.includes("\n") ? deTexto(t) : t); }}
    onDrop={(e) => { if (!e.dataTransfer.files.length && e.dataTransfer.types.includes("text/html")) { e.preventDefault(); const t = e.dataTransfer.getData("text/plain"); if (t) document.execCommand("insertText", false, t); } }} />;
}

const FORMATOS: [string, string, string, string?][] = [["format_h1", tr("Título 1"), "formatBlock", "h1"], ["format_h2", tr("Título 2"), "formatBlock", "h2"], ["format_paragraph", tr("Texto normal"), "formatBlock", "div"], ["format_bold", tr("Negrito (Ctrl+B)"), "bold"], ["format_italic", tr("Itálico (Ctrl+I)"), "italic"], ["format_underlined", tr("Sublinhado (Ctrl+U)"), "underline"], ["format_clear", tr("Remover formatação"), "removeFormat"]];
function Formatar({ campo }: { campo: () => HTMLElement | null }) {
  const [, setVez] = useState(0);
  useEffect(() => { const f = () => setVez((v) => v + 1); document.addEventListener("selectionchange", f); return () => document.removeEventListener("selectionchange", f); }, []);
  const bloco = (() => { const s = getSelection(), e = s?.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode as Element : s.anchorNode.parentElement); return e && campo()?.contains(e) ? e.closest("h1, h2")?.nodeName.toLowerCase() ?? "div" : ""; })();
  const ligado = (c: string, v?: string) => { if (!bloco) return false; if (v) return bloco === v; try { return c !== "removeFormat" && document.queryCommandState(c); } catch { return false; } };
  return <div className="nt-formatar" role="toolbar" aria-label={tr("Formatar")}>{FORMATOS.map(([i, t, c, v]) => <button key={i} type="button" className={"redondo" + (ligado(c, v) ? " aberto" : "")} aria-pressed={ligado(c, v)} aria-label={t} data-dica={t} onPointerDown={(e) => e.preventDefault()} onClick={() => { campo()?.focus(); document.execCommand(c, false, v); if (c === "removeFormat") document.execCommand("formatBlock", false, "div"); setVez((x) => x + 1); }}><Icone n={i} /></button>)}</div>;
}

// --- Imagens --------------------------------------------------------------------------------------------

export function Imagens({ n, c, editor, abrir }: { n: Nota; c: Comum; editor?: boolean; abrir?: () => void }) {
  const [desenho, setDesenho] = useState<{ i: Imagem; d: Desenho }>();
  if (!n.imagens.length) return null;
  const abrirImagem = (i: Imagem) => { if (!editor) return abrir?.(); if (!i.desenho || n.excluida) return void window.open("/api/notas-imagens/" + i.id, "_blank", "noopener"); tentar(c.avisar, async () => { const d = await ler<Desenho | null>(`/notas-imagens/${i.id}/tracos`); if (d) setDesenho({ i, d }); }); };
  return (
    <div className="nt-imagens">{(editor ? n.imagens : n.imagens.slice(0, 6)).map((i) => <div key={i.id} style={{ flexGrow: i.largura / i.altura, flexBasis: Math.min(220, i.largura / i.altura * 90) }}><img src={"/api/notas-imagens/" + i.id} width={i.largura} height={i.altura} alt={i.desenho ? tr("Desenho") : tr("Imagem da nota")} draggable={false} loading="lazy" onClick={() => abrirImagem(i)} />
      {editor && !n.excluida && <Botao n="delete" t={18} dica={i.desenho ? tr("Remover desenho") : tr("Remover imagem")} onClick={() => tentar(c.avisar, () => tirarImagem(n.id, i.id))} />}</div>)}
      {desenho && createPortal(<NotaDesenho inicial={desenho.d} avisar={c.avisar} fechar={() => setDesenho(undefined)} salvar={(png, d) => porImagem(n.id, png, d, desenho.i.id)} />, document.body)}</div>
  );
}

// --- A nota aberta --------------------------------------------------------------------------------------

type Conteudo = Pick<Nota, "titulo" | "texto" | "lista" | "itens">;
const conteudo = ({ titulo, texto, lista, itens }: Nota): Conteudo => ({ titulo, texto, lista, itens });

/** A nota aberta, para ler e escrever. Não há botão de salvar: tudo é gravado enquanto se escreve. */
export function NotaEditor({ n, c, fechar, botao, focar: inicio = "texto", apagada }: { n: Nota; c: Comum; fechar: () => void; botao: string; focar?: "texto" | "nada"; apagada?: ReactNode }) {
  const raiz = useRef<HTMLDivElement>(null), titulo = useRef<HTMLTextAreaElement>(null), foco = useRef<{ id: string; pos?: number }>(undefined), [formatando, setFormatando] = useState(false), visual = useVisual(n), travado = !!n.excluida, [arrasta, setArrasta] = useState(false);
  const historia = useRef({ antes: [] as Conteudo[], depois: [] as Conteudo[], campo: "", quando: 0 }), [, refaz] = useState(0);
  const campo = () => raiz.current?.querySelector<HTMLElement>(".nt-texto") ?? null;
  const mudar = (x: Mudanca, ja?: boolean) => {
    const h = historia.current, k = Object.keys(x).join(), agora = Date.now(), v = nota(n.id) ?? n;
    if (ja || h.campo !== k || agora - h.quando > 900) { h.antes = [...h.antes.slice(-100), conteudo(v)]; refaz((y) => y + 1); }
    if (h.depois.length) { h.depois = []; refaz((y) => y + 1); } h.campo = k; h.quando = agora; mudarNota(n.id, x, ja);
  };
  const voltar = (de: "antes" | "depois", para: "antes" | "depois") => { const h = historia.current, x = h[de].pop(); if (!x) return; h[para].push(conteudo(nota(n.id) ?? n)); h.campo = ""; mudarNota(n.id, x); refaz((y) => y + 1); };
  const focar = (id: string, pos?: number) => { foco.current = { id, pos }; refaz((y) => y + 1); };
  useLayoutEffect(() => { const f = foco.current, e = f && raiz.current?.querySelector<HTMLTextAreaElement>(`[data-item="${f.id}"]`); if (!e) return; foco.current = undefined; e.focus(); const p = f.pos ?? e.value.length; e.setSelectionRange(p, p); });
  const noCorpo = () => { const e = campo() ?? raiz.current?.querySelector<HTMLElement>(".nt-item-novo textarea"); e?.focus(); if (e?.isContentEditable) { const s = getSelection()!; s.selectAllChildren(e); s.collapseToEnd(); } };
  useEffect(() => { if (inicio === "texto" && !travado) noCorpo(); return () => enviarTudo(); }, []); // eslint-disable-line
  const caixas = () => { const v = nota(n.id) ?? n; mudar(v.lista ? { lista: false, texto: deTexto(v.itens.map((i) => i.texto).join("\n")).replace(/^<div><br><\/div>$/, ""), itens: [] } : { lista: true, texto: "", itens: linhas(v.texto).map((t) => novoItem(t.slice(0, 2000))) }, true); setTimeout(noCorpo); };
  const colarFotos = (e: ClipboardEvent) => { const fs = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/")); if (!fs.length || e.clipboardData.types.includes("text/html") && e.clipboardData.getData("text/plain").trim()) return false; e.preventDefault(); porFotos(n.id, fs, c.avisar); return true; };
  const tecla = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || !raiz.current?.contains(e.target as Node) || (e.target as Element).closest(".menu-caixa")) return;
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), faz = e.key === "Escape" || ctrl && e.key === "Enter" ? fechar : travado || !ctrl ? undefined : k === "z" ? () => (e.shiftKey ? voltar("depois", "antes") : voltar("antes", "depois")) : k === "y" ? () => voltar("depois", "antes") : e.shiftKey && e.code === "Digit8" ? caixas : undefined;
    if (faz) { e.preventDefault(); e.stopPropagation(); faz(); }
  };
  const h = historia.current;
  return (
    <div ref={raiz} className={"nt-editor" + visual.className + (arrasta ? " nt-solta" : "")} style={visual.style} data-editor={n.id} onKeyDown={tecla}
      onDragOver={(e) => { if (!travado && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setArrasta(true); } }} onDragLeave={() => setArrasta(false)} onDrop={(e) => { setArrasta(false); if (!travado && e.dataTransfer.files.length) { e.preventDefault(); porFotos(n.id, e.dataTransfer.files, c.avisar); } }}>
      <div className="nt-editor-rola">
        <Imagens n={n} c={c} editor />
        <div className="nt-editor-alto"><Campo pronto={(x) => { titulo.current = x; }} classe="nt-titulo" valor={n.titulo} rotulo={tr("Título")} dica={tr("Título")} max={999} travado={travado} mudar={(t) => mudar({ titulo: t })} tecla={(e) => { if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); noCorpo(); } }} colar={(e) => { colarFotos(e); }} />
          {!travado && <Botao n={n.fixada ? "keep-fill" : "keep"} dica={n.fixada ? tr("Desafixar nota") : tr("Fixar nota")} onClick={() => mudarNota(n.id, { fixada: !n.fixada })} />}</div>
        {n.lista ? <ListaItens n={n} c={c} mudar={mudar} focar={focar} colarFotos={colarFotos} /> : <TextoRico valor={n.texto} travado={travado} mudar={(texto) => mudar({ texto })} colarFotos={colarFotos} />}
        <Fichas n={n} c={c} editor />
        <p className="nt-editada">{n.excluida ? tr("Nota na lixeira") + " · " : n.arquivada ? tr("Nota arquivada") + " · " : ""}{!n.rascunho && tr`Editada: ${dataLista(n.editada)}`}</p>
      </div>
      {formatando && !n.lista && !travado && <Formatar campo={campo} />}
      <div className="nt-editor-pe">{apagada ?? <Ferramentas ns={[n]} onde="editor" c={c} caixas={caixas} feito={fechar} antes={!n.lista && <button type="button" className={"redondo" + (formatando ? " aberto" : "")} aria-pressed={formatando} aria-label={tr("Formatar")} data-dica={tr("Formatar")} onPointerDown={(e) => e.preventDefault()} onClick={() => setFormatando(!formatando)}><Icone n="text_format" t={18} /></button>}
        extra={<><Botao n="undo" t={18} dica={tr("Desfazer")} desligado={!h.antes.length} onClick={() => voltar("antes", "depois")} /><Botao n="redo" t={18} dica={tr("Refazer")} desligado={!h.depois.length} onClick={() => voltar("depois", "antes")} /></>} />}
        <button type="button" className="texto nt-fechar" onClick={fechar}>{botao}</button></div>
    </div>
  );
}
