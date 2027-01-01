import { useEffect, useMemo, useSyncExternalStore } from "react";
import { api, ler } from "./api";
import type { Avisar } from "./Compositor";
import { apagarTarefa, criarTarefa, mudarTarefa, useTarefas, type Tarefa } from "./tarefas";
import { tr } from "./idioma";

export interface Item { id: string; texto: string; feito: boolean; recuo: boolean }
export interface Imagem { id: string; largura: number; altura: number; desenho: boolean }
export interface Nota { id: string; titulo: string; texto: string; lista: boolean; itens: Item[]; conversa: string; assunto: string; versao: number; criada: string; editada: string; excluida: string | null;
  cor: string; fundo: string; fixada: boolean; arquivada: boolean; ordem: number; minha: boolean; marcadores: number[]; imagens: Imagem[]; pessoas: { email: string; nome: string; dono: boolean }[];
  /** Ainda só nesta tela: nada foi escrito nela. */
  rascunho?: { daConversa: number; individual: boolean } }
export interface Marcador { id: number; nome: string }
export type Mudanca = Partial<Pick<Nota, "titulo" | "texto" | "lista" | "itens" | "cor" | "fundo" | "fixada" | "arquivada" | "ordem" | "marcadores">>;
const CONTEUDO = ["titulo", "texto", "lista", "itens"] as const;

interface Estado { notas?: Nota[]; marcadores: Marcador[]; erro: string }
const VAZIO: Estado = { marcadores: [], erro: "" };
let e = VAZIO, usos = 0, lendo: Promise<void> | undefined, outra = false, esperando = 0, fila: Promise<unknown> = Promise.resolve();
const ouvintes = new Set<() => void>(), mudar = (x: Partial<Estado>) => { e = { ...e, ...x }; ouvintes.forEach((f) => f()); };
const trocar = (id: string, x: Partial<Nota>) => mudar({ notas: e.notas?.map((n) => (n.id === id ? { ...n, ...x } : n)) });
export const nota = (id: string) => e.notas?.find((n) => n.id === id);

/** O que foi mudado na tela e ainda não partiu, e a versão do servidor em que a tela se apoia. */
const sujas = new Map<string, Mudanca>(), bases = new Map<string, { versao: number; itens: Item[] }>(), relogios = new Map<string, ReturnType<typeof setTimeout>>(), voando = new Map<string, number>();
/** O que veio do servidor, sem tirar as linhas em branco em que a pessoa está. */
const comEmBranco = (n: Nota): Nota => { const a = nota(n.id)?.itens; return a && mesmos(n.itens, podar(a)) ? { ...n, itens: a } : n; };

/** Com o botão do mouse (ou o dedo) apertado, o que vem do servidor espera: a linha sairia de baixo do ponteiro, e o clique se perderia. */
let apertado: Promise<void> | undefined, soltar = () => {};
addEventListener("pointerdown", () => { soltar(); const p = new Promise<void>((f) => { const t = setTimeout(() => soltar(), 10000); soltar = () => { clearTimeout(t); setTimeout(() => { if (apertado === p) apertado = undefined; f(); }); }; }); apertado = p; }, true);
for (const k of ["pointerup", "pointercancel"]) addEventListener(k, () => soltar(), true);
addEventListener("blur", (x) => { if (x.target === window) soltar(); });

export function lerNotas(): Promise<void> {
  if (lendo) { outra = true; return lendo.then(() => lendo); }
  lendo = ler<{ notas: Nota[]; marcadores: Marcador[] }>("/notas").then(async (r) => {
    await apertado;
    if (esperando || sujas.size || outra && e.notas) { if (!esperando) outra = true; return; }
    for (const n of r.notas) bases.set(n.id, { versao: n.versao, itens: n.itens });
    mudar({ notas: [...(e.notas?.filter((n) => n.rascunho) ?? []), ...r.notas.map(comEmBranco)], marcadores: r.marcadores, erro: "" });
  }, (x) => mudar({ erro: (x as Error).message })).finally(() => { lendo = undefined; if (outra && !sujas.size && !esperando) { outra = false; lerNotas(); } });
  return lendo;
}
/** Uma mudança de cada vez, na ordem em que foram feitas. */
function naFila<T>(f: () => Promise<T>): Promise<T> {
  esperando++;
  const r = fila.then(f); fila = r.catch(() => {});
  return r.finally(() => { if (--esperando || sujas.size) return; outra = false; lerNotas(); });
}
export function refazerNotas() { if (usos) { if (esperando || sujas.size) outra = true; else lerNotas(); } else e = VAZIO; }
export function esquecerNotas() { enviarTudo(); e = VAZIO; }
// Fechar a página agora perderia o que ainda não chegou ao servidor: o navegador pergunta antes.
addEventListener("beforeunload", (x) => { enviarTudo(); if (esperando) x.preventDefault(); });
document.addEventListener("visibilitychange", () => { if (document.hidden) enviarTudo(); });

export function useNotas() {
  const s = useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => e);
  useEffect(() => { usos++; if (!e.notas) lerNotas(); return () => { usos--; }; }, []);
  return s;
}

let aoFalhar: Avisar = () => {};
/** Quem mostra os erros do que é gravado sozinho. */
export const avisarPor = (f: Avisar) => { aoFalhar = f; };

const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export const novoId = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => LETRAS[b % 62]).join("");
export const novoItem = (texto = "", recuo = false): Item => ({ id: novoId(12), texto, feito: false, recuo });

/** Abre uma nota em branco. Ela só vai para o servidor quando algo é escrito. */
export function abrirNova(x: Partial<Nota> = {}, daConversa = 0, individual = false) {
  const agora = new Date().toISOString(), n: Nota = { id: novoId(), titulo: "", texto: "", lista: false, itens: [], conversa: "", versao: 0, criada: agora, editada: agora, excluida: null, cor: "", fundo: "", fixada: false, arquivada: false, ordem: Date.now(), minha: true, marcadores: [], imagens: [], pessoas: [], assunto: "", ...x, rascunho: { daConversa, individual } };
  mudar({ notas: [n, ...(e.notas ?? [])] });
  return n.id;
}
export const vazia = (n: Nota) => !n.titulo.trim() && !n.imagens.length && (n.lista ? !n.itens.some((i) => i.texto.trim()) : !n.texto.replace(/<[^>]*>|&nbsp;|\s/g, ""));
/** Ao fechar: grava o que falta, ou joga fora a que ficou em branco. Devolve se ela existe. */
export function fecharNota(id: string) {
  const n = nota(id); if (!n) return false;
  if (n.rascunho && vazia(n)) { clearTimeout(relogios.get(id)); sujas.delete(id); mudar({ notas: e.notas?.filter((y) => y.id !== id) }); return false; }
  enviar(id).catch(() => {}); return true;
}

const podar = (itens: Item[]) => itens.filter((i) => i.texto.trim());
/** Manda o que mudou nesta nota. */
export function enviar(id: string): Promise<unknown> {
  clearTimeout(relogios.get(id)); relogios.delete(id);
  const x = sujas.get(id); let n = nota(id);
  if (!n || !x && !n.rascunho) return fila;
  sujas.delete(id);
  if (n.rascunho) {
    const { rascunho, ...corpo } = n; trocar(id, { rascunho: undefined }); n = nota(id)!;
    return naFila(async () => { const r = await api<Nota>("POST", "/notas", { ...corpo, itens: podar(corpo.itens), ...rascunho }); bases.set(id, { versao: r.versao, itens: r.itens }); trocar(id, { conversa: r.conversa, versao: r.versao, pessoas: r.pessoas }); }).catch((z) => { trocar(id, { rascunho }); aoFalhar((z as Error).message); throw z; });
  }
  voando.set(id, (voando.get(id) ?? 0) + 1);
  return naFila(async () => {
    const base = bases.get(id), itens = x!.itens && podar(x!.itens);
    try {
      const r = await api<Nota>("PATCH", "/notas/" + id, { ...x, ...(itens && { itens }), versao: base?.versao ?? 0, base: itens && base?.itens }); await apertado;
      // Sem nada novo aqui, vale o que voltou, que pode trazer o que outra pessoa fez. Com algo novo, a base é o que foi mandado.
      if (!sujas.has(id) && voando.get(id) === 1) { bases.set(id, { versao: r.versao, itens: r.itens }); trocar(id, comEmBranco(r)); }
      else if (itens) bases.set(id, { versao: mesmos(r.itens, itens) ? r.versao : 0, itens });
      else bases.set(id, { versao: r.versao, itens: base?.itens ?? r.itens });
    } catch (z) {
      const texto = CONTEUDO.some((k) => x![k] !== undefined), rede = (z as { status?: number }).status === 0;
      // Sem rede, o que foi escrito continua na tela e é mandado de novo.
      if (texto && rede && nota(id)) { sujas.set(id, { ...x, ...sujas.get(id) }); relogios.set(id, setTimeout(() => { enviar(id).catch(() => {}); }, 5000)); } else outra = true;
      aoFalhar((z as Error).message); throw z;
    } finally { voando.set(id, voando.get(id)! - 1); }
  });
}
const mesmos = (a: Item[], b?: Item[]) => !!b && a.length === b.length && a.every((x, i) => x.id === b[i].id && x.texto === b[i].texto && x.feito === b[i].feito && x.recuo === b[i].recuo);
export function enviarTudo() { for (const id of [...sujas.keys()]) if (!nota(id)?.rascunho || !vazia(nota(id)!)) enviar(id).catch(() => {}); }

/** Muda na tela na hora e grava logo depois; `ja`: sem esperar a pessoa parar de escrever. */
export function mudarNota(id: string, x: Mudanca, ja = !CONTEUDO.some((k) => x[k] !== undefined)) {
  const n = nota(id); if (!n) return;
  trocar(id, { ...x, ...(x.fixada && { arquivada: false }), ...(x.arquivada && { fixada: false }), ...(CONTEUDO.some((k) => x[k] !== undefined) && { editada: new Date().toISOString() }) });
  sujas.set(id, { ...sujas.get(id), ...x });
  if (n.rascunho && vazia(nota(id)!)) return;
  clearTimeout(relogios.get(id));
  if (ja && !n.rascunho) enviar(id).catch(() => {}); else relogios.set(id, setTimeout(() => { enviar(id).catch(() => {}); }, 700));
}
/** A nota precisa existir no servidor antes de receber uma imagem ou pessoas. */
const garantir = async (id: string) => { const n = nota(id); if (n && (n.rascunho || sujas.has(id))) await enviar(id); else await fila; };

export async function copiarNota(n: Nota) { await garantir(n.id); return naFila(() => api<Nota>("POST", "/notas", { id: novoId(), copiaDe: n.id })); }
export async function excluirNota(id: string, sim = true) {
  const n = nota(id); if (!n) return;
  if (n.rascunho) { sujas.delete(id); clearTimeout(relogios.get(id)); mudar({ notas: e.notas?.filter((y) => y.id !== id) }); return; }
  await garantir(id).catch(() => {});
  if (n.minha) trocar(id, { excluida: sim ? new Date().toISOString() : null, ...(sim && { fixada: false }) }); else mudar({ notas: e.notas?.filter((y) => y.id !== id) });
  await naFila(() => (n.minha ? api("PATCH", "/notas/" + id, { excluida: sim }) : api("DELETE", "/notas/" + id)));
}
export async function apagarNota(id: string) { mudar({ notas: e.notas?.filter((y) => y.id !== id) }); await naFila(() => api("DELETE", "/notas/" + id)); }
export async function esvaziarLixeira() { mudar({ notas: e.notas?.filter((n) => !n.excluida) }); await naFila(() => api("DELETE", "/notas/lixeira")); }
export async function compartilhar(id: string, emails: string[]) { await garantir(id); const r = await naFila(() => api<Nota>("PUT", `/notas/${id}/pessoas`, { emails })); trocar(id, { pessoas: r.pessoas }); }
export async function porImagem(id: string, imagem: string, tracos?: unknown, troca = "") {
  const n = nota(id); if (!n) return;
  await garantir(id);
  const r = await naFila(() => api<Nota>("POST", `/notas/${id}/imagens`, { imagem, tracos: tracos ?? null, troca })); trocar(id, { imagens: r.imagens });
}
export async function tirarImagem(id: string, img: string) { trocar(id, { imagens: nota(id)?.imagens.filter((i) => i.id !== img) }); await naFila(() => api("DELETE", `/notas/${id}/imagens/${img}`)); }

export async function criarMarcador(nome: string) { const m = await naFila(() => api<Marcador>("POST", "/notas-marcadores", { nome })); mudar({ marcadores: [...e.marcadores.filter((x) => x.id !== m.id), m] }); return m; }
export const mudarMarcador = (id: number, nome: string) => naFila(() => api("PUT", "/notas-marcadores/" + id, { nome }));
export const apagarMarcador = (id: number) => naFila(() => api("DELETE", "/notas-marcadores/" + id));

/** Põe a nota entre duas vizinhas. Sem espaço entre elas, a parte toda é numerada de novo. */
export function moverNota(n: Nota, irmas: Nota[], i: number) {
  const sem = irmas.filter((x) => x.id !== n.id), acima = sem[i - 1]?.ordem, abaixo = sem[i]?.ordem;
  const ordem = acima === undefined ? Math.max(Date.now(), (abaixo ?? 0) + 1) : abaixo === undefined ? acima - 1000 : (acima + abaixo) / 2;
  if (ordem !== acima && ordem !== abaixo && ordem > 0) return mudarNota(n.id, { ordem });
  const todas = [...sem.slice(0, i), n, ...sem.slice(i)], topo = Date.now(); todas.forEach((x, k) => mudarNota(x.id, { ordem: topo - k * 1000 }));
}

// --- Lembretes: são tarefas, que também aparecem na agenda e nas tarefas.

/** O lembrete de cada nota. Um concluído não conta. */
export function useLembretes() {
  const { tarefas } = useTarefas();
  return useMemo(() => { const m = new Map<string, Tarefa>(); for (const t of tarefas ?? []) if (t.nota && !t.feita && t.vence && !m.has(t.nota)) m.set(t.nota, t); return m; }, [tarefas]);
}
const nomeDoLembrete = (n: Nota) => { const d = document.createElement("div"); d.innerHTML = n.texto.replace(/<\/(div|h1|h2)>|<br>/g, "$& \n"); return (n.titulo || (n.lista ? n.itens.find((i) => i.texto)?.texto : d.textContent!.trim().split("\n")[0]) || tr("Nota")).slice(0, 200); };
export async function lembrar(n: Nota, atual: Tarefa | undefined, vence: string, repete: string) {
  if (n.rascunho) { if (vazia(n)) throw new Error(tr("Escreva algo na nota antes de pedir o lembrete.")); await enviar(n.id); }
  if (atual) await mudarTarefa(atual, { vence, repete }); else await criarTarefa({ titulo: nomeDoLembrete(n), vence, repete, nota: n.id });
}
export const esquecerLembrete = (t: Tarefa) => apagarTarefa(t);
