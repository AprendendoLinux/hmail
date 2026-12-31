/** A dica de um botão perto da borda passava do limite e fazia aparecer barras de rolagem, que mexiam no
 * botão e a faziam piscar. Aqui ela é puxada para dentro da tela e da área que rola. */
function ajustar(e: Event) {
  const x = (e.target as Element | null)?.closest?.<HTMLElement>("[data-dica]");
  if (!x) return;
  const estilo = getComputedStyle(x, "::after"), largura = parseFloat(estilo.width) + parseFloat(estilo.paddingLeft) * 2;
  if (!largura || estilo.right === "0px") return; // escondida, ou já alinhada pela borda
  let esquerda = 0, direita = document.documentElement.clientWidth;
  for (let p = x.parentElement; p && p !== document.body; p = p.parentElement) {
    if (getComputedStyle(p).overflowX === "visible") continue;
    const r = p.getBoundingClientRect();
    esquerda = Math.max(esquerda, r.left); direita = Math.min(direita, r.left + p.clientLeft + p.clientWidth);
  }
  const r = x.getBoundingClientRect(), meio = r.left + r.width / 2, folga = 4;
  const puxar = Math.max(esquerda + folga - (meio - largura / 2), Math.min(0, direita - folga - (meio + largura / 2)));
  x.style.setProperty("--puxar", `${Math.round(puxar)}px`);
}

export function cuidarDasDicas() {
  addEventListener("pointerover", ajustar, { passive: true });
  addEventListener("focusin", ajustar);
}
