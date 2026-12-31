import type { Preferencias } from "./api";
import { Linha, Opcoes, useAjustes } from "./Ajustes";
import { VISOES } from "./Agenda";
import type { PrefAgenda, Visao } from "./agenda";
import { Lembretes } from "./AgendaEvento";
import { nomeDoDia } from "./repeticao";
import { tr } from "./idioma";

export default function ConfigAgenda({ pref, mudarPref, avisar }: { pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<boolean>; avisar: (t: string) => void }) {
  const { v, mudar, pe } = useAjustes(pref, mudarPref, avisar), a = v.agenda, m = (x: Partial<PrefAgenda>) => mudar({ agenda: { ...a, ...x } });
  return (
    <>
      <Linha t={tr("Visualização padrão")}><select aria-label={tr("Visualização padrão")} value={a.visao} onChange={(e) => m({ visao: e.target.value as Visao })}>{VISOES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Linha>
      <Linha t={tr("A semana começa em")}><select aria-label={tr("A semana começa em")} value={a.semana} onChange={(e) => m({ semana: Number(e.target.value) as PrefAgenda["semana"] })}>{([0, 1, 6] as const).map((d) => <option key={d} value={d}>{nomeDoDia(d)}</option>)}</select></Linha>
      <Linha t={tr("Fins de semana")}><Opcoes nome="fds" atual={a.fimDeSemana} mudar={(fimDeSemana) => m({ fimDeSemana })} lista={[[true, tr("Mostrar sábado e domingo")], [false, tr("Ocultar sábado e domingo")]]} /></Linha>
      <Linha t={tr("Eventos recusados")}><Opcoes nome="recusados" atual={a.recusados} mudar={(recusados) => m({ recusados })} lista={[[true, tr("Mostrar os eventos que recusei")], [false, tr("Ocultar os eventos que recusei")]]} /></Linha>
      <Linha t={tr("Duração padrão")}><select aria-label={tr("Duração padrão")} value={a.duracao} onChange={(e) => m({ duracao: Number(e.target.value) })}>{[...new Set([15, 20, 30, 45, 60, 90, 120, a.duracao])].sort((x, y) => x - y).map((n) => <option key={n} value={n}>{tr`${n} minutos`}</option>)}</select></Linha>
      <Linha t={tr("Lembretes dos eventos")} nota={tr("valem para os próximos eventos que você criar")}><Lembretes ls={a.lembretes} dia={false} mudar={(lembretes) => m({ lembretes })} /></Linha>
      <Linha t={tr("Lembretes dos eventos de dia inteiro")}><Lembretes ls={a.lembretesDia} dia mudar={(lembretesDia) => m({ lembretesDia })} /></Linha>
      <Linha t={tr("Convites recebidos")}><Opcoes nome="convites" atual={a.convites} mudar={(convites) => m({ convites })} lista={[["todos", tr("Colocar todos na agenda")], ["conhecidos", tr("Colocar só os de quem eu conheço"), tr("Contatos e pessoas para quem você já escreveu. Os outros entram quando você responder.")], ["nunca", tr("Colocar só depois que eu responder")]]} /></Linha>
      {pe}
    </>
  );
}
