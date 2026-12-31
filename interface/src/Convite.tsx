import "./agenda.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ler } from "./api";
import { FUSO_LOCAL, hora, inicioDoDia, iso, limites, mais, quandoTexto, refazerAgenda, useItens, type Convidado, type EventoAgenda, type Resposta } from "./agenda";
import { ComLinks, Convidados, Respostas, semHtml } from "./AgendaEvento";
import { useEscrever } from "./Compositor";
import { Icone } from "./pecas";
import { textoDaRegra } from "./repeticao";
import { local, tr } from "./idioma";

interface Aberto { metodo: "REQUEST" | "CANCEL" | "REPLY" | "PUBLISH"; evento: EventoAgenda; responde?: Convidado; agenda: string; id: string; resposta: Resposta | "pendente"; convidado: boolean; estado: "novo" | "na-agenda" | "antigo" | "sumiu"; spam: boolean }
const mes = new Intl.DateTimeFormat(local, { month: "short" }), semana = new Intl.DateTimeFormat(local, { weekday: "short" });

/** O cartão de um convite, no alto da mensagem que o trouxe. */
export default function Convite({ id }: { id: number }) {
  const [c, setC] = useState<Aberto | null>(), [erro, setErro] = useState(""), [indo, setIndo] = useState(""), [feito, setFeito] = useState("");
  const caminho = `/mensagens/${id}/convite?fuso=${encodeURIComponent(FUSO_LOCAL)}`;
  const abrir = useCallback((s?: AbortSignal) => ler<Aberto | null>(caminho, s).then((x) => { setC(x); setErro(""); }, (e) => { if (!s?.aborted) setErro((e as Error).message); }), [caminho]);
  useEffect(() => { const a = new AbortController(); abrir(a.signal); return () => a.abort(); }, [abrir]);
  if (erro && !c) return <div className="convite"><p className="erro">{erro} <button type="button" className="texto" onClick={() => abrir()}>{tr("Tentar de novo")}</button></p></div>;
  if (!c || c.spam) return null;
  const e = c.evento, [ini, fim] = limites(e), org = e.convidados.find((x) => x.organizador), quem = org?.nome || org?.email;
  const responder = async (resposta: Resposta) => {
    setIndo(resposta || "guardar"); setErro(""); setFeito("");
    try { await api("POST", caminho, { resposta }); setFeito(resposta ? tr("Resposta enviada.") : tr("Evento na sua agenda.")); } catch (x) { setErro((x as Error).message); }
    await abrir(); setIndo(""); refazerAgenda();
  };
  const cabeca = (
    <><time className="convite-dia" dateTime={iso(ini)}><small>{mes.format(ini).replace(".", "")}</small><strong>{ini.getDate()}</strong><small>{semana.format(ini).replace(".", "")}</small></time>
      <div className="convite-meio"><h2 className={c.metodo === "CANCEL" ? "riscado" : ""}>{e.titulo || tr("(Sem título)")}</h2><p>{quandoTexto({ ini, fim, dia: e.diaInteiro })}{e.repete && !e.excecao && <small>{textoDaRegra(e.repete, ini)}</small>}</p></div></>
  );
  const ver = <a className="elo" href={`#agenda/dia/${iso(ini)}`}>{tr("Ver na agenda")}</a>;
  if (c.metodo === "REPLY") {
    const r = c.responde, n = r?.nome || r?.email || "";
    if (!r) return null;
    return <section className="convite curto" aria-label={tr("Resposta a um convite")}>{cabeca}<p className={"convite-nota " + r.resposta}><Icone n={r.resposta === "sim" ? "check_circle-fill" : r.resposta === "nao" ? "cancel-fill" : "help"} />{r.resposta === "sim" ? tr`${n} vai participar` : r.resposta === "nao" ? tr`${n} não vai participar` : tr`${n} talvez participe`}{c.agenda && ver}</p></section>;
  }
  if (c.metodo === "CANCEL") return <section className="convite curto" aria-label={tr("Evento cancelado")}>{cabeca}<p className="convite-nota nao"><Icone n="event_busy" />{e.excecao ? tr("Esta data foi cancelada") : tr("Este evento foi cancelado")}</p></section>;
  return (
    <section className="convite" aria-label={tr("Convite para um evento")}>
      {cabeca}
      <div className="convite-dados">
        {e.link && <p><Icone n="videocam" t={18} /><a href={e.link} target="_blank" rel="noopener noreferrer">{tr("Entrar na reunião")}</a></p>}
        {e.local && <p><Icone n="location_on" t={18} /><span><ComLinks t={e.local} /></span></p>}
        {quem && <details><summary><Icone n="group" t={18} /><span>{tr`Convite de ${quem}`}{e.convidados.length > 1 && <small>{e.convidados.length === 2 ? tr("1 convidado") : tr`${e.convidados.length - 1} convidados`}</small>}</span><Icone n="arrow_drop_down" t={18} /></summary><Convidados cs={e.convidados} /></details>}
        {e.descricao && c.metodo === "PUBLISH" && <p className="cartao-descricao"><ComLinks t={semHtml(e.descricao)} /></p>}
      </div>
      <NoDia ini={ini} evento={e} />
      <div className="convite-pe">
        {c.estado === "antigo" ? <span>{tr("Este convite foi substituído por outro mais novo.")} {ver}</span>
          : e.meu ? <span>{tr("Você organiza este evento.")} {ver}</span>
          : c.convidado ? <><span>{tr("Você vai?")}</span><Respostas atual={c.resposta} responder={responder} indo={indo} />{c.agenda && ver}</>
          : c.agenda ? <span>{tr("Este evento está na sua agenda.")} {ver}</span> : <button type="button" className="contorno" disabled={!!indo} onClick={() => responder("")}><Icone n="calendar_add_on" t={18} />{indo ? tr("Adicionando...") : tr("Adicionar à agenda")}</button>}
        {feito && <span className="convite-feito" role="status">{feito}</span>}{erro && <span className="erro" role="alert">{erro}</span>}
      </div>
    </section>
  );
}

/** O que já há na agenda no mesmo dia. */
function NoDia({ ini, evento }: { ini: Date; evento: EventoAgenda }) {
  const { pref, eu } = useEscrever(), de = useMemo(() => inicioDoDia(ini), [+inicioDoDia(ini)]), ate = useMemo(() => mais(de, 1), [de]); // eslint-disable-line
  const { itens, carregando } = useItens(de, ate, pref, eu), [a, b] = limites(evento), outros = itens.filter((i) => i.tipo === "evento" && i.ev?.uid !== evento.uid), choca = (i: { ini: Date; fim: Date; dia: boolean }) => !i.dia && !evento.diaInteiro && i.ini < b && i.fim > a;
  if (carregando) return <aside className="convite-agenda" />;
  const linhas = [...outros.map((i) => ({ k: i.chave, t: i.titulo, h: i.dia ? tr("Dia inteiro") : hora(i.ini), n: i.dia ? 0 : +i.ini, c: choca(i) ? " choca" : "" })), { k: "este", t: evento.titulo || tr("(Sem título)"), h: evento.diaInteiro ? tr("Dia inteiro") : hora(a), n: evento.diaInteiro ? 0 : +a, c: " este" }].sort((x, y) => x.n - y.n);
  const meio = linhas.findIndex((l) => l.k === "este"), perto = linhas.slice(Math.max(0, Math.min(meio - 2, linhas.length - 5)), Math.max(5, meio + 3));
  return (
    <aside className="convite-agenda" aria-label={tr("Sua agenda nesse dia")}><h3>{tr("Sua agenda nesse dia")}</h3>
      <ul>{perto.map((l) => <li key={l.k} className={l.c}><time>{l.h}</time><span>{l.t}</span></li>)}</ul>{!outros.length && <p>{tr("Nada mais marcado.")}</p>}</aside>
  );
}
