"""Tarefas e lembretes pela API: python3 teste/tarefas.py [preparar]. Usa bruno; apaga as tarefas e os eventos dele."""
import datetime as D, sys
from agenda import B, FUSO, H, entrar, ev, eventos, limpar, ok, rel

f = lambda t: t.strftime("%Y-%m-%dT%H:%M:%SZ")


def tarefas(a):
    s, r = a("GET", "/tarefas?fuso=" + FUSO); assert s == 200, r; return r


def zerar(a):
    for t in tarefas(a): a("DELETE", f"/tarefas/{t['agenda']}/{t['id']}")


if __name__ == "__main__":
    b, d = entrar(B), entrar(H); limpar(b); zerar(b)
    if "preparar" in sys.argv: sys.exit()
    agora = D.datetime.now(D.timezone.utc).replace(second=0, microsecond=0); hoje = (agora - D.timedelta(hours=3)).date().isoformat()
    try:
        s, t = b("POST", "/tarefas", {"titulo": "Comprar café; e açúcar, já", "notas": "2 kg\nhttps://a.test"}); ok("cria", s == 200 and t["id"], t)
        b("POST", "/tarefas", {"titulo": "Pagar conta", "vence": hoje}); b("POST", "/tarefas", {"titulo": "Ligar", "vence": f(agora + D.timedelta(hours=1)), "fuso": FUSO})
        ts = {x["titulo"]: x for x in tarefas(b)}; x = ts.get("Comprar café; e açúcar, já", {}); ok("lê de volta", len(ts) == 3 and x.get("notas") == "2 kg\nhttps://a.test" and x["vence"] == "" and ts["Pagar conta"]["vence"] == hoje and ts["Ligar"]["vence"] == f(agora + D.timedelta(hours=1)), ts)
        u = f"/tarefas/{x['agenda']}/{x['id']}"; s, r = b("PUT", u, {**x, "feita": True}); y = next(z for z in tarefas(b) if z["id"] == x["id"]); ok("conclui", s == 200 and y["feita"] and y["feitaEm"], (r, y))
        b("PUT", u, {**y, "feita": False, "titulo": "Café", "vence": "2027-05-05"}); y = next(z for z in tarefas(b) if z["id"] == x["id"]); ok("reabre e muda", not y["feita"] and y["titulo"] == "Café" and y["vence"] == "2027-05-05" and not y["feitaEm"], y)
        ok("sem título é recusada", b("POST", "/tarefas", {"titulo": " "})[0] == 400); ok("não vira evento", not eventos(b, hoje, "2027-12-30"))
        ok("a rota de tarefa não apaga um evento", (lambda r: b("DELETE", f"/tarefas/personal/{r[1]['id']}")[0] == 404 and len(eventos(b, "2027-06-01", "2027-06-02")) == 1)(b("POST", "/agenda/eventos", ev("Fica", "2027-06-01"))))
        c = b("GET", "/conversas?visao=todos")[1]["conversas"][0]; s, t = b("POST", "/tarefas", {"titulo": c["assunto"] or "x", "daConversa": c["id"]}); s, r = b("GET", f"/tarefas/conversa/{t['conversa']}"); ok("a tarefa lembra de que conversa veio", s == 200 and r["id"] == c["id"], (t, r, c["id"])); ok("outra pessoa não chega à conversa", d("GET", f"/tarefas/conversa/{t['conversa']}")[1].get("id") != c["id"])

        ini = agora + D.timedelta(minutes=30); b("POST", "/agenda/eventos", {**ev("Consulta", hoje), "inicio": f(ini), "fim": f(ini + D.timedelta(hours=1)), "lembretes": [{"tipo": "aviso", "minutos": 40}, {"tipo": "aviso", "minutos": 10}, {"tipo": "email", "minutos": 60}]})
        ls = b("GET", "/agenda/lembretes?fuso=" + FUSO)[1]; ok("lembretes dos eventos e das tarefas com hora", [((l.get("evento") or l.get("tarefa"))["titulo"], l["quando"]) for l in ls] == [("Consulta", f(ini - D.timedelta(minutes=40))), ("Consulta", f(ini - D.timedelta(minutes=10))), ("Ligar", f(agora + D.timedelta(hours=1)))], ls)
        for t in tarefas(b)[:2]: b("PUT", f"/tarefas/{t['agenda']}/{t['id']}", {**t, "feita": True})
        n = len(tarefas(b)); ok("exclui só as concluídas", b("DELETE", "/tarefas/feitas")[0] == 200 and len(tarefas(b)) == n - 2, n)
        ok("sem entrar, nada", __import__("comum").Api()("GET", "/tarefas")[0] == 401)
    finally:
        zerar(b); limpar(b)
    print(f"{sum(rel)}/{len(rel)} ok"); sys.exit(not all(rel))
