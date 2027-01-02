import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CORES_EVENTO, dataCurta, dataLonga, deIso, entre, excluirEvento, FUSO_LOCAL, gravarEvento, hora, inicioDoDia, interessa, iso, limites, mais, minutosDe, noDia, novoEvento, PRINCIPAL, quando, quandoTexto, responderEvento, type AgendaInfo, type Convidado, type Escopo, type EventoAgenda, type Item, type Lembrete, type PrefAgenda, type Rascunho, type Resposta } from "./agenda";
import type { Preferencias } from "./api";
import { DescricaoFormatada, DescricaoRica, deTexto } from "./AgendaDescricao";
import { Disponibilidade } from "./AgendaHorarios";
import { MesPequeno } from "./AgendaMes";
import type { Gestos } from "./AgendaGrade";
import { DIAS, escreverRegra, lerRegra, nomeDoDia, noMes, posicao, repeticoesProntas, seguirDia, textoDaRegra, type Regra } from "./repeticao";
import { lerEnderecos, sem, usePessoas } from "./Destinatarios";
import { emailValido } from "./escrita";
import type { Avisar } from "./Compositor";
import { Avatar, Botao, Dialogo, Icone, Menu, Rodape, Versao } from "./pecas";
import { JanelaTarefa } from "./TarefaJanela";
import { concluir, excluir as excluirTarefa, venceEm, type NovaTarefa, type Tarefa } from "./tarefas";
import { copiar, useCelular, useFora } from "./util";
import { alemao, ingles, local, tr } from "./idioma";

/** Janela pequena perto de onde se clicou. No celular, ocupa o pé da tela. */
export function Balao({ onde, largura = 448, fechar, children, rotulo }: { onde: DOMRect; largura?: number; fechar: () => void; children: ReactNode; rotulo: string }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState<{ left: number; top: number }>(), celular = useCelular(), f = useRef(fechar);
  f.current = fechar;
  useLayoutEffect(() => {
    const el = ref.current!, ajustar = () => {
      const h = el.offsetHeight, L = innerWidth, A = innerHeight, m = 8;
      const left = onde.right + m + largura < L ? onde.right + m : onde.left - m - largura > 0 ? onde.left - m - largura : Math.max(m, Math.min(L - largura - m, onde.left + onde.width / 2 - largura / 2));
      setPos({ left, top: Math.max(m, Math.min(A - h - m, onde.top)) });
    };
    ajustar(); const o = new ResizeObserver(ajustar); o.observe(el); return () => o.disconnect();
  }, [onde, largura]);
  useEffect(() => {
    const voltar = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const clique = (e: Event) => { const a = e.target as Element; if (!ref.current?.contains(a) && !a.closest?.("dialog, .aviso-pe")) f.current(); }, tecla = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) { e.stopPropagation(); f.current(); voltar?.focus({ preventScroll: true }); } };
    document.addEventListener("pointerdown", clique); document.addEventListener("keydown", tecla, true);
    return () => { document.removeEventListener("pointerdown", clique); document.removeEventListener("keydown", tecla, true); };
  }, []);
  return <div ref={ref} role="dialog" aria-label={rotulo} tabIndex={-1} className={"balao" + (celular ? " no-pe" : "")} style={celular ? undefined : { width: largura, ...pos, visibility: pos ? "visible" : "hidden" }}>{children}</div>;
}

/** Endereços da web viram links; o resto continua texto. */
export function ComLinks({ t }: { t: string }) {
  return <>{t.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g).map((x, i) => (i % 2 ? <a key={i} href={x} target="_blank" rel="noopener noreferrer">{x}</a> : x))}</>;
}
/** Alguns programas mandam a descrição em HTML: aqui fica só o texto dela. */
export function semHtml(t: string) {
  if (!/<(br|p|a|b|i|ul|li|div|span|html)[\s/>]/i.test(t)) return t;
  const d = new DOMParser().parseFromString(t.replace(/<(br|\/p|\/li|\/div)\s*\/?>/gi, "\n"), "text/html");
  d.querySelectorAll("a[href]").forEach((a) => { const h = a.getAttribute("href")!; if (/^https?:/.test(h) && !a.textContent?.includes(h)) a.append(` (${h})`); });
  return (d.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

const UNIDADES: [number, string, string][] = [[10080, tr("semana"), tr("semanas")], [1440, tr("dia"), tr("dias")], [60, tr("hora"), tr("horas")], [1, tr("minuto"), tr("minutos")]];
export const unidadeDe = (m: number) => UNIDADES.find(([n]) => m && m % n === 0) ?? UNIDADES[3];
export function textoLembrete(l: Lembrete, dia: boolean) {
  const via = l.tipo === "email" ? tr(" por e-mail") : "";
  if (dia) { // às 9 da manhã do dia anterior são 900 minutos antes da meia-noite
    const d = Math.ceil(l.minutos / 1440), h = hora(noDia(new Date(2027, 0, 1), ((-l.minutos % 1440) + 1440) % 1440));
    return (d <= 0 ? tr`No dia, às ${h}` : d === 1 ? tr`1 dia antes, às ${h}` : tr`${d} dias antes, às ${h}`) + via;
  }
  if (l.minutos <= 0) return tr("Na hora do evento") + via;
  const [n, um, varios] = unidadeDe(l.minutos), q = l.minutos / n;
  return tr`${q} ${q === 1 ? um : varios} antes` + via;
}

const ICONE_RESPOSTA: Record<string, [string, string]> = { sim: ["check_circle-fill", tr("Vai")], nao: ["cancel-fill", tr("Não vai")], talvez: ["help", tr("Talvez")] };
export function Convidados({ cs }: { cs: Convidado[] }) {
  const n = (r: string) => cs.filter((c) => c.resposta === r).length, t = [n("sim") && tr`${n("sim")} sim`, n("nao") && tr`${n("nao")} não`, n("talvez") && tr`${n("talvez")} talvez`, n("") && tr`${n("")} aguardando`].filter(Boolean).join(", ");
  return (
    <div className="cartao-convidados"><p>{cs.length === 1 ? tr("1 convidado") : tr`${cs.length} convidados`}<small>{t}</small></p>
      <ul>{[...cs].sort((a, b) => Number(b.organizador) - Number(a.organizador)).map((c) => (
        <li key={c.email} title={c.email}><span className="com-resposta"><Avatar nome={c.nome} email={c.email} t={28} />{ICONE_RESPOSTA[c.resposta] && <span className={"selo " + c.resposta} aria-label={ICONE_RESPOSTA[c.resposta][1]}><Icone n={ICONE_RESPOSTA[c.resposta][0]} t={14} /></span>}</span><span>{c.nome || c.email}{(c.organizador || c.opcional) && <small>{c.organizador ? tr("Organizador") : tr("Opcional")}</small>}</span></li>))}</ul></div>
  );
}

/** Sim, Não e Talvez. */
export function Respostas({ atual, responder, indo }: { atual: string; responder: (r: Resposta) => void; indo?: string }) {
  return <span className="respostas" role="group" aria-label={tr("Sua resposta")}>{([["sim", tr("Sim")], ["nao", tr("Não")], ["talvez", tr("Talvez")]] as const).map(([k, t]) => <button key={k} type="button" className="contorno" aria-pressed={atual === k} disabled={!!indo} onClick={() => responder(k)}>{atual === k && <Icone n="check" t={16} />}{indo === k ? tr("Enviando...") : t}</button>)}</span>;
}

function Cartao({ i, onde, agendas, fechar, editar, excluir, duplicar, responder, pode, avisar, editarTarefa }: { editarTarefa: (t: Tarefa) => void; responder: (r: Resposta) => void; i: Item; onde: DOMRect; agendas: AgendaInfo[]; fechar: () => void; editar: () => void; excluir: () => void; duplicar: () => void; pode: boolean; avisar: Avisar }) {
  const e = i.ev, ag = agendas.find((a) => a.id === i.agenda), linha = (icone: string, x: ReactNode) => <div className="cartao-linha"><Icone n={icone} /><div>{x}</div></div>;
  return (
    <Balao onde={onde} fechar={fechar} rotulo={i.titulo}>
      <div className="cartao">
        <div className="cartao-acoes">{i.tarefa && <><Botao n="edit" dica={tr("Editar tarefa")} onClick={() => editarTarefa(i.tarefa!)} /><Botao n="delete" dica={tr("Excluir tarefa")} onClick={() => { fechar(); excluirTarefa(i.tarefa!, avisar); }} /></>}{e && pode && <><Botao n="edit" dica={tr("Editar evento")} onClick={editar} /><Botao n="delete" dica={tr("Excluir evento")} onClick={excluir} /></>}{e && !pode && ag?.grava && <><Botao n="edit" dica={tr("Cor e lembretes")} onClick={editar} /><Botao n="delete" dica={tr("Tirar da minha agenda")} onClick={excluir} /></>}
          {e && <Menu alinhar="direita" botao={(abrir) => <Botao n="more_vert" dica={tr("Mais opções")} onClick={abrir} />}>{(f) => <><button type="button" role="menuitem" className="menu-item" onClick={() => { f(); duplicar(); }}><Icone n="content_copy" />{tr("Duplicar")}</button>
            <button type="button" role="menuitem" className="menu-item" onClick={async () => { f(); await copiar([i.titulo, quandoTexto(i), e.local, e.link].filter(Boolean).join("\n")); avisar(tr("Dados do evento copiados.")); }}><Icone n="link" />{tr("Copiar os dados do evento")}</button></>}</Menu>}
          <Botao n="close" dica={tr("Fechar")} onClick={fechar} /></div>
        <div className="cartao-titulo"><i style={{ background: i.cor }} /><div><h2 className={e?.cancelado ? "riscado" : ""}>{i.titulo}</h2><p>{quandoTexto(i)}</p>{(e?.repete || i.tarefa?.repete) && <p className="fraco">{textoDaRegra(e?.repete || i.tarefa!.repete, i.ini)}</p>}{e?.cancelado && <p className="erro">{tr("Cancelado pelo organizador")}</p>}{i.nota && <p className="fraco">{i.nota}</p>}</div></div>
        {e?.link && linha("videocam", <a className="cheio" href={e.link} target="_blank" rel="noopener noreferrer">{tr("Entrar na reunião")}</a>)}
        {e?.local && linha("location_on", <ComLinks t={e.local} />)}
        {e && e.convidados.length > 0 && linha("group", <Convidados cs={e.convidados} />)}
        {e?.descricao && linha("notes", <div className="cartao-descricao">{e.descricaoHtml ? <DescricaoFormatada h={e.descricaoHtml} /> : <ComLinks t={semHtml(e.descricao)} />}</div>)}
        {e && e.lembretes.length > 0 && linha("notifications", e.lembretes.map((l, n) => <div key={n}>{textoLembrete(l, e.diaInteiro)}</div>))}
        {e && (e.privado || e.livre && !e.diaInteiro) && linha(e.privado ? "lock" : "event_available", [e.privado && tr("Particular"), e.livre && tr("Livre")].filter(Boolean).join(" · "))}
        {i.tarefa?.notas && linha("notes", <div className="cartao-descricao"><ComLinks t={i.tarefa.notas} /></div>)}
        {i.tarefa?.prazo && linha("target", tr`Prazo: ${dataLonga(deIso(i.tarefa.prazo))}`)}
        {i.pendentes && <ul className="pendentes">{i.pendentes.map((t) => <li key={t.agenda + t.id}><button type="button" className="redondo" aria-label={tr`Concluir “${t.titulo}”`} onClick={() => concluir(t, avisar)}><Icone n="radio_button_unchecked" /></button><button type="button" className="pendente" onClick={() => editarTarefa(t)}><strong>{t.titulo}</strong><small>{dataLonga(venceEm(t)!)}</small></button></li>)}</ul>}
        {(i.tarefa || i.pendentes) && linha("task_alt", <a className="elo" href="#tarefas" onClick={fechar}>{tr("Ver todas as tarefas")}</a>)}
        {ag && linha("event", <>{ag.nome}{ag.alheia && <small className="fraco"> · {ag.deFora ? tr("agenda de fora, só para ver") : tr("agenda de outra pessoa")}</small>}</>)}
      </div>
      {i.tarefa && !i.futura && <div className="cartao-pe"><span className="empurra" /><button type="button" className="texto" onClick={() => { fechar(); concluir(i.tarefa!, avisar); }}>{i.tarefa.feita ? tr("Marcar como não concluída") : tr("Marcar como concluída")}</button></div>}
      {e && !e.meu && e.resposta && !e.cancelado && ag?.grava && <div className="cartao-pe"><span>{tr("Você vai?")}</span><Respostas atual={e.resposta} responder={responder} /></div>}
    </Balao>
  );
}

const fmtDuracao = (m: number) => (m < 60 ? tr`${m} min` : tr`${(m / 60).toLocaleString(local, { maximumFractionDigits: 2 })} h`);
/** Hora digitada ou escolhida: "9", "930", "9:30" e "9pm" servem. */
export function EscolherHora({ v, mudar, desde, rotulo }: { v: number; mudar: (m: number) => void; desde?: number; rotulo: string }) {
  const [t, setT] = useState<string>(), [aberta, setAberta] = useState(false), lista = useRef<HTMLUListElement>(null), mostra = hora(noDia(new Date(2027, 0, 1), v));
  const opcoes = Array.from({ length: 96 }, (_, i) => (desde === undefined ? i * 15 : desde + (i < 2 ? i * 15 : (i - 1) * 30))).filter((m) => m < 1440 + (desde ?? 0)).slice(0, desde === undefined ? 96 : 49);
  useEffect(() => { if (aberta) (lista.current?.querySelector("[aria-selected=true]") ?? lista.current?.children[0])?.scrollIntoView({ block: "center" }); }, [aberta]);
  const ler = (s: string) => {
    const m = /^\s*(\d{1,2})(?:\s*[:hH.]\s*|(?=\d{2}\b))?(\d{2})?\s*([ap])?\.?m?\.?\s*$/i.exec(s);
    if (!m) return undefined;
    let h = Number(m[1]); const min = Number(m[2] ?? 0), x = m[3]?.toLowerCase();
    if (x) { if (h > 12) return undefined; h = h % 12 + (x === "p" ? 12 : 0); }
    return h < 24 && min < 60 ? h * 60 + min : undefined;
  };
  const firmar = () => { if (t !== undefined) { const m = ler(t); if (m !== undefined) mudar(m); setT(undefined); } setAberta(false); };
  return (
    <span className="hora"><input aria-label={rotulo} role="combobox" aria-expanded={aberta} value={t ?? mostra} onFocus={(e) => { e.target.select(); setAberta(true); }} onClick={() => setAberta(true)} onBlur={firmar} onChange={(e) => setT(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); firmar(); } else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setT(undefined); mudar((v + (e.key === "ArrowDown" ? 15 : -15) + 1440) % 1440); } }} />
      {aberta && <ul ref={lista} role="listbox">{opcoes.map((m) => <li key={m} role="option" aria-selected={m % 1440 === v} onPointerDown={(e) => { e.preventDefault(); setT(undefined); mudar(m % 1440); setAberta(false); }}>{hora(noDia(new Date(2027, 0, 1), m % 1440))}{desde !== undefined && m >= desde && <small> ({fmtDuracao(m - desde)})</small>}</li>)}</ul>}
    </span>
  );
}

/** `rotulo`: com outro nome no campo, serve para escolher pessoas fora da agenda, e ninguém é opcional. */
export function Convidar({ cs, mudar, eu, rotulo }: { cs: Convidado[]; mudar: (c: Convidado[]) => void; eu: string; rotulo?: string }) {
  const pessoas = usePessoas(true, true), [t, setT] = useState(""), [n, setN] = useState(0), q = sem(t.trim());
  const por = (es: { nome: string; email: string }[]) => {
    const novos = es.filter((x) => emailValido(x.email) && x.email.toLowerCase() !== eu && !cs.some((c) => c.email === x.email.toLowerCase()));
    if (novos.length) mudar([...cs, ...novos.map((x) => ({ nome: x.nome || (pessoas.find((p) => p.email === x.email.toLowerCase())?.nome ?? ""), email: x.email.toLowerCase(), resposta: "" as const, opcional: false, organizador: false }))]);
    if (novos.length || !es.some((x) => x.email)) setT("");
    setN(0);
  };
  const sug = q ? pessoas.filter((p) => !cs.some((c) => c.email === p.email) && p.email !== eu && (sem(p.nome).split(/\s+/).some((w) => w.startsWith(q)) || p.email.startsWith(q))).slice(0, 6) : [];
  return (
    <div className="convidar">
      <div className="campo"><input value={t} placeholder={rotulo ?? tr("Adicionar convidados")} aria-label={rotulo ?? tr("Adicionar convidados")} role="combobox" aria-expanded={sug.length > 0} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => { setT(e.target.value); setN(0); }} onBlur={() => { if (emailValido(t.trim())) por(lerEnderecos(t)); }}
        onPaste={(e) => { const c = e.clipboardData.getData("text"); if (/[,;\n]/.test(c.trim())) { e.preventDefault(); por(lerEnderecos(c)); } }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === "," || e.key === ";") { if (e.key !== "Enter" || t.trim()) e.preventDefault(); if (t.trim()) por(sug[n] && !emailValido(t.trim()) ? [sug[n]] : lerEnderecos(t)); } else if (sug.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setN((n + (e.key === "ArrowDown" ? 1 : sug.length - 1)) % sug.length); } }} /></div>
      {sug.length > 0 && <ul className="sugestoes" role="listbox">{sug.map((p, k) => <li key={p.email} role="option" aria-selected={k === n} onPointerDown={(e) => { e.preventDefault(); por([p]); }}><Avatar nome={p.nome} email={p.email} t={32} /><span><strong>{p.nome || p.email}</strong>{p.nome && <small>{p.email}</small>}</span></li>)}</ul>}
      {cs.length > 0 && <ul className="convidar-lista">{cs.map((c) => (
        <li key={c.email} title={c.email}><Avatar nome={c.nome} email={c.email} t={28} /><span>{c.nome || c.email}{(c.organizador || c.opcional) && <small>{c.organizador ? tr("Organizador") : tr("Opcional")}</small>}</span>
          {!c.organizador && <>{!rotulo && <Botao n="person" dica={c.opcional ? tr("Marcar como obrigatório") : tr("Marcar como opcional")} t={18} className={c.opcional ? "fraco" : ""} onClick={() => mudar(cs.map((x) => (x === c ? { ...x, opcional: !x.opcional } : x)))} />}<Botao n="close" dica={tr("Remover")} t={18} onClick={() => mudar(cs.filter((x) => x !== c))} /></>}</li>))}</ul>}
    </div>
  );
}

export function Lembretes({ ls, dia, mudar }: { ls: Lembrete[]; dia: boolean; mudar: (l: Lembrete[]) => void }) {
  const troca = (n: number, x: Partial<Lembrete>) => mudar(ls.map((l, i) => (i === n ? { ...l, ...x } : l)));
  return (
    <div className="lembretes">
      {ls.map((l, n) => {
        const [un] = unidadeDe(l.minutos), dias = Math.max(0, Math.ceil(l.minutos / 1440)), min = ((-l.minutos % 1440) + 1440) % 1440;
        return (
          <div key={n}><select aria-label={tr("Como avisar")} value={l.tipo} onChange={(e) => troca(n, { tipo: e.target.value as Lembrete["tipo"] })}><option value="aviso">{tr("Notificação")}</option><option value="email" disabled={l.tipo !== "email" && ls.some((y) => y.tipo === "email")}>{tr("E-mail")}</option></select>
            {dia ? <><input type="number" min={0} max={28} aria-label={tr("Dias antes")} value={dias} onChange={(e) => troca(n, { minutos: Math.min(28, Math.max(0, Number(e.target.value))) * 1440 - min })} /><span>{dias === 1 ? tr("dia antes, às") : tr("dias antes, às")}</span><EscolherHora rotulo={tr("Hora do lembrete")} v={min} mudar={(m) => troca(n, { minutos: dias * 1440 - m })} /></>
              : <><input type="number" min={0} max={999} aria-label={tr("Quanto antes")} value={l.minutos / un} onChange={(e) => troca(n, { minutos: Math.min(40320, Math.max(0, Math.round(Number(e.target.value))) * un) })} />
                <select aria-label={tr("Unidade")} value={un} onChange={(e) => troca(n, { minutos: Math.min(40320, l.minutos / un * Number(e.target.value)) })}>{[...UNIDADES].reverse().map(([m, , v]) => <option key={m} value={m}>{v}</option>)}</select></>}
            <Botao n="close" dica={tr("Remover lembrete")} t={18} onClick={() => mudar(ls.filter((_, i) => i !== n))} /></div>
        );
      })}
      {ls.length < 5 && <button type="button" className="texto" onClick={() => mudar([...ls, dia ? { tipo: "aviso", minutos: 900 } : { tipo: "aviso", minutos: 30 }])}>{tr("Adicionar notificação")}</button>}
    </div>
  );
}

export function Personalizar({ regra, ini, dia, fechar, usar }: { regra: string; ini: Date; dia: boolean; fechar: () => void; usar: (r: string) => void }) {
  const [r, setR] = useState<Regra>(() => { const x = regra ? lerRegra(regra) : { ...lerRegra("FREQ=WEEKLY"), dias: [DIAS[ini.getDay()]] }; return x.freq === "WEEKLY" && !x.dias.length ? { ...x, dias: [DIAS[ini.getDay()]] } : x; });
  const m = (x: Partial<Regra>) => setR({ ...r, ...x }), fim = r.vezes ? "vezes" : r.ate ? "ate" : "nunca";
  return (
    <Dialogo firme titulo={tr("Repetição personalizada")} fechar={fechar} classe="repeticao">
      <div className="repeticao-cada"><span>{tr("Repetir a cada")}</span><input type="number" min={1} max={99} aria-label={tr("Intervalo")} value={r.cada} onChange={(e) => m({ cada: Math.min(99, Math.max(1, Number(e.target.value) || 1)) })} />
        <select aria-label={tr("Unidade")} value={r.freq} onChange={(e) => { const freq = e.target.value as Regra["freq"]; m({ freq, dias: freq === "WEEKLY" ? [DIAS[ini.getDay()]] : [], mes: freq === "MONTHLY" ? "dia" : "" }); }}>{([["DAILY", tr("dia"), tr("dias")], ["WEEKLY", tr("semana"), tr("semanas")], ["MONTHLY", tr("mês"), tr("meses")], ["YEARLY", tr("ano"), tr("anos")]] as const).map(([v, u, p]) => <option key={v} value={v}>{r.cada === 1 ? u : p}</option>)}</select></div>
      {r.freq === "WEEKLY" && <fieldset className="repeticao-dias"><legend>{tr("Repetir em")}</legend>{DIAS.map((d, i) => <button key={d} type="button" aria-pressed={r.dias.includes(d)} aria-label={nomeDoDia(i)} title={nomeDoDia(i)} onClick={() => { const x = r.dias.includes(d) ? r.dias.filter((y) => y !== d) : [...r.dias, d]; if (x.length) m({ dias: x }); }}>{nomeDoDia(i)[0].toUpperCase()}</button>)}</fieldset>}
      {r.freq === "MONTHLY" && <div className="campo"><select aria-label={tr("Dia do mês")} value={r.mes || "dia"} onChange={(e) => m({ mes: e.target.value as Regra["mes"] })}><option value="dia">{tr`Mensal no dia ${ini.getDate()}`}</option><option value="semana">{tr`Mensal ${noMes(posicao(ini), ini.getDay())}`}</option></select></div>}
      <fieldset className="repeticao-fim"><legend>{tr("Termina")}</legend>
        <label><input type="radio" name="fim" checked={fim === "nunca"} onChange={() => m({ vezes: 0, ate: "" })} />{tr("Nunca")}</label>
        <label><input type="radio" name="fim" checked={fim === "ate"} onChange={() => m({ vezes: 0, ate: iso(mais(ini, 90)) })} />{tr("Em")}<input type="date" aria-label={tr("Último dia")} disabled={fim !== "ate"} min={iso(ini)} value={r.ate || iso(mais(ini, 90))} onChange={(e) => e.target.value && m({ ate: e.target.value })} /></label>
        <label><input type="radio" name="fim" checked={fim === "vezes"} onChange={() => m({ ate: "", vezes: 10 })} />{tr("Após")}<input type="number" min={1} max={500} aria-label={tr("Quantas vezes")} disabled={fim !== "vezes"} value={r.vezes || 10} onChange={(e) => m({ vezes: Math.min(500, Math.max(1, Number(e.target.value) || 1)) })} />{tr("vezes")}</label></fieldset>
      <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => usar(escreverRegra(r, ini, dia))}>{tr("Concluir")}</button></div>
    </Dialogo>
  );
}

const FUSOS: string[] = (() => { try { return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf("timeZone"); } catch { return [FUSO_LOCAL]; } })();

/** Ao criar, a mesma janela serve para um evento ou uma tarefa. */
export function EventoOuTarefa({ atual, trocar }: { atual: "evento" | "tarefa"; trocar: () => void }) {
  return <div className="ed-tipo" role="tablist">{([["evento", tr("Evento")], ["tarefa", tr("Tarefa")]] as const).map(([k, n]) => <button key={k} type="button" role="tab" aria-selected={atual === k} onClick={() => { if (k !== atual) trocar(); }}>{n}</button>)}</div>;
}

function Editar({ inicial, antes, cheia, agendas, eu, pref, fechar, salvar, tarefa }: { tarefa?: (x: Rascunho) => void; cheia?: boolean; pref: PrefAgenda; inicial: Rascunho; antes?: EventoAgenda; agendas: AgendaInfo[]; eu: string; fechar: () => void; salvar: (r: Rascunho) => Promise<string> }) {
  const [x, setX] = useState(inicial), [tudo, setTudo] = useState(!!antes || !!cheia), [aba, setAba] = useState<"detalhes" | "horario">("detalhes"), [verFuso, setVerFuso] = useState(false), [descartar, setDescartar] = useState(false), versao = useContext(Versao), [erro, setErro] = useState(""), [indo, setIndo] = useState(false), [propria, setPropria] = useState(false);
  const m = (y: Partial<Rascunho>) => { setErro(""); setX((v) => ({ ...v, ...y })); }, [ini, fim] = limites(x), dur = +fim - +ini, ag = agendas.find((a) => a.id === x.agenda);
  const por = (i: Date, f: Date) => m(quando(i, f, x.diaInteiro));
  const mudarIni = (i: Date) => por(i, x.diaInteiro ? mais(i, entre(ini, fim)) : new Date(+i + dur));
  const inteiro = (v: boolean) => {
    if (v) m({ ...quando(inicioDoDia(ini), mais(inicioDoDia(new Date(Math.max(+ini, +fim - 1))), 1), true), livre: true, lembretes: x.lembretes === inicial.lembretes ? pref.lembretesDia : x.lembretes });
    else { const i = noDia(ini, minutosDe(new Date()) - minutosDe(new Date()) % 60 + 60); m({ ...quando(i, new Date(+i + 36e5), false), livre: false, lembretes: x.lembretes === pref.lembretesDia ? pref.lembretes : x.lembretes }); }
  };
  const prontas = useMemo(() => repeticoesProntas(ini, x.repete), [+inicioDoDia(ini), x.repete]); // eslint-disable-line
  useEffect(() => { if (!antes) setX((v) => { const repete = seguirDia(v.repete, ini, v.diaInteiro); return repete === v.repete ? v : { ...v, repete }; }); }, [+inicioDoDia(ini)]); // eslint-disable-line
  const linha = (icone: string, c: ReactNode, classe = "") => <div className={"ed-linha " + classe}><Icone n={icone} /><div>{c}</div></div>;
  const mudou = JSON.stringify(x) !== JSON.stringify(inicial), convida = x.convidados.some((c) => c.email !== eu), gravaveis = agendas.filter((a) => a.grava);

  // Em tela cheia é uma página: "voltar" sai dela, e nada do que foi digitado se perde sem perguntar.
  const estado = useRef({ mudou, fechar }); estado.current = { mudou, fechar };
  const sair = () => (mudou ? setDescartar(true) : fechar());
  useEffect(() => {
    if (!tudo) return;
    history.pushState({ evento: true }, "", location.href);
    let voltou = false;
    const volta = () => { if (history.state?.evento) return; if (estado.current.mudou) { history.pushState({ evento: true }, "", location.href); setDescartar(true); } else { voltou = true; estado.current.fechar(); } };
    const recarrega = (e: BeforeUnloadEvent) => { if (estado.current.mudou) e.preventDefault(); };
    addEventListener("popstate", volta); addEventListener("beforeunload", recarrega);
    return () => { removeEventListener("popstate", volta); removeEventListener("beforeunload", recarrega); if (!voltou && history.state?.evento) history.back(); };
  }, [tudo]);

  const titulo = <input className="ed-titulo" autoFocus aria-label={tr("Título")} placeholder={tr("Adicionar título")} maxLength={500} value={x.titulo} onChange={(e) => m({ titulo: e.target.value })} />;
  const dataIni = <EscolherData rotulo={tr("Data de início")} v={ini} pref={pref} mudar={(d) => mudarIni(x.diaInteiro ? d : noDia(d, minutosDe(ini)))} />;
  const dataFim = <EscolherData rotulo={tr("Data de término")} v={x.diaInteiro ? mais(fim, -1) : fim} desde={ini} pref={pref} mudar={(d) => por(ini, x.diaInteiro ? mais(d, 1) : noDia(d, minutosDe(fim)))} />;
  const datas = <>{dataIni}
    {!x.diaInteiro && <><EscolherHora rotulo={tr("Hora de início")} v={minutosDe(ini)} mudar={(v) => mudarIni(noDia(ini, v))} /><span>{tr("até")}</span><EscolherHora rotulo={tr("Hora de término")} v={minutosDe(fim)} desde={entre(ini, fim) ? undefined : minutosDe(ini)} mudar={(v) => { let f = noDia(fim, v); if (f < ini) f = mais(noDia(ini, v), 1); else if (entre(ini, f) === 1 && noDia(ini, v) > ini) f = noDia(ini, v); por(ini, f); }} /></>}
    {(tudo || x.diaInteiro || entre(ini, fim) > 0) && <>{x.diaInteiro && <span>{tr("até")}</span>}{dataFim}</>}</>;
  const repete = <><label className="caixinha"><input type="checkbox" checked={x.diaInteiro} onChange={(e) => inteiro(e.target.checked)} />{tr("Dia inteiro")}</label>
    {!(antes?.excecao) && <select aria-label={tr("Repetição")} value={x.repete} onChange={(e) => (e.target.value === "outra" ? setPropria(true) : m({ repete: e.target.value }))}>{prontas.map((r) => <option key={r} value={r}>{textoDaRegra(r, ini)}</option>)}<option value="outra">{tr("Personalizar...")}</option></select>}</>;
  const lugar = <div className="campo"><input aria-label={tr("Local")} placeholder={tr("Adicionar local")} maxLength={1000} value={x.local} onChange={(e) => m({ local: e.target.value })} /></div>;
  const reuniao = <div className="campo"><input type="url" aria-label={tr("Link da reunião")} placeholder={tr("Adicionar link da reunião (https://...)")} maxLength={2000} value={x.link} onChange={(e) => m({ link: e.target.value.trim() })} /></div>;
  const agendaCor = <div className="ed-quando">{gravaveis.length === 1 && x.agenda === gravaveis[0].id && tudo ? <span className="ed-nome">{gravaveis[0].nome}</span> : <select aria-label={tr("Agenda")} value={x.agenda} disabled={!!antes?.excecao} onChange={(e) => m({ agenda: e.target.value })}>{gravaveis.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}</select>}
    <Menu botao={(abrir) => <button type="button" className="ed-cor" aria-label={tr("Cor do evento")} title={tr("Cor do evento")} onClick={abrir}><i style={{ background: CORES_EVENTO.find((c) => c[0] === x.cor)?.[2] ?? ag?.cor }} /><Icone n="arrow_drop_down" t={18} /></button>}>{(f) => <Cores atual={x.cor} padrao={ag?.cor ?? ""} escolher={(cor) => { m({ cor }); f(); }} />}</Menu></div>;
  const enviar = async (e: FormEvent) => { e.preventDefault(); if (!x.diaInteiro && fim < ini || x.diaInteiro && fim <= ini) return setErro(tr("O fim precisa ser depois do início.")); setIndo(true); setErro(await salvar(x)); setIndo(false); };
  const deForaDaqui = !!x.fuso && x.fuso !== FUSO_LOCAL;
  return (
    <Dialogo firme titulo={antes ? tr("Editar evento") : tr("Novo evento")} fechar={fechar} classe={"ed-evento" + (tudo ? " ed-cheio" : "")}>
      <form onSubmit={enviar}>
        {tudo ? <>
          <div className="ed-topo"><Botao n="close" dica={tr("Fechar")} t={24} onClick={sair} />{titulo}<button className="cheio" disabled={indo}>{indo ? tr("Salvando...") : tr("Salvar")}</button></div>
          <div className="ed-datas">
            <div className="ed-quando">{datas}{!x.diaInteiro && !verFuso && !deForaDaqui && <button type="button" className="texto" onClick={() => setVerFuso(true)}>{tr("Fuso horário")}</button>}</div>
            {!x.diaInteiro && (verFuso || deForaDaqui) && <div className="ed-quando"><select aria-label={tr("Fuso horário")} value={x.fuso || FUSO_LOCAL} onChange={(e) => m({ fuso: e.target.value })}>{[...new Set([FUSO_LOCAL, x.fuso || FUSO_LOCAL, ...FUSOS])].map((f) => <option key={f} value={f}>{f.replaceAll("_", " ")}</option>)}</select></div>}
            {!x.diaInteiro && deForaDaqui && <p className="fraco">{tr("As horas acima são as do seu fuso. O outro só vale para as repetições acompanharem o horário de lá.")}</p>}
            <div className="ed-quando">{repete}</div>
            {erro && <p className="erro" role="alert">{erro}</p>}</div>
          <div className="ed-partes">
            <section className="ed-cartao">
              <div className="ed-abas" role="tablist">{([["detalhes", tr("Detalhes do evento")], ["horario", tr("Encontrar um horário")]] as const).map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => setAba(k)}>{t}</button>)}</div>
              {aba === "horario" && <div role="tabpanel"><Disponibilidade x={x} antes={antes} eu={eu} por={por} /></div>}
              <div role="tabpanel" hidden={aba !== "detalhes"}>
                {linha("videocam", reuniao)}
                {linha("location_on", lugar)}
                {linha("notifications", <Lembretes ls={x.lembretes} dia={x.diaInteiro} mudar={(lembretes) => m({ lembretes })} />)}
                {linha("event", agendaCor)}
                {linha("work", <div className="ed-quando"><select aria-label={tr("Mostrar como")} value={x.livre ? "l" : "o"} onChange={(e) => m({ livre: e.target.value === "l" })}><option value="o">{tr("Ocupado")}</option><option value="l">{tr("Livre")}</option></select>
                  <select aria-label={tr("Visibilidade")} value={x.privado ? "p" : "v"} onChange={(e) => m({ privado: e.target.value === "p" })}><option value="v">{tr("Visibilidade padrão")}</option><option value="p">{tr("Particular")}</option></select></div>)}
                {linha("notes", <DescricaoRica inicial={x.descricaoHtml || deTexto(semHtml(x.descricao))} mudar={(descricaoHtml, descricao) => m({ descricaoHtml, descricao })} />)}
              </div>
            </section>
            <section className="ed-convidados">
              <div className="ed-abas"><h3>{tr("Convidados")}</h3></div>
              <Convidar cs={x.convidados} mudar={(convidados) => m({ convidados })} eu={eu} />
              <h4>{tr("Permissões de convidados")}</h4>
              <label className="caixinha"><input type="checkbox" checked={!x.esconde} onChange={(e) => m({ esconde: !e.target.checked })} />{tr("Ver lista de convidados")}</label>
              {x.esconde && <p className="fraco">{tr("No SOGo e no celular, os colegas deste servidor ainda veem a lista.")}</p>}
            </section>
          </div>
          <Rodape versao={versao} />
        </> : <>
          {titulo}
          {tarefa && <EventoOuTarefa atual="evento" trocar={() => tarefa(x)} />}
          <div className="ed-rolagem">
            {linha("schedule", <><div className="ed-quando">{datas}</div><div className="ed-quando">{repete}</div></>)}
            {linha("group", <><Convidar cs={x.convidados} mudar={(convidados) => m({ convidados })} eu={eu} />{convida && !x.diaInteiro && <button type="button" className="texto ver-horarios" onClick={() => { setAba("horario"); setTudo(true); }}><Icone n="schedule" t={18} />{tr("Ver os horários dos convidados")}</button>}</>)}
            {linha("location_on", lugar)}
            {x.link && linha("videocam", reuniao)}
            {linha("notes", <div className="campo"><textarea aria-label={tr("Descrição")} placeholder={tr("Adicionar uma descrição")} rows={2} maxLength={20000} value={x.descricao} onChange={(e) => m({ descricao: e.target.value, descricaoHtml: "" })} /></div>)}
            {linha("event", agendaCor)}
          </div>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setTudo(true)}>{tr("Mais opções")}</button><span className="empurra" /><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio" disabled={indo}>{indo ? tr("Salvando...") : tr("Salvar")}</button></div>
        </>}
      </form>
      {propria && <Personalizar regra={x.repete} ini={ini} dia={x.diaInteiro} fechar={() => setPropria(false)} usar={(repete) => { m({ repete }); setPropria(false); }} />}
      {descartar && <Dialogo titulo={tr("Descartar as alterações?")} fechar={() => setDescartar(false)}><p>{tr("O que você mudou neste evento ainda não foi salvo.")}</p>
        <div className="dialogo-pe"><button type="button" className="texto" autoFocus onClick={() => setDescartar(false)}>{tr("Continuar editando")}</button><button type="button" className="cheio" onClick={fechar}>{tr("Descartar")}</button></div></Dialogo>}
    </Dialogo>
  );
}

const mesCurto = new Intl.DateTimeFormat(local, { month: "short" });
const dataDoCampo = (d: Date) => (ingles ? `${mesCurto.format(d)} ${d.getDate()}, ${d.getFullYear()}` : alemao ? dataCurta(d) : `${d.getDate()} ${mesCurto.format(d)} ${d.getFullYear()}`);
/** A data num botão, com o mês embaixo para escolher outra. */
function EscolherData({ v, mudar, desde, rotulo, pref }: { v: Date; mudar: (d: Date) => void; desde?: Date; rotulo: string; pref: PrefAgenda }) {
  const [mes, setMes] = useState<Date>(), ref = useFora<HTMLSpanElement>(!!mes, () => setMes(undefined));
  return (
    <span className="data" ref={ref}><button type="button" aria-label={`${rotulo}: ${dataDoCampo(v)}`} aria-expanded={!!mes} onClick={() => setMes(mes ? undefined : v)}>{dataDoCampo(v)}</button>
      {mes && <div className="data-mes"><MesPequeno mes={mes} sel={v} pref={pref} navegar={setMes} escolher={(d) => { if (desde && d < inicioDoDia(desde)) return; setMes(undefined); mudar(d); }} /></div>}</span>
  );
}

export function Cores({ atual, padrao, escolher }: { atual: string; padrao: string; escolher: (c: string) => void }) {
  return <div className="cores-evento" role="radiogroup" aria-label={tr("Cor")}>{([["", tr("Cor da agenda"), padrao], ...CORES_EVENTO] as [string, string, string][]).map(([k, n, c]) => <button key={k} type="button" role="radio" aria-checked={atual === k} aria-label={n} title={n} style={{ background: c }} onClick={() => escolher(k)}>{atual === k && <Icone n="check" t={16} />}</button>)}</div>;
}

/** Num evento de outra pessoa, cada um só muda o que é seu. */
function EditarMinha({ inicial, agendas, fechar, salvar }: { inicial: Rascunho; agendas: AgendaInfo[]; fechar: () => void; salvar: (r: Rascunho) => Promise<string> }) {
  const [x, setX] = useState(inicial), [erro, setErro] = useState(""), [indo, setIndo] = useState(false), m = (y: Partial<Rascunho>) => setX({ ...x, ...y }), ag = agendas.find((a) => a.id === x.agenda);
  const linha = (icone: string, c: ReactNode) => <div className="ed-linha"><Icone n={icone} /><div>{c}</div></div>;
  return (
    <Dialogo firme titulo={x.titulo || tr("(Sem título)")} fechar={fechar} classe="ed-evento ed-minha">
      <form onSubmit={async (e) => { e.preventDefault(); setIndo(true); setErro(await salvar(x)); setIndo(false); }}>
        <div className="ed-rolagem">
          <p className="fraco">{tr("Quem organiza este evento é outra pessoa. O que você mudar aqui vale só para você.")}</p>
          {linha("event", <div className="ed-quando"><select aria-label={tr("Agenda")} value={x.agenda} onChange={(e) => m({ agenda: e.target.value })}>{agendas.filter((a) => a.grava).map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}</select></div>)}
          {linha("format_color_text", <Cores atual={x.cor} padrao={ag?.cor ?? ""} escolher={(cor) => m({ cor })} />)}
          {linha("notifications", <Lembretes ls={x.lembretes} dia={x.diaInteiro} mudar={(lembretes) => m({ lembretes })} />)}
          {linha("work", <div className="ed-quando"><select aria-label={tr("Mostrar como")} value={x.livre ? "l" : "o"} onChange={(e) => m({ livre: e.target.value === "l" })}><option value="o">{tr("Ocupado")}</option><option value="l">{tr("Livre")}</option></select></div>)}
        </div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio" disabled={indo}>{indo ? tr("Salvando...") : tr("Salvar")}</button></div>
      </form>
    </Dialogo>
  );
}

/** Avisar os convidados? */
interface Aviso { tipo: "novo" | "mudou" | "excluir"; ok: (avisar: boolean) => void; nao: () => void }
function AvisarConvidados({ a }: { a: Aviso }) {
  const [t, x, nao] = { novo: [tr("Enviar convites?"), tr("Os convidados recebem um e-mail com o evento e podem responder por ele."), tr("Voltar")], mudou: [tr("Avisar os convidados?"), tr("Eles recebem um e-mail com o que mudou no evento."), tr("Voltar")], excluir: [tr("Avisar os convidados?"), tr("Eles recebem um e-mail dizendo que o evento foi cancelado."), tr("Cancelar")] }[a.tipo];
  return (
    <Dialogo titulo={t} fechar={a.nao} classe="avisar-convidados"><p>{x}</p>
      <div className="dialogo-pe"><button type="button" className="texto" onClick={a.nao}>{nao}</button><span className="empurra" /><button type="button" className="texto" onClick={() => a.ok(false)}>{tr("Não enviar")}</button><button type="button" className="cheio" autoFocus onClick={() => a.ok(true)}>{tr("Enviar")}</button></div>
    </Dialogo>
  );
}

interface Pergunta { titulo?: string; so?: Escopo[]; excluir: boolean; regra: boolean; agenda: boolean; ok: (e: Escopo) => void; nao: () => void }
function QualDeles({ p }: { p: Pergunta }) {
  const opcoes = ([["esta", tr("Este evento")], ["seguintes", tr("Este e os eventos seguintes")], ["todas", tr("Todos os eventos")]] as [Escopo, string][]).filter(([e]) => !(p.regra && e === "esta") && !(p.agenda && e !== "todas") && (!p.so || p.so.includes(e))), [v, setV] = useState(opcoes[0][0]);
  return (
    <Dialogo titulo={p.titulo ?? (p.excluir ? tr("Excluir evento recorrente") : tr("Editar evento recorrente"))} fechar={p.nao}>
      <div className="qual">{opcoes.map(([e, t]) => <label key={e}><input type="radio" name="qual" checked={v === e} onChange={() => setV(e)} />{t}</label>)}</div>
      <div className="dialogo-pe"><button type="button" className="texto" onClick={p.nao}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => p.ok(v)}>{tr("OK")}</button></div>
    </Dialogo>
  );
}

const limpo = (e: EventoAgenda): Rascunho => { const { id: _i, uid: _u, instancia: _n, cancelado: _c, meu: _m, excecao: _e, resposta: _r, ...x } = e; return x; };

/** Abrir, criar, mudar e excluir, iguais no painel e na agenda inteira. */
export function useAcoesDaAgenda({ pref, eu, agendas, avisar }: { pref: Preferencias; eu: string; agendas?: AgendaInfo[]; avisar: Avisar }) {
  const [aberto, setAberto] = useState<{ i: Item; onde: DOMRect }>(), [edita, setEdita] = useState<{ r: Rascunho; antes?: EventoAgenda; cheia?: boolean }>(), [pergunta, setPergunta] = useState<Pergunta>(), [aviso, setAviso] = useState<Aviso>(), [sair, setSair] = useState<EventoAgenda>(), [tarefa, setTarefa] = useState<{ inicial?: NovaTarefa; antes?: Tarefa; r?: Rascunho }>();
  const podeMudar = (i: Item) => !!i.ev && i.ev.meu && !!agendas?.find((a) => a.id === i.agenda)?.grava;
  const perguntar = (p: Omit<Pergunta, "ok" | "nao">) => new Promise<Escopo | undefined>((ok) => setPergunta({ ...p, ok: (x) => { setPergunta(undefined); ok(x); }, nao: () => { setPergunta(undefined); ok(undefined); } }));
  const qual = (e: EventoAgenda, excluir: boolean, regra = false, agenda = false, mais?: Partial<Pergunta>) => (!e.repete || !e.instancia ? Promise.resolve<Escopo | undefined>("todas") : perguntar({ excluir, regra, agenda, ...mais }));
  const outros = (x: Rascunho | EventoAgenda) => x.convidados.some((c) => c.email !== eu && !c.organizador);
  /** Indefinido se a pessoa desistiu. */
  const avisa = (tipo: Aviso["tipo"], tem: boolean) => (!tem ? Promise.resolve<boolean | undefined>(false) : new Promise<boolean | undefined>((ok) => setAviso({ tipo, ok: (x) => { setAviso(undefined); ok(x); }, nao: () => { setAviso(undefined); ok(undefined); } })));
  const contar = (t: string, r: { naoAvisados?: string[] }, volta?: () => Promise<string>) => avisar(r.naoAvisados?.length ? t + " " + tr`O e-mail não chegou a: ${r.naoAvisados.join(", ")}.` : t, volta);
  const novo = (ini: Date, fim: Date, dia: boolean, mais?: Partial<Rascunho>) => { setAberto(undefined); const primeira = agendas?.find((a) => a.id === PRINCIPAL) ?? agendas?.find((a) => a.grava); if (agendas && !primeira) return avisar(tr("Nenhuma agenda para gravar o evento.")); setEdita({ r: { ...novoEvento(ini, fim, dia, pref.agenda, primeira?.id), ...mais } }); };
  const g: Gestos = {
    abrir: (i, onde) => setAberto({ i, onde }), pode: podeMudar, criar: (i, f, d) => novo(i, f, d),
    mover: async (i, ini, fim) => {
      const e = i.ev!, escopo = await qual(e, false); if (!escopo) return;
      const manda = await avisa("mudou", outros(e)); if (manda === undefined) return;
      try {
        const r = await gravarEvento({ ...limpo(e), ...quando(ini, fim, i.dia) }, e, escopo, manda);
        const volta = !e.repete && !e.convidados.length ? async () => { await gravarEvento(limpo(e), { ...e, id: r.id, agenda: r.agenda }, "todas"); return tr("Mudança desfeita."); } : undefined;
        contar(tr("Evento salvo."), r, volta);
      } catch (x) { avisar((x as Error).message); }
    },
  };
  const excluir = async (e: EventoAgenda) => {
    setAberto(undefined);
    if (!e.meu && e.resposta && !e.cancelado && e.resposta !== "nao") { setSair(e); return; }
    const escopo = await qual(e, true, false, false, e.meu ? undefined : { so: ["esta", "todas"] }); if (!escopo) return;
    const manda = await avisa("excluir", e.meu && outros(e)); if (manda === undefined) return;
    try { contar(tr("Evento excluído."), await excluirEvento(e, escopo, manda), !e.repete && !e.convidados.length ? async () => { await gravarEvento(limpo(e)); return tr("Evento de volta na agenda."); } : undefined); } catch (x) { avisar((x as Error).message); }
  };
  const tirar = async (e: EventoAgenda) => {
    setSair(undefined);
    const escopo = await qual(e, true, false, false, { so: ["esta", "todas"] }); if (!escopo) return;
    try { await excluirEvento(e, escopo); avisar(tr("Evento fora da sua agenda.")); } catch (x) { avisar((x as Error).message); }
  };
  const responder = async (e: EventoAgenda, r: Resposta) => {
    setAberto(undefined);
    const escopo = await qual(e, false, false, false, { titulo: tr("Responder ao evento recorrente"), so: ["esta", "todas"] }); if (!escopo) return;
    try { await responderEvento(e, r, escopo); avisar(tr("Resposta enviada.")); } catch (x) { avisar((x as Error).message); }
  };
  const salvar = async (r: Rascunho) => {
    const antes = edita?.antes, meu = !antes || antes.meu;
    try {
      const escopo = antes && meu ? await qual(antes, false, r.repete !== antes.repete, r.agenda !== antes.agenda) : "todas";
      if (!escopo) return "";
      const manda = await avisa(antes && outros(antes) ? "mudou" : "novo", meu && (outros(r) || !!antes && outros(antes)) && (!antes || interessa(r, limpo(antes)))); if (manda === undefined) return "";
      const x = await gravarEvento(r, antes, escopo, manda); setEdita(undefined); contar(antes ? tr("Evento salvo.") : manda ? tr("Evento criado e convites enviados.") : tr("Evento criado."), x);
      return "";
    } catch (x) { return (x as Error).message; }
  };
  const janelas = (
    <>
      {aberto && <Cartao i={aberto.i} onde={aberto.onde} agendas={agendas ?? []} pode={podeMudar(aberto.i)} avisar={avisar} editarTarefa={(antes) => { setAberto(undefined); setTarefa({ antes }); }} fechar={() => setAberto(undefined)} excluir={() => excluir(aberto.i.ev!)} responder={(r) => responder(aberto.i.ev!, r)} editar={() => { const e = aberto.i.ev!; setAberto(undefined); setEdita({ r: limpo(e), antes: e }); }} duplicar={() => { const e = aberto.i.ev!; setAberto(undefined); setEdita({ cheia: true, r: { ...limpo(e), repete: "", agenda: podeMudar(aberto.i) ? e.agenda : PRINCIPAL, convidados: e.convidados.filter((c) => !c.organizador).map((c) => ({ ...c, resposta: "" })) } }); }} />}
      {edita && edita.antes && !edita.antes.meu ? <EditarMinha inicial={edita.r} agendas={agendas ?? []} fechar={() => setEdita(undefined)} salvar={salvar} /> : edita && <Editar pref={pref.agenda} inicial={edita.r} antes={edita.antes} cheia={edita.cheia} agendas={agendas ?? []} eu={eu} fechar={() => setEdita(undefined)} salvar={salvar} tarefa={edita.antes || edita.cheia ? undefined : (r) => { const [i] = limites(r); setEdita(undefined); setTarefa({ r, inicial: { titulo: r.titulo, notas: r.descricao, vence: r.diaInteiro ? iso(i) : i.toISOString().replace(".000", "") } }); }} />}
      {tarefa && <JanelaTarefa inicial={tarefa.inicial} antes={tarefa.antes} avisar={avisar} fechar={() => setTarefa(undefined)} evento={tarefa.r && ((t) => { const r = tarefa.r!; setTarefa(undefined); setEdita({ r: { ...r, titulo: t.titulo, descricao: t.notas ?? "" } }); })} />}
      {pergunta && <QualDeles p={pergunta} />}
      {aviso && <AvisarConvidados a={aviso} />}
      {sair && <Dialogo titulo={tr("Tirar da sua agenda?")} fechar={() => setSair(undefined)}><p>{tr`${sair.convidados.find((c) => c.organizador)?.nome || sair.convidados.find((c) => c.organizador)?.email || tr("Quem organiza")} recebe um e-mail dizendo que você não vai.`}</p>
        <div className="dialogo-pe"><button type="button" className="texto" autoFocus onClick={() => setSair(undefined)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => tirar(sair)}>{tr("Tirar da agenda")}</button></div></Dialogo>}
    </>
  );
  return { g, novo, janelas };
}
