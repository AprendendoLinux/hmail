import type { ReactNode } from "react";
import type { CaixaEntrada, Preferencias } from "./api";
import { Botao, Icone } from "./pecas";
import { TemasRapidos, type Escolha } from "./Temas";
import { tr } from "./idioma";

type Mudar = (p: Partial<Preferencias>) => unknown;
const TIPOS: [CaixaEntrada["tipo"], string, boolean, string][] = [
  ["padrao", tr("Padrão"), false, tr("Todas as mensagens em uma lista só.")], ["importantes", tr("Importantes primeiro"), false, tr("As importantes em cima, e o resto embaixo.")],
  ["nao-lidas", tr("Não lidas primeiro"), false, tr("As que faltam ler em cima, e o resto embaixo.")], ["estrela", tr("Com estrela primeiro"), false, tr("As marcadas com estrela em cima, e o resto embaixo.")],
  ["prioritaria", tr("Caixa prioritária"), true, tr("Até três seções que você escolhe, e o resto embaixo.")], ["varias", tr("Várias Caixas de entrada"), true, tr("A Caixa de entrada ao lado de pesquisas que você escolhe.")],
];
const LEITURA: [Preferencias["leitura"], string][] = [["sem", tr("Sem divisão")], ["direita", tr("À direita da caixa de entrada")], ["abaixo", tr("Abaixo da caixa de entrada")]];
const DENSIDADE: [Preferencias["densidade"], string][] = [["padrao", tr("Padrão")], ["normal", tr("Normal")], ["compacta", tr("Compacta")]];

/** O desenho de cada opção. */
function Mini({ de }: { de: string }) {
  const l = (y: number, x = 0, w = 72) => <path key={`${x}-${y}`} d={`M${x} ${y}h${w}`} className="risco" />, t = (x: number, y: number, w = 12) => <path key={`t${x}-${y}`} d={`M${x} ${y}h${w}`} className="traco" />;
  const pontos = (x: number, y: number, n: number) => Array.from({ length: n }, (_, i) => <g key={i}><circle cx={x} cy={y + i * 9} r="2" className={"ponto p" + i} /><path d={`M${x + 5} ${y + i * 9}h${68 - x - 8}`} className="traco claro" /></g>);
  const icone = (n: string, cor: string) => <g transform="translate(49 4)" style={{ color: cor }}><Icone n={n} t={16} /></g>;
  const d: Record<string, ReactNode> = {
    padrao: [10, 20, 30, 40].map((y) => l(y)), importantes: <>{t(4, 5)}{l(24)}{t(4, 30)}{icone("label_important", "#f0a400")}</>, "nao-lidas": <>{t(4, 5)}{l(24)}{t(4, 30)}{icone("mail", "#1a73e8")}</>, estrela: <>{t(4, 5)}{l(24)}{t(4, 30)}{icone("star", "#f0a400")}</>,
    prioritaria: <>{t(4, 5)}{l(17)}{t(4, 22)}{l(34)}{t(4, 39)}</>, varias: <><path d="M30 0v50" className="risco" />{[10, 20, 30, 40].map((y) => l(y, 0, 30))}{t(34, 5)}{l(17, 30, 42)}{t(34, 22)}{l(34, 30, 42)}{t(34, 39)}</>,
    sem: [10, 20, 30, 40].map((y) => l(y)), direita: <><path d="M30 0v50" className="risco" />{[10, 20, 30, 40].map((y) => l(y, 0, 30))}{t(42, 7, 20)}{pontos(36, 16, 4)}</>, abaixo: <>{[7, 14].map((y) => l(y))}{l(21)}{t(14, 27, 30)}{pontos(8, 35, 2)}</>,
    "d-padrao": [16, 33].map((y) => l(y)), "d-normal": [12, 25, 38].map((y) => l(y)), "d-compacta": [8, 16, 24, 32, 40].map((y) => l(y)),
  };
  return <svg className="mini" width="72" height="50" viewBox="0 0 72 50" aria-hidden="true">{d[de]}</svg>;
}

function Grupo<T extends string>({ nome, titulo, lista, atual, mudar, desenho }: { nome: string; titulo: string; lista: [T, string, ReactNode?][]; atual: T; mudar: (v: T) => void; desenho?: (v: T) => string }) {
  return (
    <fieldset className="rapidas-grupo"><legend>{titulo}</legend>
      {lista.map(([v, t, extra]) => <div key={v} className="rapidas-opcao"><label><input type="radio" name={nome} checked={atual === v} onChange={() => mudar(v)} /><span>{t}</span>{desenho && <Mini de={desenho(v)} />}</label>{extra}</div>)}
    </fieldset>
  );
}

export const tipoCaixa = TIPOS;
export const escolherLeitura = LEITURA;
export const escolherDensidade = DENSIDADE;

/** "Configurações Rápidas": abre ao lado da lista, e cada escolha vale na hora. */
export function Rapidas({ pref, mudarPref, fechar, mudarTema, verTemas }: { mudarTema: (e: Escolha) => void; verTemas: () => void; pref: Preferencias; mudarPref: Mudar; fechar: () => void }) {
  return (
    <aside className="rapidas-painel" aria-label={tr("Configurações Rápidas")} onKeyDown={(e) => { if (e.key === "Escape") fechar(); }}>
      <header><h2>{tr("Configurações Rápidas")}</h2><Botao n="close" dica={tr("Fechar")} onClick={fechar} /></header>
      <a className="contorno" href="#configuracoes/geral" onClick={fechar}>{tr("Ver todas as configurações")}</a>
      <div className="rapidas-rolagem">
        <Grupo nome="r-densidade" titulo={tr("Densidade")} lista={DENSIDADE} atual={pref.densidade} mudar={(densidade) => mudarPref({ densidade })} desenho={(v) => "d-" + v} />
        <TemasRapidos pref={pref} mudar={mudarTema} verTudo={verTemas} />
        <Grupo nome="r-caixa" titulo={tr("Tipo de Caixa de entrada")} lista={TIPOS.map(([v, t, tem]): [CaixaEntrada["tipo"], string, ReactNode?] => [v, t, tem && <a href="#configuracoes/caixa" onClick={fechar} aria-label={tr("Personalizar ") + t}>{tr("Personalizar")}</a>])} atual={pref.caixa.tipo} mudar={(tipo) => mudarPref({ caixa: { ...pref.caixa, tipo } })} desenho={(v) => v} />
        <Grupo nome="r-leitura" titulo={tr("Painel de leitura")} lista={LEITURA} atual={pref.leitura} mudar={(leitura) => mudarPref({ leitura })} desenho={(v) => v} />
        <fieldset className="rapidas-grupo"><legend>{tr("Conversa por e-mail")}</legend>
          <div className="rapidas-opcao"><label><input type="checkbox" checked={pref.agrupar} onChange={(e) => mudarPref({ agrupar: e.target.checked })} /><span>{tr("Visualização de conversas")}</span>
            <span className="ajuda" title={tr("Ligada, as respostas ficam juntas, em uma linha só. Desligada, cada mensagem aparece em sua própria linha.")}><Icone n="help" t={18} /></span></label></div>
        </fieldset>
      </div>
    </aside>
  );
}
