import { useState } from "react";
import type { CaixaEntrada, Pasta, Preferencias, Secao } from "./api";
import { nomeSecao, TIPOS_SECAO, usaImportancia } from "./caixa";
import { Botao, Icone } from "./pecas";
import { escolherDensidade, escolherLeitura, tipoCaixa } from "./Rapidas";

/** Aba "Caixa de entrada" das configurações. */
export function ConfigCaixa({ pref, mudarPref, pastas }: { pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<unknown>; pastas: Pasta[] }) {
  const c = pref.caixa, mudar = (x: Partial<CaixaEntrada>) => mudarPref({ caixa: { ...c, ...x } });
  const ss = c.secoes[c.tipo] ?? [], porSecoes = (n: Secao[]) => mudar({ secoes: { ...c.secoes, [c.tipo]: n } });
  const marcadores = pastas.filter((p) => p.papel === "marcador"), livre = c.tipo === "prioritaria";
  const radios = <T extends string>(nome: string, titulo: string, lista: [T, string, string?][], atual: T, f: (v: T) => void) => (
    <fieldset className="opcoes"><legend>{titulo}</legend>{lista.map(([v, t, d]) => <label key={v} className="opcao"><input type="radio" name={nome} checked={atual === v} onChange={() => f(v)} /><span><strong>{t}</strong>{d && <small>{d}</small>}</span></label>)}</fieldset>
  );
  return (
    <>
      {radios("caixa", "Tipo de Caixa de entrada", tipoCaixa.map(([v, t, , d]): [CaixaEntrada["tipo"], string, string] => [v, t, d]), c.tipo, (tipo) => mudar({ tipo }))}
      {(ss.length > 0 || livre) && (
        <section className="opcoes secoes-config"><h2>Seções da Caixa de entrada</h2>
          <ol>
            {ss.map((s, i) => {
              const por = (x: Partial<Secao>) => porSecoes(ss.map((y, k) => (k === i ? { ...y, ...x } : y)));
              return (
                <li key={s.tipo}>
                  {livre ? <span className="campo"><select aria-label={`Seção ${i + 1}`} value={s.tipo} onChange={(e) => por({ tipo: e.target.value })}>
                    {[...TIPOS_SECAO, ...marcadores.map((p) => "marcador:" + p.id), s.tipo].filter((t, k, l) => l.indexOf(t) === k && (t === s.tipo || !ss.some((y) => y.tipo === t))).map((t) => <option key={t} value={t}>{nomeSecao(t, pastas)}</option>)}</select></span> : <strong>{nomeSecao(s.tipo, pastas)}</strong>}
                  <label>Mostrar até <span className="campo"><select value={s.max} onChange={(e) => por({ max: Number(e.target.value) })}>{[5, 10, 25, 50].map((n) => <option key={n}>{n}</option>)}</select></span> itens</label>
                  <label><input type="checkbox" checked={s.ocultar} onChange={(e) => por({ ocultar: e.target.checked })} /> Ocultar quando vazia</label>
                  {livre && <Botao n="delete" dica="Remover seção" onClick={() => porSecoes(ss.filter((_, k) => k !== i))} />}
                </li>
              );
            })}
            <li><strong>Todas as demais</strong></li>
          </ol>
          {livre && ss.length < 3 && <button type="button" className="contorno" onClick={() => porSecoes([...ss, { tipo: TIPOS_SECAO.find((t) => !ss.some((s) => s.tipo === t))!, max: 10, ocultar: false }])}><Icone n="add" />Adicionar seção</button>}
        </section>
      )}
      {usaImportancia(c) && <p className="explica">São importantes as mensagens de pessoas para quem você já escreveu e as das conversas de que você participa. Listas e mensagens automáticas ficam de fora. Para corrigir, use o marcador amarelo ao lado da estrela: o Hmail lembra da sua escolha nas próximas mensagens do mesmo remetente.</p>}
      {c.tipo === "varias" && <Varias key={JSON.stringify(c.paineis) + c.max} c={c} mudar={mudar} />}
      {radios("leitura", "Painel de leitura", escolherLeitura, pref.leitura, (leitura) => mudarPref({ leitura }))}
      {radios("densidade", "Densidade", escolherDensidade.map(([v, t]): [typeof v, string, string] => [v, t, v === "padrao" ? "Com os anexos embaixo de cada linha." : v === "normal" ? "Sem os anexos." : "Sem os anexos e com as linhas mais juntas."]), pref.densidade, (densidade) => mudarPref({ densidade }))}
    </>
  );
}

function Varias({ c, mudar }: { c: CaixaEntrada; mudar: (x: Partial<CaixaEntrada>) => Promise<unknown> }) {
  const [ps, setPs] = useState(c.paineis), [max, setMax] = useState(c.max), por = (i: number, x: object) => setPs(ps.map((p, k) => (k === i ? { ...p, ...x } : p)));
  const cheios = ps.filter((p) => p.busca.trim()), mudou = JSON.stringify([cheios, max]) !== JSON.stringify([c.paineis, c.max]);
  return (
    <form className="opcoes secoes-config" onSubmit={(e) => { e.preventDefault(); mudar({ paineis: cheios, max }); }}>
      <h2>Painéis</h2>
      <p className="explica">Cada painel mostra o resultado de uma pesquisa, como <b>está:com-estrela</b>, <b>de:maria</b> ou <b>marcador:clientes</b>.</p>
      <ol>{ps.map((p, i) => (
        <li key={i}><span className="campo"><input type="text" aria-label={`Pesquisa do painel ${i + 1}`} placeholder="Pesquisa" value={p.busca} onChange={(e) => por(i, { busca: e.target.value })} /></span>
          <span className="campo"><input type="text" aria-label={`Nome do painel ${i + 1}`} placeholder="Nome (opcional)" value={p.nome} onChange={(e) => por(i, { nome: e.target.value })} /></span>
          <Botao n="delete" dica="Remover painel" onClick={() => setPs(ps.filter((_, k) => k !== i))} /></li>
      ))}</ol>
      {ps.length < 5 && <button type="button" className="contorno" onClick={() => setPs([...ps, { nome: "", busca: "" }])}><Icone n="add" />Adicionar painel</button>}
      <p><label>Mostrar até <span className="campo"><input type="number" min="1" max="50" required value={max || ""} onChange={(e) => setMax(Number(e.target.value))} /></span> mensagens por painel</label></p>
      <p><button type="submit" className="cheio" disabled={!mudou}>Salvar painéis</button></p>
      <fieldset className="opcoes"><legend>Posição dos painéis</legend>{([["direita", "À direita da caixa de entrada"], ["acima", "Acima da caixa de entrada"], ["abaixo", "Abaixo da caixa de entrada"]] as const).map(([v, t]) =>
        <label key={v} className="opcao"><input type="radio" name="lugar" checked={c.lugar === v} onChange={() => mudar({ lugar: v })} /><span><strong>{t}</strong></span></label>)}</fieldset>
    </form>
  );
}
