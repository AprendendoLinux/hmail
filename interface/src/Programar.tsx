import { useState } from "react";
import { Botao, Dialogo, Icone } from "./pecas";
import { dataProgramada } from "./util";
import { tr, local } from "./idioma";

const em = (d: Date, dias: number, h: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + dias, h);
const FUSO = Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, " ");

/** As sugestões mudam com a hora: no fim do dia, "hoje à tarde" já não serve. */
export function sugestoes(agora = new Date()): [string, Date][] {
  const h = agora.getHours() + agora.getMinutes() / 60, dia = agora.getDay(), r: [string, Date][] = [];
  if (h < 7.5) r.push([tr("Hoje de manhã"), em(agora, 0, 8)]);
  if (h < 12.5) r.push([tr("Hoje à tarde"), em(agora, 0, 13)]);
  r.push([tr("Amanhã de manhã"), em(agora, 1, 8)]);
  if (r.length < 3) r.push([tr("Amanhã à tarde"), em(agora, 1, 13)]);
  if (dia !== 0) r[2] = [tr("Segunda-feira de manhã"), em(agora, (8 - dia) % 7 || 7, 8)];
  return r.slice(0, 3);
}

export function Programar({ fechar, programar }: { fechar: () => void; programar: (d: Date) => void }) {
  const [outra, setOutra] = useState(false);
  const ultima = new Date(localStorage.getItem("hmail.programado") ?? 0);
  const ir = (d: Date) => { localStorage.setItem("hmail.programado", d.toISOString()); programar(d); };
  if (outra) return <EscolherHora fechar={fechar} programar={ir} />;
  return (
    <Dialogo titulo={tr("Programar envio")} fechar={fechar}>
      <p className="fuso">{FUSO}</p>
      <ul className="horas">
        {+ultima > Date.now() + 60000 && <li><button type="button" onClick={() => ir(ultima)}><span>{tr("Último horário programado")}</span><span>{dataProgramada(ultima)}</span></button></li>}
        {sugestoes().map(([t, d]) => <li key={t}><button type="button" onClick={() => ir(d)}><span>{t}</span><span>{dataProgramada(d)}</span></button></li>)}
        <li><button type="button" onClick={() => setOutra(true)}><Icone n="event" /><span>{tr("Escolher data e hora")}</span></button></li>
      </ul>
    </Dialogo>
  );
}

const mesAno = new Intl.DateTimeFormat(local, { month: "long", year: "numeric" }), porExtenso = new Intl.DateTimeFormat(local, { dateStyle: "full" });
const dois = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;

function EscolherHora({ fechar, programar }: { fechar: () => void; programar: (d: Date) => void }) {
  const hoje = new Date(), [dia, setDia] = useState(() => iso(em(hoje, 1, 8))), [hora, setHora] = useState("08:00");
  const [mes, setMes] = useState(() => new Date(em(hoje, 1, 8).setDate(1)));
  const inicio = new Date(mes.getFullYear(), mes.getMonth(), 1 - mes.getDay());
  const dias = Array.from({ length: 42 }, (_, i) => new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i));
  const quando = new Date(`${dia}T${hora}`), passou = !(+quando > Date.now() + 30000);
  const ir = (d: string) => { setDia(d); const x = new Date(d + "T00:00"); if (+x && d >= iso(hoje)) setMes(new Date(x.getFullYear(), x.getMonth(), 1)); };
  return (
    <Dialogo titulo={tr("Escolher data e hora")} fechar={fechar}>
      <form onSubmit={(e) => { e.preventDefault(); if (!passou) programar(quando); }}>
        <div className="escolher-hora">
          <div className="calendario">
            <div className="calendario-topo"><strong>{mesAno.format(mes)}</strong>
              <Botao n="chevron_left" dica={tr("Mês anterior")} desligado={mes <= hoje} onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() - 1, 1))} />
              <Botao n="chevron_right" dica={tr("Próximo mês")} onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() + 1, 1))} /></div>
            <div className="dias">{["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => <span key={i} aria-hidden="true">{d}</span>)}
              {dias.map((d) => <button key={iso(d)} type="button" disabled={iso(d) < iso(hoje)} aria-pressed={iso(d) === dia} aria-label={porExtenso.format(d)}
                className={(d.getMonth() !== mes.getMonth() ? "fora " : "") + (iso(d) === iso(hoje) ? "hoje" : "")} onClick={() => ir(iso(d))}>{d.getDate()}</button>)}</div>
          </div>
          <div className="campos-hora">
            <label htmlFor="prog-dia">{tr("Data")}</label><div className="campo"><input id="prog-dia" type="date" required min={iso(hoje)} value={dia} onChange={(e) => ir(e.target.value)} /></div>
            <label htmlFor="prog-hora">{tr("Hora")}</label><div className="campo"><input id="prog-hora" type="time" required value={hora} onChange={(e) => setHora(e.target.value)} /></div>
            <small>{FUSO}</small>
          </div>
        </div>
        {passou && dia && hora && <p className="erro" role="alert">{tr("Escolha uma hora no futuro.")}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button className="cheio" disabled={passou}>{tr("Programar envio")}</button></div>
      </form>
    </Dialogo>
  );
}
