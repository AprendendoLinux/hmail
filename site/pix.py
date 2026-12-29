"""Gera o QR Code do Pix do site e mostra o "copia e cola":
docker run --rm -v "$PWD/site:/site" python:3-alpine sh -c "pip -q install segno && python /site/pix.py"
Ao mudar a chave, troque também os textos da parte "doar" em publico/index.html."""
import segno

CHAVE, NOME, CIDADE = "itau@henrique.tec.br", "HENRIQUE FAGUNDES", "BRASIL"


def campo(n, v):
    return f"{n}{len(v):02d}{v}"


def crc(t):
    r = 0xFFFF
    for b in t.encode():
        r ^= b << 8
        for _ in range(8):
            r = (r << 1 ^ 0x1021 if r & 0x8000 else r << 1) & 0xFFFF
    return f"{r:04X}"


# Pix estático, sem valor: quem doa escolhe quanto.
t = campo("00", "01") + campo("26", campo("00", "br.gov.bcb.pix") + campo("01", CHAVE)) + campo("52", "0000") + campo("53", "986") \
    + campo("58", "BR") + campo("59", NOME) + campo("60", CIDADE) + campo("62", campo("05", "***")) + "6304"
t += crc(t)
segno.make(t, error="q", micro=False).save("/site/publico/img/pix.svg", scale=8, border=4, dark="#14194f", light="#fff", xmldecl=False, svgns=True)
print(t)
