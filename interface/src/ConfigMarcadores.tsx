import { useState } from "react";
import { api, type Exibir, type Pasta, type Preferencias } from "./api";
import { ITENS, NovoMarcador, RemoverMarcador } from "./Lateral";
import { tr, local } from "./idioma";

const NOMES: Record<Exibir, string> = { mostrar: tr("mostrar"), ocultar: tr("ocultar"), naolidas: tr("mostrar em conversas não lidas") };
/** Nestes, "não lidas" vale quando há o que ver. */
const COM_NAO_LIDAS = ["programados", "rascunhos", "spam"];

function Escolha<T extends string | boolean>({ rotulo, lista, atual, mudar }: { rotulo: string; lista: [T, string][]; atual: T; mudar: (v: T) => void }) {
  return <div className="escolha" role="group" aria-label={rotulo}>{lista.map(([v, t]) => <button key={t} type="button" className="elo" aria-pressed={v === atual} onClick={() => { if (v !== atual) mudar(v); }}>{t}</button>)}</div>;
}

/** Aba Marcadores: onde cada um aparece. Vale na hora, sem "Salvar alterações". */
export function ConfigMarcadores({ pref, mudarPref, pastas, avisar }: { pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<boolean>; pastas: Pasta[]; avisar: (t: string) => void }) {
  const [novo, setNovo] = useState<{ edita?: Pasta }>(), [apaga, setApaga] = useState<Pasta>(), [indo, setIndo] = useState<number>();
  const marcadores = pastas.filter((p) => p.papel === "marcador");
  const mudar = async (p: Pasta, m: Partial<Pick<Pasta, "naLista" | "nasMensagens" | "noImap">>) => {
    setIndo(p.id);
    try { await api("PATCH", "/marcadores/" + p.id, m); } catch (e) { avisar((e as Error).message); }
    setIndo(undefined);
  };
  const imap = (p: Pasta, nome: string, fixo = false) => (
    <label title={fixo ? tr("O servidor sempre mostra esta pasta nos outros programas.") : undefined}><input type="checkbox" aria-label={tr`Mostrar no IMAP: ${nome}`} checked={fixo || p.noImap} disabled={fixo || indo === p.id} onChange={(e) => mudar(p, { noImap: e.target.checked })} /> {tr("Mostrar no IMAP")}</label>
  );
  const quantas = (n: number) => `${n.toLocaleString(local)} ${pref.agrupar ? (n === 1 ? tr("conversa") : tr("conversas")) : n === 1 ? tr("mensagem") : tr("mensagens")}`;
  const listas = (com: boolean) => (Object.entries(NOMES) as [Exibir, string][]).filter(([v]) => com || v !== "naolidas");
  return (
    <div className="marcadores-config">
      <table>
        <thead><tr><th>{tr("Marcadores do sistema")}</th><th>{tr("Exibir na lista de marcadores")}</th><td /><td /><td /></tr></thead>
        <tbody>{ITENS.map(([v, nome]) => {
          const p = pastas.find((x) => x.papel === v);
          return (
            <tr key={v}><th scope="row">{nome}</th>
              <td>{v !== "entrada" && <Escolha rotulo={tr`Exibir ${nome} na lista de marcadores`} lista={listas(COM_NAO_LIDAS.includes(v))} atual={pref.lista[v]} mudar={(x) => mudarPref({ lista: { ...pref.lista, [v]: x } })} />}</td>
              <td /><td /><td>{p && imap(p, nome, v !== "programados")}</td></tr>
          );
        })}</tbody>
      </table>
      <table>
        <thead><tr><th>{tr("Marcadores")}<button type="button" className="simples" onClick={() => setNovo({})}>{tr("Criar novo marcador")}</button></th><th>{tr("Exibir na lista de marcadores")}</th><th>{tr("Exibir na lista de mensagens")}</th><th>{tr("Ações")}</th><td /></tr></thead>
        <tbody>{marcadores.map((p) => (
          <tr key={p.id}><th scope="row">{p.nome}<small>{quantas(p.total)}</small></th>
            <td><Escolha rotulo={tr`Exibir ${p.nome} na lista de marcadores`} lista={listas(true)} atual={p.naLista} mudar={(naLista) => mudar(p, { naLista })} /></td>
            <td><span className="so-estreita">{tr("Exibir na lista de mensagens")}</span><Escolha rotulo={tr`Exibir ${p.nome} na lista de mensagens`} lista={[[true, tr("mostrar")], [false, tr("ocultar")]]} atual={p.nasMensagens} mudar={(nasMensagens) => mudar(p, { nasMensagens })} /></td>
            <td><div className="escolha"><button type="button" className="elo" aria-label={tr`Remover o marcador ${p.nome}`} onClick={() => setApaga(p)}>{tr("remover")}</button><button type="button" className="elo" aria-label={tr`Editar o marcador ${p.nome}`} onClick={() => setNovo({ edita: p })}>{tr("editar")}</button></div></td>
            <td>{imap(p, p.nome)}</td></tr>
        ))}</tbody>
      </table>
      {!marcadores.length && <p className="vazio">{tr("Você ainda não tem marcadores.")}</p>}
      <p className="marcadores-nota"><strong>{tr("Observação:")}</strong> {tr("remover um marcador não remove as mensagens que estão nele.")}</p>
      {apaga && <RemoverMarcador p={apaga} filhos={marcadores.filter((x) => x.nome.startsWith(apaga.nome + "/")).length} atual={false} fechar={() => setApaga(undefined)} avisar={avisar} />}
      {novo && <NovoMarcador pai={0} edita={novo.edita} marcadores={marcadores} fechar={() => setNovo(undefined)} avisar={avisar} />}
    </div>
  );
}
