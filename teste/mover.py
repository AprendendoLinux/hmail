"""Mover entre marcadores, lixeira e desfazer: python3 teste/mover.py [preparar]

Usa a caixa bruno@empresa-a.test (apaga tudo o que houver nela). Cada resultado é conferido
por uma segunda conexão IMAP, que faz o papel do Outlook. Com "preparar", só enche a caixa
para o teste do navegador (teste/mover.mjs)."""
import sys, uuid
from comum import Api, esperar, imap, procurar
from povoar import msg, por

EU, FORA = "bruno@empresa-a.test", "Cli <cli@x.test>"
rel = []


def ok(nome, cond, extra=""):
    rel.append(bool(cond)); print(("  ok   " if cond else "  FALHOU ") + nome, extra if not cond else "", flush=True)


out = imap(EU)
for l in out.list()[1]:
    n = l.decode().rsplit('"/" ', 1)[1].strip('"')
    if out.select(f'"{n}"')[0] == "OK": out.uid("STORE", "1:*", "+FLAGS", r"(\Deleted)"); out.expunge()
    if n not in ("INBOX", "Trash", "Archive", "Sent", "Drafts", "Junk"): out.select("INBOX"); out.delete(f'"{n}"')
out.select("INBOX")
a, x = Api(20000), uuid.uuid4().hex[:8]
assert a.entrar("bruno")[0] == 200


def pastas(): return {p["nome"]: p for p in a("GET", "/pastas")[1]}
def lista(v): return a("GET", f"/conversas?visao={v}&pagina=1&q=")[1]["conversas"]
def achar(t, v="entrada"): return next((k for k in lista(v) if k["assunto"] == t), None)
def chips(t, v): k = achar(t, v); return sorted(e["nome"] for e in k["etiquetas"]) if k else None
def acao(ac, ids, visao="entrada", marcador=0, individual=False):
    s, r = a("POST", "/acoes", {"conversas": ids, "acao": ac, "visao": visao, "marcador": marcador, "individual": individual})
    assert s == 200, r
    return r["antes"]
def desfazer(antes): s, r = a("POST", "/acoes/desfazer", {"antes": antes}); assert s == 200, r
def onde(mid):
    """Pastas em que a mensagem está no servidor, uma vez para cada cópia."""
    r = []
    for l in out.list()[1]:
        n = l.decode().rsplit('"/" ', 1)[1].strip('"')
        if out.select(f'"{n}"')[0] == "OK": r += [n] * len(procurar(out, "MESSAGE-ID", f"<{mid}@teste.hmail>"))
    return sorted(r)


esperar(lambda: all(p["papel"] != "marcador" and p["total"] == 0 for p in a("GET", "/pastas")[1]))
M = {n: a("POST", "/marcadores", {"nome": n, "cor": c})[1]["id"] for n, c in (("Obras", "verde"), ("Backup", ""), ("Clientes", "azul"))}
M["Padaria"] = a("POST", "/marcadores", {"nome": "Padaria", "pai": M["Clientes"], "cor": ""})[1]["id"]
V = {n: f"marcador:{i}" for n, i in M.items()}

if sys.argv[1:] == ["preparar"]:
    for i in range(6): por(out, "INBOX", msg(f"Pessoa {i} <p{i}@x.test>", EU, f"Assunto {i}", f"Texto da mensagem {i}", 6 - i, f"{x}n{i}"), r"(\Seen)" if i % 2 else None)
    por(out, "Sent", msg(EU, FORA, "Você é o cara", "Valeu!", .5, f"{x}s"), r"(\Seen)")
    por(out, "Trash", msg("99Pay <p@x.test>", EU, "Seu Pix", "Feito", 9, f"{x}t1")); por(out, "Trash", msg("Uber <u@x.test>", EU, "Termos", "Novos termos", 10, f"{x}t2"), r"(\Seen)")
    esperar(lambda: len(lista("entrada")) == 6 and len(lista("enviados")) == 1 and len(lista("lixeira")) == 2)
    print("pronto"); sys.exit()

perdidos = 0
for i in range(25):  # criar logo depois de uma mudança pega a sincronização no meio da lista de pastas
    a("POST", "/sincronizar"); k = a("POST", "/marcadores", {"nome": f"Corrida {i}", "cor": "rosa"})[1]["id"]
    esperar(lambda: any(p["nome"] == f"Corrida {i}" for p in a("GET", "/pastas")[1])); z = next(p for p in a("GET", "/pastas")[1] if p["nome"] == f"Corrida {i}"); perdidos += (z["id"], z["cor"]) != (k, "rosa")
z = {p["nome"]: (p["id"], p["cor"]) for p in a("GET", "/pastas")[1]}
ok("marcador recém-criado mantém a cor e não se perde na sincronização", perdidos == 0 and all(z.get(f"Corrida {i}", ("", ""))[1] == "rosa" for i in range(25)), perdidos)
for i in range(25): a("DELETE", f"/marcadores/{z[f'Corrida {i}'][0]}")

print("Da entrada e entre marcadores")
por(out, "INBOX", msg(FORA, EU, "Obra", "a", 5, f"{x}1"))
por(out, "Sent", msg(EU, FORA, "Re: Obra", "b", 4, f"{x}2", [x + "1"]), r"(\Seen)")
esperar(lambda: (achar("Obra") or {}).get("quantas") == 2); c = achar("Obra")["id"]
d1 = acao("mover", [c], "entrada", M["Obras"])
ok("da entrada para um marcador: sai da entrada e ganha o marcador", onde(x + "1") == ["Obras"] and onde(x + "2") == ["Obras", "Sent"], (onde(x + "1"), onde(x + "2")))
ok("a lista mostra só o marcador novo", not achar("Obra") and chips("Obra", "todos") == ["Obras", "Sent"], chips("Obra", "todos"))
d2 = acao("mover", [c], V["Obras"], M["Backup"])
ok("de um marcador para outro: troca o marcador", onde(x + "1") == ["Backup"] and onde(x + "2") == ["Backup", "Sent"], (onde(x + "1"), onde(x + "2")))
desfazer(d2); ok("desfazer volta ao marcador anterior", onde(x + "1") == ["Obras"] and onde(x + "2") == ["Obras", "Sent"], (onde(x + "1"), onde(x + "2")))
desfazer(d1); ok("desfazer volta à entrada, sem o marcador", onde(x + "1") == ["INBOX"] and onde(x + "2") == ["Sent"], (onde(x + "1"), onde(x + "2")))
acao("marcar", [c], "entrada", M["Backup"]); acao("mover", [c], "entrada", M["Obras"])
ok("os outros marcadores continuam", onde(x + "1") == ["Backup", "Obras"], onde(x + "1"))
acao("mover", [c], V["Obras"], 0)
ok("de um marcador para a entrada: troca, e o outro marcador fica", onde(x + "1") == ["Backup", "INBOX"] and onde(x + "2") == ["Backup", "Sent"], (onde(x + "1"), onde(x + "2")))
d = acao("mover", [c], "entrada", M["Backup"]); ok("mover para um marcador que já tem só tira da entrada", onde(x + "1") == ["Backup"], onde(x + "1"))
desfazer(d); ok("e desfazer devolve à entrada mantendo o marcador", onde(x + "1") == ["Backup", "INBOX"], onde(x + "1"))
d = acao("mover", [c], "entrada", M["Padaria"]); ok("submarcador", "Clientes/Padaria" in onde(x + "1"), onde(x + "1")); desfazer(d)

print("Das listas que só marcam")
por(out, "Sent", msg(EU, FORA, "Você é o cara", "c", 3, f"{x}3"), r"(\Seen)"); esperar(lambda: achar("Você é o cara", "enviados")); e = achar("Você é o cara", "enviados")["id"]
d = acao("entrada", [e], "enviados")
ok("de Enviados para a entrada: aparece nas duas", onde(x + "3") == ["INBOX", "Sent"] and achar("Você é o cara") and "INBOX" in chips("Você é o cara", "enviados"), onde(x + "3"))
desfazer(d); ok("desfazer tira da entrada", onde(x + "3") == ["Sent"] and not achar("Você é o cara"), onde(x + "3"))
acao("mover", [e], "enviados", M["Obras"]); ok("de Enviados para um marcador: continua em Enviados", onde(x + "3") == ["Obras", "Sent"], onde(x + "3"))
acao("arquivar", [c]); acao("entrada", [c], "todos")
ok("conversa com recebidas: a enviada não se repete na entrada", onde(x + "1") == ["Backup", "INBOX"] and "INBOX" not in onde(x + "2"), (onde(x + "1"), onde(x + "2")))

print("Lixeira com marcadores")
acao("marcar", [c], "entrada", M["Obras"])
antes = (onde(x + "1"), onde(x + "2")); d = acao("lixeira", [c])
ok("na lixeira, uma cópia só", onde(x + "1") == ["Trash"] and onde(x + "2") == ["Trash"], (onde(x + "1"), onde(x + "2")))
ok("e a lista mostra os marcadores que ela tinha", chips("Obra", "lixeira") == ["Backup", "Obras", "Trash"], chips("Obra", "lixeira"))
ok("mas ela não aparece nos marcadores", not achar("Obra", V["Obras"]) and not achar("Obra", "todos") and pastas()["Obras"]["total"] == 1)
desfazer(d); ok("desfazer deixa tudo exatamente como estava", (onde(x + "1"), onde(x + "2")) == antes, (antes, onde(x + "1"), onde(x + "2")))
acao("lixeira", [c]); acao("entrada", [c], "lixeira")
ok("mover para a entrada traz os marcadores de volta", onde(x + "1") == ["Backup", "INBOX", "Obras"] and onde(x + "2") == ["Backup", "Obras", "Sent"], (onde(x + "1"), onde(x + "2")))
acao("lixeira", [c]); d = acao("mover", [c], "lixeira", M["Clientes"])
ok("da lixeira para um marcador: não volta à entrada", onde(x + "1") == ["Backup", "Clientes", "Obras"] and "Sent" in onde(x + "2"), (onde(x + "1"), onde(x + "2")))
desfazer(d); ok("desfazer devolve à lixeira, ainda com os marcadores", onde(x + "1") == ["Trash"] and chips("Obra", "lixeira") == ["Backup", "Obras", "Trash"], (onde(x + "1"), chips("Obra", "lixeira")))
acao("entrada", [c], "lixeira"); acao("spam", [c]); ok("no spam os marcadores também aparecem", chips("Obra", "spam") == ["Backup", "Junk", "Obras"], (onde(x + "1"), chips("Obra", "spam")))
acao("nao-spam", [c], "spam"); ok("não é spam devolve os marcadores", onde(x + "1") == ["Backup", "INBOX", "Obras"], onde(x + "1"))
out.select("INBOX"); out.uid("MOVE", procurar(out, "MESSAGE-ID", f"<{x}1@teste.hmail>")[0], "Trash")
esperar(lambda: chips("Obra", "lixeira") == ["Backup", "Obras", "Trash"] and onde(x + "1") == ["Trash"]); ok("excluída no Outlook, também guarda os marcadores", True)
out.select("Trash"); out.uid("MOVE", procurar(out, "MESSAGE-ID", f"<{x}1@teste.hmail>")[0], "Archive"); esperar(lambda: "Archive" in (chips("Obra", "todos") or []))
out.select("Archive"); out.uid("MOVE", procurar(out, "MESSAGE-ID", f"<{x}1@teste.hmail>")[0], "Trash"); esperar(lambda: achar("Obra", "lixeira"))
ok("tirada da lixeira pelo Outlook, os marcadores antigos não voltam do nada", "Obras" not in chips("Obra", "lixeira"), chips("Obra", "lixeira"))
acao("entrada", [c], "lixeira"); out.select("INBOX"); u = procurar(out, "MESSAGE-ID", f"<{x}1@teste.hmail>")[0]; acao("lixeira", [c])
out.select("Trash"); out.uid("COPY", procurar(out, "MESSAGE-ID", f"<{x}1@teste.hmail>")[0], "Clientes"); esperar(lambda: "Clientes" in (chips("Obra", "todos") or []))
acao("entrada", [c], "lixeira"); ok("cópia que outro programa deixou num marcador não é apagada ao restaurar", onde(x + "1") == ["Clientes", "INBOX"], onde(x + "1"))

out.select("INBOX"); out.delete("Backup"); out.create("Backup"); out = imap(EU); esperar(lambda: "Backup" in pastas()); M["Backup"] = pastas()["Backup"]["id"]
d = acao("mover", [c], "entrada", M["Backup"]); ok("marcador apagado e recriado no Outlook aceita mensagens na hora", "Backup" in onde(x + "1"), onde(x + "1")); desfazer(d)
ok("e o desfazer funciona nele", "INBOX" in onde(x + "1") and "Backup" not in onde(x + "1"), onde(x + "1"))

print("Rascunho e exclusão de um marcador lembrado")
por(out, "Drafts", msg(EU, FORA, "Rascunho solto", "d", 2, f"{x}4"), r"(\Draft \Seen)"); esperar(lambda: achar("Rascunho solto", "rascunhos")); r = achar("Rascunho solto", "rascunhos")["id"]
d = acao("lixeira", [r], "rascunhos"); desfazer(d); ok("desfazer a exclusão de um rascunho", onde(x + "4") == ["Drafts"], onde(x + "4"))
acao("lixeira", [r], "rascunhos"); acao("mover", [r], "lixeira", M["Obras"]); ok("rascunho arrastado da lixeira volta a Rascunhos", onde(x + "4") == ["Drafts"], onde(x + "4"))
por(out, "INBOX", msg(FORA, EU, "Some o marcador", "e", 2, f"{x}5")); esperar(lambda: achar("Some o marcador")); k = achar("Some o marcador")["id"]
acao("marcar", [k], "entrada", M["Padaria"]); d = acao("lixeira", [k]); assert a("DELETE", f"/marcadores/{M['Padaria']}")[0] == 200
desfazer(d); ok("marcador removido no meio do caminho não atrapalha o desfazer", onde(x + "5") == ["INBOX"], onde(x + "5"))

print("Excluir definitivamente e esvaziar")
s, r = a("POST", "/acoes", {"conversas": [k], "acao": "definitivo", "visao": "entrada", "marcador": 0}); ok("fora da lixeira é recusado", s == 400 and onde(x + "5") == ["INBOX"], r)
acao("lixeira", [k]); acao("lixeira", [c]); acao("definitivo", [k], "lixeira")
ok("exclui só a escolhida", onde(x + "5") == [] and onde(x + "1") == ["Trash", ] and not achar("Some o marcador", "lixeira") and achar("Obra", "lixeira"), (onde(x + "5"), onde(x + "1")))
ok("depois de excluída, desfazer uma ação antiga não a traz de volta nem dá erro", a("POST", "/acoes/desfazer", {"antes": d})[0] == 200 and onde(x + "5") == [])
b = Api(20001); b.entrar("ana"); t = a("GET", f"/conversas/{c}?visao=lixeira")[1][0]["id"]
ok("ninguém mexe na caixa de outra pessoa pelo desfazer", b("POST", "/acoes/desfazer", {"antes": [{"id": t, "pastas": [M["Obras"]]}]})[0] == 200 and onde(x + "1") == ["Trash"])
for i in range(3): por(out, "Trash", msg(FORA, EU, f"Lixo {i}", "f", 1, f"{x}l{i}"))
por(out, "INBOX", msg(FORA, EU, "Fica", "g", 1, f"{x}6")); esperar(lambda: achar("Lixo 2", "lixeira") and achar("Fica"))
s, r = a("POST", "/esvaziar/lixeira"); out.select("Trash")
ok("esvaziar apaga tudo da lixeira", s == 200 and r["excluidas"] >= 5 and out.uid("SEARCH", None, "ALL")[1][0] in (b"", None) and lista("lixeira") == [], (s, r))
ok("e não toca em mais nada", onde(x + "6") == ["INBOX"] and onde(x + "3") == ["Obras", "Sent"] and onde(x + "4") == ["Drafts"], (onde(x + "6"), onde(x + "3"), onde(x + "4")))
ok("esvaziar de novo não dá erro", a("POST", "/esvaziar/lixeira") == (200, {"excluidas": 0}))

for i in range(3): por(out, "Junk", msg(FORA, EU, f"Golpe {i}", "h", 24 * 90, f"{x}g{i}"))
esperar(lambda: len(lista("spam")) == 3); g = achar("Golpe 0", "spam")["id"]; acao("definitivo", [g], "spam")
ok("no spam também dá para excluir uma só", onde(x + "g0") == [] and onde(x + "g1") == ["Junk"] and len(lista("spam")) == 2)
s, r = a("POST", "/esvaziar/spam"); ok("e excluir todo o spam", r == {"excluidas": 2} and lista("spam") == [] and onde(x + "g1") == [], r)
ok("nenhuma outra pasta pode ser esvaziada", a("POST", "/esvaziar/entrada")[0] == 400 and a("POST", "/esvaziar/marcador:1")[0] == 400 and onde(x + "6") == ["INBOX"])

print(f"\n{sum(rel)} de {len(rel)} passaram"); sys.exit(not all(rel))
