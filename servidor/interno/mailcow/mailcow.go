// Pacote mailcow fala com a API de administração do mailcow, para o que o IMAP não faz:
// trocar a senha de uma caixa e saber os apelidos dela. É opcional.
package mailcow

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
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
	return c.editar(ctx, email, map[string]any{"password": nova, "password2": nova, "force_pw_update": "0"})
}

type resposta []struct {
	Tipo string `json:"type"`
	Msg  any    `json:"msg"`
}

// conferir devolve o primeiro erro da resposta de uma alteração.
func (r resposta) conferir() error {
	ok := false
	for _, x := range r {
		m := fmt.Sprint(x.Msg)
		switch {
		case x.Tipo == "success":
			ok = true
		case strings.Contains(m, "password_complexity"):
			return ErrFraca
		default:
			return fmt.Errorf("o mailcow recusou a alteração: %s", m)
		}
	}
	if !ok {
		return errors.New("o mailcow não confirmou a alteração")
	}
	return nil
}

func (c *Cliente) editar(ctx context.Context, email string, attr map[string]any) error {
	var r resposta
	if err := c.pedir(ctx, "edit/mailbox", map[string]any{"items": []string{email}, "attr": attr}, &r); err != nil {
		return err
	}
	return r.conferir()
}

// Caixa é o que o Hmail usa de uma caixa do mailcow.
type Caixa struct {
	Email     string
	Seguranca string // o "e-mail de recuperação de senha" do mailcow
}

type caixaAPI struct {
	Usuario   string `json:"username"`
	Origem    string `json:"authsource"`
	Ativa     any    `json:"active"`
	Atributos struct {
		Recuperacao   string `json:"recovery_email"`
		Compartilhada any    `json:"shared"`
	} `json:"attributes"`
}

// serve: a caixa entra com senha própria, guardada no mailcow.
func (x caixaAPI) serve() bool {
	return fmt.Sprint(x.Ativa) == "1" && (x.Origem == "" || x.Origem == "mailcow") && fmt.Sprint(x.Atributos.Compartilhada) != "1"
}

func (x caixaAPI) caixa() Caixa {
	return Caixa{strings.ToLower(x.Usuario), strings.ToLower(strings.TrimSpace(x.Atributos.Recuperacao))}
}

// Caixa busca uma caixa ativa.
func (c *Cliente) Caixa(ctx context.Context, email string) (Caixa, error) {
	var x caixaAPI
	if err := c.pedir(ctx, "get/mailbox/"+url.PathEscape(email), nil, &x); err != nil {
		return Caixa{}, err
	}
	if !strings.EqualFold(x.Usuario, email) || !x.serve() {
		return Caixa{}, fmt.Errorf("a API do mailcow não achou a caixa")
	}
	return x.caixa(), nil
}

// Caixas são as caixas ativas de um domínio.
func (c *Cliente) Caixas(ctx context.Context, dominio string) ([]Caixa, error) {
	var bruto json.RawMessage
	if err := c.pedir(ctx, "get/mailbox/all/"+url.PathEscape(dominio), nil, &bruto); err != nil {
		return nil, err
	}
	var xs []caixaAPI
	json.Unmarshal(bruto, &xs) // sem caixas, vem {} no lugar da lista
	var r []Caixa
	for _, x := range xs {
		// Com um domínio que não conhece, o mailcow devolve as caixas de todos.
		if k := x.caixa(); x.serve() && strings.HasSuffix(k.Email, "@"+dominio) {
			r = append(r, k)
		}
	}
	return r, nil
}

// DefinirSeguranca grava o e-mail de segurança no campo do próprio mailcow, e a recuperação de
// senha dele também passa a usá-lo.
func (c *Cliente) DefinirSeguranca(ctx context.Context, email, seguranca string) error {
	return c.editar(ctx, email, map[string]any{"pw_recovery_email": seguranca})
}

// ErrOcupado: o endereço já é de uma caixa ou de um apelido que não é do Hmail.
const ErrOcupado = correio.ErrPedido("o endereço da caixa de envio já existe no mailcow e não foi criado pelo Hmail")

// CriarCaixaDeEnvio cria a caixa que manda os e-mails do Hmail e devolve a senha dela.
func (c *Cliente) CriarCaixaDeEnvio(ctx context.Context, email string) (string, error) {
	b := make([]byte, 24)
	rand.Read(b)
	senha := "Hm1-" + base64.RawURLEncoding.EncodeToString(b) // atende às regras de senha mais comuns
	local, dom, _ := strings.Cut(email, "@")
	var r resposta
	if err := c.pedir(ctx, "add/mailbox", map[string]any{"local_part": local, "domain": dom, "name": "Hmail", "quota": "50", "password": senha, "password2": senha, "active": "1",
		"force_pw_update": "0", "force_tfa": "0", "sogo_access": "0", "protocol_access": acessosDoHmail}, &r); err != nil {
		return "", explicar(err)
	}
	for _, x := range r {
		if m := fmt.Sprint(x.Msg); strings.Contains(m, "is_alias_or_mailbox") || strings.Contains(m, "object_exists") {
			if c.CaixaDoHmail(ctx, email) { // de uma instalação anterior: ganha outra senha
				return senha, c.editar(ctx, email, map[string]any{"password": senha, "password2": senha, "active": "1", "protocol_access": acessosDoHmail})
			}
			return "", ErrOcupado
		} else if strings.Contains(m, "domain_not_found") || strings.Contains(m, "domain_invalid") {
			return "", correio.ErrPedido("o domínio " + dom + " não existe no mailcow")
		}
	}
	if err := r.conferir(); err != nil {
		return "", correio.ErrPedido(err.Error())
	}
	return senha, nil
}

// A caixa do Hmail só manda e-mails e marca horários nas agendas que as pessoas liberam para ela.
var acessosDoHmail = []string{"smtp", "dav"}

// LiberarAgenda dá o acesso às agendas a uma caixa criada antes de ele existir.
func (c *Cliente) LiberarAgenda(ctx context.Context, email string) error {
	return c.editar(ctx, email, map[string]any{"protocol_access": acessosDoHmail})
}

// CaixaDoHmail diz se a caixa foi criada por CriarCaixaDeEnvio. Nas outras, o Hmail não mexe.
func (c *Cliente) CaixaDoHmail(ctx context.Context, email string) bool {
	var x struct {
		Usuario   string `json:"username"`
		Nome      string `json:"name"`
		Atributos struct {
			Imap any `json:"imap_access"`
		} `json:"attributes"`
	}
	err := c.pedir(ctx, "get/mailbox/"+url.PathEscape(email), nil, &x)
	return err == nil && strings.EqualFold(x.Usuario, email) && x.Nome == "Hmail" && fmt.Sprint(x.Atributos.Imap) == "0"
}

// PermitirRemetente deixa a caixa de envio usar um endereço, no lugar do que ela podia usar antes.
func (c *Cliente) PermitirRemetente(ctx context.Context, caixa, de string) error {
	dentro, fora := []string{"default"}, ""
	if !strings.EqualFold(caixa, de) {
		fora = de
	}
	err := c.editar(ctx, caixa, map[string]any{"sender_acl": dentro, "extended_sender_acl": fora})
	if err != nil && strings.Contains(err.Error(), "extra_acl_invalid_domain") { // o domínio é do próprio mailcow
		err = c.editar(ctx, caixa, map[string]any{"sender_acl": []string{de}, "extended_sender_acl": ""})
	}
	if err != nil {
		return explicar(err)
	}
	return nil
}

// DefinirRecuperacao grava a carta da recuperação de senha do mailcow. A API não deixa ler o que está
// lá, e grava tudo junto.
func (c *Cliente) DefinirRecuperacao(ctx context.Context, de, assunto, texto, html string) error {
	var r resposta
	err := c.pedir(ctx, "edit/reset-password-notification", map[string]any{"items": []string{"none"}, "attr": map[string]string{
		"from": de, "subject": assunto, "text_tmpl": texto, "html_tmpl": html}}, &r)
	if err == nil {
		err = r.conferir()
	}
	if err != nil {
		return explicar(err)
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
