import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { api, ler, quandoSair } from "./api";
import { Botao, Dialogo, Icone, Marca, Menu, Rodape } from "./pecas";
import { conferirNovas, Formulario, Senha } from "./Perfil";
import type { Tema } from "./tema";
import { dataCompleta } from "./util";

interface Estado { criar: boolean; usuario: string; versao: string }
interface Dominio { host: string; dominio: string; nome: string }
interface Ajustes { imap: string; smtp: string; sieve: string; inseguro: boolean; dav: string; davInseguro: boolean; mailcow: string; avisos: string; remetente: string; temaEmails: Tema | ""; noMailcow: boolean; visualHmail: boolean; dominios: Dominio[]; redes: string[]; cloudflare: boolean; semBloqueio: boolean; errosConta: number; errosIP: number }
interface Tela { ajustes: Ajustes; temChave: boolean; temSenha: boolean; alterado: string | null; por: string; temInicial: boolean; semSPF?: boolean }
type Segredos = { mailcowChave?: string };
interface Servico { que: string; ligado: boolean; ok: boolean; detalhe: string }
interface Resumo { numeros: { contas: number; hoje: number; sessoes: number; programados: number }; servicos: Servico[]; dominios: number; avisos: boolean; redeCerta: boolean }
interface Rede { proxy: boolean; redes: string[]; cloudflare: boolean; ip: string; certo: boolean; faixas: number; conferidas: string | null }
interface Conta { id: number; email: string; nome: string; desde: string; visto: string | null; sessoes: number; mensagens: number }
interface Admin { id: number; usuario: string; criado: string; visto: string | null }
interface Base { tela: Tela; salvar: (d: Partial<Ajustes> & Segredos, texto: string) => Promise<void>; avisar: (t: string) => void }

const ABAS = [["resumo", "Visão geral", "dashboard"], ["dominios", "Domínios", "language"], ["servidor", "Servidor de e-mail", "dns"], ["mailcow", "Senhas", "key"], ["seguranca", "Segurança", "shield"], ["contas", "Contas", "group"], ["admins", "Administradores", "admin_panel_settings"]] as const;
type Aba = (typeof ABAS)[number][0];
const abaAtual = (): Aba => ABAS.find(([a]) => "#" + a === location.hash)?.[0] ?? "resumo";
const SERVICOS: Record<string, [string, string]> = { imap: ["Mensagens (IMAP)", "mail"], smtp: ["Envio (SMTP)", "send"], sieve: ["Filtros (Sieve)", "filter_alt"], dav: ["Contatos (CardDAV)", "contacts"], api: ["API do mailcow", "api"] };

export function PaginaAdmin() {
  const [e, setE] = useState<Estado>(), [erro, setErro] = useState("");
  const carregar = useCallback(() => ler<Estado>("/admin/estado").then((x) => { setErro(""); setE(x); }, (x) => setErro(x.message)), []);
  useEffect(() => { document.title = "Administração - Hmail"; quandoSair(() => setE((x) => x && { ...x, usuario: "" })); carregar(); }, [carregar]);
  if (erro) return <div className="cheia"><p>{erro}</p><button className="cheio" onClick={carregar}>Tentar de novo</button></div>;
  if (!e) return <div className="cheia"><img src="/hmail.svg" alt="Abrindo o painel" width="72" className="pulsa" /></div>;
  return e.usuario ? <Painel eu={e.usuario} versao={e.versao} saiu={() => setE({ ...e, usuario: "" })} /> : <Entrada e={e} entrou={carregar} />;
}

function Entrada({ e, entrou }: { e: Estado; entrou: () => Promise<void> }) {
  const [erro, setErro] = useState(""), [indo, setIndo] = useState(false);
  const enviar = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const d = new FormData(ev.currentTarget);
    setErro(""); setIndo(true);
    try {
      if (e.criar) await api("POST", "/admin/criar", { codigo: d.get("codigo"), usuario: d.get("usuario"), senha: conferirNovas(d) });
      else await api("POST", "/admin/entrar", { usuario: d.get("usuario"), senha: d.get("senha") });
      await entrou();
    } catch (x) { setErro((x as Error).message); setIndo(false); }
  };
  return (
    <div className="login">
      <main>
        <Marca grande />
        <form onSubmit={enviar} key={String(e.criar)}>
          <h1>{e.criar ? "Criar o administrador" : "Administração"}</h1>
          <p>{e.criar ? "Este é o primeiro acesso ao painel. O código está no registro (log) do contêiner do Hmail." : "Entre com a conta do painel, que é diferente da conta de e-mail."}</p>
          {e.criar && <><label htmlFor="codigo">Código do primeiro acesso</label><div className="campo"><input id="codigo" name="codigo" required autoFocus autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX" /></div></>}
          <label htmlFor="usuario">Usuário</label><div className="campo"><input id="usuario" name="usuario" required autoFocus={!e.criar} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></div>
          {e.criar ? <><Senha nome="nova" rotulo="Senha (12 caracteres ou mais)" completar="new-password" /><Senha nome="repete" rotulo="Repita a senha" completar="new-password" /></> : <Senha nome="senha" rotulo="Senha" completar="current-password" />}
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="cheio" disabled={indo}>{indo ? "Aguarde…" : e.criar ? "Criar e entrar" : "Entrar"}</button>
        </form>
      </main>
      <Rodape versao={e.versao} />
    </div>
  );
}

function Painel({ eu, versao, saiu }: { eu: string; versao: string; saiu: () => void }) {
  const [aba, setAba] = useState(abaAtual), [tela, setTela] = useState<Tela>(), [aviso, setAviso] = useState(""), [erro, setErro] = useState(""), [senha, setSenha] = useState(false);
  useEffect(() => { const f = () => setAba(abaAtual()); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  // No celular as abas rolam de lado; a atual fica sempre à vista.
  useEffect(() => { document.querySelector(".admin nav .ativo")?.scrollIntoView({ block: "nearest", inline: "center" }); }, [aba]);
  const carregar = useCallback(() => { setErro(""); ler<Tela>("/admin/ajustes").then(setTela, (e) => setErro(e.message)); }, []);
  useEffect(carregar, [carregar]);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(""), 6000); return () => clearTimeout(t); }, [aviso]);
  const salvar: Base["salvar"] = async (d, texto) => { setTela(await api<Tela>("PUT", "/admin/ajustes", d)); setAviso(texto); };
  const base = tela && { tela, salvar, avisar: setAviso };
  return (
    <div className="admin">
      <header className="admin-topo"><a href="#resumo"><Marca /></a><span>Administração</span>
        <Menu alinhar="direita" botao={(abrir) => <button type="button" className="contorno" onClick={abrir}><Icone n="manage_accounts" />{eu}</button>}>
          {(fechar) => <><button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); setSenha(true); }}><Icone n="key" />Trocar a senha do painel</button>
            <button type="button" role="menuitem" className="menu-item" onClick={async () => { await api("POST", "/admin/sair").catch(() => {}); saiu(); }}><Icone n="logout" />Sair</button></>}
        </Menu></header>
      <nav aria-label="Seções do painel">{ABAS.map(([a, t, i]) => <a key={a} href={"#" + a} className={"item" + (a === aba ? " ativo" : "")} aria-current={a === aba ? "page" : undefined}><Icone n={i} /><span className="nome">{t}</span></a>)}</nav>
      <main className="painel">
        <div className="config">
          <h1>{ABAS.find(([a]) => a === aba)![1]}</h1>
          {erro ? <div className="vazio"><p>{erro}</p><button className="contorno" onClick={carregar}>Tentar de novo</button></div> : !base ? <p>Carregando...</p>
            : aba === "resumo" ? <VisaoGeral {...base} atualizar={setTela} /> : aba === "dominios" ? <Dominios {...base} /> : aba === "servidor" ? <Servidor key={tela.alterado} {...base} /> : aba === "mailcow" ? <Mailcow key={tela.alterado} {...base} atualizar={setTela} /> : aba === "seguranca" ? <Seguranca key={tela.alterado} {...base} /> : aba === "contas" ? <Contas avisar={setAviso} /> : <Admins eu={eu} avisar={setAviso} />}
        </div>
        <Rodape versao={versao} />
      </main>
      {aviso && <div className="aviso-pe" role="status"><span>{aviso}</span><button type="button" className="redondo" aria-label="Fechar" onClick={() => setAviso("")}><Icone n="close" t={18} /></button></div>}
      {senha && (
        <Formulario titulo="Trocar a senha do painel" botao="Trocar senha" fechar={() => setSenha(false)} enviar={async (d) => { await api("POST", "/admin/senha", { atual: d.get("atual"), nova: conferirNovas(d) }); setSenha(false); setAviso("Senha trocada. Os outros aparelhos vão precisar entrar de novo."); }}>
          <input type="text" name="u" autoComplete="username" value={eu} readOnly hidden />
          <Senha nome="atual" rotulo="Senha atual" completar="current-password" foco /><Senha nome="nova" rotulo="Senha nova (12 caracteres ou mais)" completar="new-password" /><Senha nome="repete" rotulo="Repita a senha nova" completar="new-password" />
        </Formulario>
      )}
    </div>
  );
}

function Situacao({ estado, children }: { estado: "ok" | "ruim" | "nada"; children: ReactNode }) {
  return <p className={"situacao " + estado} role="status"><Icone n={estado === "ok" ? "check_circle-fill" : estado === "ruim" ? "error-fill" : "do_not_disturb_on"} t={18} /><span>{children}</span></p>;
}

/** O que está valendo veio do docker-compose e nada foi salvo aqui. */
const porGuardar = (t: Tela) => !t.alterado && t.temInicial;

function VisaoGeral({ tela, salvar, atualizar, avisar }: Base & { atualizar: (t: Tela) => void }) {
  const [r, setR] = useState<Resumo>(), [erro, setErro] = useState(""), [volta, setVolta] = useState(false);
  const carregar = useCallback(() => { setErro(""); setR(undefined); ler<Resumo>("/admin/resumo").then(setR, (e) => setErro(e.message)); }, []);
  useEffect(carregar, [carregar, tela.alterado]);
  if (erro) return <p className="erro">{erro}</p>;
  const falta = !tela.ajustes.imap ? "servidor" : !tela.ajustes.dominios.length ? "dominios" : "", n = r?.numeros;
  return (
    <>
      {falta && <p className="programada"><Icone n="bolt" /><span>{falta === "servidor" ? "Comece informando o servidor de e-mail." : "Falta cadastrar o primeiro domínio."}</span><a className="texto" href={"#" + falta}>Configurar</a></p>}
      {r && !r.redeCerta && !falta && <p className="programada"><Icone n="shield" /><span>O Hmail não está vendo o endereço real de quem acessa. Assim, os erros de senha de uma pessoa podem bloquear as outras.</span><a className="texto" href="#seguranca">Resolver</a></p>}
      <ul className="numeros">{([["Contas", n?.contas], ["Usaram nas últimas 24 h", n?.hoje], ["Aparelhos conectados", n?.sessoes], ["Envios programados", n?.programados]] as const).map(([t, v]) => <li key={t}><strong>{v?.toLocaleString("pt-BR") ?? "–"}</strong>{t}</li>)}</ul>
      <section className="opcoes">
        <h2 className="com-botao">Serviços<Botao n="refresh" dica="Conferir de novo" onClick={carregar} /></h2>
        <ul className="itens">{Object.entries(SERVICOS).map(([q, [t, i]]) => { const s = r?.servicos.find((x) => x.que === q); return (
          <li key={q}><Icone n={i} /><div><strong>{t}</strong>{s ? <Situacao estado={!s.ligado ? "nada" : s.ok ? "ok" : "ruim"}>{s.ligado ? s.detalhe : "Não configurado"}</Situacao> : <p>Conferindo...</p>}</div>
            <a className="texto" href={q === "api" ? "#mailcow" : "#servidor"}>Ajustar</a></li>); })}</ul>
      </section>
      <p className="explica">{tela.alterado ? `Configuração salva neste painel em ${dataCompleta(tela.alterado)}, por ${tela.por}.` : tela.temInicial ? "Configuração lida do docker-compose, ainda não guardada no painel. Guarde-a para poder tirá-la de lá." : ""}
        {porGuardar(tela) && <> <button type="button" className="texto" onClick={() => salvar({}, "Configuração guardada no painel.").catch((e) => avisar(e.message))}>Guardar no painel</button></>}
        {tela.alterado && tela.temInicial && <> <button type="button" className="texto" onClick={() => setVolta(true)}>Voltar à do docker-compose</button></>}</p>
      {volta && (
        <Formulario titulo="Voltar à configuração do docker-compose?" botao="Voltar" fechar={() => setVolta(false)} enviar={async () => { atualizar(await api<Tela>("DELETE", "/admin/ajustes")); setVolta(false); avisar("Valendo a configuração do docker-compose."); }}>
          <p>O que foi salvo neste painel será apagado: servidores, domínios, chave da API e a conta que envia os e-mails. As contas e as mensagens não mudam.</p>
        </Formulario>
      )}
    </>
  );
}

function Dominios({ tela, salvar }: Base) {
  const ds = tela.ajustes.dominios, [edita, setEdita] = useState<number>(), [tira, setTira] = useState<number>(), [doMailcow, setDoMailcow] = useState<string[]>([]);
  useEffect(() => { ler<string[]>("/admin/dominios").then(setDoMailcow, () => {}); }, [tela.temChave]);
  const d = edita === undefined ? undefined : ds[edita], novos = doMailcow.filter((x) => !ds.some((y) => y.dominio === x));
  const [parte, setParte] = useState(""); // domínio sugerido, já preenchido
  const abrir = (dominio = "") => { setParte(dominio); setEdita(-1); };
  return (
    <>
      <p className="explica">Cada endereço de webmail atende um domínio de e-mail. Quem abre o endereço entra só com o nome de usuário.</p>
      {ds.length > 0 && <ul className="itens">{ds.map((x, i) => (
        <li key={x.host}><Icone n="language" /><div><strong>{x.nome}</strong><p><a href={`https://${x.host}/`} target="_blank" rel="noopener noreferrer">{x.host}</a> entra como usuario@{x.dominio}</p></div>
          <span className="botoes"><Botao n="edit" dica={`Editar ${x.host}`} t={18} onClick={() => { setParte(""); setEdita(i); }} /><Botao n="delete" dica={`Remover ${x.host}`} t={18} onClick={() => setTira(i)} /></span></li>
      ))}</ul>}
      <button type="button" className="contorno" onClick={() => abrir()}><Icone n="add" />Adicionar domínio</button>
      {novos.length > 0 && <p className="explica sugeridos">No mailcow e ainda sem webmail aqui: {novos.map((x) => <button key={x} type="button" className="atalho" onClick={() => abrir(x)}>{x}</button>)}</p>}
      <p className="explica">Antes de usar um endereço novo, aponte o DNS dele para este servidor e crie o site no proxy reverso, com HTTPS, levando ao Hmail.</p>
      {edita !== undefined && (
        <Formulario key={edita + parte} titulo={d ? "Editar domínio" : "Adicionar domínio"} botao="Salvar" fechar={() => setEdita(undefined)} enviar={async (f) => {
          const x = { host: String(f.get("host")).trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, ""), dominio: String(f.get("dominio")).trim().replace(/^@/, ""), nome: String(f.get("nome")) };
          await salvar({ dominios: d ? ds.map((y, i) => (i === edita ? x : y)) : [...ds, x] }, d ? "Domínio alterado." : `${x.host} já está valendo.`); setEdita(undefined);
        }}>
          <label htmlFor="d-dom">Domínio de e-mail</label><div className="campo"><input id="d-dom" name="dominio" required defaultValue={d?.dominio ?? parte} autoFocus={!parte} placeholder="empresa.com.br" list="d-lista" autoCapitalize="none" spellCheck={false} /></div>
          <datalist id="d-lista">{doMailcow.map((x) => <option key={x} value={x} />)}</datalist>
          <label htmlFor="d-host">Endereço do webmail</label><div className="campo"><input id="d-host" name="host" required defaultValue={d?.host ?? (parte && "webmail." + parte)} placeholder="webmail.empresa.com.br" autoCapitalize="none" spellCheck={false} /></div>
          <label htmlFor="d-nome">Nome mostrado na entrada</label><div className="campo"><input id="d-nome" name="nome" maxLength={100} defaultValue={d?.nome} autoFocus={!!parte} placeholder="Nome da empresa" /></div>
        </Formulario>
      )}
      {tira !== undefined && ds[tira] && (
        <Formulario titulo={`Remover ${ds[tira].host}?`} botao="Remover" fechar={() => setTira(undefined)} enviar={async () => { await salvar({ dominios: ds.filter((_, i) => i !== tira) }, "Domínio removido."); setTira(undefined); }}>
          <p>Ninguém mais entra no Hmail por este endereço, e quem está dentro sai. As caixas e as mensagens continuam no mailcow.</p>
        </Formulario>
      )}
    </>
  );
}

/** Um campo com o botão que testa o que está digitado, antes de salvar. */
function Campo({ que, rotulo, exemplo, valor, mudar, dados, explica }: { que: string; rotulo: string; exemplo: string; valor: string; mudar: (v: string) => void; dados: () => object; explica?: string }) {
  const [r, setR] = useState<{ ok: boolean; t: string }>(), [indo, setIndo] = useState(false);
  const testar = async () => { setIndo(true); setR(undefined); try { setR({ ok: true, t: (await api<{ detalhe: string }>("POST", "/admin/testar", { que, ...dados() })).detalhe }); } catch (e) { setR({ ok: false, t: (e as Error).message }); } setIndo(false); };
  return (
    <div className="campo-teste"><label htmlFor={"a-" + que}>{rotulo}</label>
      <div className="linha-teste"><div className="campo"><input id={"a-" + que} value={valor} onChange={(e) => { mudar(e.target.value); setR(undefined); }} placeholder={exemplo} autoCapitalize="none" autoCorrect="off" spellCheck={false} /></div>
        <button type="button" className="contorno" disabled={indo || !valor.trim()} aria-label={`Testar ${rotulo}`} onClick={testar}>{indo ? "Testando..." : "Testar"}</button></div>
      {r ? <Situacao estado={r.ok ? "ok" : "ruim"}>{r.t}</Situacao> : explica && <p className="explica">{explica}</p>}</div>
  );
}

function PeSalvar({ mudou, guardar, erro, desfazer, indo }: { mudou: boolean; guardar: boolean; erro: string; desfazer: () => void; indo: boolean }) {
  return <>{erro && <p className="erro" role="alert">{erro}</p>}{guardar && <p className="explica">Estes valores vêm do docker-compose. Salve para guardá-los no painel e poder tirá-los de lá.</p>}<div className="pe-salvar"><button className="cheio" disabled={!(mudou || guardar) || indo}>{indo ? "Salvando..." : "Salvar"}</button>{mudou && <button type="button" className="texto" onClick={desfazer}>Descartar mudanças</button>}</div></>;
}

function Servidor({ tela, salvar }: Base) {
  const { imap, smtp, sieve, dav, inseguro, davInseguro } = tela.ajustes, inicial = { imap, smtp, sieve, dav, inseguro, davInseguro };
  const [v, setV] = useState(inicial), [erro, setErro] = useState(""), [indo, setIndo] = useState(false), [host, setHost] = useState("");
  const m = (x: Partial<typeof v>) => setV({ ...v, ...x }), mudou = JSON.stringify(v) !== JSON.stringify(inicial);
  const preencher = () => { const h = host.trim().replace(/^https?:\/\//i, "").replace(/[/:].*$/, ""); if (h) m({ imap: h + ":993", smtp: h + ":465", sieve: h + ":4190", dav: `https://${h}/SOGo/dav` }); };
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setErro(""); setIndo(true); try { await salvar(v, "Servidor salvo. Já está valendo."); } catch (x) { setErro((x as Error).message); } setIndo(false); }}>
      <div className="preencher"><label htmlFor="a-host">Endereço do mailcow</label>
        <div className="linha-teste"><div className="campo"><input id="a-host" value={host} onChange={(e) => setHost(e.target.value)} placeholder="mail.empresa.com.br" autoCapitalize="none" spellCheck={false} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); preencher(); } }} /></div>
          <button type="button" className="contorno" disabled={!host.trim()} onClick={preencher}>Preencher tudo</button></div>
        <p className="explica">Completa os quatro campos abaixo com as portas padrão do mailcow. Use o nome que está no certificado dele.</p></div>
      <Campo que="imap" rotulo="Mensagens (IMAP)" exemplo="mail.empresa.com.br:993" valor={v.imap} mudar={(x) => m({ imap: x })} dados={() => v} />
      <Campo que="smtp" rotulo="Envio (SMTP)" exemplo="mail.empresa.com.br:465" valor={v.smtp} mudar={(x) => m({ smtp: x })} dados={() => v} explica="Porta 465 ou 587. Vazio: o mesmo servidor do IMAP, na 465." />
      <Campo que="sieve" rotulo="Filtros (Sieve)" exemplo="mail.empresa.com.br:4190" valor={v.sieve} mudar={(x) => m({ sieve: x })} dados={() => v} explica="Vazio: o mesmo servidor do IMAP, na 4190." />
      <Campo que="dav" rotulo="Contatos (CardDAV)" exemplo="https://mail.empresa.com.br/SOGo/dav" valor={v.dav} mudar={(x) => m({ dav: x })} dados={() => v} />
      <label className="opcao"><input type="checkbox" checked={v.inseguro && v.davInseguro} ref={(x) => { if (x) x.indeterminate = v.inseguro !== v.davInseguro; }} onChange={(e) => m({ inseguro: e.target.checked, davInseguro: e.target.checked })} />
        <span><strong>Aceitar certificado inválido</strong><small>Só para testes. Com isto ligado, alguém no caminho da rede pode se passar pelo servidor e ler as senhas.</small></span></label>
      <PeSalvar {...{ mudou, erro, indo }} guardar={porGuardar(tela)} desfazer={() => { setV(inicial); setErro(""); }} />
    </form>
  );
}

const TEMAS: [Tema, string][] = [["claro", "Claro"], ["escuro", "Escuro"], ["auto", "Automático"]];

/** O tema da carta que o mailcow manda e como ela fica. */
function Carta({ tema, mudar }: { tema: Tema; mudar: (t: Tema) => void }) {
  const [html, setHtml] = useState("");
  useEffect(() => { let vale = true; ler<{ html: string }>("/admin/carta?tema=" + tema).then((x) => { if (vale) setHtml(x.html); }, () => {}); return () => { vale = false; }; }, [tema]);
  return (
    <>
      <fieldset className="opcoes temas"><legend>Tema do e-mail</legend>{TEMAS.map(([v, t]) => <label key={v} className="opcao"><input type="radio" name="tema-carta" checked={tema === v} onChange={() => mudar(v)} /><span>{t}</span></label>)}</fieldset>
      {tema === "auto" && <p className="explica">Segue o aparelho de quem recebe. Alguns programas de e-mail, como o Gmail, mostram sempre o claro.</p>}
      <iframe className="previa-carta" title="Como fica o e-mail" sandbox="" srcDoc={html} />
    </>
  );
}

const aVista = (x: HTMLElement | null) => x?.scrollIntoView({ block: "nearest" });

/** O remetente dos e-mails de recuperação. A caixa que envia, com a permissão dela, é por conta do Hmail. */
function Remetente({ tela, atualizar, avisar }: { tela: Tela; atualizar: (t: Tela) => void; avisar: (t: string) => void }) {
  const a = tela.ajustes, ligado = tela.temSenha && !!a.mailcow, [email, setEmail] = useState(a.remetente || "noreply@" + new URL(a.mailcow).hostname);
  const [junto, setJunto] = useState(a.noMailcow), [visual, setVisual] = useState(a.visualHmail || !a.noMailcow), [tema, setTema] = useState<Tema>(a.temaEmails || (localStorage.getItem("hmail.tema") as Tema | null) || "claro");
  const [erro, setErro] = useState(""), [indo, setIndo] = useState(false), [certeza, setCerteza] = useState(false), [para, setPara] = useState(""), [r, setR] = useState<{ ok: boolean; t: string }>(), [enviando, setEnviando] = useState("");
  const salvar = async () => {
    setErro(""); setR(undefined); setIndo(true); setCerteza(false);
    try { atualizar(await api<Tela>("POST", "/admin/remetente", { email, mailcow: junto, visual, tema })); avisar(junto ? "Salvo no Hmail e no mailcow." : "Remetente salvo."); } catch (e) { setErro((e as Error).message); }
    setIndo(false);
  };
  const testar = async () => { if (enviando) return; setR(undefined); setEnviando(para); try { setR({ ok: true, t: (await api<{ detalhe: string }>("POST", "/admin/testar", { que: "avisos", para, temaEmails: tema })).detalhe }); } catch (e) { setR({ ok: false, t: (e as Error).message }); } setEnviando(""); };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (junto && !a.noMailcow) setCerteza(true); else salvar(); }}>
      <p className="explica">{ligado ? <>Ligado: os e-mails saem de <b>{a.remetente}</b>.</> : "Desligado: escolha o remetente e salve."}</p>
      <label htmlFor="a-remetente">Remetente</label><div className="campo"><input id="a-remetente" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} /></div>
      <p className="explica">Pode ser qualquer endereço, mesmo que ele não exista como caixa. O Hmail cria e libera no mailcow o que precisar para enviar por ele.</p>
      <label className="opcao"><input type="checkbox" checked={junto} onChange={(e) => setJunto(e.target.checked)} />
        <span><strong>Usar também na recuperação de senha do mailcow</strong><small>Vale para quem clica em “Esqueceu a senha?” na página do próprio mailcow. Substitui o remetente, o assunto e os textos que estiverem lá.</small></span></label>
      {junto && <div className="dentro">
        <label className="opcao"><input type="checkbox" checked={visual} onChange={(e) => setVisual(e.target.checked)} />
          <span><strong>Com a identidade visual do Hmail</strong><small>Em português, com o logotipo e as cores daqui. Desmarcado: o texto padrão do mailcow, em inglês.</small></span></label>
        {visual && <Carta tema={tema} mudar={setTema} />}
      </div>}
      {tela.semSPF && <Situacao estado="ruim">O domínio {a.remetente.split("@")[1]} não tem SPF no DNS: os e-mails podem ir para o spam.</Situacao>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="pe-salvar"><button className="cheio" disabled={indo}>{indo ? "Salvando..." : "Salvar remetente"}</button></div>
      {certeza && <Dialogo titulo="Substituir os textos do mailcow?" fechar={() => setCerteza(false)}><p>O remetente, o assunto e os textos que estão hoje na recuperação de senha do mailcow serão trocados, e o Hmail não tem como trazê-los de volta. Se você personalizou algo lá, copie antes em <b>Sistema &gt; Configuração &gt; Opções &gt; Configurações de senha</b>.</p>
        <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setCerteza(false)}>Cancelar</button><button type="button" className="cheio" onClick={salvar}>Substituir</button></div></Dialogo>}
      {ligado && <><label htmlFor="a-para">Mandar uma mensagem de teste para</label>
        <div className="linha-teste"><div className="campo"><input id="a-para" type="email" value={para} onChange={(e) => { setPara(e.target.value); setR(undefined); }} placeholder="voce@gmail.com" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (para) testar(); } }} /></div>
          <button type="button" className="contorno" disabled={!para || !!enviando} onClick={testar}>{enviando ? "Enviando..." : "Enviar teste"}</button></div>
        {(enviando || r) && <div ref={aVista}>{enviando ? <p className="situacao gira" role="status"><Icone n="refresh" t={18} /><span>Enviando para {enviando}...</span></p>
          : r && <Situacao estado={r.ok ? "ok" : "ruim"}>{r.t}</Situacao>}</div>}</>}
    </form>
  );
}

function Mailcow({ tela, salvar, avisar, atualizar }: Base & { atualizar: (t: Tela) => void }) {
  const a = tela.ajustes, [url, setUrl] = useState(a.mailcow), [chave, setChave] = useState(""), [erro, setErro] = useState(""), [indo, setIndo] = useState(false);
  const mudou = url !== a.mailcow || !!chave, dados = () => ({ mailcow: url, mailcowChave: chave }), desfazer = () => { setUrl(a.mailcow); setChave(""); setErro(""); };
  return (
    <>
      <form autoComplete="off" onSubmit={async (e) => { e.preventDefault(); setErro(""); setIndo(true); try { await salvar(dados(), "Salvo. Já está valendo."); } catch (x) { setErro((x as Error).message); } setIndo(false); }}>
        <section className="opcoes"><h2>1. Ligação com o mailcow (API)</h2>
          <p className="explica">Permite que cada pessoa troque e recupere a própria senha no Hmail e sugere os apelidos dela. No mailcow, abra <b>Sistema &gt; Configuração &gt; Acesso à API</b>, crie uma chave de <b>leitura e escrita</b> e libere o IP do Hmail. Se não souber qual é, clique em Testar: o mailcow responde com o IP que ele viu.</p>
          <label htmlFor="a-chave">Chave da API</label><div className="campo"><input id="a-chave" type="password" value={chave} onChange={(e) => setChave(e.target.value)} autoComplete="new-password" placeholder={tela.temChave ? "Guardada. Deixe vazio para manter" : "XXXXXX-XXXXXX-XXXXXX-XXXXXX-XXXXXX"} /></div>
          <Campo que="api" rotulo="Endereço do mailcow" exemplo="https://mail.empresa.com.br" valor={url} mudar={setUrl} dados={dados} explica="Vazio: ninguém troca a senha pelo Hmail." />
          <PeSalvar {...{ mudou, erro, indo, desfazer }} guardar={porGuardar(tela)} /></section>
      </form>
      <section className="opcoes"><h2>2. Remetente dos e-mails de recuperação</h2>
        <p className="explica">Quando alguém clica em “Esqueceu a senha?”, o Hmail manda um link para o e-mail de segurança que a pessoa cadastrou. É um remetente só para todos os domínios.</p>
        {tela.temChave ? <Remetente key={tela.alterado} {...{ tela, atualizar, avisar }} /> : <p className="explica">Salve antes a ligação com o mailcow, acima.</p>}</section>
    </>
  );
}

/** Um número com o que ele quer dizer ao lado. */
function Quantos({ rotulo, explica, valor, mudar }: { rotulo: string; explica: string; valor: string; mudar: (v: string) => void }) {
  const id = useId();
  return <div className="quantos"><div className="campo"><input id={id} type="number" min={1} max={1000} required value={valor} onChange={(e) => mudar(e.target.value)} aria-describedby={id + "x"} /></div><div><label htmlFor={id}>{rotulo}</label><p className="explica" id={id + "x"}>{explica}</p></div></div>;
}

function Seguranca({ tela, salvar }: Base) {
  const a = tela.ajustes, inicial = { bloqueio: !a.semBloqueio, conta: String(a.errosConta), ip: String(a.errosIP), cloudflare: a.cloudflare, redes: a.redes.join("\n") };
  const [v, setV] = useState(inicial), [erro, setErro] = useState(""), [indo, setIndo] = useState(false), [rede, setRede] = useState<Rede>(), [r, setR] = useState<{ ok: boolean; t: string }>(), [procura, setProcura] = useState(false);
  const m = (x: Partial<typeof v>) => setV((v) => ({ ...v, ...x })), mudou = JSON.stringify(v) !== JSON.stringify(inicial), linhas = (t: string) => t.split(/[\s,;]+/).filter(Boolean);
  useEffect(() => { ler<Rede>("/admin/rede").then(setRede, () => {}); }, []);
  const detectar = async () => {
    setProcura(true); setR(undefined);
    try {
      const x = await ler<Rede>("/admin/rede"), tem = linhas(v.redes), novas = x.redes.filter((n) => !tem.includes(n)), nuvem = x.cloudflare && !v.cloudflare; setRede(x);
      if (novas.length || nuvem) m({ redes: [...tem, ...novas].join("\n"), cloudflare: v.cloudflare || nuvem });
      const achou = [novas.length && (novas.length === 1 ? "a rede " : "as redes ") + novas.join(" e "), nuvem && "a Cloudflare"].filter(Boolean).join(", e também ");
      setR(!x.proxy ? { ok: false, t: "Este acesso veio direto, sem proxy na frente. Se o Hmail tem um endereço público, abra o painel por ele e tente de novo." } : achou ? { ok: true, t: `Encontrei ${achou}. Confira e salve.` } : { ok: true, t: "Está tudo aqui: não falta nada." });
    } catch (e) { setR({ ok: false, t: (e as Error).message }); }
    setProcura(false);
  };
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setErro(""); setIndo(true); try { await salvar({ semBloqueio: !v.bloqueio, errosConta: +v.conta, errosIP: +v.ip, cloudflare: v.cloudflare, redes: linhas(v.redes) }, "Segurança salva. Já está valendo."); } catch (x) { setErro((x as Error).message); } setIndo(false); }}>
      <section className="opcoes"><h2>Bloqueio por erros de senha</h2>
        <label className="opcao"><input type="checkbox" checked={v.bloqueio} onChange={(e) => m({ bloqueio: e.target.checked, conta: v.conta || inicial.conta, ip: v.ip || inicial.ip })} />
          <span><strong>Bloquear quem erra a senha várias vezes</strong><small>Contam os erros dos últimos 15 minutos. Quem chega ao limite espera esse tempo para tentar de novo.</small></span></label>
        {v.bloqueio ? <div className="dentro">
          <Quantos rotulo="Erros para bloquear a conta" explica="Na mesma caixa de e-mail, venham de onde vierem." valor={v.conta} mudar={(x) => m({ conta: x })} />
          <Quantos rotulo="Erros para bloquear o endereço" explica="Do mesmo endereço de internet, em qualquer caixa. Um escritório inteiro costuma sair por um só, por isso deixe este maior." valor={v.ip} mudar={(x) => m({ ip: x })} />
        </div> : <Situacao estado="ruim">Desligado, qualquer um pode tentar senhas sem parar até acertar. Muitos erros também deixam a entrada das outras pessoas lenta, porque o mailcow passa a segurar as respostas.</Situacao>}
        <p className="explica">A entrada deste painel e os códigos de recuperação de senha têm um limite próprio, sempre ligado.</p>
      </section>
      <section className="opcoes"><h2>Proxy e Cloudflare</h2>
        <p className="explica">O Hmail só acredita no endereço de quem acessa quando ele é informado por um proxy de confiança. É assim que o bloqueio atinge só quem errou.</p>
        {rede && <Situacao estado={rede.certo ? "ok" : "ruim"}>{rede.certo ? <>O Hmail vê você como <b>{rede.ip}</b>. Se este não é o endereço da sua internet, falta algum proxy na lista.</> : <>O Hmail vê você como <b>{rede.ip}</b>, que é o endereço de um proxy. Clique em Detectar e salve.</>}</Situacao>}
        <div className="detectar"><button type="button" className="contorno" disabled={procura} onClick={detectar}><Icone n="radar" />{procura ? "Procurando..." : "Detectar"}</button></div>
        {r && <Situacao estado={r.ok ? "ok" : "ruim"}>{r.t}</Situacao>}
        <label className="opcao"><input type="checkbox" checked={v.cloudflare} onChange={(e) => m({ cloudflare: e.target.checked })} />
          <span><strong>O site passa pela Cloudflare</strong><small>O Hmail usa a lista oficial de endereços dela e a confere todo dia. Não precisa de chave de API.{a.cloudflare && rede && ` ${rede.faixas} faixas em uso, ${rede.conferidas ? "conferidas em " + dataCompleta(rede.conferidas) : "as que vieram com esta versão"}.`}</small></span></label>
        <label htmlFor="s-redes">Redes confiáveis do servidor</label><div className="campo"><textarea id="s-redes" rows={Math.min(8, Math.max(3, v.redes.split("\n").length))} value={v.redes} onChange={(e) => m({ redes: e.target.value })} placeholder="172.18.0.0/16" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></div>
        <p className="explica">Uma por linha: a rede de onde o seu proxy chega ao Hmail. Não coloque aqui a rede das pessoas, porque quem está em uma rede confiável pode fingir outro endereço.</p>
      </section>
      <PeSalvar {...{ mudou, erro, indo }} guardar={porGuardar(tela)} desfazer={() => { setV(inicial); setErro(""); setR(undefined); }} />
    </form>
  );
}

function Contas({ avisar }: { avisar: (t: string) => void }) {
  const [cs, setCs] = useState<Conta[]>(), [q, setQ] = useState(""), [sai, setSai] = useState<Conta>(), [erro, setErro] = useState("");
  const carregar = useCallback(() => { ler<Conta[]>("/admin/contas").then(setCs, (e) => setErro(e.message)); }, []);
  useEffect(carregar, [carregar]);
  const vis = cs?.filter((c) => (c.email + " " + c.nome).toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <p className="explica">Quem já entrou no Hmail. Criar caixas, mudar a cota ou excluir continua no mailcow.</p>
      {erro && <p className="erro">{erro}</p>}
      {cs && cs.length > 8 && <div className="campo"><input type="search" aria-label="Procurar conta" placeholder="Procurar conta" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
      {vis && <ul className="itens">{vis.map((c) => (
        <li key={c.id}><Icone n="alternate_email" /><div><strong>{c.email}</strong><p>{[c.nome, `${c.mensagens.toLocaleString("pt-BR")} ${c.mensagens === 1 ? "mensagem" : "mensagens"}`, c.sessoes ? `${c.sessoes} ${c.sessoes === 1 ? "aparelho" : "aparelhos"}, visto em ${dataCompleta(c.visto!)}` : "desconectada"].filter(Boolean).join(" · ")}</p></div>
          {c.sessoes > 0 && <button type="button" className="texto" aria-label={`Desconectar ${c.email}`} onClick={() => setSai(c)}>Desconectar</button>}</li>
      ))}</ul>}
      {vis?.length === 0 && <p>{q ? "Nenhuma conta encontrada." : "Ninguém entrou ainda."}</p>}
      {sai && <Formulario titulo={`Desconectar ${sai.email}?`} botao="Desconectar" fechar={() => setSai(undefined)} enviar={async () => { await api("DELETE", `/admin/contas/${sai.id}/sessoes`); setSai(undefined); avisar("Conta desconectada de todos os aparelhos."); carregar(); }}>
        <p>Ela sai do Hmail em todos os aparelhos e pode entrar de novo com a senha. O Outlook e o celular não mudam.</p></Formulario>}
    </>
  );
}

function Admins({ eu, avisar }: { eu: string; avisar: (t: string) => void }) {
  const [l, setL] = useState<Admin[]>([]), [novo, setNovo] = useState(false), [tira, setTira] = useState<Admin>();
  const carregar = useCallback(() => { ler<Admin[]>("/admin/admins").then(setL, (e) => avisar(e.message)); }, [avisar]);
  useEffect(carregar, [carregar]);
  return (
    <>
      <p className="explica">Quem entra neste painel. Estas contas não têm relação com as caixas de e-mail.</p>
      <ul className="itens">{l.map((a) => <li key={a.id}><Icone n="admin_panel_settings" /><div><strong>{a.usuario}</strong><p>{a.usuario === eu ? "Você" : a.visto ? "Visto em " + dataCompleta(a.visto) : "Sem acesso recente"}</p></div>{a.usuario !== eu && <Botao n="delete" dica={`Remover ${a.usuario}`} t={18} onClick={() => setTira(a)} />}</li>)}</ul>
      <button type="button" className="contorno" onClick={() => setNovo(true)}><Icone n="person_add" />Adicionar administrador</button>
      {novo && <Formulario titulo="Adicionar administrador" botao="Adicionar" fechar={() => setNovo(false)} enviar={async (d) => { await api("POST", "/admin/admins", { usuario: d.get("usuario"), senha: conferirNovas(d) }); setNovo(false); avisar("Administrador adicionado."); carregar(); }}>
        <label htmlFor="n-u">Usuário</label><div className="campo"><input id="n-u" name="usuario" required autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} /></div>
        <Senha nome="nova" rotulo="Senha (12 caracteres ou mais)" completar="new-password" /><Senha nome="repete" rotulo="Repita a senha" completar="new-password" /></Formulario>}
      {tira && <Dialogo titulo={`Remover ${tira.usuario}?`} fechar={() => setTira(undefined)}><p>Essa pessoa sai do painel na hora.</p><div className="dialogo-pe"><button type="button" className="texto" onClick={() => setTira(undefined)}>Cancelar</button>
        <button type="button" className="cheio" onClick={async () => { try { await api("DELETE", `/admin/admins/${tira.id}`); avisar("Administrador removido."); } catch (e) { avisar((e as Error).message); } setTira(undefined); carregar(); }}>Remover</button></div></Dialogo>}
    </>
  );
}
