import { useState, type ReactNode } from "react";
import { corPessoa, rotulo, useFora } from "./util";
import type { Etiqueta } from "./api";

const arquivos = import.meta.glob<string>([
  "/node_modules/@material-symbols/svg-400/outlined/{inbox,star,star-fill,send,draft,all_inbox,report,delete,label,label-fill,edit,menu,search,close,refresh,more_vert,archive,mark_email_unread,mark_email_read,chevron_left,chevron_right,arrow_back,check_box,check_box_outline_blank,indeterminate_check_box,attach_file,download,contacts,mail,add,logout,move_to_inbox,image,arrow_drop_down,visibility,visibility_off,check,phone,description,picture_as_pdf,person_add,inbox-fill,send-fill,draft-fill,report-fill,delete-fill,all_inbox-fill,contacts-fill,mail-fill,business,notes,tune,settings,filter_alt}.svg",
], { query: "?raw", import: "default", eager: true });
const icones: Record<string, string> = {};
for (const [k, v] of Object.entries(arquivos)) icones[k.split("/").pop()!.replace(".svg", "")] = v.match(/ d="([^"]+)"/)?.[1] ?? "";

export function Icone({ n, t = 20 }: { n: string; t?: number }) {
  return <svg className="icone" width={t} height={t} viewBox="0 -960 960 960" aria-hidden="true"><path d={icones[n]} fill="currentColor" /></svg>;
}

export function Botao({ n, dica, onClick, desligado, className = "", t }: { n: string; dica: string; onClick?: () => void; desligado?: boolean; className?: string; t?: number }) {
  return (
    <button type="button" className={"redondo " + className} aria-label={dica} data-dica={dica} disabled={desligado}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick?.(); }}><Icone n={n} t={t} /></button>
  );
}

export function Menu({ botao, children, alinhar = "esquerda" }: { botao: (abrir: () => void, aberto: boolean) => ReactNode; children: (fechar: () => void) => ReactNode; alinhar?: "esquerda" | "direita" }) {
  const [aberto, setAberto] = useState(false);
  const ref = useFora<HTMLDivElement>(aberto, () => setAberto(false));
  return (
    <div className="menu" ref={ref}>
      {botao(() => setAberto((x) => !x), aberto)}
      {aberto && <div className={"menu-caixa " + alinhar} role="menu">{children(() => setAberto(false))}</div>}
    </div>
  );
}

export function Avatar({ nome, email, t = 40 }: { nome: string; email: string; t?: number }) {
  const ini = (nome || email || "?").trim().match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "?";
  return <span className="avatar" style={{ background: corPessoa(email || nome), width: t, height: t, fontSize: t * 0.45 }} aria-hidden="true">{ini}</span>;
}

export function Chip({ e, tirar }: { e: Etiqueta; tirar?: () => void }) {
  const nome = rotulo(e);
  return (
    <span className={"chip cor-" + (e.cor || "padrao")} title={nome}>
      <span className="chip-nome">{nome.split("/").pop()}</span>
      {tirar && <button type="button" aria-label={`Remover o marcador ${nome}`} onClick={tirar}><Icone n="close" t={14} /></button>}
    </span>
  );
}

export function Marca({ grande }: { grande?: boolean }) {
  return <span className={"marca" + (grande ? " grande" : "")}><img src="/hmail.svg" alt="" /><span>Hmail</span></span>;
}

export function Rodape({ versao }: { versao: string }) {
  return (
    <footer className="rodape">Hmail - Versão {versao} - Desenvolvido por{" "}
      <a href="https://henrique.tec.br" target="_blank" rel="noopener noreferrer">Henrique Fagundes</a></footer>
  );
}

export function Dialogo({ titulo, children, fechar }: { titulo: string; children: ReactNode; fechar: () => void }) {
  return (
    <dialog className="dialogo" ref={(d) => { if (d && !d.open) d.showModal(); }} onCancel={(e) => { e.preventDefault(); fechar(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) fechar(); }}>
      <div className="dialogo-corpo"><h2>{titulo}</h2>{children}</div>
    </dialog>
  );
}
