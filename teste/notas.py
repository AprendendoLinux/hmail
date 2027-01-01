"""Notas: conteúdo, listas juntadas, compartilhar, imagens, marcadores, lixeira, histórico e os abusos óbvios.

python3 teste/notas.py            roda tudo. Apaga as notas de bruno, dora e fabio@empresa-b.test.
python3 teste/notas.py preparar   deixa bruno e dora sem notas, para notas.mjs.
"""
import base64, struct, sys, time, zlib
from comum import Api, esperar, imap

falhas = 0
def ok(nome, certo, x=""):
    global falhas
    falhas += not certo; print(("  ok   " if certo else "  FALHOU ") + nome, "" if certo else x)

def novo(): return base64.b64encode(f"{time.time_ns()}".encode()[-12:]).decode().replace("=", "0").replace("+", "a").replace("/", "b")[:16]
def item(i, t, feito=False, recuo=False): return {"id": i, "texto": t, "feito": feito, "recuo": recuo}
def png(l, a, cor=b"\x3b\x46\xc4"):
    p = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return base64.b64encode(b"\x89PNG\r\n\x1a\n" + p(b"IHDR", struct.pack(">IIBBBBB", l, a, 8, 2, 0, 0, 0)) + p(b"tEXt", b"Comment\0lugar-secreto") + p(b"IDAT", zlib.compress((b"\0" + cor * l) * a)) + p(b"IEND", b"")).decode()

def limpar(a):
    a("PUT", "/preferencias", {"notas": {"novosNoFim": True, "feitosNoFim": True, "compartilhar": True, "emLista": False}})
    r = a("GET", "/notas")[1]
    for n in r["notas"]:
        if n["minha"]: a("PATCH", "/notas/" + n["id"], {"excluida": True})
        a("DELETE", "/notas/" + n["id"])
    for x in a("GET", "/tarefas")[1]:
        if x.get("nota"): a("DELETE", f"/tarefas/{x['agenda']}/{x['id']}")
    for m in r["marcadores"]: a("DELETE", f"/notas-marcadores/{m['id']}")

b, d, f = Api(20000), Api(20000), Api(20001)
for a, u in ((b, "bruno"), (d, "dora"), (f, "fabio")):
    s, r = a.entrar(u); assert s == 200, (u, s, r); limpar(a)
if sys.argv[1:] == ["preparar"]: print("pronto"); sys.exit()
notas = lambda a: {n["id"]: n for n in a("GET", "/notas")[1]["notas"]}

s, n = b("POST", "/notas", {"id": novo(), "titulo": "  Feira   de sábado ", "texto": '<div>um <b onclick="x()">dois</b></div><script>alert(1)</script><img src=x onerror=alert(1)>', "cor": "menta"})
ok("cria, com o texto limpo", s == 200 and n["titulo"] == "Feira de sábado" and n["texto"] == "<div>um <b>dois</b></div>" and n["cor"] == "menta" and n["minha"], n); I = n["id"]
s, x = b("POST", "/notas", {"id": I, "titulo": "outra"}); ok("repetir o pedido não cria outra nem troca a que existe", s == 200 and x["titulo"] == "Feira de sábado" and len(notas(b)) == 1, x)
for nome, corpo in (("id torto", {"id": "../../x"}), ("cor inventada", {"id": novo(), "cor": "red;}"}), ("fundo inventado", {"id": novo(), "fundo": "x"}), ("item com id torto", {"id": novo(), "lista": True, "itens": [item("<b>", "x")]}), ("dois itens iguais", {"id": novo(), "lista": True, "itens": [item("a", "x"), item("a", "y")]})):
    s, r = b("POST", "/notas", corpo); ok("recusa " + nome, s == 400, (s, r))
s, r = b("PATCH", "/notas/" + I, {"texto": "<div>" * 5000 + "x"}); ok("um texto ilegível é recusado, e o antigo fica", s == 400 and notas(b)[I]["texto"] != "", (s, r))

# Ninguém mais alcança a nota.
s, _ = d("POST", "/notas", {"id": I, "titulo": "roubo"}); ok("outra pessoa não cria por cima", s == 404 and notas(b)[I]["titulo"] == "Feira de sábado", s)
for m, c, corpo in (("PATCH", "", {"titulo": "x"}), ("DELETE", "", None), ("PUT", "/pessoas", {"emails": ["dora@empresa-a.test"]}), ("GET", "/versoes", None), ("GET", "/versoes/0", None), ("POST", "/imagens", {"imagem": png(4, 4)})):
    s, _ = d(m, "/notas/" + I + c, corpo); ok(f"quem está de fora recebe 404 em {m} {c or '/'}", s == 404, s)
s, _ = d("POST", "/notas", {"id": novo(), "copiaDe": I}); ok("nem copia", s == 404, s)

# Imagens.
s, n = b("POST", f"/notas/{I}/imagens", {"imagem": png(60, 40)}); img = n["imagens"][0]["id"]; ok("põe uma imagem", s == 200 and n["imagens"][0]["largura"] == 60 and not n["imagens"][0]["desenho"], n)
s, bruto = b("GET", "/notas-imagens/" + img); ok("a imagem é refeita, sem o que vinha escondido nela", s == 200 and b"lugar-secreto" not in bruto and bruto[:4] == b"\x89PNG", s)
ok("e vai fechada numa caixa", "sandbox" in b.cabecalhos["Content-Security-Policy"])
s, _ = d("GET", "/notas-imagens/" + img); ok("outra pessoa não abre a imagem", s == 404, s)
s, _ = d("DELETE", f"/notas/{I}/imagens/{img}"); ok("nem a tira", s == 404 and len(notas(b)[I]["imagens"]) == 1, s)
s, r = b("POST", f"/notas/{I}/imagens", {"imagem": base64.b64encode(b"<svg onload=alert(1)>").decode()}); ok("o que não é foto é recusado", s == 400, (s, r))
s, n = b("POST", f"/notas/{I}/imagens", {"imagem": png(80, 50), "tracos": [{"t": "caneta"}]}); des = n["imagens"][1]; ok("guarda um desenho", des["desenho"] and b("GET", f"/notas-imagens/{des['id']}/tracos")[1] == [{"t": "caneta"}], n)
s, n = b("POST", f"/notas/{I}/imagens", {"imagem": png(80, 60), "tracos": [{"t": "realce"}], "troca": des["id"]}); ok("mudar o desenho troca no mesmo lugar", len(n["imagens"]) == 2 and n["imagens"][1]["altura"] == 60 and n["imagens"][1]["id"] != des["id"], n)
s, n = b("DELETE", f"/notas/{I}/imagens/{img}"); ok("tira a imagem", len(n["imagens"]) == 1)

# Marcadores.
s, m = b("POST", "/notas-marcadores", {"nome": " Casa "}); ok("cria marcador", s == 200 and m["nome"] == "Casa", m)
s, _ = b("POST", "/notas-marcadores", {"nome": "casa"}); ok("não aceita repetido", s == 400, s)
s, md = d("POST", "/notas-marcadores", {"nome": "Casa"}); ok("cada pessoa tem os seus", s == 200)
s, n = b("PATCH", "/notas/" + I, {"marcadores": [m["id"], md["id"], 999999]}); ok("só os próprios entram na nota", n["marcadores"] == [m["id"]], n["marcadores"])
d("PUT", f"/notas-marcadores/{m['id']}", {"nome": "invadido"}); d("DELETE", f"/notas-marcadores/{m['id']}"); ok("ninguém muda nem apaga o de outra pessoa", b("GET", "/notas")[1]["marcadores"] == [m])

# Cópia.
s, c = b("POST", "/notas", {"id": novo(), "copiaDe": I}); ok("a cópia leva texto, cor, marcador e desenho", s == 200 and c["texto"] == n["texto"] and c["cor"] == "menta" and c["marcadores"] == [m["id"]] and len(c["imagens"]) == 1 and c["imagens"][0]["id"] != n["imagens"][0]["id"], c)

# Compartilhar.
s, r = b("PUT", f"/notas/{I}/pessoas", {"emails": ["ninguem@empresa-a.test"]}); ok("não compartilha com uma caixa que não existe", s == 400, (s, r))
s, r = b("PUT", f"/notas/{I}/pessoas", {"emails": ["alguem@fora.example"]}); ok("nem com quem é de fora", s == 400, (s, r))
d("PUT", "/preferencias", {"notas": {"novosNoFim": True, "feitosNoFim": True, "compartilhar": False, "emLista": False}})
s, r = b("PUT", f"/notas/{I}/pessoas", {"emails": ["dora@empresa-a.test"]}); ok("nem com quem desativou o compartilhamento", s == 400 and I not in notas(d), (s, r))
d("PUT", "/preferencias", {"notas": {"novosNoFim": True, "feitosNoFim": True, "compartilhar": True, "emLista": False}})
s, n = b("PUT", f"/notas/{I}/pessoas", {"emails": ["Dora@empresa-a.test", "fabio@empresa-b.test"]}); ok("compartilha com colegas, até de outro domínio", s == 200 and len(n["pessoas"]) == 3 and I in notas(d) and I in notas(f), n)
nd = notas(d)[I]; ok("a cor e o marcador são de cada um", nd["cor"] == "" and nd["marcadores"] == [] and not nd["minha"] and nd["pessoas"][0]["dono"], nd)
ok("agora ela abre o desenho", d("GET", "/notas-imagens/" + n["imagens"][0]["id"])[0] == 200)
s, _ = d("PATCH", "/notas/" + I, {"titulo": "Feira da Dora", "versao": nd["versao"], "cor": "coral", "arquivada": True}); nb = notas(b)[I]; ok("ela muda o título para todos, e a cor e o arquivo só para ela", nb["titulo"] == "Feira da Dora" and nb["cor"] == "menta" and not nb["arquivada"] and notas(d)[I]["arquivada"], nb)
s, r = d("PATCH", "/notas/" + I, {"excluida": True}); ok("só o dono exclui", s == 400 and notas(b)[I]["excluida"] is None, (s, r))
s, r = d("PUT", f"/notas/{I}/pessoas", {"emails": []}); ok("só o dono escolhe as pessoas", s == 400 and len(notas(b)[I]["pessoas"]) == 3, (s, r))

# Duas pessoas na mesma lista.
base = [item("a", "pão"), item("b", "sal"), item("c", "café")]
s, n = b("PATCH", "/notas/" + I, {"lista": True, "texto": "", "itens": base, "versao": nb["versao"]}); v = n["versao"]
d("PATCH", "/notas/" + I, {"itens": [base[0], {**base[1], "feito": True}, base[2], item("x", "arroz")], "versao": v, "base": base})
s, n = b("PATCH", "/notas/" + I, {"itens": [{**base[0], "feito": True}, base[1]], "versao": v, "base": base}); ok("uma marca e a outra apaga: nada se perde", [(i["texto"], i["feito"]) for i in n["itens"]] == [("pão", True), ("sal", True), ("arroz", False)], n["itens"])

# Texto: vale o último, e o anterior fica no histórico.
s, n = b("PATCH", "/notas/" + I, {"lista": False, "itens": [], "texto": "base", "versao": n["versao"]}); v = n["versao"]
d("PATCH", "/notas/" + I, {"texto": "texto da Dora", "versao": v}); b("PATCH", "/notas/" + I, {"texto": "texto do Bruno", "versao": v})
vs = b("GET", f"/notas/{I}/versoes")[1]; t = b("GET", f"/notas/{I}/versoes/{vs[0]['id']}")[1].decode(); ok("o texto que perdeu a vez está no histórico", "texto da Dora" in t and vs[0]["quem"] == "dora@empresa-a.test", (vs[:2], t))
s, t = b("GET", f"/notas/{I}/versoes/0"); ok("baixa a de agora como texto", s == 200 and "texto do Bruno" in t.decode() and "attachment" in b.cabecalhos["Content-Disposition"], t)
ok("a versão de uma nota não abre por outra", b("GET", f"/notas/{c['id']}/versoes/{vs[0]['id']}")[0] == 404)

# Sair, lixeira, restaurar.
s, _ = f("DELETE", "/notas/" + I); ok("quem recebeu pode sair, e a nota continua", s == 200 and I not in notas(f) and I in notas(b) and len(notas(b)[I]["pessoas"]) == 2)
s, r = b("DELETE", "/notas/" + I); ok("apagar de vez só depois da lixeira", s == 400, (s, r))
b("PATCH", "/notas/" + I, {"fixada": True}); ok("fixar", notas(b)[I]["fixada"]); b("PATCH", "/notas/" + I, {"arquivada": True}); ok("arquivar solta", not notas(b)[I]["fixada"] and notas(b)[I]["arquivada"])
b("PATCH", "/notas/" + I, {"excluida": True}); ok("na lixeira, só o dono a vê", I in notas(b) and I not in notas(d) and d("GET", "/notas-imagens/" + notas(b)[I]["imagens"][0]["id"])[0] == 404)
s, _ = b("PATCH", "/notas/" + I, {"titulo": "x"}); ok("e ninguém a muda lá", s == 400, s)
b("PATCH", "/notas/" + I, {"excluida": False}); ok("restaurar devolve a todos", I in notas(d) and notas(b)[I]["excluida"] is None)
b("PATCH", "/notas/" + I, {"excluida": True}); b("DELETE", "/notas/lixeira"); ok("esvaziar a lixeira apaga só o que está nela", list(notas(b)) == [c["id"]], list(notas(b)))
b("DELETE", f"/notas-marcadores/{m['id']}"); ok("apagar o marcador não apaga a nota", notas(b)[c["id"]]["marcadores"] == [])

# Lembrete: uma tarefa que sabe de que nota é.
s, t = b("POST", "/tarefas", {"titulo": "Lembrete", "vence": "2030-05-02T12:00:00Z", "fuso": "America/Sao_Paulo", "nota": c["id"]}); lida = next(x for x in b("GET", "/tarefas")[1] if x["id"] == t["id"]); ok("o lembrete é uma tarefa ligada à nota", lida["nota"] == c["id"], lida); b("DELETE", f"/tarefas/{t['agenda']}/{t['id']}")

# O e-mail para quem recebe (só se o Hmail tem remetente).
if b("GET", "/config")[1].get("recuperaSenha"):
    k = imap("dora@empresa-a.test"); k.select("INBOX", readonly=True)
    ok("quem recebe é avisado por e-mail", bool(esperar(lambda: k.noop() and k.search(None, 'FROM', '"Hmail"')[1][0].split(), 20, 1)))
sem = Api(20000); ok("sem entrar, nada abre", sem("GET", "/notas")[0] == 401 and sem("GET", "/notas-imagens/" + "a" * 16)[0] == 401)
for a in (b, d, f): limpar(a)
print("falhas:", falhas); sys.exit(1 if falhas else 0)
