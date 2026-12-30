import { useEffect, useState, type FormEvent } from "react";
import { api, type Config } from "./api";
import { Icone, Marca, Rodape } from "./pecas";
import { conferirNovas, Senha } from "./Perfil";
import { tr } from "./idioma";

export function Login({ cfg, entrou }: { cfg: Config; entrou: () => Promise<void> }) {
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [manter, setManter] = useState(true);
  const [ver, setVer] = useState(false);
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  const [recuperar, setRecuperar] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setIndo(true);
    setErro("");
    try {
      await api("POST", "/login", { usuario, senha, manter });
      await entrou();
    } catch (x) {
      setErro((x as Error).message);
      setIndo(false);
    }
  }

  return (
    <div className="login">
      <main>
        <Marca grande />
        {cfg.cadastrado && recuperar ? <Recuperar voltar={() => { setRecuperar(false); setSenha(""); }} entrou={entrou} /> : cfg.cadastrado ? (
          <form onSubmit={enviar}>
            <h1>{cfg.nome}</h1>
            <p>{tr("Entre com a sua conta de e-mail")}</p>
            <label htmlFor="usuario">{tr("Usuário")}</label>
            <div className="campo">
              <input id="usuario" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" autoCapitalize="none"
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

const SenhasNovas = () => <><Senha nome="nova" rotulo={tr("Senha nova (8 caracteres ou mais)")} completar="new-password" /><Senha nome="repete" rotulo={tr("Repita a senha nova")} completar="new-password" /></>;

async function criarSenha(d: FormData, prova: object) {
  const nova = conferirNovas(d);
  const { email } = await api<{ email: string }>("POST", "/recuperar/confirmar", { ...prova, nova });
  await api("POST", "/login", { usuario: email, senha: nova, manter: true });
}

/** Pede o e-mail de segurança, que recebe um link e um código para criar outra senha. */
function Recuperar({ voltar, entrou }: { voltar: () => void; entrou: () => Promise<void> }) {
  const [email, setEmail] = useState(""), [pediu, setPediu] = useState(false), { erro, setErro, indo, fazer } = useEnviar();
  if (!pediu) {
    return (
      <form key="pedir" onSubmit={fazer(async () => { await api("POST", "/recuperar", { email }); setPediu(true); })}>
        <h1>{tr("Recuperar a senha")}</h1>
        <p>{tr("Digite o seu e-mail de segurança: o endereço de outra conta (a pessoal, por exemplo) que você cadastrou no seu perfil. Mandamos para ele um link para criar uma senha nova.")}</p>
        <label htmlFor="seguranca">{tr("E-mail de segurança")}</label>
        <div className="campo"><input id="seguranca" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus required /></div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="cheio" disabled={indo}>{indo ? tr("Enviando…") : tr("Enviar link")}</button>
        <button type="button" className="texto esqueceu" onClick={voltar}>{tr("Voltar")}</button>
        <p className="explica">{tr("Não cadastrou um e-mail de segurança? Peça uma senha nova ao administrador do e-mail da sua empresa.")}</p>
      </form>
    );
  }
  return (
    <form key="criar" onSubmit={fazer(async (d) => { await criarSenha(d, { email, codigo: d.get("codigo") }); await entrou(); })}>
      <h1>{tr("Confira o seu e-mail")}</h1>
      <p>{tr("Mandamos uma mensagem para")} <strong>{email}</strong>{tr(". Abra o link que está nela ou digite aqui o código. Os dois valem por 15 minutos.")}</p>
      <label htmlFor="codigo">{tr("Código")}</label>
      <div className="campo"><input id="codigo" name="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={12} autoFocus required /></div>
      <SenhasNovas />
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="cheio" disabled={indo}>{indo ? tr("Aguarde…") : tr("Salvar e entrar")}</button>
      <button type="button" className="texto esqueceu" onClick={() => { setErro(""); setPediu(false); }}>{tr("Não recebeu? Tentar de novo")}</button>
      <p className="explica">{tr("Olhe também a caixa de spam.")}</p>
    </form>
  );
}

export const linkDeSenha = () => location.hash.match(/^#redefinir\/(.+)$/)?.[1] ?? "";

/** A página que o link do e-mail abre. */
export function Redefinir({ cfg, link, sair }: { cfg: Config; link: string; sair: () => Promise<void> }) {
  const [conta, setConta] = useState(""), [ruim, setRuim] = useState(""), { erro, indo, fazer } = useEnviar();
  useEffect(() => { api<{ email: string }>("POST", "/recuperar/confirmar", { link }).then((x) => setConta(x.email), (e) => setRuim(e.message)); }, [link]);
  return (
    <div className="login">
      <main>
        <Marca grande />
        {ruim ? <div className="aviso"><h1>{tr("Não foi possível abrir o link")}</h1><p role="alert">{ruim}</p><button type="button" className="cheio" onClick={sair}>{tr("Ir para a entrada")}</button></div>
          : !conta ? <div className="aviso"><p>{tr("Conferindo o link...")}</p></div> : (
            <form onSubmit={fazer(async (d) => { await criarSenha(d, { link }); await sair(); })}>
              <h1>{tr("Criar uma senha nova")}</h1>
              <p>{tr("Para a conta")} <strong>{conta}</strong></p>
              <input type="text" name="u" autoComplete="username" value={conta} readOnly hidden />
              <SenhasNovas />
              {erro && <p className="erro" role="alert">{erro}</p>}
              <button className="cheio" disabled={indo}>{indo ? tr("Aguarde…") : tr("Salvar e entrar")}</button>
            </form>
          )}
      </main>
      <Rodape versao={cfg.versao} />
    </div>
  );
}
