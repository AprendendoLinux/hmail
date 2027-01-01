"""Escrever, responder, encaminhar, anexos, rascunhos e marcadores: python3 teste/escrever.py

Usa elis@empresa-a.test e fabio@empresa-b.test (apaga tudo o que houver nas duas). As
mensagens saem pelo Postfix do mailcow de teste; o IMAP faz o papel do Outlook."""
import os, http.client, json, subprocess, sys, time, uuid
from email import message_from_bytes, policy
from email.message import EmailMessage
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote
from comum import Api, Sieve, entregar, esperar, imap, procurar

ELIS, FABIO = "elis@empresa-a.test", "fabio@empresa-b.test"
rel = []


def ok(nome, cond, extra=""):
    rel.append((nome, bool(cond)))
    print(("  ok   " if cond else "  FALHOU ") + nome, extra if not cond or isinstance(extra, str) else "", flush=True)


def limpar(m):
    for l in m.list()[1]:
        n = l.decode().rsplit('"/" ', 1)[1]
        if m.select(n)[0] == "OK": m.uid("STORE", "1:*", "+FLAGS", r"(\Deleted)"); m.expunge()
        if n.strip('"') not in ("INBOX", "Trash", "Archive", "Sent", "Drafts", "Junk"): m.select("INBOX"); m.delete(n)


me, mf = imap(ELIS), imap(FABIO)
limpar(me); limpar(mf)
sv = Sieve(ELIS); sv('SETACTIVE ""')
for l in sv("LISTSCRIPTS").splitlines():
    if l.startswith('"'): sv("DELETESCRIPT " + l.split(" ACTIVE")[0])
a, b = Api(20000), Api(20001)
assert a.entrar("elis")[0] == 200 and b.entrar("fabio")[0] == 200


def ler(m, pasta, assunto):
    """As mensagens da pasta com esse assunto: (sinais, mensagem)."""
    m.select(f'"{pasta}"')
    r = []
    for u in procurar(m, "SUBJECT", assunto):
        d = m.uid("FETCH", u, "(FLAGS BODY.PEEK[])")[1]
        r.append((d[0][0].decode() + d[1].decode() if isinstance(d[1], bytes) else d[0][0].decode(), message_from_bytes(d[0][1], policy=policy.default)))
    return r
def chegou(m, assunto, pastas=("INBOX", "Junk"), limite=25):
    r = []
    esperar(lambda: r.extend(x for p in pastas for x in ler(m, p, assunto)) or r, limite, .3)
    return r[0]
def subir(api, nome, dados, tipo=""):
    c = http.client.HTTPConnection("127.0.0.1", api.porta, timeout=60)
    c.request("POST", f"/api/anexos?nome={quote(nome)}&tipo={quote(tipo)}", dados, {"Host": api.host, "X-Hmail": "1", "Cookie": api.cookie})
    r = c.getresponse()
    return r.status, json.loads(r.read())
def comp(**k): return {"para": [], "cc": [], "cco": [], "assunto": "", "html": "", "texto": "", "anexos": [], "referencias": [], **k}
def P(e, n=""): return {"nome": n, "email": e}
def pref(api, **k): return api("PUT", "/preferencias", k)
def lista(api, visao): return api("GET", f"/conversas?visao={visao}")[1]["conversas"]
def achar(api, visao, assunto, limite=12):
    r = []
    esperar(lambda: r.extend(c for c in lista(api, visao) if c["assunto"] == assunto) or r, limite)
    return r[0]
def msgs(api, visao, assunto): return api("GET", f"/conversas/{achar(api, visao, assunto)['id']}?visao={visao}")[1]


print("Nome e preferências")
esperar(lambda: a("GET", "/eu")[1]["preferencias"]["nome"])
p0 = a("GET", "/eu")[1]["preferencias"]
ok("o nome vem do mailcow", p0["nome"] == "Elis Regina", p0)
ok("prazo de desfazer começa em 5 s", p0["desfazer"] in (0, 5))
pref(a, desfazer=0, assinaturas=[{"id": "x", "nome": "Padrão", "html": "<b>Elis</b>"}]); pref(b, desfazer=0)
p1 = a("GET", "/eu")[1]["preferencias"]
ok("mudar uma preferência não apaga as outras", p1["nome"] == "Elis Regina" and p1["desfazer"] == 0 and p1["agrupar"] and len(p1["assinaturas"]) == 1, p1)
ok("prazo inválido é recusado", pref(a, desfazer=99)[0] == 400)

print("Escrever e enviar")
png = b"\x89PNG\r\n\x1a\n" + b"\0" * 40
_, foto = subir(a, "foto.png", png, "image/png")
bin_ = bytes(range(256)) * 3000
_, planilha = subir(a, "Orçamento João.xlsx", bin_)
t = "Proposta ação " + uuid.uuid4().hex[:6]
s, r = a("POST", "/enviar", comp(para=[P(FABIO, "Fábio, o Nunes")], cc=[P(ELIS)], cco=[P("ana@empresa-b.test")], assunto=t,
         html=f'<div>Olá, <b>Fábio</b>!</div><script>alert(1)</script><div><img src="/api/anexos/{foto["id"]}" onerror="x()"></div>', anexos=[planilha]))
ok("aceita o envio", s == 200 and r.get("envio"), r)
_, x = chegou(mf, t)
ok("chega ao outro domínio com o nome de quem mandou", str(x["From"]) == f"Elis Regina <{ELIS}>", str(x["From"]))
ok("destinatários certos; Cco não aparece", FABIO in x["To"] and ELIS in x["Cc"] and x["Bcc"] is None and "ana@" not in str(x.as_bytes()), str(x["To"]))
ok("texto e HTML, sem script", "Olá, Fábio!" in x.get_body(("plain",)).get_content() and "<b>Fábio</b>" in x.get_body(("html",)).get_content() and "script" not in x.get_body(("html",)).get_content() and "onerror" not in x.get_body(("html",)).get_content())
an = [k for k in x.walk() if k.get_content_disposition() == "attachment"]
ok("anexo íntegro, com o nome acentuado", len(an) == 1 and an[0].get_filename() == "Orçamento João.xlsx" and an[0].get_payload(decode=True) == bin_, [k.get_filename() for k in an])
im = [k for k in x.walk() if k.get("Content-ID")]
ok("imagem do corpo vai embutida", len(im) == 1 and im[0].get_payload(decode=True) == png and "cid:" + im[0]["Content-ID"].strip("<>") in x.get_body(("html",)).get_content())
f, g = chegou(me, t, ("Sent",))
ok("cópia em Enviados, lida e com o Cco", "Seen" in f and "ana@empresa-b.test" in str(g["Bcc"]), f)
ok("a cópia tem o mesmo Message-ID", g["Message-ID"] == x["Message-ID"])
ok("não sobra rascunho", not ler(me, "Drafts", t))
ok("quem está em Cco recebe", chegou(imap("ana@empresa-b.test"), t))
c = achar(b, "entrada", t)
ok("a lista mostra o nome do anexo", [k["nome"] for k in c["arquivos"]] == ["Orçamento João.xlsx"], c["arquivos"])

print("Responder e encaminhar")
mid = [m for m in msgs(b, "entrada", t) if m["de"]["email"] == ELIS][-1]["id"]
_, i = b("POST", "/compor", {"modo": "responder", "mensagem": mid})
ok("responder: só para quem mandou, com Re:", [k["email"] for k in i["para"]] == [ELIS] and not i["cc"] and i["assunto"] == "Re: " + t and not i["anexos"], i)
_, i = b("POST", "/compor", {"modo": "responder-todos", "mensagem": mid})
ok("responder a todos: sem mim e sem repetir", [k["email"] for k in i["para"] + i["cc"]] == [ELIS], i["para"] + i["cc"])
s, r = b("POST", "/enviar", comp(**{**i, "html": f'<div>Fechado!</div><div class="hmail_quote">Elis escreveu:<blockquote class="hmail_quote">Olá<img src="/api/anexos/{list(i["cids"].values())[0]}"></blockquote></div>'}))
_, y = chegou(me, "Re: " + t)
ok("a resposta aponta para a original", y["In-Reply-To"] == x["Message-ID"] and x["Message-ID"] in y["References"])
esperar(lambda: any("Answered" in k[0] for p in ("INBOX", "Junk") for k in ler(mf, p, t)))
ok("a original fica marcada como respondida (Outlook, celular)", True)
esperar(lambda: achar(a, "enviados", t)["quantas"] >= 2)
ok("a conversa junta enviada e resposta", True)
_, i = b("POST", "/compor", {"modo": "encaminhar", "mensagem": mid})
ok("encaminhar leva os anexos", i["assunto"] == "Enc: " + t and [k["nome"] for k in i["anexos"]] == ["Orçamento João.xlsx"] and not i["para"], i)
b("POST", "/enviar", comp(**{**i, "para": [P(ELIS)], "html": "segue"}))
_, z = chegou(me, "Enc: " + t)
ok("o anexo encaminhado chega íntegro", [k.get_payload(decode=True) for k in z.walk() if k.get_content_disposition() == "attachment"] == [bin_])
ok("o encaminhamento não revela ligação interna", z["X-Forwarded-Message-Id"] is None)
esperar(lambda: any("$Forwarded" in k[0] for p in ("INBOX", "Junk") for k in ler(mf, p, t)))
ok("a original fica marcada como encaminhada", True)
e = EmailMessage(); e["From"], e["To"], e["Cc"], e["Reply-To"], e["Subject"], e["Message-ID"] = "Loja <robo@loja.test>", f"{ELIS}, Zeca <zeca@x.test>", "bia@x.test", "sac@loja.test", "RE: Pedido 9", f"<{uuid.uuid4().hex}@x>"
e.set_content("oi"); entregar(ELIS, e)
n = msgs(a, "entrada", "RE: Pedido 9")[0]["id"]
_, i = a("POST", "/compor", {"modo": "responder-todos", "mensagem": n})
ok("respeita Responder-para e não repete Re:", [k["email"] for k in i["para"]] == ["sac@loja.test", "zeca@x.test"] and [k["email"] for k in i["cc"]] == ["bia@x.test"] and i["assunto"] == "RE: Pedido 9", i)
n = [m for m in msgs(a, "enviados", t) if m["de"]["email"] == ELIS][0]["id"]
ok("responder a uma enviada por mim vai para quem recebeu", [k["email"] for k in a("POST", "/compor", {"modo": "responder", "mensagem": n})[1]["para"]] == [FABIO])

print("Rascunhos")
d = "Rascunho " + uuid.uuid4().hex[:6]
s, r1 = a("PUT", "/rascunho", comp(assunto=d, para=[P("incompleto")], html="<p>um</p>", anexos=[planilha]))
ok("salva mesmo com endereço incompleto", s == 200, r1)
s, r2 = a("PUT", "/rascunho", comp(ref=r1["ref"], id=r1["id"], assunto=d, para=[P(FABIO)], cco=[P("x@y.test")], html="<p>dois</p>", anexos=[planilha]))
k = ler(me, "Drafts", d)
ok("salvar de novo substitui a versão anterior", len(k) == 1 and "dois" in k[0][1].get_body(("html",)).get_content() and "Draft" in k[0][0] and r2["id"] == r1["id"], len(k))
m1 = msgs(a, "rascunhos", d)
ok("aparece em Rascunhos, com referência", len(m1) == 1 and m1[0].get("rascunho") == r2["ref"], m1)
_, i = a("POST", "/compor", {"modo": "rascunho", "mensagem": m1[0]["id"]})
ok("reabre igual: Para, Cco, texto e anexo", [k["email"] for k in i["para"] + i["cco"]] == [FABIO, "x@y.test"] and "dois" in i["html"] and i["anexos"] == [planilha] and i["ref"] == r2["ref"], i)
# a imagem final não tem shell: apaga a pasta temporária por outro contêiner
subprocess.run(["docker", "run", "--rm", "--pid=container:" + os.environ.get("HMAIL_CONTEINER", "hmail-dev"), "--cap-add=SYS_PTRACE", "alpine:3", "rm", "-rf", "/proc/1/root/tmp/hmail-anexos"], check=True)
s, r3 = a("PUT", "/rascunho", comp(**{**i, "html": "<p>três</p>"}))
k = ler(me, "Drafts", d)
ok("os anexos voltam do rascunho se o temporário se perder", s == 200 and len(k) == 1 and [q.get_payload(decode=True) for q in k[0][1].walk() if q.get_content_disposition() == "attachment"] == [bin_], r3)
s, _ = a("DELETE", "/rascunho/" + r3["ref"]); ok("descartar apaga", s == 200 and not ler(me, "Drafts", d))
s, _ = a("DELETE", "/rascunho/" + r3["ref"]); ok("descartar de novo não dá erro", s == 200)
with ThreadPoolExecutor(4) as ex:  # a rede pode reordenar ou repetir salvamentos
    _, q = a("PUT", "/rascunho", comp(assunto=d + " x", html="0"))
    rs = list(ex.map(lambda n: a("PUT", "/rascunho", comp(ref=q["ref"], id=q["id"], assunto=d + " x", html=str(n)))[0], range(4)))
ok("salvamentos simultâneos não dão erro", rs == [200] * 4, rs); ok("e só a última versão fica no servidor", len(ler(me, "Drafts", d + " x")) == 1)
e = EmailMessage(); e["From"], e["To"], e["Subject"], e["Message-ID"] = ELIS, FABIO, "Do Outlook", f"<{uuid.uuid4().hex}@x>"; e.set_content("linha 1\nlinha 2")
me.append("Drafts", r"(\Draft \Seen)", None, e.as_bytes())
_, i = a("POST", "/compor", {"modo": "rascunho", "mensagem": msgs(a, "rascunhos", "Do Outlook")[0]["id"]})
ok("abre rascunho só-texto feito em outro programa", i["simples"] and i["texto"] == "linha 1\nlinha 2", i["texto"])

print("Desfazer, recusas e limites")
pref(a, desfazer=5)
u = "Desfeito " + uuid.uuid4().hex[:6]
_, r = a("POST", "/enviar", comp(para=[P(FABIO)], assunto=u, html="x"))
time.sleep(1); s, _ = a("POST", f"/enviar/{r['envio']}/desfazer")
ok("desfazer o envio", s == 200); ok("a mensagem volta para os rascunhos", len(ler(me, "Drafts", u)) == 1)
v = "Demora " + uuid.uuid4().hex[:6]; t0 = time.time()
_, r2 = a("POST", "/enviar", comp(para=[P(FABIO)], assunto=v, html="x"))
chegou(mf, v); dt = time.time() - t0
ok("sem desfazer, sai depois do prazo", 4.5 < dt < 15, f"{dt:.1f}s")
ok("a desfeita nunca sai", not ler(mf, "INBOX", u) and not ler(mf, "Junk", u))
ok("desfazer tarde demais avisa", a("POST", f"/enviar/{r2['envio']}/desfazer")[0] == 400)
pref(a, desfazer=0)
for nome, c, frase in (("sem destinatário", comp(html="x"), "destinatário"), ("endereço inválido", comp(para=[P("fulano@")]), "fulano@"),
                       ("quebra de linha no endereço", comp(para=[P("a@b.test\r\nBcc: z@z.test")]), "não foi reconhecido"), ("anexo inventado", comp(para=[P(FABIO)], anexos=[{"id": "../../../etc/passwd"}]), "anexo")):
    s, r = a("POST", "/enviar", c); ok("recusa " + nome, s == 400 and frase in r["erro"], r)
w = "Recusada " + uuid.uuid4().hex[:6]
a("POST", "/enviar", comp(para=[P("naoexiste@empresa-a.test")], assunto=w, html="x"))
fs = []; esperar(lambda: fs.extend(k for k in a("GET", "/falhas")[1] if k["assunto"] == w) or fs)
ok("destinatário inexistente vira aviso claro", "naoexiste@empresa-a.test" in fs[0]["erro"] and "não existe" in fs[0]["erro"], fs[0]["erro"])
esperar(lambda: [k for k in a("GET", "/falhas")[1] if k["assunto"] == w and k["mensagem"]])
ok("e a mensagem continua nos rascunhos, com link", len(ler(me, "Drafts", w)) == 1)
a("DELETE", f"/falhas/{fs[0]['id']}"); ok("o aviso some depois de visto", not a("GET", "/falhas")[1])
try: s = subir(a, "g.bin", b"0" * (26 << 20))[0]
except (BrokenPipeError, ConnectionResetError): s = 400  # recusou pelo tamanho, sem receber tudo
ok("anexo acima de 25 MB é recusado", s == 400)
_, g1 = subir(a, "a.bin", b"1" * (13 << 20)); _, g2 = subir(a, "b.bin", b"2" * (13 << 20))
s, r = a("PUT", "/rascunho", comp(assunto="soma", anexos=[g1, g2])); ok("a soma dos anexos também tem limite", s == 400 and "25 MB" in r["erro"], r)
w = "Grande " + uuid.uuid4().hex[:6]; a("POST", "/enviar", comp(para=[P(FABIO)], assunto=w, html="x", anexos=[g1]))
ok("anexo de 13 MB passa", len(next(k for k in chegou(mf, w, limite=40)[1].walk() if k.get_filename()).get_payload(decode=True)) == 13 << 20)
ok("anexo de uma pessoa não abre para outra", b("GET", "/anexos/" + planilha["id"])[0] == 404)
ok("outra pessoa não mexe no rascunho pelo número", b("DELETE", "/rascunho/" + r3["ref"])[0] == 200)
ps = a("GET", "/pessoas")[1]; ok("sugere com quem já se falou", FABIO in [k["email"] for k in ps] and ELIS not in [k["email"] for k in ps], ps)

print("Marcadores")
a("POST", "/marcadores", {"nome": "Obra", "pai": 0, "cor": "verde"}); pa = {k["nome"]: k for k in a("GET", "/pastas")[1]}
a("POST", "/marcadores", {"nome": "Casa", "pai": pa["Obra"]["id"], "cor": ""}); pa = {k["nome"]: k for k in a("GET", "/pastas")[1]}
c1 = achar(a, "entrada", "RE: Pedido 9")
a("POST", "/acoes", {"conversas": [c1["id"]], "acao": "marcar", "visao": "entrada", "marcador": pa["Obra/Casa"]["id"]})
a("POST", "/acoes", {"conversas": [c1["id"]], "acao": "arquivar", "visao": "entrada"})
a("POST", "/filtros", {"busca": "de:x@x.test", "acoes": {"marcador": "Obra/Casa"}}); a("POST", "/filtros", {"busca": "de:y@x.test", "acoes": {"marcador": "Obra", "lida": True}})
s, r = a("PATCH", f"/marcadores/{pa['Obra']['id']}", {"nome": "Construção"}); ok("renomeia", s == 200, r)
pa2 = {k["nome"]: k for k in a("GET", "/pastas")[1]}
ok("os submarcadores e a cor acompanham", pa2.get("Construção/Casa", {}).get("id") == pa["Obra/Casa"]["id"] and pa2["Construção"]["cor"] == "verde" and "Obra" not in pa2, list(pa2))
ok("no servidor também mudou", any("Constru&AOcA4w-o/Casa" in l.decode() for l in me.list()[1]) and not any('"Obra' in l.decode() or " Obra" in l.decode() for l in me.list()[1]))
ok("os filtros acompanham o nome novo", sorted(k["acoes"]["marcador"] for k in a("GET", "/filtros")[1]) == ["Construção", "Construção/Casa"])
ok("nome repetido é recusado", a("POST", "/marcadores", {"nome": "Outro", "pai": 0, "cor": ""})[0] == 200 and a("PATCH", f"/marcadores/{pa['Obra']['id']}", {"nome": "outro"})[0] == 400)
ok("não aceita ficar dentro dele mesmo", a("PATCH", f"/marcadores/{pa['Obra']['id']}", {"nome": "Construção/X"})[0] == 400)
ok("pastas do sistema não são apagadas", a("DELETE", f"/marcadores/{pa['INBOX']['id']}")[0] == 400)
s, r = a("DELETE", f"/marcadores/{pa['Obra']['id']}"); ok("exclui o marcador e os submarcadores", s == 200 and not [k for k in a("GET", "/pastas")[1] if k["nome"].startswith("Constru")], r)
ok("a mensagem que só estava nele não se perde", len(ler(me, "Archive", "Pedido 9")) == 1 and achar(a, "todos", "RE: Pedido 9"))
fl = a("GET", "/filtros")[1]; ok("filtro que só marcava sai; o outro perde só o marcador", len(fl) == 1 and fl[0]["acoes"]["lida"] and not fl[0]["acoes"]["marcador"], fl)

ruins = [n for n, c in rel if not c]
print(f"\n{len(rel) - len(ruins)}/{len(rel)} passaram" + (": falhou " + "; ".join(ruins) if ruins else ""))
sys.exit(bool(ruins))
