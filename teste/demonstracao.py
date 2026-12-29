"""Caixa de demonstração das telas do site (helena@atelie.test), refeita a cada vez.

Uso: python3 teste/demonstracao.py PORTA, com o Hmail atendendo 127.0.0.1:PORTA para o domínio atelie.test."""
import base64, sys, time
from comum import Api, SENHA, esperar, imap
from perfil import mailcow, limpar
from povoar import msg, por

DOM, EU = "atelie.test", "Helena Duarte <helena@atelie.test>"
L, N, E = r"(\Seen)", "()", r"(\Seen \Flagged)"
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n" * 900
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
    chega(rafael, "Re: Mesa de jantar em jacarandá", "Perfeito! O tampo fica com 2,40 m por 1,10 m. Mandei o desenho em anexo, com o detalhe dos pés.\n\nPode seguir com a compra da madeira.\n\nRafael", .3, N, "Clientes", [("mesa-jacaranda.pdf", "application/pdf", PDF)], mid=r3, ref=[r1, r2])
    chega("Contábil Aurora <contato@contabilaurora.test>", "Guia do Simples vence dia 20", "Olá, Helena. Segue a guia deste mês. Qualquer dúvida, estamos à disposição.", 1.2, N, "Financeiro", [("guia-dezembro.pdf", "application/pdf", PDF)])
    chega("Madeireira Serra Azul <vendas@serraazul.test>", "Cotação: pranchas de freijó", "Bom dia! Temos 12 pranchas de freijó secas em estufa. Reservamos até sexta para você.", 2, L, "Fornecedores")
    chega("Beatriz Lopes <bia.lopes@exemplo.test>", "A estante ficou linda", "Helena, a estante chegou hoje e coube certinho na sala. Obrigada pelo capricho!", 3.1, E, "Clientes")
    chega("Escola de Marcenaria <cursos@escolamarcenaria.test>", "Sua inscrição no curso de encaixes", "Inscrição confirmada. As aulas começam no dia 12 de janeiro, às 19h.", 4.4)
    chega("Caio Mendes <caio@atelie.test>", "Reunião de segunda às 9h", "Vamos fechar a agenda de janeiro e dividir as entregas. Levo o café.", 6, N)
    chega("Transportadora Rota Sul <entregas@rotasul.test>", "Entrega marcada para quinta-feira", "Sua carga sai na quarta à noite e chega na quinta, entre 8h e 12h.", 22, L, "Fornecedores")
    chega("Companhia Litorânea <reservas@litoranea.test>", "Sua passagem para Salvador", "Reserva confirmada. O embarque é no dia 6 de janeiro, às 7h40.", 26, E, "Viagens", [("passagem.pdf", "application/pdf", PDF)])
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
