import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import type { Preferencias } from "./api";
import { Dialogo } from "./pecas";
import { guarda } from "./util";
import { tr } from "./idioma";

/** Uma linha das configurações: o nome à esquerda e as opções à direita. */
export function Linha({ t, nota, elo, id, classe = "", children }: { t: string; nota?: string; elo?: ReactNode; id?: string; classe?: string; children: ReactNode }) {
  const h = useId();
  return (
    <section className={"ajuste " + classe} id={id} role="group" aria-labelledby={h}>
      <div className="ajuste-nome"><h2 id={h}>{t}</h2>{nota && <p>({nota})</p>}{elo}</div>
      <div className="ajuste-valor">{children}</div>
    </section>
  );
}

/** Uma escolha: o nome em negrito e, na mesma linha, a explicação. */
export function Opcao({ tipo = "radio", nome, t, d, marcada, desligada, mudar }: { tipo?: "radio" | "checkbox"; nome?: string; t: string; d?: string; marcada: boolean; desligada?: boolean; mudar: (v: boolean) => void }) {
  return <label className="ajuste-opcao"><input type={tipo} name={nome} checked={marcada} disabled={desligada} onChange={(e) => mudar(e.target.checked)} /><span><strong>{t}</strong>{d && " - " + d}</span></label>;
}

export function Opcoes<T extends string | boolean>({ nome, lista, atual, mudar }: { nome: string; lista: readonly (readonly [T, string, string?])[]; atual: T; mudar: (v: T) => void }) {
  return <>{lista.map(([v, t, d]) => <Opcao key={t} nome={nome} t={t} d={d} marcada={atual === v} mudar={() => mudar(v)} />)}</>;
}

type Mudancas = Partial<Preferencias>;
/** O que mais a aba salva, além das preferências. `salvar` recebe o que mudou e responde se deu certo. */
interface Extra { mudou?: boolean; ajeitar?: (p: Preferencias) => Mudancas; salvar?: (m: Mudancas) => Promise<boolean> }

/** As escolhas ficam em rascunho até "Salvar alterações". Sair antes disso pergunta o que fazer. */
export function useAjustes(pref: Preferencias, mudarPref: (p: Mudancas) => Promise<boolean>, avisar: (t: string) => void, { mudou: outra = false, ajeitar, salvar: antes }: Extra = {}) {
  const [r, setR] = useState<Mudancas>({}), [indo, setIndo] = useState(false), [destino, setDestino] = useState("");
  const v = useMemo(() => ({ ...pref, ...r }), [pref, r]), pronto = { ...v, ...ajeitar?.(v) };
  const dif = Object.fromEntries((Object.keys(r) as (keyof Preferencias)[]).filter((k) => JSON.stringify(pronto[k]) !== JSON.stringify(pref[k])).map((k) => [k, pronto[k]])) as Mudancas;
  const mudou = outra || Object.keys(dif).length > 0;
  useEffect(() => {
    guarda.sair = mudou ? setDestino : undefined;
    const f = (e: BeforeUnloadEvent) => { if (guarda.sair) e.preventDefault(); };
    addEventListener("beforeunload", f);
    return () => { guarda.sair = undefined; removeEventListener("beforeunload", f); };
  }, [mudou]);
  const sair = (h = "#entrada") => { guarda.sair = undefined; if (location.hash === h) dispatchEvent(new HashChangeEvent("hashchange")); else location.hash = h; };
  const salvar = async (h = "#entrada") => {
    const aqui = location.hash;
    setIndo(true); setDestino("");
    const { ferias, ...resto } = dif;
    if (!antes || await antes({ ...resto, ...(ferias && { ferias }) })) {
      guarda.sair = undefined;
      if (resto.idioma !== undefined) history.replaceState(null, "", h); // trocar o idioma recarrega a página
      if (!Object.keys(resto).length || await mudarPref(resto)) { avisar(tr("Suas preferências foram salvas.")); return sair(h); }
      if (resto.idioma !== undefined) history.replaceState(null, "", aqui);
      guarda.sair = setDestino;
    }
    setIndo(false);
  };
  const pe = (
    <div className="ajustes-pe"><button type="button" className="simples" disabled={!mudou || indo} onClick={() => salvar()}>{tr("Salvar alterações")}</button>
      <button type="button" className="simples" disabled={indo} onClick={() => sair()}>{tr("Cancelar")}</button>
      {destino && (
        <Dialogo titulo={tr("Salvar as alterações?")} fechar={() => setDestino("")}><p>{tr("Você mudou as configurações e ainda não salvou.")}</p>
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setDestino("")}>{tr("Cancelar")}</button><button type="button" className="texto" onClick={() => sair(destino)}>{tr("Descartar")}</button><button type="button" className="cheio" autoFocus onClick={() => salvar(destino)}>{tr("Salvar")}</button></div></Dialogo>
      )}</div>
  );
  return { v, mudar: (p: Mudancas) => setR((x) => ({ ...x, ...p })), pe };
}
