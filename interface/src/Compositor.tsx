import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { mostraImagens } from "./conteudo";
import { verArquivos } from "./Visor";
import { api, ler, type Anexo, type Corpo, type Falha, type Inicio, type Mensagem, type Preferencias } from "./api";
import { blocoAssinatura, citarEncaminhada, citarResposta, paraEditor, semCitacao, separarCitacao, textoDe, textoParaHTML } from "./citacao";
import { Destinatarios, esquecerPessoas } from "./Destinatarios";
import { atalhoEditor, BarraFormatar, Editor, type EditorApi, type Estado } from "./Editor";
import { EMOJIS } from "./emojis";
import { Programar } from "./Programar";
import { emailValido, Escrita, MAXIMO, useEscrita } from "./escrita";
import { Avatar, Botao, Dialogo, Icone, Menu, TemaLocal } from "./pecas";
import { dataProgramada, tamanho, useCelular } from "./util";

export type Avisar = (t: string, desfazer?: () => Promise<unknown>, mais?: { ms?: number; acao?: { texto: string; ir: () => void } }) => void;
type Resposta = "responder" | "responder-todos" | "encaminhar";

export interface Controle {
  escritas: Escrita[]; pref: Preferencias; eu: string;
  nova: (d?: Partial<Escrita>) => void;
  responder: (modo: Resposta, m: Mensagem, conversa: number) => void;
  rascunho: (mensagem: number, conversa: number, depoisDe?: number) => Promise<void>;
  trocar: (e: Escrita, modo: Resposta, m: Mensagem) => void;
  janela: (e: Escrita, estado?: Escrita["estado"]) => void;
  fechar: (e: Escrita) => void; enviar: (e: Escrita) => Promise<void>; programar: (e: Escrita, quando: Date) => Promise<void>; cancelarProgramada: (mensagem: number) => Promise<void>; descartar: (e: Escrita) => void;
  falhas: Falha[]; falhaVista: (f: Falha, abrir: boolean) => void; conferirFalhas: () => void; enviada: (envio: string) => void; gravarPref: (p: Partial<Preferencias>) => void;
}
export const Escrever = createContext<Controle>(null!);
export const useEscrever = () => useContext(Escrever);

export function useControle({ eu, pref, avisar, gravarPref, individual, conversaAberta }: { eu: string; pref: Preferencias; avisar: Avisar; gravarPref: (p: Partial<Preferencias>) => void; individual: boolean; conversaAberta: number }): Controle {
  const [escritas, setEscritas] = useState<Escrita[]>([]);
  const [falhas, setFalhas] = useState<Falha[]>([]);
  const lista = useRef(escritas);
  lista.current = escritas;
  const enviando = useRef(new Map<string, Escrita>());
  const foram = useRef(new Set<string>()); // saíram antes de a resposta do envio chegar
  const mudar = (f: (es: Escrita[]) => Escrita[]) => { lista.current = f(lista.current); setEscritas(lista.current); };
  const tirar = (e: Escrita) => mudar((es) => es.filter((x) => x !== e));

  const assinar = (e: Escrita, id: string) => {
    const a = pref.assinaturas.find((x) => x.id === id);
    e.assinatura = a?.id ?? "";
    return a ? "<br><br>" + blocoAssinatura(a.html) : "";
  };
  const arrumarJanelas = (e: Escrita) => {
    // Só cabem algumas abertas lado a lado; as mais antigas minimizam.
    const outras = lista.current.filter((x) => !x.dentro && x !== e), abertas = outras.filter((x) => x.estado !== "minimizada");
    let livre = innerWidth - 90 - 576 - outras.reduce((s, x) => s + (x.estado === "minimizada" ? 276 : 576), 0);
    for (const x of abertas) if (livre < 0) { x.mostrar({ estado: "minimizada" }); livre += 300; }
  };
  const por = (e: Escrita) => { if (!e.dentro) arrumarJanelas(e); mudar((es) => (es.includes(e) ? es : [...es, e])); };
  const falhou = (x: unknown) => avisar((x as Error).message);

  const nova = (d: Partial<Escrita> = {}) => {
    const e = new Escrita({ simples: pref.simples, estado: pref.cheia ? "tela-toda" : "normal", de: pref.remetentePadrao, ...d });
    const ass = assinar(e, pref.assinaturaNova);
    e.html = d.html ?? (ass ? "<div><br></div>" + ass.replace(/^<br>/, "") : "");
    if (e.simples) e.texto = d.texto ?? (ass ? "\n\n" + textoDe(ass).trimStart() : "");
    por(e);
  };

  const preparar = async (modo: Resposta, m: Mensagem) => {
    const [i, c] = await Promise.all([api<Inicio>("POST", "/compor", { modo, mensagem: m.id }), ler<Corpo>(`/mensagens/${m.id}/corpo`)]);
    const corpo = c.html.trim() ? paraEditor(c.html, i.cids, mostraImagens(m.id, m.de.email, m.etiquetas.some((x) => x.papel === "spam"), pref.imagens)) : textoParaHTML(c.texto);
    return { i, citacao: (modo === "encaminhar" ? citarEncaminhada : citarResposta)(m, corpo) };
  };
  const vestir = (e: Escrita, modo: Resposta, { i, citacao }: Awaited<ReturnType<typeof preparar>>, proprio: string) => {
    const enc = modo === "encaminhar", campos = { modo, de: i.de, para: i.para, cc: i.cc, cco: i.cco, assunto: i.assunto, respostaA: i.respostaA, referencias: i.referencias, encaminha: i.encaminha, origem: i.origem,
      anexos: i.anexos.map((a, k) => ({ chave: -1 - k - Date.now(), nome: a.nome, tamanho: a.tamanho, feito: 1, anexo: a })), giro: e.giro + 1 };
    Object.assign(e, campos, { html: proprio + (enc ? "<br><br>" + citacao : ""), citacao: enc ? "" : citacao });
    if (e.simples) { e.texto = "\n\n" + textoDe(proprio + citacao).trimStart(); e.citacao = ""; }
  };
  const responder = async (modo: Resposta, m: Mensagem, conversa: number) => {
    const ja = lista.current.find((e) => e.dentro && e.origem === m.id);
    if (ja) return trocar(ja, modo, m);
    try {
      const x = await preparar(modo, m), e = new Escrita({ dentro: conversa, depoisDe: m.id, simples: pref.simples });
      vestir(e, modo, x, "<div><br></div>" + assinar(e, pref.assinaturaResposta).replace(/^<br>/, ""));
      por(e);
    } catch (x) { falhou(x); }
  };
  const trocar = async (e: Escrita, modo: Resposta, m: Mensagem) => {
    if (e.modo === modo) return e.mostrar({ giro: e.giro + 1 });
    try { const x = await preparar(modo, m); vestir(e, modo, x, semCitacao(e.html)); e.mudar({}); } catch (x) { falhou(x); }
  };
  const rascunho = async (mensagem: number, conversa: number, depoisDe = 0) => {
    try {
      const i = await api<Inicio>("POST", "/compor", { modo: "rascunho", mensagem });
      const ja = lista.current.find((e) => e.refs.has(i.ref) || (i.id && e.id === i.id));
      if (ja) { if (!ja.dentro) { ja.mostrar({ estado: ja.estado === "minimizada" ? "normal" : ja.estado }); arrumarJanelas(ja); } return; }
      const [html, citacao] = i.encaminha || i.simples ? [paraEditor(i.html, i.cids, pref.imagens), ""] : separarCitacao(paraEditor(i.html, i.cids, pref.imagens));
      por(new Escrita({ ...i, modo: i.respostaA ? "responder" : i.encaminha ? "encaminhar" : "rascunho", html, citacao, dentro: conversa, depoisDe, estado: pref.cheia ? "tela-toda" : "normal", salvo: "salvo",
        anexos: i.anexos.map((a, k) => ({ chave: -1 - k - Date.now(), nome: a.nome, tamanho: a.tamanho, feito: 1, anexo: a })) }));
    } catch (x) { falhou(x); }
  };
  const fechar = async (e: Escrita) => {
    tirar(e);
    if (e.vazia) { if (e.ref) await e.descartar().catch(falhou); return; }
    if (!e.sujo && !e.subindo) return;
    await Promise.all(e.anexos.map((a) => a.pronto));
    await e.salvar();
    if (e.sujo) { avisar("O rascunho não foi salvo. Confira a conexão."); por(e); }
  };
  const enviar = async (e: Escrita) => {
    tirar(e);
    avisar("Enviando...", undefined, { ms: 600000 });
    try {
      const r = await e.enviar();
      enviando.current.set(r.envio, e);
      if (foram.current.delete(r.envio)) enviada(r.envio);
      esquecerPessoas();
      if (r.segundos > 0) avisar("Mensagem enviada", async () => {
        await api("POST", `/enviar/${r.envio}/desfazer`);
        enviando.current.delete(r.envio);
        e.reviver(false);
        por(e);
        return "Envio desfeito.";
      }, { ms: r.segundos * 1000 });
    } catch (x) { e.giro++; por(e); falhou(x); }
  };
  const programar = async (e: Escrita, quando: Date) => {
    tirar(e);
    avisar("Programando...", undefined, { ms: 600000 });
    try {
      const r = await e.programar(quando);
      esquecerPessoas();
      avisar(`Envio programado para ${dataProgramada(quando)}`, async () => {
        e.renumerar((await api<{ ref: string }>("POST", "/programados/cancelar", { envio: r.envio })).ref);
        e.reviver(false);
        por(e);
        return "Envio cancelado.";
      }, { ms: 12000, acao: { texto: "Ver programados", ir: () => { location.hash = "#programados"; } } });
    } catch (x) { e.giro++; por(e); falhou(x); }
  };
  const cancelarProgramada = async (mensagem: number) => {
    try {
      await api("POST", "/programados/cancelar", { mensagem });
      avisar("Envio cancelado. A mensagem está nos rascunhos.");
      await rascunho(mensagem, 0);
    } catch (x) { falhou(x); }
  };
  const enviada = (envio: string) => {
    const e = enviando.current.get(envio);
    if (!e) { foram.current.add(envio); return; }
    enviando.current.delete(envio);
    const ir = async () => {
      // A cópia em Enviados leva um instante para entrar na lista.
      for (let n = 0; n < 10; n++) {
        try { const { id } = await ler<{ id: number }>(`/localizar?id=${encodeURIComponent(e.id)}&individual=${individual ? 1 : 0}`); if (id) { location.hash = "#enviados/" + id; return; } } catch { /* tenta de novo */ }
        await new Promise((r) => setTimeout(r, 400));
      }
      location.hash = "#enviados";
    };
    avisar("Mensagem enviada", undefined, { acao: { texto: "Ver mensagem", ir } });
  };
  const descartar = async (e: Escrita) => {
    tirar(e);
    const nada = e.vazia;
    try {
      await e.descartar();
      if (!nada) avisar("Rascunho descartado.", async () => { e.reviver(true); por(e); return "O rascunho voltou."; });
    } catch (x) { falhou(x); }
  };
  const conferirFalhas = useCallback(() => { ler<Falha[]>("/falhas").then((fs) => { setFalhas(fs); if (fs.length) enviando.current.clear(); }, () => {}); }, []);
  const falhaVista = (f: Falha, abrir: boolean) => {
    setFalhas((fs) => fs.filter((x) => x.id !== f.id));
    api("DELETE", "/falhas/" + f.id).catch(() => {});
    if (abrir && f.mensagem) (f.programada ? cancelarProgramada : (m: number) => rascunho(m, 0))(f.mensagem);
  };
  useEffect(conferirFalhas, [conferirFalhas]);

  // Sair da conversa fecha (e salva) a resposta que estava aberta dentro dela.
  useEffect(() => { lista.current.filter((e) => e.dentro && e.dentro !== conversaAberta).forEach(fechar); }, [conversaAberta]); // eslint-disable-line
  useEffect(() => {
    const f = (x: BeforeUnloadEvent) => { if (lista.current.some((e) => e.sujo || e.subindo)) { lista.current.forEach((e) => e.salvar()); x.preventDefault(); } };
    addEventListener("beforeunload", f);
    return () => removeEventListener("beforeunload", f);
  }, []);
  return { escritas, pref, eu, nova, responder, rascunho, trocar, fechar, enviar, programar, cancelarProgramada, descartar, falhas, falhaVista, conferirFalhas, enviada, gravarPref,
    janela: (e, estado = "normal") => { e.dentro = 0; e.mostrar({ estado }); arrumarJanelas(e); mudar((es) => [...es]); } };
}

/** As janelas no canto inferior direito. */
export function Janelas() {
  const c = useEscrever();
  return (
    <>
      <div className="janelas">{c.escritas.filter((e) => !e.dentro).map((e) => <Janela key={e.chave} e={e} />)}</div>
      {c.falhas[0] && (
        <Dialogo titulo="A mensagem não foi enviada" fechar={() => c.falhaVista(c.falhas[0], false)}>
          <p>{c.falhas[0].assunto ? <>“{c.falhas[0].assunto}”: </> : ""}{c.falhas[0].erro}.</p>
          {c.falhas[0].mensagem > 0 && <p>Ela continua {c.falhas[0].programada ? "guardada" : "nos rascunhos"}.</p>}
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => c.falhaVista(c.falhas[0], false)}>Fechar</button>
            {c.falhas[0].mensagem > 0 && <button type="button" className="cheio" onClick={() => c.falhaVista(c.falhas[0], true)}>Abrir rascunho</button>}</div>
        </Dialogo>
      )}
    </>
  );
}

function Janela({ e }: { e: Escrita }) {
  useEscrita(e);
  const c = useEscrever(), celular = useCelular();
  const min = e.estado === "minimizada" && !celular, toda = e.estado === "tela-toda" && !celular;
  const [recem, setRecem] = useState(false);
  useEffect(() => { if (e.salvo !== "salvo") return; setRecem(true); const t = setTimeout(() => setRecem(false), 2500); return () => clearTimeout(t); }, [e.salvo]);
  const estado = e.salvo === "salvando" ? "Salvando..." : e.salvo === "erro" ? "Não foi possível salvar" : recem ? "Rascunho salvo" : "";
  return (
    <>
      {toda && <div className="veu-escrita" onPointerDown={() => e.mostrar({ estado: "normal" })} />}
      <TemaLocal value="claro"><section className={`janela ${e.estado}`} data-tema="claro" role="dialog" aria-label={e.titulo}>
        <header onClick={() => !celular && e.mostrar({ estado: min ? "normal" : toda ? "normal" : "minimizada" })}>
          {celular && <Botao n="arrow_back" dica="Salvar e fechar" t={24} onClick={() => c.fechar(e)} />}
          <h2>{e.titulo}{estado && <small className={e.salvo === "erro" ? "erro" : ""} role="status">{estado}</small>}</h2>
          {!celular && <>
            <Botao n="minimize" dica={min ? "Maximizar" : "Minimizar"} t={18} onClick={() => e.mostrar({ estado: min ? "normal" : "minimizada" })} />
            <Botao n={toda ? "close_fullscreen" : "open_in_full"} dica={toda ? "Sair da tela cheia" : "Tela cheia"} t={16} onClick={() => e.mostrar({ estado: toda ? "normal" : "tela-toda" })} />
            <Botao n="close" dica="Salvar e fechar" t={18} onClick={() => c.fechar(e)} />
          </>}
        </header>
        <div className="janela-corpo" hidden={min}><Compositor key={e.giro} e={e} /></div>
      </section></TemaLocal>
    </>
  );
}

const ROTULO: Record<Resposta, [string, string]> = { responder: ["reply", "Responder"], "responder-todos": ["reply_all", "Responder a todos"], encaminhar: ["forward", "Encaminhar"] };

/** A resposta aberta dentro da conversa. */
export function RespostaNaConversa({ e, mensagem, todos }: { e: Escrita; mensagem?: Mensagem; todos: boolean }) {
  useEscrita(e);
  const c = useEscrever(), modo = (e.modo in ROTULO ? e.modo : "responder") as Resposta;
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => { caixa.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [e]);
  return (
    <div className="resposta" ref={caixa}>
      <span className="so-mesa"><Avatar nome={c.pref.nome} email={c.eu} /></span>
      <div className="resposta-caixa">
        <Compositor key={e.giro} e={e} cabeca={
          <Menu botao={(abrir) => <button type="button" className="tipo-resposta" aria-label="Tipo de resposta" onClick={abrir}><Icone n={ROTULO[modo][0]} /><Icone n="arrow_drop_down" t={18} /></button>}>
            {(fechar) => <>
              {mensagem && (Object.keys(ROTULO) as Resposta[]).filter((m) => m !== "responder-todos" || todos).map((m) => <button key={m} type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); c.trocar(e, m, mensagem); }}><Icone n={ROTULO[m][0]} />{ROTULO[m][1]}</button>)}
              <button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); c.janela(e); setTimeout(() => document.getElementById(`assunto-${e.chave}`)?.focus(), 100); }}><Icone n="edit" />Editar assunto</button>
              <button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); c.janela(e); }}><Icone n="open_in_new" />Abrir resposta em uma janela</button>
            </>}
          </Menu>} />
      </div>
    </div>
  );
}

/** De que endereço a mensagem sai. */
function De({ e }: { e: Escrita }) {
  const { pref, eu } = useEscrever(), todos = [{ nome: pref.nome, email: eu }, ...pref.remetentes];
  const atual = todos.find((r) => r.email === e.de) ?? todos[0], texto = (r: { nome: string; email: string }) => (r.nome || pref.nome ? `${r.nome || pref.nome} <${r.email}>` : r.email);
  return (
    <div className="dest-campo dest-de"><label>De</label>
      <Menu botao={(abrir) => <button type="button" className="de-escolha" aria-label={`De: ${texto(atual)}`} onClick={abrir}><span>{texto(atual)}</span><Icone n="arrow_drop_down" t={18} /></button>}>
        {(fechar) => todos.map((r) => <button key={r.email} type="button" role="menuitemradio" aria-checked={r === atual} className="menu-item" onClick={() => { fechar(); e.mudar({ de: r.email }); }}><span className="marca-menu">{r === atual && <Icone n="check" t={18} />}</span>{texto(r)}</button>)}
      </Menu></div>
  );
}

const FALA_DE_ANEXO = /\b(em anexo|(segue|seguem|vai|vão|envio|mando) (em )?(o |a |os |as )?anex\w+|anexei|anexando|anexad[oa]s?|arquivos? anexos?|no anexo|nos anexos)\b/i;
interface Pergunta { titulo: string; texto: string; sim?: string; fazer?: () => void }

function Compositor({ e, cabeca }: { e: Escrita; cabeca?: React.ReactNode }) {
  useEscrita(e);
  const c = useEscrever(), dentro = e.dentro > 0;
  const ed = useRef<EditorApi>(null), arquivos = useRef<HTMLInputElement>(null), fotos = useRef<HTMLInputElement>(null), area = useRef<HTMLDivElement>(null), txt = useRef<HTMLTextAreaElement>(null);
  const [hora, setHora] = useState(false);
  const [formatar, setFormatar] = useState(() => localStorage.getItem("hmail.formatar") === "sim");
  const [estado, setEstado] = useState<Estado>({}), [pergunta, setPergunta] = useState<Pergunta>(), [arrasto, setArrasto] = useState(false), [link, setLink] = useState<{ texto: string; url: string; a?: HTMLAnchorElement; faixa?: Range }>();
  const paraPrimeiro = !e.destinatarios.length;

  useEffect(() => {
    let n: ReturnType<typeof setTimeout>;
    const liga = () => { setArrasto(true); clearTimeout(n); n = setTimeout(() => setArrasto(false), 1200); };
    const f = (x: DragEvent) => { if (x.dataTransfer?.types.includes("Files")) { x.preventDefault(); liga(); } };
    document.addEventListener("dragover", f); document.addEventListener("dragenter", f); document.addEventListener("hmail-arrasto", liga);
    return () => { clearTimeout(n); document.removeEventListener("dragover", f); document.removeEventListener("dragenter", f); document.removeEventListener("hmail-arrasto", liga); };
  }, []);

  const anexar = (fs: File[], noCorpo = false) => {
    if (!fs.length) return;
    if (e.anexos.reduce((s, a) => s + a.tamanho, 0) + fs.reduce((s, f) => s + f.size, 0) > MAXIMO) return setPergunta({ titulo: "Os arquivos são grandes demais", texto: "Os anexos podem somar até 25 MB por mensagem." });
    const imagens = noCorpo && !e.simples ? fs.filter((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type)) : [];
    if (imagens.length) e.subir(imagens, (a: Anexo) => ed.current?.cmd("insertHTML", `<img src="/api/anexos/${a.id}" alt="${a.nome.replace(/["<>&]/g, "")}" data-ajustar=""><br>`));
    e.subir(fs.filter((f) => !imagens.includes(f)));
  };

  const enviar = (ja: "" | "vazia" | "anexo" = "", depois = () => { c.enviar(e); }) => {
    (document.activeElement as HTMLElement | null)?.matches(".dest-campo input") && (document.activeElement as HTMLElement).blur();
    // O campo de destinatários entrega o que estava digitado ao perder o foco.
    setTimeout(() => {
      const nomes = { para: "Para", cc: "Cc", cco: "Cco" } as const;
      if (!e.destinatarios.length) return setPergunta({ titulo: "Erro", texto: "Especifique pelo menos um destinatário." });
      for (const q of ["para", "cc", "cco"] as const) {
        const r = e[q].find((p) => !emailValido(p.email));
        if (r) return setPergunta({ titulo: "Erro", texto: `O endereço “${r.email}” no campo “${nomes[q]}” não foi reconhecido. Verifique se todos os endereços estão no formato correto.` });
      }
      const proprio = e.textoProprio(), erro = e.anexos.find((a) => a.erro);
      if (erro) return setPergunta({ titulo: "Erro", texto: `O arquivo “${erro.nome}” não foi anexado. Remova-o ou anexe de novo.` });
      if (!ja && !e.assunto.trim() && !proprio) return setPergunta({ titulo: "Enviar mesmo assim?", texto: "Enviar esta mensagem sem um assunto ou texto no corpo?", sim: "Enviar", fazer: () => enviar("vazia", depois) });
      if (ja !== "anexo" && !e.anexos.length && FALA_DE_ANEXO.test(proprio + " " + (e.modo === "nova" ? e.assunto : ""))) {
        return setPergunta({ titulo: "Parece que faltou anexar um arquivo", texto: `Você escreveu “${(proprio + " " + e.assunto).match(FALA_DE_ANEXO)![0]}” na mensagem, mas não há arquivos anexados. Enviar mesmo assim?`, sim: "Enviar", fazer: () => enviar("anexo", depois) });
      }
      depois();
    });
  };

  const abrirLink = () => {
    const d = ed.current?.doc(), s = d?.getSelection();
    if (!d || !s) return;
    const faixa = s.rangeCount ? s.getRangeAt(0).cloneRange() : undefined, no = faixa?.startContainer, el = no instanceof (d.defaultView as unknown as typeof globalThis).Element ? no : no?.parentElement;
    const a = el?.closest("a") ?? undefined;
    setLink({ texto: a?.textContent ?? s.toString(), url: a?.getAttribute("href") ?? "", a, faixa });
  };
  const aplicarLink = () => {
    const d = ed.current?.doc();
    if (!link || !d) return;
    let u = link.url.trim();
    if (emailValido(u)) u = "mailto:" + u; else if (!/^(https?:|mailto:|tel:)/i.test(u)) u = "https://" + u;
    if (link.a) { link.a.href = u; if (link.texto.trim()) link.a.textContent = link.texto; ed.current!.trocou(); }
    else {
      ed.current!.foco();
      if (link.faixa) { const s = d.getSelection()!; s.removeAllRanges(); s.addRange(link.faixa); }
      const x = d.createElement("a"); x.href = u; x.textContent = link.texto.trim() || link.url.trim();
      if (link.faixa && !link.faixa.collapsed && link.faixa.toString() === link.texto) ed.current!.cmd("createLink", u); else ed.current!.cmd("insertHTML", x.outerHTML + "&nbsp;");
    }
    setLink(undefined);
  };

  const tecla = (x: KeyboardEvent | React.KeyboardEvent) => {
    const k = x.ctrlKey || x.metaKey, campo = (q: string) => document.dispatchEvent(new CustomEvent("hmail-campo", { detail: { chave: e.chave, campo: q } }));
    if (k && x.key === "Enter") { x.preventDefault(); enviar(); }
    else if (k && !x.shiftKey && x.key.toLowerCase() === "k" && !e.simples) { x.preventDefault(); abrirLink(); }
    else if (k && x.shiftKey && x.key.toLowerCase() === "c") { x.preventDefault(); campo("cc"); }
    else if (k && x.shiftKey && x.key.toLowerCase() === "b") { x.preventDefault(); campo("cco"); }
    else if (x.key === "Escape" && !document.querySelector(".menu-caixa, dialog[open]")) { x.preventDefault(); c.fechar(e); }
  };

  const assinar = (id: string) => {
    const a = c.pref.assinaturas.find((x) => x.id === id);
    e.assinatura = id;
    if (e.simples) {
      const t = e.texto.replace(/\n-- \n[^>]*?(?=\n\n|$)/, "");
      return e.mudar({ texto: a ? `${t}\n-- \n${textoDe(a.html)}` : t });
    }
    const d = ed.current?.doc();
    if (!d) return;
    const velha = d.body.querySelector(":scope > .hmail_signature");
    if (!a) velha?.remove();
    else {
      const t = d.createElement("template"); t.innerHTML = blocoAssinatura(paraEditor(a.html, {}, true));
      if (velha) velha.replaceWith(t.content);
      else { const q = d.body.querySelector(":scope > .hmail_quote"); const g = d.createDocumentFragment(); g.append(d.createElement("br"), t.content); if (q) q.before(g); else d.body.append(g); }
    }
    ed.current!.trocou();
  };
  const alternarSimples = () => {
    if (e.simples) { e.html = textoParaHTML(e.texto); return e.mudar({ simples: false, giro: e.giro + 1 }); }
    const ir = () => { e.texto = textoDe(e.html + e.citacao); e.mudar({ simples: true, citacao: "", giro: e.giro + 1 }); };
    if (/<(b|i|u|strong|em|font|img|ul|ol|table|span style|a )\b/i.test(e.html)) setPergunta({ titulo: "Perder a formatação?", texto: "A conversão em texto simples fará com que a mensagem perca parte da formatação.", sim: "Converter", fazer: ir }); else ir();
  };
  const inicial = useMemo(() => e.html || "<div><br></div>", []); // eslint-disable-line -- a chave "giro" refaz o editor quando preciso

  return (
    <div className={"compositor" + (dentro ? " dentro" : "")} ref={area} onKeyDown={(x) => { if (!x.defaultPrevented) tecla(x); }}>
      <div className="compositor-topo">{cabeca}<Destinatarios e={e} focar={paraPrimeiro} de={c.pref.remetentes.length > 0 && <De e={e} />} />{dentro && <Botao n="open_in_new" dica="Abrir em uma janela" t={18} onClick={() => c.janela(e)} />}</div>
      {!dentro && <input id={`assunto-${e.chave}`} className="assunto-campo" aria-label="Assunto" placeholder="Assunto" maxLength={900} value={e.assunto} onChange={(x) => e.mudar({ assunto: x.target.value })} />}
      <div className="compositor-meio">
        {e.simples
          ? <textarea ref={txt} className="texto-simples" aria-label="Corpo da mensagem" autoFocus={!paraPrimeiro} value={e.texto} onFocus={(x) => { if (!x.target.dataset.foi) { x.target.dataset.foi = "1"; x.target.setSelectionRange(0, 0); } }} onChange={(x) => e.mudar({ texto: x.target.value })} />
          : <Editor ref={ed} inicial={inicial} rotulo="Corpo da mensagem" cresce={dentro} focar={!paraPrimeiro} aoMudar={(h) => { e.html = h; e.tocar(); }} aoTecla={(x) => { if (!atalhoEditor(x, ed.current)) tecla(x); }} aoArquivos={anexar} aoEstado={setEstado} />}
        {e.citacao && !e.simples && (
          <button type="button" className="reticencias" aria-label="Mostrar conteúdo cortado" title="Mostrar conteúdo cortado" onClick={() => { e.html = ed.current!.html() + e.citacao; e.mudar({ citacao: "", giro: e.giro + 1 }); }}><Icone n="more_horiz" t={16} /></button>
        )}
        {e.anexos.length > 0 && (
          <ul className="anexos-escrita">{e.anexos.map((a) => (
            <li key={a.chave} className={a.erro ? "ruim" : ""}>
              {a.anexo ? <a href={"/api/anexos/" + a.anexo.id} onClick={(x) => { if (x.ctrlKey || x.metaKey || x.shiftKey) return; x.preventDefault(); const prontos = e.anexos.filter((y) => y.anexo); verArquivos(prontos.map((y) => ({ url: "/api/anexos/" + y.anexo!.id, nome: y.nome, tipo: y.anexo!.tipo, tamanho: y.tamanho })), prontos.indexOf(a)); }}>{a.nome}</a> : <strong>{a.nome}</strong>}<span>{a.erro ?? `(${tamanho(a.tamanho)})`}</span>
              {!a.anexo && !a.erro && <progress value={a.feito} aria-label={`Enviando ${a.nome}`} />}
              <Botao n="close" dica={`Remover ${a.nome}`} t={16} onClick={() => e.tirar(a)} />
            </li>
          ))}</ul>
        )}
      </div>
      {formatar && !e.simples && <BarraFormatar ed={ed.current} estado={estado} />}
      <footer onMouseDown={(x) => { if (!(x.target as HTMLElement).closest("input, a")) x.preventDefault(); /* o cursor continua no texto */ }}>
        <span className="enviar-dupla"><button type="button" className="cheio enviar" title="Enviar (Ctrl-Enter)" onClick={() => enviar()}>Enviar</button>
          <Menu alinhar="esquerda cima" botao={(abrir) => <button type="button" className="cheio enviar-mais" aria-label="Mais opções de envio" title="Mais opções de envio" onClick={abrir}><Icone n="arrow_drop_down" /></button>}>
            {(fechar) => <button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); enviar("", () => setHora(true)); }}><Icone n="schedule_send" />Programar envio</button>}
          </Menu></span>
        {!e.simples && <Botao n="match_case" dica="Opções de formatação" className={formatar ? "ligado" : ""} onClick={() => { setFormatar(!formatar); localStorage.setItem("hmail.formatar", formatar ? "nao" : "sim"); }} />}
        <Botao n="attach_file" dica="Anexar arquivos" className="clipe-botao" onClick={() => arquivos.current?.click()} />
        {!e.simples && <Botao n="link" dica="Inserir link (Ctrl-K)" onClick={abrirLink} />}
        <Menu alinhar="esquerda cima" botao={(abrir) => <Botao n="mood" dica="Inserir emoji" onClick={abrir} />}>
          {() => <div className="emojis" onMouseDown={(x) => x.preventDefault()}>{EMOJIS.map(([g, l]) => <section key={g} aria-label={g}><h3>{g}</h3><div>{l.split(" ").map((x) => <button key={x} type="button" onClick={() => {
            if (!e.simples) return ed.current?.cmd("insertText", x);
            const t = txt.current!, p = t.selectionStart; e.mudar({ texto: e.texto.slice(0, p) + x + e.texto.slice(t.selectionEnd) }); requestAnimationFrame(() => t.setSelectionRange(p + x.length, p + x.length));
          }}>{x}</button>)}</div></section>)}</div>}
        </Menu>
        {!e.simples && <Botao n="add_photo_alternate" dica="Inserir foto" onClick={() => fotos.current?.click()} />}
        <Menu alinhar="direita cima" botao={(abrir) => <Botao n="ink_pen" dica="Inserir assinatura" onClick={abrir} />}>
          {(fechar) => <>
            <a role="menuitem" className="menu-item" href="#configuracoes/geral" onClick={fechar}>Gerenciar assinaturas</a><hr />
            {[{ id: "", nome: "Sem assinatura" }, ...c.pref.assinaturas].map((a) => <button key={a.id} type="button" role="menuitemradio" aria-checked={e.assinatura === a.id} className="menu-item" onClick={() => { fechar(); assinar(a.id); }}><span className="marca-menu">{e.assinatura === a.id && <Icone n="check" t={18} />}</span>{a.nome}</button>)}
          </>}
        </Menu>
        <Menu alinhar="direita cima" botao={(abrir) => <Botao n="more_vert" dica="Mais opções" onClick={abrir} />}>
          {(fechar) => <>
            {!dentro && <button type="button" role="menuitemcheckbox" aria-checked={c.pref.cheia} className="menu-item so-mesa" onClick={() => { fechar(); c.gravarPref({ cheia: !c.pref.cheia }); e.mostrar({ estado: c.pref.cheia ? "normal" : "tela-toda" }); }}><span className="marca-menu">{c.pref.cheia && <Icone n="check" t={18} />}</span>Tela cheia por padrão</button>}
            <button type="button" role="menuitemcheckbox" aria-checked={e.simples} className="menu-item" onClick={() => { fechar(); alternarSimples(); }}><span className="marca-menu">{e.simples && <Icone n="check" t={18} />}</span>Modo de texto simples</button>
          </>}
        </Menu>
        {dentro && <small className={"salvo" + (e.salvo === "erro" ? " erro" : "")} role="status">{{ "": "", salvando: "Salvando...", salvo: "Rascunho salvo", erro: "Não foi possível salvar" }[e.salvo]}</small>}
        <span className="espaco" />
        <Botao n="delete" dica="Descartar rascunho" onClick={() => c.descartar(e)} />
        <input ref={arquivos} type="file" multiple hidden aria-label="Anexar arquivos" onChange={(x) => { anexar([...(x.target.files ?? [])]); x.target.value = ""; }} />
        <input ref={fotos} type="file" multiple hidden accept="image/png,image/jpeg,image/gif,image/webp" aria-label="Inserir foto" onChange={(x) => { anexar([...(x.target.files ?? [])], true); x.target.value = ""; }} />
      </footer>
      {link && (
        <form className="caixa-link" onSubmit={(x) => { x.preventDefault(); x.stopPropagation(); aplicarLink(); }} onKeyDown={(x) => { if (x.key === "Escape") { x.stopPropagation(); setLink(undefined); } }}>
          <input aria-label="Texto do link" placeholder="Texto" value={link.texto} onChange={(x) => setLink({ ...link, texto: x.target.value })} />
          <input aria-label="Endereço do link" placeholder="Digite ou cole um link" required autoFocus value={link.url} onChange={(x) => setLink({ ...link, url: x.target.value })} />
          <div>{link.a && <button type="button" className="texto" onClick={() => { link.a!.replaceWith(...link.a!.childNodes); ed.current!.trocou(); setLink(undefined); }}>Remover</button>}
            <button type="button" className="texto" onClick={() => setLink(undefined)}>Cancelar</button><button className="texto" disabled={!link.url.trim()}>Aplicar</button></div>
        </form>
      )}
      {arrasto && <div className="solte" onDragOver={(x) => { x.preventDefault(); }} onDrop={(x) => { x.preventDefault(); setArrasto(false); anexar([...x.dataTransfer.files], true); }}><Icone n="attach_file" t={32} />Solte os arquivos aqui</div>}
      {hora && <Programar fechar={() => setHora(false)} programar={(d) => { setHora(false); c.programar(e, d); }} />}
      {pergunta && (
        <Dialogo titulo={pergunta.titulo} fechar={() => setPergunta(undefined)}><p>{pergunta.texto}</p>
          <div className="dialogo-pe">{pergunta.sim && <button type="button" className="texto" onClick={() => setPergunta(undefined)}>Cancelar</button>}
            <button type="button" className="cheio" autoFocus onClick={() => { const f = pergunta.fazer; setPergunta(undefined); f?.(); }}>{pergunta.sim ?? "OK"}</button></div></Dialogo>
      )}
    </div>
  );
}

/** Editor de assinaturas, nas configurações. As imagens ficam dentro da própria assinatura. */
export function EditorAssinatura({ inicial, aoMudar, avisar }: { inicial: string; aoMudar: (h: string) => void; avisar: (t: string) => void }) {
  const ed = useRef<EditorApi>(null), foto = useRef<HTMLInputElement>(null), [estado, setEstado] = useState<Estado>({});
  const por = (fs: File[]) => fs.filter((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type)).forEach((f) => {
    if (f.size > 700 * 1024) return avisar("Use uma imagem de até 700 KB na assinatura.");
    const r = new FileReader();
    r.onload = () => ed.current?.cmd("insertHTML", `<img src="${r.result}" alt="" data-ajustar="">`);
    r.readAsDataURL(f);
  });
  return (
    <TemaLocal value="claro"><div className="editor-assinatura" data-tema="claro">
      <Editor ref={ed} inicial={paraEditor(inicial, {}, true) || "<div><br></div>"} rotulo="Texto da assinatura" aoMudar={aoMudar} aoArquivos={por} aoTecla={(e) => atalhoEditor(e, ed.current)} aoEstado={setEstado} />
      <div className="linha-formatar"><BarraFormatar ed={ed.current} estado={estado} /><Botao n="add_photo_alternate" dica="Inserir imagem" t={18} onClick={() => foto.current?.click()} /></div>
      <input ref={foto} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp" aria-label="Imagem da assinatura" onChange={(x) => { por([...(x.target.files ?? [])]); x.target.value = ""; }} />
    </div></TemaLocal>
  );
}
