import "./agenda.css";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Preferencias, PrefNotas } from "./api";
import { useAtalhos } from "./atalhos";
import type { Avisar } from "./Compositor";
import { NotaDesenho } from "./NotaDesenho";
import { NotaEditor } from "./NotaEditor";
import { acoes, Ferramentas, tentar, type Comum } from "./NotaPecas";
import { Criar, Mural, NaLixeira, porOrdem } from "./Notas";
import { abrirNova, apagarMarcador, avisarPor, criarMarcador, enviarTudo, esvaziarLixeira, fecharNota, lerNotas, moverNota, mudarMarcador, porImagem, useLembretes, useNotas, type Marcador, type Nota } from "./notas";
import { CORES, linksDe, semAcento, textoDaNota } from "./notasTexto";
import { Avatar, Botao, Dialogo, Icone } from "./pecas";
import { nomesPapel, type Rota } from "./util";
import { local, tr } from "./idioma";

type Filtro = { k: "tipo" | "marcador" | "pessoa" | "cor"; v: string; t: string };
const TIPOS: [string, string, string][] = [["lista", "checklist", tr("Listas")], ["imagem", "image", tr("Imagens")], ["desenho", "brush", tr("Desenhos")], ["lembrete", "notifications", tr("Lembretes")], ["link", "link", tr("Links")]];
const ir = (h: string) => { location.hash = h; };

/** As notas em tela cheia. */
export default function AreaNotas({ rota, pref, mudarPref, eu, avisar, alternar, gaveta, marca, conta, trilho, rodape, veu }: { rota: Extract<Rota, { tela: "notas" }>; pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<boolean>; eu: string; avisar: Avisar; alternar: () => void; gaveta: boolean; marca: ReactNode; conta: ReactNode; trilho: ReactNode; rodape: ReactNode; veu: ReactNode }) {
  const { notas, marcadores, erro } = useNotas(), lembretes = useLembretes(), c: Comum = { pref, eu, avisar, lembretes }, p = pref.notas;
  const [nova, setNova] = useState(""), [aberta, setAberta] = useState(""), [escolhidas, setEscolhidas] = useState<Set<string>>(new Set()), [janela, setJanela] = useState<"" | "marcadores" | "ajustes" | "lixeira">(""), [texto, setTexto] = useState(""), [filtro, setFiltro] = useState<Filtro>(), [girando, setGirando] = useState(false), [desenhando, setDesenhando] = useState(""), busca = useRef<HTMLInputElement>(null);
  const visao = rota.visao, marcador = visao === "marcador" ? marcadores.find((m) => m.id === Number(rota.id)) : undefined, todosMarc = useMemo(() => [...marcadores].sort((a, b) => a.nome.localeCompare(b.nome, local)), [marcadores]);
  useEffect(() => avisarPor(avisar), [avisar]);
  useEffect(() => { setEscolhidas(new Set()); if (visao !== "busca") { setTexto(""); setFiltro(undefined); } }, [visao, rota.id]);
  useEffect(() => { if (!visao && rota.id) setAberta(rota.id); else if (!visao) setAberta(""); }, [visao, rota.id]);
  const daRota = aberta && aberta === rota.id && !visao, n = notas?.find((x) => x.id === aberta);
  useEffect(() => { if (notas && daRota && !n) { avisar(tr("Esta nota não existe mais.")); ir("#notas"); } }, [notas, daRota, n, avisar]);
  const abrir = (x: Nota) => setAberta(x.id), fechar = () => { const id = aberta; fecharNota(id); setAberta(""); if (daRota) ir("#notas"); setTimeout(() => document.querySelector<HTMLElement>(`[data-nota="${id}"]`)?.focus({ preventScroll: true }), 30); };

  const q = semAcento(texto.trim()), passa = (x: Nota) => !filtro || (filtro.k === "cor" ? x.cor === filtro.v : filtro.k === "marcador" ? x.marcadores.includes(Number(filtro.v)) : filtro.k === "pessoa" ? x.pessoas.some((y) => y.email === filtro.v) : filtro.v === "lista" ? x.lista : filtro.v === "imagem" ? x.imagens.some((i) => !i.desenho) : filtro.v === "desenho" ? x.imagens.some((i) => i.desenho) : filtro.v === "lembrete" ? lembretes.has(x.id) : linksDe(x).length > 0);
  const buscando = visao === "busca" && !q && !filtro, vivas = (notas ?? []).filter((x) => !x.rascunho && x.id !== nova);
  const vistas = vivas.filter((x) => (visao === "lixeira" ? x.excluida : !x.excluida && (visao === "arquivo" ? x.arquivada : visao === "lembretes" ? lembretes.has(x.id) : visao === "marcador" ? x.marcadores.includes(Number(rota.id)) : visao === "busca" ? passa(x) && textoDaNota(x).includes(q) : !x.arquivada))).sort(visao === "lixeira" ? (a, b) => b.excluida!.localeCompare(a.excluida!) : visao === "lembretes" ? (a, b) => lembretes.get(a.id)!.vence.localeCompare(lembretes.get(b.id)!.vence) : porOrdem);
  const separa = !visao || visao === "marcador" || visao === "busca", grupos: [string, Nota[]][] = visao === "lembretes" ? [["", vistas]] : [[tr("Fixadas"), separa ? vistas.filter((x) => x.fixada) : []], [tr("Outras"), vistas.filter((x) => !(separa && x.fixada) && !(separa && x.arquivada))], [tr("Arquivadas"), separa ? vistas.filter((x) => x.arquivada) : []]];
  const sel = notas?.filter((x) => escolhidas.has(x.id)) ?? [], limpar = () => setEscolhidas(new Set()), alternarEscolha = (id: string) => setEscolhidas((s) => { const r = new Set(s); if (!r.delete(id)) r.add(id); return r; });
  const criar = (x: Partial<Nota> = {}) => { if (visao && visao !== "marcador") ir("#notas"); setAberta(""); const id = abrirNova({ ...(marcador && { marcadores: [marcador.id] }), ...x }); setNova(id); return id; }, pode = !visao || visao === "marcador" && !!marcador;
  const trocarVista = () => mudarPref({ notas: { ...p, emLista: !p.emLista } });

  // Teclado: o foco anda entre os cartões, e as letras valem para o que está com o foco ou para as selecionadas.
  const cartoes = () => [...document.querySelectorAll<HTMLElement>(".nt-tela [data-nota]")], focada = () => { const id = (document.activeElement as HTMLElement | null)?.dataset?.nota; return notas?.find((x) => x.id === id); };
  const andar = (d: number) => () => { const cs = cartoes(), i = cs.indexOf(document.activeElement as HTMLElement); const e = cs[i < 0 ? 0 : Math.max(0, Math.min(cs.length - 1, i + d))]; e?.focus(); e?.scrollIntoView({ block: "nearest" }); };
  const levar = (d: number) => () => { const x = focada(), g = grupos.find(([, ns]) => x && ns.includes(x))?.[1]; if (!x || !g || visao === "lembretes" || visao === "lixeira") return; const i = g.indexOf(x) + d; if (i >= 0 && i < g.length) { moverNota(x, g, i); setTimeout(() => document.querySelector<HTMLElement>(`[data-nota="${x.id}"]`)?.focus(), 30); } };
  const com = (f: (a: ReturnType<typeof acoes>) => void) => () => { const x = focada(), ns = sel.length ? sel : x ? [x] : []; if (!ns.length || ns.some((y) => y.excluida)) return; f(acoes(ns, c)); limpar(); };
  const pesquisar = () => { if (visao !== "busca") ir("#notas/busca"); setTimeout(() => busca.current?.focus()); };
  useAtalhos({ c: () => criar(), l: () => criar({ lista: true }), "/": pesquisar, j: andar(1), k: andar(-1), J: levar(1), K: levar(-1), e: com((a) => a.arquivar()), "#": com((a) => a.excluir()), f: com((a) => a.fixar()), x: () => { const y = focada(); if (y) alternarEscolha(y.id); } });
  const geral = useRef<(e: globalThis.KeyboardEvent) => void>(() => {}); geral.current = (e) => {
    if (e.key === "Escape" && sel.length && !e.defaultPrevented && !document.querySelector("dialog[open], .menu-caixa")) return limpar();
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || (e.target as Element).closest?.("input, textarea, select, [contenteditable=true]") || document.querySelector("dialog[open]")) return;
    if (e.key.toLowerCase() === "g") { e.preventDefault(); trocarVista(); } else if (e.key.toLowerCase() === "a" && visao !== "lixeira" && vistas.length) { e.preventDefault(); setEscolhidas(new Set(vistas.map((x) => x.id))); }
  };
  useEffect(() => { const f = (e: globalThis.KeyboardEvent) => geral.current(e); document.addEventListener("keydown", f); return () => document.removeEventListener("keydown", f); }, []);
  const tecla = (_: Nota) => (e: KeyboardEvent<HTMLElement>) => { const d = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0; if (d && !e.ctrlKey && !e.metaKey) { e.preventDefault(); andar(d)(); } };

  const nomes: Record<string, string> = { "": tr("Notas"), lembretes: tr("Lembretes"), arquivo: nomesPapel.arquivo, lixeira: tr("Lixeira"), busca: tr("Pesquisar"), marcador: marcador?.nome ?? tr("Marcador") };
  const vazio: Record<string, [string, string]> = { "": ["lightbulb", tr("Suas notas aparecem aqui.")], lembretes: ["notifications", tr("As notas com lembrete aparecem aqui.")], arquivo: ["archive", tr("Suas notas arquivadas aparecem aqui.")], lixeira: ["delete", tr("Nenhuma nota na lixeira.")], marcador: ["label", tr("Nenhuma nota com este marcador ainda.")], busca: ["search", tr("Nenhuma nota encontrada.")] };
  const link = (h: string, icone: string, nome: string, ativo: boolean, classe = "") => <a key={h} href={h} className={"item " + classe + (ativo ? " ativo" : "")} aria-current={ativo ? "page" : undefined} aria-label={nome} title={nome}><Icone n={ativo ? icone + "-fill" : icone} /><span className="nome">{nome}</span></a>;
  const pessoas = [...new Map(vivas.flatMap((x) => x.pessoas.filter((y) => y.email !== eu)).map((y) => [y.email, y])).values()], usadas = CORES.filter(([k]) => vivas.some((x) => x.cor === k)), ficha = (f: Filtro, i: ReactNode) => <button key={f.v} type="button" onClick={() => { setFiltro(f); busca.current?.focus(); }}>{i}<span>{f.t}</span></button>;
  return (
    <>
      {sel.length > 0 ? <header className="topo topo-agenda nt-topo nt-topo-sel"><Botao n="close" dica={tr("Limpar seleção")} t={24} onClick={limpar} /><h1>{sel.length === 1 ? tr("1 selecionada") : tr`${sel.length} selecionadas`}</h1><Ferramentas ns={sel} onde="barra" c={c} feito={limpar} /></header> : (
      <header className="topo topo-agenda nt-topo">
        <div className="topo-marca"><Botao n="menu" dica={tr("Menu principal")} onClick={alternar} t={24} />{marca}</div>
        <h1>{nomes[visao]}</h1>
        <form className="nt-busca" role="search" onSubmit={(e) => { e.preventDefault(); busca.current?.blur(); }}>
          <Botao n="search" dica={tr("Pesquisar")} onClick={pesquisar} />{filtro && <span className="nt-ficha">{filtro.t}<button type="button" className="nt-tira" aria-label={tr("Tirar o filtro")} onClick={() => setFiltro(undefined)}><Icone n="close" t={14} /></button></span>}
          <input ref={busca} value={texto} placeholder={tr("Pesquisar")} aria-label={tr("Pesquisar notas")} onFocus={() => { if (visao !== "busca") ir("#notas/busca"); }} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.currentTarget.blur(); ir("#notas"); } else if (e.key === "Backspace" && !texto) setFiltro(undefined); }} />
          {visao === "busca" && <Botao n="close" dica={tr("Sair da pesquisa")} onClick={() => ir("#notas")} />}
        </form>
        <Botao n="refresh" t={24} dica={tr("Atualizar")} className={"so-mesa" + (girando ? " gira" : "")} onClick={() => { setGirando(true); enviarTudo(); Promise.all([lerNotas(), new Promise((r) => setTimeout(r, 500))]).finally(() => setGirando(false)); }} />
        <Botao n={p.emLista ? "grid_view" : "view_agenda"} t={24} dica={p.emLista ? tr("Visualização em grade") : tr("Visualização em lista")} onClick={trocarVista} />
        <Botao n="settings" t={24} className="so-mesa" dica={tr("Configurações das notas")} onClick={() => setJanela("ajustes")} />{conta}
      </header>)}
      <div className="corpo corpo-agenda">
        {veu}
        <nav className="lateral lateral-agenda nt-lateral" aria-label={tr("Notas")}>
          {link("#entrada", "mail", tr("E-mail"), false, "so-movel")}{link("#agenda", "calendar_month", tr("Agenda"), false, "so-movel")}{link("#tarefas", "task_alt", tr("Tarefas"), false, "so-movel")}
          {link("#notas", "lightbulb", tr("Notas"), !visao)}{link("#notas/lembretes", "notifications", tr("Lembretes"), visao === "lembretes")}
          {todosMarc.map((m) => link("#notas/marcador/" + m.id, "label", m.nome, marcador?.id === m.id))}
          <button type="button" className="item" title={tr("Editar marcadores")} aria-label={tr("Editar marcadores")} onClick={() => setJanela("marcadores")}><Icone n="edit" /><span className="nome">{tr("Editar marcadores")}</span></button>
          {link("#notas/arquivo", "archive", nomesPapel.arquivo, visao === "arquivo")}{link("#notas/lixeira", "delete", tr("Lixeira"), visao === "lixeira")}
          <button type="button" className="item so-movel" onClick={() => setJanela("ajustes")}><Icone n="settings" /><span className="nome">{tr("Configurações das notas")}</span></button>
        </nav>
        <main className="painel tela-agenda nt-tela">
          <div className="nt-rola">
            {pode && <Criar c={c} nova={nova} setNova={setNova} botao={tr("Fechar")} com={() => [marcador ? { marcadores: [marcador.id] } : {}]} />}
            {visao === "lixeira" && <p className="nt-aviso">{tr("As notas na lixeira são excluídas depois de 7 dias.")}{vistas.length > 0 && <button type="button" className="texto" onClick={() => setJanela("lixeira")}>{tr("Esvaziar lixeira")}</button>}</p>}
            {erro && <p className="faixa-erro">{erro} <button type="button" className="elo" onClick={() => lerNotas()}>{tr("Tentar de novo")}</button></p>}
            {!notas && !erro && <div className="carregando" aria-label={tr("Carregando")} />}
            {buscando ? <div className="nt-filtros">
              <section><h2>{tr("Tipos")}</h2><div>{TIPOS.map(([v, i, t]) => ficha({ k: "tipo", v, t }, <Icone n={i} t={28} />))}</div></section>
              {todosMarc.length > 0 && <section><h2>{tr("Marcadores")}</h2><div>{todosMarc.map((m) => ficha({ k: "marcador", v: String(m.id), t: m.nome }, <Icone n="label" t={28} />))}</div></section>}
              {pessoas.length > 0 && <section><h2>{tr("Pessoas")}</h2><div>{pessoas.map((x) => ficha({ k: "pessoa", v: x.email, t: x.nome || x.email }, <Avatar nome={x.nome} email={x.email} t={36} />))}</div></section>}
              {usadas.length > 1 && <section className="nt-filtro-cores"><h2>{tr("Cores")}</h2><div>{usadas.map(([k, t]) => <button key={k} type="button" className={"nt-bola" + (k && " nt-cor nt-cor-" + k)} aria-label={t} data-dica={t} onClick={() => { setFiltro({ k: "cor", v: k, t }); busca.current?.focus(); }}>{!k && <Icone n="format_color_reset" t={18} />}</button>)}</div></section>}
            </div> : <>
              {notas && !vistas.length && !nova && <div className="nt-nada"><Icone n={vazio[visao][0]} t={96} /><p>{vazio[visao][1]}</p></div>}
              {grupos.map(([t, ns], i) => ns.length > 0 && <section key={i} className={"nt-grupo" + (p.emLista ? " nt-em-lista" : "")}>{(grupos[0][1].length > 0 && visao !== "lembretes" || i === 2) && separa && <h2 className="nt-parte">{t}</h2>}<Mural ns={ns} c={c} emLista={p.emLista} abrir={abrir} sel={visao === "lixeira" ? undefined : { ids: escolhidas, alternar: alternarEscolha }} fixo={visao === "lixeira" || visao === "lembretes" || visao === "busca"} tecla={tecla} /></section>)}</>}
          </div>
          {rodape}
        </main>
        {trilho}
      </div>
      {pode && !nova && <div className="nt-novo-movel"><Botao n="check_box" dica={tr("Nova lista")} onClick={() => criar({ lista: true })} /><Botao n="brush" dica={tr("Nova nota com desenho")} onClick={() => setDesenhando(criar())} /><button type="button" className="botao-escrever" onClick={() => criar()}><Icone n="add" t={24} />{tr("Criar nota")}</button></div>}
      {desenhando && <NotaDesenho avisar={avisar} fechar={() => setDesenhando("")} salvar={(png, d) => porImagem(desenhando, png, d)} />}
      {n && !n.rascunho && <dialog className="nt-dialogo" ref={(d) => { if (d && !d.open) d.showModal(); }} aria-label={n.titulo || tr("Nota")} onCancel={(e) => { e.preventDefault(); if (e.target === e.currentTarget) fechar(); }} onPointerDown={(e) => { if (e.target === e.currentTarget) fechar(); }}>
        <NotaEditor key={n.id} n={n} c={c} fechar={fechar} botao={tr("Fechar")} focar={matchMedia("(hover: none)").matches ? "nada" : "texto"} apagada={n.excluida ? <NaLixeira n={n} avisar={avisar} feito={fechar} /> : undefined} /></dialog>}
      {janela === "marcadores" && <EditarMarcadores ms={todosMarc} avisar={avisar} fechar={() => setJanela("")} sumiu={(id) => { if (marcador?.id === id) ir("#notas"); }} />}
      {janela === "ajustes" && <Ajustes p={p} salvar={(x) => mudarPref({ notas: x })} fechar={() => setJanela("")} />}
      {janela === "lixeira" && <Dialogo titulo={tr("Esvaziar a lixeira?")} fechar={() => setJanela("")}><p>{tr("Todas as notas da lixeira serão excluídas definitivamente. Não dá para desfazer.")}</p><div className="dialogo-pe"><button type="button" className="texto" autoFocus onClick={() => setJanela("")}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => { setJanela(""); tentar(avisar, esvaziarLixeira); }}>{tr("Esvaziar lixeira")}</button></div></Dialogo>}
    </>
  );
}

function Ajustes({ p, salvar, fechar }: { p: PrefNotas; salvar: (p: PrefNotas) => Promise<boolean>; fechar: () => void }) {
  const [x, setX] = useState(p), op = (k: keyof PrefNotas, t: string) => <label><input type="checkbox" checked={x[k]} onChange={(e) => setX({ ...x, [k]: e.target.checked })} /><span>{t}</span></label>;
  return <Dialogo firme titulo={tr("Configurações das notas")} fechar={fechar} classe="nt-janela"><div className="nt-ajustes"><h3>{tr("Notas e listas")}</h3>{op("novosNoFim", tr("Adicionar novos itens à parte inferior"))}{op("feitosNoFim", tr("Mover itens marcados para a parte inferior"))}<h3>{tr("Compartilhamento")}</h3>{op("compartilhar", tr("Ativar compartilhamento"))}<p className="fraco">{tr("Desativado, ninguém consegue compartilhar novas notas com você.")}</p></div>
    <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={async () => { if (await salvar(x)) fechar(); }}>{tr("Salvar")}</button></div></Dialogo>;
}

function EditarMarcadores({ ms, avisar, fechar, sumiu }: { ms: Marcador[]; avisar: Avisar; fechar: () => void; sumiu: (id: number) => void }) {
  const [novo, setNovo] = useState(""), [erro, setErro] = useState(""), [excluindo, setExcluindo] = useState<Marcador>(), faz = async (f: () => Promise<unknown>) => { setErro(""); try { await f(); return true; } catch (e) { setErro((e as Error).message); return false; } };
  const criar = async () => { if (novo.trim() && await faz(() => criarMarcador(novo.trim()))) setNovo(""); };
  return (
    <Dialogo firme titulo={tr("Editar marcadores")} fechar={fechar} classe="nt-janela nt-marcadores">
      <form onSubmit={(e) => { e.preventDefault(); criar(); }}><Icone n="add" /><input autoFocus={!ms.length} maxLength={50} value={novo} placeholder={tr("Criar novo marcador")} aria-label={tr("Criar novo marcador")} onChange={(e) => setNovo(e.target.value)} />{novo.trim() && <button className="redondo" aria-label={tr("Criar marcador")} data-dica={tr("Criar marcador")}><Icone n="check" /></button>}</form>
      <div className="nt-marcadores-lista">{ms.map((m) => <div key={m.id + m.nome}><Icone n="label" /><input defaultValue={m.nome} maxLength={50} aria-label={tr`Nome do marcador ${m.nome}`} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} onBlur={async (e) => { const i = e.currentTarget, v = i.value.trim(); if (!v || v === m.nome || !await faz(() => mudarMarcador(m.id, v))) i.value = m.nome; }} /><Botao n="delete" dica={tr("Excluir marcador")} onClick={() => setExcluindo(m)} /></div>)}</div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="dialogo-pe"><button type="button" className="cheio" onClick={async () => { await criar(); if (!novo.trim() || !erro) fechar(); }}>{tr("Concluído")}</button></div>
      {excluindo && <Dialogo titulo={tr`Excluir o marcador “${excluindo.nome}”?`} fechar={() => setExcluindo(undefined)}><p>{tr("Ele sai de todas as notas. As notas não são excluídas.")}</p><div className="dialogo-pe"><button type="button" className="texto" autoFocus onClick={() => setExcluindo(undefined)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => { const m = excluindo; setExcluindo(undefined); sumiu(m.id); tentar(avisar, () => apagarMarcador(m.id)); }}>{tr("Excluir")}</button></div></Dialogo>}
    </Dialogo>
  );
}
