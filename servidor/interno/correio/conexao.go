// Pacote correio conversa com o mailcow por IMAP: sincroniza o índice,
// executa as ações (arquivar, marcar, excluir...) e lê as mensagens.
package correio

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"mime"
	"net"
	"sync"
	"syscall"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
	"github.com/emersion/go-message/charset"
)

// ErrSenha indica que o mailcow recusou usuário e senha.
var ErrSenha = errors.New("usuário ou senha incorretos")

// Servidor diz como chegar ao IMAP do mailcow.
type Servidor struct {
	Endereco string
	Inseguro bool
}

func (s Servidor) conectar(email, senha string, h *imapclient.UnilateralDataHandler) (*imapclient.Client, error) {
	host, _, err := net.SplitHostPort(s.Endereco)
	if err != nil {
		return nil, fmt.Errorf("o servidor de IMAP não está configurado: %w", err)
	}
	cli, err := imapclient.DialTLS(s.Endereco, &imapclient.Options{
		TLSConfig:             &tls.Config{ServerName: host, InsecureSkipVerify: s.Inseguro, MinVersion: tls.VersionTLS12},
		WordDecoder:           &mime.WordDecoder{CharsetReader: charset.Reader},
		UnilateralDataHandler: h,
		Dialer:                &net.Dialer{Timeout: 15 * time.Second, KeepAlive: 60 * time.Second},
	})
	if err != nil {
		return nil, fmt.Errorf("sem conexão com o servidor de e-mail: %w", err)
	}
	if err := cli.Login(email, senha).Wait(); err != nil {
		cli.Close()
		var e *imap.Error
		if errors.As(err, &e) && e.Type == imap.StatusResponseTypeNo &&
			(e.Code == imap.ResponseCodeAuthenticationFailed || e.Code == "") {
			return nil, ErrSenha
		}
		return nil, fmt.Errorf("login no servidor de e-mail: %w", err)
	}
	return cli, nil
}

// Testar conecta sem entrar e diz o que o servidor oferece.
func (s Servidor) Testar() (string, error) {
	host, _, err := net.SplitHostPort(s.Endereco)
	if err != nil {
		return "", ErrPedido("informe servidor:porta")
	}
	cli, err := imapclient.DialTLS(s.Endereco, &imapclient.Options{TLSConfig: &tls.Config{ServerName: host, InsecureSkipVerify: s.Inseguro, MinVersion: tls.VersionTLS12},
		Dialer: &net.Dialer{Timeout: 8 * time.Second}})
	if err != nil {
		return "", ExplicarRede(err)
	}
	defer cli.Close()
	if err := cli.WaitGreeting(); err != nil {
		return "", ExplicarRede(err)
	}
	return "Conexão segura e servidor respondendo", nil
}

// ExplicarRede traduz as falhas de conexão mais comuns.
func ExplicarRede(err error) error {
	var cert *tls.CertificateVerificationError
	var nome x509.HostnameError
	var dns *net.DNSError
	var cab tls.RecordHeaderError
	var ne net.Error
	switch {
	case errors.As(err, &nome):
		return ErrPedido("o certificado do servidor não vale para este nome. Use o nome que está no certificado")
	case errors.As(err, &cert):
		return ErrPedido("o certificado do servidor não é confiável (vencido ou autoassinado)")
	case errors.As(err, &dns):
		return ErrPedido("o endereço não foi encontrado (DNS)")
	case errors.As(err, &cab):
		return ErrPedido("esta porta não usa conexão segura (TLS). Confira o número da porta")
	case errors.As(err, &ne) && ne.Timeout():
		return ErrPedido("o servidor não respondeu a tempo. Confira a porta e o firewall")
	case errors.Is(err, syscall.ECONNREFUSED):
		return ErrPedido("a conexão foi recusada. Confira a porta")
	}
	return ErrPedido(err.Error())
}

// Conferir testa usuário e senha.
func (s Servidor) Conferir(email, senha string) error {
	cli, err := s.conectar(email, senha, nil)
	if err != nil {
		return err
	}
	cli.Logout()
	return cli.Close()
}

// conexao é uma conexão IMAP reaproveitada, usada por uma operação por vez.
type conexao struct {
	mu     sync.Mutex
	abrir  func() (*imapclient.Client, error)
	cli    *imapclient.Client
	pasta  string
	usada  time.Time
	aberta time.Time
	idade  time.Duration // passou disso, a próxima operação abre outra; zero não tem limite
	fechou bool
	velha  bool // a próxima operação precisa de uma conexão nova; ver envelhecer
}

// sessaoIMAP é a conexão durante uma operação.
type sessaoIMAP struct {
	*imapclient.Client
	c *conexao
}

// usar executa f com a conexão. Se ela caiu enquanto estava parada, reconecta.
// Cancelar o contexto fecha a conexão, para nenhuma operação ficar presa.
func (c *conexao) usar(ctx context.Context, f func(*sessaoIMAP) error) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.fechou {
		return errors.New("conta encerrada")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if c.idade > 0 && time.Since(c.aberta) > c.idade {
		c.soltar()
	}
	if c.cli != nil && time.Since(c.usada) > 30*time.Second {
		vivo := make(chan error, 1)
		cli := c.cli
		go func() { vivo <- cli.Noop().Wait() }()
		select {
		case err := <-vivo:
			if err != nil {
				c.soltar()
			}
		case <-time.After(5 * time.Second):
			c.soltar()
		}
	}
	if c.cli == nil {
		cli, err := c.abrir()
		if err != nil {
			return err
		}
		c.cli, c.pasta, c.aberta = cli, "", time.Now()
	}
	cli := c.cli
	para := context.AfterFunc(ctx, func() { cli.Close() })
	err := f(&sessaoIMAP{cli, c})
	if !para() {
		c.soltar()
		return errors.Join(ctx.Err(), err)
	}
	c.usada = time.Now()
	var e *imap.Error
	if err != nil && !errors.As(err, &e) {
		c.soltar() // erro de rede ou de protocolo: a conexão não é mais confiável
	} else if c.velha || presa(err) {
		c.soltar()
	}
	return err
}

func (c *conexao) soltar() {
	if c.cli != nil {
		c.cli.Close()
		c.cli, c.pasta = nil, ""
	}
	c.velha = false
}

// envelhecer faz a próxima operação abrir uma conexão nova. Depois que uma pasta é apagada e recriada, o
// Dovecot continua procurando a antiga em toda conexão que já a usou: nem abrir a nova ela consegue.
func (s *sessaoIMAP) envelhecer() { s.c.velha = true }

// renovar faz a próxima operação abrir uma conexão nova.
func (c *conexao) renovar() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.soltar()
}

func (c *conexao) fechar() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.fechou = true
	c.soltar()
}

// selecionar abre a pasta e sempre devolve dados atuais.
func (s *sessaoIMAP) selecionar(caminho string) (*imap.SelectData, error) {
	d, err := s.Select(caminho, &imap.SelectOptions{CondStore: s.Caps().Has(imap.CapCondStore)}).Wait()
	if err != nil {
		s.c.pasta = ""
		s.envelhecer()
		return nil, fmt.Errorf("abrindo a pasta %q: %w", caminho, err)
	}
	s.c.pasta = caminho
	return d, nil
}

// abrirPasta só seleciona se for preciso. Se a pasta já estava aberta, o NOOP faz esta
// conexão enxergar o que chegou depois; sem ele, agir numa mensagem recém-chegada (que
// outra conexão já viu) não teria efeito nenhum.
func (s *sessaoIMAP) abrirPasta(caminho string) error {
	if s.c.pasta == caminho {
		return s.Noop().Wait()
	}
	_, err := s.selecionar(caminho)
	return err
}

func (s *sessaoIMAP) existentes(uids []imap.UID) (map[imap.UID]bool, error) {
	d, err := s.UIDSearch(&imap.SearchCriteria{UID: []imap.UIDSet{imap.UIDSetNum(uids...)}}, nil).Wait()
	if err != nil {
		return nil, err
	}
	m := map[imap.UID]bool{}
	for _, u := range d.AllUIDs() {
		m[u] = true
	}
	return m, nil
}

func (s *sessaoIMAP) marcar(uids []imap.UID, f imap.Flag, liga bool) error {
	if len(uids) == 0 {
		return nil
	}
	op := imap.StoreFlagsDel
	if liga {
		op = imap.StoreFlagsAdd
	}
	return s.Store(imap.UIDSetNum(uids...), &imap.StoreFlags{Op: op, Silent: true, Flags: []imap.Flag{f}}, nil).Close()
}

// expurgar apaga de vez só os UIDs indicados (nunca o resto da pasta).
func (s *sessaoIMAP) expurgar(uids []imap.UID) error {
	if len(uids) == 0 {
		return nil
	}
	if !s.Caps().Has(imap.CapUIDPlus) && !s.Caps().Has(imap.CapIMAP4rev2) {
		return errors.New("o servidor não tem UIDPLUS; nada foi apagado")
	}
	if err := s.marcar(uids, imap.FlagDeleted, true); err != nil {
		return err
	}
	return s.UIDExpunge(imap.UIDSetNum(uids...)).Close()
}

// copiar e mover devolvem origem→destino só do que o servidor confirmou.
func (s *sessaoIMAP) copiar(uids []imap.UID, destino string) (map[imap.UID]imap.UID, error) {
	d, err := s.Copy(imap.UIDSetNum(uids...), destino).Wait()
	if err != nil {
		return nil, err
	}
	return pares(d.SourceUIDs, d.DestUIDs), nil
}

func (s *sessaoIMAP) mover(uids []imap.UID, destino string) (map[imap.UID]imap.UID, error) {
	if !s.Caps().Has(imap.CapMove) && !s.Caps().Has(imap.CapIMAP4rev2) {
		return nil, errors.New("o servidor não tem MOVE")
	}
	d, err := s.Move(imap.UIDSetNum(uids...), destino).Wait()
	if err != nil {
		return nil, err
	}
	return pares(d.SourceUIDs, d.DestUIDs), nil
}

func pares(origem, destino imap.NumSet) map[imap.UID]imap.UID {
	m := map[imap.UID]imap.UID{}
	o, ok1 := origem.(imap.UIDSet)
	d, ok2 := destino.(imap.UIDSet)
	if !ok1 || !ok2 {
		return m
	}
	a, ok1 := o.Nums()
	b, ok2 := d.Nums()
	if !ok1 || !ok2 || len(a) != len(b) {
		return m
	}
	for i := range a {
		m[a[i]] = b[i]
	}
	return m
}

// trocarConexoes abre conexões novas na próxima vez, porque uma pasta foi apagada, renomeada ou
// recriada. Fora desta: quem está com ela termina antes.
func (c *Conta) trocarConexoes(s *sessaoIMAP) {
	s.envelhecer()
	go func() {
		for _, x := range []*conexao{&c.uso, &c.procura, &c.escrita} {
			x.renovar()
		}
	}()
}
