import type { PointerEvent } from "react";

/** Destinos que valem para quem é arrastado (ou movido) da lista aberta. */
export function aceita(visao: string, destino: string) {
  if (!destino || destino === visao || destino === "mais") return false;
  if (visao === "rascunhos" || visao === "programados") return destino === "lixeira";
  if (destino === "estrela") return visao !== "lixeira" && visao !== "spam";
  if (destino === "spam") return visao !== "lixeira" && visao !== "enviados";
  return true;
}
/** Da entrada, de um marcador, do spam e da lixeira, move. Das outras listas não há de onde tirar: só marca. */
export const movendo = (visao: string, destino: string) =>
  destino !== "estrela" && (destino === "lixeira" || destino === "spam" || ["entrada", "lixeira", "spam"].includes(visao) || visao.startsWith("marcador:"));

/**
 * Arrastar conversas para o menu lateral. Um lugar aceita se tiver
 * data-solta="lixeira" (ou "marcador:12"...) e data-nome. Só com o mouse: no celular, o dedo rola a lista.
 */
interface Arrasto { aceita: (destino: string) => boolean; texto: (destino: string) => string; comecou: () => void; acabou: (destino: string) => void }

const FOLGA = 6, BORDA = 44;

export function arrastar(e: PointerEvent<HTMLElement>, o: Arrasto) {
  if (e.button !== 0 || e.pointerType !== "mouse" || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const x0 = e.clientX, y0 = e.clientY;
  let x = x0, y = y0, quadro = 0, desde = 0, destino = "", sobre: HTMLElement | null = null;
  let veu: HTMLElement | undefined, placa: HTMLElement, dica: HTMLElement;

  const comecar = () => {
    // O véu recebe o mouse no lugar da página: nada acende por baixo e o texto não é selecionado.
    veu = document.createElement("div");
    veu.className = "arrasto";
    veu.innerHTML = "<div class=\"arrasto-placa\"><svg width=\"20\" height=\"20\" viewBox=\"0 -960 960 960\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M160-160q-33 0-56.5-23.500T80-240v-480q0-33 23.500-56.5T160-800h640q33 0 56.5 23.500T880-720v480q0 33-23.500 56.5T800-160H160Zm320-280L160-640v400h640v-400L480-440Zm0-80 320-200H160l320 200ZM160-640v-80 480-400Z\"/></svg><span></span></div><div class=\"arrasto-dica\" hidden></div>";
    [placa, dica] = [...veu.children] as HTMLElement[];
    document.body.append(veu);
    getSelection()?.removeAllRanges();
    o.comecou();
  };
  const apontar = () => {
    const baixo = document.elementsFromPoint(x, y).find((n) => !veu!.contains(n)), el = baixo?.closest<HTMLElement>("[data-solta]") ?? null;
    if (el !== sobre) {
      sobre?.classList.remove("alvo-arrasto");
      sobre = el;
      desde = performance.now();
      destino = el && o.aceita(el.dataset.solta!) ? el.dataset.solta! : "";
      if (destino) el!.classList.add("alvo-arrasto");
    }
    // Parado sobre um marcador recolhido, abre os submarcadores; sobre "Mais", o resto da lista.
    if (sobre && performance.now() - desde > 700) { desde = Infinity; (sobre.matches("[data-solta=mais][aria-expanded=false]") ? sobre : sobre.querySelector<HTMLElement>(".seta:not(.aberta)"))?.click(); }
    placa.querySelector("span")!.textContent = o.texto(destino);
    placa.style.translate = `${Math.min(x + 6, innerWidth - placa.offsetWidth - 8)}px ${Math.min(y + 14, innerHeight - placa.offsetHeight - 8)}px`;
    veu!.classList.toggle("nao-aceita", !destino && !!baixo?.closest(".lateral .item"));
    dica.hidden = !destino;
    if (destino) {
      const r = sobre!.getBoundingClientRect();
      dica.textContent = sobre!.dataset.nome ?? "";
      dica.style.translate = `${r.right}px ${r.top + r.height / 2 - 12}px`;
    }
  };
  const rodar = () => {
    // Perto da borda, o menu lateral rola sozinho.
    const menu = document.querySelector<HTMLElement>(".lateral"), r = menu?.getBoundingClientRect();
    if (menu && r && x >= r.left && x <= r.right && y > r.top - BORDA && y < r.bottom + BORDA) menu.scrollTop += y < r.top + BORDA ? -8 : y > r.bottom - BORDA ? 8 : 0;
    apontar();
    quadro = requestAnimationFrame(rodar);
  };
  const mexeu = (m: globalThis.PointerEvent) => {
    if (m.buttons === 0) return parar(false); // soltou fora da janela
    [x, y] = [m.clientX, m.clientY];
    if (!veu && Math.hypot(x - x0, y - y0) > FOLGA) { comecar(); rodar(); } else if (veu) apontar();
  };
  const parar = (vale: boolean) => {
    removeEventListener("pointermove", mexeu); removeEventListener("pointerup", soltou); removeEventListener("pointercancel", desistiu); removeEventListener("blur", desistiu); removeEventListener("keydown", tecla, true);
    cancelAnimationFrame(quadro);
    if (!veu) return;
    if (vale) apontar();
    sobre?.classList.remove("alvo-arrasto");
    veu.remove();
    o.acabou(vale ? destino : "");
  };
  const soltou = (m: globalThis.PointerEvent) => { [x, y] = [m.clientX, m.clientY]; parar(true); };
  const desistiu = () => parar(false);
  const tecla = (k: KeyboardEvent) => { if (veu && k.key === "Escape") { k.preventDefault(); k.stopPropagation(); parar(false); } };
  addEventListener("pointermove", mexeu); addEventListener("pointerup", soltou); addEventListener("pointercancel", desistiu); addEventListener("blur", desistiu); addEventListener("keydown", tecla, true);
}
