import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { abrirPDF, amostra, emPagina, enderecoImagem, ErroArquivo, forma, ler, paginaEmImagem, paraBaixar, pdfjs, PONTO, type Amostra, type Arquivo } from "./arquivos";
import { escapar } from "./citacao";
import { imprimirDocumento } from "./imprimir";
import { Botao, Icone, Menu, tipoDeArquivo } from "./pecas";
import "./visor.css";
import { idioma, tr, local } from "./idioma";

/** O quadradinho colorido com o tipo do arquivo. */
export function Selo({ nome, tipo, t = 24 }: { nome: string; tipo?: string; t?: number }) {
  const [icone, cor] = tipoDeArquivo(nome, tipo);
  return (
    <svg className="selo" width={t} height={t} viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="3.5" fill={cor} />
      {icone === "picture_as_pdf" ? <text x="12" y="15.6" textAnchor="middle" fontSize="9.6" fontWeight="800" fill="#fff" fontFamily={"Roboto Variable, Arial, sans-serif"}>{"PDF"}</text>
        : icone === "image" ? <path d="M4.5 17.5l4-5.4 2.8 3.5 3.6-4.9 4.6 6.8z" fill="#fff" />
        : <svg x="4" y="4" width="16" height="16" color="#fff"><Icone n={icone} t={16} /></svg>}
    </svg>
  );
}

/** A miniatura do cartão: a primeira página, a foto ou, sem nada para mostrar, o ícone. */
export function Miniatura({ a }: { a: Arquivo }) {
  const [m, setM] = useState<Amostra>(), ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let vivo = true;
    const o = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { o.disconnect(); amostra(a).then((x) => { if (vivo) setM(x); }); } }, { rootMargin: "200px" });
    o.observe(ref.current!);
    return () => { vivo = false; o.disconnect(); };
  }, [a.url]); // eslint-disable-line
  return (
    <span className={"anexo-amostra" + (m && "img" in m && forma(a) === "imagem" ? " foto" : "")} ref={ref}>
      {!m ? <Selo nome={a.nome} tipo={a.tipo} t={48} /> : "img" in m ? <img src={m.img} alt="" onError={() => setM(null)} /> : <iframe srcDoc={m.pagina} sandbox="" tabIndex={-1} aria-hidden="true" title="" />}
    </span>
  );
}

let pedir: ((as: Arquivo[], i: number) => void) | undefined;
/** Abre o visualizador em tela cheia nesse arquivo; as setas passam pelos outros. */
export const verArquivos = (as: Arquivo[], i = 0) => pedir?.(as, i);

interface Aberto { as: Arquivo[]; i: number }
const semMarca = () => { if (location.search) history.replaceState(null, "", location.pathname + location.hash); };

export function Visor() {
  const [ab, setAb] = useState<Aberto | null>(null), ultimo = useRef<Aberto>(null), aberto = useRef(false);
  const por = (x: Aberto | null) => { aberto.current = !!x; if (x) ultimo.current = x; setAb(x); };
  useEffect(() => {
    // O botão voltar do navegador (ou do celular) fecha o visualizador.
    semMarca();
    pedir = (as, i) => { history.pushState({ visor: true }, "", "?projector=1" + location.hash); por({ as, i }); };
    const f = () => { if (history.state?.visor) por(ultimo.current); else { por(null); semMarca(); } };
    addEventListener("popstate", f);
    return () => { pedir = undefined; removeEventListener("popstate", f); };
  }, []);
  const fechar = useCallback(() => { if (!aberto.current) return; por(null); if (history.state?.visor) history.back(); }, []);
  const ir = useCallback((i: number) => { const x = ultimo.current!; if (i >= 0 && i < x.as.length) por({ ...x, i }); }, []);
  if (!ab) return null;
  return (
    <dialog className="visor" aria-label={ab.as[ab.i].nome} ref={(d) => { if (d && !d.open) d.showModal(); }} onCancel={(e) => { e.preventDefault(); fechar(); }} onClose={fechar}>
      <Tela key={ab.as[ab.i].url} {...ab} ir={ir} fechar={fechar} />
    </dialog>
  );
}

type Zoom = number | "auto" | "largura" | "pagina";
const DEGRAUS = [0.25, 0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const TECLAS: [string, string][] = [["← / →", tr("Arquivo anterior / próximo")], ["+ / −", tr("Aumentar / diminuir o zoom")], ["0", tr("Tamanho inicial")], [tr("Page Up / Page Down"), tr("Página anterior / próxima")], ["Ctrl P", tr("Imprimir")], ["Ctrl F", tr("Pesquisar no PDF")], ["Esc", tr("Fechar")]];

/** O que cada tipo de arquivo oferece para a barra de cima. */
interface Comandos { imprimir?: () => Promise<void> | void; irPara?: (n: number) => void }
interface Vista { a: Arquivo; zoom: Zoom; aoEscala: (n: number) => void; cmd: RefObject<Comandos>; aoTecla: (e: KeyboardEvent) => void; falhou: (e: unknown) => void }

function Tela({ as, i, ir, fechar }: Aberto & { ir: (i: number) => void; fechar: () => void }) {
  const a = as[i], f = forma(a), tela = useRef<HTMLDivElement>(null), cmd = useRef<Comandos>({});
  const [zoom, setZoom] = useState<Zoom>("auto"), [escala, setEscala] = useState(1), [pagina, setPagina] = useState({ n: 1, total: 0 });
  const [erro, setErro] = useState(""), [ocupado, setOcupado] = useState(""), [painel, setPainel] = useState(true), [procurar, setProcurar] = useState(false), [ajuda, setAjuda] = useState(false), [cheia, setCheia] = useState(false);
  const comZoom = !erro && ["pdf", "imagem", "word", "planilha", "tabela", "texto"].includes(f), imprime = comZoom, porcento = comZoom && f !== "imagem";
  const maior = (s: 1 | -1) => setZoom(f === "imagem" ? Math.min(8, Math.max(0.05, escala * (s > 0 ? 1.25 : 0.8))) : (s > 0 ? DEGRAUS.find((x) => x > escala + 0.01) : DEGRAUS.findLast((x) => x < escala - 0.01)) ?? escala);
  const falhou = useCallback((e: unknown) => { if ((e as Error)?.name !== "AbortError") setErro(e instanceof ErroArquivo ? e.message : tr("Não deu para mostrar este arquivo. Ele pode estar danificado.")); }, []);
  const imprimir = async () => {
    if (!imprime || ocupado) return;
    setOcupado(tr("Preparando a impressão…"));
    try { await cmd.current.imprimir?.(); } catch (e) { falhou(e); } finally { setOcupado(""); }
  };
  const telaCheia = () => { if (document.fullscreenElement) document.exitFullscreen(); else tela.current?.requestFullscreen().catch(() => {}); };
  useEffect(() => { const g = () => setCheia(!!document.fullscreenElement); document.addEventListener("fullscreenchange", g); return () => document.removeEventListener("fullscreenchange", g); }, []);

  const tecla = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase(), alvo = e.target as Element;
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      if (k === "p" && imprime) { e.preventDefault(); imprimir(); } else if (k === "f" && f === "pdf") { e.preventDefault(); setProcurar(true); }
      return;
    }
    if (e.altKey || alvo.closest?.("input, video, audio, .menu-caixa")) return;
    if (e.key === "Escape") { if (alvo.ownerDocument !== document) { e.preventDefault(); fechar(); } return; } // dentro do documento, o dialog não vê o Esc
    const n: Record<string, () => void> = {
      arrowleft: () => ir(i - 1), arrowright: () => ir(i + 1), "+": () => maior(1), "=": () => maior(1), "-": () => maior(-1), "0": () => setZoom("auto"),
      ...(f === "pdf" ? { pageup: () => cmd.current.irPara?.(pagina.n - 1), pagedown: () => cmd.current.irPara?.(pagina.n + 1) } : {}),
    };
    if (n[k] && (comZoom || k.startsWith("arrow"))) { e.preventDefault(); n[k](); }
  };
  const atual = useRef(tecla); atual.current = tecla;
  const aoTecla = useCallback((e: KeyboardEvent) => atual.current(e), []);
  useEffect(() => { document.addEventListener("keydown", aoTecla); return () => document.removeEventListener("keydown", aoTecla); }, [aoTecla]);
  // Ctrl + rolagem amplia o arquivo, e não a página inteira.
  const roda = useRef((_: number) => {}); roda.current = (d) => { if (comZoom) setZoom(Math.min(f === "imagem" ? 8 : 4, Math.max(f === "imagem" ? 0.05 : 0.25, escala * Math.exp(-d / 300)))); };
  useEffect(() => { const t = tela.current!, g = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); roda.current(e.deltaY); } }; t.addEventListener("wheel", g, { passive: false }); return () => t.removeEventListener("wheel", g); }, []);
  // Clicar no escuro, fora do arquivo, fecha.
  const desceu = useRef<EventTarget>(null), fora = (e: React.MouseEvent) => (e.target as Element).hasAttribute("data-fora") && desceu.current === e.target;

  const v: Vista = { a, zoom, aoEscala: setEscala, cmd, aoTecla, falhou };
  const item = (fecha: () => void) => (n: string, t: string, fz: () => void, desligado = false) => <button key={t} type="button" role="menuitem" className="menu-item" disabled={desligado} onClick={() => { fecha(); fz(); }}><Icone n={n} />{t}</button>;
  const menu = (t: string, itens: (it: ReturnType<typeof item>) => React.ReactNode) => <Menu botao={(abrir, on) => <button type="button" className="visor-menu" aria-haspopup="menu" aria-expanded={on} onClick={abrir}>{t}</button>}>{(fecha) => itens(item(fecha))}</Menu>;
  const baixar = () => { const l = document.createElement("a"); l.href = paraBaixar(a); l.download = a.nome; l.click(); };
  return (
    <div className="visor-tela" ref={tela} onPointerDown={(e) => { desceu.current = e.target; }} onClick={(e) => { if (fora(e)) fechar(); }}>
      <header className="visor-topo">
        <Botao n="close" dica={tr("Fechar")} t={24} onClick={fechar} />
        <Selo nome={a.nome} tipo={a.tipo} />
        <div className="visor-nome"><h2 title={a.nome}>{a.nome}</h2>
          <nav aria-label={tr("Menus do arquivo")}>
            {menu(tr("Arquivo"), (it) => <>{it("download", tr("Fazer o download"), baixar)}{it("print", tr("Imprimir"), imprimir, !imprime)}<hr />{it("close", tr("Fechar"), fechar)}</>)}
            {menu(tr("Acessar"), (it) => <>{it("add", tr("Aumentar o zoom"), () => maior(1), !comZoom)}{it("remove", tr("Diminuir o zoom"), () => maior(-1), !comZoom)}{f === "pdf" && it("description", tr("Ajustar à página"), () => setZoom("pagina"))}{f === "pdf" && it("image", painel ? tr("Ocultar as miniaturas") : tr("Mostrar as miniaturas"), () => setPainel(!painel))}{document.fullscreenEnabled && it("fullscreen", tr("Tela cheia"), telaCheia)}</>)}
            {f === "pdf" && menu(tr("Ferramentas"), (it) => it("search", tr("Pesquisar no arquivo"), () => setProcurar(true), !!erro))}
            {menu(tr("Ajuda"), (it) => it("keyboard", tr("Atalhos do teclado"), () => setAjuda(true)))}
          </nav></div>
        {f === "imagem" && !/\.svg$/i.test(a.nome) && <a className="redondo" href={a.url} target="_blank" rel="noreferrer" aria-label={tr("Abrir em outra guia")} data-dica={tr("Abrir em outra guia")}><Icone n="open_in_new" /></a>}
      </header>
      <div className="visor-barra" role="toolbar" aria-label={tr("Ferramentas do arquivo")}>
        {f === "pdf" && pagina.total > 0 && <><Paginas {...pagina} ir={(n) => cmd.current.irPara?.(n)} /><i /></>}
        <a className="redondo" href={paraBaixar(a)} download={a.nome} aria-label={tr("Fazer o download")} data-dica={tr("Fazer o download")}><Icone n="download" /></a>
        {imprime && <Botao n="print" dica={tr("Imprimir")} onClick={imprimir} desligado={!!ocupado} />}
        {document.fullscreenEnabled && <Botao n={cheia ? "fullscreen_exit" : "fullscreen"} dica={cheia ? tr("Sair da tela cheia") : tr("Tela cheia")} t={24} onClick={telaCheia} />}
        {comZoom && <><i /><Botao n="remove" dica={tr("Diminuir o zoom")} onClick={() => maior(-1)} />
          {porcento ? <Menu botao={(abrir) => <button type="button" className="visor-zoom" aria-label={tr`Zoom: ${Math.round(escala * 100)}%`} onClick={abrir}>{Math.round(escala * 100)}%<Icone n="arrow_drop_down" /></button>}>
            {(fecha) => <>{f === "pdf" && ([["largura", tr("Ajustar à largura")], ["pagina", tr("Ajustar à página")]] as [Zoom, string][]).map(([z, t]) => <button key={t} type="button" role="menuitem" className="menu-item" onClick={() => { fecha(); setZoom(z); }}>{t}</button>)}{f === "pdf" && <hr />}
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((z) => <button key={z} type="button" role="menuitem" className="menu-item" onClick={() => { fecha(); setZoom(z); }}>{z * 100}%</button>)}</>}
          </Menu> : <Botao n="youtube_searched_for" dica={tr("Ajustar à tela")} onClick={() => setZoom("auto")} />}
          <Botao n="add" dica={tr("Aumentar o zoom")} onClick={() => maior(1)} /></>}
        {ocupado && <span className="visor-ocupado" role="status">{ocupado}</span>}
      </div>
      <div className="visor-meio">
        {erro ? <SemVista a={a} titulo={erro} />
          : f === "pdf" ? <PDF {...v} pagina={pagina.n} aoPagina={setPagina} painel={painel} mudarPainel={setPainel} procurar={procurar} fecharProcura={() => setProcurar(false)} avisar={setOcupado} />
          : f === "imagem" ? <Imagem {...v} />
          : f === "video" ? <div className="visor-rolagem centro" data-fora=""><video src={a.url} controls autoPlay playsInline onError={() => falhou(0)} /></div>
          : f === "audio" ? <div className="visor-rolagem centro" data-fora=""><audio src={a.url} controls autoPlay onError={() => falhou(0)} /></div>
          : f ? <Documento {...v} />
          : <SemVista a={a} titulo={tr("Nenhuma visualização disponível")} />}
        {i > 0 && <Botao n="chevron_left" dica={tr("Anterior")} className="visor-seta antes" t={28} onClick={() => ir(i - 1)} />}
        {i < as.length - 1 && <Botao n="chevron_right" dica={tr("Próximo")} className="visor-seta depois" t={28} onClick={() => ir(i + 1)} />}
        {ajuda && <div className="visor-ajuda" role="region" aria-label={tr("Atalhos do teclado")}><h3>{tr("Atalhos do teclado")} <Botao n="close" dica={tr("Fechar os atalhos")} t={18} onClick={() => setAjuda(false)} /></h3><dl>{TECLAS.map(([k, t]) => <div key={k}><dt>{k}</dt><dd>{t}</dd></div>)}</dl></div>}
      </div>
    </div>
  );
}

function SemVista({ a, titulo }: { a: Arquivo; titulo: string }) {
  return <div className="visor-rolagem centro" data-fora=""><div className="visor-sem"><Selo nome={a.nome} tipo={a.tipo} t={56} /><p role="alert">{titulo}</p><a className="cheio" href={paraBaixar(a)} download={a.nome}><Icone n="download" />{tr("Fazer o download")}</a></div></div>;
}

function Paginas({ n, total, ir }: { n: number; total: number; ir: (n: number) => void }) {
  const [t, setT] = useState(String(n));
  useEffect(() => setT(String(n)), [n]);
  const vai = () => { const x = Number(t); if (x >= 1 && x <= total) { if (x !== n) ir(x); } else setT(String(n)); };
  return <form className="visor-pagina" onSubmit={(e) => { e.preventDefault(); vai(); }}><label><span>{tr("Página")}</span> <input inputMode="numeric" aria-label={tr("Página")} value={t} size={Math.max(1, String(total).length)} onChange={(e) => setT(e.target.value.replace(/\D/g, ""))} onFocus={(e) => e.target.select()} onBlur={vai} /></label> / {total}</form>;
}

/** A medida da área onde o arquivo aparece. */
function useMedida(ref: RefObject<HTMLElement | null>) {
  const [m, setM] = useState<[number, number]>();
  useLayoutEffect(() => { const e = ref.current!, f = () => setM([e.clientWidth, e.clientHeight]); f(); const o = new ResizeObserver(f); o.observe(e); return () => o.disconnect(); }, []); // eslint-disable-line
  return m;
}
/** Ao mudar o zoom, o que estava no meio da tela continua no meio. */
function useMeio(ref: RefObject<HTMLElement | null>, escala: number) {
  const antes = useRef(escala);
  useLayoutEffect(() => {
    const e = ref.current, r = escala / antes.current;
    antes.current = escala;
    if (!e || r === 1 || !Number.isFinite(r)) return;
    e.scrollTop = (e.scrollTop + e.clientHeight / 2) * r - e.clientHeight / 2;
    e.scrollLeft = e.scrollWidth > e.clientWidth ? (e.scrollLeft + e.clientWidth / 2) * r - e.clientWidth / 2 : 0;
  }, [escala]); // eslint-disable-line
}

function Imagem({ a, zoom, aoEscala, cmd, falhou }: Vista) {
  const caixa = useRef<HTMLDivElement>(null), medida = useMedida(caixa), [src, setSrc] = useState(""), [nat, setNat] = useState<[number, number]>();
  useEffect(() => { const c = new AbortController(); enderecoImagem(a, c.signal).then(setSrc, falhou); return () => c.abort(); }, [a, falhou]);
  const cabe = nat && medida ? Math.min(1, (medida[0] - 32) / nat[0], (medida[1] - 32) / nat[1]) : 1, escala = typeof zoom === "number" ? zoom : cabe;
  useEffect(() => { if (nat) aoEscala(escala); }, [escala, nat, aoEscala]);
  useMeio(caixa, escala);
  cmd.current = { imprimir: () => imprimirDocumento(folha(a.nome, "@page{margin:10mm}body{display:grid;place-items:center;min-height:100vh}img{max-width:100%;max-height:98vh}", `<img src="${escapar(new URL(src, location.href).href)}">`)) };
  // Ampliada, a imagem pode ser arrastada com o mouse.
  const puxar = (e: React.PointerEvent) => {
    const c = caixa.current!;
    if (e.pointerType !== "mouse" || e.button || (c.scrollWidth <= c.clientWidth && c.scrollHeight <= c.clientHeight)) return;
    e.preventDefault();
    const x = e.clientX + c.scrollLeft, y = e.clientY + c.scrollTop, anda = (m: PointerEvent) => c.scrollTo(x - m.clientX, y - m.clientY), solta = () => { removeEventListener("pointermove", anda); removeEventListener("pointerup", solta); };
    addEventListener("pointermove", anda); addEventListener("pointerup", solta);
  };
  return (
    <div className="visor-rolagem centro" ref={caixa} data-fora="">
      {src && <img className={"visor-imagem" + (escala > cabe ? " ampliada" : "")} src={src} alt={a.nome} draggable={false} style={nat ? { width: nat[0] * escala, height: nat[1] * escala } : { opacity: 0 }} onPointerDown={puxar}
        onLoad={(e) => { const i = e.currentTarget; setNat([i.naturalWidth || 800, i.naturalHeight || 600]); }} onError={() => falhou(0)} />}
      {!nat && <div className="carregando" aria-label={tr("Carregando")} />}
    </div>
  );
}

const folha = (nome: string, estilo: string, corpo: string) => `<!doctype html><html lang="${idioma}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${location.origin}/api/ data:; style-src 'unsafe-inline'"><title>${escapar(nome)}</title><style>body{margin:0}img{display:block}${estilo}</style></head><body>${corpo}</body></html>`;

/** Word, planilha e texto: uma página sem scripts, isolada num iframe como o corpo dos e-mails. */
function Documento({ a, zoom, aoEscala, cmd, aoTecla, falhou }: Vista) {
  const [html, setHtml] = useState(""), [cabe, setCabe] = useState(1), [pronto, setPronto] = useState(false), ref = useRef<HTMLIFrameElement>(null), f = forma(a), escala = typeof zoom === "number" ? zoom : cabe;
  useEffect(() => { const c = new AbortController(); ler(a, c.signal).then((d) => emPagina(f, d)).then((h) => { if (!c.signal.aborted) setHtml(h); }, falhou); return () => c.abort(); }, [a, f, falhou]);
  useEffect(() => { const d = ref.current?.contentDocument?.documentElement; if (d && pronto) d.style.zoom = String(escala); aoEscala(escala); }, [escala, pronto, aoEscala]);
  cmd.current = { imprimir: () => imprimirDocumento(html.replace("<head>", `<head><title>${escapar(a.nome)}</title>`)) };
  if (!html) return <div className="visor-rolagem centro"><div className="carregando" aria-label={tr("Carregando")} /></div>;
  return <iframe ref={ref} className="visor-documento" title={a.nome} srcDoc={html} sandbox={"allow-same-origin allow-popups allow-popups-to-escape-sandbox"} onLoad={() => {
    const d = ref.current?.contentDocument;
    if (!d?.body) return;
    d.addEventListener("keydown", aoTecla);
    if (f === "word") setCabe(Math.min(1, Math.max(0.3, d.documentElement.clientWidth / (d.documentElement.scrollWidth + 16))));
    setPronto(true);
  }} />;
}

// ---- PDF ----
interface Achado { n: number; de: number; ate: number }
const igualar = (t: string) => t.replace(/[^\x00-\x7f]/g, (c) => c.normalize("NFD")[0]).toLowerCase(); // eslint-disable-line no-control-regex

function PDF({ a, zoom, aoEscala, cmd, falhou, pagina, aoPagina, painel, mudarPainel, procurar, fecharProcura, avisar }: Vista & { pagina: number; aoPagina: (p: { n: number; total: number }) => void; painel: boolean; mudarPainel: (v: boolean) => void; procurar: boolean; fecharProcura: () => void; avisar: (t: string) => void }) {
  const caixa = useRef<HTMLDivElement>(null), medida = useMedida(caixa), [doc, setDoc] = useState<PDFDocumentProxy>(), [tams, setTams] = useState<[number, number][]>([]);
  const [senha, setSenha] = useState<{ tentar: (s: string) => void; errada: boolean }>();
  useEffect(() => {
    const c = new AbortController();
    let fechar = () => {};
    (async () => {
      const x = await abrirPDF(await ler(a, c.signal), (tentar, errada) => { if (!c.signal.aborted) setSenha({ tentar, errada }); });
      fechar = x.fechar;
      if (c.signal.aborted) return fechar();
      const medir = async (n: number): Promise<[number, number]> => { const v = (await x.doc.getPage(n)).getViewport({ scale: PONTO }); return [v.width, v.height]; };
      const t = [await medir(1)], total = x.doc.numPages;
      while (t.length < total) t.push(t[0]);
      setSenha(undefined); setDoc(x.doc); setTams([...t]); aoPagina({ n: 1, total });
      // As outras páginas podem ter outro tamanho.
      for (let n = 2; n <= Math.min(total, 1000) && !c.signal.aborted; n++) t[n - 1] = await medir(n);
      if (!c.signal.aborted && t.some((y) => y[0] !== t[0][0] || y[1] !== t[0][1])) setTams([...t]);
    })().catch((e) => { if (!c.signal.aborted) falhou(e); });
    return () => { c.abort(); fechar(); };
  }, [a, falhou, aoPagina]);

  const larg = tams[0]?.[0] ?? 1, folga = medida && medida[0] < 700 ? 16 : 64, naLargura = medida ? (medida[0] - folga) / larg : 1;
  const escala = typeof zoom === "number" ? zoom : zoom === "largura" ? naLargura : zoom === "pagina" ? Math.min(naLargura, medida && tams[0] ? (medida[1] - 32) / tams[0][1] : 1) : Math.min(1, naLargura);
  // Uma página deitada no meio não encolhe as outras: só ela se ajusta à largura.
  const daPagina = (t: [number, number]) => (typeof zoom === "number" || !medida ? escala : Math.min(escala, (medida[0] - folga) / t[0]));
  useEffect(() => { if (doc) aoEscala(escala); }, [doc, escala, aoEscala]);
  useMeio(caixa, escala);

  const quadro = (n: number) => caixa.current?.querySelector<HTMLElement>(`[data-pagina="${n}"]`);
  const irPara = useCallback((n: number) => { const q = quadro(n); if (q) caixa.current!.scrollTop = q.offsetTop - 16; }, []);
  const rolou = () => {
    const c = caixa.current!, qs = c.querySelectorAll<HTMLElement>("[data-pagina]"), fim = c.scrollTop + c.clientHeight >= c.scrollHeight - 2 && c.scrollTop > 0;
    let n = 1;
    if (fim) n = qs.length; else for (const q of qs) { if (q.offsetTop > c.scrollTop + c.clientHeight / 3) break; n = Number(q.dataset.pagina); }
    if (n !== pagina && doc) aoPagina({ n, total: doc.numPages });
  };
  cmd.current = { irPara, imprimir: async () => {
    if (!doc) return;
    const fs: string[] = [], [w, h] = tams[0];
    for (let n = 1; n <= doc.numPages; n++) {
      if (!caixa.current) return; // fechou no meio
      if (doc.numPages > 3) avisar(tr`Preparando a página ${n} de ${doc.numPages}…`);
      fs.push(`<div><img src="${await paginaEmImagem(doc, n, tams[n - 1][0] / 96 * 150)}"></div>`);
    }
    await imprimirDocumento(folha(a.nome, `@page{size:${w}px ${h}px;margin:0}div{height:100vh;display:grid;place-items:center;overflow:hidden;break-after:page}div:last-child{break-after:auto}img{max-width:100%;max-height:100vh}`, fs.join("")));
  } };

  // ---- Pesquisa no texto ----
  const textos = useRef<Promise<string[]>>(null), [q, setQ] = useState(""), [achados, setAchados] = useState<Achado[]>([]), [vez, setVez] = useState(0), [passo, setPasso] = useState(0);
  useEffect(() => {
    if (!procurar || !doc) { setAchados([]); return; }
    let vivo = true;
    const t = setTimeout(async () => {
      const alvo = igualar(q.trim());
      textos.current ??= (async () => { const r: string[] = []; for (let n = 1; n <= doc.numPages; n++) r.push(igualar(juntar(await (await doc.getPage(n)).getTextContent()).texto)); return r; })();
      const ts = await textos.current.catch(() => []), r: Achado[] = [];
      if (!vivo) return;
      if (alvo) ts.forEach((x, k) => { for (let p = x.indexOf(alvo); p >= 0 && r.length < 5000; p = x.indexOf(alvo, p + alvo.length)) r.push({ n: k + 1, de: p, ate: p + alvo.length }); });
      setAchados(r); setVez(Math.max(0, r.findIndex((x) => x.n >= pagina))); setPasso((x) => x + 1);
    }, 200);
    return () => { vivo = false; clearTimeout(t); };
  }, [q, procurar, doc]); // eslint-disable-line
  const anda = (d: number) => { if (achados.length) { setVez((vez + d + achados.length) % achados.length); setPasso(passo + 1); } };
  const noAchado = achados[vez];
  useEffect(() => { if (noAchado && !quadro(noAchado.n)?.querySelector("mark.atual")) irPara(noAchado.n); }, [passo]); // eslint-disable-line

  return (
    <>
      {painel && <aside className="visor-painel" aria-label={tr("Miniaturas das páginas")}>
        <span className="visor-aba" title={tr("Miniaturas")}><Icone n="image-fill" t={18} /></span>
        <ol>{doc && tams.map((t, k) => <MiniPagina key={k} doc={doc} n={k + 1} t={t} atual={pagina === k + 1} ir={irPara} />)}</ol>
      </aside>}
      <Botao n={painel ? "left_panel_close" : "left_panel_open"} dica={painel ? tr("Ocultar as miniaturas") : tr("Mostrar as miniaturas")} className="visor-recolher" onClick={() => mudarPainel(!painel)} />
      <div className="visor-rolagem" ref={caixa} onScroll={rolou} data-fora="" tabIndex={0} aria-label={tr("Páginas")}>
        {senha ? <form className="visor-senha" onSubmit={(e) => { e.preventDefault(); const s = new FormData(e.currentTarget).get("senha") as string; if (s) senha.tentar(s); }}>
          <Icone n="key" t={32} /><h3>{tr("Este arquivo tem senha")}</h3><label>{tr("Senha")} <input name="senha" type="password" autoFocus autoComplete="off" /></label>{senha.errada && <p role="alert">{tr("Senha errada. Tente de novo.")}</p>}<button className="cheio">{tr("Abrir")}</button></form>
          : !doc ? <div className="carregando" aria-label={tr("Carregando")} />
          : <div className="visor-paginas" data-fora="" style={{ minWidth: tams.reduce((m, t) => Math.max(m, t[0] * daPagina(t)), 0) }}>{tams.map((t, k) => <Pagina key={k} doc={doc} n={k + 1} w={t[0] * daPagina(t)} h={t[1] * daPagina(t)} s={daPagina(t) * PONTO} ir={irPara} achados={achados} atual={noAchado} passo={passo} />)}</div>}
      </div>
      {procurar && <form className="visor-procurar" role="search" onSubmit={(e) => { e.preventDefault(); anda(1); }} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fecharProcura(); } }}>
        <input type="text" aria-label={tr("Pesquisar no arquivo")} placeholder={tr("Pesquisar no arquivo")} autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
        <span role="status">{q.trim() && tr`${achados.length ? vez + 1 : 0} de ${achados.length.toLocaleString(local)}`}</span>
        <Botao n="chevron_left" dica={tr("Resultado anterior")} onClick={() => anda(-1)} desligado={!achados.length} /><Botao n="chevron_right" dica={tr("Próximo resultado")} onClick={() => anda(1)} desligado={!achados.length} /><Botao n="close" dica={tr("Fechar a pesquisa")} onClick={fecharProcura} />
      </form>}
    </>
  );
}

/** Os pedaços de texto da página numa linha só, e onde cada um começa. */
function juntar(c: { items: object[] }) {
  let texto = "";
  const inicios: number[] = [];
  for (const i of c.items as { str?: string; hasEOL?: boolean }[]) { if (i.str === undefined) continue; inicios.push(texto.length); texto += i.str + (i.hasEOL ? " " : ""); }
  return { texto, inicios };
}

const MiniPagina = memo(function MiniPagina({ doc, n, t, atual, ir }: { doc: PDFDocumentProxy; n: number; t: [number, number]; atual: boolean; ir: (n: number) => void }) {
  const [src, setSrc] = useState(""), ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    let vivo = true, t = 0;
    const o = new IntersectionObserver((es) => {
      clearTimeout(t); // só desenha a que ficou à vista, e não as que passaram voando
      if (es.at(-1)!.isIntersecting) t = window.setTimeout(() => { o.disconnect(); paginaEmImagem(doc, n, 150).then((x) => { if (vivo) setSrc(x); }, () => {}); }, 120);
    }, { root: ref.current!.closest("aside"), rootMargin: "300px 0px" });
    o.observe(ref.current!);
    return () => { vivo = false; clearTimeout(t); o.disconnect(); };
  }, [doc, n]);
  useEffect(() => { if (atual) ref.current?.scrollIntoView({ block: "nearest" }); }, [atual]);
  return <li ref={ref}><span>{n}</span><button type="button" aria-label={tr`Página ${n}`} aria-current={atual ? "page" : undefined} style={{ aspectRatio: `${t[0]} / ${t[1]}` }} onClick={() => ir(n)}>{src && <img src={src} alt="" />}</button></li>;
});

const Pagina = memo(function Pagina({ doc, n, w, h, s, ir, achados, atual, passo }: { doc: PDFDocumentProxy; n: number; w: number; h: number; s: number; ir: (n: number) => void; achados: Achado[]; atual?: Achado; passo: number }) {
  const ref = useRef<HTMLDivElement>(null), [perto, setPerto] = useState(false), [vez, setVez] = useState(0), camada = useRef<{ divs: HTMLElement[]; strs: string[]; inicios: number[] }>(null), rolado = useRef(0);
  useEffect(() => {
    const o = new IntersectionObserver((es) => setPerto(es.at(-1)!.isIntersecting), { root: ref.current!.closest(".visor-rolagem"), rootMargin: "100% 0px" });
    o.observe(ref.current!);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    const q = ref.current!;
    if (!perto) { q.querySelectorAll("canvas").forEach((c) => { c.width = c.height = 0; }); q.replaceChildren(); camada.current = null; return; } // longe da tela não ocupa memória
    let vivo = true, tarefa: RenderTask | undefined;
    const t = setTimeout(async () => {
      try {
        const [m, p] = await Promise.all([pdfjs(), doc.getPage(n)]), v = p.getViewport({ scale: s }), dpr = Math.min(devicePixelRatio || 1, Math.sqrt(16e6 / (v.width * v.height)));
        if (!vivo) return;
        const c = document.createElement("canvas");
        c.width = Math.floor(v.width * dpr); c.height = Math.floor(v.height * dpr);
        tarefa = p.render({ canvas: c, viewport: p.getViewport({ scale: s * dpr }), background: "#fff" });
        await tarefa.promise;
        const texto = await p.getTextContent(), links = await p.getAnnotations();
        if (!vivo) return;
        const d = document.createElement("div");
        d.className = "textLayer";
        const tl = new m.TextLayer({ textContentSource: texto, container: d, viewport: v });
        await tl.render();
        if (!vivo) return;
        q.querySelectorAll("canvas").forEach((x) => { x.width = x.height = 0; });
        q.replaceChildren(c, d);
        for (const l of links) {
          if (l.subtype !== "Link" || (!l.url && !l.dest)) continue;
          const [x1, y1] = v.convertToViewportPoint(l.rect[0], l.rect[1]) as number[], [x2, y2] = v.convertToViewportPoint(l.rect[2], l.rect[3]) as number[], e = document.createElement("a");
          Object.assign(e.style, { left: Math.min(x1, x2) + "px", top: Math.min(y1, y2) + "px", width: Math.abs(x2 - x1) + "px", height: Math.abs(y2 - y1) + "px" });
          e.className = "visor-link";
          if (l.url && /^(https?|mailto|tel):/i.test(l.url)) { e.href = l.url; e.target = "_blank"; e.rel = "noopener noreferrer"; e.title = l.url; }
          else if (l.dest) { e.href = location.hash || "#"; e.onclick = async (ev) => { ev.preventDefault(); const de = typeof l.dest === "string" ? await doc.getDestination(l.dest) : l.dest; if (de?.[0]) ir(typeof de[0] === "number" ? de[0] + 1 : await doc.getPageIndex(de[0]) + 1); }; }
          else continue;
          q.append(e);
        }
        camada.current = { divs: tl.textDivs, strs: tl.textContentItemsStr, inicios: juntar(texto).inicios };
        setVez((x) => x + 1);
      } catch (e) { if (vivo && (e as Error).name !== "RenderingCancelledException") console.warn("página", n, e); }
    }, q.firstChild ? 120 : 30);
    return () => { vivo = false; clearTimeout(t); tarefa?.cancel(); };
  }, [perto, s, doc, n, ir]);
  // Pinta os resultados da pesquisa por cima do texto.
  useEffect(() => {
    const c = camada.current;
    if (!c) return;
    const meus = achados.filter((x) => x.n === n);
    c.divs.forEach((d, k) => {
      const t = c.strs[k], i = c.inicios[k], daqui = meus.filter((x) => x.de < i + t.length && x.ate > i);
      if (!daqui.length) { if (d.querySelector("mark")) d.textContent = t; return; }
      let fim = 0;
      const nos: (string | Node)[] = [];
      for (const x of daqui) { const de = Math.max(0, x.de - i), ate = Math.min(t.length, x.ate - i), m = document.createElement("mark"); m.textContent = t.slice(de, ate); if (x === atual) m.className = "atual"; nos.push(t.slice(fim, de), m); fim = ate; }
      d.replaceChildren(...nos, t.slice(fim));
    });
    const m = ref.current!.querySelector("mark.atual");
    if (m && rolado.current !== passo) { rolado.current = passo; m.scrollIntoView({ block: "center", inline: "nearest" }); }
  }, [achados, atual, passo, vez, n]);
  return <div className="visor-folha" data-pagina={n} role="group" aria-label={tr`Página ${n}`} ref={ref} style={{ width: w, height: h, "--total-scale-factor": s, "--scale-round-x": "1px", "--scale-round-y": "1px" } as React.CSSProperties} />;
});
