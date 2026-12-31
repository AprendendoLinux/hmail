package agenda

import (
	"bytes"
	"cmp"
	"fmt"
	"html/template"
	"strconv"
	"strings"
	"time"
)

var (
	mesesPT = []string{"janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"}
	diasPT  = []string{"domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"}
)

func dataTexto(t time.Time, en bool) string {
	if en {
		return t.Format("Monday, January 2, 2006")
	}
	return fmt.Sprintf("%s, %d de %s de %d", diasPT[t.Weekday()], t.Day(), mesesPT[t.Month()-1], t.Year())
}

func dataCurta(t time.Time, en bool) string {
	if en {
		return t.Format("Mon, Jan 2, 2006")
	}
	return fmt.Sprintf("%s., %d de %s. de %d", string([]rune(diasPT[t.Weekday()])[:3]), t.Day(), string([]rune(mesesPT[t.Month()-1])[:3]), t.Year())
}

func horaTexto(t time.Time, en bool) string {
	if en {
		return t.Format("3:04 PM")
	}
	return t.Format("15:04")
}

// Tempos lê as datas de um evento já montado, no fuso dado.
func (e Evento) Tempos(l *time.Location) (ini, fim time.Time) {
	if e.DiaInteiro {
		ini, _ = time.Parse(time.DateOnly, e.Inicio)
		fim, _ = time.Parse(time.DateOnly, e.Fim)
		return
	}
	ini, _ = time.Parse(time.RFC3339, e.Inicio)
	fim, _ = time.Parse(time.RFC3339, e.Fim)
	return ini.In(l), fim.In(l)
}

func fusoCurto(t time.Time) string {
	_, s := t.Zone()
	if s == 0 {
		return "GMT"
	}
	c := "+"
	if s < 0 {
		c, s = "-", -s
	}
	r := fmt.Sprintf("GMT%s%d", c, s/3600)
	if m := s % 3600 / 60; m != 0 {
		r += fmt.Sprintf(":%02d", m)
	}
	return r
}

// Quando escreve o dia e o horário por extenso.
func (e Evento) Quando(l *time.Location, en, curto bool) string {
	ini, fim := e.Tempos(l)
	data := dataTexto
	if curto {
		data = dataCurta
	}
	mesmo := func(a, b time.Time) bool { return a.Format(time.DateOnly) == b.Format(time.DateOnly) }
	if e.DiaInteiro {
		if u := fim.AddDate(0, 0, -1); !mesmo(ini, u) && u.After(ini) {
			return data(ini, en) + " – " + data(u, en)
		}
		return data(ini, en)
	}
	r := data(ini, en) + ", " + horaTexto(ini, en) + " – "
	if !mesmo(ini, fim) {
		r += data(fim, en) + ", "
	}
	return r + horaTexto(fim, en) + " (" + fusoCurto(ini) + ")"
}

// repeteTexto descreve a repetição.
func (e Evento) repeteTexto(l *time.Location, en bool) string {
	if e.Repete == "" {
		return ""
	}
	p := map[string]string{}
	for _, x := range strings.Split(strings.ToUpper(e.Repete), ";") {
		k, v, _ := strings.Cut(x, "=")
		p[k] = v
	}
	pega := func(pt, ing string) string {
		if en {
			return ing
		}
		return pt
	}
	n := max(1, func() int { x, _ := strconv.Atoi(p["INTERVAL"]); return x }())
	r := ""
	f := map[string][4]string{"DAILY": {"Todos os dias", "A cada %d dias", "Every day", "Every %d days"}, "WEEKLY": {"Toda semana", "A cada %d semanas", "Every week", "Every %d weeks"}, "MONTHLY": {"Todo mês", "A cada %d meses", "Every month", "Every %d months"}, "YEARLY": {"Todo ano", "A cada %d anos", "Every year", "Every %d years"}}[p["FREQ"]]
	if f[0] == "" {
		return ""
	}
	if n == 1 {
		r = pega(f[0], f[2])
	} else {
		r = fmt.Sprintf(pega(f[1], f[3]), n)
	}
	if p["FREQ"] == "WEEKLY" {
		var ds []string
		for i, d := range diasDaSemana {
			if strings.Contains(","+p["BYDAY"]+",", ","+d+",") {
				ds = append(ds, pega(diasPT[i], time.Weekday(i).String()))
			}
		}
		if len(ds) > 0 {
			r += ": " + strings.Join(ds, ", ")
		}
	}
	if c := p["COUNT"]; c != "" {
		r += pega(", "+c+" vezes", ", "+c+" times")
	} else if u := p["UNTIL"]; u != "" {
		if t, dia, err := deChave(u); err == nil {
			if !dia {
				t = t.In(l)
			}
			r += pega(", até ", ", until ") + dataCurta(t, en)
		}
	}
	return r
}

// Que é o motivo do e-mail.
type Que string

const (
	Convida Que = "convite"
	Muda    Que = "mudou"
	Cancelo Que = "cancelado"
	Sim     Que = "sim"
	Nao     Que = "nao"
	Talvez  Que = "talvez"

	// De uma página de agendamento, para quem marcou.
	Marcado    Que = "marcado"
	Remarcado  Que = "remarcado"
	Desmarcado Que = "desmarcado"
)

var frases = map[Que][4]string{ // assunto e frase, em português e em inglês
	Convida: {"Convite: ", " convidou você para este evento", "Invitation: ", " invited you to this event"},
	Muda:    {"Convite atualizado: ", " mudou este evento", "Updated invitation: ", " changed this event"},
	Cancelo: {"Evento cancelado: ", " cancelou este evento", "Canceled event: ", " canceled this event"},
	Sim:     {"Aceito: ", " aceitou este convite", "Accepted: ", " accepted this invitation"},
	Nao:     {"Recusado: ", " recusou este convite", "Declined: ", " declined this invitation"},
	Talvez:  {"Talvez: ", " respondeu “Talvez” a este convite", "Tentative: ", " replied “Maybe” to this invitation"},

	Marcado:    {"Horário marcado: ", "Seu horário com %s está marcado", "Booked: ", "Your appointment with %s is booked"},
	Remarcado:  {"Horário mudado: ", "Seu horário com %s mudou", "Rescheduled: ", "Your appointment with %s has changed"},
	Desmarcado: {"Horário cancelado: ", "Seu horário com %s foi cancelado", "Canceled: ", "Your appointment with %s was canceled"},
}

type linhaCarta struct {
	Nome, Texto, Link string
	HTML              template.HTML // já limpo
}

var modeloConvite = template.Must(template.New("convite").Parse(`<!DOCTYPE html>
<html lang="{{if .En}}en{{else}}pt-BR{{end}}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>{{.Assunto}}</title></head>
<body style="margin:0;padding:0;background:#f6f7fc"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f7fc"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #dfe2ec;border-radius:12px"><tr><td style="padding:24px 28px;font:15px/1.5 Roboto,Arial,sans-serif;color:#1f1f1f">
<p style="margin:0 0 6px;color:#5b5f6b">{{.Frase}}</p>
<h1 style="margin:0 0 16px;font-size:22px;line-height:28px;font-weight:500{{if .Riscado}};text-decoration:line-through{{end}}">{{.Titulo}}</h1>
{{if .Link}}<p style="margin:0 0 18px"><a href="{{.Link}}" style="display:inline-block;background:#3b46c4;color:#ffffff;text-decoration:none;font-weight:bold;padding:10px 24px;border-radius:20px">{{.Entrar}}</a></p>
{{end}}{{range .Linhas}}<p style="margin:0 0 12px"><strong style="font-weight:600">{{.Nome}}</strong>{{if .HTML}}</p><div style="margin:-12px 0 12px">{{.HTML}}</div>{{else}}<br><span style="white-space:pre-wrap">{{if .Link}}<a href="{{.Link}}" style="color:#3b46c4">{{.Texto}}</a>{{else}}{{.Texto}}{{end}}</span></p>{{end}}
{{end}}</td></tr></table></td></tr></table></body></html>
`))

// Carta escreve o e-mail de um evento: o assunto, o texto e o HTML.
func (e Evento) Carta(q Que, quem string, l *time.Location, en bool) (assunto, texto, html string, err error) {
	if x := carregar(e.Fuso); x != nil {
		l = x
	}
	pega := func(pt, ing string) string {
		if en {
			return ing
		}
		return pt
	}
	f, titulo := frases[q], cmp.Or(e.Titulo, pega("(sem título)", "(no title)"))
	i := 0
	if en {
		i = 2
	}
	assunto = f[i] + titulo + ", " + e.Quando(l, en, true)
	ls := []linhaCarta{{Nome: pega("Quando", "When"), Texto: e.Quando(l, en, false)}}
	if r := e.repeteTexto(l, en); r != "" && !e.Excecao {
		ls[0].Texto += "\n" + r
	}
	if e.Local != "" {
		x := linhaCarta{Nome: pega("Onde", "Where"), Texto: e.Local}
		if strings.HasPrefix(e.Local, "https://") && !strings.ContainsAny(e.Local, " \n") {
			x.Link = e.Local
		}
		ls = append(ls, x)
	}
	convite := q == Convida || q == Muda || q == Marcado || q == Remarcado
	if convite && e.Descricao != "" {
		ls = append(ls, linhaCarta{Nome: pega("Descrição", "Description"), Texto: e.Descricao, HTML: template.HTML(e.DescricaoHTML)})
	}
	if convite && len(e.Convidados) > 0 {
		var ns []string
		for _, c := range e.Convidados {
			n := cmp.Or(c.Nome, c.Email)
			if c.Organizador {
				n += pega(" (organizador)", " (organizer)")
			} else if c.Opcional {
				n += pega(" (opcional)", " (optional)")
			}
			if ns = append(ns, n); len(ns) == 30 && len(e.Convidados) > 30 {
				ns = append(ns, "…")
				break
			}
		}
		ls = append(ls, linhaCarta{Nome: pega("Convidados", "Guests"), Texto: strings.Join(ns, "\n")})
	}
	if convite && e.Gerir != "" {
		ls = append(ls, linhaCarta{Nome: pega("Precisa mudar?", "Need to change it?"), Texto: pega("Remarcar ou cancelar", "Reschedule or cancel"), Link: e.Gerir})
	}
	frase := quem + f[i+1]
	if strings.Contains(f[i+1], "%s") {
		frase = fmt.Sprintf(f[i+1], quem)
	}
	v := struct {
		Assunto, Frase, Titulo, Link, Entrar string
		Linhas                               []linhaCarta
		En, Riscado                          bool
	}{assunto, frase, titulo, "", pega("Entrar na reunião", "Join the meeting"), ls, en, q == Cancelo || q == Desmarcado}
	if convite {
		v.Link = e.Link
	}
	var t strings.Builder
	t.WriteString(v.Frase + "\n\n" + titulo + "\n")
	if v.Link != "" {
		t.WriteString("\n" + v.Entrar + ": " + v.Link + "\n")
	}
	for _, x := range ls {
		t.WriteString("\n" + x.Nome + ": " + x.Texto + "\n")
		if x.Link != "" && x.Link != x.Texto {
			t.WriteString(x.Link + "\n")
		}
	}
	var b bytes.Buffer
	err = modeloConvite.Execute(&b, v)
	return assunto, t.String(), b.String(), err
}
