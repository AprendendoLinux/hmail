import { useEffect, useState } from "react";
import { api, ler } from "./api";
import { deIso, FUSO_LOCAL, refazerAgenda } from "./agenda";
import { EscolherHora } from "./AgendaEvento";
import type { Avisar } from "./Compositor";
import { Botao, Dialogo, Icone, Menu } from "./pecas";
import { copiar } from "./util";
import { local, tr } from "./idioma";

interface Faixa { de: number; ate: number }
interface Pagina { id: number; ativa: boolean; endereco: string; marcadas: number; titulo: string; descricao: string; local: string; link: string; minutos: number; folga: number; antecedencia: number; dias: number; porDia: number; fuso: string; semana: Faixa[][] }

const nomeDia = new Intl.DateTimeFormat(local, { weekday: "long" }), diaDaSemana = (i: number) => { const t = nomeDia.format(deIso("2027-01-03").setDate(3 + i)); return t[0].toUpperCase() + t.slice(1); };
const vazia = (): Omit<Pagina, "id" | "endereco" | "marcadas"> => ({ ativa: true, titulo: "", descricao: "", local: "", link: "", minutos: 30, folga: 0, antecedencia: 4, dias: 60, porDia: 0, fuso: FUSO_LOCAL, semana: Array.from({ length: 7 }, (_, i) => (i % 6 ? [{ de: 540, ate: 1020 }] : [])) });

/** Na lateral da agenda: as páginas em que os outros marcam um horário com a pessoa. */
export function Agendamentos({ avisar, semana }: { avisar: Avisar; semana: number }) {
  const [ps, setPs] = useState<Pagina[]>(), [fechada, setFechada] = useState(false), [edita, setEdita] = useState<Pagina | "nova">(), [apaga, setApaga] = useState<Pagina>(), [pronta, setPronta] = useState<Pagina>();
  const reler = () => ler<Pagina[]>("/agendamentos").then(setPs, () => {});
  useEffect(() => { reler(); }, []);
  const tentar = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { avisar((e as Error).message); } await reler(); refazerAgenda(); };
  const copiarLink = async (p: Pagina) => avisar(await copiar(link(p)) ? tr("Link copiado.") : tr("Não foi possível copiar. Abra a página e copie o endereço."));
  return <>
    <section className="agendas paginas-agendamento"><header><button type="button" aria-expanded={!fechada} onClick={() => setFechada(!fechada)}>{tr("Páginas de agendamento")}<Icone n={fechada ? "keyboard_arrow_down" : "keyboard_arrow_up"} /></button><Botao n="add" dica={tr("Criar página de agendamento")} onClick={() => setEdita("nova")} /></header>
      {!fechada && (ps?.length ? <ul>{ps.map((p) => (
        <li key={p.id}><button type="button" className="pagina-nome" title={p.titulo} onClick={() => setEdita(p)}><Icone n={p.ativa ? "event_available" : "event_busy"} t={18} /><span>{p.titulo}{(!p.ativa || p.marcadas > 0) && <small>{!p.ativa ? tr("Desativada") : p.marcadas === 1 ? tr("1 horário marcado") : tr`${p.marcadas} horários marcados`}</small>}</span></button>
          <Menu alinhar="direita" botao={(abrir, aberto) => <Botao n="more_vert" dica={tr`Opções de ${p.titulo}`} className={"mais" + (aberto ? " aberto" : "")} t={18} onClick={abrir} />}>{(f) => <>
            {p.ativa && <><a role="menuitem" className="menu-item" href={link(p)} target="_blank" rel="noopener" onClick={f}>{tr("Abrir a página")}</a><button type="button" role="menuitem" className="menu-item" onClick={() => { f(); copiarLink(p); }}>{tr("Copiar o link")}</button></>}
            <button type="button" role="menuitem" className="menu-item" onClick={() => { f(); setEdita(p); }}>{tr("Editar")}</button>
            <button type="button" role="menuitem" className="menu-item" onClick={() => { f(); tentar(async () => { await api("PUT", "/agendamentos/" + p.id, { ...p, ativa: !p.ativa }); avisar(p.ativa ? tr("Página desativada. O que já foi marcado continua na agenda.") : tr("Página ativada.")); }); }}>{p.ativa ? tr("Desativar") : tr("Ativar")}</button>
            <button type="button" role="menuitem" className="menu-item" onClick={() => { f(); setApaga(p); }}>{tr("Excluir")}</button></>}</Menu></li>))}</ul>
        : ps && <p className="fraco">{tr("Mande um link e deixe as pessoas marcarem um horário com você.")}</p>)}
    </section>
    {edita && <Editor p={edita === "nova" ? undefined : edita} semana={semana} fechar={() => setEdita(undefined)} salvou={(p, nova) => { setEdita(undefined); reler(); refazerAgenda(); if (nova) setPronta(p); else avisar(tr("Página salva.")); }} />}
    {pronta && <Dialogo titulo={tr("Sua página está no ar")} fechar={() => setPronta(undefined)}><p>{tr("Mande este link para quem quiser marcar um horário com você:")}</p><p className="pagina-link">{link(pronta)}</p>
        <div className="dialogo-pe"><a className="texto" href={link(pronta)} target="_blank" rel="noopener">{tr("Abrir a página")}</a><button type="button" className="cheio" autoFocus onClick={() => { copiarLink(pronta); setPronta(undefined); }}>{tr("Copiar o link")}</button></div></Dialogo>}
    {apaga && <Dialogo titulo={tr`Excluir a página “${apaga.titulo}”?`} fechar={() => setApaga(undefined)}><p>{tr("O link deixa de funcionar. O que já foi marcado continua na sua agenda.")}</p>
        <div className="dialogo-pe"><button type="button" className="texto" autoFocus onClick={() => setApaga(undefined)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => { const p = apaga; setApaga(undefined); tentar(async () => { await api("DELETE", "/agendamentos/" + p.id); avisar(tr("Página excluída.")); }); }}>{tr("Excluir")}</button></div></Dialogo>}
  </>;
}

/** Pelo endereço em que a pessoa está: é o do domínio dela. */
const link = (p: Pagina) => location.origin + new URL(p.endereco).pathname;
const minutosTexto = (m: number) => (m < 60 ? tr`${m} minutos` : m === 60 ? tr("1 hora") : m % 60 ? tr`${Math.floor(m / 60)} h ${m % 60} min` : tr`${m / 60} horas`);
function Editor({ p, semana, fechar, salvou }: { p?: Pagina; semana: number; fechar: () => void; salvou: (p: Pagina, nova: boolean) => void }) {
  const [x, setX] = useState(() => p ?? vazia()), [erro, setErro] = useState(""), [indo, setIndo] = useState(false), m = (y: Partial<Pagina>) => setX((a) => ({ ...a, ...y }));
  const noDia = (d: number, fs: Faixa[]) => m({ semana: x.semana.map((f, i) => (i === d ? fs : f)) });
  const numero = (rotulo: string, k: "minutos" | "folga" | "antecedencia" | "dias" | "porDia", opcoes: [number, string][]) => <label>{rotulo}<div className="campo"><select value={x[k]} onChange={(e) => m({ [k]: Number(e.target.value) })}>{(opcoes.some((o) => o[0] === x[k]) ? opcoes : [...opcoes, [x[k], String(x[k])] as [number, string]]).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div></label>;
  const nada = tr("Nenhum"), horas = (n: number): [number, string] => [n, n === 1 ? tr("1 hora") : tr`${n} horas`], dias = (n: number): [number, string] => [n * 24, n === 1 ? tr("1 dia") : tr`${n} dias`];
  return (
    <Dialogo firme classe="ed-pagina" titulo={p ? tr("Editar página de agendamento") : tr("Nova página de agendamento")} fechar={fechar}>
      <form onSubmit={async (e) => { e.preventDefault(); setIndo(true); setErro(""); try { salvou(await api<Pagina>(p ? "PUT" : "POST", "/agendamentos" + (p ? "/" + p.id : ""), x), !p); } catch (y) { setErro((y as Error).message); setIndo(false); } }}>
        <div className="ed-pagina-rolagem">
          <label htmlFor="pg-titulo">{tr("Título")}</label><div className="campo"><input id="pg-titulo" autoFocus={!p} required maxLength={100} placeholder={tr("Por exemplo: Conversa de 30 minutos")} value={x.titulo} onChange={(e) => m({ titulo: e.target.value })} /></div>
          <div className="duas">{numero(tr("Duração"), "minutos", [15, 20, 30, 45, 60, 90, 120, 180].map((n) => [n, minutosTexto(n)]))}{numero(tr("Intervalo entre compromissos"), "folga", [[0, nada], ...[5, 10, 15, 30, 45, 60].map((n) => [n, minutosTexto(n)] as [number, string])])}</div>
          <h3>{tr("Dias e horários")}</h3>
          <p className="fraco">{tr("O que já está ocupado na sua agenda não aparece para os outros.")}{x.fuso !== FUSO_LOCAL && <> {tr`Horários de ${x.fuso.replaceAll("_", " ")}.`} <button type="button" className="elo" onClick={() => m({ fuso: FUSO_LOCAL })}>{tr("Usar o meu fuso")}</button></>}</p>
          <ul className="ed-semana">{Array.from({ length: 7 }, (_, i) => (i + semana) % 7).map((d) => { const fs = x.semana[d], n = diaDaSemana(d); return (
            <li key={d}><label><input type="checkbox" checked={fs.length > 0} onChange={() => noDia(d, fs.length ? [] : [{ de: 540, ate: 1020 }])} />{n}</label>
              <div>{fs.length === 0 && <span className="fraco">{tr("Indisponível")}</span>}{fs.map((f, i) => <span key={i} className="ed-faixa"><EscolherHora rotulo={tr`${n}: início`} v={f.de} mudar={(v) => noDia(d, fs.map((y, j) => (j === i ? { de: v, ate: v < y.ate ? y.ate : Math.min(1440, v + 60) } : y)))} /> – <EscolherHora rotulo={tr`${n}: fim`} v={f.ate % 1440} mudar={(v) => noDia(d, fs.map((y, j) => (j === i ? { ...y, ate: v || 1440 } : y)))} />{fs.length > 1 && <Botao n="close" t={16} dica={tr("Tirar este horário")} onClick={() => noDia(d, fs.filter((_, j) => j !== i))} />}</span>)}</div>
              {fs.length > 0 && <span className="ed-semana-botoes">{fs[fs.length - 1].ate < 1380 && fs.length < 10 && <Botao n="add" t={18} dica={tr`Outro horário: ${n}`} onClick={() => { const u = fs[fs.length - 1].ate; noDia(d, [...fs, { de: Math.min(u + 60, 1380), ate: Math.min(u + 120, 1440) }]); }} />}<Botao n="content_copy" t={18} dica={tr("Copiar para os outros dias marcados")} onClick={() => m({ semana: x.semana.map((f) => (f.length ? fs.map((y) => ({ ...y })) : f)) })} /></span>}</li>); })}</ul>
          <div className="duas">{numero(tr("Antecedência mínima"), "antecedencia", [[0, tr("Nenhuma")], horas(1), horas(2), horas(4), horas(12), dias(1), dias(2), dias(3), dias(7)])}{numero(tr("Dá para marcar até"), "dias", ([[7, tr("7 dias à frente")], [14, tr("14 dias à frente")], [30, tr("30 dias à frente")], [60, tr("60 dias à frente")], [90, tr("90 dias à frente")], [180, tr("180 dias à frente")]] as [number, string][]))}
            {numero(tr("Máximo por dia"), "porDia", [[0, tr("Sem limite")], ...Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1)] as [number, string])])}</div>
          <label htmlFor="pg-local">{tr("Local")}</label><div className="campo"><input id="pg-local" maxLength={300} value={x.local} onChange={(e) => m({ local: e.target.value })} /></div>
          <label htmlFor="pg-link">{tr("Link da reunião por vídeo")}</label><div className="campo"><input id="pg-link" type="url" maxLength={1000} placeholder="https://" value={x.link} onChange={(e) => m({ link: e.target.value })} /></div>
          <label htmlFor="pg-descricao">{tr("Descrição")}</label><div className="campo"><textarea id="pg-descricao" rows={3} maxLength={2000} placeholder={tr("Aparece na página e no convite")} value={x.descricao} onChange={(e) => m({ descricao: e.target.value })} /></div>
          <p className="fraco">{tr("Quem marca informa o nome e o e-mail e confirma com um código. Os horários entram na agenda “Agendamentos”, a única que o Hmail pode mudar sem você.")}</p>
        </div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio" disabled={indo}>{indo ? tr("Salvando...") : p ? tr("Salvar") : tr("Criar página")}</button></div>
      </form>
    </Dialogo>
  );
}
