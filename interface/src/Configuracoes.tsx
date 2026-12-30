import { useCallback, useEffect, useState } from "react";
import { api, ler, type Eu, type AcoesFiltro, type Assinatura, type Ferias, type Filtro, type Pasta, type Preferencias } from "./api";
import { EditorDeTexto } from "./Compositor";
import { ConfigFerias } from "./Ferias";
import { Botao, Dialogo, Icone } from "./pecas";
import { Perfil } from "./Perfil";
import { TemaAtual } from "./Temas";
import { aceitaNotificar, avisos, mudarAvisos, tocar } from "./notificar";
import { ConfigCaixa } from "./ConfigCaixa";
import type { Aba } from "./util";
import type { EstadoPainel } from "./Pesquisa";
import { ingles, tr } from "./idioma";

interface Props { aba: Aba; conta: Eu; verAtalhos: () => void; pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<void>; pastas: Pasta[]; avisar: (t: string) => void; abrirPainel: (e: EstadoPainel) => void; versao: number; escolherTema: () => void; feriasSalvas: (f: Ferias) => void }

export function Configuracoes({ aba, conta, verAtalhos, pref, mudarPref, pastas, avisar, abrirPainel, versao, escolherTema, feriasSalvas }: Props) {
  return (
    <div className="config">
      <h1>{tr("Configurações")}</h1>
      <nav className="abas" aria-label={tr("Seções das configurações")}>
        <a href="#configuracoes/geral" aria-current={aba === "geral" ? "page" : undefined}>{tr("Geral")}</a>
        <a href="#configuracoes/caixa" aria-current={aba === "caixa" ? "page" : undefined}>{tr("Caixa de entrada")}</a>
        <a href="#configuracoes/perfil" aria-current={aba === "perfil" ? "page" : undefined}>{tr("Perfil")}</a>
        <a href="#configuracoes/filtros" aria-current={aba === "filtros" ? "page" : undefined}>{tr("Filtros")}</a>
      </nav>
      {aba === "geral" ? <Geral {...{ escolherTema, verAtalhos, pref, mudarPref, avisar, feriasSalvas }} /> : aba === "caixa" ? <ConfigCaixa {...{ pref, mudarPref, pastas }} /> : aba === "perfil" ? <Perfil {...{ eu: conta, pref, mudarPref, avisar }} /> : <Filtros {...{ pastas, avisar, abrirPainel, versao }} />}
    </div>
  );
}

function Geral({ escolherTema, verAtalhos, pref, mudarPref, avisar, feriasSalvas }: Pick<Props, "feriasSalvas" | "escolherTema" | "verAtalhos" | "pref" | "mudarPref" | "avisar">) {
  const [tempo, setTempo] = useState(5); // o que volta ao religar
  // O link do aviso leva direto à resposta automática.
  useEffect(() => { const f = () => { if (location.hash.endsWith("/ferias")) document.getElementById("ferias")?.scrollIntoView({ block: "start" }); }; f(); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const opcoes = <T extends string | boolean>(grupo: string, titulo: string, lista: [T, string, string][], atual: T, mudar: (v: T) => void) => (
    <fieldset className="opcoes">
      <legend>{titulo}</legend>
      {lista.map(([v, t, d]) => <label key={t} className="opcao"><input type="radio" name={grupo} checked={atual === v} onChange={() => mudar(v)} /><span><strong>{t}</strong>{d && <small>{d}</small>}</span></label>)}
    </fieldset>
  );
  return (
    <>
      <section className="opcoes">
        <h2>{tr("Idioma")}</h2>
        <label className="em-frase">{tr("Idioma do Hmail:")} <select value={pref.idioma} onChange={(e) => mudarPref({ idioma: e.target.value as Preferencias["idioma"] })}><option value="">{tr("Automático (o do navegador)")}</option><option value="pt-BR">{tr("Português (Brasil)")}</option><option value="en">{"English (US)"}</option></select></label>
      </section>
      <TemaAtual pref={pref} abrir={escolherTema} />
      <section className="opcoes">
        <h2>{tr("Tamanho máximo da página")}</h2>
        <label className="em-frase">{tr("Mostrar")} <select value={pref.pagina} onChange={(e) => mudarPref({ pagina: Number(e.target.value) })}>{[10, 15, 20, 25, 50, 100].map((n) => <option key={n}>{n}</option>)}</select> {tr("conversas por página")}</label>
      </section>
      <section className="opcoes">
        <h2>{ingles ? "Undo Send" : "Cancelar envio"}</h2>
        <label className="opcao"><input type="checkbox" checked={pref.desfazer > 0} onChange={(e) => { if (!e.target.checked) setTempo(pref.desfazer); mudarPref({ desfazer: e.target.checked ? tempo : 0 }); }} />
          <span><strong>{tr("Dar um tempo para desfazer o envio")}</strong><small>{pref.desfazer > 0 ? tr("A mensagem espera alguns segundos antes de sair, e o aviso mostra o botão Desfazer.") : tr("Desativado: a mensagem sai na hora, e não dá para desfazer.")}</small></span></label>
        {pref.desfazer > 0 && <label className="em-frase dentro">{tr("Tempo para desfazer o envio:")} <select value={pref.desfazer} onChange={(e) => mudarPref({ desfazer: Number(e.target.value) })}>{[5, 10, 20, 30].map((n) => <option key={n}>{n}</option>)}</select> {tr("segundos")}</label>}
      </section>
      {opcoes("resposta", tr("Resposta padrão"), [[false, tr("Responder"), tr("O botão de resposta responde só para quem enviou.")], [true, tr("Responder a todos"), tr("O botão de resposta inclui todos os destinatários.")]], pref.responderTodos, (v) => mudarPref({ responderTodos: v }))}
      {opcoes("arquivar", tr("Enviar e arquivar"), [[true, tr("Mostrar o botão “Enviar e arquivar” na resposta"), tr("Envia a resposta e tira a conversa da Caixa de entrada.")], [false, tr("Ocultar o botão “Enviar e arquivar” na resposta"), ""]], pref.enviarArquivar, (v) => mudarPref({ enviarArquivar: v }))}
      {opcoes("imagens", tr("Imagens"), [[true, tr("Sempre exibir imagens externas"), tr("Quem enviou pode saber que você abriu a mensagem, mas não vê seu endereço IP: quem busca as imagens é o servidor do Hmail. No spam, elas continuam bloqueadas.")], [false, tr("Perguntar antes de exibir imagens externas"), tr("Cada mensagem mostra os botões “Exibir agora” e “Sempre exibir” para aquele remetente.")]], pref.imagens, (v) => mudarPref({ imagens: v }))}
      {opcoes("agrupar", tr("Lista de mensagens"), [[true, tr("Agrupar por conversa"), tr("As respostas ficam juntas, em uma linha só.")], [false, tr("Mensagens individuais"), tr("Cada mensagem aparece em sua própria linha. Arquivar, excluir ou marcar vale só para ela.")]], pref.agrupar, (v) => mudarPref({ agrupar: v }))}
      <section className="opcoes">
        <h2>{tr("Painel de leitura")}</h2>
        <label className="em-frase">{tr("Marcar uma conversa como lida:")} <select value={pref.marcarLida} onChange={(e) => mudarPref({ marcarLida: Number(e.target.value) })}><option value={0}>{tr("Imediatamente")}</option><option value={1}>{tr("Após um segundo")}</option><option value={3}>{tr("Após três segundos")}</option><option value={20}>{tr("Após 20 segundos")}</option><option value={-1}>{tr("Nunca")}</option></select></label>
        <p className="explica">{pref.leitura === "sem" ? tr("Vale quando a conversa abre ao lado da lista. Agora ela abre no lugar da lista, e conta como lida na hora.") : tr("Vale para a conversa que abre ao lado da lista.")}</p>
      </section>
      <Avisos avisar={avisar} />
      {opcoes("atalhos", tr("Atalhos do teclado"), [[false, tr("Desativados"), ""], [true, tr("Ativados"), tr("Uma tecla para cada ação: c para escrever, r para responder, e para arquivar...")]], pref.atalhos, (v) => mudarPref({ atalhos: v }))}
      <button type="button" className="texto" onClick={verAtalhos}><Icone n="keyboard" />{tr("Ver a lista de atalhos")}</button>
      {opcoes("botoes", tr("Marcadores de botão"), [[false, tr("Ícones"), ""], [true, tr("Texto"), tr("Os botões das conversas mostram palavras: Arquivar, Excluir, Mover para...")]], pref.botoesTexto, (v) => mudarPref({ botoesTexto: v }))}
      {opcoes("contatos", tr("Criar contatos para preenchimento automático"), [[true, tr("Quando eu enviar mensagens para uma nova pessoa, guardar em Outros contatos"), tr("Na próxima vez, o endereço se completa sozinho.")], [false, tr("Eu mesmo adicionarei os contatos"), tr("Só completa quem já está nos Contatos ou em Outros contatos.")]], pref.guardarContatos, (v) => mudarPref({ guardarContatos: v }))}
      <Assinaturas {...{ pref, mudarPref, avisar }} />
      <ConfigFerias pref={pref} salvas={feriasSalvas} avisar={avisar} />
    </>
  );
}

function Assinaturas({ pref, mudarPref, avisar }: Pick<Props, "pref" | "mudarPref" | "avisar">) {
  const [as, setAs] = useState<Assinatura[]>(pref.assinaturas), [sel, setSel] = useState(pref.assinaturas[0]?.id ?? "");
  const [nova, setNova] = useState(pref.assinaturaNova), [resp, setResp] = useState(pref.assinaturaResposta);
  const [nome, setNome] = useState<{ id: string; nome: string }>(), [apaga, setApaga] = useState<Assinatura>(), [salvando, setSalvando] = useState(false);
  const mudou = JSON.stringify([as, nova, resp]) !== JSON.stringify([pref.assinaturas, pref.assinaturaNova, pref.assinaturaResposta]), a = as.find((x) => x.id === sel);
  const padrao = (rotulo: string, v: string, f: (v: string) => void) => (
    <label>{rotulo}<span className="campo"><select value={as.some((x) => x.id === v) ? v : ""} onChange={(e) => f(e.target.value)}><option value="">{tr("Sem assinatura")}</option>{as.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></span></label>
  );
  return (
    <section className="opcoes assinaturas">
      <h2>{tr("Assinatura")}</h2>
      {as.length > 0 && (
        <div className="assinaturas-caixa">
          <ul>{as.map((x) => (
            <li key={x.id} className={x.id === sel ? "ativa" : ""}><button type="button" onClick={() => setSel(x.id)}>{x.nome}</button>
              <Botao n="edit" dica={tr("Mudar o nome")} t={16} onClick={() => setNome({ id: x.id, nome: x.nome })} /><Botao n="delete" dica={tr("Excluir assinatura")} t={16} onClick={() => setApaga(x)} /></li>
          ))}</ul>
          {a && <EditorDeTexto key={a.id} inicial={a.html} rotulo={tr("Texto da assinatura")} avisar={avisar} aoMudar={(html) => setAs((l) => l.map((x) => (x.id === a.id ? { ...x, html } : x)))} />}
        </div>
      )}
      <button type="button" className="contorno" onClick={() => setNome({ id: "", nome: "" })}><Icone n="add" />{tr("Criar nova")}</button>
      {as.length > 0 && <div className="assinaturas-padrao">{padrao(tr("Para novos e-mails"), nova, setNova)}{padrao(tr("Para responder ou encaminhar"), resp, setResp)}</div>}
      {mudou && <div className="salvar-assinaturas"><button type="button" className="cheio" disabled={salvando} onClick={async () => { setSalvando(true); await mudarPref({ assinaturas: as, assinaturaNova: nova, assinaturaResposta: resp }); setSalvando(false); avisar(tr("Assinaturas salvas.")); }}>{tr("Salvar alterações")}</button>
        <button type="button" className="texto" onClick={() => { setAs(pref.assinaturas); setNova(pref.assinaturaNova); setResp(pref.assinaturaResposta); setSel(""); }}>{tr("Cancelar")}</button></div>}
      {nome && (
        <Dialogo titulo={nome.id ? tr("Mudar o nome da assinatura") : tr("Dar nome à nova assinatura")} fechar={() => setNome(undefined)}>
          <form onSubmit={(e) => {
            e.preventDefault();
            const n = nome.nome.trim(), id = nome.id || Date.now().toString(36);
            setAs((l) => (nome.id ? l.map((x) => (x.id === id ? { ...x, nome: n } : x)) : [...l, { id, nome: n, html: "" }]));
            if (!nome.id) { setSel(id); if (!as.length) { setNova(id); setResp(id); } }
            setNome(undefined);
          }}>
            <label htmlFor="na">{tr("Nome da assinatura")}</label><div className="campo"><input id="na" autoFocus required maxLength={100} value={nome.nome} onChange={(e) => setNome({ ...nome, nome: e.target.value })} /></div>
            <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setNome(undefined)}>{tr("Cancelar")}</button><button className="cheio">{nome.id ? tr("Salvar") : tr("Criar")}</button></div>
          </form>
        </Dialogo>
      )}
      {apaga && (
        <Dialogo titulo={tr("Excluir assinatura?")} fechar={() => setApaga(undefined)}><p>{tr("Tem certeza de que quer excluir “")}{apaga.nome}”?</p>
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setApaga(undefined)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => { setAs((l) => l.filter((x) => x.id !== apaga.id)); if (nova === apaga.id) setNova(""); if (resp === apaga.id) setResp(""); setApaga(undefined); }}>{tr("Excluir")}</button></div></Dialogo>
      )}
    </section>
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

function Filtros({ pastas, avisar, abrirPainel, versao }: Pick<Props, "pastas" | "avisar" | "abrirPainel" | "versao">) {
  const [fs, setFs] = useState<Filtro[]>();
  const [erro, setErro] = useState("");
  const [apaga, setApaga] = useState<Filtro>();
  const carregar = useCallback(() => { setErro(""); ler<Filtro[]>("/filtros").then(setFs, (e) => setErro(e.message)); }, []);
  useEffect(carregar, [carregar, versao]);
  return (
    <section className="filtros">
      <p className="explica">{tr("Os filtros organizam as mensagens assim que elas chegam, mesmo com o Hmail fechado. O resultado aparece também no Outlook e no celular.")}</p>
      {erro ? <p className="erro">{erro} <button type="button" className="texto" onClick={carregar}>{tr("Tentar de novo")}</button></p> : !fs ? <div className="carregando" aria-label={tr("Carregando")} /> : !fs.length ? <p className="vazio">{tr("Você ainda não tem filtros.")}</p> : (
        <ul>{fs.map((f) => (
          <li key={f.id}>
            <div><p>{tr("Corresponde a:")} <strong>{f.busca}</strong></p><p>{tr("Faz:")} {descrever(f.acoes, pastas).join(", ")}</p></div>
            <span><button type="button" className="texto" onClick={() => abrirPainel({ busca: f.busca, passo: "criterios", filtro: f })}>{tr("Editar")}</button><button type="button" className="texto" onClick={() => setApaga(f)}>{tr("Excluir")}</button></span>
          </li>
        ))}</ul>
      )}
      <button type="button" className="contorno" onClick={() => abrirPainel({ busca: "", passo: "criterios" })}><Icone n="add" />{tr("Criar filtro")}</button>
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
function Avisos({ avisar }: { avisar: (t: string) => void }) {
  const [a, setA] = useState(avisos), aceita = aceitaNotificar();
  const mudar = (m: Partial<typeof a>) => setA(mudarAvisos(m));
  const ligar = async (v: boolean) => {
    if (!v) return mudar({ notificar: false });
    if ((await Notification.requestPermission()) !== "granted") return avisar(tr("O navegador bloqueou as notificações. Libere-as no cadeado ao lado do endereço."));
    mudar({ notificar: true });
    new Notification(tr("Notificações ativadas"), { body: tr("Você será avisado quando chegar um e-mail."), icon: "/hmail-192.png", tag: "hmail-teste" });
  };
  return (
    <fieldset className="opcoes"><legend>{tr("Quando chegar um e-mail")}</legend>
      <label className="opcao"><input type="checkbox" checked={a.notificar && aceita} disabled={!aceita} onChange={(e) => ligar(e.target.checked)} /><span><strong>{tr("Mostrar uma notificação na área de trabalho")}</strong>
        <small>{aceita ? tr("Aparece quando você está em outra aba ou programa.") : window.isSecureContext ? tr("Este navegador não oferece notificações.") : tr("Só funciona com o site em HTTPS.")}</small></span></label>
      <label className="opcao"><input type="checkbox" checked={a.som} onChange={(e) => { mudar({ som: e.target.checked }); if (e.target.checked) tocar(); }} /><span><strong>{tr("Tocar um som")}</strong></span></label>
      <p className="explica">{tr("Vale para este navegador, com o Hmail aberto em alguma aba.")}</p>
    </fieldset>
  );
}
