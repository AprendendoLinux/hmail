import "@fontsource-variable/roboto/wght.css";
import "@fontsource-variable/outfit/wght.css";
import "./estilo.css";
import { Versao } from "./pecas";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ler, quandoSair, type Config, type Eu } from "./api";
import { cuidarDasDicas } from "./dicas";
import { aplicarTema } from "./tema";
import { linkDeSenha, Login, Redefinir } from "./Login";
import { Caixa } from "./Caixa";
import { tr, usarIdioma } from "./idioma";

// O painel é outra página: quem usa o e-mail não o baixa.
const PaginaAdmin = lazy(() => import("./Admin").then((m) => ({ default: m.PaginaAdmin })));
const Agendar = lazy(() => import("./Agendar"));
const Original = lazy(() => import("./Original").then((m) => ({ default: m.Original })));

function App() {
  const [cfg, setCfg] = useState<Config>();
  const [eu, setEu] = useState<Eu | null>();
  const [erro, setErro] = useState("");
  const carregar = useCallback(async () => {
    setErro("");
    try {
      setCfg(await ler<Config>("/config"));
      const conta = await ler<Eu>("/eu").catch((e) => { if (e.status === 401) return null; throw e; });
      if (conta && usarIdioma(conta.preferencias.idioma)) return; // a página recarrega na língua da conta
      setEu(conta);
    } catch (e) { setErro((e as Error).message); }
  }, []);
  useEffect(() => { quandoSair(() => setEu(null)); carregar(); }, [carregar]);
  const [link, setLink] = useState(linkDeSenha); // veio do e-mail de recuperação
  useEffect(() => { const f = () => linkDeSenha() && setLink(linkDeSenha()); addEventListener("hashchange", f); f(); return () => removeEventListener("hashchange", f); }, []);
  if (erro) return <div className="cheia"><p>{erro}</p><button className="cheio" onClick={carregar}>{tr("Tentar de novo")}</button></div>;
  if (!cfg || eu === undefined) return <div className="cheia"><img src="/hmail.svg" alt={tr("Abrindo o Hmail")} width="72" className="pulsa" /></div>;
  if (link) return <Redefinir versao={cfg.versao} link={link} sair={async () => { history.replaceState(null, "", "/"); await carregar(); setLink(""); }} />;
  if (!eu) return <Login cfg={cfg} entrou={carregar} />;
  return <Versao.Provider value={cfg.versao}><Caixa cfg={cfg} inicial={eu} saiu={() => setEu(null)} /></Versao.Provider>;
}

aplicarTema();
cuidarDasDicas();
const original = /^\/original\/(\d+)$/.exec(location.pathname)?.[1];
createRoot(document.getElementById("raiz")!).render(location.pathname.startsWith("/agendar/") ? <Suspense><Agendar /></Suspense> : original ? <Suspense><Original id={original} /></Suspense> : /^\/admin\/?$/.test(location.pathname) ? <Suspense><PaginaAdmin /></Suspense> : <App />);
