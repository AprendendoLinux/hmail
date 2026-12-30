"""Painel do administrador e aviso de mensagem nova: python3 teste/admin.py

Recria os administradores do contêiner hmail-dev e, no fim, volta aos ajustes do docker-compose.
Usa as caixas lia e avisos."""
import http.client, json, re, subprocess, threading, time
from email.message import EmailMessage
from comum import SENHA, Api, entregar, esperar, imap
from perfil import CHAVE, limpar, mailcow, ok, rel

FORTE = "painel-de-teste-123"


def sh(*a): return subprocess.run(a, capture_output=True, text=True)
def codigo():
    r = sh("docker", "logs", "hmail-dev"); return re.findall(r"codigo=(\S+)", r.stdout + r.stderr)[-1]


class Painel(Api):
    def __call__(self, m, c, corpo=None, **x): return super().__call__(m, "/admin" + c, corpo, **x)


print("Primeiro acesso")
ok("apagar os administradores pelo contêiner", "removido" in sh("docker", "exec", "hmail-dev", "/hmail", "esquecer-admins").stdout)
p = Painel()
ok("sem administrador, o painel pede para criar", p("GET", "/estado")[1]["criar"] is True)
cod = codigo()
s, r = p("POST", "/criar", {"codigo": "AAAA-BBBB-CCCC-DDDD", "usuario": "chefe", "senha": FORTE}); ok("código errado não entra", s == 401 and not p.cookie, r)
s, r = p("POST", "/criar", {"codigo": cod, "usuario": "chefe", "senha": "curta"}); ok("senha curta é recusada", s == 400 and "12" in r["erro"], r)
s, r = p("POST", "/criar", {"codigo": cod.lower().replace("-", " "), "usuario": " Chefe ", "senha": FORTE}); ok("código certo cria e entra", s == 200 and r["usuario"] == "chefe", r)
k = p.cabecalhos.get("Set-Cookie"); ok("cookie só do painel e só deste site", "Path=/api/admin" in k and "SameSite=Strict" in k and "HttpOnly" in k, k)
ok("o código não serve de novo", Painel()("POST", "/criar", {"codigo": cod, "usuario": "outro", "senha": FORTE})[0] == 400)
ok("de fora, nada abre", all(Painel()(m, c, {} if m != "GET" else None)[0] == 401 for m, c in [("GET", "/ajustes"), ("PUT", "/ajustes"), ("DELETE", "/ajustes"), ("POST", "/testar"), ("GET", "/resumo"), ("GET", "/contas"), ("DELETE", "/contas/1/sessoes"), ("GET", "/dominios"), ("GET", "/rede"), ("GET", "/admins"), ("POST", "/admins"), ("DELETE", "/admins/1"), ("POST", "/senha")]))
lia = Api(); lia.entrar("lia"); x = Painel(); x.cookie = lia.cookie + "; hmail_admin=" + lia.cookie.split("=")[1]
ok("quem entrou no e-mail não entra no painel", x("GET", "/ajustes")[0] == 401)
y = Api(); y.cookie = p.cookie; ok("nem o administrador lê e-mail", y("GET", "/pastas")[0] == 401)
ok("pedido de outro site é barrado", p("PUT", "/ajustes", {}, **{"X-Hmail": ""})[0] == 403)

print("Ajustes")
p("DELETE", "/ajustes") # sobra de um teste interrompido
s, a0 = p("GET", "/ajustes"); aj = a0["ajustes"]
ok("começa com o que está no docker-compose", s == 200 and a0["alterado"] is None and aj["imap"] and len(aj["dominios"]) == 6 and a0["temChave"] and a0["temSenha"], a0)
ok("a chave e a senha não voltam para a tela", CHAVE not in json.dumps(a0) and SENHA not in json.dumps(a0))
t = lambda que, **k: p("POST", "/testar", {"que": que, **k})
for q in ("imap", "smtp", "sieve", "dav", "api"):
    s, r = t(q); ok(f"teste de {q}", s == 200, r)
ok("o teste da API diz a versão e o tipo da chave", "2026" in r["detalhe"] and "escrita" in r["detalhe"], r)
s, r = t("imap", imap="nao-existe.invalid:993"); ok("endereço errado é explicado", s == 400 and "DNS" in r["erro"], r)
s, r = t("imap", inseguro=False); ok("certificado ruim é explicado", s == 400 and "certificado" in r["erro"], r)
s, r = t("imap", imap="dovecot:4"); ok("porta fechada é explicada", s == 400 and ("recusada" in r["erro"] or "não respondeu" in r["erro"]), r)
s, r = t("dav", dav="https://nginx:8443/"); ok("endereço que não é dos contatos", s == 400 and "SOGo/dav" in r["erro"], r)
s, r = t("api", mailcowChave="chave-errada"); ok("chave errada da API", s == 400 and "mailcow" in r["erro"], r)

# Quem controla o painel não pode mandar a chave guardada para um servidor dele.
import socket
isca = socket.create_server(("0.0.0.0", 20051)); isca.settimeout(3)
gw = sh("docker", "inspect", "-f", "{{(index .NetworkSettings.Networks \"mailcowdockerized_mailcow-network\").Gateway}}", "hmail-dev").stdout.strip()
for m, c, d in (("POST", "/testar", {"que": "api", "mailcow": f"http://{gw}:20051"}), ("PUT", "/ajustes", {"mailcow": f"http://{gw}:20051"})):
    s, r = p(m, c, d); ok(f"a chave guardada não segue para outro endereço ({c})", s == 400 and "de novo" in r["erro"], r)
try: isca.accept(); ok("nada bateu no servidor falso", False)
except TimeoutError: ok("nada bateu no servidor falso", True)
isca.close()
s, r = p("PUT", "/ajustes", {"avisos": "outra@empresa-a.test"}); ok("outra caixa de avisos pede a senha dela", s == 400 and "senha" in r["erro"], r)

redis = lambda *a: sh("docker", "exec", "mailcowdockerized-redis-mailcow-1", "sh", "-c", 'redis-cli --no-auth-warning -a "$REDISPASS" "$@"', "x", *a).stdout.strip()
def chegou():
    """O remetente da última mensagem que a lia recebeu."""
    for c in ("INBOX", "Junk"):
        if m.select(c)[1] != [b"0"]:
            d = m.fetch("1", "(BODY.PEEK[HEADER.FIELDS (FROM RETURN-PATH SUBJECT)])")[1][0][1].decode(); limpar(m); return d
def carta_nova():
    v = []; esperar(lambda: v.append(chegou()) or v[-1], 30, .5); return v[-1]
m = imap("lia@empresa-a.test"); limpar(m); antigo = {k: redis("GET", k) for k in ("PW_RESET_FROM", "PW_RESET_SUBJ", "PW_RESET_HTML", "PW_RESET_TEXT")}; CX = "hmail-envio@empresa-a.test"
CRIADAS = set()
for e in ("sem-arroba", "x@y", "a b@empresa-a.test"): s, r = p("POST", "/remetente", {"email": e}); ok(f"remetente {e} é recusado e explicado", s == 400, r)
ok("e nada muda", p("GET", "/ajustes")[1] == a0)
for e, nota in (("noreply@mail.fora.test", "de fora do mailcow"), ("lia@empresa-a.test", "de uma caixa que já existe"), (f"nao-existe{int(time.time())}@empresa-b.test", "que ainda não existe")):
    s, r = p("POST", "/remetente", {"email": e}); ok(f"aceita um remetente {nota}", s == 200 and r["ajustes"]["remetente"] == e and r["ajustes"]["avisos"] == (e if "nao-existe" in e else "hmail-envio@empresa-a.test") and r["temSenha"], r); CRIADAS.add(r["ajustes"]["avisos"])
    s, r = t("avisos", para="lia@empresa-a.test"); c = carta_nova(); ok("a mensagem chega com ele", s == 200 and c.lower().count(e) >= 1 and "hmail-envio" not in c, (r, c))
ok("avisa que o domínio não tem SPF", p("POST", "/remetente", {"email": "noreply@mail.fora.test"})[1]["semSPF"] is True)
k = mailcow("get/mailbox/" + CX)["attributes"]; ok("a caixa de envio só serve para enviar", (k["smtp_access"], k["imap_access"], k["dav_access"], k["sogo_access"]) == ("1", "0", "0", "0"), k)
ok("sem pedir, o mailcow não muda", {k: redis("GET", k) for k in antigo} == antigo)
s, r = p("POST", "/remetente", {"email": "noreply@mail.fora.test", "mailcow": True}); CRIADAS.add(r["ajustes"]["avisos"]); ok("pedindo, a recuperação do mailcow usa o mesmo", s == 200 and redis("GET", "PW_RESET_FROM") == "noreply@mail.fora.test" and "{{hostname}}" in redis("GET", "PW_RESET_SUBJ"), (r, redis("GET", "PW_RESET_FROM")))
s, r = p("POST", "/remetente", {"email": "noreply@mail.fora.test", "mailcow": True, "visual": True, "tema": "escuro"})
ok("a carta do mailcow ganha o visual e o tema do Hmail", s == 200 and r["ajustes"]["noMailcow"] and r["ajustes"]["visualHmail"] and r["ajustes"]["temaEmails"] == "escuro" and "background:#1d1e26" in redis("GET", "PW_RESET_HTML") and "hmail-email.png" in redis("GET", "PW_RESET_HTML") and "Recebemos" in redis("GET", "PW_RESET_TEXT"), r)
import email, email.policy
def carta_teste(**x):
    limpar(m); s, r = t("avisos", para="lia@empresa-a.test", **x); esperar(lambda: m.select("INBOX")[1] != [b"0"] or m.select("Junk")[1] != [b"0"], 30)
    c = email.message_from_bytes(m.fetch("1", "(RFC822)")[1][0][1], policy=email.policy.default); limpar(m); return c["Subject"], c.get_body(("html",)).get_content()
site = "http://" + p("GET", "/ajustes")[1]["ajustes"]["dominios"][0]["host"]; aj1 = p("GET", "/ajustes")[1]
for tema, cor in ((None, "background:#14151b"), ("claro", "background:#f6f7fc"), ("auto", "prefers-color-scheme: dark")):
    a, h = carta_teste(**({"temaEmails": tema} if tema else {})); ok(f"a mensagem diz só que é um teste, com o logotipo pelo endereço completo (tema {tema or 'salvo'})", a == "Teste do Hmail" and f'src="{site}/hmail-email.png"' in h and "Esta é uma mensagem de teste." in h and "o seu mailcow está enviando" in h and "senha" not in h and "maria" not in h and "href=" not in h and cor in h, (a, site, h[:1500]))
ok("testar outro tema não o salva", p("GET", "/ajustes")[1] == aj1)
# o caminho de verdade: a página do próprio mailcow manda a carta
import ssl, urllib.parse, urllib.request
from comum import RAIZ
MC, sem = "https://127.0.0.1:8443", ssl.create_default_context(); sem.check_hostname = False; sem.verify_mode = ssl.CERT_NONE
nav = urllib.request.build_opener(urllib.request.HTTPSHandler(context=sem), urllib.request.HTTPCookieProcessor())
seg = mailcow("get/mailbox/hugo@empresa-b.test")["attributes"].get("recovery_email") or ""; mailcow("edit/mailbox", {"items": ["hugo@empresa-b.test"], "attr": {"pw_recovery_email": "lia@empresa-a.test"}})
try:
    csrf = re.search(r"csrf_token = '([^']+)'", nav.open(MC + "/reset-password").read().decode())[1]
    nav.open(MC + "/reset-password", urllib.parse.urlencode({"username": "hugo@empresa-b.test", "pw_reset_request": "1", "csrf_token": csrf}).encode()).read()
    esperar(lambda: m.select("INBOX")[1] != [b"0"] or m.select("Junk")[1] != [b"0"], 30)
    import email, email.policy
    x = email.message_from_bytes(m.fetch("1", "(RFC822)")[1][0][1], policy=email.policy.default); h = x.get_body(("html",)).get_content(); tx = x.get_body(("plain",)).get_content(); limpar(m)
    lk = re.search(r"https://\S+/reset-password\?token=[A-F0-9-]+", tx)
    ok("a página do mailcow manda essa carta, em português e com o link certo", x["From"].endswith("noreply@mail.fora.test") and x["Subject"] == "Crie uma senha nova para hugo@empresa-b.test" and lk and f'href="{lk[0]}"' in h and "15 minutos" in h and "{{" not in h + tx and "conta hugo@empresa-b.test" in tx, (x["Subject"], tx))
    hg = Api(porta=20001); ok("a outra pessoa entra", hg.entrar("hugo")[0] == 200)
    pf = hg("GET", "/eu")[1]["preferencias"]
    for tema, cor in (("claro", "background:#f6f7fc"), ("escuro", "background:#14151b")):
        hg("PUT", "/preferencias", pf | {"tema": tema}); s, r = hg("POST", "/recuperar", {"email": "lia@empresa-a.test"}); esperar(lambda: m.select("INBOX")[1] != [b"0"] or m.select("Junk")[1] != [b"0"], 30)
        x = email.message_from_bytes(m.fetch("1", "(RFC822)")[1][0][1], policy=email.policy.default); h = x.get_body(("html",)).get_content(); limpar(m); ok(f"a carta do Hmail segue o tema {tema} da pessoa", s == 200 and cor in h and re.search(r'src="http://[^/"]+/hmail-email.png"', h), (s, r))
    hg("PUT", "/preferencias", pf)
finally: mailcow("edit/mailbox", {"items": ["hugo@empresa-b.test"], "attr": {"pw_recovery_email": seg}})
s, r = p("GET", "/carta?tema=auto"); ok("a prévia usa dados de exemplo", s == 200 and "maria@" in r["html"] and "{{" not in r["html"] and "prefers-color-scheme" in r["html"])
ok("tema estranho é recusado", p("POST", "/remetente", {"email": "noreply@mail.fora.test", "tema": "roxo"})[0] == 400)
s, r = p("POST", "/remetente", {"email": "noreply@mail.fora.test"}); ok("desmarcar fica guardado", not r["ajustes"]["noMailcow"] and r["ajustes"]["temaEmails"] == "escuro")
for k, v in antigo.items(): redis("SET", k, v)
p("PUT", "/ajustes", {"avisos": aj["avisos"], "avisosSenha": SENHA}); ok("trocar a caixa troca o remetente", p("GET", "/ajustes")[1]["ajustes"]["remetente"] == aj["avisos"])
ok("uma senha errada da caixa do Hmail é trocada", p("PUT", "/ajustes", {"avisos": CX, "avisosSenha": "errada"})[0] == 200 and p("POST", "/remetente", {"email": "noreply@mail.fora.test"})[0] == 200 and t("avisos", para="lia@empresa-a.test")[0] == 200 and carta_nova()); p("PUT", "/ajustes", {"avisos": aj["avisos"], "avisosSenha": SENHA})
s, r = p("POST", "/remetente", {"email": aj["avisos"]}); ok("sem a senha da caixa dele, o Hmail cria outra", s == 200 and r["ajustes"]["avisos"] == CX, r)
s, r = t("avisos", para="lia@empresa-a.test"); ok("e ela envia", s == 200 and carta_nova(), r)
p("PUT", "/ajustes", {"avisos": aj["avisos"], "avisosSenha": SENHA}); mailcow("delete/mailbox", list(CRIADAS))
s, r = t("avisos", para="lia@empresa-a.test"); ok("uma caixa própria continua servindo", s == 200 and carta_nova(), r)
s, r = p("DELETE", "/ajustes")

print("Guardar os ajustes pelo contêiner")
x = sh("docker", "exec", "hmail-dev", "/hmail", "guardar-ajustes"); ok("guarda e diz o que pode sair do compose", x.returncode == 0 and "HMAIL_IMAP" in x.stdout and "HMAIL_SEGREDO" not in x.stdout and SENHA not in x.stdout + x.stderr and CHAVE not in x.stdout + x.stderr, x.stdout + x.stderr)
s, r = p("GET", "/ajustes"); ok("igual ao que estava valendo", r["por"] == "terminal" and r["ajustes"] == aj, r)
x = sh("docker", "exec", "hmail-dev", "/hmail", "guardar-ajustes", "noreply@mail.fora.test"); ok("com um endereço, define o remetente", x.returncode == 0 and "noreply@mail.fora.test" in x.stdout, x.stdout + x.stderr)
p("DELETE", "/ajustes"); mailcow("delete/mailbox", [CX])

print("Salvar e aplicar na hora")
novos = aj["dominios"] + [{"host": "Webmail.Novo.test", "dominio": "empresa-b.test", "nome": "  Novo   Cliente "}]
s, r = p("PUT", "/ajustes", {"dominios": novos}); ok("acrescenta um domínio", s == 200 and r["ajustes"]["dominios"][-1] == {"host": "webmail.novo.test", "dominio": "empresa-b.test", "nome": "Novo Cliente"} and r["por"] == "chefe", r)
ok("vale sem reiniciar", Api(host="webmail.novo.test")("GET", "/config")[1] == {**Api()("GET", "/config")[1], "dominio": "empresa-b.test", "nome": "Novo Cliente"})
n = Api(host="webmail.novo.test"); ok("e já dá para entrar por ele", n.entrar("joel")[0] == 200 and n("GET", "/pastas")[0] == 200)
ok("o resto ficou igual", r["ajustes"] | {"dominios": 0} == aj | {"dominios": 0} and r["temChave"] and r["temSenha"])
for nome, d in {"repetido": novos + [novos[0]], "com https": [{"host": "https://a.test", "dominio": "a.test"}], "vazio": [{"host": "", "dominio": ""}]}.items():
    s, z = p("PUT", "/ajustes", {"dominios": d}); ok(f"domínio {nome} é recusado", s == 400, z)
ok("quem já estava dentro continua", lia("GET", "/pastas")[0] == 200)
s, r = p("PUT", "/ajustes", {"mailcow": ""}); ok("desligar a API some com a troca de senha", s == 200 and lia("GET", "/eu")[1]["trocaSenha"] is False and not r["temChave"])
s, r = p("PUT", "/ajustes", {"mailcow": aj["mailcow"], "mailcowChave": CHAVE}); ok("religar com a chave", s == 200 and lia("GET", "/eu")[1]["trocaSenha"] is True, r)
s, ds = p("GET", "/dominios"); ok("sugere os domínios do mailcow", {"empresa-a.test", "empresa-b.test"} <= set(ds), ds)

print("Segurança: proxy, Cloudflare e bloqueio")
def como(ips, **x): return {"X-Forwarded-For": ips, **x}
FORA = como("203.0.113.9, 162.158.1.1", **{"Cf-Ray": "x"})
def rede(**x): return p("GET", "/rede", None, **x)[1]
def errar(quem, ip, senha="errada"): return Api().__class__.__call__(Api(), "POST", "/login", {"usuario": quem, "senha": senha, "manter": False}, **como(ip))[0]
r = rede(); ok("sem proxy na frente, nada a sugerir", not r["proxy"] and r["certo"] and r["redes"] == [] and r["faixas"] > 20, r)
r = rede(**FORA); achou = r["redes"]; ok("atrás do proxy, acha a rede dele e a Cloudflare", r["proxy"] and not r["certo"] and achou and r["cloudflare"] and "203.0" not in str(achou) and "0.0.0.0/0" not in achou, r)
ok("e o resumo avisa", p("GET", "/resumo", None, **FORA)[1]["redeCerta"] is False)
s, r = p("PUT", "/ajustes", {"redes": achou, "cloudflare": True}); ok("salva o que achou", s == 200 and r["ajustes"]["redes"] == achou and r["ajustes"]["cloudflare"], r)
r = rede(**FORA); ok("e passa a ver o endereço de verdade", r["certo"] and r["ip"] == "203.0.113.9" and r["redes"] == [], r)
ok("um endereço inventado pela pessoa não engana", rede(**como("8.8.8.8, 203.0.113.9, 162.158.1.1"))["ip"] == "203.0.113.9")
r = []; esperar(lambda: r.append(rede()) or r[-1]["conferidas"], 20, .5); ok("a lista da Cloudflare é baixada, sem chave", r[-1]["conferidas"] and r[-1]["faixas"] > 10, r[-1])
for x in ("0.0.0.0/0", "::/0", "casa"): s, r = p("PUT", "/ajustes", {"redes": achou + [x]}); ok(f"a rede {x} é recusada e explicada", s == 400 and "rede" in r["erro"], r)
ok("salvar outra coisa não mexe nas redes", p("PUT", "/ajustes", {"sieve": aj["sieve"]})[1]["ajustes"]["redes"] == achou)
U = str(time.time_ns())[-7:]
s, r = p("PUT", "/ajustes", {"errosConta": 2, "errosIP": 4}); ok("muda a quantidade de erros", s == 200 and (r["ajustes"]["errosConta"], r["ajustes"]["errosIP"]) == (2, 4), r)
v = [errar("ninguem" + U, f"203.0.113.{i}") for i in (21, 22, 23)]; ok("a conta bloqueia no limite escolhido", v == [401, 401, 429], v)
v = [errar(f"n{i}{U}", "203.0.113.30") for i in range(5)]; ok("o endereço também", v == [401] * 4 + [429], v)
ok("e só ele: outra pessoa entra", errar("lia", "203.0.113.31", SENHA) == 200 and errar("lia", "203.0.113.30", SENHA) == 429)
p("PUT", "/ajustes", {"semBloqueio": True}); v = [errar("ninguem" + U, "203.0.113.30") for _ in range(6)]; ok("desligado, ninguém é bloqueado", v == [401] * 6 and errar("lia", "203.0.113.30", SENHA) == 200, v)
v = [Painel()("POST", "/entrar", {"usuario": "x" + U, "senha": "errada-errada"}, **como("203.0.113.40"))[0] for _ in range(11)]; ok("mas a entrada do painel continua protegida", v == [401] * 10 + [429], v)
p("PUT", "/ajustes", {"semBloqueio": False}); v = [errar("ninguem" + U, "203.0.113.50") for _ in range(3)]; ok("religado, volta a contar", v == [401, 401, 429], v)
for x in (-1, 1001): ok(f"quantidade {x} é recusada", p("PUT", "/ajustes", {"errosConta": x})[0] == 400)
p("PUT", "/ajustes", {k: aj[k] for k in ("redes", "cloudflare", "semBloqueio", "errosConta", "errosIP")})

print("Caixa sem permissão de contatos no mailcow")
LIGADOS = ["imap", "pop3", "smtp", "sieve", "eas", "dav"]
mailcow("edit/mailbox", {"items": ["lia@empresa-a.test"], "attr": {"protocol_access": [x for x in LIGADOS if x != "dav"]}})
try:
    for n, r in (("ler", lia("GET", "/contatos")), ("gravar", lia("POST", "/contatos", {"nome": "Teste", "emails": ["x@fora.test"], "telefones": []}))): ok(f"ao {n} contatos, a pessoa lê o motivo", r[0] == 400 and "DAV" in r[1]["erro"], r)
    ok("e o e-mail continua funcionando", lia("GET", "/conversas?visao=entrada")[0] == 200)
finally: mailcow("edit/mailbox", {"items": ["lia@empresa-a.test"], "attr": {"protocol_access": LIGADOS}})
esperar(lambda: lia("GET", "/contatos")[0] == 200, 60, 1); ok("liberado, os contatos voltam", True)

print("Trocar o servidor de e-mail com gente dentro")
s, r = p("PUT", "/ajustes", {"imap": "dovecot:1"}); ok("servidor errado fica salvo e avisa no resumo", s == 200 and not next(x for x in p("GET", "/resumo")[1]["servicos"] if x["que"] == "imap")["ok"])
s, r = Api().entrar("lia"); ok("o login explica que o servidor não respondeu", s == 502, r)
s, r = p("PUT", "/ajustes", {"imap": aj["imap"]}); ok("de volta ao certo, a mesma sessão funciona", s == 200 and lia("GET", "/conversas?visao=todos")[0] == 200 and Api().entrar("lia")[0] == 200)

print("Depois de reiniciar")
reinicio = str(int(time.time())); sh("docker", "restart", "hmail-dev"); esperar(lambda: sh("docker", "exec", "hmail-dev", "/hmail", "saude").returncode == 0, 40, .5)
s, r = p("GET", "/ajustes"); ok("os ajustes salvos continuam", s == 200 and r["ajustes"]["dominios"][-1]["host"] == "webmail.novo.test" and r["temChave"], r)
ok("a chave guardada abre", t("api")[0] == 200)
ok("com administrador, o registro não mostra código", "codigo=" not in sh("docker", "logs", "--since", reinicio, "hmail-dev").stderr)
s, r = p("DELETE", "/ajustes"); ok("voltar ao docker-compose", s == 200 and r["alterado"] is None and r["ajustes"] == aj, r)

print("Resumo, contas e administradores")
s, r = p("GET", "/resumo"); ok("resumo com tudo respondendo", s == 200 and all(x["ok"] for x in r["servicos"]) and r["numeros"]["contas"] > 5, r)
s, cs = p("GET", "/contas"); c = next(x for x in cs if x["email"] == "lia@empresa-a.test"); ok("a conta aparece com as sessões", c["sessoes"] >= 1 and c["visto"], c)
ok("desconectar derruba a sessão", p("DELETE", f"/contas/{c['id']}/sessoes")[0] == 200 and lia("GET", "/pastas")[0] == 401)
ok("cria outro administrador", p("POST", "/admins", {"usuario": "Ajudante", "senha": FORTE + "x"})[0] == 200 and p("POST", "/admins", {"usuario": "ajudante", "senha": FORTE + "x"})[0] == 400)
q = Painel(); ok("ele entra", q("POST", "/entrar", {"usuario": "ajudante", "senha": FORTE + "x"})[0] == 200)
s, l = p("GET", "/admins"); eu, aj2 = (next(x for x in l if x["usuario"] == u) for u in ("chefe", "ajudante")); ok("a lista não traz senhas", set(eu) == {"id", "usuario", "criado", "visto"}, eu)
ok("ninguém remove a si mesmo", p("DELETE", f"/admins/{eu['id']}")[0] == 400)
ok("removido, sai na hora", p("DELETE", f"/admins/{aj2['id']}")[0] == 200 and q("GET", "/ajustes")[0] == 401)
o = Painel(); o("POST", "/entrar", {"usuario": "chefe", "senha": FORTE})
ok("troca a própria senha só com a atual", p("POST", "/senha", {"atual": "errada", "nova": FORTE + "2"})[0] == 400 and p("POST", "/senha", {"atual": FORTE, "nova": FORTE + "2"})[0] == 200)
ok("e as outras sessões caem", o("GET", "/ajustes")[0] == 401 and p("GET", "/ajustes")[0] == 200)
v = p.cookie; ok("sair encerra a sessão", p("POST", "/sair")[0] == 200); p.cookie = v; ok("e o cookie antigo morre", p("GET", "/ajustes")[0] == 401)

print("Aviso de mensagem nova")
lia = Api(); lia.entrar("lia"); esperar(lambda: lia("GET", "/pastas")[1], 20); time.sleep(2)
eventos = []
def ouvir():
    h = http.client.HTTPConnection("127.0.0.1", 20000, timeout=60); h.request("GET", "/api/eventos", headers={"Host": "127.0.0.1:20000", "Cookie": lia.cookie}); r = h.getresponse()
    while l := r.readline():
        if l.startswith(b"data: "): eventos.append((time.time(), json.loads(l[6:])))
threading.Thread(target=ouvir, daemon=True).start(); time.sleep(3)
novas = lambda: [(q, e) for q, e in eventos if e["tipo"] == "nova"]
def carta(assunto, de="Marina <marina@fora.test>"):
    e = EmailMessage(); e["From"], e["To"], e["Subject"], e["Message-ID"] = de, "lia@empresa-a.test", assunto, f"<{time.time_ns()}@fora.test>"; e.set_content("Tudo certo para amanhã."); return e
U = str(time.time_ns())[-8:]; t0 = time.time(); entregar("lia@empresa-a.test", carta("Chegou " + U)); esperar(novas, 15, .02)
q, e = novas()[0]; ok(f"avisa em {q - t0:.2f}s", q - t0 < 3)
ok("com remetente, assunto e prévia", e["total"] == 1 and e["novas"][0]["de"] == {"nome": "Marina", "email": "marina@fora.test"} and e["novas"][0]["assunto"] == "Chegou " + U and "Tudo certo" in e["novas"][0]["previa"], e)
ok("e o número abre a conversa", lia("GET", f"/conversas/{e['novas'][0]['conversa']}")[0] == 200)
m = imap("lia@empresa-a.test"); m.select("INBOX"); u = m.uid("SEARCH", None, "ALL")[1][0].split()[-1]
m.uid("MOVE", u, "Trash"); time.sleep(3); m.select("Trash"); m.uid("MOVE", m.uid("SEARCH", None, "ALL")[1][0].split()[-1], "INBOX"); time.sleep(3)
ok("excluir e restaurar não avisa de novo", len(novas()) == 1, novas())
entregar("lia@empresa-a.test", carta("De mim " + U, "lia@empresa-a.test")); time.sleep(3); ok("o que a própria pessoa manda não avisa", len(novas()) == 1, novas())
limpar(m)

print(f"\n{sum(c for _, c in rel)} de {len(rel)} passaram")
raise SystemExit(not all(c for _, c in rel))
