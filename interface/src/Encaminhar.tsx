import { useCallback, useEffect, useState } from "react";
import { api, ler, type Encaminhamento, type Encaminhando, type Eu, type Preferencias } from "./api";
import { Linha, Opcao, useAjustes } from "./Ajustes";
import { Desistiu } from "./chaves";
import { Dialogo, Icone } from "./pecas";
import { Formulario } from "./Perfil";
import type { EstadoPainel } from "./Pesquisa";
import { useProva } from "./Seguranca";
import { local, tr } from "./idioma";

const DIAS = 7;
const faltam = (desde: string) => Math.ceil(DIAS - (Date.now() - new Date(desde).getTime()) / 864e5);
/** O aviso no alto da tela só aparece nos primeiros dias. */
export const avisaEncaminhando = (e: Encaminhando | null) => !!e && faltam(e.desde) > 0;

export function FaixaEncaminhando({ e }: { e: Encaminhando }) {
  const n = Math.min(DIAS, faltam(e.desde));
  return (
    <div className="faixa-ferias" role="status"><span>{tr("Você está encaminhando uma cópia dos seus e-mails para")} <strong>{e.para}</strong>. {n === 1 ? tr("Este aviso termina em 1 dia.") : tr`Este aviso termina em ${n} dias.`}</span>
      <a href="#configuracoes/encaminhar">{tr("Configurações de encaminhamento")}</a></div>
  );
}

interface Props { conta: Eu; pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<boolean>; avisar: (t: string) => void; abrirPainel: (e: EstadoPainel) => void; mudouEncaminhar: (e: Encaminhando | null) => void }

export function Encaminhar(p: Props) {
  const [e, setE] = useState<Encaminhamento>(), [falha, setFalha] = useState("");
  const carregar = useCallback(() => { setFalha(""); ler<Encaminhamento>("/encaminhamento").then(setE, (x) => setFalha(x.message)); }, []);
  useEffect(carregar, [carregar]);
  if (falha) return <p className="erro">{falha} <button type="button" className="elo" onClick={carregar}>{tr("Tentar de novo")}</button></p>;
  return e ? <Escolhas {...p} e={e} setE={setE} /> : <div className="carregando" aria-label={tr("Carregando")} />;
}

const COPIAS: [string, string][] = [["manter", tr("manter a cópia do Hmail na Caixa de entrada")], ["lida", tr("marcar a cópia do Hmail como lida")], ["arquivar", tr("arquivar a cópia do Hmail")], ["excluir", tr("excluir a cópia do Hmail")]];

function Escolhas({ conta, pref, mudarPref, avisar, abrirPainel, mudouEncaminhar, e, setE }: Props & { e: Encaminhamento; setE: (f: (e?: Encaminhamento) => Encaminhamento | undefined) => void }) {
  const gravado = { ativo: !!e.atual, para: e.atual?.para ?? "", copia: e.atual?.copia ?? "manter", semSpam: e.atual?.semSpam ?? true };
  const [r, setR] = useState<Partial<typeof gravado>>({}), [erro, setErro] = useState(""), [novo, setNovo] = useState(false), [tira, setTira] = useState(""), [codigo, setCodigo] = useState(""), [indo, setIndo] = useState(false);
  const lista = [...new Set([...(e.atual ? [e.atual.para] : []), ...e.enderecos])], v = { ...gravado, ...r }, para = lista.includes(v.para) ? v.para : lista[0] ?? "";
  // Com o encaminhamento desligado, o resto não muda nada.
  const mudou = v.ativo ? !gravado.ativo || para !== gravado.para || v.copia !== gravado.copia || v.semSpam !== gravado.semSpam : gravado.ativo;
  const { provar, janela } = useProva(false);
  const recebeu = (x: Encaminhamento) => { setE(() => x); setR({}); mudouEncaminhar(x.atual && { para: x.atual.para, desde: x.atual.desde }); };
  const { pe } = useAjustes(pref, mudarPref, avisar, { mudou, salvar: async () => {
    setErro("");
    try { recebeu(await api<Encaminhamento>("PUT", "/encaminhamento", { ...v, para })); return true; } catch (x) { setErro((x as Error).message); return false; }
  } });
  const mudar = (x: Partial<typeof gravado>) => { setErro(""); setR((y) => ({ ...y, ...x })); };
  const pedir = async (email: string) => { await provar(() => api("POST", "/encaminhamento/enderecos", { email })); setCodigo(""); setErro(""); setE((x) => x && { ...x, pendente: email }); };
  const agir = async (f: () => Promise<unknown>) => { setIndo(true); setErro(""); try { await f(); } catch (x) { if (!(x instanceof Desistiu)) setErro((x as Error).message); } setIndo(false); };
  const confirmar = () => agir(async () => {
    const { email } = await api<{ email: string }>("POST", "/encaminhamento/enderecos/confirmar", { codigo });
    setE((x) => x && { ...x, pendente: "", enderecos: [...new Set([...x.enderecos, email])].sort() }); setCodigo(""); mudar({ ativo: true, para: email });
    avisar(tr("Endereço confirmado. Clique em Salvar alterações para começar a encaminhar."));
  });
  return (
    <>
      <Linha t={tr("Encaminhamento")} classe="encaminhar" nota={tr("envia para outro endereço uma cópia do que chega, mesmo com o Hmail fechado")}>
        <Opcao nome="encaminhar" t={tr("Desativar encaminhamento")} marcada={!v.ativo} mudar={() => mudar({ ativo: false })} />
        <div className="encaminhar-para">
          <Opcao nome="encaminhar" t={tr("Encaminhar uma cópia do e-mail de entrada para")} marcada={v.ativo} desligada={!lista.length} mudar={() => mudar({ ativo: true })} />
          {lista.length ? (
            <select aria-label={tr("Endereço de encaminhamento")} value={para} onChange={(x) => { const n = x.target.value; if (n.startsWith("-")) setTira(n.slice(1)); else mudar({ ativo: true, para: n }); }}>
              {lista.map((x) => <option key={x}>{x}</option>)}
              <optgroup label={tr("Remover")}>{lista.map((x) => <option key={x} value={"-" + x}>{tr`Remover ${x}`}</option>)}</optgroup></select>
          ) : <span className="sem-endereco">{tr("(adicione um endereço abaixo)")}</span>}
          <label>{tr("e")} <select aria-label={tr("O que fazer com a cópia do Hmail")} disabled={!lista.length} value={v.copia} onChange={(x) => mudar({ ativo: true, copia: x.target.value })}>{COPIAS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        </div>
        <div className="encaminhar-spam"><Opcao tipo="checkbox" t={tr("Não encaminhar mensagens marcadas como spam")} d={tr("Recomendado. Quem repassa spam pode acabar bloqueado pelo servidor de destino.")} marcada={v.semSpam} desligada={!v.ativo} mudar={(semSpam) => mudar({ semSpam })} /></div>
        {e.pendente && (
          <form className="encaminhar-codigo" onSubmit={(x) => { x.preventDefault(); confirmar(); }}>
            <p><Icone n="mail" t={18} /><span>{tr("Mandamos um código de 8 números para")} <strong>{e.pendente}</strong>{tr(". Digite-o aqui para confirmar que o endereço é seu. Ele vale por 15 minutos.")}</span></p>
            <div><input type="text" aria-label={tr("Código de confirmação")} inputMode="numeric" autoComplete="one-time-code" placeholder="0000 0000" required maxLength={12} value={codigo} onChange={(x) => setCodigo(x.target.value)} />
              <button className="simples" disabled={indo}>{tr("Confirmar")}</button>
              <button type="button" className="elo" disabled={indo} onClick={() => agir(async () => { await pedir(e.pendente); avisar(tr("Mandamos um código novo. O anterior não vale mais.")); })}>{tr("Enviar outro código")}</button>
              <button type="button" className="elo" disabled={indo} onClick={() => agir(async () => { await api("DELETE", "/encaminhamento/pendente"); setE((x) => x && { ...x, pendente: "" }); })}>{tr("Cancelar")}</button></div>
          </form>
        )}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button type="button" className="simples adicionar-endereco" disabled={!e.mandaEmails} onClick={() => setNovo(true)}>{tr("Adicionar um endereço de encaminhamento")}</button>
        {!e.mandaEmails && <p>{tr("O administrador ainda não definiu o remetente dos e-mails do Hmail. Sem ele, não dá para mandar o código que confirma o endereço.")}</p>}
        {e.outros.length > 0 && <p className="encaminhar-outros"><Icone n="info" t={18} /><span>{tr("Fora daqui, outro programa (como o SOGo) também encaminha para")} <strong>{new Intl.ListFormat(local).format(e.outros)}</strong>. {e.doSOGo ? <a href="#configuracoes/filtros/sogo">{tr("Trazer para o Hmail")}</a> : tr("Para mudar isso, use o próprio programa.")}</span></p>}
        <p className="encaminhar-dica">{tr("Dica: Você também pode encaminhar apenas alguns dos seus e-mails")} <button type="button" className="elo" onClick={() => abrirPainel({ busca: "", passo: "criterios" })}>{tr("criando um filtro!")}</button></p>
      </Linha>
      {pe}
      {novo && (
        <Formulario titulo={tr("Adicionar um endereço de encaminhamento")} botao={tr("Enviar código")} fechar={() => setNovo(false)} enviar={async (d) => { try { await pedir(String(d.get("email")).trim().toLowerCase()); setNovo(false); } catch (x) { if (!(x instanceof Desistiu)) throw x; } }}>
          <p>{tr("Vamos mandar um código para esse endereço, para confirmar que ele é seu. Nada é encaminhado antes disso.")}</p>
          <label htmlFor="enc">{tr("Endereço de e-mail")}</label><div className="campo"><input id="enc" name="email" type="email" autoComplete="off" required autoFocus placeholder={tr("nome@exemplo.com.br")} /></div>
        </Formulario>
      )}
      {tira && (
        <Dialogo titulo={tr("Remover este endereço?")} fechar={() => setTira("")}>
          <p>{e.atual?.para === tira ? tr`Os e-mails de ${conta.email} deixam de ser encaminhados para ${tira}.` : tr`Para voltar a encaminhar para ${tira}, será preciso confirmar o endereço de novo.`}</p>
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setTira("")}>{tr("Cancelar")}</button>
            <button type="button" className="cheio" disabled={indo} onClick={() => agir(async () => { const x = tira; setTira(""); recebeu(await api<Encaminhamento>("DELETE", "/encaminhamento/enderecos/" + encodeURIComponent(x))); avisar(tr("Endereço removido.")); })}>{tr("Remover")}</button></div>
        </Dialogo>
      )}
      {janela}
    </>
  );
}
