import type { CaixaEntrada, Lista, Pasta, Secao } from "./api";
import { marcadorNaBusca, op } from "./consulta";
import { linkRota } from "./util";
import { tr } from "./idioma";

/** Uma lista da tela. As telas comuns têm uma só; a Caixa de entrada pode ter várias. */
export interface Vista {
  id: string; titulo: string; params: string; max: number; vazio: string;
  secao?: Secao; ver?: string; // onde ver a seção inteira
  resto?: boolean; painel?: boolean;
}
export interface Mostrada { v: Vista; lista?: Lista }

const SECOES: Record<string, [string, string, string]> = {
  "importantes-nao-lidas": [tr("Importantes e não lidas"), tr("Parabéns! Você leu todas as mensagens importantes da sua caixa de entrada."), op("está:importante está:não-lida")],
  importantes: [tr("Importantes"), tr("Nenhuma mensagem importante na sua caixa de entrada."), op("está:importante")],
  "nao-lidas": [tr("Não lidas"), tr("Parabéns! Você leu todas as mensagens da sua caixa de entrada."), op("está:não-lida")],
  estrela: [tr("Com estrela"), tr("Nenhuma mensagem com estrela na sua caixa de entrada."), op("está:com-estrela")],
};
export const TIPOS_SECAO = Object.keys(SECOES);
export const nomeSecao = (tipo: string, pastas: Pasta[]) => SECOES[tipo]?.[0] ?? pastas.find((p) => "marcador:" + p.id === tipo)?.nome ?? tr("Marcador removido");
export const usaImportancia = (c: CaixaEntrada) => (c.secoes[c.tipo] ?? []).some((s) => s.tipo.startsWith("importantes"));

export function vistas(visao: string, busca: string, pagina: number, caixa: CaixaEntrada, pastas: Pasta[], por: number): Vista[] {
  const e = encodeURIComponent, simples: Vista = { id: "tudo", titulo: "", params: `visao=${e(visao)}&q=${e(busca)}&pagina=${pagina}&por=${por}`, max: por, vazio: "" };
  if (visao !== "entrada" || busca || caixa.tipo === "padrao") return [simples];
  if (caixa.tipo === "varias") return [{ ...simples, id: "resto", titulo: tr("Caixa de entrada"), vazio: tr("Sua Caixa de entrada está vazia. Tudo em dia!"), resto: true },
    ...caixa.paineis.map((p, i): Vista => ({ id: "painel-" + i, titulo: p.nome || p.busca, params: `visao=todos&q=${e(p.busca)}&por=${caixa.max}`, max: caixa.max, vazio: tr("Nenhuma mensagem corresponde a esta pesquisa."), ver: linkRota("todos", p.busca), painel: true }))];
  const ss = (caixa.secoes[caixa.tipo] ?? []).filter((s) => SECOES[s.tipo] || !pastas.length || pastas.some((p) => "marcador:" + p.id === s.tipo)), tipos = ss.map((s) => s.tipo);
  return [...ss.map((s, i): Vista => ({
    id: s.tipo, titulo: nomeSecao(s.tipo, pastas), params: `visao=entrada&por=${s.max}&secao=${e(s.tipo)}&fora=${e(tipos.slice(0, i).join())}`, max: s.max, secao: s,
    vazio: SECOES[s.tipo]?.[1] ?? tr("Nenhuma mensagem com este marcador na sua caixa de entrada."), ver: SECOES[s.tipo] ? linkRota("todos", op("em:entrada") + " " + SECOES[s.tipo][2]) : "#" + s.tipo.replace(":", "/"),
  })), { ...simples, id: "resto", titulo: tr("Todas as demais"), params: simples.params + `&fora=${e(tipos.join())}`, vazio: tr("Nenhuma outra mensagem na sua caixa de entrada."), resto: true }];
}

const TEXTOS: Record<string, string> = { estrela: op("está:com-estrela"), importante: op("está:importante"), enviados: op("em:enviados"), rascunhos: op("em:rascunhos"), programados: op("em:programados"), spam: op("em:spam"), lixeira: op("em:lixeira") };
/** O que a caixa de pesquisa mostra quando a pessoa abre uma pasta ou um marcador. */
export const textoDaVisao = (visao: string, pastas: Pasta[]) => { const m = pastas.find((p) => "marcador:" + p.id === visao); return TEXTOS[visao] ?? (m ? marcadorNaBusca(m.nome) : ""); };
/** O contrário: a pasta ou o marcador que o texto sozinho representa. */
export const visaoDoTexto = (q: string, pastas: Pasta[]) => Object.keys(TEXTOS).find((v) => TEXTOS[v] === op(q)) ?? pastas.filter((p) => p.papel === "marcador").map((p) => "marcador:" + p.id).find((v) => textoDaVisao(v, pastas) === q);
