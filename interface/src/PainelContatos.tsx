import "./agenda.css";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ler, type Contato, type Lista, type Pessoa, type Preferencias } from "./api";
import { proximaHora, useAgendas } from "./agenda";
import { useAcoesDaAgenda } from "./AgendaEvento";
import { souEu } from "./avatares";
import { useEscrever, type Avisar } from "./Compositor";
import { comValores } from "./consulta";
import { dataAniversario, EditarContato, NOVO } from "./Contatos";
import { esquecerPessoas, sem } from "./Destinatarios";
import { Avatar, Botao, Icone } from "./pecas";
import { copiar, dataLista, FUSO, linkRota } from "./util";
import { local, tr } from "./idioma";

const nomeDe = (p: Pessoa) => p.nome || p.email.split("@")[0], porNome = (a: { nome: string }, b: { nome: string }) => a.nome.localeCompare(b.nome, local);
const doContato = (c: Contato): Aberta => ({ id: c.id, nome: c.nome, email: c.emails[0] ?? "" });
interface Aberta extends Pessoa { id?: string }

/** Os contatos ao lado dos e-mails: quem está na conversa aberta, a lista inteira e os dados de cada pessoa. */
export default function PainelContatos({ conversa, presentes, individual, pref, eu, avisar, fechar }: { conversa: number; presentes: Pessoa[]; individual: boolean; pref: Preferencias; eu: string; avisar: Avisar; fechar: () => void }) {
  const [cs, setCs] = useState<Contato[]>(), [outros, setOutros] = useState<Pessoa[]>([]), [erro, setErro] = useState(""), [aba, setAba] = useState<"conversa" | "contatos">("conversa"), [busca, setBusca] = useState<string>(), [quem, setQuem] = useState<Aberta>(), [edita, setEdita] = useState<Contato>();
  const carregar = useCallback(() => { setErro(""); ler<Contato[]>("/contatos").then((x) => setCs(x.sort(porNome)), (e) => setErro((e as Error).message)); ler<Pessoa[]>("/contatos/outros").then(setOutros, () => {}); }, []);
  useEffect(carregar, [carregar]);
  useEffect(() => { setAba("conversa"); setQuem(undefined); setBusca(undefined); }, [conversa]);
  const porEmail = useMemo(() => new Map(cs?.flatMap((c) => c.emails.map((e) => [e.toLowerCase(), c] as const))), [cs]);
  const contatoDe = (p: Aberta) => (p.id && cs?.find((c) => c.id === p.id)) || porEmail.get(p.email.toLowerCase());
  const naConversa = presentes.map((p): Aberta => { const c = porEmail.get(p.email.toLowerCase()); return { ...p, nome: c?.nome || p.nome || (souEu(p.email) ? pref.nome : ""), id: c?.id }; }), comAbas = conversa > 0 && naConversa.length > 0;
  const linha = (p: Aberta, chave = p.id || p.email) => <li key={chave}><button type="button" className="pc-pessoa" onClick={() => setQuem(p)}><Avatar nome={p.nome} email={p.email} t={36} /><span><strong>{nomeDe(p)}</strong>{p.email && <small>{p.email}</small>}</span></button></li>;
  const fecha = <Botao n="close" dica={tr("Fechar")} onClick={fechar} />, inteira = <a className="redondo" href="#contatos" aria-label={tr("Abrir os contatos em tela cheia")} data-dica={tr("Abrir os contatos em tela cheia")}><Icone n="open_in_new" /></a>;

  let topo: ReactNode, corpo: ReactNode;
  const c = quem && contatoDe(quem), lista = <>
    <button type="button" className="pc-nova" onClick={() => setEdita(NOVO)}><Icone n="person_add" />{tr("Criar contato")}</button>
    {erro ? <p className="faixa-erro">{erro} <button type="button" className="elo" onClick={carregar}>{tr("Tentar de novo")}</button></p> : !cs ? <div className="carregando" aria-label={tr("Carregando")} /> : cs.length ? <ul>{cs.map((x) => linha(doContato(x)))}</ul> : <p className="vazio">{tr("Nenhum contato ainda. Os contatos daqui são os mesmos do celular.")}</p>}</>;
  if (quem) {
    topo = <header className="com-volta"><Botao n="arrow_back" dica={tr("Voltar")} onClick={() => setQuem(undefined)} /><span className="empurra" />
      {c ? <Botao n="edit" dica={tr("Editar contato")} onClick={() => setEdita(c)} /> : cs && <Botao n="person_add" dica={tr("Adicionar aos contatos")} onClick={() => setEdita({ ...NOVO, nome: nomeDe(quem), emails: [quem.email] })} />}{inteira}{fecha}</header>;
    corpo = <Ficha key={quem.id || quem.email} p={quem} c={c} individual={individual} pref={pref} eu={eu} avisar={avisar} />;
  } else if (busca !== undefined) {
    const q = sem(busca.trim()), bate = (...t: string[]) => t.some((x) => sem(x).includes(q)), achados = q && cs ? cs.filter((x) => bate(x.nome, x.empresa, ...x.emails, ...x.telefones)) : [], deFora = q ? outros.filter((p) => !porEmail.has(p.email.toLowerCase()) && bate(p.nome, p.email)).slice(0, 50) : [];
    topo = <header className="com-volta"><Botao n="arrow_back" dica={tr("Voltar")} onClick={() => setBusca(undefined)} /><input autoFocus type="text" aria-label={tr("Pesquisar contatos")} placeholder={tr("Pesquisar contatos")} value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setBusca(undefined); } }} />{fecha}</header>;
    corpo = !q ? null : achados.length + deFora.length ? <>{achados.length > 0 && <ul>{achados.map((x) => linha(doContato(x)))}</ul>}{deFora.length > 0 && <><h3>{tr("Outros contatos")}</h3><ul>{deFora.map((p) => linha(p))}</ul></>}</> : erro ? <p className="faixa-erro">{erro}</p> : <p className="vazio">{tr("Nenhum contato encontrado.")}</p>;
  } else {
    topo = <header><h2>{tr("Contatos")}</h2><Botao n="search" dica={tr("Pesquisar contatos")} onClick={() => setBusca("")} />{inteira}{fecha}</header>;
    corpo = comAbas && aba === "conversa" ? <ul>{naConversa.map((p) => linha(p, p.email))}</ul> : lista;
  }
  return (
    <aside className="rapidas-painel painel-contatos" aria-label={tr("Contatos")}>
      {topo}
      {comAbas && !quem && busca === undefined && <div className="contatos-abas" role="tablist">{([["conversa", tr("Nesta conversa")], ["contatos", tr("Contatos")]] as const).map(([k, n]) => <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => setAba(k)}>{n}</button>)}</div>}
      <div className="contatos-lista">{corpo}</div>
      {edita && <EditarContato c={edita} fechar={() => setEdita(undefined)} salvo={(t) => { setEdita(undefined); avisar(t); esquecerPessoas(); carregar(); }} />}
    </aside>
  );
}

function Ficha({ p, c, individual, pref, eu, avisar }: { p: Aberta; c?: Contato; individual: boolean; pref: Preferencias; eu: string; avisar: Avisar }) {
  const { nova } = useEscrever(), emails = c?.emails.length ? c.emails : p.email ? [p.email] : [], nome = c?.nome || nomeDe(p), [recentes, setRecentes] = useState<Lista>(), [evento, setEvento] = useState(0);
  const q = emails.length ? `{${comValores("de", emails)} ${comValores("para", emails)}}` : "", escrever = (email: string) => nova({ para: [{ nome, email }] });
  useEffect(() => { if (!q) return; const a = new AbortController(); setRecentes(undefined); ler<Lista>(`/conversas?visao=todos&q=${encodeURIComponent(q)}&pagina=1&por=5&individual=${individual ? 1 : 0}&fuso=${FUSO}`, a.signal).then(setRecentes, () => {}); return () => a.abort(); }, [q, individual]);
  const copia = async (t: string) => avisar(await copiar(t) ? tr("Copiado.") : tr("Não foi possível copiar."));
  return (
    <>
      <div className="pc-topo"><Avatar nome={nome} email={p.email || emails[0] || nome} t={80} /><h3>{nome}</h3>{(c?.cargo || c?.empresa) && <p>{[c.cargo, c.empresa].filter(Boolean).join(", ")}</p>}</div>
      <div className="pc-acoes">
        {emails[0] && <button type="button" aria-label={tr("Enviar e-mail")} data-dica={tr("Enviar e-mail")} onClick={() => escrever(emails[0])}><Icone n="mail" /></button>}
        {emails[0] && !souEu(emails[0]) && <button type="button" aria-label={tr("Criar evento")} data-dica={tr("Criar evento")} onClick={() => setEvento((n) => n + 1)}><Icone n="calendar_add_on" /></button>}
        {c?.telefones[0] && <a href={"tel:" + c.telefones[0].replace(/[^\d+]/g, "")} aria-label={tr("Ligar")} data-dica={tr("Ligar")}><Icone n="call" /></a>}
      </div>
      <h3>{tr("Detalhes do contato")}</h3>
      <ul className="pc-dados">
        {emails.map((e) => <li key={e}><Icone n="mail" /><button type="button" onClick={() => escrever(e)}>{e}</button><Botao n="content_copy" dica={tr`Copiar ${e}`} t={18} onClick={() => copia(e)} /></li>)}
        {c?.telefones.map((t) => <li key={t}><Icone n="call" /><a href={"tel:" + t.replace(/[^\d+]/g, "")}>{t}</a><Botao n="content_copy" dica={tr`Copiar ${t}`} t={18} onClick={() => copia(t)} /></li>)}
        {c?.aniversario && <li><Icone n="cake" /><span>{dataAniversario(c.aniversario)}</span></li>}
        {c?.notas && <li><Icone n="notes" /><span className="pc-nota">{c.notas}</span></li>}
      </ul>
      {q && recentes && recentes.conversas.length > 0 && <section className="pc-recentes"><h3>{tr("Mensagens recentes")}</h3>{recentes.conversas.slice(0, 5).map((x) => <a key={x.id} href={linkRota("todos", "", 1, x.id)}><span>{x.assunto || tr("(sem assunto)")}</span><small>{dataLista(x.data)}</small><small>{x.previa}</small></a>)}
        <a className="texto" href={linkRota("todos", q)}>{tr("Ver todas")}</a></section>}
      {evento > 0 && <EventoCom key={evento} p={{ nome, email: emails[0] }} pref={pref} eu={eu} avisar={avisar} />}
    </>
  );
}

/** A janela de criar evento, já com a pessoa convidada. */
function EventoCom({ p, pref, eu, avisar }: { p: Pessoa; pref: Preferencias; eu: string; avisar: Avisar }) {
  const agendas = useAgendas(pref, eu), { novo, janelas } = useAcoesDaAgenda({ pref, eu, agendas, avisar }), foi = useRef(false);
  useEffect(() => {
    if (foi.current) return;
    const abrir = () => { foi.current = true; const i = proximaHora(); novo(i, new Date(+i + pref.agenda.duracao * 6e4), false, { convidados: [{ ...p, resposta: "", opcional: false, organizador: false }] }); };
    if (agendas) { abrir(); return; }
    const t = setTimeout(abrir, 4000); // a agenda demorou: a janela abre assim mesmo, e o erro aparece ao salvar
    return () => clearTimeout(t);
  }, [agendas]); // eslint-disable-line
  return janelas;
}
