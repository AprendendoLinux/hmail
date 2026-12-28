import { useEscrever } from "./Compositor";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ler, type Contato } from "./api";
import { Avatar, Botao, Dialogo, Icone } from "./pecas";

const novo: Contato = { id: "", nome: "", emails: [""], telefones: [""], empresa: "", cargo: "", notas: "" };

export function Contatos({ avisar }: { avisar: (t: string) => void }) {
  const { nova } = useEscrever();
  const [cs, setCs] = useState<Contato[]>();
  const [erro, setErro] = useState("");
  const [filtro, setFiltro] = useState("");
  const [edita, setEdita] = useState<Contato>();
  const [apaga, setApaga] = useState<Contato>();
  const carregar = useCallback(() => { setErro(""); ler<Contato[]>("/contatos").then(setCs, (e) => setErro(e.message)); }, []);
  useEffect(carregar, [carregar]);
  const vistos = useMemo(() => {
    const n = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    return cs?.filter((c) => n([c.nome, c.empresa, ...c.emails, ...c.telefones].join(" ")).includes(n(filtro)));
  }, [cs, filtro]);
  return (
    <div className="contatos">
      <div className="barra"><h1>Contatos{cs ? ` (${cs.length})` : ""}</h1><span className="espaco" />
        <input type="text" className="filtro" aria-label="Filtrar contatos" placeholder="Filtrar" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
        <button type="button" className="cheio" onClick={() => setEdita(novo)}><Icone n="person_add" /><span className="so-mesa">Criar contato</span></button></div>
      {erro ? <div className="vazio"><p>{erro}</p><button type="button" className="texto" onClick={carregar}>Tentar de novo</button></div>
        : !vistos ? <div className="carregando" aria-label="Carregando" />
        : !vistos.length ? <p className="vazio">{filtro ? "Nenhum contato encontrado." : "Nenhum contato ainda. Os contatos daqui são os mesmos do celular."}</p>
        : <ul>{vistos.map((c) => (
          <li key={c.id}>
            <button type="button" className="contato" onClick={() => setEdita(c)}><Avatar nome={c.nome} email={c.emails[0] ?? c.nome} t={36} /><strong>{c.nome}</strong><span>{c.emails[0]}</span><span className="so-mesa">{c.telefones[0]}</span><span className="so-mesa">{[c.cargo, c.empresa].filter(Boolean).join(", ")}</span></button>
            {c.emails[0] && <Botao n="mail" dica="Enviar e-mail" onClick={() => nova({ para: [{ nome: c.nome, email: c.emails[0] }] })} />}
            <Botao n="delete" dica="Excluir contato" onClick={() => setApaga(c)} />
          </li>))}</ul>}
      {edita && <Editar c={edita} fechar={() => setEdita(undefined)} salvo={(t) => { setEdita(undefined); avisar(t); carregar(); }} />}
      {apaga && <Dialogo titulo={`Excluir ${apaga.nome}?`} fechar={() => setApaga(undefined)}><p>O contato também sai do celular e dos outros programas.</p>
        <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setApaga(undefined)}>Cancelar</button>
          <button type="button" className="cheio" onClick={async () => { const c = apaga; setApaga(undefined); try { await api("DELETE", "/contatos/" + encodeURIComponent(c.id)); avisar("Contato excluído."); } catch (e) { avisar((e as Error).message); } carregar(); }}>Excluir</button></div></Dialogo>}
    </div>
  );
}

function Editar({ c, fechar, salvo }: { c: Contato; fechar: () => void; salvo: (t: string) => void }) {
  const [x, setX] = useState<Contato>({ ...c, emails: c.emails.length ? c.emails : [""], telefones: c.telefones.length ? c.telefones : [""] });
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  const varios = (k: "emails" | "telefones", nome: string, tipo: string) => (
    <fieldset><legend>{nome}</legend>{x[k].map((v, i) => (
      <div className="campo" key={i}><input type={tipo} aria-label={`${nome} ${i + 1}`} value={v} onChange={(e) => setX({ ...x, [k]: x[k].map((y, j) => (j === i ? e.target.value : y)) })} />
        {i === x[k].length - 1 ? <Botao n="add" dica={`Mais um: ${nome.toLowerCase()}`} onClick={() => setX({ ...x, [k]: [...x[k], ""] })} /> : <Botao n="close" dica="Remover" onClick={() => setX({ ...x, [k]: x[k].filter((_, j) => j !== i) })} />}</div>))}</fieldset>
  );
  const um = (k: "nome" | "empresa" | "cargo", nome: string, foco = false) => (<div><label htmlFor={"c-" + k}>{nome}</label><div className="campo"><input id={"c-" + k} autoFocus={foco} value={x[k]} onChange={(e) => setX({ ...x, [k]: e.target.value })} /></div></div>);
  return (
    <Dialogo titulo={c.id ? "Editar contato" : "Criar contato"} fechar={fechar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        setIndo(true);
        const d = { ...x, emails: x.emails.filter((v) => v.trim()), telefones: x.telefones.filter((v) => v.trim()) };
        try { await api(c.id ? "PUT" : "POST", "/contatos" + (c.id ? "/" + encodeURIComponent(c.id) : ""), d); salvo("Contato salvo."); } catch (z) { setErro((z as Error).message); setIndo(false); }
      }}>
        {um("nome", "Nome", true)}{varios("emails", "E-mail", "email")}{varios("telefones", "Telefone", "tel")}
        <div className="duas">{um("empresa", "Empresa")}{um("cargo", "Cargo")}</div>
        <label htmlFor="c-notas">Notas</label><div className="campo"><textarea id="c-notas" rows={3} value={x.notas} onChange={(e) => setX({ ...x, notas: e.target.value })} /></div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>Cancelar</button><button className="cheio" disabled={indo}>Salvar</button></div>
      </form>
    </Dialogo>
  );
}
