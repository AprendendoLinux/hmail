"""Anexos: entrega na caixa da Ana mensagens com PDF, fotos, Word, planilha e arquivos hostis, e confere a API.
python3 teste/anexos.py"""
import email.message, io, json, mimetypes, pathlib, subprocess, sys, time, zipfile
from comum import RAIZ, Api, entregar, esperar

P = RAIZ / "dados/anexos-teste"
if not (P / "toque.wav").exists():
    P.mkdir(parents=True, exist_ok=True)
    subprocess.run(["docker", "run", "--rm", "-v", f"{RAIZ}/teste:/t:ro", "-v", f"{P}:/saida", "python:3.13-slim", "sh", "-c",
                    "pip install -q --root-user-action=ignore reportlab python-docx openpyxl pillow && python /t/anexos-gerar.py /saida"], check=True)
falhas = 0


def ok(nome, certo, extra=""):
    global falhas
    falhas += not certo
    print("  ok    " if certo else "  FALHOU", nome, "" if certo else extra)


marca = str(int(time.time()))
for assunto, nomes in {"Anexos para ver": ["proposta.pdf", "paisagem.jpg", "contrato.docx", "vendas.xlsx", "clientes.csv", "notas.txt", "toque.wav", "backup.zip"],
                       "Anexos hostis": ["script.pdf", "com-senha.pdf", "quebrado.pdf", "desenho.svg", "pagina.html", "bomba.docx"], "Um PDF": ["proposta.pdf"]}.items():
    m = email.message.EmailMessage()
    m["From"], m["To"], m["Subject"], m["Message-ID"] = "Bruno <bruno@empresa-a.test>", "ana@empresa-a.test", f"{assunto} {marca}", f"<{marca}.{len(nomes)}@x.test>"
    m["Date"] = email.utils.formatdate(localtime=True)
    m.set_content("Segue em anexo.")
    for n in nomes:
        t = (mimetypes.guess_type(n)[0] or "application/octet-stream").split("/")
        m.add_attachment((P / n).read_bytes(), maintype=t[0], subtype=t[1], filename=n)
    entregar("ana@empresa-a.test", m)

a = Api()
ok("entra", a.entrar("ana")[0] == 200)
achar = lambda t: next((c for c in a("GET", "/conversas?visao=entrada&pagina=1")[1]["conversas"] if c["assunto"] == t), None)
esperar(lambda: achar(f"Um PDF {marca}") and achar(f"Anexos hostis {marca}") and achar(f"Anexos para ver {marca}"))
for t, quantos in ("Anexos para ver", 8), ("Anexos hostis", 6):
    c = achar(f"{t} {marca}")
    i = a("GET", f"/conversas/{c['id']}?visao=entrada")[1][0]["id"]
    ps = a("GET", f"/mensagens/{i}/corpo")[1]["partes"]
    ok(f"{t}: {quantos} partes", len(ps) == quantos, ps)
    for p in ps:
        _, b = a("GET", f"/mensagens/{i}/partes/{p['n']}")
        d, h = a.cabecalhos["Content-Disposition"].split(";")[0], a.cabecalhos
        dentro = p["nome"].endswith((".jpg", ".wav"))
        ok(f"{p['nome']}: {'abre' if dentro else 'só baixa'}, isolado", d == ("inline" if dentro else "attachment") and "sandbox" in h["Content-Security-Policy"] and h["X-Content-Type-Options"] == "nosniff"
           and (dentro or h["Content-Type"] == "application/octet-stream"), dict(h))
    s, z = a("GET", f"/mensagens/{i}/anexos.zip")
    z = zipfile.ZipFile(io.BytesIO(z))
    ok("todos num zip, iguais aos originais", s == 200 and sorted(z.namelist()) == sorted(p["nome"] for p in ps) and all(z.read(n) == (P / n).read_bytes() for n in z.namelist()), z.namelist())
b = Api(); b.entrar("bruno")
ok("outra pessoa não baixa", b("GET", f"/mensagens/{i}/anexos.zip")[0] == 400 and b("GET", f"/mensagens/{i}/partes/0")[0] == 400)
ok("sem entrar, também não", Api()("GET", f"/mensagens/{i}/anexos.zip")[0] == 401)
(P / "marca").write_text(marca)
print(f"{falhas} falhas"); sys.exit(falhas > 0)
