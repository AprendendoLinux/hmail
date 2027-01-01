import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Avisar } from "./Compositor";
import { Botao, Dialogo, Icone, Menu } from "./pecas";
import { tr } from "./idioma";

type Tipo = "caneta" | "marcador" | "realce";
interface Traco { t: Tipo; c: string; e: number; p: number[] }
export interface Desenho { l: number; a: number; grade: string; tracos: Traco[] }
type Uso = Tipo | "selecionar" | "borracha";

const TINTAS: [string, string][] = [["#1f1f1f", tr("Preto")], ["#d93025", tr("Vermelho")], ["#f29900", tr("Laranja")], ["#fbbc04", tr("Amarelo")], ["#188038", tr("Verde")], ["#12a5b5", tr("Turquesa")], ["#1a73e8", tr("Azul")], ["#8430ce", tr("Roxo")], ["#e052a0", tr("Rosa")], ["#7d4e2d", tr("Marrom")], ["#80868b", tr("Cinza")], ["#ffffff", tr("Branco")]];
const TAMANHOS: Record<Tipo, number[]> = { caneta: [2, 3, 5, 8, 12], marcador: [6, 10, 16, 24, 36], realce: [12, 18, 26, 36, 50] };
const FERRAMENTAS: [Uso, string, string][] = [["selecionar", "lasso_select", tr("Selecionar")], ["borracha", "ink_eraser", tr("Borracha")], ["caneta", "ink_pen", tr("Caneta")], ["marcador", "ink_marker", tr("Marcador")], ["realce", "ink_highlighter", tr("Realce")]];
const GRADES: [string, string][] = [["", tr("Nenhuma")], ["quadrados", tr("Quadrados")], ["pontos", tr("Pontos")], ["linhas", tr("Linhas")]];

function pintar(x: CanvasRenderingContext2D, d: Desenho, escolhidos?: Set<Traco>) {
  x.fillStyle = "#fff"; x.fillRect(0, 0, d.l, d.a); x.strokeStyle = x.fillStyle = "#d5dae3"; x.lineWidth = 1;
  if (d.grade === "pontos") { for (let i = 24; i < d.l; i += 24) for (let j = 24; j < d.a; j += 24) x.fillRect(i - 1, j - 1, 2, 2); }
  else if (d.grade) { x.beginPath(); for (let j = 24.5; j < d.a; j += 24) { x.moveTo(0, j); x.lineTo(d.l, j); } if (d.grade === "quadrados") for (let i = 24.5; i < d.l; i += 24) { x.moveTo(i, 0); x.lineTo(i, d.a); } x.stroke(); }
  x.lineCap = x.lineJoin = "round";
  for (const s of d.tracos) {
    const linha = () => { const p = s.p; x.beginPath(); x.moveTo(p[0], p[1]); if (p.length < 4) x.lineTo(p[0] + .1, p[1]); for (let i = 2; i < p.length - 2; i += 2) x.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2); if (p.length >= 4) x.lineTo(p[p.length - 2], p[p.length - 1]); x.stroke(); };
    if (escolhidos?.has(s)) { x.strokeStyle = "#8ab4f8"; x.lineWidth = s.e + 8; linha(); }
    x.globalAlpha = s.t === "realce" ? .4 : 1; x.strokeStyle = s.c; x.lineWidth = s.e; linha(); x.globalAlpha = 1;
  }
}
const longe = (px: number, py: number, a: number, b: number, c: number, d: number) => { const k = Math.max(0, Math.min(1, ((px - a) * (c - a) + (py - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2 || 1))); return Math.hypot(px - a - k * (c - a), py - b - k * (d - b)); };
const toca = (s: Traco, x: number, y: number, r: number) => { for (let i = 0; i < s.p.length; i += 2) if (longe(x, y, s.p[i], s.p[i + 1], s.p[i + 2] ?? s.p[i], s.p[i + 3] ?? s.p[i + 1]) <= r + s.e / 2) return true; return false; };

/** A folha de desenhar, em tela cheia. O desenho é guardado em traços, para continuar outro dia. */
export function NotaDesenho({ inicial, avisar, fechar, salvar }: { inicial?: Desenho; avisar: Avisar; fechar: () => void; salvar: (png: string, d: Desenho) => Promise<unknown> }) {
  const tela = useRef<HTMLCanvasElement>(null), area = useRef<HTMLDivElement>(null), [d, setD] = useState<Desenho>(() => inicial ?? { l: 0, a: 0, grade: "", tracos: [] }), [uso, setUso] = useState<Uso>("caneta"), [indo, setIndo] = useState(false);
  const [jeitos, setJeitos] = useState<Record<Tipo, { c: string; e: number }>>({ caneta: { c: TINTAS[0][0], e: 3 }, marcador: { c: TINTAS[1][0], e: 10 }, realce: { c: TINTAS[3][0], e: 26 } });
  const [antes, setAntes] = useState<Desenho[]>([]), [depois, setDepois] = useState<Desenho[]>([]), [sel, setSel] = useState<Set<Traco>>(new Set()), agora = useRef(d), vez = useRef<{ x: number; y: number; de: Desenho; novo?: Traco; leva?: boolean; laco?: [number, number, number, number] }>(undefined), [laco, setLaco] = useState<[number, number, number, number]>();
  agora.current = d;
  useEffect(() => { const r = area.current!.getBoundingClientRect(); if (!inicial) setD((x) => ({ ...x, l: Math.min(1600, Math.max(280, Math.round(r.width))), a: Math.min(1600, Math.max(280, Math.round(r.height))) })); }, []); // eslint-disable-line
  const fator = Math.min(2, devicePixelRatio || 1);
  useEffect(() => { const c = tela.current!; if (!d.l) return; if (c.width !== d.l * fator || c.height !== d.a * fator) { c.width = d.l * fator; c.height = d.a * fator; } const x = c.getContext("2d")!; x.setTransform(fator, 0, 0, fator, 0, 0); pintar(x, d, sel); }, [d, sel, fator]);
  const firmar = (de: Desenho) => { setAntes((x) => [...x.slice(-60), de]); setDepois([]); };
  const mudar = (x: Partial<Desenho>) => { firmar(d); setSel(new Set()); setD({ ...d, ...x }); };
  const desfazer = () => { const u = antes.at(-1); if (u) { setAntes(antes.slice(0, -1)); setDepois([...depois, d]); setSel(new Set()); setD(u); } }, refazer = () => { const u = depois.at(-1); if (u) { setDepois(depois.slice(0, -1)); setAntes([...antes, d]); setSel(new Set()); setD(u); } };
  const ponto = (e: { clientX: number; clientY: number }) => { const r = tela.current!.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * d.l / r.width * 10) / 10, Math.round((e.clientY - r.top) * d.a / r.height * 10) / 10]; };
  const apaga = (x: number, y: number) => setD((v) => { const t = v.tracos.filter((s) => !toca(s, x, y, 8)); return t.length === v.tracos.length ? v : { ...v, tracos: t }; });
  const desce = (e: PointerEvent) => {
    if (e.button || vez.current) return; e.preventDefault(); tela.current!.setPointerCapture(e.pointerId); const [x, y] = ponto(e); vez.current = { x, y, de: d };
    if (uso === "borracha") return apaga(x, y);
    if (uso === "selecionar") { const s = [...d.tracos].reverse().find((v) => toca(v, x, y, 8)); if (s) { vez.current.leva = true; if (!sel.has(s)) setSel(new Set([s])); } else { setSel(new Set()); vez.current.laco = [x, y, x, y]; } return; }
    const novo: Traco = { t: uso, ...jeitos[uso], p: [x, y] }; vez.current.novo = novo; setD({ ...d, tracos: [...d.tracos, novo] });
  };
  const move = (e: PointerEvent) => {
    const v = vez.current; if (!v) return; const [x, y] = ponto(e);
    if (v.novo) { const n: Traco = { ...v.novo, p: [...v.novo.p] }; for (const z of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) n.p.push(...ponto(z)); if (n.p.length === v.novo.p.length) n.p.push(x, y); setD({ ...v.de, tracos: [...v.de.tracos, n] }); v.novo = n; }
    else if (uso === "borracha") apaga(x, y);
    else if (v.leva) { const dx = x - v.x, dy = y - v.y; v.x = x; v.y = y; const novos = new Map([...sel].map((s) => [s, { ...s, p: s.p.map((q, i) => q + (i % 2 ? dy : dx)) }])); setD((w) => ({ ...w, tracos: w.tracos.map((s) => novos.get(s) ?? s) })); setSel(new Set(novos.values())); }
    else if (v.laco) { v.laco = [v.x, v.y, x, y]; setLaco(v.laco); }
  };
  const sobe = () => {
    const v = vez.current; if (!v) return; vez.current = undefined;
    if (v.laco) { const [a, b, c, e] = v.laco, [x1, x2, y1, y2] = [Math.min(a, c), Math.max(a, c), Math.min(b, e), Math.max(b, e)]; setLaco(undefined); setSel(new Set(d.tracos.filter((s) => s.p.some((q, i) => i % 2 === 0 && q >= x1 && q <= x2 && s.p[i + 1] >= y1 && s.p[i + 1] <= y2)))); }
    else setTimeout(() => { if (agora.current !== v.de && agora.current.tracos !== v.de.tracos) firmar(v.de); });
  };
  const voltar = async () => {
    if (!d.tracos.length && !inicial || d === inicial) return fechar();
    setIndo(true);
    const c = document.createElement("canvas"), k = Math.min(2, 2400 / Math.max(d.l, d.a)); c.width = Math.round(d.l * k); c.height = Math.round(d.a * k); const x = c.getContext("2d")!; x.scale(k, k); pintar(x, d);
    try { await salvar(c.toDataURL("image/png").split(",")[1], d); fechar(); } catch (e) { avisar((e as Error).message); setIndo(false); }
  };
  const tirarSel = () => { if (sel.size) mudar({ tracos: d.tracos.filter((s) => !sel.has(s)) }); };
  return (
    <Dialogo firme titulo={tr("Desenho")} fechar={voltar} classe="nt-desenho">
      <div className="nt-folha" onKeyDown={(e) => { const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(); if (c && k === "z") { e.preventDefault(); if (e.shiftKey) refazer(); else desfazer(); } else if (c && k === "y") { e.preventDefault(); refazer(); } else if (k === "delete" || k === "backspace") { e.preventDefault(); tirarSel(); } }}>
        <div className="nt-tintas" role="toolbar" aria-label={tr("Ferramentas de desenho")}>
          <Botao n="arrow_back" dica={tr("Voltar")} desligado={indo} onClick={voltar} />
          {FERRAMENTAS.map(([k, i, t]) => <span key={k} className={"nt-tinta" + (uso === k ? " ativa" : "")}><button type="button" className="redondo" aria-pressed={uso === k} aria-label={t} data-dica={t} onClick={() => { setUso(k); if (k !== "selecionar") setSel(new Set()); }}><Icone n={i} /></button>{k in jeitos && <Menu solto botao={(abrir) => <button type="button" className="nt-seta" style={{ borderBottomColor: jeitos[k as Tipo].c }} aria-label={tr`Cor e tamanho: ${t}`} data-dica={tr("Cor e tamanho")} onClick={() => { setUso(k); abrir(); }}><Icone n="arrow_drop_down" t={16} /></button>}>{() => { const j = jeitos[k as Tipo], por = (x: Partial<typeof j>) => setJeitos({ ...jeitos, [k]: { ...j, ...x } }); return <div className="nt-jeito"><div role="radiogroup" aria-label={tr("Cor")}>{TINTAS.map(([c, n]) => <button key={c} type="button" role="radio" aria-checked={j.c === c} aria-label={n} data-dica={n} style={{ background: c }} onClick={() => por({ c })} />)}</div><div role="radiogroup" aria-label={tr("Tamanho")}>{TAMANHOS[k as Tipo].map((e, i) => <button key={e} type="button" role="radio" aria-checked={j.e === e} aria-label={tr`Tamanho ${i + 1}`} onClick={() => por({ e })}><i style={{ width: 4 + i * 5, height: 4 + i * 5 }} /></button>)}</div></div>; }}</Menu>}</span>)}
          <Menu solto botao={(abrir) => <Botao n="grid_on" dica={tr("Grade")} className={d.grade ? "aberto" : ""} onClick={abrir} />}>{(f) => <>{GRADES.map(([k, t]) => <button key={k} type="button" role="menuitemradio" aria-checked={d.grade === k} className="menu-item opcao-lista" onClick={() => { f(); mudar({ grade: k }); }}>{d.grade === k ? <Icone n="check" t={18} /> : <span />}{t}</button>)}</>}</Menu>
          <span className="empurra" />
          {sel.size > 0 && <Botao n="delete" dica={tr("Excluir o que está selecionado")} onClick={tirarSel} />}
          <Botao n="undo" dica={tr("Desfazer")} desligado={!antes.length} onClick={desfazer} /><Botao n="redo" dica={tr("Refazer")} desligado={!depois.length} onClick={refazer} />
          <Menu solto alinhar="direita" botao={(abrir) => <Botao n="more_vert" dica={tr("Mais")} onClick={abrir} />}>{(f) => <><button type="button" role="menuitem" className="menu-item" disabled={!d.tracos.length} onClick={() => { f(); mudar({ tracos: [] }); }}>{tr("Limpar página")}</button><button type="button" role="menuitem" className="menu-item" onClick={() => { f(); const a = document.createElement("a"); setSel(new Set()); const c = document.createElement("canvas"); c.width = d.l; c.height = d.a; pintar(c.getContext("2d")!, d); a.href = c.toDataURL("image/png"); a.download = tr("desenho") + ".png"; a.click(); }}>{tr("Exportar imagem")}</button></>}</Menu>
        </div>
        <div className="nt-papel" ref={area}>{d.l > 0 && <div style={{ aspectRatio: `${d.l} / ${d.a}`, width: d.l }}><canvas ref={tela} className={"nt-uso-" + uso} aria-label={tr("Folha de desenho")} tabIndex={0} onPointerDown={desce} onPointerMove={move} onPointerUp={sobe} onPointerCancel={sobe} />{laco && <i className="nt-laco" style={{ left: `${Math.min(laco[0], laco[2]) / d.l * 100}%`, top: `${Math.min(laco[1], laco[3]) / d.a * 100}%`, width: `${Math.abs(laco[2] - laco[0]) / d.l * 100}%`, height: `${Math.abs(laco[3] - laco[1]) / d.a * 100}%` }} />}</div>}</div>
      </div>
    </Dialogo>
  );
}
