import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as Ponteiro } from "react";
import { entre, horaCheia, horaCurta, inicioDoDia, iso, letraSobre, mais, mesmoDia, minutosDe, noDia, type Item, type PrefAgenda } from "./agenda";
import { Icone } from "./pecas";
import { local, tr } from "./idioma";

export interface Gestos { criar: (ini: Date, fim: Date, dia: boolean) => void; abrir: (i: Item, onde: DOMRect) => void; mover: (i: Item, ini: Date, fim: Date) => void; pode: (i: Item) => boolean }
const PASSO = 15, semanaCurta = new Intl.DateTimeFormat(local, { weekday: "short" });
export const nomeCurto = (d: Date) => semanaCurta.format(d);
export function useAgora() { const [t, setT] = useState(() => new Date()); useEffect(() => { const i = setInterval(() => setT(new Date()), 30000); return () => clearInterval(i); }, []); return t; }
/** O que dura um dia ou mais fica em cima, com os de dia inteiro. */
export const deCima = (i: Item) => i.dia || +i.fim - +i.ini >= 864e5;

/** A cara de um evento: cheio, só com o contorno (convite sem resposta) ou riscado (recusado, cancelado). */
export function classeDe(i: Item, agora: Date) {
  const r = i.ev?.resposta;
  return (i.fim < agora ? " passou" : "") + (r === "pendente" ? " pendente" : r === "talvez" ? " talvez" : r === "nao" || i.ev?.cancelado ? " recusado" : "") + (i.tarefa ? (i.tarefa.feita ? " eh-tarefa pronta" : " eh-tarefa") : i.pendentes ? " eh-tarefa" : "");
}
export const estiloDe = (i: Item) => ({ "--cor": i.cor, "--letra": letraSobre(i.cor) }) as CSSProperties;

interface Bloco { i: Item; topo: number; altura: number; col: number; cols: number; vao: number }
/** Reparte a largura do dia entre os eventos que se cruzam. */
function arrumar(itens: Item[], dia: Date): Bloco[] {
  const fimDia = mais(dia, 1), r: Bloco[] = [];
  let grupo: Bloco[] = [], ate = -1;
  const fechar = () => {
    const cols = Math.max(0, ...grupo.map((b) => b.col)) + 1;
    for (const b of grupo) {
      b.cols = cols;
      while (b.col + b.vao < cols && !grupo.some((x) => x.col === b.col + b.vao && x.topo < b.topo + b.altura && x.topo + x.altura > b.topo)) b.vao++;
    }
    r.push(...grupo); grupo = [];
  };
  for (const i of itens) {
    const topo = i.ini < dia ? 0 : minutosDe(i.ini), fim = i.fim >= fimDia ? 1440 : minutosDe(i.fim), altura = Math.max(fim - topo, 20);
    if (topo >= ate && grupo.length) fechar();
    let col = 0;
    while (grupo.some((b) => b.col === col && b.topo + b.altura > topo)) col++;
    grupo.push({ i, topo, altura, col, cols: 1, vao: 1 });
    ate = Math.max(grupo.length === 1 ? 0 : ate, topo + altura);
  }
  fechar();
  return r;
}

export function Grade({ dias, itens, g, pref, pequena, irDia }: { dias: Date[]; itens: Item[]; g: Gestos; pref: PrefAgenda; pequena?: boolean; irDia?: (d: Date) => void }) {
  const H = pequena ? 48 : 60, agora = useAgora(), rolagem = useRef<HTMLDivElement>(null), corpo = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<{ dia: number; de: number; ate: number }>(), [leva, setLeva] = useState<{ i: Item; ini: Date; fim: Date }>();
  const chave = dias.map(iso).join();
  // Abre perto da hora atual; em outro dia, no começo do expediente.
  useLayoutEffect(() => { const r = rolagem.current; if (r) r.scrollTop = Math.max(0, (dias.some((d) => mesmoDia(d, new Date())) ? minutosDe(new Date()) / 60 - 2 : 7) * H - 8); }, [pequena, H]); // eslint-disable-line
  const naHora = itens.filter((i) => !deCima(i)), emCima = itens.filter(deCima);
  const lugar = (e: { clientX: number; clientY: number }) => {
    const c = corpo.current!.getBoundingClientRect(), x = (e.clientX - c.left) / c.width * dias.length;
    return { dia: Math.min(dias.length - 1, Math.max(0, Math.floor(x))), min: Math.min(1440, Math.max(0, (e.clientY - c.top) / H * 60)) };
  };
  const seguir = (mover: (e: PointerEvent) => void, fim: (cancelou: boolean) => void) => {
    const limpar = () => { removeEventListener("pointermove", mover); removeEventListener("pointerup", ok); removeEventListener("pointercancel", nao); removeEventListener("keydown", tecla, true); };
    const ok = () => { limpar(); fim(false); }, nao = () => { limpar(); fim(true); }, tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); nao(); } };
    addEventListener("pointermove", mover); addEventListener("pointerup", ok); addEventListener("pointercancel", nao); addEventListener("keydown", tecla, true);
  };
  const criar = (e: Ponteiro) => {
    if (e.button || e.pointerType === "touch" || (e.target as Element).closest(".ev")) return;
    e.preventDefault();
    const p = lugar(e), base = Math.floor(p.min / 30) * 30, ini = Math.floor(p.min / PASSO) * PASSO;
    let s: { dia: number; de: number; ate: number } | undefined, puxou = false;
    seguir((x) => {
      const m = lugar(x).min;
      if (!puxou && Math.abs(m - p.min) < 8) return;
      puxou = true; s = m >= p.min ? { dia: p.dia, de: ini, ate: Math.max(ini + PASSO, Math.ceil(m / PASSO) * PASSO) } : { dia: p.dia, de: Math.floor(m / PASSO) * PASSO, ate: ini + PASSO }; setSel(s);
    }, (cancelou) => {
      setSel(undefined);
      if (cancelou) return;
      const x = s ?? { dia: p.dia, de: base, ate: base + pref.duracao };
      g.criar(noDia(dias[x.dia], x.de), noDia(dias[x.dia], x.ate), false);
    });
  };
  const pegar = (e: Ponteiro, i: Item, esticar: boolean) => {
    if (e.button || e.pointerType === "touch" || !g.pode(i)) return;
    e.stopPropagation();
    const p = lugar(e); let s: { i: Item; ini: Date; fim: Date } | undefined;
    seguir((x) => {
      const q = lugar(x), min = Math.round((q.min - p.min) / PASSO) * PASSO, d = q.dia - p.dia;
      if (!s && !min && !d) return;
      s = esticar ? { i, ini: i.ini, fim: new Date(Math.max(+i.ini + PASSO * 6e4, +i.fim + min * 6e4)) } : { i, ini: noDia(mais(i.ini, d), minutosDe(i.ini) + min), fim: new Date(+noDia(mais(i.ini, d), minutosDe(i.ini) + min) + (+i.fim - +i.ini)) };
      setLeva(s);
    }, (cancelou) => {
      setLeva(undefined);
      if (!s) return;
      soltou.current = Date.now(); // o clique que vem depois de soltar não abre o evento
      if (!cancelou && (+s.ini !== +i.ini || +s.fim !== +i.fim)) g.mover(i, s.ini, s.fim);
    });
  };
  const soltou = useRef(0);
  const clicar = (i: Item, el: HTMLElement) => { if (Date.now() - soltou.current > 250) g.abrir(i, el.getBoundingClientRect()); };
  const vistos = leva ? naHora.map((i) => (i.chave === leva.i.chave ? { ...i, ini: leva.ini, fim: leva.fim } : i)) : naHora;
  return (
    <div className={"grade" + (pequena ? " pequena" : "")} style={{ "--h": H + "px", "--n": dias.length } as CSSProperties}>
      <div className="grade-cabeca">
        <span className="grade-fuso">{!pequena && fusoCurto}</span>
        {!pequena && dias.map((d) => (
          <div key={+d} className={"grade-dia" + (mesmoDia(d, agora) ? " hoje" : "")}><span>{nomeCurto(d)}</span><button type="button" aria-label={d.toLocaleDateString(local, { dateStyle: "full" })} onClick={() => irDia?.(d)}>{d.getDate()}</button></div>
        ))}
      </div>
      {(!pequena || emCima.length > 0) && <div className="grade-cima"><span /><Barras dias={dias} itens={emCima} g={g} agora={agora} linhas={pequena ? 3 : 6} /></div>}
      <div className="grade-rolagem" ref={rolagem} key={pequena ? chave : undefined}>
        <div className="grade-horas" aria-hidden="true">{Array.from({ length: 23 }, (_, h) => <span key={h} style={{ top: (h + 1) * H }}>{horaCheia(h + 1)}</span>)}</div>
        <div className="grade-corpo" ref={corpo} onPointerDown={criar} onClick={(e) => {
          // No toque, um toque cria; arrastar continua rolando a tela.
          if ((e.nativeEvent as globalThis.PointerEvent).pointerType !== "touch" || (e.target as Element).closest(".ev")) return;
          const p = lugar(e), m = Math.floor(p.min / 30) * 30; g.criar(noDia(dias[p.dia], m), noDia(dias[p.dia], m + pref.duracao), false);
        }}>
          {dias.map((d, n) => {
            const fim = mais(d, 1);
            return (
              <div key={+d} className="grade-coluna" data-coluna={iso(d)}>
                {arrumar(vistos.filter((i) => i.ini < fim && (i.fim > d || (+i.ini === +i.fim && i.ini >= d))).sort((a, b) => +a.ini - +b.ini || +b.fim - +a.fim), d).map((b) => (
                  <button key={b.i.chave} type="button" className={"ev" + classeDe(b.i, agora) + (b.altura < 35 ? " baixo" : "") + (leva?.i.chave === b.i.chave ? " levando" : "") + (g.pode(b.i) ? " pega" : "")} onPointerDown={(e) => pegar(e, b.i, false)} onClick={(e) => clicar(b.i, e.currentTarget)}
                    style={{ ...estiloDe(b.i), top: b.topo / 60 * H, height: b.altura / 60 * H - 2, left: `${b.col / b.cols * 100}%`, width: `calc(${b.vao / b.cols * 100}% - ${b.col + b.vao === b.cols ? 10 : 2}px)` }} aria-label={`${b.i.titulo}, ${horaCurta(b.i.ini)} – ${horaCurta(b.i.fim)}`}>
                    <strong>{b.i.titulo}{b.altura < 35 && <span>, {horaCurta(b.i.ini)}</span>}</strong>{b.altura >= 35 && <span>{horaCurta(b.i.ini)} – {horaCurta(b.i.fim)}</span>}{b.altura >= 60 && b.i.ev?.local && <span>{b.i.ev.local}</span>}
                    {g.pode(b.i) && b.i.fim <= fim && <i className="esticar" onPointerDown={(e) => pegar(e, b.i, true)} />}
                  </button>
                ))}
                {sel?.dia === n && <div className="ev levando" style={{ "--cor": "#039be5", "--letra": "#fff", top: sel.de / 60 * H, height: (sel.ate - sel.de) / 60 * H - 2, left: 0, width: "calc(100% - 10px)" } as CSSProperties}><strong>{tr("(Sem título)")}</strong><span>{horaCurta(noDia(d, sel.de))} – {horaCurta(noDia(d, sel.ate))}</span></div>}
                {mesmoDia(d, agora) && <div className="grade-agora" style={{ top: minutosDe(agora) / 60 * H }} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const fusoCurto = (() => {
  const nome = new Intl.DateTimeFormat(local, { timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? "";
  return nome;
})();

interface Barra { i: Item; de: number; ate: number; linha: number; antes: boolean; depois: boolean }
export function emBarras(itens: Item[], dias: Date[]): Barra[] {
  const r: Barra[] = [], a = dias[0], n = dias.length;
  for (const i of itens) {
    // Com o fim de semana escondido, os dias não são seguidos: vale o primeiro e o último que aparecem.
    const cobre = dias.map((d) => i.ini < mais(d, 1) && (i.fim > d || (+i.ini === +i.fim && i.ini >= d))), de = cobre.indexOf(true), ate = cobre.lastIndexOf(true);
    if (de < 0) continue;
    let linha = 0;
    while (r.some((b) => b.linha === linha && b.de <= ate && b.ate >= de)) linha++;
    r.push({ i, de, ate, linha, antes: i.ini < a, depois: i.fim > mais(dias[n - 1], 1) });
  }
  return r;
}

/** Eventos deitados sobre os dias: no alto da semana e em cada linha do mês. */
export function Barras({ dias, itens, g, agora, linhas, verMais }: { dias: Date[]; itens: Item[]; g: Gestos; agora: Date; linhas: number; verMais?: (d: Date, onde: DOMRect) => void }) {
  const [tudo, setTudo] = useState(false), bs = emBarras(itens, dias), max = tudo ? 99 : linhas, alto = Math.max(0, ...bs.map((b) => b.linha + 1)), passou = alto > max;
  const cabem = passou ? max - 1 : max, area = useRef<HTMLDivElement>(null);
  const levar = useLevar(g, area);
  return (
    <div className="barras" ref={area} style={{ "--linhas": Math.max(1, passou ? max : alto) } as CSSProperties}>
      {dias.map((d, n) => <button key={+d} type="button" className="barras-vao" data-dia={iso(d)} style={{ gridColumn: n + 1 }} aria-label={tr`Criar evento em ${d.toLocaleDateString(local, { day: "numeric", month: "long" })}`} onClick={() => g.criar(d, mais(d, 1), true)} />)}
      {bs.filter((b) => b.linha < cabem).map((b) => (
        <button key={b.i.chave} type="button" className={(deCima(b.i) ? "tira" : "ponto") + classeDe(b.i, agora) + (b.antes ? " vem" : "") + (b.depois ? " vai" : "")} style={{ ...estiloDe(b.i), gridColumn: `${b.de + 1} / ${b.ate + 2}`, gridRow: b.linha + 1 }} title={b.i.titulo}
          onPointerDown={(e) => levar.pegar(e, b.i)} onClick={(e) => levar.clicar(b.i, e.currentTarget)}>
          {!deCima(b.i) && <i />}{!b.i.dia && !b.antes && <span className="barra-hora">{horaCurta(b.i.ini)}</span>}<span>{b.i.titulo}</span>
        </button>
      ))}
      {passou && dias.map((d, n) => {
        const q = bs.filter((b) => b.linha >= cabem && b.de <= n && b.ate >= n).length;
        return q > 0 && <button key={"m" + +d} type="button" className="barras-mais" style={{ gridColumn: n + 1, gridRow: cabem + 1 }} onClick={(e) => (verMais ? verMais(d, e.currentTarget.getBoundingClientRect()) : setTudo(true))}>{tr`Mais ${q}`}</button>;
      })}
      {tudo && !verMais && <button type="button" className="barras-recolher" onClick={() => setTudo(false)} aria-label={tr("Mostrar menos")}><Icone n="keyboard_arrow_up" t={18} /></button>}
    </div>
  );
}

/** Arrasta um evento de um dia para outro, no mês e no alto da semana. */
function useLevar(g: Gestos, area: React.RefObject<HTMLDivElement | null>) {
  const soltou = useRef(0);
  return {
    clicar: (i: Item, el: HTMLElement) => { if (Date.now() - soltou.current > 250) g.abrir(i, el.getBoundingClientRect()); },
    pegar: (e: Ponteiro, i: Item) => {
      if (e.button || e.pointerType === "touch" || !g.pode(i)) return;
      const diaEm = (x: number, y: number) => { const v = document.elementsFromPoint(x, y).find((q) => (q as HTMLElement).dataset?.dia) as HTMLElement | undefined; return v; };
      const de = diaEm(e.clientX, e.clientY)?.dataset.dia, x0 = e.clientX, y0 = e.clientY, el = e.currentTarget as HTMLElement;
      let alvo: HTMLElement | undefined, puxou = false;
      const marcar = (n?: HTMLElement) => { alvo?.classList.remove("alvo"); alvo = n; alvo?.classList.add("alvo"); };
      const mover = (x: PointerEvent) => { if (!puxou && Math.hypot(x.clientX - x0, x.clientY - y0) < 6) return; puxou = true; el.classList.add("levando"); marcar(diaEm(x.clientX, x.clientY)); };
      const fim = (x: Event) => {
        removeEventListener("pointermove", mover); removeEventListener("pointerup", fim); removeEventListener("pointercancel", fim); removeEventListener("keydown", tecla, true); el.classList.remove("levando");
        const para = alvo?.dataset.dia; marcar();
        if (!puxou) return;
        soltou.current = Date.now();
        if (x.type === "pointerup" && de && para && de !== para) { const n = entre(inicioDoDia(new Date(de + "T12:00")), inicioDoDia(new Date(para + "T12:00"))); g.mover(i, mais(i.ini, n), mais(i.fim, n)); }
      };
      const tecla = (x: KeyboardEvent) => { if (x.key === "Escape") { x.stopPropagation(); fim(x); } };
      addEventListener("pointermove", mover); addEventListener("pointerup", fim); addEventListener("pointercancel", fim); addEventListener("keydown", tecla, true);
      void area;
    },
  };
}
