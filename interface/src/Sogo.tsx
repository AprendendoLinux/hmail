import { useCallback, useEffect, useState } from "react";
import { api, ler, type AcoesFiltro, type Encaminhando, type Ferias, type FeriasDeFora } from "./api";
import { descrever } from "./Configuracoes";
import { quandoDeFora } from "./Ferias";
import { conforme, idioma, tr } from "./idioma";
import { Dialogo, Icone } from "./pecas";

interface Regra { tipo: "ferias" | "encaminha" | "filtro"; pode: boolean; motivo?: string; notas?: string[]; busca?: string; acoes?: AcoesFiltro; para?: string[]; copia?: string; ferias?: FeriasDeFora; termos?: string[] }
export interface Trazido { ferias: Ferias; encaminha: Encaminhando | null }

const jeito = () => "?" + new URLSearchParams({ lingua: idioma === "pt-BR" ? "" : idioma, fuso: Intl.DateTimeFormat().resolvedOptions().timeZone });

const NOTAS: Record<string, string> = {
  todas: tr("Passa a valer também para as mensagens que um filtro interrompia."),
  lixeira: tr("No SOGo, apagava de vez. No Hmail, vai para a Lixeira."),
  copia: tr("No SOGo, uma cópia ficava na Caixa de entrada por causa do encaminhamento. No Hmail, a mensagem sai de lá."),
  troca: tr("Substitui o texto de férias que estava guardado no Hmail."),
};

function Porque({ r }: { r: Regra }) {
  if (r.motivo === "endereco") return <>{tr`O endereço ${r.acoes?.encaminhar || r.para?.[0] || ""} ainda não foi confirmado.`} <a href="#configuracoes/encaminhar">{tr("Confirmar em Encaminhamento")}</a></>;
  return <>{({
    condicao: tr("Usa um critério que os filtros do Hmail não têm."), acao: tr("Faz algo que os filtros do Hmail não fazem."),
    parar: tr("Depende de um filtro que interrompe os seguintes: ou vêm todos, ou nenhum."), varios: tr("Encaminha para mais de um endereço, e o Hmail encaminha para um só."),
    "ja-tem": r.tipo === "ferias" ? tr("A do Hmail está ativada e tem preferência.") : tr("O Hmail já encaminha para outro endereço."),
    horario: tr("Só responde em alguns dias da semana ou horários, e o Hmail não tem essa opção."), muitos: tr("O Hmail chegou ao limite de filtros."),
  } as Record<string, string>)[r.motivo ?? ""] ?? tr("É uma regra especial, que o Hmail não sabe editar.")}</>;
}

function Item({ r }: { r: Regra }) {
  const a = r.acoes;
  return (
    <li><Icone n={r.tipo === "ferias" ? "event" : r.tipo === "encaminha" ? "forward" : "filter_alt"} t={18} /><div>
      {r.tipo === "ferias" && r.ferias ? <p><strong>{tr("Resposta automática de férias")}</strong><br />{quandoDeFora(r.ferias)}{r.ferias.assunto && <><br />{tr("Assunto:")} {r.ferias.assunto}</>}</p>
        : r.tipo === "encaminha" ? <p><strong>{tr`Encaminhar todos os e-mails para ${(r.para ?? []).join(", ")}`}</strong><br />{r.copia === "manter" ? tr("Mantém a cópia na Caixa de entrada.") : tr("Não deixa cópia na Caixa de entrada.")}{r.pode && " " + tr("O spam não é encaminhado.")}</p>
        : r.pode && a ? <p>{tr("Corresponde a:")} <strong>{r.busca}</strong><br />{tr("Faz isto:")} {descrever(a, []).join(", ") || tr("Deixar na Caixa de entrada, fora dos filtros seguintes")}</p>
        : <p><strong>{r.termos?.length ? tr`Filtro com ${r.termos.map((t) => conforme(`“${t}”`, `“${t}”`, `„${t}“`)).join(", ")}` : tr("Filtro")}</strong></p>}
      {!r.pode && <p className="suave"><Porque r={r} /></p>}{r.notas?.map((n) => <p key={n} className="suave">{NOTAS[n]}</p>)}
    </div></li>
  );
}

/** As regras do SOGo que ainda valem junto com as do Hmail, e o botão que as traz. */
export function DoSOGo({ avisar, mudou }: { avisar: (t: string) => void; mudou: (x: Trazido) => void }) {
  const [e, setE] = useState<{ regras: Regra[]; veio: boolean }>(), [janela, setJanela] = useState<"" | "trazer" | "desfazer">(""), [indo, setIndo] = useState(false), [erro, setErro] = useState("");
  const carregar = useCallback(() => { ler<{ regras: Regra[]; veio: boolean }>("/sogo" + jeito()).then((x) => { setE(x); if (location.hash.endsWith("/sogo") && x.regras.length) { history.replaceState(null, "", "#configuracoes/filtros"); setJanela("trazer"); } }, () => {}); }, []);
  useEffect(carregar, [carregar]);
  if (!e || !e.regras.length && !e.veio) return null;
  const vem = e.regras.filter((r) => r.pode), ficam = e.regras.filter((r) => !r.pode), n = e.regras.length;
  const fazer = async (m: "POST" | "DELETE", pronto: string) => {
    setIndo(true); setErro("");
    try { mudou(await api<Trazido>(m, "/sogo" + jeito())); avisar(pronto); } catch (x) { setErro((x as Error).message); setIndo(false); }
  };
  const fechar = () => { if (!indo) { setJanela(""); setErro(""); } };
  return (
    <><div className="do-sogo" role="note"><Icone n="info" t={18} /><div>
      {n > 0 && <p><strong>{n === 1 ? tr("Há 1 regra do SOGo valendo junto com as do Hmail.") : tr`Há ${n} regras do SOGo valendo junto com as do Hmail.`}</strong> {vem.length > 0 ? tr("Traga para cá e edite tudo em um lugar só.") : tr("O Hmail não consegue trazer.")}</p>}
      {n > 0 && <button type="button" className="simples" onClick={() => setJanela("trazer")}>{vem.length ? tr("Trazer para o Hmail") : tr("Ver as regras")}</button>}
      {e.veio && <p>{tr("Você trouxe regras do SOGo para o Hmail.")} <button type="button" className="elo" onClick={() => setJanela("desfazer")}>{tr("Desfazer")}</button></p>}
    </div></div>
      {janela === "trazer" && (
        <Dialogo classe="trazer-sogo" titulo={vem.length ? tr("Trazer regras do SOGo") : tr("Regras do SOGo")} fechar={fechar}>
          {vem.length > 0 && <><p>{tr("Elas passam para o Hmail, onde você pode editar. Nada é apagado no SOGo, e dá para desfazer.")}</p><h3>{tr("Vêm para o Hmail")}</h3><ul>{vem.map((r, i) => <Item key={i} r={r} />)}</ul></>}
          {ficam.length > 0 && <><h3>{tr("Continuam no SOGo")}</h3><ul>{ficam.map((r, i) => <Item key={i} r={r} />)}</ul></>}
          {vem.length > 0 && <p className="trazer-depois"><Icone n="info" t={18} /><span>{tr("Depois, mude estas regras só no Hmail. O SOGo continua mostrando as antigas, sem efeito. Se você mudar uma regra lá, ela volta a valer.")}</span></p>}
          {erro && <p className="erro" role="alert">{erro}</p>}
          <div className="dialogo-pe"><button type="button" className="texto" disabled={indo} onClick={fechar}>{vem.length ? tr("Cancelar") : tr("Fechar")}</button>{vem.length > 0 && <button type="button" className="cheio" disabled={indo} onClick={() => fazer("POST", tr("Regras trazidas para o Hmail."))}>{indo ? tr("Aguarde...") : tr("Trazer")}</button>}</div>
        </Dialogo>
      )}
      {janela === "desfazer" && (
        <Dialogo titulo={tr("Desfazer e voltar às regras do SOGo?")} fechar={fechar}>
          <p>{tr("O que veio do SOGo sai do Hmail, mesmo o que você mudou aqui, e as regras de lá voltam a valer. As que você criou no Hmail continuam.")}</p>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <div className="dialogo-pe"><button type="button" className="texto" disabled={indo} onClick={fechar}>{tr("Cancelar")}</button><button type="button" className="cheio" disabled={indo} onClick={() => fazer("DELETE", tr("As regras do SOGo voltaram a valer."))}>{indo ? tr("Aguarde...") : tr("Desfazer")}</button></div>
        </Dialogo>
      )}
    </>
  );
}
