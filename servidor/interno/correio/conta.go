package correio

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"sync"
	"sync/atomic"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
)

// Evento avisa o navegador de que algo mudou.
type Evento struct {
	Tipo  string `json:"tipo"` // nova | mudou | sincronizando | pronto | aplicando | aplicado | preferencias | agenda | enviada | falha-envio | falha-convite | sair
	Feito int    `json:"feito,omitempty"`
	Total int    `json:"total,omitempty"`
	Erro  string `json:"erro,omitempty"`
	Envio string `json:"envio,omitempty"`
	Novas []Nova `json:"novas,omitempty"` // as que acabaram de chegar à entrada
}

// Nova é o que a notificação mostra de uma mensagem que chegou.
type Nova struct {
	ID       int64  `json:"id"`
	Conversa int64  `json:"conversa"`
	De       Pessoa `json:"de"`
	Assunto  string `json:"assunto"`
	Previa   string `json:"previa"`
}

const (
	folgaOciosa    = 10 * time.Minute // sem ninguém usando, a conta desconecta
	intervaloRonda = 60 * time.Second // conferência geral, caso um aviso se perca
	folgaNova      = 5 * time.Minute  // mais velha que isso, não vale uma notificação
	rondaEmUso     = 20 * time.Second // a mesma, com alguém de olho na tela
	idadeSinc      = 5 * time.Minute  // quando o Dovecot refaz o índice da lista de pastas, a conexão já aberta vê a lista antiga para sempre
)

// Gerente mantém uma Conta viva por caixa em uso.
type Gerente struct {
	BD        *sql.DB
	SenhaCaiu func(contaID int64) // chamado quando o mailcow passa a recusar a senha
	Cofre     Cofre
	Convites  func(c *Conta, mensagens []int64) // chamado quando chegam convites de agenda ou respostas a eles
	rede      atomic.Pointer[rede]
	agenda    chan struct{} // acorda a agenda dos envios programados
	mu        sync.Mutex
	contas    map[int64]*Conta
	ajudantes semaforo
}

type rede struct {
	imap Servidor
	smtp SMTP
}

func (g *Gerente) Servidor() Servidor { return g.rede.Load().imap }
func (g *Gerente) SMTP() SMTP         { return g.rede.Load().smtp }

// Trocar passa a usar outros servidores. As contas ligadas ao antigo se encerram, mandando o
// que estiver pendente; o navegador reconecta sozinho.
func (g *Gerente) Trocar(imap Servidor, smtp SMTP) {
	antes := g.rede.Swap(&rede{imap, smtp})
	if antes == nil || antes.imap == imap {
		return
	}
	g.mu.Lock()
	velhas := g.contas
	g.contas = nil
	g.mu.Unlock()
	for _, c := range velhas {
		go c.encerrar()
	}
}

// semaforo limita as conexões extras somadas de todas as caixas.
type semaforo struct{ n atomic.Int32 }

const maxAjudantesTotal = 12

func (s *semaforo) TryAcquire() bool {
	if s.n.Add(1) > maxAjudantesTotal {
		s.n.Add(-1)
		return false
	}
	return true
}

func (s *semaforo) Release() { s.n.Add(-1) }

// Conta é uma caixa em uso: uma conexão sincroniza, outra atende a pessoa e
// uma terceira só escuta os avisos do servidor (NOTIFY).
type Conta struct {
	ID    int64
	Email string
	senha string
	g     *Gerente
	log   *slog.Logger

	sinc, uso, procura, escrita conexao
	rascunhomu                  sync.Mutex        // um salvamento de rascunho por vez
	envios                      map[string]*envio // esperando o prazo de desfazer; protegido por mu
	classificada                int64             // até que mensagem a regra de importância já passou; protegido por bdmu
	bdmu                        sync.Mutex        // escritas no índice, uma por vez
	gatilho                     chan struct{}
	parar                       context.CancelFunc
	fim                         chan struct{}

	mu       sync.Mutex
	ouvintes map[chan Evento]bool
	ultimo   time.Time
	corpos   cacheCorpos

	ctx       context.Context // vive enquanto a conta estiver ligada
	geracao   atomic.Int64    // muda quando as mensagens mudam; invalida buscas guardadas
	textos    cacheTextos
	avisos    atomic.Int64 // quantos avisos a escuta já recebeu
	escuta    atomic.Pointer[imapclient.Client]
	limpeza   int                      // hora da última limpeza: anexos temporários e o que venceu na lixeira e no spam
	enderecos atomic.Pointer[[]string] // os da própria pessoa; ver Enderecos
	lote      atomic.Bool              // há um filtro sendo aplicado às mensagens antigas

	conferencia atomic.Bool         // há uma conferência da busca em andamento; ver indice.go
	repouso     map[int64]time.Time // pastas que deram erro na conferência; só ela usa
}

// Preparar deixa o gerente pronto para uso.
func (g *Gerente) Preparar() {
	g.agenda = make(chan struct{}, 1)
	conferirPasta()
}

// Conta devolve a conta em uso, ligando-a se preciso.
func (g *Gerente) Conta(id int64, email, senha string) *Conta {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.contas == nil {
		g.contas = map[int64]*Conta{}
	}
	if c := g.contas[id]; c != nil && c.senha == senha {
		c.tocar()
		return c
	} else if c != nil {
		go c.encerrar()
	}
	ctx, parar := context.WithCancel(context.Background())
	c := &Conta{ID: id, Email: email, senha: senha, g: g, log: slog.With("conta", id),
		gatilho: make(chan struct{}, 1), parar: parar, fim: make(chan struct{}),
		ouvintes: map[chan Evento]bool{}, ultimo: time.Now(), ctx: ctx}
	abrir := func() (*imapclient.Client, error) { return g.Servidor().conectar(email, senha, nil) }
	c.sinc.abrir, c.uso.abrir, c.procura.abrir, c.escrita.abrir = abrir, abrir, abrir, abrir
	g.contas[id] = c
	go c.rodar(ctx)
	return c
}

func (g *Gerente) remover(c *Conta) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.contas[c.ID] == c {
		delete(g.contas, c.ID)
	}
}

// Desligar encerra tudo, na parada do servidor.
func (g *Gerente) Desligar() {
	g.mu.Lock()
	var todas []*Conta
	for _, c := range g.contas {
		todas = append(todas, c)
	}
	g.mu.Unlock()
	var wg sync.WaitGroup
	for _, c := range todas {
		wg.Go(c.encerrar)
	}
	wg.Wait()
}

func (c *Conta) Senha() string { return c.senha }

func (c *Conta) tocar() {
	c.mu.Lock()
	c.ultimo = time.Now()
	c.mu.Unlock()
}

func (c *Conta) encerrar() {
	c.enviarPendentes()
	c.parar()
	<-c.fim
}

func (c *Conta) emUso() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.ouvintes) > 0
}

func (c *Conta) ociosa() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.ouvintes) == 0 && len(c.envios) == 0 && !c.lote.Load() && time.Since(c.ultimo) > folgaOciosa
}

// Ouvir devolve um canal de eventos e a função que o cancela.
func (c *Conta) Ouvir() (<-chan Evento, func()) {
	ch := make(chan Evento, 16)
	c.mu.Lock()
	c.ouvintes[ch] = true
	c.mu.Unlock()
	c.Sincronizar() // quem abre a tela já vê tudo em dia, e a ronda passa a ser a curta
	return ch, func() {
		c.mu.Lock()
		delete(c.ouvintes, ch)
		c.ultimo = time.Now()
		c.mu.Unlock()
	}
}

func (c *Conta) avisar(e Evento) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for ch := range c.ouvintes {
		select {
		case ch <- e:
		default: // navegador lento: o próximo aviso resolve
		}
	}
}

// mudou avisa que as mensagens da conta mudaram.
func (c *Conta) mudou() {
	c.geracao.Add(1)
	c.avisar(Evento{Tipo: "mudou"})
}

// Sincronizar pede uma rodada assim que possível.
func (c *Conta) Sincronizar() {
	select {
	case c.gatilho <- struct{}{}:
	default:
	}
}

func (c *Conta) rodar(ctx context.Context) {
	defer close(c.fim)
	defer c.g.remover(c)
	defer c.sinc.fechar()
	defer c.uso.fechar()
	defer c.procura.fechar()
	defer c.escrita.fechar()
	var wg sync.WaitGroup
	defer wg.Wait()
	defer c.parar()
	wg.Go(func() { c.escutar(ctx) })

	espera := time.Second
	pedida := true
	c.limpeza = -1
	for {
		avisos, geracao := c.avisos.Load(), c.geracao.Load()
		err := c.rodada(ctx)
		if err == nil && !pedida && c.geracao.Load() != geracao && c.avisos.Load() == avisos {
			// A ronda achou o que ninguém avisou: a escuta está aberta, mas muda.
			if cli := c.escuta.Load(); cli != nil {
				c.log.Warn("a escuta de avisos silenciou; religando")
				cli.Close()
			}
		}
		if err == nil && !c.conferencia.Swap(true) {
			wg.Go(func() { c.conferirIndices(ctx) })
		}
		pedida = false
		prox := intervaloRonda
		if c.emUso() {
			prox = rondaEmUso
		}
		switch {
		case ctx.Err() != nil:
			return
		case errors.Is(err, ErrSenha):
			c.log.Warn("o servidor recusou a senha; encerrando a conta")
			c.g.mu.Lock()
			atual := c.g.contas[c.ID] == c // se já foi trocada por uma com a senha nova, não derruba ninguém
			c.g.mu.Unlock()
			if atual && c.g.SenhaCaiu != nil {
				c.g.SenhaCaiu(c.ID)
			}
			c.avisar(Evento{Tipo: "sair"})
			return
		case err != nil:
			c.log.Error("sincronização falhou", "erro", err, "nova_tentativa_em", espera)
			prox, espera = espera, min(espera*2, time.Minute)
		default:
			espera = time.Second
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(prox):
		case <-c.gatilho:
			pedida = true
			// Junta avisos que chegam em sequência.
			select {
			case <-ctx.Done():
				return
			case <-time.After(120 * time.Millisecond):
			}
			if err != nil {
				select {
				case <-ctx.Done():
					return
				case <-time.After(prox):
				}
			}
		}
		if horas := time.Now().Hour(); horas != c.limpeza {
			c.limpeza = horas
			limparAnexos()
			c.excluirVencidas(ctx)
		}
		if c.ociosa() {
			c.log.Info("conta ociosa; desconectando")
			return
		}
	}
}

// escutar mantém a conexão que recebe os avisos de todas as pastas.
func (c *Conta) escutar(ctx context.Context) {
	// O Dovecot vigia o diário do índice de pastas e, quando o troca por um novo (a cada
	// ~8 KB de mudanças), continua olhando o antigo: a escuta fica aberta, mas muda. Como a
	// troca só acontece quando há atividade, cancelar e refazer a assinatura depois de cada aviso resolve.
	renovar := make(chan struct{}, 1)
	acorda := func() {
		c.avisos.Add(1)
		c.Sincronizar()
		select {
		case renovar <- struct{}{}:
		default:
		}
	}
	h := &imapclient.UnilateralDataHandler{
		Mailbox:              func(*imapclient.UnilateralDataMailbox) { acorda() },
		Expunge:              func(uint32) { acorda() },
		Fetch:                func(m *imapclient.FetchMessageData) { m.Collect(); acorda() },
		Status:               func(*imap.StatusData) { acorda() },
		List:                 func(*imap.ListData) { acorda() },
		NotificationOverflow: acorda,
	}
	for ctx.Err() == nil {
		err := func() error {
			cli, err := c.g.Servidor().conectar(c.Email, c.senha, h)
			if err != nil {
				return err
			}
			defer cli.Close()
			c.escuta.Store(cli)
			defer c.escuta.Store(nil)
			defer context.AfterFunc(ctx, func() { cli.Close() })()
			if !cli.Caps().Has(imap.CapNotify) {
				// Sem NOTIFY: IDLE cobre a caixa de entrada e a ronda cobre o resto.
				if _, err := cli.Select("INBOX", &imap.SelectOptions{ReadOnly: true}).Wait(); err != nil {
					return err
				}
				idle, err := cli.Idle()
				if err != nil {
					return err
				}
				return idle.Wait()
			}
			// O Dovecot só avisa mudança de lida/estrela se a conexão ativou CONDSTORE,
			// e pedir o HIGHESTMODSEQ de uma pasta ativa (RFC 7162, 3.1).
			if cli.Caps().Has(imap.CapCondStore) {
				if _, err := cli.Status("INBOX", &imap.StatusOptions{HighestModSeq: true}).Wait(); err != nil {
					return err
				}
			}
			assinar := func() error {
				// Assinar por cima da assinatura anterior deixa o Dovecot mudo: é preciso cancelar antes.
				nada, err := cli.Notify(nil)
				if err != nil {
					return err
				}
				if err := nada.Wait(); err != nil {
					return err
				}
				cmd, err := cli.Notify(&imap.NotifyOptions{Items: []imap.NotifyItem{{
					MailboxSpec: imap.NotifyMailboxSpecPersonal,
					Events: []imap.NotifyEvent{imap.NotifyEventMessageNew, imap.NotifyEventMessageExpunge,
						imap.NotifyEventFlagChange, imap.NotifyEventMailboxName},
				}}})
				if err != nil {
					return err
				}
				return cmd.Wait()
			}
			if err := assinar(); err != nil {
				return err
			}
			acorda() // cobre o intervalo entre a última rodada e o NOTIFY
			t := time.NewTicker(5 * time.Minute)
			defer t.Stop()
			for {
				select {
				case <-cli.Closed():
					return errors.New("conexão de avisos caiu")
				case <-renovar:
					select { // junta os avisos que chegam em sequência
					case <-cli.Closed():
						return errors.New("conexão de avisos caiu")
					case <-time.After(time.Second):
					}
					select {
					case <-renovar:
					default:
					}
					if err := assinar(); err != nil {
						return err
					}
					c.Sincronizar() // o que mudou entre a troca do diário e a renovação
				case <-t.C:
					if err := cli.Noop().Wait(); err != nil {
						return err
					}
				}
			}
		}()
		if ctx.Err() != nil || errors.Is(err, ErrSenha) {
			return // a rodada de sincronização cuida da senha recusada
		}
		c.log.Warn("escuta de avisos caiu; reconectando", "erro", err)
		go c.sinc.renovar() // o que derrubou uma pode ter deixado a outra com a lista de pastas antiga
		select {
		case <-ctx.Done():
		case <-time.After(5 * time.Second):
		}
	}
}
