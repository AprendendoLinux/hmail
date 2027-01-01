import { createContext, useContext, useEffect, useLayoutEffect, useState, type KeyboardEvent, type ReactNode, type SyntheticEvent } from "react";
import { useEscuro } from "./tema";
import { corPessoa, rotulo, useFora } from "./util";
import { useFoto } from "./avatares";
import type { Etiqueta } from "./api";
import { tr } from "./idioma";

const arquivos = import.meta.glob<string>([
  "/node_modules/@material-symbols/svg-400/outlined/{inbox,star,star-fill,send,draft,all_inbox,report,delete,label,label-fill,edit,menu,search,close,refresh,more_vert,archive,mark_email_unread,mark_email_read,chevron_left,chevron_right,arrow_back,check_box,check_box_outline_blank,indeterminate_check_box,attach_file,download,contacts,mail,info,add,logout,move_to_inbox,image,arrow_drop_down,visibility,visibility_off,check,mobile,call,description,picture_as_pdf,person_add,inbox-fill,send-fill,draft-fill,report-fill,delete-fill,all_inbox-fill,contacts-fill,mail-fill,business,notes,tune,settings,filter_alt,undo,redo,schedule_send,schedule_send-fill,event,print,photo_camera,key,shield,alternate_email,computer,keyboard,manage_accounts,dashboard,language,dns,group,admin_panel_settings,api,bolt,check_circle-fill,error-fill,do_not_disturb_on,format_size,format_bold,format_italic,format_underlined,format_color_text,format_align_left,format_align_center,format_align_right,format_list_numbered,format_list_bulleted,format_indent_decrease,format_indent_increase,format_quote,strikethrough_s,format_clear,match_case,link,mood,add_photo_alternate,ink_pen,minimize,open_in_full,close_fullscreen,open_in_new,reply,reply_all,forward,folder_zip,table,movie,music_note,more_horiz,code,drive_file_move,drag_indicator,delete_forever,radar,history,attachment,fullscreen,fullscreen_exit,remove,youtube_searched_for,left_panel_close,left_panel_open,image-fill,slideshow,label_important,label_important-fill,keyboard_arrow_up,keyboard_arrow_down,help,vertical_split,horizontal_split,view_headline,format_color_text,vignette,blur_on,passkey,mobile_lock_portrait,verified_user-fill,gpp_maybe-fill,shield_lock-fill,content_copy,calendar_month,calendar_month-fill,schedule,location_on,videocam,cancel-fill,lock,event_available,work,person,person-fill,repeat,notifications,cake,event-fill,task_alt,task_alt-fill,add_task,checklist,public,rss_feed,sync,event_busy,share,check_circle,celebration,radio_button_unchecked,timer,hourglass,calendar_clock,calendar_clock-fill,calendar_add_on,event_upcoming,date_range,edit_calendar,playlist_add,subdirectory_arrow_right,vertical_align_top,list_alt,target,lightbulb,lightbulb-fill,keep,keep-fill,palette,add_alert,brush,ink_marker,ink_highlighter,ink_eraser,lasso_select,grid_view,view_agenda,unarchive,restore_from_trash,format_h1,format_h2,format_paragraph,format_color_reset,new_label,grid_on,text_format,archive-fill,notifications-fill,group_add}.svg",
], { query: "?raw", import: "default", eager: true });
const icones: Record<string, string> = {};
for (const [k, v] of Object.entries(arquivos)) icones[k.split("/").pop()!.replace(".svg", "")] = v.match(/ d="([^"]+)"/)?.[1] ?? "";

export function Icone({ n, t = 20 }: { n: string; t?: number }) {
  return <svg className="icone" width={t} height={t} viewBox="0 -960 960 960" aria-hidden="true"><path d={icones[n]} fill="currentColor" /></svg>;
}

/** Nas barras de ações, a pessoa pode preferir palavras a ícones. No celular ficam os ícones. */
export const ComTexto = createContext(false);
export function Botao({ n, dica, onClick, desligado, className = "", t }: { n: string; dica: string; onClick?: () => void; desligado?: boolean; className?: string; t?: number }) {
  const texto = useContext(ComTexto);
  return (
    <button type="button" className={"redondo " + (texto ? "com-texto " : "") + className} aria-label={dica} data-dica={texto ? undefined : dica} disabled={desligado}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick?.(); }}><Icone n={n} t={t} />{texto && <span>{dica}</span>}</button>
  );
}

/** Dentro da mensagem e da janela de escrever, tudo é claro, mesmo no tema escuro. */
export const TemaLocal = createContext<"" | "claro">("");

/** `solto`: a caixa abre por cima de tudo, sem ser cortada pelo que rola ou fica em volta. */
export function Menu({ botao, children, alinhar = "esquerda", solto }: { botao: (abrir: () => void, aberto: boolean) => ReactNode; children: (fechar: () => void) => ReactNode; alinhar?: string; solto?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const ref = useFora<HTMLDivElement>(aberto, () => setAberto(false)), local = useContext(TemaLocal), escuro = useEscuro();
  // No menu lateral, que rola, a caixa aberta perto do fim ficaria cortada.
  useEffect(() => { if (aberto) ref.current?.closest(".lateral") && ref.current.querySelector(".menu-caixa")?.scrollIntoView({ block: "nearest" }); }, [aberto, ref]);
  useLayoutEffect(() => {
    const caixa = solto && aberto ? ref.current?.querySelector<HTMLElement>(":scope > .menu-caixa") : null;
    if (!caixa || !("popover" in HTMLElement.prototype)) return;
    caixa.popover = "manual"; caixa.showPopover();
    const por = () => {
      const b = ref.current!.getBoundingClientRect(), { clientWidth: l, clientHeight: a } = document.documentElement, w = caixa.offsetWidth, h = caixa.offsetHeight;
      caixa.style.left = Math.round(Math.max(8, Math.min(l - w - 8, alinhar === "direita" ? b.right - w : b.left))) + "px";
      caixa.style.top = Math.round(b.bottom + 4 + h <= a - 8 ? b.bottom + 4 : b.top - 4 - h >= 8 ? b.top - 4 - h : Math.max(8, a - 8 - h)) + "px";
    };
    por(); const o = new ResizeObserver(() => requestAnimationFrame(() => { if (caixa.isConnected) por(); })); o.observe(caixa); document.addEventListener("scroll", por, true);
    return () => { o.disconnect(); document.removeEventListener("scroll", por, true); };
  }, [aberto, solto, alinhar, ref]);
  return (
    <div className="menu" ref={ref}>
      {botao(() => setAberto((x) => !x), aberto)}
      {aberto && <div className={"menu-caixa " + alinhar + (solto ? " solto" : "")} role="menu" data-tema={local || (escuro ? "escuro" : "claro")}>{children(() => setAberto(false))}</div>}
    </div>
  );
}

/** `propria`: o endereço da foto de quem não tem caixa, como os administradores. */
export function Avatar({ nome, email, propria, t = 40 }: { nome: string; email: string; propria?: string; t?: number }) {
  const ini = (nome || email || "?").trim().match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "?";
  const daCaixa = useFoto(email), foto = propria ?? daCaixa;
  if (foto) return <img className="avatar" src={foto} width={t} height={t} alt="" />;
  return <span className="avatar" style={{ background: corPessoa(email || nome), width: t, height: t, fontSize: t * 0.45 }} aria-hidden="true">{ini}</span>;
}

export function Chip({ e, tirar }: { e: Etiqueta; tirar?: () => void }) {
  const nome = rotulo(e);
  return (
    <span className={"chip cor-" + (e.cor || "padrao")} title={nome}>
      <span className="chip-nome">{nome.split("/").pop()}</span>
      {tirar && <button type="button" aria-label={tr`Remover o marcador ${nome}`} onClick={tirar}><Icone n="close" t={14} /></button>}
    </span>
  );
}

/** Ícone e cor pelo tipo do arquivo. Sem uma extensão conhecida, vale o tipo que veio na mensagem. */
export function tipoDeArquivo(nome: string, tipo = ""): [string, string] {
  const x = nome.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  if (x === "pdf" || (!x && tipo === "application/pdf")) return ["picture_as_pdf", "#ea4335"];
  if (/^(png|jpe?g|jfif|gif|webp|bmp|ico|heic|tiff?|svg)$/.test(x) || (!x && tipo.startsWith("image/"))) return ["image", "#ea4335"];
  if (/^(xls[xm]?|csv|tsv|ods)$/.test(x)) return ["table", "#188038"];
  if (/^(pptx?|odp)$/.test(x)) return ["slideshow", "#e37400"];
  if (/^(zip|rar|7z|gz|tar)$/.test(x)) return ["folder_zip", "#5f6368"];
  if (/^(mp4|m4v|mov|avi|mkv|webm)$/.test(x)) return ["movie", "#ea4335"];
  if (/^(mp3|m4a|aac|wav|og[ga]|opus|flac)$/.test(x)) return ["music_note", "#e37400"];
  return ["notes", "#1a73e8"];
}

export function Marca({ grande }: { grande?: boolean }) {
  return <span className={"marca" + (grande ? " grande" : "")}><img src="/hmail.svg" alt="" /><span>{"Hmail"}</span></span>;
}

/** A versão do Hmail, para o rodapé das telas que se abrem por cima. */
export const Versao = createContext("");
export function Rodape({ versao }: { versao: string }) {
  return (
    <footer className="rodape">{tr("Hmail - Versão")} {versao} {tr("- Desenvolvido por")}{" "}
      <a href="https://henrique.tec.br" target="_blank" rel="noopener noreferrer">{"Henrique Fagundes"}</a></footer>
  );
}

/** `firme`: onde a pessoa digita, só os botões fecham. Um clique fora ou o Esc perderia o que foi escrito. */
export function Dialogo({ titulo, children, fechar, classe = "", firme }: { classe?: string; titulo: string; children: ReactNode; fechar: () => void; firme?: boolean }) {
  // O navegador fecha por conta própria no segundo Esc seguido (ou no segundo "voltar" do celular): aí ela reabre.
  const travas = firme && { closedby: "none" as const, onKeyDown: (e: KeyboardEvent) => { if (e.key === "Escape") e.preventDefault(); }, onClose: (e: SyntheticEvent<HTMLDialogElement>) => { if (e.target === e.currentTarget && e.currentTarget.isConnected) e.currentTarget.showModal(); } };
  return (
    <dialog className={"dialogo " + classe} ref={(d) => { if (d && !d.open) d.showModal(); }} onCancel={(e) => { e.preventDefault(); if (!firme) fechar(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget && !firme) fechar(); }} {...travas}>
      <div className="dialogo-corpo"><h2>{titulo}</h2>{children}</div>
    </dialog>
  );
}
