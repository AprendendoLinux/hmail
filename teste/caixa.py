"""Tipos de Caixa de entrada: seções, importância e preferências. Usa lia: python3 teste/caixa.py"""
import email.message, email.utils, time, urllib.parse
from comum import Api, entregar, esperar

U, falhas = str(int(time.time())), 0
def ok(n, c, x=""):
    global falhas
    falhas += not c
    print("  ok    " if c else "  FALHOU", n, "" if c else x)
a = Api(); assert a.entrar("lia")[0] == 200; eu = "lia@empresa-a.test"
def chegar(quem, assunto, resposta=None, **mais):
    e = email.message.EmailMessage(); e["From"], e["To"], e["Subject"], e["Message-ID"], e["Date"] = quem, eu, f"{assunto} {U}", f"<cx{time.time()}@x.test>", email.utils.formatdate(localtime=True)
    if resposta: e["In-Reply-To"] = e["References"] = resposta
    for k, v in mais.items(): e[k.replace("_", "-")] = v
    e.set_content("oi"); entregar(eu, e); return e["Message-ID"]
def ler(secao="", fora="", por=50, pagina=1, ind=0, **q):
    s, r = a("GET", "/conversas?" + urllib.parse.urlencode({"visao": "entrada", "secao": secao, "fora": fora, "por": por, "pagina": pagina, "individual": ind, **q})); assert s == 200, r; return r
def ids(*x, **k):
    r, p = [], 1
    while True:
        l = ler(*x, pagina=p, **k); r += [c["id"] for c in l["conversas"]]; p += 1
        if len(r) >= l["total"] or not l["conversas"]: assert len(r) == l["total"], (len(r), l["total"]); return r
achar = lambda t, **k: next((c for c in ler(**k)["conversas"] if c["assunto"] == f"{t} {U}"), None)
def agir(c, acao): s, r = a("POST", "/acoes", {"conversas": [c["id"]], "acao": acao, "visao": "entrada"}); assert s == 200, r

pref = a("GET", "/eu")[1]["preferencias"]; cx = pref["caixa"]
print("Preferências")
padrao = {**cx, "tipo": "padrao", "max": 10, "lugar": "direita"}
gravar = lambda **x: a("PUT", "/preferencias", x)
ok("começa no jeito de sempre", cx["tipo"] == "padrao" and pref["leitura"] == "sem" and pref["densidade"] == "padrao", (cx["tipo"], pref["leitura"], pref["densidade"]))
ok("cada tipo já vem com as seções", [s["tipo"] for s in cx["secoes"]["prioritaria"]] == ["importantes-nao-lidas", "estrela"] and cx["secoes"]["nao-lidas"][0]["max"] == 25)
for n, x in {"tipo": {**cx, "tipo": "x"}, "seção repetida": {**cx, "secoes": {"prioritaria": [{"tipo": "estrela", "max": 5}] * 2}}, "seção desconhecida": {**cx, "secoes": {"prioritaria": [{"tipo": "marcador:1 OR 1=1", "max": 5}]}}, "seções demais": {**cx, "secoes": {"nao-lidas": [{"tipo": "nao-lidas", "max": 5}, {"tipo": "estrela", "max": 5}]}},
             "itens": {**cx, "secoes": {"nao-lidas": [{"tipo": "nao-lidas", "max": 7}]}}, "painel vazio": {**cx, "paineis": [{"nome": "x", "busca": " "}]}, "painéis demais": {**cx, "paineis": [{"nome": "x", "busca": "a"}] * 6}}.items():
    ok("recusa: " + n, gravar(caixa=x)[0] == 400)
ok("recusa painel de leitura e densidade desconhecidos", gravar(leitura="x")[0] == 400 and gravar(densidade="x")[0] == 400)
s, r = gravar(caixa={**cx, "tipo": "prioritaria", "secoes": {**cx["secoes"], "prioritaria": [{"tipo": "nao-lidas", "max": 5, "ocultar": True}]}}); ok("grava, sem mexer no resto", s == 200 and len(r["caixa"]["secoes"]["prioritaria"]) == 1 and r["agrupar"] == pref["agrupar"] and r["caixa"]["secoes"]["estrela"] == cx["secoes"]["estrela"], r)
gravar(caixa=padrao)

print("Importância")
bruno, estranho = f"bruno+{U}@empresa-a.test", f"x{U}@fora.test"  # novos a cada vez: o Hmail lembra dos remetentes marcados
s, r = a("PUT", "/preferencias", {"desfazer": 0}); r1 = a("POST", "/enviar", {"para": [{"nome": "", "email": bruno}], "assunto": "Conheço " + U, "html": "oi", "texto": "oi", "cc": [], "cco": [], "anexos": []}); assert r1[0] == 200, r1
esperar(lambda: any(c["assunto"] == "Conheço " + U for c in a("GET", "/conversas?visao=enviados")[1]["conversas"])); time.sleep(1)
chegar(f"Bruno <{bruno}>", "Conhecido"); chegar(f"Estranho <{estranho}>", "Desconhecido"); chegar(f"Bruno <{bruno}>", "Lista", List_Id="<grupo.x.test>"); chegar("Sistema <no-reply@fora.test>", "Automática")
esperar(lambda: achar("Automática")); time.sleep(.5)
ok("quem recebeu mensagem minha é importante", achar("Conhecido")["importante"]); ok("desconhecido, lista e automática não são", not any(achar(t)["importante"] for t in ("Desconhecido", "Lista", "Automática")))
agir(achar("Desconhecido"), "importante"); ok("marcar vale na hora", achar("Desconhecido")["importante"])
time.sleep(1.1); chegar(f"Estranho <{estranho}>", "De novo"); esperar(lambda: achar("De novo")); time.sleep(.5); ok("e o Hmail lembra do remetente", achar("De novo")["importante"])
agir(achar("Conhecido"), "nao-importante"); time.sleep(1.1); chegar(f"Bruno <{bruno}>", "Outra dele"); esperar(lambda: achar("Outra dele")); time.sleep(.5); ok("desmarcar também", not achar("Conhecido")["importante"] and not achar("Outra dele")["importante"])
agir(achar("Conhecido"), "importante")
ok("a visão e a busca acham as importantes", all(any(c["assunto"] == f"De novo {U}" for c in a("GET", "/conversas?" + q)[1]["conversas"]) for q in ("visao=importante", "visao=todos&q=" + urllib.parse.quote("está:importante"))))

print("Seções")
agir(achar("Lista"), "estrela"); agir(achar("Automática"), "lida"); m = chegar("Fulana <f@fora.test>", "Conversa"); chegar("Fulana <f@fora.test>", "Re: Conversa", resposta=m); esperar(lambda: (achar("Conversa") or {}).get("quantas") == 2)
s, k = a("POST", "/marcadores", {"nome": "Cx " + U}); assert s == 200, k
a("POST", "/acoes", {"conversas": [achar("Automática")["id"]], "acao": "marcar", "visao": "entrada", "marcador": k["id"]}); marc = f"marcador:{k['id']}"
for ind in (0, 1):
    tudo, o = ids(ind=ind), " (individual)" if ind else ""
    for tipos in (["nao-lidas"], ["estrela"], ["importantes"], ["importantes-nao-lidas", "estrela"], ["estrela", marc, "nao-lidas"]):
        ps = [ids(t, ",".join(tipos[:i]), ind=ind) for i, t in enumerate(tipos)] + [ids("", ",".join(tipos), ind=ind)]
        junto = [x for p in ps for x in p]
        ok(" + ".join(t.split(":")[0] for t in tipos) + ": nada se repete nem se perde" + o, sorted(junto) == sorted(tudo) and len(set(junto)) == len(junto), (len(tudo), [len(p) for p in ps]))
    ok("as seções combinam com a linha" + o, all(c["naoLida"] for c in ler("nao-lidas", ind=ind)["conversas"]) and all(c["estrela"] for c in ler("estrela", ind=ind)["conversas"]) and all(c["importante"] and c["naoLida"] for c in ler("importantes-nao-lidas", ind=ind)["conversas"]) and not any(c["naoLida"] for c in ler("", "nao-lidas", ind=ind)["conversas"]))
ok("respeita o tamanho da página", len(ler("nao-lidas", por=2)["conversas"]) == 2); ok("marcador", [c["assunto"] for c in ler(marc)["conversas"]] == ["Automática " + U])
b = Api(); b.entrar("bruno"); ok("ninguém espia o marcador de outra pessoa", b("GET", f"/conversas?visao=entrada&secao={urllib.parse.quote(marc)}")[1]["total"] == 0)
ok("seção inventada é recusada", a("GET", "/conversas?visao=entrada&secao=x%27")[0] == 400 and a("GET", "/conversas?visao=entrada&fora=estrela,x")[0] == 400)
a("DELETE", f"/marcadores/{k['id']}"); a("PUT", "/preferencias", {"desfazer": 5}); print(falhas, "falhas"); raise SystemExit(bool(falhas))
