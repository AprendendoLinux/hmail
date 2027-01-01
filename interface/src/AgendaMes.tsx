import { useLayoutEffect, useRef, useState } from "react";
import { dataLonga, horaCurta, inicioDaSemana, inicioDoDia, iso, mais, maisMeses, mesmoDia, type Item, type PrefAgenda } from "./agenda";
import { Barras, classeDe, estiloDe, nomeCurto, useAgora, type Gestos } from "./AgendaGrade";
import { Balao } from "./AgendaEvento";
import { Botao } from "./pecas";
import { local, tr } from "./idioma";

const letra = new Intl.DateTimeFormat(local, { weekday: "narrow" }), nomeMes = new Intl.DateTimeFormat(local, { month: "long", year: "numeric" }), soMes = new Intl.DateTimeFormat(local, { month: "long" }), diaMes = new Intl.DateTimeFormat(local, { day: "numeric", month: "short" });
const maiuscula = (s: string) => s[0].toUpperCase() + s.slice(1);
export function semanasDoMes(d: Date, p: Pick<PrefAgenda, "semana">, seis = false) {
  const r: Date[][] = [];
  for (let s = inicioDaSemana(new Date(d.getFullYear(), d.getMonth(), 1), p.semana); seis ? r.length < 6 : s.getMonth() === d.getMonth() || s < d || r.length === 0; s = mais(s, 7)) r.push(Array.from({ length: 7 }, (_, i) => mais(s, i)));
  return seis ? r : r.filter((s) => s.some((x) => x.getMonth() === d.getMonth()));
}

export function Mes({ dia, itens, g, pref, irDia }: { dia: Date; itens: Item[]; g: Gestos; pref: PrefAgenda; irDia: (d: Date) => void }) {
  const agora = useAgora(), semanas = semanasDoMes(dia, pref).map((s) => (pref.fimDeSemana ? s : s.filter((d) => d.getDay() % 6))), area = useRef<HTMLDivElement>(null);
  const [linhas, setLinhas] = useState(3), [ver, setVer] = useState<{ dia: Date; onde: DOMRect }>();
  useLayoutEffect(() => { const el = area.current!, f = () => setLinhas(Math.max(1, Math.floor((el.clientHeight / semanas.length - 34) / 22))), o = new ResizeObserver(f); f(); o.observe(el); return () => o.disconnect(); }, [semanas.length]);
  const doDia = ver && itens.filter((i) => i.ini < mais(ver.dia, 1) && i.fim > ver.dia);
  return (
    <div className="mes" style={{ "--n": semanas[0].length } as React.CSSProperties}>
      <div className="mes-cabeca">{semanas[0].map((d) => <span key={+d}>{nomeCurto(d)}</span>)}</div>
      <div className="mes-semanas" ref={area}>
        {semanas.map((s) => (
          <div className="mes-semana" key={+s[0]}>
            {s.map((d, n) => <div key={+d} data-dia={iso(d)} className={"mes-dia" + (mesmoDia(d, agora) ? " hoje" : "") + (d.getMonth() !== dia.getMonth() ? " fora" : "")} style={{ gridColumn: n + 1 }}><button type="button" aria-label={dataLonga(d)} onClick={() => irDia(d)}>{d.getDate() === 1 ? diaMes.format(d) : d.getDate()}</button></div>)}
            <Barras dias={s} itens={itens.filter((i) => i.ini < mais(s[s.length - 1], 1) && (i.fim > s[0] || +i.ini === +i.fim))} g={g} agora={agora} linhas={linhas} verMais={(d, onde) => setVer({ dia: d, onde })} />
          </div>
        ))}
      </div>
      {ver && doDia && (
        <Balao onde={ver.onde} largura={260} fechar={() => setVer(undefined)} rotulo={dataLonga(ver.dia)}>
          <div className="mes-ver"><Botao n="close" dica={tr("Fechar")} onClick={() => setVer(undefined)} /><span>{nomeCurto(ver.dia)}</span><button type="button" onClick={() => irDia(ver.dia)}>{ver.dia.getDate()}</button>
            {doDia.map((i) => <button key={i.chave} type="button" className={(i.dia ? "tira" : "ponto") + classeDe(i, agora)} style={estiloDe(i)} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setVer(undefined); g.abrir(i, r); }}>{!i.dia && <><i /><span className="barra-hora">{horaCurta(i.ini)}</span></>}<span>{i.titulo}</span></button>)}
          </div>
        </Balao>
      )}
    </div>
  );
}

/** O calendário pequeno da lateral, do ano e do painel. */
export function MesPequeno({ mes, sel, pref, escolher, navegar, marcados, nome, so, escolhendo }: { escolhendo?: boolean; nome?: () => void; so?: Set<string>; mes: Date; sel?: Date; pref: Pick<PrefAgenda, "semana">; escolher: (d: Date) => void; navegar?: (d: Date) => void; marcados?: Set<string> }) {
  const hoje = new Date(), semanas = semanasDoMes(mes, pref, true);
  return (
    <div className="mesinho">
      <header>{nome ? <button type="button" className="mesinho-nome" onClick={nome}>{maiuscula(soMes.format(mes))}</button> : <strong>{maiuscula(nomeMes.format(mes))}</strong>}{navegar && <span><Botao n="chevron_left" dica={tr("Mês anterior")} t={18} onClick={() => navegar(maisMeses(mes, -1))} /><Botao n="chevron_right" dica={tr("Próximo mês")} t={18} onClick={() => navegar(maisMeses(mes, 1))} /></span>}</header>
      <div className="mesinho-grade">
        {semanas[0].map((d) => <span key={+d} aria-hidden="true">{letra.format(d)}</span>)}
        {semanas.flat().map((d) => <button key={+d} type="button" disabled={so && !so.has(iso(d))} aria-label={dataLonga(d)} aria-current={mesmoDia(d, hoje) ? "date" : undefined} className={(mesmoDia(d, hoje) && !((so || escolhendo) && sel && mesmoDia(d, sel)) ? "hoje" : sel && mesmoDia(d, sel) ? "sel" : "") + (d.getMonth() !== mes.getMonth() ? " fora" : "") + (marcados?.has(iso(d)) ? " tem" : "")} onClick={() => escolher(d)}>{d.getDate()}</button>)}
      </div>
    </div>
  );
}

export function Ano({ dia, pref, itens, irDia, irMes }: { dia: Date; pref: PrefAgenda; itens: Item[]; irDia: (d: Date) => void; irMes: (d: Date) => void }) {
  const marcados = new Set<string>();
  for (const i of itens) for (let d = inicioDoDia(i.ini), n = 0; d < i.fim && n < 370; d = mais(d, 1), n++) marcados.add(iso(d));
  return <div className="ano">{Array.from({ length: 12 }, (_, m) => { const mes = new Date(dia.getFullYear(), m, 1); return <MesPequeno key={m} mes={mes} pref={pref} nome={() => irMes(mes)} marcados={marcados} escolher={irDia} />; })}</div>;
}

const grupo = new Intl.DateTimeFormat(local, { month: "short", weekday: "short" });
/** Programação: só os dias que têm algo, um embaixo do outro. */
export function Programacao({ de, ate, itens, g, irDia, mostrarMais, vazio }: { de: Date; ate: Date; itens: Item[]; g: Gestos; irDia?: (d: Date) => void; mostrarMais?: () => void; vazio?: string }) {
  const agora = useAgora(), dias: { d: Date; is: Item[] }[] = [];
  for (let d = inicioDoDia(de); d < ate; d = mais(d, 1)) {
    const f = mais(d, 1), is = itens.filter((i) => i.ini < f && (i.fim > d || (+i.ini === +i.fim && i.ini >= d)));
    if (is.length || (mesmoDia(d, agora) && !vazio)) dias.push({ d, is });
  }
  return (
    <div className="programacao">
      {dias.map(({ d, is }) => (
        <section key={+d} className={mesmoDia(d, agora) ? "hoje" : ""}>
          <h2><button type="button" aria-label={dataLonga(d)} onClick={() => irDia?.(d)}>{d.getDate()}</button><span>{grupo.format(d)}</span></h2>
          <ul>{!is.length && <li className="nada">{tr("Nada na agenda de hoje.")}</li>}{is.map((i) => (
            <li key={i.chave}><button type="button" className={"linha-ev" + classeDe(i, agora)} style={estiloDe(i)} onClick={(e) => g.abrir(i, e.currentTarget.getBoundingClientRect())}><i /><span className="linha-hora">{i.dia ? tr("Dia inteiro") : `${mesmoDia(i.ini, d) ? horaCurta(i.ini) : "…"} – ${i.fim <= mais(d, 1) ? horaCurta(i.fim) : "…"}`}</span><strong>{i.titulo}</strong>{i.ev?.local && <span className="linha-local">{i.ev.local}</span>}</button></li>))}</ul>
        </section>
      ))}
      {!dias.length && vazio && <p className="vazio">{vazio}</p>}
      {mostrarMais && <p className="programacao-pe"><span>{tr`Mostrando até ${diaMes.format(mais(ate, -1))}`}</span> <button type="button" className="texto" onClick={mostrarMais}>{tr("Ver mais")}</button></p>}
    </div>
  );
}
