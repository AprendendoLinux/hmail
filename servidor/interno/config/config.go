// Pacote config lê a configuração do Hmail das variáveis de ambiente.
package config

import (
	"fmt"
	"log/slog"
	"net"
	"net/netip"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/go-sql-driver/mysql"
)

// Dominio liga um endereço do webmail (host) a um domínio de e-mail.
type Dominio struct {
	Host    string `json:"host"`    // ex.: webmail.dominio1.com.br (ou host:porta)
	Dominio string `json:"dominio"` // ex.: dominio1.com.br
	Nome    string `json:"nome"`    // nome amigável mostrado no login
}

// Ajustes é o que o administrador muda pelo painel. As variáveis de ambiente dão o valor
// inicial; depois que algo é salvo no painel, vale o que está no banco.
type Ajustes struct {
	Imap         string    `json:"imap"`
	Smtp         string    `json:"smtp"`
	Sieve        string    `json:"sieve"`    // filtros
	Inseguro     bool      `json:"inseguro"` // aceita certificado autoassinado no IMAP, SMTP, filtros e API
	Dav          string    `json:"dav"`      // contatos
	DavInseguro  bool      `json:"davInseguro"`
	MailcowURL   string    `json:"mailcow"`     // API do mailcow: troca de senha e lista de apelidos
	AvisosEmail  string    `json:"avisos"`      // caixa que se autentica para mandar os códigos e avisos
	Remetente    string    `json:"remetente"`   // o endereço que aparece neles; vazio: o da caixa
	TemaEmails   string    `json:"temaEmails"`  // claro | escuro | auto; vazio: ainda não escolhido
	NoMailcow    bool      `json:"noMailcow"`   // a recuperação de senha do mailcow usa o mesmo remetente
	VisualHmail  bool      `json:"visualHmail"` // e os textos e o visual do Hmail
	Dominios     []Dominio `json:"dominios"`
	Redes        []string  `json:"redes"`       // de onde chegam os proxies; nulo: ainda não escolhido
	Cloudflare   bool      `json:"cloudflare"`  // confia também nos endereços da Cloudflare
	SemBloqueio  bool      `json:"semBloqueio"` // desliga o bloqueio por erros de senha
	ErrosConta   int       `json:"errosConta"`  // erros que bloqueiam a conta; 0: o padrão
	ErrosIP      int       `json:"errosIP"`     // e o endereço de onde vieram
	MailcowChave string    `json:"-"`
	AvisosSenha  string    `json:"-"`
}

type Config struct {
	Ajustes
	Escuta       string
	BancoDSN     string
	Segredo      []byte
	CookieSeguro bool
	redes        []netip.Prefix
	porHost      map[string]Dominio
}

// valor lê a variável ou, se houver NOME_ARQUIVO, o conteúdo desse arquivo. Assim as
// senhas não precisam aparecer no texto da stack.
func valor(nome string) string {
	if v := os.Getenv(nome); v != "" {
		return v
	}
	if arq := os.Getenv(nome + "_ARQUIVO"); arq != "" {
		b, err := os.ReadFile(arq)
		if err != nil {
			slog.Error("lendo o segredo", "variavel", nome, "erro", err)
			return ""
		}
		return strings.TrimSpace(string(b))
	}
	return ""
}

func obrigatoria(nome string, faltam *[]string) string {
	v := valor(nome)
	if v == "" {
		*faltam = append(*faltam, nome)
	}
	return v
}

// lerBanco junta DBSERVER, DBPORT, DBNAME, DBUSER e DBPASSWD. HMAIL_BANCO_DSN, a forma antiga
// (tudo em uma linha), só vale sem DBSERVER.
func lerBanco(faltam *[]string) (string, error) {
	if dsn := valor("HMAIL_BANCO_DSN"); dsn != "" && valor("DBSERVER") == "" {
		return dsn, nil
	}
	porta := valor("DBPORT")
	if porta == "" {
		porta = "3306"
	}
	if n, err := strconv.Atoi(porta); err != nil || n < 1 || n > 65535 {
		return "", fmt.Errorf("DBPORT precisa ser um número de porta (ex.: 3306)")
	}
	m := mysql.NewConfig()
	m.Net, m.Addr = "tcp", net.JoinHostPort(obrigatoria("DBSERVER", faltam), porta)
	m.DBName, m.User, m.Passwd = obrigatoria("DBNAME", faltam), obrigatoria("DBUSER", faltam), obrigatoria("DBPASSWD", faltam)
	return m.FormatDSN(), nil
}

// Ler monta a configuração e explica o que faltar. O servidor de e-mail e os domínios podem
// ficar para o painel do administrador.
func Ler() (*Config, error) {
	var faltam []string
	c := &Config{
		Escuta:       os.Getenv("HMAIL_ESCUTA"),
		Segredo:      []byte(obrigatoria("HMAIL_SEGREDO", &faltam)),
		CookieSeguro: os.Getenv("HMAIL_COOKIE_SEGURO") != "nao",
	}
	var err error
	if c.BancoDSN, err = lerBanco(&faltam); err != nil {
		return nil, err
	}
	if c.Escuta == "" {
		c.Escuta = ":8080"
	}
	a := Ajustes{
		Imap: os.Getenv("HMAIL_IMAP"), Smtp: os.Getenv("HMAIL_SMTP"), Sieve: os.Getenv("HMAIL_SIEVE"), Dav: os.Getenv("HMAIL_DAV_URL"),
		Inseguro: os.Getenv("HMAIL_IMAP_CERTIFICADO_INSEGURO") == "sim", DavInseguro: os.Getenv("HMAIL_DAV_CERTIFICADO_INSEGURO") == "sim",
		MailcowURL: os.Getenv("HMAIL_MAILCOW_API"), AvisosEmail: os.Getenv("HMAIL_AVISOS_EMAIL"),
	}
	if a.MailcowURL != "" {
		a.MailcowChave = obrigatoria("HMAIL_MAILCOW_API_CHAVE", &faltam)
	}
	if a.AvisosEmail != "" {
		a.AvisosSenha = obrigatoria("HMAIL_AVISOS_SENHA", &faltam)
	}
	if len(faltam) > 0 {
		return nil, fmt.Errorf("faltam variáveis de ambiente: %s", strings.Join(faltam, ", "))
	}
	if len(c.Segredo) < 32 {
		return nil, fmt.Errorf("HMAIL_SEGREDO precisa ter pelo menos 32 caracteres")
	}
	if a.Dominios, err = lerDominios(os.Getenv("HMAIL_DOMINIOS")); err != nil {
		return nil, err
	}
	a.Redes, a.Cloudflare = separarNuvem(strings.Split(os.Getenv("HMAIL_PROXIES_CONFIAVEIS"), ","))
	if _, _, err := lerRedes(a.Redes); err != nil {
		return nil, fmt.Errorf("HMAIL_PROXIES_CONFIAVEIS: %w", err)
	}
	return c.Com(a)
}

// NoPainel são as variáveis em uso que o painel também guarda, e por isso podem sair do compose.
func NoPainel() (r []string) {
	for _, n := range []string{"HMAIL_DOMINIOS", "HMAIL_IMAP", "HMAIL_IMAP_CERTIFICADO_INSEGURO", "HMAIL_SMTP", "HMAIL_SIEVE", "HMAIL_DAV_URL", "HMAIL_DAV_CERTIFICADO_INSEGURO",
		"HMAIL_MAILCOW_API", "HMAIL_MAILCOW_API_CHAVE", "HMAIL_AVISOS_EMAIL", "HMAIL_AVISOS_SENHA", "HMAIL_PROXIES_CONFIAVEIS"} {
		for _, v := range []string{n, n + "_ARQUIVO"} {
			if os.Getenv(v) != "" {
				r = append(r, v)
			}
		}
	}
	return
}

// Com devolve uma cópia da configuração com outros ajustes, já conferidos e completados.
func (c *Config) Com(a Ajustes) (*Config, error) {
	if err := a.arrumar(); err != nil {
		return nil, err
	}
	// O que foi salvo antes de o painel cuidar das redes não fala delas: vale o que já valia.
	if a.Redes == nil {
		a.Redes, a.Cloudflare = c.Redes, c.Cloudflare
	}
	n := *c
	var err error
	if a.Redes, n.redes, err = lerRedes(a.Redes); err != nil {
		return nil, err
	}
	n.Ajustes, n.porHost = a, map[string]Dominio{}
	for _, d := range a.Dominios {
		n.porHost[d.Host] = d
	}
	return &n, nil
}

var (
	ehDominio = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$`)
	ehHost    = regexp.MustCompile(`^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:[0-9]{1,5})?$`)
)

// arrumar limpa, completa o que se deduz do IMAP e confere os ajustes.
func (a *Ajustes) arrumar() error {
	for _, x := range []struct {
		v    *string
		nome string
	}{{&a.Imap, "IMAP"}, {&a.Smtp, "SMTP"}, {&a.Sieve, "filtros"}} {
		if *x.v = strings.ToLower(strings.TrimSpace(*x.v)); *x.v == "" {
			continue
		}
		h, p, err := net.SplitHostPort(*x.v)
		n, errP := strconv.Atoi(p)
		if err != nil || errP != nil || h == "" || n < 1 || n > 65535 {
			return fmt.Errorf("o endereço do servidor de %s precisa ser servidor:porta (ex.: mail.exemplo.com.br:993)", x.nome)
		}
	}
	if h, _, err := net.SplitHostPort(a.Imap); err == nil {
		if a.Smtp == "" {
			a.Smtp = net.JoinHostPort(h, "465")
		}
		if a.Sieve == "" {
			a.Sieve = net.JoinHostPort(h, "4190")
		}
	}
	for _, x := range []struct {
		v    *string
		nome string
	}{{&a.Dav, "dos contatos"}, {&a.MailcowURL, "da API do mailcow"}} {
		if *x.v = strings.TrimRight(strings.TrimSpace(*x.v), "/"); *x.v == "" {
			continue
		}
		if u, err := url.Parse(*x.v); err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
			return fmt.Errorf("o endereço %s precisa começar com https://", x.nome)
		}
	}
	a.MailcowURL = strings.TrimSuffix(a.MailcowURL, "/api/v1")
	if a.MailcowChave = strings.TrimSpace(a.MailcowChave); a.MailcowURL == "" {
		a.MailcowChave = ""
	} else if a.MailcowChave == "" {
		return fmt.Errorf("informe a chave da API do mailcow")
	}
	if a.AvisosEmail = strings.ToLower(strings.TrimSpace(a.AvisosEmail)); a.AvisosEmail == "" {
		a.AvisosSenha = ""
	} else if local, dom, _ := strings.Cut(a.AvisosEmail, "@"); local == "" || strings.ContainsAny(local, " \t\r\n<>") || !ehDominio.MatchString(dom) {
		return fmt.Errorf("a caixa de envio precisa ser um endereço de e-mail completo")
	} else if a.AvisosSenha == "" {
		return fmt.Errorf("informe a senha da caixa de envio")
	}
	if a.Remetente = strings.ToLower(strings.TrimSpace(a.Remetente)); a.Remetente == "" || a.AvisosEmail == "" {
		a.Remetente = a.AvisosEmail
	} else if local, dom, _ := strings.Cut(a.Remetente, "@"); local == "" || strings.ContainsAny(local, " \t\r\n<>,") || !ehDominio.MatchString(dom) {
		return fmt.Errorf("o remetente precisa ser um endereço de e-mail completo")
	}
	if !slices.Contains([]string{"", "claro", "escuro", "auto"}, a.TemaEmails) {
		return fmt.Errorf("tema desconhecido")
	}
	for _, x := range []struct {
		v      *int
		padrao int
	}{{&a.ErrosConta, 8}, {&a.ErrosIP, 20}} {
		if *x.v == 0 {
			*x.v = x.padrao
		}
		if *x.v < 1 || *x.v > 1000 {
			return fmt.Errorf("a quantidade de erros para bloquear precisa ser de 1 a 1000")
		}
	}
	vistos := map[string]bool{}
	ds := make([]Dominio, 0, len(a.Dominios))
	for _, d := range a.Dominios {
		d.Host = strings.ToLower(strings.TrimSpace(d.Host))
		d.Dominio = strings.ToLower(strings.TrimSpace(d.Dominio))
		d.Nome = strings.Join(strings.Fields(d.Nome), " ")
		if d.Host == "" || d.Dominio == "" {
			return fmt.Errorf("informe o endereço do webmail e o domínio de e-mail")
		}
		if !ehHost.MatchString(d.Host) {
			return fmt.Errorf("%q não é um endereço de webmail; use só o nome, sem https:// (ex.: webmail.exemplo.com.br)", d.Host)
		}
		if !ehDominio.MatchString(d.Dominio) {
			return fmt.Errorf("%q não é um domínio de e-mail", d.Dominio)
		}
		if vistos[d.Host] {
			return fmt.Errorf("o endereço %s está repetido", d.Host)
		}
		vistos[d.Host] = true
		if d.Nome == "" {
			d.Nome = d.Dominio
		}
		if len([]rune(d.Nome)) > 100 {
			return fmt.Errorf("o nome %q é longo demais", d.Nome)
		}
		ds = append(ds, d)
	}
	a.Dominios = ds
	return nil
}

// Site é o endereço do webmail que atende um domínio de e-mail ou, sem um, o primeiro cadastrado.
func (c *Config) Site(dominio string) string {
	if len(c.Dominios) == 0 {
		return ""
	}
	d := c.Dominios[0]
	if i := slices.IndexFunc(c.Dominios, func(x Dominio) bool { return x.Dominio == dominio }); i >= 0 {
		d = c.Dominios[i]
	}
	if !c.CookieSeguro {
		return "http://" + d.Host
	}
	return "https://" + d.Host
}

// Pronto: já dá para alguém entrar.
func (c *Config) Pronto() bool { return c.Imap != "" && len(c.Dominios) > 0 }

// TrocaSenha: há como mudar a senha das caixas.
func (c *Config) TrocaSenha() bool { return c.MailcowURL != "" }

// RecuperaSenha: além de trocar, há de onde mandar o código.
func (c *Config) RecuperaSenha() bool { return c.TrocaSenha() && c.AvisosEmail != "" }

// lerDominios entende "host=dominio|Nome, host2=dominio2|Nome 2".
func lerDominios(lista string) ([]Dominio, error) {
	var r []Dominio
	for _, item := range strings.Split(lista, ",") {
		if item = strings.TrimSpace(item); item == "" {
			continue
		}
		host, resto, ok := strings.Cut(item, "=")
		if !ok {
			return nil, fmt.Errorf("HMAIL_DOMINIOS: %q deveria ser host=dominio|Nome", item)
		}
		dom, nome, _ := strings.Cut(resto, "|")
		r = append(r, Dominio{Host: host, Dominio: dom, Nome: nome})
	}
	return r, nil
}

// DominioDoHost acha o domínio pelo cabeçalho Host. Só vale o que está cadastrado:
// primeiro com a porta, depois sem ela.
func (c *Config) DominioDoHost(host string) (Dominio, bool) {
	host = strings.ToLower(strings.TrimSpace(host))
	if d, ok := c.porHost[host]; ok {
		return d, true
	}
	if h, _, err := net.SplitHostPort(host); err == nil {
		d, ok := c.porHost[strings.TrimSuffix(h, ".")]
		return d, ok
	}
	d, ok := c.porHost[strings.TrimSuffix(host, ".")]
	return d, ok
}

// EnderecoDoUsuario completa "usuario1" para "usuario1@dominio1.com.br".
// Um endereço completo só vale se for do domínio da página.
func (d Dominio) EnderecoDoUsuario(usuario string) (string, error) {
	u := strings.ToLower(strings.TrimSpace(usuario))
	if u == "" {
		return "", fmt.Errorf("informe o usuário")
	}
	// '*' separa o usuário mestre no Dovecot; espaços e controles nunca são válidos.
	if strings.ContainsAny(u, "* \t\r\n\x00") || strings.Count(u, "@") > 1 {
		return "", fmt.Errorf("usuário inválido")
	}
	local, dom, tem := strings.Cut(u, "@")
	if local == "" {
		return "", fmt.Errorf("usuário inválido")
	}
	if tem && dom != d.Dominio {
		return "", fmt.Errorf("esta página é só para contas @%s", d.Dominio)
	}
	return local + "@" + d.Dominio, nil
}
