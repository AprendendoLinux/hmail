// Pacote config lê a configuração do Hmail das variáveis de ambiente.
package config

import (
	"fmt"
	"log/slog"
	"net"
	"net/netip"
	"os"
	"strings"
)

// Dominio liga um endereço do webmail (host) a um domínio de e-mail.
type Dominio struct {
	Host    string // ex.: webmail.dominio1.com.br (ou host:porta)
	Dominio string // ex.: dominio1.com.br
	Nome    string // nome amigável mostrado no login
}

type Config struct {
	Escuta            string
	BancoDSN          string
	Segredo           []byte
	ImapEndereco      string
	ImapInseguro      bool   // aceita certificado autoassinado (só em teste)
	SieveEndereco     string // filtros; o certificado segue a regra do IMAP
	SMTPEndereco      string // envio; o certificado segue a regra do IMAP
	DavURL            string
	DavInseguro       bool
	MailcowURL        string // API do mailcow: troca de senha e lista de apelidos
	MailcowChave      string
	AvisosEmail       string // conta que manda os códigos e avisos de segurança
	AvisosSenha       string
	CookieSeguro      bool
	Dominios          map[string]Dominio
	ProxiesConfiaveis []netip.Prefix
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

// Ler monta a configuração e explica o que faltar.
func Ler() (*Config, error) {
	var faltam []string
	c := &Config{
		Escuta:       os.Getenv("HMAIL_ESCUTA"),
		BancoDSN:     obrigatoria("HMAIL_BANCO_DSN", &faltam),
		Segredo:      []byte(obrigatoria("HMAIL_SEGREDO", &faltam)),
		ImapEndereco: obrigatoria("HMAIL_IMAP", &faltam),
		ImapInseguro: os.Getenv("HMAIL_IMAP_CERTIFICADO_INSEGURO") == "sim",
		DavURL:       strings.TrimRight(obrigatoria("HMAIL_DAV_URL", &faltam), "/"),
		DavInseguro:  os.Getenv("HMAIL_DAV_CERTIFICADO_INSEGURO") == "sim",
		CookieSeguro: os.Getenv("HMAIL_COOKIE_SEGURO") != "nao",
	}
	if c.Escuta == "" {
		c.Escuta = ":8080"
	}
	if c.SieveEndereco = os.Getenv("HMAIL_SIEVE"); c.SieveEndereco == "" {
		if h, _, err := net.SplitHostPort(c.ImapEndereco); err == nil {
			c.SieveEndereco = net.JoinHostPort(h, "4190")
		}
	}
	if c.SMTPEndereco = os.Getenv("HMAIL_SMTP"); c.SMTPEndereco == "" {
		if h, _, err := net.SplitHostPort(c.ImapEndereco); err == nil {
			c.SMTPEndereco = net.JoinHostPort(h, "465")
		}
	}
	c.MailcowURL = strings.TrimRight(os.Getenv("HMAIL_MAILCOW_API"), "/")
	if c.MailcowURL != "" {
		c.MailcowChave = obrigatoria("HMAIL_MAILCOW_API_CHAVE", &faltam)
	}
	if c.AvisosEmail = strings.ToLower(os.Getenv("HMAIL_AVISOS_EMAIL")); c.AvisosEmail != "" {
		c.AvisosSenha = obrigatoria("HMAIL_AVISOS_SENHA", &faltam)
	}
	lista := obrigatoria("HMAIL_DOMINIOS", &faltam)
	if len(faltam) > 0 {
		return nil, fmt.Errorf("faltam variáveis de ambiente: %s", strings.Join(faltam, ", "))
	}
	if len(c.Segredo) < 32 {
		return nil, fmt.Errorf("HMAIL_SEGREDO precisa ter pelo menos 32 caracteres")
	}
	var err error
	if c.Dominios, err = lerDominios(lista); err != nil {
		return nil, err
	}
	for _, p := range strings.Split(os.Getenv("HMAIL_PROXIES_CONFIAVEIS"), ",") {
		if p = strings.TrimSpace(p); p == "" {
			continue
		}
		pre, err := netip.ParsePrefix(p)
		if err != nil {
			return nil, fmt.Errorf("HMAIL_PROXIES_CONFIAVEIS: %w", err)
		}
		c.ProxiesConfiaveis = append(c.ProxiesConfiaveis, pre)
	}
	return c, nil
}

// TrocaSenha: há como mudar a senha das caixas.
func (c *Config) TrocaSenha() bool { return c.MailcowURL != "" }

// RecuperaSenha: além de trocar, há de onde mandar o código.
func (c *Config) RecuperaSenha() bool { return c.TrocaSenha() && c.AvisosEmail != "" }

// lerDominios entende "host=dominio|Nome, host2=dominio2|Nome 2".
func lerDominios(lista string) (map[string]Dominio, error) {
	m := map[string]Dominio{}
	for _, item := range strings.Split(lista, ",") {
		if item = strings.TrimSpace(item); item == "" {
			continue
		}
		host, resto, ok := strings.Cut(item, "=")
		if !ok {
			return nil, fmt.Errorf("HMAIL_DOMINIOS: %q deveria ser host=dominio|Nome", item)
		}
		dom, nome, _ := strings.Cut(resto, "|")
		d := Dominio{
			Host:    strings.ToLower(strings.TrimSpace(host)),
			Dominio: strings.ToLower(strings.TrimSpace(dom)),
			Nome:    strings.TrimSpace(nome),
		}
		if d.Host == "" || d.Dominio == "" {
			return nil, fmt.Errorf("HMAIL_DOMINIOS: %q está incompleto", item)
		}
		if d.Nome == "" {
			d.Nome = d.Dominio
		}
		m[d.Host] = d
	}
	if len(m) == 0 {
		return nil, fmt.Errorf("HMAIL_DOMINIOS está vazio")
	}
	return m, nil
}

// DominioDoHost acha o domínio pelo cabeçalho Host. Só vale o que está cadastrado:
// primeiro com a porta, depois sem ela.
func (c *Config) DominioDoHost(host string) (Dominio, bool) {
	host = strings.ToLower(strings.TrimSpace(host))
	if d, ok := c.Dominios[host]; ok {
		return d, true
	}
	if h, _, err := net.SplitHostPort(host); err == nil {
		d, ok := c.Dominios[strings.TrimSuffix(h, ".")]
		return d, ok
	}
	d, ok := c.Dominios[strings.TrimSuffix(host, ".")]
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
