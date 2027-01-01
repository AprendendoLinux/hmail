import { useEffect, useMemo, useSyncExternalStore } from "react";
import { api, ler } from "./api";
import { deIso, FUSO_LOCAL, PRINCIPAL, refazerAgenda, type AgendaInfo, type EventoAgenda } from "./agenda";
import type { Avisar } from "./Compositor";
import { tr } from "./idioma";

export interface Tarefa { id: string; agenda: string; titulo: string; notas: string; vence: string; fuso: string; feita: boolean; feitaEm: string; conversa: string; criada: string;
  /** A nota de que ela é o lembrete. */
  nota: string;
  /** `mae` é o uid da tarefa de que esta é parte; na lista, a maior `ordem` vem primeiro; `proximas` são as datas que ainda virão; `desde`, quando ganhou a estrela; `prazo`, o último dia para concluir. */
  uid: string; mae: string; estrela: boolean; desde: string; prazo: string; ordem: number; repete: string; proximas?: string[] }
export type Campos = Pick<Tarefa, "titulo" | "notas" | "vence" | "repete" | "prazo">;
/** Uma lista é uma agenda. `lista`: criada só para tarefas, e por isso pode mudar de nome e ser excluída aqui. */
export interface ListaInfo { id: string; nome: string; lista: boolean }
/** O aviso de um evento ou de uma tarefa. */
export interface LembreteAviso { chave: string; quando: string; evento?: EventoAgenda; tarefa?: Tarefa; prazo?: boolean }

interface Estado { tarefas?: Tarefa[]; agendas?: AgendaInfo[]; erro: string }
let e: Estado = { erro: "" }, usos = 0, lendo: Promise<void> | undefined, outra = false;
const ouvintes = new Set<() => void>(), mudar = (x: Partial<Estado>) => { e = { ...e, ...x }; ouvintes.forEach((f) => f()); };

export function lerTarefas(): Promise<void> {
  if (lendo) { outra = true; return lendo.then(() => lendo); }
  lendo = Promise.all([ler<Tarefa[]>(`/tarefas?fuso=${encodeURIComponent(FUSO_LOCAL)}`), ler<AgendaInfo[]>("/tarefas/listas")]).then(([tarefas, agendas]) => { if (!esperando && !(outra && e.tarefas)) mudar({ tarefas, agendas, erro: "" }); }, (x) => mudar({ erro: (x as Error).message })).finally(() => { lendo = undefined; if (outra) { outra = false; lerTarefas(); } });
  return lendo;
}
let fila: Promise<unknown> = Promise.resolve(), esperando = 0;
// Fechar a página agora perderia o que ainda não chegou ao servidor: o navegador pergunta antes.
addEventListener("beforeunload", (x) => { if (esperando) x.preventDefault(); });
/** Uma mudança de cada vez: a seguinte pode depender da anterior. A lista só é lida de novo depois da última, para o que já mudou na tela não voltar por um instante. */
function naFila<T>(f: () => Promise<T>): Promise<T> {
  esperando++;
  const r = fila.then(f); fila = r.catch(() => {});
  return r.finally(() => { esperando--; if (!esperando) return lerTarefas(); });
}
/** Só lê de novo se alguma tela as mostra. */
export function refazerTarefas() { if (usos) lerTarefas(); else e = { erro: "" }; }
export function esquecerTarefas() { e = { erro: "" }; }

export function useTarefas(ligada = true) {
  const s = useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => e);
  useEffect(() => { if (!ligada) return; usos++; if (!e.tarefas) lerTarefas(); return () => { usos--; }; }, [ligada]);
  return s;
}

const lugar = (ordem: string[], id: string) => { const i = ordem.indexOf(id); return i < 0 ? ordem.length : i; };
const SEM_ORDEM: string[] = [];
/** A principal, as criadas aqui e as agendas em que outro programa pôs tarefas, na ordem em que a pessoa as deixou. */
export function useListas(ordem = SEM_ORDEM): ListaInfo[] | undefined {
  const { tarefas, agendas } = useTarefas();
  return useMemo(() => tarefas && agendas?.filter((a) => a.id === PRINCIPAL || a.lista || tarefas.some((t) => t.agenda === a.id)).map((a) => ({ id: a.id, nome: a.id === PRINCIPAL ? tr("Minhas tarefas") : a.nome, lista: !!a.lista })).sort((a, b) => lugar(ordem, a.id) - lugar(ordem, b.id)), [tarefas, agendas, ordem]);
}
export async function gravarLista(nome: string, id = "") { const r = await api<{ id: string }>(id ? "PUT" : "POST", "/tarefas/listas" + (id && "/" + encodeURIComponent(id)), { nome }); await lerTarefas(); return r.id; }
export async function apagarLista(id: string) { try { await api("DELETE", "/tarefas/listas/" + encodeURIComponent(id)); } finally { await lerTarefas(); refazerAgenda(); } }

const FUSO = `?fuso=${encodeURIComponent(FUSO_LOCAL)}`, onde = (t: Tarefa) => `/tarefas/${encodeURIComponent(t.agenda)}/${encodeURIComponent(t.id)}`, mesma = (a: Tarefa) => (b: Tarefa) => a.id === b.id && a.agenda === b.agenda;
export type NovaTarefa = Pick<Tarefa, "titulo"> & Partial<Tarefa> & { daConversa?: number; individual?: boolean };
/** As que já estão na tela mas ainda não têm o nome que o servidor dá. */
const provisorias = new Map<string, Tarefa>(), real = <T extends Tarefa>(t: T): T => { const r = provisorias.get(t.id), m = provisorias.get(t.mae); return r || m ? { ...t, ...(r && { id: r.id, uid: r.uid }), ...(m && { mae: m.uid }) } : t; };
let quantas = 0;
const chaves = new Map<string, string>();
/** A mesma antes e depois de o servidor dar o nome, para a edição aberta e o foco não se perderem. */
export const chaveDe = (t: Tarefa) => chaves.get(t.id) ?? t.id;
export const novaChave = () => "nova" + ++quantas;
/** Como ela está agora, com o que acabou de mudar. */
export const vigente = (t: Tarefa) => e.tarefas?.find(mesma(t)) ?? t;
/** Aparece na tela na hora. `chave` é a que `chaveDe` vai dar. */
export async function criarTarefa(t: NovaTarefa, chave = novaChave()) {
  const agora = Date.now(), nova = { notas: "", vence: "", mae: "", estrela: false, desde: "", prazo: "", repete: "", feita: false, feitaEm: "", conversa: "", nota: "", ...t, agenda: t.agenda ?? PRINCIPAL, ordem: t.ordem ?? agora, criada: new Date(agora).toISOString(), fuso: FUSO_LOCAL };
  mudar({ tarefas: e.tarefas && [{ ...nova, id: chave, uid: chave }, ...e.tarefas] });
  return naFila(async () => { const r = await api<Tarefa>("POST", "/tarefas", real({ ...nova, id: "", uid: "" })); provisorias.set(chave, r); chaves.set(r.id, chave); return r; }).catch((x) => { mudar({ tarefas: e.tarefas?.filter((y) => y.id !== chave) }); throw x; });
}
/** Muda na tela na hora; se o servidor recusar, volta. Devolve a cópia da vez concluída de uma tarefa que se repete. */
export async function mudarTarefa(t: Tarefa, x: Partial<Tarefa>) {
  const nova: Tarefa = { ...t, ...x, fuso: FUSO_LOCAL, proximas: undefined, feitaEm: x.feita ? new Date().toISOString() : x.feita === false ? "" : t.feitaEm };
  const vao = x.agenda && x.agenda !== t.agenda || x.feita && !t.repete ? partesDe(t) : [];
  mudar({ tarefas: e.tarefas?.map((y) => (mesma(t)(y) ? nova : vao.includes(y) ? { ...y, agenda: nova.agenda, feita: y.feita || nova.feita, feitaEm: y.feitaEm || nova.feitaEm } : y)) });
  return (await naFila(() => api<{ copia: Tarefa | null }>("PUT", onde(real(t)) + FUSO, real(nova)))).copia;
}
export const partesDe = (t: Tarefa, ts = e.tarefas ?? []) => (t.uid ? ts.filter((x) => x.agenda === t.agenda && x.mae === t.uid) : []);
export async function apagarTarefa(t: Tarefa) {
  const vao = [t, ...partesDe(t)];
  mudar({ tarefas: e.tarefas?.filter((y) => !vao.some((v) => mesma(v)(y))) });
  await naFila(() => api("DELETE", onde(real(t))));
}
export async function apagarFeitas(lista: string) { try { await api("DELETE", "/tarefas/feitas?agenda=" + encodeURIComponent(lista)); } finally { await lerTarefas(); refazerAgenda(); } }

/** Conclui ou reabre, com o desfazer. */
export async function concluir(t: Tarefa, avisar: Avisar) {
  const abertas = partesDe(t).filter((x) => !x.feita);
  try {
    const copia = await mudarTarefa(t, { feita: !t.feita });
    if (!t.feita) avisar(tr("Tarefa concluída."), async () => {
      if (copia) await apagarTarefa(copia);
      for (const x of [t, ...(copia ? [] : abertas)]) await mudarTarefa(x, { feita: false });
      return tr("Tarefa de volta na lista.");
    });
  } catch (x) { avisar((x as Error).message); }
}
export async function excluir(t: Tarefa, avisar: Avisar) {
  const partes = partesDe(t);
  try {
    await apagarTarefa(t);
    avisar(tr("Tarefa excluída."), async () => { const { uid } = await criarTarefa(t); for (const x of partes) await criarTarefa({ ...x, mae: uid }); return tr("Tarefa de volta na lista."); });
  } catch (x) { avisar((x as Error).message); }
}

/** O lugar na posição `i` entre as irmãs. Só as vizinhas sem espaço entre elas são empurradas. */
function encaixar(irmas: Tarefa[], i: number) {
  const acima = irmas[i - 1]?.ordem, abaixo = irmas[i]?.ordem;
  let ordem = acima === undefined ? Math.max(Date.now(), (abaixo ?? 0) + 1) : abaixo === undefined ? acima - 1000 : Math.floor((acima + abaixo) / 2);
  if (acima !== undefined && ordem >= acima) ordem = acima - 1;
  const empurra: [Tarefa, number][] = [];
  for (let k = i, limite = ordem; k < irmas.length && irmas[k].ordem >= limite; k++) empurra.push([irmas[k], --limite]);
  return { ordem, empurra };
}
/** Cria logo abaixo da tarefa que está na posição `i - 1` entre as irmãs. */
export async function criarEntre(t: NovaTarefa, irmas: Tarefa[], i: number, chave?: string) {
  const { ordem, empurra } = encaixar(irmas, i), r = criarTarefa({ ...t, ordem }, chave);
  for (const [x, n] of empurra) mudarTarefa(x, { ordem: n }).catch(() => {}); // a criação, na mesma fila, é que avisa se algo falhar
  return r;
}

/** Põe a tarefa logo acima de `antesDe`, ou no fim. */
export async function moverTarefa(t: Tarefa, agenda: string, mae: string, antesDe?: Tarefa) {
  const irmas = daLista(e.tarefas ?? [], agenda).filter((x) => !mesma(t)(x.t)).flatMap((x) => (mae ? (x.t.uid === mae ? x.partes : []) : [x.t])).filter((x) => !mesma(t)(x));
  const { ordem, empurra } = encaixar(irmas, antesDe ? Math.max(0, irmas.findIndex(mesma(antesDe))) : irmas.length);
  await mudarTarefa(t, { agenda, mae, ordem });
  for (const [x, n] of empurra) await mudarTarefa(x, { ordem: n });
}

export interface ComPartes { t: Tarefa; partes: Tarefa[] }
/** O que falta fazer numa lista, na ordem da pessoa. A parte cuja tarefa já foi concluída aparece sozinha. */
export function daLista(ts: Tarefa[], agenda: string): ComPartes[] {
  const abertas = ts.filter((t) => t.agenda === agenda && !t.feita).sort((a, b) => b.ordem - a.ordem), uids = new Set(abertas.map((t) => t.uid)), dentro = (t: Tarefa) => t.mae !== "" && t.mae !== t.uid && uids.has(t.mae) && !abertas.find((x) => x.uid === t.mae)!.mae;
  return abertas.filter((t) => !dentro(t)).map((t) => ({ t, partes: abertas.filter((x) => dentro(x) && x.mae === t.uid) }));
}

export const temHora = (t: Pick<Tarefa, "vence">) => t.vence.includes("T");
export const venceEm = (t: Pick<Tarefa, "vence">) => (!t.vence ? undefined : temHora(t) ? new Date(t.vence) : deIso(t.vence));
