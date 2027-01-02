import type { PrefAgenda } from "./agenda";
import { idioma, tr, trServidor, type Idioma } from "./idioma";
export interface Pasta { id: number; nome: string; papel: string; cor: string; naoLidas: number; total: number; naLista: Exibir; nasMensagens: boolean; noImap: boolean }
/** Um item do menu lateral aparece sempre, fica em "Mais" ou só aparece quando tem não lidas. */
export type Exibir = "mostrar" | "ocultar" | "naolidas";
export interface Etiqueta { id: number; nome: string; papel: string; cor: string }
export interface Pessoa { nome: string; email: string }
export interface Conversa {
  id: number; assunto: string; previa: string; data: string; naoLida: boolean; estrela: boolean; importante: boolean; anexos: boolean; arquivos: { mensagem: number; nome: string }[]; rascunhos: number;
  quantas: number; participantes: (Pessoa & { naoLida: boolean })[]; para: Pessoa[]; etiquetas: Etiqueta[]; quando?: string;
  /** Só vêm quando cada linha é uma mensagem. */
  respondida?: boolean; encaminhada?: boolean;
}
/** Onde uma mensagem estava antes de uma ação; volta para o servidor no Desfazer. */
export interface Antes { id: number; pastas: number[]; lembrar?: number[] }
export interface Lista { conversas: Conversa[]; total: number; pagina: number; parcial: boolean }
export interface Assinatura { id: string; nome: string; html: string }
export interface Secao { tipo: string; max: number; ocultar: boolean }
export interface CaixaEntrada {
  tipo: "padrao" | "importantes" | "nao-lidas" | "estrela" | "prioritaria" | "varias"; secoes: Record<string, Secao[]>;
  paineis: { nome: string; busca: string }[]; max: number; lugar: "direita" | "acima" | "abaixo";
}
export interface Visual { fundo: string; vinheta: number; desfoque: number }
/** `novosNoFim`: um item novo entra no fim da lista; `feitosNoFim`: os marcados descem. */
export interface PrefNotas { novosNoFim: boolean; feitosNoFim: boolean; compartilhar: boolean; emLista: boolean }
export interface Preferencias {
  visual: Visual;
  densidade: "padrao" | "normal" | "compacta"; leitura: "sem" | "direita" | "abaixo"; caixa: CaixaEntrada;
  agrupar: boolean; nome: string; desfazer: number; responderTodos: boolean; simples: boolean; cheia: boolean;
  assinaturas: Assinatura[]; assinaturaNova: string; assinaturaResposta: string;
  tema: "claro" | "escuro" | "auto"; atalhos: boolean; imagens: boolean; remetentes: Pessoa[]; remetentePadrao: string; responderDoMesmo: boolean;
  idioma: "" | Idioma; pagina: number; enviarArquivar: boolean; marcarLida: number; botoesTexto: boolean; guardarContatos: boolean; ferias: Ferias; lista: Record<string, Exibir>; agenda: PrefAgenda; notas: PrefNotas;
}
/** Resposta automática de férias. As datas são AAAA-MM-DD, no fuso da pessoa. */
export interface Ferias { ativa: boolean; inicio: string; fim: string; assunto: string; html: string; texto: string; simples: boolean; soContatos: boolean; fuso: string }
/** A resposta automática ligada em outro programa: o Hmail só mostra. */
export interface FeriasDeFora { sogo: boolean; inicio: string; fim: string; parcial: boolean; assunto: string; texto: string }
export interface Anexo { id: string; nome: string; tipo: string; tamanho: number }
export interface Composicao {
  ref: string; id: string; de: string; para: Pessoa[]; cc: Pessoa[]; cco: Pessoa[]; assunto: string; html: string; texto: string; simples: boolean; anexos: Anexo[];
  respostaA: string; referencias: string[]; encaminha: string; origem: number;
}
export interface Inicio extends Composicao { cids: Record<string, string> }
export interface Falha { id: string; assunto: string; erro: string; mensagem: number; programada: boolean }
export interface Aparelho { id: string; navegador: string; entrou: string; visto: string; este: boolean }
export interface ChaveAcesso { id: number; nome: string; site: string; criada: string; usada: string | null }
export interface EstadoSeguranca { duasEtapas: boolean; desde: string | null; reservas: number; confiaveis: number; chaves: ChaveAcesso[]; site: string }
/** Para onde vai a cópia do que chega. `atual` é o que está valendo no mailcow. */
export interface Encaminhando { para: string; desde: string }
export interface Encaminhamento { atual: (Encaminhando & { copia: string; semSpam: boolean }) | null; enderecos: string[]; pendente: string; outros: string[]; doSOGo?: boolean; filtros: string[]; mandaEmails: boolean }
export interface Eu { encaminha: Encaminhando | null; duasEtapas: boolean; lembrarProtecao: boolean; email: string; preferencias: Preferencias; avatar: string; seguranca: string; trocaSenha: boolean; recuperaSenha: boolean }
export interface AcoesFiltro { arquivar: boolean; lida: boolean; estrela: boolean; marcador: string; excluir: boolean; nuncaSpam: boolean; encaminhar: string }
export interface Filtro { id: string; busca: string; acoes: AcoesFiltro }
export interface Mensagem {
  id: number; assunto: string; de: Pessoa; para: Pessoa[]; cc: Pessoa[]; data: string; lida: boolean; estrela: boolean; importante: boolean;
  anexos: number; nomes: string[]; rascunho?: string; previa: string; etiquetas: Etiqueta[]; programada?: boolean; quando?: string;
}
export interface Parte { n: number; nome: string; tipo: string; tamanho: number; cid?: string; embutida: boolean }
export interface Corpo { html: string; texto: string; partes: Parte[]; messageId: string }
export interface Contato { id: string; nome: string; emails: string[]; telefones: string[]; empresa: string; cargo: string; notas: string; aniversario: string }
export interface Config { cadastrado: boolean; dominio: string; nome: string; versao: string; pronto: boolean; recuperaSenha: boolean }
export interface Nova { id: number; conversa: number; de: Pessoa; assunto: string; previa: string }
export interface Evento { tipo: "nova" | "mudou" | "sincronizando" | "pronto" | "aplicando" | "aplicado" | "preferencias" | "enviada" | "falha-envio" | "falha-convite" | "agenda" | "notas" | "sair"; novas?: Nova[]; envio?: string; feito?: number; total?: number; erro?: string }

export class ErroApi extends Error {
  name = "ErroApi";
  /** `confirmar`: o servidor só faz isso depois que a pessoa provar de novo quem é. */
  constructor(public status: number, texto: string, public confirmar = false) { super(texto); }
}

let aoSair = () => {};
export function quandoSair(f: () => void) { aoSair = f; }

export async function api<T>(metodo: string, caminho: string, corpo?: unknown, sinal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetch("/api" + caminho, {
      method: metodo, signal: sinal, credentials: "same-origin",
      headers: { "X-Hmail": "1", "Accept-Language": idioma, ...(corpo === undefined ? {} : { "Content-Type": "application/json" }) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
  } catch (e) {
    if (sinal?.aborted) throw e;
    throw new ErroApi(0, tr("Sem conexão. Confira a internet e tente de novo."));
  }
  // Um erro pode vir sem JSON (do proxy, por exemplo). Já um sucesso pela metade é conexão que caiu.
  const j = await r.json().catch((e) => {
    if (sinal?.aborted) throw e;
    if (r.ok) throw new ErroApi(0, tr("Sem conexão. Confira a internet e tente de novo."));
    return null;
  });
  if (!r.ok) {
    if (r.status === 401 && !caminho.startsWith("/login")) aoSair();
    const t: string = j?.erro ?? tr("algo deu errado; tente de novo");
    throw new ErroApi(r.status, trServidor(t).replace(/^./, (x) => x.toUpperCase()), r.headers.has("X-Confirmar"));
  }
  return j as T;
}
export const ler = <T,>(c: string, s?: AbortSignal) => api<T>("GET", c, undefined, s);
