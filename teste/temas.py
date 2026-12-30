"""Temas no servidor: python3 teste/temas.py. Precisa do Hmail de desenvolvimento em :20000 e das contas ana e bruno.
Confere as preferências, o envio de fotos próprias (tipo, tamanho, limite) e que ninguém vê a foto de outra pessoa."""
import http.cookiejar, json, os, struct, urllib.error, urllib.request, zlib
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SENHA = open(RAIZ + "/dados/senha-contas-teste").read().strip(); U = "http://127.0.0.1:20000/api"; falhas = 0
def ok(n, c, x=""):
    global falhas; falhas += not c; print(("  ok     " if c else "  FALHOU ") + n, "" if c else x)
class Pessoa:
    def __init__(s, u=None):
        s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        if u: assert s.p("POST", "/login", {"usuario": u, "senha": SENHA})[0] == 200, "não entrou: " + u
    def p(s, m, q, c=None, tipo="application/json", x=True):
        d = c if isinstance(c, bytes) else json.dumps(c).encode() if c is not None else None
        r = urllib.request.Request(U + q, d, {"Content-Type": tipo, **({"X-Hmail": "1"} if x else {})}, method=m)
        try: r = s.o.open(r, timeout=30); st = r.status
        except urllib.error.HTTPError as e: r, st = e, e.code
        b = r.read(); s.h = r.headers
        try: return st, json.loads(b)
        except ValueError: return st, b
def png(l, a, cor=(40, 90, 160)):
    pe = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d)); li = b"\0" + bytes(cor) * l
    return b"\x89PNG\r\n\x1a\n" + pe(b"IHDR", struct.pack(">IIBBBBB", l, a, 8, 2, 0, 0, 0)) + pe(b"IDAT", zlib.compress(li * a)) + pe(b"IEND", b"")
ana, bruno, fora = Pessoa("ana"), Pessoa("bruno"), Pessoa(); v = lambda f, vi=0, d=0: {"visual": {"fundo": f, "vinheta": vi, "desfoque": d}}; pref = lambda x: ana.p("PUT", "/preferencias", x)[0]; atual = lambda: ana.p("GET", "/eu")[1]["preferencias"]["visual"]
for x in ana.p("GET", "/fundos")[1]: ana.p("DELETE", "/fundos/" + x)
ok("guarda tema, vinheta e desfoque", pref(v("praia", 40, 10)) == 200 and atual() == {"fundo": "praia", "vinheta": 40, "desfoque": 10}, atual())
ok("mudar outra preferência não mexe no tema", pref({"densidade": "padrao"}) == 200 and atual()["fundo"] == "praia", atual())
for n, x in (("caminho", v("../../etc")), ("endereço", v("https://fora.test/x.png")), ("css", v('x");color:red')), ("vinheta alta", v("praia", 101)), ("desfoque negativo", v("praia", 0, -1)), ("versão estranha", v("foto:zz"))): ok("recusa " + n, pref(x) == 400)
s, r = ana.p("POST", "/fundos", png(800, 600), "image/png"); ok("aceita uma foto", s == 200, (s, r)); foto = ana.p("GET", "/fundos")[1][0]
s, b = ana.p("GET", "/fundos/" + foto); ok("devolve como JPEG refeito, só para o dono e sem adivinhar o tipo", s == 200 and b[:3] == b"\xff\xd8\xff" and ana.h["Content-Type"] == "image/jpeg" and "private" in ana.h.get("Cache-Control", "") and ana.h.get("X-Content-Type-Options") == "nosniff", (s, dict(ana.h)))
ok("outra pessoa não vê", bruno.p("GET", "/fundos/" + foto)[0] == 404 and foto not in bruno.p("GET", "/fundos")[1]); bruno.p("DELETE", "/fundos/" + foto); ok("nem apaga", ana.p("GET", "/fundos/" + foto)[0] == 200); ok("sem entrar, nada", fora.p("GET", "/fundos/" + foto)[0] == 401 and fora.p("GET", "/fundos")[0] == 401)
ok("sem a proteção contra outros sites, não envia", ana.p("POST", "/fundos", png(300, 300), "image/png", x=False)[0] == 403)
for n, d in (("texto", b"nada"), ("svg", b"<svg xmlns='http://www.w3.org/2000/svg'/>"), ("pequena", png(100, 100)), ("enorme", png(9000, 9000)), ("mais de 6 MB", b"\xff\xd8\xff" + bytes(7 << 20))): s, r = ana.p("POST", "/fundos", d, "image/png"); ok(f"recusa {n}, com explicação", 400 <= s < 500 and isinstance(r, dict) and r.get("erro"), (s, r))
for i in range(9): ana.p("POST", "/fundos", png(300, 300, (i * 20, 90, 9)), "image/png")
n = len(ana.p("GET", "/fundos")[1]); s, r = ana.p("POST", "/fundos", png(300, 300, (1, 2, 3)), "image/png"); ok("no máximo 10 fotos", n == 10 and 400 <= s < 500 and len(ana.p("GET", "/fundos")[1]) == 10, (n, s, r))
ok("uma foto pode ser o tema", pref(v("foto:" + foto)) == 200); ana.p("DELETE", "/fundos/" + foto); ok("apagar tira a foto", ana.p("GET", "/fundos/" + foto)[0] == 404)
for x in ana.p("GET", "/fundos")[1]: ana.p("DELETE", "/fundos/" + x)
pref(v("")); ok("tudo limpo no fim", ana.p("GET", "/fundos")[1] == [] and atual()["fundo"] == ""); print(falhas, "falhas"); raise SystemExit(bool(falhas))
