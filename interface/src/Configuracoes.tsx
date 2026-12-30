import { useCallback, useEffect, useState } from "react";
import { api, ler, type Eu, type AcoesFiltro, type Assinatura, type Filtro, type Pasta, type Preferencias } from "./api";
import { EditorAssinatura } from "./Compositor";
import { Botao, Dialogo, Icone } from "./pecas";
import { Perfil } from "./Perfil";
import { aplicarTema, type Tema } from "./tema";
import { aceitaNotificar, avisos, mudarAvisos, tocar } from "./notificar";
import { ConfigCaixa } from "./ConfigCaixa";
import type { Aba } from "./util";
import type { EstadoPainel } from "./Pesquisa";

interface Props { aba: Aba; conta: Eu; verAtalhos: () => void; pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<void>; pastas: Pasta[]; avisar: (t: string) => void; abrirPainel: (e: EstadoPainel) => void; versao: number }

export function Configuracoes({ aba, conta, verAtalhos, pref, mudarPref, pastas, avisar, abrirPainel, versao }: Props) {
  return (
    <div className="config">
      <h1>Configurações</h1>
      <nav className="abas" aria-label="Seções das configurações">
        <a href="#configuracoes/geral" aria-current={aba === "geral" ? "page" : undefined}>Geral</a>
        <a href="#configuracoes/caixa" aria-current={aba === "caixa" ? "page" : undefined}>Caixa de entrada</a>
        <a href="#configuracoes/perfil" aria-current={aba === "perfil" ? "page" : undefined}>Perfil</a>
        <a href="#configuracoes/filtros" aria-current={aba === "filtros" ? "page" : undefined}>Filtros</a>
      </nav>
      {aba === "geral" ? <Geral {...{ verAtalhos, pref, mudarPref, avisar }} /> : aba === "caixa" ? <ConfigCaixa {...{ pref, mudarPref, pastas }} /> : aba === "perfil" ? <Perfil {...{ eu: conta, pref, mudarPref, avisar }} /> : <Filtros {...{ pastas, avisar, abrirPainel, versao }} />}
    </div>
  );
}

function Geral({ verAtalhos, pref, mudarPref, avisar }: Pick<Props, "verAtalhos" | "pref" | "mudarPref" | "avisar">) {
  const [tempo, setTempo] = useState(5); // o que volta ao religar
  const opcoes = <T extends string | boolean>(grupo: string, titulo: string, lista: [T, string, string][], atual: T, mudar: (v: T) => void) => (
    <fieldset className="opcoes">
      <legend>{titulo}</legend>
      {lista.map(([v, t, d]) => <label key={t} className="opcao"><input type="radio" name={grupo} checked={atual === v} onChange={() => mudar(v)} /><span><strong>{t}</strong>{d && <small>{d}</small>}</span></label>)}
    </fieldset>
  );
  return (
    <>
      {opcoes<Tema>("tema", "Tema", [["claro", "Claro", ""], ["escuro", "Escuro", ""], ["auto", "Automático", "Segue o tema do computador ou do celular."]], pref.tema, (v) => { aplicarTema(v); mudarPref({ tema: v }); })}
      <section className="opcoes">
        <h2>Cancelar envio</h2>
        <label className="opcao"><input type="checkbox" checked={pref.desfazer > 0} onChange={(e) => { if (!e.target.checked) setTempo(pref.desfazer); mudarPref({ desfazer: e.target.checked ? tempo : 0 }); }} />
          <span><strong>Dar um tempo para desfazer o envio</strong><small>{pref.desfazer > 0 ? "A mensagem espera alguns segundos antes de sair, e o aviso mostra o botão Desfazer." : "Desativado: a mensagem sai na hora, e não dá para desfazer."}</small></span></label>
        {pref.desfazer > 0 && <label className="em-frase dentro">Tempo para desfazer o envio: <select value={pref.desfazer} onChange={(e) => mudarPref({ desfazer: Number(e.target.value) })}>{[5, 10, 20, 30].map((n) => <option key={n}>{n}</option>)}</select> segundos</label>}
      </section>
      {opcoes("resposta", "Resposta padrão", [[false, "Responder", "O botão de resposta responde só para quem enviou."], [true, "Responder a todos", "O botão de resposta inclui todos os destinatários."]], pref.responderTodos, (v) => mudarPref({ responderTodos: v }))}
      {opcoes("imagens", "Imagens", [[true, "Sempre exibir imagens externas", "Quem enviou pode saber que você abriu a mensagem, mas não vê seu endereço IP: quem busca as imagens é o servidor do Hmail. No spam, elas continuam bloqueadas."], [false, "Perguntar antes de exibir imagens externas", "Cada mensagem mostra os botões “Exibir agora” e “Sempre exibir” para aquele remetente."]], pref.imagens, (v) => mudarPref({ imagens: v }))}
      {opcoes("agrupar", "Lista de mensagens", [[true, "Agrupar por conversa", "As respostas ficam juntas, em uma linha só, como no Gmail."], [false, "Mensagens individuais", "Cada mensagem aparece em sua própria linha. Arquivar, excluir ou marcar vale só para ela."]], pref.agrupar, (v) => mudarPref({ agrupar: v }))}
      <Avisos avisar={avisar} />
      {opcoes("atalhos", "Atalhos do teclado", [[false, "Desativados", ""], [true, "Ativados", "Os mesmos do Gmail: c para escrever, r para responder, e para arquivar..."]], pref.atalhos, (v) => mudarPref({ atalhos: v }))}
      <button type="button" className="texto" onClick={verAtalhos}><Icone n="keyboard" />Ver a lista de atalhos</button>
      <Assinaturas {...{ pref, mudarPref, avisar }} />
    </>
  );
}

function Assinaturas({ pref, mudarPref, avisar }: Pick<Props, "pref" | "mudarPref" | "avisar">) {
  const [as, setAs] = useState<Assinatura[]>(pref.assinaturas), [sel, setSel] = useState(pref.assinaturas[0]?.id ?? "");
  const [nova, setNova] = useState(pref.assinaturaNova), [resp, setResp] = useState(pref.assinaturaResposta);
  const [nome, setNome] = useState<{ id: string; nome: string }>(), [apaga, setApaga] = useState<Assinatura>(), [salvando, setSalvando] = useState(false);
  const mudou = JSON.stringify([as, nova, resp]) !== JSON.stringify([pref.assinaturas, pref.assinaturaNova, pref.assinaturaResposta]), a = as.find((x) => x.id === sel);
  const padrao = (rotulo: string, v: string, f: (v: string) => void) => (
    <label>{rotulo}<span className="campo"><select value={as.some((x) => x.id === v) ? v : ""} onChange={(e) => f(e.target.value)}><option value="">Sem assinatura</option>{as.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></span></label>
  );
  return (
    <section className="opcoes assinaturas">
      <h2>Assinatura</h2>
      {as.length > 0 && (
        <div className="assinaturas-caixa">
          <ul>{as.map((x) => (
            <li key={x.id} className={x.id === sel ? "ativa" : ""}><button type="button" onClick={() => setSel(x.id)}>{x.nome}</button>
              <Botao n="edit" dica="Mudar o nome" t={16} onClick={() => setNome({ id: x.id, nome: x.nome })} /><Botao n="delete" dica="Excluir assinatura" t={16} onClick={() => setApaga(x)} /></li>
          ))}</ul>
          {a && <EditorAssinatura key={a.id} inicial={a.html} avisar={avisar} aoMudar={(html) => setAs((l) => l.map((x) => (x.id === a.id ? { ...x, html } : x)))} />}
        </div>
      )}
      <button type="button" className="contorno" onClick={() => setNome({ id: "", nome: "" })}><Icone n="add" />Criar nova</button>
      {as.length > 0 && <div className="assinaturas-padrao">{padrao("Para novos e-mails", nova, setNova)}{padrao("Para responder ou encaminhar", resp, setResp)}</div>}
      {mudou && <div className="salvar-assinaturas"><button type="button" className="cheio" disabled={salvando} onClick={async () => { setSalvando(true); await mudarPref({ assinaturas: as, assinaturaNova: nova, assinaturaResposta: resp }); setSalvando(false); avisar("Assinaturas salvas."); }}>Salvar alterações</button>
        <button type="button" className="texto" onClick={() => { setAs(pref.assinaturas); setNova(pref.assinaturaNova); setResp(pref.assinaturaResposta); setSel(""); }}>Cancelar</button></div>}
      {nome && (
        <Dialogo titulo={nome.id ? "Mudar o nome da assinatura" : "Dar nome à nova assinatura"} fechar={() => setNome(undefined)}>
          <form onSubmit={(e) => {
            e.preventDefault();
            const n = nome.nome.trim(), id = nome.id || Date.now().toString(36);
            setAs((l) => (nome.id ? l.map((x) => (x.id === id ? { ...x, nome: n } : x)) : [...l, { id, nome: n, html: "" }]));
            if (!nome.id) { setSel(id); if (!as.length) { setNova(id); setResp(id); } }
            setNome(undefined);
          }}>
            <label htmlFor="na">Nome da assinatura</label><div className="campo"><input id="na" autoFocus required maxLength={100} value={nome.nome} onChange={(e) => setNome({ ...nome, nome: e.target.value })} /></div>
            <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setNome(undefined)}>Cancelar</button><button className="cheio">{nome.id ? "Salvar" : "Criar"}</button></div>
          </form>
        </Dialogo>
      )}
      {apaga && (
        <Dialogo titulo="Excluir assinatura?" fechar={() => setApaga(undefined)}><p>Tem certeza de que quer excluir “{apaga.nome}”?</p>
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setApaga(undefined)}>Cancelar</button><button type="button" className="cheio" onClick={() => { setAs((l) => l.filter((x) => x.id !== apaga.id)); if (nova === apaga.id) setNova(""); if (resp === apaga.id) setResp(""); setApaga(undefined); }}>Excluir</button></div></Dialogo>
      )}
    </section>
  );
}

export function descrever(a: AcoesFiltro, pastas: Pasta[]): string[] {
  const r: string[] = [];
  if (a.arquivar) r.push("Pular a Caixa de entrada");
  if (a.lida) r.push("Marcar como lida");
  if (a.estrela) r.push("Marcar com estrela");
  if (a.marcador) r.push(`Aplicar o marcador “${a.marcador}”` + (pastas.length && !pastas.some((p) => p.papel === "marcador" && p.nome === a.marcador) ? " (não existe mais)" : ""));
  if (a.encaminhar) r.push(`Encaminhar para ${a.encaminhar}`);
  if (a.excluir) r.push("Excluir");
  if (a.nuncaSpam) r.push("Nunca enviar para o spam");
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
      <p className="explica">Os filtros organizam as mensagens assim que elas chegam, mesmo com o Hmail fechado. O resultado aparece também no Outlook e no celular.</p>
      {erro ? <p className="erro">{erro} <button type="button" className="texto" onClick={carregar}>Tentar de novo</button></p> : !fs ? <div className="carregando" aria-label="Carregando" /> : !fs.length ? <p className="vazio">Você ainda não tem filtros.</p> : (
        <ul>{fs.map((f) => (
          <li key={f.id}>
            <div><p>Corresponde a: <strong>{f.busca}</strong></p><p>Faz: {descrever(f.acoes, pastas).join(", ")}</p></div>
            <span><button type="button" className="texto" onClick={() => abrirPainel({ busca: f.busca, passo: "criterios", filtro: f })}>Editar</button><button type="button" className="texto" onClick={() => setApaga(f)}>Excluir</button></span>
          </li>
        ))}</ul>
      )}
      <button type="button" className="contorno" onClick={() => abrirPainel({ busca: "", passo: "criterios" })}><Icone n="add" />Criar filtro</button>
      {apaga && (
        <Dialogo titulo="Excluir este filtro?" fechar={() => setApaga(undefined)}>
          <p>As próximas mensagens que correspondem a <strong>{apaga.busca}</strong> deixam de ser organizadas. As que já chegaram ficam como estão.</p>
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setApaga(undefined)}>Cancelar</button>
            <button type="button" className="cheio" onClick={async () => { try { await api("DELETE", "/filtros/" + apaga.id); avisar("Filtro excluído."); } catch (e) { avisar((e as Error).message); } setApaga(undefined); carregar(); }}>Excluir filtro</button></div>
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
    if ((await Notification.requestPermission()) !== "granted") return avisar("O navegador bloqueou as notificações. Libere-as no cadeado ao lado do endereço.");
    mudar({ notificar: true });
    new Notification("Notificações ativadas", { body: "Você será avisado quando chegar um e-mail.", icon: "/hmail-192.png", tag: "hmail-teste" });
  };
  return (
    <fieldset className="opcoes"><legend>Quando chegar um e-mail</legend>
      <label className="opcao"><input type="checkbox" checked={a.notificar && aceita} disabled={!aceita} onChange={(e) => ligar(e.target.checked)} /><span><strong>Mostrar uma notificação na área de trabalho</strong>
        <small>{aceita ? "Aparece quando você está em outra aba ou programa." : window.isSecureContext ? "Este navegador não oferece notificações." : "Só funciona com o site em HTTPS."}</small></span></label>
      <label className="opcao"><input type="checkbox" checked={a.som} onChange={(e) => { mudar({ som: e.target.checked }); if (e.target.checked) tocar(); }} /><span><strong>Tocar um som</strong></span></label>
      <p className="explica">Vale para este navegador, com o Hmail aberto em alguma aba.</p>
    </fieldset>
  );
}
