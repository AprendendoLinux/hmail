// Pacote mailcow fala com a API de administração do mailcow, para o que o IMAP não faz:
// trocar a senha de uma caixa e saber os apelidos dela. É opcional.
package mailcow

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"hmail/interno/correio"
)

type Cliente struct {
	base, chave string
	http        *http.Client
}

func Novo(base, chave string, inseguro bool) *Cliente {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.TLSClientConfig = &tls.Config{InsecureSkipVerify: inseguro, MinVersion: tls.VersionTLS12}
	return &Cliente{base: base + "/api/v1/", chave: chave, http: &http.Client{Timeout: 20 * time.Second, Transport: t,
		// Um redirecionamento levaria a chave junto.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

func (c *Cliente) pedir(ctx context.Context, caminho string, corpo, v any) error {
	metodo, r := http.MethodGet, io.Reader(nil)
	if corpo != nil {
		j, err := json.Marshal(corpo)
		if err != nil {
			return err
		}
		metodo, r = http.MethodPost, bytes.NewReader(j)
	}
	p, err := http.NewRequestWithContext(ctx, metodo, c.base+caminho, r)
	if err != nil {
		return err
	}
	p.Header.Set("X-API-Key", c.chave)
	p.Header.Set("Content-Type", "application/json")
	res, err := c.http.Do(p)
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return fmt.Errorf("API do mailcow: %w", err)
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, 20<<20))
	if err != nil {
		return err
	}
	if res.StatusCode != http.StatusOK {
		// O mailcow explica no corpo, por exemplo, qual IP não está liberado.
		var x struct {
			Msg string `json:"msg"`
		}
		if json.Unmarshal(b, &x); x.Msg != "" {
			return fmt.Errorf("a API do mailcow recusou: %s", x.Msg)
		}
		return fmt.Errorf("a API do mailcow respondeu %s (confira a chave e os IPs liberados)", res.Status)
	}
	if err := json.Unmarshal(b, v); err != nil {
		return fmt.Errorf("a API do mailcow respondeu algo inesperado: %w", err)
	}
	return nil
}

// TrocarSenha muda a senha da caixa, com as regras de senha do mailcow.
func (c *Cliente) TrocarSenha(ctx context.Context, email, nova string) error {
	var caixa struct {
		Usuario string `json:"username"`
		Origem  string `json:"authsource"`
	}
	if err := c.pedir(ctx, "get/mailbox/"+url.PathEscape(email), nil, &caixa); err != nil {
		return err
	}
	if !strings.EqualFold(caixa.Usuario, email) {
		return fmt.Errorf("a API do mailcow não achou a caixa")
	}
	if caixa.Origem != "" && caixa.Origem != "mailcow" {
		return correio.ErrPedido("a senha desta conta é controlada por outro sistema da empresa. Fale com o administrador")
	}
	var r []struct {
		Tipo string `json:"type"`
		Msg  any    `json:"msg"`
	}
	if err := c.pedir(ctx, "edit/mailbox", map[string]any{"items": []string{email}, "attr": map[string]string{"password": nova, "password2": nova, "force_pw_update": "0"}}, &r); err != nil {
		return err
	}
	ok := false
	for _, x := range r {
		m := fmt.Sprint(x.Msg)
		switch {
		case x.Tipo == "success":
			ok = true
		case strings.Contains(m, "password_complexity"):
			return ErrFraca
		default:
			return fmt.Errorf("o mailcow recusou a troca de senha: %s", m)
		}
	}
	if !ok {
		return errors.New("o mailcow não confirmou a troca de senha")
	}
	return nil
}

// Testar confere o endereço, a chave e se ela pode gravar.
func (c *Cliente) Testar(ctx context.Context) (string, error) {
	var v struct {
		Versao string `json:"version"`
	}
	if err := c.pedir(ctx, "get/status/version", nil, &v); err != nil {
		return "", explicar(err)
	}
	if v.Versao == "" {
		return "", correio.ErrPedido("o endereço respondeu, mas não parece ser a API do mailcow")
	}
	// Uma alteração sem nenhum item não muda nada, e só uma chave de leitura e escrita a aceita.
	var r json.RawMessage
	if err := c.pedir(ctx, "edit/mailbox", map[string]any{"items": []string{}, "attr": map[string]string{}}, &r); err != nil {
		return "", correio.ErrPedido("a chave é só de leitura. Crie uma chave de leitura e escrita, para a troca de senha funcionar")
	}
	return "mailcow " + v.Versao + ", chave de leitura e escrita", nil
}

func explicar(err error) error {
	var ne net.Error
	if errors.As(err, &ne) {
		return correio.ExplicarRede(err)
	}
	return correio.ErrPedido(err.Error())
}

// Dominios são os domínios de e-mail ativos no mailcow.
func (c *Cliente) Dominios(ctx context.Context) ([]string, error) {
	var bruto json.RawMessage
	if err := c.pedir(ctx, "get/domain/all", nil, &bruto); err != nil {
		return nil, explicar(err)
	}
	var ds []struct {
		Nome  string `json:"domain_name"`
		Ativo any    `json:"active"`
	}
	json.Unmarshal(bruto, &ds) // sem domínios, vem {} no lugar da lista
	r := []string{}
	for _, d := range ds {
		if fmt.Sprint(d.Ativo) == "1" {
			r = append(r, strings.ToLower(d.Nome))
		}
	}
	slices.Sort(r)
	return r, nil
}

// ErrFraca: a senha não segue as regras definidas pelo administrador no mailcow.
const ErrFraca = correio.ErrPedido("a senha é fraca demais para as regras da empresa. Use mais caracteres, com letras maiúsculas e minúsculas, números e símbolos")

// Apelidos são os endereços que entregam nesta caixa, sem os curingas ("@dominio").
func (c *Cliente) Apelidos(ctx context.Context, email string) ([]string, error) {
	var bruto json.RawMessage
	if err := c.pedir(ctx, "get/alias/all", nil, &bruto); err != nil {
		return nil, err
	}
	var as []struct {
		Endereco string `json:"address"`
		Vai      string `json:"goto"`
		Ativo    int    `json:"active"`
	}
	json.Unmarshal(bruto, &as) // sem apelidos, vem {} no lugar da lista
	r := []string{}
	for _, a := range as {
		e := strings.ToLower(a.Endereco)
		if a.Ativo != 1 || e == email || strings.HasPrefix(e, "@") {
			continue
		}
		if slices.ContainsFunc(strings.Split(a.Vai, ","), func(x string) bool { return strings.EqualFold(strings.TrimSpace(x), email) }) {
			r = append(r, e)
		}
	}
	return r, nil
}
