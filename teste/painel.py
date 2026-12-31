"""Segurança e perfil dos administradores do painel, sem navegador: python3 teste/painel.py

Cria dois administradores de teste direto no banco de desenvolvimento, sem mexer nos que já existem, e os apaga no fim.
"preparar" e "apagar" servem a painel.mjs. Usa as caixas nilo2 (e-mail de recuperação) e nair2."""
import email, email.policy, hashlib, os, sys, time
from comum import Api, imap
from perfil import bruto, garantir_caixa, link, png
from seguranca import banco, codigo, limpo

FORTE, UM, DOIS, POSTA = "painel-de-teste-123", "teste-um", "teste-dois", "nilo2@empresa-a.test"
rel = []


def ok(nome, cond, extra=""):
    rel.append(bool(cond)); print(("  ok   " if cond else "  FALHOU ") + nome, "" if cond else extra, flush=True)


def apagar(): banco("DELETE FROM admins WHERE usuario LIKE 'teste-%'")


def preparar():
    apagar()
    for u in (UM, DOIS):
        sal = os.urandom(16); h = sal + hashlib.pbkdf2_hmac("sha256", FORTE.encode(), sal, 600_000)
        banco(f"INSERT INTO admins (usuario, senha) VALUES ('{u}', 0x{h.hex()})")


def ID(u): return f"(SELECT id FROM admins WHERE usuario = '{u}')"


class Painel(Api):
    def entrar(self, u=UM, senha=FORTE): return self("POST", "/admin/entrar", {"usuario": u, "senha": senha})


def carta(m, assunto, antes):
    """A mensagem nova com o assunto."""
    t = time.time()
    while time.time() - t < 40:
        for n, x in mensagens(m, assunto):
            if n not in antes: return x
        time.sleep(1)
    raise AssertionError("não chegou: " + assunto)


def mensagens(m, assunto):
    m.select("INBOX"); r = []
    for n in m.uid("SEARCH", None, "ALL")[1][0].split():
        b = m.uid("FETCH", n, "(BODY.PEEK[])")[1][0]
        if isinstance(b, tuple):
            x = email.message_from_bytes(b[1], policy=email.policy.default)
            if assunto in str(x["Subject"]): r.append((n, x))
    return r


def main():
    for u in ("nilo2", "nair2"): garantir_caixa(u)
    preparar()
    a = Painel(); r = a.entrar(); ok("sem proteção, a senha basta", r[0] == 200 and r[1].get("usuario") == UM, r)
    e = a("GET", "/admin/estado")[1]; ok("quem não tem as duas etapas é lembrado", e["lembrar"], e)
    a("POST", "/admin/protecao/depois"); ok("e pode deixar para depois", not a("GET", "/admin/estado")[1]["lembrar"])
    ok("sem entrar, nada responde", all(Painel()(m, c)[0] == 401 for m, c in (("GET", "/admin/protecao"), ("POST", "/admin/protecao/app"), ("GET", "/admin/perfil"), ("GET", "/admin/fotos/1"), ("DELETE", "/admin/admins/1/protecao?app=1"))))

    # Prova recente
    velha = lambda u=UM: banco(f"UPDATE admin_sessoes SET criada_em = UTC_TIMESTAMP() - INTERVAL 1 HOUR WHERE admin_id = {ID(u)}")
    velha(); dois = banco(f"SELECT id FROM admins WHERE usuario = '{DOIS}'")
    pedidos = (("POST", "/admin/protecao/app", None), ("POST", "/admin/admins", {"usuario": "teste-x", "senha": FORTE}), ("DELETE", f"/admin/admins/{dois}", None), ("DELETE", f"/admin/admins/{dois}/protecao?app=1", None), ("DELETE", "/admin/contas/1/protecao?app=1", None), ("POST", "/admin/perfil/email", {"email": POSTA}))
    rs = [(a(m, c, d)[0], a.cabecalhos.get("X-Confirmar")) for m, c, d in pedidos]; ok("mexer na segurança, própria ou dos outros, pede a senha de novo", rs == [(403, "1")] * len(pedidos), rs)
    r = a("POST", "/admin/protecao/confirmar", {"senha": "errada-mesmo-123"}); ok("a errada não confirma nem derruba a sessão", r[0] == 403 and not a.cabecalhos.get("X-Confirmar") and a("GET", "/admin/perfil")[0] == 200, r)
    ok("a certa confirma", a("POST", "/admin/protecao/confirmar", {"senha": FORTE})[0] == 200)

    # Aplicativo
    app = a("POST", "/admin/protecao/app"); ok("vem o segredo, com o nome do painel", app[0] == 200 and "Administra" in app[1]["endereco"] and UM in app[1]["endereco"], app); app = app[1]
    outra = Painel(); outra.entrar()
    while time.time() % 30 > 12: time.sleep(0.5)
    usado = codigo(app["segredo"], -1); r = a("POST", "/admin/protecao/app/ativar", {"ficha": app["ficha"], "codigo": usado}); reservas = r[1].get("codigos", []); ok("ativa e entrega dez códigos", r[0] == 200 and len(set(reservas)) == 10, r)
    ok("quem ativou continua dentro; os outros aparelhos saem", a("GET", "/admin/perfil")[0] == 200 and outra("GET", "/admin/perfil")[0] == 401)
    ok("o segredo fica cifrado", app["segredo"].replace(" ", "").encode().hex().upper() not in banco(f"SELECT HEX(totp) FROM admin_protecao WHERE conta_id = {ID(UM)}"))
    ok("e nada disso vai para as caixas", banco(f"SELECT COUNT(*) FROM protecao WHERE conta_id = {ID(UM)} AND totp IS NOT NULL AND totp = (SELECT totp FROM admin_protecao WHERE conta_id = {ID(UM)})") == "0")

    b = Painel(); r = b.entrar(); ok("a senha certa sozinha não entra", r[1].get("etapa") == "codigo" and b.cookie is None and b("GET", "/admin/perfil")[0] == 401, r); f = r[1]["ficha"]
    ok("a etapa do painel não serve na entrada das caixas", Api()("POST", "/login/codigo", {"ficha": f, "codigo": codigo(app["segredo"])})[0] == 410)
    ok("código já usado é recusado", b("POST", "/admin/entrar/codigo", {"ficha": f, "codigo": usado})[0] == 401)
    r = b("POST", "/admin/entrar/codigo", {"ficha": f, "codigo": codigo(app["segredo"])}); ok("o certo entra", r[0] == 200 and b("GET", "/admin/perfil")[0] == 200, r)
    ok("a ficha não serve duas vezes", b("POST", "/admin/entrar/codigo", {"ficha": f, "codigo": codigo(app["segredo"], 1)})[0] == 410)
    c = Painel(); f = c.entrar()[1]["ficha"]; rs = [c("POST", "/admin/entrar/codigo", {"ficha": f, "codigo": "123456"})[0] for _ in range(6)]; ok("depois de cinco erros é preciso recomeçar pela senha", rs == [401] * 5 + [410], rs)
    c = Painel(); f = c.entrar()[1]["ficha"]; r = c("POST", "/admin/entrar/codigo", {"ficha": f, "codigo": reservas[0], "confiar": True}); conf = next((k for k in c.cabecalhos.get_all("Set-Cookie") if k.startswith("hmail_admin_aparelho=")), "")
    ok("o código de recuperação entra, e o aparelho vira de confiança", r[0] == 200 and all(p in conf for p in ("HttpOnly", "SameSite=Strict", "Path=/api/admin/entrar")), (r, conf))
    d = Painel(); d.cookie = conf.split(";")[0]; r = d.entrar(); ok("nele, a senha basta", r[1].get("usuario") == UM and not r[1].get("etapa"), r)
    ok("mas a senha errada, não", (lambda d: (setattr(d, "cookie", conf.split(";")[0]), d.entrar(senha="errada-mesmo-123"))[1][0])(Painel()) == 401)

    # Perfil
    ok("salva nome e sobrenome", a("PUT", "/admin/perfil", {"nome": "  Ana   Lúcia ", "sobrenome": "de Souza"})[0] == 200 and (lambda p: (p["nome"], p["sobrenome"]))(a("GET", "/admin/perfil")[1]) == ("Ana Lúcia", "de Souza"))
    ok("nome comprido demais é recusado", a("PUT", "/admin/perfil", {"nome": "x" * 101, "sobrenome": ""})[0] == 400)
    ok("arquivo que não é imagem é recusado", bruto(a, "PUT", "/admin/perfil/foto", b"<svg onload=alert(1)>")[0] == 400)
    s = bruto(a, "PUT", "/admin/perfil/foto", png()); eu = a("GET", "/admin/perfil")[1]; ok("guarda a foto", s[0] == 200 and len(eu["foto"]) == 12, s)
    img = bruto(b, "GET", f"/admin/fotos/{eu['id']}"); ok("e a mostra no painel, em JPEG", img[0] == 200 and img[2][:2] == b"\xff\xd8", img[:2])
    n = Api(); n.entrar("nair2"); ok("quem só tem caixa de e-mail não a vê", n("GET", f"/admin/fotos/{eu['id']}")[0] == 401)
    l = {x["usuario"]: x for x in a("GET", "/admin/admins")[1]}; ok("a lista mostra nome, foto e proteção", l[UM]["nome"] == "Ana Lúcia" and l[UM]["foto"] and l[UM]["duasEtapas"] and not l[DOIS]["duasEtapas"], l[UM])
    ok("tira a foto", a("DELETE", "/admin/perfil/foto")[0] == 200 and not a("GET", "/admin/perfil")[1]["foto"])

    # E-mail de recuperação
    m = imap(POSTA); vistos = {n for n, _ in mensagens(m, "")}
    ok("endereço incompleto é recusado", a("POST", "/admin/perfil/email", {"email": "alguem@"})[0] == 400)
    r = a("POST", "/admin/perfil/email", {"email": POSTA}); ok("manda o código ao endereço", r[0] == 200, r)
    cod = carta(m, "Código do Hmail", vistos)["Subject"].split(": ")[1]; ok("ele só vale depois de confirmado", a("GET", "/admin/perfil")[1]["email"] == "" and a("POST", "/admin/perfil/email/confirmar", {"codigo": "0000 0000"})[0] == 400)
    ok("o código certo confirma", a("POST", "/admin/perfil/email/confirmar", {"codigo": cod})[1].get("email") == POSTA and a("GET", "/admin/perfil")[1]["email"] == POSTA)
    z = Painel(host="invasor.test"); ok("endereço que ninguém cadastrou", z("POST", "/admin/recuperar", {"email": "nair2@empresa-a.test"})[0] == 404)
    r = z("POST", "/admin/recuperar", {"email": POSTA}); ok("quem esqueceu a senha pede o link", r[0] == 200, r)
    x = carta(m, "painel do Hmail", vistos); corpo = x.get_body(("plain",)).get_content(); lk = link(x); ok("o link leva ao endereço cadastrado, e não ao do pedido", "/admin#redefinir/" in corpo and "invasor" not in x.as_string(), corpo)
    ok("o link diz de quem é", z("POST", "/admin/recuperar/confirmar", {"link": lk})[1].get("email") == UM)
    ok("link inventado ou de uma caixa não serve", z("POST", "/admin/recuperar/confirmar", {"link": lk[:-3] + "AAA"})[0] == 400 and Api()("POST", "/recuperar/confirmar", {"link": lk})[0] == 400)
    ok("senha curta é recusada sem gastar o link", z("POST", "/admin/recuperar/confirmar", {"link": lk, "nova": "curta-123"})[0] == 400)
    nova = FORTE + "-nova"; ok("cria a senha nova", z("POST", "/admin/recuperar/confirmar", {"link": lk, "nova": nova})[0] == 200)
    ok("o link não serve de novo", z("POST", "/admin/recuperar/confirmar", {"link": lk, "nova": nova})[0] == 400)
    ok("todas as sessões caem e a senha antiga não vale", a("GET", "/admin/perfil")[0] == 401 and Painel().entrar()[0] == 401)
    d = Painel(); d.cookie = conf.split(";")[0]; r = d.entrar(senha=nova); ok("e a segunda etapa continua, até no aparelho de confiança", r[1].get("etapa") == "codigo", r)
    ok("o aviso chega no e-mail", "teste-um" in carta(m, "senha do painel mudou", vistos).as_string())

    # Outro administrador desativa
    q = Painel(); q.entrar(DOIS); um = eu["id"]
    ok("é preciso escolher o que desativar", q("DELETE", f"/admin/admins/{um}/protecao")[0] == 400)
    ok("outro administrador desativa a proteção", q("DELETE", f"/admin/admins/{um}/protecao?app=1")[0] == 200 and Painel().entrar(senha=nova)[1].get("usuario") == UM and not Painel().entrar(senha=nova)[1].get("etapa"))
    ok("remover o administrador apaga tudo o que é dele", q("DELETE", f"/admin/admins/{um}")[0] == 200 and banco(f"SELECT (SELECT COUNT(*) FROM admin_perfis WHERE conta_id = {um}) + (SELECT COUNT(*) FROM admin_protecao WHERE conta_id = {um}) + (SELECT COUNT(*) FROM admin_reservas WHERE conta_id = {um})") == "0")

    # Proteção de uma caixa, desativada pelo painel
    limpo("nair2@empresa-a.test"); n = Api(); n.entrar("nair2"); x = n("POST", "/seguranca/app")[1]; n("POST", "/seguranca/app/ativar", {"ficha": x["ficha"], "codigo": codigo(x["segredo"])})
    conta = next(c for c in q("GET", "/admin/contas")[1] if c["email"] == "nair2@empresa-a.test"); ok("o painel mostra quem ativou", conta["duasEtapas"])
    ok("tirar só as chaves não mexe no aplicativo", q("DELETE", f"/admin/contas/{conta['id']}/protecao?chaves=1")[0] == 200 and Api().entrar("nair2")[1].get("etapa") == "codigo")
    ok("tirar o aplicativo volta a entrar só com a senha", q("DELETE", f"/admin/contas/{conta['id']}/protecao?app=1")[0] == 200 and Api().entrar("nair2")[1].get("email") == "nair2@empresa-a.test")
    x = Painel(host="localhost:20000")("POST", "/admin/entrar/chave/opcoes"); ok("a chave de acesso do painel sempre confere quem é", x[0] == 200 and x[1]["opcoes"]["userVerification"] == "required", x)
    apagar(); limpo("nair2@empresa-a.test")
    print(f"{sum(rel)}/{len(rel)} ok"); sys.exit(0 if all(rel) else 1)


if __name__ == "__main__": {"preparar": preparar, "apagar": apagar}.get(sys.argv[-1], main)()
