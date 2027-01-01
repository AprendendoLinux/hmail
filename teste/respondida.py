"""A seta das mensagens respondidas e encaminhadas, na lista sem conversas.

python3 teste/respondida.py antes    (com a versão anterior no ar: deixa uma já respondida)
python3 teste/respondida.py          (usa as caixas dora e bruno@empresa-a.test; prepara a tela para respondida.mjs)"""
import sys, time, uuid
from comum import Api, esperar, imap, procurar
from povoar import msg, por

EU, falhas = "dora@empresa-a.test", 0


def ok(nome, cond, extra=""):
    global falhas; falhas += not cond
    print(("  ok   " if cond else "  FALHOU ") + nome, extra, flush=True)


a = Api(20000); assert a.entrar(EU)[0] == 200
out = imap(EU); out.select("INBOX")
lista = lambda t, visao="entrada", ind=1: next((c for c in a("GET", f"/conversas?visao={visao}&por=100&individual={ind}")[1]["conversas"] if c["assunto"] == t), None)
setas = lambda t, *r: (lambda c: (c.get("respondida", False), c.get("encaminhada", False)))(lista(t, *r))
def chega(t, mid=None):
    mid = mid or uuid.uuid4().hex; por(out, "INBOX", msg("Bruno Lima <bruno@empresa-a.test>", EU, t, "Podemos fechar na sexta?", 1, mid)); esperar(lambda: lista(t)); return mid
def sinal(mid, f, liga="+"): out.select("INBOX"); out.uid("STORE", procurar(out, "MESSAGE-ID", f"<{mid}@teste.hmail>")[0], liga + "FLAGS", f"({f})")

if sys.argv[1:] == ["antes"]:
    mid = chega("Antiga já respondida"); sinal(mid, r"\Answered"); time.sleep(4)
    a("GET", "/conversas?visao=entrada"); print("pronta:", lista("Antiga já respondida")["assunto"]); sys.exit()

s, prefs = a("GET", "/eu"); a("PUT", "/preferencias", {"desfazer": 0, "agrupar": True})
if lista("Antiga já respondida"): ok("respondida antes da atualização ganha a seta", esperar(lambda: setas("Antiga já respondida") == (True, False)) is not None)
velhas = [u for t in ("Responder", "Todos", "Encaminhar", "As duas", "Outro programa", "rascunho", "Intacta") for u in procurar(out, "SUBJECT", f'"{t}"')]  # da última vez
if velhas: out.uid("STORE", b",".join(velhas).decode() if isinstance(velhas[0], bytes) else ",".join(velhas), "+FLAGS", r"(\Deleted)"); out.expunge()
U = uuid.uuid4().hex[:6]
for t in ("Responder", "Todos", "Encaminhar", "As duas", "Outro programa", "Só rascunho", "Intacta"): globals()["m_" + t.split()[0]] = chega(f"{t} {U}")
num = lambda t: a("GET", f"/conversas/{lista(f'{t} {U}')['id']}?visao=entrada&individual=1")[1][0]["id"]
def manda(t, modo):
    s, c = a("POST", "/compor", {"modo": modo, "mensagem": num(t)}); assert s == 200, c
    if modo == "encaminhar": c["para"] = [{"nome": "", "email": "bruno@empresa-a.test"}]
    c["html"] = "<div>Fechado!</div>" + c.get("html", ""); s, r = a("POST", "/enviar", c); assert s == 200, r
ok("sem resposta, sem seta", setas(f"Intacta {U}") == (False, False))
manda("Responder", "responder"); ok("responder liga a seta", esperar(lambda: setas(f"Responder {U}") == (True, False)) is not None)
manda("Todos", "responder-todos"); ok("responder a todos também", esperar(lambda: setas(f"Todos {U}") == (True, False)) is not None)
manda("Encaminhar", "encaminhar"); ok("encaminhar liga a outra seta", esperar(lambda: setas(f"Encaminhar {U}") == (False, True)) is not None)
manda("As duas", "responder"); esperar(lambda: setas(f"As duas {U}")[0]); manda("As duas", "encaminhar"); ok("respondida e encaminhada: as duas", esperar(lambda: setas(f"As duas {U}") == (True, True)) is not None)
sinal(m_Outro, r"\Answered"); ok("resposta dada em outro programa aparece", True, f"{esperar(lambda: setas(f'Outro programa {U}') == (True, False)):.2f}s")
s, c = a("POST", "/compor", {"modo": "responder", "mensagem": num("Só rascunho")}); c["html"] = "<div>ainda não</div>"; s, r = a("PUT", "/rascunho", c); time.sleep(3)
ok("rascunho de resposta não liga", s == 200 and setas(f"Só rascunho {U}") == (False, False), s)
ok("o Outlook e o celular também veem", all(b"Answered" in out.uid("FETCH", procurar(out, "MESSAGE-ID", f"<{m}@teste.hmail>")[0], "(FLAGS)")[1][0] for m in (m_Responder, m_Todos)) if out.select("INBOX") else 0)
i = lista(f"Responder {U}")["id"]
a("POST", "/acoes", {"conversas": [i], "individual": True, "acao": "arquivar", "visao": "entrada", "marcador": 0}); ok("arquivada, continua com a seta", setas(f"Responder {U}", "todos") == (True, False))
time.sleep(3); ok("e depois da sincronização", setas(f"Responder {U}", "todos") == (True, False))
a("POST", "/acoes", {"conversas": [i], "individual": True, "acao": "entrada", "visao": "todos", "marcador": 0})
c = lista(f"Responder {U}", "entrada", 0); ok("agrupada em conversa, sem seta", "respondida" not in c and c["quantas"] == 2)
manda("Intacta", "responder"); r = esperar(lambda: any(x["assunto"] == f"Re: Intacta {U}" for x in a("GET", "/conversas?visao=enviados&individual=1")[1]["conversas"])); ok("a minha resposta, em Enviados, não tem seta", setas(f"Re: Intacta {U}", "enviados") == (False, False))
a("PUT", "/preferencias", {"desfazer": prefs["preferencias"]["desfazer"], "agrupar": False})
print(f"falhas: {falhas}"); sys.exit(falhas > 0)
