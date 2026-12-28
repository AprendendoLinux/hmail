import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ler, type Config, type Conversa, type Evento, type Eu, type Lista, type Mensagem, type Pasta, type Preferencias } from "./api";
import { LISTA, ligarAtalhos, useAtalhos } from "./atalhos";
import { carregarFotos, meusEnderecos, souEu } from "./avatares";
import { Foto } from "./Perfil";
import { chegou } from "./notificar";
import { aplicarTema } from "./tema";
import { Avatar, Botao, Dialogo, Icone, Marca, Menu, Rodape } from "./pecas";
import { Lateral } from "./Lateral";
import { ListaConversas } from "./ListaConversas";
import { Leitura } from "./Leitura";
import { Contatos } from "./Contatos";
import { Escrever, Janelas, useControle, type Avisar } from "./Compositor";
import { Configuracoes } from "./Configuracoes";
import { PainelPesquisa, type EstadoPainel } from "./Pesquisa";
import { FUSO, linkRota, rotulo, useFora, useRota } from "./util";

export type Agir = (cs: Conversa[], acao: string, marcador?: number) => Promise<void>;
interface Aviso { texto: string; desfazer?: () => Promise<unknown>; acao?: { texto: string; ir: () => void }; ms?: number; n: number }

const feitos: Record<string, [string, string]> = {
  arquivar: ["Conversa arquivada.", "conversas arquivadas."],
  lixeira: ["Conversa movida para a lixeira.", "conversas movidas para a lixeira."],
  spam: ["Conversa marcada como spam.", "conversas marcadas como spam."],
  "nao-spam": ["Conversa movida para a Caixa de entrada.", "conversas movidas para a Caixa de entrada."],
  entrada: ["Conversa movida para a Caixa de entrada.", "conversas movidas para a Caixa de entrada."],
  "nao-lida": ["Conversa marcada como não lida.", "conversas marcadas como não lidas."],
  lida: ["Conversa marcada como lida.", "conversas marcadas como lidas."],
};
const somem: Record<string, (v: string) => boolean> = {
  arquivar: (v) => v === "entrada", lixeira: () => true, spam: () => true,
  "nao-spam": () => true, entrada: (v) => v === "lixeira" || v === "spam",
};

export function Caixa({ cfg, inicial, saiu }: { cfg: Config; inicial: Eu; saiu: () => void }) {
  const [conta, setConta] = useState(inicial), eu = conta.email;
  const [ajuda, setAjuda] = useState(false), [foto, setFoto] = useState(false);
  const rota = useRota();
  const [pastas, setPastas] = useState<Pasta[]>([]);
  const [lista, setLista] = useState<Lista>();
  const [chaveLista, setChaveLista] = useState("");
  const [versao, setVersao] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [sinc, setSinc] = useState<Evento>();
  const [aviso, setAviso] = useState<Aviso>();
  const [gaveta, setGaveta] = useState(false);
  const [recolhida, setRecolhida] = useState(() => localStorage.getItem("hmail.lateral") === "recolhida");
  const [busca, setBusca] = useState("");
  const [pref, setPref] = useState(inicial.preferencias);
  meusEnderecos(eu, pref.remetentes.map((r) => r.email));
  const [painel, setPainel] = useState<EstadoPainel>();
  const [versaoFiltros, setVersaoFiltros] = useState(0);
  const areaBusca = useFora<HTMLDivElement>(!!painel, () => setPainel(undefined));
  const individual = !pref.agrupar;
  const pedidoLista = useRef<AbortController>(null);

  const avisar = useCallback<Avisar>((texto, desfazer, mais) => setAviso({ texto, desfazer, ...mais, n: Math.random() }), []);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(undefined), aviso.ms ?? (aviso.desfazer || aviso.acao ? 9000 : 5000));
    return () => clearTimeout(t);
  }, [aviso]);

  const lerEu = useCallback(() => { ler<Eu>("/eu").then((x) => { setConta(x); setPref(x.preferencias); carregarFotos(); }, () => {}); }, []);
  useEffect(carregarFotos, []);
  useEffect(() => aplicarTema(pref.tema), [pref.tema]);
  useEffect(() => ligarAtalhos(pref.atalhos), [pref.atalhos]);

  const correio = rota.tela === "correio" ? rota : null;
  const chave = correio ? `${individual}|${correio.visao}|${correio.busca}|${correio.pagina}` : "";

  const gravarPref = useCallback(async (p: Partial<Preferencias>) => {
    setPref((x) => ({ ...x, ...p }));
    try { await api("PUT", "/preferencias", p); return true; } catch (e) { avisar((e as Error).message); lerEu(); return false; }
  }, [avisar, lerEu]);
  const escrever = useControle({ eu, pref, avisar, gravarPref, individual, conversaAberta: correio?.conversa ?? 0 });
  const ctl = useRef(escrever);
  ctl.current = escrever;

  const atualizar = useCallback(async () => {
    const c = new AbortController();
    pedidoLista.current?.abort();
    pedidoLista.current = c;
    setCarregando(true);
    try {
      const ps = ler<Pasta[]>(`/pastas?individual=${individual ? 1 : 0}`, c.signal);
      ps.catch(() => {}); // o erro é tratado no await abaixo; aqui só evita o aviso se a lista falhar antes
      if (chave) {
        const [visao, q, pagina] = [correio!.visao, correio!.busca, correio!.pagina];
        const l = await ler<Lista>(`/conversas?visao=${encodeURIComponent(visao)}&q=${encodeURIComponent(q)}&pagina=${pagina}&individual=${individual ? 1 : 0}&fuso=${FUSO}`, c.signal);
        if (c.signal.aborted) return;
        setLista(l);
        setChaveLista(chave);
      }
      setPastas(await ps);
    } catch (e) {
      if (!c.signal.aborted) avisar((e as Error).message);
    } finally {
      if (pedidoLista.current === c) setCarregando(false);
    }
  }, [chave, individual, avisar]); // eslint-disable-line

  useEffect(() => { atualizar(); }, [atualizar]);
  useEffect(() => { setBusca(correio?.busca ?? ""); setGaveta(false); setPainel(undefined); }, [chave]); // eslint-disable-line

  // Avisos do servidor: junta os que chegam em sequência.
  const atual = useRef(atualizar), individualAtual = useRef(individual);
  individualAtual.current = individual;
  atual.current = atualizar;
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const es = new EventSource("/api/eventos");
    const refazer = () => { clearTimeout(t); t = setTimeout(() => { atual.current(); setVersao((v) => v + 1); }, 150); };
    let primeira = true;
    es.onopen = () => { if (!primeira) { refazer(); ctl.current.conferirFalhas(); } primeira = false; };
    es.onmessage = (m) => {
      const e: Evento = JSON.parse(m.data);
      if (e.tipo === "nova") chegou(e, (n) => { location.hash = linkRota("entrada", "", 1, individualAtual.current ? n.id : n.conversa); });
      else if (e.tipo === "mudou") refazer();
      else if (e.tipo === "sincronizando") setSinc(e);
      else if (e.tipo === "pronto") setSinc(undefined);
      else if (e.tipo === "preferencias") lerEu();
      else if (e.tipo === "enviada") ctl.current.enviada(e.envio ?? "");
      else if (e.tipo === "falha-envio") { setAviso(undefined); ctl.current.conferirFalhas(); }
      else if (e.tipo === "aplicando") avisar(`Aplicando o filtro: ${e.feito?.toLocaleString("pt-BR")} de ${e.total?.toLocaleString("pt-BR")} mensagens.`);
      else if (e.tipo === "aplicado") avisar(e.erro ?? `Filtro aplicado a ${(e.total ?? 0).toLocaleString("pt-BR")} ${e.total === 1 ? "mensagem" : "mensagens"}.`);
      else if (e.tipo === "sair") saiu();
    };
    return () => { es.close(); clearTimeout(t); };
  }, [saiu, avisar, lerEu]);

  const entrada = pastas.find((p) => p.papel === "entrada");
  const tituloVisao = useMemo(() => {
    if (!correio) return rota.tela === "contatos" ? "Contatos" : "Configurações";
    if (correio.busca) return `Resultados para “${correio.busca}”`;
    const fixos: Record<string, string> = { entrada: "Caixa de entrada", estrela: "Com estrela", enviados: "Enviados", rascunhos: "Rascunhos", programados: "Programados", todos: "Todos os e-mails", spam: "Spam", lixeira: "Lixeira" };
    const p = pastas.find((x) => "marcador:" + x.id === correio.visao);
    return fixos[correio.visao] ?? (p ? rotulo(p) : "Marcador");
  }, [correio, rota.tela, pastas]);
  useEffect(() => {
    const n = correio?.visao === "entrada" && entrada?.naoLidas ? ` (${entrada.naoLidas})` : "";
    document.title = `${tituloVisao}${n} - ${eu} - Hmail`;
  }, [tituloVisao, entrada?.naoLidas, eu, correio?.visao]);

  const agir: Agir = async (cs, acao, marcador = 0) => {
    if (!correio || !cs.length) return;
    const visao = correio.visao, ids = cs.map((c) => c.id);
    const mudar = (c: Conversa): Conversa => acao === "estrela" ? { ...c, estrela: true } : acao === "sem-estrela" ? { ...c, estrela: false }
      : acao === "lida" ? { ...c, naoLida: false, participantes: c.participantes.map((p) => ({ ...p, naoLida: false })) } : acao === "nao-lida" ? { ...c, naoLida: true } : c;
    const some = (somem[acao]?.(visao) ?? false) || (acao === "desmarcar" && visao === "marcador:" + marcador);
    setLista((l) => l && { ...l, total: l.total - (some ? cs.length : 0), conversas: some ? l.conversas.filter((c) => !ids.includes(c.id)) : l.conversas.map((c) => (ids.includes(c.id) ? mudar(c) : c)) });
    if (some && correio.conversa) location.hash = linkRota(visao, correio.busca, correio.pagina);
    const mandar = (i: number[], a: string, v = visao, m = 0) => api("POST", "/acoes", { conversas: i, individual, acao: a, visao: v, marcador: m });
    try {
      await mandar(ids, acao, visao, marcador);
    } catch (e) {
      avisar((e as Error).message);
      atual.current();
      return;
    }
    const frase = feitos[acao] && (cs.length > 1 ? `${cs.length} ${feitos[acao][1]}` : feitos[acao][0]);
    const texto = individual ? frase?.replace("Conversa", "Mensagem").replace("conversas", "mensagens") : frase;
    if (acao === "marcar" || acao === "desmarcar") {
      const p = pastas.find((x) => x.id === marcador);
      avisar(acao === "marcar" ? `Marcador “${p?.nome}” aplicado.` : `Marcador “${p?.nome}” removido.`, () => mandar(ids, acao === "marcar" ? "desmarcar" : "marcar", "todos", marcador));
    } else if (acao === "arquivar") {
      avisar(texto, () => mandar(ids, "entrada", "todos"));
    } else if ((acao === "lixeira" || acao === "spam") && visao === "entrada") {
      // Volta para a entrada e recoloca os marcadores que cada conversa tinha.
      avisar(texto, async () => {
        await mandar(ids, "entrada", acao);
        const por = new Map<number, number[]>();
        for (const c of cs) for (const e of c.etiquetas) if (e.papel === "marcador") por.set(e.id, [...(por.get(e.id) ?? []), c.id]);
        for (const [m, i] of por) await mandar(i, "marcar", "entrada", m);
      });
    } else if (texto && acao !== "lida") avisar(texto);
  };

  async function desfazer() {
    const d = aviso?.desfazer;
    setAviso(undefined);
    try { const r = await d?.(); avisar(typeof r === "string" ? r : "Ação desfeita."); } catch (e) { avisar((e as Error).message); }
  }

  const irPara = (h: string) => () => { location.hash = h; };
  useAtalhos({
    c: () => escrever.nova(), "/": () => document.querySelector<HTMLInputElement>(".busca input")?.focus(), "?": () => setAjuda(true), z: aviso?.desfazer ? () => { desfazer(); } : undefined,
    "g i": irPara("#entrada"), "g s": irPara("#estrela"), "g t": irPara("#enviados"), "g d": irPara("#rascunhos"), "g p": irPara("#programados"), "g a": irPara("#todos"), "g c": irPara("#contatos"),
  });

  const pesquisar = (q: string) => { setPainel(undefined); setBusca(q); location.hash = q ? linkRota("todos", q) : "#entrada"; };
  // Como no Gmail: parte de quem mandou; se fui eu, de quem recebeu.
  const filtrarAssim = (cs: Conversa[]) => {
    const unicos = (es: string[]) => [...new Set(es.filter((e) => e && e !== eu && !souEu(e)))].slice(0, 20);
    let campo = "de", es = unicos(cs.flatMap((c) => c.participantes.map((p) => p.email)));
    if (!es.length) { campo = "para"; es = unicos(cs.flatMap((c) => c.para.map((p) => p.email))); }
    setPainel({ busca: es.length ? `${campo}:${es.length > 1 ? `(${es.join(" OR ")})` : es[0]}` : "", passo: "criterios" });
  };
  async function mudarPref(p: Partial<Preferencias>) {
    if (await gravarPref(p) && p.agrupar !== undefined) avisar(p.agrupar ? "As mensagens agora aparecem agrupadas por conversa." : "As mensagens agora aparecem uma por linha.");
  }

  // Um rascunho avulso abre na janela de escrever; o de uma conversa, dentro dela.
  const abrirRascunho = async (c: Conversa) => {
    if (c.quantas > 1) { location.hash = linkRota(correio!.visao, correio!.busca, correio!.pagina, c.id); return; }
    try {
      const m = (await ler<Mensagem[]>(`/conversas/${c.id}?visao=rascunhos&individual=${individual ? 1 : 0}`)).find((x) => x.rascunho);
      if (m) await escrever.rascunho(m.id, 0);
    } catch (e) { avisar((e as Error).message); }
  };

  const alternar = () => {
    if (matchMedia("(max-width: 860px)").matches) return setGaveta((x) => !x);
    setRecolhida((x) => { localStorage.setItem("hmail.lateral", x ? "aberta" : "recolhida"); return !x; });
  };
  const visivel = lista && chaveLista === chave ? lista : undefined;

  return (
    <Escrever value={escrever}>
    <div className={"caixa" + (recolhida ? " recolhida" : "") + (gaveta ? " gaveta" : "") + (correio?.conversa ? " lendo" : "")}>
      <header className="topo">
        <div className="topo-marca"><Botao n="menu" dica="Menu principal" onClick={alternar} t={24} /><a href="#entrada" aria-label="Hmail, ir para a Caixa de entrada"><Marca /></a></div>
        <div className="busca-area" ref={areaBusca}>
          <form className={"busca" + (painel ? " aberta" : "")} role="search" onSubmit={(e) => { e.preventDefault(); pesquisar(busca.trim()); (document.activeElement as HTMLElement)?.blur(); }}>
            <button type="button" className="redondo so-movel" aria-label="Menu principal" onClick={alternar}><Icone n="menu" t={24} /></button>
            <button className="redondo so-mesa" aria-label="Pesquisar"><Icone n="search" t={24} /></button>
            <input type="text" enterKeyHint="search" aria-label="Pesquisar e-mail" placeholder="Pesquisar e-mail" value={busca} onChange={(e) => setBusca(e.target.value)} />
            {busca && <Botao n="close" dica="Limpar pesquisa" t={24} onClick={() => { setBusca(""); if (correio?.busca) location.hash = "#entrada"; }} />}
            <Botao n="tune" dica="Mostrar opções de pesquisa" t={24} className="opcoes-busca" onClick={() => setPainel(painel ? undefined : { busca: busca.trim(), passo: "criterios" })} />
          </form>
          {painel && <PainelPesquisa key={painel.filtro?.id ?? "novo"} estado={painel} pastas={pastas} individual={individual} mudar={setPainel} pesquisar={pesquisar} avisar={avisar} salvou={() => setVersaoFiltros((v) => v + 1)} />}
        </div>
        <a href="#configuracoes/geral" className="redondo so-mesa engrenagem" aria-label="Configurações" data-dica="Configurações"><Icone n="settings" t={24} /></a>
        <Menu alinhar="direita" botao={(abrir) => <button type="button" className="conta" onClick={abrir} aria-label={`Conta: ${eu}`} data-dica={eu}><Avatar nome={pref.nome} email={eu} t={32} /></button>}>
          {(fechar) => (
            <div className="conta-caixa">
              <button type="button" className="foto-grande" aria-label={conta.avatar ? "Mudar ou remover a foto" : "Adicionar uma foto"} onClick={() => { fechar(); setFoto(true); }}><Avatar nome={pref.nome} email={eu} t={72} /><span><Icone n="photo_camera" t={16} /></span></button>
              <strong>{pref.nome || eu}</strong>{pref.nome && <span>{eu}</span>}<span>{cfg.nome}</span>
              <a href="#configuracoes/perfil" className="contorno" onClick={fechar}><Icone n="manage_accounts" /> Gerenciar seu perfil</a>
              <button type="button" className="contorno" onClick={async () => { await api("POST", "/sair").catch(() => {}); location.hash = ""; saiu(); }}><Icone n="logout" /> Sair</button>
            </div>
          )}
        </Menu>
      </header>
      <div className="corpo">
        <div className="veu" onClick={() => setGaveta(false)} />
        <Lateral pastas={pastas} visao={correio && !correio.busca ? correio.visao : ""} contatos={rota.tela === "contatos"} avisar={avisar} estreita={recolhida && !gaveta} />
        <main className="painel">
          {rota.tela === "contatos" ? <Contatos avisar={avisar} /> : rota.tela === "configuracoes" ? (
            <Configuracoes aba={rota.aba} pref={pref} mudarPref={mudarPref} conta={conta} verAtalhos={() => setAjuda(true)} pastas={pastas} avisar={avisar} abrirPainel={setPainel} versao={versaoFiltros} />
          ) : correio && (
            <>
              {correio.conversa > 0 && (
                <Leitura key={correio.conversa} id={correio.conversa} individual={individual} filtrar={filtrarAssim} visao={correio.visao} voltar={linkRota(correio.visao, correio.busca, correio.pagina)} eu={eu}
                  versao={versao} pastas={pastas} agir={agir} resumo={visivel?.conversas.find((c) => c.id === correio.conversa)}
                  vizinhas={visivel?.conversas ?? []} link={(id) => linkRota(correio.visao, correio.busca, correio.pagina, id)} />
              )}
              <div hidden={correio.conversa > 0} className="lista-area">
                <ListaConversas key={chave} lista={visivel} visao={correio.visao} busca={correio.busca} titulo={tituloVisao} pastas={pastas} eu={eu} individual={individual} agir={agir} abrirRascunho={abrirRascunho}
                  mudarBusca={pesquisar} avancada={() => setPainel({ busca: correio.busca, passo: "criterios" })} filtrar={filtrarAssim}
                  ativa={!correio.conversa} atalhos={pref.atalhos} lendo={correio.conversa}
                  carregando={carregando} atualizar={() => { api("POST", "/sincronizar").catch(() => {}); atualizar(); }} sinc={sinc} link={(id) => linkRota(correio.visao, correio.busca, correio.pagina, id)}
                  linkPagina={(p) => linkRota(correio.visao, correio.busca, p)} />
              </div>
            </>
          )}
          <Rodape versao={cfg.versao} />
        </main>
        <nav className="trilho" aria-label="Aplicativos">
          <a href="#entrada" className={correio ? "ativo" : ""} data-dica="E-mail" aria-label="E-mail"><Icone n={correio ? "mail-fill" : "mail"} /></a>
          <a href="#contatos" className={rota.tela === "contatos" ? "ativo" : ""} data-dica="Contatos" aria-label="Contatos"><Icone n={rota.tela === "contatos" ? "contacts-fill" : "contacts"} /></a>
        </nav>
      </div>
      {aviso && (
        <div className="aviso-pe" role="status" key={aviso.n}>
          <span>{aviso.texto}</span>
          {aviso.desfazer && <button type="button" onClick={desfazer}>Desfazer</button>}
          {aviso.acao && <button type="button" onClick={() => { aviso.acao!.ir(); setAviso(undefined); }}>{aviso.acao.texto}</button>}
          <Botao n="close" dica="Fechar" onClick={() => setAviso(undefined)} />
        </div>
      )}
      {correio && !correio.conversa && <button type="button" className="botao-escrever" onClick={() => escrever.nova()}><Icone n="edit" t={24} />Escrever</button>}
      <Janelas />
      {foto && <Foto tem={!!conta.avatar} fechar={() => setFoto(false)} avisar={avisar} />}
      {ajuda && (
        <Dialogo titulo="Atalhos do teclado" fechar={() => setAjuda(false)}>
          <p>{pref.atalhos ? "Os atalhos estão ativados." : "Os atalhos de uma tecla estão desativados."} <button type="button" className="texto" onClick={() => gravarPref({ atalhos: !pref.atalhos })}>{pref.atalhos ? "Desativar" : "Ativar"}</button></p>
          <div className="lista-atalhos">{LISTA.map(([g, l]) => <section key={g}><h3>{g}</h3><dl>{l.map(([k, t]) => <Fragment key={k}><dt>{k.split(" ").map((x, i) => (/^(ou|\/)$/.test(x) && k.length > 1 ? <i key={i}>{x}</i> : <kbd key={i}>{x}</kbd>))}</dt><dd>{t}</dd></Fragment>)}</dl></section>)}</div>
          <div className="dialogo-pe"><button type="button" className="cheio" autoFocus onClick={() => setAjuda(false)}>Fechar</button></div>
        </Dialogo>
      )}
    </div>
    </Escrever>
  );
}
