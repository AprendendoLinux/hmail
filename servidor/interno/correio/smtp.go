package correio

import (
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/smtp"
	"net/textproto"
	"strings"
	"time"
)

// SMTP diz como entregar mensagens ao mailcow: porta 465 (TLS direto) ou 587 (STARTTLS).
type SMTP struct {
	Endereco string
	Inseguro bool
}

// Enviar entrega a mensagem com o login da própria pessoa.
func (s SMTP) Enviar(email, senha string, para []string, msg []byte) error {
	host, porta, err := net.SplitHostPort(s.Endereco)
	if err != nil {
		return fmt.Errorf("HMAIL_SMTP precisa ser servidor:porta: %w", err)
	}
	conn, err := net.DialTimeout("tcp", s.Endereco, 15*time.Second)
	if err != nil {
		return erroSMTP(err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(5 * time.Minute))
	cfg := &tls.Config{ServerName: host, InsecureSkipVerify: s.Inseguro, MinVersion: tls.VersionTLS12}
	if porta == "465" {
		conn = tls.Client(conn, cfg)
	}
	c, err := smtp.NewClient(conn, host)
	if err != nil {
		return erroSMTP(err)
	}
	defer c.Close()
	if err := c.Hello("hmail"); err != nil {
		return erroSMTP(err)
	}
	if porta != "465" {
		if err := c.StartTLS(cfg); err != nil {
			return erroSMTP(err)
		}
	}
	if err := c.Auth(smtp.PlainAuth("", email, senha, host)); err != nil {
		return erroSMTP(err)
	}
	if err := c.Mail(email); err != nil {
		return erroSMTP(err)
	}
	for _, p := range para {
		if err := c.Rcpt(p); err != nil {
			var e *textproto.Error
			if errors.As(err, &e) {
				return ErrPedido(fmt.Sprintf("o servidor recusou o destinatário %s: %s", p, motivo(e)))
			}
			return erroSMTP(err)
		}
	}
	w, err := c.Data()
	if err != nil {
		return erroSMTP(err)
	}
	if _, err := w.Write(msg); err != nil {
		return erroSMTP(err)
	}
	if err := w.Close(); err != nil {
		return erroSMTP(err)
	}
	c.Quit()
	return nil
}

func motivo(e *textproto.Error) string {
	switch {
	case strings.Contains(e.Msg, "User unknown"), strings.Contains(e.Msg, "user unknown"), strings.Contains(e.Msg, "5.1.1"):
		return "este endereço não existe"
	case strings.Contains(e.Msg, "Domain not found"), strings.Contains(e.Msg, "5.1.2"):
		return "este domínio não existe"
	}
	return limpar(e.Msg, 300)
}

func erroSMTP(err error) error {
	var e *textproto.Error
	if errors.As(err, &e) {
		switch {
		case e.Code == 535:
			return ErrPedido("o servidor de envio recusou a senha")
		case e.Code == 552 || strings.Contains(e.Msg, "5.3.4"):
			return ErrPedido("a mensagem é grande demais para o servidor")
		}
		return ErrPedido("o servidor recusou a mensagem: " + motivo(e))
	}
	return fmt.Errorf("sem conexão com o servidor de envio: %w", err)
}
