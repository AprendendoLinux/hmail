import { useState, type RefObject } from "react";
import type { EditorApi } from "./Editor";
import { emailValido } from "./escrita";
import { tr } from "./idioma";

/** O link no texto: a caixinha que pergunta o texto e o endereço. Vale para mensagens, assinaturas e a resposta automática. */
export function useLink(ed: RefObject<EditorApi | null>) {
  const [link, setLink] = useState<{ texto: string; url: string; a?: HTMLAnchorElement; faixa?: Range }>();
  const abrirLink = () => {
    const d = ed.current?.doc(), s = d?.getSelection();
    if (!d || !s) return;
    const faixa = s.rangeCount ? s.getRangeAt(0).cloneRange() : undefined, no = faixa?.startContainer, el = no instanceof (d.defaultView as unknown as typeof globalThis).Element ? no : no?.parentElement;
    const a = el?.closest("a") ?? undefined;
    setLink({ texto: a?.textContent ?? s.toString(), url: a?.getAttribute("href") ?? "", a, faixa });
  };
  const aplicarLink = () => {
    const d = ed.current?.doc();
    if (!link || !d) return;
    let u = link.url.trim();
    if (emailValido(u)) u = "mailto:" + u; else if (!/^(https?:|mailto:|tel:)/i.test(u)) u = "https://" + u;
    if (link.a) { link.a.href = u; if (link.texto.trim()) link.a.textContent = link.texto; ed.current!.trocou(); }
    else {
      ed.current!.foco();
      if (link.faixa) { const s = d.getSelection()!; s.removeAllRanges(); s.addRange(link.faixa); }
      const x = d.createElement("a"); x.href = u; x.textContent = link.texto.trim() || link.url.trim();
      if (link.faixa && !link.faixa.collapsed && link.faixa.toString() === link.texto) ed.current!.cmd("createLink", u); else ed.current!.cmd("insertHTML", x.outerHTML + "&nbsp;");
    }
    setLink(undefined);
  };
  // Dentro das configurações pode haver outro formulário em volta: Enter não pode enviá-lo.
  const caixaLink = link && (
    <form className="caixa-link" onSubmit={(x) => { x.preventDefault(); x.stopPropagation(); aplicarLink(); }} onKeyDown={(x) => { if (x.key === "Escape") { x.stopPropagation(); setLink(undefined); } }}>
      <input aria-label={tr("Texto do link")} placeholder={tr("Texto")} value={link.texto} onChange={(x) => setLink({ ...link, texto: x.target.value })} />
      <input aria-label={tr("Endereço do link")} placeholder={tr("Digite ou cole um link")} required autoFocus value={link.url} onChange={(x) => setLink({ ...link, url: x.target.value })} />
      <div>{link.a && <button type="button" className="texto" onClick={() => { link.a!.replaceWith(...link.a!.childNodes); ed.current!.trocou(); setLink(undefined); }}>{tr("Remover")}</button>}
        <button type="button" className="texto" onClick={() => setLink(undefined)}>{tr("Cancelar")}</button><button className="texto" disabled={!link.url.trim()}>{tr("Aplicar")}</button></div>
    </form>
  );
  return { abrirLink, caixaLink };
}
