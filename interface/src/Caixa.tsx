import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ler, type Antes, type Config, type Conversa, type Evento, type Eu, type Lista, type Mensagem, type Pasta, type Pessoa, type Preferencias } from "./api";
import { LISTA, ligarAtalhos, useAtalhos } from "./atalhos";
import { carregarFotos, meusEnderecos, souEu } from "./avatares";
import { Foto } from "./Perfil";
import { chegou } from "./notificar";
import { esquecerNotas, refazerNotas } from "./notas";
import { criarTarefa, esquecerTarefas, refazerTarefas } from "./tarefas";
import { aplicarTema } from "./tema";
import { EscolherTema, Fundo, type Escolha } from "./Temas";
import { aceita, movendo } from "./arrastar";
import { Avatar, Botao, Dialogo, Icone, Marca, Menu, Rodape } from "./pecas";
import { Lateral } from "./Lateral";
import { ListaConversas } from "./ListaConversas";
import { Leitura } from "./Leitura";
import { Contatos } from "./Contatos";
import { Escrever, Janelas, ParaTarefas, useControle, type Avisar } from "./Compositor";
import { Configuracoes } from "./Configuracoes";
import { Busca } from "./Busca";
import { Visor } from "./Visor";
import type { EstadoPainel } from "./Pesquisa";
import { vistas, textoDaVisao, visaoDoTexto } from "./caixa";
import { Rapidas } from "./Rapidas";
import { Divisoria } from "./Divisoria";
import { LembreteProtecao } from "./Seguranca";
import { avisaEncaminhando, FaixaEncaminhando } from "./Encaminhar";
import { deForaAgora, FaixaFerias, FaixaFeriasDeFora, feriasAgora, useFeriasDeFora } from "./Ferias";
import { esquecerAgenda, refazerAgenda } from "./agenda";
import { FUSO, linkRota, rotulo, useCelular, useRota } from "./util";
import { tr, local, trServidor, usarIdioma } from "./idioma";

const Tarefas = lazy(() => import("./Tarefas")), AreaTarefas = lazy(() => import("./AreaTarefas")), Lembretes = lazy(() => import("./Lembretes"));
const AreaNotas = lazy(() => import("./AreaNotas")), PainelNotas = lazy(() => import("./Notas"));
const PainelContatos = lazy(() => import("./PainelContatos")), Agenda = lazy(() => import("./Agenda")), PainelAgenda = lazy(() => import("./Agenda").then((m) => ({ default: m.PainelAgenda })));

export type Agir = (cs: Conversa[], acao: string, marcador?: number) => Promise<void>;
export interface Pergunta { titulo: string; texto: string; botao: string; sim: () => void }
interface Aviso { texto: string; desfazer?: () => Promise<unknown>; acao?: { texto: string; ir: () => void }; ms?: number; n: number }

const feitos: Record<string, [string, string]> = {
  arquivar: [tr("Conversa arquivada."), tr("conversas arquivadas.")],
  lixeira: [tr("Conversa movida para a lixeira."), tr("conversas movidas para a lixeira.")],
  spam: [tr("Conversa marcada como spam."), tr("conversas marcadas como spam.")],
  "nao-spam": [tr("Conversa movida para a Caixa de entrada."), tr("conversas movidas para a Caixa de entrada.")],
  entrada: [tr("Conversa movida para a Caixa de entrada."), tr("conversas movidas para a Caixa de entrada.")],
  "nao-lida": [tr("Conversa marcada como não lida."), tr("conversas marcadas como não lidas.")],
  definitivo: [tr("Conversa excluída definitivamente."), tr("conversas excluídas definitivamente.")],
  lida: [tr("Conversa marcada como lida."), tr("conversas marcadas como lidas.")],
  importante: [tr("Conversa marcada como importante."), tr("conversas marcadas como importantes.")],
  "nao-importante": [tr("Conversa marcada como não importante."), tr("conversas marcadas como não importantes.")],
};
const somem: Record<string, (v: string) => boolean> = {
  arquivar: (v) => v === "entrada", lixeira: () => true, spam: () => true,
  "nao-spam": () => true, entrada: (v) => v === "lixeira" || v === "spam", definitivo: () => true,
  mover: (v) => ["entrada", "lixeira", "spam"].includes(v) || v.startsWith("marcador:"),
};

export function Caixa({ cfg, inicial, saiu }: { cfg: Config; inicial: Eu; saiu: () => void }) {
  const [conta, setConta] = useState(inicial), eu = conta.email;
  const deFora = useFeriasDeFora();
  const [pergunta, setPergunta] = useState<Pergunta>(), [arrastando, setArrastando] = useState(false);
  const [ajuda, setAjuda] = useState(false), [foto, setFoto] = useState(false);
  const rota = useRota();
  const [pastas, setPastas] = useState<Pasta[]>([]);
  const [listas, setListas] = useState<Lista[]>();
  const [chaveLista, setChaveLista] = useState("");
  const [versao, setVersao] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [sinc, setSinc] = useState<Evento>();
  const [aviso, setAviso] = useState<Aviso>();
  const [gaveta, setGaveta] = useState(false);
  const [recolhida, setRecolhida] = useState(() => localStorage.getItem("hmail.lateral") === "recolhida");
  const [pref, setPref] = useState(inicial.preferencias);
  meusEnderecos(eu, pref.remetentes.map((r) => r.email));
  const [painel, setPainel] = useState<EstadoPainel>(), [rapidas, setRapidas] = useState(false), [lado, setLadoSo] = useState(() => localStorage.getItem("hmail.lado") ?? ""), celular = useCelular();
  const [versaoFiltros, setVersaoFiltros] = useState(0);
  const setLado = (x: string) => { localStorage.setItem("hmail.lado", x); setLadoSo(x); };
  const [vezAgenda, setVezAgenda] = useState(0), [presentes, setPresentes] = useState<Pessoa[]>([]);
  useEffect(() => () => { esquecerAgenda(); esquecerTarefas(); esquecerNotas(); }, []);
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
  const [prova, setProva] = useState<Escolha>(), [temas, setTemas] = useState(false), visual = prova?.visual ?? pref.visual, tema = prova?.tema ?? pref.tema;
  useEffect(() => aplicarTema(tema, visual), [tema, visual]); useEffect(() => () => aplicarTema(undefined, { fundo: "", vinheta: 0, desfoque: 0 }), []);
  const mudarTema = async (e: Escolha) => { setTemas(false); setProva(e); await gravarPref(e); setProva(undefined); };
  useEffect(() => ligarAtalhos(pref.atalhos), [pref.atalhos]);

  const correio = rota.tela === "correio" ? rota : null;
  const partes = useMemo(() => (correio ? vistas(correio.visao, correio.busca, correio.pagina, pref.caixa, pastas, pref.pagina) : []), [correio, pref.caixa, pastas, pref.pagina]);
  const chave = correio ? `${individual}|${partes.map((v) => v.params).join("|")}` : "";
  const tela = correio ? `${correio.visao}|${correio.busca}|${correio.pagina}` : "";

  const gravarPref = useCallback(async (p: Partial<Preferencias>) => {
    setPref((x) => ({ ...x, ...p }));
    try { await api("PUT", "/preferencias", p); if (p.idioma !== undefined) usarIdioma(p.idioma); return true; } catch (e) { avisar((e as Error).message); lerEu(); return false; }
  }, [avisar, lerEu]);
  const escrever = useControle({ eu, pref, avisar, gravarPref, individual, conversaAberta: correio?.conversa ?? 0, arquivar: (id) => arquivarConversa(id) });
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
        const ls = await Promise.all(partes.map((v) => ler<Lista>(`/conversas?${v.params}&individual=${individual ? 1 : 0}&fuso=${FUSO}`, c.signal)));
        if (c.signal.aborted) return;
        setListas(ls);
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
  useEffect(() => { setGaveta(false); setPainel(undefined); }, [tela, rota]);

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
      else if (e.tipo === "agenda") { refazerAgenda(); refazerTarefas(); setVezAgenda((v) => v + 1); }
      else if (e.tipo === "notas") refazerNotas();
      else if (e.tipo === "enviada") ctl.current.enviada(e.envio ?? "");
      else if (e.tipo === "falha-envio") { setAviso(undefined); ctl.current.conferirFalhas(); }
      else if (e.tipo === "falha-convite") avisar(tr`O convite não chegou a ${e.erro ?? ""}.`);
      else if (e.tipo === "aplicando") avisar(tr`Aplicando o filtro: ${e.feito?.toLocaleString(local)} de ${e.total?.toLocaleString(local)} mensagens.`);
      else if (e.tipo === "aplicado") avisar(e.erro ? trServidor(e.erro) : tr`Filtro aplicado a ${(e.total ?? 0).toLocaleString(local)} ${e.total === 1 ? tr("mensagem") : tr("mensagens")}.`);
      else if (e.tipo === "sair") saiu();
    };
    return () => { es.close(); clearTimeout(t); };
  }, [saiu, avisar, lerEu]);

  const entrada = pastas.find((p) => p.papel === "entrada");
  const tituloVisao = useMemo(() => {
    if (!correio) return rota.tela === "contatos" ? tr("Contatos") : rota.tela === "agenda" ? tr("Agenda") : rota.tela === "tarefas" ? tr("Tarefas") : rota.tela === "notas" ? tr("Notas") : tr("Configurações");
    if (correio.busca) return tr`Resultados para “${correio.busca}”`;
    const fixos: Record<string, string> = { entrada: tr("Caixa de entrada"), estrela: tr("Com estrela"), importante: tr("Importante"), enviados: tr("Enviados"), rascunhos: tr("Rascunhos"), programados: tr("Programados"), todos: tr("Todos os e-mails"), spam: tr("Spam"), lixeira: tr("Lixeira") };
    const p = pastas.find((x) => "marcador:" + x.id === correio.visao);
    return fixos[correio.visao] ?? (p ? rotulo(p) : tr("Marcador"));
  }, [correio, rota.tela, pastas]);
  useEffect(() => {
    if (rota.tela === "agenda") return; // ela escreve o próprio título
    const n = correio?.visao === "entrada" && entrada?.naoLidas ? ` (${entrada.naoLidas})` : "";
    document.title = `${tituloVisao}${n} - ${eu} - Hmail`;
  }, [tituloVisao, entrada?.naoLidas, eu, correio?.visao, rota.tela]);

  const o1 = individual ? tr("mensagem") : tr("conversa"), oN = individual ? tr("mensagens") : tr("conversas");
  const agir: Agir = async (cs, acao, marcador = 0) => {
    if (!correio || !cs.length) return;
    if (acao === "definitivo") {
      setPergunta({ titulo: tr("Excluir definitivamente"), botao: tr("Excluir"), sim: () => mandarAcao(cs, acao, marcador),
        texto: cs.length > 1 ? tr`Excluir ${cs.length} ${oN}? Não dá para desfazer.` : tr`Excluir “${cs[0].assunto || tr("(sem assunto)")}”? Não dá para desfazer.` });
      return;
    }
    await mandarAcao(cs, acao, marcador);
  };
  async function mandarAcao(cs: Conversa[], acao: string, marcador: number) {
    if (!correio) return;
    const visao = correio.visao, ids = cs.map((c) => c.id);
    const mudar = (c: Conversa): Conversa => acao === "estrela" ? { ...c, estrela: true } : acao === "sem-estrela" ? { ...c, estrela: false }
      : acao === "importante" || acao === "nao-importante" ? { ...c, importante: acao === "importante" } : acao === "lida" ? { ...c, naoLida: false, participantes: c.participantes.map((p) => ({ ...p, naoLida: false })) } : acao === "nao-lida" ? { ...c, naoLida: true } : c;
    const some = (somem[acao]?.(visao) ?? false) || (acao === "desmarcar" && visao === "marcador:" + marcador);
    setListas((ls) => ls?.map((l) => ({ ...l, total: l.total - (some ? l.conversas.filter((c) => ids.includes(c.id)).length : 0), conversas: some ? l.conversas.filter((c) => !ids.includes(c.id)) : l.conversas.map((c) => (ids.includes(c.id) ? mudar(c) : c)) })));
    if (some && ids.includes(correio.conversa)) location.hash = linkRota(visao, correio.busca, correio.pagina);
    let antes: Antes[] = [];
    try {
      antes = (await api<{ antes: Antes[] | null }>("POST", "/acoes", { conversas: ids, individual, acao, visao, marcador })).antes ?? [];
    } catch (e) {
      avisar((e as Error).message);
      atual.current();
      return;
    }
    const frase = feitos[acao] && (cs.length > 1 ? `${cs.length} ${feitos[acao][1]}` : feitos[acao][0]);
    const texto = individual ? frase?.replace(tr("Conversa"), tr("Mensagem")).replace(tr("conversas"), tr("mensagens")) : frase;
    const p = pastas.find((x) => x.id === marcador), quantas = cs.length > 1 ? `${cs.length} ${oN}` : o1[0].toUpperCase() + o1.slice(1);
    const volta = antes.length ? () => api("POST", "/acoes/desfazer", { antes }) : undefined;
    if (acao === "mover") avisar(tr`${quantas} ${cs.length > 1 ? tr("movidas") : tr("movida")} para ${marcador ? `“${p?.nome}”` : tr("a Caixa de entrada")}.`, volta);
    else if (acao === "marcar" || acao === "desmarcar") avisar(acao === "marcar" ? tr`Marcador “${p?.nome}” aplicado.` : tr`Marcador “${p?.nome}” removido.`, volta);
    else if (texto && acao !== "lida") avisar(texto, volta);
  }

  /** "Enviar e arquivar": volta para a lista e devolve como desfazer. */
  async function arquivarConversa(id: number) {
    const aberta = location.hash;
    const { antes } = await api<{ antes: Antes[] | null }>("POST", "/acoes", { conversas: [id], individual, acao: "arquivar", visao: correio?.visao ?? "todos", marcador: 0 });
    if (correio?.conversa === id) location.hash = linkRota(correio.visao, correio.busca, correio.pagina);
    return async () => { if (antes?.length) await api("POST", "/acoes/desfazer", { antes }); location.hash = aberta; await new Promise((r) => setTimeout(r, 50)); };
  }

  /** Leva para um item do menu lateral, ao soltar ou pelo "Mover para". */
  const levar = (cs: Conversa[], destino: string) => {
    const visao = correio?.visao ?? "", id = Number(destino.split(":")[1]) || 0;
    if (!aceita(visao, destino)) return;
    if (id) return agir(cs, movendo(visao, destino) ? "mover" : "marcar", id);
    if (destino === "entrada") return agir(cs, visao.startsWith("marcador:") ? "mover" : visao === "spam" ? "nao-spam" : "entrada");
    agir(cs, destino);
  };
  const esvaziar = () => {
    const n = listas?.[0]?.total ?? 0, visao = correio?.visao, spam = visao === "spam", onde = spam ? tr("do Spam") : tr("da Lixeira");
    setPergunta({ titulo: spam ? tr("Excluir todo o spam") : tr("Esvaziar a lixeira"), botao: spam ? tr("Excluir") : tr("Esvaziar"), texto: tr`${n === 1 ? tr`A única ${o1} ${onde} será excluída` : tr`As ${n.toLocaleString(local)} ${oN} ${onde} serão excluídas`} definitivamente. Não dá para desfazer.`,
      sim: async () => {
        avisar(spam ? tr("Excluindo o spam...") : tr("Esvaziando a lixeira..."), undefined, { ms: 300000 });
        try { await api("POST", "/esvaziar/" + visao); avisar(spam ? tr("Todo o spam foi excluído.") : tr("A lixeira foi esvaziada.")); } catch (e) { avisar((e as Error).message); }
        atual.current();
      } });
  };

  async function desfazer() {
    const d = aviso?.desfazer;
    setAviso(undefined);
    try { const r = await d?.(); avisar(typeof r === "string" ? r : tr("Ação desfeita.")); } catch (e) { avisar((e as Error).message); }
  }

  const irPara = (h: string) => () => { location.hash = h; };
  useAtalhos({
    c: () => escrever.nova(), "/": () => document.querySelector<HTMLInputElement>(".busca input")?.focus(), "?": () => setAjuda(true), z: aviso?.desfazer ? () => { desfazer(); } : undefined,
    "g i": irPara("#entrada"), "g s": irPara("#estrela"), "g t": irPara("#enviados"), "g d": irPara("#rascunhos"), "g p": irPara("#programados"), "g a": irPara("#todos"), "g c": irPara("#contatos"), "g l": irPara("#agenda"),
  });

  const pesquisar = (q: string) => { setPainel(undefined); location.hash = q ? linkRota("todos", q) : "#entrada"; };
  // Aberta uma pasta, a pesquisa parte dela: "em:enviados". Tirado o último filtro, volta para a pasta.
  const filtro = correio ? correio.busca || textoDaVisao(correio.visao, pastas) : "";
  const refinada = (q: string) => { const v = q ? visaoDoTexto(q, pastas) : "todos"; if (v) { setPainel(undefined); location.hash = linkRota(v); } else pesquisar(q); };
  // Parte de quem mandou; se fui eu, de quem recebeu.
  const filtrarAssim = (cs: Conversa[]) => {
    const unicos = (es: string[]) => [...new Set(es.filter((e) => e && e !== eu && !souEu(e)))].slice(0, 20);
    let campo = "de", es = unicos(cs.flatMap((c) => c.participantes.map((p) => p.email)));
    if (!es.length) { campo = "para"; es = unicos(cs.flatMap((c) => c.para.map((p) => p.email))); }
    setPainel({ busca: es.length ? `${campo}:${es.length > 1 ? `(${es.join(" OR ")})` : es[0]}` : "", passo: "criterios" });
  };
  async function mudarPref(p: Partial<Preferencias>) {
    const foi = await gravarPref(p);
    if (foi && p.agrupar !== undefined) avisar(p.agrupar ? tr("As mensagens agora aparecem agrupadas por conversa.") : tr("As mensagens agora aparecem uma por linha."));
    return foi;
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
  const visiveis = partes.map((v, i) => ({ v, lista: chaveLista === chave ? listas?.[i] : undefined }));
  const todas = visiveis.flatMap((x) => x.lista?.conversas ?? []).filter((c, i, l) => l.findIndex((x) => x.id === c.id) === i);
  const divisao = !celular && correio && pref.leitura !== "sem" ? pref.leitura : "", rodape = <Rodape versao={cfg.versao} />;

  const encaminhando = conta.encaminha && avisaEncaminhando(conta.encaminha) && <FaixaEncaminhando e={conta.encaminha} />, respondeFora = !feriasAgora(pref.ferias) && deForaAgora(deFora) && <FaixaFeriasDeFora f={deFora!} />, faixas = feriasAgora(pref.ferias) || encaminhando || respondeFora;
  const comTarefas = lado === "tarefas" && !rapidas && !celular && rota.tela !== "tarefas", comContatos = lado === "contatos" && !rapidas && !celular && rota.tela !== "contatos", comAgenda = lado === "agenda" && !rapidas && !celular && rota.tela !== "agenda", comNotas = lado === "notas" && !rapidas && !celular && rota.tela !== "notas";
  const comPainel = comTarefas || comContatos || comAgenda || comNotas;
  const abreLado = (x: string, n: string, t: string, ligado: boolean) => <button type="button" className={ligado ? "ativo" : ""} aria-pressed={ligado} data-dica={t} aria-label={t} onClick={() => { setRapidas(false); setLado(ligado ? "" : x); }}><Icone n={ligado ? n + "-fill" : n} /></button>;
  const paraTarefas = async (cs: Conversa[]) => {
    try {
      for (const c of cs.slice(0, 25)) await criarTarefa({ titulo: c.assunto || tr("(sem assunto)"), daConversa: c.id, individual });
      avisar(cs.length === 1 ? tr("Tarefa criada.") : tr`${Math.min(25, cs.length)} tarefas criadas.`, undefined, { acao: { texto: tr("Ver tarefas"), ir: () => { if (celular) location.hash = "#tarefas"; else { setRapidas(false); setLado("tarefas"); } } } });
    } catch (e) { avisar((e as Error).message); }
  };
  const painelAgenda = comAgenda && <Suspense fallback={<div className="rapidas-painel" />}><PainelAgenda pref={pref} eu={eu} avisar={avisar} fechar={() => setLado("")} /></Suspense>;
  const trilho = <>
    {comTarefas && <Suspense fallback={<div className="rapidas-painel" />}><Tarefas pref={pref} avisar={avisar} fechar={() => setLado("")} /></Suspense>}
    {comNotas && <Suspense fallback={<div className="rapidas-painel" />}><PainelNotas pref={pref} mudarPref={mudarPref} eu={eu} avisar={avisar} fechar={() => setLado("")} conversa={correio?.conversa ?? 0} individual={individual} assunto={todas.find((c) => c.id === correio?.conversa)?.assunto ?? ""} /></Suspense>}
    {comContatos && <Suspense fallback={<div className="rapidas-painel" />}><PainelContatos conversa={correio?.conversa ?? 0} presentes={presentes} individual={individual} pref={pref} eu={eu} avisar={avisar} fechar={() => setLado("")} /></Suspense>}
    <nav className="trilho" aria-label={tr("Aplicativos")}>
      <a href="#entrada" className={correio ? "ativo" : ""} data-dica={tr("E-mail")} aria-label={tr("E-mail")}><Icone n={correio ? "mail-fill" : "mail"} /></a>
      {rota.tela === "agenda" ? <a href="#agenda" className="ativo" data-dica={tr("Agenda")} aria-label={tr("Agenda")}><Icone n="calendar_month-fill" /></a>
        : abreLado("agenda", "calendar_month", tr("Agenda"), comAgenda)}
      {rota.tela === "notas" ? <a href="#notas" className="ativo" data-dica={tr("Notas")} aria-label={tr("Notas")}><Icone n="lightbulb-fill" /></a> : abreLado("notas", "lightbulb", tr("Notas"), comNotas)}
      {rota.tela === "tarefas" ? <a href="#tarefas" className="ativo" data-dica={tr("Tarefas")} aria-label={tr("Tarefas")}><Icone n="task_alt-fill" /></a> : abreLado("tarefas", "task_alt", tr("Tarefas"), comTarefas)}
      {rota.tela === "contatos" ? <a href="#contatos" className="ativo" data-dica={tr("Contatos")} aria-label={tr("Contatos")}><Icone n="person-fill" /></a> : abreLado("contatos", "person", tr("Contatos"), comContatos)}
    </nav></>;
  const menuConta = (
    <Menu alinhar="direita" botao={(abrir) => <button type="button" className="conta" onClick={abrir} aria-label={tr`Conta: ${eu}`} data-dica={eu}><Avatar nome={pref.nome} email={eu} t={32} /></button>}>
      {(fechar) => (
        <div className="conta-caixa">
          <button type="button" className="foto-grande" aria-label={conta.avatar ? tr("Mudar ou remover a foto") : tr("Adicionar uma foto")} onClick={() => { fechar(); setFoto(true); }}><Avatar nome={pref.nome} email={eu} t={72} /><span><Icone n="photo_camera" t={16} /></span></button>
          <strong>{pref.nome || eu}</strong>{pref.nome && <span>{eu}</span>}<span>{cfg.nome}</span>
          <a href="#configuracoes/perfil" className="contorno" onClick={fechar}><Icone n="manage_accounts" /> {tr("Gerenciar seu perfil")}</a>
          <button type="button" className="contorno" onClick={async () => { await api("POST", "/sair").catch(() => {}); location.hash = ""; saiu(); }}><Icone n="logout" /> {tr("Sair")}</button>
        </div>
      )}
    </Menu>
  );
  return (
    <Escrever value={escrever}><ParaTarefas value={paraTarefas}>
    <div className={"caixa" + (recolhida && !arrastando ? " recolhida" : "") + (gaveta ? " gaveta" : "") + (correio?.conversa ? " lendo" : "") + (rapidas || comPainel ? " com-rapidas" : "") + (rota.tela === "agenda" || rota.tela === "tarefas" || rota.tela === "notas" ? " na-agenda" : "") + " densidade-" + pref.densidade + (faixas ? " com-ferias" : "")}>
      <Fundo visual={visual} />
      {faixas && <div className="faixas">{encaminhando}{respondeFora}{feriasAgora(pref.ferias) && <FaixaFerias encerrar={async () => { try { await api("PUT", "/ferias", { ...pref.ferias, ativa: false }); setPref((x) => ({ ...x, ferias: { ...x.ferias, ativa: false } })); avisar(tr("Resposta automática desativada.")); } catch (e) { avisar((e as Error).message); } }} />}</div>}
      <Visor />
      {rota.tela === "agenda" ? (
        <Suspense fallback={<div className="carregando" />}><Agenda rota={rota} pref={pref} mudarPref={mudarPref} eu={eu} avisar={avisar} alternar={alternar} gaveta={gaveta} rodape={rodape} trilho={trilho} conta={menuConta} veu={<div className="veu" onClick={() => setGaveta(false)} />}
          marca={<a href="#agenda" aria-label={tr("Hmail, ir para a agenda de hoje")}><Marca /></a>} /></Suspense>
      ) : rota.tela === "tarefas" ? (
        <Suspense fallback={<div className="carregando" />}><AreaTarefas estrela={rota.estrela} pref={pref} mudarPref={mudarPref} avisar={avisar} alternar={alternar} gaveta={gaveta} rodape={rodape} trilho={<>{painelAgenda}{trilho}</>} conta={menuConta} veu={<div className="veu" onClick={() => setGaveta(false)} />}
          marca={<a href="#entrada" aria-label={tr("Hmail, ir para a Caixa de entrada")}><Marca /></a>} /></Suspense>
      ) : rota.tela === "notas" ? (
        <Suspense fallback={<div className="carregando" />}><AreaNotas rota={rota} pref={pref} mudarPref={mudarPref} eu={eu} avisar={avisar} alternar={alternar} gaveta={gaveta} rodape={rodape} trilho={<>{painelAgenda}{trilho}</>} conta={menuConta} veu={<div className="veu" onClick={() => setGaveta(false)} />}
          marca={<a href="#notas" aria-label={tr("Hmail, ir para as notas")}><Marca /></a>} /></Suspense>
      ) : <>
      <header className="topo">
        <div className="topo-marca"><Botao n="menu" dica={tr("Menu principal")} onClick={alternar} t={24} /><a href="#entrada" aria-label={tr("Hmail, ir para a Caixa de entrada")}><Marca /></a></div>
        <Busca chave={chave} atual={correio?.busca || (celular ? "" : filtro)} pasta={!correio?.busca} eu={eu} pastas={pastas} individual={individual} versao={versao} painel={painel} mudarPainel={setPainel} pesquisar={pesquisar} abrirRascunho={abrirRascunho}
          alternarMenu={alternar} avisar={avisar} salvouFiltro={() => setVersaoFiltros((v) => v + 1)} />
        <button type="button" className="redondo so-mesa engrenagem" aria-label={tr("Configurações")} aria-expanded={rapidas} data-dica={tr("Configurações")} onClick={() => setRapidas(!rapidas)}><Icone n="settings" t={24} /></button>
        {menuConta}
      </header>
      <div className="corpo">
        <div className="veu" onClick={() => setGaveta(false)} />
        <Lateral lista={pref.lista} pastas={pastas} visao={correio && !correio.busca ? correio.visao : ""} contatos={rota.tela === "contatos"} avisar={avisar} estreita={recolhida && !gaveta && !arrastando} />
        <main className={"painel" + (divisao ? " dividido " + divisao : "")}>
          {rota.tela === "contatos" ? <Contatos avisar={avisar} /> : rota.tela === "configuracoes" ? (
            <Configuracoes rodape={rodape} mudouEncaminhar={(encaminha) => setConta((x) => ({ ...x, encaminha }))} feriasSalvas={(ferias) => setPref((x) => ({ ...x, ferias }))} escolherTema={() => setTemas(true)} aba={rota.aba} pref={pref} mudarPref={mudarPref} conta={conta} verAtalhos={() => setAjuda(true)} pastas={pastas} avisar={avisar} abrirPainel={setPainel} versao={versaoFiltros} />
          ) : correio && (
            <>
              <div hidden={correio.conversa > 0 && !divisao} className="lista-area">
                {conta.lembrarProtecao && correio.visao === "entrada" && !correio.busca && correio.pagina <= 1 && <LembreteProtecao depois={async () => { try { await api("POST", "/seguranca/depois"); setConta((x) => ({ ...x, lembrarProtecao: false })); avisar(tr("Tudo bem! Lembramos você daqui a uma semana.")); } catch (e) { avisar((e as Error).message); } }} />}
                <ListaConversas key={tela + individual} listas={visiveis} pref={pref} mudarPref={mudarPref} dividida={!!divisao} visao={correio.visao} busca={correio.busca} filtro={filtro} titulo={tituloVisao} pastas={pastas} eu={eu} individual={individual} agir={agir} levar={levar} esvaziar={esvaziar} aoArrastar={setArrastando} abrirRascunho={abrirRascunho}
                  mudarBusca={refinada} avancada={() => setPainel({ busca: filtro, passo: "criterios" })} filtrar={filtrarAssim}
                  ativa={!correio.conversa} atalhos={pref.atalhos} lendo={correio.conversa}
                  carregando={carregando} atualizar={() => { api("POST", "/sincronizar").catch(() => {}); atualizar(); }} sinc={sinc} link={(id) => linkRota(correio.visao, correio.busca, correio.pagina, id)}
                  linkPagina={(p) => linkRota(correio.visao, correio.busca, p)} />
                {divisao && rodape}
              </div>
              {divisao && <Divisoria key={divisao} lado={divisao} />}
              {correio.conversa > 0 ? (
                <Leitura key={correio.conversa} aoLer={setPresentes} aoLado={!!divisao} id={correio.conversa} individual={individual} filtrar={filtrarAssim} visao={correio.visao} voltar={linkRota(correio.visao, correio.busca, correio.pagina)} eu={eu}
                  versao={versao} pastas={pastas} agir={agir} levar={levar} perguntar={setPergunta} resumo={todas.find((c) => c.id === correio.conversa)}
                  vizinhas={todas} link={(id) => linkRota(correio.visao, correio.busca, correio.pagina, id)} />
              ) : divisao && <p className="vazio sem-conversa">{tr("Nenhuma")} {o1} {tr("selecionada")}</p>}
            </>
          )}
          {!divisao && rota.tela !== "configuracoes" && rodape}
        </main>
        {rapidas && !celular && <Rapidas pref={pref} mudarPref={mudarPref} fechar={() => setRapidas(false)} mudarTema={mudarTema} verTemas={() => setTemas(true)} />}
        {painelAgenda}
        {trilho}
      </div>
      </>}
      {aviso && (
        <div className="aviso-pe" role="status" key={aviso.n}>
          <span>{aviso.texto}</span>
          {aviso.desfazer && <button type="button" className="desfazer" onClick={desfazer}>{tr("Desfazer")}</button>}
          {aviso.acao && <button type="button" onClick={() => { aviso.acao!.ir(); setAviso(undefined); }}>{aviso.acao.texto}</button>}
          <Botao n="close" dica={tr("Fechar")} onClick={() => setAviso(undefined)} />
        </div>
      )}
      {correio && !correio.conversa && <button type="button" className="botao-escrever" onClick={() => escrever.nova()}><Icone n="edit" t={24} />{tr("Escrever")}</button>}
      <Janelas />
      <Suspense><Lembretes vez={vezAgenda} /></Suspense>
      {temas && <EscolherTema pref={pref} provar={setProva} salvar={mudarTema} fechar={() => { setTemas(false); setProva(undefined); }} apagada={() => gravarPref({ visual: { fundo: "", vinheta: 0, desfoque: 0 } })} />}
      {foto && <Foto tem={!!conta.avatar} fechar={() => setFoto(false)} avisar={avisar} />}
      {pergunta && (
        <Dialogo titulo={pergunta.titulo} fechar={() => setPergunta(undefined)}>
          <p>{pergunta.texto}</p>
          <div className="dialogo-pe"><button type="button" className="texto" autoFocus onClick={() => setPergunta(undefined)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => { setPergunta(undefined); pergunta.sim(); }}>{pergunta.botao}</button></div>
        </Dialogo>
      )}
      {ajuda && (
        <Dialogo titulo={tr("Atalhos do teclado")} fechar={() => setAjuda(false)}>
          <p>{pref.atalhos ? tr("Os atalhos estão ativados.") : tr("Os atalhos de uma tecla estão desativados.")} <button type="button" className="texto" onClick={() => gravarPref({ atalhos: !pref.atalhos })}>{pref.atalhos ? tr("Desativar") : tr("Ativar")}</button></p>
          <div className="lista-atalhos">{LISTA.map(([g, l]) => <section key={g}><h3>{g}</h3><dl>{l.map(([k, t]) => <Fragment key={k}><dt>{k.split(" ").map((x, i) => (/^(ou|\/)$/.test(x) && k.length > 1 ? <i key={i}>{x}</i> : <kbd key={i}>{x}</kbd>))}</dt><dd>{t}</dd></Fragment>)}</dl></section>)}</div>
          <div className="dialogo-pe"><button type="button" className="cheio" autoFocus onClick={() => setAjuda(false)}>{tr("Fechar")}</button></div>
        </Dialogo>
      )}
    </div>
    </ParaTarefas></Escrever>
  );
}
