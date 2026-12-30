package correio

import (
	"bytes"
	"context"
	"net/mail"
	"regexp"
	"strings"
	"time"

	"github.com/emersion/go-message"
	mensagem "github.com/emersion/go-message/mail"
)

// Autenticacao é o resultado de uma conferência (SPF, DKIM ou DMARC). Sem resultado, não houve.
type Autenticacao struct {
	Resultado string `json:"resultado"`
	Com       string `json:"com"` // o IP, no SPF; o domínio, no DKIM
}

// Resumo é o quadro de "Mostrar original".
type Resumo struct {
	ID      string       `json:"id"`
	Data    *time.Time   `json:"data"`
	Demora  *int64       `json:"demora"` // segundos entre a criação e a entrega
	De      string       `json:"de"`
	Para    string       `json:"para"`
	Assunto string       `json:"assunto"`
	SPF     Autenticacao `json:"spf"`
	DKIM    Autenticacao `json:"dkim"`
	DMARC   Autenticacao `json:"dmarc"`
	Texto   string       `json:"texto"`
}

func (c *Conta) ResumoOriginal(ctx context.Context, id int64) (*Resumo, error) {
	b, err := c.Original(ctx, id)
	if err != nil {
		return nil, err
	}
	return lerOriginal(b), nil
}

func lerOriginal(bruta []byte) *Resumo {
	r := &Resumo{Texto: strings.ToValidUTF8(string(bruta), "\uFFFD")}
	e, _ := message.Read(bytes.NewReader(bruta))
	if e == nil {
		return r
	}
	h := mensagem.Header{Header: e.Header}
	r.ID = strings.TrimSpace(h.Get("Message-Id"))
	r.De, r.Para = enderecos(h, "From"), enderecos(h, "To")
	if r.Assunto, _ = h.Text("Subject"); r.Assunto == "" {
		r.Assunto = h.Get("Subject")
	}
	if d, err := h.Date(); err == nil && !d.IsZero() {
		r.Data = &d
		// O primeiro Received é o último passo: a entrega na caixa.
		v := h.Get("Received")
		if t, err := mail.ParseDate(strings.TrimSpace(v[strings.LastIndex(v, ";")+1:])); err == nil && !t.Before(d) {
			s := int64(t.Sub(d) / time.Second)
			r.Demora = &s
		}
	}
	r.autenticar(h)
	return r
}

func enderecos(h mensagem.Header, campo string) string {
	as, err := h.AddressList(campo)
	if err != nil || len(as) == 0 {
		t, _ := h.Text(campo)
		return t
	}
	var ts []string
	for _, a := range as {
		if a.Name == "" {
			ts = append(ts, a.Address)
		} else {
			ts = append(ts, a.Name+" <"+a.Address+">")
		}
	}
	return strings.Join(ts, ", ")
}

var (
	reRecebeu     = regexp.MustCompile(`(?i)\bby\s+([^\s;()]+)`)
	reAutenticado = regexp.MustCompile(`(?i)\bwith\s+E?SMTPS?A\b`)
	reIP          = regexp.MustCompile(`\[(?:IPv6:)?([0-9A-Fa-f.:]+)\]`)
	reDesigna     = regexp.MustCompile(`(?i)\bdesignates?\s+([0-9A-Fa-f.:]+)\s+as\b`)
	reMetodo      = regexp.MustCompile(`(?i)^(spf|dkim|dmarc)\s*=\s*([a-z]+)`)
	reDominio     = regexp.MustCompile(`(?i)\bheader\.(?:d=|i=[^\s@]*@)([^\s;]+)`)
)

// autenticar lê o Authentication-Results do servidor que recebeu a mensagem. Quem envia também
// pode escrever esse cabeçalho: só vale o que está abaixo de um Received do mesmo servidor, e o
// primeiro deles. Abaixo de um envio com senha, tudo foi escrito por quem enviou.
func (r *Resumo) autenticar(h mensagem.Header) {
	servidores, ip := map[string]bool{}, ""
	for fs := h.Fields(); fs.Next(); {
		v := strings.Join(strings.Fields(fs.Value()), " ")
		switch strings.ToLower(fs.Key()) {
		case "received":
			limpo, _ := semComentarios(v)
			if reAutenticado.MatchString(limpo) {
				return
			}
			if m := reRecebeu.FindStringSubmatch(limpo); m != nil {
				servidores[strings.ToLower(m[1])] = true
			}
			if m := reIP.FindStringSubmatch(v); m != nil {
				ip = m[1]
			}
		case "authentication-results":
			ps := partesDe(v)
			quem, _, _ := strings.Cut(strings.TrimSpace(ps[0]), " ")
			if servidores[strings.ToLower(quem)] {
				r.resultados(ps[1:], ip)
				return
			}
		}
	}
}

func (r *Resumo) resultados(ps []string, ip string) {
	_, de, _ := strings.Cut(r.De, "@")
	de = strings.ToLower(strings.TrimRight(de, ">"))
	melhor := 0
	for _, p := range ps {
		limpo, comentario := semComentarios(strings.TrimSpace(p))
		m := reMetodo.FindStringSubmatch(limpo)
		if m == nil {
			continue
		}
		a := Autenticacao{Resultado: strings.ToUpper(m[2])}
		switch strings.ToLower(m[1]) {
		case "spf":
			if a.Com = ip; r.SPF.Resultado == "" {
				if d := reDesigna.FindStringSubmatch(comentario); d != nil {
					a.Com = d[1]
				}
				r.SPF = a
			}
		case "dmarc":
			if r.DMARC.Resultado == "" {
				r.DMARC = a
			}
		case "dkim":
			// Com várias assinaturas, mostra a que vale mais: a válida do domínio de quem enviou.
			if d := reDominio.FindStringSubmatch(limpo); d != nil {
				a.Com = strings.ToLower(d[1])
			}
			n := 1
			if a.Resultado == "PASS" {
				n = 2
				if a.Com != "" && (de == a.Com || strings.HasSuffix(de, "."+a.Com) || strings.HasSuffix(a.Com, "."+de)) {
					n = 3
				}
			}
			if n > melhor {
				melhor, r.DKIM = n, a
			}
		}
	}
}

// percorrerCampo separa o que está dentro de parênteses e aspas, onde ";" não divide nada.
func percorrerCampo(v string, f func(c byte, comentario, aspas bool)) {
	fundo, aspas := 0, false
	for i := 0; i < len(v); i++ {
		c := v[i]
		switch {
		case c == '\\' && i+1 < len(v) && (aspas || fundo > 0):
			f(c, fundo > 0, aspas)
			i++
			c = v[i]
		case c == '"' && fundo == 0:
			aspas = !aspas
		case c == '(' && !aspas:
			fundo++
		case c == ')' && !aspas && fundo > 0:
			f(c, true, false)
			fundo--
			continue
		}
		f(c, fundo > 0, aspas)
	}
}

func partesDe(v string) []string {
	var b strings.Builder
	ps := []string{}
	percorrerCampo(v, func(c byte, comentario, aspas bool) {
		if c == ';' && !comentario && !aspas {
			ps = append(ps, b.String())
			b.Reset()
			return
		}
		b.WriteByte(c)
	})
	return append(ps, b.String())
}

func semComentarios(v string) (limpo, comentarios string) {
	var l, k strings.Builder
	percorrerCampo(v, func(c byte, comentario, _ bool) {
		if comentario {
			k.WriteByte(c)
		} else {
			l.WriteByte(c)
		}
	})
	return l.String(), k.String()
}
