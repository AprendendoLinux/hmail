"""Encaminhamento de tudo o que chega, com entrega de verdade: python3 teste/encaminhar.py

Quem encaminha é o mailcow de teste. Usa eva (a caixa que encaminha), igor e hilda (os destinos) e, nas voltas,
um encaminhando para o outro. Apaga o que houver nessas caixas e os filtros delas."""
import sys, time, uuid
from email.message import EmailMessage
from comum import Api, Sieve, entregar, esperar, imap, procurar
from perfil import codigo, codigos, garantir_caixa, limpar, VISTOS
from seguranca import banco

EVA, IGOR = "eva@empresa-a.test", "igor@empresa-a.test"
rel = []


def ok(nome, cond, extra=""):
    rel.append(bool(cond)); print(("  ok   " if cond else "  FALHOU ") + nome, "" if cond else extra, flush=True)


def zerar(email):
    banco(f"DELETE FROM contas WHERE email = '{email}'")
    m = imap(email); limpar(m); sv = Sieve(email); sv('SETACTIVE ""')
    for l in sv("LISTSCRIPTS").splitlines():
        if l.startswith('"'): sv("DELETESCRIPT " + l.split(" ACTIVE")[0])
    return m, sv


def mandar(assunto, spam=False, para=EVA, de="Rita <rita@fora.test>"):
    m = EmailMessage(); assunto += " " + uuid.uuid4().hex[:6]
    m["From"], m["To"], m["Subject"], m["Message-ID"] = de, para, assunto, f"<{uuid.uuid4().hex}@teste.hmail>"
    if spam: m["X-Spam-Flag"] = "YES"
    m.set_content("oi"); entregar(para, m); return assunto


def onde(m, assunto):
    """Em que pastas a mensagem está; com * se já foi lida."""
    r = []
    for l in m.list()[1]:
        n = l.decode().rsplit('"/" ', 1)[1]; m.select(n, readonly=True)
        r += [n.strip('"') + ("*" if b"Seen" in m.uid("FETCH", u, "(FLAGS)")[1][0] else "") for u in procurar(m, "SUBJECT", assunto)]
    return sorted(r)


def veio(m, assunto, limite=25):
    try: esperar(lambda: onde(m, assunto), limite, .4); return True
    except AssertionError: return False


def main():
    for u in ("eva", "igor", "hilda"): garantir_caixa(u)
    (me, se), (mi, si) = zerar(EVA), zerar(IGOR)
    a = Api(); assert a.entrar("eva")[0] == 200
    e = a("GET", "/encaminhamento"); ok("começa desligado e sem endereços", e[0] == 200 and e[1]["atual"] is None and e[1]["enderecos"] == [] and e[1]["mandaEmails"], e)
    liga = lambda **k: a("PUT", "/encaminhamento", {"ativo": True, "para": IGOR, "copia": "manter", "semSpam": True, **k})
    filtro = lambda para, id="": a("PUT" if id else "POST", "/filtros" + (id and "/" + id), {"busca": "assunto:avulsa", "acoes": {"encaminhar": para}})

    print("Confirmação")
    ok("endereço não confirmado é recusado", liga()[0] == 400 and "redirect" not in se("LISTSCRIPTS"))
    ok("também nos filtros", filtro(IGOR)[0] == 400)
    ok("o próprio endereço e um incompleto são recusados", all(a("POST", "/encaminhamento/enderecos", {"email": x})[0] == 400 for x in (EVA, "igor", "a b@x.com")))
    banco(f"UPDATE sessoes SET confirmada_em = UTC_TIMESTAMP() - INTERVAL 1 HOUR WHERE conta_id = (SELECT id FROM contas WHERE email = '{EVA}')")
    r = a("POST", "/encaminhamento/enderecos", {"email": IGOR}); ok("pedir o código exige a senha se faz tempo que ela foi digitada", r[0] == 403 and a.cabecalhos.get("X-Confirmar") == "1", r)
    a("POST", "/seguranca/confirmar", {"senha": __import__("comum").SENHA}); VISTOS.update(codigos(mi))
    r = a("POST", "/encaminhamento/enderecos", {"email": " Igor@Empresa-A.test "}); ok("manda o código ao destino", r[0] == 200, r)
    c, carta = codigo(mi); corpo = carta.get_body(("plain",)).get_content(); ok("a mensagem diz quem pediu e o que acontece", EVA in corpo and "nada é encaminhado" in corpo, corpo)
    ok("a tela lembra o que falta confirmar", a("GET", "/encaminhamento")[1]["pendente"] == IGOR)
    ok("código errado não confirma", a("POST", "/encaminhamento/enderecos/confirmar", {"codigo": "0000 0001"})[0] == 400 and liga()[0] == 400)
    b = Api(); b.entrar("igor"); ok("o código de uma conta não serve em outra", b("POST", "/encaminhamento/enderecos/confirmar", {"codigo": c})[0] == 400)
    r = a("POST", "/encaminhamento/enderecos/confirmar", {"codigo": c}); ok("o certo confirma", r == (200, {"email": IGOR}), r)
    ok("e só vale uma vez", a("POST", "/encaminhamento/enderecos/confirmar", {"codigo": c})[0] == 400)
    e = a("GET", "/encaminhamento")[1]; ok("confirmar não liga nada sozinho", e["enderecos"] == [IGOR] and e["atual"] is None and not e["pendente"], e)

    print("Encaminhar")
    r = liga(); ok("liga", r[0] == 200 and r[1]["atual"]["para"] == IGOR and r[1]["atual"]["semSpam"], r)
    desde = r[1]["atual"]["desde"]; eu = a("GET", "/eu")[1]["encaminha"]; ok("a tela sabe avisar", eu["para"] == IGOR and eu["desde"][:19] == desde[:19], eu)
    s = mandar("comum"); ok("a cópia chega ao destino e a original fica na entrada", veio(mi, s) and onde(me, s) == ["INBOX"], (onde(mi, s), onde(me, s)))
    ok("a pessoa é avisada por e-mail", veio(me, "Sua conta está encaminhando"))
    s = mandar("promo", spam=True); ok("spam vai para o Spam e não é encaminhado", veio(me, s) and onde(me, s) == ["Junk"] and not veio(mi, s, 5), (onde(me, s), onde(mi, s)))
    for copia, lugar in (("lida", "INBOX*"), ("arquivar", "Archive"), ("excluir", "Trash")):
        r = liga(copia=copia); s = mandar(copia); ok(f"cópia: {copia}", r[0] == 200 and veio(mi, s) and onde(me, s) == [lugar], (r, onde(me, s)))
    s = mandar("promo", spam=True); ok("com “excluir”, o spam continua indo para o Spam", veio(me, s) and onde(me, s) == ["Junk"], onde(me, s))
    r = liga(semSpam=False); s = mandar("promo", spam=True); ok("desmarcada a opção, o spam também é encaminhado", r[1]["atual"]["desde"] == desde and veio(mi, s) and onde(me, s) == ["Junk"], (onde(me, s), onde(mi, s)))
    ok("opção inventada é recusada", liga(copia="queimar")[0] == 400); liga()

    print("Junto com o resto")
    r = filtro(IGOR); ok("o filtro aceita o endereço confirmado", r[0] == 200, r); f1 = r[1]["id"]
    s = mandar("avulsa"); ok("filtro e encaminhamento para o mesmo lugar mandam uma cópia só", veio(mi, s) and (time.sleep(3), len(onde(mi, s)))[1] == 1, onde(mi, s))
    r = a("POST", "/filtros", {"busca": "assunto:amigo", "acoes": {"nuncaSpam": True}}); s = mandar("amigo", spam=True); ok("o que um filtro salva do spam é encaminhado", veio(mi, s) and onde(me, s) == ["INBOX"], (onde(me, s), onde(mi, s)))
    r = a("DELETE", "/encaminhamento/enderecos/" + IGOR); ok("não remove um endereço usado por um filtro", r[0] == 409, r)
    a("DELETE", "/filtros/" + f1); hoje = time.strftime("%Y-%m-%d")
    a("PUT", "/ferias", {"ativa": True, "inicio": hoje, "fim": "", "assunto": "Fora", "html": "", "texto": "volto logo", "simples": True, "soContatos": False, "fuso": "America/Sao_Paulo"})
    s = mandar("férias"); ok("a resposta automática convive com ele", veio(mi, s) and a("GET", "/encaminhamento")[1]["atual"]["para"] == IGOR); a("PUT", "/ferias", {"ativa": False, "inicio": hoje, "assunto": "Fora", "texto": "volto logo", "simples": True})
    se.gravar("sogo", 'require ["fileinto"];\nredirect "hilda@empresa-a.test";\nkeep;\n'); se('SETACTIVE "sogo"'); a("GET", "/eu")
    try: esperar(lambda: '"hmail" ACTIVE' in se("LISTSCRIPTS"), 15, .5); volta = True
    except AssertionError: volta = False
    e = a("GET", "/encaminhamento")[1]; ok("se o SOGo troca o script, o encaminhamento volta e a tela mostra o que ele faz", volta and e["atual"]["para"] == IGOR and e["outros"] == ["hilda@empresa-a.test"], e)
    s = mandar("dois"); ok("os dois valem juntos", veio(mi, s) and veio(imap("hilda@empresa-a.test"), s))

    print("Ida e volta")
    VISTOS.update(codigos(me)); b("POST", "/encaminhamento/enderecos", {"email": EVA}); c2, _ = codigo(me); b("POST", "/encaminhamento/enderecos/confirmar", {"codigo": c2}); r = b("PUT", "/encaminhamento", {"ativo": True, "para": EVA, "copia": "manter", "semSpam": True})
    s = mandar("pingue"); veio(mi, s); time.sleep(8); ok("um encaminhando para o outro não vira um círculo", r[0] == 200 and onde(mi, s) == ["INBOX"] and onde(me, s) == ["INBOX"], (onde(me, s), onde(mi, s)))

    print("Desligar")
    banco(f"DELETE FROM encaminhamentos WHERE conta_id = (SELECT id FROM contas WHERE email = '{EVA}')"); e = a("GET", "/encaminhamento")[1]; ok("sem o índice, a tela ainda mostra o que está valendo", e["atual"]["para"] == IGOR and e["enderecos"] == [], e)
    r = liga(copia="lida"); ok("e deixa mudar o que já estava ligado", r[0] == 200, r); liga()
    r = a("PUT", "/encaminhamento", {"ativo": False}); s = mandar("depois"); ok("desligado, nada mais sai", r[0] == 200 and r[1]["atual"] is None and a("GET", "/eu")[1]["encaminha"] is None and veio(me, s) and not veio(mi, s, 5), r)
    r = b("DELETE", "/encaminhamento/enderecos/" + EVA); ok("remover o endereço em uso também desliga", r[0] == 200 and r[1]["atual"] is None and r[1]["enderecos"] == [] and "hmail" not in si("LISTSCRIPTS"), r)
    for x in (EVA, IGOR): zerar(x)
    print(f"{sum(rel)}/{len(rel)} ok"); sys.exit(0 if all(rel) else 1)


if __name__ == "__main__":
    # "preparar" deixa eva e igor zeradas para encaminhar.mjs.
    if sys.argv[1:] == ["preparar"]:
        for u, x in (("eva", EVA), ("igor", IGOR)): garantir_caixa(u); zerar(x)
    else: main()
