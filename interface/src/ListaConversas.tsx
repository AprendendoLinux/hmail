import { Fragment, useContext, useEffect, useMemo, useState } from "react";
import type { CaixaEntrada, Conversa, Evento, Lista, Pasta, Preferencias, Secao } from "./api";
import { usaImportancia, type Mostrada } from "./caixa";
import { escolherLeitura } from "./Rapidas";
import type { Agir } from "./Caixa";
import { Botao, Chip, ComTexto, Icone, Menu } from "./pecas";
import { ParaTarefas, useEscrever } from "./Compositor";
import { Selo, verArquivos } from "./Visor";
import { Refinar } from "./Busca";
import { apertar, useAtalhos } from "./atalhos";
import { aceita, arrastar, movendo } from "./arrastar";
import { dataCompleta, dataLista, dataProgramada, dataProgramadaCurta, nomeDe, primeiroNome } from "./util";
import { tr, local } from "./idioma";

interface Props {
  abrirRascunho: (c: Conversa) => void;
  listas: Mostrada[]; pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => unknown; dividida: boolean; visao: string; busca: string; filtro: string; titulo: string; pastas: Pasta[]; eu: string; individual: boolean; mudarBusca: (q: string) => void; avancada: () => void; filtrar: (cs: Conversa[]) => void; agir: Agir; levar: (cs: Conversa[], destino: string) => void; esvaziar: () => void; aoArrastar: (v: boolean) => void; carregando: boolean; atualizar: () => void;
  ativa: boolean; atalhos: boolean; lendo: number; sinc?: Evento; link: (id: number) => string; linkPagina: (p: number) => string;
}

export function ListaConversas({ listas, pref, mudarPref, dividida, visao, busca, filtro, titulo, pastas, eu, individual, mudarBusca, avancada, filtrar, agir, levar, esvaziar, aoArrastar, abrirRascunho, carregando, atualizar, ativa, atalhos, lendo, sinc, link, linkPagina }: Props) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [ultimo, setUltimo] = useState(-1);
  const varias = listas.length > 1, lista = listas[0].lista;
  const [fechadas, setFechadas] = useState<string[]>(() => JSON.parse(localStorage.getItem("hmail.secoes") ?? "[]"));
  const dobrar = (id: string) => setFechadas((f) => { const n = f.includes(id) ? f.filter((x) => x !== id) : [...f, id]; localStorage.setItem("hmail.secoes", JSON.stringify(n)); return n; });
  // Todas as linhas à vista, na ordem da tela. Em "Várias Caixas" a mesma conversa pode estar em dois painéis.
  const cs = useMemo(() => { const ja = new Set<number>(); return listas.flatMap(({ v, lista }) => (varias && fechadas.includes(v.id) ? [] : lista?.conversas ?? [])).filter((c) => !ja.has(c.id) && ja.add(c.id)); }, [listas, fechadas, varias]);
  const marcadas = useMemo(() => cs.filter((c) => sel.has(c.id)), [cs, sel]);
  const fazer = (acao: string, marcador?: number) => { agir(marcadas, acao, marcador); if (!["marcar", "desmarcar", "definitivo"].includes(acao)) setSel(new Set()); };
  const levarMarcadas = (destino: string) => { levar(marcadas, destino); setSel(new Set()); };
  const escolher = (f: (c: Conversa) => boolean) => setSel(new Set(cs.filter(f).map((c) => c.id)));
  const marcar = (i: number, faixa: boolean) => {
    setSel((s) => {
      const n = new Set(s), liga = !s.has(cs[i].id);
      const [a, b] = faixa && ultimo >= 0 ? [Math.min(i, ultimo), Math.max(i, ultimo)] : [i, i];
      for (const c of cs.slice(a, b + 1)) if (liga) n.add(c.id); else n.delete(c.id);
      return n;
    });
    setUltimo(i);
  };
  // Arrasta a linha; se ela estiver selecionada, vão todas as selecionadas.
  const [arrastadas, setArrastadas] = useState<number[]>([]);
  const pegar = (c: Conversa) => (e: React.PointerEvent<HTMLElement>) => {
    const vao = sel.has(c.id) ? marcadas : [c], n = vao.length, o = individual ? [tr("mensagem"), tr("mensagens")] : [tr("conversa"), tr("conversas")];
    arrastar(e, {
      aceita: (d) => aceita(visao, d), texto: (d) => `${movendo(visao, d) ? tr("Mover") : tr("Marcar")} ${n} ${o[n > 1 ? 1 : 0]}`,
      comecou: () => { setArrastadas(vao.map((x) => x.id)); aoArrastar(true); },
      acabou: (d) => { setArrastadas([]); aoArrastar(false); if (d) { levar(vao, d); if (sel.has(c.id)) setSel(new Set()); } },
    });
  };
  // Cursor do teclado: fica na conversa que estava aberta.
  const [cursor, setCursor] = useState(0), onde = cs.findIndex((c) => c.id === cursor);
  useEffect(() => { if (lendo) setCursor(lendo); }, [lendo]);
  const andar = (n: number) => {
    const c = cs[onde < 0 ? 0 : Math.max(0, Math.min(cs.length - 1, onde + n))];
    if (!c) return;
    setCursor(c.id);
    document.getElementById("linha-" + c.id)?.scrollIntoView({ block: "nearest" });
  };
  const alvo = marcadas.length ? marcadas : onde >= 0 ? [cs[onde]] : [];
  const noAlvo = (acao: string) => () => { if (!alvo.length) return; const prox = cs.slice(onde + 1).find((c) => !alvo.includes(c)); agir(alvo, acao); if (["lixeira", "spam", "arquivar"].includes(acao) && prox && alvo.includes(cs[onde])) setCursor(prox.id); setSel(new Set()); };
  const abrir = () => { document.querySelector<HTMLElement>(`#linha-${cursor} .linha-link`)?.click(); };
  useAtalhos(!ativa ? {} : {
    j: () => andar(1), k: () => andar(-1), ArrowDown: () => andar(1), ArrowUp: () => andar(-1), o: abrir, Enter: abrir, x: () => { if (onde >= 0) marcar(onde, false); },
    s: () => { if (alvo.length) agir(alvo, alvo.every((c) => c.estrela) ? "sem-estrela" : "estrela"); }, e: visao === "entrada" ? noAlvo("arquivar") : undefined, "#": visao === "lixeira" || visao === "spam" ? () => { if (alvo.length) agir(alvo, "definitivo"); } : noAlvo("lixeira"), "!": ["spam", "lixeira"].includes(visao) ? undefined : noAlvo("spam"),
    I: noAlvo("lida"), U: noAlvo("nao-lida"), l: () => { if (!marcadas.length && onde >= 0) marcar(onde, false); setTimeout(() => apertar(tr("Marcadores"))); }, v: () => { if (!marcadas.length && onde >= 0) marcar(onde, false); setTimeout(() => apertar(tr("Mover para"))); }, ".": () => apertar(tr("Mais")),
    "* a": () => escolher(() => true), "* n": () => escolher(() => false), "* r": () => escolher((c) => !c.naoLida), "* u": () => escolher((c) => c.naoLida), "* s": () => escolher((c) => c.estrela), "* t": () => escolher((c) => !c.estrela),
  });
  const total = lista?.total ?? 0;
  const ocultos = useMemo(() => new Set(pastas.filter((p) => !p.nasMensagens).map((p) => p.id)), [pastas]);
  const parcial = listas.some((x) => x.lista?.parcial), marcador = usaImportancia(pref.caixa);
  const faixa = (l: Lista, max: number) => { const de = (l.pagina - 1) * max + 1; return [de, Math.min(l.total, de + l.conversas.length - 1)]; };
  const paginas = (l: Lista) => { const [de, ate] = faixa(l, pref.pagina); return (
    <div className="paginas">
      <span>{de.toLocaleString(local)}–{ate.toLocaleString(local)} {tr("de")} {l.total.toLocaleString(local)}</span>
      <Botao n="chevron_left" dica={tr("Mais recentes")} desligado={l.pagina <= 1} onClick={() => (location.hash = linkPagina(l.pagina - 1))} />
      <Botao n="chevron_right" dica={tr("Mais antigas")} desligado={ate >= l.total} onClick={() => (location.hash = linkPagina(l.pagina + 1))} />
    </div>); };
  const linhas = (l: Lista, rotulo: string) => (
    <div className="linhas"><ul className="lista" aria-label={rotulo}>
      {l.conversas.map((c) => <Linha key={c.id} c={c} ocultos={ocultos} visao={visao} busca={!!busca} eu={eu} cursor={ativa && atalhos && c.id === cursor} aberta={dividida && c.id === lendo} marcador={marcador} sel={sel.has(c.id)} marcar={(f) => marcar(cs.findIndex((x) => x.id === c.id), f)} href={link(c.id)} agir={agir} pegar={pegar(c)} arrastada={arrastadas.includes(c.id)} abrir={visao === "rascunhos" || (c.rascunhos > 0 && c.quantas === 1) ? () => abrirRascunho(c) : undefined} />)}
    </ul></div>);
  const mudarSecao = (s: Secao, x: Partial<Secao>) => { const k = pref.caixa, t = k.tipo; mudarPref({ caixa: { ...k, secoes: { ...k.secoes, [t]: k.secoes[t].map((y) => (y.tipo === s.tipo ? { ...y, ...x } : y)) } } satisfies CaixaEntrada }); };
  const secao = ({ v, lista: l }: Mostrada) => {
    if (v.secao?.ocultar && l && !l.total) return null;
    const fechada = fechadas.includes(v.id), [de, ate] = l ? faixa(l, v.max) : [0, 0], s = v.secao;
    return (
      <section key={v.id} className="secao" aria-label={v.titulo}>
        <header className="secao-topo">
          <h2><button type="button" aria-expanded={!fechada} onClick={() => dobrar(v.id)}><Icone n={fechada ? "keyboard_arrow_down" : "keyboard_arrow_up"} /><span>{v.titulo}</span></button></h2>
          {l && l.total > 0 && (v.resto ? paginas(l) : <a className="secao-total" href={v.ver} title={tr("Ver tudo")}>{de}–{ate} {tr("de")} {l.total.toLocaleString(local)}</a>)}
          <Menu alinhar="direita" botao={(abrir) => <Botao n="more_vert" dica={tr("Opções da seção")} onClick={abrir} />}>
            {(fechar) => <>
              {s && <><p className="menu-titulo">{tr("Mostrar até")}</p>{[5, 10, 25, 50].map((n) => <button key={n} type="button" role="menuitemradio" aria-checked={s.max === n} className="menu-item" onClick={() => { fechar(); mudarSecao(s, { max: n }); }}>{s.max === n ? <Icone n="check" /> : <i className="sem-icone" />}{n} {tr("itens")}</button>)}<hr />
                <button type="button" role="menuitemcheckbox" aria-checked={s.ocultar} className="menu-item" onClick={() => { fechar(); mudarSecao(s, { ocultar: !s.ocultar }); }}>{s.ocultar ? <Icone n="check" /> : <i className="sem-icone" />}{tr("Ocultar seção quando estiver vazia")}</button><hr /></>}
              <a role="menuitem" className="menu-item" href="#configuracoes/caixa"><Icone n="settings" />{tr("Gerenciar as configurações da caixa de entrada")}</a></>}
          </Menu>
        </header>
        {!fechada && (!l ? <div className="carregando" aria-label={tr("Carregando")} /> : l.conversas.length ? linhas(l, v.titulo) : <p className="secao-vazia">{l.parcial ? tr("Ainda procurando...") : v.vazio}</p>)}
      </section>
    );
  };
  const estado = !marcadas.length ? "check_box_outline_blank" : marcadas.length === cs.length ? "check_box" : "indeterminate_check_box";

  return (
    <>
      {(busca || (visao !== "entrada" && visao !== "programados")) && <Refinar busca={filtro} eu={{ nome: pref.nome, email: eu }} mudar={mudarBusca} avancada={avancada} />}
      <div className={"barra" + (marcadas.length ? " com-selecao" : "")}>
        <div className="grupo-sel">
          <Botao n={estado} dica={tr("Selecionar")} onClick={() => (marcadas.length ? setSel(new Set()) : escolher(() => true))} desligado={!cs.length} />
          <Menu botao={(abrir) => <Botao n="arrow_drop_down" dica={tr("Escolher o que selecionar")} className="estreito" onClick={abrir} />}>
            {(fechar) => ([[tr("Todas"), () => true], [tr("Nenhuma"), () => false], [tr("Lidas"), (c) => !c.naoLida], [tr("Não lidas"), (c) => c.naoLida], [tr("Com estrela"), (c) => c.estrela], [tr("Sem estrela"), (c) => !c.estrela]] as [string, (c: Conversa) => boolean][])
              .map(([t, f]) => <button key={t} type="button" role="menuitem" className="menu-item" onClick={() => { escolher(f); fechar(); }}>{t}</button>)}
          </Menu>
        </div>
        {marcadas.length ? (
          <>
            <span className="quantas-sel so-movel">{marcadas.length}</span>
            <AcoesConversa visao={visao} conversas={marcadas} pastas={pastas} fazer={fazer} levar={levarMarcadas} filtrar={() => filtrar(marcadas)} />
          </>
        ) : <Botao n="refresh" dica={tr("Atualizar")} className={carregando ? "gira" : ""} onClick={atualizar} />}
        <span className="espaco" />
        {!varias && lista && total > 0 && paginas(lista)}
        <span className="so-mesa"><Menu alinhar="direita" botao={(abrir) => <button type="button" className="redondo modo-divisao" aria-label={tr("Painel de leitura")} data-dica={tr("Painel de leitura")} onClick={abrir}><Icone n={DIVISOES[pref.leitura]} /><Icone n="arrow_drop_down" t={16} /></button>}>
          {(fechar) => escolherLeitura.map(([v, t]) => <button key={v} type="button" role="menuitemradio" aria-checked={pref.leitura === v} className="menu-item" onClick={() => { fechar(); mudarPref({ leitura: v }); }}><Icone n={DIVISOES[v]} />{t}{pref.leitura === v && <Icone n="check" />}</button>)}
        </Menu></span>
      </div>
      {sinc && <div className="sinc" role="status"><span>{tr("Trazendo suas mensagens:")} {sinc.feito?.toLocaleString(local)} {tr("de")} {sinc.total?.toLocaleString(local)}</span><progress value={sinc.feito} max={sinc.total} /></div>}
      {(visao === "lixeira" || visao === "spam") && !busca && total > 0 && <div className="faixa-lixeira"><span>{tr("As mensagens que ficarem na pasta “")}{visao === "spam" ? tr("Spam") : tr("Lixeira")}{tr("” por mais de 30 dias serão excluídas automaticamente.")}</span><button type="button" className="texto" onClick={esvaziar}>{visao === "spam" ? tr("Excluir todas as mensagens de spam agora") : tr("Esvaziar a lixeira agora")}</button></div>}
      <h1 className={busca ? "so-leitor" : "titulo-visao"}>{titulo}</h1>
      {parcial && !varias && <p className="parcial" role="status">{tr("Ainda procurando no texto completo das mensagens. A lista se completa sozinha.")}</p>}
      {varias ? (pref.caixa.tipo === "varias"
        ? <div className={"varias " + pref.caixa.lugar}><div>{listas.filter((x) => !x.v.painel).map(secao)}</div><div>{listas.filter((x) => x.v.painel).map(secao)}</div></div>
        : listas.map((x) => <Fragment key={x.v.id}>{secao(x)}</Fragment>))
        : !lista ? <div className="carregando" aria-label={tr("Carregando")} /> : !cs.length ? <Vazio visao={visao} busca={busca} o={individual ? tr("mensagem") : tr("conversa")} parcial={lista.parcial} /> : linhas(lista, individual ? tr("Mensagens") : tr("Conversas"))}
    </>
  );
}

const DIVISOES = { sem: "view_headline", direita: "vertical_split", abaixo: "horizontal_split" };

function Vazio({ visao, busca, o, parcial }: { visao: string; busca: string; o: string; parcial: boolean }) {
  if (parcial) return null;
  const t: Record<string, string> = {
    entrada: tr("Sua Caixa de entrada está vazia. Tudo em dia!"), estrela: tr`Nenhuma ${o} com estrela. Marque com estrela o que você quer achar depois.`,
    importante: tr`Nenhuma ${o} importante.`, enviados: tr("Nenhuma mensagem enviada."), rascunhos: tr("Nenhum rascunho."), programados: tr("Nenhum envio programado. Para programar, clique na seta ao lado de “Enviar”."), spam: tr("Nenhum spam por aqui."), lixeira: tr("A lixeira está vazia."),
  };
  return <p className="vazio">{busca ? tr`Nenhuma ${o} encontrada. Tente outras palavras ou o endereço da pessoa.` : t[visao] ?? tr`Nenhuma ${o} com este marcador.`}</p>;
}

/** "Júlio, eu, Bruno 3", com destaque em quem tem mensagem não lida. */
function Quem({ c, visao, eu }: { c: Conversa; visao: string; eu: string }) {
  if (c.rascunhos > 0 && c.quantas === 1) return <em className="rascunho">{tr("Rascunho")}</em>;
  if (visao === "enviados" || visao === "programados" || (c.participantes.length === 1 && nomeDe(c.participantes[0], eu) === "eu" && c.para.length)) {
    return <>{tr("Para: ") + (c.para.map((p) => (c.para.length > 1 ? primeiroNome(nomeDe(p, eu)) : nomeDe(p, eu))).join(", ") || tr("(ninguém)"))}{c.rascunhos > 0 && <>, <em className="rascunho">{tr("Rascunho")}</em></>}</>;
  }
  const ps = c.participantes, um = ps.length === 1;
  const mostra = ps.length > 3 ? [ps[0], ...ps.slice(-2)] : ps;
  return <>{mostra.map((p, i) => (
    <span key={p.email + i}>{i > 0 && (ps.length > 3 && i === 1 ? " .. " : ", ")}<span className={p.naoLida ? "nl" : ""}>{um ? nomeDe(p, eu) : primeiroNome(nomeDe(p, eu))}</span></span>
  ))}{c.rascunhos > 0 && <>, <em className="rascunho">{tr("Rascunho")}</em></>}{c.quantas > 1 && <span className="n">{c.quantas}</span>}</>;
}

const enderecoPeloNome = (a: { mensagem: number; nome: string }) => `/api/mensagens/${a.mensagem}/partes/0?nome=${encodeURIComponent(a.nome)}`;

const Seta = ({ n, t }: { n: string; t: string }) => <span className="ja-feito" role="img" aria-label={t} title={t}><Icone n={n} t={18} /></span>;

function Linha({ ocultos, aberta, marcador, c, visao, busca, eu, cursor, sel, marcar, href, agir, abrir, pegar, arrastada }: { ocultos: Set<number>; aberta: boolean; marcador: boolean; pegar: (e: React.PointerEvent<HTMLElement>) => void; arrastada: boolean; abrir?: () => void; c: Conversa; visao: string; busca: boolean; eu: string; cursor: boolean; sel: boolean; marcar: (faixa: boolean) => void; href: string; agir: Agir }) {
  const chips = c.etiquetas.filter((e) => "marcador:" + e.id !== visao && ((e.papel === "marcador" && !ocultos.has(e.id)) || (e.papel === "entrada" && (busca || visao !== "entrada"))));
  const descarte = visao === "lixeira" || visao === "spam";
  return (
    <li id={"linha-" + c.id} className={"linha" + (cursor ? " cursor" : "") + (aberta ? " aberta" : "") + (c.naoLida ? " nao-lida" : "") + (sel ? " sel" : "") + (c.arquivos.length ? " com-anexos" : "") + (arrastada ? " arrastada" : "")} onPointerDown={pegar} onDragStart={(e) => e.preventDefault()}>
      <span className="pegador"><Icone n="drag_indicator" t={18} /></span>
      <button type="button" className="redondo caixinha" role="checkbox" aria-checked={sel} aria-label={tr`Selecionar ${c.assunto || tr("conversa")}`} onClick={(e) => marcar(e.shiftKey)}><Icone n={sel ? "check_box" : "check_box_outline_blank"} /></button>
      {visao === "lixeira" ? <Botao n="delete" dica={tr("Excluir definitivamente")} className="de-vez" onClick={() => agir([c], "definitivo")} /> : <button type="button" className={"redondo estrela" + (c.estrela ? " ligada" : "")} aria-pressed={c.estrela} aria-label={c.estrela ? tr("Com estrela") : tr("Sem estrela")} onClick={() => agir([c], c.estrela ? "sem-estrela" : "estrela")}><Icone n={c.estrela ? "star-fill" : "star"} /></button>}
      {marcador && visao !== "lixeira" && visao !== "spam" && <Botao n={c.importante ? "label_important-fill" : "label_important"} dica={c.importante ? tr("Importante. Clique para desmarcar") : tr("Não importante. Clique para marcar")} className={"so-mesa importancia" + (c.importante ? " ligada" : "")} onClick={() => agir([c], c.importante ? "nao-importante" : "importante")} />}
      <a href={href} className="linha-link" onClick={(e) => { if (abrir && !e.ctrlKey && !e.metaKey) { e.preventDefault(); abrir(); } }}>
        <span className="quem">{c.respondida && <Seta n="reply" t={tr("Respondida")} />}{c.encaminhada && <Seta n="forward" t={tr("Encaminhada")} />}<Quem c={c} visao={visao} eu={eu} /></span>
        <span className="conteudo">
          {chips.length > 0 && <span className="chips">{chips.slice(0, 3).map((e) => <Chip key={e.id} e={e} />)}</span>}
          <span className="assunto">{c.assunto || tr("(sem assunto)")}</span><span className="previa">{c.previa && <><span className="so-mesa"> - </span>{c.previa}</>}</span>
        </span>
        {c.anexos && <span className="clipe" title={tr("Tem anexo")}><Icone n="attach_file" t={18} /></span>}
        {visao !== "programados" ? <time dateTime={c.data} title={dataCompleta(c.data)}>{dataLista(c.data)}</time>
          : c.quando ? <time className="marcada" dateTime={c.quando} title={tr`Envio programado para ${dataProgramada(new Date(c.quando))}`}>{dataProgramadaCurta(c.quando)}</time> : <time className="marcada rascunho">{tr("Não enviada")}</time>}
      </a>
      {c.arquivos.length > 0 && (
        <span className="linha-anexos">
          {c.arquivos.slice(0, 2).map((a, i) => (
            <a key={i} href={enderecoPeloNome(a)} title={a.nome} onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); verArquivos(c.arquivos.map((x) => ({ url: enderecoPeloNome(x), nome: x.nome })), i); }}><Selo nome={a.nome} t={16} /><span>{a.nome}</span></a>))}
          {c.arquivos.length > 2 && <a href={href} className="mais-anexos">+{c.arquivos.length - 2}</a>}
        </span>
      )}
      <span className="rapidas">
        {visao === "entrada" && <Botao n="archive" dica={tr("Arquivar")} onClick={() => agir([c], "arquivar")} />}
        {descarte ? <Botao n="move_to_inbox" dica={tr("Mover para a Caixa de entrada")} onClick={() => agir([c], "entrada")} /> : <Botao n="delete" dica={tr("Excluir")} onClick={() => agir([c], "lixeira")} />}
        <Botao n={c.naoLida ? "mark_email_read" : "mark_email_unread"} dica={c.naoLida ? tr("Marcar como lida") : tr("Marcar como não lida")} onClick={() => agir([c], c.naoLida ? "lida" : "nao-lida")} />
      </span>
    </li>
  );
}

export function AcoesConversa({ visao, conversas, pastas, fazer, levar, filtrar }: { filtrar: () => void; levar: (destino: string) => void; visao: string; conversas: Conversa[]; pastas: Pasta[]; fazer: (acao: string, marcador?: number) => void }) {
  const naoLida = conversas.some((c) => c.naoLida);
  const naEntrada = conversas.some((c) => c.etiquetas.some((e) => e.papel === "entrada"));
  const descarte = visao === "lixeira" || visao === "spam", paraTarefas = useContext(ParaTarefas);
  return (
    <ComTexto.Provider value={useEscrever().pref.botoesTexto}>
      <span className="grupo">
        {!descarte && naEntrada && <Botao n="archive" dica={tr("Arquivar")} onClick={() => fazer("arquivar")} />}
        {visao === "spam" ? <button type="button" className="texto" onClick={() => fazer("nao-spam")}>{tr("Não é spam")}</button> : visao !== "lixeira" && <Botao n="report" dica={tr("Denunciar spam")} onClick={() => fazer("spam")} />}
        {descarte ? <button type="button" className="texto" onClick={() => fazer("definitivo")}>{tr("Excluir definitivamente")}</button> : <Botao n="delete" dica={tr("Excluir")} onClick={() => fazer("lixeira")} />}
      </span>
      <span className="grupo">
        <Botao n={naoLida ? "mark_email_read" : "mark_email_unread"} dica={naoLida ? tr("Marcar como lida") : tr("Marcar como não lida")} onClick={() => fazer(naoLida ? "lida" : "nao-lida")} />
        {(visao === "lixeira" || (!descarte && !naEntrada)) && <Botao n="move_to_inbox" dica={tr("Mover para a Caixa de entrada")} onClick={() => fazer("entrada")} />}
        <MenuMover visao={visao} pastas={pastas} levar={levar} />
        {!descarte && <MenuMarcadores conversas={conversas} pastas={pastas} fazer={fazer} />}
        <Menu botao={(abrir) => <Botao n="more_vert" dica={tr("Mais")} onClick={abrir} />}>
          {(fechar) => <>
            {!descarte && ([["importante", tr("Marcar como importante"), conversas.some((c) => !c.importante)], ["nao-importante", tr("Marcar como não importante"), conversas.some((c) => c.importante)]] as const).map(([a, t, serve]) => serve && <button key={a} type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); fazer(a); }}><Icone n={a === "importante" ? "label_important-fill" : "label_important"} />{t}</button>)}
            <button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); filtrar(); }}><Icone n="filter_alt" />{tr("Filtrar mensagens assim")}</button>
            {!descarte && <button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); paraTarefas(conversas); }}><Icone n="add_task" />{tr("Adicionar às Tarefas")}</button>}</>}
        </Menu>
      </span>
    </ComTexto.Provider>
  );
}

/** O mesmo que arrastar, para o celular e o teclado. */
function MenuMover({ visao, pastas, levar }: { visao: string; pastas: Pasta[]; levar: (destino: string) => void }) {
  const [f, setF] = useState("");
  const fixos: [string, string, string][] = [["entrada", tr("Caixa de entrada"), "inbox"], ["spam", tr("Spam"), "report"], ["lixeira", tr("Lixeira"), "delete"]];
  const serve = (d: string, nome: string) => aceita(visao, d) && nome.toLowerCase().includes(f.toLowerCase());
  const ms = pastas.filter((p) => p.papel === "marcador" && serve("marcador:" + p.id, p.nome)), fs = fixos.filter(([d, n]) => serve(d, n));
  if (!aceita(visao, "entrada") && !aceita(visao, "marcador:0")) return null;
  return (
    <Menu botao={(abrir) => <Botao n="drive_file_move" dica={tr("Mover para")} onClick={() => { setF(""); abrir(); }} />}>
      {(fechar) => (
        <div className="menu-marcadores">
          <p className="menu-titulo">{tr("Mover para:")}</p>
          <input type="text" aria-label={tr("Procurar destino")} autoFocus value={f} onChange={(e) => setF(e.target.value)} />
          <div className="rolagem">
            {ms.map((p) => <button key={p.id} type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); levar("marcador:" + p.id); }}><span className={"etq cor-" + (p.cor || "padrao")}><Icone n={p.cor ? "label-fill" : "label"} /></span>{p.nome}</button>)}
            {ms.length > 0 && fs.length > 0 && <hr />}
            {fs.map(([d, n, ic]) => <button key={d} type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); levar(d); }}><Icone n={ic} />{n}</button>)}
            {!ms.length && !fs.length && <p className="menu-titulo">{tr("Nada com esse nome.")}</p>}
          </div>
        </div>
      )}
    </Menu>
  );
}

function MenuMarcadores({ conversas, pastas, fazer }: { conversas: Conversa[]; pastas: Pasta[]; fazer: (acao: string, marcador?: number) => void }) {
  const [f, setF] = useState("");
  const ms = pastas.filter((p) => p.papel === "marcador" && p.nome.toLowerCase().includes(f.toLowerCase()));
  return (
    <Menu botao={(abrir) => <Botao n="label" dica={tr("Marcadores")} onClick={() => { setF(""); abrir(); }} />}>
      {() => (
        <div className="menu-marcadores">
          <p className="menu-titulo">{tr("Aplicar marcador:")}</p>
          <input type="text" aria-label={tr("Procurar marcador")} autoFocus value={f} onChange={(e) => setF(e.target.value)} />
          <div className="rolagem">{ms.map((p) => {
            const n = conversas.filter((c) => c.etiquetas.some((e) => e.id === p.id)).length;
            return (
              <button key={p.id} type="button" role="menuitemcheckbox" aria-checked={n === 0 ? false : n === conversas.length ? true : "mixed"} className="menu-item"
                onClick={() => fazer(n === conversas.length ? "desmarcar" : "marcar", p.id)}>
                <Icone n={n === 0 ? "check_box_outline_blank" : n === conversas.length ? "check_box" : "indeterminate_check_box"} />{p.nome}</button>
            );
          })}{!ms.length && <p className="menu-titulo">{tr("Nenhum marcador. Crie um no menu ao lado.")}</p>}</div>
        </div>
      )}
    </Menu>
  );
}
