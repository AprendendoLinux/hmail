import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { api, ErroApi, ler, type Conversa, type Corpo, type Mensagem, type Parte, type Pasta } from "./api";
import { apertar, useAtalhos } from "./atalhos";
import { souEu } from "./avatares";
import { corpoLimpo, exibidas, mostraImagens, permitidos } from "./conteudo";
import { imprimir } from "./imprimir";
import { PAPEL_ESCURO, temCores, useEscuro } from "./tema";
import { RespostaNaConversa, useEscrever } from "./Compositor";
import type { Agir, Pergunta } from "./Caixa";
import { AcoesConversa } from "./ListaConversas";
import { Avatar, Botao, Chip, Icone, Menu, tipoDeArquivo } from "./pecas";
import { paraBaixar, type Arquivo } from "./arquivos";
import { Miniatura, Selo, verArquivos } from "./Visor";
import { lerEnderecos } from "./Destinatarios";
import { dataCompleta, dataLista, dataMensagem, dataProgramada, nomeDe, tamanho } from "./util";

interface Props {
  aoLado: boolean; id: number; individual: boolean; filtrar: (cs: Conversa[]) => void; visao: string; voltar: string; eu: string; versao: number; pastas: Pasta[]; agir: Agir; levar: (cs: Conversa[], destino: string) => void; perguntar: (p: Pergunta) => void; resumo?: Conversa; vizinhas: Conversa[]; link: (id: number) => string;
}

export function Leitura({ aoLado, id, individual, filtrar, visao, voltar, eu, versao, pastas, agir, levar, perguntar, resumo, vizinhas, link }: Props) {
  const [ms, setMs] = useState<Mensagem[]>();
  const [abertas, setAbertas] = useState<Set<number>>();
  const [erro, setErro] = useState("");
  const jaLeu = useRef(false), abriu = useRef(false);
  const c = useEscrever();

  useEffect(() => {
    const ab = new AbortController();
    ler<Mensagem[]>(`/conversas/${id}?visao=${encodeURIComponent(visao)}&individual=${individual ? 1 : 0}`, ab.signal).then((x) => {
      setMs(x);
      setErro("");
      setAbertas((a) => a ?? new Set(x.filter((m, i) => !m.lida || i === x.findLastIndex((y) => !y.rascunho)).map((m) => m.id)));
    }, (e) => {
      if (ab.signal.aborted) return;
      if (e instanceof ErroApi && e.status === 404 && ms) location.hash = voltar; // saiu desta lista por outro programa
      else setErro(e.message);
    });
    return () => ab.abort();
  }, [id, visao, versao]); // eslint-disable-line

  const conversa = useMemo<Conversa | undefined>(() => {
    if (!ms?.length) return resumo;
    const etiquetas = ms.flatMap((m) => m.etiquetas).filter((e, i, t) => t.findIndex((x) => x.id === e.id) === i);
    const u = ms[ms.length - 1];
    return { id, assunto: ms[0].assunto, previa: u.previa, data: u.data, naoLida: ms.some((m) => !m.lida), estrela: ms.some((m) => m.estrela), importante: ms.some((m) => m.importante), anexos: ms.some((m) => m.anexos > 0), arquivos: [], rascunhos: ms.filter((m) => m.rascunho).length,
      quantas: ms.length, participantes: ms.map((m) => ({ ...m.de, naoLida: !m.lida })), para: u.para, etiquetas };
  }, [ms, resumo, id]);

  // Abrir a conversa a marca como lida.
  useEffect(() => {
    if (conversa && ms && !jaLeu.current) {
      jaLeu.current = true;
      if (conversa.naoLida) agir([conversa], "lida");
    }
  }, [conversa, ms]); // eslint-disable-line

  const abertasAqui = c.escritas.filter((e) => e.dentro === id);
  const emEdicao = (m: Mensagem) => c.escritas.some((e) => e.refs.has(m.rascunho!));
  // Como no Gmail: um rascunho no fim da conversa já abre pronto para continuar.
  useEffect(() => {
    if (!ms || abriu.current) return;
    abriu.current = true;
    const u = ms[ms.length - 1];
    if (u?.rascunho && !emEdicao(u) && visao !== "lixeira") c.rascunho(u.id, id, ms.findLast((m) => !m.rascunho)?.id ?? 0);
  }, [ms]); // eslint-disable-line
  const reais = ms?.filter((m) => !m.rascunho && !m.programada) ?? [], ultima = reais[reais.length - 1];
  const temOutros = (m: Mensagem) => new Set([m.de, ...m.para, ...m.cc].map((p) => p.email).filter((x) => x && x !== eu && !souEu(x))).size > 1;
  const resposta = (depois: number) => abertasAqui.filter((e) => (reais.some((m) => m.id === e.depoisDe) ? e.depoisDe : ultima?.id ?? 0) === depois).map((e) => {
    const m = ms?.find((x) => x.id === (e.origem || e.depoisDe));
    return <RespostaNaConversa key={e.chave} e={e} mensagem={m} todos={!!m && temOutros(m)} />;
  });

  const i = vizinhas.findIndex((c) => c.id === id);
  const fazer = (acao: string, marcador?: number) => {
    if (!conversa) return;
    agir([conversa], acao, marcador);
    if (acao === "nao-lida") location.hash = voltar;
  };
  const prontas = ms?.filter((m) => !m.rascunho) ?? [];
  const papel = (quais: Mensagem[]) => imprimir(conversa?.assunto ?? "", quais, { nome: c.pref.nome, email: eu }, (m) => mostraImagens(m.id, m.de.email, visao === "spam", c.pref.imagens)).catch((e) => setErro(e.message));
  // Teclado: "n" e "p" andam pelas mensagens da conversa.
  const [foco, setFoco] = useState(-1);
  const focar = (n: number) => { const k = Math.max(0, Math.min(prontas.length - 1, (foco < 0 ? prontas.length - 1 : foco) + n)); setFoco(k); document.getElementById("mensagem-" + prontas[k]?.id)?.scrollIntoView({ block: "nearest" }); };
  const ir = (k: number) => { const x = vizinhas[k]; if (i >= 0 && x) location.hash = link(x.id); };
  const alternarUma = (id: number) => setAbertas((a) => { const n = new Set(a); if (!n.delete(id)) n.add(id); return n; });
  const arquivarE = (n: number) => () => { const x = i >= 0 ? vizinhas[i + n] : undefined; fazer("arquivar"); location.hash = x ? link(x.id) : voltar; };
  const naEntrada = conversa?.etiquetas.some((e) => e.papel === "entrada"), descarte = visao === "lixeira" || visao === "spam";
  useAtalhos({
    u: () => { location.hash = voltar; }, j: () => ir(i + 1), k: () => ir(i - 1), n: () => focar(1), p: () => focar(-1), o: () => { if (prontas[foco]) alternarUma(prontas[foco].id); }, Enter: () => { if (prontas[foco]) alternarUma(prontas[foco].id); },
    ";": () => setAbertas(new Set(prontas.map((m) => m.id))), ":": () => setAbertas(new Set(ultima ? [ultima.id] : [])),
    r: ultima && !descarte ? () => c.responder("responder", ultima, id) : undefined, a: ultima && !descarte ? () => c.responder(temOutros(ultima) ? "responder-todos" : "responder", ultima, id) : undefined, f: ultima && !descarte ? () => c.responder("encaminhar", ultima, id) : undefined,
    e: naEntrada && !descarte ? () => fazer("arquivar") : undefined, "#": () => fazer(descarte ? "definitivo" : "lixeira"), v: () => apertar("Mover para"), "!": !descarte ? () => fazer("spam") : undefined, s: () => fazer(conversa?.estrela ? "sem-estrela" : "estrela"),
    I: () => fazer("lida"), U: () => fazer("nao-lida"), l: () => apertar("Marcadores"), ".": () => apertar("Mais"), "[": naEntrada ? arquivarE(1) : undefined, "]": naEntrada ? arquivarE(-1) : undefined,
  });
  if (erro) return <div className="vazio"><p>{erro}</p><a href={voltar}>Voltar para a lista</a></div>;
  return (
    <article className="leitura">
      <div className="barra">
        <Botao n={aoLado ? "close" : "arrow_back"} dica={aoLado ? "Fechar a conversa" : "Voltar"} onClick={() => (location.hash = voltar)} />
        {conversa && ms && <AcoesConversa visao={visao} conversas={[conversa]} pastas={pastas} fazer={fazer} levar={(d) => levar([conversa], d)} filtrar={() => filtrar([conversa])} />}
        <span className="espaco" />
        <div className="paginas">
          <Botao n="chevron_left" dica="Mais recente" desligado={i <= 0} onClick={() => (location.hash = link(vizinhas[i - 1].id))} />
          <Botao n="chevron_right" dica="Mais antiga" desligado={i < 0 || i >= vizinhas.length - 1} onClick={() => (location.hash = link(vizinhas[i + 1].id))} />
        </div>
      </div>
      <div className="leitura-rolagem">
        {ms && prontas.length > 0 && <span className="imprimir-tudo so-mesa"><Botao n="print" dica="Imprimir tudo" onClick={() => papel(prontas)} /></span>}
        <h1>{conversa?.assunto || (conversa ? "(sem assunto)" : "")}{" "}
          <span className="chips">{conversa?.etiquetas.filter((e) => e.papel === "marcador" || e.papel === "entrada").map((e) => (
            <Chip key={e.id} e={e} tirar={visao === "lixeira" || visao === "spam" ? undefined : () => (e.papel === "entrada" ? fazer("arquivar") : fazer("desmarcar", e.id))} />))}</span></h1>
        {visao === "spam" && <p className="alerta">Isto está no spam. Não clique em links nem baixe anexos se não conhecer o remetente.</p>}
        {!ms && <div className="carregando" aria-label="Carregando" />}
        {ms?.map((m) => m.rascunho ? !emEdicao(m) && (
          <button key={m.id} type="button" className="mensagem fechada" onClick={() => c.rascunho(m.id, id, ultima?.id ?? 0)}>
            <Avatar nome={m.de.nome} email={m.de.email} /><span className="fechada-texto"><strong className="rascunho">Rascunho</strong><span className="previa">{m.previa || "(sem texto)"}</span></span><time dateTime={m.data}>{dataLista(m.data)}</time>
          </button>
        ) : <Fragment key={m.id}><UmaMensagem m={m} focada={prontas[foco]?.id === m.id} imprimir={() => papel([m])} cancelar={() => { c.cancelarProgramada(m.id).then(() => { if (prontas.length === 1) location.hash = voltar; }); }} eu={eu} spam={visao === "spam"} aberta={abertas?.has(m.id) ?? false} todos={temOutros(m)} responder={(modo) => c.responder(modo, m, id)}
          estrela={() => api("POST", "/acoes", { conversas: [m.id], individual: true, acao: m.estrela ? "sem-estrela" : "estrela", visao, marcador: 0 }).catch(() => {})}
          lixeira={descarte} acao={(a) => {
            const mandar = () => { api("POST", "/acoes", { conversas: [m.id], individual: true, acao: a, visao, marcador: 0 }).then(() => { if (a === "nao-lida" || (a === "definitivo" && ms.length === 1)) location.hash = voltar; }, (e) => setErro(e.message)); };
            if (a === "definitivo") perguntar({ titulo: "Excluir definitivamente", botao: "Excluir", texto: `Excluir a mensagem de ${nomeDe(m.de, eu)}? Não dá para desfazer.`, sim: mandar }); else mandar();
          }} filtrar={() => conversa && filtrar([{ ...conversa, participantes: [{ ...m.de, naoLida: false }], para: m.para }])}
          alternar={() => alternarUma(m.id)} unica={ms.length === 1} />{resposta(m.id)}</Fragment>)}
        {ms && !ultima && resposta(0)}
        {ultima && !abertasAqui.length && !ms![ms!.length - 1].rascunho && !ms![ms!.length - 1].programada && visao !== "lixeira" && (
          <div className="pilulas">
            <button type="button" className="contorno" onClick={() => c.responder("responder", ultima, id)}><Icone n="reply" />Responder</button>
            {temOutros(ultima) && <button type="button" className="contorno" onClick={() => c.responder("responder-todos", ultima, id)}><Icone n="reply_all" />Responder a todos</button>}
            <button type="button" className="contorno" onClick={() => c.responder("encaminhar", ultima, id)}><Icone n="forward" />Encaminhar</button>
          </div>
        )}
      </div>
    </article>
  );
}

const lista = (ps: { nome: string; email: string }[], eu: string) => ps.map((p) => (p.email === eu || souEu(p.email) ? "mim" : p.nome || p.email)).join(", ");

interface PropsMensagem { todos: boolean; responder: (modo: "responder" | "responder-todos" | "encaminhar") => void; estrela: () => void; acao: (a: string) => void; filtrar: () => void; imprimir: () => void; cancelar: () => void; focada: boolean }
function UmaMensagem({ m, eu, imprimir, cancelar, focada, aberta, alternar, unica, spam, lixeira, todos, responder, estrela, acao, filtrar }: PropsMensagem & { m: Mensagem; eu: string; aberta: boolean; alternar: () => void; unica: boolean; spam: boolean; lixeira: boolean }) {
  const [corpo, setCorpo] = useState<Corpo>();
  const [erro, setErro] = useState("");
  const [vez, setVez] = useState(0);
  const { pref } = useEscrever(), padrao = todos && pref.responderTodos ? "responder-todos" : "responder";
  useEffect(() => {
    if (!aberta || corpo) return;
    const c = new AbortController();
    setErro("");
    ler<Corpo>(`/mensagens/${m.id}/corpo`, c.signal).then(setCorpo, (e) => { if (!c.signal.aborted) setErro(e.message); });
    return () => c.abort();
  }, [aberta, m.id, vez]); // eslint-disable-line
  const nome = nomeDe(m.de, eu);
  if (!aberta) {
    return (
      <button type="button" id={"mensagem-" + m.id} className={"mensagem fechada" + (m.lida ? "" : " nao-lida") + (focada ? " focada" : "")} onClick={alternar}>
        <Avatar nome={m.de.nome} email={m.de.email} /><span className="fechada-texto"><strong>{nome}</strong><span className="previa">{m.previa}</span></span>
        {m.anexos > 0 && <Icone n="attach_file" t={18} />}<time dateTime={m.data} title={dataCompleta(m.data)}>{dataLista(m.data)}</time>
      </button>
    );
  }
  return (
    <section id={"mensagem-" + m.id} className={"mensagem" + (focada ? " focada" : "")} aria-label={`Mensagem de ${nome}`}>
      <Avatar nome={m.de.nome} email={m.de.email} />
      <div className="mensagem-topo" onClick={(e) => { if (!unica && !(e.target as HTMLElement).closest(".menu, button, a")) alternar(); }}>
        <div className="de"><strong>{m.de.nome || m.de.email}</strong>{m.de.nome && <span className="endereco">&lt;{m.de.email}&gt;</span>}</div>
        <time dateTime={m.data} title={dataCompleta(m.data)}><span className="so-mesa">{dataMensagem(m.data)}</span><span className="so-movel">{dataLista(m.data)}</span></time>
        <span className="mensagem-acoes">
          <button type="button" className={"redondo so-mesa estrela" + (m.estrela ? " ligada" : "")} aria-pressed={m.estrela} aria-label={m.estrela ? "Com estrela" : "Sem estrela"} onClick={estrela}><Icone n={m.estrela ? "star-fill" : "star"} /></button>
          {!m.programada && <Botao n={padrao === "responder" ? "reply" : "reply_all"} dica={padrao === "responder" ? "Responder" : "Responder a todos"} onClick={() => responder(padrao)} />}
          <Menu alinhar="direita" botao={(abrir) => <Botao n="more_vert" dica="Mais" onClick={abrir} />}>
            {(fechar) => {
              const it = (n: string, t: string, f: () => void) => <button key={t} type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); f(); }}><Icone n={n} />{t}</button>;
              return <>{!m.programada && <>{it("reply", "Responder", () => responder("responder"))}{todos && it("reply_all", "Responder a todos", () => responder("responder-todos"))}{it("forward", "Encaminhar", () => responder("encaminhar"))}<hr />
                {it("filter_alt", "Filtrar mensagens assim", filtrar)}</>}{it("print", "Imprimir", imprimir)}{lixeira ? it("delete_forever", "Excluir definitivamente", () => acao("definitivo")) : it("delete", "Excluir esta mensagem", () => acao("lixeira"))}{it("mark_email_unread", "Marcar como não lida", () => acao("nao-lida"))}<hr />
                <a role="menuitem" className="menu-item" href={`/original/${m.id}`} target="_blank" rel="noreferrer" onClick={fechar}><Icone n="code" />Mostrar original</a>
                <a role="menuitem" className="menu-item" href={`/api/mensagens/${m.id}/original?baixar=1`} download onClick={fechar}><Icone n="download" />Baixar mensagem</a></>;
            }}
          </Menu>
        </span>
        <Menu botao={(abrir) => <button type="button" className="para" onClick={abrir}>para {lista(m.para.length ? m.para : [{ nome: "destinatários ocultos", email: "" }], eu)}{m.cc.length > 0 && ", " + lista(m.cc, eu)}<Icone n="arrow_drop_down" t={16} /></button>}>
          {() => <dl className="detalhes">
            <dt>de:</dt><dd><strong>{m.de.nome}</strong> &lt;{m.de.email}&gt;</dd>
            <dt>para:</dt><dd>{m.para.map((p) => p.nome ? `${p.nome} <${p.email}>` : p.email).join(", ") || "destinatários ocultos"}</dd>
            {m.cc.length > 0 && <><dt>cc:</dt><dd>{m.cc.map((p) => p.nome ? `${p.nome} <${p.email}>` : p.email).join(", ")}</dd></>}
            <dt>data:</dt><dd>{dataCompleta(m.data)}</dd><dt>assunto:</dt><dd>{m.assunto}</dd></dl>}
        </Menu>
      </div>
      <div className="mensagem-corpo">
        {m.programada && <p className="programada"><Icone n="schedule_send" /><span>{m.quando ? <>Envio programado para <strong>{dataProgramada(new Date(m.quando))}</strong></> : "A hora marcada passou e esta mensagem não foi enviada."}</span>
          <button type="button" className="texto" onClick={cancelar}>{m.quando ? "Cancelar envio" : "Voltar para os rascunhos"}</button></p>}
        {erro ? <p className="erro">{erro} <button type="button" className="texto" onClick={() => setVez(vez + 1)}>Tentar de novo</button></p>
          : !corpo ? <div className="carregando" aria-label="Carregando" />
          : <><Conteudo id={m.id} corpo={corpo} remetente={m.de.email} spam={spam} /><Anexos id={m.id} partes={corpo.partes.filter((p) => !p.embutida)} /></>}
      </div>
    </section>
  );
}

function Anexos({ id, partes }: { id: number; partes: Parte[] }) {
  if (!partes.length) return null;
  const as = partes.map((p): Arquivo => ({ url: `/api/mensagens/${id}/partes/${p.n}`, nome: p.nome, tipo: p.tipo, tamanho: p.tamanho }));
  return (
    <div className="anexos">
      <h3>{as.length === 1 ? "1 anexo" : `${as.length} anexos`}{as.length > 1 && <a className="redondo" href={`/api/mensagens/${id}/anexos.zip`} download aria-label="Fazer o download de todos os anexos" data-dica="Fazer o download de todos"><Icone n="download" /></a>}</h3>
      <ul>{as.map((a, i) => (
        <li key={a.url} className="anexo">
          <a className="anexo-abrir" href={a.url} title={a.nome} aria-label={`Ver ${a.nome}, ${tamanho(a.tamanho!)}`} onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); verArquivos(as, i); }}>
            <Miniatura a={a} />
            <span className="anexo-sobre"><strong>{a.nome}</strong><small>{tamanho(a.tamanho!)}</small></span>
            <span className="anexo-pe"><Selo nome={a.nome} tipo={a.tipo} /><span>{a.nome}</span></span>
            <svg className="anexo-dobra" width="40" height="20" aria-hidden="true"><path className="sombra" d="M0 20L20 0V20z" /><path d="M20 0H40L20 20z" fill={tipoDeArquivo(a.nome, a.tipo)[1]} /></svg>
          </a>
          <a className="redondo anexo-baixar" href={paraBaixar(a)} download={a.nome} aria-label={`Fazer o download de ${a.nome}`} data-dica="Fazer o download"><Icone n="download" /></a>
        </li>
      ))}</ul>
    </div>
  );
}

function Conteudo({ id, corpo, remetente, spam }: { id: number; corpo: Corpo; remetente: string; spam: boolean }) {
  const { nova, pref } = useEscrever(), [pediu, setImagens] = useState(false), imagens = pediu || mostraImagens(id, remetente, spam, pref.imagens);
  const ref = useRef<HTMLIFrameElement>(null);
  const escuro = useEscuro();
  const { doc, bloqueadas, papel } = useMemo(() => {
    const r = corpoLimpo(corpo, id, imagens), papel = escuro && temCores(corpo.html), noEscuro = escuro && !papel;
    const o = location.origin;
    const base = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${o}/api/ data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">`
      + `<meta name="referrer" content="no-referrer"><style>html{overflow-y:hidden}body{margin:0;display:flow-root;font:14px/1.5 Roboto,Arial,sans-serif;color:#1f1f1f;overflow-wrap:anywhere}img{max-width:100%}a{color:#3b46c4}.tx{white-space:pre-wrap}.cit{color:#5f6368;border-left:2px solid #c9ccd6;padding-left:10px;margin-top:8px}summary{list-style:none;display:inline-block;margin-top:10px;padding:0 8px;border-radius:7px;background:#e8eaed;font-size:10px;line-height:14px;cursor:pointer}${noEscuro ? `html{color-scheme:dark}body{color:${PAPEL_ESCURO.texto}}a{color:#aab2ff}.cit{color:#a3a7b5;border-color:#555a6b}summary{background:#3a3d4b}` : ""}${papel ? "body{padding:14px 16px}" : ""}</style>`;
    return { doc: `<!doctype html><html><head><meta charset="utf-8">${base}</head><body>${r.html}</body></html>`, bloqueadas: r.bloqueadas, papel };
  }, [corpo, imagens, id, escuro]);

  const ajustar = () => {
    const d = ref.current?.contentDocument;
    if (!d?.body) return;
    const medir = () => { if (ref.current) ref.current.style.height = Math.ceil(d.body.getBoundingClientRect().height + (d.documentElement.scrollWidth > d.documentElement.clientWidth ? 18 : 2)) + "px"; };
    medir();
    new ResizeObserver(medir).observe(d.body);
    // Como no Gmail: a imagem que veio dentro da mensagem abre no visualizador, menos se for um link.
    const daqui = new Map(corpo.partes.map((p) => [`${location.origin}/api/mensagens/${id}/partes/${p.n}`, p]));
    const fotos = [...d.querySelectorAll<HTMLImageElement>("img[src]")].filter((i) => daqui.has(i.src) && !i.closest("a[href]"));
    const arquivos = [...new Set(fotos.map((i) => i.src))].map((u): Arquivo => { const p = daqui.get(u)!; return { url: u, nome: p.nome || "imagem", tipo: p.tipo, tamanho: p.tamanho }; });
    for (const i of fotos) {
      const abrir = () => verArquivos(arquivos, arquivos.findIndex((a) => a.url === i.src)), nome = daqui.get(i.src)!.nome;
      i.style.cursor = "pointer"; i.tabIndex = 0; i.setAttribute("role", "button"); i.setAttribute("aria-label", `Ver ${i.alt || nome || "imagem"}`);
      i.addEventListener("click", abrir);
      i.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); abrir(); } });
    }
    // Clicar no texto não pode desligar os atalhos do teclado.
    d.addEventListener("keydown", (e) => { if (!document.dispatchEvent(new KeyboardEvent("keydown", e))) e.preventDefault(); });
    d.addEventListener("click", (e) => {
      const a = (e.target as Element).closest?.('a[href^="mailto:" i]');
      if (!a) return;
      e.preventDefault();
      const u = new URL(a.getAttribute("href")!), l = (t: string) => lerEnderecos(t);
      nova({ para: l(decodeURIComponent(u.pathname)), cc: l(u.searchParams.get("cc") ?? ""), assunto: u.searchParams.get("subject") ?? "" });
    });
  };
  return (
    <>
      {bloqueadas > 0 && (
        <p className="imagens"><Icone n="image" /> As imagens de fora não são exibidas, para o remetente não saber que você abriu.{" "}
          <button type="button" className="texto" onClick={() => { exibidas.add(id); setImagens(true); }}>Exibir agora</button>
          {!spam && remetente && <button type="button" className="texto" onClick={() => { localStorage.setItem("hmail.imagens", JSON.stringify([...permitidos().add(remetente)])); setImagens(true); }}>Sempre exibir de {remetente}</button>}</p>
      )}
      <iframe ref={ref} className={"conteudo-email" + (papel ? " papel" : "")} title="Conteúdo da mensagem" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} onLoad={ajustar} />
    </>
  );
}
