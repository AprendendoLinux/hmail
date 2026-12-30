"""Gera em /saida os arquivos do teste de anexos. Roda num contêiner, chamado por anexos.py."""
import csv, io, math, random, struct, sys, wave, zipfile
from datetime import date
from docx import Document
from openpyxl import Workbook
from PIL import Image, ImageDraw
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.pdfgen import canvas

S = sys.argv[1] + "/"


def pdf(nome, paginas=1, senha=None, script=None):
    c = canvas.Canvas(S + nome, pagesize=A4, encrypt=StandardEncryption(senha) if senha else None)
    if script:
        c._doc.Catalog.OpenAction = c._doc.Reference(__import__("reportlab.pdfbase.pdfdoc", fromlist=["x"]).PDFDictionary({"S": "/JavaScript", "JS": script}))
    for n in range(1, paginas + 1):
        w, h = landscape(A4) if n == 3 else A4
        c.setPageSize((w, h))
        c.setFillColorRGB(.23, .27, .77); c.rect(40, h - 90, w - 80, 50, fill=1, stroke=0)
        c.setFillColorRGB(1, 1, 1); c.setFont("Helvetica-Bold", 20); c.drawString(56, h - 72, f"Proposta comercial - página {n}")
        c.setFillColorRGB(.1, .1, .1); c.setFont("Helvetica", 12)
        for k in range(28):
            c.drawString(56, h - 130 - k * 16, f"Linha {k + 1}: instalação e manutenção, item {n}.{k + 1}")
        if n == 1:
            c.setFillColorRGB(.1, .2, .8); c.drawString(56, 60, "https://henrique.tec.br"); c.linkURL("https://henrique.tec.br", (56, 55, 200, 75))
        c.bookmarkPage(f"p{n}")
        c.showPage()
    c.save()


pdf("proposta.pdf", 5); pdf("com-senha.pdf", 1, "1234"); pdf("script.pdf", 1, None, "app.alert('invadido')")
im = Image.new("RGB", (2400, 1600)); d = ImageDraw.Draw(im)
for y in range(1600):
    d.line([(0, y), (2400, y)], fill=(40 + y // 12, 90 + y // 16, 200 - y // 14))
d.polygon([(0, 1600), (800, 700), (1500, 1600)], fill=(40, 90, 60)); d.polygon([(900, 1600), (1700, 500), (2400, 1600)], fill=(30, 70, 50)); d.ellipse([1850, 180, 2110, 440], fill=(255, 220, 120))
im.save(S + "paisagem.jpg", quality=80); im.resize((300, 200)).save(S + "pequena.png")

w = Document(); w.add_heading("Contrato de serviço", 0); w.add_paragraph("Texto com acentuação e "), w.paragraphs[-1].add_run("negrito").__setattr__("bold", True)
t = w.add_table(2, 2); t.style = "Table Grid"; t.cell(0, 0).text = "Item"; t.cell(0, 1).text = "Valor"; t.cell(1, 0).text = "Instalação"; t.cell(1, 1).text = "R$ 300,00"
w.add_picture(S + "pequena.png"); w.save(S + "contrato.docx")
x = Workbook(); a = x.active; a.title = "Vendas"; a.append(["Produto", "Preço", "Data", "Margem"])
for i in range(30):
    a.append([f"Produto {i + 1}", 1234.5 + i, date(2026, 12, 1 + i % 28), .125])
for r in a.iter_rows(min_row=2):
    r[1].number_format = "#,##0.00"; r[2].number_format = "dd/mm/yyyy"; r[3].number_format = "0.0%"
x.create_sheet("Resumo").append(["Total", 99]); x.save(S + "vendas.xlsx")
with open(S + "clientes.csv", "w", encoding="cp1252", newline="") as f:
    csv.writer(f, delimiter=";").writerows([["Nome", "Cidade", "Valor"], ["José", 'São "Zé"; do Sul', "10,50"], ["Ana\nMaria", "Niterói", "7"]])
open(S + "notas.txt", "w").write("Anotações\n<script>parent.invadido=1</script>\n" + "linha de texto\n" * 80)
open(S + "desenho.svg", "w").write('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" onload="parent.invadido=1"><script>parent.invadido=1</script><circle cx="200" cy="150" r="120" fill="#d4492a"/></svg>')
open(S + "pagina.html", "w").write("<script>parent.invadido=1</script><h1>oi</h1>")
z = zipfile.ZipFile(S + "backup.zip", "w"); z.writestr("a.txt", "a"); z.close()
open(S + "quebrado.pdf", "wb").write(b"%PDF-1.4 isto nao e um pdf %%EOF")
# Um "Word" que abre em 300 MB: tem de ser recusado sem travar.
z = zipfile.ZipFile(S + "bomba.docx", "w", zipfile.ZIP_DEFLATED); z.writestr("word/document.xml", b"\0" * (300 << 20)); z.close()
o = wave.open(S + "toque.wav", "wb"); o.setnchannels(1); o.setsampwidth(2); o.setframerate(8000)
o.writeframes(b"".join(struct.pack("<h", int(8000 * math.sin(i / 3))) for i in range(8000))); o.close()
