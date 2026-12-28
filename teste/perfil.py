"""Envio programado, remetentes e perfil: python3 teste/perfil.py programado|remetentes|conta|reinicio

As três primeiras partes podem rodar ao mesmo tempo; "reinicio" reinicia o contêiner hmail-dev
e roda sozinha. Usa gil, hugo, elis, fabio, joel e as caixas lia e avisos (cria se faltarem);
apaga o que houver nas pastas de gil, hugo e lia."""
import http.client, json, re, subprocess, sys, time, urllib.request
from datetime import datetime, timedelta, timezone
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import parsedate_to_datetime
import imaplib
from comum import RAIZ, SENHA, Api, _ctx, entregar, esperar, imap, procurar

rel = []
PASTA = "Envios programados"
CHAVE = re.search(r"^API_KEY=(.*)$", (RAIZ / "teste/mailcow/mailcow.conf").read_text(), re.M)[1]


def ok(nome, cond, extra=""):
    rel.append((nome, bool(cond)))
    print(("  ok   " if cond else "  FALHOU ") + nome, extra if not cond else "", flush=True)


def mailcow(caminho, dados=None):
    r = urllib.request.Request("https://127.0.0.1:8443/api/v1/" + caminho, json.dumps(dados).encode() if dados is not None else None, {"X-API-Key": CHAVE, "Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(r, context=_ctx, timeout=30).read())


def garantir_caixa(u, dom="empresa-a.test"):
    mailcow("add/mailbox", {"local_part": u, "domain": dom, "name": u.title(), "quota": "100", "password": SENHA, "password2": SENHA, "active": "1"})
    mailcow("edit/mailbox", {"items": [f"{u}@{dom}"], "attr": {"password": SENHA, "password2": SENHA}})


def limpar(m):
    for l in m.list()[1]:
        n = l.decode().rsplit('"/" ', 1)[1]
        if m.select(n)[0] == "OK": m.uid("STORE", "1:*", "+FLAGS", r"(\Deleted)"); m.expunge()


def ler(m, pasta, assunto):
    if m.select(f'"{pasta}"')[0] != "OK": return []
    r = []
    for u in procurar(m, "SUBJECT", assunto):
        d = m.uid("FETCH", u, "(FLAGS BODY.PEEK[])")[1]
        r.append((d[0][0].decode() + (d[1].decode() if isinstance(d[1], bytes) else ""), message_from_bytes(d[0][1], policy=policy.default)))
    return r


def chegou(m, assunto, limite=60):
    r = []
    esperar(lambda: r.extend(x for p in ("INBOX", "Junk") for x in ler(m, p, assunto)) or r, limite, .5)
    return r[0]


def P(e, n=""): return {"nome": n, "email": e}
def comp(**k): return {"para": [], "cc": [], "cco": [], "assunto": "", "html": "", "texto": "", "anexos": [], "referencias": [], **k}
def daqui(s): return (datetime.now(timezone.utc) + timedelta(seconds=s)).isoformat().replace("+00:00", "Z")
def lista(api, v): return api("GET", f"/conversas?visao={v}")[1]["conversas"]


def achar(api, v, assunto, limite=15):
    r = []
    esperar(lambda: r.extend(c for c in lista(api, v) if c["assunto"] == assunto) or r, limite, .3)
    return r[0]


def mensagem(api, v, assunto):
    c = achar(api, v, assunto)
    return [m for m in api("GET", f"/conversas/{c['id']}?visao={v}")[1] if m["assunto"] == assunto][-1]


def programado():
    GIL, HUGO = "gil@empresa-a.test", "hugo@empresa-b.test"
    mg, mh = imap(GIL), imap(HUGO)
    limpar(mg); limpar(mh)
    a = Api(20000); assert a.entrar("gil")[0] == 200
    o = EmailMessage(); o["From"], o["To"], o["Subject"], o["Message-ID"] = HUGO, GIL, "Orçamento prog", f"<orc{time.time()}@empresa-b.test>"; o.set_content("Pode confirmar?")
    entregar(GIL, o)
    orig = mensagem(a, "entrada", "Orçamento prog")
    ini = a("POST", "/compor", {"modo": "responder", "mensagem": orig["id"]})[1]

    s, r = a("POST", "/programar", comp(para=[P(HUGO)], assunto="Passado", quando=daqui(-60)))
    ok("hora que já passou é recusada", s == 400 and "futuro" in r["erro"], r)
    ok("sem destinatário é recusado", a("POST", "/programar", comp(assunto="x", quando=daqui(90)))[0] == 400)

    # um rascunho que vira programado
    s, d = a("PUT", "/rascunho", comp(para=[P(HUGO, "Hugo Lima")], cco=[P("bia@empresa-b.test")], assunto="Prog simples", html="<b>Bom dia</b>"))
    quando = daqui(38)
    s, x = a("POST", "/programar", comp(ref=d["ref"], id=d["id"], para=[P(HUGO, "Hugo Lima")], cco=[P("joel@empresa-b.test")], assunto="Prog simples", html="<b>Bom dia</b>", quando=quando))
    ok("programa o envio", s == 200, x)
    a("POST", "/programar", {**ini, "html": "<div>Confirmado</div>", "quando": daqui(38)})
    _, desiste = a("POST", "/programar", comp(para=[P(HUGO)], assunto="Prog cancelada", texto="não vai", simples=True, quando=daqui(40)))
    a("POST", "/programar", comp(para=[P(HUGO)], assunto="Prog apagada", texto="não vai", simples=True, quando=daqui(40)))
    a("POST", "/programar", comp(para=[P("ninguem@empresa-b.test")], assunto="Prog errada", texto="não existe", simples=True, quando=daqui(38)))

    c = achar(a, "programados", "Prog simples")
    ok("aparece em Programados com a hora", c.get("quando", "")[:19] == quando[:19], c)
    ok("o rascunho sai dos Rascunhos", not [1 for z in lista(a, "rascunhos") if z["assunto"] == "Prog simples"])
    papeis = {p["nome"]: p["papel"] for p in a("GET", "/pastas")[1]}
    ok("a pasta não vira marcador", papeis.get(PASTA) == "programados", papeis)
    ok("no Outlook a mensagem está na pasta dos programados", ler(mg, PASTA, "Prog simples"))
    ok("não dá para criar marcador com esse nome", a("POST", "/marcadores", {"nome": PASTA, "pai": 0, "cor": ""})[0] == 400)
    achar(a, "programados", "Prog cancelada"); ap = achar(a, "programados", "Prog apagada")
    ms = a("GET", f"/conversas/{achar(a, 'entrada', 'Orçamento prog')['id']}?visao=entrada")[1]
    ok("a resposta programada fica na conversa", any(m.get("programada") and m.get("quando") for m in ms), ms)
    ok("busca em:programados acha", len(a("GET", "/conversas?visao=todos&q=in%3Ascheduled")[1]["conversas"]) >= 4)

    s, r = a("POST", "/programados/cancelar", {"envio": desiste["envio"]})
    ok("cancelar devolve aos rascunhos", s == 200 and achar(a, "rascunhos", "Prog cancelada"), r)
    ok("o rascunho devolvido abre", a("POST", "/compor", {"modo": "rascunho", "mensagem": mensagem(a, "rascunhos", "Prog cancelada")["id"]})[1].get("ref") == r["ref"])
    a("POST", "/acoes", {"conversas": [ap["id"]], "individual": False, "acao": "lixeira", "visao": "programados", "marcador": 0})

    f, m = chegou(mh, "Prog simples")
    ok("sai na hora marcada", datetime.now(timezone.utc) - datetime.fromisoformat(quando.replace("Z", "+00:00")) < timedelta(seconds=12))
    ok("quem recebe não vê o Cco", m["Bcc"] is None and "Hugo Lima" in str(m["To"]))
    ok("a data é a do envio", abs((parsedate_to_datetime(str(m["Date"])) - datetime.now(timezone.utc)).total_seconds()) < 30, m["Date"])
    ok("o corpo chega inteiro", "<b>Bom dia</b>" in m.get_body(("html",)).get_content())
    ok("o Cco recebe", chegou(imap("joel@empresa-b.test"), "Prog simples", 20))
    chegou(mh, "Re: Orçamento prog")
    esperar(lambda: ler(mg, "Sent", "Prog simples"), 15, .5)
    ok("vai para Enviados com o Cco", "joel@" in str(ler(mg, "Sent", "Prog simples")[0][1]["Bcc"]))
    esperar(lambda: r"\Answered" in ler(mg, "INBOX", "Orçamento prog")[0][0], 15, .5)
    ok("a original fica como respondida", True)
    esperar(lambda: a("GET", "/falhas")[1], 15, .5)
    fs = a("GET", "/falhas")[1]
    ok("a que não pôde sair vira aviso", len(fs) == 1 and "ninguem@empresa-b.test" in fs[0]["erro"] and not fs[0]["programada"], fs)
    ok("e volta aos rascunhos", ler(mg, "Drafts", "Prog errada") and not ler(mg, PASTA, "Prog errada"))
    time.sleep(3)
    ok("a cancelada e a apagada não saem", not any(ler(mh, p, t) for p in ("INBOX", "Junk") for t in ("Prog cancelada", "Prog apagada")))
    ok("não sobra nada programado", not lista(a, "programados") and not procurar(mg, "SUBJECT", "Prog", "1:*") if mg.select(f'"{PASTA}"')[0] == "OK" else False)
    t = achar(a, "lixeira", "Prog apagada")
    a("POST", "/acoes", {"conversas": [t["id"]], "individual": False, "acao": "entrada", "visao": "lixeira", "marcador": 0})
    ok("a apagada volta como rascunho", ler(mg, "Drafts", "Prog apagada") and not ler(mg, "Sent", "Prog apagada"))
    a("DELETE", "/falhas/" + fs[0]["id"])


def remetentes():
    ELIS, APEL, FABIO = "elis@empresa-a.test", "comercial@empresa-a.test", "fabio@empresa-b.test"
    mailcow("add/alias", {"address": APEL, "goto": ELIS, "active": "1"})
    alias = [x for x in mailcow("get/alias/all") if x["address"] == APEL][0]["id"]
    mailcow("edit/alias", {"items": [alias], "attr": {"sender_allowed": "0"}})
    a = Api(20000); assert a.entrar("elis")[0] == 200
    a("PUT", "/preferencias", {"remetentes": [], "remetentePadrao": "", "responderDoMesmo": True})
    ok("sugere os apelidos da caixa", APEL in a("GET", "/remetentes/sugestoes")[1])
    s, r = a("POST", "/remetentes", P(APEL, "Comercial"))
    ok("endereço que o servidor não libera é recusado", s == 400 and "administrador" in r["erro"], r)
    ok("endereço de outra pessoa é recusado", a("POST", "/remetentes", P(FABIO))[0] == 400)
    a("PUT", "/preferencias", {"remetentes": [P(FABIO, "Fábio")]})
    ok("não dá para pular a conferência", a("GET", "/eu")[1]["preferencias"]["remetentes"] == [])
    s, r = a("POST", "/enviar", comp(de=FABIO, para=[P(FABIO)], assunto="Falsa"))
    ok("nem para enviar em nome de outro", s == 400, r)
    mailcow("edit/alias", {"items": [alias], "attr": {"sender_allowed": "1"}})
    s, r = a("POST", "/remetentes", P(APEL.upper(), "Comercial A"))
    ok("endereço liberado entra", s == 200 and a("GET", "/eu")[1]["preferencias"]["remetentes"] == [P(APEL, "Comercial A")], r)
    ok("e sai das sugestões", APEL not in a("GET", "/remetentes/sugestoes")[1])
    t = f"Rem {int(time.time())}"
    a("POST", "/enviar", comp(de=APEL, para=[P(FABIO)], assunto=t, html="<div>oi</div>"))
    _, m = chegou(imap(FABIO), t)
    ok("quem recebe vê o apelido", str(m["From"]) == "Comercial A <comercial@empresa-a.test>", m["From"])
    o = EmailMessage(); o["From"], o["To"], o["Cc"], o["Subject"], o["Message-ID"] = FABIO, APEL, "zeca@fora.test, " + ELIS, t + " volta", f"<{t.replace(' ', '')}@b.test>"; o.set_content("resposta")
    entregar(ELIS, o)
    v = mensagem(a, "entrada", t + " volta")["id"]
    i = a("POST", "/compor", {"modo": "responder-todos", "mensagem": v})[1]
    ok("a resposta sai do endereço que recebeu", i["de"] == APEL, i["de"])
    ok("responder a todos não inclui os meus endereços", [p["email"] for p in i["para"] + i["cc"]] == [FABIO, "zeca@fora.test"], i)
    a("PUT", "/preferencias", {"responderDoMesmo": False})
    ok("ou sempre do padrão, se a pessoa preferir", a("POST", "/compor", {"modo": "responder", "mensagem": v})[1]["de"] == ELIS)
    a("PUT", "/preferencias", {"responderDoMesmo": True, "remetentePadrao": APEL})
    ok("o padrão fica guardado", a("GET", "/eu")[1]["preferencias"]["remetentePadrao"] == APEL)
    s, d = a("PUT", "/rascunho", comp(de=APEL, para=[P(FABIO)], assunto=t + " rasc"))
    ok("o rascunho lembra o remetente", a("POST", "/compor", {"modo": "rascunho", "mensagem": mensagem(a, "rascunhos", t + " rasc")["id"]})[1]["de"] == APEL)
    ok("de:eu acha os dois endereços", any(c["assunto"] == t for c in a("GET", "/conversas?visao=todos&q=de%3Aeu")[1]["conversas"]))
    ok("os meus endereços não viram sugestão", not {ELIS, APEL} & {p["email"] for p in a("GET", "/pessoas")[1]})
    # a liberação cai depois: o envio falha com uma explicação
    mailcow("edit/alias", {"items": [alias], "attr": {"sender_allowed": "0"}})
    a("POST", "/enviar", comp(de=APEL, para=[P(FABIO)], assunto=t + " sem", html="oi"))
    esperar(lambda: a("GET", "/falhas")[1], 25, .5)
    fs = a("GET", "/falhas")[1]
    ok("sem a liberação, o aviso explica", "não deixa mais" in fs[0]["erro"], fs)
    for f in fs: a("DELETE", "/falhas/" + f["id"])
    a("PUT", "/preferencias", {"remetentes": []})
    p = a("GET", "/eu")[1]["preferencias"]
    ok("remover tira também o padrão", p["remetentes"] == [] and p["remetentePadrao"] == "", p)
    a("DELETE", "/rascunho/" + d["ref"])
    mailcow("edit/alias", {"items": [alias], "attr": {"sender_allowed": "1"}})  # como fica para os testes no navegador


def bruto(api, metodo, caminho, dados=None):
    c = http.client.HTTPConnection("127.0.0.1", api.porta, timeout=60)
    c.request(metodo, "/api" + caminho, dados, {"Host": api.host, "X-Hmail": "1", "Cookie": api.cookie or ""})
    r = c.getresponse(); b = r.read()
    return r.status, r.headers, b


def png(n=256):
    import struct, zlib
    linhas = b"".join(b"\0" + bytes((x % 256, y % 256, 120)) * 1 if 0 else b"\0" + b"".join(bytes((x % 256, y % 256, 120)) for x in range(n)) for y in range(n))
    p = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + p(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 2, 0, 0, 0)) + p(b"tEXt", b"Local\0segredo-da-foto") + p(b"IDAT", zlib.compress(linhas)) + p(b"IEND", b"")


def entra_imap(email, senha):
    m = imaplib.IMAP4_SSL("127.0.0.1", 2993, ssl_context=_ctx)
    try: m.login(email, senha); return True
    except imaplib.IMAP4.error: return False


VISTOS = set()
def codigos(m):
    r = [x for p in ("INBOX", "Junk") for _, x in ler(m, p, "digo") if str(x["From"]).startswith("Hmail ")]
    return {re.search(r"código é: (\d{4} \d{4})", x.get_body().get_content())[1]: x for x in r}


def codigo(m):
    r = {}
    esperar(lambda: r.update({k: v for k, v in codigos(m).items() if k not in VISTOS}) or r, 30, .5)
    VISTOS.update(r)
    return list(r.items())[-1]


def conta():
    LIA, JOEL, N1, N2 = "lia@empresa-a.test", "joel@empresa-b.test", "Primeira-Troca-91", "Segunda.Troca.92"
    garantir_caixa("lia"); garantir_caixa("avisos")
    mj, ml = imap(JOEL), imap(LIA); limpar(ml)
    a, a2, b = Api(20000), Api(20000), Api(20001)
    assert a.entrar("lia")[0] == 200 and a2.entrar("lia")[0] == 200 and b.entrar("joel")[0] == 200
    c = a("GET", "/eu")[1]
    ok("o perfil diz o que está ligado", c["trocaSenha"] and c["recuperaSenha"], c)

    # foto
    ok("arquivo que não é imagem é recusado", bruto(a, "PUT", "/perfil/avatar", b"<svg onload=alert(1)>")[0] == 400)
    s, _, r = bruto(a, "PUT", "/perfil/avatar", png())
    ok("guarda a foto", s == 200 and a("GET", "/eu")[1]["avatar"] == json.loads(r)["versao"], r)
    s, h, img = bruto(a, "GET", "/avatares/" + LIA)
    ok("a foto é refeita, sem os dados do arquivo", h["Content-Type"] == "image/jpeg" and b"segredo" not in img and "sandbox" in h["Content-Security-Policy"])
    col = Api(20000); col.entrar("gil")
    ok("os colegas veem", LIA in col("GET", "/avatares")[1] and bruto(col, "GET", "/avatares/" + LIA)[0] == 200)
    if not any(LIA in str(x["From"]) for _, x in ler(mj, "INBOX", "")):
        ok("outra empresa que nunca falou com ela não vê", LIA not in b("GET", "/avatares")[1] and bruto(b, "GET", "/avatares/" + LIA)[0] == 404)
    a("DELETE", "/perfil/avatar")
    ok("remove a foto", a("GET", "/eu")[1]["avatar"] == "" and LIA not in col("GET", "/avatares")[1])
    ok("sem entrar, nada de fotos", Api(20000)("GET", "/avatares")[0] == 401)

    # e-mail de segurança
    VISTOS.update(codigos(mj)); a("POST", "/perfil/seguranca/remover", {"senha": SENHA})
    s, r = a("POST", "/perfil/seguranca", {"email": JOEL, "senha": "errada"})
    ok("o e-mail de segurança pede a senha", s == 403, r)
    ok("não aceita a própria conta", a("POST", "/perfil/seguranca", {"email": LIA, "senha": SENHA})[0] == 400)
    ok("nem endereço incompleto", a("POST", "/perfil/seguranca", {"email": "lia@", "senha": SENHA})[0] == 400)
    t = time.time(); s, r = a("POST", "/perfil/seguranca", {"email": JOEL, "senha": SENHA})
    cod, x = codigo(mj)
    ok("o código chega", s == 200 and str(x["From"]) == "Hmail <avisos@empresa-a.test>", r)
    ok("código errado é recusado", a("POST", "/perfil/seguranca/confirmar", {"codigo": "0000 0000"})[0] == 400 and a("GET", "/eu")[1]["seguranca"] == "")
    s, r = a("POST", "/perfil/seguranca/confirmar", {"codigo": cod})
    ok("código certo confirma", s == 200 and a("GET", "/eu")[1]["seguranca"] == JOEL, r)
    ok("o código não vale duas vezes", a("POST", "/perfil/seguranca/confirmar", {"codigo": cod})[0] == 400)

    # senha
    ok("senha atual errada não troca", a("POST", "/perfil/senha", {"atual": "x", "nova": N1})[0] == 403)
    ok("senha curta é recusada", a("POST", "/perfil/senha", {"atual": SENHA, "nova": "abc"})[0] == 400)
    a("POST", "/programar", comp(para=[P(JOEL)], assunto=f"Prog senha {int(t)}", texto="oi", simples=True, quando=daqui(33)))
    s, r = a("POST", "/perfil/senha", {"atual": SENHA, "nova": N1})
    ok("troca a senha", s == 200, r)
    ok("a senha nova vale no mailcow", entra_imap(LIA, N1))
    ok("este navegador continua dentro", a("GET", "/pastas")[0] == 200 and a("PUT", "/rascunho", comp(assunto="depois da troca"))[0] == 200)
    ok("os outros saem", a2("GET", "/eu")[0] == 401)
    velha = Api(20000); ok("a senha antiga não entra mais", velha.entrar("lia")[0] == 401)
    a3 = Api(20000); ok("a nova entra", a3.entrar("lia", N1)[0] == 200)
    ap = a("GET", "/perfil/aparelhos")[1]
    ok("lista os aparelhos, este primeiro", len(ap) == 2 and ap[0]["este"] and not ap[1]["este"], ap)
    a("DELETE", "/perfil/aparelhos?id=" + ap[1]["id"])
    ok("desconecta um aparelho", a3("GET", "/eu")[0] == 401 and a("GET", "/eu")[0] == 200)
    ok("o envio programado sai com a senha nova", chegou(mj, f"Prog senha {int(t)}", 60))

    # recuperação
    f = Api(20000)
    r1, r2 = f("POST", "/recuperar", {"usuario": "nao-existe"}), None
    r2 = f("POST", "/recuperar", {"usuario": "lia"})
    ok("a resposta não conta se a conta existe", r1 == r2 and r1[0] == 200, (r1, r2))
    cod, x = codigo(mj)
    ok("o código de recuperação chega ao e-mail de segurança", LIA in x.get_body().get_content())
    s, r = f("POST", "/recuperar/confirmar", {"usuario": "lia", "codigo": "1234 5678", "nova": N2})
    s0, r0 = f("POST", "/recuperar/confirmar", {"usuario": "nao-existe", "codigo": "1234 5678", "nova": N2})
    ok("código errado: mesma resposta para quem existe ou não", (s, r) == (s0, r0) and s == 400, (r, r0))
    regra = mailcow("get/passwordpolicy")
    mailcow("edit/passwordpolicy", {"items": ["none"], "attr": {"numbers": "1", "lowerupper": "1"}})
    s, r = f("POST", "/recuperar/confirmar", {"usuario": "lia", "codigo": cod, "nova": "aaaaaaaaa"})
    mailcow("edit/passwordpolicy", {"items": ["none"], "attr": {k: str(int(regra[k])) for k in ("numbers", "lowerupper")}})
    ok("senha fora da regra do mailcow é explicada", s == 400 and "fraca" in r["erro"], r)
    s, r = f("POST", "/recuperar/confirmar", {"usuario": "lia", "codigo": cod.replace(" ", ""), "nova": N2})
    ok("código certo cria a senha nova", s == 200 and f.entrar("lia", N2)[0] == 200, r)
    ok("todas as sessões caem", a("GET", "/eu")[0] == 401)
    ok("o código usado não vale mais", f("POST", "/recuperar/confirmar", {"usuario": "lia", "codigo": cod, "nova": N1})[0] == 400)
    f("POST", "/recuperar", {"usuario": "lia"}); cod, _ = codigo(mj)
    for i in range(5): f("POST", "/recuperar/confirmar", {"usuario": "lia", "codigo": f"0000 000{i}", "nova": N1})
    ok("cinco erros gastam o código", f("POST", "/recuperar/confirmar", {"usuario": "lia", "codigo": cod, "nova": N1})[0] == 400)
    m = imaplib.IMAP4_SSL("127.0.0.1", 2993, ssl_context=_ctx); m.login(LIA, N2)
    esperar(lambda: len(ler(m, "INBOX", "senha da sua conta mudou")) >= 2, 20, .5)
    ok("a pessoa é avisada das trocas", ler(m, "INBOX", "segurança da sua conta mudou"))
    s, r = f("POST", "/perfil/seguranca/remover", {"senha": N2})
    ok("remove o e-mail de segurança", s == 200 and f("GET", "/eu")[1]["seguranca"] == "", r)
    f("POST", "/perfil/senha", {"atual": N2, "nova": SENHA})
    ok("volta à senha de teste", Api(20000).entrar("lia")[0] == 200)


def reinicio():
    GIL, HUGO, LIA = "gil@empresa-a.test", "hugo@empresa-b.test", "lia@empresa-a.test"
    garantir_caixa("lia"); mh = imap(HUGO); t = str(int(time.time()))
    a, l = Api(20000), Api(20000); assert a.entrar("gil")[0] == 200 and l.entrar("lia")[0] == 200
    a("POST", "/programar", comp(para=[P(HUGO)], assunto="Reinicio " + t, texto="oi", simples=True, quando=daqui(33)))
    l("POST", "/programar", comp(para=[P(HUGO)], assunto="Senha velha " + t, texto="oi", simples=True, quando=daqui(33)))
    a("POST", "/sair"); l("POST", "/sair")
    outra = "Trocada-pelo-admin-7"
    mailcow("edit/mailbox", {"items": [LIA], "attr": {"password": outra, "password2": outra}})
    subprocess.run(["docker", "restart", "hmail-dev"], check=True, capture_output=True)
    ok("sai com todos fora e depois de reiniciar", chegou(mh, "Reinicio " + t, 70))
    esperar(lambda: l.entrar("lia", outra)[0] == 200, 20, 1)
    esperar(lambda: l("GET", "/falhas")[1], 20, .5)
    f = l("GET", "/falhas")[1]
    ok("com a senha trocada no mailcow, vira aviso", "senha da sua conta mudou" in f[0]["erro"], f)
    # Se o Dovecot ainda aceitava a senha antiga (ele a guarda por 5 min), ela já voltou aos rascunhos.
    s, r = l("POST", "/programados/cancelar", {"mensagem": f[0]["mensagem"]}) if f[0]["programada"] else (200, "")
    ok("e a mensagem volta aos rascunhos", s == 200 and achar(l, "rascunhos", "Senha velha " + t), r)
    l("DELETE", "/falhas/" + f[0]["id"])
    time.sleep(1); ok("não saiu com a senha antiga", not ler(mh, "INBOX", "Senha velha " + t))
    garantir_caixa("lia")


if __name__ == "__main__":
    globals()[sys.argv[1]]()
    n = sum(c for _, c in rel)
    print(f"\n{sys.argv[1]}: {n}/{len(rel)} passaram")
    sys.exit(n != len(rel))
