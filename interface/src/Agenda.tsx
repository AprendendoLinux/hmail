import "./agenda.css";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { api, type Preferencias } from "./api";
import { ANIVERSARIOS, CONCLUIDAS, corAniversarios, CORES_AGENDA, corFeriados, corTarefas, dataLonga, deIso, FERIADOS, inicioDaSemana, inicioDoDia, iso, lerAgendas, letraSobre, mais, maisMeses, mesmoDia, PRINCIPAL, proximaHora, refazerAgenda, TAREFAS, useAgendas, useItens, type AgendaInfo, type PrefAgenda, type Visao } from "./agenda";
import { nomeDosFeriados } from "./feriados";
import { useAtalhos } from "./atalhos";
import type { Avisar } from "./Compositor";
import { sem } from "./Destinatarios";
import { useAcoesDaAgenda } from "./AgendaEvento";
import { AgendaOuTarefas } from "./AreaTarefas";
import { Agendamentos } from "./Agendamentos";
import { Grade } from "./AgendaGrade";
import { Ano, Mes, MesPequeno, Programacao } from "./AgendaMes";
import { Botao, Dialogo, Icone, Menu } from "./pecas";
import { useCelular } from "./util";
import { local, tr } from "./idioma";

export const VISOES: [Visao, string, string][] = [["dia", tr("Dia"), "d"], ["4dias", tr("4 dias"), "x"], ["semana", tr("Semana"), "w"], ["mes", tr("Mês"), "m"], ["ano", tr("Ano"), "y"], ["lista", tr("Programação"), "a"]];
const mesAno = new Intl.DateTimeFormat(local, { month: "long", year: "numeric" }), mesCurto = new Intl.DateTimeFormat(local, { month: "short", year: "numeric" });
const maiuscula = (s: string) => s[0].toUpperCase() + s.slice(1);
export const linkAgenda = (v: Visao, d: Date) => `#agenda/${v}/${iso(d)}`;

export interface RotaAgenda { tela: "agenda"; visao: Visao | ""; data: string; busca: string }
interface Comum { pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<boolean>; eu: string; avisar: Avisar }

function trocarOculta(p: PrefAgenda, id: string) { return { ...p, ocultas: p.ocultas.includes(id) ? p.ocultas.filter((x) => x !== id) : [...p.ocultas, id] }; }

export default function Agenda({ rota, pref, mudarPref, eu, avisar, alternar, gaveta, marca, conta, trilho, rodape, veu }: Comum & { rota: RotaAgenda; alternar: () => void; gaveta: boolean; marca: ReactNode; conta: ReactNode; trilho: ReactNode; rodape: ReactNode; veu: ReactNode }) {
  const p = pref.agenda, celular = useCelular(), visao: Visao = rota.visao || (celular && p.visao !== "dia" && p.visao !== "mes" ? "lista" : p.visao), dia = useMemo(() => (/^\d{4}-\d\d-\d\d$/.test(rota.data) && !isNaN(+deIso(rota.data)) ? deIso(rota.data) : inicioDoDia(new Date())), [rota.data]);
  const [alem, setAlem] = useState(1), [procura, setProcura] = useState(false);
  useEffect(() => setAlem(1), [visao, rota.data, rota.busca]);
  const agendas = useAgendas(pref, eu), { g, novo, janelas } = useAcoesDaAgenda({ pref, eu, agendas, avisar });
  const [de, ate] = useMemo<[Date, Date]>(() => {
    if (rota.busca) return [maisMeses(inicioDoDia(new Date()), -12), maisMeses(inicioDoDia(new Date()), 12)];
    if (visao === "dia") return [dia, mais(dia, 1)];
    if (visao === "4dias") return [dia, mais(dia, 4)];
    if (visao === "semana") { const s = inicioDaSemana(dia, p.semana); return [s, mais(s, 7)]; }
    if (visao === "mes") { const s = inicioDaSemana(new Date(dia.getFullYear(), dia.getMonth(), 1), p.semana); return [s, mais(s, 42)]; }
    if (visao === "ano") return [new Date(dia.getFullYear(), 0, 1), new Date(dia.getFullYear() + 1, 0, 1)];
    return [dia, mais(dia, 30 * alem)];
  }, [visao, dia, p.semana, alem, rota.busca]);
  const { itens, carregando, erro, falhas } = useItens(de, ate, pref, eu);
  const ir = (v: Visao, d: Date) => { location.hash = linkAgenda(v, d); };
  const passo = (n: number) => ir(visao, visao === "mes" ? maisMeses(dia, n) : visao === "ano" ? new Date(dia.getFullYear() + n, dia.getMonth(), 1) : mais(dia, n * (visao === "dia" ? 1 : visao === "4dias" ? 4 : visao === "semana" ? 7 : 30)));
  const criar = () => { const i = proximaHora(mesmoDia(dia, new Date()) || (visao !== "dia" && de <= new Date() && ate > new Date()) ? new Date() : dia); novo(i, new Date(+i + p.duracao * 6e4), false); };
  const mudarVisao = (v: Visao) => { ir(v, dia); if (v !== p.visao) mudarPref({ agenda: { ...p, visao: v } }); };
  useAtalhos({ c: criar, t: () => ir(visao, new Date()), j: () => passo(1), n: () => passo(1), k: () => passo(-1), p: () => passo(-1), "/": () => setProcura(true), ...Object.fromEntries(VISOES.map(([v, , t]) => [t, () => mudarVisao(v)])) });
  const dias = visao === "semana" ? Array.from({ length: 7 }, (_, i) => mais(de, i)).filter((d) => p.fimDeSemana || d.getDay() % 6) : visao === "4dias" ? Array.from({ length: 4 }, (_, i) => mais(dia, i)) : [dia];
  const ultimo = mais(ate, -1), titulo = rota.busca ? tr("Resultados da pesquisa") : visao === "ano" ? String(dia.getFullYear()) : visao === "dia" && !celular ? dataLonga(dia) : visao === "mes" || de.getMonth() === ultimo.getMonth() ? maiuscula((celular ? mesCurto : mesAno).format(visao === "mes" ? dia : de)) : `${maiuscula(mesCurto.format(de))} – ${mesCurto.format(ultimo)}`;
  useEffect(() => { document.title = `${tr("Agenda")} - ${titulo} - Hmail`; }, [titulo]);
  const achados = useMemo(() => { const q = sem(rota.busca).split(/\s+/).filter(Boolean); return !q.length ? itens : itens.filter((i) => { const t = sem([i.titulo, i.ev?.local, i.ev?.descricao, i.tarefa?.notas, ...(i.ev?.convidados.flatMap((c) => [c.nome, c.email]) ?? [])].filter(Boolean).join(" ")); return q.every((w) => t.includes(w)); }); }, [itens, rota.busca]);
  const comuns = { g, pref: p, irDia: (d: Date) => ir("dia", d) };
  return (
    <>
      <header className="topo topo-agenda">
        <div className="topo-marca"><Botao n="menu" dica={tr("Menu principal")} onClick={alternar} t={24} />{marca}</div>
        {procura || rota.busca ? <Procurar inicial={rota.busca} fechar={() => { setProcura(false); if (rota.busca) ir(visao, dia); }} /> : <>
          <button type="button" className="contorno hoje-botao" aria-label={tr("Hoje")} title={dataLonga(new Date())} onClick={() => ir(visao, new Date())}>{celular ? new Date().getDate() : tr("Hoje")}</button>
          <span className="navega"><Botao n="chevron_left" dica={tr("Anterior")} onClick={() => passo(-1)} /><Botao n="chevron_right" dica={tr("Próximo")} onClick={() => passo(1)} /></span>
          <h1>{titulo}</h1>
          <Botao n="search" dica={tr("Pesquisar na agenda")} t={24} onClick={() => setProcura(true)} />
        </>}
        <Menu alinhar="direita" botao={(abrir) => <button type="button" className="contorno visoes" aria-label={tr("Visualização")} onClick={abrir}>{celular ? <Icone n="date_range" t={22} /> : <><span>{VISOES.find((v) => v[0] === visao)![1]}</span><Icone n="arrow_drop_down" /></>}</button>}>
          {(f) => <>{VISOES.map(([v, t, k]) => <button key={v} type="button" role="menuitemradio" aria-checked={v === visao} className="menu-item visao-item" onClick={() => { f(); mudarVisao(v); }}>{t}{pref.atalhos && <kbd>{k.toUpperCase()}</kbd>}</button>)}<hr />
            {([["fimDeSemana", tr("Mostrar fins de semana")], ["recusados", tr("Mostrar eventos recusados")]] as const).map(([k, t]) => <button key={k} type="button" role="menuitemcheckbox" aria-checked={p[k]} className="menu-item opcao-lista" onClick={() => { f(); mudarPref({ agenda: { ...p, [k]: !p[k] } }); }}>{p[k] ? <Icone n="check" t={18} /> : <span />}{t}</button>)}
            <button type="button" role="menuitemcheckbox" aria-checked={!p.ocultas.includes(CONCLUIDAS)} className="menu-item opcao-lista" onClick={() => { f(); mudarPref({ agenda: trocarOculta(p, CONCLUIDAS) }); }}>{!p.ocultas.includes(CONCLUIDAS) ? <Icone n="check" t={18} /> : <span />}{tr("Mostrar tarefas concluídas")}</button></>}
        </Menu>
        {!celular && <AgendaOuTarefas atual="agenda" />}
        <a className="redondo so-mesa" href="#configuracoes/agenda" aria-label={tr("Configurações da agenda")} data-dica={tr("Configurações da agenda")}><Icone n="settings" t={24} /></a>
        {conta}
      </header>
      <div className="corpo corpo-agenda">
        {veu}
        <LateralAgenda {...{ pref, mudarPref, eu, avisar, agendas, dia, criar }} gaveta={gaveta} escolher={(d) => ir(visao === "ano" || visao === "mes" ? (celular ? "lista" : visao) : visao, d)} />
        <main className="painel tela-agenda">
          {carregando && <div className="carregando" aria-label={tr("Carregando")} />}
          {erro && <p className="faixa-erro">{erro} <button type="button" className="elo" onClick={() => refazerAgenda()}>{tr("Tentar de novo")}</button></p>}
          {!erro && falhas.length > 0 && <p className="faixa-erro">{tr`Não foi possível ler: ${falhas.map((f) => agendas?.find((a) => a.id === f)?.nome ?? f).join(", ")}.`}</p>}
          {rota.busca ? <div className="agenda-rolagem"><Programacao {...comuns} de={de} ate={ate} itens={achados} vazio={carregando ? " " : tr("Nenhum evento encontrado entre um ano atrás e um ano à frente.")} /></div>
            : visao === "mes" ? <Mes {...comuns} dia={dia} itens={itens} /> : visao === "ano" ? <div className="agenda-rolagem"><Ano dia={dia} pref={p} itens={itens} irDia={comuns.irDia} irMes={(d) => ir("mes", d)} /></div>
              : visao === "lista" ? <div className="agenda-rolagem"><Programacao {...comuns} de={de} ate={ate} itens={itens} mostrarMais={() => setAlem(alem + 1)} /></div> : <Grade key={visao} {...comuns} dias={dias} itens={itens} />}
          {rodape}
        </main>
        {trilho}
      </div>
      <button type="button" className="botao-escrever" aria-label={tr("Criar evento")} onClick={criar}><Icone n="add" t={24} />{tr("Criar")}</button>
      {janelas}
    </>
  );
}

function Procurar({ inicial, fechar }: { inicial: string; fechar: () => void }) {
  const [t, setT] = useState(inicial);
  return (
    <form className="procurar" role="search" onSubmit={(e) => { e.preventDefault(); if (t.trim()) location.hash = "#agenda/busca/" + encodeURIComponent(t.trim()); }}>
      <Botao n="arrow_back" dica={tr("Sair da pesquisa")} onClick={fechar} /><input autoFocus type="search" value={t} placeholder={tr("Pesquisar na agenda")} aria-label={tr("Pesquisar na agenda")} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") fechar(); }} />
      <button className="redondo" aria-label={tr("Pesquisar")}><Icone n="search" /></button>
    </form>
  );
}

type Linha = AgendaInfo & { fixa?: boolean };
function LateralAgenda({ pref, mudarPref, eu, avisar, agendas, dia, criar, escolher }: Comum & { agendas?: AgendaInfo[]; dia: Date; criar: () => void; escolher: (d: Date) => void; gaveta: boolean }) {
  const p = pref.agenda, [mes, setMes] = useState(dia), [edita, setEdita] = useState<AgendaInfo | "nova">(), [deFora, setDeFora] = useState(false), [apaga, setApaga] = useState<AgendaInfo>(), [fechadas, setFechadas] = useState<string[]>([]);
  useEffect(() => setMes(dia), [dia]);
  const mudarCor = async (a: Linha, cor: string) => {
    if (a.fixa || a.alheia && !a.deFora) return void mudarPref({ agenda: { ...p, cores: { ...p.cores, [a.id]: cor } } });
    try { await api("PUT", "/agendas/" + encodeURIComponent(a.id), { nome: "", cor }); await refazerAgenda(); } catch (e) { avisar((e as Error).message); }
  };
  const minhas: Linha[] = [...(agendas?.filter((a) => !a.alheia) ?? []), { id: ANIVERSARIOS, nome: tr("Aniversários"), cor: corAniversarios(p), grava: false, alheia: false, fixa: true }, { id: TAREFAS, nome: tr("Tarefas"), cor: corTarefas(p), grava: false, alheia: false, fixa: true }];
  const outras: Linha[] = [...(agendas?.filter((a) => a.alheia) ?? []), { id: FERIADOS, nome: nomeDosFeriados(), cor: corFeriados(p), grava: false, alheia: true, fixa: true }];
  const grupo = (nome: string, k: string, as: Linha[], mais?: () => void, dica = tr("Criar agenda")) => (
    <section className="agendas"><header><button type="button" aria-expanded={!fechadas.includes(k)} onClick={() => setFechadas((f) => (f.includes(k) ? f.filter((x) => x !== k) : [...f, k]))}>{nome}<Icone n={fechadas.includes(k) ? "keyboard_arrow_down" : "keyboard_arrow_up"} /></button>{mais && <Botao n="add" dica={dica} onClick={mais} />}</header>
      {!fechadas.includes(k) && <ul>{as.map((a) => {
        const vista = !p.ocultas.includes(a.id);
        return (
          <li key={a.id}><label title={a.nome}><input type="checkbox" checked={vista} style={{ "--cor": a.cor, "--letra": letraSobre(a.cor) } as CSSProperties} onChange={() => mudarPref({ agenda: trocarOculta(p, a.id) })} /><span>{a.nome}</span></label>
            <Menu alinhar="direita" botao={(abrir, aberto) => <Botao n="more_vert" dica={tr`Opções de ${a.nome}`} className={"mais" + (aberto ? " aberto" : "")} t={18} onClick={abrir} />}>{(f) => <>
              <button type="button" role="menuitem" className="menu-item" onClick={() => { f(); mudarPref({ agenda: { ...p, ocultas: [...[...minhas, ...outras].map((x) => x.id).filter((x) => x !== a.id), ...p.ocultas.filter((x) => x.startsWith("lista/") || x === CONCLUIDAS)] } }); }}>{tr("Mostrar apenas esta")}</button>
              {!a.fixa && (!a.alheia || a.deFora) && <button type="button" role="menuitem" className="menu-item" onClick={() => { f(); setEdita(a); }}>{tr("Mudar o nome")}</button>}
              {!a.fixa && (!a.alheia || a.deFora) && a.id !== PRINCIPAL && <button type="button" role="menuitem" className="menu-item" onClick={() => { f(); setApaga(a); }}>{a.deFora ? tr("Remover") : tr("Excluir agenda")}</button>}
              <hr /><div className="cores-agenda" role="radiogroup" aria-label={tr("Cor")}>{CORES_AGENDA.map((c) => <button key={c} type="button" role="radio" aria-checked={c === a.cor} aria-label={c} style={{ background: c, color: letraSobre(c) }} onClick={() => { f(); mudarCor(a, c); }}>{c === a.cor && <Icone n="check" t={16} />}</button>)}</div></>}</Menu></li>
        );
      })}</ul>}</section>
  );
  return (
    <nav className="lateral lateral-agenda" aria-label={tr("Agendas")}>
      <button type="button" className="escrever" aria-label={tr("Criar evento")} onClick={criar}><Icone n="add" t={24} /><span>{tr("Criar")}</span></button>
      <a href="#entrada" className="item so-movel"><Icone n="mail" /><span className="nome">{tr("E-mail")}</span></a>
      <a href="#notas" className="item so-movel"><Icone n="lightbulb" /><span className="nome">{tr("Notas")}</span></a>
      <a href="#tarefas" className="item so-movel"><Icone n="task_alt" /><span className="nome">{tr("Tarefas")}</span></a>
      <a href="#configuracoes/agenda" className="item so-movel"><Icone n="settings" /><span className="nome">{tr("Configurações da agenda")}</span></a>
      <MesPequeno mes={mes} sel={dia} pref={p} navegar={setMes} escolher={escolher} />
      {grupo(tr("Minhas agendas"), "minhas", minhas, () => setEdita("nova"))}
      {grupo(tr("Outras agendas"), "outras", outras, () => setDeFora(true), tr("Adicionar por link"))}
      <Agendamentos avisar={avisar} semana={p.semana} />
      {deFora && <AssinarAgenda usadas={agendas?.map((a) => a.cor) ?? []} fechar={() => setDeFora(false)} avisar={avisar} />}
      {edita && <NomeDaAgenda a={edita === "nova" ? undefined : edita} usadas={agendas?.map((a) => a.cor) ?? []} fechar={() => setEdita(undefined)} avisar={avisar} />}
      {apaga && <Dialogo titulo={apaga.deFora ? tr`Remover “${apaga.nome}”?` : tr`Excluir a agenda “${apaga.nome}”?`} fechar={() => setApaga(undefined)}><p>{apaga.deFora ? tr("Ela deixa de aparecer aqui. Nada muda no lugar de onde ela vem.") : tr("Todos os eventos dela são apagados, aqui, no celular e nos outros programas. Não dá para desfazer.")}</p>
        <div className="dialogo-pe"><button type="button" className="texto" autoFocus onClick={() => setApaga(undefined)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={async () => { const a = apaga; setApaga(undefined); try { await api("DELETE", "/agendas/" + encodeURIComponent(a.id)); avisar(a.deFora ? tr("Agenda removida.") : tr("Agenda excluída.")); await refazerAgenda(); } catch (e) { avisar((e as Error).message); } }}>{apaga.deFora ? tr("Remover") : tr("Excluir agenda")}</button></div></Dialogo>}
    </nav>
  );
}

function NomeDaAgenda({ a, usadas, fechar, avisar }: { a?: AgendaInfo; usadas: string[]; fechar: () => void; avisar: Avisar }) {
  const [nome, setNome] = useState(a?.nome ?? ""), [cor, setCor] = useState(() => a?.cor ?? CORES_AGENDA.find((c, i) => i % 3 === 1 && !usadas.includes(c)) ?? CORES_AGENDA[1]), [erro, setErro] = useState(""), [indo, setIndo] = useState(false);
  return (
    <Dialogo firme titulo={a ? tr("Mudar o nome da agenda") : tr("Nova agenda")} fechar={fechar}>
      <form onSubmit={async (e) => { e.preventDefault(); setIndo(true); try { await api(a ? "PUT" : "POST", "/agendas" + (a ? "/" + encodeURIComponent(a.id) : ""), { nome, cor }); await lerAgendas(); refazerAgenda(); avisar(a ? tr("Agenda alterada.") : tr`Agenda “${nome}” criada.`); fechar(); } catch (x) { setErro((x as Error).message); setIndo(false); } }}>
        <label htmlFor="nome-agenda">{tr("Nome da agenda")}</label><div className="campo"><input id="nome-agenda" autoFocus required maxLength={100} value={nome} onChange={(e) => setNome(e.target.value)} /></div>
        <div className="cores-agenda na-janela" role="radiogroup" aria-label={tr("Cor")}>{CORES_AGENDA.map((c) => <button key={c} type="button" role="radio" aria-checked={c === cor} aria-label={c} style={{ background: c, color: letraSobre(c) }} onClick={() => setCor(c)}>{c === cor && <Icone n="check" t={16} />}</button>)}</div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio" disabled={indo}>{a ? tr("Salvar") : tr("Criar")}</button></div>
      </form>
    </Dialogo>
  );
}

/** Uma agenda publicada em outro serviço. */
function AssinarAgenda({ usadas, fechar, avisar }: { usadas: string[]; fechar: () => void; avisar: Avisar }) {
  const [endereco, setEndereco] = useState(""), [erro, setErro] = useState(""), [indo, setIndo] = useState(false);
  return (
    <Dialogo firme titulo={tr("Adicionar agenda por link")} fechar={fechar}>
      <form onSubmit={async (e) => { e.preventDefault(); setErro(""); setIndo(true); try { const r = await api<{ nome: string }>("POST", "/agendas/de-fora", { endereco, nome: "", cor: CORES_AGENDA.find((c, i) => i % 3 === 0 && !usadas.includes(c)) ?? CORES_AGENDA[0] }); await refazerAgenda(); avisar(tr`Agenda “${r.nome}” adicionada.`); fechar(); } catch (x) { setErro((x as Error).message); setIndo(false); } }}>
        <p>{tr("Cole o endereço da agenda no formato iCal. Quem usa outro serviço encontra esse endereço nas configurações da agenda de lá. Ela aparece aqui só para ver, e as mudanças feitas lá podem levar alguns minutos para chegar.")}</p>
        <label htmlFor="link-agenda">{tr("Endereço da agenda")}</label><div className="campo"><input id="link-agenda" autoFocus required type="text" inputMode="url" autoCapitalize="off" spellCheck={false} maxLength={2000} placeholder="https://" value={endereco} onChange={(e) => setEndereco(e.target.value)} /></div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio" disabled={indo}>{indo ? tr("Lendo a agenda...") : tr("Adicionar")}</button></div>
      </form>
    </Dialogo>
  );
}

const diaPainel = new Intl.DateTimeFormat(local, { weekday: "short", day: "numeric", month: "short" });
/** A agenda do dia ao lado dos e-mails. */
export function PainelAgenda({ pref, eu, avisar, fechar }: Omit<Comum, "mudarPref"> & { fechar: () => void }) {
  const p = pref.agenda, [dia, setDia] = useState(() => inicioDoDia(new Date())), [mes, setMes] = useState<Date>();
  const ate = useMemo(() => mais(dia, 1), [dia]), agendas = useAgendas(pref, eu), { itens, carregando, erro } = useItens(dia, ate, pref, eu), { g, novo, janelas } = useAcoesDaAgenda({ pref, eu, agendas, avisar });
  return (
    <aside className="rapidas-painel painel-agenda" aria-label={tr("Agenda")}>
      <header><div><small>{tr("Agenda")}</small><button type="button" className="painel-dia" aria-expanded={!!mes} onClick={() => setMes(mes ? undefined : dia)}>{maiuscula(diaPainel.format(dia))}<Icone n="arrow_drop_down" /></button></div>
        <a className="redondo" href={linkAgenda(p.visao, dia)} aria-label={tr("Abrir a agenda inteira")} data-dica={tr("Abrir a agenda inteira")}><Icone n="open_in_new" /></a><Botao n="close" dica={tr("Fechar")} onClick={fechar} /></header>
      <div className="painel-navega"><button type="button" className="contorno" onClick={() => { setDia(inicioDoDia(new Date())); setMes(undefined); }}>{tr("Hoje")}</button><Botao n="chevron_left" dica={tr("Dia anterior")} onClick={() => setDia(mais(dia, -1))} /><Botao n="chevron_right" dica={tr("Próximo dia")} onClick={() => setDia(mais(dia, 1))} /><span className="empurra" /><Botao n="add" dica={tr("Criar evento")} onClick={() => { const i = proximaHora(dia); novo(i, new Date(+i + p.duracao * 6e4), false); }} /></div>
      {mes && <MesPequeno mes={mes} sel={dia} pref={p} navegar={setMes} escolher={(d) => { setDia(d); setMes(undefined); }} />}
      {carregando && <div className="carregando" aria-label={tr("Carregando")} />}
      {erro ? <p className="faixa-erro">{erro} <button type="button" className="elo" onClick={() => refazerAgenda()}>{tr("Tentar de novo")}</button></p> : <Grade pequena dias={[dia]} itens={itens} g={g} pref={p} />}
      {janelas}
    </aside>
  );
}
