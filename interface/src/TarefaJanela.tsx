import "./agenda.css";
import { useState } from "react";
import { createPortal } from "react-dom";
import { deIso, iso, mais, minutosDe, noDia, PRINCIPAL } from "./agenda";
import { ComLinks, EscolherHora, EventoOuTarefa, Personalizar } from "./AgendaEvento";
import type { Avisar } from "./Compositor";
import { Botao, Dialogo, Icone } from "./pecas";
import { repeticoesProntas, seguirDia, textoDaRegra } from "./repeticao";
import { criarTarefa, mudarTarefa, partesDe, temHora, useListas, venceEm, type NovaTarefa, type Tarefa } from "./tarefas";
import { tr } from "./idioma";

export type Campos = Pick<Tarefa, "titulo" | "notas" | "vence" | "repete" | "prazo">;
/** Os mesmos campos na linha da lista e na janela. `parte`: quem é parte de outra tarefa, ou tem partes, não se repete. */
export function CamposTarefa({ x, mudar, parte }: { x: Campos; mudar: (x: Campos) => void; parte?: boolean }) {
  const [propria, setPropria] = useState(false), d = venceEm(x), comHora = temHora(x), hoje = new Date();
  const por = (vence: string) => { const n = venceEm({ vence }); mudar({ ...x, vence, repete: n ? seguirDia(x.repete, n, !temHora({ vence })) : "" }); };
  const horaDe = (dia: Date, m: number) => noDia(dia, m).toISOString().replace(".000", "");
  return (
    <>
      <input autoFocus required maxLength={500} aria-label={tr("Título da tarefa")} placeholder={tr("Título")} value={x.titulo} onChange={(e) => mudar({ ...x, titulo: e.target.value })} />
      <textarea rows={3} maxLength={8000} aria-label={tr("Detalhes")} placeholder={tr("Detalhes")} value={x.notas} onChange={(e) => mudar({ ...x, notas: e.target.value })} />
      {/https?:/.test(x.notas) && <p className="tarefa-links"><ComLinks t={x.notas.match(/https?:\S+/g)!.join(" ")} /></p>}
      <div className="tarefa-quando">{!d ? <><button type="button" className="contorno" onClick={() => por(iso(hoje))}>{tr("Hoje")}</button><button type="button" className="contorno" onClick={() => por(iso(mais(hoje, 1)))}>{tr("Amanhã")}</button><button type="button" className="contorno" aria-label={tr("Escolher a data")} onClick={() => por(iso(mais(hoje, 7)))}><Icone n="event" t={18} /></button></>
        : <><input type="date" aria-label={tr("Data da tarefa")} value={iso(d)} onChange={(e) => e.target.value && por(comHora ? horaDe(deIso(e.target.value), minutosDe(d)) : e.target.value)} />
          {comHora ? <EscolherHora rotulo={tr("Hora da tarefa")} v={minutosDe(d)} mudar={(m) => por(horaDe(d, m))} /> : <button type="button" className="texto" onClick={() => por(horaDe(d, 9 * 60))}>{tr("Pôr hora")}</button>}
          <Botao n="close" dica={tr("Tirar a data")} t={18} onClick={() => por("")} />
          {!parte && <span className="tarefa-repete"><Icone n="repeat" t={18} /><select aria-label={tr("Repetição")} value={x.repete} onChange={(e) => (e.target.value === "outra" ? setPropria(true) : mudar({ ...x, repete: e.target.value }))}>{repeticoesProntas(d, x.repete).map((r) => <option key={r} value={r}>{textoDaRegra(r, d)}</option>)}<option value="outra">{tr("Personalizar...")}</option></select></span>}</>}</div>
      <div className="tarefa-quando">{x.prazo ? <><Icone n="target" t={18} /><span>{tr("Prazo")}</span><input type="date" aria-label={tr("Prazo")} value={x.prazo} onChange={(e) => e.target.value && mudar({ ...x, prazo: e.target.value })} /><Botao n="close" dica={tr("Tirar o prazo")} t={18} onClick={() => mudar({ ...x, prazo: "" })} /></>
        : <button type="button" className="contorno" onClick={() => mudar({ ...x, prazo: d ? iso(d) : iso(hoje) })}><Icone n="target" t={18} />{tr("Adicionar prazo")}</button>}</div>
      {(d || x.prazo) && <p className="fraco">{comHora ? tr("O Hmail avisa nessa hora, se estiver aberto.") : tr("O Hmail avisa às 9h do dia, se estiver aberto.")}</p>}
      {propria && d && createPortal(<Personalizar regra={x.repete} ini={d} dia={!comHora} fechar={() => setPropria(false)} usar={(repete) => { mudar({ ...x, repete }); setPropria(false); }} />, document.body)}
    </>
  );
}

/** Criar ou mudar uma tarefa numa janela. `evento` troca para a de evento, levando o que já foi escrito. */
export function JanelaTarefa({ inicial, antes, avisar, fechar, evento }: { inicial?: NovaTarefa; antes?: Tarefa; avisar: Avisar; fechar: () => void; evento?: (x: NovaTarefa) => void }) {
  const base = antes ?? inicial, [x, setX] = useState<Campos>({ titulo: base?.titulo ?? "", notas: base?.notas ?? "", vence: base?.vence ?? "", repete: base?.repete ?? "", prazo: base?.prazo ?? "" }), [agenda, setAgenda] = useState(base?.agenda ?? PRINCIPAL), listas = useListas(), [erro, setErro] = useState(""), [indo, setIndo] = useState(false);
  return (
    <Dialogo firme titulo={antes ? tr("Editar tarefa") : tr("Nova tarefa")} fechar={fechar} classe="janela-tarefa">
      {evento && <EventoOuTarefa atual="tarefa" trocar={() => evento(x)} />}
      <form className="tarefa-edita" onSubmit={async (e) => { e.preventDefault(); setIndo(true); setErro(""); try { if (antes) await mudarTarefa(antes, { ...x, agenda }); else await criarTarefa({ ...inicial, ...x, agenda }); avisar(antes ? tr("Tarefa salva.") : tr("Tarefa criada.")); fechar(); } catch (y) { setErro((y as Error).message); setIndo(false); } }}>
        <CamposTarefa x={x} mudar={setX} parte={!!antes && (!!antes.mae || partesDe(antes).length > 0)} />
        {(listas?.length ?? 0) > 1 && <label className="tarefa-lista"><Icone n="list_alt" t={18} /><select aria-label={tr("Lista")} value={agenda} onChange={(e) => setAgenda(e.target.value)}>{listas!.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}</select></label>}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio" disabled={indo}>{indo ? tr("Salvando...") : tr("Salvar")}</button></div>
      </form>
    </Dialogo>
  );
}
