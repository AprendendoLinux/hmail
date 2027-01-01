import "./agenda.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { ler } from "./api";
import { FUSO_LOCAL, hora, iso, limites, mesmoDia, quandoTexto } from "./agenda";
import { avisos, tocar } from "./notificar";
import { Botao, Icone } from "./pecas";
import { mudarTarefa, temHora, type LembreteAviso } from "./tarefas";
import { tr } from "./idioma";

// O que já foi visto fica no navegador, para o aviso não voltar ao recarregar nem repetir em cada aba.
const CHAVE = "hmail.lembrados", lidos = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(CHAVE) ?? "{}"); } catch { return {}; } };
const anotar = (tipo: "v" | "n", chave: string) => { const antigos = Date.now() - 40 * 864e5; localStorage.setItem(CHAVE, JSON.stringify({ ...Object.fromEntries(Object.entries(lidos()).filter(([, t]) => t > antigos)), [tipo + chave]: Date.now() })); };
/** Só uma das abas toca e mostra a notificação. */
const primeira = async (chave: string) => { const vez = () => { if (lidos()["n" + chave]) return false; anotar("n", chave); return true; }; return navigator.locks ? navigator.locks.request("hmail-lembrar", vez) : vez(); };

function falta(l: LembreteAviso, agora: number) {
  if (l.tarefa) return l.prazo ? tr("O prazo é hoje") : temHora(l.tarefa) ? tr("Tarefa para agora") : tr("Tarefa para hoje");
  const [ini, fim] = limites(l.evento!), m = Math.round((+ini - agora) / 6e4);
  if (l.evento!.diaInteiro) return quandoTexto({ ini, fim, dia: true });
  if (m > 0 && m < 60) return m === 1 ? tr("Começa em 1 minuto") : tr`Começa em ${m} minutos`;
  if (m <= 0) return m > -2 ? tr("Começa agora") : tr`Começou às ${hora(ini)}`;
  return mesmoDia(ini, new Date(agora)) ? tr`Hoje, às ${hora(ini)}` : quandoTexto({ ini, fim, dia: false });
}

/** Os avisos dos eventos e das tarefas, com o Hmail aberto em qualquer tela. `vez` muda quando a agenda muda. */
export default function Lembretes({ vez }: { vez: number }) {
  const [ls, setLs] = useState<LembreteAviso[]>([]), [agora, setAgora] = useState(Date.now), [mostra, setMostra] = useState<LembreteAviso[]>([]), ler1 = useRef(0);
  const buscar = useCallback(() => { ler1.current = Date.now(); ler<LembreteAviso[]>(`/agenda/lembretes?fuso=${encodeURIComponent(FUSO_LOCAL)}`).then(setLs, () => {}); }, []);
  useEffect(() => { const t = setTimeout(buscar, vez ? 800 : 2500); return () => clearTimeout(t); }, [vez, buscar]);
  useEffect(() => { const t = setInterval(() => { setAgora(Date.now()); if (Date.now() - ler1.current > 10 * 6e4) buscar(); }, 5000), s = (e: StorageEvent) => { if (e.key === CHAVE) setAgora(Date.now()); }; addEventListener("storage", s); return () => { clearInterval(t); removeEventListener("storage", s); }; }, [buscar]);
  useEffect(() => {
    const vistos = lidos(), na = ls.filter((l) => +new Date(l.quando) <= agora && !vistos["v" + l.chave] && (l.tarefa || +limites(l.evento!)[1] > agora));
    // Vários avisos do mesmo evento viram um só: o mais recente.
    const por = new Map(na.map((l) => [l.tarefa?.id ?? l.evento!.uid + l.evento!.instancia, l]));
    setMostra([...por.values()]);
    for (const l of por.values()) if (!vistos["n" + l.chave]) primeira(l.chave).then((minha) => {
      if (!minha) return;
      const a = avisos(); if (a.som) tocar();
      if (!a.notificar || document.hasFocus()) return;
      const n = new Notification(l.tarefa?.titulo || l.evento!.titulo || tr("(Sem título)"), { body: [falta(l, Date.now()), l.evento?.local].filter(Boolean).join("\n"), tag: "hmail-l" + l.chave, icon: "/hmail-192.png", silent: a.som });
      n.onclick = () => { window.focus(); location.hash = l.tarefa ? "#tarefas" : `#agenda/dia/${iso(limites(l.evento!)[0])}`; n.close(); };
    });
  }, [ls, agora]);
  const dispensar = (l: LembreteAviso) => { for (const x of ls) if ((x.tarefa?.id ?? x.evento!.uid + x.evento!.instancia) === (l.tarefa?.id ?? l.evento!.uid + l.evento!.instancia) && +new Date(x.quando) <= Date.now()) anotar("v", x.chave); setAgora(Date.now()); };
  if (!mostra.length) return null;
  return (
    <div className="lembrar" role="alert" aria-label={tr("Lembretes")}>{mostra.slice(0, 4).map((l) => (
      <div key={l.chave} className="lembrar-um"><Icone n={l.tarefa ? "task_alt" : "notifications"} /><div><strong>{l.tarefa?.titulo || l.evento?.titulo || tr("(Sem título)")}</strong><span>{falta(l, agora)}{l.evento?.local && ` · ${l.evento.local}`}</span>
        <p>{l.tarefa?.nota && <a className="elo" href={"#notas/nota/" + l.tarefa.nota} onClick={() => dispensar(l)}>{tr("Abrir nota")}</a>}{l.evento?.link && <a className="elo" href={l.evento.link} target="_blank" rel="noopener noreferrer" onClick={() => dispensar(l)}>{tr("Entrar na reunião")}</a>}
          {l.tarefa ? <button type="button" className="elo" onClick={() => { dispensar(l); mudarTarefa(l.tarefa!, { feita: true }).catch(() => {}); }}>{tr("Concluir")}</button> : <a className="elo" href={`#agenda/dia/${iso(limites(l.evento!)[0])}`} onClick={() => dispensar(l)}>{tr("Ver na agenda")}</a>}</p></div>
        <Botao n="close" dica={tr("Dispensar")} t={18} onClick={() => dispensar(l)} /></div>))}</div>
  );
}
