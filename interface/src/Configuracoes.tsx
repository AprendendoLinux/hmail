import { useCallback, useEffect, useState } from "react";
import { api, ler, type AcoesFiltro, type Filtro, type Pasta, type Preferencias } from "./api";
import { Dialogo, Icone } from "./pecas";
import type { EstadoPainel } from "./Pesquisa";

interface Props { aba: "geral" | "filtros"; pref: Preferencias; mudarPref: (p: Preferencias) => Promise<void>; pastas: Pasta[]; avisar: (t: string) => void; abrirPainel: (e: EstadoPainel) => void; versao: number }

export function Configuracoes({ aba, pref, mudarPref, pastas, avisar, abrirPainel, versao }: Props) {
  return (
    <div className="config">
      <h1>Configurações</h1>
      <nav className="abas" aria-label="Seções das configurações">
        <a href="#configuracoes/geral" aria-current={aba === "geral" ? "page" : undefined}>Geral</a>
        <a href="#configuracoes/filtros" aria-current={aba === "filtros" ? "page" : undefined}>Filtros</a>
      </nav>
      {aba === "geral" ? (
        <fieldset className="opcoes">
          <legend>Lista de mensagens</legend>
          {([[true, "Agrupar por conversa", "As respostas ficam juntas, em uma linha só, como no Gmail."], [false, "Mensagens individuais", "Cada mensagem aparece em sua própria linha. Arquivar, excluir ou marcar vale só para ela."]] as [boolean, string, string][]).map(([v, t, d]) => (
            <label key={t} className="opcao"><input type="radio" name="agrupar" checked={pref.agrupar === v} onChange={() => mudarPref({ ...pref, agrupar: v })} /><span><strong>{t}</strong><small>{d}</small></span></label>
          ))}
        </fieldset>
      ) : <Filtros {...{ pastas, avisar, abrirPainel, versao }} />}
    </div>
  );
}

export function descrever(a: AcoesFiltro, pastas: Pasta[]): string[] {
  const r: string[] = [];
  if (a.arquivar) r.push("Pular a entrada");
  if (a.lida) r.push("Marcar como lida");
  if (a.estrela) r.push("Marcar com estrela");
  if (a.marcador) r.push(`Aplicar o marcador “${a.marcador}”` + (pastas.length && !pastas.some((p) => p.papel === "marcador" && p.nome === a.marcador) ? " (não existe mais)" : ""));
  if (a.encaminhar) r.push(`Encaminhar para ${a.encaminhar}`);
  if (a.excluir) r.push("Excluir");
  if (a.nuncaSpam) r.push("Nunca enviar para o spam");
  return r;
}

function Filtros({ pastas, avisar, abrirPainel, versao }: Pick<Props, "pastas" | "avisar" | "abrirPainel" | "versao">) {
  const [fs, setFs] = useState<Filtro[]>();
  const [erro, setErro] = useState("");
  const [apaga, setApaga] = useState<Filtro>();
  const carregar = useCallback(() => { setErro(""); ler<Filtro[]>("/filtros").then(setFs, (e) => setErro(e.message)); }, []);
  useEffect(carregar, [carregar, versao]);
  return (
    <section className="filtros">
      <p className="explica">Os filtros organizam as mensagens assim que elas chegam, mesmo com o Hmail fechado. O resultado aparece também no Outlook e no celular.</p>
      {erro ? <p className="erro">{erro} <button type="button" className="texto" onClick={carregar}>Tentar de novo</button></p> : !fs ? <div className="carregando" aria-label="Carregando" /> : !fs.length ? <p className="vazio">Você ainda não tem filtros.</p> : (
        <ul>{fs.map((f) => (
          <li key={f.id}>
            <div><p>Corresponde a: <strong>{f.busca}</strong></p><p>Faz: {descrever(f.acoes, pastas).join(", ")}</p></div>
            <span><button type="button" className="texto" onClick={() => abrirPainel({ busca: f.busca, passo: "criterios", filtro: f })}>Editar</button><button type="button" className="texto" onClick={() => setApaga(f)}>Excluir</button></span>
          </li>
        ))}</ul>
      )}
      <button type="button" className="contorno" onClick={() => abrirPainel({ busca: "", passo: "criterios" })}><Icone n="add" />Criar filtro</button>
      {apaga && (
        <Dialogo titulo="Excluir este filtro?" fechar={() => setApaga(undefined)}>
          <p>As próximas mensagens que correspondem a <strong>{apaga.busca}</strong> deixam de ser organizadas. As que já chegaram ficam como estão.</p>
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setApaga(undefined)}>Cancelar</button>
            <button type="button" className="cheio" onClick={async () => { try { await api("DELETE", "/filtros/" + apaga.id); avisar("Filtro excluído."); } catch (e) { avisar((e as Error).message); } setApaga(undefined); carregar(); }}>Excluir filtro</button></div>
        </Dialogo>
      )}
    </section>
  );
}
