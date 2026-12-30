import { useEffect, useState, type ReactNode } from "react";
import { ErroApi, ler, type Config } from "./api";
import { Rodape } from "./pecas";
import { tr, local } from "./idioma";

interface Conferencia { resultado: string; com: string }
interface Resumo { id: string; data: string | null; demora: number | null; de: string; para: string; assunto: string; spf: Conferencia; dkim: Conferencia; dmarc: Conferencia; texto: string }

const AJUDA = "https://hmail.henrique.tec.br/uso/#";
const MOSTRAR = 1 << 19; // um anexo grande travaria a página; copiar e baixar levam tudo

function demora(s: number) {
  const [n, um, varios] = s < 60 ? [s, tr("segundo"), tr("segundos")] : s < 3600 ? [Math.floor(s / 60), tr("minuto"), tr("minutos")] : s < 86400 ? [Math.floor(s / 3600), tr("hora"), tr("horas")] : [Math.floor(s / 86400), tr("dia"), tr("dias")];
  return tr`entregue após ${n} ${n === 1 ? um : varios}`;
}

async function copiar(t: string) {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* sem HTTPS o navegador só aceita o jeito antigo */ }
  const a = document.createElement("textarea");
  a.value = " "; a.readOnly = true; a.style.cssText = "position:fixed;top:0;opacity:0";
  // O texto vai direto no evento: desenhar megabytes num campo travaria a página.
  a.addEventListener("copy", (e) => { e.clipboardData?.setData("text/plain", t); e.preventDefault(); });
  document.body.append(a); a.select();
  const foi = document.execCommand("copy");
  a.remove();
  return foi;
}

/** "Mostrar original": abre em outra aba. */
export function Original({ id }: { id: string }) {
  const [r, setR] = useState<Resumo>(), [erro, setErro] = useState<ErroApi>(), [versao, setVersao] = useState(""), [copia, setCopia] = useState("");
  useEffect(() => {
    document.title = tr("Mensagem original - Hmail");
    ler<Config>("/config").then((c) => setVersao(c.versao), () => {});
    ler<Resumo>(`/mensagens/${id}/original`).then(setR, setErro);
  }, [id]);
  useEffect(() => { if (!copia) return; const t = setTimeout(() => setCopia(""), 2500); return () => clearTimeout(t); }, [copia]);
  if (erro) return <div className="cheia"><p>{erro.status === 401 ? tr("Entre no Hmail para ver esta mensagem.") : erro.message}</p><a className="contorno" href="/">{tr("Ir para o Hmail")}</a></div>;
  if (!r) return <div className="cheia"><img src="/hmail.svg" alt={tr("Abrindo a mensagem")} width="72" className="pulsa" /></div>;
  const linha = (nome: string, v: ReactNode) => v ? <tr><th scope="row">{nome}</th><td>{v}</td></tr> : null;
  const conferencia = (nome: string, c: Conferencia, texto: string) => c.resultado && linha(nome + ":", <><span className={/FAIL|ERROR/.test(c.resultado) ? "ruim" : undefined}>{texto}</span> <a href={AJUDA + nome.toLowerCase()} target="_blank" rel="noreferrer" aria-label={tr`Saiba mais sobre ${nome}`}>{tr("Saiba mais")}</a></>);
  const { spf, dkim, dmarc } = r;
  return (
    <div className="original">
      <header>
        <h1>{tr("Mensagem original")}</h1>
        <table><tbody>
          {linha(tr("ID da mensagem"), r.id && <span className="id">{r.id}</span>)}
          {linha(tr("Criado em:"), r.data && new Date(r.data).toLocaleString(local, { dateStyle: "long", timeStyle: "short" }) + (r.demora === null ? "" : ` (${demora(r.demora)})`))}
          {linha(tr("De:"), r.de)}
          {linha(tr("Para:"), r.para)}
          {linha(tr("Assunto:"), r.assunto)}
          {conferencia("SPF", spf, spf.resultado + (spf.com && tr` com o IP ${spf.com}`))}
          {conferencia("DKIM", dkim, `'${dkim.resultado}'` + (dkim.com && tr` com o domínio ${dkim.com}`))}
          {conferencia("DMARC", dmarc, `'${dmarc.resultado}'`)}
        </tbody></table>
        <div className="original-acoes">
          <a href={`/api/mensagens/${id}/original?baixar=1`} download>{tr("Baixar mensagem original")}</a>
          <button type="button" className="cheio" onClick={async () => setCopia(await copiar(r.texto) ? tr("Copiado") : tr("Não foi possível copiar"))}><span aria-live="polite">{copia || tr("Copiar para a área de transferência")}</span></button>
        </div>
      </header>
      <main>
        {r.texto.length > MOSTRAR && <p className="explica">{tr("A mensagem é grande, e aqui aparece só o começo. Copiar e baixar levam a mensagem inteira.")}</p>}
        <pre>{r.texto.slice(0, MOSTRAR)}</pre>
      </main>
      <Rodape versao={versao} />
    </div>
  );
}
