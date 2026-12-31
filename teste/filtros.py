"""Busca avançada, filtros e modo individual: python3 teste/filtros.py

Usa a caixa dora@empresa-a.test (apaga tudo o que houver nela). As mensagens são
entregues de verdade, por LMTP, e quem filtra é o mailcow."""
import sys, time, uuid
from email.message import EmailMessage
from urllib.parse import quote
from comum import Api, Sieve, entregar, esperar, imap, procurar
from seguranca import banco

EU = "dora@empresa-a.test"
rel = []


def ok(nome, cond, extra=""):
    rel.append((nome, bool(cond)))
    print(("  ok   " if cond else "  FALHOU ") + nome, extra if not cond or isinstance(extra, str) else "", flush=True)


def msg(assunto, corpo="oi", de="João Câmara <joao@fora.test>", para=EU, html=None, anexo=None, spam=False, ref=None, **h):
    m = EmailMessage()
    m["From"], m["To"], m["Subject"], m["Message-ID"] = de, para, assunto, f"<{uuid.uuid4().hex}@teste.hmail>"
    if spam: m["X-Spam-Flag"] = "YES"
    if ref: m["References"] = ref
    for k, v in h.items(): m[k.replace("_", "-")] = v
    m.set_content(corpo)
    if html: m.add_alternative(html, subtype="html")
    if anexo: m.add_attachment(b"x" * 50, maintype="application", subtype="octet-stream", filename=anexo)
    return m


m = imap(EU)
sv = Sieve(EU)
sv('SETACTIVE ""')
for l in sv("LISTSCRIPTS").splitlines():
    if l.startswith('"'): sv("DELETESCRIPT " + l.split(" ACTIVE")[0])
for l in m.list()[1]:
    n = l.decode().rsplit('"/" ', 1)[1]
    if m.select(n)[0] == "OK": m.uid("STORE", "1:*", "+FLAGS", r"(\Deleted)"); m.expunge()
    if n.strip('"') not in ("INBOX", "Trash", "Archive", "Sent", "Drafts", "Junk"): m.select("INBOX"); m.delete(n)

a = Api(20000)
assert a.entrar("dora")[0] == 200


def lista(q="", visao="entrada", ind=0): return a("GET", f"/conversas?visao={visao}&q={quote(q)}&individual={ind}&fuso=America/Sao_Paulo")[1]
def assuntos(q, **k): return sorted(c["assunto"] for c in lista(q, **k)["conversas"])
def filtro(busca, id="", aplicar=False, **acoes): return a("PUT" if id else "POST", "/filtros" + (f"/{id}" if id else ""), {"busca": busca, "acoes": acoes, "aplicar": aplicar})
def onde(assunto):
    """Em que pastas a mensagem está, e com que sinais."""
    r = {}
    for l in m.list()[1]:
        n = l.decode().rsplit('"/" ', 1)[1]
        m.select(n)
        for u in procurar(m, "SUBJECT", assunto):
            r[n[1:-1] if n[0] == '"' else n] = " ".join(x for x in ("Seen", "Flagged") if x in m.uid("FETCH", u, "(FLAGS)")[1][0].decode())
    return r


# Os filtros só encaminham para endereços confirmados; a confirmação em si está em encaminhar.py.
banco(f"INSERT IGNORE INTO encaminhamentos (conta_id, email, confirmado_em) SELECT id, 'carga@empresa-a.test', UTC_TIMESTAMP() FROM contas WHERE email = '{EU}'")

print("Busca avançada")
velha = "Mon, 05 Jan 2026 10:00:00 -0300"
longo = "palavras de enchimento " * 120 + " agulhaescondida no fim"
for x in (msg("Orçamento do site", "Segue a proposta. " + "x" * 200, de="Ana Souza <ana@x.test>", anexo="Proposta Ação.pdf", Cc="Beto <beto@y.test>"),
          msg("Orcamento antigo", "sem acento", de="Mariana <mariana@x.test>", List_Id="Avisos <avisos.lista.test>"),
          msg("Texto longo", longo), msg("Só HTML", "alternativa", html="<p>tesouro <b>enterrado</b></p>"), msg("Grande", "g " * 30000), msg("100%_certo", "c")):
    entregar(EU, x)
m.append("INBOX", None, '"05-Jan-2026 10:00:00 -0300"', msg("De janeiro", "velha", Date=velha).as_bytes())
m.append("Trash", None, None, msg("Orçamento jogado fora").as_bytes())
esperar(lambda: lista()["total"] >= 6)
time.sleep(.6)
T = ["Orcamento antigo", "Orçamento do site"]
for q, quer in {
    "orçamento": T, "assunto:orcamento": T, "de:ana@x.test": T[1:], "de:ana": T, "from:(ana OR joao) subject:site": T[1:],
    "orçamento -site": T[:1], "orçamento -de:mariana": T[1:], "{longo grande}": ["Grande", "Texto longo"], "longo OR grande": ["Grande", "Texto longo"],
    "tem:anexo": T[1:], "has:pdf": T[1:], "arquivo:acao": T[1:], "filename:proposta": T[1:], "tem:planilha": [], "cc:beto": T[1:], "cc:email": [],
    "para:dora de:ana@x.test": T[1:], "maior:50K": ["Grande"], "menor:50K assunto:grande": [], "lista:avisos": T[:1],
    "antes:2026/02/01": ["De janeiro"], "depois:2026/01/05 antes:2026/01/06": ["De janeiro"], "depois:2026/01/06 assunto:janeiro": [], "older_than:30d": ["De janeiro"],
    "newer_than:1d assunto:site": T[1:], "agulhaescondida": ["Texto longo"], "tesouro": ["Só HTML"], "100%_certo": ["100%_certo"], "100x": [],
    "is:unread assunto:site": T[1:], "está:com-estrela": [], "em:entrada de:mariana": T[:1], "em:enviados": [], "inexistente123": [], "maior:abc": [],
}.items():
    r = assuntos(q)
    ok(f"busca {q}", r == quer, r)
ok("busca normal não traz a lixeira; em:lixeira traz", len(assuntos("em:lixeira")) == 1)

print("Filtros")
ok("sem critério, sem ação ou com critério que não serve para filtro: recusa",
   all(filtro(b, **k)[0] == 400 for b, k in (("", {"lida": True}), ("a", {}), ("em:entrada", {"lida": True}), ("a depois:2026/1/1", {"lida": True}), ("a", {"encaminhar": "nada"}), ("a", {"marcador": "Não existe"}))))
sv.gravar("sogo", 'require ["imap4flags", "fileinto", "mailbox"]; if header :contains "subject" "sogo" { addflag "\\\\Flagged"; }' + 'if header :contains "subject" "nota-sogo" { fileinto :create "Do SOGo"; }'); sv('SETACTIVE "sogo"')
a("POST", "/marcadores", {"nome": "Clientes"}); a("POST", "/marcadores", {"nome": 'Ação "$${x}"'})
s, r = filtro("de:(joao@fora.test OR @clientes.test) assunto:proposta", marcador="Clientes", lida=True, arquivar=True); f1 = r.get("id")
ok("cria", s == 200, r)
for b, k in (("boleto", {"marcador": 'Ação "$${x}"', "estrela": True}), ("promoção imperdível", {"excluir": True}), ("assunto:relatorio", {"arquivar": True}),
             ("tem:pdf", {"estrela": True}), ("arquivo:nota maior:100", {"lida": True}), ("de:vip@x.test", {"nuncaSpam": True}), ("assunto:repasse", {"encaminhar": "carga@empresa-a.test"}), ("lista:jornal -assunto:urgente", {"arquivar": True})):
    s, r = filtro(b, **k); assert s == 200, (b, r)
ok("lista de volta como foi criado", [f["busca"] for f in a("GET", "/filtros")[1]][0].startswith("de:(joao") and len(a("GET", "/filtros")[1]) == 9)
x = uuid.uuid4().hex[:6]
casos = [
    ("Proposta", msg(f"PROPOSTA {x}a"), f"{x}a", {"Clientes": "Seen"}),
    ("sem combinar, fica na entrada", msg(f"Outra {x}b"), f"{x}b", {"INBOX": ""}),
    ("texto do corpo, com marcador de nome estranho", msg(f"Conta {x}c", "Seu BOLETO chegou"), f"{x}c", {"INBOX": "Flagged", 'A&AOcA4w-o \\"$${x}\\"': "Flagged"}),
    ("palavras em HTML, sem acento", msg(f"Oferta {x}d", "?", html="<p>PROMOCAO <b>imperdivel</b></p>"), f"{x}d", {"Trash": ""}),
    ("acento só no filtro ou só na mensagem", msg(f"Relatório {x}e"), f"{x}e", {"Archive": ""}),
    ("tipo de anexo", msg(f"Anexo {x}f", anexo="Contrato final.PDF"), f"{x}f", {"INBOX": "Flagged"}),
    ("nome de anexo com acento e tamanho", msg(f"Nota {x}g", anexo="Nôta fiscal çã.xml"), f"{x}g", {"INBOX": "Seen"}),
    ("spam continua indo para o Spam, mesmo se um filtro o arquivaria", msg(f"relatorio {x}h", spam=True), f"{x}h", {"Junk": ""}),
    ("'nunca enviar para o spam' salva", msg(f"Vip {x}i", de="vip@x.test", spam=True), f"{x}i", {"INBOX": ""}),
    ("a regra do SOGo continua valendo", msg(f"sogo {x}j"), f"{x}j", {"INBOX": "Flagged"}),
    ("negação", msg(f"urgente {x}k", List_Id="<jornal.x.test>"), f"{x}k", {"INBOX": ""}),
    ("lista de discussão", msg(f"comum {x}l", List_Id="<jornal.x.test>"), f"{x}l", {"Archive": ""}),
    ("dois filtros na mesma mensagem", msg(f"Proposta relatorio {x}m", "boleto"), f"{x}m", {"Clientes": "Seen Flagged", 'A&AOcA4w-o \\"$${x}\\"': "Seen Flagged"}),
]
for _, e, _, _ in casos: entregar(EU, e)
for nome, _, chave, quer in casos:
    r = onde(chave); ok(nome, r == quer, r)
entregar(EU, msg(f"Repasse {x}z")); c = imap("carga@empresa-a.test")
def chegou(): n = int(c.select("INBOX")[1][0]); return procurar(c, "SUBJECT", f"{x}z", f"{max(1, n - 20)}:*")
ok("encaminha e mantém a original", onde(f"{x}z") == {"INBOX": ""} and esperar(chegou, 25))

print("SOGo e Hmail juntos")
sv('SETACTIVE "sogo"')  # é o que o SOGo faz quando a pessoa salva as preferências nele
a("GET", "/eu"); esperar(lambda: '"hmail" ACTIVE' in sv("LISTSCRIPTS")); ok("abrir o Hmail reativa os filtros", True)
entregar(EU, msg(f"nota-sogo relatorio {x}n")); ok("e os dois valem", onde(f"{x}n") == {"Archive": "", "Do SOGo": "Flagged"}, onde(f"{x}n"))
sv('SETACTIVE ""'); sv('DELETESCRIPT "sogo"'); a("GET", "/eu"); esperar(lambda: '"hmail" ACTIVE' in sv("LISTSCRIPTS"))
entregar(EU, msg(f"relatorio {x}o")); ok("o script do SOGo pode sumir sem quebrar os filtros", onde(f"{x}o") == {"Archive": ""}, onde(f"{x}o"))
m.select("INBOX"); m.delete("Clientes"); entregar(EU, msg(f"proposta {x}p"))
ok("marcador apagado: a mensagem vai para o Arquivo, não se perde", onde(f"{x}p") == {"Archive": "Seen"}, onde(f"{x}p"))

print("Aplicar às mensagens que já existem")
a("POST", "/marcadores", {"nome": "Obras"})
s, r = filtro("assunto:orcamento", marcador="Obras", arquivar=True, estrela=True, aplicar=True); ok("aceita", s == 200, r)
esperar(lambda: assuntos("marcador:obras") == T); esperar(lambda: not assuntos("em:entrada assunto:orcamento"))
ok("marca, estrela e arquiva as antigas", onde("Orcamento antigo") == {"Obras": "Flagged"}, onde("Orcamento antigo"))
s, r = filtro("assunto:proposta", id=f1, estrela=True); entregar(EU, msg(f"proposta {x}q")); ok("alterar vale para as próximas", s == 200 and onde(f"{x}q") == {"INBOX": "Flagged"}, onde(f"{x}q"))
for f in a("GET", "/filtros")[1]: a("DELETE", "/filtros/" + f["id"])
ok("apagar todos remove o script", "hmail" not in sv("LISTSCRIPTS"))

print("Mensagens individuais")
p = msg(f"Papo {x}"); entregar(EU, p); entregar(EU, msg(f"Re: Papo {x}", ref=p["Message-ID"])); entregar(EU, msg(f"Re: Papo {x}", ref=p["Message-ID"]))
esperar(lambda: sum(c["quantas"] for c in lista(f"papo {x}")["conversas"]) == 3)
ok("agrupadas: uma linha", len(lista(f"papo {x}")["conversas"]) == 1)
ind = lista(f"papo {x}", ind=1)["conversas"]; ok("individuais: três linhas", len(ind) == 3 and all(c["quantas"] == 1 for c in ind), ind)
def agir(ac, ids): return a("POST", "/acoes", {"conversas": ids, "individual": True, "acao": ac, "visao": "entrada"})[0] == 200
ok("a leitura abre só ela", len(a("GET", f"/conversas/{ind[0]['id']}?visao=entrada&individual=1")[1]) == 1)
agir("lixeira", [ind[1]["id"]]); ok("excluir uma não leva as outras", [c["id"] for c in lista(f"papo {x}", ind=1)["conversas"]] == [ind[0]["id"], ind[2]["id"]])
agir("nao-lida", [ind[0]["id"]]); agir("lida", [ind[2]["id"]]); ok("lida vale só para ela", [c["naoLida"] for c in lista(f"papo {x}", ind=1)["conversas"]] == [True, False])
def cont(i): return next(q["naoLidas"] for q in a("GET", f"/pastas?individual={i}")[1] if q["papel"] == "entrada")
ok("os contadores seguem o modo", cont(1) >= cont(0) > 0 and lista(ind=1)["total"] > lista()["total"], (cont(0), cont(1)))
a("PUT", "/preferencias", {"agrupar": False}); ok("a escolha fica guardada na conta", a("GET", "/eu")[1]["preferencias"]["agrupar"] is False); a("PUT", "/preferencias", {"agrupar": True})

ruins = [n for n, v in rel if not v]
print(f"\n{len(rel) - len(ruins)} de {len(rel)} passaram", *ruins, sep="\n - " if ruins else "")
sys.exit(bool(ruins))
