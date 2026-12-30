import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, ler, type Aparelho, type Eu, type Pessoa, type Preferencias } from "./api";
import { Linha, Opcoes } from "./Ajustes";
import { Avatar, Dialogo, Icone } from "./pecas";
import { dataCompleta } from "./util";
import { tr, trServidor } from "./idioma";

interface Props { eu: Eu; pref: Preferencias; mudarPref: (p: Partial<Preferencias>) => Promise<boolean>; avisar: (t: string) => void }

export function Perfil({ eu, pref, mudarPref, avisar }: Props) {
  const [nome, setNome] = useState(pref.nome), [foto, setFoto] = useState(false), [senha, setSenha] = useState(false), [seg, setSeg] = useState(false), [tiraSeg, setTiraSeg] = useState(false);
  useEffect(() => setNome(pref.nome), [pref.nome]);
  return (
    <div className="perfil">
      <Linha t={tr("Seu nome")}>
        <form className="nome-linha" onSubmit={async (e) => { e.preventDefault(); if (await mudarPref({ nome: nome.trim() })) avisar(tr("Nome salvo.")); }}>
          <input type="text" aria-label={tr("Seu nome")} maxLength={200} value={nome} autoComplete="name" onChange={(e) => setNome(e.target.value)} /><button className="simples" disabled={nome.trim() === pref.nome}>{tr("Salvar")}</button>
        </form>
        <p>{tr("Quem recebe vê:")} {nome.trim() ? `${nome.trim()} <${eu.email}>` : eu.email}</p>
      </Linha>
      <Linha t={tr("Minha foto")}><div className="minha-foto"><button type="button" className="foto-grande" aria-label={eu.avatar ? tr("Mudar ou remover a foto") : tr("Adicionar uma foto")} onClick={() => setFoto(true)}><Avatar nome={pref.nome} email={eu.email} t={72} /><span><Icone n="photo_camera" t={16} /></span></button>
        <p>{tr("Sua foto do perfil fica visível para quem também usa este Hmail.")}</p></div></Linha>
      <Remetentes {...{ eu, pref, mudarPref, avisar }} />
      <Linha t={tr("Senha")}><p>{eu.trocaSenha ? tr("A mesma do Outlook e do celular. Ao trocar aqui, atualize-a neles também.") : tr("Para trocar a senha, fale com o administrador do e-mail.")}</p>
        {eu.trocaSenha && <button type="button" className="elo" onClick={() => setSenha(true)}>{tr("Trocar senha")}</button>}</Linha>
      <Linha t={tr("E-mail de segurança")}><p>{eu.seguranca ? <>{tr("Se você esquecer a senha, o link para criar outra vai para")} <b>{eu.seguranca}</b>.</> : eu.recuperaSenha ? tr("Cadastre o endereço de outra conta sua, como a pessoal. Se você esquecer a senha, é para lá que vai o link para criar outra.") : tr("O administrador ainda não ligou a recuperação de senha.")}</p>
        {eu.recuperaSenha && <span className="elos"><button type="button" className="elo" onClick={() => setSeg(true)}>{eu.seguranca ? tr("Mudar") : tr("Cadastrar")}</button>{eu.seguranca && <button type="button" className="elo" onClick={() => setTiraSeg(true)}>{tr("Remover")}</button>}</span>}</Linha>
      <Aparelhos avisar={avisar} />
      {foto && <Foto tem={!!eu.avatar} fechar={() => setFoto(false)} avisar={avisar} />}
      {senha && <TrocarSenha fechar={() => setSenha(false)} avisar={avisar} email={eu.email} />}
      {seg && <Seguranca atual={eu.seguranca} fechar={() => setSeg(false)} avisar={avisar} />}
      {tiraSeg && (
        <Formulario titulo={tr("Remover o e-mail de segurança?")} botao={tr("Remover")} fechar={() => setTiraSeg(false)} enviar={async (d) => { await api("POST", "/perfil/seguranca/remover", { senha: d.get("senha") }); avisar(tr("E-mail de segurança removido.")); setTiraSeg(false); }}>
          <p>{tr("Sem ele, só o administrador consegue ajudar se você esquecer a senha.")}</p><Senha nome="senha" rotulo={tr("Sua senha atual")} completar="current-password" foco />
        </Formulario>
      )}
    </div>
  );
}

/** Diálogo com um formulário que mostra o erro do servidor sem perder o que foi digitado. */
export function Formulario({ titulo, botao, fechar, enviar, children, cancelar = tr("Cancelar") }: { titulo: string; botao: string; fechar: () => void; enviar: (d: FormData) => Promise<void>; children: React.ReactNode; cancelar?: string }) {
  const [erro, setErro] = useState(""), [indo, setIndo] = useState(false);
  return (
    <Dialogo firme titulo={titulo} fechar={fechar}>
      <form onSubmit={async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const d = new FormData(e.currentTarget); setErro(""); setIndo(true); try { await enviar(d); } catch (x) { setErro((x as Error).message); } setIndo(false); }}>
        {children}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-pe"><button type="button" className="texto" onClick={fechar}>{cancelar}</button><button className="cheio" disabled={indo}>{indo ? tr("Aguarde...") : botao}</button></div>
      </form>
    </Dialogo>
  );
}

export function Senha({ nome, rotulo, completar, foco }: { nome: string; rotulo: string; completar: "current-password" | "new-password"; foco?: boolean }) {
  const [ver, setVer] = useState(false);
  return <><label htmlFor={"s-" + nome}>{rotulo}</label><div className="campo"><input id={"s-" + nome} name={nome} type={ver ? "text" : "password"} autoComplete={completar} required minLength={completar === "new-password" ? 8 : undefined} autoFocus={foco} />
    <button type="button" className="redondo" aria-label={ver ? tr("Ocultar a senha") : tr("Mostrar a senha")} onClick={() => setVer(!ver)}><Icone n={ver ? "visibility_off" : "visibility"} /></button></div></>;
}
export function conferirNovas(d: FormData) {
  if (d.get("nova") !== d.get("repete")) throw new Error("As duas senhas novas não são iguais.");
  return String(d.get("nova"));
}

function TrocarSenha({ fechar, avisar, email }: { fechar: () => void; avisar: (t: string) => void; email: string }) {
  return (
    <Formulario titulo={tr("Trocar senha")} botao={tr("Trocar senha")} fechar={fechar} enviar={async (d) => { await api("POST", "/perfil/senha", { atual: d.get("atual"), nova: conferirNovas(d) }); avisar(tr("Senha trocada. Atualize-a também no Outlook e no celular.")); fechar(); }}>
      <input type="text" name="usuario" autoComplete="username" value={email} readOnly hidden />
      <Senha nome="atual" rotulo={tr("Senha atual")} completar="current-password" foco /><Senha nome="nova" rotulo={tr("Senha nova (8 caracteres ou mais)")} completar="new-password" /><Senha nome="repete" rotulo={tr("Repita a senha nova")} completar="new-password" />
      <p className="explica">{tr("Os outros aparelhos conectados ao Hmail vão precisar entrar de novo.")}</p>
    </Formulario>
  );
}

function Seguranca({ atual, fechar, avisar }: { atual: string; fechar: () => void; avisar: (t: string) => void }) {
  const [email, setEmail] = useState("");
  if (email) {
    return (
      <Formulario key="codigo" titulo={tr("Confirme o código")} botao={tr("Confirmar")} fechar={fechar} enviar={async (d) => { await api("POST", "/perfil/seguranca/confirmar", { codigo: d.get("codigo") }); avisar(tr("E-mail de segurança confirmado.")); fechar(); }}>
        <p>{tr("Mandamos um código de 8 números para")} <strong>{email}</strong>{tr(". Ele vale por 15 minutos. Se não aparecer, olhe também no spam.")}</p>
        <label htmlFor="cod">{tr("Código")}</label><div className="campo"><input id="cod" name="codigo" inputMode="numeric" autoComplete="one-time-code" required autoFocus maxLength={12} /></div>
      </Formulario>
    );
  }
  return (
    <Formulario key="email" titulo={atual ? tr("Mudar o e-mail de segurança") : tr("Cadastrar e-mail de segurança")} botao={tr("Enviar código")} fechar={fechar} enviar={async (d) => { const e = String(d.get("email")).trim(); await api("POST", "/perfil/seguranca", { email: e, senha: d.get("senha") }); setEmail(e); }}>
      <label htmlFor="es">{tr("Endereço de outra conta sua")}</label><div className="campo"><input id="es" name="email" type="email" autoComplete="email" required autoFocus placeholder={tr("voce@exemplo.com")} /></div>
      <Senha nome="senha" rotulo={tr("Sua senha atual")} completar="current-password" />
    </Formulario>
  );
}

function Remetentes({ eu, pref, mudarPref, avisar }: Props) {
  const [novo, setNovo] = useState<Partial<Pessoa> & { edita?: boolean }>(), [sugestoes, setSugestoes] = useState<string[]>([]);
  const n = pref.remetentes.length;
  useEffect(() => { ler<string[]>("/remetentes/sugestoes").then(setSugestoes, () => {}); }, [n]);
  const linhas = [{ nome: pref.nome, email: eu.email }, ...pref.remetentes], padrao = pref.remetentePadrao || eu.email;
  return (
    <>
      <Linha t={tr("Enviar e-mail como")} nota={tr("os endereços que você pode escolher no campo “De” ao escrever")}>
        <ul className="itens">{linhas.map((r, i) => (
          <li key={r.email}><div><strong>{r.nome || pref.nome || r.email}</strong><p>{r.email}</p></div>
            <span className="elos">{r.email === padrao ? n > 0 && <span>{tr("padrão")}</span> : <button type="button" className="elo" onClick={() => mudarPref({ remetentePadrao: i ? r.email : "" })}>{tr("Tornar padrão")}</button>}
              {i > 0 && <><button type="button" className="elo" aria-label={tr`Editar ${r.email}`} onClick={() => setNovo({ ...r, edita: true })}>{tr("Editar")}</button><button type="button" className="elo" aria-label={tr`Remover ${r.email}`} onClick={async () => { if (await mudarPref({ remetentes: pref.remetentes.filter((x) => x.email !== r.email) })) avisar(tr`${r.email} não aparece mais no campo “De”.`); }}>{tr("Remover")}</button></>}</span></li>
        ))}</ul>
        <button type="button" className="elo" onClick={() => setNovo({})}>{tr("Adicionar outro endereço")}</button>
      </Linha>
      {n > 0 && <Linha t={tr("Ao responder")}><Opcoes nome="mesmo" atual={pref.responderDoMesmo} mudar={(responderDoMesmo) => mudarPref({ responderDoMesmo })} lista={[[true, tr("Usar o endereço que recebeu a mensagem")], [false, tr("Usar sempre o endereço padrão")]]} /></Linha>}
      {novo && (
        <Formulario titulo={novo.edita ? tr("Editar o endereço") : tr("Adicionar outro endereço")} botao={novo.edita ? tr("Salvar") : tr("Adicionar")} fechar={() => setNovo(undefined)} enviar={async (d) => {
          const r = { nome: String(d.get("nome")).trim(), email: novo.edita ? novo.email! : String(d.get("email")).trim() };
          await api("POST", "/remetentes", r); avisar(novo.edita ? tr("Endereço alterado.") : tr`Você já pode enviar como ${r.email.toLowerCase()}.`); setNovo(undefined);
        }}>
          <label htmlFor="rn">{tr("Nome que aparece para quem recebe")}</label><div className="campo"><input id="rn" name="nome" maxLength={200} defaultValue={novo.nome ?? pref.nome} autoFocus={novo.edita} /></div>
          {!novo.edita && <><label htmlFor="re">{tr("Endereço de e-mail")}</label><div className="campo"><input id="re" name="email" type="email" required autoFocus list="apelidos" /></div>
            <datalist id="apelidos">{sugestoes.map((s) => <option key={s} value={s} />)}</datalist>
            {sugestoes.length > 0 && <p className="explica">{tr("Os seus apelidos:")} {sugestoes.map((s) => <button key={s} type="button" className="atalho" onClick={() => { (document.getElementById("re") as HTMLInputElement).value = s; }}>{s}</button>)}</p>}
            <p className="explica">{tr("O Hmail confere com o servidor se a sua conta pode usar esse endereço.")}</p></>}
        </Formulario>
      )}
    </>
  );
}

function descreverAparelho(n: string) {
  const nav = n.match(/Edg|OPR|SamsungBrowser|Firefox|FxiOS|CriOS|Chrome|Safari/)?.[0] ?? "", so = n.match(/iPhone|iPad|Android|Windows|Mac OS|CrOS|Linux/)?.[0] ?? "";
  const navs: Record<string, string> = { Edg: "Edge", OPR: "Opera", SamsungBrowser: "Samsung Internet", FxiOS: "Firefox", CriOS: "Chrome" };
  return { nome: [navs[nav] ?? nav, so && tr`no ${so === "Mac OS" ? "Mac" : so === "CrOS" ? "Chromebook" : so}`].filter(Boolean).join(" ") || tr("Navegador"), movel: /iPhone|iPad|Android/.test(so) };
}

function Aparelhos({ avisar }: { avisar: (t: string) => void }) {
  const [as, setAs] = useState<Aparelho[]>();
  const carregar = useCallback(() => { ler<Aparelho[]>("/perfil/aparelhos").then(setAs, () => setAs([])); }, []);
  useEffect(carregar, [carregar]);
  const sair = async (id = "") => { try { await api("DELETE", "/perfil/aparelhos" + (id && "?id=" + id)); avisar(id ? tr("Aparelho desconectado.") : tr("Os outros aparelhos foram desconectados.")); } catch (e) { avisar((e as Error).message); } carregar(); };
  if (!as?.length) return null;
  return (
    <Linha t={tr("Onde você entrou no Hmail")}>
      <ul className="itens">{as.map((a) => { const d = descreverAparelho(a.navegador); return (
        <li key={a.id}><Icone n={d.movel ? "phone" : "computer"} /><div><strong>{d.nome}</strong><p>{a.este ? tr("Este aparelho") : tr("Usado em ") + dataCompleta(a.visto)}</p></div>{!a.este && <span className="elos"><button type="button" className="elo" onClick={() => sair(a.id)}>{tr("Desconectar")}</button></span>}</li>); })}</ul>
      {as.length > 1 && <button type="button" className="elo" onClick={() => sair()}>{tr("Desconectar todos os outros")}</button>}
    </Linha>
  );
}

const LADO = 280, FINAL = 320;
/** Escolher, enquadrar e salvar a foto. */
export function Foto({ tem, fechar, avisar }: { tem: boolean; fechar: () => void; avisar: (t: string) => void }) {
  const [img, setImg] = useState<HTMLImageElement>(), [zoom, setZoom] = useState(1), [pos, setPos] = useState({ x: 0, y: 0 }), [indo, setIndo] = useState(false), [erro, setErro] = useState("");
  const arquivo = useRef<HTMLInputElement>(null), arrasta = useRef<{ x: number; y: number }>(null);
  const abrir = (f?: File) => {
    if (!f) return;
    setErro("");
    const r = new FileReader();
    r.onload = () => { const i = new Image(); i.onload = () => { setImg(i); setZoom(1); setPos({ x: 0, y: 0 }); }; i.onerror = () => setErro(tr("Este arquivo não é uma imagem que o navegador consiga abrir.")); i.src = r.result as string; };
    r.readAsDataURL(f);
  };
  const escala = img ? (LADO / Math.min(img.naturalWidth, img.naturalHeight)) * zoom : 1, l = (img?.naturalWidth ?? 0) * escala, a = (img?.naturalHeight ?? 0) * escala;
  const prender = (p: { x: number; y: number }, larg = l, alt = a) => ({ x: Math.max(-(larg - LADO) / 2, Math.min((larg - LADO) / 2, p.x)), y: Math.max(-(alt - LADO) / 2, Math.min((alt - LADO) / 2, p.y)) });
  const ampliar = (z: number) => { const k = z / zoom; setZoom(z); setPos((p) => prender({ x: p.x * k, y: p.y * k }, l * k, a * k)); };
  const salvar = async () => {
    setIndo(true); setErro("");
    try {
      const c = document.createElement("canvas"), k = FINAL / LADO; c.width = c.height = FINAL;
      const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, FINAL, FINAL); x.imageSmoothingQuality = "high";
      x.drawImage(img!, ((LADO - l) / 2 + pos.x) * k, ((LADO - a) / 2 + pos.y) * k, l * k, a * k);
      const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.92));
      const r = await fetch("/api/perfil/avatar", { method: "PUT", headers: { "X-Hmail": "1", "Content-Type": "image/jpeg" }, body: b });
      if (!r.ok) throw new Error(trServidor((await r.json().catch(() => null))?.erro ?? "não foi possível salvar"));
      avisar(tr("Foto salva.")); fechar();
    } catch (e) { setErro((e as Error).message); setIndo(false); }
  };
  return (
    <Dialogo titulo={tr("Foto do perfil")} fechar={fechar}>
      {img ? (
        <div className="recorte">
          <div className="recorte-area" style={{ width: LADO, height: LADO }} tabIndex={0} role="group" aria-label={tr("Arraste para enquadrar; as setas do teclado também movem")}
            onPointerDown={(e) => { arrasta.current = { x: e.clientX - pos.x, y: e.clientY - pos.y }; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { if (arrasta.current) setPos(prender({ x: e.clientX - arrasta.current.x, y: e.clientY - arrasta.current.y })); }} onPointerUp={() => { arrasta.current = null; }}
            onKeyDown={(e) => { const d = ({ ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] } as Record<string, number[]>)[e.key]; if (d) { e.preventDefault(); setPos((p) => prender({ x: p.x + d[0], y: p.y + d[1] })); } }}>
            <img src={img.src} alt="" draggable={false} style={{ width: l, height: a, left: (LADO - l) / 2 + pos.x, top: (LADO - a) / 2 + pos.y }} /></div>
          <label>{tr("Zoom")}<input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => ampliar(Number(e.target.value))} /></label>
        </div>
      ) : <><p>{tr("A foto aparece para os colegas e para quem troca e-mails com você e também usa este Hmail.")}</p>
        <button type="button" className="solte-foto" onClick={() => arquivo.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); abrir(e.dataTransfer.files[0]); }}><Icone n="photo_camera" t={32} />{tr("Escolher uma imagem")}</button></>}
      <input ref={arquivo} type="file" hidden accept="image/*" aria-label={tr("Escolher a foto")} onChange={(e) => { abrir(e.target.files?.[0]); e.target.value = ""; }} />
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="dialogo-pe">
        {!img && tem && <button type="button" className="texto" onClick={async () => { try { await api("DELETE", "/perfil/avatar"); avisar(tr("Foto removida.")); fechar(); } catch (e) { setErro((e as Error).message); } }}>{tr("Remover a foto atual")}</button>}
        <button type="button" className="texto" onClick={fechar}>{tr("Cancelar")}</button>{img && <button type="button" className="cheio" disabled={indo} onClick={salvar}>{tr("Salvar foto")}</button>}</div>
    </Dialogo>
  );
}
