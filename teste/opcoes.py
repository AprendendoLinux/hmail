"""Opções da conta pela API: resposta automática (com entregas de verdade), Outros contatos, página e idioma.
Usa gil (de férias), lia e elis (quem escreve)."""
import datetime, email, sys, time
from email.policy import default
from comum import Api, esperar, imap

falhas = 0
def ok(nome, cond, extra=""):
    global falhas
    falhas += not cond
    print(("  ok     " if cond else "  FALHOU ") + nome, extra if not cond else "", flush=True)
T = str(int(time.time()))
def entrar(quem):
    a = Api(20000); assert a.entrar(quem)[0] == 200; return a
gil, lia, elis = entrar("gil"), entrar("lia"), entrar("elis")
dia = lambda n=0: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()
BASE = {"ativa": True, "inicio": dia(-1), "fim": "", "assunto": "", "html": "", "texto": "", "simples": False, "soContatos": False, "fuso": "America/Sao_Paulo"}
ferias = lambda **k: gil("PUT", "/ferias", {**BASE, **k})
def mandar(de, assunto, para="gil@empresa-a.test"):
    r = de("POST", "/enviar", {"ref": "", "id": "", "de": "", "para": [{"nome": "Gil Teste", "email": para}], "cc": [], "cco": [], "assunto": assunto, "html": "", "texto": "oi", "simples": True, "anexos": [], "respostaA": "", "referencias": [], "encaminha": "", "origem": 0})
    assert r[0] == 200, r
def respostas(quem, trecho):
    m = imap(quem + "@empresa-a.test"); m.select("INBOX", readonly=True)
    ids = m.search(None, "HEADER", "Subject", f'"{trecho}"')[1][0].split()
    r = [email.message_from_bytes(m.fetch(i, "(RFC822)")[1][0][1], policy=default) for i in ids]; m.logout(); return [y for y in r if trecho in y["Subject"]]  # a busca do mailcow ignora palavras comuns, como "antes"
def chegou(quem, assunto):
    m = imap(quem + "@empresa-a.test"); m.select("INBOX", readonly=True); r = [m.fetch(i, "(BODY[HEADER.FIELDS (SUBJECT)])")[1][0][1].decode() for i in m.search(None, "SUBJECT", f'"{assunto}"')[1][0].split()]; m.logout(); return any(assunto in y for y in r)

for a in (gil, lia, elis): a("PUT", "/preferencias", {"desfazer": 0})
s, p = gil("GET", "/eu"); p = p["preferencias"]
ok("padrões", (p["pagina"], p["marcarLida"], p["idioma"], p["enviarArquivar"], p["botoesTexto"], p["guardarContatos"], p["ferias"]["ativa"]) == (50, 3, "", False, False, True, False), p)
ok("valores errados são recusados", [gil("PUT", "/preferencias", x)[0] for x in ({"pagina": 7}, {"idioma": "xx"}, {"marcarLida": 5})] == [400] * 3)
ok("datas erradas são recusadas", [ferias(**x)[0] for x in ({"inicio": ""}, {"inicio": dia(5), "fim": dia(2)}, {"inicio": dia(-9), "fim": dia(-3)}, {"fim": "ontem"})] == [400] * 4)
filtros = gil("GET", "/filtros")[1]
try:
    # 1. Ligada, com texto formatado, imagem e sinais que o Sieve usa.
    px = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    r = ferias(assunto='Férias "até" \\ ${d}', html=f'<p>{T}</p><div>Volto <b>dia 10</b> ${{1}} "aspas" ção.</div><img src="data:image/png;base64,{px}">'); ok("liga", r[0] == 200, r)
    ok("a preferência guarda", gil("GET", "/eu")[1]["preferencias"]["ferias"]["ativa"] is True)
    mandar(lia, f"Pedido {T}"); ok("quem escreve recebe a resposta", esperar(lambda: respostas("lia", f"Pedido {T}"), 30, .5))
    m = respostas("lia", f"Pedido {T}")[0]; html = m.get_body(("html",)).get_content(); txt = m.get_body(("plain",)).get_content()
    ok("assunto: o da pessoa e o original", m["Subject"] == f'Férias "até" \\ ${{d}} Re: Pedido {T}', m["Subject"]); ok("remetente e marca de automática", "gil@empresa-a.test" in m["From"] and m["Auto-Submitted"].startswith("auto-replied"), m["From"])
    ok("texto e formatação inteiros", '<b>dia 10</b> ${1} "aspas" ção.' in html.replace("&#34;", '"') and 'Volto dia 10 ${1} "aspas" ção.' in txt, html + txt); ok("a imagem vai junto", "cid:" in html and any(x.get_content_type() == "image/png" for x in m.walk()))
    ok("a mensagem original chegou", chegou("gil", f"Pedido {T}"))
    mandar(lia, f"Re: Outro {T}"); esperar(lambda: chegou("gil", f"Outro {T}"), 30, .5); time.sleep(2); ok("no máximo uma vez a cada 4 dias", not respostas("lia", f"Outro {T}"))
    # 2. Filtros e férias convivem no mesmo script.
    s, f = gil("POST", "/filtros", {"busca": f"assunto:arquive{T}", "acoes": {"arquivar": False, "lida": True, "estrela": True, "marcador": "", "excluir": False, "nuncaSpam": False, "encaminhar": ""}}); ok("filtro criado com as férias ligadas", s == 200, f)
    ferias(assunto="Fora", simples=True, texto=f"Só texto {T}\nsegunda linha")
    mandar(elis, f"Re: arquive{T}"); ok("responde também à mensagem filtrada", esperar(lambda: respostas("elis", f"arquive{T}"), 30, .5)); m = respostas("elis", f"arquive{T}")[0]
    ok("texto simples e um só Re:", m.get_content_type() == "text/plain" and m.get_content().replace("\r", "") == f"Só texto {T}\nsegunda linha\n" and m["Subject"] == f"Fora Re: arquive{T}", (m["Subject"], m.as_string()[-200:]))
    mandar(lia, f"Novo {T}"); ok("mudou o texto, responde de novo", esperar(lambda: respostas("lia", f"Novo {T}"), 30, .5))
    # 3. Só para os contatos.
    for c in gil("GET", "/contatos")[1]:
        if any(e.startswith(("elis@", "lia@")) for e in c["emails"]): gil("DELETE", "/contatos/" + c["id"])
    s, k = gil("POST", "/contatos", {"nome": "Elis", "emails": ["Elis@empresa-a.test"], "telefones": [], "empresa": "", "cargo": "", "notas": ""}); assert s == 200, k
    ok("só contatos", ferias(assunto="Contato", simples=True, texto="c" + T, soContatos=True)[0] == 200)
    mandar(lia, f"Estranho {T}"); mandar(elis, f"Conhecida {T}"); ok("o contato recebe", esperar(lambda: respostas("elis", f"Conhecida {T}"), 30, .5)); esperar(lambda: chegou("gil", f"Estranho {T}"), 20, .5); time.sleep(1); ok("quem não é contato não recebe", not respostas("lia", f"Estranho {T}"))
    # 4. Datas: ainda não começou.
    ferias(assunto="Futuro", simples=True, texto="f" + T, inicio=dia(2)); mandar(lia, f"Antes {T}"); esperar(lambda: chegou("gil", f"Antes {T}"), 30, .5); time.sleep(1.5); x = respostas("lia", f"Antes {T}"); ok("antes do primeiro dia não responde", not x, [str(m) for m in x])
    ok("desliga", ferias(ativa=False, assunto="Futuro")[0] == 200 and gil("GET", "/eu")[1]["preferencias"]["ferias"] ["assunto"] == "Futuro"); ok("o filtro continua", any(x["id"] == f["id"] for x in gil("GET", "/filtros")[1]))
    mandar(lia, f"Depois {T}"); esperar(lambda: chegou("gil", f"Depois {T}"), 30, .5); time.sleep(1.5); ok("desligada não responde", not respostas("lia", f"Depois {T}")); gil("DELETE", "/filtros/" + f["id"]); gil("DELETE", "/contatos/" + k["id"])
finally: ferias(ativa=False)
# 5. Outros contatos.
email_novo = f"nova{T}@empresa-b.test"; outros = lambda: [x["email"] for x in lia("GET", "/contatos/outros")[1]]
ok("quem recebeu entra em Outros contatos", "gil@empresa-a.test" in outros(), outros()[:9]); s = lia("GET", "/pessoas?escrever=1")[1]; ok("e completa o endereço", any(x["email"] == "gil@empresa-a.test" for x in s))
lia("PUT", "/preferencias", {"guardarContatos": False}); lia("DELETE", "/contatos/outros", {"email": "gil@empresa-a.test"}); ok("dá para tirar", "gil@empresa-a.test" not in outros()); mandar(lia, f"Sem guardar {T}"); esperar(lambda: chegou("gil", f"Sem guardar {T}"), 30, .5); time.sleep(1); ok("com a opção desligada, ninguém entra", "gil@empresa-a.test" not in outros())
lia("PUT", "/preferencias", {"guardarContatos": True}); mandar(lia, f"Guardar {T}"); ok("religada, volta a guardar", esperar(lambda: "gil@empresa-a.test" in outros(), 20, .5))
# 6. Página.
x = lia("GET", "/conversas?visao=todos&pagina=2&por=10")[1]; ok("página de 10", len(x["conversas"]) <= 10 and x["pagina"] == 2 and len(lia("GET", "/conversas?visao=todos&pagina=1&por=100")[1]["conversas"]) == min(100, x["total"]), x["total"])
for a in (gil, lia, elis): a("PUT", "/preferencias", {"desfazer": 5})
print("falhas:", falhas); sys.exit(falhas > 0)
