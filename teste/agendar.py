"""Páginas de agendamento pela API: python3 teste/agendar.py [preparar]

bruno tem a página; quem marca é dora, sem entrar na conta dela. Reinicie o hmail-dev antes de repetir: há limites
por hora. Apaga as páginas, as agendas extras e os eventos dos dois."""
import datetime as D, email, re, sys, uuid
from email.header import decode_header, make_header
from agenda import B, FUSO, H, entrar, ev, eventos, limpar, ok, rel
from comum import Api, esperar, imap

marca = uuid.uuid4().hex[:6]
hoje = D.datetime.now(D.timezone(D.timedelta(hours=-3))).date()


def pagina(**m):
    return {"titulo": f"Conversa {marca}", "descricao": "Traga suas dúvidas.", "local": "", "link": "https://sala.test/xyz", "minutos": 30, "folga": 0, "antecedencia": 0, "dias": 30, "porDia": 0, "fuso": FUSO, "ativa": True,
            "semana": [[{"de": 540, "ate": 720}] for _ in range(7)], **m}


def zerar(a):
    for p in a("GET", "/agendamentos")[1]: a("DELETE", f"/agendamentos/{p['id']}")


def cartas(caixa, trecho, n=1):
    """Os e-mails de hoje com o trecho no assunto, do mais velho ao mais novo."""
    r = []
    def f():
        m = imap(caixa); r.clear()
        for pasta in ("INBOX", "Junk"):
            if m.select(pasta, True)[0] != "OK": continue
            for i in m.search(None, "SINCE", D.date.today().strftime("%d-%b-%Y"))[1][0].split()[-25:]:
                g = email.message_from_bytes(m.fetch(i, "(BODY.PEEK[])")[1][0][1]); s = str(make_header(decode_header(g["Subject"] or "")))
                if trecho in s and marca in s: r.append((s, g))
        m.logout(); return len(r) >= n
    try: esperar(f, 20, 1)
    except AssertionError: pass
    return r


parte = lambda g, tipo: next((p.get_payload(decode=True).decode().replace("\r\n ", "") for p in g.walk() if p.get_content_type() == tipo), "")
utc = lambda dia, h, m=0: (D.datetime.combine(dia, D.time(h, m)) + D.timedelta(hours=3)).strftime("%Y-%m-%dT%H:%M:%SZ")

if __name__ == "__main__":
    b, d, v = entrar(B), entrar(H), Api(); zerar(b); limpar(b); limpar(d)
    if "preparar" in sys.argv: sys.exit()
    d1, d2 = hoje + D.timedelta(days=3), hoje + D.timedelta(days=4)
    try:
        ok("página com horário impossível é recusada", b("POST", "/agendamentos", pagina(minutos=300))[0] == 400 and b("POST", "/agendamentos", pagina(link="javascript:x"))[0] == 400)
        s, p = b("POST", "/agendamentos", pagina()); u = p["endereco"].rsplit("/", 1)[1]; ok("cria a página", s == 200 and "/agendar/" in p["endereco"] and p["ativa"], p)
        ag = [x for x in b("GET", "/agendas")[1] if x["nome"] == "Agendamentos"]; ok("nasce a agenda Agendamentos, uma só", len(ag) == 1, ag); ag = ag[0]["id"]
        s, x = v("GET", "/agendar/" + u); hs = x.get("horarios", []); ok("quem não tem conta vê os horários", s == 200 and x["dono"] == "Bruno Lima" and utc(d1, 9) in hs and utc(d1, 11, 30) in hs and utc(d1, 12) not in hs, (s, x.get("erro"), hs[:3]))
        ok("a página não conta o e-mail nem o link da reunião", "bruno@" not in str(x) and "sala.test" not in str(x), x)
        b("POST", "/agenda/eventos", ev("Compromisso secreto", d1.isoformat(), "12:15", "12:45")) # 9h15 às 9h45 daqui
        ped = lambda inicio, **m: v("POST", "/agendar/" + u, {"inicio": inicio, "nome": "Dora Visita", "email": H, "nota": "Levo a planta.", "fuso": "Europe/Lisbon", **m})
        ok("não dá para marcar em cima de um compromisso", ped(utc(d1, 9))[0] == 400 and ped(utc(d1, 9, 30))[0] == 400); ok("nem fora dos horários oferecidos", ped(utc(d1, 9, 10))[0] == 400 and ped(utc(d1, 15))[0] == 400 and ped(utc(hoje - D.timedelta(days=1), 10))[0] == 400)
        ok("nome e e-mail são conferidos", ped(utc(d1, 10), nome=" ")[0] == 400 and ped(utc(d1, 10), email="dora")[0] == 400 and ped(utc(d1, 10), email=B)[0] == 400)

        s, r = ped(utc(d1, 10)); c = cartas(H, "Código"); cod = re.search(r"\b(\d{4}) (\d{4})\b", parte(c[-1][1], "text/plain")) if c else None; ok("o código chega por e-mail", s == 200 and cod, (s, r, len(c))); cod = cod[1] + cod[2]
        conf = lambda k, pe=None: v("POST", f"/agendar/{u}/confirmar", {"pedido": pe or r["pedido"], "codigo": k})
        ok("código errado não marca", conf("00000000")[0] == 400 and not eventos(b, d1, d2, ag)); ok("pedido adulterado não vale", conf(cod, r["pedido"][:-2] + "xx")[0] == 404)
        s, x = conf(cod); k = x.get("horario", ""); ok("marca com o código", s == 200 and k, x); ok("o código vale uma vez só", conf(cod)[0] == 400)
        e = eventos(b, d1, d2, ag); e0 = e[0] if e else {}; ok("está na agenda da pessoa, com quem marcou confirmado", len(e) == 1 and e0["inicio"] == utc(d1, 10) and e0["meu"] and e0["titulo"] == f"Conversa {marca} (Dora Visita)" and [(q["email"], q["resposta"]) for q in e0["convidados"] if not q["organizador"]] == [(H, "sim")] and "Levo a planta." in e0["descricao"], e)
        c = cartas(H, "Horário marcado"); g = c[-1][1] if c else None; i = parte(g, "text/calendar") if g else ""; t = parte(g, "text/plain") if g else ""
        ok("quem marcou recebe o convite", g and "METHOD:REQUEST" in i and "PARTSTAT=ACCEPTED" in i and B in str(g["Reply-To"]) and "SENT-BY" in i and "/agendar/horario/" + k in t and "https://sala.test/xyz" in t, (len(c), i[:900], t)); ok("no e-mail, a hora é a do fuso de quem marcou", "13:00" in t, t)
        c = cartas(B, "marcou um horário"); t = parte(c[-1][1], "text/plain") if c else ""; ok("a pessoa é avisada", c and "Dora Visita" in t and "10:00" in t and "Levo a planta." in t, t)
        ok("o horário some da página", utc(d1, 10) not in v("GET", "/agendar/" + u)[1]["horarios"])
        esperar(lambda: any(marca in q["titulo"] for q in eventos(d, d1, d2)), 20, 1); ok("na agenda do colega que marcou, também entra", any(marca in q["titulo"] and q["resposta"] == "sim" for q in eventos(d, d1, d2)), eventos(d, d1, d2))

        s, x = v("GET", "/horarios/" + k); ok("a página do horário mostra o que foi marcado", s == 200 and x["estado"] == "marcada" and x["inicio"] == utc(d1, 10) and x["link"] == "https://sala.test/xyz" and x["pagina"] == u, x); ok("chave inventada não abre", v("GET", "/horarios/" + k[:-1] + ("A" if k[-1] != "A" else "B"))[0] == 404)
        s, x = v("POST", f"/horarios/{k}/remarcar", {"inicio": utc(d1, 9)}); ok("não remarca para um horário ocupado", s == 400, x)
        s, x = v("POST", f"/horarios/{k}/remarcar", {"inicio": utc(d2, 11)}); e = eventos(b, d1, d2 + D.timedelta(days=1), ag); ok("remarca, sem duplicar", s == 200 and [(q["inicio"], q["descricao"] == e0["descricao"], q["uid"] == e0["uid"]) for q in e] == [(utc(d2, 11), True, True)], (x, e))
        c = cartas(H, "Horário mudado"); i = parte(c[-1][1], "text/calendar") if c else ""; ok("quem marcou recebe a mudança", "SEQUENCE:1" in i and "METHOD:REQUEST" in i, i[:600]); ok("a pessoa também", cartas(B, "mudou o horário"))
        ok("o horário antigo volta a ficar livre", utc(d1, 10) in v("GET", "/agendar/" + u)[1]["horarios"])
        s, x = v("POST", f"/horarios/{k}/cancelar", {"motivo": "Fiquei doente"}); ok("cancela", s == 200 and not eventos(b, d1, d2 + D.timedelta(days=1), ag) and v("GET", "/horarios/" + k)[1]["estado"] == "cancelada", x)
        c = cartas(H, "Horário cancelado"); ok("quem marcou recebe o cancelamento", c and "METHOD:CANCEL" in parte(c[-1][1], "text/calendar")); c = cartas(B, "cancelou o horário"); ok("a pessoa é avisada, com o motivo", c and "Fiquei doente" in parte(c[-1][1], "text/plain"))

        s, x = b("DELETE", "/agendas/" + ag); ok("a agenda em uso não se apaga por engano", s == 400, x)
        b("PUT", f"/agendamentos/{p['id']}", pagina(ativa=False)); ok("desativada, a página some", v("GET", "/agendar/" + u)[0] == 404 and ped(utc(d1, 11))[0] == 404)
        ok("outra pessoa não mexe na página", d("PUT", f"/agendamentos/{p['id']}", pagina(titulo="x"))[0] == 404 and d("GET", "/agendamentos")[1] == [])
        ok("sem entrar, não há lista de páginas", v("GET", "/agendamentos")[0] == 401)
    finally:
        zerar(b); limpar(b); limpar(d)
    print(f"{sum(rel)}/{len(rel)} ok"); sys.exit(not all(rel))
