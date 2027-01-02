import { useEscrever } from "./Compositor";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ler, type Contato, type Pessoa } from "./api";
import { esquecerPessoas } from "./Destinatarios";
import { Avatar, Botao, Dialogo, Icone } from "./pecas";
import { alemao, local, tr } from "./idioma";

export const NOVO: Contato = { id: "", nome: "", emails: [""], telefones: [""], empresa: "", cargo: "", notas: "", aniversario: "" };

export function Contatos({ avisar }: { avisar: (t: string) => void }) {
  const { nova } = useEscrever();
  const [cs, setCs] = useState<Contato[]>();
  const [erro, setErro] = useState("");
  const [filtro, setFiltro] = useState("");
  const [edita, setEdita] = useState<Contato>();
  const [apaga, setApaga] = useState<Contato>();
  const [outros, setOutros] = useState<Pessoa[]>([]);
  const carregar = useCallback(() => { setErro(""); esquecerPessoas(); ler<Contato[]>("/contatos").then(setCs, (e) => setErro(e.message)); ler<Pessoa[]>("/contatos/outros").then(setOutros, () => {}); }, []);
  useEffect(carregar, [carregar]);
  const [vistos, deFora] = useMemo(() => {
    const n = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), tem = new Set(cs?.flatMap((c) => c.emails.map((e) => e.toLowerCase())));
    return [cs?.filter((c) => n([c.nome, c.empresa, ...c.emails, ...c.telefones].join(" ")).includes(n(filtro))),
      outros.filter((p) => !tem.has(p.email) && n(p.nome + " " + p.email).includes(n(filtro))).sort((a, b) => (a.nome || a.email).localeCompare(b.nome || b.email))];
  }, [cs, outros, filtro]);
  const esquecer = (p: Pessoa) => api("DELETE", "/contatos/outros", { email: p.email }).then(carregar);
  const juntar = async (p: Pessoa) => { try { await api("POST", "/contatos", { ...NOVO, nome: p.nome || p.email.split("@")[0], emails: [p.email], telefones: [] }); await esquecer(p); avisar(tr("Adicionado aos contatos.")); } catch (e) { avisar((e as Error).message); } };
  return (
    <div className="contatos">
      <div className="barra"><h1>{tr("Contatos")}{cs ? ` (${cs.length})` : ""}</h1><span className="espaco" />
        <input type="text" className="filtro" aria-label={tr("Filtrar contatos")} placeholder={tr("Filtrar")} value={filtro} onChange={(e) => setFiltro(e.target.value)} />
        <button type="button" className="cheio" aria-label={tr("Criar contato")} onClick={() => setEdita(NOVO)}><Icone n="person_add" /><span className="so-mesa">{tr("Criar contato")}</span></button></div>
      {erro ? <div className="vazio"><p>{erro}</p><button type="button" className="texto" onClick={carregar}>{tr("Tentar de novo")}</button></div>
        : !vistos ? <div className="carregando" aria-label={tr("Carregando")} />
        : !vistos.length ? <p className="vazio">{filtro ? tr("Nenhum contato encontrado.") : tr("Nenhum contato ainda. Os contatos daqui são os mesmos do celular.")}</p>
        : <ul>{vistos.map((c) => (
          <li key={c.id}>
            <button type="button" className="contato" onClick={() => setEdita(c)}><Avatar nome={c.nome} email={c.emails[0] ?? c.nome} t={36} /><strong>{c.nome}</strong><span>{c.emails[0]}</span><span className="so-mesa">{c.telefones[0]}</span><span className="so-mesa">{[c.cargo, c.empresa].filter(Boolean).join(", ")}</span></button>
            {c.emails[0] && <Botao n="mail" dica={tr("Enviar e-mail")} onClick={() => nova({ para: [{ nome: c.nome, email: c.emails[0] }] })} />}
            <Botao n="delete" dica={tr("Excluir contato")} onClick={() => setApaga(c)} />
          </li>))}</ul>}
      {deFora.length > 0 && <section className="outros-contatos">
        <h2>{tr("Outros contatos (")}{deFora.length})</h2><p className="explica">{tr("Pessoas para quem você já escreveu. Elas completam o endereço quando você escreve, mas não vão para o celular.")}</p>
        <ul>{deFora.map((p) => (
          <li key={p.email}>
            <button type="button" className="contato" onClick={() => nova({ para: [p] })}><Avatar nome={p.nome} email={p.email} t={36} /><strong>{p.nome || p.email.split("@")[0]}</strong><span>{p.email}</span></button>
            <Botao n="person_add" dica={tr("Adicionar aos contatos")} onClick={() => juntar(p)} />
            <Botao n="delete" dica={tr("Excluir de Outros contatos")} onClick={() => esquecer(p).then(() => avisar(tr("Excluído de Outros contatos.")), (e) => avisar(e.message))} />
          </li>))}</ul></section>}
      {edita && <EditarContato c={edita} fechar={() => setEdita(undefined)} salvo={(t) => { setEdita(undefined); avisar(t); carregar(); }} />}
      {apaga && <Dialogo titulo={tr`Excluir ${apaga.nome}?`} fechar={() => setApaga(undefined)}><p>{tr("O contato também sai do celular e dos outros programas.")}</p>
        <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setApaga(undefined)}>{tr("Cancelar")}</button>
          <button type="button" className="cheio" onClick={async () => { const c = apaga; setApaga(undefined); try { await api("DELETE", "/contatos/" + encodeURIComponent(c.id)); avisar(tr("Contato excluído.")); } catch (e) { avisar((e as Error).message); } carregar(); }}>{tr("Excluir")}</button></div></Dialogo>}
    </div>
  );
}

/** Criar ou mudar um contato. */
export function EditarContato({ c, fechar, salvo }: { c: Contato; fechar: () => void; salvo: (t: string) => void }) {
  const [x, setX] = useState<Contato>({ ...c, emails: c.emails.length ? c.emails : [""], telefones: c.telefones.length ? c.telefones : [""] });
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  const varios = (k: "emails" | "telefones", nome: string, tipo: string) => (
    <fieldset><legend>{nome}</legend>{x[k].map((v, i) => (
      <div className="campo" key={i}><input type={tipo} aria-label={`${nome} ${i + 1}`} value={v} onChange={(e) => setX({ ...x, [k]: x[k].map((y, j) => (j === i ? e.target.value : y)) })} />
        {i === x[k].length - 1 ? <Botao n="add" dica={tr`Mais um: ${alemao ? nome : nome.toLowerCase()}`} onClick={() => setX({ ...x, [k]: [...x[k], ""] })} /> : <Botao n="close" dica={tr("Remover")} onClick={() => setX({ ...x, [k]: x[k].filter((_, j) => j !== i) })} />}</div>))}</fieldset>
  );
  const um = (k: "nome" | "empresa" | "cargo", nome: string, foco = false) => (<div><label htmlFor={"c-" + k}>{nome}</label><div className="campo"><input id={"c-" + k} autoFocus={foco} value={x[k]} onChange={(e) => setX({ ...x, [k]: e.target.value })} /></div></div>);
  return (
    <Dialogo firme titulo={c.id ? tr("Editar contato") : tr("Criar contato")} fechar={fechar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        setIndo(true);
        const d = { ...x, emails: x.emails.filter((v) => v.trim()), telefones: x.telefones.filter((v) => v.trim()) };
        try { await api(c.id ? "PUT" : "POST", "/contatos" + (c.id ? "/" + encodeURIComponent(c.id) : ""), d); salvo(tr("Contato salvo.")); } catch (z) { setErro((z as Error).message); setIndo(false); }
      }}>
        {um("nome", tr("Nome"), true)}{varios("emails", "E-mail", "email")}{varios("telefones", tr("Telefone"), "tel")}
        <div className="duas">{um("empresa", tr("Empresa"))}{um("cargo", tr("Cargo"))}</div>
        <label htmlFor="c-aniversario">{tr("Aniversário")}</label><Aniversario v={x.aniversario} mudar={(aniversario) => setX((y) => ({ ...y, aniversario }))} />
        <label htmlFor="c-notas">{tr("Notas")}</label><div className="campo"><textarea id="c-notas" rows={3} value={x.notas} onChange={(e) => setX({ ...x, notas: e.target.value })} /></div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio" disabled={indo}>{tr("Salvar")}</button></div>
      </form>
    </Dialogo>
  );
}

const nomeMes = new Intl.DateTimeFormat(local, { month: "long" });
const diaMes = new Intl.DateTimeFormat(local, { day: "numeric", month: "long" }), diaMesAno = new Intl.DateTimeFormat(local, { day: "numeric", month: "long", year: "numeric" });
export function dataAniversario(v: string) { const m = /^(\d{4}|--)-?(\d\d)-(\d\d)$/.exec(v); return !m ? v : m[1] === "--" ? diaMes.format(new Date(2024, Number(m[2]) - 1, Number(m[3]))) : diaMesAno.format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))); }
/** Dia e mês, com o ano se a pessoa souber. Aparece na agenda. */
function Aniversario({ v, mudar }: { v: string; mudar: (v: string) => void }) {
  const m = /^(\d{4}|--)-(\d\d)-(\d\d)$/.exec(v);
  const [d, setD] = useState({ dia: m ? String(Number(m[3])) : "", mes: m ? String(Number(m[2])) : "", ano: m && m[1] !== "--" ? m[1] : "" });
  const por = (n: Partial<typeof d>) => {
    const x = { ...d, ...n }; setD(x);
    mudar(x.dia && x.mes ? `${x.ano || "-"}-${x.mes.padStart(2, "0")}-${x.dia.padStart(2, "0")}` : "");
  };
  return (
    <div className="aniversario">
      <div className="campo"><select id="c-aniversario" aria-label={tr("Dia do aniversário")} value={d.dia} onChange={(e) => por({ dia: e.target.value })}><option value="">{tr("Dia")}</option>{Array.from({ length: 31 }, (_, i) => <option key={i}>{i + 1}</option>)}</select></div>
      <div className="campo"><select aria-label={tr("Mês do aniversário")} value={d.mes} onChange={(e) => por({ mes: e.target.value })}><option value="">{tr("Mês")}</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{nomeMes.format(new Date(2024, i, 1))}</option>)}</select></div>
      <div className="campo"><input inputMode="numeric" maxLength={4} aria-label={tr("Ano do aniversário (opcional)")} placeholder={tr("Ano (opcional)")} value={d.ano} onChange={(e) => por({ ano: e.target.value.replace(/\D/g, "") })} /></div>
    </div>
  );
}
