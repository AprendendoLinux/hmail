import "./agenda.css";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { api, ler } from "./api";
import { dataLonga, deIso, FUSO_LOCAL, inicioDoDia, iso, maisMeses } from "./agenda";
import { MesPequeno } from "./AgendaMes";
import { Dialogo, Icone, Marca, Rodape } from "./pecas";
import { corPessoa } from "./util";
import { alemao, local, tr } from "./idioma";

// A página que qualquer pessoa abre pelo link, sem conta: escolher um horário, confirmar com o código e, depois,
// remarcar ou cancelar.
interface Aberta { titulo: string; descricao: string; local: string; reuniao: boolean; minutos: number; fuso: string; dono: string; foto: boolean; horarios: string[] }
interface Marcado { estado: "marcada" | "cancelada" | "sumiu" | "passou"; titulo: string; descricao: string; local: string; link: string; minutos: number; inicio: string; fim: string; fuso: string; dono: string; nome: string; email: string; pagina: string }

const dataEm = (t: string, fuso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
const horaEm = (t: string, fuso: string) => new Intl.DateTimeFormat(local, { timeZone: fuso, hour: "2-digit", minute: "2-digit" }).format(new Date(t));
const nomeFuso = (f: string) => { const x = new Intl.DateTimeFormat(local, { timeZone: f, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? ""; return `${f.replaceAll("_", " ").replace("/", " / ")} (${x})`; };
const porExtenso = (t: string, fuso: string) => dataLonga(deIso(dataEm(t, fuso)));
export function duracaoTexto(m: number) { const h = Math.floor(m / 60), r = m % 60, hs = h === 1 ? tr("1 hora") : tr`${h} horas`; return !h ? tr`${m} minutos` : r ? tr`${hs} e ${r} minutos` : hs; }

export default function Agendar() {
  const [versao, setVersao] = useState(""), [, , a, b] = location.pathname.split("/");
  useEffect(() => { ler<{ versao: string }>("/config").then((c) => setVersao(c.versao), () => {}); }, []);
  return <div className="agendar"><header><Marca /></header><main>{a === "horario" ? <Horario chave={b ?? ""} /> : <Nova marca={a ?? ""} />}</main><Rodape versao={versao} /></div>;
}

const Aviso = ({ icone, titulo, children }: { icone: string; titulo: string; children?: ReactNode }) => <section className="agendar-aviso"><Icone n={icone} t={40} /><h1>{titulo}</h1>{children}</section>;

function Quem({ p, marca, children }: { p: Pick<Aberta, "titulo" | "descricao" | "local" | "minutos" | "dono"> & { foto?: boolean; reuniao?: boolean }; marca?: string; children?: ReactNode }) {
  return (
    <section className="agendar-quem">
      <div className="agendar-dono">{p.foto && marca ? <img src={`/api/agendar/${marca}/foto`} alt="" width="48" height="48" /> : <span className="agendar-letra" style={{ background: corPessoa(p.dono) }} aria-hidden="true">{p.dono[0]?.toUpperCase()}</span>}<span>{p.dono}</span></div>
      <h1>{p.titulo}</h1>
      <p><Icone n="schedule" />{duracaoTexto(p.minutos)}</p>
      {p.local && <p><Icone n="location_on" />{p.local}</p>}
      {p.reuniao && <p><Icone n="videocam" />{tr("Reunião por vídeo. O link vai no e-mail de confirmação.")}</p>}
      {children}
      {p.descricao && <div className="agendar-descricao">{p.descricao}</div>}
    </section>
  );
}

/** O calendário, as horas do dia escolhido e o fuso. */
function Escolher({ horarios, fuso, setFuso, escolher, atual }: { horarios: string[]; fuso: string; setFuso: (f: string) => void; escolher: (t: string) => void; atual?: string }) {
  const dias = useMemo(() => { const m = new Map<string, string[]>(); for (const h of horarios) if (h !== atual) { const d = dataEm(h, fuso); m.set(d, [...(m.get(d) ?? []), h]); } return m; }, [horarios, fuso, atual]);
  const [dia, setDia] = useState(""), sel = dias.has(dia) ? dia : dias.keys().next().value ?? "", [mes, setMes] = useState<Date>(), visto = mes ?? (sel ? deIso(sel) : new Date()), com = useMemo(() => new Set(dias.keys()), [dias]);
  const fusos = useMemo(() => [...new Set([fuso, FUSO_LOCAL, ...Intl.supportedValuesOf("timeZone")])], [fuso]);
  if (!dias.size) return <Aviso icone="event_busy" titulo={tr("Nenhum horário livre")}><p>{tr("Tente de novo mais tarde ou fale com a pessoa.")}</p></Aviso>;
  const doMes = [...com].some((d) => d.startsWith(iso(visto).slice(0, 7))), depois = [...com].find((d) => d > iso(maisMeses(new Date(visto.getFullYear(), visto.getMonth(), 1), 1)).slice(0, 7));
  return (
    <section className="agendar-escolha">
      <div><MesPequeno mes={visto} sel={sel ? deIso(sel) : undefined} pref={{ semana: alemao ? 1 : 0 }} so={com} navegar={(d) => +d >= +maisMeses(inicioDoDia(new Date()), -1) && setMes(d)} escolher={(d) => { setDia(iso(d)); setMes(undefined); }} />
        {!doMes && depois && <button type="button" className="texto" onClick={() => { setDia(depois); setMes(undefined); }}>{tr("Ir para o próximo dia livre")}</button>}
        <label className="agendar-fuso"><Icone n="public" t={18} /><select aria-label={tr("Fuso horário")} value={fuso} onChange={(e) => setFuso(e.target.value)}>{fusos.map((f) => <option key={f} value={f}>{f === fuso ? nomeFuso(f) : f.replaceAll("_", " ").replace("/", " / ")}</option>)}</select></label></div>
      <div className="agendar-horas"><h2>{dataLonga(deIso(sel))}</h2><ul>{(dias.get(sel) ?? []).map((h) => <li key={h}><button type="button" className="contorno" onClick={() => escolher(h)}>{horaEm(h, fuso)}</button></li>)}</ul></div>
    </section>
  );
}

const Quando = ({ t, minutos, fuso }: { t: string; minutos: number; fuso: string }) => <p className="agendar-quando"><Icone n="event" /><span><strong>{porExtenso(t, fuso)}</strong><br />{horaEm(t, fuso)} – {horaEm(new Date(+new Date(t) + minutos * 6e4).toISOString(), fuso)}<br /><small>{nomeFuso(fuso)}</small></span></p>;

function Nova({ marca }: { marca: string }) {
  const [p, setP] = useState<Aberta>(), [erro, setErro] = useState(""), [falha, setFalha] = useState(""), [fuso, setFuso] = useState(FUSO_LOCAL), [t, setT] = useState(""), [d, setD] = useState({ nome: "", email: "", nota: "" }), [pedido, setPedido] = useState<{ pedido: string; email: string }>(), [indo, setIndo] = useState(false);
  const abrir = useCallback(() => ler<Aberta>("/agendar/" + marca).then((x) => { setP(x); document.title = `${x.titulo} - ${x.dono}`; }, (e) => setErro((e as Error).message)), [marca]);
  useEffect(() => { abrir(); }, [abrir]);
  if (erro) return <Aviso icone="event_busy" titulo={tr("Página indisponível")}><p>{erro}</p></Aviso>;
  if (!p) return <div className="carregando" aria-label={tr("Carregando")} />;
  const tentar = async (f: () => Promise<void>) => { setIndo(true); setFalha(""); try { await f(); } catch (e) { setFalha((e as Error).message); } finally { setIndo(false); } };
  const pedir = () => tentar(async () => setPedido(await api("POST", "/agendar/" + marca, { ...d, inicio: t, fuso })));
  const outro = () => { setT(""); setPedido(undefined); setFalha(""); abrir(); };
  const confirmar = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const codigo = String(new FormData(e.currentTarget).get("codigo")); tentar(async () => { const r = await api<{ horario: string }>("POST", `/agendar/${marca}/confirmar`, { pedido: pedido!.pedido, codigo }); location.assign("/agendar/horario/" + r.horario); }); };
  return (
    <div className="agendar-cartao"><Quem p={p} marca={marca}>{t && <Quando t={t} minutos={p.minutos} fuso={fuso} />}</Quem>
      {!t ? <Escolher {...{ fuso, setFuso }} horarios={p.horarios} escolher={setT} /> : !pedido ? (
        <form className="agendar-dados" onSubmit={(e) => { e.preventDefault(); pedir(); }}>
          <h2>{tr("Seus dados")}</h2>
          <label htmlFor="ag-nome">{tr("Nome")}</label><div className="campo"><input id="ag-nome" autoFocus required maxLength={80} autoComplete="name" value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} /></div>
          <label htmlFor="ag-email">{tr("E-mail")}</label><div className="campo"><input id="ag-email" type="email" required maxLength={254} autoComplete="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} /></div>
          <label htmlFor="ag-nota">{tr("Recado (opcional)")}</label><div className="campo"><textarea id="ag-nota" rows={3} maxLength={1000} value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} /></div>
          {falha && <p className="erro" role="alert">{falha}</p>}
          <p className="fraco">{tr("Vamos mandar um código para confirmar que o e-mail é seu.")}</p>
          <div className="dialogo-pe"><button type="button" className="texto" onClick={outro}>{tr("Escolher outro horário")}</button><button className="cheio" disabled={indo}>{indo ? tr("Enviando...") : tr("Continuar")}</button></div>
        </form>
      ) : (
        <form className="agendar-dados" onSubmit={confirmar}>
          <h2>{tr("Confira o seu e-mail")}</h2><p>{tr`Mandamos um código para ${pedido.email}. Digite-o aqui para marcar o horário.`}</p>
          <label htmlFor="ag-codigo">{tr("Código")}</label><div className="campo"><input id="ag-codigo" name="codigo" key={pedido.pedido} autoFocus required inputMode="numeric" autoComplete="one-time-code" maxLength={12} placeholder="0000 0000" /></div>
          {falha && <p className="erro" role="alert">{falha}</p>}
          <p><button type="button" className="elo" disabled={indo} onClick={pedir}>{tr("Mandar outro código")}</button> · <button type="button" className="elo" onClick={() => { setPedido(undefined); setFalha(""); }}>{tr("Corrigir o e-mail")}</button></p>
          <div className="dialogo-pe"><button type="button" className="texto" onClick={outro}>{tr("Escolher outro horário")}</button><button className="cheio" disabled={indo}>{indo ? tr("Marcando...") : tr("Marcar horário")}</button></div>
        </form>
      )}</div>
  );
}

function Horario({ chave }: { chave: string }) {
  const [x, setX] = useState<Marcado>(), [erro, setErro] = useState(""), [falha, setFalha] = useState(""), [livres, setLivres] = useState<string[]>(), [novo, setNovo] = useState(""), [cancela, setCancela] = useState(false), [motivo, setMotivo] = useState(""), [fuso, setFuso] = useState(""), [mudou, setMudou] = useState(false), [indo, setIndo] = useState(false);
  const abrir = useCallback(() => ler<Marcado>("/horarios/" + chave).then((r) => { setX(r); setFuso((f) => f || r.fuso); document.title = `${r.titulo} - ${r.dono}`; }, (e) => setErro((e as Error).message)), [chave]);
  useEffect(() => { abrir(); }, [abrir]);
  if (erro) return <Aviso icone="event_busy" titulo={tr("Horário não encontrado")}><p>{erro}</p></Aviso>;
  if (!x) return <div className="carregando" aria-label={tr("Carregando")} />;
  const tentar = async (f: () => Promise<unknown>) => { setIndo(true); setFalha(""); try { await f(); } catch (e) { setFalha((e as Error).message); } finally { setIndo(false); } };
  const verLivres = () => tentar(async () => setLivres((await ler<Aberta>("/agendar/" + x.pagina)).horarios));
  const titulo = { marcada: mudou ? tr("Horário mudado") : tr("Horário marcado"), cancelada: tr("Horário cancelado"), sumiu: tr("Este horário não está mais na agenda"), passou: tr("Este horário já passou") }[x.estado];
  return (
    <div className="agendar-cartao"><Quem p={x}>{(x.estado === "marcada" || x.estado === "passou") && <Quando t={x.inicio} minutos={x.minutos} fuso={fuso} />}</Quem>
      {livres ? novo ? (
        <section className="agendar-dados"><h2>{tr("Mudar para este horário?")}</h2><Quando t={novo} minutos={x.minutos} fuso={fuso} />{falha && <p className="erro" role="alert">{falha}</p>}
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => { setNovo(""); setFalha(""); verLivres(); }}>{tr("Escolher outro horário")}</button><button type="button" className="cheio" disabled={indo} onClick={() => tentar(async () => { await api("POST", `/horarios/${chave}/remarcar`, { inicio: novo }); await abrir(); setMudou(true); setNovo(""); setLivres(undefined); })}>{indo ? tr("Mudando...") : tr("Mudar horário")}</button></div></section>
      ) : <div className="agendar-remarcar"><button type="button" className="texto" onClick={() => setLivres(undefined)}><Icone n="arrow_back" t={18} />{tr("Manter o horário")}</button><Escolher {...{ fuso, setFuso }} horarios={livres} atual={x.inicio} escolher={setNovo} /></div> : (
        <section className="agendar-dados agendar-pronto"><Icone n={x.estado === "marcada" ? "check_circle" : x.estado === "passou" ? "history" : "event_busy"} t={44} /><h2>{titulo}</h2>
          {x.estado === "marcada" && <p>{tr`Mandamos o convite para ${x.email}. Guarde esse e-mail: é por ele que você volta a esta página.`}</p>}
          {x.estado === "sumiu" && <p>{tr`${x.dono} tirou este horário da agenda. Para saber mais, fale com a pessoa.`}</p>}
          {x.estado === "marcada" && x.link && <p><a className="cheio" href={x.link} target="_blank" rel="noopener noreferrer">{tr("Entrar na reunião")}</a></p>}
          {falha && !cancela && <p className="erro" role="alert">{falha}</p>}
          <div className="agendar-botoes">{x.estado === "marcada" && <>{x.pagina && <button type="button" className="contorno" disabled={indo} onClick={verLivres}><Icone n="edit_calendar" t={18} />{tr("Remarcar")}</button>}<button type="button" className="contorno" onClick={() => setCancela(true)}><Icone n="event_busy" t={18} />{tr("Cancelar o horário")}</button></>}
            {x.estado !== "marcada" && x.pagina && <a className="contorno" href={"/agendar/" + x.pagina}>{tr("Marcar outro horário")}</a>}</div></section>
      )}
      {cancela && <Dialogo firme titulo={tr("Cancelar o horário?")} fechar={() => setCancela(false)}><label htmlFor="ag-motivo">{tr("Motivo (opcional)")}</label><div className="campo"><input id="ag-motivo" autoFocus maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></div>{falha && <p className="erro" role="alert">{falha}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setCancela(false)}>{tr("Voltar")}</button><button type="button" className="cheio" disabled={indo} onClick={() => tentar(async () => { await api("POST", `/horarios/${chave}/cancelar`, { motivo }); await abrir(); setCancela(false); })}>{tr("Cancelar o horário")}</button></div></Dialogo>}
    </div>
  );
}
