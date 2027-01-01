/** As dicas dos botões ficam numa caixa só, na camada mais alta da página. Desenhadas dentro do botão, elas
 * esticavam a caixa em que ele está e faziam aparecer barras de rolagem. */
const FOLGA = 4, ESPERA = 450;
let caixa: HTMLElement | undefined, dono: HTMLElement | undefined, espera: ReturnType<typeof setTimeout> | undefined, confere: ReturnType<typeof setInterval> | undefined;

function sumir() {
  clearTimeout(espera); clearInterval(confere); dono = undefined;
  if (caixa?.matches(":popover-open")) caixa.hidePopover();
}

function mostrar() {
  const texto = dono?.isConnected && dono.dataset.dica;
  if (!texto) return sumir();
  if (!caixa) { caixa = document.createElement("div"); caixa.className = "dica"; caixa.popover = "manual"; caixa.setAttribute("aria-hidden", "true"); document.body.append(caixa); }
  caixa.textContent = texto;
  if (!caixa.matches(":popover-open")) caixa.showPopover();
  const b = dono!.getBoundingClientRect(), c = caixa.getBoundingClientRect(), { clientWidth: l, clientHeight: a } = document.documentElement;
  // Nas barras do pé da janela a dica fica em cima, para não cobrir o que vem depois.
  const emCima = b.bottom + FOLGA + c.height > a - FOLGA || !!dono!.closest(".barra-formatar, .compositor footer, .temas-pe") && b.top > c.height + FOLGA;
  caixa.style.left = Math.round(Math.max(FOLGA, Math.min(l - c.width - FOLGA, b.left + b.width / 2 - c.width / 2))) + "px";
  caixa.style.top = Math.round(emCima ? b.top - FOLGA - c.height : b.bottom + FOLGA) + "px";
}

function chegar(e: Event) {
  if ((e as PointerEvent).pointerType === "touch") return;
  const x = (e.target as Element | null)?.closest?.<HTMLElement>("[data-dica]") ?? undefined;
  if (x === dono || e.type === "focusin" && !x?.matches(":focus-visible")) return;
  sumir();
  if (!x) return;
  dono = x;
  espera = setTimeout(() => { mostrar(); confere = setInterval(mostrar, 250); }, ESPERA); // o botão pode sair da tela, ou mudar de nome
}

export function cuidarDasDicas() {
  if (!("popover" in HTMLElement.prototype)) return; // sem dicas: o nome do botão continua para os leitores de tela
  addEventListener("pointerover", chegar, { passive: true });
  addEventListener("focusin", chegar);
  document.addEventListener("pointerleave", sumir);
  for (const t of ["pointerdown", "keydown", "scroll", "wheel", "blur"]) addEventListener(t, sumir, { capture: true, passive: true });
}
