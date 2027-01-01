"""A busca por texto depois de apagar, recriar e renomear pastas: python3 teste/indice.py [fora|resto|aberta|hmail|normal]

Usa a caixa fts@empresa-a.test (cria se não existir e apaga tudo nela). Sem parte, roda todas.
  fora    outro programa apaga a pasta no meio da preparação do índice e a recria: o Hmail conserta
  resto   o que um conserto interrompido deixaria na pasta: o Hmail desfaz sem perder nada
  aberta  outro programa recria uma pasta que o Hmail já tinha aberto: as mensagens novas aparecem, e dá para mover para ela
  hmail   o próprio Hmail apaga e renomeia: o defeito nem acontece
  normal  pastas com mensagens de todo tipo, sem defeito: o Hmail não mexe em nada
"""
import sys, time
from email.message import EmailMessage
from urllib.parse import quote
from comum import Api, esperar, imap
from perfil import garantir_caixa

U = "fts@empresa-a.test"
falhas = 0
def ok(nome, certo, x=""):
    global falhas; falhas += not certo; print("  ok  " if certo else "  FALHOU", nome, "" if certo else x, flush=True)

ENCHE = ["Bom dia! Conforme combinado, segue a proposta atualizada com o detalhamento das entregas.", "Precisamos confirmar o orçamento até quinta-feira, porque a transportadora fecha a agenda.",
         "Hello, please find attached the updated agreement. Everything should be working as expected.", "Recebemos o pagamento referente à última fatura; obrigado pela atenção.",
         "Sehr geehrte Damen und Herren, anbei erhalten Sie die gewünschten Unterlagen.", "La reunión quedó programada para el miércoles a las once de la mañana."]
n = int(time.time()) % 100000 * 100
def letras(k): return "".join("bdfgkmpqvx"[int(c)] for c in str(k)) + "k"  # sem final que pareça plural ou verbo

def carta(tipo):
    """Mensagem com uma palavra só dela no fim, depois do que o Hmail guarda no banco (1.200 letras)."""
    global n; n += 1; rara = "zimbro" + letras(n); m = EmailMessage(); m["From"], m["To"], m["Subject"], m["Message-ID"] = f"Pessoa {n} <p{n}@x.test>", U, f"Assunto {n}", f"<i{n}@x.test>"
    linhas = [ENCHE[(n + i) % 6] for i in range(22)]; texto = "\n".join(linhas) + f"\n{rara} fim\n"
    if tipo == "html": m.set_content("<html><style>p{color:red}</style><body>" + "".join(f"<p>{x}</p>" for x in linhas) + f"<p><b>{rara}</b> fim</p></body></html>", subtype="html")
    elif tipo == "base64": m.set_content(texto, cte="base64")
    elif tipo == "latin": m.set_content(texto.replace("ñ", "n"), charset="iso-8859-1", cte="quoted-printable")
    elif tipo == "anexo": m.set_content(texto); m.add_attachment(b"%PDF-1.4 x", maintype="application", subtype="pdf", filename="a.pdf")
    elif tipo == "curta": m.set_content(f"ok {rara}")
    else: m.set_content(texto)
    return m.as_bytes(), rara

TIPOS = ["texto", "html", "base64", "latin", "anexo", "curta"]
def poe(m, pasta, q, tipos=TIPOS):
    r = []
    for i in range(q):
        b, rara = carta(tipos[i % len(tipos)])
        k = m
        for _ in range(6):  # logo depois de recriar, o mailcow às vezes ainda vê a pasta antiga, e só uma conexão nova vê a certa
            s = k.append(pasta, r"(\Flagged)" if i % 2 else None, None, b)
            if s[0] == "OK": break
            time.sleep(.3); k = imap(U)
        assert s[0] == "OK", s; r.append(rara)
    return r
def estado(m, pasta, raras):
    """(mensagens, com estrela, palavras que a busca do servidor não acha, uids)"""
    m = imap(U)  # a que já usou a pasta pode estar vendo a antiga
    s = m.select(pasta, readonly=True)
    if s[0] != "OK": time.sleep(.5); m = imap(U); s = m.select(pasta, readonly=True)
    assert s[0] == "OK", s; v = lambda *q: (m.uid("SEARCH", None, *q)[1][0] or b"").split()
    r = len(v("ALL")), len(v("FLAGGED")), [x for x in raras if len(v("BODY", x)) != 1], v("ALL"); m.logout(); return r

garantir_caixa("fts"); a = Api(20000); esperar(lambda: a.entrar("fts")[0] == 200, 20, 1)
partes = sys.argv[1:] or ["fora", "resto", "aberta", "hmail", "normal"]; M = imap(U); I = str(int(time.time()) % 100000)
ids = lambda: {p["nome"]: p["id"] for p in a("GET", "/pastas")[1]}
acha = lambda q: len(a("GET", "/conversas?q=" + quote(q))[1].get("conversas") or [])
for l in M.list()[1]:
    p = l.decode().rsplit('"/" ', 1)[1].strip('"')
    if p[:2] in ("F-", "H-", "N-", "R-"): M.delete(p)

if "fora" in partes:
    casos, quebradas = [], 0
    m = imap(U); m.create("base")
    if int(m.select("base", readonly=True)[1][0]) < 60: m.unselect(); poe(m, "base", 60, ["texto"])
    m.logout()
    for i in range(9):  # em três delas a pasta antiga era bem maior do que a nova
        p = f"F-{I}-{i}"; m = imap(U); m.create(p)
        if i % 3 == 2: m.select("base", readonly=True); m.uid("COPY", "1:*", p); m.unselect(); m.select(p, readonly=True); m.uid("SEARCH", None, "BODY", "hmail"); m.unselect()
        poe(m, p, 4, ["texto"]); m.delete(p); m.create(p); m.logout(); m = imap(U); raras = poe(m, p, 6); m.logout(); casos.append((p, raras))
    # Antes de o Hmail agir, a busca do servidor realmente falha?
    M = imap(U)
    for p, r in casos: quebradas += bool(estado(M, p, r)[2])
    ok(f"o defeito aconteceu ({quebradas} de 9 pastas)", quebradas >= 2)
    try: t = esperar(lambda: all(not estado(M, p, r)[2] for p, r in casos), 45, 1); ok(f"o Hmail consertou todas em {t:.0f} s", True)
    except AssertionError: ok("o Hmail consertou todas", False, [(p, estado(M, p, r)[2]) for p, r in casos])
    time.sleep(2); e = [estado(M, p, r) for p, r in casos]; ok("nenhuma mensagem a mais ou a menos", all(x[0] == 6 for x in e), [x[0] for x in e]); ok("as estrelas continuam", all(x[1] == 3 for x in e), [x[1] for x in e])
    ok("a busca do Hmail acha a palavra do fim do texto", all(acha(r[0]) == 1 for _, r in casos), [acha(r[0]) for _, r in casos])
    time.sleep(6); ok("consertada uma vez, não mexe de novo", [estado(M, p, r)[3] for p, r in casos] == [x[3] for x in e])

if "resto" in partes:
    p = f"F-{I}-r"; m = imap(U); m.create(p); raras = poe(m, p, 4); m.select(p); m.uid("COPY", "1:2", p); m.noop(); m.uid("STORE", "5:6", "+FLAGS", "($HmailCopia)"); m.uid("STORE", "4", "+FLAGS", "($HmailCopia)")  # a 4 já não tem original
    for _ in range(5): m.append(p, r"(\Seen \Deleted $HmailVazia)", None, b"Subject: -\r\n\r\n")
    m.logout(); sinais = lambda: (estado(M, p, raras)[3], [x for k in ("$HmailCopia", "$HmailVazia") for x in contar(p, k)])
    def contar(p, k): m = imap(U); m.select(p, readonly=True); r = (m.uid("SEARCH", None, "KEYWORD", k)[1][0] or b"").split(); m.logout(); return r
    try: esperar(lambda: sinais() == ([b"1", b"2", b"3", b"4"], []), 30, 1); ok("sobras de um conserto interrompido somem; as mensagens ficam", True)
    except AssertionError: ok("sobras de um conserto interrompido somem; as mensagens ficam", False, sinais())

if "aberta" in partes:
    tempos = []; quantas = lambda p: len(a("GET", f"/conversas?visao=marcador:{ids().get(p, 0)}")[1].get("conversas") or [])
    for i in range(3):
        p = f"F-{I}-a{i}"; M.create(p); m = imap(U); poe(m, p, 3, ["texto"]); esperar(lambda: p in ids() and quantas(p) == 3, 70); acha("combinado"); time.sleep(.5)
        m.logout(); m = imap(U); m.delete(p); m.create(p); m.logout(); m = imap(U); raras = poe(m, p, 2, ["texto"]); m.logout()
        try: tempos.append(esperar(lambda: quantas(p) == 2, 20))
        except AssertionError: tempos.append(99)
    ok(f"pasta recriada por outro programa aparece com as mensagens novas (até {max(tempos):.1f} s)", max(tempos) < 15, tempos)
    fora = imap(U); raras = poe(fora, "INBOX", 1, ["texto"]); esperar(lambda: acha(raras[0]) == 1, 20); c = a("GET", "/conversas?q=" + raras[0])[1]["conversas"][0]
    s, r = a("POST", "/acoes", {"conversas": [c["id"]], "acao": "marcar", "visao": "entrada", "marcador": ids()[p]}); ok("e dá para pôr o marcador numa mensagem", s == 200 and bool(esperar(lambda: quantas(p) == 3, 10)), r); fora.logout()

if "hmail" in partes:
    ruins, lentas = [], []
    for i in range(10):
        nome = f"H-{I}-{i}"; s, r = a("POST", "/marcadores", {"nome": nome}); assert s == 200, r; d = r["id"]; w = imap(U); poe(w, nome, 4, ["texto"])  # e apaga logo em seguida, com o índice ainda por fazer
        t = time.time(); s, r = a("DELETE", f"/marcadores/{d}"); assert s == 200, r; w.logout(); lentas.append(time.time() - t); m = imap(U); m.create(nome); raras = poe(m, nome, 6); ruins += [nome] * bool(estado(m, nome, raras)[2]); m.logout()
    ok(f"apagar pelo Hmail e recriar: a busca já acha tudo, sem conserto (apagar levou até {max(lentas):.1f} s)", not ruins, ruins)
    nome = f"R-{I}"; M.create(nome); esperar(lambda: nome in ids()); d = ids()[nome]; poe(M, nome, 12); t = time.time(); s, r = a("PATCH", f"/marcadores/{d}", {"nome": nome + "-b"}); d = time.time() - t; M = imap(U); M.sock.settimeout(20); t = time.time()
    try: raras = poe(M, nome + "-b", 4); ok(f"renomear com mensagens chegando não trava a pasta ({d:.1f} s, e gravar {time.time() - t:.1f} s)", s == 200 and time.time() - t < 5 and not estado(M, nome + "-b", raras)[2], r)
    except Exception as x: ok("renomear com mensagens chegando não trava a pasta", False, x); M = imap(U)

if "normal" in partes:
    casos = []
    for i in range(3): p = f"N-{I}-{i}"; M.create(p); raras = poe(M, p, 18 if i else 1, TIPOS if i < 2 else ["curta"]); casos.append((p, raras, estado(M, p, raras)))
    esperar(lambda: casos[-1][0] in ids(), 20); time.sleep(12); ok("pastas sem defeito ficam como estavam", all(estado(M, p, r)[3] == e[3] for p, r, e in casos))
print("falhas:", falhas); sys.exit(bool(falhas))
