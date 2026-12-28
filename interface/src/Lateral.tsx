import { useState } from "react";
import { api, type Pasta } from "./api";
import { Botao, Dialogo, Icone, Menu } from "./pecas";
import { CORES } from "./util";

const itens: [string, string, string][] = [
  ["entrada", "Entrada", "inbox"], ["estrela", "Com estrela", "star"], ["enviados", "Enviados", "send"], ["rascunhos", "Rascunhos", "draft"],
  ["todos", "Todos os e-mails", "all_inbox"], ["spam", "Spam", "report"], ["lixeira", "Lixeira", "delete"],
];

export function Lateral({ pastas, visao, contatos, avisar, estreita }: { pastas: Pasta[]; visao: string; contatos: boolean; avisar: (t: string) => void; estreita: boolean }) {
  const [novo, setNovo] = useState<{ pai: number }>();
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
    <a key={v} href={"#" + v} className={"item" + (visao === v ? " ativo" : "") + (forte ? " forte" : "")} aria-current={visao === v ? "page" : undefined} title={estreita ? nome : undefined}>
      <Icone n={visao === v && icone !== "star" ? icone + "-fill" : icone} /><span className="nome">{nome}</span>{n > 0 && <span className="conta-n">{n.toLocaleString("pt-BR")}</span>}
    </a>
  );
  const conta = (papel: string) => pastas.find((p) => p.papel === papel);

  return (
    <nav className="lateral" aria-label="Pastas e marcadores">
      <button type="button" className="escrever" disabled data-dica="Escrever chega na próxima fase"><Icone n="edit" t={24} /><span>Escrever</span></button>
      {itens.map(([v, nome, ic]) => {
        const p = conta(v);
        const n = v === "rascunhos" ? p?.total ?? 0 : v === "entrada" || v === "spam" ? p?.naoLidas ?? 0 : 0;
        return item(v, nome, ic, n, v === "entrada" && n > 0);
      })}
      <a href="#contatos" className={"item so-movel" + (contatos ? " ativo" : "")}><Icone n="contacts" /><span className="nome">Contatos</span></a>
      <a href="#configuracoes/geral" className="item so-movel"><Icone n="settings" /><span className="nome">Configurações</span></a>
      <div className="titulo-marcadores"><h2>Marcadores</h2><Botao n="add" dica="Criar novo marcador" onClick={() => setNovo({ pai: 0 })} /></div>
      {linhas.map(({ p, nivel, nome, filhos }) => (
        <div key={p.id} className={"item marcador" + (visao === "marcador:" + p.id ? " ativo" : "") + (p.naoLidas ? " forte" : "")} style={{ "--nivel": nivel } as React.CSSProperties}>
          <a href={"#marcador/" + p.id} title={p.nome} aria-current={visao === "marcador:" + p.id ? "page" : undefined}>
            <span className={"etq cor-" + (p.cor || "padrao")}><Icone n={p.cor ? "label-fill" : "label"} /></span><span className="nome">{nome}</span>
            {p.naoLidas > 0 && <span className="conta-n">{p.naoLidas.toLocaleString("pt-BR")}</span>}
          </a>
          {filhos && <button type="button" className={"seta" + (fechados.has(p.nome) ? "" : " aberta")} aria-expanded={!fechados.has(p.nome)} aria-label={`Submarcadores de ${nome}`} onClick={() => alternar(p.nome)}><Icone n="arrow_drop_down" t={18} /></button>}
          <Menu botao={(abrir, aberto) => <Botao n="more_vert" dica={`Opções de ${nome}`} className={"mais" + (aberto ? " aberto" : "")} t={18} onClick={abrir} />}>
            {(fechar) => (
              <>
                <p className="menu-titulo">Cor do marcador</p>
                <div className="cores">{CORES.map((c) => (
                  <button key={c} type="button" className={"cor cor-" + (c || "padrao")} aria-label={c || "sem cor"} title={c || "sem cor"} aria-pressed={p.cor === c}
                    onClick={() => { fechar(); api("PATCH", "/marcadores/" + p.id, { cor: c }).catch((e) => avisar(e.message)); }}>{p.cor === c && <Icone n="check" t={16} />}</button>
                ))}</div>
                <button type="button" role="menuitem" className="menu-item" onClick={() => { fechar(); setNovo({ pai: p.id }); }}><Icone n="add" />Adicionar submarcador</button>
              </>
            )}
          </Menu>
        </div>
      ))}
      {!marcadores.length && <p className="vazio-marcadores">Crie marcadores para organizar as conversas.</p>}
      {novo && <NovoMarcador pai={novo.pai} marcadores={marcadores} fechar={() => setNovo(undefined)} avisar={avisar} />}
    </nav>
  );
}

function NovoMarcador({ pai, marcadores, fechar, avisar }: { pai: number; marcadores: Pasta[]; fechar: () => void; avisar: (t: string) => void }) {
  const [nome, setNome] = useState("");
  const [sob, setSob] = useState(pai);
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  return (
    <Dialogo titulo="Novo marcador" fechar={fechar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        setIndo(true);
        try {
          await api("POST", "/marcadores", { nome, pai: sob, cor: "" });
          avisar(`Marcador “${nome}” criado.`);
          fechar();
        } catch (x) { setErro((x as Error).message); setIndo(false); }
      }}>
        <label htmlFor="nm">Nome do marcador</label>
        <div className="campo"><input id="nm" autoFocus required maxLength={100} value={nome} onChange={(e) => setNome(e.target.value)} /></div>
        {marcadores.length > 0 && <>
          <label htmlFor="pai">Aninhar em</label>
          <div className="campo"><select id="pai" value={sob} onChange={(e) => setSob(Number(e.target.value))}>
            <option value={0}>Nenhum</option>{marcadores.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></div></>}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>Cancelar</button><button className="cheio" disabled={indo}>Criar</button></div>
      </form>
    </Dialogo>
  );
}
