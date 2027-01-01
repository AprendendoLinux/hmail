import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import type { Preferencias } from "./api";
import type { Avisar } from "./Compositor";
import { NotaDesenho } from "./NotaDesenho";
import { Imagens, marcarItem, NotaEditor } from "./NotaEditor";
import { escolherFotos, Ferramentas, Fichas, porFotos, tentar, useVisual, type Comum } from "./NotaPecas";
import { abrirNova, apagarNota, avisarPor, excluirNota, fecharNota, lerNotas, mudarNota, moverNota, porImagem, useLembretes, useNotas, vazia, type Nota } from "./notas";
import { limpar, semAcento, textoDaNota } from "./notasTexto";
import { Botao, Dialogo, Icone } from "./pecas";
import { tr } from "./idioma";

/** As fixadas e as outras, na ordem da pessoa. */
export const porOrdem = (a: Nota, b: Nota) => b.ordem - a.ordem;

/** Os botões de uma nota que está na lixeira. */
export function NaLixeira({ n, avisar, feito }: { n: Nota; avisar: Avisar; feito?: () => void }) {
  const [certeza, setCerteza] = useState(false);
  return <div className="nt-barra"><Botao n="delete_forever" t={18} dica={tr("Excluir definitivamente")} onClick={() => setCerteza(true)} /><Botao n="restore_from_trash" t={18} dica={tr("Restaurar")} onClick={() => tentar(avisar, async () => { feito?.(); await excluirNota(n.id, false); avisar(tr("Nota restaurada.")); })} />
    {certeza && <Dialogo titulo={tr("Excluir a nota definitivamente?")} fechar={() => setCerteza(false)}><p>{n.pessoas.length > 1 ? tr("Ela some para todas as pessoas que a veem. Não dá para desfazer.") : tr("Não dá para desfazer.")}</p><div className="dialogo-pe"><button type="button" className="texto" autoFocus onClick={() => setCerteza(false)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => { setCerteza(false); feito?.(); tentar(avisar, () => apagarNota(n.id)); }}>{tr("Excluir")}</button></div></Dialogo>}</div>;
}

export interface Selecao { ids: Set<string>; alternar: (id: string) => void }
export function Cartao({ n, c, abrir, sel, arrastar, tecla, selecionavel = true }: { n: Nota; c: Comum; abrir: () => void; sel?: Selecao; arrastar?: { pega: (e: DragEvent) => void; solta: () => void }; tecla?: (e: KeyboardEvent<HTMLElement>) => void; selecionavel?: boolean }) {
  const visual = useVisual(n), escolhida = !!sel?.ids.has(n.id), escolhendo = !!sel?.ids.size, MAX = 8;
  const cheios = n.itens.filter((i) => i.texto.trim()), abertos = c.pref.notas.feitosNoFim ? cheios.filter((i) => !i.feito) : cheios, feitos = cheios.length - abertos.length, clica = () => (escolhendo ? sel!.alternar(n.id) : abrir());
  return (
    <article className={"nt-nota" + visual.className + (escolhida ? " nt-escolhida" : "") + (n.titulo.length + n.texto.length < 60 && !n.lista && !n.imagens.length ? " nt-curta" : "")} style={visual.style} data-nota={n.id} tabIndex={0} aria-label={n.titulo || tr("Nota")} draggable={!!arrastar && !escolhendo} onDragStart={arrastar?.pega} onDragEnd={arrastar?.solta}
      onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === "Enter") { e.preventDefault(); clica(); } else tecla?.(e); }}>
      {sel && selecionavel && <button type="button" role="checkbox" aria-checked={escolhida} className="nt-escolhe" aria-label={tr("Selecionar nota")} data-dica={tr("Selecionar nota")} onClick={() => sel.alternar(n.id)}><Icone n="check_circle-fill" t={24} /></button>}
      <div className="nt-dentro" onClick={(e) => { if (!(e.target as Element).closest("button, a")) clica(); }}>
        <Imagens n={n} c={c} abrir={clica} />
        {n.titulo && <h3>{n.titulo}</h3>}
        {n.lista ? <ul className="nt-previa-lista">{abertos.slice(0, MAX).map((i) => <li key={i.id} className={(i.recuo ? "nt-recuo" : "") + (i.feito ? " nt-feito" : "")}><button type="button" role="checkbox" aria-checked={i.feito} aria-label={i.texto} disabled={!!n.excluida || escolhendo} className="nt-caixa" onClick={() => mudarNota(n.id, { itens: marcarItem(n.itens, i.id, !i.feito) }, true)}><Icone n={i.feito ? "check_box" : "check_box_outline_blank"} t={16} /></button><span>{i.texto}</span></li>)}{abertos.length > MAX && <li className="nt-resto">…</li>}{feitos > 0 && <li className="nt-resto">{feitos === 1 ? tr("+ 1 item concluído") : tr`+ ${feitos} itens concluídos`}</li>}</ul>
          : n.texto && <div className="nt-previa" dangerouslySetInnerHTML={{ __html: limpar(n.texto) }} />}
        {vazia(n) && <p className="nt-vazia">{tr("Nota vazia")}</p>}
      </div>
      <Fichas n={n} c={c} />
      {!n.excluida && !escolhendo && <Botao n={n.fixada ? "keep-fill" : "keep"} className="nt-fixa" dica={n.fixada ? tr("Desafixar nota") : tr("Fixar nota")} onClick={() => mudarNota(n.id, { fixada: !n.fixada })} />}
      {n.excluida ? <NaLixeira n={n} avisar={c.avisar} /> : <Ferramentas ns={[n]} onde="cartao" c={c} caixas={undefined} />}
    </article>
  );
}

let levando: Nota | undefined;
/** Os cartões encaixados em colunas, cada um na mais curta. Arrastar um deles abre espaço entre os outros. */
export function Mural({ ns, c, emLista, abrir, sel, fixo, tecla }: { ns: Nota[]; c: Comum; emLista: boolean; abrir: (n: Nota) => void; sel?: Selecao; fixo?: boolean; tecla?: (n: Nota) => (e: KeyboardEvent<HTMLElement>) => void }) {
  const ref = useRef<HTMLDivElement>(null), [prova, setProva] = useState<string[]>(), ultimo = useRef({ alvo: "", quando: 0 }), vistas = prova ? prova.flatMap((id) => ns.find((n) => n.id === id) ?? []) : ns;
  const arrumar = useRef(() => {}); arrumar.current = () => {
    const d = ref.current, w = d?.clientWidth; if (!d || !w) return;
    const vao = w < 520 ? 8 : 16, n = emLista ? 1 : w < 520 ? 2 : Math.max(1, Math.floor((w + vao) / (240 + vao))), largura = emLista ? Math.min(600, w) : w < 520 ? Math.floor((w - vao) / 2) : Math.min(240, w), sobra = Math.max(0, Math.floor((w - n * (largura + vao) + vao) / 2)), alturas = Array<number>(n).fill(0), fs = [...d.children] as HTMLElement[];
    d.parentElement!.style.setProperty("--nt-sobra", sobra + "px");
    for (const f of fs) f.style.width = largura + "px";
    const hs = fs.map((f) => f.offsetHeight);
    fs.forEach((f, i) => { const k = alturas.indexOf(Math.min(...alturas)); f.style.transform = `translate(${sobra + k * (largura + vao)}px, ${alturas[k]}px)`; alturas[k] += hs[i] + vao; });
    d.style.height = Math.max(0, ...alturas) + "px";
  };
  useLayoutEffect(() => { arrumar.current(); });
  useEffect(() => { const d = ref.current!, o = new ResizeObserver(() => requestAnimationFrame(() => arrumar.current())); o.observe(d); for (const f of d.children) o.observe(f); const t = setTimeout(() => d.classList.add("nt-anima"), 60); return () => { o.disconnect(); clearTimeout(t); }; }, [ns.map((n) => n.id).join()]); // eslint-disable-line
  const sobre = (e: DragEvent) => {
    if (!levando || !ns.some((n) => n.id === levando!.id)) return; e.preventDefault(); e.dataTransfer.dropEffect = "move";
    const alvo = (e.target as Element).closest<HTMLElement>("[data-nota]")?.dataset.nota ?? "", u = ultimo.current;
    if (alvo === levando.id || !alvo) { u.alvo = ""; return; }
    if (alvo === u.alvo || Date.now() - u.quando < 220) return;
    const ids = vistas.map((n) => n.id), de = ids.indexOf(levando.id), para = ids.indexOf(alvo); u.alvo = alvo; u.quando = Date.now(); ids.splice(de, 1); ids.splice(para, 0, levando.id); setProva(ids);
  };
  const largar = () => { const n = levando; levando = undefined; if (n && prova) { const i = prova.indexOf(n.id); if (ns[i]?.id !== n.id) moverNota(n, ns, i); } setProva(undefined); };
  return <div className={"nt-mural" + (emLista ? " nt-em-lista" : "")} ref={ref} onDragOver={fixo ? undefined : sobre} onDrop={(e) => { if (levando) e.preventDefault(); }}>{vistas.map((n) => <div key={n.id} className={prova && levando?.id === n.id ? "nt-levada" : ""}><Cartao n={n} c={c} abrir={() => abrir(n)} sel={sel} tecla={tecla?.(n)} arrastar={fixo ? undefined : { pega: (e) => { levando = n; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", n.titulo || tr("Nota")); }, solta: largar }} /></div>)}</div>;
}

/** O campo de criar: uma nota, uma lista, um desenho ou uma foto. Aberto, é a própria nota. */
export function Criar({ c, nova, setNova, com, botao }: { c: Comum; nova: string; setNova: (id: string) => void; com?: () => [Partial<Nota>, number?, boolean?]; botao: string }) {
  const { notas } = useNotas(), [desenhando, setDesenhando] = useState(""), n = notas?.find((x) => x.id === nova), caixa = useRef<HTMLDivElement>(null);
  const abrir = (x: Partial<Nota> = {}) => { const [y, daConversa, individual] = com?.() ?? [{}]; const id = abrirNova({ ...y, ...x }, daConversa, individual); setNova(id); return id; }, fechar = () => { fecharNota(nova); setNova(""); };
  const f = useRef(fechar); f.current = fechar;
  useEffect(() => { if (!n && nova) setNova(""); }, [n, nova, setNova]);
  useEffect(() => {
    if (!nova || desenhando) return;
    const fora = (e: Event) => { const a = e.target as Element; if (a.isConnected && !caixa.current?.contains(a) && !a.closest("dialog, .aviso-pe, .dica")) f.current(); };
    document.addEventListener("pointerdown", fora); return () => document.removeEventListener("pointerdown", fora);
  }, [nova, desenhando]);
  const foto = () => escolherFotos((fs) => { const id = abrir(); porFotos(id, fs, c.avisar); });
  return (
    <div className="nt-criar" ref={caixa}>{n ? <NotaEditor key={n.id} n={n} c={c} fechar={fechar} botao={botao} /> : <div className="nt-criar-fechado">
      <button type="button" className="nt-criar-abre" onClick={() => abrir()}><Icone n="add" />{tr("Criar uma nota…")}</button>
      <Botao n="check_box" dica={tr("Nova lista")} onClick={() => abrir({ lista: true })} />
      <Botao n="brush" className="nt-so-largo" dica={tr("Nova nota com desenho")} onClick={() => setDesenhando(abrir())} />
      <Botao n="image" className="nt-so-largo" dica={tr("Nova nota com imagem")} onClick={foto} /></div>}
      {desenhando && <NotaDesenho avisar={c.avisar} fechar={() => setDesenhando("")} salvar={(png, d) => porImagem(desenhando, png, d)} />}</div>
  );
}

/** As notas ao lado dos e-mails. */
export default function PainelNotas({ pref, eu, avisar, fechar, conversa, individual, assunto }: { pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<boolean>; eu: string; avisar: Avisar; fechar: () => void; conversa: number; individual: boolean; assunto: string }) {
  const { notas, erro } = useNotas(), lembretes = useLembretes(), [nova, setNova] = useState(""), [aberta, setAberta] = useState(""), [busca, setBusca] = useState<string>(), c: Comum = { pref, eu, avisar, lembretes }, q = semAcento((busca ?? "").trim());
  useEffect(() => avisarPor(avisar), [avisar]);
  const vistas = (notas ?? []).filter((n) => !n.rascunho && !n.excluida && n.id !== nova && (q ? textoDaNota(n).includes(q) : !n.arquivada)).sort(porOrdem), fixas = vistas.filter((n) => n.fixada), outras = vistas.filter((n) => !n.fixada);
  const fecha = (id: string) => { fecharNota(id); setAberta(""); setTimeout(() => document.querySelector<HTMLElement>(`.nt-painel [data-nota="${id}"]`)?.focus(), 30); };
  const lista = (ns: Nota[]) => <div className="nt-pilha">{ns.map((n) => (n.id === aberta ? <NotaEditor key={n.id} n={n} c={c} fechar={() => fecha(n.id)} botao={tr("Concluído")} /> : <Cartao key={n.id} n={n} c={c} abrir={() => { if (aberta) fecharNota(aberta); setAberta(n.id); }} />))}</div>;
  return (
    <aside className="rapidas-painel painel-agenda nt-painel" aria-label={tr("Notas")}>
      <header>{busca === undefined ? <><div><small>Hmail</small><h2>{tr("Notas")}</h2></div><Botao n="search" dica={tr("Pesquisar notas")} onClick={() => setBusca("")} /><a className="redondo" href="#notas" aria-label={tr("Abrir as notas em tela cheia")} data-dica={tr("Abrir as notas em tela cheia")}><Icone n="open_in_new" /></a><Botao n="close" dica={tr("Fechar")} onClick={fechar} /></>
        : <><Botao n="arrow_back" dica={tr("Sair da pesquisa")} onClick={() => setBusca(undefined)} /><input autoFocus className="nt-painel-busca" value={busca} placeholder={tr("Pesquisar notas")} aria-label={tr("Pesquisar notas")} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setBusca(undefined); }} />{busca && <Botao n="close" dica={tr("Limpar pesquisa")} onClick={() => setBusca("")} />}</>}</header>
      <div className="nt-painel-rola">
        {busca === undefined && <Criar c={c} nova={nova} setNova={(id) => { if (id && aberta) { fecharNota(aberta); setAberta(""); } setNova(id); }} botao={tr("Concluído")} com={() => [conversa ? { assunto } : {}, conversa, individual]} />}
        {erro && <p className="faixa-erro">{erro} <button type="button" className="elo" onClick={() => lerNotas()}>{tr("Tentar de novo")}</button></p>}
        {!notas && !erro && <div className="carregando" aria-label={tr("Carregando")} />}
        {notas && !vistas.length && !nova && <div className="nt-nada"><Icone n={q ? "search" : "lightbulb"} t={48} /><p>{q ? tr("Nenhuma nota encontrada.") : tr("Suas notas aparecem aqui.")}</p></div>}
        {fixas.length > 0 && <><h3 className="nt-parte">{tr("Fixadas")}</h3>{lista(fixas)}{outras.length > 0 && <h3 className="nt-parte">{tr("Outras")}</h3>}</>}{lista(outras)}
      </div>
    </aside>
  );
}
