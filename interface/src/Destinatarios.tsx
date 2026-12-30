import { useEffect, useRef, useState } from "react";
import { ler, type Pessoa } from "./api";
import { emailValido, type Escrita } from "./escrita";
import { Avatar, Icone } from "./pecas";
import { tr } from "./idioma";

/** Para escrever: os contatos e os Outros contatos. Para pesquisar: todos com quem já se trocou mensagem. */
const guardadas: Record<string, { ps: Promise<Pessoa[]>; desde: number }> = {};
export function usePessoas(ligado = true, escrever = false) {
  const [ps, setPs] = useState<Pessoa[]>([]);
  useEffect(() => {
    if (!ligado) return;
    const de = "/pessoas" + (escrever ? "?escrever=1" : "");
    if (!guardadas[de] || Date.now() - guardadas[de].desde > 300000) guardadas[de] = { desde: Date.now(), ps: ler<Pessoa[]>(de).catch(() => { delete guardadas[de]; return []; }) };
    let vivo = true;
    guardadas[de].ps.then((x) => vivo && setPs(x));
    return () => { vivo = false; };
  }, [ligado, escrever]);
  return ps;
}
export function esquecerPessoas() { for (const k in guardadas) delete guardadas[k]; }

/** Entende "Fulano <a@b.com>, c@d.com; e@f.com". */
export function lerEnderecos(t: string): Pessoa[] {
  return (t.match(/(?:"[^"]*"|[^,;\n"])+/g) ?? []).map((x) => x.trim()).filter(Boolean).flatMap((x) => {
    const m = x.match(/^"?(.*?)"?\s*<([^<>]+)>$/);
    if (m) return [{ nome: m[1].trim(), email: m[2].trim() }];
    const ps = x.split(/\s+/);
    return ps.length > 1 && ps.every(emailValido) ? ps.map((email) => ({ nome: "", email })) : [{ nome: "", email: x }];
  });
}
export const sem = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function Campo({ e, qual, rotulo, focar, aoFocar }: { e: Escrita; qual: "para" | "cc" | "cco"; rotulo: string; focar: boolean; aoFocar: () => void }) {
  const pessoas = usePessoas(true, true), ps = e[qual];
  const [t, setT] = useState(""), [i, setI] = useState(0), [fechada, setFechada] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focar) campo.current?.focus(); }, [focar]);
  const por = (novas: Pessoa[]) => {
    const uteis = novas.filter((n, k) => n.email && !ps.some((p) => p.email.toLowerCase() === n.email.toLowerCase()) && novas.findIndex((x) => x.email.toLowerCase() === n.email.toLowerCase()) === k)
      .map((n) => (n.nome ? n : { ...n, nome: pessoas.find((p) => p.email === n.email.toLowerCase())?.nome ?? "" }));
    setT(""); setI(0);
    if (uteis.length) e.mudar({ [qual]: [...ps, ...uteis] });
  };
  const q = sem(t.trim());
  const sugestoes = !q || fechada ? [] : pessoas.filter((p) => !e.destinatarios.some((x) => x.email.toLowerCase() === p.email) && (sem(p.nome).split(/\s+/).some((w) => w.startsWith(q)) || sem(p.nome).startsWith(q) || p.email.startsWith(q) || p.email.split("@")[1].startsWith(q))).slice(0, 7);
  const marcar = (s: string) => { const k = sem(s).indexOf(q); return k < 0 || sem(s).length !== s.length ? s : <>{s.slice(0, k)}<b>{s.slice(k, k + q.length)}</b>{s.slice(k + q.length)}</>; };
  const lista = `sug-${e.chave}-${qual}`;
  return (
    <div className="dest-campo" onClick={(x) => { if (x.target === x.currentTarget) campo.current?.focus(); }}>
      <label htmlFor={`${qual}-${e.chave}`}>{rotulo}</label>
      <div className="fichas">
        {ps.map((p, k) => (
          <span key={p.email} className={"ficha" + (emailValido(p.email) ? "" : " ruim")} title={p.email} onDoubleClick={() => { e.mudar({ [qual]: ps.filter((_, j) => j !== k) }); setT(p.nome ? `${p.nome} <${p.email}>` : p.email); campo.current?.focus(); }}>
            {emailValido(p.email) && <Avatar nome={p.nome} email={p.email} t={20} />}<span>{p.nome || p.email}</span>
            <button type="button" aria-label={tr`Remover ${p.email}`} onClick={() => { e.mudar({ [qual]: ps.filter((_, j) => j !== k) }); campo.current?.focus(); }}><Icone n="close" t={14} /></button>
          </span>
        ))}
        <input id={`${qual}-${e.chave}`} ref={campo} value={t} autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="email" role="combobox" aria-expanded={!!sugestoes.length} aria-controls={lista} aria-label={{ para: tr("Para"), cc: tr("Cc"), cco: tr("Cco") }[qual]}
          onFocus={aoFocar} onBlur={() => t.trim() && por(lerEnderecos(t))}
          onChange={(x) => { setT(x.target.value); setI(0); setFechada(false); }}
          onPaste={(x) => { const c = x.clipboardData.getData("text"); if (/[,;\n]|@.*\s.*@|<.*>/.test(c.trim())) { x.preventDefault(); por(lerEnderecos(t + c)); } }}
          onKeyDown={(x) => {
            if (sugestoes.length && (x.key === "ArrowDown" || x.key === "ArrowUp")) { x.preventDefault(); setI((n) => (n + (x.key === "ArrowDown" ? 1 : sugestoes.length - 1)) % sugestoes.length); }
            else if (x.key === "Escape" && sugestoes.length) { x.stopPropagation(); setFechada(true); }
            else if ((x.key === "Enter" || x.key === "Tab") && t.trim() && !x.ctrlKey && !x.metaKey) { if (x.key === "Enter" || sugestoes.length) x.preventDefault(); por(sugestoes[i] ? [sugestoes[i]] : lerEnderecos(t)); }
            else if ((x.key === "," || x.key === ";") && !t.includes('"')) { x.preventDefault(); por(lerEnderecos(t)); }
            else if (x.key === " " && emailValido(t.trim())) { x.preventDefault(); por(lerEnderecos(t)); }
            else if (x.key === "Backspace" && !t && ps.length) e.mudar({ [qual]: ps.slice(0, -1) });
          }} />
        {sugestoes.length > 0 && (
          <ul className="sugestoes" id={lista} role="listbox">{sugestoes.map((p, k) => (
            <li key={p.email} role="option" aria-selected={k === i} onPointerDown={(x) => { x.preventDefault(); por([p]); }} onPointerMove={() => setI(k)}>
              <Avatar nome={p.nome} email={p.email} t={32} /><span><strong>{marcar(p.nome || p.email)}</strong>{p.nome && <small>{marcar(p.email)}</small>}</span></li>
          ))}</ul>
        )}
      </div>
    </div>
  );
}

/** Fechado, mostra só os nomes; ao clicar, abre Para, Cc e Cco. */
export function Destinatarios({ e, focar, de }: { e: Escrita; focar: boolean; de?: React.ReactNode }) {
  const [aberto, setAberto] = useState(focar), [cc, setCc] = useState(false), [cco, setCco] = useState(false);
  const [alvo, setAlvo] = useState<"para" | "cc" | "cco" | "">(focar ? "para" : "");
  const area = useRef<HTMLDivElement>(null);
  const abrir = (q: "para" | "cc" | "cco") => { setAberto(true); if (q === "cc") setCc(true); if (q === "cco") setCco(true); setAlvo(q); };
  useEffect(() => {
    const f = (x: Event) => { const d = x as CustomEvent<{ chave: number; campo: "para" | "cc" | "cco" }>; if (d.detail.chave === e.chave) { setAlvo(""); setTimeout(() => abrir(d.detail.campo)); } };
    document.addEventListener("hmail-campo", f);
    return () => document.removeEventListener("hmail-campo", f);
  }, [e]);
  const nomes = (ps: Pessoa[]) => ps.map((p, k) => <span key={p.email} className={emailValido(p.email) ? "" : "ruim"}>{k > 0 && ", "}{p.nome || p.email}</span>);
  if (!aberto) {
    return (
      <button type="button" className="dest-fechado" onFocus={(x) => { if (x.target.matches(":focus-visible")) abrir("para"); }} onClick={() => abrir("para")}>
        {!e.destinatarios.length ? <span className="fraco">{tr("Destinatários")}</span> : <span>{nomes(e.para)}{e.cc.length > 0 && <>{e.para.length > 0 && ", "}<span className="fraco">{tr("Cc:")} </span>{nomes(e.cc)}</>}{e.cco.length > 0 && <>{e.para.length + e.cc.length > 0 && ", "}<span className="fraco">{tr("Cco:")} </span>{nomes(e.cco)}</>}</span>}
      </button>
    );
  }
  const vcc = cc || e.cc.length > 0, vcco = cco || e.cco.length > 0;
  return (
    <div className="dest" ref={area} onBlur={(x) => { if (!area.current?.contains(x.relatedTarget as Node) && document.hasFocus()) setTimeout(() => { if (!area.current?.contains(document.activeElement)) { setAberto(false); setCc(false); setCco(false); setAlvo(""); } }); }}>
      {de}
      <Campo e={e} qual="para" rotulo={tr("Para")} focar={alvo === "para"} aoFocar={() => setAlvo("")} />
      <span className="mais-dest">{!vcc && <button type="button" onClick={() => abrir("cc")} title={tr("Adicionar destinatários em Cc (Ctrl-Shift-C)")}>{tr("Cc")}</button>}{!vcco && <button type="button" onClick={() => abrir("cco")} title={tr("Adicionar destinatários em Cco (Ctrl-Shift-B)")}>{tr("Cco")}</button>}</span>
      {vcc && <Campo e={e} qual="cc" rotulo={tr("Cc")} focar={alvo === "cc"} aoFocar={() => setAlvo("")} />}
      {vcco && <Campo e={e} qual="cco" rotulo={tr("Cco")} focar={alvo === "cco"} aoFocar={() => setAlvo("")} />}
    </div>
  );
}
