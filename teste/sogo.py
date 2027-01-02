"""Trazer do SOGo férias, encaminhamento e filtros, com entregas de verdade: python3 teste/sogo.py

Usa eva (quem traz), igor (recebe as cópias) e hilda (recebe as respostas). Apaga o que houver nas três.
Os scripts são os que a tela do SOGo grava; gravar e ativar faz o papel de salvar as preferências nele."""
import smtplib, sys, uuid
from email.message import EmailMessage
import comum
from comum import Api, esperar
from encaminhar import EVA, IGOR, mandar, ok, onde, rel, veio, zerar
from perfil import garantir_caixa
from seguranca import banco

HILDA, M = "hilda@empresa-a.test", uuid.uuid4().hex[:6]
PEDE = 'require ["mailbox","fileinto","imap4flags","reject","vacation","date","relational"];\n'
OBRA = f'if anyof (header :contains "subject" "obra{M}", address :is "from" "obras@fora.test") {{\n    fileinto :create "Obras {M}";\n    stop;\n}}\n'
LIXO = f'if allof (header :contains "subject" "promo{M}") {{\n    discard;\n}}\n'
RECUSA = f'if anyof (header :is "subject" "recusa {M}") {{\n    discard;\n}}\n'
FERIAS = lambda t, fim="2099-02-01": f'if allof ( not exists ["list-help", "list-id"], not header :comparator "i;ascii-casemap" :is "Precedence" ["list", "bulk", "junk"], currentdate :value "ge" "date" "2026-01-02", currentdate :value "le" "date" "{fim}" ) {{ vacation :days 1 :subject "Fora {t}" :addresses ["{EVA}"] text:\r\nVolto logo {t}.\r\n..ponto\r\n.\r\n;\r\n}}\n'
DESVIO = f'redirect "{IGOR}";\nkeep;\n'
J = "?lingua=&fuso=America/Sao_Paulo"


def de_hilda(assunto):
    """Como mandar, mas com o endereço da hilda também no envelope: é para ele que as férias respondem."""
    m = EmailMessage(); m["From"], m["To"], m["Subject"], m["Message-ID"] = f"Hilda <{HILDA}>", EVA, assunto, f"<{uuid.uuid4().hex}@teste.hmail>"; m.set_content("oi")
    with smtplib.LMTP(comum._lmtp, 24) as l: l.sendmail(HILDA, [EVA], m.as_bytes())
    return assunto


def main():
    for u in ("eva", "igor", "hilda"): garantir_caixa(u)
    (me, se), (mi, _), (mh, _) = zerar(EVA), zerar(IGOR), zerar(HILDA)
    a = Api(); assert a.entrar("eva")[0] == 200; a("GET", "/eu")
    def salvar(txt):
        """O que o SOGo faz ao salvar as preferências, e a pessoa abrindo o Hmail depois."""
        se.gravar("sogo", txt); se('SETACTIVE "sogo"'); a("GET", "/eu")
        if '"hmail"' in se("LISTSCRIPTS"): esperar(lambda: '"hmail" ACTIVE' in se("LISTSCRIPTS"), 15, .4)
    ler = lambda q=J: a("GET", "/sogo" + q)[1]
    resumo = lambda e: [(r["tipo"], r["pode"], r.get("motivo")) for r in e["regras"]]
    script = lambda n: se(f'GETSCRIPT "{n}"')
    respondeu = lambda t: veio(mh, f"Fora {t}", 15)

    e = ler(); ok("sem nada no SOGo, nada a mostrar", e == {"regras": [], "veio": False} and a("POST", "/sogo" + J)[0] == 400, e)
    cheio = PEDE + OBRA + LIXO + FERIAS("A" + M) + DESVIO; salvar(cheio)
    e = ler(); ok("sem confirmar o endereço, ele e o stop ficam", resumo(e) == [("filtro", False, "parar"), ("filtro", False, "parar"), ("ferias", False, "parar"), ("encaminha", False, "endereco")], resumo(e))
    ok("e não traz nada", a("POST", "/sogo" + J)[0] == 400 and '"hmail"' not in se("LISTSCRIPTS"))
    banco(f"INSERT IGNORE INTO encaminhamentos (conta_id, email, confirmado_em) SELECT id, '{IGOR}', UTC_TIMESTAMP() FROM contas WHERE email = '{EVA}'")
    e = ler(); ok("com ele confirmado, tudo pode vir", [x[:2] for x in resumo(e)] == [("filtro", True)] * 2 + [("ferias", True), ("encaminha", True)], e)
    ok("os operadores seguem o idioma", ler(J.replace("lingua=", "lingua=en"))["regras"][0]["busca"] == f"subject:obra{M} OR from:obras@fora.test", ler(J.replace("lingua=", "lingua=en")))

    print("Trazer")
    r = a("POST", "/sogo" + J); ok("traz", r[0] == 200 and r[1]["encaminha"]["para"] == IGOR and r[1]["ferias"]["ativa"] and r[1]["ferias"]["texto"] == f"Volto logo A{M}.\n.ponto" and r[1]["ferias"]["fim"] == "2099-02-01", r)
    fs = a("GET", "/filtros")[1]; ok("os filtros estão no Hmail", [f["busca"] for f in fs] == [f"assunto:obra{M} OR de:obras@fora.test", f"assunto:promo{M} -(assunto:obra{M} OR de:obras@fora.test)"], fs)
    ok("o script do SOGo não mudou, e não é mais incluído", f'"obra{M}"' in script("sogo") and "include :personal" not in script("hmail") and "hmail-resto" not in se("LISTSCRIPTS"), script("hmail"))
    ok("o marcador foi criado", any(f"Obras {M}" in l.decode() for l in me.list()[1])); e = ler(); ok("não sobra nada lá, e dá para desfazer", e == {"regras": [], "veio": True}, e)
    x = a("GET", "/encaminhamento")[1]; ok("o encaminhamento é do Hmail", x["atual"]["para"] == IGOR and x["atual"]["copia"] == "manter" and x["atual"]["semSpam"] and x["outros"] == [], x)
    s1, s2, s3 = mandar(f"obra{M}"), mandar(f"promo{M}"), de_hilda("comum " + M)
    ok("a obra vai só para o marcador", veio(me, s1) and onde(me, s1) == [f"Obras {M}"], onde(me, s1)); ok("a promoção vai para a Lixeira", veio(me, s2) and onde(me, s2) == ["Trash"], onde(me, s2))
    ok("a comum fica na entrada e vai para o igor", veio(mi, s3) and onde(me, s3) == ["INBOX"] and len(onde(mi, s3)) == 1, (onde(me, s3), onde(mi, s3))); ok("e é respondida", respondeu("A" + M) and len(onde(mh, "Fora A" + M)) == 1, onde(mh, "Fora"))

    print("Salvar no SOGo de novo")
    salvar(cheio); e = ler(); ok("sem mudar as regras, nada volta nem se repete", e == {"regras": [], "veio": True} and len(a("GET", "/filtros")[1]) == 2, e)
    s = mandar(f"promo{M}"); ok("e as entregas seguem iguais", veio(me, s) and onde(me, s) == ["Trash"], onde(me, s))
    a("DELETE", "/filtros/" + fs[1]["id"]); s = mandar(f"promo{M}"); ok("um filtro excluído no Hmail não volta pelo SOGo", veio(me, s) and onde(me, s) == ["INBOX"], onde(me, s))
    salvar(PEDE + OBRA + LIXO + RECUSA + FERIAS("A" + M) + DESVIO); ok("a regra que fica não depende das férias do Hmail", "respondida" not in script("hmail").split("continua valendo")[1], script("hmail"))
    de_hilda(f"recusa {M}"); s = de_hilda("depois " + M); veio(me, s)
    ok("a regra que ficou no SOGo continua agindo", onde(me, f"recusa {M}") == [], onde(me, f"recusa {M}"))
    salvar(PEDE + OBRA + LIXO + RECUSA + FERIAS("B" + M) + DESVIO); e = ler(); ok("só o que mudou lá aparece", resumo(e) == [("filtro", False, "condicao"), ("ferias", False, "ja-tem")], resumo(e))
    ok("e vale pela cópia sem o que já veio", 'include :personal :optional "hmail-resto"' in script("hmail") and f"obra{M}" not in script("hmail-resto") and "recusa" in script("hmail-resto"), script("hmail-resto"))
    s = mandar("outra"); ok("o correio continua chegando", veio(me, s) and onde(me, s) == ["INBOX"], onde(me, s))

    print("Desfazer")
    a("POST", "/filtros", {"busca": "assunto:meu" + M, "acoes": {"estrela": True}})
    r = a("DELETE", "/sogo" + J); e = ler(); fs = a("GET", "/filtros")[1]
    ok("o que veio sai, o que a pessoa criou fica", r[0] == 200 and not r[1]["ferias"]["ativa"] and r[1]["encaminha"] is None and [f["busca"] for f in fs] == ["assunto:meu" + M] and not e["veio"] and len(e["regras"]) == 5 and "copia" in str(e["regras"]), (r, fs, resumo(e)))
    ok("o SOGo volta a valer inteiro", 'include :personal :optional "sogo"' in script("hmail") and "hmail-resto" not in se("LISTSCRIPTS"), se("LISTSCRIPTS"))
    s = mandar(f"promo{M}"); t = mandar("fim"); veio(me, t); ok("com a cópia na entrada, como antes, e encaminhando", onde(me, s) == ["INBOX"] and veio(mi, t), onde(me, s)); ok("desfazer duas vezes avisa", a("DELETE", "/sogo" + J)[0] == 400)

    print("Férias vencidas e o SOGo desligado")
    for f in fs: a("DELETE", "/filtros/" + f["id"])
    salvar(PEDE + LIXO + FERIAS("C" + M, "2026-12-01")); e = ler(); ok("férias que já acabaram não aparecem", resumo(e) == [("filtro", True, None)], resumo(e)); a("POST", "/sogo" + J)
    se('SETACTIVE ""'); 
    if '"sogo"' in se("LISTSCRIPTS"): se('DELETESCRIPT "sogo"')
    a("GET", "/eu"); esperar(lambda: '"hmail" ACTIVE' in se("LISTSCRIPTS"), 15, .4); e = ler(); ok("o SOGo apaga o script, e o que veio continua", e["regras"] == [] and len(a("GET", "/filtros")[1]) == 1, e)
    s = mandar(f"promo{M}"); ok("e funcionando", veio(me, s) and onde(me, s) == ["Trash"], onde(me, s))
    for x in (EVA, IGOR, HILDA): zerar(x)


def preparar():
    """Deixa a eva com regras do SOGo que vêm e que não vêm, para sogo.mjs."""
    for u in ("eva", "igor"): garantir_caixa(u)
    _, se = zerar(EVA); a = Api(); a.entrar("eva"); a("GET", "/eu")
    banco(f"INSERT IGNORE INTO encaminhamentos (conta_id, email, confirmado_em) SELECT id, '{IGOR}', UTC_TIMESTAMP() FROM contas WHERE email = '{EVA}'")
    semana = 'if date :value "ge" :zone "-0300" "date" "time" "08:00:00" { fileinto "Comercial"; }\n'
    se.gravar("sogo", PEDE + RECUSA.replace("recusa " + M, "Convite recusado") + semana + LIXO.replace("promo" + M, "promoção") + OBRA.replace("    stop;\n", "").replace("obra" + M, "obra").replace("Obras " + M, "Obras") + FERIAS("do escritório") + DESVIO); se('SETACTIVE "sogo"')


if __name__ == "__main__":
    if sys.argv[1:] == ["preparar"]: preparar(); sys.exit()
    try: main()
    finally: print(f"{sum(rel)}/{len(rel)} ok"); sys.exit(0 if rel and all(rel) else 1)
