package correio

import (
	"bytes"
	"html/template"
	"io"
	"strings"
	"time"

	"github.com/emersion/go-message/mail"
)

// Avisos manda os e-mails do próprio Hmail: códigos, links e avisos de segurança.
type Avisos struct {
	SMTP         SMTP
	Email, Senha string // quem se autentica
	De           string // o remetente
}

// Carta é um e-mail do Hmail. Os parágrafos são separados por linhas em branco.
type Carta struct {
	Assunto, Texto string
	Botao, Link    string // um botão depois do texto
	Codigo         string // em destaque
	Fim            string
}

func paragrafos(s string) (r []string) {
	for _, p := range strings.Split(s, "\n\n") {
		if p = strings.TrimSpace(p); p != "" {
			r = append(r, p)
		}
	}
	return
}

// Estilos nos próprios elementos: é o que os programas de e-mail respeitam.
var modelo = template.Must(template.New("carta").Funcs(template.FuncMap{"paragrafos": paragrafos}).Parse(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>{{.Assunto}}</title></head>
<body style="margin:0;padding:0;background:#f6f7fd">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f7fd"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px"><tr><td style="padding:32px;font:16px/1.55 Roboto,Arial,sans-serif;color:#1f2130">
<p style="margin:0 0 24px;font:600 22px Arial,sans-serif;color:#3b43c4">Hmail</p>
{{range paragrafos .Texto}}<p style="margin:0 0 16px">{{.}}</p>
{{end}}{{if .Link}}<p style="margin:24px 0"><a href="{{.Link}}" style="display:inline-block;background:#3b43c4;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 28px;border-radius:24px">{{.Botao}}</a></p>
{{end}}{{if .Codigo}}{{if .Link}}<p style="margin:0 0 8px">Está em outro aparelho? Digite este código na página:</p>
{{end}}<p style="margin:0 0 24px;font:bold 28px Consolas,Menlo,monospace;letter-spacing:3px">{{.Codigo}}</p>
{{end}}{{range paragrafos .Fim}}<p style="margin:0 0 12px;font-size:14px;color:#5b5f70">{{.}}</p>
{{end}}</td></tr></table></td></tr></table></body></html>
`))

func (c Carta) simples() string {
	t := c.Texto
	if c.Link != "" {
		t += "\n\n" + c.Botao + ":\n" + c.Link
	}
	if c.Codigo != "" {
		if c.Link != "" {
			t += "\n\nEstá em outro aparelho? Digite este código na página: " + c.Codigo
		} else {
			t += "\n\n" + c.Codigo
		}
	}
	if c.Fim != "" {
		t += "\n\n" + c.Fim
	}
	return t
}

func (a Avisos) Enviar(para string, c Carta) error {
	var h mail.Header
	h.SetDate(time.Now())
	h.SetAddressList("From", []*mail.Address{{Name: "Hmail", Address: a.De}})
	h.SetAddressList("To", []*mail.Address{{Address: para}})
	h.SetSubject(c.Assunto)
	_, dom, _ := strings.Cut(a.De, "@")
	h.SetMessageID(aleatorio() + "@" + dom)
	h.Set("Auto-Submitted", "auto-generated") // sem respostas automáticas de volta
	h.Set("Mime-Version", "1.0")
	var html, b bytes.Buffer
	if err := modelo.Execute(&html, c); err != nil {
		return err
	}
	w, err := mail.CreateInlineWriter(&b, h)
	if err != nil {
		return err
	}
	for _, x := range [][2]string{{"text/plain", c.simples() + "\n"}, {"text/html", html.String()}} {
		var ph mail.InlineHeader
		ph.SetContentType(x[0], map[string]string{"charset": "utf-8"})
		ph.Set("Content-Transfer-Encoding", "quoted-printable")
		p, err := w.CreatePart(ph)
		if err != nil {
			return err
		}
		if _, err := io.WriteString(p, strings.ReplaceAll(x[1], "\n", "\r\n")); err != nil {
			return err
		}
		if err := p.Close(); err != nil {
			return err
		}
	}
	if err := w.Close(); err != nil {
		return err
	}
	return a.SMTP.Enviar(a.Email, a.Senha, a.De, []string{para}, b.Bytes())
}
