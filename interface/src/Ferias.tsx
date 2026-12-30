import { useState } from "react";
import { api, type Ferias, type Preferencias } from "./api";
import { textoDe, textoParaHTML } from "./citacao";
import { EditorDeTexto } from "./Compositor";
import { tr } from "./idioma";

const doisDigitos = (n: number) => String(n).padStart(2, "0");
export const diaDe = (d: Date) => `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
/** A resposta automática está valendo hoje? */
export const feriasAgora = (f: Ferias) => f.ativa && f.inicio <= diaDe(new Date()) && (!f.fim || f.fim >= diaDe(new Date()));

/** O aviso no alto da tela, enquanto a resposta automática está ligada. */
export function FaixaFerias({ encerrar }: { encerrar: () => Promise<void> }) {
  const [indo, setIndo] = useState(false);
  return (
    <div className="faixa-ferias" role="status"><strong>{tr("Sua resposta automática de férias está ativada.")}</strong>
      <button type="button" disabled={indo} onClick={async () => { setIndo(true); await encerrar(); setIndo(false); }}>{tr("Encerrar agora")}</button>
      <a href="#configuracoes/geral/ferias">{tr("Configurações de férias")}</a></div>
  );
}

export function ConfigFerias({ pref, salvas, avisar }: { pref: Preferencias; salvas: (f: Ferias) => void; avisar: (t: string) => void }) {
  const de = (f: Ferias): Ferias => ({ ...f, inicio: f.inicio || diaDe(new Date()) });
  const [f, setF] = useState(() => de(pref.ferias)), [temFim, setTemFim] = useState(!!pref.ferias.fim), [indo, setIndo] = useState(false), [erro, setErro] = useState(""), [giro, setGiro] = useState(0);
  const mudar = (x: Partial<Ferias>) => { setErro(""); setF((y) => ({ ...y, ...x })); };
  const mudou = JSON.stringify({ ...f, fim: temFim ? f.fim : "", fuso: "" }) !== JSON.stringify({ ...de(pref.ferias), fuso: "" });
  const vazia = !f.assunto.trim() && !(f.simples ? f.texto.trim() : textoDe(f.html).trim() || /<img/i.test(f.html));
  const salvar = async () => {
    if (f.ativa && vazia) return setErro(tr("Escreva o assunto ou a mensagem da resposta automática."));
    if (f.ativa && temFim && !f.fim) return setErro(tr("Informe o último dia, ou desmarque essa opção."));
    setIndo(true);
    try {
      const r = await api<Ferias>("PUT", "/ferias", { ...f, fim: temFim ? f.fim : "", fuso: Intl.DateTimeFormat().resolvedOptions().timeZone });
      salvas(r); setF(r); setTemFim(!!r.fim);
      avisar(r.ativa ? tr("Resposta automática ativada.") : tr("Resposta automática salva. Ela está desativada."));
    } catch (e) { setErro((e as Error).message); }
    setIndo(false);
  };
  const alternarSimples = () => {
    if (f.simples) mudar({ simples: false, html: textoParaHTML(f.texto) }); else mudar({ simples: true, texto: textoDe(f.html) });
    setGiro(giro + 1);
  };
  return (
    <section className="opcoes ferias" id="ferias">
      <h2>{tr("Resposta automática de férias")}</h2>
      <p className="explica">{tr("Responde sozinha a quem escrever para você, mesmo com o Hmail fechado. Quem mandar várias mensagens recebe a resposta no máximo uma vez a cada 4 dias.")}</p>
      {([[false, tr("Resposta automática de férias desativada")], [true, tr("Resposta automática de férias ativada")]] as const).map(([v, t]) => (
        <label key={t} className="opcao"><input type="radio" name="ferias" checked={f.ativa === v} onChange={() => mudar({ ativa: v })} /><span><strong>{t}</strong></span></label>))}
      <div className="ferias-campos">
        <div className="ferias-dias">
          <label>{tr("Primeiro dia:")}<input type="date" required value={f.inicio} onChange={(e) => mudar({ inicio: e.target.value })} /></label>
          <span><label className="ferias-fim"><input type="checkbox" checked={temFim} onChange={(e) => { setErro(""); setTemFim(e.target.checked); }} />{tr("Último dia:")}</label>
            <input type="date" aria-label={tr("Último dia")} disabled={!temFim} min={f.inicio} value={temFim ? f.fim : ""} onChange={(e) => mudar({ fim: e.target.value })} /></span>
        </div>
        <label className="ferias-assunto">{tr("Assunto:")}<input type="text" maxLength={200} value={f.assunto} onChange={(e) => mudar({ assunto: e.target.value })} /></label>
        <div className="ferias-mensagem"><span>{tr("Mensagem:")}</span>
          {f.simples ? <textarea aria-label={tr("Mensagem da resposta automática")} rows={8} value={f.texto} onChange={(e) => mudar({ texto: e.target.value })} />
            : <EditorDeTexto key={giro} inicial={f.html} rotulo={tr("Mensagem da resposta automática")} limite={300} avisar={avisar} aoMudar={(html) => mudar({ html })} />}
          <button type="button" className="texto" onClick={alternarSimples}>{f.simples ? tr("Formatação avançada »") : tr("« Texto sem formatação")}</button></div>
        <label className="opcao"><input type="checkbox" checked={f.soContatos} onChange={(e) => mudar({ soContatos: e.target.checked })} /><span><strong>{tr("Enviar resposta apenas às pessoas que estão nos meus Contatos")}</strong></span></label>
      </div>
      <p className="explica">{tr("Spam e listas de e-mail não recebem a resposta.")}</p>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {(mudou || indo) && <div className="salvar-assinaturas"><button type="button" className="cheio" disabled={indo} onClick={salvar}>{tr("Salvar alterações")}</button>
        <button type="button" className="texto" disabled={indo} onClick={() => { setErro(""); setF(de(pref.ferias)); setTemFim(!!pref.ferias.fim); setGiro(giro + 1); }}>{tr("Cancelar")}</button></div>}
    </section>
  );
}
