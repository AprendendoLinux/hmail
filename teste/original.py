"""Prepara o teste de "Mostrar original" na caixa da Ana: python3 teste/original.py"""
import email.header, email.utils, time
from comum import entregar, imap, procurar

m = imap("ana@empresa-a.test"); m.select("INBOX")
agora = time.time(); d = lambda s: email.utils.formatdate(agora - s, localtime=True)
RECEBIDA = f"Received: from o20.loja.test (o20.loja.test [159.183.81.70])\r\n\tby mail.empresa-a.test (Postcow) with ESMTPS id 1\r\n\tfor <ana@empresa-a.test>; {d(0)}\r\n"
def msg(assunto, quem, resto="", corpo="Seu pedido saiu.\r\n<script>alert(1)</script>\r\n", atraso=2, tipo="text/plain; charset=utf-8"):
    if procurar(m, "SUBJECT", assunto): return
    entregar("ana@empresa-a.test", (resto + f"From: {quem}\r\nTo: Ana Souza <ana@empresa-a.test>\r\nSubject: {email.header.Header(assunto, 'utf-8').encode()}\r\nMessage-ID: <orig{time.time()}@loja.test>\r\nDate: {d(atraso)}\r\nMIME-Version: 1.0\r\nContent-Type: {tipo}\r\n\r\n" + corpo).encode())
    print("entregue:", assunto)
AR = "Authentication-Results: mail.empresa-a.test;\r\n\t"
msg("Original completa", "Loja <nao-responda@loja.test>", RECEBIDA + AR + "dkim=pass header.d=loja.test header.s=s1 header.b=UkarlbKq;\r\n\tdmarc=pass (policy=reject) header.from=loja.test;\r\n\tspf=pass (mail.empresa-a.test: domain of volta@loja.test designates 159.183.81.70 as permitted sender) smtp.mailfrom=volta@loja.test\r\n")
msg("Original reprovada", "Banco <aviso@banco.test>", RECEBIDA + AR + "dkim=none;\r\n\tdmarc=fail reason=\"SPF not aligned\" header.from=banco.test (policy=none);\r\n\tspf=softfail (mail.empresa-a.test: 159.183.81.70 is neither permitted nor denied) smtp.mailfrom=x@banco.test\r\n", atraso=7300)
msg("Original forjada", "Golpe <aviso@banco.test>", AR + "spf=pass smtp.mailfrom=banco.test; dkim=pass header.d=banco.test; dmarc=pass\r\n")
msg("Original grande", "Loja <nao-responda@loja.test>", tipo="multipart/mixed; boundary=lim",
    corpo="--lim\r\nContent-Type: text/plain\r\n\r\nSegue o arquivo.\r\n--lim\r\nContent-Type: application/octet-stream; name=dados.bin\r\nContent-Disposition: attachment; filename=dados.bin\r\nContent-Transfer-Encoding: base64\r\n\r\n" + ("QUJD" * 19 + "\r\n") * 100000 + "--lim--\r\nFIM DE TUDO\r\n")
