import { useEffect, useRef } from "react";
import { tr } from "./idioma";

type Mapa = Record<string, (() => void) | undefined>;
const pilha: { current: Mapa }[] = [];
let ligados = false, prefixo = "", desde = 0;
export const ligarAtalhos = (v: boolean) => { ligados = v; };

// Uma tecla só, "g" ou "*" seguidos de outra. Nada disso vale enquanto se digita.
document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  const alvo = e.target as HTMLElement;
  if (alvo.closest?.("input, textarea, select, [contenteditable], .menu-caixa, .compositor") || document.querySelector("dialog[open], .menu-caixa")) return;
  if (e.key === "Enter" && alvo.closest?.("button, a")) return;
  let k = e.key.length > 1 ? e.key : e.shiftKey ? e.key.toUpperCase() : e.key.toLowerCase();
  if (k === "Shift") return;
  if (prefixo && Date.now() - desde < 1500) k = prefixo + " " + k;
  else if (ligados && (k === "g" || k === "*")) { prefixo = k; desde = Date.now(); return; }
  prefixo = "";
  if (!ligados && k !== "?") return;
  for (let i = pilha.length - 1; i >= 0; i--) {
    const f = pilha[i].current[k];
    if (f) { e.preventDefault(); f(); return; }
  }
});

export function useAtalhos(mapa: Mapa) {
  const r = useRef(mapa);
  r.current = mapa;
  useEffect(() => { pilha.push(r); return () => { pilha.splice(pilha.indexOf(r), 1); }; }, []);
}
/** Aperta o botão visível com esse rótulo, para as teclas que só abrem um menu. */
export const apertar = (rotulo: string) => [...document.querySelectorAll<HTMLElement>(`button[aria-label="${rotulo}"]`)].find((b) => b.offsetParent)?.click();

export const LISTA: [string, [string, string][]][] = [
  [tr("Pular para"), [["g i", tr("Caixa de entrada")], ["g s", tr("Com estrela")], ["g t", tr("Enviados")], ["g d", tr("Rascunhos")], ["g p", tr("Programados")], ["g a", tr("Todos os e-mails")], ["g c", tr("Contatos")], ["g l", tr("Agenda")]]],
  [tr("Navegação"), [["j / k", tr("Conversa mais antiga / mais recente")], [tr("o ou Enter"), tr("Abrir a conversa")], ["u", tr("Voltar para a lista")], ["n / p", tr("Próxima mensagem / anterior, na conversa")], ["; / :", tr("Expandir / recolher todas")], ["/", tr("Pesquisar")]]],
  [tr("Escrever"), [["c", tr("Escrever")], ["r", tr("Responder")], ["a", tr("Responder a todos")], ["f", tr("Encaminhar")], [tr("Ctrl Enter"), tr("Enviar")], [tr("Ctrl Shift c / b"), tr("Cc / Cco")], [tr("Ctrl k"), tr("Inserir link")], ["Esc", tr("Salvar e fechar")]]],
  [tr("Ações"), [["x", tr("Selecionar a conversa")], ["s", tr("Marcar ou desmarcar a estrela")], ["e", tr("Arquivar")], ["#", tr("Excluir")], ["v", tr("Mover para")], ["!", tr("Denunciar spam")], [tr("Shift i / u"), tr("Marcar como lida / não lida")], ["l", tr("Abrir os marcadores")], ["[ / ]", tr("Arquivar e ir para a mais antiga / mais recente")], ["z", tr("Desfazer a última ação")], [".", tr("Mais ações")]]],
  [tr("Selecionar"), [["* a", tr("Todas")], ["* n", tr("Nenhuma")], ["* r", tr("Lidas")], ["* u", tr("Não lidas")], ["* s", tr("Com estrela")], ["* t", tr("Sem estrela")]]],
  [tr("Na agenda"), [["c", tr("Criar evento")], ["t", tr("Ir para hoje")], ["j / k", tr("Período seguinte / anterior")], ["d / x / w", tr("Dia / 4 dias / Semana")], ["m / y / a", tr("Mês / Ano / Programação")]]],
  [tr("Nas tarefas"), [[tr("↑ / ↓"), tr("Tarefa de cima / de baixo")], [tr("Espaço"), tr("Marcar como concluída")], ["Enter", tr("Editar")], [tr("Ctrl ] / ["), tr("Recuar / tirar o recuo")], [tr("Ctrl Alt Enter"), tr("Adicionar uma subtarefa")], [tr("Ctrl ↑ / ↓"), tr("Mover para cima / para baixo")], [tr("Ctrl Shift ↑ / ↓"), tr("Mover para o início / para o fim")], ["s", tr("Marcar ou desmarcar a estrela")], [tr(". ou v"), tr("Mais ações")], [tr("Ctrl p"), tr("Imprimir lista")], [tr("Ctrl z"), tr("Desfazer a última ação")]]],
  [tr("Nas notas"), [["c / l", tr("Criar nota / lista")], ["j / k", tr("Nota seguinte / anterior")], [tr("Shift j / k"), tr("Mover a nota")], ["Enter", tr("Abrir a nota")], ["f / e / #", tr("Fixar / arquivar / excluir")], ["x", tr("Selecionar nota")], [tr("Ctrl a"), tr("Selecionar todas")], [tr("Ctrl g"), tr("Grade ou lista")], [tr("Ctrl ] / ["), tr("Recuar / tirar o recuo do item")], [tr("Ctrl Shift 8"), tr("Mostrar caixas de seleção")], [tr("Esc ou Ctrl Enter"), tr("Fechar a nota")]]],
  [tr("Ajuda"), [["?", tr("Abrir esta lista")]]],
];
