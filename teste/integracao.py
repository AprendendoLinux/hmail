"""Teste de integração contra o mailcow de teste: python3 teste/integracao.py

Usa a caixa bruno@empresa-a.test (apaga tudo o que houver nela) e uma segunda
conexão IMAP que faz o papel do Outlook."""
import sys, time, uuid
from comum import Api, esperar, imap, procurar
from povoar import msg, por

EU = "bruno@empresa-a.test"
rel = []


def ok(nome, cond, extra=""):
    rel.append((nome, bool(cond)))
    print(("  ok   " if cond else "  FALHOU ") + nome, extra, flush=True)


def limpar(m):
    m.select("INBOX")
    for l in m.list()[1]:
        nome = l.decode().rsplit('"/" ', 1)[1].strip('"')
        if m.select(f'"{nome}"')[0] == "OK":
            m.uid("STORE", "1:*", "+FLAGS", r"(\Deleted)"); m.expunge()
        if nome not in ("INBOX", "Trash", "Archive", "Sent", "Drafts", "Junk"):
            m.select("INBOX"); m.delete(f'"{nome}"')
    m.select("INBOX")


def uids(m, pasta, mid):
    m.select(f'"{pasta}"')
    return procurar(m, "MESSAGE-ID", f"<{mid}@teste.hmail>")


def sinais(m, pasta, mid):
    u = uids(m, pasta, mid)
    return m.uid("FETCH", u[0], "(FLAGS)")[1][0].decode() if u else None


out = imap(EU)
limpar(out)

print("Login")
a = Api(20000)
ok("sem login não entra", a("GET", "/pastas")[0] == 401)
ok("senha errada é recusada", a.entrar("bruno", "errada")[0] == 401)
ok("host não cadastrado é recusado", Api(20000, "outro.com").entrar("bruno")[0] == 403)
ok("outro domínio nesta página é recusado", a.entrar("ana@empresa-b.test")[0] == 400)
s, r = a.entrar("bruno")
ok("'bruno' vira bruno@empresa-a.test", r.get("email") == EU, r)
b = Api(20001)
ok("'ana' em cada domínio é uma pessoa", b.entrar("ana")[1].get("email") == "ana@empresa-b.test")
c = Api(20001); c.cookie = a.cookie
ok("sessão de um domínio não vale no outro", c("GET", "/pastas")[0] == 401)
ok("sem o cabeçalho X-Hmail a escrita é barrada", a("POST", "/acoes", {}, **{"X-Hmail": "0"})[0] == 403)


def pastas(): return {p["nome"]: p for p in a("GET", "/pastas")[1]}
def lista(visao="entrada", q=""): return a("GET", f"/conversas?visao={visao}&pagina=1&q={q}")[1]["conversas"]
def acao(ac, ids, visao="entrada", marcador=0):
    r = a("POST", "/acoes", {"conversas": ids, "acao": ac, "visao": visao, "marcador": marcador})
    assert r[0] == 200, r
def achar(assunto, visao="entrada"): return next((x for x in lista(visao) if x["assunto"] == assunto), None)


esperar(lambda: "INBOX" in pastas() and pastas()["INBOX"]["total"] == 0)
x = uuid.uuid4().hex[:8]

print("Tempo real")
por(out, "INBOX", msg("Cli <cli@x.test>", EU, "Pedido", "Quero comprar", 1, f"{x}1"))
ok("mensagem nova aparece sozinha", True, f"{esperar(lambda: achar('Pedido')):.2f}s")
out.select("INBOX"); out.uid("STORE", uids(out, "INBOX", x + "1")[0], "+FLAGS", r"(\Seen)")
ok("lida no Outlook aparece aqui", True, f"{esperar(lambda: not achar('Pedido')['naoLida']):.2f}s")
por(out, "Sent", msg(EU, "cli@x.test", "Re: Pedido", "Claro!", .5, f"{x}2", [x + "1"]), r"(\Seen)")
esperar(lambda: achar("Pedido")["quantas"] == 2)
ok("enviada e recebida formam uma conversa", len(lista()) == 1)
# A ponte: duas conversas soltas que uma terceira mensagem une.
por(out, "INBOX", msg("Cli <cli@x.test>", EU, "Solta A", "a", 5, f"{x}a")); por(out, "INBOX", msg("Cli <cli@x.test>", EU, "Solta B", "b", 4, f"{x}b"))
esperar(lambda: len(lista()) == 3)
por(out, "INBOX", msg("Cli <cli@x.test>", EU, "Une", "c", 3, f"{x}c", [x + "a", x + "b"]))
esperar(lambda: len(lista()) == 2)
ok("mensagem que cita duas conversas as une", achar("Solta A")["quantas"] == 3)

# O Dovecot troca o diário do índice de pastas a cada ~8 KB de mudanças e emudece a escuta de quem não renova.
demoras = []
for i in range(4):
    for k in range(50): out.create(f"Rodizio{k % 5}"); out.delete(f"Rodizio{k % 5}")
    time.sleep(1.6); por(out, "INBOX", msg("Cli <cli@x.test>", EU, f"Rodizio {i}", "r", 9, f"{x}r{i}")); demoras.append(esperar(lambda: achar(f"Rodizio {i}")))
    out.select("INBOX"); out.uid("STORE", uids(out, "INBOX", f"{x}r{i}")[0], "+FLAGS", r"(\Deleted)"); out.expunge(); esperar(lambda: not achar(f"Rodizio {i}"))
ok("os avisos continuam depois de muita mudança nas pastas", max(demoras) < 3, " ".join(f"{d:.2f}s" for d in demoras))

print("Marcadores")
s, r = a("POST", "/marcadores", {"nome": "Clientes", "cor": "verde"}); m1 = r["id"]
s, r = a("POST", "/marcadores", {"nome": "Ação é útil", "pai": m1, "cor": ""}); m2 = r["id"]
ok("marcador duplicado é recusado", a("POST", "/marcadores", {"nome": "clientes"})[0] == 400)
ok("nome inválido é recusado", a("POST", "/marcadores", {"nome": "a//b"})[0] == 400)
ok("aparece como pasta no Outlook, com acento", any(b"Clientes/A&" in l for l in out.list()[1]))
cid = achar("Pedido")["id"]
acao("marcar", [cid], marcador=m1); acao("marcar", [cid], marcador=m2)
ok("dois marcadores = cópia em duas pastas", len(uids(out, "Clientes", x + "1")) == 1 and len(uids(out, "Clientes/A&AOcA4w-o &AOk- &APo-til", x + "1")) == 1)
acao("marcar", [cid], marcador=m1)
ok("marcar de novo não duplica", len(uids(out, "Clientes", x + "1")) == 1)
v = achar("Pedido")
ok("a lista mostra uma conversa só, com os marcadores", v["quantas"] == 2 and {e["nome"] for e in v["etiquetas"]} >= {"Clientes", "Clientes/Ação é útil", "INBOX"}, (v["quantas"], v["etiquetas"]))
out.select("Clientes"); out.uid("STORE", uids(out, "Clientes", x + "1")[0], "+FLAGS", r"(\Flagged)")
esperar(lambda: achar("Pedido")["estrela"])
ok("estrela dada numa cópia chega às outras", True, f"{esperar(lambda: 'Flagged' in sinais(out, 'INBOX', x + '1')):.2f}s")
acao("nao-lida", [cid])
ok("não lida vale em todas as cópias", "Seen" not in sinais(out, "INBOX", x + "1") and "Seen" not in sinais(out, "Clientes", x + "1"))

print("Arquivar e remover marcador")
acao("arquivar", [cid])
ok("sai da entrada e fica nos marcadores", not achar("Pedido") and not uids(out, "INBOX", x + "1") and uids(out, "Clientes", x + "1") and not uids(out, "Archive", x + "1"))
acao("desmarcar", [cid], f"marcador:{m1}", m1); acao("desmarcar", [cid], f"marcador:{m2}", m2)
ok("sem nenhum marcador, vai para o Arquivo (nada se perde)", len(uids(out, "Archive", x + "1")) == 1)
ok("continua em Todos os e-mails", achar("Pedido", "todos"))
acao("entrada", [cid], "todos")
ok("volta para a entrada", achar("Pedido") and not uids(out, "Archive", x + "1"))

print("Outro programa apagou a outra cópia sem o Hmail saber")
acao("marcar", [cid], marcador=m1)
u = uids(out, "Clientes", x + "1")[0]
out.uid("STORE", u, "+FLAGS", r"(\Deleted)"); out.expunge()
acao("arquivar", [cid])  # logo em seguida, antes de a sincronização terminar
ok("arquivar confere no servidor e não perde a mensagem", uids(out, "Archive", x + "1") or uids(out, "Clientes", x + "1"))
acao("entrada", [cid], "todos")

print("Lixeira e spam")
acao("marcar", [cid], marcador=m1)
acao("lixeira", [cid])
ok("excluir tira de todas as pastas e deixa uma cópia na lixeira",
   len(uids(out, "Trash", x + "1")) == 1 and not uids(out, "INBOX", x + "1") and not uids(out, "Clientes", x + "1"))
ok("some das outras listas e aparece na lixeira", not achar("Pedido", "todos") and achar("Pedido", "lixeira"))
acao("entrada", [cid], "lixeira")
ok("restaurar: recebida na entrada, enviada em Enviados", len(uids(out, "INBOX", x + "1")) == 1 and len(uids(out, "Sent", x + "2")) == 1)
acao("marcar", [cid], marcador=m1)
out.select("INBOX"); out.uid("MOVE", uids(out, "INBOX", x + "1")[0], "Trash")
ok("excluir no Outlook tira também dos marcadores", True, f"{esperar(lambda: not uids(out, 'Clientes', x + '1')):.2f}s")
ok("e a mensagem segue recuperável na lixeira", len(uids(out, "Trash", x + "1")) == 1)
sid = achar("Solta A")["id"]
acao("spam", [sid]); ok("spam vai para Junk", len(uids(out, "Junk", x + "a")) == 1)
acao("nao-spam", [sid], "spam"); ok("não é spam volta para a entrada", len(uids(out, "INBOX", x + "a")) == 1)

print("Pastas e busca")
out.select("INBOX"); out.create("Criada-Fora"); out.subscribe("Criada-Fora")
ok("pasta criada no Outlook vira marcador", True, f"{esperar(lambda: 'Criada-Fora' in pastas()):.2f}s")
out.delete("Criada-Fora")
ok("e some quando é apagada", True, f"{esperar(lambda: 'Criada-Fora' not in pastas()):.2f}s")
ok("busca acha por assunto", len(lista("todos", "solta")) == 1 and not lista("todos", "inexistente%25"))
ok("caixa alheia é inacessível", b("GET", f"/conversas/{sid}?visao=todos")[0] == 404 and b("POST", "/acoes", {"conversas": [sid], "acao": "lixeira", "visao": "entrada"})[0] == 200 and achar("Solta A"))

print("Contatos")
s, r = a("POST", "/contatos", {"nome": "Júlio Martins", "emails": ["julio@padaria.test"], "telefones": ["+55 11 98888-7777"], "empresa": "Padaria; Central, Ltda", "cargo": "Dono", "notas": "linha 1\nlinha 2"})
ok("cria contato no SOGo", s == 200, r); kid = r.get("id", "")
k = next((k for k in a("GET", "/contatos")[1] if k["id"] == kid), {})
ok("lê de volta igual", k.get("nome") == "Júlio Martins" and k.get("notas") == "linha 1\nlinha 2" and k.get("telefones") == ["+55 11 98888-7777"] and k.get("empresa") == "Padaria, Central, Ltda", k)
ok("altera", a("PUT", f"/contatos/{kid}", {**k, "cargo": "Sócio"})[0] == 200 and any(z["cargo"] == "Sócio" for z in a("GET", "/contatos")[1]))
ok("e-mail inválido é recusado", a("POST", "/contatos", {"nome": "x", "emails": ["nada"]})[0] == 400)
for z in a("GET", "/contatos")[1]:
    a("DELETE", f"/contatos/{z['id']}")
ok("apaga", a("GET", "/contatos")[1] == [])

print("Segurança")
ok("imagem apontando para a rede interna é barrada", all(a("GET", "/imagem?u=" + u)[0] == 404 for u in ("http://127.0.0.1:8080/api/saude", "http://172.16.200.3/", "http://nginx/", "http://169.254.169.254/", "file:///etc/passwd")))
ok("sair encerra a sessão", a("POST", "/sair")[0] == 200 and a("GET", "/eu")[0] == 401)

ruins = [n for n, v in rel if not v]
print(f"\n{len(rel) - len(ruins)} de {len(rel)} passaram", *ruins, sep="\n - " if ruins else "")
sys.exit(bool(ruins))
