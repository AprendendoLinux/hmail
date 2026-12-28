import { useState, type FormEvent } from "react";
import { api, type Config } from "./api";
import { Icone, Marca, Rodape } from "./pecas";

export function Login({ cfg, entrou }: { cfg: Config; entrou: () => Promise<void> }) {
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [manter, setManter] = useState(true);
  const [ver, setVer] = useState(false);
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);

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
        {cfg.cadastrado ? (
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
          </form>
        ) : (
          <div className="aviso"><h1>Endereço não cadastrado</h1>
            <p>Este endereço ainda não está ligado a um domínio de e-mail. Use o endereço de webmail da sua empresa ou fale com o administrador.</p></div>
        )}
      </main>
      <Rodape versao={cfg.versao} />
    </div>
  );
}
