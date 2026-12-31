"""Convites pela API, contra o mailcow de teste: python3 teste/convites.py [preparar|tela]

bruno organiza, dora é colega e convidado@fora.test é alguém de outro servidor (que não existe: o que o Hmail
manda para lá volta como não entregue, com a mensagem original dentro)."""
import datetime as D, email, sys, time, uuid
from email.message import EmailMessage
from agenda import B, FORA, FUSO, H, entrar, ev, eventos, limpar, ok, onde, rel
from comum import entregar, esperar, imap

marca = uuid.uuid4().hex[:6]


def ics(metodo, uid, seq=0, ini="20270512T130000Z", fim="20270512T140000Z", org=FORA, quem=H, parte="NEEDS-ACTION", titulo="Visita", mais=""):
    return (f"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Fora//PT\r\nMETHOD:{metodo}\r\nBEGIN:VEVENT\r\nUID:{uid}\r\nDTSTAMP:20270101T000000Z\r\nDTSTART:{ini}\r\nDTEND:{fim}\r\nSUMMARY:{titulo} {marca}\r\n"
            f"ORGANIZER;CN=Rita:mailto:{org}\r\nATTENDEE;PARTSTAT={parte};RSVP=TRUE:mailto:{quem}\r\nSEQUENCE:{seq}\r\n{mais}END:VEVENT\r\nEND:VCALENDAR\r\n")


def mandar(para, corpo, de=FORA, assunto="agenda", metodo="REQUEST"):
    m = EmailMessage(); m["From"], m["To"], m["Subject"], m["Message-ID"], m["Date"] = f"Rita <{de}>", para, f"{assunto} {marca} {uuid.uuid4().hex[:6]}", f"<{uuid.uuid4().hex}@fora.test>", email.utils.formatdate()
    m.set_content("Um convite."); m.add_alternative(corpo.encode(), "text", "calendar", params={"method": metodo, "charset": "utf-8"}); entregar(para, m); return m["Subject"]


def achar(a, assunto):
    """O número da mensagem no Hmail."""
    r = []
    def f():
        s, x = a("GET", "/conversas?visao=busca&q=" + assunto.replace(" ", "%20"))
        r[:] = x.get("conversas", []) if s == 200 else []
        return r
    esperar(f, 20)
    return a("GET", f"/conversas/{r[0]['id']}")[1][-1]["id"]


def voltou(caixa, metodo, n=1):
    """O que o Hmail mandou para fora, tirado dos avisos de não entregue."""
    achados = []
    def f():
        m = imap(caixa); m.select("INBOX", True); achados.clear()
        for i in m.search(None, "SUBJECT", '"Undelivered"', "SINCE", D.date.today().strftime("%d-%b-%Y"))[1][0].split()[-12:]:
            for p in email.message_from_bytes(m.fetch(i, "(BODY.PEEK[])")[1][0][1]).walk():
                if p.get_content_type() == "text/calendar" and p.get_param("method") == metodo and marca in p.get_payload(decode=True).decode().replace("\r\n ", ""): achados.append(p.get_payload(decode=True).decode().replace("\r\n ", ""))
        m.logout(); return len(achados) >= n
    try: esperar(f, 20, 1)
    except AssertionError: pass
    return achados


def pref(a, v):
    p = a("GET", "/eu")[1]["preferencias"]["agenda"]; s, r = a("PUT", "/preferencias", {"agenda": p | {"convites": v}}); assert s == 200, r


resp = lambda a, m: next((c["resposta"] for e in eventos(a) for c in e["convidados"] if c["email"] == m), None)

if __name__ == "__main__":
    b, d = entrar(B), entrar(H); limpar(b); limpar(d); pref(b, "conhecidos"); pref(d, "conhecidos")
    if "preparar" in sys.argv: sys.exit()
    if "tela" in sys.argv:  # o que convites.mjs espera encontrar
        marca = ""
        d("POST", "/agenda/eventos", ev("Treino", "2027-03-10", "17:30", "18:30")); d("POST", "/agenda/eventos", ev("Jantar", "2027-03-10", "22:00", "23:00"))
        b("POST", "/agenda/eventos", ev("Vistoria do telhado", "2027-03-12", convidados=[{"nome": "Rita", "email": FORA}])); uid = eventos(b)[0]["uid"]
        mandar(B, ics("REPLY", uid, parte="ACCEPTED", quem=FORA, org=B, ini="20270312T130000Z", fim="20270312T140000Z", titulo="Vistoria do telhado"), assunto="Aceito: Vistoria do telhado", metodo="REPLY")
        mandar(H, ics("REQUEST", uuid.uuid4().hex, ini="20270310T170000Z", fim="20270310T180000Z", titulo="Visita técnica", mais="LOCATION:Rua das Flores\\, 100\r\n"), assunto="Convite: Visita técnica")
        mandar(H, ics("CANCEL", uuid.uuid4().hex, 1, titulo="Curso de vendas"), assunto="Cancelado: Curso de vendas", metodo="CANCEL"); sys.exit()
    try:
        s, r = b("POST", "/agenda/eventos?avisar=1&fuso=" + FUSO, ev("Obra " + marca, "2027-05-05", convidados=[{"nome": "Dora", "email": H}, {"nome": "Rita", "email": FORA}]))
        ok("cria avisando os convidados", s == 200 and r["naoAvisados"] == [], r)
        v = voltou(B, "REQUEST"); ok("quem é de fora recebe o convite", len(v) == 1 and "METHOD:REQUEST" in v[0] and "/hmail/" not in v[0] and "SCHEDULE-AGENT" not in v[0], v)
        x = d("GET", f"/mensagens/{achar(d, 'Obra ' + marca)}/convite?fuso={FUSO}")[1]; ok("a colega vê o convite na mensagem", x and x["metodo"] == "REQUEST" and x["convidado"] and x["resposta"] == "pendente" and x["estado"] == "na-agenda", x)
        uid = eventos(b)[0]["uid"]

        mandar(B, ics("REPLY", uid, parte="ACCEPTED", quem=FORA, org=B, ini="20270505T130000Z", fim="20270505T140000Z"), de="outra@mal.test", metodo="REPLY"); time.sleep(4); ok("resposta forjada não vale", resp(b, FORA) != "sim", eventos(b))
        a = mandar(B, ics("REPLY", uid, parte="ACCEPTED", quem=FORA, org=B, ini="20270505T130000Z", fim="20270505T140000Z"), metodo="REPLY")
        try: esperar(lambda: resp(b, FORA) == "sim", 20, .5); t = True
        except AssertionError: t = False
        ok("a resposta de fora entra na agenda", t, eventos(b))
        x = b("GET", f"/mensagens/{achar(b, a)}/convite?fuso={FUSO}")[1]; ok("o cartão diz quem respondeu", x["responde"]["resposta"] == "sim" and x["responde"]["email"] == FORA, x)
        e = eventos(d)[0]; s, r = d("POST", f"/agenda/eventos/personal/{e['id']}/resposta?fuso={FUSO}", {"resposta": "talvez"}); ok("a colega responde e quem organiza vê", s == 200 and resp(b, H) == "talvez", (r, eventos(b)))

        s, r = d("GET", f"/agenda/ocupados?de=2027-05-05&ate=2027-05-06&fuso={FUSO}&quem={B}&quem={FORA}"); ok("horários ocupados na hora certa, só de colegas", s == 200 and list(r) == [B] and r[B] == [{"De": "2027-05-05T13:00:00Z", "Ate": "2027-05-05T14:00:00Z"}], r)
        for e in eventos(b): b("DELETE", onde(e) + "&avisar=1")
        v = voltou(B, "CANCEL"); ok("o cancelamento chega a quem é de fora", len(v) == 1 and "STATUS:CANCELLED" in v[0], v); ok("e sai da agenda da colega", not eventos(d), eventos(d))

        # descrição formatada e lista de convidados reservada
        s, r = b("POST", "/agenda/eventos?avisar=1&fuso=" + FUSO, ev("Sigilo " + marca, "2027-05-07", esconde=True, descricaoHtml='Levar o <b>contrato</b><img src=x onerror=alert(1)>', convidados=[{"nome": "Dora", "email": H}, {"nome": "Rita", "email": FORA}]))
        n = achar(d, "Sigilo " + marca); x = d("GET", f"/mensagens/{n}/convite?fuso={FUSO}")[1]; esperar(lambda: eventos(d), 20, .5); e = eventos(d)[0]
        ok("a colega não vê os outros convidados", sorted(c["email"] for c in e["convidados"]) == sorted([B, H]) and FORA not in str(x) and e["resposta"] == "pendente", (e, x))
        m = d("GET", f"/mensagens/{n}/corpo")[1]; ok("nem no e-mail, que traz a formatação", FORA not in str(m) and "<b>contrato</b>" in str(m) and "onerror" not in str(m), str(m)[:1500]); ok("a formatação chega à agenda dela", e["descricaoHtml"] == "Levar o <b>contrato</b>" and e["descricao"] == "Levar o contrato", e)
        v = [z for z in voltou(B, "REQUEST", 2) if "Sigilo" in z]; ok("quem é de fora também não", len(v) == 1 and H not in v[0] and "X-HMAIL" not in v[0] and "X-ALT-DESC" in v[0], v)
        s, r = d("POST", f"/agenda/eventos/personal/{e['id']}/resposta?fuso={FUSO}", {"resposta": "sim"}); k = eventos(b)[0]; ok("a resposta dela volta, e quem organiza vê todos", s == 200 and resp(b, H) == "sim" and len(k["convidados"]) == 3 and k["esconde"], (r, k))
        for e in eventos(b): b("DELETE", onde(e) + "&avisar=1")
        try: esperar(lambda: not eventos(d), 15, .5); t = True
        except AssertionError: t = False
        ok("o cancelamento também funciona com a lista reservada", t, eventos(d))

        u = uuid.uuid4().hex + "@fora"; a = mandar(H, ics("REQUEST", u)); i = achar(d, a); time.sleep(3); ok("convite de desconhecido não entra sozinho", not eventos(d), eventos(d))
        c = f"/mensagens/{i}/convite?fuso={FUSO}"; x = d("GET", c)[1]; ok("mas aparece na mensagem", x["estado"] == "novo" and x["resposta"] == "pendente" and x["evento"]["titulo"] == "Visita " + marca, x)
        s, r = d("POST", c, {"resposta": "sim"}); es = eventos(d); ok("responder Sim põe na agenda", s == 200 and len(es) == 1 and es[0]["resposta"] == "sim" and not es[0]["meu"], (r, es))
        v = voltou(H, "REPLY"); ok("e a resposta vai para quem é de fora, uma vez só", len(v) == 1 and "PARTSTAT=ACCEPTED" in v[0], v)
        mandar(H, ics("REQUEST", u, 1, org="outra@mal.test", titulo="Golpe"), de="outra@mal.test"); mandar(H, ics("CANCEL", u, 1), de="outra@mal.test", metodo="CANCEL"); time.sleep(4); ok("outra pessoa não muda nem cancela", len(eventos(d)) == 1 and eventos(d)[0]["titulo"] == "Visita " + marca, eventos(d))
        mandar(H, ics("REQUEST", u, 1, ini="20270512T170000Z", fim="20270512T180000Z"))
        try: esperar(lambda: eventos(d)[0]["inicio"].startswith("2027-05-12T17"), 20, .5); t = True
        except AssertionError: t = False
        ok("a mudança de horário entra e pede nova resposta", t and eventos(d)[0]["resposta"] == "pendente", eventos(d)); s, x = d("GET", c); ok("o convite antigo avisa que foi substituído", x["estado"] == "antigo", x)
        mandar(H, ics("CANCEL", u, 2, ini="20270512T170000Z", fim="20270512T180000Z"), metodo="CANCEL")
        try: esperar(lambda: not eventos(d), 20, .5); t = True
        except AssertionError: t = False
        ok("o cancelamento de fora tira da agenda", t, eventos(d))

        pref(d, "todos"); mandar(H, ics("REQUEST", uuid.uuid4().hex + "@fora"))
        try: esperar(lambda: len(eventos(d)) == 1, 20, .5); t = True
        except AssertionError: t = False
        ok("com a opção Todos, entra sozinho", t); e = eventos(d)[0]; ok("recusar ao excluir avisa quem é de fora", d("DELETE", onde(e))[0] == 200 and not eventos(d) and any("DECLINED" in z for z in voltou(H, "REPLY", 2)))
    finally:
        limpar(b); limpar(d); pref(d, "conhecidos")
        for k in (B, H):
            m = imap(k); m.select("INBOX")
            for f in (("SUBJECT", f'"{marca}"'), ("SUBJECT", '"Undelivered"', "SINCE", D.date.today().strftime("%d-%b-%Y"), "BODY", f'"{marca}"')):
                for i in m.search(None, *f)[1][0].split(): m.store(i, "+FLAGS", "\\Deleted")
            m.expunge(); m.logout()
    print(f"{sum(rel)}/{len(rel)} ok"); sys.exit(not all(rel))
