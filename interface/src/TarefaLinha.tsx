import "./agenda.css";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { dataCurta, dataLonga, deIso, hora, inicioDoDia, iso, mais, minutosDe, noDia, type PrefAgenda } from "./agenda";
import { ComLinks, EscolherHora, Personalizar } from "./AgendaEvento";
import { MesPequeno } from "./AgendaMes";
import { Botao, Dialogo, Icone } from "./pecas";
import { DIAS, lerRegra, seguirDia, textoDaRegra } from "./repeticao";
import { temHora, venceEm, type Campos, type Tarefa } from "./tarefas";
import { local, tr } from "./idioma";

const diaSemana = new Intl.DateTimeFormat(local, { weekday: "long" });
/** "Hoje", "Amanhã", o dia da semana, "3 dias atrás", "2 semanas atrás" ou a data. */
export function nomeDaData(d: Date) {
  const n = Math.round((+inicioDoDia(d) - +inicioDoDia(new Date())) / 864e5), semanas = Math.floor(-n / 7), x = diaSemana.format(d);
  return n === 0 ? tr("Hoje") : n === 1 ? tr("Amanhã") : n === -1 ? tr("Ontem") : n > 6 ? dataCurta(d) : n > 1 ? x[0].toUpperCase() + x.slice(1) : n > -7 ? tr`${-n} dias atrás` : semanas === 1 ? tr("1 semana atrás") : tr`${semanas} semanas atrás`;
}
export const quandoVence = (t: Pick<Tarefa, "vence">) => { const d = venceEm(t); return !d ? "" : temHora(t) && d >= mais(inicioDoDia(new Date()), -1) ? `${nomeDaData(d)}, ${hora(d)}` : nomeDaData(d); };
export const dataInteira = (t: Pick<Tarefa, "vence">) => { const d = venceEm(t); return !d ? "" : dataLonga(d) + (temHora(t) ? ", " + hora(d) : ""); };
export const atrasada = (t: Pick<Tarefa, "vence"> & { feita?: boolean }) => { const d = venceEm(t); return !!d && !t.feita && (temHora(t) ? d < new Date() : d < inicioDoDia(new Date())); };
export const passou = (dia: string) => deIso(dia) < inicioDoDia(new Date());

const comHoraDe = (dia: Date, m: number) => noDia(dia, m).toISOString().replace(".000", "");
/** O primeiro dia que a repetição pega, de hoje em diante. */
function primeiroDia(regra: string) { const { freq, dias } = lerRegra(regra), hoje = inicioDoDia(new Date()); return freq !== "WEEKLY" || !dias.length ? hoje : [0, 1, 2, 3, 4, 5, 6].map((n) => mais(hoje, n)).find((d) => dias.includes(DIAS[d.getDay()])) ?? hoje; }

/** Um campo de texto da altura do que está escrito. */
function Cresce({ valor, mudar, rotulo, dica, max, focar, tecla }: { valor: string; mudar: (v: string) => void; rotulo: string; dica: string; max: number; focar?: boolean; tecla?: (e: KeyboardEvent<HTMLTextAreaElement>) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const c = ref.current!; c.style.height = "auto"; c.style.height = c.scrollHeight + "px"; }, [valor]);
  useLayoutEffect(() => { const c = ref.current!; if (focar) { c.focus(); c.setSelectionRange(c.value.length, c.value.length); } }, []); // eslint-disable-line
  return <textarea ref={ref} rows={1} maxLength={max} aria-label={rotulo} placeholder={dica} value={valor} onChange={(e) => mudar(e.target.value)} onKeyDown={tecla} />;
}

/** O calendário com a hora e a repetição. `prazo`: só o dia. */
export function JanelaData({ x, prazo, parte, semana, fechar, usar }: { x: Pick<Campos, "vence" | "repete" | "prazo">; prazo?: boolean; parte?: boolean; semana: Pick<PrefAgenda, "semana">; fechar: () => void; usar: (c: Partial<Campos>) => void }) {
  const tem = prazo ? (x.prazo ? deIso(x.prazo) : venceEm(x)) : venceEm(x), [dia, setDia] = useState(() => inicioDoDia(tem ?? new Date())), [mes, setMes] = useState(dia), [min, setMin] = useState(() => (!prazo && tem && temHora(x) ? minutosDe(tem) : undefined)), [repete, setRepete] = useState(x.repete), [propria, setPropria] = useState(false);
  const escolher = (d: Date) => { setRepete((r) => seguirDia(r, d, min === undefined)); setDia(d); setMes(d); };
  return (
    <Dialogo firme titulo={prazo ? tr("Prazo") : tr("Data e hora")} fechar={fechar} classe="janela-data">
      <MesPequeno escolhendo mes={mes} sel={dia} pref={semana} navegar={setMes} escolher={escolher} />
      {!prazo && <ul className="data-opcoes">
        <li><Icone n="schedule" />{min === undefined ? <button type="button" className="data-abre" onClick={() => setMin(9 * 60)}>{tr("Definir horário")}</button> : <><EscolherHora rotulo={tr("Hora da tarefa")} v={min} mudar={setMin} /><span className="empurra" /><Botao n="close" dica={tr("Tirar a hora")} t={18} onClick={() => setMin(undefined)} /></>}</li>
        {!parte && <li><Icone n="repeat" /><button type="button" className="data-abre" onClick={() => setPropria(true)}>{repete ? textoDaRegra(repete, dia) : tr("Repetir")}</button>{repete && <Botao n="close" dica={tr("Não repetir")} t={18} onClick={() => setRepete("")} />}</li>}</ul>}
      <p className="fraco">{min === undefined ? tr("O Hmail avisa às 9h do dia, se estiver aberto.") : tr("O Hmail avisa nessa hora, se estiver aberto.")}</p>
      <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => usar(prazo ? { prazo: iso(dia) } : { vence: min === undefined ? iso(dia) : comHoraDe(dia, min), repete })}>{tr("Concluir")}</button></div>
      {propria && createPortal(<Personalizar regra={repete} ini={dia} dia={min === undefined} fechar={() => setPropria(false)} usar={(r) => { setRepete(r); setPropria(false); }} />, document.body)}
    </Dialogo>
  );
}

/** O que a lista pode pedir à linha aberta: gravar já o que foi escrito. */
export type Aberta = RefObject<(() => void) | undefined>;
/** O que está sendo escrito em cada linha aberta: a linha pode mudar de lugar na lista, e então é refeita. */
const escritas = new Map<string, { c: Campos; linhas: number }>();
const iguais = (a: Campos, b: Campos) => (Object.keys(a) as (keyof Campos)[]).every((k) => a[k] === b[k]);

/**
 * A linha em que se escreve, igual para criar e para mudar. Não há botão de salvar: o que foi escrito é gravado ao
 * clicar fora, com Esc ou com Enter, que também abre outra logo abaixo.
 */
export function LinhaEdita({ chave, inicial, nova, parte, recuada, semana, marca, acoes, aberta, salvar, sair, abaixo, sub, id }: { chave: string; inicial: Campos; nova?: boolean; parte?: boolean; recuada?: boolean; semana: Pick<PrefAgenda, "semana">; marca: ReactNode; acoes?: ReactNode; aberta: Aberta; salvar: (c: Campos) => void; sair: (foco?: boolean) => void; abaixo?: () => void; sub?: () => void; id?: string }) {
  const [x, setX] = useState(() => escritas.get(chave)?.c ?? inicial), [janela, setJanela] = useState<"" | "data" | "prazo" | "repete">(""), li = useRef<HTMLLIElement>(null), escrito = useRef(x), gravado = useRef(inicial), feito = useRef(false), d = venceEm(x), hoje = new Date();
  const mudar = (c: Partial<Campos>) => { escrito.current = { ...escrito.current, ...c }; escritas.set(chave, { c: escrito.current, linhas: escritas.get(chave)?.linhas ?? 1 }); setX(escrito.current); };
  const por = (vence: string) => { const n = venceEm({ vence }); mudar({ vence, repete: n ? seguirDia(x.repete, n, !temHora({ vence })) : "" }); };
  /** Uma tarefa nova só existe se algo foi escrito; a que já existe não fica sem título. */
  const firmar = () => {
    const e = escrito.current, titulo = e.titulo.trim(), c = { ...e, titulo: titulo || (nova ? tr("(sem título)") : gravado.current.titulo), notas: e.notas.trim() ? e.notas : "" };
    if (nova ? feito.current || !titulo && !c.notas : iguais(c, gravado.current)) return false;
    feito.current = true; gravado.current = c; vez.current.salvar(c); return true;
  };
  const vez = useRef({ salvar, sair, firmar }); vez.current = { salvar, sair, firmar };
  useLayoutEffect(() => {
    const e = escritas.get(chave); escritas.set(chave, { c: escrito.current, linhas: (e?.linhas ?? 0) + 1 });
    return () => {
      const e = escritas.get(chave)!; e.linhas--;
      setTimeout(() => { if (escritas.get(chave)?.linhas) return; escritas.delete(chave); vez.current.firmar(); }); // saiu de vez, e não só de lugar
    };
  }, [chave]);
  // Antes do foco da próxima linha, que não pode ser tomado por um clique fora desta.
  useLayoutEffect(() => {
    const gravar = () => { vez.current.firmar(); }, fora = (e: Event) => { const a = e.target as Element | null; return !!a && !li.current?.contains(a) && !a.closest?.("dialog"); };
    let mouse = false;
    // Fecha no clique, e não ao apertar o botão: a lista mudaria de lugar sob o ponteiro, e o clique cairia em outra coisa.
    const aperta = () => { mouse = true; }, clica = (e: Event) => { mouse = false; if (fora(e)) { gravar(); vez.current.sair(); } }, foca = (e: Event) => { if (!mouse && fora(e)) { gravar(); vez.current.sair(); } };
    document.addEventListener("pointerdown", aperta, true); document.addEventListener("click", clica, true); document.addEventListener("focusin", foca, true); addEventListener("beforeunload", gravar, true); aberta.current = gravar;
    return () => { document.removeEventListener("pointerdown", aperta, true); document.removeEventListener("click", clica, true); document.removeEventListener("focusin", foca, true); removeEventListener("beforeunload", gravar, true); if (aberta.current === gravar) aberta.current = undefined; };
  }, [aberta]);
  const tecla = (notas: boolean) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); firmar(); sair(true); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && e.altKey && sub) { e.preventDefault(); firmar(); sub(); }
    else if (e.key === "Enter" && !notas) { e.preventDefault(); const gravou = firmar(); if (nova && !gravou || !abaixo) sair(true); else abaixo(); }
  };
  const ficha = (icone: string, texto: string, dica: string, abrir: () => void, tirar: () => void, tarde = false) => <span className={"data-ficha" + (tarde ? " atrasada" : "")}><button type="button" title={dica} onClick={abrir}><Icone n={icone} t={16} /><span>{texto}</span></button><button type="button" aria-label={tr`Remover ${texto}`} onClick={tirar}><Icone n="close" t={16} /></button></span>;
  return (
    <li ref={li} className={"tarefa editando" + (recuada ? " parte" : "")} data-tarefa={id}>
      {marca}
      <div className="tarefa-texto">
        <Cresce focar valor={x.titulo} max={500} rotulo={tr("Título da tarefa")} dica={tr("Título")} mudar={(v) => mudar({ titulo: v.replace(/\s*\n\s*/g, " ") })} tecla={tecla(false)} />
        <div className="tarefa-detalhes"><Icone n="notes" t={18} /><Cresce valor={x.notas} max={8000} rotulo={tr("Detalhes")} dica={tr("Detalhes")} mudar={(notas) => mudar({ notas })} tecla={tecla(true)} /></div>
        {/https?:/.test(x.notas) && <p className="tarefa-links"><ComLinks t={x.notas.match(/https?:\S+/g)!.join(" ")} /></p>}
        <div className="tarefa-fichas">
          {d ? ficha("schedule", quandoVence(x), dataInteira(x), () => setJanela("data"), () => por(""), atrasada(x)) : <>
            <button type="button" className="data-atalho" onClick={() => por(iso(hoje))}>{tr("Hoje")}</button><button type="button" className="data-atalho" onClick={() => por(iso(mais(hoje, 1)))}>{tr("Amanhã")}</button>
            <button type="button" className="data-atalho" aria-label={tr("Data e hora")} data-dica={tr("Data e hora")} onClick={() => setJanela("data")}><Icone n="schedule" t={18} /></button></>}
          {x.repete && d && ficha("repeat", textoDaRegra(x.repete, d), textoDaRegra(x.repete, d), () => setJanela("repete"), () => mudar({ repete: "" }))}
          {x.prazo && ficha("target", tr`Prazo: ${nomeDaData(deIso(x.prazo))}`, dataLonga(deIso(x.prazo)), () => setJanela("prazo"), () => mudar({ prazo: "" }), passou(x.prazo))}
          {!parte && !x.repete && <><span className="empurra" /><Botao n="repeat" dica={tr("Repetir")} onClick={() => setJanela("repete")} /></>}
        </div>
      </div>
      {acoes}
      {(janela === "data" || janela === "prazo") && createPortal(<JanelaData x={x} prazo={janela === "prazo"} parte={parte} semana={semana} fechar={() => setJanela("")} usar={(c) => { mudar(c); setJanela(""); }} />, document.body)}
      {janela === "repete" && createPortal(<Personalizar regra={x.repete} ini={d ?? inicioDoDia(hoje)} dia={!temHora(x)} fechar={() => setJanela("")} usar={(repete) => { mudar({ repete, vence: x.vence || iso(primeiroDia(repete)) }); setJanela(""); }} />, document.body)}
    </li>
  );
}
