import type { Evento, Nova } from "./api";
import { tr } from "./idioma";

// As escolhas ficam no navegador: a permissão é dada a ele, e o som que serve no escritório pode não servir no celular.
const CHAVE = "hmail.avisos";
interface Avisos { notificar: boolean; som: boolean }

export function avisos(): Avisos {
  let g: Partial<Avisos> = {};
  try { g = JSON.parse(localStorage.getItem(CHAVE) ?? "{}"); } catch { /* valor estragado: volta ao padrão */ }
  return { notificar: !!g.notificar && aceitaNotificar() && Notification.permission === "granted", som: !!g.som };
}
export function mudarAvisos(m: Partial<Avisos>) {
  const a = { ...avisos(), ...m };
  localStorage.setItem(CHAVE, JSON.stringify(a));
  return a;
}
/** O Chrome do Android tem Notification, mas não deixa uma página criá-la. */
export const aceitaNotificar = () => window.isSecureContext && "Notification" in window && !/Android/i.test(navigator.userAgent);

let audio: AudioContext | undefined;
const acordar = () => { if (avisos().som) { audio ??= new AudioContext(); audio.resume(); } };
// O navegador só deixa tocar depois que a pessoa mexe na página.
addEventListener("pointerdown", acordar);
addEventListener("keydown", acordar);

/** Duas notas curtas, sem arquivo de som. */
export function tocar() {
  const c = (audio ??= new AudioContext());
  c.resume().then(() => {
    for (const [i, hz] of [880, 1174.7].entries()) {
      const o = c.createOscillator(), v = c.createGain(), t = c.currentTime + 0.02 + i * 0.13;
      o.frequency.value = hz;
      v.gain.setValueAtTime(0, t);
      v.gain.linearRampToValueAtTime(0.16, t + 0.012);
      v.gain.exponentialRampToValueAtTime(0.0008, t + 0.5);
      o.connect(v).connect(c.destination);
      o.start(t); o.stop(t + 0.52);
    }
  }, () => {});
}

/** Com o Hmail em várias abas, só uma delas toca. */
async function primeiraAba(id: number) {
  const vez = () => { if (Number(localStorage.getItem("hmail.tocou")) >= id) return false; localStorage.setItem("hmail.tocou", String(id)); return true; };
  return navigator.locks ? navigator.locks.request("hmail-tocar", vez) : vez();
}

export async function chegou(e: Evento, abrir: (n: Nova) => void) {
  const novas = e.novas ?? [], a = avisos(), total = e.total ?? novas.length;
  if (!novas.length) return;
  if (a.som && await primeiraAba(Math.max(...novas.map((n) => n.id)))) tocar();
  if (!a.notificar || document.hasFocus()) return;
  const mostrar = (titulo: string, body: string, tag: string, ir: () => void) => {
    const n = new Notification(titulo, { body, tag, icon: "/hmail-192.png", silent: a.som });
    n.onclick = () => { window.focus(); ir(); n.close(); };
  };
  if (total > 3) return mostrar(tr`${total} mensagens novas`, novas.map((n) => n.de.nome || n.de.email).join(", ") + "...", "hmail-varias", () => { location.hash = "#entrada"; });
  for (const n of novas) mostrar(n.de.nome || n.de.email || tr("(sem remetente)"), [n.assunto || tr("(sem assunto)"), n.previa].filter(Boolean).join("\n"), "hmail-" + n.id, () => abrir(n));
}
