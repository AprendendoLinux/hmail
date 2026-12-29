import { useEffect, useMemo, useState } from "react";
import type { Conversa, Evento, Lista, Pasta } from "./api";
import type { Agir } from "./Caixa";
import { Botao, Chip, Icone, Menu, tipoDeArquivo } from "./pecas";
import { ATALHOS, alternarTermo, temTermo } from "./consulta";
import { apertar, useAtalhos } from "./atalhos";
import { aceita, arrastar, movendo } from "./arrastar";
import { dataCompleta, dataLista, dataProgramada, dataProgramadaCurta, nomeDe, primeiroNome } from "./util";

interface Props {
  abrirRascunho: (c: Conversa) => void;
  lista?: Lista; visao: string; busca: string; titulo: string; pastas: Pasta[]; eu: string; individual: boolean; mudarBusca: (q: string) => void; avancada: () => void; filtrar: (cs: Conversa[]) => void; agir: Agir; levar: (cs: Conversa[], destino: string) => void; esvaziar: () => void; aoArrastar: (v: boolean) => void; carregando: boolean; atualizar: () => void;
  ativa: boolean; atalhos: boolean; lendo: number; sinc?: Evento; link: (id: number) => string; linkPagina: (p: number) => string;
}

export function ListaConversas({ lista, visao, busca, titulo, pastas, eu, individual, mudarBusca, avancada, filtrar, agir, levar, esvaziar, aoArrastar, abrirRascunho, carregando, atualizar, ativa, atalhos, lendo, sinc, link, linkPagina }: Props) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [ultimo, setUltimo] = useState(-1);
  const cs = lista?.conversas ?? [];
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
    const vao = sel.has(c.id) ? marcadas : [c], n = vao.length, o = individual ? ["mensagem", "mensagens"] : ["conversa", "conversas"];
    arrastar(e, {
      aceita: (d) => aceita(visao, d), texto: (d) => `${movendo(visao, d) ? "Mover" : "Marcar"} ${n} ${o[n > 1 ? 1 : 0]}`,
      comecou: () => { setArrastadas(vao.map((x) => x.id)); aoArrastar(true); },
      acabou: (d) => { setArrastadas([]); aoArrastar(false); if (d) { levar(vao, d); if (sel.has(c.id)) setSel(new Set()); } },
    });
  };
  // Cursor do teclado: fica na conversa que estava aberta, como no Gmail.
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
    I: noAlvo("lida"), U: noAlvo("nao-lida"), l: () => { if (!marcadas.length && onde >= 0) marcar(onde, false); setTimeout(() => apertar("Marcadores")); }, v: () => { if (!marcadas.length && onde >= 0) marcar(onde, false); setTimeout(() => apertar("Mover para")); }, ".": () => apertar("Mais"),
    "* a": () => escolher(() => true), "* n": () => escolher(() => false), "* r": () => escolher((c) => !c.naoLida), "* u": () => escolher((c) => c.naoLida), "* s": () => escolher((c) => c.estrela), "* t": () => escolher((c) => !c.estrela),
  });
  const pagina = lista?.pagina ?? 1, total = lista?.total ?? 0;
  const de = (pagina - 1) * 50 + 1, ate = Math.min(total, de + cs.length - 1);
  const estado = !marcadas.length ? "check_box_outline_blank" : marcadas.length === cs.length ? "check_box" : "indeterminate_check_box";

  return (
    <>
      <div className={"barra" + (marcadas.length ? " com-selecao" : "")}>
        <div className="grupo-sel">
          <Botao n={estado} dica="Selecionar" onClick={() => (marcadas.length ? setSel(new Set()) : escolher(() => true))} desligado={!cs.length} />
          <Menu botao={(abrir) => <Botao n="arrow_drop_down" dica="Escolher o que selecionar" className="estreito" onClick={abrir} />}>
            {(fechar) => ([["Todas", () => true], ["Nenhuma", () => false], ["Lidas", (c) => !c.naoLida], ["Não lidas", (c) => c.naoLida], ["Com estrela", (c) => c.estrela], ["Sem estrela", (c) => !c.estrela]] as [string, (c: Conversa) => boolean][])
              .map(([t, f]) => <button key={t} type="button" role="menuitem" className="menu-item" onClick={() => { escolher(f); fechar(); }}>{t}</button>)}
          </Menu>
        </div>
        {marcadas.length ? (
          <>
            <span className="quantas-sel so-movel">{marcadas.length}</span>
            <AcoesConversa visao={visao} conversas={marcadas} pastas={pastas} fazer={fazer} levar={levarMarcadas} filtrar={() => filtrar(marcadas)} />
          </>
        ) : <Botao n="refresh" dica="Atualizar" className={carregando ? "gira" : ""} onClick={atualizar} />}
        <span className="espaco" />
        {total > 0 && (
          <div className="paginas">
            <span>{de.toLocaleString("pt-BR")}–{ate.toLocaleString("pt-BR")} de {total.toLocaleString("pt-BR")}</span>
            <Botao n="chevron_left" dica="Mais recentes" desligado={pagina <= 1} onClick={() => (location.hash = linkPagina(pagina - 1))} />
            <Botao n="chevron_right" dica="Mais antigas" desligado={ate >= total} onClick={() => (location.hash = linkPagina(pagina + 1))} />
          </div>
        )}
      </div>
      {sinc && <div className="sinc" role="status"><span>Trazendo suas mensagens: {sinc.feito?.toLocaleString("pt-BR")} de {sinc.total?.toLocaleString("pt-BR")}</span><progress value={sinc.feito} max={sinc.total} /></div>}
      {(visao === "lixeira" || visao === "spam") && !busca && total > 0 && <div className="faixa-lixeira"><span>As mensagens que ficarem na pasta “{visao === "spam" ? "Spam" : "Lixeira"}” por mais de 30 dias serão excluídas automaticamente.</span><button type="button" className="texto" onClick={esvaziar}>{visao === "spam" ? "Excluir todas as mensagens de spam agora" : "Esvaziar a lixeira agora"}</button></div>}
      <h1 className={visao === "entrada" && !busca ? "titulo-visao so-movel" : "titulo-visao"}>{titulo}</h1>
      {busca && (
        <div className="atalhos" role="group" aria-label="Refinar a busca">
          {ATALHOS.map(([t, nome]) => { const l = temTermo(busca, t); return <button key={t} type="button" className="atalho" aria-pressed={l} onClick={() => mudarBusca(alternarTermo(busca, t))}>{l && <Icone n="check" t={16} />}{nome}</button>; })}
          <button type="button" className="texto" onClick={avancada}>Busca avançada</button>
        </div>
      )}
      {lista?.parcial && <p className="parcial" role="status">Ainda procurando no texto completo das mensagens. A lista se completa sozinha.</p>}
      {!lista ? <div className="carregando" aria-label="Carregando" /> : !cs.length ? <Vazio visao={visao} busca={busca} o={individual ? "mensagem" : "conversa"} parcial={lista.parcial} /> : (
        <ul className="lista" aria-label={individual ? "Mensagens" : "Conversas"}>
          {cs.map((c, i) => <Linha key={c.id} c={c} visao={visao} busca={!!busca} eu={eu} cursor={ativa && atalhos && c.id === cursor} sel={sel.has(c.id)} marcar={(f) => marcar(i, f)} href={link(c.id)} agir={agir} pegar={pegar(c)} arrastada={arrastadas.includes(c.id)} abrir={visao === "rascunhos" || (c.rascunhos > 0 && c.quantas === 1) ? () => abrirRascunho(c) : undefined} />)}
        </ul>
      )}
    </>
  );
}

function Vazio({ visao, busca, o, parcial }: { visao: string; busca: string; o: string; parcial: boolean }) {
  if (parcial) return null;
  const t: Record<string, string> = {
    entrada: "Sua Caixa de entrada está vazia. Tudo em dia!", estrela: `Nenhuma ${o} com estrela. Marque com estrela o que você quer achar depois.`,
    enviados: "Nenhuma mensagem enviada.", rascunhos: "Nenhum rascunho.", programados: "Nenhum envio programado. Para programar, clique na seta ao lado de “Enviar”.", spam: "Nenhum spam por aqui.", lixeira: "A lixeira está vazia.",
  };
  return <p className="vazio">{busca ? `Nenhuma ${o} encontrada. Tente outras palavras ou o endereço da pessoa.` : t[visao] ?? `Nenhuma ${o} com este marcador.`}</p>;
}

/** "Júlio, eu, Bruno 3", com destaque em quem tem mensagem não lida. */
function Quem({ c, visao, eu }: { c: Conversa; visao: string; eu: string }) {
  if (c.rascunhos > 0 && c.quantas === 1) return <em className="rascunho">Rascunho</em>;
  if (visao === "enviados" || visao === "programados" || (c.participantes.length === 1 && nomeDe(c.participantes[0], eu) === "eu" && c.para.length)) {
    return <>{"Para: " + (c.para.map((p) => (c.para.length > 1 ? primeiroNome(nomeDe(p, eu)) : nomeDe(p, eu))).join(", ") || "(ninguém)")}{c.rascunhos > 0 && <>, <em className="rascunho">Rascunho</em></>}</>;
  }
  const ps = c.participantes, um = ps.length === 1;
  const mostra = ps.length > 3 ? [ps[0], ...ps.slice(-2)] : ps;
  return <>{mostra.map((p, i) => (
    <span key={p.email + i}>{i > 0 && (ps.length > 3 && i === 1 ? " .. " : ", ")}<span className={p.naoLida ? "nl" : ""}>{um ? nomeDe(p, eu) : primeiroNome(nomeDe(p, eu))}</span></span>
  ))}{c.rascunhos > 0 && <>, <em className="rascunho">Rascunho</em></>}{c.quantas > 1 && <span className="n">{c.quantas}</span>}</>;
}

function Linha({ c, visao, busca, eu, cursor, sel, marcar, href, agir, abrir, pegar, arrastada }: { pegar: (e: React.PointerEvent<HTMLElement>) => void; arrastada: boolean; abrir?: () => void; c: Conversa; visao: string; busca: boolean; eu: string; cursor: boolean; sel: boolean; marcar: (faixa: boolean) => void; href: string; agir: Agir }) {
  const chips = c.etiquetas.filter((e) => "marcador:" + e.id !== visao && (e.papel === "marcador" || (e.papel === "entrada" && (busca || visao !== "entrada"))));
  const descarte = visao === "lixeira" || visao === "spam";
  return (
    <li id={"linha-" + c.id} className={"linha" + (cursor ? " cursor" : "") + (c.naoLida ? " nao-lida" : "") + (sel ? " sel" : "") + (c.arquivos.length ? " com-anexos" : "") + (arrastada ? " arrastada" : "")} onPointerDown={pegar} onDragStart={(e) => e.preventDefault()}>
      <span className="pegador"><Icone n="drag_indicator" t={18} /></span>
      <button type="button" className="redondo caixinha" role="checkbox" aria-checked={sel} aria-label={`Selecionar ${c.assunto || "conversa"}`} onClick={(e) => marcar(e.shiftKey)}><Icone n={sel ? "check_box" : "check_box_outline_blank"} /></button>
      {visao === "lixeira" ? <Botao n="delete" dica="Excluir definitivamente" className="de-vez" onClick={() => agir([c], "definitivo")} /> : <button type="button" className={"redondo estrela" + (c.estrela ? " ligada" : "")} aria-pressed={c.estrela} aria-label={c.estrela ? "Com estrela" : "Sem estrela"} onClick={() => agir([c], c.estrela ? "sem-estrela" : "estrela")}><Icone n={c.estrela ? "star-fill" : "star"} /></button>}
      <a href={href} className="linha-link" onClick={(e) => { if (abrir && !e.ctrlKey && !e.metaKey) { e.preventDefault(); abrir(); } }}>
        <span className="quem"><Quem c={c} visao={visao} eu={eu} /></span>
        <span className="conteudo">
          {chips.length > 0 && <span className="chips">{chips.slice(0, 3).map((e) => <Chip key={e.id} e={e} />)}</span>}
          <span className="assunto">{c.assunto || "(sem assunto)"}</span><span className="previa">{c.previa && <><span className="so-mesa"> - </span>{c.previa}</>}</span>
        </span>
        {c.anexos && <span className="clipe" title="Tem anexo"><Icone n="attach_file" t={18} /></span>}
        {visao !== "programados" ? <time dateTime={c.data} title={dataCompleta(c.data)}>{dataLista(c.data)}</time>
          : c.quando ? <time className="marcada" dateTime={c.quando} title={`Envio programado para ${dataProgramada(new Date(c.quando))}`}>{dataProgramadaCurta(c.quando)}</time> : <time className="marcada rascunho">Não enviada</time>}
      </a>
      {c.arquivos.length > 0 && (
        <span className="linha-anexos">
          {c.arquivos.slice(0, 2).map((a, i) => { const [ic, cor] = tipoDeArquivo(a.nome); return (
            <a key={i} href={`/api/mensagens/${a.mensagem}/partes/0?nome=${encodeURIComponent(a.nome)}`} target="_blank" rel="noreferrer" title={a.nome}><span style={{ color: cor }}><Icone n={ic} t={16} /></span><span>{a.nome}</span></a>); })}
          {c.arquivos.length > 2 && <a href={href} className="mais-anexos">+{c.arquivos.length - 2}</a>}
        </span>
      )}
      <span className="rapidas">
        {visao === "entrada" && <Botao n="archive" dica="Arquivar" onClick={() => agir([c], "arquivar")} />}
        {descarte ? <Botao n="move_to_inbox" dica="Mover para a Caixa de entrada" onClick={() => agir([c], "entrada")} /> : <Botao n="delete" dica="Excluir" onClick={() => agir([c], "lixeira")} />}
        <Botao n={c.naoLida ? "mark_email_read" : "mark_email_unread"} dica={c.naoLida ? "Marcar como lida" : "Marcar como não lida"} onClick={() => agir([c], c.naoLida ? "lida" : "nao-lida")} />
      </span>
    </li>
  );
}

export function AcoesConversa({ visao, conversas, pastas, fazer, levar, filtrar }: { filtrar: () => void; levar: (destino: string) => void; visao: string; conversas: Conversa[]; pastas: Pasta[]; fazer: (acao: string, marcador?: number) => void }) {
  const naoLida = conversas.some((c) => c.naoLida);
  const naEntrada = conversas.some((c) => c.etiquetas.some((e) => e.papel === "entrada"));
  const descarte = visao === "lixeira" || visao === "spam";
  return (
    <>
      <span className="grupo">
        {!descarte && naEntrada && <Botao n="archive" dica="Arquivar" onClick={() => fazer("arquivar")} />}
        {visao === "spam" ? <button type="button" className="texto" onClick={() => fazer("nao-spam")}>Não é spam</button> : visao !== "lixeira" && <Botao n="report" dica="Denunciar spam" onClick={() => fazer("spam")} />}
        {descarte ? <button type="button" className="texto" onClick={() => fazer("definitivo")}>Excluir definitivamente</button> : <Botao n="delete" dica="Excluir" onClick={() => fazer("lixeira")} />}
      </span>
      <span className="grupo">
        <Botao n={naoLida ? "mark_email_read" : "mark_email_unread"} dica={naoLida ? "Marcar como lida" : "Marcar como não lida"} onClick={() => fazer(naoLida ? "lida" : "nao-lida")} />
        {(visao === "lixeira" || (!descarte && !naEntrada)) && <Botao n="move_to_inbox" dica="Mover para a Caixa de entrada" onClick={() => fazer("entrada")} />}
        <MenuMover visao={visao} pastas={pastas} levar={levar} />
        {!descarte && <MenuMarcadores conversas={conversas} pastas={pastas} fazer={fazer} />}
        <Menu botao={(abrir) => <Botao n="more_vert" dica="Mais" onClick={abrir} />}>
          {(fechar) => <button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); filtrar(); }}><Icone n="filter_alt" />Filtrar mensagens assim</button>}
        </Menu>
      </span>
    </>
  );
}

/** O mesmo que arrastar, para o celular e o teclado. */
function MenuMover({ visao, pastas, levar }: { visao: string; pastas: Pasta[]; levar: (destino: string) => void }) {
  const [f, setF] = useState("");
  const fixos: [string, string, string][] = [["entrada", "Caixa de entrada", "inbox"], ["spam", "Spam", "report"], ["lixeira", "Lixeira", "delete"]];
  const serve = (d: string, nome: string) => aceita(visao, d) && nome.toLowerCase().includes(f.toLowerCase());
  const ms = pastas.filter((p) => p.papel === "marcador" && serve("marcador:" + p.id, p.nome)), fs = fixos.filter(([d, n]) => serve(d, n));
  if (!aceita(visao, "entrada") && !aceita(visao, "marcador:0")) return null;
  return (
    <Menu botao={(abrir) => <Botao n="drive_file_move" dica="Mover para" onClick={() => { setF(""); abrir(); }} />}>
      {(fechar) => (
        <div className="menu-marcadores">
          <p className="menu-titulo">Mover para:</p>
          <input type="text" aria-label="Procurar destino" autoFocus value={f} onChange={(e) => setF(e.target.value)} />
          <div className="rolagem">
            {ms.map((p) => <button key={p.id} type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); levar("marcador:" + p.id); }}><span className={"etq cor-" + (p.cor || "padrao")}><Icone n={p.cor ? "label-fill" : "label"} /></span>{p.nome}</button>)}
            {ms.length > 0 && fs.length > 0 && <hr />}
            {fs.map(([d, n, ic]) => <button key={d} type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); levar(d); }}><Icone n={ic} />{n}</button>)}
            {!ms.length && !fs.length && <p className="menu-titulo">Nada com esse nome.</p>}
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
    <Menu botao={(abrir) => <Botao n="label" dica="Marcadores" onClick={() => { setF(""); abrir(); }} />}>
      {() => (
        <div className="menu-marcadores">
          <p className="menu-titulo">Aplicar marcador:</p>
          <input type="text" aria-label="Procurar marcador" autoFocus value={f} onChange={(e) => setF(e.target.value)} />
          <div className="rolagem">{ms.map((p) => {
            const n = conversas.filter((c) => c.etiquetas.some((e) => e.id === p.id)).length;
            return (
              <button key={p.id} type="button" role="menuitemcheckbox" aria-checked={n === 0 ? false : n === conversas.length ? true : "mixed"} className="menu-item"
                onClick={() => fazer(n === conversas.length ? "desmarcar" : "marcar", p.id)}>
                <Icone n={n === 0 ? "check_box_outline_blank" : n === conversas.length ? "check_box" : "indeterminate_check_box"} />{p.nome}</button>
            );
          })}{!ms.length && <p className="menu-titulo">Nenhum marcador. Crie um no menu ao lado.</p>}</div>
        </div>
      )}
    </Menu>
  );
}
