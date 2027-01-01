import "./agenda.css";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { corTarefas, letraSobre, PRINCIPAL } from "./agenda";
import type { Preferencias } from "./api";
import { useAtalhos } from "./atalhos";
import type { Avisar } from "./Compositor";
import { Botao, Icone } from "./pecas";
import { JanelaTarefa } from "./TarefaJanela";
import { ESTRELA, Lista, NomeDaLista } from "./Tarefas";
import { useListas, useTarefas } from "./tarefas";
import { useCelular } from "./util";
import { tr } from "./idioma";

/** Passa da agenda para as tarefas e volta. */
export function AgendaOuTarefas({ atual }: { atual: "agenda" | "tarefas" }) {
  return <nav className="agenda-ou-tarefas" aria-label={tr("Agenda ou tarefas")}>{([["agenda", "calendar_month", tr("Mudar para a agenda")], ["tarefas", "task_alt", tr("Mudar para as tarefas")]] as const).map(([k, n, t]) => <a key={k} href={"#" + k} aria-label={t} data-dica={t} aria-current={k === atual ? "page" : undefined}><Icone n={k === atual ? n + "-fill" : n} /></a>)}</nav>;
}

// As listas desmarcadas ficam com as agendas desmarcadas, com outro nome: aqui só saem da tela, e os avisos delas continuam.
const chave = (id: string) => "lista/" + id;

/** As tarefas em tela cheia: as listas marcadas, uma ao lado da outra. */
export default function AreaTarefas({ estrela, pref, mudarPref, avisar, alternar, gaveta, marca, conta, trilho, rodape, veu }: { estrela: boolean; pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<boolean>; avisar: Avisar; alternar: () => void; gaveta: boolean; marca: ReactNode; conta: ReactNode; trilho: ReactNode; rodape: ReactNode; veu: ReactNode }) {
  const p = pref.agenda, listas = useListas(p.listas), { tarefas, erro } = useTarefas(), celular = useCelular(), [janela, setJanela] = useState<"" | "tarefa" | "lista">(""), [fechada, setFechada] = useState(false);
  const vistas = listas?.filter((l) => !p.ocultas.includes(chave(l.id))) ?? [], cor = corTarefas(p), criar = () => setJanela("tarefa");
  const alternarLista = (id: string) => mudarPref({ agenda: { ...p, ocultas: p.ocultas.includes(chave(id)) ? p.ocultas.filter((x) => x !== chave(id)) : [...p.ocultas, chave(id)] } });
  const leva = useRef(""), sobre = useRef(""), [alvo, setAlvo] = useState("");
  /** Arrastar o nome de uma lista sobre outro muda a ordem delas, no menu e nas colunas. Vale a que estiver destacada, mesmo soltando no espaço entre os nomes. */
  const reordenar = (de: string, para: string) => {
    leva.current = sobre.current = ""; setAlvo("");
    const ids = listas?.map((l) => l.id) ?? [], a = ids.indexOf(de), b = ids.indexOf(para); if (a < 0 || b < 0 || a === b) return;
    ids.splice(b, 0, ...ids.splice(a, 1)); mudarPref({ agenda: { ...p, listas: ids } });
  };
  useAtalhos({ c: criar });
  const coluna = (id: string, nome: string) => <section key={id} className="coluna" aria-label={nome}><Lista id={id} pref={pref} avisar={avisar} titulo={<h2 title={nome}>{nome}</h2>} /></section>;
  const link = (href: string, icone: string, nome: string, ativo = false, classe = "") => <a href={href} className={"item " + classe + (ativo ? " ativo" : "")} aria-current={ativo ? "page" : undefined} aria-label={nome} title={nome}><Icone n={ativo ? icone + "-fill" : icone} /><span className="nome">{nome}</span></a>;
  return (
    <>
      <header className="topo topo-agenda topo-tarefas">
        <div className="topo-marca"><Botao n="menu" dica={tr("Menu principal")} onClick={alternar} t={24} />{marca}</div>
        <h1>{estrela ? tr("Com estrela") : tr("Tarefas")}</h1>
        {!celular && <AgendaOuTarefas atual="tarefas" />}
        <a className="redondo so-mesa" href="#configuracoes/agenda" aria-label={tr("Configurações da agenda")} data-dica={tr("Configurações da agenda")}><Icone n="settings" t={24} /></a>
        {conta}
      </header>
      <div className="corpo corpo-agenda">
        {veu}
        <nav className="lateral lateral-agenda lateral-tarefas" aria-label={tr("Listas de tarefas")}>
          <button type="button" className="escrever" aria-label={tr("Criar tarefa")} onClick={criar}><Icone n="add" t={24} /><span>{tr("Criar")}</span></button>
          {link("#entrada", "mail", tr("E-mail"), false, "so-movel")}
          {link("#agenda", "calendar_month", tr("Agenda"), false, "so-movel")}
          {link("#notas", "lightbulb", tr("Notas"), false, "so-movel")}
          {link("#tarefas", "task_alt", tr("Todas as tarefas"), !estrela)}
          {link("#tarefas/estrela", "star", tr("Com estrela"), estrela)}
          <section className="agendas"><header><button type="button" aria-expanded={!fechada} onClick={() => setFechada(!fechada)}>{tr("Listas")}<Icone n={fechada ? "keyboard_arrow_down" : "keyboard_arrow_up"} /></button></header>
            {!fechada && <ul onDragOver={(e) => { if (leva.current) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); reordenar(leva.current, sobre.current); }}>{listas?.map((l) => { const n = tarefas?.filter((t) => t.agenda === l.id && !t.feita).length; return <li key={l.id} draggable className={alvo === l.id ? "solta-antes" : ""} onDragStart={(e) => { leva.current = l.id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", l.nome); }} onDragEnd={() => { leva.current = sobre.current = ""; setAlvo(""); }} onDragOver={() => { if (leva.current && sobre.current !== l.id) setAlvo(sobre.current = l.id); }}><label title={l.nome}><input type="checkbox" checked={vistas.includes(l)} style={{ "--cor": cor, "--letra": letraSobre(cor) } as CSSProperties} onChange={() => { alternarLista(l.id); if (estrela) location.hash = "#tarefas"; }} /><span>{l.nome}</span></label>{!!n && <small aria-label={n === 1 ? tr("1 tarefa por fazer") : tr`${n} tarefas por fazer`}>{n}</small>}</li>; })}</ul>}
            <button type="button" className="nova-lista" onClick={() => setJanela("lista")}><Icone n="add" />{tr("Criar nova lista")}</button></section>
        </nav>
        <main className="painel tela-agenda tela-tarefas">
          <div className="quadro">{estrela ? coluna(ESTRELA, tr("Com estrela")) : !listas ? (erro ? coluna(PRINCIPAL, tr("Minhas tarefas")) : <div className="carregando" aria-label={tr("Carregando")} />) : vistas.length ? vistas.map((l) => coluna(l.id, l.nome)) : <p className="quadro-vazio">{tr("Marque uma lista no menu ao lado para vê-la aqui.")}</p>}</div>
          {rodape}
        </main>
        {trilho}
      </div>
      <button type="button" className="botao-escrever" aria-label={tr("Criar tarefa")} onClick={criar}><Icone n="add" t={24} />{tr("Criar")}</button>
      {janela === "tarefa" && <JanelaTarefa inicial={{ titulo: "", estrela, agenda: estrela || !vistas.length ? PRINCIPAL : vistas[0].id }} avisar={avisar} fechar={() => setJanela("")} />}
      {janela === "lista" && <NomeDaLista avisar={avisar} fechar={() => setJanela("")} pronta={() => { if (estrela) location.hash = "#tarefas"; }} />}
    </>
  );
}
