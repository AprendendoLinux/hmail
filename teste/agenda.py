"""Agenda pela API, contra o SOGo do mailcow de teste: python3 teste/agenda.py [preparar]

Usa bruno (dono) e dora (colega convidada). Apaga as agendas extras e os eventos dessas duas contas."""
import datetime as D, sys, time, uuid
from comum import Api, esperar, imap

B, H, FORA, FUSO = "bruno@empresa-a.test", "dora@empresa-a.test", "convidado@fora.test", "America/Sao_Paulo"
rel = []


def ok(nome, cond, extra=""):
    rel.append(bool(cond)); print(("  ok   " if cond else "  FALHOU ") + nome, "" if cond else extra, flush=True)


def entrar(u):
    a = Api(); s, _ = a.entrar(u); assert s == 200, (u, s); return a


def eventos(a, de="2027-01-01", ate="2027-12-31", so=None):
    q = "".join("&agenda=" + x["id"] for x in a("GET", "/agendas")[1] if not so or x["id"] == so)
    s, r = a("GET", f"/agenda/eventos?de={de}&ate={ate}&fuso={FUSO}{q}"); assert s == 200, r; return r["eventos"]


def limpar(a):
    for x in a("GET", "/agendas")[1]:
        if x["id"] != "personal" and not x["alheia"]: a("DELETE", "/agendas/" + x["id"])
    for de, ate in (("2026-01-01", "2027-01-31"), ("2027-01-01", "2027-12-31")):
        for e in {e["id"]: e for e in eventos(a, de, ate)}.values(): a("DELETE", f"/agenda/eventos/{e['agenda']}/{e['id']}?escopo=todas")


def ev(titulo, dia, ini="13:00", fim="14:00", **m):
    return {"agenda": "personal", "titulo": titulo, "inicio": f"{dia}T{ini}:00Z", "fim": f"{dia}T{fim}:00Z", "fuso": FUSO, "lembretes": [], "convidados": [], **m}


def onde(e, escopo="todas", inst=None):
    return f"/agenda/eventos/{e['agenda']}/{e['id']}?escopo={escopo}&fuso={FUSO}&instancia={e.get('instancia', '') if inst is None else inst}"


def assuntos(caixa, marca):
    m = imap(caixa); r = []
    for f in ("INBOX", "Junk"):
        if m.select(f, True)[0] == "OK": r += m.search(None, "SUBJECT", f'"{marca}"')[1][0].split()
    return r


if __name__ == "__main__":
    b, d = entrar(B), entrar(H); limpar(b); limpar(d)
    if "preparar" in sys.argv: sys.exit()
    marca = uuid.uuid4().hex[:6]
    try:
        s, ags = b("GET", "/agendas"); ok("a agenda principal aparece e grava", s == 200 and ags[0]["id"] == "personal" and ags[0]["grava"] and not ags[0]["alheia"], ags)
        s, r = b("POST", "/agendas", {"nome": "Obra & Reforma <1>", "cor": "#33b679"}); nova = r.get("id"); ags = b("GET", "/agendas")[1]
        x = next((a for a in ags if a["id"] == nova), {}); ok("cria agenda com nome e cor", x.get("nome") == "Obra & Reforma <1>" and x.get("cor") == "#33b679", ags)
        b("PUT", "/agendas/" + nova, {"nome": "", "cor": "#8e24aa"}); x = next(a for a in b("GET", "/agendas")[1] if a["id"] == nova); ok("mudar só a cor conserva o nome", x["cor"] == "#8e24aa" and x["nome"] == "Obra & Reforma <1>", x)
        ok("cor e nome ruins são recusados", b("POST", "/agendas", {"nome": "", "cor": "#33b679"})[0] == 400 and b("POST", "/agendas", {"nome": "x", "cor": "red"})[0] == 400)
        ok("a principal não se apaga", b("DELETE", "/agendas/personal")[0] == 400)

        s, r = b("POST", "/agenda/eventos", ev("Dentista, às 10; é \"hoje\"", "2027-03-10", local="Rua A, 10", descricao="linha 1\nlinha 2", link="https://sala.test/abc", cor="tomate", privado=True, lembretes=[{"tipo": "aviso", "minutos": 10}, {"tipo": "email", "minutos": 1440}]))
        es = eventos(b); e = es[0] if es else {}
        ok("cria e lê de volta tudo", s == 200 and len(es) == 1 and e["titulo"] == "Dentista, às 10; é \"hoje\"" and e["inicio"] == "2027-03-10T13:00:00Z" and e["local"] == "Rua A, 10" and e["descricao"] == "linha 1\nlinha 2" and e["link"] == "https://sala.test/abc" and e["cor"] == "tomate" and e["privado"] and len(e["lembretes"]) == 2 and e["meu"], e)
        s, r = b("PUT", onde(e), {**e, "titulo": "Dentista", "inicio": "2027-03-10T15:00:00Z", "fim": "2027-03-10T16:00:00Z"}); e = eventos(b)[0]; ok("muda título e hora", s == 200 and e["titulo"] == "Dentista" and e["inicio"].startswith("2027-03-10T15") and e["local"] == "Rua A, 10", (r, e))
        s, r = b("PUT", onde(e), {**e, "agenda": nova}); es = eventos(b); ok("muda de agenda sem duplicar", s == 200 and len(es) == 1 and es[0]["agenda"] == nova, (r, es)); e = es[0]
        ok("fim antes do início é recusado", b("PUT", onde(e), {**e, "fim": "2027-03-10T14:00:00Z"})[0] == 400)
        ok("exclui", b("DELETE", onde(e))[0] == 200 and not eventos(b))
        ok("excluir de novo diz que não existe", b("DELETE", onde(e))[0] == 404)

        b("POST", "/agenda/eventos", {**ev("Férias", ""), "diaInteiro": True, "inicio": "2027-07-01", "fim": "2027-07-11", "livre": True}); e = eventos(b)[0]
        ok("dia inteiro de vários dias", e["diaInteiro"] and e["inicio"] == "2027-07-01" and e["fim"] == "2027-07-11" and e["livre"], e); ok("aparece no meio do período", len(eventos(b, "2027-07-05", "2027-07-06")) == 1); b("DELETE", onde(e))

        semana = lambda: [(e["inicio"][:16], e["titulo"]) for e in eventos(b, "2027-03-01", "2027-04-01")]
        b("POST", "/agenda/eventos", ev("Reunião", "2027-03-01", repete="FREQ=WEEKLY;BYDAY=MO;COUNT=5")); es = eventos(b, "2027-03-01", "2027-04-10"); ok("repete toda segunda", [e["inicio"][:10] for e in es] == ["2027-03-01", "2027-03-08", "2027-03-15", "2027-03-22", "2027-03-29"], es)
        e = es[1]; s, r = b("PUT", onde(e, "esta"), {**e, "titulo": "Reunião especial", "inicio": "2027-03-09T18:00:00Z", "fim": "2027-03-09T19:00:00Z"}); ok("muda só uma", s == 200 and ("2027-03-09T18:00", "Reunião especial") in semana() and len(semana()) == 5, (r, semana()))
        e = next(e for e in eventos(b, "2027-03-01", "2027-04-01") if e["inicio"][:10] == "2027-03-15"); s, r = b("DELETE", onde(e, "esta")); ok("exclui só uma", s == 200 and len(semana()) == 4 and not any(x[0][:10] == "2027-03-15" for x in semana()), (r, semana()))
        e = next(e for e in eventos(b, "2027-03-01", "2027-04-01") if e["inicio"][:10] == "2027-03-22"); s, r = b("PUT", onde(e, "seguintes"), {**e, "titulo": "Reunião nova", "inicio": "2027-03-22T14:00:00Z", "fim": "2027-03-22T15:00:00Z"})
        ok("muda esta e as seguintes", s == 200 and [x for x in semana() if x[1] == "Reunião nova"] == [("2027-03-22T14:00", "Reunião nova"), ("2027-03-29T14:00", "Reunião nova")] and len(semana()) == 4, (r, semana()))
        e = next(e for e in eventos(b, "2027-03-01", "2027-04-01") if e["titulo"] == "Reunião nova"); b("DELETE", onde(e)); ok("exclui a série toda", len(semana()) == 2, semana())
        for e in {x["id"]: x for x in eventos(b)}.values(): b("DELETE", onde(e))

        cs = [{"nome": "Dora", "email": H, "opcional": True}, {"nome": "Rita", "email": FORA}]
        s, r = b("POST", "/agenda/eventos", ev("Convite " + marca, "2027-05-05", convidados=cs)); e = eventos(b)[0]
        ok("convidados e organizador", {c["email"]: (c["organizador"], c["opcional"]) for c in e["convidados"]} == {B: (True, False), H: (False, True), FORA: (False, False)}, e["convidados"])
        time.sleep(3); na = eventos(d); ok("aparece na agenda da colega, esperando resposta", len(na) == 1 and not na[0]["meu"] and na[0]["resposta"] == "pendente", na)
        ok("o SOGo não manda e-mail próprio", not assuntos(H, marca) and not assuntos(B, marca), assuntos(H, marca))
        s, r = d("PUT", onde(na[0]), {**na[0], "titulo": "Invadido"}); ok("quem é convidado não muda o evento", eventos(b)[0]["titulo"].startswith("Convite") and eventos(d)[0]["titulo"].startswith("Convite"), (s, r))
        b("DELETE", onde(e)); time.sleep(2); ok("ao excluir, sai da agenda da colega", not eventos(d), eventos(d))
        ok("período longo demais é recusado", b("GET", "/agenda/eventos?de=2020-01-01&ate=2027-01-01&agenda=personal")[0] == 400)
        ok("nome de agenda malicioso não escapa", b("GET", "/agenda/eventos?de=2027-01-01&ate=2027-01-02&agenda=..%2F..%2F" + H)[1].get("eventos") in ([], None) and b("DELETE", "/agendas/..%2Fpersonal")[0] == 404)
        ok("sem entrar, nada", Api()("GET", "/agendas")[0] == 401)
        ok("exclui a agenda", b("DELETE", "/agendas/" + nova)[0] == 200 and len(b("GET", "/agendas")[1]) == 1)
    finally:
        limpar(b); limpar(d)
    print(f"{sum(rel)}/{len(rel)} ok"); sys.exit(not all(rel))
