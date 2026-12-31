// Pacote contatos lê e grava a agenda pessoal do SOGo por CardDAV, a mesma que o
// celular sincroniza. Nada fica copiado no Hmail.
package contatos

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/emersion/go-vcard"
	"github.com/emersion/go-webdav"
	"github.com/emersion/go-webdav/carddav"
	"hmail/interno/correio"
)

type Contato struct {
	ID        string   `json:"id"`
	Nome      string   `json:"nome"`
	Emails    []string `json:"emails"`
	Telefones []string `json:"telefones"`
	Empresa   string   `json:"empresa"`
	Cargo     string   `json:"cargo"`
	Notas     string   `json:"notas"`
	// Aniversario é AAAA-MM-DD, ou --MM-DD para quem não diz o ano.
	Aniversario string `json:"aniversario"`
}

var ErrNaoAchado = errors.New("contato não encontrado")

type Agenda struct {
	cli  *carddav.Client
	http webdav.HTTPClient
	base string // URL do servidor, sem caminho
	raiz string // caminho da agenda pessoal
}

// Servico guarda a conexão HTTP com o SOGo, comum a todas as contas.
type Servico struct {
	url  string
	http *http.Client
}

func Novo(davURL string, inseguro bool) *Servico {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.TLSClientConfig = &tls.Config{InsecureSkipVerify: inseguro, MinVersion: tls.VersionTLS12}
	return &Servico{davURL, &http.Client{Transport: t, Timeout: 30 * time.Second}}
}

// ErrDesligado: quem chega aqui já entrou no IMAP com a mesma senha. Então a recusa é da
// permissão da caixa no mailcow, e não da senha.
const ErrDesligado = correio.ErrPedido("Os contatos estão desligados para a sua conta. Peça ao administrador para liberar o acesso DAV da caixa no mailcow.")

// comPermissao troca a recusa do servidor por uma explicação, em todos os pedidos.
type comPermissao struct{ webdav.HTTPClient }

func (c comPermissao) Do(p *http.Request) (*http.Response, error) {
	r, err := c.HTTPClient.Do(p)
	if err == nil && r.StatusCode == http.StatusUnauthorized {
		r.Body.Close()
		return nil, ErrDesligado
	}
	return r, err
}

// Testar confere se o endereço é de um serviço de contatos: ele pede login a quem não entrou.
func (s *Servico) Testar(ctx context.Context) (string, error) {
	p, err := http.NewRequestWithContext(ctx, "PROPFIND", s.url+"/", nil)
	if err != nil || s.url == "" {
		return "", correio.ErrPedido("informe o endereço")
	}
	p.Header.Set("Depth", "0")
	r, err := s.http.Do(p)
	if err != nil {
		return "", correio.ExplicarRede(err)
	}
	r.Body.Close()
	if r.StatusCode != http.StatusUnauthorized || r.Header.Get("WWW-Authenticate") == "" {
		return "", correio.ErrPedido("o endereço respondeu, mas não parece ser o dos contatos (" + r.Status + "). O do SOGo termina em /SOGo/dav")
	}
	return "Servidor de contatos respondendo", nil
}

func (s *Servico) Agenda(email, senha string) (*Agenda, error) {
	u, err := url.Parse(s.url)
	if err != nil {
		return nil, err
	}
	h := comPermissao{webdav.HTTPClientWithBasicAuth(s.http, email, senha)}
	cli, err := carddav.NewClient(h, s.url)
	if err != nil {
		return nil, err
	}
	return &Agenda{cli: cli, http: h, base: u.Scheme + "://" + u.Host, raiz: strings.TrimRight(u.Path, "/") + "/" + email + "/Contacts/personal/"}, nil
}

// NomeDaPessoa é o nome cadastrado na caixa, no mailcow.
func (a *Agenda) NomeDaPessoa(ctx context.Context) (string, error) {
	r, err := http.NewRequestWithContext(ctx, "PROPFIND", a.base+strings.TrimSuffix(a.raiz, "Contacts/personal/"),
		strings.NewReader(`<?xml version="1.0"?><propfind xmlns="DAV:"><prop><displayname/></prop></propfind>`))
	if err != nil {
		return "", err
	}
	r.Header.Set("Depth", "0")
	r.Header.Set("Content-Type", "application/xml")
	res, err := a.http.Do(r)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusMultiStatus {
		return "", fmt.Errorf("o SOGo respondeu %s", res.Status)
	}
	var x struct {
		Nome string `xml:"response>propstat>prop>displayname"`
	}
	err = xml.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&x)
	return x.Nome, err
}

func (a *Agenda) Listar(ctx context.Context) ([]Contato, error) {
	os, err := a.cli.QueryAddressBook(ctx, a.raiz, &carddav.AddressBookQuery{DataRequest: carddav.AddressDataRequest{AllProp: true}})
	if err != nil {
		return nil, fmt.Errorf("lendo contatos: %w", err)
	}
	r := []Contato{}
	for _, o := range os {
		if strings.EqualFold(o.Card.Value(vcard.FieldKind), "group") || strings.HasSuffix(o.Path, ".vlf") {
			continue // listas de distribuição
		}
		r = append(r, doCartao(path.Base(o.Path), o.Card))
	}
	slices.SortFunc(r, func(x, y Contato) int { return strings.Compare(strings.ToLower(x.Nome), strings.ToLower(y.Nome)) })
	return r, nil
}

func doCartao(id string, c vcard.Card) Contato {
	x := Contato{ID: id, Nome: c.PreferredValue(vcard.FieldFormattedName), Emails: []string{}, Telefones: []string{},
		Cargo: c.Value(vcard.FieldTitle), Notas: c.Value(vcard.FieldNote), Aniversario: aniversario(c.Value(vcard.FieldBirthday))}
	x.Empresa = strings.TrimRight(strings.Split(c.Value(vcard.FieldOrganization), ";")[0], ";")
	for _, e := range c.Values(vcard.FieldEmail) {
		if e = strings.TrimSpace(e); e != "" {
			x.Emails = append(x.Emails, e)
		}
	}
	for _, t := range c.Values(vcard.FieldTelephone) {
		if t = strings.TrimPrefix(strings.TrimSpace(t), "tel:"); t != "" {
			x.Telefones = append(x.Telefones, t)
		}
	}
	if x.Nome == "" {
		if n := c.Name(); n != nil {
			x.Nome = strings.TrimSpace(n.GivenName + " " + n.FamilyName)
		}
	}
	if x.Nome == "" && len(x.Emails) > 0 {
		x.Nome = x.Emails[0]
	}
	return x
}

var reDia = regexp.MustCompile(`^(\d{4}|--)-?(\d{2})-?(\d{2})`)

// aniversario entende as formas que os programas usam: 1990-05-31, 19900531, 1990-05-31T00:00:00Z e --0531.
func aniversario(v string) string {
	p := reDia.FindStringSubmatch(strings.TrimSpace(v))
	if p == nil {
		return ""
	}
	if p[1] == "--" || p[1] == "1604" { // o iPhone escreve 1604 quando não há ano
		return "--" + p[2] + "-" + p[3]
	}
	return p[1] + "-" + p[2] + "-" + p[3]
}

// AniversarioValido confere o que veio da tela.
func AniversarioValido(v string) bool {
	if a, ok := strings.CutPrefix(v, "--"); ok {
		v = "2024-" + a
	}
	_, err := time.Parse(time.DateOnly, v)
	return err == nil
}

var reID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._@=+-]{0,200}$`)

func (a *Agenda) caminho(id string) (string, error) {
	if !reID.MatchString(id) {
		return "", ErrNaoAchado
	}
	return a.raiz + id, nil
}

// Gravar cria (ID vazio) ou altera um contato. Na alteração, os campos que o Hmail
// não mostra (endereço, aniversário, foto...) são preservados.
func (a *Agenda) Gravar(ctx context.Context, x Contato) (string, error) {
	card := vcard.Card{}
	op := &carddav.PutAddressObjectOptions{}
	var cam string
	if x.ID == "" {
		b := make([]byte, 16)
		rand.Read(b)
		uid := hex.EncodeToString(b)
		x.ID = uid + ".vcf"
		cam = a.raiz + x.ID
		card.SetValue(vcard.FieldVersion, "3.0")
		card.SetValue(vcard.FieldUID, uid)
		op.IfNoneMatch = webdav.ConditionalMatch("*")
	} else {
		var err error
		if cam, err = a.caminho(x.ID); err != nil {
			return "", err
		}
		var etag string
		if card, etag, err = a.cartao(ctx, cam); err != nil {
			return "", err
		}
		if etag != "" {
			op.IfMatch = webdav.ConditionalMatch(etag) // não passa por cima de uma mudança feita no celular
		}
	}
	card.SetValue(vcard.FieldFormattedName, x.Nome)
	partes := strings.Fields(x.Nome)
	n := &vcard.Name{}
	if len(partes) > 0 {
		n.GivenName = partes[0]
		n.FamilyName = strings.Join(partes[1:], " ")
	}
	card.SetName(n)
	lista(card, vcard.FieldEmail, x.Emails, "INTERNET")
	lista(card, vcard.FieldTelephone, x.Telefones, "CELL")
	texto(card, vcard.FieldTitle, x.Cargo)
	texto(card, vcard.FieldNote, x.Notas)
	if x.Aniversario != aniversario(card.Value(vcard.FieldBirthday)) {
		delete(card, vcard.FieldBirthday) // com os parâmetros, que descreviam a data antiga
		texto(card, vcard.FieldBirthday, x.Aniversario)
	}
	x.Empresa = strings.TrimSpace(strings.ReplaceAll(x.Empresa, ";", ",")) // ';' separa departamentos no vCard
	if velho := strings.SplitN(card.Value(vcard.FieldOrganization), ";", 2); velho[0] != x.Empresa {
		texto(card, vcard.FieldOrganization, x.Empresa)
	}
	if _, err := a.cli.PutAddressObject(ctx, cam, card, op); err != nil {
		return "", fmt.Errorf("gravando contato: %w", err)
	}
	return x.ID, nil
}

// cartao lê um contato. O SOGo responde com o tipo antigo text/x-vcard, que a
// biblioteca recusa; por isso a leitura é feita aqui.
func (a *Agenda) cartao(ctx context.Context, cam string) (vcard.Card, string, error) {
	rq, err := http.NewRequestWithContext(ctx, http.MethodGet, a.base+(&url.URL{Path: cam}).EscapedPath(), nil)
	if err != nil {
		return nil, "", err
	}
	rs, err := a.http.Do(rq)
	if err != nil {
		return nil, "", err
	}
	defer rs.Body.Close()
	if rs.StatusCode == http.StatusNotFound {
		return nil, "", ErrNaoAchado
	} else if rs.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("lendo contato: %s", rs.Status)
	}
	card, err := vcard.NewDecoder(io.LimitReader(rs.Body, 5<<20)).Decode()
	return card, rs.Header.Get("ETag"), err
}

func texto(c vcard.Card, campo, v string) {
	if v = strings.TrimSpace(v); v == "" {
		delete(c, campo)
	} else {
		c.SetValue(campo, v)
	}
}

// lista troca os valores, mantendo o tipo (casa, trabalho...) dos que continuam.
func lista(c vcard.Card, campo string, vs []string, tipo string) {
	antigos := map[string]*vcard.Field{}
	for _, f := range c[campo] {
		antigos[f.Value] = f
	}
	delete(c, campo)
	for _, v := range vs {
		if v = strings.TrimSpace(v); v == "" {
			continue
		}
		if f := antigos[v]; f != nil {
			c.Add(campo, f)
		} else {
			c.Add(campo, &vcard.Field{Value: v, Params: vcard.Params{vcard.ParamType: {tipo}}})
		}
	}
}

func (a *Agenda) Apagar(ctx context.Context, id string) error {
	cam, err := a.caminho(id)
	if err != nil {
		return err
	}
	rq, err := http.NewRequestWithContext(ctx, http.MethodDelete, a.base+(&url.URL{Path: cam}).EscapedPath(), nil)
	if err != nil {
		return err
	}
	rs, err := a.http.Do(rq)
	if err != nil {
		return err
	}
	rs.Body.Close()
	switch {
	case rs.StatusCode == http.StatusNotFound:
		return ErrNaoAchado
	case rs.StatusCode >= 300:
		return fmt.Errorf("apagando contato: %s", rs.Status)
	}
	return nil
}
