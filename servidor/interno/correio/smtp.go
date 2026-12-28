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

// Testar conecta sem entrar.
func (s SMTP) Testar() (string, error) {
	c, err := s.conectar(8 * time.Second)
	if err != nil {
		return "", ExplicarRede(err)
	}
	defer c.Close()
	if ok, _ := c.Extension("AUTH"); !ok {
		return "", ErrPedido("o servidor respondeu, mas não aceita login nesta porta. Use a 465 ou a 587")
	}
	c.Quit()
	return "Conexão segura e servidor respondendo", nil
}

// entrar conecta e faz o login da pessoa.
func (s SMTP) entrar(email, senha string) (*smtp.Client, error) {
	host, _, _ := net.SplitHostPort(s.Endereco)
	c, err := s.conectar(15 * time.Second)
	if err == nil {
		if err = c.Auth(smtp.PlainAuth("", email, senha, host)); err != nil {
			c.Close()
		}
	}
	if err != nil {
		return nil, erroSMTP(err)
	}
	return c, nil
}

func (s SMTP) conectar(espera time.Duration) (*smtp.Client, error) {
	host, porta, err := net.SplitHostPort(s.Endereco)
	if err != nil {
		return nil, fmt.Errorf("o servidor de envio não está configurado: %w", err)
	}
	conn, err := net.DialTimeout("tcp", s.Endereco, espera)
	if err != nil {
		return nil, err
	}
	conn.SetDeadline(time.Now().Add(espera))
	cfg := &tls.Config{ServerName: host, InsecureSkipVerify: s.Inseguro, MinVersion: tls.VersionTLS12}
	if porta == "465" {
		conn = tls.Client(conn, cfg)
	}
	c, err := smtp.NewClient(conn, host)
	if err != nil {
		conn.Close()
		return nil, err
	}
	if err = c.Hello("hmail"); err == nil && porta != "465" {
		err = c.StartTLS(cfg)
	}
	if err != nil {
		c.Close()
		return nil, err
	}
	conn.SetDeadline(time.Now().Add(5 * time.Minute))
	return c, nil
}

// Enviar entrega a mensagem com o login da própria pessoa. de é o endereço dela ou um dos
// que ela pode usar; quem decide é o servidor.
func (s SMTP) Enviar(email, senha, de string, para []string, msg []byte) error {
	c, err := s.entrar(email, senha)
	if err != nil {
		return err
	}
	defer c.Close()
	if err := c.Mail(de); err != nil {
		return erroSMTP(err)
	}
	for _, p := range para {
		if err := c.Rcpt(p); err != nil {
			var e *textproto.Error
			if errors.As(err, &e) {
				if naoEDono(e) {
					return ErrPedido(fmt.Sprintf("o servidor não deixa mais esta conta enviar como %s", de))
				}
				t := fmt.Sprintf("o servidor recusou o destinatário %s: %s", p, motivo(e))
				if e.Code < 500 {
					return recusaTemporaria(t)
				}
				return ErrPedido(t)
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
		var e *textproto.Error
		if !errors.As(err, &e) {
			// O servidor já tinha tudo: tentar de novo poderia mandar duas vezes.
			return ErrPedido("a conexão caiu no fim do envio. Confirme com quem recebe se ela chegou antes de mandar de novo")
		}
		return erroSMTP(err)
	}
	c.Quit()
	return nil
}

// PodeEnviarComo pergunta ao servidor, sem mandar nada, se a conta pode usar o endereço.
func (s SMTP) PodeEnviarComo(email, senha, de string) (bool, error) {
	c, err := s.entrar(email, senha)
	if err != nil {
		return false, err
	}
	defer c.Close()
	if err = c.Mail(de); err == nil {
		err = c.Rcpt(email)
	}
	var e *textproto.Error
	if errors.As(err, &e) && e.Code >= 500 {
		return false, nil
	}
	if err != nil {
		return false, erroSMTP(err)
	}
	c.Reset()
	c.Quit()
	return true, nil
}

func naoEDono(e *textproto.Error) bool { return strings.Contains(e.Msg, "not owned by user") }

func motivo(e *textproto.Error) string {
	switch {
	case strings.Contains(e.Msg, "User unknown"), strings.Contains(e.Msg, "user unknown"), strings.Contains(e.Msg, "5.1.1"):
		return "este endereço não existe"
	case strings.Contains(e.Msg, "Domain not found"), strings.Contains(e.Msg, "5.1.2"):
		return "este domínio não existe"
	}
	return limpar(e.Msg, 300)
}

const ErrSenhaEnvio = ErrPedido("o servidor de envio recusou a senha")

// recusaTemporaria é uma recusa que o servidor diz que pode passar (códigos 4xx).
type recusaTemporaria string

func (e recusaTemporaria) Error() string { return string(e) }
func (e recusaTemporaria) Unwrap() error { return ErrPedido(e) }

func erroSMTP(err error) error {
	var e *textproto.Error
	if errors.As(err, &e) {
		switch {
		case e.Code == 535:
			return ErrSenhaEnvio
		case e.Code == 552 || strings.Contains(e.Msg, "5.3.4"):
			return ErrPedido("a mensagem é grande demais para o servidor")
		}
		if e.Code < 500 {
			return recusaTemporaria("o servidor recusou a mensagem por enquanto: " + motivo(e))
		}
		return ErrPedido("o servidor recusou a mensagem: " + motivo(e))
	}
	return fmt.Errorf("sem conexão com o servidor de envio: %w", err)
}
