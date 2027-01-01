import "./notas.css";
import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ler, type Preferencias } from "./api";
import { hora, mais, noDia, type Convidado } from "./agenda";
import { Convidar } from "./AgendaEvento";
import type { Avisar } from "./Compositor";
import { NotaDesenho } from "./NotaDesenho";
import { compartilhar, copiarNota, criarMarcador, esquecerLembrete, excluirNota, lembrar, mudarNota, nota, porImagem, useNotas, type Mudanca, type Nota } from "./notas";
import { estiloDoFundo } from "./notasFundos";
import { CORES, FUNDOS, linksDe, semAcento } from "./notasTexto";
import { Avatar, Botao, Dialogo, Icone, Menu } from "./pecas";
import { textoDaRegra } from "./repeticao";
import { atrasada, dataInteira, JanelaData, quandoVence } from "./TarefaLinha";
import { abrirConversa } from "./Tarefas";
import { criarTarefa, venceEm, type Tarefa } from "./tarefas";
import { useEscuro } from "./tema";
import { dataCompleta } from "./util";
import { local, tr } from "./idioma";

export interface Comum { pref: Preferencias; eu: string; avisar: Avisar; lembretes: Map<string, Tarefa> }

/** A cor e o desenho de fundo de uma nota. */
export function useVisual(n: Pick<Nota, "cor" | "fundo">) { const escuro = useEscuro(); return { className: n.cor ? " nt-cor nt-cor-" + n.cor : n.fundo ? " nt-cor" : "", style: estiloDoFundo(n.fundo, !!n.cor, escuro) }; }

export const tentar = async (avisar: Avisar, f: () => Promise<unknown> | unknown) => { try { await f(); return true; } catch (e) { avisar((e as Error).message); return false; } };
const muitas = (n: number, um: string, varias: string) => (n === 1 ? um : `${n} ${varias}`);

/** O que se faz com uma nota, ou com as selecionadas, sempre com o desfazer. */
export function acoes(ns: Nota[], { avisar, lembretes }: Pick<Comum, "avisar" | "lembretes">) {
  const todas = (x: Mudanca) => ns.forEach((n) => mudarNota(n.id, x)), volta = (ks: ("arquivada" | "fixada")[]) => async () => { for (const n of ns) mudarNota(n.id, Object.fromEntries(ks.map((k) => [k, n[k]]))); return tr("Ação desfeita."); };
  const fixada = ns.every((n) => n.fixada), arquivada = ns.every((n) => n.arquivada);
  return {
    fixada, arquivada, todas,
    fixar: () => { todas({ fixada: !fixada }); if (!fixada && ns.some((n) => n.arquivada)) avisar(tr("Nota desarquivada e fixada."), volta(["arquivada", "fixada"])); },
    arquivar: () => { const existem = ns.filter((n) => !n.rascunho || n.titulo || n.texto || n.itens.length); todas({ arquivada: !arquivada }); if (existem.length) avisar(arquivada ? muitas(ns.length, tr("Nota desarquivada."), tr("notas desarquivadas.")) : muitas(ns.length, tr("Nota arquivada."), tr("notas arquivadas.")), volta(["arquivada", "fixada"])); },
    excluir: () => tentar(avisar, async () => {
      const ls = ns.flatMap((n) => lembretes.get(n.id) ?? []), minhas = ns.filter((n) => n.minha && !n.rascunho), fixas = minhas.filter((n) => n.fixada);
      const foi = Promise.all(ns.map((n) => excluirNota(n.id))); for (const t of ls) await esquecerLembrete(t); await foi;
      if (!minhas.length) return ns.some((n) => !n.minha) && avisar(tr("Você saiu da nota."));
      avisar(muitas(ns.length, tr("Nota movida para a lixeira."), tr("notas movidas para a lixeira.")), async () => { await Promise.all(minhas.map((n) => excluirNota(n.id, false))); for (const n of fixas) mudarNota(n.id, { fixada: true }); for (const t of ls) await criarTarefa(t); return muitas(minhas.length, tr("Nota restaurada."), tr("notas restauradas.")); });
    }),
    copiar: () => tentar(avisar, async () => { for (const n of ns) await copiarNota(n); avisar(muitas(ns.length, tr("Cópia criada."), tr("cópias criadas."))); }),
  };
}

/** Lê a foto escolhida e a diminui no próprio navegador. */
async function emBase64(f: Blob) {
  const b = await createImageBitmap(f).catch(() => { throw new Error(tr("Não foi possível abrir esta imagem.")); }), k = Math.min(1, 2000 / Math.max(b.width, b.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k)); c.getContext("2d")!.drawImage(b, 0, 0, c.width, c.height);
  const png = f.type !== "image/jpeg" && c.width * c.height < 1.2e6; return c.toDataURL(png ? "image/png" : "image/jpeg", .88).split(",")[1];
}
export const porFotos = (id: string, fs: Iterable<File>, avisar: Avisar) => tentar(avisar, async () => { for (const f of [...fs].filter((x) => x.type.startsWith("image/")).slice(0, 20)) await porImagem(id, await emBase64(f)); });
/** Abre a janela do sistema para escolher fotos. */
export function escolherFotos(pronta: (fs: File[]) => void) { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; i.multiple = true; i.onchange = () => { if (i.files?.length) pronta([...i.files]); }; i.click(); }

export function Cores({ ns }: { ns: Nota[] }) {
  const escuro = useEscuro(), cor = ns.every((n) => n.cor === ns[0].cor) ? ns[0].cor : undefined, fundo = ns.every((n) => n.fundo === ns[0].fundo) ? ns[0].fundo : undefined, todas = (x: Mudanca) => ns.forEach((n) => mudarNota(n.id, x));
  return (
    <div className="nt-cores">
      <div role="radiogroup" aria-label={tr("Cor da nota")}>{CORES.map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={cor === k} className={"nt-bola" + (k && " nt-cor nt-cor-" + k)} data-dica={t} aria-label={t} onClick={() => todas({ cor: k })}>{!k && cor !== k ? <Icone n="format_color_reset" t={18} /> : cor === k && <Icone n="check" t={18} />}</button>)}</div>
      <div role="radiogroup" aria-label={tr("Imagem de fundo")}>{FUNDOS.map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={fundo === k} className="nt-bola nt-fundinho" style={estiloDoFundo(k, false, escuro)} data-dica={t} aria-label={t} onClick={() => todas({ fundo: k })}>{!k && <Icone n="do_not_disturb_on" t={18} />}{k && fundo === k ? <Icone n="check" t={18} /> : null}</button>)}</div>
    </div>
  );
}

const comHora = (d: Date, h: number) => noDia(d, h * 60).toISOString().replace(".000", "");
function OpcoesLembrete({ feito, outra }: { feito: (vence: string) => void; outra: () => void }) {
  const h = new Date(), amanha = mais(h, 1), segunda = mais(h, (8 - h.getDay()) % 7 || 7), item = (t: string, d: Date, n: number, dia = "") => <button type="button" role="menuitem" className="menu-item" onClick={() => feito(comHora(d, n))}>{t}<span className="nt-quando">{dia}{hora(noDia(d, n * 60))}</span></button>;
  return <><p className="menu-titulo">{tr("Lembrar-me")}</p>{h.getHours() < 20 && item(tr("Hoje"), h, 20)}{item(tr("Amanhã"), amanha, 8)}{item(tr("Próxima semana"), segunda, 8, new Intl.DateTimeFormat(local, { weekday: "short" }).format(segunda) + ", ")}<hr /><button type="button" role="menuitem" className="menu-item" onClick={outra}><Icone n="schedule" />{tr("Escolher data e hora")}</button></>;
}

/** Pôr e tirar marcadores, com um campo que também cria. */
function Marcar({ ns, avisar }: { ns: Nota[]; avisar: Avisar }) {
  const { marcadores } = useNotas(), [t, setT] = useState(""), q = semAcento(t.trim()), vistos = marcadores.filter((m) => semAcento(m.nome).includes(q)).sort((a, b) => a.nome.localeCompare(b.nome, local));
  const por = (id: number, sim: boolean) => ns.forEach((x) => { const n = nota(x.id) ?? x; mudarNota(n.id, { marcadores: sim ? [...new Set([...n.marcadores, id])] : n.marcadores.filter((m) => m !== id) }); });
  const criar = () => tentar(avisar, async () => { const m = await criarMarcador(t.trim()); por(m.id, true); setT(""); });
  return (
    <div className="nt-marcar"><p className="menu-titulo">{tr("Marcar nota")}</p>
      <input autoFocus maxLength={50} value={t} placeholder={tr("Digite o nome do marcador")} aria-label={tr("Nome do marcador")} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key !== "Enter" || !t.trim()) return; e.preventDefault(); const m = marcadores.find((x) => semAcento(x.nome) === q); if (m) { por(m.id, !ns.every((n) => n.marcadores.includes(m.id))); setT(""); } else criar(); }} />
      <div className="nt-marcar-lista">{vistos.map((m) => { const todos = ns.every((n) => n.marcadores.includes(m.id)); return <label key={m.id}><input type="checkbox" checked={todos} ref={(c) => { if (c) c.indeterminate = !todos && ns.some((n) => n.marcadores.includes(m.id)); }} onChange={() => por(m.id, !todos)} /><span>{m.nome}</span></label>; })}</div>
      {q && !marcadores.some((m) => semAcento(m.nome) === q) && <button type="button" className="menu-item" onClick={criar}><Icone n="add" />{tr`Criar “${t.trim()}”`}</button>}</div>
  );
}

type Janela = "" | "pessoas" | "versoes" | "data" | "desenho";
/** A barra de uma nota: no cartão, ao passar o mouse; na nota aberta, sempre; com várias selecionadas, no alto da tela. */
export function Ferramentas({ ns, onde, c, caixas, antes, extra, feito }: { ns: Nota[]; antes?: ReactNode; onde: "cartao" | "editor" | "barra"; c: Comum; caixas?: () => void; extra?: ReactNode; feito?: () => void }) {
  const [janela, setJanela] = useState<Janela>(""), a = acoes(ns, c), n = ns[0], uma = ns.length === 1, lembrete = c.lembretes.get(n.id), t = onde === "barra" ? 20 : 18;
  const marcarData = (vence: string, repete = "") => tentar(c.avisar, async () => { for (const x of ns) await lembrar(nota(x.id) ?? x, c.lembretes.get(x.id), vence, repete); c.avisar(tr("Lembrete definido.")); });
  const sai = (f: () => unknown) => () => { f(); feito?.(); };
  return (
    <div className={"nt-barra nt-barra-" + onde}>
      {antes}{onde === "barra" && <Botao n={a.fixada ? "keep-fill" : "keep"} dica={a.fixada ? tr("Desafixar") : tr("Fixar")} onClick={sai(a.fixar)} />}
      <Menu solto botao={(abrir, aberto) => <Botao n="palette" t={t} dica={tr("Alterar cor")} className={aberto ? "aberto" : ""} onClick={abrir} />}>{() => <Cores ns={ns} />}</Menu>
      <Menu solto botao={(abrir, aberto) => <Botao n="add_alert" t={t} dica={tr("Lembrar-me")} className={aberto ? "aberto" : ""} onClick={abrir} />}>{(f) => <OpcoesLembrete feito={(v) => { f(); marcarData(v); }} outra={() => { f(); setJanela("data"); }} />}</Menu>
      {uma && <Botao n="person_add" t={t} dica={tr("Colaborador")} onClick={() => setJanela("pessoas")} />}
      {uma && <Botao n="image" t={t} dica={tr("Adicionar imagem")} onClick={() => escolherFotos((fs) => porFotos(n.id, fs, c.avisar))} />}
      <Botao n={a.arquivada ? "unarchive" : "archive"} t={t} dica={a.arquivada ? tr("Desarquivar") : tr("Arquivar")} onClick={sai(a.arquivar)} />
      <Mais ns={ns} t={t} a={a} avisar={c.avisar} caixas={caixas} abrir={setJanela} sai={sai} />
      {extra}
      {janela === "pessoas" && createPortal(<Colaboradores n={n} c={c} fechar={() => setJanela("")} />, document.body)}
      {janela === "versoes" && createPortal(<Versoes n={n} fechar={() => setJanela("")} />, document.body)}
      {janela === "desenho" && createPortal(<NotaDesenho avisar={c.avisar} fechar={() => setJanela("")} salvar={(png, d) => porImagem(n.id, png, d)} />, document.body)}
      {janela === "data" && createPortal(<JanelaData x={{ vence: lembrete?.vence ?? "", repete: lembrete?.repete ?? "", prazo: "" }} semana={c.pref.agenda} fechar={() => setJanela("")} usar={(d) => { setJanela(""); marcarData(d.vence!, d.repete); }} />, document.body)}
    </div>
  );
}

function Mais({ ns, t, a, avisar, caixas, abrir, sai }: { ns: Nota[]; t: number; a: ReturnType<typeof acoes>; avisar: Avisar; caixas?: () => void; abrir: (j: Janela) => void; sai: (f: () => unknown) => () => void }) {
  const [marcando, setMarcando] = useState(false), n = ns[0], uma = ns.length === 1, existe = !n.rascunho, marcadas = ns.some((x) => x.marcadores.length);
  return (
    <Menu solto botao={(f, aberto) => <Botao n="more_vert" t={t} dica={tr("Mais")} className={aberto ? "aberto" : ""} onClick={() => { setMarcando(false); f(); }} />}>{(f) => {
      const item = (texto: string, faz: () => unknown) => <button type="button" role="menuitem" className="menu-item" onClick={() => { f(); faz(); }}>{texto}</button>;
      if (marcando) return <Marcar ns={ns} avisar={avisar} />;
      const feitos = uma && n.lista && n.itens.some((i) => i.feito);
      return <>
        {item(uma ? (n.minha ? tr("Excluir nota") : tr("Sair da nota")) : tr("Excluir notas"), sai(a.excluir))}
        <button type="button" role="menuitem" className="menu-item" onClick={() => setMarcando(true)}>{marcadas ? tr("Alterar marcadores") : tr("Adicionar marcador")}</button>
        {uma && item(tr("Adicionar desenho"), () => abrir("desenho"))}
        {existe && item(tr("Fazer uma cópia"), sai(a.copiar))}
        {caixas && item(n.lista ? tr("Ocultar caixas de seleção") : tr("Mostrar caixas de seleção"), caixas)}
        {feitos && item(tr("Desmarcar todos os itens"), () => mudarNota(n.id, { itens: n.itens.map((i) => ({ ...i, feito: false })) }, true))}
        {feitos && item(tr("Excluir itens marcados"), () => { const antes = n.itens; mudarNota(n.id, { itens: n.itens.filter((i) => !i.feito) }, true); avisar(tr("Itens marcados excluídos."), async () => { mudarNota(n.id, { itens: antes }, true); return tr("Ação desfeita."); }); })}
        {uma && existe && item(tr("Histórico de versões"), () => abrir("versoes"))}
      </>;
    }}</Menu>
  );
}

/** O que fica no pé da nota: o lembrete, os marcadores, o e-mail de onde veio, os links e as pessoas. */
export function Fichas({ n, c, editor }: { n: Nota; c: Comum; editor?: boolean }) {
  const { marcadores } = useNotas(), [data, setData] = useState(false), [pessoas, setPessoas] = useState(false), l = c.lembretes.get(n.id), ms = marcadores.filter((m) => n.marcadores.includes(m.id)), links = linksDe(n).slice(0, editor ? 10 : 3), outros = n.pessoas.filter((p) => p.email !== c.eu);
  if (!l && !ms.length && !n.assunto && !n.conversa && !links.length && !outros.length) return null;
  return (
    <div className="nt-fichas">
      {links.map((u) => <a key={u} className="nt-ficha nt-link" href={u} target="_blank" rel="noopener noreferrer" title={u}><Icone n="public" t={14} /><span>{new URL(u).hostname.replace(/^www\./, "")}</span></a>)}
      {n.conversa && <button type="button" className="nt-ficha" title={tr("Abrir o e-mail desta nota")} onClick={() => abrirConversa(n, c.pref, c.avisar)}><Icone n="mail" t={14} /><span>{n.assunto || tr("(sem assunto)")}</span></button>}
      {l && <span className={"nt-ficha" + (atrasada(l) ? " nt-passou" : "")}><button type="button" title={dataInteira(l) + (l.repete ? " · " + textoDaRegra(l.repete, venceEm(l)!) : "")} aria-label={tr`Lembrete: ${quandoVence(l)}`} disabled={!!n.excluida} onClick={() => setData(true)}><Icone n="schedule" t={14} /><span>{quandoVence(l)}</span>{l.repete && <Icone n="repeat" t={14} />}</button>{!n.excluida && <button type="button" className="nt-tira" aria-label={tr("Excluir lembrete")} data-dica={tr("Excluir lembrete")} onClick={() => tentar(c.avisar, async () => { await esquecerLembrete(l); c.avisar(tr("Lembrete excluído."), async () => { await criarTarefa(l); return tr("Lembrete de volta."); }); })}><Icone n="close" t={14} /></button>}</span>}
      {ms.map((m) => <span key={m.id} className="nt-ficha"><a href={"#notas/marcador/" + m.id}><span>{m.nome}</span></a>{!n.excluida && <button type="button" className="nt-tira" aria-label={tr`Remover o marcador ${m.nome}`} data-dica={tr("Remover marcador")} onClick={() => mudarNota(n.id, { marcadores: n.marcadores.filter((x) => x !== m.id) })}><Icone n="close" t={14} /></button>}</span>)}
      {outros.slice(0, 5).map((p) => <button key={p.email} type="button" className="nt-pessoa" disabled={!!n.excluida} data-dica={p.nome || p.email} aria-label={tr`Compartilhada com ${p.nome || p.email}`} onClick={() => setPessoas(true)}><Avatar nome={p.nome} email={p.email} t={26} /></button>)}{outros.length > 5 && <span className="nt-ficha">{`+${outros.length - 5}`}</span>}
      {data && l && createPortal(<JanelaData x={l} semana={c.pref.agenda} fechar={() => setData(false)} usar={(d) => { setData(false); tentar(c.avisar, () => lembrar(n, l, d.vence!, d.repete ?? "")); }} />, document.body)}
      {pessoas && createPortal(<Colaboradores n={n} c={c} fechar={() => setPessoas(false)} />, document.body)}
    </div>
  );
}

function Colaboradores({ n, c, fechar }: { n: Nota; c: Comum; fechar: () => void }) {
  const dono = n.pessoas.find((p) => p.dono) ?? { email: c.eu, nome: c.pref.nome, dono: true }, [cs, setCs] = useState<Convidado[]>(() => n.pessoas.filter((p) => !p.dono).map((p) => ({ nome: p.nome, email: p.email, resposta: "", opcional: false, organizador: false }))), [erro, setErro] = useState(""), [indo, setIndo] = useState(false), forma = useRef<HTMLDivElement>(null);
  const salvar = async () => {
    // Um endereço digitado e ainda não confirmado entra ao sair do campo; salvar sem ele enganaria a pessoa.
    if (forma.current?.querySelector<HTMLInputElement>(".convidar input")?.value.trim()) return setErro(tr("Confira o endereço digitado e aperte Enter para adicioná-lo."));
    setIndo(true); try { await compartilhar(n.id, cs.map((x) => x.email)); fechar(); } catch (e) { setErro((e as Error).message); setIndo(false); }
  };
  return (
    <Dialogo firme titulo={tr("Colaboradores")} fechar={fechar} classe="nt-janela">
      <div ref={forma}><div className="nt-dono"><Avatar nome={dono.nome} email={dono.email} t={36} /><span><strong>{dono.nome || dono.email}</strong> <i>{tr("(proprietário)")}</i>{dono.nome && <small>{dono.email}</small>}</span></div>
        {n.minha ? <Convidar cs={cs} mudar={(x) => { setErro(""); setCs(x); }} eu={c.eu} rotulo={tr("Pessoa ou e-mail para compartilhar")} /> : cs.map((p) => <div key={p.email} className="nt-dono"><Avatar nome={p.nome} email={p.email} t={36} /><span><strong>{p.nome || p.email}</strong>{p.nome && <small>{p.email}</small>}</span></div>)}</div>
      {n.minha && <p className="fraco">{tr("Quem recebe a nota também pode mudá-la. Cor, marcadores, lembrete e arquivo são de cada um.")}</p>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="dialogo-pe">{n.minha ? <><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button type="button" className="cheio" disabled={indo} onClick={salvar}>{tr("Salvar")}</button></> : <button type="button" className="cheio" onClick={fechar}>{tr("Fechar")}</button>}</div>
    </Dialogo>
  );
}

interface Versao { id: number; quando: string; quem: string; previa: string }
function Versoes({ n, fechar }: { n: Nota; fechar: () => void }) {
  const [vs, setVs] = useState<Versao[]>(), [erro, setErro] = useState(""), [qual, setQual] = useState(0), pediu = useRef(false);
  if (!pediu.current) { pediu.current = true; ler<Versao[]>(`/notas/${n.id}/versoes`).then(setVs, (e) => setErro((e as Error).message)); }
  const linha = (id: number, quando: string, t: string) => <label key={id}><input type="radio" name="versao" checked={qual === id} onChange={() => setQual(id)} /><span><strong>{quando}</strong><small>{t || tr("Sem texto")}</small></span></label>;
  return (
    <Dialogo titulo={tr("Histórico de versões")} fechar={fechar} classe="nt-janela">
      <p>{tr("Escolha uma versão para baixar como arquivo de texto. As imagens não vão junto.")}</p>{erro && <p className="erro" role="alert">{erro}</p>}
      <div className="nt-versoes">{linha(0, tr("Versão atual"), dataCompleta(n.editada))}{vs?.map((v) => linha(v.id, dataCompleta(v.quando) + (n.pessoas.length > 1 && v.quem ? " · " + v.quem : ""), v.previa))}</div>
      <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Fechar")}</button><a className="cheio" href={`/api/notas/${n.id}/versoes/${qual}`} download>{tr("Fazer o download")}</a></div>
    </Dialogo>
  );
}
