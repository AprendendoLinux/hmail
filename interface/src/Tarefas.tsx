import "./agenda.css";
import { useState, type ReactNode } from "react";
import { ler, type Preferencias } from "./api";
import { dataCurta, deIso, hora, inicioDoDia, iso, mais, mesmoDia, minutosDe, noDia } from "./agenda";
import { ComLinks, EscolherHora } from "./AgendaEvento";
import type { Avisar } from "./Compositor";
import { Botao, Dialogo, Icone, Menu } from "./pecas";
import { apagarFeitas, apagarTarefa, criarTarefa, lerTarefas, mudarTarefa, temHora, useTarefas, venceEm, type Tarefa } from "./tarefas";
import { local, tr } from "./idioma";

const diaSemana = new Intl.DateTimeFormat(local, { weekday: "long" });
/** "Hoje", "Amanhã", o dia da semana ou a data. */
export function quandoVence(t: Tarefa) {
  const d = venceEm(t); if (!d) return "";
  const hoje = inicioDoDia(new Date()), n = Math.round((+inicioDoDia(d) - +hoje) / 864e5), nome = n === 0 ? tr("Hoje") : n === 1 ? tr("Amanhã") : n === -1 ? tr("Ontem") : n > 1 && n < 7 ? diaSemana.format(d)[0].toUpperCase() + diaSemana.format(d).slice(1) : dataCurta(d);
  return temHora(t) ? `${nome}, ${hora(d)}` : nome;
}
const atrasada = (t: Tarefa) => { const d = venceEm(t); return !!d && !t.feita && (temHora(t) ? d < new Date() : d < inicioDoDia(new Date())); };

/** Abre a conversa de onde a tarefa veio. */
export async function abrirConversa(t: Tarefa, pref: Preferencias, avisar: Avisar) {
  try { const r = await ler<{ id: number }>(`/tarefas/conversa/${t.conversa}?individual=${pref.agrupar ? 0 : 1}`); location.hash = `#todos/${r.id}`; } catch (e) { avisar((e as Error).message); }
}

export default function Tarefas({ pref, avisar, fechar, abrirMenu }: { pref: Preferencias; avisar: Avisar; fechar?: () => void; abrirMenu?: ReactNode }) {
  const { tarefas, erro } = useTarefas(), [nova, setNova] = useState(""), [indo, setIndo] = useState(false), [aberta, setAberta] = useState(""), [feitas, setFeitas] = useState(false), [ordem, setOrdem] = useState<"minha" | "data">(() => (localStorage.getItem("hmail.tarefas") === "data" ? "data" : "minha")), [limpa, setLimpa] = useState(false);
  const tentar = async (f: () => Promise<unknown>) => { try { await f(); return true; } catch (e) { avisar((e as Error).message); return false; } };
  const faltam = tarefas?.filter((t) => !t.feita) ?? [], prontas = tarefas?.filter((t) => t.feita) ?? [];
  const grupos: [string, Tarefa[]][] = ordem === "minha" ? [["", faltam]] : (() => {
    const hoje = inicioDoDia(new Date()), g = (f: (d?: Date) => boolean) => faltam.filter((t) => f(venceEm(t))).sort((a, b) => +(venceEm(a) ?? 0) - +(venceEm(b) ?? 0));
    return [[tr("Atrasadas"), g((d) => !!d && d < hoje)], [tr("Hoje"), g((d) => !!d && mesmoDia(d, hoje))], [tr("Amanhã"), g((d) => !!d && mesmoDia(d, mais(hoje, 1)))], [tr("Depois"), g((d) => !!d && d >= mais(hoje, 2))], [tr("Sem data"), g((d) => !d)]].filter((x) => (x[1] as Tarefa[]).length) as [string, Tarefa[]][];
  })();
  const marcar = async (t: Tarefa) => { if (await tentar(() => mudarTarefa(t, { feita: !t.feita })) && !t.feita) avisar(tr("Tarefa concluída."), async () => { await mudarTarefa({ ...t, feita: true }, { feita: false }); return tr("Tarefa de volta na lista."); }); };
  const excluir = async (t: Tarefa) => { setAberta(""); if (await tentar(() => apagarTarefa(t))) avisar(tr("Tarefa excluída."), async () => { await criarTarefa(t); return tr("Tarefa de volta na lista."); }); };
  const linha = (t: Tarefa) => aberta === t.id ? <Editar key={t.id} t={t} fechar={() => setAberta("")} salvar={(x) => tentar(() => mudarTarefa(t, x))} excluir={() => excluir(t)} /> : (
    <li key={t.id} className={"tarefa" + (t.feita ? " feita" : "")}>
      <button type="button" className="redondo" role="checkbox" aria-checked={t.feita} aria-label={t.feita ? tr`Marcar “${t.titulo}” como não concluída` : tr`Concluir “${t.titulo}”`} onClick={() => marcar(t)}><Icone n={t.feita ? "check" : "radio_button_unchecked"} /></button>
      <div className="tarefa-texto"><button type="button" onClick={() => setAberta(t.id)}><strong>{t.titulo}</strong>{t.notas && <span>{t.notas}</span>}</button>
        {(t.vence || t.conversa) && <p>{t.vence && <small className={atrasada(t) ? "atrasada" : ""}><Icone n="event" t={14} />{quandoVence(t)}</small>}{t.conversa && <button type="button" onClick={() => abrirConversa(t, pref, avisar)}><Icone n="mail" t={14} />{tr("Abrir e-mail")}</button>}</p>}</div>
    </li>
  );
  return (
    <aside className={fechar ? "rapidas-painel painel-tarefas" : "tela-tarefas"} aria-label={tr("Tarefas")}>
      <header>{abrirMenu}<h2>{tr("Tarefas")}</h2>
        <Menu alinhar="direita" botao={(abrir) => <Botao n="more_vert" dica={tr("Opções das tarefas")} onClick={abrir} />}>{(f) => <>
          {([["minha", tr("Ordenar pelas mais novas")], ["data", tr("Ordenar pela data")]] as const).map(([k, t]) => <button key={k} type="button" role="menuitemradio" aria-checked={ordem === k} className="menu-item opcao-lista" onClick={() => { f(); setOrdem(k); localStorage.setItem("hmail.tarefas", k); }}>{ordem === k ? <Icone n="check" t={18} /> : <span />}{t}</button>)}<hr />
          <button type="button" role="menuitem" className="menu-item opcao-lista" disabled={!prontas.length} onClick={() => { f(); setLimpa(true); }}><span />{tr("Excluir as concluídas")}</button></>}</Menu>
        {fechar && <Botao n="close" dica={tr("Fechar")} onClick={fechar} />}</header>
      <form className="tarefa-nova" onSubmit={async (e) => { e.preventDefault(); if (!nova.trim() || indo) return; setIndo(true); if (await tentar(() => criarTarefa({ titulo: nova.trim() }))) setNova(""); setIndo(false); }}>
        <Icone n="add_task" /><input value={nova} maxLength={500} placeholder={tr("Adicionar uma tarefa")} aria-label={tr("Adicionar uma tarefa")} onChange={(e) => setNova(e.target.value)} />{nova.trim() && <button className="texto" disabled={indo}>{tr("Adicionar")}</button>}</form>
      <div className="tarefas-rolagem">
        {erro && <p className="faixa-erro">{erro} <button type="button" className="elo" onClick={() => lerTarefas()}>{tr("Tentar de novo")}</button></p>}
        {!tarefas && !erro && <div className="carregando" aria-label={tr("Carregando")} />}
        {tarefas && !faltam.length && <div className="tarefas-vazia"><Icone n="task_alt" t={40} /><p>{prontas.length ? tr("Tudo feito!") : tr("Nenhuma tarefa ainda.")}</p></div>}
        {grupos.map(([n, ts]) => <section key={n}>{n && <h3>{n}</h3>}<ul>{ts.map(linha)}</ul></section>)}
        {prontas.length > 0 && <section className="tarefas-feitas"><button type="button" aria-expanded={feitas} onClick={() => setFeitas(!feitas)}><Icone n={feitas ? "keyboard_arrow_down" : "chevron_right"} />{tr`Concluídas (${prontas.length})`}</button>{feitas && <ul>{prontas.slice(0, 200).map(linha)}</ul>}</section>}
      </div>
      {limpa && <Dialogo titulo={tr("Excluir as tarefas concluídas?")} fechar={() => setLimpa(false)}><p>{tr("Elas são apagadas aqui e no celular. Não dá para desfazer.")}</p>
        <div className="dialogo-pe"><button type="button" className="texto" autoFocus onClick={() => setLimpa(false)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => { setLimpa(false); tentar(apagarFeitas); }}>{tr("Excluir")}</button></div></Dialogo>}
    </aside>
  );
}

function Editar({ t, fechar, salvar, excluir }: { t: Tarefa; fechar: () => void; salvar: (x: Partial<Tarefa>) => Promise<boolean>; excluir: () => void }) {
  const [x, setX] = useState({ titulo: t.titulo, notas: t.notas, vence: t.vence }), d = venceEm(x), comHora = temHora(x), por = (vence: string) => setX({ ...x, vence }), hoje = new Date();
  const horaDe = (dia: Date, m: number) => noDia(dia, m).toISOString().replace(".000", "");
  return (
    <li className="tarefa-edita"><form onSubmit={async (e) => { e.preventDefault(); if (await salvar(x)) fechar(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); fechar(); } }}>
      <input autoFocus required maxLength={500} aria-label={tr("Título da tarefa")} value={x.titulo} onChange={(e) => setX({ ...x, titulo: e.target.value })} />
      <textarea rows={3} maxLength={8000} aria-label={tr("Detalhes")} placeholder={tr("Detalhes")} value={x.notas} onChange={(e) => setX({ ...x, notas: e.target.value })} />
      {/https?:/.test(x.notas) && <p className="tarefa-links"><ComLinks t={x.notas.match(/https?:\S+/g)!.join(" ")} /></p>}
      <div className="tarefa-quando">{!d ? <><button type="button" className="contorno" onClick={() => por(iso(hoje))}>{tr("Hoje")}</button><button type="button" className="contorno" onClick={() => por(iso(mais(hoje, 1)))}>{tr("Amanhã")}</button><button type="button" className="contorno" aria-label={tr("Escolher a data")} onClick={() => por(iso(mais(hoje, 7)))}><Icone n="event" t={18} /></button></>
        : <><input type="date" aria-label={tr("Data da tarefa")} value={iso(d)} onChange={(e) => e.target.value && por(comHora ? horaDe(deIso(e.target.value), minutosDe(d)) : e.target.value)} />
          {comHora ? <EscolherHora rotulo={tr("Hora da tarefa")} v={minutosDe(d)} mudar={(m) => por(horaDe(d, m))} /> : <button type="button" className="texto" onClick={() => por(horaDe(d, 9 * 60))}>{tr("Pôr hora")}</button>}
          <Botao n="close" dica={tr("Tirar a data")} t={18} onClick={() => por("")} /></>}</div>
      {comHora && <p className="fraco">{tr("O Hmail avisa nessa hora, se estiver aberto.")}</p>}
      <div className="tarefa-pe"><Botao n="delete" dica={tr("Excluir tarefa")} onClick={excluir} /><span className="empurra" /><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio">{tr("Salvar")}</button></div>
    </form></li>
  );
}
