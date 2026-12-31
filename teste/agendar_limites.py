"""Agendamento: dois visitantes no mesmo horário, limite por dia, folga e troca do dono do evento.
python3 teste/agendar_limites.py, com o hmail-dev recém-iniciado. Usa hugo (dono) e igor, hilda, dora (visitantes)."""
import datetime as D, re, sys
from concurrent.futures import ThreadPoolExecutor
from agenda import entrar, eventos, limpar, ok, onde, rel
from agendar import cartas, hoje, pagina, parte, utc, zerar
from comum import Api

DONO = "hugo@empresa-b.test"

if __name__ == "__main__":
    b = Api(20001)
    s, r = b.entrar(DONO); assert s == 200, (s, r)
    v = Api(); zerar(b); limpar(b)
    try:
        s, p = b("POST", "/agendamentos", pagina(minutos=60, folga=30, porDia=1, semana=[[{"de": 540, "ate": 780}] for _ in range(7)])); u = p["endereco"].rsplit("/", 1)[1]; d1, d2 = hoje + D.timedelta(days=5), hoje + D.timedelta(days=6)
        hs = v("GET", "/agendar/" + u)[1]["horarios"]; ok("a folga entra no passo", [h for h in hs if h[:10] == d1.isoformat()] == [utc(d1, 9), utc(d1, 10, 30), utc(d1, 12)], hs[:5])
        def pedir(q, inicio):
            s, r = v("POST", "/agendar/" + u, {"inicio": inicio, "nome": q.title(), "email": f"{q}@empresa-a.test", "fuso": "America/Sao_Paulo"}); assert s == 200, r
            c = cartas(f"{q}@empresa-a.test", "Código"); m = re.search(r"\b(\d{4}) (\d{4})\b", parte(c[-1][1], "text/plain")); return {"pedido": r["pedido"], "codigo": m[1] + m[2]}
        x, y = pedir("igor", utc(d1, 9)), pedir("hilda", utc(d1, 9))
        with ThreadPoolExecutor(4) as f: rs = [s for s, _ in f.map(lambda e: v("POST", f"/agendar/{u}/confirmar", e), [x, y, x, y])]
        ag = next(a["id"] for a in b("GET", "/agendas")[1] if a["nome"] == "Agendamentos"); es = eventos(b, d1, d2, ag); ok("dois ao mesmo tempo: só um leva o horário", sorted(rs) == [200, 400, 400, 400] and len(es) == 1, (rs, len(es)))
        ok("com um por dia, o dia sai da lista", not [h for h in v("GET", "/agendar/" + u)[1]["horarios"] if h[:10] == d1.isoformat()] and v("POST", "/agendar/" + u, {"inicio": utc(d1, 12), "nome": "X", "email": "dora@empresa-a.test"})[0] == 400)
        b("DELETE", onde(es[0])); import time; time.sleep(31); ok("apagado pela pessoa, o dia volta", utc(d1, 9) in v("GET", "/agendar/" + u)[1]["horarios"])
        s, r = zip(*[v("POST", "/agendar/" + u, {"inicio": utc(d2, 9), "nome": "X", "email": "igor@empresa-a.test"}) for _ in range(6)]); ok("limite de códigos por endereço", s[-1] == 429 and s[0] == 200, s)
    finally:
        zerar(b); limpar(b)
    print(f"{sum(rel)}/{len(rel)} ok"); sys.exit(not all(rel))
