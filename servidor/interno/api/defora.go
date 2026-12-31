package api

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"hmail/interno/agenda"
	"hmail/interno/correio"
)

// As agendas de fora são lidas de um endereço, como o que outros serviços de agenda dão a cada pessoa. Quem
// tem o endereço vê os eventos: ele fica cifrado no banco, e o conteúdo, só na memória.
const (
	prefixoDeFora = "link-"
	maxDeFora     = 20
	tamanhoDeFora = 5 << 20
	validadeFora  = 15 * time.Minute
)

type agendaLida struct {
	*agenda.DeFora
	quando time.Time
	mu     sync.Mutex
}

type agendasLidas struct {
	mu sync.Mutex
	m  map[int64]*agendaLida
}

func (l *agendasLidas) de(id int64) *agendaLida {
	l.mu.Lock()
	defer l.mu.Unlock()
	x := l.m[id]
	if x == nil {
		if l.m == nil || len(l.m) >= 200 { // o que sair é lido de novo quando alguém abrir
			l.m = map[int64]*agendaLida{}
		}
		x = &agendaLida{}
		l.m[id] = x
	}
	return x
}

func (l *agendasLidas) esquecer(id int64) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.m, id)
}

var reCorDeFora = regexp.MustCompile(`^#[0-9a-f]{6}$`)

func enderecoDeFora(s string) (string, error) {
	s = strings.TrimSpace(s)
	if x, ok := strings.CutPrefix(s, "webcal://"); ok {
		s = "https://" + x
	}
	u, err := url.Parse(s)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.User != nil || len(s) > 2000 {
		return "", correio.ErrPedido("o endereço da agenda precisa começar com https://")
	}
	return u.String(), nil
}

func baixarAgenda(ctx context.Context, endereco string) (*agenda.DeFora, error) {
	const naoLeu = correio.ErrPedido("não foi possível ler esse endereço. Confira se ele abre sem senha e se é o endereço em formato iCal (.ics)")
	rq, err := http.NewRequestWithContext(ctx, http.MethodGet, endereco, nil)
	if err != nil {
		return nil, naoLeu
	}
	rq.Header.Set("User-Agent", "Mozilla/5.0 (compatible; agenda)")
	rq.Header.Set("Accept", "text/calendar, */*;q=0.5")
	rs, err := clienteImagens.Do(rq)
	if err != nil {
		return nil, naoLeu
	}
	defer rs.Body.Close()
	b, err := io.ReadAll(io.LimitReader(rs.Body, tamanhoDeFora+1))
	if err != nil || rs.StatusCode != http.StatusOK {
		return nil, naoLeu
	}
	if len(b) > tamanhoDeFora {
		return nil, correio.ErrPedido("esta agenda é grande demais (mais de 5 MB)")
	}
	b = bytes.TrimPrefix(bytes.TrimSpace(b), []byte("\xef\xbb\xbf"))
	if !bytes.HasPrefix(b, []byte("BEGIN:VCALENDAR")) {
		return nil, naoLeu
	}
	d, err := agenda.LerDeFora(append(b, "\r\n"...))
	if err != nil {
		return nil, naoLeu
	}
	return d, nil
}

func (a *API) agendasDeFora(ctx context.Context, conta int64) ([]agenda.Agenda, error) {
	ls, err := a.Gerente.BD.QueryContext(ctx, `SELECT id, nome, cor FROM agendas_de_fora WHERE conta_id = ? ORDER BY nome, id`, conta)
	if err != nil {
		return nil, err
	}
	defer ls.Close()
	var r []agenda.Agenda
	for ls.Next() {
		var id int64
		x := agenda.Agenda{Alheia: true, DeFora: true}
		if err := ls.Scan(&id, &x.Nome, &x.Cor); err != nil {
			return nil, err
		}
		x.ID = prefixoDeFora + strconv.FormatInt(id, 10)
		r = append(r, x)
	}
	return r, ls.Err()
}

func numeroDeFora(id string) (int64, bool) {
	s, ok := strings.CutPrefix(id, prefixoDeFora)
	n, err := strconv.ParseInt(s, 10, 64)
	return n, ok && err == nil
}

// eventosDeFora usa o que leu há pouco; se o endereço não responder agora, vale o que já havia.
func (a *API) eventosDeFora(ctx context.Context, conta, n int64, de, ate time.Time, fuso *time.Location) ([]agenda.Evento, error) {
	var selado []byte
	if err := a.Gerente.BD.QueryRowContext(ctx, `SELECT endereco FROM agendas_de_fora WHERE id = ? AND conta_id = ?`, n, conta).Scan(&selado); err != nil {
		return nil, err
	}
	x := a.deFora.de(n)
	x.mu.Lock()
	defer x.mu.Unlock()
	if time.Since(x.quando) > validadeFora {
		b, err := a.Sessoes.AbrirSelo("agenda-de-fora", selado, fmt.Sprint(conta))
		if err != nil {
			return nil, err
		}
		d, err := baixarAgenda(ctx, string(b))
		if err != nil && x.DeFora == nil {
			return nil, err
		}
		if err == nil {
			x.DeFora = d
		} else {
			slog.Info("uma agenda de fora não respondeu; fica a última leitura", "conta", conta, "agenda", n)
		}
		x.quando = time.Now()
	}
	return x.Eventos(prefixoDeFora+strconv.FormatInt(n, 10), de, ate, fuso), nil
}

func (a *API) assinarAgenda(w http.ResponseWriter, r *http.Request, p pedido) error {
	var e struct{ Endereco, Nome, Cor string }
	if err := ler(w, r, &e); err != nil {
		return err
	}
	end, err := enderecoDeFora(e.Endereco)
	if err != nil {
		return err
	}
	var n int
	if err := a.Gerente.BD.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM agendas_de_fora WHERE conta_id = ?`, p.c.ID).Scan(&n); err != nil {
		return err
	}
	if n >= maxDeFora {
		return correio.ErrPedido("o limite é de 20 agendas de fora")
	}
	if !reCorDeFora.MatchString(e.Cor) {
		return correio.ErrPedido("escolha uma cor")
	}
	d, err := baixarAgenda(r.Context(), end)
	if err != nil {
		return err
	}
	nome := nomeDeAgenda(e.Nome)
	if nome == "" {
		nome = nomeDeAgenda(d.Nome)
	}
	if nome == "" {
		u, _ := url.Parse(end)
		nome = u.Host
	}
	selado, err := a.Sessoes.Selar("agenda-de-fora", []byte(end), fmt.Sprint(p.c.ID))
	if err != nil {
		return err
	}
	x, err := a.Gerente.BD.ExecContext(r.Context(), `INSERT INTO agendas_de_fora (conta_id, nome, cor, endereco) VALUES (?, ?, ?, ?)`, p.c.ID, nome, e.Cor, selado)
	if err != nil {
		return err
	}
	id, _ := x.LastInsertId()
	l := a.deFora.de(id)
	l.mu.Lock()
	l.DeFora, l.quando = d, time.Now()
	l.mu.Unlock()
	p.c.AvisarAgenda()
	return responder(w, map[string]string{"id": prefixoDeFora + strconv.FormatInt(id, 10), "nome": nome})
}

func nomeDeAgenda(s string) string {
	r := []rune(strings.Join(strings.Fields(s), " "))
	return string(r[:min(len(r), 100)])
}

func (a *API) mudarDeFora(ctx context.Context, conta, n int64, nome, cor string) error {
	if nome = nomeDeAgenda(nome); cor != "" && !reCorDeFora.MatchString(cor) {
		return correio.ErrPedido("escolha uma cor")
	}
	_, err := a.Gerente.BD.ExecContext(ctx, `UPDATE agendas_de_fora SET nome = IF(? = '', nome, ?), cor = IF(? = '', cor, ?) WHERE id = ? AND conta_id = ?`, nome, nome, cor, cor, n, conta)
	return err
}

func (a *API) apagarDeFora(ctx context.Context, conta, n int64) error {
	x, err := a.Gerente.BD.ExecContext(ctx, `DELETE FROM agendas_de_fora WHERE id = ? AND conta_id = ?`, n, conta)
	if err != nil {
		return err
	}
	if k, _ := x.RowsAffected(); k == 0 {
		return erroStatus{http.StatusNotFound, "agenda não encontrada"}
	}
	a.deFora.esquecer(n)
	return nil
}

// juntarDeFora separa os ids pedidos: os do mailcow continuam em `daqui`.
func (a *API) juntarDeFora(ctx context.Context, conta int64, ids []string, de, ate time.Time, fuso *time.Location) (daqui []string, es []agenda.Evento, falhas []string) {
	daqui = []string{}
	var mu sync.Mutex
	var g sync.WaitGroup
	for _, id := range ids {
		n, ok := numeroDeFora(id)
		if !ok {
			daqui = append(daqui, id)
			continue
		}
		g.Go(func() {
			x, err := a.eventosDeFora(ctx, conta, n, de, ate, fuso)
			mu.Lock()
			defer mu.Unlock()
			if err != nil && !errors.Is(err, context.Canceled) {
				falhas = append(falhas, id)
			}
			es = append(es, x...)
		})
	}
	g.Wait()
	return
}
