import { useState, type PointerEvent } from "react";
import { tr } from "./idioma";

const MENOR = 25, MAIOR = 75;
/** A barra entre a lista e o painel de leitura. Arrastar muda o tamanho; dois cliques voltam ao normal. */
export function Divisoria({ lado }: { lado: "direita" | "abaixo" }) {
  const chave = "hmail.divisao." + lado, normal = lado === "direita" ? 42 : 50;
  const [v, setV] = useState(() => Number(localStorage.getItem(chave)) || normal);
  const por = (n: number) => { const x = Math.round(Math.max(MENOR, Math.min(MAIOR, n)) * 10) / 10; setV(x); localStorage.setItem(chave, String(x)); };
  const arrastar = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget, r = el.parentElement!.getBoundingClientRect();
    el.setPointerCapture(e.pointerId); // o conteúdo do e-mail é outra página: sem isso, ele engoliria o mouse
    const anda = (m: globalThis.PointerEvent) => por(lado === "direita" ? (m.clientX - r.left) / r.width * 100 : (m.clientY - r.top) / r.height * 100);
    const solta = () => { el.removeEventListener("pointermove", anda); el.removeEventListener("pointerup", solta); el.removeEventListener("pointercancel", solta); };
    el.addEventListener("pointermove", anda); el.addEventListener("pointerup", solta); el.addEventListener("pointercancel", solta);
  };
  const teclas: Record<string, number> = lado === "direita" ? { ArrowLeft: -3, ArrowRight: 3 } : { ArrowUp: -3, ArrowDown: 3 };
  return <><style>{`.painel{--divisao:${v}%}`}</style><div className="divisoria" role="separator" tabIndex={0} aria-label={tr("Tamanho do painel de leitura")} aria-orientation={lado === "direita" ? "vertical" : "horizontal"} aria-valuenow={Math.round(v)} aria-valuemin={MENOR} aria-valuemax={MAIOR}
    onPointerDown={arrastar} onDoubleClick={() => por(normal)} onKeyDown={(e) => { const n = teclas[e.key]; if (n) { e.preventDefault(); e.stopPropagation(); por(v + n); } }} /></>;
}
