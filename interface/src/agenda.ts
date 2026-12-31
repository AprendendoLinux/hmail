import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api, ler, type Contato, type Preferencias } from "./api";
import { feriados } from "./feriados";
import { ingles, local, tr } from "./idioma";
import { temHora, useTarefas, venceEm, type Tarefa } from "./tarefas";

export interface AgendaInfo { id: string; nome: string; cor: string; grava: boolean; alheia: boolean; deFora?: boolean; lista?: boolean }
export interface Lembrete { tipo: "aviso" | "email"; minutos: number }
export type Resposta = "" | "sim" | "nao" | "talvez";
export interface Convidado { nome: string; email: string; resposta: Resposta; opcional: boolean; organizador: boolean }
export interface EventoAgenda {
  id: string; agenda: string; uid: string; instancia: string; titulo: string; local: string; descricao: string; descricaoHtml: string; esconde: boolean; link: string; inicio: string; fim: string; diaInteiro: boolean; fuso: string;
  repete: string; cor: string; livre: boolean; privado: boolean; lembretes: Lembrete[]; convidados: Convidado[]; resposta: Resposta | "pendente"; cancelado: boolean; meu: boolean; excecao: boolean;
}
export type Visao = "dia" | "4dias" | "semana" | "mes" | "ano" | "lista";
export interface PrefAgenda { visao: Visao; semana: 0 | 1 | 6; fimDeSemana: boolean; recusados: boolean; duracao: number; lembretes: Lembrete[]; lembretesDia: Lembrete[]; ocultas: string[]; listas?: string[]; cores: Record<string, string>; convites: "todos" | "conhecidos" | "nunca" }
export type Escopo = "esta" | "seguintes" | "todas";

/** O que as telas desenham: um evento, um feriado ou um aniversário. No dia inteiro, `fim` é a meia-noite depois do último dia. */
export interface Item { chave: string; titulo: string; ini: Date; fim: Date; dia: boolean; cor: string; tipo: "evento" | "feriado" | "aniversario" | "tarefa" | "pendentes"; agenda: string; ev?: EventoAgenda; tarefa?: Tarefa; futura?: boolean; pendentes?: Tarefa[]; nota?: string }

export const FUSO_LOCAL = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const PRINCIPAL = "personal", FERIADOS = "feriados", ANIVERSARIOS = "aniversarios", TAREFAS = "tarefas", CONCLUIDAS = "tarefas-concluidas";
/** Cores de um evento. */
export const CORES_EVENTO: [string, string, string][] = [["tomate", tr("Tomate"), "#d50000"], ["flamingo", tr("Flamingo"), "#e67c73"], ["tangerina", tr("Tangerina"), "#f4511e"], ["banana", tr("Banana"), "#f6bf26"], ["salvia", tr("Sálvia"), "#33b679"], ["manjericao", tr("Manjericão"), "#0b8043"],
  ["pavao", tr("Pavão"), "#039be5"], ["mirtilo", tr("Mirtilo"), "#3f51b5"], ["lavanda", tr("Lavanda"), "#7986cb"], ["uva", tr("Uva"), "#8e24aa"], ["grafite", tr("Grafite"), "#616161"]];
/** Cores de uma agenda. */
export const CORES_AGENDA = ["#ad1457", "#d81b60", "#d50000", "#e67c73", "#f4511e", "#ef6c00", "#f09300", "#f6bf26", "#e4c441", "#c0ca33", "#7cb342", "#33b679", "#0b8043", "#009688", "#039be5", "#4285f4", "#3f51b5", "#7986cb", "#b39ddb", "#9e69af", "#8e24aa", "#795548", "#616161", "#a79b8e"];

/** Texto escuro sobre as cores claras. */
export function letraSobre(cor: string) {
  const m = /^#(..)(..)(..)/.exec(cor);
  if (!m) return "#fff";
  const [r, g, b] = m.slice(1).map((x) => { const v = parseInt(x, 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  return .2126 * r + .7152 * g + .0722 * b > .34 ? "#1f1f1f" : "#fff";
}

// Datas
export const dois = (n: number) => String(n).padStart(2, "0");
export const iso = (d: Date) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
export const deIso = (s: string) => { const [a, m, d] = s.split("-").map(Number); return new Date(a, m - 1, d); };
export const inicioDoDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const mais = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
export const maisMeses = (d: Date, n: number) => { const x = new Date(d.getFullYear(), d.getMonth() + n, 1); return new Date(x.getFullYear(), x.getMonth(), Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); };
export const mesmoDia = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export const inicioDaSemana = (d: Date, s: number) => mais(inicioDoDia(d), -((d.getDay() - s + 7) % 7));
export const minutosDe = (d: Date) => d.getHours() * 60 + d.getMinutes();
export const noDia = (d: Date, min: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, min);
/** Quantos dias do calendário separam as duas datas. */
export const entre = (a: Date, b: Date) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);

const fmtHora = new Intl.DateTimeFormat(local, ingles ? { hour: "numeric", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" }), fmtHoraCheia = new Intl.DateTimeFormat(local, ingles ? { hour: "numeric" } : { hour: "2-digit", minute: "2-digit" });
const fmtLongo = new Intl.DateTimeFormat(local, { weekday: "long", day: "numeric", month: "long" }), fmtLongoAno = new Intl.DateTimeFormat(local, { weekday: "long", day: "numeric", month: "long", year: "numeric" }), fmtCurto = new Intl.DateTimeFormat(local, { day: "numeric", month: "short", year: "numeric" });
export const hora = (d: Date) => fmtHora.format(d);
/** "9:00 AM" vira "9am" onde o lugar é pouco. */
export const horaCurta = (d: Date) => (ingles ? hora(d).replace(":00", "").replace(/\s?([AP])M/, (_, x) => x.toLowerCase() + "m") : hora(d));
export const horaCheia = (h: number) => fmtHoraCheia.format(new Date(2027, 0, 3, h));
export const dataLonga = (d: Date) => { const t = (d.getFullYear() === new Date().getFullYear() ? fmtLongo : fmtLongoAno).format(d); return t[0].toUpperCase() + t.slice(1); };
export const dataCurta = (d: Date) => fmtCurto.format(d);
export function quandoTexto(i: Pick<Item, "ini" | "fim" | "dia">) {
  if (i.dia) { const u = mais(i.fim, -1); return mesmoDia(i.ini, u) ? dataLonga(i.ini) : `${dataLonga(i.ini)} – ${dataLonga(u)}`; }
  if (mesmoDia(i.ini, i.fim) || +i.fim === +mais(inicioDoDia(i.ini), 1)) return `${dataLonga(i.ini)} · ${hora(i.ini)} – ${hora(i.fim)}`;
  return `${dataLonga(i.ini)}, ${hora(i.ini)} – ${dataLonga(i.fim)}, ${hora(i.fim)}`;
}

// Os dados ficam fora das telas: o painel lateral e a agenda inteira mostram os mesmos.
interface Mes { eventos: EventoAgenda[]; velho: boolean; indo?: Promise<void> }
interface Estado { agendas?: AgendaInfo[]; meses: Map<string, Mes>; contatos?: Contato[]; erro: string; falhas: string[]; n: number }
let e: Estado = { meses: new Map(), erro: "", falhas: [], n: 0 };
const ouvintes = new Set<() => void>(), emUso = new Map<symbol, string[]>();
const mudar = (x: Partial<Estado>) => { e = { ...e, ...x, n: e.n + 1 }; ouvintes.forEach((f) => f()); };
const useEstado = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => e);

let lendoAgendas: Promise<void> | undefined;
export function lerAgendas(): Promise<void> {
  lendoAgendas ??= ler<AgendaInfo[]>("/agendas").then((agendas) => mudar({ agendas, erro: "" }), (x) => mudar({ erro: (x as Error).message })).finally(() => { lendoAgendas = undefined; });
  return lendoAgendas;
}
const mesesDe = (de: Date, ate: Date) => { const r: string[] = []; for (let d = new Date(de.getFullYear(), de.getMonth(), 1); d < ate; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) r.push(iso(d)); return r; };
let versao = 0;
async function lerMeses(chaves: string[]) {
  if (!e.agendas) await lerAgendas();
  if (!e.agendas) return;
  const faltam = chaves.filter((k) => { const m = e.meses.get(k); return !m || (m.velho && !m.indo); });
  // Meses seguidos vão num pedido só.
  for (let i = 0; i < faltam.length;) {
    let j = i + 1;
    while (j < faltam.length && j - i < 12 && iso(maisMeses(deIso(faltam[j - 1]), 1)) === faltam[j]) j++;
    const grupo = faltam.slice(i, j), de = grupo[0], ate = iso(maisMeses(deIso(grupo[grupo.length - 1]), 1)), v = versao; i = j;
    const indo = ler<{ eventos: EventoAgenda[]; falhas: string[] }>(`/agenda/eventos?de=${de}&ate=${ate}&fuso=${encodeURIComponent(FUSO_LOCAL)}${e.agendas.map((a) => "&agenda=" + encodeURIComponent(a.id)).join("")}`).then((r) => {
      const meses = new Map(e.meses);
      for (const k of grupo) { const a = deIso(k), b = maisMeses(a, 1); meses.set(k, { velho: v !== versao, eventos: r.eventos.filter((x) => { const [p, q] = limites(x); return p < b && (q > a || +p === +q && p >= a); }) }); }
      mudar({ meses, erro: "", falhas: r.falhas });
      if (v !== versao) conferirEmUso();
    }, (x) => {
      const meses = new Map(e.meses);
      for (const k of grupo) { const m = meses.get(k); if (m?.eventos.length) meses.set(k, { ...m, indo: undefined }); else meses.delete(k); }
      mudar({ meses, erro: (x as Error).message });
    });
    const meses = new Map(e.meses);
    for (const k of grupo) meses.set(k, { eventos: meses.get(k)?.eventos ?? [], velho: true, indo });
    mudar({ meses });
  }
}
const conferirEmUso = () => lerMeses([...new Set([...emUso.values()].flat())].sort());
/** Algo mudou, aqui ou em outro lugar: o que está na tela é lido de novo sem sumir. */
export async function refazerAgenda() {
  if (!e.agendas && !emUso.size) return;
  versao++;
  e = { ...e, meses: new Map([...e.meses].map(([k, m]) => [k, { ...m, velho: true }])) };
  await lerAgendas(); await conferirEmUso();
}
let ultima = 0;
/** O mailcow não avisa quando a agenda muda no celular ou no SOGo; com ela à vista, conferimos de tempos em tempos. */
setInterval(() => { if (emUso.size && !document.hidden && Date.now() - ultima > 55000) { ultima = Date.now(); refazerAgenda(); } }, 15000);
addEventListener("visibilitychange", () => { if (emUso.size && !document.hidden && Date.now() - ultima > 20000) { ultima = Date.now(); refazerAgenda(); } });
export function esquecerAgenda() { e = { meses: new Map(), erro: "", falhas: [], n: e.n + 1 }; versao++; }

export function limites(x: Pick<EventoAgenda, "inicio" | "fim" | "diaInteiro">): [Date, Date] { return x.diaInteiro ? [deIso(x.inicio), deIso(x.fim)] : [new Date(x.inicio), new Date(x.fim)]; }

/** A cor e o nome com que uma agenda aparece. */
export function vestir(a: AgendaInfo, pref: Preferencias, eu: string): AgendaInfo {
  const padrao = a.id === PRINCIPAL ? "#039be5" : CORES_AGENDA[[...a.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % CORES_AGENDA.length];
  // "Personal Calendar" é o nome que o SOGo dá, no idioma dele, a quem nunca mudou.
  const semNome = a.id === PRINCIPAL && /^(personal calendar|calend[aá]rio pessoal|agenda pessoal)$/i.test(a.nome);
  return { ...a, cor: (a.alheia && pref.agenda.cores[a.id]) || a.cor || pref.agenda.cores[a.id] || padrao, nome: semNome ? pref.nome || eu : a.nome };
}
export const corFeriados = (p: PrefAgenda) => p.cores[FERIADOS] ?? "#0b8043", corTarefas = (p: PrefAgenda) => p.cores[TAREFAS] ?? "#4285f4", corAniversarios = (p: PrefAgenda) => p.cores[ANIVERSARIOS] ?? "#33b679";

export function useAgendas(pref: Preferencias, eu: string) {
  const s = useEstado();
  useEffect(() => { if (!s.agendas) lerAgendas(); }, []); // eslint-disable-line
  return useMemo(() => s.agendas?.filter((a) => !a.lista).map((a) => vestir(a, pref, eu)), [s.agendas, pref, eu]); // as listas de tarefas ficam nas tarefas
}

export function useItens(de: Date, ate: Date, pref: Preferencias, eu: string) {
  const s = useEstado(), chaves = mesesDe(de, ate).join(), p = pref.agenda, [quem] = useState(() => Symbol());
  useEffect(() => { emUso.set(quem, chaves.split(",")); lerMeses(chaves.split(",")); return () => { emUso.delete(quem); }; }, [chaves, quem]);
  const comAniversario = !p.ocultas.includes(ANIVERSARIOS);
  useEffect(() => { if (comAniversario && !s.contatos) { e.contatos = []; ler<Contato[]>("/contatos").then((contatos) => mudar({ contatos }), () => {}); } }, [comAniversario]); // eslint-disable-line
  const comTarefas = !p.ocultas.includes(TAREFAS), { tarefas } = useTarefas(comTarefas);
  const itens = useMemo(() => {
    const r = new Map<string, Item>(), cores = new Map(s.agendas?.map((a) => [a.id, vestir(a, pref, eu).cor]));
    for (const k of chaves.split(",")) for (const x of s.meses.get(k)?.eventos ?? []) {
      if (p.ocultas.includes(x.agenda) || (!p.recusados && x.resposta === "nao")) continue;
      const [ini, fim] = limites(x);
      if (ini >= ate || (fim <= de && !(+ini === +fim && ini >= de))) continue;
      const cor = CORES_EVENTO.find((c) => c[0] === x.cor)?.[2] ?? (x.cor.startsWith("css:") ? corDoCss(x.cor.slice(4)) : "") ?? "";
      const chave = `${x.agenda}/${x.id}/${x.instancia}`;
      r.set(chave, { chave, titulo: x.titulo || tr("(Sem título)"), ini, fim, dia: x.diaInteiro, cor: cor || cores.get(x.agenda) || "#039be5", tipo: "evento", agenda: x.agenda, ev: x });
    }
    for (let a = de.getFullYear(); a <= ate.getFullYear(); a++) {
      if (!p.ocultas.includes(FERIADOS)) for (const f of feriados(a)) if (f.dia >= inicioDoDia(de) && f.dia < ate) r.set("f" + iso(f.dia) + f.nome, { chave: "f" + iso(f.dia) + f.nome, titulo: f.nome, ini: f.dia, fim: mais(f.dia, 1), dia: true, cor: corFeriados(p), tipo: "feriado", agenda: FERIADOS, nota: f.facultativo ? tr("Ponto facultativo ou data comemorativa") : tr("Feriado nacional") });
      if (comAniversario) for (const c of s.contatos ?? []) {
        const m = /^(\d{4}|--)-?(\d\d)-(\d\d)$/.exec(c.aniversario ?? "");
        if (!m) continue;
        const d = new Date(a, Number(m[2]) - 1, Number(m[3])), anos = m[1] === "--" ? 0 : a - Number(m[1]);
        if (d >= inicioDoDia(de) && d < ate && (m[1] === "--" || anos >= 0)) r.set(`n${a}${c.id}`, { chave: `n${a}${c.id}`, titulo: tr`Aniversário de ${c.nome}`, ini: d, fim: mais(d, 1), dia: true, cor: corAniversarios(p), tipo: "aniversario", agenda: ANIVERSARIOS, nota: anos > 0 ? (anos === 1 ? tr("Completa 1 ano") : tr`Completa ${anos} anos`) : undefined });
      }
    }
    const hoje = inicioDoDia(new Date()), daAgenda = comTarefas ? (tarefas ?? []).filter((t) => !t.feita || !p.ocultas.includes(CONCLUIDAS)) : [];
    const pendentes = daAgenda.filter((t) => { const d = venceEm(t); return !t.feita && d && d < hoje && d >= mais(hoje, -365); });
    if (pendentes.length && hoje >= inicioDoDia(de) && hoje < ate) r.set("pendentes", { chave: "pendentes", titulo: pendentes.length === 1 ? tr("1 tarefa pendente") : tr`${pendentes.length} tarefas pendentes`, ini: hoje, fim: mais(hoje, 1), dia: true, cor: corTarefas(p), tipo: "pendentes", agenda: TAREFAS, pendentes });
    for (const t of daAgenda) if (t.prazo && t.prazo !== t.vence) { const d = deIso(t.prazo); if (d >= inicioDoDia(de) && d < ate) r.set("p" + t.id, { chave: "p" + t.id, titulo: tr`Prazo: ${t.titulo}`, ini: d, fim: mais(d, 1), dia: true, cor: corTarefas(p), tipo: "tarefa", agenda: TAREFAS, tarefa: t, nota: t.feita ? tr("Concluída") : undefined }); }
    // De uma tarefa que se repete, só a primeira data pode ser concluída; as outras ainda virão.
    for (const t of daAgenda) for (const [n, vence] of [t.vence, ...(t.proximas ?? [])].entries()) {
      const d = venceEm({ vence }); if (!d || d < inicioDoDia(de) || d >= ate) continue;
      r.set(`t${t.id}/${n}`, { chave: `t${t.id}/${n}`, titulo: t.titulo, ini: d, fim: temHora(t) ? new Date(+d + 18e5) : mais(d, 1), dia: !temHora(t), cor: corTarefas(p), tipo: "tarefa", agenda: TAREFAS, tarefa: t, futura: n > 0, nota: t.feita ? tr("Concluída") : undefined });
    }
    return [...r.values()].sort((a, b) => Number(b.dia) - Number(a.dia) || +a.ini - +b.ini || +b.fim - +a.fim || a.titulo.localeCompare(b.titulo));
  }, [s, chaves, pref, eu, +de, +ate, comAniversario, comTarefas, tarefas]); // eslint-disable-line
  return { itens, carregando: chaves.split(",").some((k) => !s.meses.get(k) || (s.meses.get(k)!.indo && !s.meses.get(k)!.eventos.length)) && !s.erro, erro: s.erro, falhas: s.falhas };
}
const doCss = new Map<string, string>();
/** O nome de uma cor em #rrggbb: serve para escolher a letra que se lê em cima dela. */
function corDoCss(n: string) {
  if (!doCss.has(n)) { const c = document.createElement("canvas").getContext("2d")!; c.fillStyle = "#000001"; c.fillStyle = n; doCss.set(n, c.fillStyle === "#000001" ? "" : c.fillStyle); }
  return doCss.get(n)!;
}

export type Rascunho = Omit<EventoAgenda, "id" | "uid" | "instancia" | "cancelado" | "meu" | "excecao" | "resposta"> & Partial<Pick<EventoAgenda, "id" | "instancia" | "meu" | "excecao" | "resposta">>;
export function novoEvento(ini: Date, fim: Date, diaInteiro: boolean, pref: PrefAgenda, agenda = PRINCIPAL): Rascunho {
  return { agenda, titulo: "", local: "", descricao: "", descricaoHtml: "", esconde: false, link: "", ...quando(ini, fim, diaInteiro), fuso: FUSO_LOCAL, repete: "", cor: "", livre: diaInteiro, privado: false, lembretes: diaInteiro ? pref.lembretesDia : pref.lembretes, convidados: [] };
}
export const quando = (ini: Date, fim: Date, diaInteiro: boolean) => ({ diaInteiro, inicio: diaInteiro ? iso(ini) : ini.toISOString().replace(".000", ""), fim: diaInteiro ? iso(fim) : fim.toISOString().replace(".000", "") });
/** A próxima hora cheia ou meia hora. */
export function proximaHora(d = new Date()) { const m = minutosDe(new Date()); return noDia(d, Math.min(Math.ceil((m + 1) / 30) * 30, 23 * 60)); }

const onde = (x: Pick<EventoAgenda, "agenda" | "id">) => `/agenda/eventos/${encodeURIComponent(x.agenda)}/${encodeURIComponent(x.id)}`;
const alcance = (instancia: string, escopo: Escopo) => `?instancia=${encodeURIComponent(instancia)}&escopo=${escopo}&fuso=${encodeURIComponent(FUSO_LOCAL)}`;
/** `naoAvisados` são os convidados a quem o e-mail não chegou. */
export async function gravarEvento(x: Rascunho, antes?: EventoAgenda, escopo: Escopo = "todas", avisar = false) {
  const corpo = { ...x, fuso: x.fuso || FUSO_LOCAL }, fim = avisar ? "&avisar=1" : "";
  const r = await api<{ agenda: string; id: string; naoAvisados: string[] }>(antes ? "PUT" : "POST", antes ? onde(antes) + alcance(antes.instancia, escopo) + fim : `/agenda/eventos?fuso=${encodeURIComponent(FUSO_LOCAL)}${fim}`, corpo);
  await refazerAgenda();
  return r;
}
export async function excluirEvento(x: EventoAgenda, escopo: Escopo = "todas", avisar = false) {
  const r = await api<{ naoAvisados: string[] }>("DELETE", onde(x) + alcance(x.instancia, escopo) + (avisar ? "&avisar=1" : ""));
  await refazerAgenda();
  return r;
}
export async function responderEvento(x: EventoAgenda, resposta: Resposta, escopo: Escopo = "todas") {
  try { await api("POST", `${onde(x)}/resposta?fuso=${encodeURIComponent(FUSO_LOCAL)}`, { resposta, instancia: x.instancia, escopo }); } finally { await refazerAgenda(); }
}
/** Quando cada pessoa do mesmo servidor está ocupada. Quem não é de lá não vem na resposta. */
export const lerOcupados = (dia: Date, quem: string[], sinal?: AbortSignal) => ler<Record<string, { De: string; Ate: string }[]>>(`/agenda/ocupados?de=${iso(dia)}&ate=${iso(mais(dia, 1))}&fuso=${encodeURIComponent(FUSO_LOCAL)}${quem.map((q) => "&quem=" + encodeURIComponent(q)).join("")}`, sinal);
/** O que mudou interessa a quem foi convidado? */
export function interessa(a: Rascunho, b: Rascunho) {
  const f = (x: Rascunho) => JSON.stringify([x.titulo, x.local, x.descricao, x.descricaoHtml, x.esconde, x.link, ...limites(x).map(Number), x.diaInteiro, x.repete, x.convidados.map((c) => c.email).sort()]);
  return f(a) !== f(b);
}
