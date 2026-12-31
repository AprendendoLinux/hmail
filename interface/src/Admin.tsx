import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { api, ler, quandoSair } from "./api";
import { Botao, Dialogo, Icone, Marca, Menu, Rodape } from "./pecas";
import { conferirNovas, Formulario, Senha } from "./Perfil";
import type { Tema } from "./tema";
import { dataCompleta } from "./util";
import { tr, local, trServidor, ingles } from "./idioma";

const EXEMPLO = ingles ? "example.com" : "empresa.com.br";

interface Estado { criar: boolean; usuario: string; versao: string }
interface Dominio { host: string; dominio: string; nome: string }
interface Ajustes { imap: string; smtp: string; sieve: string; inseguro: boolean; dav: string; davInseguro: boolean; mailcow: string; avisos: string; remetente: string; temaEmails: Tema | ""; noMailcow: boolean; visualHmail: boolean; dominios: Dominio[]; redes: string[]; cloudflare: boolean; semBloqueio: boolean; errosConta: number; errosIP: number }
interface Tela { ajustes: Ajustes; temChave: boolean; temSenha: boolean; alterado: string | null; por: string; temInicial: boolean; semSPF?: boolean }
type Segredos = { mailcowChave?: string };
interface Servico { que: string; ligado: boolean; ok: boolean; detalhe: string }
interface Resumo { numeros: { contas: number; hoje: number; sessoes: number; programados: number }; servicos: Servico[]; dominios: number; avisos: boolean; redeCerta: boolean }
interface Rede { proxy: boolean; redes: string[]; cloudflare: boolean; ip: string; certo: boolean; faixas: number; conferidas: string | null }
interface Conta { id: number; email: string; nome: string; desde: string; visto: string | null; sessoes: number; mensagens: number; duasEtapas: boolean; chaves: number }
interface Admin { id: number; usuario: string; criado: string; visto: string | null }
interface Base { tela: Tela; salvar: (d: Partial<Ajustes> & Segredos, texto: string) => Promise<void>; avisar: (t: string) => void }

const ABAS = [["resumo", tr("Visão geral"), "dashboard"], ["dominios", tr("Domínios"), "language"], ["servidor", tr("Servidor de e-mail"), "dns"], ["mailcow", tr("Senhas"), "key"], ["seguranca", tr("Segurança"), "shield"], ["contas", tr("Contas"), "group"], ["admins", tr("Administradores"), "admin_panel_settings"]] as const;
type Aba = (typeof ABAS)[number][0];
const abaAtual = (): Aba => ABAS.find(([a]) => "#" + a === location.hash)?.[0] ?? "resumo";
const SERVICOS: Record<string, [string, string]> = { imap: [tr("Mensagens (IMAP)"), "mail"], smtp: [tr("Envio (SMTP)"), "send"], sieve: [tr("Filtros (Sieve)"), "filter_alt"], dav: [tr("Contatos (CardDAV)"), "contacts"], api: [tr("API do mailcow"), "api"] };

export function PaginaAdmin() {
  const [e, setE] = useState<Estado>(), [erro, setErro] = useState("");
  const carregar = useCallback(() => ler<Estado>("/admin/estado").then((x) => { setErro(""); setE(x); }, (x) => setErro(x.message)), []);
  useEffect(() => { document.title = tr("Administração - Hmail"); quandoSair(() => setE((x) => x && { ...x, usuario: "" })); carregar(); }, [carregar]);
  if (erro) return <div className="cheia"><p>{erro}</p><button className="cheio" onClick={carregar}>{tr("Tentar de novo")}</button></div>;
  if (!e) return <div className="cheia"><img src="/hmail.svg" alt={tr("Abrindo o painel")} width="72" className="pulsa" /></div>;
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
          <h1>{e.criar ? tr("Criar o administrador") : tr("Administração")}</h1>
          <p>{e.criar ? tr("Este é o primeiro acesso ao painel. O código está no registro (log) do contêiner do Hmail.") : tr("Entre com a conta do painel, que é diferente da conta de e-mail.")}</p>
          {e.criar && <><label htmlFor="codigo">{tr("Código do primeiro acesso")}</label><div className="campo"><input id="codigo" name="codigo" required autoFocus autoComplete="off" spellCheck={false} placeholder={"XXXX-XXXX-XXXX-XXXX"} /></div></>}
          <label htmlFor="usuario">{tr("Usuário")}</label><div className="campo"><input id="usuario" name="usuario" required autoFocus={!e.criar} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></div>
          {e.criar ? <><Senha nome="nova" rotulo={tr("Senha (12 caracteres ou mais)")} completar="new-password" /><Senha nome="repete" rotulo={tr("Repita a senha")} completar="new-password" /></> : <Senha nome="senha" rotulo={tr("Senha")} completar="current-password" />}
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="cheio" disabled={indo}>{indo ? tr("Aguarde…") : e.criar ? tr("Criar e entrar") : tr("Entrar")}</button>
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
      <header className="admin-topo"><a href="#resumo"><Marca /></a><span>{tr("Administração")}</span>
        <Menu alinhar="direita" botao={(abrir) => <button type="button" className="contorno" onClick={abrir}><Icone n="manage_accounts" />{eu}</button>}>
          {(fechar) => <><button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); setSenha(true); }}><Icone n="key" />{tr("Trocar a senha do painel")}</button>
            <button type="button" role="menuitem" className="menu-item" onClick={async () => { await api("POST", "/admin/sair").catch(() => {}); saiu(); }}><Icone n="logout" />{tr("Sair")}</button></>}
        </Menu></header>
      <nav aria-label={tr("Seções do painel")}>{ABAS.map(([a, t, i]) => <a key={a} href={"#" + a} className={"item" + (a === aba ? " ativo" : "")} aria-current={a === aba ? "page" : undefined}><Icone n={i} /><span className="nome">{t}</span></a>)}</nav>
      <main className="painel">
        <div className="config">
          <h1>{ABAS.find(([a]) => a === aba)![1]}</h1>
          {erro ? <div className="vazio"><p>{erro}</p><button className="contorno" onClick={carregar}>{tr("Tentar de novo")}</button></div> : !base ? <p>{tr("Carregando...")}</p>
            : aba === "resumo" ? <VisaoGeral {...base} atualizar={setTela} /> : aba === "dominios" ? <Dominios {...base} /> : aba === "servidor" ? <Servidor key={tela.alterado} {...base} /> : aba === "mailcow" ? <Mailcow key={tela.alterado} {...base} atualizar={setTela} /> : aba === "seguranca" ? <Seguranca key={tela.alterado} {...base} /> : aba === "contas" ? <Contas avisar={setAviso} /> : <Admins eu={eu} avisar={setAviso} />}
        </div>
        <Rodape versao={versao} />
      </main>
      {aviso && <div className="aviso-pe" role="status"><span>{aviso}</span><button type="button" className="redondo" aria-label={tr("Fechar")} onClick={() => setAviso("")}><Icone n="close" t={18} /></button></div>}
      {senha && (
        <Formulario titulo={tr("Trocar a senha do painel")} botao={tr("Trocar senha")} fechar={() => setSenha(false)} enviar={async (d) => { await api("POST", "/admin/senha", { atual: d.get("atual"), nova: conferirNovas(d) }); setSenha(false); setAviso(tr("Senha trocada. Os outros aparelhos vão precisar entrar de novo.")); }}>
          <input type="text" name="u" autoComplete="username" value={eu} readOnly hidden />
          <Senha nome="atual" rotulo={tr("Senha atual")} completar="current-password" foco /><Senha nome="nova" rotulo={tr("Senha nova (12 caracteres ou mais)")} completar="new-password" /><Senha nome="repete" rotulo={tr("Repita a senha nova")} completar="new-password" />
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
      {falta && <p className="programada"><Icone n="bolt" /><span>{falta === "servidor" ? tr("Comece informando o servidor de e-mail.") : tr("Falta cadastrar o primeiro domínio.")}</span><a className="texto" href={"#" + falta}>{tr("Configurar")}</a></p>}
      {r && !r.redeCerta && !falta && <p className="programada"><Icone n="shield" /><span>{tr("O Hmail não está vendo o endereço real de quem acessa. Assim, os erros de senha de uma pessoa podem bloquear as outras.")}</span><a className="texto" href="#seguranca">{tr("Resolver")}</a></p>}
      <ul className="numeros">{([[tr("Contas"), n?.contas], [tr("Usaram nas últimas 24 h"), n?.hoje], [tr("Aparelhos conectados"), n?.sessoes], [tr("Envios programados"), n?.programados]] as const).map(([t, v]) => <li key={t}><strong>{v?.toLocaleString(local) ?? "–"}</strong>{t}</li>)}</ul>
      <section className="opcoes">
        <h2 className="com-botao">{tr("Serviços")}<Botao n="refresh" dica={tr("Conferir de novo")} onClick={carregar} /></h2>
        <ul className="itens">{Object.entries(SERVICOS).map(([q, [t, i]]) => { const s = r?.servicos.find((x) => x.que === q); return (
          <li key={q}><Icone n={i} /><div><strong>{t}</strong>{s ? <Situacao estado={!s.ligado ? "nada" : s.ok ? "ok" : "ruim"}>{s.ligado ? trServidor(s.detalhe) : tr("Não configurado")}</Situacao> : <p>{tr("Conferindo...")}</p>}</div>
            <a className="texto" href={q === "api" ? "#mailcow" : "#servidor"}>{tr("Ajustar")}</a></li>); })}</ul>
      </section>
      <p className="explica">{tela.alterado ? tr`Configuração salva neste painel em ${dataCompleta(tela.alterado)}, por ${tela.por}.` : tela.temInicial ? tr("Configuração lida do docker-compose, ainda não guardada no painel. Guarde-a para poder tirá-la de lá.") : ""}
        {porGuardar(tela) && <> <button type="button" className="texto" onClick={() => salvar({}, tr("Configuração guardada no painel.")).catch((e) => avisar(e.message))}>{tr("Guardar no painel")}</button></>}
        {tela.alterado && tela.temInicial && <> <button type="button" className="texto" onClick={() => setVolta(true)}>{tr("Voltar à do docker-compose")}</button></>}</p>
      {volta && (
        <Formulario titulo={tr("Voltar à configuração do docker-compose?")} botao={tr("Voltar")} fechar={() => setVolta(false)} enviar={async () => { atualizar(await api<Tela>("DELETE", "/admin/ajustes")); setVolta(false); avisar(tr("Valendo a configuração do docker-compose.")); }}>
          <p>{tr("O que foi salvo neste painel será apagado: servidores, domínios, chave da API e a conta que envia os e-mails. As contas e as mensagens não mudam.")}</p>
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
      <p className="explica">{tr("Cada endereço de webmail atende um domínio de e-mail. Quem abre o endereço entra só com o nome de usuário.")}</p>
      {ds.length > 0 && <ul className="itens">{ds.map((x, i) => (
        <li key={x.host}><Icone n="language" /><div><strong>{x.nome}</strong><p><a href={`https://${x.host}/`} target="_blank" rel="noopener noreferrer">{x.host}</a> {tr("entra como usuario@")}{x.dominio}</p></div>
          <span className="botoes"><Botao n="edit" dica={tr`Editar ${x.host}`} t={18} onClick={() => { setParte(""); setEdita(i); }} /><Botao n="delete" dica={tr`Remover ${x.host}`} t={18} onClick={() => setTira(i)} /></span></li>
      ))}</ul>}
      <button type="button" className="contorno" onClick={() => abrir()}><Icone n="add" />{tr("Adicionar domínio")}</button>
      {novos.length > 0 && <p className="explica sugeridos">{tr("No mailcow e ainda sem webmail aqui:")} {novos.map((x) => <button key={x} type="button" className="atalho" onClick={() => abrir(x)}>{x}</button>)}</p>}
      <p className="explica">{tr("Antes de usar um endereço novo, aponte o DNS dele para este servidor e crie o site no proxy reverso, com HTTPS, levando ao Hmail.")}</p>
      {edita !== undefined && (
        <Formulario key={edita + parte} titulo={d ? tr("Editar domínio") : tr("Adicionar domínio")} botao={tr("Salvar")} fechar={() => setEdita(undefined)} enviar={async (f) => {
          const x = { host: String(f.get("host")).trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, ""), dominio: String(f.get("dominio")).trim().replace(/^@/, ""), nome: String(f.get("nome")) };
          await salvar({ dominios: d ? ds.map((y, i) => (i === edita ? x : y)) : [...ds, x] }, d ? tr("Domínio alterado.") : tr`${x.host} já está valendo.`); setEdita(undefined);
        }}>
          <label htmlFor="d-dom">{tr("Domínio de e-mail")}</label><div className="campo"><input id="d-dom" name="dominio" required defaultValue={d?.dominio ?? parte} autoFocus={!parte} placeholder={EXEMPLO} list="d-lista" autoCapitalize="none" spellCheck={false} /></div>
          <datalist id="d-lista">{doMailcow.map((x) => <option key={x} value={x} />)}</datalist>
          <label htmlFor="d-host">{tr("Endereço do webmail")}</label><div className="campo"><input id="d-host" name="host" required defaultValue={d?.host ?? (parte && "webmail." + parte)} placeholder={`webmail.${EXEMPLO}`} autoCapitalize="none" spellCheck={false} /></div>
          <label htmlFor="d-nome">{tr("Nome mostrado na entrada")}</label><div className="campo"><input id="d-nome" name="nome" maxLength={100} defaultValue={d?.nome} autoFocus={!!parte} placeholder={tr("Nome da empresa")} /></div>
        </Formulario>
      )}
      {tira !== undefined && ds[tira] && (
        <Formulario titulo={tr`Remover ${ds[tira].host}?`} botao={tr("Remover")} fechar={() => setTira(undefined)} enviar={async () => { await salvar({ dominios: ds.filter((_, i) => i !== tira) }, tr("Domínio removido.")); setTira(undefined); }}>
          <p>{tr("Ninguém mais entra no Hmail por este endereço, e quem está dentro sai. As caixas e as mensagens continuam no mailcow.")}</p>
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
        <button type="button" className="contorno" disabled={indo || !valor.trim()} aria-label={tr`Testar ${rotulo}`} onClick={testar}>{indo ? tr("Testando...") : tr("Testar")}</button></div>
      {r ? <Situacao estado={r.ok ? "ok" : "ruim"}>{trServidor(r.t)}</Situacao> : explica && <p className="explica">{explica}</p>}</div>
  );
}

function PeSalvar({ mudou, guardar, erro, desfazer, indo }: { mudou: boolean; guardar: boolean; erro: string; desfazer: () => void; indo: boolean }) {
  return <>{erro && <p className="erro" role="alert">{erro}</p>}{guardar && <p className="explica">{tr("Estes valores vêm do docker-compose. Salve para guardá-los no painel e poder tirá-los de lá.")}</p>}<div className="pe-salvar"><button className="cheio" disabled={!(mudou || guardar) || indo}>{indo ? tr("Salvando...") : tr("Salvar")}</button>{mudou && <button type="button" className="texto" onClick={desfazer}>{tr("Descartar mudanças")}</button>}</div></>;
}

function Servidor({ tela, salvar }: Base) {
  const { imap, smtp, sieve, dav, inseguro, davInseguro } = tela.ajustes, inicial = { imap, smtp, sieve, dav, inseguro, davInseguro };
  const [v, setV] = useState(inicial), [erro, setErro] = useState(""), [indo, setIndo] = useState(false), [host, setHost] = useState("");
  const m = (x: Partial<typeof v>) => setV({ ...v, ...x }), mudou = JSON.stringify(v) !== JSON.stringify(inicial);
  const preencher = () => { const h = host.trim().replace(/^https?:\/\//i, "").replace(/[/:].*$/, ""); if (h) m({ imap: h + ":993", smtp: h + ":465", sieve: h + ":4190", dav: `https://${h}/SOGo/dav` }); };
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setErro(""); setIndo(true); try { await salvar(v, tr("Servidor salvo. Já está valendo.")); } catch (x) { setErro((x as Error).message); } setIndo(false); }}>
      <div className="preencher"><label htmlFor="a-host">{tr("Endereço do mailcow")}</label>
        <div className="linha-teste"><div className="campo"><input id="a-host" value={host} onChange={(e) => setHost(e.target.value)} placeholder={`mail.${EXEMPLO}`} autoCapitalize="none" spellCheck={false} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); preencher(); } }} /></div>
          <button type="button" className="contorno" disabled={!host.trim()} onClick={preencher}>{tr("Preencher tudo")}</button></div>
        <p className="explica">{tr("Completa os quatro campos abaixo com as portas padrão do mailcow. Use o nome que está no certificado dele.")}</p></div>
      <Campo que="imap" rotulo={tr("Mensagens (IMAP)")} exemplo={`mail.${EXEMPLO}:993`} valor={v.imap} mudar={(x) => m({ imap: x })} dados={() => v} />
      <Campo que="smtp" rotulo={tr("Envio (SMTP)")} exemplo={`mail.${EXEMPLO}:465`} valor={v.smtp} mudar={(x) => m({ smtp: x })} dados={() => v} explica={tr("Porta 465 ou 587. Vazio: o mesmo servidor do IMAP, na 465.")} />
      <Campo que="sieve" rotulo={tr("Filtros (Sieve)")} exemplo={`mail.${EXEMPLO}:4190`} valor={v.sieve} mudar={(x) => m({ sieve: x })} dados={() => v} explica={tr("Vazio: o mesmo servidor do IMAP, na 4190.")} />
      <Campo que="dav" rotulo={tr("Contatos (CardDAV)")} exemplo={`https://mail.${EXEMPLO}/SOGo/dav`} valor={v.dav} mudar={(x) => m({ dav: x })} dados={() => v} />
      <label className="opcao"><input type="checkbox" checked={v.inseguro && v.davInseguro} ref={(x) => { if (x) x.indeterminate = v.inseguro !== v.davInseguro; }} onChange={(e) => m({ inseguro: e.target.checked, davInseguro: e.target.checked })} />
        <span><strong>{tr("Aceitar certificado inválido")}</strong><small>{tr("Só para testes. Com isto ligado, alguém no caminho da rede pode se passar pelo servidor e ler as senhas.")}</small></span></label>
      <PeSalvar {...{ mudou, erro, indo }} guardar={porGuardar(tela)} desfazer={() => { setV(inicial); setErro(""); }} />
    </form>
  );
}

const TEMAS: [Tema, string][] = [["claro", tr("Claro")], ["escuro", tr("Escuro")], ["auto", tr("Automático")]];

/** O tema da carta que o mailcow manda e como ela fica. */
function Carta({ tema, mudar }: { tema: Tema; mudar: (t: Tema) => void }) {
  const [html, setHtml] = useState("");
  useEffect(() => { let vale = true; ler<{ html: string }>("/admin/carta?tema=" + tema).then((x) => { if (vale) setHtml(x.html); }, () => {}); return () => { vale = false; }; }, [tema]);
  return (
    <>
      <fieldset className="opcoes temas"><legend>{tr("Tema do e-mail")}</legend>{TEMAS.map(([v, t]) => <label key={v} className="opcao"><input type="radio" name="tema-carta" checked={tema === v} onChange={() => mudar(v)} /><span>{t}</span></label>)}</fieldset>
      {tema === "auto" && <p className="explica">{tr("Segue o aparelho de quem recebe. Alguns programas de e-mail mostram sempre o claro.")}</p>}
      <iframe className="previa-carta" title={tr("Como fica o e-mail")} sandbox="" srcDoc={html} />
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
    try { atualizar(await api<Tela>("POST", "/admin/remetente", { email, mailcow: junto, visual, tema })); avisar(junto ? tr("Salvo no Hmail e no mailcow.") : tr("Remetente salvo.")); } catch (e) { setErro((e as Error).message); }
    setIndo(false);
  };
  const testar = async () => { if (enviando) return; setR(undefined); setEnviando(para); try { setR({ ok: true, t: (await api<{ detalhe: string }>("POST", "/admin/testar", { que: "avisos", para, temaEmails: tema })).detalhe }); } catch (e) { setR({ ok: false, t: (e as Error).message }); } setEnviando(""); };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (junto && !a.noMailcow) setCerteza(true); else salvar(); }}>
      <p className="explica">{ligado ? <>{tr("Ligado: os e-mails saem de")} <b>{a.remetente}</b>.</> : tr("Desligado: escolha o remetente e salve.")}</p>
      <label htmlFor="a-remetente">{tr("Remetente")}</label><div className="campo"><input id="a-remetente" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} /></div>
      <p className="explica">{tr("Pode ser qualquer endereço, mesmo que ele não exista como caixa. O Hmail cria e libera no mailcow o que precisar para enviar por ele.")}</p>
      <label className="opcao"><input type="checkbox" checked={junto} onChange={(e) => setJunto(e.target.checked)} />
        <span><strong>{tr("Usar também na recuperação de senha do mailcow")}</strong><small>{tr("Vale para quem clica em “Esqueceu a senha?” na página do próprio mailcow. Substitui o remetente, o assunto e os textos que estiverem lá.")}</small></span></label>
      {junto && <div className="dentro">
        <label className="opcao"><input type="checkbox" checked={visual} onChange={(e) => setVisual(e.target.checked)} />
          <span><strong>{tr("Com a identidade visual do Hmail")}</strong><small>{tr("Em português, com o logotipo e as cores daqui. Desmarcado: o texto padrão do mailcow, em inglês.")}</small></span></label>
        {visual && <Carta tema={tema} mudar={setTema} />}
      </div>}
      {tela.semSPF && <Situacao estado="ruim">{tr("O domínio")} {a.remetente.split("@")[1]} {tr("não tem SPF no DNS: os e-mails podem ir para o spam.")}</Situacao>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="pe-salvar"><button className="cheio" disabled={indo}>{indo ? tr("Salvando...") : tr("Salvar remetente")}</button></div>
      {certeza && <Dialogo titulo={tr("Substituir os textos do mailcow?")} fechar={() => setCerteza(false)}><p>{tr("O remetente, o assunto e os textos que estão hoje na recuperação de senha do mailcow serão trocados, e o Hmail não tem como trazê-los de volta. Se você personalizou algo lá, copie antes em")} <b>{tr("Sistema > Configuração > Opções > Configurações de senha")}</b>.</p>
        <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setCerteza(false)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={salvar}>{tr("Substituir")}</button></div></Dialogo>}
      {ligado && <><label htmlFor="a-para">{tr("Mandar uma mensagem de teste para")}</label>
        <div className="linha-teste"><div className="campo"><input id="a-para" type="email" value={para} onChange={(e) => { setPara(e.target.value); setR(undefined); }} placeholder={tr("voce@exemplo.com")} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (para) testar(); } }} /></div>
          <button type="button" className="contorno" disabled={!para || !!enviando} onClick={testar}>{enviando ? tr("Enviando...") : tr("Enviar teste")}</button></div>
        {(enviando || r) && <div ref={aVista}>{enviando ? <p className="situacao gira" role="status"><Icone n="refresh" t={18} /><span>{tr("Enviando para")} {enviando}...</span></p>
          : r && <Situacao estado={r.ok ? "ok" : "ruim"}>{trServidor(r.t)}</Situacao>}</div>}</>}
    </form>
  );
}

function Mailcow({ tela, salvar, avisar, atualizar }: Base & { atualizar: (t: Tela) => void }) {
  const a = tela.ajustes, [url, setUrl] = useState(a.mailcow), [chave, setChave] = useState(""), [erro, setErro] = useState(""), [indo, setIndo] = useState(false);
  const mudou = url !== a.mailcow || !!chave, dados = () => ({ mailcow: url, mailcowChave: chave }), desfazer = () => { setUrl(a.mailcow); setChave(""); setErro(""); };
  return (
    <>
      <form autoComplete="off" onSubmit={async (e) => { e.preventDefault(); setErro(""); setIndo(true); try { await salvar(dados(), tr("Salvo. Já está valendo.")); } catch (x) { setErro((x as Error).message); } setIndo(false); }}>
        <section className="opcoes"><h2>{tr("1. Ligação com o mailcow (API)")}</h2>
          <p className="explica">{tr("Permite que cada pessoa troque e recupere a própria senha no Hmail e sugere os apelidos dela. No mailcow, abra")} <b>{tr("Sistema > Configuração > Acesso à API")}</b>{tr(", crie uma chave de")} <b>{tr("leitura e escrita")}</b> {tr("e libere o IP do Hmail. Se não souber qual é, clique em Testar: o mailcow responde com o IP que ele viu.")}</p>
          <label htmlFor="a-chave">{tr("Chave da API")}</label><div className="campo"><input id="a-chave" type="password" value={chave} onChange={(e) => setChave(e.target.value)} autoComplete="new-password" placeholder={tela.temChave ? tr("Guardada. Deixe vazio para manter") : "XXXXXX-XXXXXX-XXXXXX-XXXXXX-XXXXXX"} /></div>
          <Campo que="api" rotulo={tr("Endereço do mailcow")} exemplo={`https://mail.${EXEMPLO}`} valor={url} mudar={setUrl} dados={dados} explica={tr("Vazio: ninguém troca a senha pelo Hmail.")} />
          <PeSalvar {...{ mudou, erro, indo, desfazer }} guardar={porGuardar(tela)} /></section>
      </form>
      <section className="opcoes"><h2>{tr("2. Remetente dos e-mails de recuperação")}</h2>
        <p className="explica">{tr("Quando alguém clica em “Esqueceu a senha?”, o Hmail manda um link para o e-mail de segurança que a pessoa cadastrou. É um remetente só para todos os domínios.")}</p>
        {tela.temChave ? <Remetente key={tela.alterado} {...{ tela, atualizar, avisar }} /> : <p className="explica">{tr("Salve antes a ligação com o mailcow, acima.")}</p>}</section>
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
      const achou = [novas.length && (novas.length === 1 ? tr("a rede") + " " : tr("as redes") + " ") + novas.join(tr(" e ")), nuvem && tr("a Cloudflare")].filter(Boolean).join(tr(", e também "));
      setR(!x.proxy ? { ok: false, t: tr("Este acesso veio direto, sem proxy na frente. Se o Hmail tem um endereço público, abra o painel por ele e tente de novo.") } : achou ? { ok: true, t: tr`Encontrei ${achou}. Confira e salve.` } : { ok: true, t: tr("Está tudo aqui: não falta nada.") });
    } catch (e) { setR({ ok: false, t: (e as Error).message }); }
    setProcura(false);
  };
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setErro(""); setIndo(true); try { await salvar({ semBloqueio: !v.bloqueio, errosConta: +v.conta, errosIP: +v.ip, cloudflare: v.cloudflare, redes: linhas(v.redes) }, tr("Segurança salva. Já está valendo.")); } catch (x) { setErro((x as Error).message); } setIndo(false); }}>
      <section className="opcoes"><h2>{tr("Bloqueio por erros de senha")}</h2>
        <label className="opcao"><input type="checkbox" checked={v.bloqueio} onChange={(e) => m({ bloqueio: e.target.checked, conta: v.conta || inicial.conta, ip: v.ip || inicial.ip })} />
          <span><strong>{tr("Bloquear quem erra a senha várias vezes")}</strong><small>{tr("Contam os erros dos últimos 15 minutos. Quem chega ao limite espera esse tempo para tentar de novo.")}</small></span></label>
        {v.bloqueio ? <div className="dentro">
          <Quantos rotulo={tr("Erros para bloquear a conta")} explica={tr("Na mesma caixa de e-mail, venham de onde vierem.")} valor={v.conta} mudar={(x) => m({ conta: x })} />
          <Quantos rotulo={tr("Erros para bloquear o endereço")} explica={tr("Do mesmo endereço de internet, em qualquer caixa. Um escritório inteiro costuma sair por um só, por isso deixe este maior.")} valor={v.ip} mudar={(x) => m({ ip: x })} />
        </div> : <Situacao estado="ruim">{tr("Desligado, qualquer um pode tentar senhas sem parar até acertar. Muitos erros também deixam a entrada das outras pessoas lenta, porque o mailcow passa a segurar as respostas.")}</Situacao>}
        <p className="explica">{tr("A entrada deste painel e os códigos de recuperação de senha têm um limite próprio, sempre ligado.")}</p>
      </section>
      <section className="opcoes"><h2>{tr("Proxy e Cloudflare")}</h2>
        <p className="explica">{tr("O Hmail só acredita no endereço de quem acessa quando ele é informado por um proxy de confiança. É assim que o bloqueio atinge só quem errou.")}</p>
        {rede && <Situacao estado={rede.certo ? "ok" : "ruim"}>{rede.certo ? <>{tr("O Hmail vê você como")} <b>{rede.ip}</b>{tr(". Se este não é o endereço da sua internet, falta algum proxy na lista.")}</> : <>{tr("O Hmail vê você como")} <b>{rede.ip}</b>{tr(", que é o endereço de um proxy. Clique em Detectar e salve.")}</>}</Situacao>}
        <div className="detectar"><button type="button" className="contorno" disabled={procura} onClick={detectar}><Icone n="radar" />{procura ? tr("Procurando...") : tr("Detectar")}</button></div>
        {r && <Situacao estado={r.ok ? "ok" : "ruim"}>{trServidor(r.t)}</Situacao>}
        <label className="opcao"><input type="checkbox" checked={v.cloudflare} onChange={(e) => m({ cloudflare: e.target.checked })} />
          <span><strong>{tr("O site passa pela Cloudflare")}</strong><small>{tr("O Hmail usa a lista oficial de endereços dela e a confere todo dia. Não precisa de chave de API.")}{a.cloudflare && rede && tr` ${rede.faixas} faixas em uso, ${rede.conferidas ? tr("conferidas em ") + dataCompleta(rede.conferidas) : tr("as que vieram com esta versão")}.`}</small></span></label>
        <label htmlFor="s-redes">{tr("Redes confiáveis do servidor")}</label><div className="campo"><textarea id="s-redes" rows={Math.min(8, Math.max(3, v.redes.split("\n").length))} value={v.redes} onChange={(e) => m({ redes: e.target.value })} placeholder="172.18.0.0/16" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></div>
        <p className="explica">{tr("Uma por linha: a rede de onde o seu proxy chega ao Hmail. Não coloque aqui a rede das pessoas, porque quem está em uma rede confiável pode fingir outro endereço.")}</p>
      </section>
      <PeSalvar {...{ mudou, erro, indo }} guardar={porGuardar(tela)} desfazer={() => { setV(inicial); setErro(""); setR(undefined); }} />
    </form>
  );
}

function Contas({ avisar }: { avisar: (t: string) => void }) {
  const [cs, setCs] = useState<Conta[]>(), [q, setQ] = useState(""), [sai, setSai] = useState<Conta>(), [tira, setTira] = useState<Conta>(), [erro, setErro] = useState("");
  const carregar = useCallback(() => { ler<Conta[]>("/admin/contas").then(setCs, (e) => setErro(e.message)); }, []);
  useEffect(carregar, [carregar]);
  const vis = cs?.filter((c) => (c.email + " " + c.nome).toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <p className="explica">{tr("Quem já entrou no Hmail. Criar caixas, mudar a cota ou excluir continua no mailcow.")}</p>
      {erro && <p className="erro">{erro}</p>}
      {cs && cs.length > 8 && <div className="campo"><input type="search" aria-label={tr("Procurar conta")} placeholder={tr("Procurar conta")} value={q} onChange={(e) => setQ(e.target.value)} /></div>}
      {vis && <ul className="itens">{vis.map((c) => (
        <li key={c.id}><Icone n="alternate_email" /><div><strong>{c.email}</strong><p>{[c.nome, `${c.mensagens.toLocaleString(local)} ${c.mensagens === 1 ? tr("mensagem") : tr("mensagens")}`, c.sessoes ? tr`${c.sessoes} ${c.sessoes === 1 ? tr("aparelho") : tr("aparelhos")}, visto em ${dataCompleta(c.visto!)}` : tr("desconectada"), c.duasEtapas && tr("verificação em duas etapas"), c.chaves > 0 && (c.chaves === 1 ? tr("1 chave de acesso") : tr`${c.chaves} chaves de acesso`)].filter(Boolean).join(" · ")}</p></div>
          {(c.duasEtapas || c.chaves > 0) && <button type="button" className="texto" aria-label={tr`Tirar a proteção extra de ${c.email}`} onClick={() => setTira(c)}>{tr("Perdeu o celular")}</button>}
          {c.sessoes > 0 && <button type="button" className="texto" aria-label={tr`Desconectar ${c.email}`} onClick={() => setSai(c)}>{tr("Desconectar")}</button>}</li>
      ))}</ul>}
      {vis?.length === 0 && <p>{q ? tr("Nenhuma conta encontrada.") : tr("Ninguém entrou ainda.")}</p>}
      {tira && <Formulario titulo={tr("Tirar a proteção extra?")} botao={tr("Tirar a proteção")} fechar={() => setTira(undefined)} enviar={async () => { await api("DELETE", `/admin/contas/${tira.id}/protecao`); setTira(undefined); avisar(tr("Pronto. A conta volta a entrar só com a senha.")); carregar(); }}>
        <p>{tr("Use quando a pessoa perdeu o celular e os códigos de recuperação. A verificação em duas etapas e as chaves de acesso desta conta são apagadas:")} <strong>{tira.email}</strong></p><p>{tr("Antes, tenha certeza de que o pedido veio mesmo dela. Ela recebe um aviso por e-mail.")}</p></Formulario>}
      {sai && <Formulario titulo={tr`Desconectar ${sai.email}?`} botao={tr("Desconectar")} fechar={() => setSai(undefined)} enviar={async () => { await api("DELETE", `/admin/contas/${sai.id}/sessoes`); setSai(undefined); avisar(tr("Conta desconectada de todos os aparelhos.")); carregar(); }}>
        <p>{tr("Ela sai do Hmail em todos os aparelhos e pode entrar de novo com a senha. O Outlook e o celular não mudam.")}</p></Formulario>}
    </>
  );
}

function Admins({ eu, avisar }: { eu: string; avisar: (t: string) => void }) {
  const [l, setL] = useState<Admin[]>([]), [novo, setNovo] = useState(false), [tira, setTira] = useState<Admin>();
  const carregar = useCallback(() => { ler<Admin[]>("/admin/admins").then(setL, (e) => avisar(e.message)); }, [avisar]);
  useEffect(carregar, [carregar]);
  return (
    <>
      <p className="explica">{tr("Quem entra neste painel. Estas contas não têm relação com as caixas de e-mail.")}</p>
      <ul className="itens">{l.map((a) => <li key={a.id}><Icone n="admin_panel_settings" /><div><strong>{a.usuario}</strong><p>{a.usuario === eu ? tr("Você") : a.visto ? tr("Visto em ") + dataCompleta(a.visto) : tr("Sem acesso recente")}</p></div>{a.usuario !== eu && <Botao n="delete" dica={tr`Remover ${a.usuario}`} t={18} onClick={() => setTira(a)} />}</li>)}</ul>
      <button type="button" className="contorno" onClick={() => setNovo(true)}><Icone n="person_add" />{tr("Adicionar administrador")}</button>
      {novo && <Formulario titulo={tr("Adicionar administrador")} botao={tr("Adicionar")} fechar={() => setNovo(false)} enviar={async (d) => { await api("POST", "/admin/admins", { usuario: d.get("usuario"), senha: conferirNovas(d) }); setNovo(false); avisar(tr("Administrador adicionado.")); carregar(); }}>
        <label htmlFor="n-u">{tr("Usuário")}</label><div className="campo"><input id="n-u" name="usuario" required autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} /></div>
        <Senha nome="nova" rotulo={tr("Senha (12 caracteres ou mais)")} completar="new-password" /><Senha nome="repete" rotulo={tr("Repita a senha")} completar="new-password" /></Formulario>}
      {tira && <Dialogo titulo={tr`Remover ${tira.usuario}?`} fechar={() => setTira(undefined)}><p>{tr("Essa pessoa sai do painel na hora.")}</p><div className="dialogo-pe"><button type="button" className="texto" onClick={() => setTira(undefined)}>{tr("Cancelar")}</button>
        <button type="button" className="cheio" onClick={async () => { try { await api("DELETE", `/admin/admins/${tira.id}`); avisar(tr("Administrador removido.")); } catch (e) { avisar((e as Error).message); } setTira(undefined); carregar(); }}>{tr("Remover")}</button></div></Dialogo>}
    </>
  );
}
