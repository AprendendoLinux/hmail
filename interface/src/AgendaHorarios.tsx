import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dataCurta, entre, hora, horaCurta, inicioDoDia, lerOcupados, limites, mais, minutosDe, noDia, type EventoAgenda, type Rascunho } from "./agenda";
import { Avatar, Botao, Icone } from "./pecas";
import { tr } from "./idioma";

const HORA = 44, H = Array.from({ length: 24 }, (_, i) => i);
/** O dia de cada convidado, uma coluna por pessoa, para achar um horário em que todos possam. */
export function Disponibilidade({ x, antes, eu, por }: { x: Rascunho; antes?: EventoAgenda; eu: string; por: (i: Date, f: Date) => void }) {
  const [ini, fim] = limites(x), dia = inicioDoDia(ini), pessoas = useMemo(() => [{ email: eu, nome: tr("Você") }, ...x.convidados.filter((c) => c.email !== eu)], [x.convidados, eu]), quem = pessoas.map((p) => p.email).join();
  const [oc, setOc] = useState<Record<string, [number, number][]>>(), [erro, setErro] = useState(""), rolo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = new AbortController(); setErro("");
    lerOcupados(dia, quem.split(","), c.signal).then((r) => {
      const fora = antes && !antes.diaInteiro ? limites(antes).map(Number) : [];
      setOc(Object.fromEntries(Object.entries(r).map(([e, v]) => [e, v.map((o) => [+new Date(o.De), +new Date(o.Ate)] as [number, number]).filter(([a, b]) => !(a === fora[0] && b === fora[1])).map(([a, b]) => [Math.max(0, (a - +dia) / 6e4), Math.min(1440, (b - +dia) / 6e4)] as [number, number])])));
    }, (e) => { if (!c.signal.aborted) setErro((e as Error).message); });
    return () => c.abort();
  }, [+dia, quem]); // eslint-disable-line
  const a = minutosDe(ini), b = entre(ini, fim) ? 1440 : minutosDe(fim), dur = +fim - +ini;
  useLayoutEffect(() => { rolo.current?.scrollTo({ top: Math.max(0, ((x.diaInteiro ? 9 * 60 : a) / 60 - 2) * HORA) }); }, [+dia]); // eslint-disable-line
  const livre = (e: string) => (oc?.[e] ? !oc[e].some(([p, q]) => p < b && q > a) : undefined);
  const todos = pessoas.every((p) => livre(p.email) !== false);
  /** O próximo horário do dia em que ninguém está ocupado. */
  const proximo = useMemo(() => { if (!oc || todos || x.diaInteiro) return; const cheios = Object.values(oc).flat(), d = dur / 6e4; for (let m = Math.ceil((a + 1) / 30) * 30; m + d <= 1440 && m <= 20 * 60; m += 30) if (!cheios.some(([p, q]) => p < m + d && q > m)) return m; }, [oc, a, b, todos, dur, x.diaInteiro]);
  const ir = (d: Date) => por(d, x.diaInteiro ? mais(d, entre(ini, fim)) : new Date(+d + dur)), colunas = { gridTemplateColumns: `52px repeat(${pessoas.length}, minmax(112px, 1fr))` };
  return (
    <div className="horarios">
      <div className="horarios-topo"><Botao n="chevron_left" dica={tr("Dia anterior")} t={18} onClick={() => ir(mais(ini, -1))} /><Botao n="chevron_right" dica={tr("Próximo dia")} t={18} onClick={() => ir(mais(ini, 1))} /><strong>{dataCurta(dia)}</strong>
        <span className={todos ? "todos" : "alguem"}>{!oc ? "" : pessoas.length < 2 ? tr("Adicione convidados para ver os horários deles") : todos ? tr("Horário livre para todos os colegas") : tr("Alguém está ocupado neste horário")}</span>
        {proximo !== undefined && <button type="button" className="texto" onClick={() => ir(noDia(dia, proximo))}>{tr`Usar ${hora(noDia(dia, proximo))}`}</button>}</div>
      {erro ? <p className="erro">{erro}</p> : <div className="horarios-rolo" ref={rolo}>
        <div className="horarios-quem" style={colunas}><span />{pessoas.map((p) => { const l = livre(p.email); return <div key={p.email} title={p.email} className={l === false ? "ocupado" : ""}><Avatar nome={p.nome === tr("Você") ? "" : p.nome} email={p.email} t={24} /><span>{p.nome || p.email}</span>{l !== undefined && <Icone n={l ? "check_circle" : "event_busy"} t={16} />}</div>; })}</div>
        <div className="horarios-corpo" style={{ ...colunas, height: 24 * HORA }} onClick={(e) => { if (x.diaInteiro) return; const m = Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / HORA * 2) * 30; ir(noDia(dia, Math.max(0, Math.min(1410, m)))); }}>
          <div className="horarios-horas">{H.slice(1).map((h) => <span key={h} style={{ top: h * HORA }}>{horaCurta(noDia(dia, h * 60))}</span>)}</div>
          {pessoas.map((p) => <div key={p.email} className={"horarios-coluna" + (oc && !oc[p.email] ? " sem" : "")}>{oc && !oc[p.email] ? <em style={{ top: Math.max(0, a / 60 - 1.6) * HORA }}>{tr("É de fora: o horário dele não aparece aqui")}</em> : oc?.[p.email]?.map(([p1, q], k) => <i key={k} title={`${hora(noDia(dia, p1))} – ${hora(noDia(dia, q))}`} style={{ top: p1 / 60 * HORA, height: Math.max(4, (q - p1) / 60 * HORA) }}>{tr("Ocupado")}</i>)}</div>)}
          <b className={todos ? "" : "choca"} style={{ top: a / 60 * HORA, height: Math.max(18, (b - a) / 60 * HORA) }}><span>{x.titulo || tr("(Sem título)")}</span></b></div></div>}
    </div>
  );
}
