// Pacote filtros guarda os filtros da pessoa dentro do próprio mailcow, como um script
// Sieve. Quem os executa é o Dovecot, na entrega: valem com o Hmail fechado e para quem
// usa Outlook ou celular.
//
// O mailcow aceita um só script ativo por caixa. O do Hmail inclui o que já estava ativo
// (as férias e as regras do SOGo, por exemplo), em vez de substituí-lo.
package filtros

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"net"
	"net/mail"
	"slices"
	"strings"
	"sync"
	"time"

	"go.guido-berhoerster.org/managesieve"

	"hmail/interno/busca"
	"hmail/interno/correio"
)

// ErrPedido é um erro que pode ser mostrado à pessoa como está.
type ErrPedido string

func (e ErrPedido) Error() string { return string(e) }

type Acoes struct {
	Arquivar   bool   `json:"arquivar"`
	Lida       bool   `json:"lida"`
	Estrela    bool   `json:"estrela"`
	Marcador   string `json:"marcador"` // nome completo da pasta
	Excluir    bool   `json:"excluir"`
	NuncaSpam  bool   `json:"nuncaSpam"`
	Encaminhar string `json:"encaminhar"`
}

// Filtro: as mensagens que a busca acharia recebem as ações ao chegar.
type Filtro struct {
	ID    string `json:"id"`
	Busca string `json:"busca"`
	Acoes Acoes  `json:"acoes"`
}

const (
	nomeScript = "hmail"
	maxFiltros = 200
)

type Servico struct {
	endereco string
	inseguro bool
	mu       sync.Mutex
	travas   map[string]*sync.Mutex
}

func Novo(endereco string, inseguro bool) *Servico {
	return &Servico{endereco: endereco, inseguro: inseguro, travas: map[string]*sync.Mutex{}}
}

// Testar abre uma conexão segura, sem entrar.
func (s *Servico) Testar() (string, error) {
	host, _, err := net.SplitHostPort(s.endereco)
	if err != nil {
		return "", correio.ErrPedido("informe servidor:porta")
	}
	conn, err := net.DialTimeout("tcp", s.endereco, 8*time.Second)
	if err != nil {
		return "", correio.ExplicarRede(err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(8 * time.Second))
	c, err := managesieve.NewClient(conn, host)
	if err == nil {
		err = c.StartTLS(&tls.Config{ServerName: host, InsecureSkipVerify: s.inseguro, MinVersion: tls.VersionTLS12})
	}
	if err != nil {
		return "", correio.ExplicarRede(err)
	}
	c.Logout()
	return "Conexão segura e servidor respondendo", nil
}

// usar abre uma conexão com o serviço de filtros; uma operação por caixa de cada vez.
func (s *Servico) usar(email, senha string, f func(*managesieve.Client) error) error {
	s.mu.Lock()
	t := s.travas[email]
	if t == nil {
		t = &sync.Mutex{}
		s.travas[email] = t
	}
	s.mu.Unlock()
	t.Lock()
	defer t.Unlock()
	host, _, err := net.SplitHostPort(s.endereco)
	if err != nil {
		return fmt.Errorf("o serviço de filtros não está configurado: %w", err)
	}
	conn, err := (&net.Dialer{Timeout: 10 * time.Second}).DialContext(context.Background(), "tcp", s.endereco)
	if err != nil {
		return fmt.Errorf("sem conexão com o serviço de filtros: %w", err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(30 * time.Second))
	c, err := managesieve.NewClient(conn, host)
	if err != nil {
		return err
	}
	if err := c.StartTLS(&tls.Config{ServerName: host, InsecureSkipVerify: s.inseguro, MinVersion: tls.VersionTLS12}); err != nil {
		return fmt.Errorf("conexão segura com o serviço de filtros: %w", err)
	}
	if err := c.Authenticate(managesieve.PlainAuth("", email, senha, host)); err != nil {
		return fmt.Errorf("login no serviço de filtros: %w", err)
	}
	if err := f(c); err != nil {
		return err
	}
	c.Logout()
	return nil
}

type estado struct {
	filtros   []Filtro
	inclui    string // script de outro programa que continua valendo
	ferias    string // a parte da resposta automática, como está no script
	encaminha *Encaminhamento
	trazido   *trazido // o que já veio do script de outro programa
	calado    bool     // o que é incluído não responde a ninguém
	resto     bool     // incluir a cópia sem o que já veio, e não o original
	existe    bool
	ativo     bool
}

func lerEstado(c *managesieve.Client) (*estado, error) {
	nomes, ativo, err := c.ListScripts()
	if err != nil {
		return nil, err
	}
	e := &estado{filtros: []Filtro{}, existe: slices.Contains(nomes, nomeScript), ativo: ativo == nomeScript}
	if e.existe {
		txt, err := c.GetScript(nomeScript)
		if err != nil {
			return nil, err
		}
		if e.filtros, e.inclui, err = interpretar(txt); err != nil {
			return nil, err
		}
		e.ferias = lerBloco(txt)
		e.trazido = lerTrazido(txt)
		if e.encaminha, err = lerEncaminhamento(txt); err != nil {
			return nil, err
		}
	}
	if ativo != "" && !e.ativo {
		e.inclui = ativo
	}
	return e, nil
}

func gravarEstado(c *managesieve.Client, e *estado, eu string) error {
	resto := ""
	if e.inclui == scriptSOGo && (e.trazido != nil || e.ferias != "") {
		nomes, _, err := c.ListScripts()
		if err != nil {
			return err
		}
		txt := ""
		if slices.Contains(nomes, e.inclui) {
			if txt, err = c.GetScript(e.inclui); err != nil {
				return err
			}
		}
		// O SOGo ativa o script dele sempre que grava, e o Hmail passa por aqui de novo: isto não envelhece.
		e.calado = !responde(txt)
		// O que a pessoa mudou ou apagou lá não é mais o que veio.
		if e.trazido == nil {
		} else if resto, e.trazido.Regras = semTrazidos(txt, e.trazido.Regras); len(e.trazido.Regras) == 0 {
			e.trazido = nil
		} else if e.calado = !responde(resto); resto != "" {
			if _, err := c.PutScript(nomeResto, resto); err != nil {
				return fmt.Errorf("o mailcow recusou o script: %w", err)
			}
		}
	}
	e.resto = e.trazido != nil && resto != ""
	if len(e.filtros) == 0 && e.ferias == "" && e.encaminha == nil && e.trazido == nil {
		// Sem filtros, resposta automática nem encaminhamento, tudo volta a ser como era antes do Hmail.
		if !e.existe {
			return nil
		}
		nomes, _, err := c.ListScripts()
		if err != nil {
			return err
		}
		anterior := e.inclui
		if !slices.Contains(nomes, anterior) {
			anterior = ""
		}
		if err := c.ActivateScript(anterior); err != nil {
			return err
		}
		tirarResto(c, nomes)
		return c.DeleteScript(nomeScript)
	}
	txt, err := gerar(e, eu)
	if err != nil {
		return err
	}
	if _, err := c.PutScript(nomeScript, txt); err != nil {
		return fmt.Errorf("o mailcow recusou o script: %w", err)
	}
	if err := c.ActivateScript(nomeScript); err != nil || e.resto {
		return err
	}
	if nomes, _, err := c.ListScripts(); err == nil {
		tirarResto(c, nomes)
	}
	return nil
}

func tirarResto(c *managesieve.Client, nomes []string) {
	if slices.Contains(nomes, nomeResto) {
		if err := c.DeleteScript(nomeResto); err != nil {
			slog.Warn("tirando a cópia do script", "erro", err)
		}
	}
}

func (s *Servico) Listar(email, senha string) (r []Filtro, err error) {
	err = s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err == nil {
			r = e.filtros
		}
		return err
	})
	return
}

// Gravar cria o filtro ou, se tiver ID, altera o que existe.
func (s *Servico) Gravar(email, senha string, f Filtro) (string, error) {
	f.Busca = strings.Join(strings.Fields(f.Busca), " ")
	if err := validar(&f, email); err != nil {
		return "", err
	}
	err := s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err != nil {
			return err
		}
		if f.ID == "" {
			if len(e.filtros) >= maxFiltros {
				return ErrPedido(fmt.Sprintf("o limite é de %d filtros", maxFiltros))
			}
			b := make([]byte, 6)
			rand.Read(b)
			f.ID = hex.EncodeToString(b)
			e.filtros = append(e.filtros, f)
		} else {
			i := slices.IndexFunc(e.filtros, func(x Filtro) bool { return x.ID == f.ID })
			if i < 0 {
				return ErrPedido("este filtro não existe mais")
			}
			e.filtros[i] = f
		}
		return gravarEstado(c, e, email)
	})
	return f.ID, err
}

func (s *Servico) Apagar(email, senha, id string) error {
	return s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err != nil {
			return err
		}
		e.filtros = slices.DeleteFunc(e.filtros, func(x Filtro) bool { return x.ID == id })
		return gravarEstado(c, e, email)
	})
}

// TrocarMarcador acompanha um marcador renomeado ou apagado. troca recebe o nome atual e
// devolve o novo; "" quer dizer que ele não existe mais. O filtro que ficar sem ação sai.
func (s *Servico) TrocarMarcador(email, senha string, troca func(string) string) error {
	return s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err != nil {
			return err
		}
		mudou := false
		e.filtros = slices.DeleteFunc(e.filtros, func(f Filtro) bool {
			return f.Acoes == Acoes{Marcador: f.Acoes.Marcador} && f.Acoes.Marcador != "" && troca(f.Acoes.Marcador) == "" && marca(&mudou)
		})
		for i := range e.filtros {
			a := &e.filtros[i].Acoes
			if a.Marcador == "" {
				continue
			}
			if n := troca(a.Marcador); n != a.Marcador {
				a.Marcador, mudou = n, true
			}
		}
		if !mudou {
			return nil
		}
		return gravarEstado(c, e, email)
	})
}

func marca(b *bool) bool { *b = true; return true }

// Conferir reativa os filtros se outro programa tiver trocado o script ativo. O SOGo faz
// isso sempre que a pessoa salva as preferências nele.
func (s *Servico) Conferir(email, senha string) {
	err := s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err != nil || !e.existe || e.ativo {
			return err
		}
		slog.Info("reativando os filtros do Hmail", "incluindo", e.inclui)
		return gravarEstado(c, e, email)
	})
	if err != nil {
		slog.Error("conferindo os filtros", "erro", err)
	}
}

// ConferirBusca diz se a busca serve como critério de filtro.
func ConferirBusca(q, email string) error {
	n := busca.Ler(q)
	if n == nil {
		return ErrPedido("diga quais mensagens o filtro deve pegar")
	}
	if len(q) > 1500 {
		return ErrPedido("a busca do filtro é longa demais")
	}
	_, err := condicao(n, email)
	return err
}

// conferirDestino arruma e confere o endereço que vai receber as cópias.
func conferirDestino(para *string, email string) error {
	e := strings.ToLower(strings.TrimSpace(*para))
	x, err := mail.ParseAddress(e)
	if err != nil || x.Address != e || !busca.Endereco(e) || strings.ContainsAny(e, "\"\\$") {
		return ErrPedido("o endereço para encaminhar é inválido")
	}
	if e == email {
		return ErrPedido("não dá para encaminhar para a própria caixa")
	}
	*para = e
	return nil
}

func validar(f *Filtro, email string) error {
	if err := ConferirBusca(f.Busca, email); err != nil {
		return err
	}
	a := &f.Acoes
	if a.Encaminhar = strings.TrimSpace(a.Encaminhar); a.Encaminhar != "" {
		if err := conferirDestino(&a.Encaminhar, email); err != nil {
			return err
		}
	}
	if (*a == Acoes{}) {
		return ErrPedido("escolha pelo menos uma ação para o filtro")
	}
	return nil
}

const (
	marcaFiltro = "# hmail-filtro: "
	marcaInclui = "# hmail-inclui: "
)

// interpretar recupera os filtros dos comentários do script.
func interpretar(txt string) (fs []Filtro, inclui string, err error) {
	fs = []Filtro{}
	l := bufio.NewScanner(strings.NewReader(txt))
	l.Buffer(nil, 1<<20)
	for l.Scan() {
		if j, ok := strings.CutPrefix(l.Text(), marcaFiltro); ok {
			var f Filtro
			if err := json.Unmarshal([]byte(j), &f); err != nil {
				return nil, "", fmt.Errorf("script de filtros ilegível: %w", err)
			}
			fs = append(fs, f)
		} else if j, ok := strings.CutPrefix(l.Text(), marcaInclui); ok {
			if err := json.Unmarshal([]byte(j), &inclui); err != nil {
				return nil, "", fmt.Errorf("script de filtros ilegível: %w", err)
			}
		}
	}
	return fs, inclui, l.Err()
}
