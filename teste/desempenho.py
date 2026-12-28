"""Mede a primeira sincronização e as consultas na caixa de carga."""
import time
from comum import Api, esperar
a = Api(20000)
t = time.time(); assert a.entrar("carga")[0] == 200; print(f"login {time.time()-t:.2f}s")
def tot(): return sum(p["total"] for p in a("GET", "/pastas")[1])
print(f"primeiras conversas visíveis em {esperar(lambda: a('GET', '/conversas?visao=entrada&pagina=1')[1]['total'] > 0, 30, .05):.2f}s")
print(f"tudo sincronizado em {esperar(lambda: tot() >= 1600, 60, .3):.1f}s")
for c in ["/pastas", "/conversas?visao=entrada&pagina=1", "/conversas?visao=entrada&pagina=30", "/conversas?visao=todos&pagina=1", "/conversas?visao=todos&q=assunto%20777&pagina=1"]:
    ts = []
    for _ in range(5):
        t = time.time(); r = a("GET", c); ts.append(time.time() - t); assert r[0] == 200
    print(f"{sorted(ts)[2]*1000:6.0f} ms  {c}")
