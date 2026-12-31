import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, ErroApi, type Config } from "./api";
import { aceitaChaves, Desistiu, ofereceSozinha, usarChave, type Prova } from "./chaves";
import { Icone, Marca, Rodape } from "./pecas";
import { conferirNovas, Senha } from "./Perfil";
import { CampoCodigo } from "./Seguranca";
import { tr } from "./idioma";

/** O que o servidor responde à senha certa: a pessoa já entrou, ou falta o código do aplicativo. */
export interface Entrada { email: string; etapa?: "codigo"; ficha?: string }

/** Entra com uma chave de acesso: pelo botão ou pela sugestão do navegador no campo do usuário, enquanto `ativo`. */
export function useChave(ativo: boolean, painel: boolean, { entrar, setErro, setIndo }: { entrar: (p: Prova) => Promise<void>; setErro: (t: string) => void; setIndo: (x: boolean) => void }) {
  const espera = useRef<AbortController>(null), agora = useRef(entrar); agora.current = entrar;
  const comChave = useCallback(async (sozinha: boolean) => {
    espera.current?.abort();
    const c = new AbortController(); espera.current = c;
    try {
      const prova = await usarChave(c.signal, sozinha, painel);
      setErro(""); setIndo(true);
      await agora.current(prova);
    } catch (x) {
      setIndo(false);
      if (c.signal.aborted) return;
      if (!sozinha || (x instanceof ErroApi && ![0, 410, 429].includes(x.status))) { if (!(x instanceof Desistiu)) setErro((x as Error).message); }
      if (!sozinha) ofereceSozinha().then((sim) => { if (sim && !c.signal.aborted) comChave(true); });
    }
  }, [painel, setErro, setIndo]);
  useEffect(() => {
    if (!ativo) return;
    let vale = true;
    ofereceSozinha().then((sim) => { if (sim && vale) comChave(true); });
    return () => { vale = false; espera.current?.abort(); };
  }, [ativo, comChave]);
  return comChave;
}

/** "ou", e o botão da chave de acesso. */
export const BotaoChave = ({ indo, usar }: { indo: boolean; usar: () => void }) => <><p className="ou"><span>{tr("ou")}</span></p><button type="button" className="contorno com-chave" disabled={indo} onClick={usar}><Icone n="passkey" t={22} />{tr("Entrar com chave de acesso")}</button></>;

export function Login({ cfg, entrou }: { cfg: Config; entrou: () => Promise<void> }) {
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [manter, setManter] = useState(true);
  const [ver, setVer] = useState(false);
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  const [recuperar, setRecuperar] = useState(false), [falta, setFalta] = useState<Entrada>();
  const chaves = aceitaChaves();
  const comChave = useChave(cfg.cadastrado && !recuperar && !falta, false, { entrar: async (p) => { await api("POST", "/login/chave", { ...p, manter }); await entrou(); }, setErro, setIndo });

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setIndo(true);
    setErro("");
    try {
      const r = await api<Entrada>("POST", "/login", { usuario, senha, manter });
      if (r.etapa) { setFalta(r); setSenha(""); setIndo(false); } else await entrou();
    } catch (x) {
      setErro((x as Error).message);
      setIndo(false);
    }
  }

  return (
    <div className="login">
      <main>
        <Marca grande />
        {falta ? <SegundaEtapa entrada={falta} entrou={entrou} voltar={(motivo = "") => { setFalta(undefined); setRecuperar(false); setErro(motivo); }} /> : cfg.cadastrado && recuperar ? <Recuperar voltar={() => { setRecuperar(false); setSenha(""); }} entrou={entrou} falta={setFalta} /> : cfg.cadastrado ? (
          <form onSubmit={enviar}>
            <h1>{cfg.nome}</h1>
            <p>{tr("Entre com a sua conta de e-mail")}</p>
            <label htmlFor="usuario">{tr("Usuário")}</label>
            <div className="campo">
              <input id="usuario" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete={chaves ? "username webauthn" : "username"} autoCapitalize="none"
                autoCorrect="off" spellCheck={false} autoFocus required />
              {!usuario.includes("@") && <span className="sufixo">@{cfg.dominio}</span>}
            </div>
            <label htmlFor="senha">{tr("Senha")}</label>
            <div className="campo">
              <input id="senha" type={ver ? "text" : "password"} value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" required />
              <button type="button" className="redondo" aria-label={ver ? tr("Ocultar a senha") : tr("Mostrar a senha")} onClick={() => setVer(!ver)}>
                <Icone n={ver ? "visibility_off" : "visibility"} /></button>
            </div>
            <label className="manter"><input type="checkbox" checked={manter} onChange={(e) => setManter(e.target.checked)} /> {tr("Manter conectado neste aparelho")}</label>
            {erro && <p className="erro" role="alert">{erro}</p>}
            <button className="cheio" disabled={indo}>{indo ? tr("Entrando…") : tr("Entrar")}</button>
            {chaves && <BotaoChave indo={indo} usar={() => comChave(false)} />}
            {cfg.recuperaSenha && <button type="button" className="texto esqueceu" onClick={() => { setErro(""); setRecuperar(true); }}>{tr("Esqueceu a senha?")}</button>}
          </form>
        ) : (
          !cfg.pronto ? <div className="aviso"><h1>{tr("Falta pouco")}</h1><p>{tr("O Hmail está no ar, mas ainda não foi configurado.")}</p><p><a href="/admin">{tr("Abrir o painel do administrador")}</a></p></div>
          : <div className="aviso"><h1>{tr("Endereço não cadastrado")}</h1>
            <p>{tr("Este endereço ainda não está ligado a um domínio de e-mail. Use o endereço de webmail da sua empresa ou fale com o administrador.")}</p></div>
        )}
      </main>
      <Rodape versao={cfg.versao} />
    </div>
  );
}

/** Roda o envio de um formulário, cuidando do erro e do "aguarde". */
function useEnviar() {
  const [erro, setErro] = useState(""), [indo, setIndo] = useState(false);
  const fazer = (f: (d: FormData) => Promise<void>) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    setErro(""); setIndo(true);
    try { await f(d); } catch (x) { setErro((x as Error).message); }
    setIndo(false);
  };
  return { erro, setErro, indo, fazer };
}

const SenhasNovas = ({ painel }: { painel?: boolean }) => <><Senha nome="nova" rotulo={painel ? tr("Senha nova (12 caracteres ou mais)") : tr("Senha nova (8 caracteres ou mais)")} completar="new-password" /><Senha nome="repete" rotulo={tr("Repita a senha nova")} completar="new-password" /></>;

async function criarSenha(d: FormData, prova: object, painel?: boolean): Promise<Entrada> {
  const nova = conferirNovas(d);
  const { email } = await api<{ email: string }>("POST", (painel ? "/admin" : "") + "/recuperar/confirmar", { ...prova, nova });
  return painel ? { ...(await api<Entrada>("POST", "/admin/entrar", { usuario: email, senha: nova })), email } : api<Entrada>("POST", "/login", { usuario: email, senha: nova, manter: true });
}

/** Depois da senha certa: o código do aplicativo ou um de recuperação. */
export function SegundaEtapa({ entrada, painel, entrou, voltar }: { entrada: Entrada; painel?: boolean; entrou: () => Promise<void>; voltar: (motivo?: string) => void }) {
  const [reserva, setReserva] = useState(false), [confiar, setConfiar] = useState(false), [erro, setErro] = useState({ t: "", n: 0 }), [indo, setIndo] = useState(false);
  const enviar = async (codigo: string) => {
    if (indo) return;
    setIndo(true); setErro((x) => ({ t: "", n: x.n }));
    try { await api("POST", painel ? "/admin/entrar/codigo" : "/login/codigo", { ficha: entrada.ficha, codigo, confiar }); await entrou(); } catch (x) {
      if (x instanceof ErroApi && x.status === 410) return voltar(x.message);
      setErro((y) => ({ t: (x as Error).message, n: y.n + 1 })); setIndo(false);
    }
  };
  return (
    <form className="segunda" onSubmit={(e) => { e.preventDefault(); enviar(String(new FormData(e.currentTarget).get("codigo"))); }}>
      <span className="segunda-icone"><Icone n={reserva ? "key" : "mobile_lock_portrait"} t={32} /></span>
      <h1>{tr("Verificação em duas etapas")}</h1>
      <p>{reserva ? tr("Digite um dos códigos de recuperação que você guardou. Cada um vale uma vez.") : tr("Digite o código de 6 números que aparece no seu aplicativo autenticador.")}</p>
      <p className="segunda-conta">{entrada.email}</p>
      <CampoCodigo key={String(reserva)} rotulo={reserva ? tr("Código de recuperação") : tr("Código do aplicativo")} reserva={reserva} erro={erro.t && erro.t + erro.n} completo={enviar} />
      {erro.t && <p className="erro" role="alert">{erro.t}</p>}
      <label className="manter"><input type="checkbox" checked={confiar} onChange={(e) => setConfiar(e.target.checked)} /> {tr("Não pedir o código neste aparelho por 30 dias")}</label>
      <button className="cheio" disabled={indo}>{indo ? tr("Entrando…") : tr("Confirmar")}</button>
      <button type="button" className="texto esqueceu" onClick={() => { setErro({ t: "", n: 0 }); setReserva(!reserva); }}>{reserva ? tr("Usar o aplicativo") : tr("Estou sem o celular")}</button>
      <button type="button" className="texto esqueceu" onClick={() => voltar()}>{tr("Entrar com outra conta")}</button>
      {reserva && painel && <p className="explica">{tr("Não tem mais os códigos? Outro administrador pode desativar a sua proteção. Se você é o único, rode no servidor:")} <code>docker exec hmail /hmail esquecer-admins</code></p>}
      {reserva && !painel && <p className="explica">{tr("Não tem mais os códigos? Peça ao administrador do e-mail da sua empresa para desativar a verificação da sua conta.")}</p>}
    </form>
  );
}

/** Pede o e-mail de segurança, que recebe um link e um código para criar outra senha. */
export function Recuperar({ voltar, entrou, falta, painel }: { painel?: boolean; voltar: () => void; entrou: () => Promise<void>; falta: (e: Entrada) => void }) {
  const [email, setEmail] = useState(""), [pediu, setPediu] = useState(false), { erro, setErro, indo, fazer } = useEnviar();
  if (!pediu) {
    return (
      <form key="pedir" onSubmit={fazer(async () => { await api("POST", (painel ? "/admin" : "") + "/recuperar", { email }); setPediu(true); })}>
        <h1>{tr("Recuperar a senha")}</h1>
        <p>{painel ? tr("Digite o e-mail de recuperação que você cadastrou no seu perfil do painel. Mandamos para ele um link para criar uma senha nova.") : tr("Digite o seu e-mail de segurança: o endereço de outra conta (a pessoal, por exemplo) que você cadastrou no seu perfil. Mandamos para ele um link para criar uma senha nova.")}</p>
        <label htmlFor="seguranca">{painel ? tr("E-mail de recuperação") : tr("E-mail de segurança")}</label>
        <div className="campo"><input id="seguranca" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus required /></div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="cheio" disabled={indo}>{indo ? tr("Enviando…") : tr("Enviar link")}</button>
        <button type="button" className="texto esqueceu" onClick={voltar}>{tr("Voltar")}</button>
        {painel ? <p className="explica">{tr("Não cadastrou um? Rode no servidor o comando abaixo e abra o painel de novo. Ele recomeça a lista de administradores; os ajustes não mudam.")} <code>docker exec hmail /hmail esquecer-admins</code></p> : <p className="explica">{tr("Não cadastrou um e-mail de segurança? Peça uma senha nova ao administrador do e-mail da sua empresa.")}</p>}
      </form>
    );
  }
  return (
    <form key="criar" onSubmit={fazer(async (d) => { const r = await criarSenha(d, { email, codigo: d.get("codigo") }, painel); if (r.etapa) falta(r); else await entrou(); })}>
      <h1>{tr("Confira o seu e-mail")}</h1>
      <p>{tr("Mandamos uma mensagem para")} <strong>{email}</strong>{tr(". Abra o link que está nela ou digite aqui o código. Os dois valem por 15 minutos.")}</p>
      <label htmlFor="codigo">{tr("Código")}</label>
      <div className="campo"><input id="codigo" name="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={12} autoFocus required /></div>
      <SenhasNovas painel={painel} />
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="cheio" disabled={indo}>{indo ? tr("Aguarde…") : tr("Salvar e entrar")}</button>
      <button type="button" className="texto esqueceu" onClick={() => { setErro(""); setPediu(false); }}>{tr("Não recebeu? Tentar de novo")}</button>
      <p className="explica">{tr("Olhe também a caixa de spam.")}</p>
    </form>
  );
}

export const linkDeSenha = () => location.hash.match(/^#redefinir\/(.+)$/)?.[1] ?? "";

/** A página que o link do e-mail abre. */
export function Redefinir({ versao, link, painel, sair }: { versao: string; painel?: boolean; link: string; sair: () => Promise<void> }) {
  const [conta, setConta] = useState(""), [falta, setFalta] = useState<Entrada>(), [ruim, setRuim] = useState(""), { erro, indo, fazer } = useEnviar();
  useEffect(() => { api<{ email: string }>("POST", (painel ? "/admin" : "") + "/recuperar/confirmar", { link }).then((x) => setConta(x.email), (e) => setRuim(e.message)); }, [link, painel]);
  return (
    <div className="login">
      <main>
        <Marca grande />
        {falta ? <SegundaEtapa painel={painel} entrada={falta} entrou={sair} voltar={sair} /> : ruim ? <div className="aviso"><h1>{tr("Não foi possível abrir o link")}</h1><p role="alert">{ruim}</p><button type="button" className="cheio" onClick={sair}>{tr("Ir para a entrada")}</button></div>
          : !conta ? <div className="aviso"><p>{tr("Conferindo o link...")}</p></div> : (
            <form onSubmit={fazer(async (d) => { const r = await criarSenha(d, { link }, painel); if (r.etapa) setFalta(r); else await sair(); })}>
              <h1>{tr("Criar uma senha nova")}</h1>
              <p>{tr("Para a conta")} <strong>{conta}</strong></p>
              <input type="text" name="u" autoComplete="username" value={conta} readOnly hidden />
              <SenhasNovas painel={painel} />
              {erro && <p className="erro" role="alert">{erro}</p>}
              <button className="cheio" disabled={indo}>{indo ? tr("Aguarde…") : tr("Salvar e entrar")}</button>
            </form>
          )}
      </main>
      <Rodape versao={versao} />
    </div>
  );
}
