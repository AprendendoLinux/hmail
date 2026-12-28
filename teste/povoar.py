"""Enche as caixas de teste com mensagens fictícias. Uso: python3 teste/povoar.py [ana|carga N]"""
import base64, datetime, sys, zlib, struct
from concurrent.futures import ThreadPoolExecutor
from email.message import EmailMessage
from email.utils import format_datetime
import imaplib
from comum import imap

AGORA = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).replace(microsecond=0)


def png(w, h, cor):
    linha = b"\0" + bytes(cor) * w
    def ch(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(linha * h)) + ch(b"IEND", b"")


def msg(de, para, assunto, texto, horas, mid, ref=None, html=None, anexos=(), cc=None, inline=None):
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = de, para, assunto
    if cc: m["Cc"] = cc
    quando = AGORA - datetime.timedelta(hours=horas)
    m["Date"], m["Message-ID"] = format_datetime(quando), f"<{mid}@teste.hmail>"
    if ref:
        m["In-Reply-To"] = f"<{ref[-1]}@teste.hmail>"
        m["References"] = " ".join(f"<{r}@teste.hmail>" for r in ref)
    m.set_content(texto)
    if html:
        m.add_alternative(html, subtype="html")
        if inline:
            m.get_payload()[1].add_related(inline, "image", "png", cid="<logo@teste>")
    for nome, tipo, dados in anexos:
        a, b = tipo.split("/")
        m.add_attachment(dados, maintype=a, subtype=b, filename=nome)
    return m.as_bytes(policy=m.policy.clone(linesep="\r\n")), quando


def por(m, pasta, item, flags=None):
    b, quando = item
    r = m.append(imaplib.IMAP4._quote(m, pasta), flags, imaplib.Time2Internaldate(quando), b)
    assert r[0] == "OK", r


def ana():
    eu = "Ana Souza <ana@empresa-a.test>"
    m = imap("ana@empresa-a.test")
    if int(m.select("INBOX")[1][0]) > 0:
        return print("a caixa da Ana já tem mensagens; nada feito")
    for p in ["Clientes", "Clientes/Padaria Central", "Financeiro", "Projeto Hmail"]:
        m.create(f'"{p}"'); m.subscribe(f'"{p}"')
    L = r"(\Seen)"
    pdf = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n" * 200
    news = """<html><head><style>.b{background:#123c69;color:#fff;padding:24px;font:700 24px sans-serif}@media(max-width:500px){.b{padding:8px}}</style></head>
<body style="margin:0;background:#f2f2f2"><table width="600" align="center" cellpadding="0" cellspacing="0" style="background:#fff;font-family:sans-serif">
<tr><td class="b"><img src="cid:logo@teste" width="40" height="40" alt="logo"> Clube do Café</td></tr>
<tr><td style="padding:24px"><h2 style="margin-top:0">Três grãos novos chegaram</h2><p>Torra média, notas de chocolate e frete grátis até domingo.</p>
<img src="https://www.w3.org/Icons/w3c_home.png" width="72" alt="imagem externa"><p><a href="https://example.com/oferta" style="background:#b5482a;color:#fff;padding:12px 20px;border-radius:4px;text-decoration:none">Ver ofertas</a></p>
<script>document.title='INVADIDO'</script><img src=x onerror="parent.document.title='INVADIDO'"><a href="javascript:alert(1)">não clique</a><form action="https://example.com"><input name="senha"></form></td></tr></table></body></html>"""
    por(m, "INBOX", msg("Clube do Café <novidades@clubedocafe.test>", eu, "Três grãos novos com frete grátis ☕", "Três grãos novos chegaram. Torra média, notas de chocolate e frete grátis até domingo.", .4, "news1", html=news, inline=png(40, 40, (181, 72, 42))))
    # Conversa com ida e volta: recebidas em INBOX, enviadas em Sent.
    j = "Júlio Martins <julio@padariacentral.test>"
    por(m, "INBOX", msg(j, eu, "Orçamento do novo site", "Oi, Ana! Tudo bem?\n\nConseguimos fechar o orçamento do site ainda esta semana? A loja nova abre em janeiro e queria divulgar antes.\n\nAbraço,\nJúlio", 28, "orc1"), L)
    por(m, "Sent", msg(eu, j, "Re: Orçamento do novo site", "Oi, Júlio! Conseguimos sim. Mando a proposta hoje à tarde.\n\nAna\n\nEm seg., Júlio Martins escreveu:\n> Oi, Ana! Tudo bem?\n> Conseguimos fechar o orçamento?", 26, "orc2", ["orc1"]), L)
    por(m, "INBOX", msg(j, eu, "Re: Orçamento do novo site", "Recebido! Só fiquei com uma dúvida no prazo da segunda etapa: dá para adiantar para o dia 15?\n\nSegue o cardápio atualizado para usar nas páginas.\n\nJúlio", 1.2, "orc3", ["orc1", "orc2"], anexos=[("Cardápio de verão.pdf", "application/pdf", pdf), ("fachada.png", "image/png", png(320, 180, (70, 130, 150)))]))
    por(m, "INBOX", msg("Bruno Lima <bruno@empresa-a.test>", eu, "Pauta da reunião de terça", "Ana, montei a pauta:\n\n1. Resultado do trimestre\n2. Contratação para o suporte\n3. Migração do e-mail\n\nFaltou algo?", 3, "pauta1", cc="Carla Dias <carla@empresa-a.test>"))
    por(m, "INBOX", msg("Carla Dias <carla@empresa-a.test>", "Bruno Lima <bruno@empresa-a.test>", "Re: Pauta da reunião de terça", "Eu incluiria as férias de janeiro, para já definir a escala.", 2.5, "pauta2", ["pauta1"], cc=eu))
    por(m, "INBOX", msg("Banco Horizonte <avisos@bancohorizonte.test>", eu, "Seu extrato de dezembro está disponível", "O extrato da conta final 4821 já pode ser consultado no aplicativo.", 9, "banco1"), L)
    por(m, "INBOX", msg("Contabilidade Prado <fiscal@prado.test>", eu, "Guia do Simples Nacional: vence dia 20", "Segue a guia para pagamento. Valor: R$ 1.284,90.", 22, "das1", anexos=[("DAS-12-2026.pdf", "application/pdf", pdf)]), r"(\Flagged)")
    por(m, "INBOX", msg("Marina <marina@fotografia.test>", eu, "Fotos do evento", "Oi! As fotos ficaram lindas. Escolhe as suas 10 favoritas até sexta?", 50, "fotos1"), L)
    latin = (b"From: =?ISO-8859-1?Q?Jos=E9_Concei=E7=E3o?= <jose@antigo.test>\r\nTo: ana@empresa-a.test\r\nSubject: =?ISO-8859-1?Q?Reuni=E3o_de_condom=EDnio?=\r\n"
             b"Message-ID: <latin1@teste.hmail>\r\nDate: Fri, 25 Dec 2026 09:00:00 -0300\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=ISO-8859-1\r\nContent-Transfer-Encoding: 8bit\r\n\r\n" + "A assembleia será às 19h no salão. Presença importante para aprovação da reforma.\r\n".encode("latin1"))
    por(m, "INBOX", (latin, AGORA - datetime.timedelta(hours=75)), L)
    por(m, "INBOX", (b"From: sistema@legado.test\r\nTo: ana@empresa-a.test\r\nSubject: Aviso sem Message-ID nem data\r\n\r\nMensagem de um sistema antigo.\r\n", AGORA - datetime.timedelta(hours=80)), L)
    por(m, "INBOX", (b"From: \"a\" <quebrado\r\nTo: undisclosed-recipients:;\r\nSubject: =?utf-8?B?Q2FiZcOnYWxobyBxdWVicmFkbw==?=\r\nContent-Type: multipart/mixed; boundary=\"x\r\nMessage-ID: quebrado sem sinais\r\n\r\n--x\r\n\r\ncorpo\r\n", AGORA - datetime.timedelta(hours=81)), L)
    por(m, "Financeiro", msg("Energia Sul <fatura@energiasul.test>", eu, "Fatura de energia: R$ 312,40", "Sua fatura vence em 05/01.", 120, "luz1"), L)
    por(m, "Clientes/Padaria Central", msg(j, eu, "Contrato assinado", "Contrato assinado em anexo. Vamos em frente!", 300, "contrato1", anexos=[("contrato.pdf", "application/pdf", pdf)]), L)
    por(m, "Junk", msg("Prêmio <ganhe@sorteio.test>", eu, "Você foi sorteado!!!", "Clique para resgatar seu prêmio agora.", 30, "spam1"))
    for i in range(48):
        por(m, "INBOX", msg(f"Monitor <alerta@monitor.test>", eu, f"Relatório diário nº {i + 1}", f"Todos os serviços operaram normalmente. Disponibilidade: {99 + i % 10 / 10:.1f}%.", 100 + i * 24, f"mon{i}"), L)
    # A mesma mensagem em dois marcadores, como o Hmail faz.
    m.select("INBOX")
    u = m.uid("SEARCH", None, "HEADER", "Message-ID", "<orc")[1][0].replace(b" ", b",")
    m.uid("COPY", u, "Clientes")
    print("caixa da Ana povoada")
    b = imap("ana@empresa-b.test")
    if int(b.select("INBOX")[1][0]) == 0:
        por(b, "INBOX", msg("Diretoria <diretoria@empresa-b.test>", "Ana Prado <ana@empresa-b.test>", "Bem-vinda à Empresa B", "Esta caixa é de outra pessoa, em outro domínio.", 2, "b1"))
        print("caixa da ana@empresa-b povoada")


def hostil():
    """Um e-mail que tenta de tudo: scripts, rastreadores, formulário, quadro, CSS externo."""
    html = """<html><head><base href="https://fora.invalid/"><link rel="stylesheet" href="https://fora.invalid/a.css"><meta http-equiv="refresh" content="0;url=https://fora.invalid/">
<style>@import url(https://fora.invalid/b.css); body{background:url('https://fora.invalid/c.png')} .x{background:u\\72l(https://fora.invalid/d.png)} @font-face{font-family:q;src:url(https://fora.invalid/f.woff)} p{font-family:q}</style></head>
<body onload="top.INVADIU=1" background="https://fora.invalid/e.png"><p class="x">texto visível do ataque</p><script>top.INVADIU=2</script><img src="https://fora.invalid/px.gif" srcset="https://fora.invalid/px2.gif 2x" onerror="top.INVADIU=3">
<svg onload="top.INVADIU=4"><script>top.INVADIU=5</script><image href="https://fora.invalid/s.png"/></svg><math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=x onerror=top.INVADIU=6&gt;"></table></mtext></math>
<iframe src="https://fora.invalid/i"></iframe><object data="https://fora.invalid/o"></object><video poster="https://fora.invalid/v.png" src="https://fora.invalid/v.mp4" autoplay></video>
<form action="https://fora.invalid/f"><input name="senha" autofocus onfocus="top.INVADIU=7"><button>Entrar</button></form><a id="js" href="java&#10;script:top.INVADIU=8">isca</a><a href="data:text/html,<script>top.INVADIU=9</script>">isca2</a>
<div style="background:url(//fora.invalid/z.png);position:fixed;inset:0;opacity:.01"></div><noscript><p title="</noscript><img src=x onerror=top.INVADIU=10>"></noscript><img src="/api/sair"></body></html>"""
    m = imap("ana@empresa-a.test")
    m.select("INBOX")
    for l in m.list('""', '"Teste *"')[1]:  # sobras do teste de navegador
        if l: m.delete(l.decode().rsplit('"/" ', 1)[1])
    for p in ("INBOX", "Trash", "Archive"):
        m.select(p); u = m.uid("SEARCH", None, "SUBJECT", "Hostil")[1][0].replace(b" ", b",")
        if u: m.uid("STORE", u, "+FLAGS", r"(\Deleted)"); m.uid("EXPUNGE", u)
    por(m, "INBOX", msg("Atacante <mal@fora.invalid>", "ana@empresa-a.test", "Hostil", "alternativa em texto", .1, f"hostil{AGORA.timestamp()}", html=html))


def carga(n):
    """N mensagens curtas, em 8 conexões, para medir a primeira sincronização."""
    def parte(k):
        m = imap("carga@empresa-a.test")
        for i in range(k, n, 8):
            ref = [f"c{i - i % 5}"] if i % 5 else None  # conversas de 5
            por(m, "INBOX", msg(f"Pessoa {i % 37} <p{i % 37}@carga.test>", "carga@empresa-a.test", ("Re: " if ref else "") + f"Assunto {i // 5}", f"Mensagem de carga {i}. " * 8, i / 30, f"c{i}", ref), r"(\Seen)" if i % 9 else None)
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(parte, range(8)))
    print(n, "mensagens de carga")


if __name__ == "__main__":
    a = sys.argv[1:] or ["ana"]
    {"ana": ana, "hostil": hostil}[a[0]]() if a[0] != "carga" else carga(int(a[1]))
