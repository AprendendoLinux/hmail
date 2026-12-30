"""Sugestões da pesquisa e pesquisas recentes, pela API. Antes: python3 teste/povoar.py ana"""
import sys
from urllib.parse import quote
from comum import Api, esperar, imap
from povoar import msg, por

falhas = 0
def ok(nome, cond, extra=""):
    global falhas
    falhas += not cond
    print(("  ok     " if cond else "  FALHOU ") + nome, extra if not cond else "")

a, b, fora = Api(20000), Api(20000), Api(20000)
assert a.entrar("ana")[0] == 200
def sug(q, ind=0):
    s, r = a("GET", f"/sugestoes?q={quote(q)}&individual={ind}&fuso=America/Sao_Paulo")
    assert s == 200, (s, r)
    return r
def assuntos(q, ind=0): return [c["assunto"] for c in sug(q, ind)]
def todas(q): return a("GET", f"/conversas?visao=todos&pagina=1&q={quote(q)}")[1]["conversas"]

ok("uma letra já sugere, no máximo 5", len(sug("a")) == 5)
ok("sem repetir conversa", len({c["id"] for c in sug("a")}) == 5)
ok("vazio, operador sem valor e aspas soltas não sugerem nem falham", [sug(q) for q in ["", "de:", '"', "-", "(", "OR"]] == [[]] * 6)
ok("começo de palavra vem antes do meio", assuntos("o")[0].startswith("O"), assuntos("o"))
ok("com e sem acento", assuntos("orc") == assuntos("ORÇ") and "Orçamento do novo site" in assuntos("orc"))
ok("acha por quem mandou", "Contrato assinado" in assuntos("júlio mar"))
ok("o próprio endereço não puxa a mensagem para cima", assuntos("ana")[0] in ("Pauta da reunião de terça", "Orçamento do novo site"), assuntos("ana"))
ok("operador junto com o texto", all(c["anexos"] for c in sug("tem:anexo a")) and sug("tem:anexo a"))
ok("spam e lixeira só se pedir", "Você foi sorteado!!!" not in assuntos("sorteado") and "Você foi sorteado!!!" in assuntos("em:lixeira sorteado"), assuntos("em:lixeira sorteado"))
ok("% e _ são só texto", sug("%") == [] or all("%" in c["assunto"] + c["previa"] for c in sug("%")))
ok("tudo o que é sugerido está nos resultados", all({c["id"] for c in sug(q)} <= {c["id"] for c in todas(q)} for q in ["orc", "júlio", "extrato", "padaria"]))
ok("mensagens avulsas: número da mensagem abre", all(a("GET", f"/conversas/{c['id']}?individual=1")[0] == 200 for c in sug("orc", 1)) and len(sug("orc", 1)) > 1)
ok("sem entrar, nada", fora("GET", "/sugestoes?q=a")[0] == 401 and fora("GET", "/pesquisas")[0] == 401)

antes = a("GET", "/pesquisas")[1]
for t in antes: a("DELETE", "/pesquisas", {"texto": t})
def fazer(t): return a("POST", "/pesquisas", {"texto": t})[0]
for t in ["contrato", "de:julio", "Contrato", "  orçamento   site ", "", "   "]: assert fazer(t) == 200
r = a("GET", "/pesquisas")[1]
ok("recentes: a última primeiro, sem repetir nem guardar vazio", r == ["orçamento site", "Contrato", "de:julio"], r)
a("DELETE", "/pesquisas", {"texto": "Contrato"})
ok("remove uma", a("GET", "/pesquisas")[1] == ["orçamento site", "de:julio"])
for i in range(105): fazer(f"teste {i}")
r = a("GET", "/pesquisas")[1]
ok("guarda as 100 últimas", len(r) == 100 and r[0] == "teste 104" and r[-1] == "teste 5", (len(r), r[:1], r[-1:]))
ok("texto enorme é cortado", fazer("x" * 5000) == 200 and len(a("GET", "/pesquisas")[1][0]) == 300)
assert b.entrar("bruno")[0] == 200
ok("cada conta tem as suas", "teste 104" not in b("GET", "/pesquisas")[1])
for t in a("GET", "/pesquisas")[1]: a("DELETE", "/pesquisas", {"texto": t})
for t in reversed(antes): fazer(t)
# Tipos de anexo e marcadores: um deles tem o nome de uma pasta do sistema; o outro, sinais que a pesquisa usa.
m = imap("ana@empresa-a.test"); NOMES = ["Entrada", "Obra (2026) - A", "Obra (2026) - A/Fotos"]; T = str(int(__import__("time").time()))
def apagar():
    for p in reversed(NOMES): m.delete(f'"{p}"')
apagar()
try:
    for i, (p, arq) in enumerate(zip(NOMES, ("plantas.ZIP", "visita.mp4", "fachada.tar.gz"))):
        m.create(f'"{p}"'); m.subscribe(f'"{p}"'); por(m, p, msg("Obra <obra@fora.test>", "ana@empresa-a.test", f"Obra {T} {i}", "segue", 1 + i, f"obra{i}.{T}", anexos=[(arq, "application/octet-stream", b"x" * 400)]), r"(\Seen)")
    obra = lambda q: sorted(c["assunto"][-1] for c in todas(q) if T in c["assunto"])
    esperar(lambda: len(obra("Obra")) == 3, 40, .5)
    ok("tem:zip e tem:vídeo", obra("tem:zip") == ["0", "2"] and obra("tem:vídeo") == obra("has:video") == ["1"] and obra("tem:anexo") == ["0", "1", "2"], [obra("tem:zip"), obra("tem:vídeo")])
    ok("marcador com nome de pasta do sistema", obra("marcador:entrada") == ["0"], obra("marcador:entrada")); ok("e em:entrada continua sendo a pasta", "0" not in obra("em:entrada"), obra("em:entrada"))
    ok("marcador com parênteses, entre aspas", obra('marcador:"obra-(2026)---a"') == ["1"] and obra('marcador:"obra-(2026)---a-fotos" tem:zip') == ["2"], [obra('marcador:"obra-(2026)---a"'), obra('marcador:"obra-(2026)---a-fotos" tem:zip')])
finally:
    apagar(); m.logout()
print("falhas:", falhas); sys.exit(falhas > 0)
