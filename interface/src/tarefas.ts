import { useEffect, useSyncExternalStore } from "react";
import { api, ler } from "./api";
import { deIso, FUSO_LOCAL, refazerAgenda, type EventoAgenda } from "./agenda";

export interface Tarefa { id: string; agenda: string; titulo: string; notas: string; vence: string; fuso: string; feita: boolean; feitaEm: string; conversa: string; criada: string }
/** O aviso de um evento ou de uma tarefa. */
export interface LembreteAviso { chave: string; quando: string; evento?: EventoAgenda; tarefa?: Tarefa }

interface Estado { tarefas?: Tarefa[]; erro: string }
let e: Estado = { erro: "" }, usos = 0, lendo: Promise<void> | undefined, outra = false;
const ouvintes = new Set<() => void>(), mudar = (x: Partial<Estado>) => { e = { ...e, ...x }; ouvintes.forEach((f) => f()); };

export function lerTarefas(): Promise<void> {
  if (lendo) { outra = true; return lendo; }
  lendo = ler<Tarefa[]>(`/tarefas?fuso=${encodeURIComponent(FUSO_LOCAL)}`).then((tarefas) => mudar({ tarefas, erro: "" }), (x) => mudar({ erro: (x as Error).message })).finally(() => { lendo = undefined; if (outra) { outra = false; lerTarefas(); } });
  return lendo;
}
/** Só lê de novo se alguma tela as mostra. */
export function refazerTarefas() { if (usos) lerTarefas(); else e = { erro: "" }; }
export function esquecerTarefas() { e = { erro: "" }; }

export function useTarefas(ligada = true) {
  const s = useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => e);
  useEffect(() => { if (!ligada) return; usos++; if (!e.tarefas) lerTarefas(); return () => { usos--; }; }, [ligada]);
  return s;
}

const onde = (t: Tarefa) => `/tarefas/${encodeURIComponent(t.agenda)}/${encodeURIComponent(t.id)}`;
export async function criarTarefa(t: Pick<Tarefa, "titulo"> & Partial<Tarefa> & { daConversa?: number; individual?: boolean }) {
  const r = await api<Tarefa>("POST", "/tarefas", { agenda: "personal", notas: "", vence: "", fuso: FUSO_LOCAL, ...t });
  await lerTarefas(); return r;
}
/** Muda na tela na hora; se o servidor recusar, volta. */
export async function mudarTarefa(t: Tarefa, x: Partial<Tarefa>) {
  const nova = { ...t, ...x, fuso: FUSO_LOCAL, feitaEm: x.feita ? new Date().toISOString() : x.feita === false ? "" : t.feitaEm };
  mudar({ tarefas: e.tarefas?.map((y) => (y.id === t.id && y.agenda === t.agenda ? nova : y)) });
  try { await api("PUT", onde(t), nova); } finally { await lerTarefas(); }
}
export async function apagarTarefa(t: Tarefa) {
  mudar({ tarefas: e.tarefas?.filter((y) => y !== t) });
  try { await api("DELETE", onde(t)); } finally { await lerTarefas(); }
}
export async function apagarFeitas() { try { await api("DELETE", "/tarefas/feitas"); } finally { await lerTarefas(); refazerAgenda(); } }

export const temHora = (t: Pick<Tarefa, "vence">) => t.vence.includes("T");
export const venceEm = (t: Pick<Tarefa, "vence">) => (!t.vence ? undefined : temHora(t) ? new Date(t.vence) : deIso(t.vence));
