"""Caixa de demonstração das telas do site (helena@atelie.test), refeita a cada vez.

Uso: python3 teste/demonstracao.py PORTA [en|de], com o Hmail atendendo 127.0.0.1:PORTA para o domínio atelie.test.
Com "en" ou "de", as mensagens vão em inglês ou em alemão, para as telas das páginas nessas línguas."""
import base64, sys, time
from comum import Api, SENHA, esperar, imap
from agenda import ev, limpar as limpar_agenda
from perfil import mailcow, limpar
from povoar import msg, por
from tarefas import zerar

L_ = next((x for x in sys.argv[2:] if x in ("en", "de")), "pt")
T = lambda s: {"pt": {}, "en": INGLES, "de": ALEMAO}[L_].get(s, s)
INGLES = {
    "Ateliê Jacarandá": "Jacaranda Studio", "Mesa de jantar em jacarandá": "Dining table in jacaranda", "Re: Mesa de jantar em jacarandá": "Re: Dining table in jacaranda",
    "Oito lugares. Medidas em metros.": "Seats eight. Measurements in meters.", "Vista de cima": "Top view", "Vista de lado": "Side view", "Detalhe do pé": "Leg detail", "Encaixe de espiga, sem parafuso": "Mortise and tenon, no screws",
    "Nunes Arquitetura": "Nunes Architecture", "Revisão 3, dezembro de 2026": "Revision 3, December 2026", "2,40": "2.40", "1,10": "1.10", "0,76": "0.76", "0,08": "0.08",
    "Guia do Simples": "Tax payment slip", "Empresa": "Company", "Referência": "Period", "Dezembro de 2026": "December 2026", "Vencimento": "Due date", "20 de janeiro": "January 20", "Valor": "Amount", "R$ 684,20": "$ 684.20",
    "Passagem": "Ticket", "Passageira": "Passenger", "Destino": "Destination", "Embarque": "Boarding", "6 de janeiro, 7h40": "January 6, 7:40 AM", "Assento": "Seat",
    "Clientes": "Clients", "Fornecedores": "Suppliers", "Financeiro": "Finance", "Viagens": "Travel", "Clientes/Rafael Nunes": "Clients/Rafael Nunes",
    "Oi, Helena! Tudo bem?\n\nO cliente aprovou a mesa de oito lugares. Você consegue entregar até o fim de janeiro?\n\nRafael": "Hi Helena, how are you?\n\nThe client approved the table for eight. Can you deliver it by the end of January?\n\nRafael",
    "Oi, Rafael! Consigo, sim.\n\nPreciso só da medida final do tampo para separar as pranchas esta semana.\n\nHelena": "Hi Rafael! Yes, I can.\n\nI just need the final size of the top so I can set the boards aside this week.\n\nHelena",
    "Perfeito! O tampo fica com 2,40 m por 1,10 m. Mandei o desenho em anexo, com o detalhe dos pés.\n\nPode seguir com a compra da madeira.\n\nRafael": "Perfect! The top will be 2.40 m by 1.10 m. The drawing is attached, with the detail of the legs.\n\nYou can go ahead and buy the wood.\n\nRafael",
    "mesa-jacaranda.pdf": "jacaranda-table.pdf", "guia-dezembro.pdf": "december-slip.pdf", "passagem.pdf": "ticket.pdf",
    "Contábil Aurora <contato@contabilaurora.test>": "Aurora Accounting <hello@auroraaccounting.test>", "Guia do Simples vence dia 20": "Your tax slip is due on the 20th", "Olá, Helena. Segue a guia deste mês. Qualquer dúvida, estamos à disposição.": "Hello Helena. Here is this month's slip. If you have any questions, just write to us.",
    "Madeireira Serra Azul <vendas@serraazul.test>": "Blue Ridge Wood <sales@blueridgewood.test>", "Cotação: pranchas de freijó": "Quote: walnut boards", "Bom dia! Temos 12 pranchas de freijó secas em estufa. Reservamos até sexta para você.": "Good morning! We have 12 kiln-dried walnut boards. We can hold them for you until Friday.",
    "Beatriz Lopes <bia.lopes@exemplo.test>": "Beatriz Lopes <bia.lopes@example.test>", "A estante ficou linda": "The bookcase is beautiful", "Helena, a estante chegou hoje e coube certinho na sala. Obrigada pelo capricho!": "Helena, the bookcase arrived today and fits the living room perfectly. Thank you for the care!",
    "Escola de Marcenaria <cursos@escolamarcenaria.test>": "Woodworking School <courses@woodschool.test>", "Sua inscrição no curso de encaixes": "Your place in the joinery course", "Inscrição confirmada. As aulas começam no dia 12 de janeiro, às 19h.": "Your place is confirmed. Classes start on January 12 at 7 PM.",
    "Reunião de segunda às 9h": "Monday meeting at 9 AM", "Vamos fechar a agenda de janeiro e dividir as entregas. Levo o café.": "Let's settle the January schedule and split the deliveries. I'll bring the coffee.",
    "Transportadora Rota Sul <entregas@rotasul.test>": "Southway Freight <delivery@southway.test>", "Entrega marcada para quinta-feira": "Delivery set for Thursday", "Sua carga sai na quarta à noite e chega na quinta, entre 8h e 12h.": "Your load leaves on Wednesday night and arrives on Thursday, between 8 AM and noon.",
    "Companhia Litorânea <reservas@litoranea.test>": "Coastline Airways <bookings@coastline.test>", "Sua passagem para Salvador": "Your ticket to Salvador", "Reserva confirmada. O embarque é no dia 6 de janeiro, às 7h40.": "Booking confirmed. Boarding is on January 6 at 7:40 AM.",
    "Lívia Prado <livia@galeriaprado.test>": "Lívia Prado <livia@pradogallery.test>", "Molduras para a exposição": "Frames for the exhibition", "Conseguimos ampliar para dez molduras? A abertura passou para março.": "Can we go up to ten frames? The opening moved to March.",
    "Banco Horizonte <avisos@bancohorizonte.test>": "Horizon Bank <notices@horizonbank.test>", "Comprovante de pagamento": "Payment receipt", "O pagamento para Madeireira Serra Azul foi concluído.": "Your payment to Blue Ridge Wood is complete.",
    "Boletim da Madeira <novidades@boletimdamadeira.test>": "The Wood Letter <news@woodletter.test>", "Cinco acabamentos naturais para testar": "Five natural finishes to try", "Óleo de tungue, cera de carnaúba e outras opções para peças de uso diário.": "Tung oil, carnauba wax and other options for everyday pieces.",
    "Pedro Sales <pedro@exemplo.test>": "Pedro Sales <pedro@example.test>", "Orçamento do aparador": "Sideboard estimate", "Gostei da proposta. Podemos trocar os puxadores por latão?": "I like the proposal. Can we change the handles to brass?",
    "Condomínio das Palmeiras <sindico@palmeiras.test>": "Palm Court Residents <manager@palmcourt.test>", "Assembleia no dia 8": "Meeting on the 8th", "A assembleia será às 19h, no salão. A pauta principal é a reforma da entrada.": "The meeting is at 7 PM in the hall. The main topic is the new entrance.",
    "Teresa Duarte <teresa@exemplo.test>": "Teresa Duarte <teresa@example.test>", "Almoço de domingo": "Sunday lunch", "Filha, domingo tem moqueca. Avisa seu irmão!": "Sweetheart, fish stew this Sunday. Tell your brother!",
    "Gráfica Ponto <arte@graficaponto.test>": "Dot Printing <art@dotprinting.test>", "Prova do cartão de visita": "Business card proof", "Segue a prova para aprovação. A impressão leva dois dias úteis.": "Here is the proof for your approval. Printing takes two business days.",
    "Museu da Cidade <agenda@museudacidade.test>": "City Museum <events@citymuseum.test>", "Arquiteto": "Architect", "Nunes Arquitetura": "Nunes Architecture", "Entregas só de manhã.": "Deliveries in the morning only.", "Cliente": "Client", "Marceneiro": "Woodworker", "Ateliê Jacarandá": "Jacaranda Studio", "Curadora": "Curator", "Galeria Prado": "Prado Gallery",
    "Reunião com o Caio": "Meeting with Caio", "Escolher as pranchas": "Pick the boards", "Madeireira Serra Azul": "Blue Ridge Wood", "Medidas na casa da Bia": "Measuring at Bia's", "Rafael: revisão da mesa": "Rafael: table review", "Voo para Salvador": "Flight to Salvador",
    "Salvador": "Salvador", "Lívia: molduras": "Lívia: frames", "Assembleia do prédio": "Building meeting", "Almoço na mãe": "Lunch at Mom's", "Oficina": "Workshop", "Entregas": "Deliveries", "Cortar as pranchas": "Cut the boards", "Colar o tampo": "Glue the top", "Acabamento com óleo": "Oil finish",
    "Carga da Rota Sul": "Southway load", "Entregar o aparador": "Deliver the sideboard", "Mesa do Rafael": "Rafael's table", "Compras": "Shopping", "Pagar a guia do Simples": "Pay the tax slip", "Responder ao Pedro": "Reply to Pedro", "Puxadores de latão": "Brass handles", "Fazer a mala": "Pack for the trip",
    "Confirmar as dez molduras": "Confirm the ten frames", "Separar as pranchas": "Set the boards aside", "Conferir a umidade": "Check the moisture", "Marcar os cortes": "Mark the cuts", "Fazer os pés": "Make the legs", "Combinar a entrega": "Arrange the delivery", "Lixa grão 220": "220 grit sandpaper", "Óleo de tungue": "Tung oil", "Café para a oficina": "Coffee for the workshop", "Cera de carnaúba": "Carnauba wax",
    "Mesa do Rafael: conferir": "Rafael's table: check", "Medir a porta do prédio": "Measure the building door", "Tampo em duas partes": "Top in two parts", "Parafusos de latão": "Brass screws", "Fotos antes de embalar": "Photos before packing", "Amostra do verniz": "Varnish sample",
    "Aparador novo": "New sideboard", "<h2>Ideias</h2><div>Portas de correr, <b>sem puxador</b>.</div><div>Pés de latão, como no da Lívia.</div>": "<h2>Ideas</h2><div>Sliding doors, <b>no handles</b>.</div><div>Brass legs, like Lívia's.</div>",
    "Lixa, óleo e pano de algodão": "Sandpaper, oil and cotton cloth", "<div>Levar o catálogo</div><div>Visitar a feira de artesanato</div>": "<div>Bring the catalog</div><div>Visit the craft fair</div>", "Moqueca da mãe": "Mom's fish stew",
    "<div>1 kg de peixe</div><div>Leite de coco</div><div>Azeite de dendê</div><div>Coentro no fim</div>": "<div>1 kg of fish</div><div>Coconut milk</div><div>Palm oil</div><div>Cilantro at the end</div>", "Para ouvir na oficina": "For the workshop playlist", "Cartola": "Cartola", "Clube da Esquina": "Clube da Esquina", "Elza Soares": "Elza Soares",
    "Dez anos do ateliê em março: convidar os clientes antigos": "The studio turns ten in March: invite our first clients", "Medidas da Bia": "Bia's measurements", "<div>Parede: 2,10 m</div><div>Altura da janela: 0,95 m</div>": "<div>Wall: 2.10 m</div><div>Window height: 0.95 m</div>", "Ideias": "Ideas", "Casa": "Home",
    "Exposição de móveis brasileiros": "Brazilian furniture exhibition", "Entrada gratuita aos domingos, até o fim de fevereiro.": "Free entry on Sundays until the end of February.",
}
# Em alemão, o que não está aqui (nomes próprios e medidas) fica como está.
ALEMAO = {
    "Ateliê Jacarandá": "Tischlerei Jacaranda", "Mesa de jantar em jacarandá": "Esstisch aus Jacaranda", "Re: Mesa de jantar em jacarandá": "Re: Esstisch aus Jacaranda",
    "Oito lugares. Medidas em metros.": "Acht Plätze. Maße in Metern.", "Vista de cima": "Ansicht von oben", "Vista de lado": "Seitenansicht", "Detalhe do pé": "Detail des Beins",
    "Encaixe de espiga, sem parafuso": "Zapfenverbindung, ohne Schrauben", "Nunes Arquitetura": "Nunes Architektur", "Revisão 3, dezembro de 2026": "Revision 3, Dezember 2026",
    "Guia do Simples": "Steuerbescheid", "Empresa": "Firma", "Referência": "Zeitraum", "Dezembro de 2026": "Dezember 2026", "Vencimento": "Fällig am", "20 de janeiro": "20. Januar", "Valor": "Betrag",
    "R$ 684,20": "684,20 €", "Passagem": "Flugticket", "Passageira": "Passagierin", "Destino": "Ziel", "Embarque": "Einstieg", "6 de janeiro, 7h40": "6. Januar, 7:40 Uhr", "Assento": "Sitzplatz",
    "Clientes": "Kunden", "Fornecedores": "Lieferanten", "Financeiro": "Finanzen", "Viagens": "Reisen", "Clientes/Rafael Nunes": "Kunden/Rafael Nunes",
    "Oi, Helena! Tudo bem?\n\nO cliente aprovou a mesa de oito lugares. Você consegue entregar até o fim de janeiro?\n\nRafael": "Hallo Helena, wie geht’s?\n\nDer Kunde hat den Tisch für acht Personen freigegeben. Schaffst du die Lieferung bis Ende Januar?\n\nRafael",
    "Oi, Rafael! Consigo, sim.\n\nPreciso só da medida final do tampo para separar as pranchas esta semana.\n\nHelena": "Hallo Rafael! Ja, das schaffe ich.\n\nIch brauche nur das endgültige Maß der Platte, um diese Woche die Bretter beiseitezulegen.\n\nHelena",
    "Perfeito! O tampo fica com 2,40 m por 1,10 m. Mandei o desenho em anexo, com o detalhe dos pés.\n\nPode seguir com a compra da madeira.\n\nRafael": "Perfekt! Die Platte wird 2,40 m mal 1,10 m groß. Die Zeichnung mit dem Detail der Beine hängt an.\n\nDu kannst das Holz kaufen.\n\nRafael",
    "mesa-jacaranda.pdf": "esstisch-jacaranda.pdf", "guia-dezembro.pdf": "steuer-dezember.pdf", "passagem.pdf": "flugticket.pdf",
    "Contábil Aurora <contato@contabilaurora.test>": "Steuerbüro Aurora <kontakt@steuerbueroaurora.test>", "Guia do Simples vence dia 20": "Ihre Steuer ist am 20. fällig",
    "Olá, Helena. Segue a guia deste mês. Qualquer dúvida, estamos à disposição.": "Guten Tag, Frau Duarte. Anbei der Bescheid für diesen Monat. Bei Fragen melden Sie sich gern.",
    "Madeireira Serra Azul <vendas@serraazul.test>": "Holzhandel Blauberg <verkauf@holzblauberg.test>", "Cotação: pranchas de freijó": "Angebot: Bretter aus Nussbaum",
    "Bom dia! Temos 12 pranchas de freijó secas em estufa. Reservamos até sexta para você.": "Guten Morgen! Wir haben 12 kammergetrocknete Bretter aus Nussbaum. Bis Freitag reservieren wir sie für Sie.",
    "Beatriz Lopes <bia.lopes@exemplo.test>": "Beatriz Lopes <bia.lopes@beispiel.test>", "A estante ficou linda": "Das Regal ist wunderschön",
    "Helena, a estante chegou hoje e coube certinho na sala. Obrigada pelo capricho!": "Helena, das Regal kam heute an und passt genau ins Wohnzimmer. Danke für die schöne Arbeit!",
    "Escola de Marcenaria <cursos@escolamarcenaria.test>": "Tischlerschule <kurse@tischlerschule.test>", "Sua inscrição no curso de encaixes": "Ihre Anmeldung zum Kurs Holzverbindungen",
    "Inscrição confirmada. As aulas começam no dia 12 de janeiro, às 19h.": "Ihre Anmeldung ist bestätigt. Der Kurs beginnt am 12. Januar um 19 Uhr.",
    "Reunião de segunda às 9h": "Besprechung am Montag um 9 Uhr",
    "Vamos fechar a agenda de janeiro e dividir as entregas. Levo o café.": "Wir legen den Plan für Januar fest und teilen die Lieferungen auf. Ich bringe den Kaffee mit.",
    "Transportadora Rota Sul <entregas@rotasul.test>": "Spedition Südweg <lieferung@suedweg.test>", "Entrega marcada para quinta-feira": "Lieferung am Donnerstag",
    "Sua carga sai na quarta à noite e chega na quinta, entre 8h e 12h.": "Ihre Ladung geht am Mittwochabend raus und kommt am Donnerstag zwischen 8 und 12 Uhr an.",
    "Companhia Litorânea <reservas@litoranea.test>": "Küstenflug <buchung@kuestenflug.test>", "Sua passagem para Salvador": "Ihr Flug nach Salvador",
    "Reserva confirmada. O embarque é no dia 6 de janeiro, às 7h40.": "Ihre Buchung ist bestätigt. Einstieg ist am 6. Januar um 7:40 Uhr.",
    "Lívia Prado <livia@galeriaprado.test>": "Lívia Prado <livia@galerieprado.test>", "Molduras para a exposição": "Rahmen für die Ausstellung",
    "Conseguimos ampliar para dez molduras? A abertura passou para março.": "Können wir auf zehn Rahmen erhöhen? Die Eröffnung ist jetzt im März.",
    "Banco Horizonte <avisos@bancohorizonte.test>": "Bank Horizont <service@bankhorizont.test>", "Comprovante de pagamento": "Zahlungsbeleg",
    "O pagamento para Madeireira Serra Azul foi concluído.": "Ihre Zahlung an Holzhandel Blauberg ist abgeschlossen.",
    "Boletim da Madeira <novidades@boletimdamadeira.test>": "Der Holzbrief <neues@holzbrief.test>", "Cinco acabamentos naturais para testar": "Fünf natürliche Oberflächen zum Ausprobieren",
    "Óleo de tungue, cera de carnaúba e outras opções para peças de uso diário.": "Tungöl, Carnaubawachs und mehr für Möbel im Alltag.", "Pedro Sales <pedro@exemplo.test>": "Pedro Sales <pedro@beispiel.test>",
    "Orçamento do aparador": "Angebot für das Sideboard", "Gostei da proposta. Podemos trocar os puxadores por latão?": "Das Angebot gefällt mir. Können wir Griffe aus Messing nehmen?",
    "Condomínio das Palmeiras <sindico@palmeiras.test>": "Hausverwaltung Palmenhof <verwaltung@palmenhof.test>", "Assembleia no dia 8": "Versammlung am 8.",
    "A assembleia será às 19h, no salão. A pauta principal é a reforma da entrada.": "Die Versammlung beginnt um 19 Uhr im Saal. Hauptthema ist der neue Eingang.",
    "Teresa Duarte <teresa@exemplo.test>": "Teresa Duarte <teresa@beispiel.test>", "Almoço de domingo": "Mittagessen am Sonntag",
    "Filha, domingo tem moqueca. Avisa seu irmão!": "Liebes, am Sonntag gibt es Fischeintopf. Sag deinem Bruder Bescheid!",
    "Gráfica Ponto <arte@graficaponto.test>": "Druckerei Punkt <grafik@druckereipunkt.test>", "Prova do cartão de visita": "Probedruck der Visitenkarte",
    "Segue a prova para aprovação. A impressão leva dois dias úteis.": "Anbei der Probedruck zur Freigabe. Der Druck dauert zwei Werktage.",
    "Museu da Cidade <agenda@museudacidade.test>": "Stadtmuseum <programm@stadtmuseum.test>", "Arquiteto": "Architekt", "Entregas só de manhã.": "Lieferungen nur vormittags.", "Cliente": "Kunde",
    "Marceneiro": "Tischler", "Curadora": "Kuratorin", "Galeria Prado": "Galerie Prado", "Reunião com o Caio": "Besprechung mit Caio", "Escolher as pranchas": "Bretter aussuchen",
    "Madeireira Serra Azul": "Holzhandel Blauberg", "Medidas na casa da Bia": "Aufmaß bei Bia", "Rafael: revisão da mesa": "Rafael: Tisch prüfen", "Voo para Salvador": "Flug nach Salvador",
    "Lívia: molduras": "Lívia: Rahmen", "Assembleia do prédio": "Hausversammlung", "Almoço na mãe": "Essen bei Mama", "Oficina": "Werkstatt", "Entregas": "Lieferungen",
    "Cortar as pranchas": "Bretter zuschneiden", "Colar o tampo": "Platte verleimen", "Acabamento com óleo": "Mit Öl behandeln", "Carga da Rota Sul": "Ladung von Südweg",
    "Entregar o aparador": "Sideboard liefern", "Mesa do Rafael": "Tisch für Rafael", "Compras": "Einkauf", "Pagar a guia do Simples": "Steuer bezahlen", "Responder ao Pedro": "Pedro antworten",
    "Puxadores de latão": "Griffe aus Messing", "Fazer a mala": "Koffer packen", "Confirmar as dez molduras": "Zehn Rahmen bestätigen", "Separar as pranchas": "Bretter beiseitelegen",
    "Conferir a umidade": "Feuchtigkeit prüfen", "Marcar os cortes": "Schnitte anzeichnen", "Fazer os pés": "Beine anfertigen", "Combinar a entrega": "Lieferung absprechen",
    "Lixa grão 220": "Schleifpapier, Körnung 220", "Óleo de tungue": "Tungöl", "Café para a oficina": "Kaffee für die Werkstatt", "Cera de carnaúba": "Carnaubawachs",
    "Mesa do Rafael: conferir": "Tisch für Rafael: prüfen", "Medir a porta do prédio": "Haustür ausmessen", "Tampo em duas partes": "Platte in zwei Teilen", "Parafusos de latão": "Schrauben aus Messing",
    "Fotos antes de embalar": "Fotos vor dem Verpacken", "Amostra do verniz": "Lackmuster", "Aparador novo": "Neues Sideboard",
    "<h2>Ideias</h2><div>Portas de correr, <b>sem puxador</b>.</div><div>Pés de latão, como no da Lívia.</div>": "<h2>Ideen</h2><div>Schiebetüren, <b>ohne Griffe</b>.</div><div>Beine aus Messing, wie bei Lívia.</div>",
    "Lixa, óleo e pano de algodão": "Schleifpapier, Öl und Baumwolltuch",
    "<div>Levar o catálogo</div><div>Visitar a feira de artesanato</div>": "<div>Katalog mitnehmen</div><div>Kunsthandwerksmarkt besuchen</div>", "Moqueca da mãe": "Mamas Fischeintopf",
    "<div>1 kg de peixe</div><div>Leite de coco</div><div>Azeite de dendê</div><div>Coentro no fim</div>": "<div>1 kg Fisch</div><div>Kokosmilch</div><div>Palmöl</div><div>Zum Schluss Koriander</div>",
    "Para ouvir na oficina": "Musik für die Werkstatt", "Dez anos do ateliê em março: convidar os clientes antigos": "Zehn Jahre Tischlerei im März: die ersten Kunden einladen",
    "Medidas da Bia": "Maße von Bia", "<div>Parede: 2,10 m</div><div>Altura da janela: 0,95 m</div>": "<div>Wand: 2,10 m</div><div>Fensterhöhe: 0,95 m</div>", "Ideias": "Ideen", "Casa": "Zuhause",
    "Exposição de móveis brasileiros": "Ausstellung: Möbel aus Brasilien", "Entrada gratuita aos domingos, até o fim de fevereiro.": "Sonntags freier Eintritt, bis Ende Februar.",
}

EXEMPLO = {"pt": "exemplo.test", "en": "example.test", "de": "beispiel.test"}[L_]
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


def tx(x, y, t, s=11, f="F", cor="0.12 0.12 0.16"): return f"BT {cor} rg /{f} {s} Tf {x} {y} Td ({T(t)}) Tj ET\n"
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
CORES = {T(k): v for k, v in {"Clientes": "verde", "Fornecedores": "laranja", "Financeiro": "azul", "Viagens": "roxo"}.items()}


def contas():
    mailcow("add/domain", {"domain": DOM, "description": "Ateliê Jacarandá", "aliases": "10", "mailboxes": "10", "defquota": "100", "maxquota": "500", "quota": "1000", "active": "1"})
    for u, n in (("helena", "Helena Duarte"), ("caio", "Caio Mendes")):
        mailcow("add/mailbox", {"local_part": u, "domain": DOM, "name": n, "quota": "100", "password": SENHA, "password2": SENHA, "active": "1"})


def caixa():
    m = imap("helena@atelie.test"); limpar(m)
    for p in ["Clientes/Rafael Nunes", "Clients/Rafael Nunes", "Kunden/Rafael Nunes", "Clientes", "Clients", "Kunden", "Fornecedores", "Suppliers", "Lieferanten", "Financeiro", "Finance", "Finanzen", "Viagens", "Travel", "Reisen"]: m.unsubscribe(f'"{p}"'); m.delete(f'"{p}"')
    for p in [*CORES, T("Clientes/Rafael Nunes")]: m.create(f'"{p}"'); m.subscribe(f'"{p}"')
    n = [0]
    def chega(de, assunto, texto, horas, flags=L, marcador=None, anexos=(), mid=None, ref=None, pasta="INBOX", para=EU):
        n[0] += 1; de, assunto, texto, marcador = T(de), T(assunto), T(texto), T(marcador); anexos = [(T(x), *y) for x, *y in anexos]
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
    ag = a("GET", "/eu")[1]["preferencias"]["agenda"]; r = a("PUT", "/preferencias", {"agenda": {**ag, "semana": int(L_ == "de")}}); assert r[0] == 200, r  # em alemão, a semana começa na segunda-feira
    mailcow("edit/mailbox", {"items": ["helena@" + DOM], "attr": {"pw_recovery_email": "helena.duarte@" + EXEMPLO}})


def agenda(porta):
    """A semana de 4 a 10 de janeiro de 2027. A etapa "agenda" das fotos acerta o relógio do navegador para o dia 5."""
    a = Api(porta); assert a.entrar("helena")[0] == 200; zerar(a); limpar_agenda(a)
    def cria(rota, d): s, r = a("POST", rota, d); assert s == 200, (rota, d, s, r); return r
    a("PUT", "/agendas/personal", {"nome": "", "cor": "#3f51b5"}); oficina, entregas = (cria("/agendas", {"nome": T(n), "cor": c})["id"] for n, c in (("Oficina", "#ef6c00"), ("Entregas", "#0b8043")))
    h = lambda dia, hora: f"2027-01-{dia + (hora + 3 >= 24):02d}T{int(hora + 3) % 24:02d}:{round(hora % 1 * 60):02d}:00Z"
    for ag, dia, i, f, nome, lugar in (("personal", 4, 9, 10, "Reunião com o Caio", ""), (oficina, 4, 10.5, 12, "Cortar as pranchas", ""), ("personal", 4, 14, 15.5, "Escolher as pranchas", "Madeireira Serra Azul"), ("personal", 5, 9, 10, "Medidas na casa da Bia", ""), (oficina, 5, 11, 12.5, "Colar o tampo", ""),
                                       ("personal", 5, 14, 15, "Rafael: revisão da mesa", ""), ("personal", 6, 7 + 2 / 3, 10, "Voo para Salvador", ""), (entregas, 7, 8, 12, "Carga da Rota Sul", ""), (oficina, 8, 8.5, 10, "Acabamento com óleo", ""), (entregas, 8, 10.5, 12, "Entregar o aparador", ""),
                                       ("personal", 8, 14, 15, "Lívia: molduras", ""), ("personal", 10, 12.5, 15, "Almoço na mãe", "")):
        cria("/agenda/eventos", {**ev(T(nome), ""), "agenda": ag, "inicio": h(dia, i), "fim": h(dia, f), "local": T(lugar) if lugar else ""})
    cria("/agenda/eventos", {**ev(T("Salvador"), ""), "diaInteiro": True, "inicio": "2027-01-06", "fim": "2027-01-08", "cor": "uva"})
    mesa_, compras = (cria("/tarefas/listas", {"nome": T(n)})["id"] for n in ("Mesa do Rafael", "Compras")); ordem = [int(time.time() * 1000)]
    def tarefa(titulo, lista="personal", **m): ordem[0] -= 1000; return cria("/tarefas", {"titulo": T(titulo), "agenda": lista, "ordem": ordem[0], "fuso": "America/Sao_Paulo", **m})
    tarefa("Responder ao Pedro", notas=T("Puxadores de latão"), vence="2027-01-05", estrela=True); tarefa("Fazer a mala", vence="2027-01-05T23:00:00Z"); tarefa("Confirmar as dez molduras", vence="2027-01-08"); tarefa("Pagar a guia do Simples", prazo="2027-01-20", estrela=True)
    m = tarefa("Separar as pranchas", mesa_, vence="2027-01-06"); [tarefa(x, mesa_, mae=m["uid"]) for x in ("Conferir a umidade", "Marcar os cortes")]; tarefa("Fazer os pés", mesa_, vence="2027-01-11"); tarefa("Combinar a entrega", mesa_, prazo="2027-01-29")
    tarefa("Café para a oficina", compras, vence="2027-01-08", repete="FREQ=WEEKLY"); [tarefa(x, compras) for x in ("Lixa grão 220", "Óleo de tungue")]
    c = tarefa("Cera de carnaúba", compras); s, r = a("PUT", f"/tarefas/{compras}/{c['id']}?fuso=America/Sao_Paulo", {**c, "feita": True}); assert s == 200, r


def contatos(porta):
    a = Api(porta); assert a.entrar("helena")[0] == 200
    for c in a("GET", "/contatos")[1]: a("DELETE", "/contatos/" + c["id"])
    for nome, email, tel, cargo, empresa, nota, niver in (("Rafael Nunes", "rafael@nunesarquitetura.test", "(11) 5555-0142", "Arquiteto", "Nunes Arquitetura", "Entregas só de manhã.", "--05-18"), ("Beatriz Lopes", "bia.lopes@exemplo.test", "(11) 5555-0177", "", "", "", ""),
                                                          ("Caio Mendes", "caio@atelie.test", "(11) 5555-0103", "Marceneiro", "Ateliê Jacarandá", "", ""), ("Lívia Prado", "livia@galeriaprado.test", "(11) 5555-0190", "Curadora", "Galeria Prado", "", ""), ("Pedro Sales", "pedro@exemplo.test", "", "", "", "", ""), ("Teresa Duarte", "teresa@exemplo.test", "(11) 5555-0111", "", "", "", "")):
        email = email.replace("exemplo.test", EXEMPLO)
        s, r = a("POST", "/contatos", {"nome": nome, "emails": [email], "telefones": [tel] if tel else [], "cargo": T(cargo) if cargo else "", "empresa": T(empresa) if empresa else "", "notas": T(nota) if nota else "", "aniversario": niver}); assert s == 200, (nome, s, r)



def notas(porta):
    a = Api(porta); assert a.entrar("helena")[0] == 200; velhas = a("GET", "/notas")[1]
    for n in velhas["notas"]: a("PATCH", "/notas/" + n["id"], {"excluida": True}); a("DELETE", "/notas/" + n["id"])
    for m in velhas["marcadores"]: a("DELETE", f"/notas-marcadores/{m['id']}")
    ordem = int(time.time() * 1000)
    marca = {n: a("POST", "/notas-marcadores", {"nome": T(n)})[1]["id"] for n in ("Clientes", "Ideias", "Casa")}
    lista = lambda *xs: {"lista": True, "itens": [{"id": f"i{i}", "texto": T(x.lstrip(">*")), "feito": "*" in x, "recuo": ">" in x} for i, x in enumerate(xs)]}
    for i, n in enumerate((
        {"titulo": "Mesa do Rafael: conferir", **lista("Medir a porta do prédio", "Tampo em duas partes", ">Parafusos de latão", "Fotos antes de embalar", "*Amostra do verniz"), "cor": "areia", "fixada": True, "marcadores": ["Clientes"]},
        {"titulo": "Aparador novo", "texto": "<h2>Ideias</h2><div>Portas de correr, <b>sem puxador</b>.</div><div>Pés de latão, como no da Lívia.</div>", "cor": "nevoa", "fixada": True, "marcadores": ["Ideias"]},
        {"titulo": "Medidas da Bia", "texto": "<div>Parede: 2,10 m</div><div>Altura da janela: 0,95 m</div>", "fixada": True, "marcadores": ["Clientes"]},
        {"texto": "Lixa, óleo e pano de algodão", "cor": "coral"},
        {"titulo": "Salvador", "texto": "<div>Levar o catálogo</div><div>Visitar a feira de artesanato</div>", "fundo": "viagem"},
        {"titulo": "Moqueca da mãe", "texto": "<div>1 kg de peixe</div><div>Leite de coco</div><div>Azeite de dendê</div><div>Coentro no fim</div>", "fundo": "receitas", "marcadores": ["Casa"]},
        {"titulo": "Para ouvir na oficina", **lista("Cartola", "Clube da Esquina", "*Elza Soares"), "fundo": "musica"},
        {"texto": "Dez anos do ateliê em março: convidar os clientes antigos", "cor": "menta", "marcadores": ["Ideias"]})):
        s, r = a("POST", "/notas", {**n, "id": f"Demo{i:02d}{ordem % 10**10:010d}", "ordem": ordem - i * 1000, "titulo": T(n.get("titulo", "")), "texto": T(n.get("texto", "")), "marcadores": [marca[m] for m in n.get("marcadores", [])]}); assert s == 200, (n, r)


if __name__ == "__main__":
    contas(); caixa(); hmail(int(sys.argv[1])); agenda(int(sys.argv[1])); contatos(int(sys.argv[1])); notas(int(sys.argv[1])); print("pronta")
