import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { api, ErroApi, ler, type Conversa, type Corpo, type Mensagem, type Parte, type Pasta } from "./api";
import { escapar } from "./citacao";
import { RespostaNaConversa, useEscrever } from "./Compositor";
import type { Agir } from "./Caixa";
import { AcoesConversa } from "./ListaConversas";
import { Avatar, Botao, Chip, Icone, Menu, tipoDeArquivo } from "./pecas";
import { lerEnderecos } from "./Destinatarios";
import { dataCompleta, dataLista, dataMensagem, nomeDe, tamanho } from "./util";

interface Props {
  id: number; individual: boolean; filtrar: (cs: Conversa[]) => void; visao: string; voltar: string; eu: string; versao: number; pastas: Pasta[]; agir: Agir; resumo?: Conversa; vizinhas: Conversa[]; link: (id: number) => string;
}

export function Leitura({ id, individual, filtrar, visao, voltar, eu, versao, pastas, agir, resumo, vizinhas, link }: Props) {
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
    return { id, assunto: ms[0].assunto, previa: u.previa, data: u.data, naoLida: ms.some((m) => !m.lida), estrela: ms.some((m) => m.estrela), anexos: ms.some((m) => m.anexos > 0), arquivos: [], rascunhos: ms.filter((m) => m.rascunho).length,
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
  const reais = ms?.filter((m) => !m.rascunho) ?? [], ultima = reais[reais.length - 1];
  const temOutros = (m: Mensagem) => new Set([m.de, ...m.para, ...m.cc].map((p) => p.email).filter((x) => x && x !== eu)).size > 1;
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
  if (erro) return <div className="vazio"><p>{erro}</p><a href={voltar}>Voltar para a lista</a></div>;
  return (
    <article className="leitura">
      <div className="barra">
        <Botao n="arrow_back" dica="Voltar" onClick={() => (location.hash = voltar)} />
        {conversa && ms && <AcoesConversa visao={visao} conversas={[conversa]} pastas={pastas} fazer={fazer} filtrar={() => filtrar([conversa])} />}
        <span className="espaco" />
        <div className="paginas">
          <Botao n="chevron_left" dica="Mais recente" desligado={i <= 0} onClick={() => (location.hash = link(vizinhas[i - 1].id))} />
          <Botao n="chevron_right" dica="Mais antiga" desligado={i < 0 || i >= vizinhas.length - 1} onClick={() => (location.hash = link(vizinhas[i + 1].id))} />
        </div>
      </div>
      <div className="leitura-rolagem">
        <h1>{conversa?.assunto || (conversa ? "(sem assunto)" : "")}{" "}
          <span className="chips">{conversa?.etiquetas.filter((e) => e.papel === "marcador" || e.papel === "entrada").map((e) => (
            <Chip key={e.id} e={e} tirar={visao === "lixeira" || visao === "spam" ? undefined : () => (e.papel === "entrada" ? fazer("arquivar") : fazer("desmarcar", e.id))} />))}</span></h1>
        {visao === "spam" && <p className="alerta">Isto está no spam. Não clique em links nem baixe anexos se não conhecer o remetente.</p>}
        {!ms && <div className="carregando" aria-label="Carregando" />}
        {ms?.map((m) => m.rascunho ? !emEdicao(m) && (
          <button key={m.id} type="button" className="mensagem fechada" onClick={() => c.rascunho(m.id, id, ultima?.id ?? 0)}>
            <Avatar nome={m.de.nome} email={m.de.email} /><span className="fechada-texto"><strong className="rascunho">Rascunho</strong><span className="previa">{m.previa || "(sem texto)"}</span></span><time dateTime={m.data}>{dataLista(m.data)}</time>
          </button>
        ) : <Fragment key={m.id}><UmaMensagem m={m} eu={eu} spam={visao === "spam"} aberta={abertas?.has(m.id) ?? false} todos={temOutros(m)} responder={(modo) => c.responder(modo, m, id)}
          estrela={() => api("POST", "/acoes", { conversas: [m.id], individual: true, acao: m.estrela ? "sem-estrela" : "estrela", visao, marcador: 0 }).catch(() => {})}
          acao={(a) => { api("POST", "/acoes", { conversas: [m.id], individual: true, acao: a, visao, marcador: 0 }).then(() => { if (a === "nao-lida") location.hash = voltar; }, (e) => setErro(e.message)); }} filtrar={() => conversa && filtrar([{ ...conversa, participantes: [{ ...m.de, naoLida: false }], para: m.para }])}
          alternar={() => setAbertas((a) => { const n = new Set(a); if (!n.delete(m.id)) n.add(m.id); return n; })} unica={ms.length === 1} />{resposta(m.id)}</Fragment>)}
        {ms && !ultima && resposta(0)}
        {ultima && !abertasAqui.length && !ms![ms!.length - 1].rascunho && visao !== "lixeira" && (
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

const lista = (ps: { nome: string; email: string }[], eu: string) => ps.map((p) => (p.email === eu ? "mim" : p.nome || p.email)).join(", ");

interface PropsMensagem { todos: boolean; responder: (modo: "responder" | "responder-todos" | "encaminhar") => void; estrela: () => void; acao: (a: string) => void; filtrar: () => void }
function UmaMensagem({ m, eu, aberta, alternar, unica, spam, todos, responder, estrela, acao, filtrar }: PropsMensagem & { m: Mensagem; eu: string; aberta: boolean; alternar: () => void; unica: boolean; spam: boolean }) {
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
      <button type="button" className={"mensagem fechada" + (m.lida ? "" : " nao-lida")} onClick={alternar}>
        <Avatar nome={m.de.nome} email={m.de.email} /><span className="fechada-texto"><strong>{nome}</strong><span className="previa">{m.previa}</span></span>
        {m.anexos > 0 && <Icone n="attach_file" t={18} />}<time dateTime={m.data} title={dataCompleta(m.data)}>{dataLista(m.data)}</time>
      </button>
    );
  }
  return (
    <section className="mensagem" aria-label={`Mensagem de ${nome}`}>
      <Avatar nome={m.de.nome} email={m.de.email} />
      <div className="mensagem-topo" onClick={(e) => { if (!unica && !(e.target as HTMLElement).closest(".menu, button, a")) alternar(); }}>
        <div className="de"><strong>{m.de.nome || m.de.email}</strong>{m.de.nome && <span className="endereco">&lt;{m.de.email}&gt;</span>}</div>
        <time dateTime={m.data} title={dataCompleta(m.data)}><span className="so-mesa">{dataMensagem(m.data)}</span><span className="so-movel">{dataLista(m.data)}</span></time>
        <span className="mensagem-acoes">
          <button type="button" className={"redondo so-mesa estrela" + (m.estrela ? " ligada" : "")} aria-pressed={m.estrela} aria-label={m.estrela ? "Com estrela" : "Sem estrela"} onClick={estrela}><Icone n={m.estrela ? "star-fill" : "star"} /></button>
          <Botao n={padrao === "responder" ? "reply" : "reply_all"} dica={padrao === "responder" ? "Responder" : "Responder a todos"} onClick={() => responder(padrao)} />
          <Menu alinhar="direita" botao={(abrir) => <Botao n="more_vert" dica="Mais" onClick={abrir} />}>
            {(fechar) => {
              const it = (n: string, t: string, f: () => void) => <button key={t} type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); f(); }}><Icone n={n} />{t}</button>;
              return <>{it("reply", "Responder", () => responder("responder"))}{todos && it("reply_all", "Responder a todos", () => responder("responder-todos"))}{it("forward", "Encaminhar", () => responder("encaminhar"))}<hr />
                {it("filter_alt", "Filtrar mensagens assim", filtrar)}{it("delete", "Excluir esta mensagem", () => acao("lixeira"))}{it("mark_email_unread", "Marcar como não lida", () => acao("nao-lida"))}<hr />
                <a role="menuitem" className="menu-item" href={`/api/mensagens/${m.id}/original`} target="_blank" rel="noreferrer" onClick={fechar}><Icone n="code" />Mostrar original</a>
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
        {erro ? <p className="erro">{erro} <button type="button" className="texto" onClick={() => setVez(vez + 1)}>Tentar de novo</button></p>
          : !corpo ? <div className="carregando" aria-label="Carregando" />
          : <><Conteudo id={m.id} corpo={corpo} remetente={m.de.email} spam={spam} /><Anexos id={m.id} partes={corpo.partes.filter((p) => !p.embutida)} /></>}
      </div>
    </section>
  );
}

function Anexos({ id, partes }: { id: number; partes: Parte[] }) {
  if (!partes.length) return null;
  return (
    <div className="anexos">
      <h3>{partes.length === 1 ? "Um anexo" : `${partes.length} anexos`}</h3>
      <ul>{partes.map((p) => {
        const url = `/api/mensagens/${id}/partes/${p.n}`, img = /^image\/(png|jpe?g|gif|webp)$/.test(p.tipo);
        return (
          <li key={p.n}><a href={url + "?baixar=1"} download={p.nome} title={`Baixar ${p.nome}`}>
            <span className="amostra">{img ? <img src={url} alt="" loading="lazy" /> : <span style={{ color: tipoDeArquivo(p.nome)[1] }}><Icone n={tipoDeArquivo(p.nome)[0]} t={44} /></span>}</span>
            <span className="anexo-nome"><span>{p.nome}</span><small>{tamanho(p.tamanho)}</small></span><span className="baixar"><Icone n="download" /></span>
          </a></li>
        );
      })}</ul>
    </div>
  );
}

const permitidos = () => new Set<string>(JSON.parse(localStorage.getItem("hmail.imagens") ?? "[]"));

/**
 * O HTML do e-mail é tratado como hostil, em três camadas: DOMPurify tira o que é ativo;
 * o iframe não tem permissão para rodar scripts nem enviar formulários; e a CSP dele só
 * deixa carregar imagens pelo próprio Hmail. Imagens de fora esperam a pessoa pedir.
 */
function preparar(html: string, id: number, partes: Parte[], imagens: boolean) {
  let bloqueadas = 0;
  const cid = new Map(partes.filter((p) => p.cid).map((p) => [p.cid!, `${location.origin}/api/mensagens/${id}/partes/${p.n}`]));
  const trocar = (u: string): string | null => {
    u = u.trim();
    if (/^cid:/i.test(u)) { let c = u.slice(4); try { c = decodeURIComponent(c); } catch { /* fica como veio */ } return cid.get(c) ?? null; }
    if (/^data:image\/(png|jpe?g|gif|webp);/i.test(u)) return u;
    if (u.startsWith("//")) u = "https:" + u;
    if (/^https?:\/\//i.test(u)) {
      if (imagens) return `${location.origin}/api/imagem?u=${encodeURIComponent(u)}`;
      bloqueadas++;
    }
    return null;
  };
  // "u\\72l(" também é "url(" em CSS. Só letras são decodificadas: decodificar "<" abriria outra brecha.
  const letras = (t: string) => t.replace(/\\(?:0000([46][1-9a-f]|[57][0-9a])\s?|0{0,3}([46][1-9a-f]|[57][0-9a])(?![0-9a-f])\s?|([g-z]))/gi, (_, a, b, l) => l ?? String.fromCharCode(parseInt(a ?? b, 16)));
  const css = (t: string) => letras(t).replace(/@import[^;]*;?/gi, "").replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_, _a, u) => { const n = trocar(u); return n ? `url("${n.replace(/["\\\n]/g, encodeURIComponent)}")` : "none"; });
  const p = DOMPurify();
  p.addHook("uponSanitizeElement", (n, d) => { if (d.tagName === "style" && n.textContent) n.textContent = css(n.textContent); });
  p.addHook("afterSanitizeAttributes", (n) => {
    if (!(n instanceof Element)) return;
    for (const a of ["src", "background", "poster"]) if (n.hasAttribute(a)) { const v = trocar(n.getAttribute(a)!); if (v) n.setAttribute(a, v); else n.removeAttribute(a); }
    if (n.hasAttribute("style")) n.setAttribute("style", css(n.getAttribute("style")!));
    n.removeAttribute("srcset");
    if (n.tagName === "A" || n.tagName === "AREA") {
      const h = n.getAttribute("href") ?? "";
      if (/^(https?:|mailto:|tel:)/i.test(h.trim())) { n.setAttribute("target", "_blank"); n.setAttribute("rel", "noopener noreferrer"); if (!n.getAttribute("title")) n.setAttribute("title", h); }
      else n.removeAttribute("href");
    }
  });
  const limpo = p.sanitize(html, { WHOLE_DOCUMENT: true, FORCE_BODY: false, ADD_TAGS: ["style", "center", "font"], ADD_ATTR: ["target", "background", "bgcolor"],
    FORBID_TAGS: ["form", "input", "button", "select", "textarea", "meta", "link", "base", "iframe", "object", "embed", "svg", "math", "video", "audio", "source", "title"], ALLOW_UNKNOWN_PROTOCOLS: true });
  return { limpo: recolherCitacao(limpo), bloqueadas };
}

/** Como no Gmail, o trecho citado no fim vira "•••". O encaminhado fica à mostra. */
function recolherCitacao(html: string) {
  const d = new DOMParser().parseFromString(html, "text/html");
  const q = [...d.querySelectorAll("div.gmail_quote, div.hmail_quote, blockquote[type=cite]")].find((x) => !x.parentElement?.closest("blockquote, .gmail_quote, .hmail_quote"));
  if (!q || /^\s*-{5,}/.test(q.textContent ?? "")) return html;
  const antes = d.createRange(); antes.setStart(d.body, 0); antes.setEndBefore(q);
  if (!antes.toString().trim() && !antes.cloneContents().querySelector("img")) return html;
  const x = d.createElement("details"), s = d.createElement("summary"); s.title = "Mostrar conteúdo cortado"; s.textContent = "•••";
  q.replaceWith(x); x.append(s, q);
  return d.documentElement.outerHTML;
}

/** Texto puro: links clicáveis e o trecho citado no fim recolhido. */
function textoEmHTML(t: string) {
  const link = (s: string) => escapar(s).replace(/\bhttps?:\/\/[^\s<>]+[^\s<>.,;:!?)\]'"]/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
  const ls = t.replace(/\r\n?/g, "\n").trimEnd().split("\n");
  let f = ls.length;
  while (f > 0 && (/^\s*>/.test(ls[f - 1]) || !ls[f - 1].trim())) f--;
  const temCitacao = ls.slice(f).some((l) => /^\s*>/.test(l));
  if (temCitacao && f > 0 && /(escreveu|wrote):\s*$/.test(ls[f - 1])) f--;
  const cita = temCitacao && f > 0 ? ls.slice(f).join("\n") : "";
  return `<div class="tx">${link((cita ? ls.slice(0, f) : ls).join("\n").trimEnd())}</div>` + (cita ? `<details><summary title="Mostrar o texto citado">•••</summary><div class="tx cit">${link(cita)}</div></details>` : "");
}

function Conteudo({ id, corpo, remetente, spam }: { id: number; corpo: Corpo; remetente: string; spam: boolean }) {
  const [imagens, setImagens] = useState(() => !spam && permitidos().has(remetente));
  const ref = useRef<HTMLIFrameElement>(null);
  const { nova } = useEscrever();
  const { doc, bloqueadas } = useMemo(() => {
    const ehHTML = !!corpo.html.trim();
    const r = ehHTML ? preparar(corpo.html, id, corpo.partes, imagens) : { limpo: textoEmHTML(corpo.texto || "(mensagem sem texto)"), bloqueadas: 0 };
    const o = location.origin;
    const base = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${o}/api/ data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">`
      + `<meta name="referrer" content="no-referrer"><style>html{overflow-y:hidden}body{margin:0;display:flow-root;font:14px/1.5 Roboto,Arial,sans-serif;color:#1f1f1f;overflow-wrap:anywhere}img{max-width:100%}a{color:#3b46c4}.tx{white-space:pre-wrap}.cit{color:#5f6368;border-left:2px solid #c9ccd6;padding-left:10px;margin-top:8px}summary{list-style:none;display:inline-block;margin-top:10px;padding:0 8px;border-radius:7px;background:#e8eaed;font-size:10px;line-height:14px;cursor:pointer}</style>`;
    return { doc: `<!doctype html><html><head><meta charset="utf-8">${base}</head><body>${r.limpo.replace(/<\/?(html|head|body)\b[^>]*>/gi, (t) => {
      // O corpo do e-mail vira um bloco, para manter a cor de fundo e o estilo dele.
      if (/^<body/i.test(t)) return t.replace(/^<body/i, "<div data-corpo");
      return /^<\/body/i.test(t) ? "</div>" : "";
    })}</body></html>`, bloqueadas: r.bloqueadas };
  }, [corpo, imagens, id]);

  const ajustar = () => {
    const d = ref.current?.contentDocument;
    if (!d?.body) return;
    const medir = () => { if (ref.current) ref.current.style.height = Math.ceil(d.body.getBoundingClientRect().height + (d.documentElement.scrollWidth > d.documentElement.clientWidth ? 18 : 2)) + "px"; };
    medir();
    new ResizeObserver(medir).observe(d.body);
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
          <button type="button" className="texto" onClick={() => setImagens(true)}>Exibir agora</button>
          {!spam && remetente && <button type="button" className="texto" onClick={() => { localStorage.setItem("hmail.imagens", JSON.stringify([...permitidos().add(remetente)])); setImagens(true); }}>Sempre exibir de {remetente}</button>}</p>
      )}
      <iframe ref={ref} className="conteudo-email" title="Conteúdo da mensagem" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} onLoad={ajustar} />
    </>
  );
}
