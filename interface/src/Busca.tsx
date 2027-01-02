import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ler, type Conversa, type Pasta, type Pessoa } from "./api";
import { alternarTermo, COMPLETAR, comValores, IGUAIS, marcadorNaBusca, op, partes, RAPIDOS, refinar, refinos, temTermo, valores, type Refino } from "./consulta";
import { sem, usePessoas } from "./Destinatarios";
import { Avatar, Botao, Icone, Menu } from "./pecas";
import { PainelPesquisa, type EstadoPainel } from "./Pesquisa";
import { dataLista, FUSO, linkRota, nomeDe, useFora } from "./util";
import { tr } from "./idioma";

const ehLetra = (c?: string) => !!c && /[\p{L}\p{N}]/u.test(c);
const comeca = (s: string, t: string) => sem(s).split(/[^\p{L}\p{N}]+/u).some((_, i, ps) => ps.slice(i).join(" ").startsWith(t));

/** Negrito: o começo de uma palavra ou, se não houver, a primeira vez que aparece. No assunto, a palavra inteira. */
export function Realce({ s, termos, inteira }: { s: string; termos: string[]; inteira?: boolean }) {
  const cs = [...s], dobradas = cs.map((c) => sem(c) || c), forte = new Array<boolean>(cs.length).fill(false);
  for (const t of termos.map((x) => [...sem(x)]).filter((x) => x.length)) {
    const aqui = (i: number) => t.every((c, k) => dobradas[i + k] === c);
    let primeira = -1, achou = false;
    for (let i = 0; i + t.length <= cs.length && !(achou && !inteira); i++) {
      if (!aqui(i)) continue;
      if (primeira < 0) primeira = i;
      if (ehLetra(cs[i - 1])) continue;
      achou = true;
      let f = i + t.length;
      while (inteira && ehLetra(cs[f])) f++;
      forte.fill(true, i, f);
    }
    if (!achou && !inteira && primeira >= 0) forte.fill(true, primeira, primeira + t.length);
  }
  const r: ReactNode[] = [];
  for (let i = 0; i < cs.length;) {
    let f = i;
    while (f < cs.length && forte[f] === forte[i]) f++;
    const x = cs.slice(i, f).join("");
    r.push(forte[i] ? <b key={i}>{x}</b> : x);
    i = f;
  }
  return <>{r}</>;
}

/** Os nomes da conversa: quem escreveu e depois quem recebeu. */
function nomes(c: Conversa, eu: string) {
  const vistos = new Set<string>();
  return [...c.participantes, ...c.para].map((p) => nomeDe(p, eu) === tr("eu") ? tr("eu") : p.nome || p.email).filter((n) => n && !vistos.has(n) && vistos.add(n)).join(", ");
}

/** As mensagens que combinam com o que está escrito. Um pedido por vez: enquanto um não volta, só o texto mais novo espera. */
function useMensagens(q: string, individual: boolean, versao: number) {
  const [r, setR] = useState<Conversa[]>([]);
  const guardadas = useRef(new Map<string, Conversa[]>()), querida = useRef(""), andando = useRef(false);
  useEffect(() => { guardadas.current.clear(); }, [individual, versao]);
  useEffect(() => {
    querida.current = q;
    const pedir = async () => {
      const alvo = querida.current;
      // Se "xyz" não achou nada, "xyzw" também não acha.
      const semNada = () => !/[:"(){}|]|(^|\s)-|\bO[RU]\b/.test(alvo) && [...guardadas.current].some(([k, l]) => !l.length && alvo.startsWith(k));
      const tem = guardadas.current.get(alvo) ?? (semNada() ? [] : undefined);
      if (!alvo || tem) { setR(tem ?? []); return; }
      if (andando.current) return;
      andando.current = true;
      const l = await ler<Conversa[]>(`/sugestoes?q=${encodeURIComponent(alvo)}&individual=${individual ? 1 : 0}&fuso=${FUSO}`).catch(() => undefined);
      andando.current = false;
      if (l) { if (guardadas.current.size > 200) guardadas.current.clear(); guardadas.current.set(alvo, l); }
      if (querida.current !== alvo) pedir(); else setR(l ?? []);
    };
    pedir();
  }, [q, individual, versao]);
  return q ? r : [];
}

interface Item { chave: string; grupo: number; classe?: string; conteudo: ReactNode; escolher: () => void; href?: string; tirar?: () => void }
interface Props {
  chave: string; atual: string; pasta: boolean; eu: string; pastas: Pasta[]; individual: boolean; versao: number; painel?: EstadoPainel; mudarPainel: (e?: EstadoPainel) => void;
  pesquisar: (q: string) => void; abrirRascunho: (c: Conversa) => void; alternarMenu: () => void; avisar: (t: string) => void; salvouFiltro: () => void;
}

/** A caixa de pesquisa do topo, com as sugestões a cada letra. */
/** `pasta`: o texto é o da pasta aberta (op("em:enviados")), e não uma pesquisa feita. */
export function Busca({ chave, atual, pasta, eu, pastas, individual, versao, painel, mudarPainel, pesquisar, abrirRascunho, alternarMenu, avisar, salvouFiltro }: Props) {
  const [texto, setTexto] = useState(atual), [aberta, setAberta] = useState(false), [cursor, setCursor] = useState("");
  const [feitas, setFeitas] = useState<string[]>([]);
  const campo = useRef<HTMLInputElement>(null);
  const area = useFora<HTMLDivElement>(aberta || !!painel, () => { setAberta(false); mudarPainel(undefined); });
  const [folga, setFolga] = useState(false); // pouco depois de abrir a caixa, para as pessoas já estarem aqui na primeira letra
  const pessoas = usePessoas(aberta || folga);
  useEffect(() => { const t = setTimeout(() => setFolga(true), 500); return () => clearTimeout(t); }, []);
  const q = texto.trim();
  const mensagens = useMensagens(aberta ? q : "", individual, versao);
  useEffect(() => { setTexto(atual); setAberta(false); }, [chave, atual]);
  useEffect(() => { if (aberta) ler<string[]>("/pesquisas").then(setFeitas, () => {}); }, [aberta]);
  useEffect(() => { if (cursor) document.querySelector("#pesq [aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [cursor]);

  const abrir = () => { mudarPainel(undefined); setAberta(true); setCursor(""); };
  const fechar = () => { setAberta(false); setCursor(""); campo.current?.blur(); };
  const ir = (x: string) => {
    const t = x.trim();
    if (pasta && t === atual) return fechar();
    setTexto(t); fechar(); pesquisar(t);
    if (t) api("POST", "/pesquisas", { texto: t }).catch(() => {});
  };
  const esquecer = (t: string) => { setFeitas((l) => l.filter((x) => x !== t)); setCursor(""); api("DELETE", "/pesquisas", { texto: t }).catch((e) => avisar((e as Error).message)); };

  const itens = useMemo(() => {
    const r: Item[] = [];
    const { aberto, operadores, livres } = partes(texto), livre = livres.join(" "), s = sem(livre);
    const campoAberto = aberto ? IGUAIS[aberto.campo] ?? aberto.campo : "", v = sem(aberto?.valor ?? "");
    const completar = (t: string) => ir([...(aberto?.antes ?? []), t].join(" "));

    const antigas = !q ? feitas.slice(0, 7) : feitas.filter((x) => sem(x) !== sem(q) && sem(x).startsWith(sem(q))).slice(0, 3);
    for (const x of antigas) r.push({ chave: "h" + x, grupo: 0, conteudo: <><Icone n="history" /><span className="pesq-texto"><Realce s={x} termos={q ? [q] : []} /></span></>, escolher: () => ir(x), tirar: () => esquecer(x) });

    if (COMPLETAR[campoAberto]) {
      for (const [valor, nome] of COMPLETAR[campoAberto].map(([x, n]) => [op(`${campoAberto}:${x}`).replace(/^.*:/, ""), n]).filter(([x, n]) => sem(x).startsWith(v) || comeca(n, v)))
        r.push({ chave: "v" + valor, grupo: 0, conteudo: <><Icone n="search" /><span className="pesq-texto">{op(campoAberto + ":")}<Realce s={valor} termos={[v]} /><small>{nome}</small></span></>, escolher: () => completar(op(`${campoAberto}:${valor}`)) });
    }
    const etiqueta = campoAberto === "marcador" || campoAberto === "em" && !!v ? v : !aberto ? s : "";
    if (etiqueta || campoAberto === "marcador") {
      for (const p of pastas.filter((x) => x.papel === "marcador" && (!etiqueta || comeca(x.nome, etiqueta) || marcadorNaBusca(x.nome).replace(/^\w+:"?/, "").startsWith(etiqueta))).slice(0, campoAberto === "marcador" ? 8 : 2))
        r.push({ chave: "m" + p.id, grupo: 0, conteudo: <><span className={"etq cor-" + (p.cor || "padrao")}><Icone n="label-fill" /></span><span className="pesq-texto"><Realce s={p.nome} termos={[etiqueta]} /><small>{tr("Marcador")}</small></span></>, escolher: () => (aberto ? completar(marcadorNaBusca(p.nome)) : ir([marcadorNaBusca(p.nome), ...operadores].join(" "))) });
    }
    const dePessoa = ["de", "para", "cc", "cco"].includes(campoAberto), alvo = dePessoa ? v : aberto ? "" : s;
    if (alvo || dePessoa) {
      // Primeiro nome e endereço valem mais que o sobrenome; no mais, com quem a pessoa mais fala.
      const nota = (p: Pessoa) => (!alvo ? 0 : sem(p.nome || p.email).startsWith(alvo) ? 0 : p.email.startsWith(alvo) ? 1 : comeca(p.nome, alvo) ? 2 : comeca(p.email, alvo) || (alvo.includes("@") && p.email.includes(alvo)) ? 3 : 9);
      const max = dePessoa ? 6 : alvo.length > 1 ? 4 : 2;
      for (const { p } of pessoas.map((x) => ({ p: x, n: nota(x) })).filter((x) => x.n < 9).sort((a, b) => a.n - b.n).slice(0, max))
        r.push({ chave: "p" + p.email, grupo: 0, classe: "alta", conteudo: <><Avatar nome={p.nome} email={p.email} t={32} /><span className="pesq-duas"><strong><Realce s={p.nome || p.email} termos={[alvo]} /></strong>{p.nome && <small><Realce s={p.email} termos={[alvo]} /></small>}</span></>, escolher: () => (dePessoa ? completar(op(`${campoAberto}:${p.email}`)) : ir([p.email, ...operadores].join(" "))) });
    }
    for (const c of mensagens) {
      const rascunho = c.rascunhos > 0 && c.quantas === 1;
      r.push({
        chave: "c" + c.id, grupo: 1, classe: "alta", href: linkRota("todos", q, 1, c.id),
        conteudo: <><Icone n="mail-fill" /><span className="pesq-duas"><strong><Realce s={c.assunto || tr("(sem assunto)")} termos={livres} inteira /></strong><small>{rascunho && <em className="rascunho">{tr("Rascunho")}</em>}{rascunho && c.para.length > 0 && ", "}<Realce s={rascunho ? c.para.map((p) => p.nome || p.email).join(", ") : nomes(c, eu)} termos={livres} /></small></span>
          <span className="pesq-data">{c.anexos && <Icone n="attachment" t={18} />}{c.anexos && <span className="so-leitor">{tr("Com anexo,")} </span>}<time dateTime={c.data}>{dataLista(c.data)}</time></span></>,
        escolher: () => { if (rascunho) { fechar(); setTexto(atual); abrirRascunho(c); } else { fechar(); location.hash = linkRota("todos", q, 1, c.id); } },
      });
    }
    if (q) r.push({ chave: "todos", grupo: 2, conteudo: <><Icone n="search" /><span className="pesq-texto">{tr("Todos os resultados da pesquisa por \"")}{q}"</span><span className="pesq-data so-mesa">{tr("Pressione ENTER")}</span></>, escolher: () => ir(q) });
    return r;
  }, [texto, feitas, pessoas, mensagens, pastas, atual, eu]); // eslint-disable-line

  const vale = itens.findIndex((x) => x.chave === cursor); // pela chave: as sugestões chegam aos poucos
  return (
    <div className="busca-area" ref={area} onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setAberta(false); }}>
      <form className={"busca" + (painel || aberta ? " aberta" : "")} role="search" onSubmit={(e) => { e.preventDefault(); ir(texto); }}>
        {aberta ? <button type="button" className="redondo so-movel" aria-label={tr("Voltar")} onClick={() => { setTexto(atual); fechar(); }}><Icone n="arrow_back" t={24} /></button>
          : <button type="button" className="redondo so-movel" aria-label={tr("Menu principal")} onClick={alternarMenu}><Icone n="menu" t={24} /></button>}
        <button className="redondo so-mesa" aria-label={tr("Pesquisar")}><Icone n="search" t={24} /></button>
        <input ref={campo} type="text" enterKeyHint="search" autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label={tr("Pesquisar e-mail")} placeholder={tr("Pesquisar e-mail")} value={texto}
          role="combobox" aria-expanded={aberta} aria-controls="pesq" aria-autocomplete="list" aria-activedescendant={aberta && vale >= 0 ? "pesq-" + vale : undefined}
          onFocus={() => { if (pasta && texto === atual) setTexto(atual + " "); abrir(); }} onPointerDown={() => { if (document.activeElement === campo.current) abrir(); }} onChange={(e) => { setTexto(e.target.value); abrir(); }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!aberta) return abrir();
              const n = itens.length + 1; // uma posição a mais: a do texto digitado
              setCursor(itens[(vale + 1 + (e.key === "ArrowDown" ? 1 : n - 1)) % n - 1]?.chave ?? "");
            } else if (e.key === "Enter" && aberta && vale >= 0) { e.preventDefault(); itens[vale].escolher(); }
            else if (e.key === "Delete" && vale >= 0 && itens[vale].tirar) { e.preventDefault(); itens[vale].tirar!(); }
          }} />
        {texto && <Botao n="close" dica={tr("Limpar pesquisa")} t={24} onClick={() => { setTexto(""); fechar(); if (atual) location.hash = "#entrada"; }} />}
        <Botao n="tune" dica={tr("Mostrar opções de pesquisa")} t={24} className="opcoes-busca" onClick={() => { setAberta(false); mudarPainel(painel ? undefined : { busca: q, passo: "criterios" }); }} />
      </form>
      {aberta && !painel && (
        <div className="pesq">
          <div className="atalhos" role="group" aria-label={tr("Filtros da pesquisa")}>
            {RAPIDOS.map(([t, nome]) => { const l = temTermo(texto, t); return <button key={t} type="button" className="atalho" aria-pressed={l} onPointerDown={(e) => e.preventDefault()} onClick={() => { setTexto(alternarTermo(texto, t)); setCursor(""); campo.current?.focus(); }}>{l && <Icone n="check" t={16} />}{nome}</button>; })}
          </div>
          <div id="pesq" role="listbox" aria-label={tr("Sugestões")} onPointerDown={(e) => { if (e.pointerType === "mouse" && e.button === 0) e.preventDefault(); }}>
            {itens.map((x, i) => {
              const p = {
                id: "pesq-" + i, role: "option", "aria-selected": i === vale, tabIndex: -1,
                className: "pesq-item" + (x.classe ? " " + x.classe : "") + (i > 0 && itens[i - 1].grupo !== x.grupo ? " divisa" : ""),
                onClick: (e: React.MouseEvent) => { if (x.href && (e.ctrlKey || e.metaKey || e.shiftKey)) return; e.preventDefault(); x.escolher(); },
              };
              return x.href ? <a key={x.chave} href={x.href} {...p}>{x.conteudo}</a> : (
                <div key={x.chave} {...p}>{x.conteudo}{x.tirar && <button type="button" tabIndex={-1} className="redondo pesq-tirar" aria-label={tr("Remover das pesquisas recentes")} title={tr("Remover")} onClick={(e) => { e.stopPropagation(); x.tirar!(); }}><Icone n="close" t={18} /></button>}</div>
              );
            })}
          </div>
        </div>
      )}
      {painel && <PainelPesquisa key={painel.filtro?.id ?? "novo"} estado={painel} pastas={pastas} individual={individual} mudar={mudarPainel} pesquisar={ir} avisar={avisar} salvou={salvouFiltro} />}
    </div>
  );
}

function Ficha({ nome, ligada, tirar, children }: { nome: string; ligada: boolean; tirar: () => void; children: (fechar: () => void) => ReactNode }) {
  return (
    <span className={"ficha-filtro" + (ligada ? " ligada" : "")}>
      <Menu botao={(abrir, aberto) => <button type="button" className="atalho" aria-haspopup="true" aria-expanded={aberto} aria-pressed={ligada} onClick={abrir}><span>{nome}</span>{!ligada && <Icone n="arrow_drop_down" t={18} />}</button>}>{children}</Menu>
      {ligada && <button type="button" className="ficha-tirar" aria-label={tr`Tirar o filtro ${nome}`} onClick={tirar}><Icone n="close" t={16} /></button>}
    </span>
  );
}

const ehEu = (e: string) => /^(eu|me|mim|ich|mir|mich)$/i.test(e);

/** Um clique na pessoa já filtra. Para escolher várias, marque pela foto e clique em Aplicar. */
function QuaisPessoas({ marcadas, aplicar, eu }: { marcadas: string[]; aplicar: (es: string[]) => void; eu: Pessoa }) {
  const pessoas = usePessoas(), [t, setT] = useState(""), [es, setEs] = useState(marcadas.map((e) => (ehEu(e) ? "mim" : e))), q = sem(t.trim());
  const quem = (e: string): Pessoa => (e === "mim" ? eu : pessoas.find((p) => p.email === e.toLowerCase()) ?? { nome: "", email: e.replace(/"/g, "") });
  const combina = (p: Pessoa) => !q || comeca(p.nome, q) || comeca(p.email, q) || p.email.startsWith(q);
  const achadas = pessoas.filter((p) => p.email !== eu.email && !es.includes(p.email) && combina(p)).slice(0, 30).map((p) => p.email);
  const lista = [...es, ...(!es.includes("mim") && combina(eu) ? ["mim"] : []), ...achadas];
  const novo = t.trim().replace(/[\s"(){}]+/g, " ").trim(), livre = novo && !achadas.length ? [novo.includes(" ") ? `"${novo}"` : novo] : [];
  const marcar = (e: string) => { setEs(es.includes(e) ? es.filter((y) => y !== e) : [...es, e]); setT(""); };
  return (
    <form className="refino" onSubmit={(e) => { e.preventDefault(); aplicar(t.trim() ? [...es, ...(achadas.length ? achadas.slice(0, 1) : livre)] : es); }}>
      <input type="text" autoFocus autoComplete="off" value={t} placeholder={tr("Nome ou e-mail")} aria-label={tr("Nome ou e-mail")} onChange={(e) => setT(e.target.value)} />
      <div className="rolagem">{lista.map((e) => { const p = quem(e), nome = p.nome || p.email; return (
        <div key={e} className={"pessoa-filtro" + (es.includes(e) ? " marcada" : "")}>
          <label title={tr("Selecionar")}><Avatar nome={p.nome} email={p.email} t={36} /><input type="checkbox" aria-label={tr`Selecionar ${nome}`} checked={es.includes(e)} onChange={() => marcar(e)} /></label>
          <button type="button" className="pesq-duas" onClick={() => (es.length ? marcar(e) : aplicar([e]))}><strong>{nome}</strong><small>{p.email}</small></button>
        </div>); })}</div>
      {(es.length > 0 || marcadas.length > 0 || livre.length > 0) && <div className="dialogo-pe"><button className="texto">{tr("Aplicar")}</button></div>}
    </form>
  );
}

const PERIODOS: [string, string][] = [["", tr("Qualquer período")], [op("mais_antigo_que:7d"), tr("Há mais de uma semana")], [op("mais_antigo_que:1m"), tr("Há mais de um mês")], [op("mais_antigo_que:6m"), tr("Há mais de seis meses")], [op("mais_antigo_que:1y"), tr("Há mais de um ano")]];
const nomePeriodo = (ts: string[]) => (!ts.length ? tr("Qualquer período") : (ts.length === 1 && (op(ts[0]) === op("mais_novo_que:7d") ? tr("Últimos 7 dias") : PERIODOS.find(([v]) => v === op(ts[0]))?.[1])) || tr("Intervalo personalizado"));

function Periodo({ atual, aplicar }: { atual: string[]; aplicar: (t: string) => void }) {
  const [outro, setOutro] = useState(false), [de, setDe] = useState(""), [ate, setAte] = useState("");
  const dia = (x: string, mais: number) => { const d = new Date(x + "T12:00"); d.setDate(d.getDate() + mais); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
  const linha = (nome: string, marcada: boolean, f: () => void) => <button key={nome} type="button" role="menuitemradio" aria-checked={marcada} className="menu-item" onClick={f}><span className="marca-menu">{marcada && <Icone n="check" t={18} />}</span>{nome}</button>;
  if (!outro) return <>{PERIODOS.map(([v, t]) => linha(t, v ? atual.length === 1 && op(atual[0]) === v : !atual.length, () => aplicar(v)))}<hr />{linha(tr("Intervalo personalizado..."), nomePeriodo(atual) === tr("Intervalo personalizado"), () => setOutro(true))}</>;
  return (
    <form className="refino" onSubmit={(e) => { e.preventDefault(); if (de || ate) aplicar([de && op("depois:" + dia(de, 0)), ate && op("antes:" + dia(ate, 1))].filter(Boolean).join(" ")); }}>
      <p className="menu-titulo">{tr("Intervalo personalizado")}</p>
      <label>{tr("De")} <input type="date" autoFocus value={de} max={ate || undefined} onChange={(e) => setDe(e.target.value)} /></label>
      <label>{tr("Até")} <input type="date" value={ate} min={de || undefined} onChange={(e) => setAte(e.target.value)} /></label>
      <div className="dialogo-pe"><button className="texto" disabled={!de && !ate}>{tr("Aplicar")}</button></div>
    </form>
  );
}

const TIPOS: [string, string][] = [["pdf", "PDF"], ["imagem", tr("Imagem")], ["zip", tr("Arquivo (zip)")], ["vídeo", tr("Vídeo")]];
const TIPOS_IGUAIS: Record<string, string> = { image: "imagem", video: "vídeo", compactado: "zip", document: "documento", spreadsheet: "planilha", presentation: "apresentação", bild: "imagem", dokument: "documento", tabelle: "planilha", präsentation: "apresentação", apresentacao: "apresentação", apresentaçao: "apresentação", apresentacão: "apresentação" };

/** Os filtros das pastas, dos marcadores e da página de resultados. O que está ligado vem primeiro. `busca` vazia é "Todos os e-mails". */
export function Refinar({ busca, eu, mudar, avancada }: { busca: string; eu: Pessoa; mudar: (q: string) => void; avancada: () => void }) {
  const pessoas = usePessoas(), tem = (r: Refino) => refinos(busca, r), por = (r: Refino, novo: string) => mudar(refinar(busca, r, novo));
  const quem = (campo: "de" | "para", titulo: string) => {
    const vs = valores(tem(campo)), n = vs[0] && (ehEu(vs[0]) ? eu.nome || eu.email : pessoas.find((p) => p.email === vs[0].toLowerCase())?.nome || vs[0].replace(/"/g, ""));
    return <Ficha nome={n ? `${titulo}: ${n}${vs.length > 1 ? ` +${vs.length - 1}` : ""}` : titulo} ligada={!!n} tirar={() => por(campo, "")}>{(fechar) => <QuaisPessoas marcadas={vs} eu={eu} aplicar={(es) => { fechar(); if (es.length || n) por(campo, comValores(campo, es)); }} />}</Ficha>;
  };
  const botao = (chave: string, nome: string, ligado: boolean, f: () => void) => <button key={chave} type="button" className="atalho" aria-pressed={ligado} onClick={f}>{ligado && <Icone n="check" t={16} />}{nome}</button>;
  const data = tem("data"), lida = tem("lida").length > 0, tipos = tem("anexo").map((t) => t.slice(t.indexOf(":") + 1).toLowerCase()).map((t) => TIPOS_IGUAIS[t] ?? t), anexo = tipos.length > 0;
  const outros = COMPLETAR.tem.slice(1).filter(([t]) => tipos.includes(t) && !TIPOS.some(([x]) => x === t));
  // Nos enviados e nos rascunhos, quem escreveu é sempre a pessoa: "De" só aparece com outro filtro ligado, e "Não lidas" não faz falta.
  const meus = /(^|\s)(em|in):(enviad[oa]s|sent|gesendet|rascunhos?|drafts?|entwurf|entwürfe)(?=\s|$)/i.test(busca), algum = anexo || data.length > 0 || tem("para").length > 0 || tem("de").length > 0;
  const partes: [string, boolean, ReactNode][] = [
    ["de", tem("de").length > 0, (!meus || algum) && quem("de", tr("De"))],
    ["data", data.length > 0, <Ficha nome={nomePeriodo(data)} ligada={data.length > 0} tirar={() => por("data", "")}>{(fechar) => <Periodo atual={data} aplicar={(t) => { fechar(); if (t || data.length) por("data", t); }} />}</Ficha>],
    ["anexo", anexo, <>{botao("anexo", tr("Com anexo"), anexo, () => por("anexo", anexo ? "" : op("tem:anexo")))}
      {anexo && [...TIPOS, ...outros].map(([t, nome]) => botao(t, nome, tipos.includes(t), () => por("anexo", op(tipos.includes(t) ? "tem:anexo" : "tem:" + t))))}</>],
    ["para", tem("para").length > 0, quem("para", tr("Para"))],
    ["lida", lida, (!meus || lida) && botao("lida", tr("Não lidas"), lida, () => por("lida", lida ? "" : op("está:não-lida")))],
  ];
  return (
    <div className="atalhos filtros-lista" role="group" aria-label={tr("Refinar a pesquisa")}><div>
      {[...partes.filter((x) => x[1]), ...partes.filter((x) => !x[1])].map(([k, , x]) => <Fragment key={k}>{x}</Fragment>)}
      <button type="button" className="texto" onClick={avancada}>{tr("Pesquisa avançada")}</button>
    </div></div>
  );
}
