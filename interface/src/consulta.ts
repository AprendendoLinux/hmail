import { alemao, ingles, tr } from "./idioma";
/** Converte entre os campos da busca avançada e o texto da busca ("de:ana tem:anexo"). */
export interface Campos { de: string; para: string; assunto: string; palavras: string; sem: string; anexo: boolean; tamOp: "maior" | "menor"; tam: string; tamUn: "M" | "K"; onde: string; periodo: string; data: string }
export const vazios: Campos = { de: "", para: "", assunto: "", palavras: "", sem: "", anexo: false, tamOp: "maior", tam: "", tamUn: "M", onde: "", periodo: "7", data: "" };

// Os operadores nas duas línguas. O servidor aceita qualquer um; a tela escreve na língua da pessoa.
const OPERADORES = [["de", "from"], ["para", "to"], ["assunto", "subject"], ["tem", "has"], ["em", "in"], ["está", "is"], ["marcador", "label"], ["maior", "larger"], ["menor", "smaller"], ["depois", "after"], ["antes", "before"],
  ["mais_antigo_que", "older_than"], ["mais_novo_que", "newer_than"], ["cco", "bcc"], ["arquivo", "filename"]];
const VALORES = [["entrada", "inbox"], ["enviados", "sent"], ["rascunhos", "drafts"], ["programados", "scheduled"], ["lixeira", "trash"], ["qualquer-lugar", "anywhere"], ["não-lida", "unread"], ["lida", "read"], ["com-estrela", "starred"], ["importante", "important"],
  ["anexo", "attachment"], ["documento", "document"], ["planilha", "spreadsheet"], ["apresentação", "presentation"], ["imagem", "image"], ["vídeo", "video"], ["mim", "me"]];
const a = (ingles || alemao) ? 0 : 1, noOutro = (t: string[][]) => new Map(t.map((x) => [x[a], x[1 - a]])), opDe = noOutro(OPERADORES), valorDe = noOutro(VALORES);
/** Passa operadores ("tem:anexo está:não-lida") para a língua da tela, sem mexer em nomes de pessoas e de marcadores. */
export const op = (q: string) => q.split(" ").map((t) => { const i = t.indexOf(":"), k = t.slice(0, i), v = t.slice(i + 1); return i < 1 ? t : `${opDe.get(k) ?? k}:${/^(tem|has|em|in|está|is|de|from|para|to)$/.test(k) ? valorDe.get(v) ?? v : v}`; }).join(" ");

/** Separa os termos do nível de fora, respeitando aspas e parênteses. */
function termos(q: string): string[] {
  const r: string[] = [];
  let atual = "", nivel = 0, aspas = false;
  for (const c of q) {
    if (c === '"') aspas = !aspas;
    else if (!aspas && (c === "(" || c === "{")) nivel++;
    else if (!aspas && (c === ")" || c === "}")) nivel = Math.max(0, nivel - 1);
    if (/\s/.test(c) && !aspas && !nivel) { if (atual) r.push(atual); atual = ""; } else atual += c;
  }
  if (atual) r.push(atual);
  return r;
}
const temOu = (q: string) => termos(q).some((t) => t === "OR" || t === "OU" || t === "|");
const abrir = (v: string) => (/^[({].*[)}]$/s.test(v) && termos(v.slice(1, -1)).length ? v.slice(1, -1) : v);
const nomes: Record<string, "de" | "para" | "assunto"> = { de: "de", from: "de", para: "para", to: "para", assunto: "assunto", subject: "assunto" };

export function lerConsulta(q: string): Campos {
  const c = { ...vazios };
  if (temOu(q)) return { ...c, palavras: q.trim() };
  const resto: string[] = [], sem: string[] = [];
  for (const t of termos(q)) {
    const m = t.match(/^([\p{L}_]+):(.+)$/su), k = m?.[1].toLowerCase() ?? "", v = m?.[2] ?? "";
    const campo = nomes[k];
    if (campo && !c[campo] && !v.startsWith("{")) c[campo] = abrir(v);
    else if (/^(tem:anexo|has:attachment)$/i.test(t)) c.anexo = true;
    else if (/^(maior|larger|menor|smaller):\d+[mk]$/i.test(t) && !c.tam) { c.tamOp = /^(maior|larger)$/.test(k) ? "maior" : "menor"; c.tam = v.slice(0, -1); c.tamUn = v.slice(-1).toUpperCase() as "M" | "K"; }
    else if (/^(em|in|está|is|marcador|label)$/.test(k) && !c.onde) c.onde = /^(marcador|label)$/.test(k) ? op(k + ":") + v : op(t);
    else if (/^-\{.*\}$/s.test(t)) sem.push(t.slice(2, -1));
    else if (/^-[^-({]/.test(t) && !/^-[\p{L}_]+:/u.test(t)) sem.push(t.slice(1));
    else resto.push(t);
  }
  return { ...c, palavras: resto.join(" "), sem: sem.join(" ") };
}

export function montarConsulta(c: Campos): string {
  const r: string[] = [];
  for (const k of ["de", "para", "assunto"] as const) {
    const v = c[k].trim();
    if (v) r.push(`${op(k + ":")}${termos(v).length > 1 || /[:(){}]/.test(v.replace(/"[^"]*"/g, "")) ? `(${v})` : v}`);
  }
  const p = c.palavras.trim();
  const sem = termos(c.sem.trim());
  if (sem.length) r.push(sem.length > 1 ? `-{${sem.join(" ")}}` : "-" + sem[0]);
  if (c.tam.trim() && Number(c.tam) > 0) r.push(`${op(c.tamOp + ":")}${Math.round(Number(c.tam))}${c.tamUn}`);
  if (c.anexo) r.push(op("tem:anexo"));
  if (c.onde) r.push(c.onde);
  if (c.data) {
    const d = (dias: number) => { const x = new Date(c.data + "T12:00"); x.setDate(x.getDate() + dias); return `${x.getFullYear()}/${x.getMonth() + 1}/${x.getDate()}`; };
    r.push(op("depois:") + d(-Number(c.periodo)), op("antes:") + d(Number(c.periodo) + 1));
  }
  if (p) r.splice(["de", "para", "assunto"].filter((k) => c[k as "de"].trim()).length, 0, r.length && temOu(p) ? `(${p})` : p);
  return r.join(" ");
}

export const marcadorNaBusca = (nome: string) => { const n = nome.toLowerCase().replace(/[\s/]/g, "-"); return op("marcador:") + (/["(){}|]/.test(n) ? `"${n.replace(/"/g, "")}"` : n); };
/** Buscas que pedem spam ou lixeira também leem e agem lá. */
export const incluiDescarte = (q: string) => /(^|[\s({-])(em|in|marcador|label):[({]?"?(lixeira|trash|spam|junk|qualquer-?lugar|anywhere)(?=["\s)}]|$)/i.test(q);

/** Filtros que aparecem embaixo da pesquisa enquanto a pessoa digita. */
export const RAPIDOS: [string, string][] = [[op("tem:anexo"), tr("Com anexo")], [op("mais_novo_que:7d"), tr("Últimos 7 dias")], [op("de:mim"), tr("Enviadas por mim")]];
export const temTermo = (q: string, t: string) => termos(q).includes(t);
const agrupar = (q: string) => (temOu(q) ? `(${q})` : q);
/** Põe o termo antes do resto, para a pessoa continuar digitando de onde parou. */
export const alternarTermo = (q: string, t: string) => (temTermo(q, t) ? termos(q).filter((x) => x !== t).join(" ") : `${t} ${agrupar(q)}`);

const formas = {
  de: /^(de|from):/i, para: /^(para|to):/i, anexo: /^(tem|has):(anexos?|attachment|pdf|documento?|document|planilha|spreadsheet|apresenta[cç][aã]o|presentation|imagem|image|zip|compactado|v[ií]deo)$/i,
  data: /^(depois|after|newer|antes|before|older|mais_antigo_que|older_than|mais_novo_que|newer_than):/i, lida: /^(está|esta|é|is):(não-lida|nao-lida|unread)$/i,
};
export type Refino = keyof typeof formas;
/** Os termos daquele tipo que já estão na pesquisa. */
export const refinos = (q: string, r: Refino) => (temOu(q) ? [] : termos(q).filter((t) => formas[r].test(t)));
/** Troca os termos daquele tipo pelo novo; vazio tira. */
export function refinar(q: string, r: Refino, novo: string) {
  const resto = temOu(q) ? `(${q})` : termos(q).filter((t) => !formas[r].test(t)).join(" ");
  return `${resto} ${novo}`.trim();
}
/** "de:(a@x.com OR b@y.com)" → os dois endereços. */
export const valores = (ts: string[]) => ts.flatMap((t) => termos(abrir(t.slice(t.indexOf(":") + 1))).filter((x) => x !== "OR" && x !== "OU"));
export const comValores = (campo: string, vs: string[]) => (vs.length ? `${op(campo + ":")}${vs.length > 1 ? `(${vs.join(" OR ")})` : vs[0]}` : "");

/** Separa o que a pessoa escreveu livremente dos operadores, e o operador que ela está digitando no fim. */
export function partes(q: string) {
  const ts = termos(q), ult = /\s$/.test(q) ? undefined : ts.at(-1)?.match(/^([\p{L}_]+):([^({]*)$/u);
  const aberto = ult && { campo: ult[1].toLowerCase(), valor: ult[2].replace(/"/g, ""), antes: ts.slice(0, -1) };
  const ehOperador = (t: string) => /^-?[\p{L}_]+:/u.test(t) && !/^-?https?:/i.test(t);
  return { aberto, operadores: ts.filter(ehOperador), livres: ts.filter((t) => !ehOperador(t) && !/^(OR|OU|AND|\||-.*)$/.test(t)).map((t) => t.replace(/["(){}]/g, "")).filter(Boolean) };
}
/** O que cada operador aceita, para completar enquanto a pessoa digita. */
export const COMPLETAR: Record<string, [string, string][]> = {
  em: [["entrada", tr("Caixa de entrada")], ["enviados", tr("Enviados")], ["rascunhos", tr("Rascunhos")], ["programados", tr("Programados")], ["spam", tr("Spam")], ["lixeira", tr("Lixeira")], ["qualquer-lugar", tr("Todos os e-mails, com spam e lixeira")]],
  está: [["não-lida", tr("Não lidas")], ["lida", tr("Lidas")], ["com-estrela", tr("Com estrela")], ["importante", tr("Importantes")]],
  tem: [["anexo", tr("Com anexo")], ["pdf", tr("PDFs")], ["documento", tr("Documentos")], ["planilha", tr("Planilhas")], ["apresentação", tr("Apresentações")], ["imagem", tr("Imagens")], ["vídeo", tr("Vídeos")], ["zip", tr("Arquivos compactados")]],
};
export const IGUAIS: Record<string, string> = { in: "em", is: "está", esta: "está", é: "está", has: "tem", label: "marcador", from: "de", to: "para", cco: "cco", bcc: "cco", cc: "cc" };
