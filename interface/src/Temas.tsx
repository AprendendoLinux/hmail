import { useEffect, useRef, useState } from "react";
import { api, ler, type Preferencias, type Visual } from "./api";
import { Linha } from "./Ajustes";
import { Botao, Dialogo, Icone, Menu } from "./pecas";
import type { Tema } from "./tema";
import { fundoValido, GRUPOS, horaAgora, nomeDoTema, pintura, temaDe, TEMAS, type Hora } from "./temas";
import { tr, trServidor } from "./idioma";

export interface Escolha { tema: Tema; visual: Visual }
const BASICOS: [Tema, string][] = [["claro", tr("Padrão")], ["escuro", tr("Escuro")], ["auto", tr("Automático")]];
const limpo = { fundo: "", vinheta: 0, desfoque: 0 };

function useHora() {
  const [h, setH] = useState<Hora>(horaAgora);
  useEffect(() => { const t = setInterval(() => setH(horaAgora()), 60000); return () => clearInterval(t); }, []);
  return h;
}

const tinta = (p: { cor?: string; imagem?: string }) => (p.imagem ? `url("${p.imagem}") center / cover` : p.cor);

/** O fundo do tema, atrás de tudo. O desfoque passa um pouco da tela para as bordas não clarearem. */
export function Fundo({ visual }: { visual: Visual }) {
  const hora = useHora(), fundo = fundoValido(visual);
  if (!fundo) return null;
  const p = pintura(fundo, hora), raio = p.imagem ? visual.desfoque * 0.24 : 0;
  return (
    <div className={"fundo-tema" + (p.imagem ? " com-imagem" : "")} aria-hidden="true">
      <div style={{ background: tinta(p), filter: raio ? `blur(${raio}px)` : undefined, inset: raio ? -2 * raio : 0 }} />
      {visual.vinheta > 0 && <div style={{ background: `radial-gradient(ellipse at center, transparent 35%, rgb(0 0 0 / ${(visual.vinheta * 0.009).toFixed(2)}) 100%)` }} />}
    </div>
  );
}

/** A miniatura de um tema: o fundo e, por cima, um pedaço da lista. */
function Amostra({ tema, fundo }: { tema: string; fundo: string }) {
  const p = fundo ? pintura(fundo, "dia", true) : {}, escuro = tema === "escuro";
  return <span className={"amostra-tema " + tema} style={fundo ? { background: tinta(p) } : undefined}>{(!p.imagem || !fundo) && <i className={escuro ? "escura" : ""} />}</span>;
}

function Opcao({ nome, tema, fundo, marcado, escolher }: { nome: string; tema: string; fundo: string; marcado: boolean; escolher: () => void }) {
  return <button type="button" role="radio" aria-checked={marcado} aria-label={nome} title={nome} className="opcao-tema" onClick={escolher}><Amostra tema={tema} fundo={fundo} />{marcado && <Icone n="check" t={16} />}</button>;
}
const com = (fundo: string): Escolha => ({ tema: temaDe(fundo)?.texto ?? "claro", visual: { ...limpo, fundo } });

/** Os temas à mão, nas Configurações Rápidas. O escolhido aparece sempre. */
export function TemasRapidos({ pref, mudar, verTudo }: { pref: Preferencias; mudar: (e: Escolha) => void; verTudo: () => void }) {
  const atual = fundoValido(pref.visual), rapidos = ["praia", "montanhas", ...TEMAS.filter((t) => t.grupo === "fotos").slice(0, 3).map((t) => t.id), "planetas"], fundos = !atual || rapidos.includes(atual) ? rapidos : [atual, ...rapidos.slice(0, 5)];
  return (
    <section className="rapidas-grupo rapidas-temas"><header><h3 id="r-tema">{tr("Tema")}</h3><button type="button" className="texto" onClick={verTudo}>{tr("Ver tudo")}</button></header>
      <div role="radiogroup" aria-labelledby="r-tema">
        {BASICOS.map(([t, n]) => <Opcao key={t} nome={n} tema={t} fundo="" marcado={!atual && pref.tema === t} escolher={() => mudar({ tema: t, visual: limpo })} />)}
        {fundos.map((f) => <Opcao key={f} nome={temaDe(f)?.nome ?? tr("Minha foto")} tema="" fundo={f} marcado={atual === f} escolher={() => mudar(com(f))} />)}
      </div>
    </section>
  );
}

/** "Tema", na aba Geral das configurações. */
export const TemaAtual = ({ pref, abrir }: { pref: Preferencias; abrir: () => void }) => (
  <Linha t={tr("Tema")} classe="tema-atual"><div><Amostra tema={fundoValido(pref.visual) ? "" : pref.tema} fundo={fundoValido(pref.visual)} /><p><strong>{nomeDoTema(pref.tema, pref.visual)}</strong><button type="button" className="elo" onClick={abrir}>{tr("Escolher tema")}</button></p></div></Linha>
);

/** Deixa a foto num tamanho de tela antes de mandar: a do celular tem vários megabytes. */
async function encolher(f: File) {
  const i = await createImageBitmap(f).catch(() => { throw new Error("Este arquivo não é uma imagem que o navegador consiga abrir."); });
  const k = Math.min(1, 2560 / Math.max(i.width, i.height)), c = document.createElement("canvas"); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k);
  if (Math.min(c.width, c.height) < 200) throw new Error("Esta imagem é pequena demais para o fundo. Use uma com pelo menos 200 pixels.");
  const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = "high"; x.drawImage(i, 0, 0, c.width, c.height); i.close();
  return new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.88));
}

/** "Escolha seu tema": a tela atrás já mostra como fica; só vale depois de Salvar. */
export function EscolherTema({ pref, provar, salvar, fechar, apagada }: { pref: Preferencias; provar: (e: Escolha) => void; salvar: (e: Escolha) => void; fechar: () => void; apagada: (versao: string) => void }) {
  const [e, setE] = useState<Escolha>({ tema: pref.tema, visual: { ...pref.visual, fundo: fundoValido(pref.visual) } }), [fotos, setFotos] = useState<string[]>([]), [erro, setErro] = useState(""), [indo, setIndo] = useState(false), arquivo = useRef<HTMLInputElement>(null);
  const por = (n: Escolha) => { setE(n); provar(n); }, v = e.visual, pronto = temaDe(v.fundo), imagem = !!v.fundo && pronto?.grupo !== "cores";
  useEffect(() => { ler<string[]>("/fundos").then(setFotos, () => {}); }, []);
  const mandar = async (f?: File) => {
    if (!f) return;
    setErro(""); setIndo(true);
    try {
      const r = await fetch("/api/fundos", { method: "POST", headers: { "X-Hmail": "1", "Content-Type": "image/jpeg" }, body: await encolher(f) }), j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(trServidor(j?.erro ?? "não foi possível enviar a foto"));
      setFotos((l) => [j.versao, ...l.filter((x) => x !== j.versao)]); por({ tema: "claro", visual: { ...limpo, fundo: "foto:" + j.versao } });
    } catch (x) { setErro((x as Error).message); }
    setIndo(false);
  };
  const tirar = async (x: string) => {
    try { await api("DELETE", "/fundos/" + x); setFotos((l) => l.filter((y) => y !== x)); if (pref.visual.fundo === "foto:" + x) apagada(x); if (v.fundo === "foto:" + x) por({ tema: e.tema, visual: limpo }); } catch (y) { setErro((y as Error).message); }
  };
  const regua = (campo: "vinheta" | "desfoque", nome: string, n: string, dica: string) => (
    <Menu botao={(abrir, aberto) => <Botao n={n} dica={nome} className={aberto || v[campo] ? "aberto" : ""} desligado={!imagem} onClick={abrir} />}>
      {() => <label className="regua-tema"><span>{nome}</span><small>{dica}</small><input type="range" min={0} max={100} step={5} value={v[campo]} onChange={(x) => por({ ...e, visual: { ...v, [campo]: Number(x.target.value) } })} /></label>}
    </Menu>);
  return (
    <Dialogo titulo={tr("Escolha seu tema")} classe="escolha-tema" fechar={fechar}>
      <div className="temas-rolagem">
        <div role="radiogroup" aria-label={tr("Tema básico")} className="grade-temas basicos">{BASICOS.map(([t, n]) => <div key={t}><Opcao nome={n} tema={t} fundo="" marcado={!v.fundo && e.tema === t} escolher={() => por({ tema: t, visual: limpo })} /><small>{n}</small></div>)}</div>
        <section><h3>{tr("Minhas fotos")}</h3><div role="radiogroup" aria-label={tr("Minhas fotos")} className="grade-temas">
          <button type="button" className="opcao-tema por-foto" disabled={indo} onClick={() => arquivo.current?.click()} onDragOver={(x) => x.preventDefault()} onDrop={(x) => { x.preventDefault(); mandar(x.dataTransfer.files[0]); }}><Icone n="add_photo_alternate" />{indo ? tr("Enviando...") : tr("Enviar uma foto")}</button>
          {fotos.map((x, i) => <div key={x} className="minha-foto"><Opcao nome={tr`Foto ${i + 1}`} tema="" fundo={"foto:" + x} marcado={v.fundo === "foto:" + x} escolher={() => por(com("foto:" + x))} /><Botao n="close" t={16} dica={tr("Remover esta foto")} onClick={() => tirar(x)} /></div>)}</div></section>
        {GRUPOS.map(([g, n]) => <section key={g}><h3>{n}</h3><div role="radiogroup" aria-label={n} className="grade-temas">{TEMAS.filter((t) => t.grupo === g).map((t) => <Opcao key={t.id} nome={t.nome} tema="" fundo={t.id} marcado={v.fundo === t.id} escolher={() => por(com(t.id))} />)}</div></section>)}
      </div>
      <input ref={arquivo} type="file" hidden accept="image/*" aria-label={tr("Enviar uma foto para o fundo")} onChange={(x) => { mandar(x.target.files?.[0]); x.target.value = ""; }} />
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="dialogo-pe temas-pe">
        <Menu botao={(abrir, aberto) => <Botao n="format_color_text" dica={tr("Plano de fundo do texto")} className={aberto ? "aberto" : ""} desligado={!v.fundo || pronto?.id === "terminal" || pronto?.id === "alto-contraste"} onClick={abrir} />}>
          {(f) => <><p className="menu-titulo">{tr("Plano de fundo do texto")}</p>{([["claro", tr("Claro")], ["escuro", tr("Escuro")]] as const).map(([t, n]) => <button key={t} type="button" role="menuitemradio" aria-checked={e.tema === t} className="menu-item" onClick={() => { f(); por({ ...e, tema: t }); }}>{e.tema === t ? <Icone n="check" /> : <i className="sem-icone" />}{n}</button>)}</>}
        </Menu>
        {regua("vinheta", tr("Vinheta"), "vignette", tr("Escurece os cantos"))}{regua("desfoque", tr("Desfocar"), "blur_on", tr("Deixa o fundo embaçado"))}
        <span className="tema-nome">{nomeDoTema(e.tema, v)}{pronto?.horas && <small>{tr("Muda com a hora do dia")}</small>}</span>
        <button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => salvar(e)}>{tr("Salvar")}</button>
      </div>
    </Dialogo>
  );
}
