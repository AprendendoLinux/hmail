"""Onde cada marcador aparece: menu lateral, lista de mensagens e outros programas (inscrição IMAP). Usa dora."""
import sys, time
from comum import Api, esperar, imap

falhas = 0
def ok(nome, cond, extra=""):
    global falhas
    falhas += not cond
    print(("  ok     " if cond else "  FALHOU ") + nome, extra if not cond else "", flush=True)
C, T = "dora@empresa-a.test", "Mt" + str(int(time.time()))
a, m = Api(), imap(C); assert a.entrar("dora")[0] == 200
inscritas = lambda: {x.decode().split('"/" ', 1)[1].strip('"') for x in m.lsub()[1] if x}
pasta = lambda nome: next((p for p in a("GET", "/pastas")[1] if p["nome"] == nome), None)
mudar = lambda i, **k: a("PATCH", f"/marcadores/{i}", k)[0]
padrao = a("GET", "/eu")[1]["preferencias"]["lista"]
try:
    i = a("POST", "/marcadores", {"nome": T, "pai": 0, "cor": ""})[1]["id"]; f = a("POST", "/marcadores", {"nome": "Sub", "pai": i, "cor": "azul"})[1]["id"]
    p = pasta(T); ok("um marcador novo aparece em tudo", (p["naLista"], p["nasMensagens"], p["noImap"]) == ("mostrar", True, True), p)
    ok("e nos outros programas", {T, T + "/Sub"} <= inscritas())
    ok("muda uma coisa sem mexer nas outras", mudar(i, naLista="naolidas") == 200 and mudar(i, nasMensagens=False) == 200 and (lambda p: (p["naLista"], p["nasMensagens"], p["noImap"]))(pasta(T)) == ("naolidas", False, True), pasta(T))
    ok("sai dos outros programas", mudar(i, noImap=False) == 200 and T not in inscritas() and T + "/Sub" in inscritas(), inscritas())
    a("POST", "/sincronizar"); time.sleep(2); ok("a sincronização mantém as escolhas", (lambda p: (p["naLista"], p["nasMensagens"], p["noImap"]))(pasta(T)) == ("naolidas", False, False), pasta(T))
    ok("mudar o nome mantém as escolhas", mudar(i, nome=T + "b") == 200 and T + "b" not in inscritas() and T + "b/Sub" in inscritas(), inscritas())
    a("POST", "/sincronizar"); time.sleep(2); p = pasta(T + "b"); ok("também depois de sincronizar", (p["naLista"], p["nasMensagens"], p["noImap"]) == ("naolidas", False, False), p)
    m.subscribe(T + "b"); a("POST", "/sincronizar"); ok("inscrita por outro programa, a caixinha acompanha", esperar(lambda: pasta(T + "b")["noImap"]))
    ok("volta aos outros programas", mudar(i, noImap=False) == 200 and mudar(i, noImap=True) == 200 and T + "b" in inscritas())
    ok("valor errado é recusado", mudar(i, naLista="talvez") == 400)
    ent = next(p for p in a("GET", "/pastas")[1] if p["papel"] == "entrada"); ok("a entrada não some dos outros programas", mudar(ent["id"], noImap=False) == 400 and mudar(ent["id"], naLista="ocultar") == 400)
    b = Api(); b.entrar("bruno"); ok("ninguém muda o marcador de outra pessoa", b("PATCH", f"/marcadores/{i}", {"naLista": "ocultar"})[0] == 400 and pasta(T + "b")["naLista"] == "naolidas")
    ok("itens do sistema: grava um", a("PUT", "/preferencias", {"lista": {**padrao, "spam": "mostrar"}})[0] == 200 and a("GET", "/eu")[1]["preferencias"]["lista"] == {**padrao, "spam": "mostrar"})
    ok("itens do sistema: recusa o que não existe", [a("PUT", "/preferencias", {"lista": x})[0] for x in ({"entrada": "ocultar"}, {"spam": "nunca"}, {"xis": "mostrar"})] == [400] * 3)
finally:
    a("PUT", "/preferencias", {"lista": padrao})
    for p in a("GET", "/pastas")[1]:
        if p["nome"] in (T, T + "b"): a("DELETE", f"/marcadores/{p['id']}")
    ok("apagar tira a inscrição", not [x for x in inscritas() if T in x], inscritas())
print("falhas:", falhas); sys.exit(falhas > 0)
