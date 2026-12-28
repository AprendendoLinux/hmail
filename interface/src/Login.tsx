import { useState, type FormEvent } from "react";
import { api, type Config } from "./api";
import { Icone, Marca, Rodape } from "./pecas";
import { conferirNovas, Senha } from "./Perfil";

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
        {cfg.cadastrado && recuperar ? <Recuperar cfg={cfg} inicial={usuario} voltar={() => { setRecuperar(false); setSenha(""); }} entrou={entrou} /> : cfg.cadastrado ? (
          <form onSubmit={enviar}>
            <h1>{cfg.nome}</h1>
            <p>Entre com a sua conta de e-mail</p>
            <label htmlFor="usuario">Usuário</label>
            <div className="campo">
              <input id="usuario" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" autoCapitalize="none"
                autoCorrect="off" spellCheck={false} autoFocus required />
              {!usuario.includes("@") && <span className="sufixo">@{cfg.dominio}</span>}
            </div>
            <label htmlFor="senha">Senha</label>
            <div className="campo">
              <input id="senha" type={ver ? "text" : "password"} value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" required />
              <button type="button" className="redondo" aria-label={ver ? "Ocultar a senha" : "Mostrar a senha"} onClick={() => setVer(!ver)}>
                <Icone n={ver ? "visibility_off" : "visibility"} /></button>
            </div>
            <label className="manter"><input type="checkbox" checked={manter} onChange={(e) => setManter(e.target.checked)} /> Manter conectado neste aparelho</label>
            {erro && <p className="erro" role="alert">{erro}</p>}
            <button className="cheio" disabled={indo}>{indo ? "Entrando…" : "Entrar"}</button>
            {cfg.recuperaSenha && <button type="button" className="texto esqueceu" onClick={() => { setErro(""); setRecuperar(true); }}>Esqueceu a senha?</button>}
          </form>
        ) : (
          !cfg.pronto ? <div className="aviso"><h1>Falta pouco</h1><p>O Hmail está no ar, mas ainda não foi configurado.</p><p><a href="/admin">Abrir o painel do administrador</a></p></div>
          : <div className="aviso"><h1>Endereço não cadastrado</h1>
            <p>Este endereço ainda não está ligado a um domínio de e-mail. Use o endereço de webmail da sua empresa ou fale com o administrador.</p></div>
        )}
      </main>
      <Rodape versao={cfg.versao} />
    </div>
  );
}

/** Pede o código, mandado ao e-mail de segurança, e cria outra senha. */
function Recuperar({ cfg, inicial, voltar, entrou }: { cfg: Config; inicial: string; voltar: () => void; entrou: () => Promise<void> }) {
  const [usuario, setUsuario] = useState(inicial), [pediu, setPediu] = useState(false), [erro, setErro] = useState(""), [indo, setIndo] = useState(false);
  const fazer = (f: (d: FormData) => Promise<void>) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    setErro(""); setIndo(true);
    try { await f(d); } catch (x) { setErro((x as Error).message); }
    setIndo(false);
  };
  if (!pediu) {
    return (
      <form key="pedir" onSubmit={fazer(async () => { await api("POST", "/recuperar", { usuario }); setPediu(true); })}>
        <h1>Recuperar a senha</h1>
        <p>Mandamos um código para o e-mail de segurança que você cadastrou no seu perfil.</p>
        <label htmlFor="usuario">Usuário</label>
        <div className="campo"><input id="usuario" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus required />
          {!usuario.includes("@") && <span className="sufixo">@{cfg.dominio}</span>}</div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="cheio" disabled={indo}>{indo ? "Enviando…" : "Enviar código"}</button>
        <button type="button" className="texto esqueceu" onClick={voltar}>Voltar</button>
      </form>
    );
  }
  return (
    <form key="criar" onSubmit={fazer(async (d) => {
      const nova = conferirNovas(d);
      await api("POST", "/recuperar/confirmar", { usuario, codigo: d.get("codigo"), nova });
      await api("POST", "/login", { usuario, senha: nova, manter: true });
      await entrou();
    })}>
      <h1>Criar uma senha nova</h1>
      <p>Se a conta <strong>{usuario}</strong> tiver um e-mail de segurança, o código chega nele em instantes. Ele vale por 15 minutos.</p>
      <label htmlFor="codigo">Código</label>
      <div className="campo"><input id="codigo" name="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={12} autoFocus required /></div>
      <Senha nome="nova" rotulo="Senha nova (8 caracteres ou mais)" completar="new-password" />
      <Senha nome="repete" rotulo="Repita a senha nova" completar="new-password" />
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="cheio" disabled={indo}>{indo ? "Aguarde…" : "Salvar e entrar"}</button>
      <button type="button" className="texto esqueceu" onClick={() => { setErro(""); setPediu(false); }}>Não recebeu? Pedir outro código</button>
      <p className="explica">Sem e-mail de segurança cadastrado, fale com o administrador do e-mail da empresa.</p>
    </form>
  );
}
