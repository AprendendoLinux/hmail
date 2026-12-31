import "./agenda.css";
import { useEffect, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { ler, type Preferencias } from "./api";
import { dataCurta, deIso, hora, inicioDoDia, mais, mesmoDia, PRINCIPAL } from "./agenda";
import type { Avisar } from "./Compositor";
import { imprimirTarefas } from "./imprimir";
import { Botao, Dialogo, Icone, Menu } from "./pecas";
import { textoDaRegra } from "./repeticao";
import { CamposTarefa, type Campos } from "./TarefaJanela";
import { apagarFeitas, apagarLista, concluir, chaveDe, criarTarefa, daLista, excluir, gravarLista, lerTarefas, moverTarefa, mudarTarefa, partesDe, temHora, useListas, useTarefas, venceEm, type ComPartes, type ListaInfo, type Tarefa } from "./tarefas";
import { local, tr } from "./idioma";

const diaSemana = new Intl.DateTimeFormat(local, { weekday: "long" });
/** "Hoje", "Amanhã", o dia da semana ou a data. */
function nomeDaData(d: Date) {
  const hoje = inicioDoDia(new Date()), n = Math.round((+inicioDoDia(d) - +hoje) / 864e5), x = n === 0 ? tr("Hoje") : n === 1 ? tr("Amanhã") : n === -1 ? tr("Ontem") : n > 1 && n < 7 ? diaSemana.format(d)[0].toUpperCase() + diaSemana.format(d).slice(1) : dataCurta(d);
  return x;
}
const quandoVence = (t: Tarefa) => { const d = venceEm(t); return !d ? "" : temHora(t) ? `${nomeDaData(d)}, ${hora(d)}` : nomeDaData(d); };
const doPrazo = (t: Tarefa) => (t.prazo ? deIso(t.prazo) : undefined);
const atrasada = (t: Tarefa) => { const d = venceEm(t); return !!d && !t.feita && (temHora(t) ? d < new Date() : d < inicioDoDia(new Date())); };

/** Abre a conversa de onde a tarefa veio. */
export async function abrirConversa(t: Tarefa, pref: Preferencias, avisar: Avisar) {
  try { const r = await ler<{ id: number }>(`/tarefas/conversa/${t.conversa}?individual=${pref.agrupar ? 0 : 1}`); location.hash = `#todos/${r.id}`; } catch (e) { avisar((e as Error).message); }
}

/** A visão das tarefas com estrela, de todas as listas. */
export const ESTRELA = "estrela";
type Ordem = "minha" | "data" | "prazo" | "estrela" | "titulo";
const ORDENS: [Ordem, string][] = [["minha", tr("Minha ordem")], ["data", tr("Data")], ["prazo", tr("Prazo")], ["estrela", tr("Marcadas com estrela recentemente")], ["titulo", tr("Título")]];
const ordens = (): Record<string, Ordem> => { try { const x = JSON.parse(localStorage.getItem("hmail.tarefas.ordem") ?? "{}"); return x && typeof x === "object" ? x : {}; } catch { return {}; } };
function useOrdem(lista: string): [Ordem, (o: Ordem) => void] {
  const [, setVez] = useState(0), o = ordens()[lista];
  return [ORDENS.find(([k]) => k === o)?.[0] ?? (lista === ESTRELA ? "estrela" : "minha"), (n) => { localStorage.setItem("hmail.tarefas.ordem", JSON.stringify({ ...ordens(), [lista]: n })); setVez((v) => v + 1); }];
}

/** Uma lista inteira: o nome, as opções, as tarefas e as concluídas. Serve ao painel do lado e às colunas da tela cheia. */
export function Lista({ id, titulo, fim, pref, avisar, aoCriar, trocar }: { id: string; titulo: ReactNode; fim?: ReactNode; pref: Preferencias; avisar: Avisar; aoCriar?: (id: string) => void; trocar?: (id: string) => void }) {
  const { tarefas, erro } = useTarefas(), listas = useListas(pref.agenda.listas), [ordem, setOrdem] = useOrdem(id), info = listas?.find((l) => l.id === id), estrela = id === ESTRELA;
  const [nova, setNova] = useState(""), [aberta, setAberta] = useState(""), [parteDe, setParteDe] = useState(""), [feitas, setFeitas] = useState(false), [janela, setJanela] = useState<"" | "limpar" | "nome" | "excluir">(""), [alvo, setAlvo] = useState("");
  const tentar = async (f: () => Promise<unknown>) => { try { await f(); return true; } catch (e) { avisar((e as Error).message); return false; } };
  const quando = ordem === "prazo" ? doPrazo : venceEm, data = (t: Tarefa) => +(quando(t) ?? 9e15), porData = (a: Tarefa, b: Tarefa) => data(a) - data(b);
  const por: Record<Ordem, (a: Tarefa, b: Tarefa) => number> = { minha: () => 0, data: porData, prazo: porData, estrela: (a, b) => Number(b.estrela) - Number(a.estrela) || b.desde.localeCompare(a.desde), titulo: (a, b) => a.titulo.localeCompare(b.titulo, local) };
  const faltam: ComPartes[] = (estrela ? (tarefas ?? []).filter((t) => t.estrela && !t.feita).map((t) => ({ t, partes: [] })) : daLista(tarefas ?? [], id)).sort((a, b) => por[ordem](a.t, b.t));
  const prontas = estrela ? [] : (tarefas ?? []).filter((t) => t.agenda === id && t.feita), abertas = faltam.reduce((n, x) => n + 1 + x.partes.length, 0);
  const grupos: [string, ComPartes[]][] = ordem !== "data" && ordem !== "prazo" ? [["", faltam]] : (() => {
    const hoje = inicioDoDia(new Date()), g = (f: (d?: Date) => boolean) => faltam.filter((x) => f(quando(x.t)));
    return ([[tr("Anteriores"), g((d) => !!d && d < hoje)], [tr("Hoje"), g((d) => !!d && mesmoDia(d, hoje))], [tr("Amanhã"), g((d) => !!d && mesmoDia(d, mais(hoje, 1)))], [tr("Depois"), g((d) => !!d && d >= mais(hoje, 2))], [tr("Sem data"), g((d) => !d)]] as [string, ComPartes[]][]).filter((x) => x[1].length);
  })();

  // Arrastar: dentro da lista muda a ordem; para outra, muda de lista.
  const pousa = !estrela, arrasta = !estrela && ordem === "minha";
  const sobre = (e: DragEvent, chave: string) => { if (!levando || !pousa) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "move"; if (alvo !== chave) setAlvo(chave); };
  const soltar = (e: DragEvent, perto?: ComPartes, mae?: ComPartes, depois = false) => {
    const t = levando; setAlvo(""); levando = undefined; if (!t || !pousa) return;
    e.preventDefault(); e.stopPropagation();
    if (perto?.t.id === t.id && perto.t.agenda === t.agenda) return;
    if (ordem !== "minha") { if (t.agenda !== id) tentar(() => moverTarefa(t, id, "")); return; }
    // Quem tem partes não entra em outra: fica logo depois dela.
    const cabe = mae && !partesDe(t).length, irmas = cabe ? mae.partes : faltam.map((x) => x.t), i = irmas.findIndex((x) => x === (cabe ? perto!.t : (mae ?? perto)?.t));
    tentar(() => moverTarefa(t, id, cabe ? mae.t.uid : "", i < 0 ? undefined : irmas[i + (depois || mae && !cabe ? 1 : 0)]));
  };
  const baixo = (e: DragEvent) => { const r = e.currentTarget.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };

  const focar = (t: Tarefa) => setTimeout(() => document.querySelector<HTMLElement>(`[data-tarefa="${CSS.escape(t.id)}"] .tarefa-abre`)?.focus(), 60);
  const mexer = async (t: Tarefa, f: () => Promise<unknown>) => { focar(t); await tentar(f); focar(t); };
  /** Leva a tarefa para uma posição entre as irmãs. */
  const levarA = (t: Tarefa, para: number, mae?: ComPartes) => { const irmas = (mae ? mae.partes : faltam.map((y) => y.t)).filter((y) => y !== t); return mexer(t, () => moverTarefa(t, id, mae?.t.uid ?? "", irmas[para])); };
  const podeRecuar = (x: ComPartes, i: number, mae?: ComPartes) => !mae && ordem === "minha" && !estrela && !x.t.feita && !x.partes.length && !x.t.repete && i > 0 && !faltam[i - 1].t.repete;
  const recuar = (x: ComPartes, i: number) => mexer(x.t, () => moverTarefa(x.t, id, faltam[i - 1].t.uid));
  const soltarDe = (t: Tarefa, mae: ComPartes) => mexer(t, () => moverTarefa(t, id, "", faltam[faltam.indexOf(mae) + 1]?.t));
  const imprimir = () => imprimirTarefas(info?.nome ?? tr("Com estrela"), [...faltam.flatMap((x) => [x.t, ...x.partes]), ...(feitas ? prontas : [])].map((t) => ({ titulo: t.titulo, notas: t.notas, feita: t.feita, parte: !t.feita && faltam.some((x) => x.partes.includes(t)), quando: [quandoVence(t), t.prazo && tr`Prazo: ${dataCurta(deIso(t.prazo))}`].filter(Boolean).join(" · ") })));
  /** As teclas valem com o foco numa tarefa. */
  const tecla = (e: KeyboardEvent<HTMLLIElement>, x: ComPartes, i: number, mae?: ComPartes) => {
    if (!(e.target as Element).classList.contains("tarefa-abre")) return;
    const { t } = x, li = e.currentTarget, todas = [...li.closest(".tarefas-rolagem")!.querySelectorAll<HTMLElement>(".tarefa-abre")], ctrl = e.ctrlKey || e.metaKey, k = e.key, minha = ordem === "minha" && !estrela && !t.feita, fim = (mae ? mae.partes : faltam).length - 1;
    const faz = ctrl ? (k === "]" ? podeRecuar(x, i, mae) && (() => recuar(x, i)) : k === "[" ? mae && minha && (() => soltarDe(t, mae)) : k === "ArrowUp" ? minha && i > 0 && (() => levarA(t, e.shiftKey ? 0 : i - 1, mae)) : k === "ArrowDown" ? minha && i < fim && (() => levarA(t, e.shiftKey ? fim : i + 1, mae))
      : k === "Enter" && e.altKey ? !mae && !t.feita && !estrela && !t.repete && (() => setParteDe(chaveDe(t))) : k === "p" ? imprimir : k === "z" ? () => document.querySelector<HTMLElement>(".aviso-pe .desfazer")?.click() : k === "/" ? () => document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "?" })) : undefined)
      : e.altKey ? undefined : k === " " ? () => concluir(t, avisar) : k === "ArrowUp" || k === "ArrowDown" ? () => todas[todas.indexOf(e.target as HTMLElement) + (k === "ArrowUp" ? -1 : 1)]?.focus() : k === "Home" ? () => todas[0].focus() : k === "End" ? () => todas.at(-1)!.focus()
        : k === "." || k === "v" ? () => li.querySelector<HTMLElement>(".mais")?.click() : t.feita ? undefined : k === "s" || (k === "+" || k === "=") && !t.estrela || k === "-" && t.estrela ? () => tentar(() => mudarTarefa(t, { estrela: !t.estrela })) : undefined;
    if (faz === undefined) return;
    e.preventDefault(); e.stopPropagation(); if (faz) faz();
  };

  const linha = (x: ComPartes, i: number, mae?: ComPartes) => {
    const { t } = x;
    if (aberta === chaveDe(t)) return <Editar key={chaveDe(t)} t={t} fechar={() => setAberta("")} salvar={(c) => tentar(() => mudarTarefa(t, c))} excluir={() => { setAberta(""); excluir(t, avisar); }} />;
    return (
      <li key={t.agenda + chaveDe(t)} data-tarefa={t.id} onKeyDown={(e) => tecla(e, x, i, mae)} className={"tarefa" + (t.feita ? " feita" : "") + (mae ? " parte" : "") + (alvo === t.id + "a" ? " solta-antes" : alvo === t.id + "d" ? " solta-depois" : "")} draggable={arrasta && !t.feita}
        onDragStart={(e) => { levando = t; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", t.titulo); }} onDragEnd={() => { levando = undefined; setAlvo(""); }}
        onDragOver={(e) => !t.feita && ordem === "minha" && sobre(e, t.id + (baixo(e) ? "d" : "a"))} onDrop={(e) => !t.feita && soltar(e, x, mae, baixo(e))}>
        <button type="button" className="redondo" role="checkbox" aria-checked={t.feita} data-dica={t.feita ? tr("Marcar como não concluída") : tr("Marcar como concluída")} aria-label={t.feita ? tr`Marcar “${t.titulo}” como não concluída` : tr`Concluir “${t.titulo}”`} onClick={() => concluir(t, avisar)}><Icone n={t.feita ? "check" : "radio_button_unchecked"} /></button>
        <div className="tarefa-texto"><button type="button" className="tarefa-abre" onClick={() => setAberta(chaveDe(t))}><strong>{t.titulo}</strong>{t.notas && <span>{t.notas}</span>}</button>
          {(t.vence || t.prazo || t.conversa || estrela) && <p>{t.vence && <small className={atrasada(t) ? "atrasada" : ""} title={t.repete ? textoDaRegra(t.repete, venceEm(t)!) : undefined}><Icone n="event" t={14} />{quandoVence(t)}{t.repete && <Icone n="repeat" t={14} />}</small>}{t.prazo && <small className={!t.feita && doPrazo(t)! < inicioDoDia(new Date()) ? "atrasada" : ""}><Icone n="target" t={14} />{tr`Prazo: ${nomeDaData(doPrazo(t)!)}`}</small>}{t.conversa && <button type="button" onClick={() => abrirConversa(t, pref, avisar)}><Icone n="mail" t={14} />{tr("Abrir e-mail")}</button>}{estrela && <small className="de-lista">{listas?.find((l) => l.id === t.agenda)?.nome}</small>}</p>}</div>
        <Menu alinhar="direita" botao={(abrir, aberto) => <Botao n="more_vert" dica={tr`Opções de ${t.titulo}`} className={"mais" + (aberto ? " aberto" : "")} t={18} onClick={abrir} />}>{(f) => {
          const item = (n: string, texto: string, faz: () => unknown) => <button type="button" role="menuitem" className="menu-item" onClick={() => { f(); faz(); }}><Icone n={n} />{texto}</button>;
          return <>
            {item("edit", tr("Editar"), () => setAberta(chaveDe(t)))}
            {!t.feita && !mae && !estrela && !t.repete && item("subdirectory_arrow_right", tr("Adicionar uma subtarefa"), () => setParteDe(chaveDe(t)))}
            {podeRecuar(x, i, mae) && item("format_indent_increase", tr("Recuar"), () => recuar(x, i))}
            {mae && ordem === "minha" && item("format_indent_decrease", tr("Tirar o recuo"), () => soltarDe(t, mae))}
            {!t.feita && !estrela && ordem === "minha" && i > 0 && item("vertical_align_top", tr("Mover para o início"), () => levarA(t, 0, mae))}
            {item("delete", tr("Excluir"), () => excluir(t, avisar))}
            {(listas?.length ?? 0) > 1 && <><hr />{listas!.map((l) => <button key={l.id} type="button" role="menuitemradio" aria-checked={l.id === t.agenda} className="menu-item opcao-lista" onClick={() => { f(); if (l.id !== t.agenda) tentar(async () => { await moverTarefa(t, l.id, "", daLista(tarefas ?? [], l.id)[0]?.t); avisar(tr`Tarefa movida para “${l.nome}”.`); }); }}>{l.id === t.agenda ? <Icone n="check" t={18} /> : <span />}{l.nome}</button>)}</>}
          </>;
        }}</Menu>
        {!t.feita && <button type="button" className={"redondo estrela" + (t.estrela ? " ligada" : "")} aria-pressed={t.estrela} data-dica={t.estrela ? tr("Remover de “Com estrela”") : tr("Adicionar a “Com estrela”")} aria-label={t.estrela ? tr`Remover “${t.titulo}” de “Com estrela”` : tr`Adicionar “${t.titulo}” a “Com estrela”`} onClick={() => tentar(() => mudarTarefa(t, { estrela: !t.estrela }))}><Icone n={t.estrela ? "star-fill" : "star"} /></button>}
      </li>
    );
  };
  const criar = (titulo: string, mais: Partial<Tarefa> = {}) => tentar(() => criarTarefa({ titulo, agenda: estrela ? PRINCIPAL : id, estrela, ...mais }));
  return (
    <>
      <header>{titulo}
        <Menu alinhar="direita" botao={(abrir) => <Botao n="more_vert" dica={trocar ? tr("Opções das tarefas") : tr`Opções de ${info?.nome ?? tr("Com estrela")}`} onClick={abrir} />}>{(f) => <>
          <p className="menu-titulo">{tr("Classificar por")}</p>
          {ORDENS.filter(([k]) => !estrela || k === "data" || k === "estrela").map(([k, t]) => <button key={k} type="button" role="menuitemradio" aria-checked={ordem === k} className="menu-item opcao-lista" onClick={() => { f(); setOrdem(k); }}>{ordem === k ? <Icone n="check" t={18} /> : <span />}{t}</button>)}
          {!estrela && <><hr />
            {info?.lista && <><button type="button" role="menuitem" className="menu-item opcao-lista" onClick={() => { f(); setJanela("nome"); }}><span />{tr("Renomear lista")}</button><button type="button" role="menuitem" className="menu-item opcao-lista" onClick={() => { f(); setJanela("excluir"); }}><span />{tr("Excluir lista")}</button></>}
            <button type="button" role="menuitem" className="menu-item opcao-lista" onClick={() => { f(); imprimir(); }}><span />{tr("Imprimir lista")}</button>
            <button type="button" role="menuitem" className="menu-item opcao-lista" disabled={!prontas.length} onClick={() => { f(); setJanela("limpar"); }}><span />{tr("Excluir todas as tarefas concluídas")}</button></>}</>}</Menu>
        {fim}</header>
      <form className="tarefa-nova" onSubmit={async (e) => { e.preventDefault(); const titulo = nova.trim(); if (!titulo) return; setNova(""); if (!await criar(titulo)) setNova((v) => v || titulo); }}>
        <Icone n="add_task" /><input value={nova} maxLength={500} placeholder={tr("Adicionar uma tarefa")} aria-label={tr("Adicionar uma tarefa")} onChange={(e) => setNova(e.target.value)} />{nova.trim() && <button className="texto">{tr("Adicionar")}</button>}</form>
      <div className={"tarefas-rolagem" + (alvo === "fim" ? " solta-aqui" : "")} onDragOver={(e) => sobre(e, "fim")} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setAlvo(""); }} onDrop={(e) => soltar(e)}>
        {erro && <p className="faixa-erro">{erro} <button type="button" className="elo" onClick={() => lerTarefas()}>{tr("Tentar de novo")}</button></p>}
        {!tarefas && !erro && <div className="carregando" aria-label={tr("Carregando")} />}
        {tarefas && !abertas && <div className="tarefas-vazia"><Icone n={estrela ? "star" : "task_alt"} t={40} /><strong>{estrela ? tr("Nenhuma tarefa com estrela") : prontas.length ? tr("Todas as tarefas concluídas") : tr("Nenhuma tarefa ainda")}</strong><p>{estrela ? tr("Marque com a estrela as tarefas importantes para achá-las aqui.") : prontas.length ? tr("Bom trabalho!") : tr("Adicione o que você precisa fazer e acompanhe por aqui.")}</p></div>}
        {grupos.map(([n, xs]) => <section key={n}>{n && <h3>{n}</h3>}<ul>{xs.map((x, i) => [linha(x, i), ...x.partes.map((p, k) => linha({ t: p, partes: [] }, k, x)), parteDe === chaveDe(x.t) && <NovaParte key="nova" fechar={() => setParteDe("")} criar={(titulo) => criar(titulo, { mae: x.t.uid, ordem: (x.partes.at(-1)?.ordem ?? Date.now()) - 1 })} />])}</ul></section>)}
        {prontas.length > 0 && <section className="tarefas-feitas"><button type="button" aria-expanded={feitas} onClick={() => setFeitas(!feitas)}><Icone n={feitas ? "keyboard_arrow_down" : "chevron_right"} />{tr`Concluídas (${prontas.length})`}</button>{feitas && <ul>{prontas.slice(0, 200).map((t, i) => linha({ t, partes: [] }, i))}</ul>}</section>}
      </div>
      {janela === "limpar" && <Dialogo titulo={tr("Excluir as tarefas concluídas?")} fechar={() => setJanela("")}><p>{tr("Elas são apagadas aqui e no celular. Não dá para desfazer.")}</p>
        <div className="dialogo-pe"><button type="button" className="texto" autoFocus onClick={() => setJanela("")}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => { setJanela(""); tentar(() => apagarFeitas(id)); }}>{tr("Excluir")}</button></div></Dialogo>}
      {janela === "excluir" && info && <Dialogo titulo={tr`Excluir a lista “${info.nome}”?`} fechar={() => setJanela("")}><p>{abertas + prontas.length === 0 ? tr("Ela está vazia.") : abertas + prontas.length === 1 ? tr("A tarefa dela também é apagada, aqui e no celular. Não dá para desfazer.") : tr`As ${abertas + prontas.length} tarefas dela também são apagadas, aqui e no celular. Não dá para desfazer.`}</p>
        <div className="dialogo-pe"><button type="button" className="texto" autoFocus onClick={() => setJanela("")}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={async () => { setJanela(""); if (await tentar(() => apagarLista(id))) { avisar(tr("Lista excluída.")); trocar?.(PRINCIPAL); } }}>{tr("Excluir lista")}</button></div></Dialogo>}
      {janela === "nome" && info && <NomeDaLista l={info} avisar={avisar} fechar={() => setJanela("")} pronta={(n) => aoCriar?.(n)} />}
    </>
  );
}
let levando: Tarefa | undefined;

/** Criar uma lista, ou mudar o nome dela. */
export function NomeDaLista({ l, avisar, fechar, pronta }: { l?: ListaInfo; avisar: Avisar; fechar: () => void; pronta?: (id: string) => void }) {
  const [nome, setNome] = useState(l?.nome ?? ""), [erro, setErro] = useState(""), [indo, setIndo] = useState(false);
  return (
    <Dialogo firme titulo={l ? tr("Renomear lista") : tr("Nova lista")} fechar={fechar}>
      <form onSubmit={async (e) => { e.preventDefault(); setIndo(true); try { const id = await gravarLista(nome, l?.id); avisar(l ? tr("Lista alterada.") : tr`Lista “${nome.trim()}” criada.`); pronta?.(id); fechar(); } catch (x) { setErro((x as Error).message); setIndo(false); } }}>
        <label htmlFor="nome-lista">{tr("Nome da lista")}</label><div className="campo"><input id="nome-lista" autoFocus required maxLength={100} value={nome} onChange={(e) => setNome(e.target.value)} /></div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio" disabled={indo || !nome.trim()}>{l ? tr("Salvar") : tr("Criar")}</button></div>
      </form>
    </Dialogo>
  );
}

function NovaParte({ criar, fechar }: { criar: (titulo: string) => Promise<boolean>; fechar: () => void }) {
  const [t, setT] = useState("");
  return (
    <li className="tarefa parte nova-parte"><form onSubmit={async (e) => { e.preventDefault(); const titulo = t.trim(); if (!titulo) return; setT(""); if (!await criar(titulo)) setT((v) => v || titulo); }}>
      <Icone n="radio_button_unchecked" /><input autoFocus value={t} maxLength={500} placeholder={tr("Nova subtarefa")} aria-label={tr("Nova subtarefa")} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") fechar(); }} onBlur={() => { if (!t.trim()) fechar(); }} />{t.trim() && <button className="texto">{tr("Adicionar")}</button>}</form></li>
  );
}

function Editar({ t, fechar, salvar, excluir }: { t: Tarefa; fechar: () => void; salvar: (x: Partial<Tarefa>) => Promise<boolean>; excluir: () => void }) {
  const [x, setX] = useState<Campos>({ titulo: t.titulo, notas: t.notas, vence: t.vence, repete: t.repete, prazo: t.prazo });
  return (
    <li className="tarefa-edita"><form onSubmit={async (e) => { e.preventDefault(); if (await salvar(x)) fechar(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); fechar(); } }}>
      <CamposTarefa x={x} mudar={setX} parte={!!t.mae || partesDe(t).length > 0} />
      <div className="tarefa-pe"><Botao n="delete" dica={tr("Excluir tarefa")} onClick={excluir} /><span className="empurra" /><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio">{tr("Salvar")}</button></div>
    </form></li>
  );
}

/** As tarefas ao lado dos e-mails: uma lista de cada vez. */
export default function PainelTarefas({ pref, avisar, fechar }: { pref: Preferencias; avisar: Avisar; fechar: () => void }) {
  const listas = useListas(pref.agenda.listas), [qual, setQual] = useState(() => localStorage.getItem("hmail.tarefas.lista") ?? PRINCIPAL), [nova, setNova] = useState(false);
  const id = !listas || qual === ESTRELA || listas.some((l) => l.id === qual) ? qual : PRINCIPAL, ir = (x: string) => { localStorage.setItem("hmail.tarefas.lista", x); setQual(x); };
  useEffect(() => { if (id !== qual) setQual(id); }, [id, qual]);
  const nome = id === ESTRELA ? tr("Com estrela") : listas?.find((l) => l.id === id)?.nome ?? tr("Minhas tarefas"), opcao = (x: string, n: string) => <button key={x} type="button" role="menuitemradio" aria-checked={x === id} className="menu-item opcao-lista" onClick={() => ir(x)}>{x === id ? <Icone n="check" t={18} /> : <span />}{n}</button>;
  return (
    <aside className="rapidas-painel painel-agenda painel-tarefas" aria-label={tr("Tarefas")}>
      <Lista key={id} id={id} pref={pref} avisar={avisar} trocar={ir} titulo={<div><small>{tr("Tarefas")}</small><Menu botao={(abrir, aberto) => <button type="button" className="painel-dia" aria-expanded={aberto} onClick={abrir}><span>{nome}</span><Icone n="arrow_drop_down" /></button>}>{(f) => <div onClick={f}>{opcao(ESTRELA, tr("Com estrela"))}<hr />{(listas ?? []).map((l) => opcao(l.id, l.nome))}<hr /><button type="button" role="menuitem" className="menu-item opcao-lista" onClick={() => setNova(true)}><Icone n="add" t={18} />{tr("Criar uma nova lista")}</button></div>}</Menu></div>}
        fim={<><a className="redondo" href="#tarefas" aria-label={tr("Abrir as tarefas em tela cheia")} data-dica={tr("Abrir as tarefas em tela cheia")}><Icone n="open_in_new" /></a><Botao n="close" dica={tr("Fechar")} onClick={fechar} /></>} />
      {nova && <NomeDaLista avisar={avisar} fechar={() => setNova(false)} pronta={ir} />}
    </aside>
  );
}
