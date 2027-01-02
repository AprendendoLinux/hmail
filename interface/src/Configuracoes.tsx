import { DoSOGo, type Trazido } from "./Sogo";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ler, type Eu, type AcoesFiltro, type Assinatura, type Encaminhando, type Ferias, type Filtro, type Pasta, type Preferencias } from "./api";
import { Linha, Opcao, Opcoes, useAjustes } from "./Ajustes";
import { EditorDeTexto } from "./Compositor";
import { Encaminhar } from "./Encaminhar";
import { ConfigFerias, diaDe, faltaNasFerias } from "./Ferias";
import { Avatar, Botao, Dialogo, Icone } from "./pecas";
import { Perfil } from "./Perfil";
import { Seguranca } from "./Seguranca";
import { TemaAtual } from "./Temas";
import { aceitaNotificar, avisos, mudarAvisos, tocar } from "./notificar";
import { ConfigCaixa } from "./ConfigCaixa";
import { ConfigMarcadores } from "./ConfigMarcadores";
import type { Aba } from "./util";
import type { EstadoPainel } from "./Pesquisa";
import { conforme, tr } from "./idioma";

interface Props { aba: Aba; conta: Eu; rodape: ReactNode; verAtalhos: () => void; pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<boolean>; pastas: Pasta[]; avisar: (t: string) => void; abrirPainel: (e: EstadoPainel) => void; versao: number; escolherTema: () => void; feriasSalvas: (f: Ferias) => void; mudouEncaminhar: (e: Encaminhando | null) => void }
const ABAS: [Aba, string][] = [["geral", tr("Geral")], ["marcadores", tr("Marcadores")], ["caixa", tr("Caixa de entrada")], ["perfil", tr("Perfil")], ["seguranca", tr("Segurança")], ["filtros", tr("Filtros")], ["encaminhar", tr("Encaminhamento")], ["agenda", tr("Agenda")], ["temas", tr("Temas")]];
const ConfigAgenda = lazy(() => import("./ConfigAgenda"));

// No celular, as abas rolam de lado.
const aVista = (a: HTMLElement | null) => a?.scrollIntoView({ block: "nearest", inline: "center" });

/** O título acompanha o tema; as abas e as opções ficam sempre em fundo claro, como a mensagem aberta. */
export function Configuracoes({ aba, conta, rodape, verAtalhos, pref, mudarPref, pastas, avisar, abrirPainel, versao, escolherTema, feriasSalvas, mudouEncaminhar }: Props) {
  const [vez, setVez] = useState(0), doSOGo = (x: Trazido) => { feriasSalvas(x.ferias); mudouEncaminhar(x.encaminha); setVez((v) => v + 1); };
  return (
    <div className="config ajustes">
      <h1>{tr("Configurações")}</h1>
      <div className="abas-calha"><nav className="abas" data-tema="claro" aria-label={tr("Seções das configurações")}>
        {ABAS.map(([a, t]) => <a key={a} href={"#configuracoes/" + a} aria-current={aba === a ? "page" : undefined} ref={aba === a ? aVista : undefined}>{t}</a>)}
      </nav></div>
      <div className="ajustes-rolagem" key={aba + vez}>
        <div className="ajustes-corpo" data-tema="claro">
          {aba === "geral" ? <Geral {...{ conta, verAtalhos, pref, mudarPref, avisar, feriasSalvas }} /> : aba === "marcadores" ? <ConfigMarcadores {...{ pref, mudarPref, pastas, avisar }} /> : aba === "caixa" ? <ConfigCaixa {...{ pref, mudarPref, pastas, avisar }} /> : aba === "perfil" ? <Perfil {...{ eu: conta, pref, mudarPref, avisar }} /> : aba === "seguranca" ? <Seguranca {...{ eu: conta, avisar }} /> : aba === "agenda" ? <Suspense><ConfigAgenda {...{ pref, mudarPref, avisar }} /></Suspense> : aba === "encaminhar" ? <Encaminhar {...{ conta, pref, mudarPref, avisar, abrirPainel, mudouEncaminhar }} /> : aba === "temas" ? <TemaAtual pref={pref} abrir={escolherTema} /> : <Filtros {...{ pastas, avisar, abrirPainel, versao, doSOGo }} />}
        </div>
        {rodape}
      </div>
    </div>
  );
}

function Geral({ conta, verAtalhos, pref: gravada, mudarPref, avisar, feriasSalvas }: Pick<Props, "conta" | "feriasSalvas" | "verAtalhos" | "pref" | "mudarPref" | "avisar">) {
  // O link do aviso leva direto à resposta automática.
  useEffect(() => { const f = () => { if (location.hash.endsWith("/ferias")) document.getElementById("ferias")?.scrollIntoView({ block: "start" }); }; f(); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const pref = useMemo(() => ({ ...gravada, ferias: { ...gravada.ferias, inicio: gravada.ferias.inicio || diaDe(new Date()) } }), [gravada]);
  const [temFim, setTemFim] = useState(!!pref.ferias.fim), [erro, setErro] = useState(""), [avisa, setAvisa] = useState(avisos);
  const { v, mudar, pe } = useAjustes(pref, mudarPref, avisar, {
    mudou: JSON.stringify(avisa) !== JSON.stringify(avisos()),
    ajeitar: (p) => ({ ferias: temFim ? p.ferias : { ...p.ferias, fim: "" } }),
    salvar: async ({ ferias }) => {
      if (ferias) {
        const falta = faltaNasFerias(ferias, temFim);
        if (falta) { setErro(falta); return false; }
        try { feriasSalvas(await api<Ferias>("PUT", "/ferias", { ...ferias, fuso: Intl.DateTimeFormat().resolvedOptions().timeZone })); } catch (e) { setErro((e as Error).message); return false; }
      }
      mudarAvisos(avisa); return true;
    },
  });
  const mudarFerias = (x: Partial<Ferias>) => { setErro(""); mudar({ ferias: { ...v.ferias, ...x } }); };
  return (
    <>
      <Linha t={tr("Idioma")}><label className="em-frase">{tr("Idioma do Hmail:")} <select value={v.idioma} onChange={(e) => mudar({ idioma: e.target.value as Preferencias["idioma"] })}><option value="">{tr("Automático (o do navegador)")}</option><option value="pt-BR">{tr("Português (Brasil)")}</option><option value="en">{"English (US)"}</option><option value="de">{"Deutsch"}</option></select></label></Linha>
      <Linha t={tr("Tamanho máximo da página")}><label className="em-frase">{tr("Mostrar")} <select value={v.pagina} onChange={(e) => mudar({ pagina: Number(e.target.value) })}>{[10, 15, 20, 25, 50, 100].map((n) => <option key={n}>{n}</option>)}</select> {tr("conversas por página")}</label></Linha>
      <Linha t={conforme("Cancelar envio", "Undo Send", "Senden rückgängig machen")}><label className="em-frase">{tr("Período de cancelamento de envio:")} <select value={v.desfazer} onChange={(e) => mudar({ desfazer: Number(e.target.value) })}><option value={0}>{tr("Desativado")}</option>{[5, 10, 20, 30].map((n) => <option key={n}>{n}</option>)}</select> {v.desfazer > 0 && tr("segundos")}</label></Linha>
      <Linha t={tr("Comportamento de resposta padrão")}><Opcoes nome="resposta" atual={v.responderTodos} mudar={(responderTodos) => mudar({ responderTodos })} lista={[[false, tr("Responder")], [true, tr("Responder a todos")]]} /></Linha>
      <Linha t={tr("Enviar e arquivar")}><Opcoes nome="arquivar" atual={v.enviarArquivar} mudar={(enviarArquivar) => mudar({ enviarArquivar })} lista={[[true, tr("Mostrar o botão “Enviar e arquivar” na resposta")], [false, tr("Ocultar o botão “Enviar e arquivar” na resposta")]]} /></Linha>
      <Linha t={tr("Imagens")}><Opcoes nome="imagens" atual={v.imagens} mudar={(imagens) => mudar({ imagens })} lista={[[true, tr("Sempre exibir imagens externas"), tr("Quem enviou pode saber que você abriu a mensagem, mas não vê seu endereço IP. No spam, elas continuam bloqueadas.")], [false, tr("Perguntar antes de exibir imagens externas"), tr("Cada mensagem mostra os botões “Exibir agora” e “Sempre exibir” para aquele remetente.")]]} /></Linha>
      <Linha t={tr("Visualização de conversas")}><Opcoes nome="agrupar" atual={v.agrupar} mudar={(agrupar) => mudar({ agrupar })} lista={[[true, tr("Agrupar por conversa"), tr("As respostas ficam juntas, em uma linha só.")], [false, tr("Mensagens individuais"), tr("Cada mensagem aparece em sua própria linha.")]]} /></Linha>
      <Avisos a={avisa} mudar={(m) => setAvisa((x) => ({ ...x, ...m }))} avisar={avisar} />
      <Linha t={tr("Atalhos do teclado")} elo={<button type="button" className="elo" onClick={verAtalhos}>{tr("Ver a lista de atalhos")}</button>}><Opcoes nome="atalhos" atual={v.atalhos} mudar={(atalhos) => mudar({ atalhos })} lista={[[false, tr("Atalhos do teclado desativados")], [true, tr("Atalhos do teclado ativados")]]} /></Linha>
      <Linha t={tr("Marcadores de botão")}><Opcoes nome="botoes" atual={v.botoesTexto} mudar={(botoesTexto) => mudar({ botoesTexto })} lista={[[false, tr("Ícones")], [true, tr("Texto")]]} /></Linha>
      <Linha t={tr("Minha foto")}><div className="minha-foto"><Avatar nome={pref.nome} email={conta.email} t={52} /><p>{tr("Sua foto do perfil fica visível para quem também usa este Hmail.")}<br />{tr("Você pode alterar sua foto em")} <a href="#configuracoes/perfil">{tr("Perfil")}</a>.</p></div></Linha>
      <Linha t={tr("Criar contatos para preenchimento automático")}><Opcoes nome="contatos" atual={v.guardarContatos} mudar={(guardarContatos) => mudar({ guardarContatos })} lista={[[true, tr("Quando eu enviar mensagens para uma nova pessoa, colocar em Outros contatos para o preenchimento automático na próxima vez")], [false, tr("Eu mesmo adicionarei os contatos")]]} /></Linha>
      <Assinaturas {...{ v, mudar, avisar }} />
      <ConfigFerias f={v.ferias} mudar={mudarFerias} temFim={temFim} mudarTemFim={(x) => { setErro(""); setTemFim(x); }} erro={erro} avisar={avisar} />
      {pe}
    </>
  );
}

function Assinaturas({ v, mudar, avisar }: { v: Preferencias; mudar: (p: Partial<Preferencias>) => void; avisar: (t: string) => void }) {
  const as = v.assinaturas, [sel, setSel] = useState(as[0]?.id ?? ""), a = as.find((x) => x.id === sel);
  const [nome, setNome] = useState<{ id: string; nome: string }>(), [apaga, setApaga] = useState<Assinatura>();
  const padrao = (rotulo: string, k: "assinaturaNova" | "assinaturaResposta") => (
    <label>{rotulo}<select value={as.some((x) => x.id === v[k]) ? v[k] : ""} onChange={(e) => mudar({ [k]: e.target.value })}><option value="">{tr("Sem assinatura")}</option>{as.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>
  );
  return (
    <Linha t={tr("Assinatura")} nota={tr("incluída no final das mensagens enviadas")} classe="assinaturas">
      {as.length > 0 ? (
        <div className="assinaturas-caixa">
          <ul>{as.map((x) => (
            <li key={x.id} className={x.id === sel ? "ativa" : ""}><button type="button" onClick={() => setSel(x.id)}>{x.nome}</button>
              <Botao n="edit" dica={tr("Mudar o nome")} t={18} onClick={() => setNome({ id: x.id, nome: x.nome })} /><Botao n="delete" dica={tr("Excluir assinatura")} t={18} onClick={() => setApaga(x)} /></li>
          ))}</ul>
          {a && <EditorDeTexto key={a.id} inicial={a.html} rotulo={tr("Texto da assinatura")} avisar={avisar} aoMudar={(html) => mudar({ assinaturas: as.map((x) => (x.id === a.id ? { ...x, html } : x)) })} />}
        </div>
      ) : <p>{tr("Nenhuma assinatura")}</p>}
      <button type="button" className="criar-assinatura" onClick={() => setNome({ id: "", nome: "" })}><Icone n="add" />{tr("Criar nova")}</button>
      {as.length > 0 && <><h3>{tr("Padrões de assinatura")}</h3><div className="assinaturas-padrao">{padrao(tr("Para novos e-mails"), "assinaturaNova")}{padrao(tr("Para responder ou encaminhar"), "assinaturaResposta")}</div></>}
      {nome && (
        <Dialogo firme titulo={nome.id ? tr("Mudar o nome da assinatura") : tr("Dar nome à nova assinatura")} fechar={() => setNome(undefined)}>
          <form onSubmit={(e) => {
            e.preventDefault();
            const n = nome.nome.trim(), id = nome.id || Date.now().toString(36);
            mudar({ assinaturas: nome.id ? as.map((x) => (x.id === id ? { ...x, nome: n } : x)) : [...as, { id, nome: n, html: "" }], ...(!as.length && { assinaturaNova: id, assinaturaResposta: id }) });
            if (!nome.id) setSel(id);
            setNome(undefined);
          }}>
            <label htmlFor="na">{tr("Nome da assinatura")}</label><div className="campo"><input id="na" autoFocus required maxLength={100} value={nome.nome} onChange={(e) => setNome({ ...nome, nome: e.target.value })} /></div>
            <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setNome(undefined)}>{tr("Cancelar")}</button><button className="cheio">{nome.id ? tr("Salvar") : tr("Criar")}</button></div>
          </form>
        </Dialogo>
      )}
      {apaga && (
        <Dialogo titulo={tr("Excluir assinatura?")} fechar={() => setApaga(undefined)}><p>{tr`Tem certeza de que quer excluir “${apaga.nome}”?`}</p>
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setApaga(undefined)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => { mudar({ assinaturas: as.filter((x) => x.id !== apaga.id), ...(v.assinaturaNova === apaga.id && { assinaturaNova: "" }), ...(v.assinaturaResposta === apaga.id && { assinaturaResposta: "" }) }); setApaga(undefined); }}>{tr("Excluir")}</button></div></Dialogo>
      )}
    </Linha>
  );
}

export function descrever(a: AcoesFiltro, pastas: Pasta[]): string[] {
  const r: string[] = [];
  if (a.arquivar) r.push(tr("Pular a Caixa de entrada"));
  if (a.lida) r.push(tr("Marcar como lida"));
  if (a.estrela) r.push(tr("Marcar com estrela"));
  if (a.marcador) r.push(tr`Aplicar o marcador “${a.marcador}”` + (pastas.length && !pastas.some((p) => p.papel === "marcador" && p.nome === a.marcador) ? tr(" (não existe mais)") : ""));
  if (a.encaminhar) r.push(tr`Encaminhar para ${a.encaminhar}`);
  if (a.excluir) r.push(tr("Excluir"));
  if (a.nuncaSpam) r.push(tr("Nunca enviar para o spam"));
  return r;
}

function Filtros({ pastas, avisar, abrirPainel, versao, doSOGo }: Pick<Props, "pastas" | "avisar" | "abrirPainel" | "versao"> & { doSOGo: (x: Trazido) => void }) {
  const [fs, setFs] = useState<Filtro[]>();
  const [erro, setErro] = useState("");
  const [apaga, setApaga] = useState<Filtro>();
  const carregar = useCallback(() => { setErro(""); ler<Filtro[]>("/filtros").then(setFs, (e) => setErro(e.message)); }, []);
  useEffect(carregar, [carregar, versao]);
  return (
    <section className="filtros">
      <DoSOGo avisar={avisar} mudou={doSOGo} />
      <h2>{tr("Os filtros a seguir são aplicados a todas as mensagens recebidas:")}</h2>
      {erro ? <p className="erro">{erro} <button type="button" className="elo" onClick={carregar}>{tr("Tentar de novo")}</button></p> : !fs ? <div className="carregando" aria-label={tr("Carregando")} /> : !fs.length ? <p className="vazio">{tr("Você ainda não tem filtros.")}</p> : (
        <ul>{fs.map((f) => (
          <li key={f.id}>
            <div><p>{tr("Corresponde a:")} <strong>{f.busca}</strong></p><p>{tr("Faz isto:")} {descrever(f.acoes, pastas).join(", ")}</p></div>
            <span><button type="button" className="elo" onClick={() => abrirPainel({ busca: f.busca, passo: "criterios", filtro: f })}>{tr("Editar")}</button><button type="button" className="elo" onClick={() => setApaga(f)}>{tr("Excluir")}</button></span>
          </li>
        ))}</ul>
      )}
      <p className="filtros-criar"><button type="button" className="elo" onClick={() => abrirPainel({ busca: "", passo: "criterios" })}>{tr("Criar um novo filtro")}</button></p>
      {apaga && (
        <Dialogo titulo={tr("Excluir este filtro?")} fechar={() => setApaga(undefined)}>
          <p>{tr("As próximas mensagens que correspondem a")} <strong>{apaga.busca}</strong> {tr("deixam de ser organizadas. As que já chegaram ficam como estão.")}</p>
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setApaga(undefined)}>{tr("Cancelar")}</button>
            <button type="button" className="cheio" onClick={async () => { try { await api("DELETE", "/filtros/" + apaga.id); avisar(tr("Filtro excluído.")); } catch (e) { avisar((e as Error).message); } setApaga(undefined); carregar(); }}>{tr("Excluir filtro")}</button></div>
        </Dialogo>
      )}
    </section>
  );
}

/** Notificações e som: valem só para este navegador, que é quem dá a permissão. */
function Avisos({ a, mudar, avisar }: { a: ReturnType<typeof avisos>; mudar: (m: Partial<ReturnType<typeof avisos>>) => void; avisar: (t: string) => void }) {
  const aceita = aceitaNotificar();
  const ligar = async (v: boolean) => {
    if (!v) return mudar({ notificar: false });
    if ((await Notification.requestPermission()) !== "granted") return avisar(tr("O navegador bloqueou as notificações. Libere-as no cadeado ao lado do endereço."));
    mudar({ notificar: true });
    new Notification(tr("Notificações ativadas"), { body: tr("Você será avisado quando chegar um e-mail."), icon: "/hmail-192.png", tag: "hmail-teste" });
  };
  return (
    <Linha t={tr("Notificações na área de trabalho")} nota={tr("valem para este navegador, com o Hmail aberto em alguma aba")}>
      <Opcao tipo="checkbox" t={tr("Mostrar uma notificação quando chegar um e-mail")} d={aceita ? undefined : window.isSecureContext ? tr("Este navegador não oferece notificações.") : tr("Só funciona com o site em HTTPS.")} marcada={a.notificar && aceita} desligada={!aceita} mudar={ligar} />
      <Opcao tipo="checkbox" t={tr("Tocar um som quando chegar um e-mail")} marcada={a.som} mudar={(som) => { mudar({ som }); if (som) tocar(); }} />
    </Linha>
  );
}
