import { useState } from "react";
import { api, type Pasta } from "./api";
import { Botao, Dialogo, Icone, Menu } from "./pecas";
import { useEscrever } from "./Compositor";
import { CORES } from "./util";
import { tr, local } from "./idioma";

/** Onde dá para soltar uma conversa arrastada, além dos marcadores. */
const SOLTA = ["entrada", "estrela", "spam", "lixeira"];
const itens: [string, string, string][] = [
  ["entrada", tr("Caixa de entrada"), "inbox"], ["estrela", tr("Com estrela"), "star"], ["importante", tr("Importante"), "label_important"], ["enviados", tr("Enviados"), "send"], ["programados", tr("Programados"), "schedule_send"], ["rascunhos", tr("Rascunhos"), "draft"],
  ["todos", tr("Todos os e-mails"), "all_inbox"], ["spam", tr("Spam"), "report"], ["lixeira", tr("Lixeira"), "delete"],
];

export function Lateral({ pastas, visao, contatos, avisar, estreita, importantes }: { importantes: boolean; pastas: Pasta[]; visao: string; contatos: boolean; avisar: (t: string) => void; estreita: boolean }) {
  const [novo, setNovo] = useState<{ pai: number; edita?: Pasta }>(), [apaga, setApaga] = useState<Pasta>();
  const { nova } = useEscrever();
  const [fechados, setFechados] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem("hmail.fechados") ?? "[]")));
  const marcadores = pastas.filter((p) => p.papel === "marcador");
  const nomes = new Set(marcadores.map((p) => p.nome));
  const alternar = (n: string) => setFechados((f) => {
    const x = new Set(f);
    if (!x.delete(n)) x.add(n);
    localStorage.setItem("hmail.fechados", JSON.stringify([...x]));
    return x;
  });
  // Mostra "Pai/Filho" recuado sob "Pai", se o pai existir.
  const linhas = marcadores.map((p) => {
    const partes = p.nome.split("/");
    let nivel = 0, nome = p.nome, escondido = false;
    for (let i = partes.length - 1; i > 0; i--) {
      const pai = partes.slice(0, i).join("/");
      if (nomes.has(pai)) {
        nivel++;
        if (nome === p.nome) nome = partes.slice(i).join("/");
        if (fechados.has(pai)) escondido = true;
      }
    }
    return { p, nivel, nome, escondido, filhos: marcadores.some((x) => x.nome.startsWith(p.nome + "/")) };
  }).filter((l) => !l.escondido);

  const item = (v: string, nome: string, icone: string, n: number, forte: boolean) => (
    <a key={v} href={"#" + v} className={"item" + (visao === v ? " ativo" : "") + (forte ? " forte" : "")} aria-current={visao === v ? "page" : undefined} title={estreita ? nome : undefined} data-solta={SOLTA.includes(v) ? v : undefined} data-nome={nome}>
      <Icone n={visao === v && icone !== "star" ? icone + "-fill" : icone} /><span className="nome">{nome}</span>{n > 0 && <span className="conta-n">{n.toLocaleString(local)}</span>}
    </a>
  );
  const conta = (papel: string) => pastas.find((p) => p.papel === papel);

  return (
    <nav className="lateral" aria-label={tr("Pastas e marcadores")}>
      <button type="button" className="escrever" aria-label={tr("Escrever")} onClick={() => nova()}><Icone n="edit" t={24} /><span>{tr("Escrever")}</span></button>
      {itens.map(([v, nome, ic]) => {
        const p = conta(v);
        if (v === "programados" && !p?.total && visao !== v) return null; // só aparece quando há algum
        if (v === "importante" && !importantes && visao !== v) return null;
        const n = v === "rascunhos" || v === "programados" ? p?.total ?? 0 : v === "entrada" || v === "spam" ? p?.naoLidas ?? 0 : 0;
        return item(v, nome, ic, n, v === "entrada" && n > 0);
      })}
      <a href="#contatos" className={"item so-movel" + (contatos ? " ativo" : "")}><Icone n="contacts" /><span className="nome">{tr("Contatos")}</span></a>
      <a href="#configuracoes/geral" className="item so-movel"><Icone n="settings" /><span className="nome">{tr("Configurações")}</span></a>
      <div className="titulo-marcadores"><h2>{tr("Marcadores")}</h2><Botao n="add" dica={tr("Criar novo marcador")} onClick={() => setNovo({ pai: 0 })} /></div>
      {linhas.map(({ p, nivel, nome, filhos }) => (
        <div key={p.id} data-solta={"marcador:" + p.id} data-nome={p.nome} className={"item marcador" + (visao === "marcador:" + p.id ? " ativo" : "") + (p.naoLidas ? " forte" : "")} style={{ "--nivel": nivel } as React.CSSProperties}>
          <a href={"#marcador/" + p.id} title={p.nome} aria-current={visao === "marcador:" + p.id ? "page" : undefined}>
            <span className={"etq cor-" + (p.cor || "padrao")}><Icone n={p.cor ? "label-fill" : "label"} /></span><span className="nome">{nome}</span>
            {p.naoLidas > 0 && <span className="conta-n">{p.naoLidas.toLocaleString(local)}</span>}
          </a>
          {filhos && <button type="button" className={"seta" + (fechados.has(p.nome) ? "" : " aberta")} aria-expanded={!fechados.has(p.nome)} aria-label={tr`Submarcadores de ${nome}`} onClick={() => alternar(p.nome)}><Icone n="arrow_drop_down" t={18} /></button>}
          <Menu botao={(abrir, aberto) => <Botao n="more_vert" dica={tr`Opções de ${nome}`} className={"mais" + (aberto ? " aberto" : "")} t={18} onClick={abrir} />}>
            {(fechar) => (
              <>
                <p className="menu-titulo">{tr("Cor do marcador")}</p>
                <div className="cores">{CORES.map((c) => (
                  <button key={c} type="button" className={"cor cor-" + (c || "padrao")} aria-label={c || tr("sem cor")} title={c || tr("sem cor")} aria-pressed={p.cor === c}
                    onClick={() => { fechar(); api("PATCH", "/marcadores/" + p.id, { cor: c }).catch((e) => avisar(e.message)); }}>{p.cor === c && <Icone n="check" t={16} />}</button>
                ))}</div>
                <button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); setNovo({ pai: p.id }); }}><Icone n="add" />{tr("Adicionar submarcador")}</button>
                <button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); setNovo({ pai: 0, edita: p }); }}><Icone n="edit" />{tr("Editar")}</button>
                <button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); setApaga(p); }}><Icone n="delete" />{tr("Remover marcador")}</button>
              </>
            )}
          </Menu>
        </div>
      ))}
      {!marcadores.length && <p className="vazio-marcadores">{tr("Crie marcadores para organizar as conversas.")}</p>}
      {apaga && <RemoverMarcador p={apaga} filhos={marcadores.filter((x) => x.nome.startsWith(apaga.nome + "/")).length} atual={visao === "marcador:" + apaga.id} fechar={() => setApaga(undefined)} avisar={avisar} />}
      {novo && <NovoMarcador pai={novo.pai} edita={novo.edita} marcadores={marcadores} fechar={() => setNovo(undefined)} avisar={avisar} />}
    </nav>
  );
}

function RemoverMarcador({ p, filhos, atual, fechar, avisar }: { p: Pasta; filhos: number; atual: boolean; fechar: () => void; avisar: (t: string) => void }) {
  const [erro, setErro] = useState(""), [indo, setIndo] = useState(false);
  return (
    <Dialogo titulo={tr("Remover marcador")} fechar={fechar}>
      <p>{tr("Excluir o marcador “")}{p.nome}”{filhos > 0 && (filhos === 1 ? tr(" e o submarcador dele") : tr` e os ${filhos} submarcadores dele`)}{tr("? As mensagens não são apagadas: continuam em “Todos os e-mails”.")}</p>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button>
        <button type="button" className="cheio" disabled={indo} onClick={async () => {
          setIndo(true);
          try { await api("DELETE", "/marcadores/" + p.id); if (atual) location.hash = "#entrada"; avisar(tr`Marcador “${p.nome}” removido.`); fechar(); } catch (e) { setErro((e as Error).message); setIndo(false); }
        }}>{tr("Excluir")}</button></div>
    </Dialogo>
  );
}

function NovoMarcador({ pai, edita, marcadores: todos, fechar, avisar }: { edita?: Pasta; pai: number; marcadores: Pasta[]; fechar: () => void; avisar: (t: string) => void }) {
  // Ao editar, o "pai" é o marcador mais próximo que contém este.
  const marcadores = edita ? todos.filter((m) => m.id !== edita.id && !m.nome.startsWith(edita.nome + "/")) : todos;
  const acima = edita && marcadores.filter((m) => edita.nome.startsWith(m.nome + "/")).sort((a, b) => b.nome.length - a.nome.length)[0];
  const [nome, setNome] = useState(edita ? edita.nome.slice(acima ? acima.nome.length + 1 : 0) : "");
  const [sob, setSob] = useState(acima?.id ?? pai);
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  return (
    <Dialogo titulo={edita ? tr("Editar marcador") : tr("Novo marcador")} fechar={fechar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        setIndo(true);
        try {
          if (edita) {
            const p = marcadores.find((m) => m.id === sob);
            await api("PATCH", "/marcadores/" + edita.id, { nome: (p ? p.nome + "/" : "") + nome });
          } else await api("POST", "/marcadores", { nome, pai: sob, cor: "" });
          avisar(edita ? tr("Marcador alterado.") : tr`Marcador “${nome}” criado.`);
          fechar();
        } catch (x) { setErro((x as Error).message); setIndo(false); }
      }}>
        <label htmlFor="nm">{tr("Nome do marcador")}</label>
        <div className="campo"><input id="nm" autoFocus required maxLength={100} value={nome} onChange={(e) => setNome(e.target.value)} /></div>
        {marcadores.length > 0 && <>
          <label htmlFor="pai">{tr("Aninhar em")}</label>
          <div className="campo"><select id="pai" value={sob} onChange={(e) => setSob(Number(e.target.value))}>
            <option value={0}>{tr("Nenhum")}</option>{marcadores.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></div></>}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio" disabled={indo}>{edita ? tr("Salvar") : tr("Criar")}</button></div>
      </form>
    </Dialogo>
  );
}
