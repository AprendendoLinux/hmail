"""Caixa de demonstração das telas do site (helena@atelie.test), refeita a cada vez.

Uso: python3 teste/demonstracao.py PORTA, com o Hmail atendendo 127.0.0.1:PORTA para o domínio atelie.test."""
import base64, sys, time
from comum import Api, SENHA, esperar, imap
from perfil import mailcow, limpar
from povoar import msg, por

DOM, EU = "atelie.test", "Helena Duarte <helena@atelie.test>"
L, N, E = r"(\Seen)", "()", r"(\Seen \Flagged)"


def pdf(desenho, w=842, h=595):
    """Um PDF de uma página, com Helvetica, a partir das instruções de desenho."""
    c = desenho.encode("cp1252"); o = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
         f"<</Type/Page/Parent 2 0 R/MediaBox[0 0 {w} {h}]/Contents 4 0 R/Resources<</Font<</F 5 0 R/B 6 0 R>>>>>>".encode(), b"<</Length %d>>stream\n" % len(c) + c + b"\nendstream",
         *(b"<</Type/Font/Subtype/Type1/BaseFont/%s/Encoding/WinAnsiEncoding>>" % f for f in (b"Helvetica", b"Helvetica-Bold"))]
    r, pos = b"%PDF-1.4\n", []
    for i, x in enumerate(o, 1): pos.append(len(r)); r += b"%d 0 obj" % i + x + b"endobj\n"
    return r + b"xref\n0 %d\n0000000000 65535 f \n" % (len(o) + 1) + b"".join(b"%010d 00000 n \n" % x for x in pos) + b"trailer<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % (len(o) + 1, len(r))


def tx(x, y, t, s=11, f="F", cor="0.12 0.12 0.16"): return f"BT {cor} rg /{f} {s} Tf {x} {y} Td ({t}) Tj ET\n"
def ret(x, y, w, h, cor=None, traço="0.23 0.27 0.77", e=1.2): return (f"{cor} rg {x} {y} {w} {h} re f\n" if cor else "") + (f"{traço} RG {e} w {x} {y} {w} {h} re S\n" if traço else "")
def lin(*p, cor="0.23 0.27 0.77", e=.8): return f"{cor} RG {e} w {p[0]} {p[1]} m " + " ".join(f"{p[i]} {p[i + 1]} l" for i in range(2, len(p), 2)) + " S\n"
def cota(x1, y1, x2, y2, t):
    s, m = "1 0.4 0.25", 5
    if y1 == y2: return lin(x1, y1, x2, y2, cor=s) + lin(x1, y1 - m, x1, y1 + m, cor=s) + lin(x2, y1 - m, x2, y1 + m, cor=s) + tx((x1 + x2) / 2 - len(t) * 3, y1 + 7, t, 12, "B")
    return lin(x1, y1, x2, y2, cor=s) + lin(x1 - m, y1, x1 + m, y1, cor=s) + lin(x1 - m, y2, x1 + m, y2, cor=s) + tx(x1 + 9, (y1 + y2) / 2 - 4, t, 12, "B")


def mesa():
    veio = "".join(lin(92, y, 220, y + d, 380, y - d, 452, y, cor="0.72 0.5 0.34", e=.6) for y, d in ((345, 5), (362, 3), (381, 6), (399, 4), (418, 5), (437, 3), (452, 4)))
    pes = "".join(ret(x, y, 16, 16, "0.55 0.33 0.2", None) for x in (104, 424) for y in (346, 440))
    lado = ret(90, 208, 364, 16, "0.76 0.55 0.38") + "".join(f"0.55 0.33 0.2 rg {a} 208 m {b} 208 l {c} 90 l {d} 90 l f\n" for a, b, c, d in ((112, 140, 122, 110), (404, 432, 434, 422)))
    pe = ret(560, 330, 150, 14, "0.76 0.55 0.38") + "0.55 0.33 0.2 rg 602 330 m 662 330 l 640 130 l 624 130 l f\n" + ret(612, 330, 40, 9, "0.9 0.78 0.66", None)
    return pdf(ret(28, 28, 786, 539, "1 1 1", "0.8 0.82 0.9") + tx(52, 526, "Mesa de jantar em jacarandá", 22, "B") + tx(52, 505, "Oito lugares. Medidas em metros.", 11, cor="0.4 0.4 0.48")
               + tx(90, 482, "Vista de cima", 12, "B") + ret(90, 334, 364, 134, "0.76 0.55 0.38") + veio + pes + cota(90, 312, 454, 312, "2,40") + cota(472, 334, 472, 468, "1,10")
               + tx(90, 252, "Vista de lado", 12, "B") + lado + cota(472, 90, 472, 224, "0,76") + tx(560, 482, "Detalhe do pé", 12, "B") + tx(560, 464, "Encaixe de espiga, sem parafuso", 11, cor="0.4 0.4 0.48") + pe + cota(602, 108, 662, 108, "0,08")
               + lin(560, 84, 790, 84, cor="0.8 0.82 0.9") + tx(560, 64, "Nunes Arquitetura", 12, "B") + tx(560, 46, "Revisão 3, dezembro de 2026", 10, cor="0.4 0.4 0.48"))


def folha(titulo, linhas):
    s = ret(0, 742, 595, 100, "0.23 0.27 0.77", None) + tx(48, 782, titulo, 24, "B", "1 1 1")
    for i, (a, b) in enumerate(linhas): s += tx(48, 690 - i * 40, a, 12, cor="0.4 0.4 0.48") + tx(230, 690 - i * 40, b, 14, "B") + lin(48, 676 - i * 40, 547, 676 - i * 40, cor="0.85 0.87 0.93")
    return pdf(s, 595, 842)


GUIA = folha("Guia do Simples", [("Empresa", "Ateliê Jacarandá"), ("Referência", "Dezembro de 2026"), ("Vencimento", "20 de janeiro"), ("Valor", "R$ 684,20")])
VOO = folha("Passagem", [("Passageira", "Helena Duarte"), ("Destino", "Salvador"), ("Embarque", "6 de janeiro, 7h40"), ("Assento", "12A")])
CORES = {"Clientes": "verde", "Fornecedores": "laranja", "Financeiro": "azul", "Viagens": "roxo"}


def contas():
    mailcow("add/domain", {"domain": DOM, "description": "Ateliê Jacarandá", "aliases": "10", "mailboxes": "10", "defquota": "100", "maxquota": "500", "quota": "1000", "active": "1"})
    for u, n in (("helena", "Helena Duarte"), ("caio", "Caio Mendes")):
        mailcow("add/mailbox", {"local_part": u, "domain": DOM, "name": n, "quota": "100", "password": SENHA, "password2": SENHA, "active": "1"})


def caixa():
    m = imap("helena@atelie.test"); limpar(m)
    for p in [*CORES, "Clientes/Rafael Nunes"]: m.create(f'"{p}"'); m.subscribe(f'"{p}"')
    n = [0]
    def chega(de, assunto, texto, horas, flags=L, marcador=None, anexos=(), mid=None, ref=None, pasta="INBOX", para=EU):
        n[0] += 1
        x = msg(de, para, assunto, texto, horas, mid or f"demo{n[0]}.{int(time.time())}", ref, anexos=anexos)
        por(m, pasta, x, flags)
        if marcador: por(m, f'"{marcador}"' if " " in marcador else marcador, x, flags)
    t = int(time.time()); r1, r2, r3 = (f"mesa{i}.{t}" for i in "123"); rafael = "Rafael Nunes <rafael@nunesarquitetura.test>"
    chega(rafael, "Mesa de jantar em jacarandá", "Oi, Helena! Tudo bem?\n\nO cliente aprovou a mesa de oito lugares. Você consegue entregar até o fim de janeiro?\n\nRafael", 27, L, "Clientes", mid=r1)
    chega(EU, "Re: Mesa de jantar em jacarandá", "Oi, Rafael! Consigo, sim.\n\nPreciso só da medida final do tampo para separar as pranchas esta semana.\n\nHelena", 25, L, "Clientes", mid=r2, ref=[r1], pasta="Sent", para=rafael)
    chega(rafael, "Re: Mesa de jantar em jacarandá", "Perfeito! O tampo fica com 2,40 m por 1,10 m. Mandei o desenho em anexo, com o detalhe dos pés.\n\nPode seguir com a compra da madeira.\n\nRafael", .3, N, "Clientes", [("mesa-jacaranda.pdf", "application/pdf", mesa())], mid=r3, ref=[r1, r2])
    chega("Contábil Aurora <contato@contabilaurora.test>", "Guia do Simples vence dia 20", "Olá, Helena. Segue a guia deste mês. Qualquer dúvida, estamos à disposição.", 1.2, N, "Financeiro", [("guia-dezembro.pdf", "application/pdf", GUIA)])
    chega("Madeireira Serra Azul <vendas@serraazul.test>", "Cotação: pranchas de freijó", "Bom dia! Temos 12 pranchas de freijó secas em estufa. Reservamos até sexta para você.", 2, L, "Fornecedores")
    chega("Beatriz Lopes <bia.lopes@exemplo.test>", "A estante ficou linda", "Helena, a estante chegou hoje e coube certinho na sala. Obrigada pelo capricho!", 3.1, E, "Clientes")
    chega("Escola de Marcenaria <cursos@escolamarcenaria.test>", "Sua inscrição no curso de encaixes", "Inscrição confirmada. As aulas começam no dia 12 de janeiro, às 19h.", 4.4)
    chega("Caio Mendes <caio@atelie.test>", "Reunião de segunda às 9h", "Vamos fechar a agenda de janeiro e dividir as entregas. Levo o café.", 6, N)
    chega("Transportadora Rota Sul <entregas@rotasul.test>", "Entrega marcada para quinta-feira", "Sua carga sai na quarta à noite e chega na quinta, entre 8h e 12h.", 22, L, "Fornecedores")
    chega("Companhia Litorânea <reservas@litoranea.test>", "Sua passagem para Salvador", "Reserva confirmada. O embarque é no dia 6 de janeiro, às 7h40.", 26, E, "Viagens", [("passagem.pdf", "application/pdf", VOO)])
    chega("Lívia Prado <livia@galeriaprado.test>", "Molduras para a exposição", "Conseguimos ampliar para dez molduras? A abertura passou para março.", 30, L, "Clientes")
    chega("Banco Horizonte <avisos@bancohorizonte.test>", "Comprovante de pagamento", "O pagamento para Madeireira Serra Azul foi concluído.", 47, L, "Financeiro")
    chega("Boletim da Madeira <novidades@boletimdamadeira.test>", "Cinco acabamentos naturais para testar", "Óleo de tungue, cera de carnaúba e outras opções para peças de uso diário.", 50)
    chega("Pedro Sales <pedro@exemplo.test>", "Orçamento do aparador", "Gostei da proposta. Podemos trocar os puxadores por latão?", 53, L, "Clientes")
    chega("Condomínio das Palmeiras <sindico@palmeiras.test>", "Assembleia no dia 8", "A assembleia será às 19h, no salão. A pauta principal é a reforma da entrada.", 75)
    chega("Teresa Duarte <teresa@exemplo.test>", "Almoço de domingo", "Filha, domingo tem moqueca. Avisa seu irmão!", 78, E)
    chega("Gráfica Ponto <arte@graficaponto.test>", "Prova do cartão de visita", "Segue a prova para aprovação. A impressão leva dois dias úteis.", 99)
    chega("Museu da Cidade <agenda@museudacidade.test>", "Exposição de móveis brasileiros", "Entrada gratuita aos domingos, até o fim de fevereiro.", 101)
    m.logout()


def hmail(porta):
    a = Api(porta); r = a.entrar("helena"); assert r[0] == 200, r
    esperar(lambda: {*CORES} <= {p["nome"] for p in a("GET", "/pastas")[1]}, 30, .5)
    for p in a("GET", "/pastas")[1]:
        if p["nome"] in CORES: a("PATCH", f"/marcadores/{p['id']}", {"cor": CORES[p["nome"]]})
    a("PUT", "/preferencias", {"nome": "Helena Duarte", "tema": "claro", "agrupar": True})
    mailcow("edit/mailbox", {"items": ["helena@" + DOM], "attr": {"pw_recovery_email": "helena.duarte@exemplo.test"}})


if __name__ == "__main__":
    contas(); caixa(); hmail(int(sys.argv[1])); print("pronta")
