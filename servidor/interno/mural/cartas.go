package mural

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"hmail/interno/correio"
	"hmail/interno/lingua"
)

type aviso struct {
	para string
	c    correio.Carta
}

// Página do mural em cada língua.
func (m *Mural) endereco(l lingua.Lingua) string {
	return m.site + l.Diz("/mural/", "/en/feedback/", "/de/feedback/")
}

func (m *Mural) carta(l lingua.Lingua, assunto, texto, fim string) correio.Carta {
	return correio.Carta{Tema: "auto", Site: m.site, Lingua: l, Assunto: assunto, Texto: texto, Fim: fim}
}

func (m *Mural) cartaDoCodigo(l lingua.Lingua, codigo string) correio.Carta {
	c := m.carta(l, l.Diz("Código do Hmail: ", "Hmail code: ", "Hmail-Code: ")+codigo,
		l.Diz("Olá!\n\nPara confirmar o seu e-mail no mural do Hmail, digite este código na página:", "Hello!\n\nTo confirm your email on the Hmail feedback board, enter this code on the page:", "Guten Tag!\n\nGeben Sie diesen Code auf der Seite ein, um Ihre E-Mail-Adresse im Feedback-Bereich von Hmail zu bestätigen:"),
		l.Diz("Ele vale por 15 minutos. Se não foi você, ignore esta mensagem.", "It is valid for 15 minutes. If this wasn't you, ignore this message.", "Er gilt 15 Minuten. Wenn Sie das nicht waren, ignorieren Sie diese Nachricht."))
	c.Codigo = codigo
	return c
}

// carteiro manda os avisos um de cada vez, fora do pedido de quem clicou.
func (m *Mural) carteiro() {
	defer close(m.fim)
	for a := range m.fila {
		for i, espera := range []time.Duration{0, 5 * time.Second, 40 * time.Second} {
			time.Sleep(espera)
			err := m.mandar(a.para, a.c)
			if err == nil {
				break
			}
			slog.Error("mandando um aviso do mural", "tentativa", i+1, "erro", err)
		}
	}
}

func (m *Mural) avisar(para string, c correio.Carta) {
	select {
	case m.fila <- aviso{para, c}:
	default:
		slog.Error("avisos demais na fila do mural; um ficou de fora")
	}
}

// avisarEquipe conta que há algo esperando aprovação.
func (m *Mural) avisarEquipe(ctx context.Context, relato int, oQue, nome, titulo, texto string) {
	for _, e := range m.equipe {
		l := lingua.PT
		var s string
		if m.db.QueryRowContext(ctx, `SELECT lingua FROM pessoas WHERE email = ?`, e).Scan(&s) == nil {
			l = lingua.Ler(s)
		}
		assunto := l.Diz("Novo relato no mural: ", "New post on the board: ", "Neuer Beitrag im Feedback-Bereich: ")
		if oQue == "comentario" {
			assunto = l.Diz("Novo comentário no mural: ", "New comment on the board: ", "Neuer Kommentar im Feedback-Bereich: ")
		}
		c := m.carta(l, assunto+titulo, fmt.Sprintf("%s:\n\n%s\n\n%s", nome, titulo, encurtar(texto, 1500)), l.Diz("Só aparece no mural depois que você aprovar.", "It only appears on the board after you approve it.", "Der Beitrag erscheint erst, wenn Sie ihn freigeben."))
		c.Botao, c.Link = l.Diz("Ver e aprovar", "View and approve", "Ansehen und freigeben"), fmt.Sprintf("%s#%d", m.endereco(l), relato)
		m.avisar(e, c)
	}
}

func encurtar(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return strings.TrimSpace(string(r[:n])) + "…"
	}
	return s
}

func (m *Mural) chaveParar(relato int, pessoa int64) string {
	h := hmac.New(sha256.New, m.segredo)
	fmt.Fprintf(h, "parar %d %d", relato, pessoa)
	return hex.EncodeToString(h.Sum(nil)[:12])
}

type frase [3]string

func (f frase) em(l lingua.Lingua) string { return l.Diz(f[0], f[1], f[2]) }

var situacoes = map[string]frase{
	"recebido": {"Recebido", "Received", "Eingegangen"}, "analise": {"Em análise", "Under review", "In Prüfung"}, "planejado": {"Planejado", "Planned", "Geplant"},
	"fazendo": {"Em andamento", "In progress", "In Arbeit"}, "pronto": {"Pronto", "Done", "Erledigt"}, "recusado": {"Não vamos fazer", "Won't do", "Wird nicht umgesetzt"},
}

// avisarQuemAcompanha manda a notícia a todos que acompanham o relato, menos a quem a causou e à equipe.
func (m *Mural) avisarQuemAcompanha(ctx context.Context, relato int, menos int64, monta func(l lingua.Lingua, titulo string) (assunto, texto string)) {
	m.avisarPessoas(ctx, relato, `SELECT p.id, p.email, p.lingua, r.titulo FROM acompanham a JOIN pessoas p ON p.id = a.pessoa_id JOIN relatos r ON r.id = a.relato_id WHERE a.relato_id = ? AND p.id <> ? AND p.bloqueada = 0`, []any{relato, menos}, monta)
}

func (m *Mural) avisarPessoas(ctx context.Context, relato int, sql string, args []any, monta func(l lingua.Lingua, titulo string) (assunto, texto string)) {
	rs, err := m.db.QueryContext(ctx, sql, args...)
	if err != nil {
		slog.Error("vendo quem acompanha", "erro", err)
		return
	}
	defer rs.Close()
	for rs.Next() {
		var id int64
		var email, s, titulo string
		if rs.Scan(&id, &email, &s, &titulo) != nil || m.daEquipe(email) {
			continue
		}
		l := lingua.Ler(s)
		assunto, texto := monta(l, titulo)
		c := m.carta(l, assunto, texto, l.Diz("Você recebe este aviso porque participa deste relato.", "You receive this because you take part in this post.", "Sie erhalten diese Nachricht, weil Sie an diesem Beitrag beteiligt sind."))
		c.Saida, c.SaidaDe = l.Diz("Parar de receber", "Stop these updates", "Abbestellen"), fmt.Sprintf("%s#parar/%d/%d/%s", m.endereco(l), relato, id, m.chaveParar(relato, id))
		c.Botao, c.Link = l.Diz("Abrir no mural", "Open on the board", "Beitrag öffnen"), fmt.Sprintf("%s#%d", m.endereco(l), relato)
		m.avisar(email, c)
	}
}
