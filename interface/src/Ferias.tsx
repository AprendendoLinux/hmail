import { useEffect, useState } from "react";
import { api, type Ferias, type FeriasDeFora } from "./api";
import { textoDe, textoParaHTML } from "./citacao";
import { EditorDeTexto } from "./Compositor";
import { Linha, Opcao, Opcoes } from "./Ajustes";
import { local, tr } from "./idioma";
import { Icone } from "./pecas";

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

/** A resposta automática do SOGo, ou de outro programa, que ainda vale: o Hmail só mostra, quem muda é o programa. */
export function useFeriasDeFora() {
  const [f, setF] = useState<FeriasDeFora | null>(null);
  useEffect(() => { let vivo = true; api<FeriasDeFora | null>("GET", "/ferias/de-fora").then((x) => vivo && setF(x && (!x.fim || x.fim >= diaDe(new Date())) ? x : null), () => {}); return () => { vivo = false; }; }, []);
  return f;
}
export const deForaAgora = (f: FeriasDeFora | null) => !!f && f.inicio <= diaDe(new Date());

export function FaixaFeriasDeFora({ f }: { f: FeriasDeFora }) {
  return <div className="faixa-ferias" role="status"><strong>{f.sogo ? tr("A resposta automática de férias do SOGo está ativada.") : tr("Uma resposta automática de outro programa está ativada.")}</strong><a href="#configuracoes/geral/ferias">{tr("Ver a resposta")}</a></div>;
}

const porExtenso = (d: string) => new Date(d + "T12:00").toLocaleDateString(local, { day: "numeric", month: "long", year: "numeric" });

export const quandoDeFora = (f: FeriasDeFora) => (f.inicio && f.fim ? tr`De ${porExtenso(f.inicio)} a ${porExtenso(f.fim)}` : f.inicio ? tr`Desde ${porExtenso(f.inicio)}, sem data para acabar` : f.fim ? tr`Até ${porExtenso(f.fim)}` : tr("Sem data para acabar")) + (f.parcial ? tr(", só em alguns dias da semana ou horários") : "");

function DeFora({ f, ativa }: { f: FeriasDeFora; ativa: boolean }) {
  return (
    <div className="ferias-de-fora" role="note"><Icone n="info" t={18} /><div>
      <p><strong>{f.sogo ? tr("Você também tem uma resposta automática no SOGo.") : tr("Você também tem uma resposta automática em outro programa.")}</strong> {f.sogo ? <a href="#configuracoes/filtros/sogo">{tr("Trazer para o Hmail")}</a> : tr("Para mudar isso, use o próprio programa.")}{ativa && " " + tr("Com as duas ativadas, a do Hmail tem preferência.")}</p>
      <dl><dt>{tr("Quando:")}</dt><dd>{quandoDeFora(f)}</dd>
        {f.assunto && <><dt>{tr("Assunto:")}</dt><dd>{f.assunto}</dd></>}{f.texto && <><dt>{tr("Mensagem:")}</dt><dd className="texto-de-fora">{f.texto}</dd></>}</dl>
    </div></div>
  );
}

/** O que falta para a resposta automática poder ser ligada. */
export function faltaNasFerias(f: Ferias, temFim: boolean) {
  const vazia = !f.assunto.trim() && !(f.simples ? f.texto.trim() : textoDe(f.html).trim() || /<img/i.test(f.html));
  return f.ativa && vazia ? tr("Escreva o assunto ou a mensagem da resposta automática.") : f.ativa && temFim && !f.fim ? tr("Informe o último dia, ou desmarque essa opção.") : "";
}

export function ConfigFerias({ f, mudar, temFim, mudarTemFim, erro, avisar }: { f: Ferias; mudar: (x: Partial<Ferias>) => void; temFim: boolean; mudarTemFim: (v: boolean) => void; erro: string; avisar: (t: string) => void }) {
  const [giro, setGiro] = useState(0), deFora = useFeriasDeFora();
  const alternarSimples = () => {
    if (f.simples) mudar({ simples: false, html: textoParaHTML(f.texto) }); else mudar({ simples: true, texto: textoDe(f.html) });
    setGiro(giro + 1);
  };
  return (
    <Linha id="ferias" classe="ferias" t={tr("Resposta automática de férias")} nota={tr("envia uma resposta automática às mensagens recebidas, mesmo com o Hmail fechado. Quem mandar várias mensagens recebe a resposta no máximo uma vez a cada 4 dias. Spam e listas de e-mail não recebem")}>
      {deFora && <DeFora f={deFora} ativa={f.ativa} />}
      <Opcoes nome="ferias" atual={f.ativa} mudar={(ativa) => mudar({ ativa })} lista={[[false, tr("Resposta automática de férias desativada")], [true, tr("Resposta automática de férias ativada")]]} />
      <div className="ferias-campos">
        <label htmlFor="ferias-de">{tr("Primeiro dia:")}</label>
        <div className="ferias-dias"><input id="ferias-de" type="date" required value={f.inicio} onChange={(e) => mudar({ inicio: e.target.value })} />
          <span><label><input type="checkbox" checked={temFim} onChange={(e) => mudarTemFim(e.target.checked)} />{tr("Último dia:")}</label>
            <input type="date" aria-label={tr("Último dia")} disabled={!temFim} min={f.inicio} value={temFim ? f.fim : ""} onChange={(e) => mudar({ fim: e.target.value })} /></span></div>
        <label htmlFor="ferias-assunto">{tr("Assunto:")}</label><input id="ferias-assunto" type="text" maxLength={200} value={f.assunto} onChange={(e) => mudar({ assunto: e.target.value })} />
        <span>{tr("Mensagem:")}</span>
        <div className="ferias-mensagem">
          {f.simples ? <textarea aria-label={tr("Mensagem da resposta automática")} rows={6} value={f.texto} onChange={(e) => mudar({ texto: e.target.value })} />
            : <EditorDeTexto key={giro} inicial={f.html} rotulo={tr("Mensagem da resposta automática")} limite={300} avisar={avisar} aoMudar={(html) => mudar({ html })} />}
          <button type="button" className="elo" onClick={alternarSimples}>{f.simples ? tr("Formatação avançada »") : tr("« Texto sem formatação")}</button></div>
      </div>
      <div className="ferias-contatos"><Opcao tipo="checkbox" t={tr("Enviar resposta apenas às pessoas que estão nos meus Contatos")} marcada={f.soContatos} mudar={(soContatos) => mudar({ soContatos })} /></div>
      {erro && <p className="erro" role="alert">{erro}</p>}
    </Linha>
  );
}
