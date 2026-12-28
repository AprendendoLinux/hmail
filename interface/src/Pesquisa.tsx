import { useEffect, useState, type FormEvent } from "react";
import { api, ler, type AcoesFiltro, type Filtro, type Lista, type Pasta } from "./api";
import { Botao, Icone } from "./pecas";
import { lerConsulta, marcadorNaBusca, montarConsulta, type Campos } from "./consulta";
import { FUSO } from "./util";

export interface EstadoPainel { busca: string; passo: "criterios" | "acoes"; filtro?: Filtro }
export const semAcoes: AcoesFiltro = { arquivar: false, lida: false, estrela: false, marcador: "", excluir: false, nuncaSpam: false, encaminhar: "" };
const PERIODOS: [string, string][] = [["1", "1 dia"], ["3", "3 dias"], ["7", "1 semana"], ["14", "2 semanas"], ["30", "1 mês"], ["60", "2 meses"], ["180", "6 meses"], ["365", "1 ano"]];

interface Props { estado: EstadoPainel; pastas: Pasta[]; individual: boolean; mudar: (e?: EstadoPainel) => void; pesquisar: (q: string) => void; avisar: (t: string) => void; salvou: () => void }

/** Painel que abre embaixo da busca: primeiro os critérios, depois o que o filtro faz. */
export function PainelPesquisa({ estado, pastas, individual, mudar, pesquisar, avisar, salvou }: Props) {
  const [c, setC] = useState<Campos>(() => lerConsulta(estado.busca));
  const [erro, setErro] = useState("");
  const marcadores = pastas.filter((p) => p.papel === "marcador");
  const por = <K extends keyof Campos>(k: K, v: Campos[K]) => { setC((x) => ({ ...x, [k]: v })); setErro(""); };
  const consulta = montarConsulta(c);
  const texto = (k: "de" | "para" | "assunto" | "palavras" | "sem", nome: string, dica = "") => (
    <><label htmlFor={"p-" + k}>{nome}</label><input id={"p-" + k} type="text" autoFocus={k === "de"} value={c[k]} placeholder={dica} onChange={(e) => por(k, e.target.value)} autoComplete="off" /></>
  );
  async function seguir() {
    try {
      await ler(`/filtros/conferir?q=${encodeURIComponent(consulta)}`);
      mudar({ ...estado, busca: consulta, passo: "acoes" });
    } catch (e) { setErro((e as Error).message); }
  }
  if (estado.passo === "acoes") return <Acoes {...{ estado, marcadores, individual, mudar, avisar, salvou }} />;
  const onde: [string, string][] = [["", "Todos os e-mails"], ["em:entrada", "Entrada"], ["está:com-estrela", "Com estrela"], ["em:enviados", "Enviados"], ["em:rascunhos", "Rascunhos"], ["em:spam", "Spam"], ["em:lixeira", "Lixeira"], ["em:qualquer-lugar", "E-mails, spam e lixeira"], ["está:não-lida", "Não lidas"], ["está:lida", "Lidas"]];
  const opcoes = [...onde, ...marcadores.map((m): [string, string] => [marcadorNaBusca(m.nome), m.nome])];
  if (c.onde && !opcoes.some(([v]) => v === c.onde)) opcoes.push([c.onde, c.onde]);
  return (
    <form className="painel-busca" aria-label="Busca avançada" onSubmit={(e) => { e.preventDefault(); if (consulta) pesquisar(consulta); else setErro("Preencha pelo menos um campo."); }}>
      <div className="grade-busca">
        {texto("de", "De")}{texto("para", "Para")}{texto("assunto", "Assunto")}{texto("palavras", "Contém as palavras")}{texto("sem", "Não tem")}
        <label htmlFor="p-tam">Tamanho</label>
        <div className="juntos"><select aria-label="Maior ou menor" value={c.tamOp} onChange={(e) => por("tamOp", e.target.value as "maior")}><option value="maior">maior que</option><option value="menor">menor que</option></select>
          <input id="p-tam" type="text" inputMode="numeric" value={c.tam} onChange={(e) => por("tam", e.target.value.replace(/\D/g, "").slice(0, 6))} />
          <select aria-label="Unidade" value={c.tamUn} onChange={(e) => por("tamUn", e.target.value as "M")}><option value="M">MB</option><option value="K">KB</option></select></div>
        {!estado.filtro && <>
          <label htmlFor="p-data">Período</label>
          <div className="juntos"><select aria-label="Intervalo" value={c.periodo} onChange={(e) => por("periodo", e.target.value)}>{PERIODOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
            <span>de</span><input id="p-data" type="date" value={c.data} onChange={(e) => por("data", e.target.value)} /></div>
          <label htmlFor="p-onde">Pesquisar em</label>
          <select id="p-onde" value={c.onde} onChange={(e) => por("onde", e.target.value)}>{opcoes.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></>}
      </div>
      <label className="marca-linha"><input type="checkbox" checked={c.anexo} onChange={(e) => por("anexo", e.target.checked)} />Tem anexo</label>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="dialogo-pe"><button type="button" className="texto" onClick={seguir}>{estado.filtro ? "Continuar" : "Criar filtro"}</button><button className="cheio">Pesquisar</button></div>
    </form>
  );
}

function Acoes({ estado, marcadores, individual, mudar, avisar, salvou }: { estado: EstadoPainel; marcadores: Pasta[] } & Pick<Props, "individual" | "mudar" | "avisar" | "salvou">) {
  const f = estado.filtro;
  const [a, setA] = useState<AcoesFiltro>(f?.acoes ?? semAcoes);
  const [usaMarcador, setUsaMarcador] = useState(!!f?.acoes.marcador);
  const [usaEncaminhar, setUsaEncaminhar] = useState(!!f?.acoes.encaminhar);
  const [novo, setNovo] = useState<string>();
  const [aplicar, setAplicar] = useState(false);
  const [quantas, setQuantas] = useState<number>();
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    ler<Lista>(`/conversas?q=${encodeURIComponent(estado.busca)}&individual=1&fuso=${FUSO}`, c.signal).then((l) => setQuantas(l.total), () => {});
    return () => c.abort();
  }, [estado.busca]);
  const caixa = (k: "arquivar" | "lida" | "estrela" | "excluir" | "nuncaSpam", t: string) => (
    <label className="marca-linha"><input type="checkbox" checked={a[k]} onChange={(e) => { setA({ ...a, [k]: e.target.checked }); setErro(""); }} />{t}</label>
  );
  async function salvar(e: FormEvent) {
    e.preventDefault();
    setIndo(true); setErro("");
    try {
      let marcador = usaMarcador ? a.marcador : "";
      if (usaMarcador && novo !== undefined) {
        await api("POST", "/marcadores", { nome: novo, pai: 0, cor: "" });
        marcador = novo.trim();
        setNovo(undefined); setA({ ...a, marcador });
      }
      if (usaMarcador && !marcador) throw new Error("Escolha o marcador.");
      const acoes = { ...a, marcador, encaminhar: usaEncaminhar ? a.encaminhar : "" };
      await api(f ? "PUT" : "POST", "/filtros" + (f ? "/" + f.id : ""), { busca: estado.busca, acoes, aplicar });
      avisar(aplicar ? "Filtro salvo. Aplicando às mensagens que já existem…" : f ? "Filtro atualizado." : "Filtro criado.");
      salvou();
      mudar(undefined);
    } catch (x) { setErro((x as Error).message); setIndo(false); }
  }
  return (
    <form className="painel-busca" aria-label="O que o filtro faz" onSubmit={salvar}>
      <div className="painel-cabeca"><Botao n="arrow_back" dica="Voltar aos critérios" onClick={() => mudar({ ...estado, passo: "criterios" })} />
        <p>Quando chegar uma mensagem que corresponda a <strong>{estado.busca}</strong>:</p></div>
      {caixa("arquivar", "Pular a entrada (arquivar)")}
      {caixa("lida", "Marcar como lida")}
      {caixa("estrela", "Marcar com estrela")}
      <div className="marca-linha"><label><input type="checkbox" checked={usaMarcador} onChange={(e) => setUsaMarcador(e.target.checked)} />Aplicar o marcador</label>
        <select aria-label="Marcador do filtro" value={novo !== undefined ? "+" : a.marcador} onChange={(e) => { setUsaMarcador(true); if (e.target.value === "+") setNovo(""); else { setNovo(undefined); setA({ ...a, marcador: e.target.value }); } }}>
          <option value="">Escolher…</option>{a.marcador && !marcadores.some((m) => m.nome === a.marcador) && <option value={a.marcador}>{a.marcador} (não existe mais)</option>}
          {marcadores.map((m) => <option key={m.id} value={m.nome}>{m.nome}</option>)}<option value="+">Novo marcador…</option></select>
        {novo !== undefined && <input type="text" aria-label="Nome do novo marcador" placeholder="Nome do marcador" autoFocus required maxLength={100} value={novo} onChange={(e) => setNovo(e.target.value)} />}</div>
      <div className="marca-linha"><label><input type="checkbox" checked={usaEncaminhar} onChange={(e) => setUsaEncaminhar(e.target.checked)} />Encaminhar para</label>
        {usaEncaminhar && <input type="email" aria-label="Endereço para encaminhar" autoFocus={!a.encaminhar} required placeholder="nome@exemplo.com.br" value={a.encaminhar} onChange={(e) => setA({ ...a, encaminhar: e.target.value })} />}</div>
      {caixa("excluir", "Excluir (mover para a lixeira)")}
      {caixa("nuncaSpam", "Nunca enviar para o spam")}
      <hr />
      <label className="marca-linha"><input type="checkbox" checked={aplicar} disabled={!quantas} onChange={(e) => setAplicar(e.target.checked)} />
        {quantas === undefined ? "Aplicar também às mensagens que já existem" : quantas === 0 ? "Nenhuma mensagem existente corresponde"
          : `Aplicar também ${quantas === 1 ? "à mensagem que já existe" : `às ${quantas.toLocaleString("pt-BR")} mensagens que já existem`}`}</label>
      {aplicar && !individual && <p className="nota"><Icone n="filter_alt" t={16} /> Só as mensagens que correspondem mudam, não a conversa inteira.</p>}
      {aplicar && usaEncaminhar && <p className="nota">O encaminhamento vale só para as mensagens que ainda vão chegar.</p>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="dialogo-pe"><button type="button" className="texto" onClick={() => mudar(undefined)}>Cancelar</button><button className="cheio" disabled={indo}>{f ? "Atualizar filtro" : "Criar filtro"}</button></div>
    </form>
  );
}
