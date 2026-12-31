import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, ErroApi, ler, type Eu, type EstadoSeguranca, type ChaveAcesso } from "./api";
import { Linha } from "./Ajustes";
import { aceitaChaves, criarChave, Desistiu, usarChave, type PedidoCriar } from "./chaves";
import { Dialogo, Icone } from "./pecas";
import { Aparelhos, descreverAparelho, EmailDeSeguranca, Formulario, Senha, TrocarSenha } from "./Perfil";
import { copiar, dataCompleta } from "./util";
import { tr } from "./idioma";

interface Props { eu: Eu; avisar: (t: string) => void }
interface App { segredo: string; endereco: string; qr: string; lado: number; ficha: string; rota: string }

/** O campo do código, com os números grandes e espaçados. Completo, ele segue sozinho. */
export function CampoCodigo({ rotulo, reserva, erro, completo }: { rotulo: string; reserva?: boolean; erro?: string; completo?: (c: string) => void }) {
  const [v, setV] = useState(""), campo = useRef<HTMLInputElement>(null);
  useEffect(() => { if (erro) { setV(""); campo.current?.focus(); } }, [erro]);
  const mudar = (t: string) => {
    const x = reserva ? t.toLowerCase().replace(/[^a-z2-7-]/g, "").slice(0, 9) : t.replace(/\D/g, "").slice(0, 6);
    setV(x);
    if (!reserva && x.length === 6 && v.length < 6) completo?.(x);
  };
  return (
    <><label htmlFor="codigo-app">{rotulo}</label>
      <div className="campo campo-codigo"><input ref={campo} id="codigo-app" name="codigo" value={v} onChange={(e) => mudar(e.target.value)} inputMode={reserva ? "text" : "numeric"} autoComplete="one-time-code" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        placeholder={reserva ? "xxxx-xxxx" : "000000"} required minLength={reserva ? 8 : 6} autoFocus aria-invalid={!!erro} /></div></>
  );
}

const base = (painel: boolean) => (painel ? "/admin/protecao" : "/seguranca");

/** Mexer na segurança pede uma prova recente de quem é a pessoa. O pedido que esbarra nisso espera a prova e se repete. */
export function useProva(temChave: boolean, painel = false) {
  const [pede, setPede] = useState<{ sim: () => void; nao: () => void }>();
  const provar = useCallback(async function provar<T>(f: () => Promise<T>): Promise<T> {
    try { return await f(); } catch (e) {
      if (!(e instanceof ErroApi && e.confirmar)) throw e;
      await new Promise<void>((sim, nao) => setPede({ sim, nao: () => nao(new Desistiu()) }));
      return f();
    }
  }, []);
  const [erro, setErro] = useState("");
  const feito = () => { setPede(undefined); setErro(""); pede!.sim(); };
  const janela = pede && (
    <Formulario titulo={tr("Confirme que é você")} botao={tr("Continuar")} fechar={() => { setPede(undefined); setErro(""); pede.nao(); }} enviar={async (d) => { await api("POST", base(painel) + "/confirmar", { senha: d.get("senha") }); feito(); }}>
      <p>{painel ? tr("Esta ação mexe na segurança. Digite a sua senha do painel para continuar.") : tr("Você vai mexer na segurança da sua conta. Digite a sua senha para continuar.")}</p>
      <Senha nome="senha" rotulo={tr("Sua senha atual")} completar="current-password" foco />
      {temChave && aceitaChaves() && <button type="button" className="texto com-icone" onClick={async () => { setErro(""); try { await api("POST", base(painel) + "/confirmar", await usarChave(undefined, false, painel)); feito(); } catch (e) { if (!(e instanceof Desistiu)) setErro((e as Error).message); } }}><Icone n="passkey" />{tr("Usar uma chave de acesso")}</button>}
      {erro && <p className="erro" role="alert">{erro}</p>}
    </Formulario>
  );
  return { provar, janela };
}

/** A situação da conta e os dois cartões de proteção, da caixa de e-mail ou do painel. O que vem depois é de cada tela. */
export function Protecoes({ usuario, painel = false, aba, versao, avisar, children }: { usuario: string; painel?: boolean; aba: string; versao?: unknown; avisar: (t: string) => void; children?: ReactNode }) {
  const [e, setE] = useState<EstadoSeguranca>(), [falha, setFalha] = useState("");
  const [app, setApp] = useState<App & { trocando: boolean }>(), [codigos, setCodigos] = useState<string[]>(), [desliga, setDesliga] = useState(false), [nome, setNome] = useState<ChaveAcesso>(), [tira, setTira] = useState<ChaveAcesso>(), [indo, setIndo] = useState(false);
  const { provar, janela } = useProva(!!e?.chaves.length, painel), rota = base(painel);
  const carregar = useCallback(() => { setFalha(""); return ler<EstadoSeguranca>(rota).then(setE, (x) => setFalha(x.message)); }, [rota]);
  useEffect(() => { carregar(); }, [carregar, versao]);
  /** Roda uma ação da tela: a desistência não vira erro, e o que mudou é lido de novo. */
  const agir = async (f: () => Promise<unknown>) => { setIndo(true); try { await f(); } catch (x) { if (!(x instanceof Desistiu)) avisar((x as Error).message); } setIndo(false); await carregar(); };
  const ativar = () => agir(async () => { const x = await provar(() => api<App>("POST", rota + "/app")); setApp({ ...x, rota, trocando: !!e?.duasEtapas }); });
  const novaChave = () => agir(async () => {
    const p = await provar(() => api<PedidoCriar>("POST", rota + "/chaves/opcoes"));
    const prova = await criarChave(p);
    await api("POST", rota + "/chaves", { ...prova, nome: descreverAparelho(navigator.userAgent).nome });
    avisar(tr("Chave de acesso criada. Na próxima vez, entre com um clique."));
  });
  // Os botões do lembrete trazem direto para cá.
  const pediu = useRef(false);
  useEffect(() => {
    if (!e || pediu.current) return;
    if (location.hash.endsWith("/ativar")) { pediu.current = true; history.replaceState(null, "", aba); if (!e.duasEtapas) ativar(); }
    if (location.hash.endsWith("/chave")) { pediu.current = true; history.replaceState(null, "", aba); document.getElementById("chaves")?.scrollIntoView({ block: "center" }); }
  }, [e]);

  if (falha) return <p className="erro">{falha} <button type="button" className="elo" onClick={carregar}>{tr("Tentar de novo")}</button></p>;
  if (!e) return <div className="carregando" aria-label={tr("Carregando")} />;
  const n = e.chaves.length, podeChave = !!e.site && aceitaChaves(), bem = e.duasEtapas, dono = painel ? tr`${usuario} (painel do administrador)` : usuario;
  return (
    <div className="seguranca">
      <div className={"escudo " + (bem ? "bem" : "falta")} role="status">
        <Icone n={bem ? "verified_user-fill" : "gpp_maybe-fill"} t={44} />
        <div><h2>{painel ? (bem ? tr("Seu acesso ao painel está protegido") : tr("Seu acesso ao painel depende só da senha")) : bem ? tr("Sua conta está protegida") : tr("Sua conta depende só da senha")}</h2>
          <p>{painel ? (bem ? tr("Mesmo que alguém descubra a sua senha, não entra no painel sem o código do seu celular.") : tr("Quem entra aqui muda o Hmail inteiro. Ative a verificação em duas etapas: leva dois minutos.")) : bem ? tr("Mesmo que alguém descubra a sua senha, não entra no Hmail sem o código do seu celular.") : tr("Se alguém descobrir a sua senha, consegue entrar. Ative a verificação em duas etapas: leva dois minutos.")}</p></div>
      </div>
      <div className="protecoes">
        <Cartao icone="mobile_lock_portrait" t={tr("Verificação em duas etapas")} ligado={bem} estado={bem ? tr("Ativada") : tr("Desativada")}
          d={bem ? tr`Ativada em ${dataCompleta(e.desde!)}. Depois da senha, o Hmail pede o código do aplicativo.` : tr("Depois da senha, o Hmail pede um código de 6 números que só aparece no seu celular. Funciona com Bitwarden, Authy, Microsoft Authenticator e outros aplicativos.")}
          pe={bem ? <><button type="button" className="contorno" disabled={indo} onClick={ativar}>{tr("Trocar de aplicativo")}</button><button type="button" className="texto" onClick={() => setDesliga(true)}>{tr("Desativar")}</button></> : <button type="button" className="cheio" disabled={indo} onClick={ativar}>{tr("Ativar")}</button>}>
          {bem && (
            <ul className="itens">
              <li><Icone n="key" /><div><strong>{tr("Códigos de recuperação")}</strong><p className={e.reservas < 3 ? "pouco" : undefined}>{e.reservas === 0 ? tr("Acabaram. Gere outros agora.") : e.reservas === 1 ? tr("Resta 1 código.") : tr`Restam ${e.reservas} códigos.`} {tr("Servem para entrar sem o celular.")}</p></div><button type="button" className="elo" disabled={indo} onClick={() => agir(async () => setCodigos((await provar(() => api<{ codigos: string[] }>("POST", rota + "/codigos"))).codigos))}>{tr("Gerar novos")}</button></li>
              {e.confiaveis > 0 && <li><Icone n="computer" /><div><strong>{tr("Aparelhos de confiança")}</strong><p>{e.confiaveis === 1 ? tr("1 aparelho não pede o código por 30 dias.") : tr`${e.confiaveis} aparelhos não pedem o código por 30 dias.`}</p></div><button type="button" className="elo" disabled={indo} onClick={() => agir(async () => { await provar(() => api("POST", rota + "/confiaveis/esquecer")); avisar(tr("Todos os aparelhos vão pedir o código de novo.")); })}>{tr("Esquecer todos")}</button></li>}
            </ul>
          )}
        </Cartao>
        <Cartao id="chaves" icone="passkey" t={tr("Chaves de acesso")} ligado={n > 0} estado={n ? (n === 1 ? tr("1 chave") : tr`${n} chaves`) : tr("Nenhuma")}
          d={tr("Entre com um clique, sem digitar a senha nem o código. A chave fica no Bitwarden, em outro gerenciador de senhas ou no próprio aparelho, e só funciona neste endereço: um site falso não consegue usá-la.")}
          pe={podeChave ? <button type="button" className={n ? "contorno" : "cheio"} disabled={indo} onClick={novaChave}>{n ? tr("Criar outra chave") : tr("Criar chave de acesso")}</button> : <p className="explica">{window.isSecureContext && !e.site ? tr("Só funcionam em um endereço com nome, e não em um número de IP.") : !window.isSecureContext ? tr("Só funcionam com o site em HTTPS.") : tr("Este navegador não oferece chaves de acesso.")}</p>}>
          {n > 0 && <ul className="itens">{e.chaves.map((c) => (
            <li key={c.id}><Icone n="passkey" /><div><strong>{c.nome}</strong><p>{c.usada ? tr`Usada em ${dataCompleta(c.usada)}` : tr`Criada em ${dataCompleta(c.criada)}`}{c.site !== e.site && <> · {tr`só para ${c.site}`}</>}</p></div>
              <span className="elos"><button type="button" className="elo" aria-label={tr`Mudar o nome de ${c.nome}`} onClick={() => setNome(c)}>{tr("Renomear")}</button><button type="button" className="elo" aria-label={tr`Remover ${c.nome}`} onClick={() => setTira(c)}>{tr("Remover")}</button></span></li>
          ))}</ul>}
        </Cartao>
      </div>
      {children}

      {app && <Assistente app={app} dono={dono} trocando={app.trocando} fechar={() => { setApp(undefined); carregar(); }} avisar={avisar} />}
      {codigos && <Dialogo firme titulo={tr("Novos códigos de recuperação")} fechar={() => setCodigos(undefined)}><Codigos codigos={codigos} dono={dono} pronto={() => setCodigos(undefined)} antes={tr("Os códigos anteriores não valem mais.")} /></Dialogo>}
      {desliga && <Dialogo titulo={tr("Desativar a verificação em duas etapas?")} fechar={() => setDesliga(false)}><p>{tr("O Hmail volta a pedir só a senha, e os códigos de recuperação deixam de valer. Depois, apague o Hmail do seu aplicativo autenticador.")}</p>
        <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setDesliga(false)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => { setDesliga(false); agir(async () => { await provar(() => api("POST", rota + "/app/desativar")); avisar(tr("Verificação em duas etapas desativada.")); }); }}>{tr("Desativar")}</button></div></Dialogo>}
      {nome && <Formulario titulo={tr("Mudar o nome da chave")} botao={tr("Salvar")} fechar={() => setNome(undefined)} enviar={async (d) => { await api("PATCH", rota + "/chaves/" + nome.id, { nome: d.get("nome") }); setNome(undefined); await carregar(); }}>
        <label htmlFor="nc">{tr("Nome")}</label><div className="campo"><input id="nc" name="nome" required autoFocus maxLength={60} defaultValue={nome.nome} /></div></Formulario>}
      {tira && <Dialogo titulo={tr`Remover ${tira.nome}?`} fechar={() => setTira(undefined)}><p>{tr("Ela deixa de entrar no Hmail. Apague-a também no gerenciador de senhas ou no aparelho em que ela está guardada.")}</p>
        <div className="dialogo-pe"><button type="button" className="texto" onClick={() => setTira(undefined)}>{tr("Cancelar")}</button><button type="button" className="cheio" onClick={() => { const c = tira; setTira(undefined); agir(async () => { await provar(() => api("DELETE", rota + "/chaves/" + c.id)); avisar(tr("Chave de acesso removida.")); }); }}>{tr("Remover")}</button></div></Dialogo>}
      {janela}
    </div>
  );
}

export function Seguranca({ eu, avisar }: Props) {
  const [senha, setSenha] = useState(false), [versao, setVersao] = useState(0);
  return (
    <Protecoes usuario={eu.email} aba="#configuracoes/seguranca" versao={`${eu.duasEtapas} ${versao}`} avisar={avisar}>
      <Linha t={tr("Senha")}><p>{eu.trocaSenha ? tr("A mesma do Outlook e do celular. Ao trocar aqui, atualize-a neles também.") : tr("Para trocar a senha, fale com o administrador do e-mail.")}</p>
        {eu.trocaSenha && <button type="button" className="elo" onClick={() => setSenha(true)}>{tr("Trocar senha")}</button>}</Linha>
      <EmailDeSeguranca eu={eu} avisar={avisar} />
      <Aparelhos avisar={avisar} />
      <p className="explica nota-seguranca">{tr("Estas proteções valem para o Hmail. O Outlook e o aplicativo de e-mail do celular continuam entrando só com a senha.")}</p>
      {senha && <TrocarSenha fechar={() => { setSenha(false); setVersao(versao + 1); }} avisar={avisar} email={eu.email} />}
    </Protecoes>
  );
}

function Cartao({ icone, t, estado, ligado, d, pe, id, children }: { icone: string; t: string; estado: string; ligado: boolean; d: string; pe: ReactNode; id?: string; children?: ReactNode }) {
  return (
    <section className="protecao" id={id} aria-label={t}>
      <header><span className="protecao-icone"><Icone n={icone} t={24} /></span><h2>{t}</h2><span className={"etiqueta-estado" + (ligado ? " ligado" : "")}>{ligado && <Icone n="check" t={14} />}{estado}</span></header>
      <p>{d}</p>{children}<footer>{pe}</footer>
    </section>
  );
}

/** Ativar em três passos: cadastrar no aplicativo, provar com um código e guardar os de recuperação. */
function Assistente({ app, dono, trocando, fechar, avisar }: { app: App; dono: string; trocando: boolean; fechar: () => void; avisar: (t: string) => void }) {
  const [passo, setPasso] = useState(1), [digita, setDigita] = useState(false), [copiou, setCopiou] = useState(false), [erro, setErro] = useState(""), [indo, setIndo] = useState(false), [codigos, setCodigos] = useState<string[]>([]);
  const form = useRef<HTMLFormElement>(null), celular = matchMedia("(pointer: coarse)").matches;
  const conferir = async (codigo: string) => {
    if (indo) return;
    setIndo(true); setErro("");
    try { setCodigos((await api<{ codigos: string[] }>("POST", app.rota + "/app/ativar", { ficha: app.ficha, codigo })).codigos); setPasso(3); } catch (x) { setErro((x as Error).message); }
    setIndo(false);
  };
  const titulos = [tr("Cadastre o Hmail no aplicativo"), tr("Digite o código"), tr("Guarde os códigos de recuperação")];
  return (
    <Dialogo firme classe="assistente" titulo={trocando && passo < 3 ? tr("Trocar de aplicativo") : passo === 3 ? tr("Verificação em duas etapas ativada") : tr("Verificação em duas etapas")} fechar={fechar}>
      <ol className="passos" aria-label={tr`Passo ${passo} de 3`}>{[1, 2, 3].map((i) => <li key={i} className={i < passo ? "feito" : i === passo ? "agora" : ""} aria-current={i === passo ? "step" : undefined}>{i < passo ? <Icone n="check" t={16} /> : i}</li>)}</ol>
      <h3>{titulos[passo - 1]}</h3>
      {passo === 1 && (
        <>
          <p>{tr("Abra o seu aplicativo autenticador, escolha adicionar uma conta e aponte a câmera para o desenho. Pode ser o Bitwarden, o Authy, o Microsoft Authenticator ou outro.")}</p>
          {celular && <a className="cheio abrir-app" href={app.endereco}><Icone n="open_in_new" />{tr("Abrir no aplicativo deste celular")}</a>}
          <svg className="qr" viewBox={`-3 -3 ${app.lado + 6} ${app.lado + 6}`} role="img" aria-label={tr("QR code para o aplicativo autenticador")} shapeRendering="crispEdges"><rect x="-3" y="-3" width={app.lado + 6} height={app.lado + 6} fill="#fff" /><path d={app.qr} fill="#000" /></svg>
          {digita ? <div className="chave-manual"><p>{tr("Digite esta chave no aplicativo:")}</p><code>{app.segredo}</code><button type="button" className="texto com-icone" onClick={async () => { if (await copiar(app.segredo.replace(/ /g, ""))) setCopiou(true); }}><Icone n={copiou ? "check" : "content_copy"} /><span aria-live="polite">{copiou ? tr("Copiada") : tr("Copiar a chave")}</span></button></div>
            : <button type="button" className="texto sem-camera" onClick={() => setDigita(true)}>{tr("Não consigo ler o desenho")}</button>}
          <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button><button type="button" className="cheio" autoFocus={!celular} onClick={() => setPasso(2)}>{tr("Continuar")}</button></div>
        </>
      )}
      {passo === 2 && (
        <form ref={form} onSubmit={(x: FormEvent<HTMLFormElement>) => { x.preventDefault(); conferir(String(new FormData(x.currentTarget).get("codigo"))); }}>
          <p>{tr("O aplicativo agora mostra um código de 6 números para o Hmail, que muda a cada 30 segundos.")}</p>
          <CampoCodigo rotulo={tr("Código do aplicativo")} erro={erro} completo={conferir} />
          {erro && <p className="erro" role="alert">{erro}</p>}
          {!trocando && <p className="explica">{tr("Os outros aparelhos conectados ao Hmail vão precisar entrar de novo.")}</p>}
          <div className="dialogo-pe"><button type="button" className="texto" onClick={() => { setErro(""); setPasso(1); }}>{tr("Voltar")}</button><button className="cheio" disabled={indo}>{indo ? tr("Aguarde...") : tr("Ativar")}</button></div>
        </form>
      )}
      {passo === 3 && <Codigos codigos={codigos} dono={dono} pronto={() => { avisar(trocando ? tr("Aplicativo trocado.") : tr("Pronto! Sua conta está mais protegida.")); fechar(); }} />}
    </Dialogo>
  );
}

function Codigos({ codigos, pronto, antes, dono }: { codigos: string[]; pronto: () => void; antes?: string; dono: string }) {
  const [guardei, setGuardei] = useState(false), [copiou, setCopiou] = useState(false);
  const texto = [tr("Códigos de recuperação do Hmail"), dono, tr("Cada código vale uma vez."), "", ...codigos, ""].join("\r\n");
  const baixar = () => { const u = URL.createObjectURL(new Blob([texto], { type: "text/plain" })), a = document.createElement("a"); a.href = u; a.download = tr("codigos-de-recuperacao-hmail") + ".txt"; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
  return (
    <>
      <p>{antes && antes + " "}{tr("Se você perder o celular, entre com um destes códigos. Cada um vale uma vez. Guarde-os em um lugar seguro, fora do celular: eles não vão aparecer de novo.")}</p>
      <ul className="reservas">{codigos.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
      <div className="reservas-acoes"><button type="button" className="contorno" onClick={async () => setCopiou(await copiar(texto))}><Icone n={copiou ? "check" : "content_copy"} /><span aria-live="polite">{copiou ? tr("Copiados") : tr("Copiar")}</span></button><button type="button" className="contorno" onClick={baixar}><Icone n="download" />{tr("Baixar")}</button></div>
      <label className="manter"><input type="checkbox" checked={guardei} onChange={(e) => setGuardei(e.target.checked)} /> {tr("Já guardei os códigos")}</label>
      <div className="dialogo-pe"><button type="button" className="cheio" disabled={!guardei} onClick={pronto}>{tr("Concluir")}</button></div>
    </>
  );
}

/** O lembrete no alto da Caixa de entrada e do painel. Quem adia só o vê de novo uma semana depois. */
export function LembreteProtecao({ depois, painel }: { depois: () => void; painel?: boolean }) {
  return (
    <aside className="lembrete" aria-label={painel ? tr("Proteja o seu acesso ao painel") : tr("Proteja a sua conta")}>
      <span className="lembrete-icone"><Icone n="shield_lock-fill" t={28} /></span>
      <div><strong>{painel ? tr("Proteja o seu acesso ao painel") : tr("Proteja a sua conta")}</strong><p>{painel ? tr("Com a verificação em duas etapas, só a sua senha não basta para entrar aqui. Leva dois minutos.") : tr("Com a verificação em duas etapas, só a sua senha não basta para entrar no seu e-mail. Leva dois minutos.")}</p></div>
      <div className="lembrete-acoes"><button type="button" className="texto" onClick={depois}>{tr("Agora não")}</button><a className="cheio" href={painel ? "#perfil/ativar" : "#configuracoes/seguranca/ativar"}>{tr("Ativar")}</a></div>
    </aside>
  );
}

/** O administrador desativa a proteção de outra pessoa: o aplicativo, as chaves de acesso ou os dois. */
export function DesativarProtecao({ de, duasEtapas, chaves, caminho, provar, fechar, feito, children }: { de: string; duasEtapas: boolean; chaves: number; caminho: string; provar: <T>(f: () => Promise<T>) => Promise<T>; fechar: () => void; feito: () => void; children: ReactNode }) {
  return (
    <Formulario titulo={tr("Desativar a proteção?")} botao={tr("Desativar")} fechar={fechar} enviar={async (d) => { await provar(() => api("DELETE", `${caminho}?app=${d.get("app") ?? ""}&chaves=${d.get("chaves") ?? ""}`)); feito(); }}>
      <p>{tr("O que desativar de")} <strong>{de}</strong>:</p>
      {duasEtapas && <label className="opcao"><input type="checkbox" name="app" value="1" defaultChecked /><span><strong>{tr("Verificação em duas etapas")}</strong><small>{tr("Volta a entrar só com a senha, sem o código do aplicativo.")}</small></span></label>}
      {chaves > 0 && <label className="opcao"><input type="checkbox" name="chaves" value="1" defaultChecked /><span><strong>{chaves === 1 ? tr("1 chave de acesso") : tr`${chaves} chaves de acesso`}</strong><small>{tr("Deixam de entrar no Hmail. A pessoa pode criar outras.")}</small></span></label>}
      {children}
    </Formulario>
  );
}
