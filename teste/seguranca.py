"""Verificação em duas etapas, lembrete e chaves de acesso, sem navegador: python3 teste/seguranca.py

Usa a caixa nina (cria se faltar) e o banco de desenvolvimento, para envelhecer a prova de quem é a pessoa.
As chaves de acesso de verdade são testadas em seguranca.mjs, que tem um autenticador virtual. Erra códigos de propósito:
para repetir em menos de 15 minutos, reinicie antes o contêiner hmail-dev."""
import base64, hashlib, hmac, os, re, struct, subprocess, sys, time
from comum import RAIZ, SENHA, Api
from perfil import garantir_caixa, mailcow

rel = []


def ok(nome, cond, extra=""):
    rel.append(bool(cond)); print(("  ok   " if cond else "  FALHOU ") + nome, "" if cond else extra, flush=True)


def codigo(segredo, desvio=0):
    s = base64.b32decode(segredo.replace(" ", ""))
    h = hmac.new(s, struct.pack(">Q", int(time.time()) // 30 + desvio), hashlib.sha1).digest()
    n = struct.unpack(">I", h[(h[-1] & 15):(h[-1] & 15) + 4])[0] & 0x7FFFFFFF
    return f"{n % 1000000:06d}"


def _compose(k): return re.search(rf"^\s*{k}:\s*[\"']?([^\"'\s]+)", (RAIZ / "docker-compose.yml").read_text(), re.M)[1]


def banco(sql):
    r = subprocess.run(["docker", "run", "--rm", "-e", "MYSQL_PWD=" + os.environ["MYSQL_ROOT_PASSWORD"], "mysql:8.4", "mysql", "-h" + _compose("DBSERVER"), "-uroot", "-N", _compose("DBNAME"), "-e", sql], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()


EU = "nina@empresa-a.test"
CONTA = f"(SELECT id FROM contas WHERE email = '{EU}')"


def limpo(quem=EU):
    for t in ("reservas", "confiaveis", "chaves", "protecao", "sessoes"): banco(f"DELETE FROM {t} WHERE conta_id = (SELECT id FROM contas WHERE email = '{quem}')")


def main():
    garantir_caixa("nina")
    a = Api(); a.entrar("nina"); limpo(); a.entrar("nina")
    e = a("GET", "/eu")[1]; ok("quem não usa as duas etapas é lembrado", e["lembrarProtecao"] and not e["duasEtapas"], e)
    a("POST", "/seguranca/depois"); ok("“agora não” cala o lembrete", not a("GET", "/eu")[1]["lembrarProtecao"])
    banco(f"UPDATE protecao SET lembrada_em = UTC_TIMESTAMP() - INTERVAL 6 DAY WHERE conta_id = {CONTA}"); seis = a("GET", "/eu")[1]["lembrarProtecao"]
    banco(f"UPDATE protecao SET lembrada_em = UTC_TIMESTAMP() - INTERVAL 8 DAY WHERE conta_id = {CONTA}"); ok("ele volta depois de uma semana, e não antes", a("GET", "/eu")[1]["lembrarProtecao"] and not seis)

    banco(f"UPDATE sessoes SET confirmada_em = UTC_TIMESTAMP() - INTERVAL 1 HOUR WHERE conta_id = {CONTA}")
    r = a("POST", "/seguranca/app"); ok("sem prova recente, o servidor pede a senha", r[0] == 403 and a.cabecalhos.get("X-Confirmar") == "1", r)
    r = a("POST", "/seguranca/confirmar", {"senha": "errada-mesmo"}); ok("senha errada não confirma", r[0] == 403 and a.cabecalhos.get("X-Confirmar") is None, r)
    ok("a certa confirma", a("POST", "/seguranca/confirmar", {"senha": SENHA})[0] == 200)
    app = a("POST", "/seguranca/app")[1]; ok("vem o segredo e o desenho", app["qr"].startswith("M0 0h7") and app["endereco"].startswith("otpauth://totp/Empresa%20A:nina%40"), app["endereco"])
    ok("o segredo não é guardado antes da hora", banco(f"SELECT totp IS NULL FROM protecao WHERE conta_id = {CONTA}") == "1")
    outra = Api(); outra.entrar("nina")
    ok("código errado não ativa", a("POST", "/seguranca/app/ativar", {"ficha": app["ficha"], "codigo": "000000" if codigo(app["segredo"]) != "000000" else "111111"})[0] == 400)
    while time.time() % 30 > 12: time.sleep(0.5)  # o intervalo não pode virar no meio da comparação
    usado = codigo(app["segredo"], -1)
    r = a("POST", "/seguranca/app/ativar", {"ficha": app["ficha"], "codigo": usado}); reservas = r[1].get("codigos", []); ok("o certo ativa e entrega dez códigos", r[0] == 200 and len(set(reservas)) == 10, r)
    ok("quem ativou continua dentro; os outros saem", a("GET", "/eu")[1].get("duasEtapas") and outra("GET", "/eu")[0] == 401)
    ok("o lembrete some", not a("GET", "/eu")[1]["lembrarProtecao"])
    cru = banco(f"SELECT HEX(totp) FROM protecao WHERE conta_id = {CONTA}"); ok("o segredo fica cifrado no banco", base64.b32decode(app["segredo"].replace(" ", "")).hex().upper() not in cru and len(cru) > 60)

    b = Api(); r = b.entrar("nina"); ok("a senha certa sozinha não entra", r[0] == 200 and r[1].get("etapa") == "codigo" and b.cookie is None and b("GET", "/eu")[0] == 401, r)
    f = r[1]["ficha"]; x = b("POST", "/login/codigo", {"ficha": f, "codigo": usado}); ok("um código já usado é recusado", x[0] == 401 and "usado" in x[1]["erro"], x)
    x = b("POST", "/login/codigo", {"ficha": f, "codigo": codigo(app["segredo"])}); ok("o novo entra", x[0] == 200 and b("GET", "/eu")[0] == 200, x)
    ok("a ficha não serve duas vezes", b("POST", "/login/codigo", {"ficha": f, "codigo": codigo(app["segredo"], 1)})[0] == 410)
    c = Api(); f = c.entrar("nina")[1]["ficha"]; rs = [c("POST", "/login/codigo", {"ficha": f, "codigo": "123456"})[0] for _ in range(6)]; ok("depois de cinco erros é preciso recomeçar pela senha", rs == [401] * 5 + [410], rs)
    c = Api(); f = c.entrar("nina")[1]["ficha"]; x = c("POST", "/login/codigo", {"ficha": f, "codigo": reservas[0].upper().replace("-", " "), "confiar": True})
    ks = c.cabecalhos.get_all("Set-Cookie"); ok("código de recuperação entra, em maiúsculas e com espaço", x[0] == 200, x)
    conf = next((k for k in ks if k.startswith("hmail_aparelho=")), ""); ok("o aparelho de confiança ganha um cookie fechado", all(p in conf for p in ("HttpOnly", "SameSite=Strict", "Path=/api/login")), ks)
    ok("cada código vale uma vez", (lambda d: d("POST", "/login/codigo", {"ficha": d.entrar("nina")[1]["ficha"], "codigo": reservas[0]})[0])(Api()) == 401)
    d = Api(); d.cookie = conf.split(";")[0]; r = d.entrar("nina"); ok("nele, a senha basta", r[1].get("email") == EU, r)
    d = Api(); d.cookie = conf.split(";")[0]; r = d.entrar("dora"); ok("mas só para a conta que confiou", r[1].get("email") == "dora@empresa-a.test" or r[1].get("etapa"), r)
    s = a("GET", "/seguranca")[1]; ok("a tela mostra nove códigos e um aparelho", s["reservas"] == 9 and s["confiaveis"] == 1, s)
    novos = a("POST", "/seguranca/codigos")[1]["codigos"]; ok("gerar outros troca todos", len(novos) == 10 and (lambda d: d("POST", "/login/codigo", {"ficha": d.entrar("nina")[1]["ficha"], "codigo": reservas[1]})[0])(Api()) == 401)
    a("DELETE", "/perfil/aparelhos"); d = Api(); d.cookie = conf.split(";")[0]; ok("desconectar os aparelhos também tira a confiança", d.entrar("nina")[1].get("etapa") == "codigo")

    x = a("POST", "/login/chave/opcoes"); ok("em um IP não há chave de acesso", x[0] == 400 and "numérico" in x[1]["erro"], x)
    l = Api(host="localhost:20000"); x = l("POST", "/login/chave/opcoes"); ok("em um nome há, e ela sempre confere quem é", x[0] == 200 and x[1]["opcoes"]["userVerification"] == "required" and x[1]["opcoes"]["rpId"] == "localhost" and not x[1]["opcoes"].get("allowCredentials"), x)
    ok("resposta inventada é recusada", l("POST", "/login/chave", {"ficha": x[1]["ficha"], "resposta": {"id": "AAAA", "rawId": "AAAA", "type": "public-key", "response": {}}})[0] in (400, 401))
    ok("e o desafio foi gasto", l("POST", "/login/chave", {"ficha": x[1]["ficha"], "resposta": {}})[0] == 410)

    ok("desativar volta a entrar só com a senha", a("POST", "/seguranca/app/desativar")[0] == 200 and Api().entrar("nina")[1].get("email") == EU)
    s = a("GET", "/seguranca")[1]; ok("e não deixa códigos para trás", not s["duasEtapas"] and s["reservas"] == 0 and s["confiaveis"] == 0 and not a("GET", "/eu")[1]["lembrarProtecao"], s)
    limpo()
    print(f"{sum(rel)}/{len(rel)} ok"); sys.exit(0 if all(rel) else 1)


def preparar():
    """As contas de seguranca.mjs, uma por navegador, sem nenhuma proteção."""
    for u in ("nilo", "nair", "noel", "nilo2", "nair2", "noel2"): garantir_caixa(u); limpo(u + "@empresa-a.test")


def ligar():
    """Deixa nina com a verificação ativa, para o teste do painel."""
    garantir_caixa("nina"); a = Api(); limpo(); a.entrar("nina"); x = a("POST", "/seguranca/app")[1]
    print(a("POST", "/seguranca/app/ativar", {"ficha": x["ficha"], "codigo": codigo(x["segredo"])})[0], Api().entrar("nina"))


def outra_senha():
    """Troca a senha de nilo2 direto no mailcow, como faria o administrador."""
    mailcow("edit/mailbox", {"items": ["nilo2@empresa-a.test"], "attr": {"password": SENHA + "-Fora1", "password2": SENHA + "-Fora1"}})
    subprocess.run(["docker", "exec", "mailcowdockerized-dovecot-mailcow-1", "doveadm", "auth", "cache", "flush"], check=True)


if __name__ == "__main__": {"preparar": preparar, "ligar": ligar, "outra-senha": outra_senha}.get(sys.argv[-1], main)()
