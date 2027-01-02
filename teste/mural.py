"""Mural do site, com e-mails de verdade: python3 teste/mural.py

Precisa do site e do mural no ar em 127.0.0.1:20002, com igor@empresa-a.test em MURAL_EQUIPE, e da senha do banco de
desenvolvimento no ambiente. **Apaga o mural de desenvolvimento** e as caixas de bruno, dora, elis e igor."""
import base64, http.client, json, os, re, struct, subprocess, sys, zlib
from concurrent.futures import ThreadPoolExecutor
from comum import esperar, imap
from perfil import limpar

rel, D = [], "@empresa-a.test"
def ok(nome, cond, extra=""): rel.append(bool(cond)); print(("  ok   " if cond else "  FALHOU ") + nome, "" if cond else str(extra)[:700], flush=True)
def banco(sql):
    r = subprocess.run(["docker", "run", "--rm", "-e", "MYSQL_PWD=" + os.environ["MYSQL_ROOT_PASSWORD"], "mysql:8.4", "mysql", "-h172.16.200.3", "-uroot", "-N", "hmail_mural_dev", "-e", sql], capture_output=True, text=True); assert r.returncode == 0, r.stderr; return r.stdout.strip()
def png(l=60, a=40):
    c = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d)); return base64.b64encode(b"\x89PNG\r\n\x1a\n" + c(b"IHDR", struct.pack(">IIBBBBB", l, a, 8, 2, 0, 0, 0)) + c(b"IDAT", zlib.compress((b"\0" + b"\x30\x50\xd0" * l) * a)) + c(b"IEND", b"")).decode()


class Pessoa:
    def __init__(s, ip): s.ip, s.cookie = ip, ""
    def __call__(s, m, rota, corpo=None, cab=None):
        c = http.client.HTTPConnection("127.0.0.1", 20002, timeout=30); h = {"X-Mural": "1", "X-Forwarded-For": s.ip, **({"Cookie": s.cookie} if s.cookie else {}), **(cab or {})}
        c.request(m, "/api/mural/" + rota, json.dumps(corpo) if corpo is not None else None, h); r = c.getresponse(); b = r.read(); s.tipo, s.cab = r.getheader("Content-Type"), r.getheader("Set-Cookie") or ""
        if s.cab: s.cookie = s.cab.split(";")[0]
        try: return r.status, json.loads(b)
        except ValueError: return r.status, b
    def entrar(s, quem, nome, lingua="pt"):
        cx = CAIXAS[quem]; antes = len(cartas(cx)); r = s("POST", "codigo", {"email": quem + D, "lingua": lingua}); assert r[0] == 200, r
        esperar(lambda: len(cartas(cx)) > antes, 25, .3); s.codigo = re.search(r"(\d{3}) (\d{3})", cartas(cx)[-1][0]); return s("POST", "confirmar", {"email": quem + D, "codigo": s.codigo[0], "nome": nome, "lingua": lingua})


def cartas(m):
    import email, email.policy
    m.select("INBOX", readonly=True); u = m.uid("SEARCH", None, "ALL")[1][0].split(); r = []
    for x in u:
        e = email.message_from_bytes(m.uid("FETCH", x, "(BODY.PEEK[])")[1][0][1], policy=email.policy.default); r.append((e["Subject"], e.get_body(("plain",)).get_content()))
    return r
def chega(quem, trecho, limite=25):
    try: esperar(lambda: any(trecho in a for a, _ in cartas(CAIXAS[quem])), limite, .4); return next(t for a, t in reversed(cartas(CAIXAS[quem])) if trecho in a)
    except AssertionError: return ""


def main():
    banco("SET FOREIGN_KEY_CHECKS=0; TRUNCATE relatos; TRUNCATE comentarios; TRUNCATE imagens; TRUNCATE apoios; TRUNCATE acompanham; TRUNCATE sessoes; TRUNCATE codigos; TRUNCATE pessoas")
    for m in CAIXAS.values(): limpar(m)
    v, b, d, e, f = (Pessoa(f"10.9.{os.getpid() % 250}.{i}") for i in range(1, 6))
    novo = lambda **k: {"tipo": "problema", "titulo": "O anexo não abre", "texto": "Cliquei no PDF e nada aconteceu.\n\nVeja https://exemplo.test/a", "versao": "0.28.0", "lingua": "pt", "imagens": [], **k}

    print("Entrar")
    ok("sem entrar, ninguém escreve, apoia ou comenta", [v("POST", "relatos", novo())[0], v("PUT", "relatos/1/apoio")[0], v("POST", "relatos/1/comentarios", {"texto": "oi"})[0]] == [401] * 3)
    ok("e-mails errados são recusados", all(v("POST", "codigo", {"email": x})[0] == 400 for x in ("", "a", "a@b", "a b@c.com", "a@b.com\r\nBcc: x@y.com", '"a"@b.com')))
    r = b.entrar("bruno", "Bruno Lima"); ok("o código entra e diz quem é", r == (200, {"nome": "Bruno Lima", "email": "bruno" + D, "equipe": False}) and "HttpOnly" in b.cab and "SameSite=Strict" in b.cab, (r, b.cab))
    ok("o mesmo código não serve de novo", v("POST", "confirmar", {"email": "bruno" + D, "codigo": b.codigo[0], "nome": "Outro"})[0] == 400)
    v("POST", "codigo", {"email": "elis" + D, "lingua": "de"}); ok("a carta sai na língua da página", "Feedback-Bereich" in chega("elis", "Hmail-Code"))
    cod = re.search(r"(\d{3}) (\d{3})", next(a for a, _ in cartas(CAIXAS["elis"]) if "Hmail-Code" in a)); certo = cod[1] + cod[2]; erros = [v("POST", "confirmar", {"email": "elis" + D, "codigo": "%06d" % ((int(certo) + i) % 10**6), "nome": "Elis"})[0] for i in range(1, 8)]
    ok("depois de 6 erros, nem o certo entra", erros == [400] * 7 and v("POST", "confirmar", {"email": "elis" + D, "codigo": certo, "nome": "Elis"})[0] == 400)
    ok("outro site não age em nome da pessoa", b("POST", "relatos", novo(), {"X-Mural": ""})[0] == 403)
    with ThreadPoolExecutor(2) as x: assert all(r[0] == 200 for r in x.map(lambda a: a[0].entrar(*a[1:]), [(d, "dora", "Dora Reis", "en"), (f, "igor", "Igor")]))
    ok("a equipe é reconhecida", f("GET", "eu")[1]["equipe"] is True and not d("GET", "eu")[1]["equipe"])

    print("Relatar e aprovar")
    ruins = [novo(tipo="x"), novo(titulo="abc"), novo(texto="curto"), novo(versao="<b>"), novo(site="robo"), novo(texto="a" * 8001), novo(imagens=[png()] * 5), novo(imagens=[base64.b64encode(b"<svg/>").decode()])]
    ok("relatos ruins são recusados", all(b("POST", "relatos", x)[0] == 400 for x in ruins))
    r = b("POST", "relatos", novo(imagens=[png()])); n = r[1].get("id"); ok("o relato entra e espera aprovação", r == (200, {"id": n, "publicado": False}), r)
    t = chega("igor", "Novo relato no mural"); ok("a equipe recebe um e-mail com o link", f"/mural/#{n}" in t and "Cliquei no PDF" in t, t)
    meu = b("GET", f"relatos/{n}")[1]; img = meu["imagens"][0]["id"]
    ok("só quem escreveu e a equipe veem", v("GET", f"relatos/{n}")[0] == d("GET", f"relatos/{n}")[0] == 404 and v("GET", "relatos")[1]["relatos"] == [] and len(b("GET", "relatos")[1]["relatos"]) == 1 and f("GET", "relatos?fila=1")[1]["fila"] == 1)
    ok("a imagem também", v("GET", f"imagens/{img}")[0] == 404 and b("GET", f"imagens/{img}")[0] == 200 and b.tipo == "image/png")
    ok("nada da equipe funciona para os outros", [x for p in (v, b, d) for x in (p("PATCH", f"relatos/{n}", {"publicado": True})[0], p("DELETE", f"relatos/{n}", {})[0], p("POST", f"relatos/{n}/juntar", {"a": 1})[0], p("DELETE", f"imagens/{img}")[0], p("PATCH", "comentarios/1")[0], p("DELETE", "comentarios/1", {})[0])] == [401] * 6 + [403] * 12 and v("GET", "relatos?fila=1")[0] == b("GET", "relatos?fila=1")[0] == 403)
    ok("antes de aprovado, ninguém apoia", b("PUT", f"relatos/{n}/apoio")[0] == 400 and d("PUT", f"relatos/{n}/apoio")[0] == 404)
    ok("a equipe aprova", f("PATCH", f"relatos/{n}", {"publicado": True})[0] == 200); x = v("GET", f"relatos/{n}")[1]; ok("e todos veem, sem o e-mail", x["titulo"] == "O anexo não abre" and x["apoios"] == 1 and "email" not in x and "bruno" + D not in json.dumps(x) and v("GET", f"imagens/{img}")[0] == 200 and f("GET", f"relatos/{n}")[1]["email"] == "bruno" + D, x)
    ok("quem escreveu é avisado", "já está no mural" in chega("bruno", "Seu relato está no mural"))

    print("Apoiar e comentar")
    ok("apoiar conta uma vez só", [d("PUT", f"relatos/{n}/apoio")[1]["apoios"] for _ in range(2)] == [2, 2] and d("GET", f"relatos/{n}")[1]["apoiei"]); ok("e dá para voltar atrás", d("DELETE", f"relatos/{n}/apoio")[1] == {"apoios": 1, "apoiei": False}); d("PUT", f"relatos/{n}/apoio")
    ok("o comentário espera aprovação", d("POST", f"relatos/{n}/comentarios", {"texto": "Same here <script>alert(1)</script>"}) == (200, {"publicado": False}) and "conversa" not in v("GET", f"relatos/{n}")[1] and len(d("GET", f"relatos/{n}")[1]["conversa"]) == 1)
    c = f("GET", f"relatos/{n}")[1]["conversa"][0]["id"]; f("PATCH", f"comentarios/{c}"); ok("aprovado, aparece e avisa quem escreveu o relato", len(v("GET", f"relatos/{n}")[1]["conversa"]) == 1 and "Same here" in chega("bruno", "Nova resposta: O anexo"))
    f("POST", f"relatos/{n}/comentarios", {"texto": "Vamos ver isso."}); x = v("GET", f"relatos/{n}")[1]["conversa"][-1]; ok("a equipe responde direto, com a marca dela", x["equipe"] and x["publicado"]); ok("e avisa quem acompanha, cada um na sua língua", "Vamos ver isso." in chega("dora", "New reply: O anexo"))
    f("PATCH", f"relatos/{n}", {"situacao": "pronto", "prontoEm": "v0.29.0"}); t = chega("dora", "Done, in version 0.29.0"); ok("a mudança de situação avisa todos", t and chega("bruno", "Pronto, na versão 0.29.0")); ok("situação inventada é recusada", f("PATCH", f"relatos/{n}", {"situacao": "x"})[0] == 400)
    p = re.search(r"#parar/(\d+)/(\d+)/(\w+)", t); ok("o link de parar funciona e não vale para outra pessoa", v("POST", "parar", {"relato": int(p[1]), "pessoa": int(p[2]) + 1, "chave": p[3]})[0] == 400 and v("POST", "parar", {"relato": int(p[1]), "pessoa": int(p[2]), "chave": p[3]})[0] == 200)
    antes = len(cartas(CAIXAS["dora"])); f("PATCH", f"relatos/{n}", {"situacao": "analise"}); chega("bruno", "Em análise"); ok("quem parou não recebe mais", len(cartas(CAIXAS["dora"])) == antes)

    print("Listar e juntar")
    k = d("POST", "relatos", novo(tipo="ideia", titulo="100% dark_mode idea", texto="A darker theme for the night shift.", lingua="en"))[1]["id"]; f("PATCH", f"relatos/{k}", {"publicado": True}); ids = lambda q: [x["id"] for x in v("GET", "relatos?" + q)[1]["relatos"]]
    ok("filtros, ordem e busca", ids("tipo=ideia") == ids("lingua=en") == ids("busca=dark_mode") == ids("busca=100%25") == [k] and ids("busca=dark%25idea") == [] and ids("ordem=apoios") == [n, k] and ids("situacao=analise") == [n] and ids("situacao=abertos") == [k, n] and ids("busca='%20OR%201=1") == [])
    z = d("POST", "relatos", novo(titulo="PDF attachments fail"))[1]["id"]; d("PUT", f"relatos/{n}/apoio"); d("DELETE", f"relatos/{n}/apoio"); ok("só junta a outro que esteja no mural", [f("POST", f"relatos/{z}/juntar", {"a": a})[0] for a in (z, 999)] == [400, 400])
    ok("o repetido leva o apoio e sai da lista", f("POST", f"relatos/{z}/juntar", {"a": n})[0] == 200 and v("GET", f"relatos/{n}")[1]["apoios"] == 2 and z not in ids("") and d("GET", f"relatos/{z}")[1]["juntoA"] == n and "moved there" in chega("dora", "merged your post")); ok("sem publicar o que não foi aprovado", v("GET", f"relatos/{z}")[0] == 404)

    print("Editar e apagar")
    f("PATCH", f"relatos/{n}", {"titulo": "O PDF não abre", "texto": "Texto limpo pela equipe."}); ok("a equipe edita", v("GET", f"relatos/{n}")[1]["titulo"] == "O PDF não abre"); f("DELETE", f"imagens/{img}"); ok("apaga uma imagem", v("GET", f"imagens/{img}")[0] == 404)
    f("PATCH", f"relatos/{k}", {"publicado": False}); ok("tira do mural sem apagar", v("GET", f"relatos/{k}")[0] == 404 and d("GET", f"relatos/{k}")[0] == 200)
    ok("apaga com explicação", f("DELETE", f"relatos/{k}", {"motivo": "Already exists in Settings."})[0] == 200 and "Already exists" in chega("dora", "About your post") and f("GET", f"relatos/{k}")[0] == 404)
    f("DELETE", f"comentarios/{c}", {}); ok("apaga um comentário", len(v("GET", f"relatos/{n}")[1]["conversa"]) == 1)
    s = d("POST", "relatos", novo(titulo="Compre agora barato"))[1]["id"]; ok("apagar e bloquear tira a pessoa", f("DELETE", f"relatos/{s}", {"bloquear": True})[0] == 200 and d("GET", "eu")[1] == {} and d("POST", "relatos", novo())[0] == 401)
    try: r = d.entrar("dora", "Dora")
    except AssertionError as x: r = (0, str(x))
    ok("e ela não volta com o mesmo e-mail", r[0] == 403, r); ok("a equipe não se bloqueia", f("DELETE", f"relatos/{f('POST', 'relatos', novo())[1]['id']}", {"bloquear": True})[0] == 400)
    ok("apagar os próprios dados tira o nome e o e-mail", b("DELETE", "eu")[0] == 200 and v("GET", f"relatos/{n}")[1]["nome"] == "" and banco("SELECT COUNT(*) FROM pessoas WHERE email LIKE 'bruno%'") == "0" and b("GET", "eu")[1] == {})
    f("DELETE", f"relatos/{n}", {}); ok("apagar o relato leva tudo dele", banco(f"SELECT (SELECT COUNT(*) FROM comentarios WHERE relato_id={n}) + (SELECT COUNT(*) FROM apoios WHERE relato_id={n}) + (SELECT COUNT(*) FROM relatos WHERE junto_a={n})") == "0")

    print("Abusos")
    g = Pessoa("10.8.8.8"); ok("há limite de códigos por e-mail", [g("POST", "codigo", {"email": "hilda" + D})[0] for _ in range(5)][-1] == 429); ok("pedido grande demais ou estragado é recusado", f("POST", "relatos/1/comentarios", {"texto": "a" * 70000})[0] == 413 and f("PATCH", "relatos/1", [1])[0] in (400, 404)); f("POST", "sair"); ok("sair encerra", f("GET", "eu")[1] == {})


if __name__ == "__main__":
    CAIXAS = {q: imap(q + D) for q in ("bruno", "dora", "elis", "igor")}
    try: main()
    except Exception: import traceback; traceback.print_exc(file=sys.stdout); ok("a prova foi até o fim", False)
    finally: print(f"{sum(rel)}/{len(rel)} ok"); sys.exit(0 if rel and all(rel) else 1)
