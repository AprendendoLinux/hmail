"""Prepara o teste de imagens: uma mensagem com imagem de fora na entrada da Ana e outra no spam.
python3 teste/imagens.py"""
import email.message, email.utils, time
from comum import imap, procurar

m = imap("ana@empresa-a.test")
pasta = next(p for p in ("Junk", "Spam") if m.select(p)[0] == "OK")
for onde, assunto in ("INBOX", "Imagem de fora"), (pasta, "Spam com imagem"):
    m.select(onde)
    if procurar(m, "SUBJECT", assunto):
        continue
    e = email.message.EmailMessage()
    e["From"], e["To"], e["Subject"], e["Message-ID"], e["Date"] = "Loja <ofertas@loja.test>", "ana@empresa-a.test", assunto, f"<img{time.time()}@loja.test>", email.utils.formatdate(localtime=True)
    e.set_content("Oferta")
    e.add_alternative('<h2>Oferta</h2><img src="https://imagens.loja.test/banner.png" alt="Banner"><p>Até amanhã.</p>', subtype="html")
    m.append(onde, None, None, e.as_bytes())
    print("entregue:", assunto)
