"""Tarefas e lembretes pela API: python3 teste/tarefas.py [preparar]. Usa bruno; apaga as tarefas e os eventos dele."""
import datetime as D, sys
from agenda import B, FUSO, H, entrar, ev, eventos, limpar, ok, rel

f = lambda t: t.strftime("%Y-%m-%dT%H:%M:%SZ")


def tarefas(a):
    s, r = a("GET", "/tarefas?fuso=" + FUSO); assert s == 200, r; return r


def listas(a): return [x for x in a("GET", "/tarefas/listas")[1] if x["lista"]]


def zerar(a):
    for l in listas(a): a("DELETE", "/tarefas/listas/" + l["id"])
    for t in sorted(tarefas(a), key=lambda t: t["mae"], reverse=True): a("DELETE", f"/tarefas/{t['agenda']}/{t['id']}")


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

        # listas, partes, estrela, ordem e repetição
        s, r = b("POST", "/tarefas/listas", {"nome": " Obra  da casa "}); l = r["id"]; ok("cria uma lista", s == 200 and [x["nome"] for x in listas(b)] == ["Obra da casa"], r)
        ok("sem nome é recusada", b("POST", "/tarefas/listas", {"nome": " "})[0] == 400); b("PUT", "/tarefas/listas/" + l, {"nome": "Obra"}); ok("muda o nome", [x["nome"] for x in listas(b)] == ["Obra"])
        ok("a agenda principal não é uma lista que se exclui", b("DELETE", "/tarefas/listas/personal")[0] == 404 and b("PUT", "/tarefas/listas/personal", {"nome": "x"})[0] == 404); ok("outra pessoa não mexe nela", d("DELETE", "/tarefas/listas/" + l)[0] >= 400 and len(listas(b)) == 1)
        uma = lambda n: next(z for z in tarefas(b) if z["titulo"] == n); por = lambda z, **m: b("PUT", f"/tarefas/{z['agenda']}/{z['id']}?fuso={FUSO}", {**z, **m})
        m = b("POST", "/tarefas", {"titulo": "Pintar", "estrela": True})[1]; b("POST", "/tarefas", {"titulo": "Comprar tinta", "mae": m["uid"]}); b("POST", "/tarefas", {"titulo": "Lixar", "mae": m["uid"], "ordem": 5}); z = uma("Lixar"); ok("parte, estrela e ordem voltam", z["mae"] == m["uid"] and z["ordem"] == 5 and uma("Pintar")["estrela"] and uma("Pintar")["ordem"] > 1e12, z)
        s, r = por(uma("Pintar"), agenda=l, estrela=False); ok("muda de lista com as partes", s == 200 and all(uma(n)["agenda"] == l for n in ("Pintar", "Comprar tinta", "Lixar")) and uma("Lixar")["mae"] == m["uid"] and not uma("Pintar")["estrela"], (r, tarefas(b)))
        por(uma("Pintar"), feita=True); ok("concluir a tarefa conclui as partes", all(uma(n)["feita"] for n in ("Pintar", "Comprar tinta", "Lixar"))); por(uma("Lixar"), feita=False); b("DELETE", "/tarefas/feitas?agenda=personal"); ok("excluir as concluídas de uma lista não toca nas outras", uma("Pintar")["feita"]); b("DELETE", "/tarefas/feitas?agenda=" + l); ok("e deixa a parte aberta", [z["titulo"] for z in tarefas(b) if z["agenda"] == l] == ["Lixar"])
        b("POST", "/tarefas", {"titulo": "Mãe", "agenda": l}); b("POST", "/tarefas", {"titulo": "Filha", "agenda": l, "mae": uma("Mãe")["uid"]}); z = uma("Mãe"); b("DELETE", f"/tarefas/{l}/{z['id']}"); ok("excluir leva as partes", not [z for z in tarefas(b) if z["titulo"] in ("Mãe", "Filha")])
        s, r = b("POST", "/tarefas", {"titulo": "Regar", "vence": hoje, "repete": "FREQ=DAILY;COUNT=3"}); z = uma("Regar"); ok("repete", s == 200 and z["repete"] == "FREQ=DAILY;COUNT=3" and len(z["proximas"]) == 2, z); s, r = por(z, feita=True); z = [x for x in tarefas(b) if x["titulo"] == "Regar"]; dia = lambda n: (D.date.fromisoformat(hoje) + D.timedelta(days=n)).isoformat()
        ok("concluir passa para a próxima data e guarda a feita", s == 200 and [(x["vence"], x["feita"], x["repete"]) for x in z] == [(dia(1), False, "FREQ=DAILY;COUNT=2"), (hoje, True, "")] and r["copia"]["id"] == z[1]["id"], (r, z)); ok("repetição que não existe é recusada", por(z[0], repete="FREQ=XYZ")[0] == 400)
        h = b("POST", "/tarefas", {"titulo": "Com hora", "vence": f(agora + D.timedelta(days=2)), "fuso": FUSO, "repete": "FREQ=WEEKLY"})[1]; ok("com hora, a mesma hora na outra semana", uma("Com hora")["proximas"][0] == f(agora + D.timedelta(days=9)), uma("Com hora"))
        s, r = b("DELETE", "/tarefas/listas/" + l); ok("exclui a lista com o que há nela", s == 200 and not listas(b) and not [z for z in tarefas(b) if z["agenda"] == l], r)
        for z in tarefas(b):
            if z["titulo"] in ("Regar", "Com hora"): b("DELETE", f"/tarefas/{z['agenda']}/{z['id']}")

        ini = agora + D.timedelta(minutes=30); b("POST", "/agenda/eventos", {**ev("Consulta", hoje), "inicio": f(ini), "fim": f(ini + D.timedelta(hours=1)), "lembretes": [{"tipo": "aviso", "minutos": 40}, {"tipo": "aviso", "minutos": 10}, {"tipo": "email", "minutos": 60}]})
        ls = b("GET", "/agenda/lembretes?fuso=" + FUSO)[1]; ok("lembretes dos eventos e das tarefas com hora", [((l.get("evento") or l.get("tarefa"))["titulo"], l["quando"]) for l in ls if l.get("evento") or "T" in l["tarefa"]["vence"]] == [("Consulta", f(ini - D.timedelta(minutes=40))), ("Consulta", f(ini - D.timedelta(minutes=10))), ("Ligar", f(agora + D.timedelta(hours=1)))], ls)
        amanha = (agora - D.timedelta(hours=3) + D.timedelta(days=1)).date().isoformat(); t = b("POST", "/tarefas", {"titulo": "Entregar", "prazo": amanha})[1]; q = D.datetime.fromisoformat(amanha + "T12:00:00+00:00"); l = [l for l in b("GET", "/agenda/lembretes?fuso=" + FUSO)[1] if (l.get("tarefa") or {}).get("titulo") == "Entregar"]
        ok("o prazo volta e é lembrado às 9h", next(z for z in tarefas(b) if z["id"] == t["id"])["prazo"] == amanha and (l and l[0]["quando"] == f(q) and l[0]["prazo"] or q > agora + D.timedelta(hours=25)), l); b("DELETE", f"/tarefas/{t['agenda']}/{t['id']}")
        for t in tarefas(b)[:2]: b("PUT", f"/tarefas/{t['agenda']}/{t['id']}", {**t, "feita": True})
        n = len(tarefas(b)); ok("exclui só as concluídas", b("DELETE", "/tarefas/feitas")[0] == 200 and len(tarefas(b)) == n - 2, n)
        ok("sem entrar, nada", __import__("comum").Api()("GET", "/tarefas")[0] == 401)
    finally:
        zerar(b); limpar(b)
    print(f"{sum(rel)}/{len(rel)} ok"); sys.exit(not all(rel))
