import type { CaixaEntrada, Pasta, Preferencias, Secao } from "./api";
import { nomeSecao, TIPOS_SECAO, usaImportancia } from "./caixa";
import { Linha, Opcoes, useAjustes } from "./Ajustes";
import { Botao } from "./pecas";
import { escolherDensidade, escolherLeitura, tipoCaixa } from "./Rapidas";
import { op } from "./consulta";
import { tr } from "./idioma";

/** Aba "Caixa de entrada" das configurações. */
export function ConfigCaixa({ pref, mudarPref, pastas, avisar }: { pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<boolean>; pastas: Pasta[]; avisar: (t: string) => void }) {
  const { v, mudar: mudarV, pe } = useAjustes(pref, mudarPref, avisar, { ajeitar: ({ caixa: x }) => ({ caixa: { ...x, paineis: x.paineis.filter((p) => p.busca.trim()), max: Math.min(50, Math.max(1, Math.round(x.max) || 5)) } }) });
  const c = v.caixa, mudar = (x: Partial<CaixaEntrada>) => mudarV({ caixa: { ...c, ...x } });
  const ss = c.secoes[c.tipo] ?? [], porSecoes = (n: Secao[]) => mudar({ secoes: { ...c.secoes, [c.tipo]: n } });
  const marcadores = pastas.filter((p) => p.papel === "marcador"), livre = c.tipo === "prioritaria";
  return (
    <>
      <Linha t={tr("Tipo de Caixa de entrada")}><Opcoes nome="caixa" atual={c.tipo} mudar={(tipo) => mudar({ tipo })} lista={tipoCaixa.map(([x, t, , d]) => [x, t, d] as const)} /></Linha>
      {(ss.length > 0 || livre) && (
        <Linha t={tr("Seções da Caixa de entrada")} classe="secoes-config">
          <ol>
            {ss.map((s, i) => {
              const por = (x: Partial<Secao>) => porSecoes(ss.map((y, k) => (k === i ? { ...y, ...x } : y)));
              return (
                <li key={s.tipo}>
                  {livre ? <select aria-label={tr`Seção ${i + 1}`} value={s.tipo} onChange={(e) => por({ tipo: e.target.value })}>
                    {[...TIPOS_SECAO, ...marcadores.map((p) => "marcador:" + p.id), s.tipo].filter((t, k, l) => l.indexOf(t) === k && (t === s.tipo || !ss.some((y) => y.tipo === t))).map((t) => <option key={t} value={t}>{nomeSecao(t, pastas)}</option>)}</select> : <strong>{nomeSecao(s.tipo, pastas)}</strong>}
                  <label>{tr("Mostrar até")} <select value={s.max} onChange={(e) => por({ max: Number(e.target.value) })}>{[5, 10, 25, 50].map((n) => <option key={n}>{n}</option>)}</select> {tr("itens")}</label>
                  <label><input type="checkbox" checked={s.ocultar} onChange={(e) => por({ ocultar: e.target.checked })} /> {tr("Ocultar quando vazia")}</label>
                  {livre && <Botao n="delete" dica={tr("Remover seção")} onClick={() => porSecoes(ss.filter((_, k) => k !== i))} />}
                </li>
              );
            })}
            <li><strong>{tr("Todas as demais")}</strong></li>
          </ol>
          {livre && ss.length < 3 && <button type="button" className="elo" onClick={() => porSecoes([...ss, { tipo: TIPOS_SECAO.find((t) => !ss.some((s) => s.tipo === t))!, max: 10, ocultar: false }])}>{tr("Adicionar seção")}</button>}
        </Linha>
      )}
      {usaImportancia(c) && <Linha t={tr("Marcadores de importância")}><p>{tr("São importantes as mensagens de pessoas para quem você já escreveu e as das conversas de que você participa. Listas e mensagens automáticas ficam de fora. Para corrigir, use o marcador amarelo ao lado da estrela: o Hmail lembra da sua escolha nas próximas mensagens do mesmo remetente.")}</p></Linha>}
      {c.tipo === "varias" && <Varias c={c} mudar={mudar} />}
      <Linha t={tr("Painel de leitura")}><Opcoes nome="leitura" atual={v.leitura} mudar={(leitura) => mudarV({ leitura })} lista={escolherLeitura} />
        <label className="em-frase">{tr("Marcar uma conversa como lida:")} <select value={v.marcarLida} disabled={v.leitura === "sem"} onChange={(e) => mudarV({ marcarLida: Number(e.target.value) })}><option value={0}>{tr("Imediatamente")}</option><option value={1}>{tr("Após um segundo")}</option><option value={3}>{tr("Após três segundos")}</option><option value={20}>{tr("Após 20 segundos")}</option><option value={-1}>{tr("Nunca")}</option></select></label></Linha>
      <Linha t={tr("Densidade")}><Opcoes nome="densidade" atual={v.densidade} mudar={(densidade) => mudarV({ densidade })} lista={escolherDensidade.map(([x, t]) => [x, t, x === "padrao" ? tr("Com os anexos embaixo de cada linha.") : x === "normal" ? tr("Sem os anexos.") : tr("Sem os anexos e com as linhas mais juntas.")] as const)} /></Linha>
      {pe}
    </>
  );
}

function Varias({ c, mudar }: { c: CaixaEntrada; mudar: (x: Partial<CaixaEntrada>) => void }) {
  const ps = c.paineis, por = (i: number, x: object) => mudar({ paineis: ps.map((p, k) => (k === i ? { ...p, ...x } : p)) });
  return (
    <>
      <Linha t={tr("Painéis")} classe="secoes-config">
        <p>{tr("Cada painel mostra o resultado de uma pesquisa, como")} <b>{op("está:com-estrela")}</b>, <b>{op("de:maria")}</b> {tr("ou")} <b>{op("marcador:clientes")}</b>.</p>
        <ol>{ps.map((p, i) => (
          <li key={i}><input type="text" aria-label={tr`Pesquisa do painel ${i + 1}`} placeholder={tr("Pesquisa")} value={p.busca} onChange={(e) => por(i, { busca: e.target.value })} />
            <input type="text" aria-label={tr`Nome do painel ${i + 1}`} placeholder={tr("Nome (opcional)")} value={p.nome} onChange={(e) => por(i, { nome: e.target.value })} />
            <Botao n="delete" dica={tr("Remover painel")} onClick={() => mudar({ paineis: ps.filter((_, k) => k !== i) })} /></li>
        ))}</ol>
        {ps.length < 5 && <button type="button" className="elo" onClick={() => mudar({ paineis: [...ps, { nome: "", busca: "" }] })}>{tr("Adicionar painel")}</button>}
        <label className="em-frase">{tr("Mostrar até")} <input type="number" min="1" max="50" value={c.max || ""} onChange={(e) => mudar({ max: Number(e.target.value) })} /> {tr("mensagens por painel")}</label>
      </Linha>
      <Linha t={tr("Posição dos painéis")}><Opcoes nome="lugar" atual={c.lugar} mudar={(lugar) => mudar({ lugar })} lista={[["direita", tr("À direita da caixa de entrada")], ["acima", tr("Acima da caixa de entrada")], ["abaixo", tr("Abaixo da caixa de entrada")]]} /></Linha>
    </>
  );
}
