"""Mensagens que vão para o spam ou a lixeira e voltam no ato, por outro programa: nenhuma some.

python3 teste/descarte.py [vezes]    (usa dora@empresa-a.test)"""
import sys, time, uuid
from comum import Api, imap, procurar
from povoar import msg, por

EU, N = "dora@empresa-a.test", int(sys.argv[1]) if sys.argv[1:] else 60
a = Api(20000); assert a.entrar(EU)[0] == 200
o = imap(EU)


def limpar():
    o.select("INBOX")
    for u in procurar(o, "SUBJECT", "Vai e volta"): o.uid("STORE", u, "+FLAGS", r"(\Deleted)")
    o.expunge()


limpar()
for i in range(N):
    mid = uuid.uuid4().hex; por(o, "INBOX", msg("X <x@x.test>", EU, f"Vai e volta {i}", "oi", 1, mid)); o.select("INBOX")
    time.sleep(0.05 * (i % 4)); d = ("Junk", "Trash")[i % 2]
    o.uid("MOVE", procurar(o, "MESSAGE-ID", f"<{mid}@teste.hmail>")[0], d); time.sleep(0.02 * (i % 8))
    o.select(d); o.uid("MOVE", procurar(o, "MESSAGE-ID", f"<{mid}@teste.hmail>")[0], "INBOX")
time.sleep(4); o.select("INBOX"); n = len(procurar(o, "SUBJECT", "Vai e volta")); limpar()
print(("  ok   " if n == N else "  FALHOU ") + f"voltaram {n} de {N}"); sys.exit(n != N)
