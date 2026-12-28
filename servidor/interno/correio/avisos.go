package correio

import (
	"bytes"
	"strings"
	"time"

	"github.com/emersion/go-message/mail"
)

// Avisos manda os e-mails do próprio Hmail: códigos e avisos de segurança.
type Avisos struct {
	SMTP         SMTP
	Email, Senha string
}

// Enviar manda um texto simples; os parágrafos são separados por linhas em branco.
func (a Avisos) Enviar(para, assunto, texto string) error {
	var h mail.Header
	h.SetDate(time.Now())
	h.SetAddressList("From", []*mail.Address{{Name: "Hmail", Address: a.Email}})
	h.SetAddressList("To", []*mail.Address{{Address: para}})
	h.SetSubject(assunto)
	_, dom, _ := strings.Cut(a.Email, "@")
	h.SetMessageID(aleatorio() + "@" + dom)
	h.Set("Auto-Submitted", "auto-generated") // sem respostas automáticas de volta
	h.Set("Mime-Version", "1.0")
	h.SetContentType("text/plain", map[string]string{"charset": "utf-8"})
	h.Set("Content-Transfer-Encoding", "quoted-printable")
	var b bytes.Buffer
	w, err := mail.CreateSingleInlineWriter(&b, h)
	if err != nil {
		return err
	}
	if _, err := w.Write([]byte(strings.ReplaceAll(texto, "\n", "\r\n") + "\r\n")); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return a.SMTP.Enviar(a.Email, a.Senha, a.Email, []string{para}, b.Bytes())
}
