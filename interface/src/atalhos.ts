import { useEffect, useRef } from "react";

type Mapa = Record<string, (() => void) | undefined>;
const pilha: { current: Mapa }[] = [];
let ligados = false, prefixo = "", desde = 0;
export const ligarAtalhos = (v: boolean) => { ligados = v; };

// Como no Gmail: uma tecla só, "g" ou "*" seguidos de outra. Nada disso vale enquanto se digita.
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
  ["Pular para", [["g i", "Caixa de entrada"], ["g s", "Com estrela"], ["g t", "Enviados"], ["g d", "Rascunhos"], ["g p", "Programados"], ["g a", "Todos os e-mails"], ["g c", "Contatos"]]],
  ["Navegação", [["j / k", "Conversa mais antiga / mais recente"], ["o ou Enter", "Abrir a conversa"], ["u", "Voltar para a lista"], ["n / p", "Próxima mensagem / anterior, na conversa"], ["; / :", "Expandir / recolher todas"], ["/", "Pesquisar"]]],
  ["Escrever", [["c", "Escrever"], ["r", "Responder"], ["a", "Responder a todos"], ["f", "Encaminhar"], ["Ctrl Enter", "Enviar"], ["Ctrl Shift c / b", "Cc / Cco"], ["Ctrl k", "Inserir link"], ["Esc", "Salvar e fechar"]]],
  ["Ações", [["x", "Selecionar a conversa"], ["s", "Marcar ou desmarcar a estrela"], ["e", "Arquivar"], ["#", "Excluir"], ["v", "Mover para"], ["!", "Denunciar spam"], ["Shift i / u", "Marcar como lida / não lida"], ["l", "Abrir os marcadores"], ["[ / ]", "Arquivar e ir para a mais antiga / mais recente"], ["z", "Desfazer a última ação"], [".", "Mais ações"]]],
  ["Selecionar", [["* a", "Todas"], ["* n", "Nenhuma"], ["* r", "Lidas"], ["* u", "Não lidas"], ["* s", "Com estrela"], ["* t", "Sem estrela"]]],
  ["Ajuda", [["?", "Abrir esta lista"]]],
];
