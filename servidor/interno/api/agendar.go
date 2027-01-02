package api

import (
	"cmp"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"hmail/interno/agenda"
	"hmail/interno/correio"
	"hmail/interno/lingua"
)

// Páginas de agendamento: qualquer um com o link marca um horário livre da pessoa. O Hmail não guarda a senha
// de ninguém, e quem marca não tem conta: por isso a pessoa libera uma agenda dela, só para isso, à conta que
// manda os avisos do Hmail. É essa conta que consulta os horários ocupados e grava, tira e troca os marcados.
const (
	maxPaginas    = 20
	maxHorarios   = 5000
	usoMarcar     = "marcar"
	validadeLivre = 30 * time.Second
)

type agendar struct {
	mu       sync.Mutex
	travas   map[int64]*sync.Mutex // uma por conta: dois visitantes não levam o mesmo horário
	ocupados map[int64]ocupadosLidos

	porIP, porEmail, porPagina, leituras *limite
}

type ocupadosLidos struct {
	ate, quando time.Time
	os          []agenda.Ocupado
}

func novoAgendar() *agendar {
	return &agendar{travas: map[int64]*sync.Mutex{}, ocupados: map[int64]ocupadosLidos{},
		porIP: novoLimite(12, time.Hour), porEmail: novoLimite(5, time.Hour), porPagina: novoLimite(60, time.Hour), leituras: novoLimite(300, 5*time.Minute)}
}

func (g *agendar) travar(conta int64) func() {
	g.mu.Lock()
	t := g.travas[conta]
	if t == nil {
		t = &sync.Mutex{}
		g.travas[conta] = t
	}
	g.mu.Unlock()
	t.Lock()
	return t.Unlock
}

func (g *agendar) esquecer(conta int64) {
	g.mu.Lock()
	defer g.mu.Unlock()
	delete(g.ocupados, conta)
}

type pagina struct {
	agenda.Pagina
	ID       int64  `json:"id"`
	Ativa    bool   `json:"ativa"`
	Link     string `json:"endereco"`
	Marcadas int    `json:"marcadas"` // horários que ainda vão acontecer
	marca    string
	conta    int64
	email    string // de quem é
	nome     string
	agenda   string
	aberta   bool // a agenda está liberada para a conta de agora
}

const errSemPagina = "esta página de agendamento não existe ou foi desativada"

var errPagina = erroStatus{http.StatusNotFound, errSemPagina}

const errOcupado = correio.ErrPedido("este horário não está mais livre. Escolha outro")

func (a *API) lerPaginas(ctx context.Context, onde string, args ...any) ([]pagina, error) {
	rs, err := a.Sessoes.BD.QueryContext(ctx, `SELECT p.id, p.marca, p.ativa, p.dados, p.conta_id, c.email, c.nome, COALESCE(g.agenda, ''), COALESCE(g.liberada_para, ''),
		(SELECT COUNT(*) FROM marcacoes m WHERE m.pagina_id = p.id AND m.estado = 'marcada' AND m.fim > UTC_TIMESTAMP())
		FROM paginas_agendamento p JOIN contas c ON c.id = p.conta_id LEFT JOIN agendamentos g ON g.conta_id = p.conta_id WHERE `+onde+` ORDER BY p.id`, args...)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r, cfg := []pagina{}, a.sv().Cfg
	for rs.Next() {
		var p pagina
		var j []byte
		var para string
		if err := rs.Scan(&p.ID, &p.marca, &p.Ativa, &j, &p.conta, &p.email, &p.nome, &p.agenda, &para, &p.Marcadas); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(j, &p.Pagina); err != nil {
			return nil, err
		}
		_, dom, _ := strings.Cut(p.email, "@")
		p.Link, p.aberta = cfg.Site(dom)+"/agendar/"+p.marca, para != "" && para == cfg.AvisosEmail
		p.nome = cmp.Or(p.nome, p.email)
		r = append(r, p)
	}
	return r, rs.Err()
}

// agendador é a conta que manda os avisos do Hmail, nas agendas liberadas para ela.
func (a *API) agendador() (*agenda.Cliente, error) {
	s := a.sv()
	if s.Cfg.AvisosEmail == "" {
		return nil, correio.ErrPedido("as páginas de agendamento precisam do envio de avisos do Hmail. Peça ao administrador para configurar o remetente no painel")
	}
	return s.Agenda.Cliente(s.Cfg.AvisosEmail, s.Cfg.AvisosSenha)
}

// prepararAgendador confere se a conta dos avisos entra nas agendas. Na caixa que o próprio Hmail criou no
// mailcow, ele mesmo liga essa permissão.
func (a *API) prepararAgendador(ctx context.Context) error {
	c, err := a.agendador()
	if err != nil {
		return err
	}
	s := a.sv()
	if _, err = c.Agendas(ctx); !errors.Is(err, agenda.ErrDesligado) {
		return err
	}
	if s.Mailcow != nil && s.Mailcow.CaixaDoHmail(ctx, s.Cfg.AvisosEmail) {
		if err := s.Mailcow.LiberarAgenda(ctx, s.Cfg.AvisosEmail); err != nil {
			return err
		}
		for range 4 {
			if _, err = c.Agendas(ctx); err == nil {
				return nil
			}
			time.Sleep(time.Second)
		}
	}
	if errors.Is(err, agenda.ErrDesligado) {
		return correio.ErrPedido("a caixa que manda os avisos do Hmail está sem acesso às agendas. Peça ao administrador para liberar o acesso DAV da caixa " + s.Cfg.AvisosEmail + " no mailcow")
	}
	return err
}

// abrirAgendamentos garante que a pessoa tem a agenda dos horários marcados e que ela está liberada.
func (a *API) abrirAgendamentos(ctx context.Context, c *correio.Conta) error {
	if err := a.prepararAgendador(ctx); err != nil {
		return err
	}
	cli, err := a.sv().Agenda.Cliente(c.Email, c.Senha())
	if err != nil {
		return err
	}
	var id, para string
	if err := a.Sessoes.BD.QueryRowContext(ctx, `SELECT agenda, liberada_para FROM agendamentos WHERE conta_id = ?`, c.ID).Scan(&id, &para); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if id != "" {
		tem, err := cli.Existe(ctx, id)
		if err != nil {
			return err
		}
		if !tem {
			id, para = "", ""
		}
	}
	if id == "" {
		if id, err = cli.CriarAgenda(ctx, lingua.Do(ctx).Diz("Agendamentos", "Appointments", "Terminbuchungen"), "#7986cb"); err != nil {
			return err
		}
	}
	quem := a.sv().Cfg.AvisosEmail
	if para != "" && para != quem {
		if err := cli.Fechar(ctx, id, para); err != nil {
			slog.Warn("tirando o acesso da conta antiga à agenda", "conta", c.ID, "erro", err)
		}
	}
	if !strings.EqualFold(quem, c.Email) {
		if err := cli.Liberar(ctx, id, quem); err != nil {
			return err
		}
	}
	_, err = a.Sessoes.BD.ExecContext(ctx, `REPLACE INTO agendamentos (conta_id, agenda, liberada_para) VALUES (?,?,?)`, c.ID, id, quem)
	return err
}

// fecharAgendamentos tira a liberação quando a última página sai do ar. O que já foi marcado fica.
func (a *API) fecharAgendamentos(ctx context.Context, c *correio.Conta) error {
	var id, para string
	err := a.Sessoes.BD.QueryRowContext(ctx, `SELECT agenda, liberada_para FROM agendamentos WHERE conta_id = ? AND liberada_para <> '' AND NOT EXISTS (SELECT 1 FROM paginas_agendamento p WHERE p.conta_id = agendamentos.conta_id AND p.ativa)`, c.ID).Scan(&id, &para)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	} else if err != nil {
		return err
	}
	cli, err := a.sv().Agenda.Cliente(c.Email, c.Senha())
	if err != nil {
		return err
	}
	if err := cli.Fechar(ctx, id, para); err != nil && !errors.Is(err, agenda.ErrNaoAchado) {
		return err
	}
	_, err = a.Sessoes.BD.ExecContext(ctx, `UPDATE agendamentos SET liberada_para = '' WHERE conta_id = ?`, c.ID)
	return err
}

// conferirAgendamentos refaz a liberação se o administrador trocou a conta que manda os avisos.
func (a *API) conferirAgendamentos(ctx context.Context, c *correio.Conta) {
	var n int
	if a.Sessoes.BD.QueryRowContext(ctx, `SELECT COUNT(*) FROM agendamentos g WHERE g.conta_id = ? AND g.liberada_para <> ? AND EXISTS (SELECT 1 FROM paginas_agendamento p WHERE p.conta_id = g.conta_id AND p.ativa)`, c.ID, a.sv().Cfg.AvisosEmail).Scan(&n) != nil || n == 0 {
		return
	}
	defer a.agendar.travar(c.ID)()
	if err := a.abrirAgendamentos(ctx, c); err != nil {
		slog.Warn("refazendo a liberação da agenda de agendamentos", "conta", c.ID, "erro", err)
	}
}

// agendaDosAgendamentos diz se a agenda recebe os horários de alguma página no ar.
func (a *API) agendaDosAgendamentos(ctx context.Context, conta int64, id string) bool {
	var n int
	a.Sessoes.BD.QueryRowContext(ctx, `SELECT COUNT(*) FROM agendamentos g WHERE g.conta_id = ? AND g.agenda = ? AND EXISTS (SELECT 1 FROM paginas_agendamento p WHERE p.conta_id = g.conta_id AND p.ativa)`, conta, id).Scan(&n)
	return n > 0
}

func (a *API) lerOcupados(ctx context.Context, p *pagina, de, ate time.Time) ([]agenda.Ocupado, error) {
	c, err := a.agendador()
	if err != nil {
		return nil, err
	}
	x, err := c.Ocupados(ctx, []string{p.email}, de, ate)
	if err != nil {
		return nil, err
	}
	os, tem := x[strings.ToLower(p.email)]
	if !tem { // sem saber o que está ocupado, não oferece nada
		return nil, errPagina
	}
	return os, nil
}

// marcadosPorDia conta o que a página já tem em cada data, sem o que a pessoa apagou da agenda.
func (a *API) marcadosPorDia(ctx context.Context, p *pagina, de, ate time.Time, menos string) (map[string]int, error) {
	r := map[string]int{}
	if p.PorDia == 0 {
		return r, nil
	}
	rs, err := a.Sessoes.BD.QueryContext(ctx, `SELECT uid FROM marcacoes WHERE pagina_id = ? AND estado = 'marcada' AND uid <> ?`, p.ID, menos)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	desta := map[string]bool{}
	for rs.Next() {
		var u string
		if err := rs.Scan(&u); err != nil {
			return nil, err
		}
		desta[u] = true
	}
	if err := rs.Err(); err != nil || len(desta) == 0 {
		return r, err
	}
	c, err := a.agendador()
	if err != nil {
		return nil, err
	}
	na, err := c.Em(p.email).NoPeriodo(ctx, p.agenda, de, ate)
	for u, t := range na {
		if desta[u] {
			r[t.In(p.Zona()).Format(time.DateOnly)]++
		}
	}
	return r, err
}

func (a *API) livres(ctx context.Context, p *pagina) ([]time.Time, error) {
	agora := time.Now()
	ate := agora.AddDate(0, 0, p.Dias+1)
	a.agendar.mu.Lock()
	x, tem := a.agendar.ocupados[p.conta]
	a.agendar.mu.Unlock()
	if !tem || agora.Sub(x.quando) > validadeLivre || x.ate.Before(ate) {
		os, err := a.lerOcupados(ctx, p, agora.Add(-24*time.Hour), ate)
		if err != nil {
			return nil, err
		}
		x = ocupadosLidos{ate, agora, os}
		a.agendar.mu.Lock()
		if len(a.agendar.ocupados) > 500 {
			clear(a.agendar.ocupados)
		}
		a.agendar.ocupados[p.conta] = x
		a.agendar.mu.Unlock()
	}
	dias, err := a.marcadosPorDia(ctx, p, agora.Add(-24*time.Hour), ate, "")
	if err != nil {
		return nil, err
	}
	r := p.Livres(agora, ate, agora, x.os, dias)
	return r[:min(len(r), maxHorarios)], nil
}

// ehLivre confere um horário na agenda de agora. Ao remarcar, o próprio horário não conta como ocupado.
func (a *API) ehLivre(ctx context.Context, p *pagina, t time.Time, meu *agenda.Ocupado, uid string) error {
	l := p.Zona()
	d := t.In(l)
	de := time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, l)
	ate := de.AddDate(0, 0, 1)
	os, err := a.lerOcupados(ctx, p, de.Add(-24*time.Hour), ate.Add(24*time.Hour))
	if err != nil {
		return err
	}
	if meu != nil {
		if i := slices.IndexFunc(os, func(o agenda.Ocupado) bool { return o.De.Equal(meu.De) && o.Ate.Equal(meu.Ate) }); i >= 0 {
			os = slices.Delete(os, i, i+1)
		}
	}
	dias, err := a.marcadosPorDia(ctx, p, de, ate, uid)
	if err != nil {
		return err
	}
	if !slices.ContainsFunc(p.Livres(de, ate, time.Now(), os, dias), t.Equal) {
		return errOcupado
	}
	return nil
}

type dadosMarcacao struct {
	Nota   string        `json:"nota"`
	Fuso   string        `json:"fuso"`
	Lingua string        `json:"lingua"`
	Ingles bool          `json:"ingles"` // como era até a 0.26: ainda gravado, para dar para voltar a ela
	Pagina agenda.Pagina `json:"pagina"` // como era ao marcar
}

func (d dadosMarcacao) lingua() lingua.Lingua {
	if d.Lingua == "" && d.Ingles {
		return lingua.EN
	}
	return lingua.Ler(d.Lingua)
}

// doDono é a língua de quem recebe o horário. Sem escolha na conta, vale a de quem marcou.
func (d dadosMarcacao) doDono(pref string) lingua.Lingua {
	if pref == "" {
		return d.lingua()
	}
	return lingua.Ler(pref)
}

type marcacao struct {
	id, conta   int64
	pagina      sql.NullInt64
	estado, uid string
	inicio, fim time.Time
	nome, email string
	d           dadosMarcacao
	dono        pagina // só o que é da pessoa: email, nome, agenda e aberta
}

func (m *marcacao) fuso() *time.Location {
	if l, err := time.LoadLocation(m.d.Fuso); err == nil && m.d.Fuso != "" {
		return l
	}
	return m.d.Pagina.Zona()
}

func (a *API) assinar(uso string, id int64) string {
	h := hmac.New(sha256.New, a.sv().Cfg.Segredo)
	fmt.Fprintf(h, "hmail/%s/v1\x00%d", uso, id)
	return strconv.FormatInt(id, 36) + "-" + base64.RawURLEncoding.EncodeToString(h.Sum(nil)[:18])
}

func (a *API) assinado(uso, chave string) (int64, bool) {
	n, _, _ := strings.Cut(chave, "-") // sem ponto: um endereço com ele parece de arquivo
	id, err := strconv.ParseInt(n, 36, 64)
	return id, err == nil && id > 0 && hmac.Equal([]byte(chave), []byte(a.assinar(uso, id)))
}

func (a *API) lerMarcacao(ctx context.Context, uso, chave string) (*marcacao, error) {
	nao := erroStatus{http.StatusNotFound, "este horário não foi encontrado"}
	id, ok := a.assinado(uso, chave)
	if !ok {
		return nil, nao
	}
	var m marcacao
	var j []byte
	var para string
	err := a.Sessoes.BD.QueryRowContext(ctx, `SELECT m.id, m.conta_id, m.pagina_id, m.estado, m.uid, m.inicio, m.fim, m.nome, m.email, m.dados, c.email, c.nome, COALESCE(g.agenda, ''), COALESCE(g.liberada_para, '')
		FROM marcacoes m JOIN contas c ON c.id = m.conta_id LEFT JOIN agendamentos g ON g.conta_id = m.conta_id WHERE m.id = ?`, id).
		Scan(&m.id, &m.conta, &m.pagina, &m.estado, &m.uid, &m.inicio, &m.fim, &m.nome, &m.email, &j, &m.dono.email, &m.dono.nome, &m.dono.agenda, &para)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nao
	} else if err != nil {
		return nil, err
	}
	m.dono.nome, m.dono.conta, m.dono.aberta = cmp.Or(m.dono.nome, m.dono.email), m.conta, para != "" && para == a.sv().Cfg.AvisosEmail
	return &m, json.Unmarshal(j, &m.d)
}

func (a *API) linkDoHorario(m *marcacao) string {
	_, dom, _ := strings.Cut(m.dono.email, "@")
	return a.sv().Cfg.Site(dom) + "/agendar/horario/" + a.assinar("horario", m.id)
}

// naAgenda abre o evento de um horário marcado. Volta nulo se ele não está mais lá.
func (a *API) naAgenda(ctx context.Context, m *marcacao) (*agenda.Cliente, *agenda.Guardado, error) {
	c, err := a.agendador()
	if err != nil {
		return nil, nil, err
	}
	c = c.Em(m.dono.email)
	g, err := c.Abrir(ctx, m.dono.agenda, m.uid+".ics")
	if errors.Is(err, agenda.ErrNaoAchado) || err == nil && agenda.Cancelado(g.Cal) {
		return c, nil, nil
	}
	return c, g, err
}

func (a *API) marcar(ctx context.Context, p *pagina, m *marcacao) error {
	defer a.agendar.travar(p.conta)()
	if err := a.ehLivre(ctx, p, m.inicio, nil, ""); err != nil {
		return err
	}
	pref, err := a.Gerente.PreferenciasDe(ctx, p.conta)
	if err != nil {
		return err
	}
	l := m.d.doDono(pref.Idioma)
	desc := []string{}
	if p.Descricao != "" {
		desc = append(desc, p.Descricao)
	}
	if m.d.Nota != "" {
		desc = append(desc, l.Diz("Recado de ", "Note from ", "Nachricht von ")+m.nome+":\n"+m.d.Nota)
	}
	desc = append(desc, l.Diz("Remarcar ou cancelar: ", "Reschedule or cancel: ", "Verlegen oder absagen: ")+a.linkDoHorario(m))
	cal, err := agenda.Marcar(agenda.Evento{Agenda: p.agenda, Titulo: p.Titulo + " (" + m.nome + ")", Local: p.Local, Link: p.Pagina.Link, Descricao: strings.Join(desc, "\n\n"), Fuso: p.Fuso,
		Inicio: m.inicio.Format(time.RFC3339), Fim: m.fim.Format(time.RFC3339), Lembretes: lembretesDe(pref.Agenda.Lembretes), Convidados: []agenda.Convidado{{Nome: m.nome, Email: m.email}}}, agenda.Dono{Nome: p.nome, Email: p.email})
	if err != nil {
		return err
	}
	c, err := a.agendador()
	if err != nil {
		return err
	}
	c = c.Em(p.email)
	m.uid = agenda.UID(cal)
	g := &agenda.Guardado{Agenda: p.agenda, ID: m.uid + ".ics", Cal: cal}
	if err := c.Por(ctx, g); err != nil {
		return err
	}
	a.agendar.esquecer(p.conta)
	if _, err := a.Sessoes.BD.ExecContext(ctx, `UPDATE marcacoes SET estado = 'marcada', uid = ?, codigo = NULL WHERE id = ?`, m.uid, m.id); err != nil {
		c.Tirar(context.WithoutCancel(ctx), g) // sem o registro, ninguém conseguiria cancelar
		return err
	}
	m.estado = "marcada"
	a.Gerente.AvisarAgendaDe(p.conta)
	a.contar(ctx, m, agenda.Marcado, nil, cal, "")
	return nil
}

func (a *API) remarcar(ctx context.Context, m *marcacao, t time.Time) error {
	if !m.pagina.Valid || !m.dono.aberta {
		return errPagina
	}
	ps, err := a.lerPaginas(ctx, `p.id = ? AND p.ativa`, m.pagina.Int64)
	if err != nil {
		return err
	}
	if len(ps) == 0 {
		return errPagina
	}
	p := &ps[0]
	defer a.agendar.travar(m.conta)()
	c, g, err := a.naAgenda(ctx, m)
	if err != nil {
		return err
	}
	if g == nil {
		return correio.ErrPedido("este horário não está mais na agenda")
	}
	ini, fim, err := agenda.Horario(g.Cal)
	if err != nil {
		return err
	}
	if !fim.After(time.Now()) {
		return correio.ErrPedido("este horário já passou")
	}
	if ini.Equal(t) {
		return nil
	}
	if err := a.ehLivre(ctx, p, t, &agenda.Ocupado{De: ini, Ate: fim}, m.uid); err != nil {
		return err
	}
	antes := g.Cal
	if g.Cal, err = agenda.Remarcar(antes, t, t.Add(p.Duracao()), p.Zona()); err != nil {
		return err
	}
	if err := c.Por(ctx, g); err != nil {
		return err
	}
	a.agendar.esquecer(m.conta)
	m.inicio, m.fim = t, t.Add(p.Duracao())
	if _, err := a.Sessoes.BD.ExecContext(ctx, `UPDATE marcacoes SET inicio = ?, fim = ? WHERE id = ?`, m.inicio, m.fim, m.id); err != nil {
		slog.Error("anotando o horário remarcado", "erro", err) // na agenda, que é o que vale, já mudou
	}
	a.Gerente.AvisarAgendaDe(m.conta)
	a.contar(ctx, m, agenda.Remarcado, antes, g.Cal, "")
	return nil
}

func (a *API) desmarcar(ctx context.Context, m *marcacao, motivo string) error {
	defer a.agendar.travar(m.conta)()
	c, g, err := a.naAgenda(ctx, m)
	if err == nil && g != nil {
		if _, fim, e := agenda.Horario(g.Cal); e == nil && !fim.After(time.Now()) {
			return correio.ErrPedido("este horário já passou")
		}
		err = c.Tirar(ctx, g)
	}
	fica := err != nil // a agenda não está mais liberada: a pessoa é avisada para apagar
	if fica && m.dono.aberta {
		return err
	}
	res, err := a.Sessoes.BD.ExecContext(ctx, `UPDATE marcacoes SET estado = 'cancelada' WHERE id = ? AND estado = 'marcada'`, m.id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 || g == nil && !fica {
		return nil
	}
	a.agendar.esquecer(m.conta)
	a.Gerente.AvisarAgendaDe(m.conta)
	var antes *agenda.Cal
	if g != nil {
		antes = g.Cal
	}
	a.contarCancelado(ctx, m, antes, motivo, fica)
	return nil
}

func (a *API) contarCancelado(ctx context.Context, m *marcacao, antes *agenda.Cal, motivo string, fica bool) {
	if fica {
		motivo = strings.TrimSpace(motivo + "\n\n" + textoFica)
	}
	a.contar(ctx, m, agenda.Desmarcado, antes, nil, motivo)
}

const textoFica = "O evento continua na sua agenda, porque a página está desativada: apague-o por lá."

// contar manda o convite, a mudança ou o cancelamento a quem marcou, e um aviso à pessoa.
func (a *API) contar(ctx context.Context, m *marcacao, que agenda.Que, antes, depois *agenda.Cal, motivo string) {
	ctx = context.WithoutCancel(ctx)
	go func() {
		s := a.sv()
		ninguem := func(string) bool { return false }
		for _, e := range (agenda.Mudanca{Antes: antes, Depois: depois}).Envios(m.fuso()) {
			err := func() error {
				agenda.EnviadoPor(e.Cal, s.Cfg.Remetente)
				ev, err := (&agenda.Convite{Metodo: e.Metodo, Cal: e.Cal}).Evento(m.fuso(), ninguem)
				if err != nil {
					return err
				}
				ics, err := agenda.Bytes(e.Cal)
				if err != nil {
					return err
				}
				// No e-mail, o horário de quem marcou, e o link em uma linha própria.
				ev.Fuso, ev.Titulo, ev.Descricao, ev.DescricaoHTML, ev.Gerir, ev.Convidados = m.fuso().String(), m.d.Pagina.Titulo, m.d.Pagina.Descricao, "", a.linkDoHorario(m), nil
				assunto, texto, html, err := ev.Carta(que, m.dono.nome, m.fuso(), m.d.lingua())
				if err != nil {
					return err
				}
				return s.Avisos.MandarDeAgenda(correio.EmailDeAgenda{De: correio.Pessoa{Nome: m.dono.nome}, Responder: correio.Pessoa{Nome: m.dono.nome, Email: m.dono.email}, Para: correio.Pessoa{Nome: m.nome, Email: e.Para.Email},
					Assunto: assunto, Texto: texto, HTML: html, Metodo: e.Metodo, ICS: ics, Automatico: true})
			}()
			if err != nil {
				slog.Error("mandando o e-mail do horário marcado", "conta", m.conta, "erro", err)
			}
		}
		if err := a.avisarDono(ctx, m, que, motivo); err != nil {
			slog.Error("avisando do horário marcado", "conta", m.conta, "erro", err)
		}
	}()
}

func (a *API) avisarDono(ctx context.Context, m *marcacao, que agenda.Que, motivo string) error {
	pref, err := a.Gerente.PreferenciasDe(ctx, m.conta)
	if err != nil {
		return err
	}
	l, z := m.d.doDono(pref.Idioma), m.d.Pagina.Zona()
	quando := (agenda.Evento{Inicio: m.inicio.Format(time.RFC3339), Fim: m.fim.Format(time.RFC3339), Fuso: z.String()}).Quando(z, l, false)
	fs := map[agenda.Que][3]string{agenda.Marcado: {" marcou um horário com você", " booked a time with you", " hat einen Termin mit Ihnen gebucht"}, agenda.Remarcado: {" mudou o horário marcado com você", " rescheduled their time with you", " hat den Termin mit Ihnen verlegt"}, agenda.Desmarcado: {" cancelou o horário marcado com você", " canceled their time with you", " hat den Termin mit Ihnen abgesagt"}}[que]
	f := l.Diz(fs[0], fs[1], fs[2])
	c := correio.Carta{Assunto: m.nome + f + ": " + m.d.Pagina.Titulo, Texto: m.nome + " (" + m.email + ")" + f + ".\n\n" + m.d.Pagina.Titulo + "\n\n" + quando,
		Botao: l.Diz("Ver na agenda", "See it in the calendar", "Im Kalender anzeigen"), Lingua: l, Tema: cmp.Or(pref.Tema, a.sv().Cfg.TemaEmails)}
	if que == agenda.Marcado && m.d.Nota != "" {
		c.Texto += "\n\n" + l.Diz("Recado: ", "Note: ", "Nachricht: ") + m.d.Nota
	}
	if motivo != "" {
		c.Texto += "\n\n" + strings.ReplaceAll(motivo, textoFica, l.Diz(textoFica, "The event is still in your calendar, because the page is turned off: delete it there.", "Der Termin steht noch in Ihrem Kalender, weil die Seite deaktiviert ist: Löschen Sie ihn dort."))
	}
	_, dom, _ := strings.Cut(m.dono.email, "@")
	c.Site = a.sv().Cfg.Site(dom)
	c.Link = c.Site + "/#agenda/dia/" + m.inicio.In(z).Format(time.DateOnly)
	return a.sv().Avisos.Enviar(m.dono.email, c)
}

// LimparMarcacoes apaga os pedidos sem confirmação e, depois de um tempo, os dados de quem marcou.
func (a *API) LimparMarcacoes(ctx context.Context) {
	if _, err := a.Sessoes.BD.ExecContext(ctx, `DELETE FROM marcacoes WHERE (estado IN ('esperando', 'gravando') AND criada_em < UTC_TIMESTAMP() - INTERVAL 1 DAY) OR fim < UTC_TIMESTAMP() - INTERVAL 90 DAY`); err != nil && ctx.Err() == nil {
		slog.Error("limpando os horários marcados", "erro", err)
	}
}

func marcaNova() string {
	b := make([]byte, 12)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func umaLinha(s string, max int) string {
	r := []rune(strings.Join(strings.Fields(strings.ToValidUTF8(s, "")), " "))
	return string(r[:min(len(r), max)])
}

func (a *API) rotasAgendar(m *http.ServeMux) {
	a.agendar = novoAgendar()
	ok := map[string]bool{"ok": true}

	m.HandleFunc("GET /api/agendamentos", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		ps, err := a.lerPaginas(r.Context(), `p.conta_id = ?`, p.s.ContaID)
		return ou(w, ps, err)
	}))
	gravar := a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			agenda.Pagina
			Ativa bool `json:"ativa"`
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		if err := e.Conferir(); err != nil {
			return err
		}
		ctx, bd := r.Context(), a.Sessoes.BD
		defer a.agendar.travar(p.s.ContaID)()
		id := numero(r.PathValue("id"))
		if r.Method == http.MethodPut {
			var n int
			if err := bd.QueryRowContext(ctx, `SELECT COUNT(*) FROM paginas_agendamento WHERE id = ? AND conta_id = ?`, id, p.s.ContaID).Scan(&n); err != nil {
				return err
			}
			if n == 0 {
				return errPagina
			}
		}
		if e.Ativa { // antes de gravar: se não der, a pessoa fica sabendo e nada muda
			if err := a.abrirAgendamentos(ctx, p.c); err != nil {
				return err
			}
		}
		j, err := json.Marshal(e.Pagina)
		if err != nil {
			return err
		}
		if r.Method == http.MethodPut {
			_, err = bd.ExecContext(ctx, `UPDATE paginas_agendamento SET ativa = ?, dados = ? WHERE id = ? AND conta_id = ?`, e.Ativa, j, id, p.s.ContaID)
		} else {
			var n int
			if err := bd.QueryRowContext(ctx, `SELECT COUNT(*) FROM paginas_agendamento WHERE conta_id = ?`, p.s.ContaID).Scan(&n); err != nil {
				return err
			}
			if n >= maxPaginas {
				return correio.ErrPedido(fmt.Sprintf("cada conta pode ter até %d páginas de agendamento", maxPaginas))
			}
			var res sql.Result
			if res, err = bd.ExecContext(ctx, `INSERT INTO paginas_agendamento (conta_id, marca, ativa, dados, criada_em) VALUES (?,?,?,?,UTC_TIMESTAMP())`, p.s.ContaID, marcaNova(), e.Ativa, j); err == nil {
				id, err = res.LastInsertId()
			}
		}
		if err != nil {
			return err
		}
		a.agendar.esquecer(p.s.ContaID)
		if !e.Ativa {
			if err := a.fecharAgendamentos(ctx, p.c); err != nil {
				return err
			}
		}
		p.c.AvisarAgenda()
		ps, err := a.lerPaginas(ctx, `p.id = ?`, id)
		if err != nil || len(ps) == 0 {
			return cmp.Or(err, error(errPagina))
		}
		return responder(w, ps[0])
	})
	m.HandleFunc("POST /api/agendamentos", gravar)
	m.HandleFunc("PUT /api/agendamentos/{id}", gravar)
	m.HandleFunc("DELETE /api/agendamentos/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		defer a.agendar.travar(p.s.ContaID)()
		if _, err := a.Sessoes.BD.ExecContext(r.Context(), `DELETE FROM paginas_agendamento WHERE id = ? AND conta_id = ?`, numero(r.PathValue("id")), p.s.ContaID); err != nil {
			return err
		}
		return ou(w, ok, a.fecharAgendamentos(r.Context(), p.c))
	}))

	// Daqui para baixo, sem conta.
	publica := func(f func(w http.ResponseWriter, r *http.Request) error) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			err := error(erroStatus{http.StatusTooManyRequests, "muitos pedidos seguidos. Espere alguns minutos e tente de novo"})
			if a.agendar.leituras.tentar(a.ip(r)) {
				err = f(w, r)
			}
			if err != nil && r.Context().Err() == nil {
				if errors.Is(err, agenda.ErrDesligado) { // o texto é para quem tem conta
					slog.Error("a conta dos avisos não entra nas agendas")
					err = erroStatus{http.StatusServiceUnavailable, "o agendamento está indisponível agora. Tente mais tarde"}
				}
				a.responderErro(w, err)
			}
		}
	}
	abrir := func(r *http.Request) (*pagina, error) {
		ps, err := a.lerPaginas(r.Context(), `p.marca = ? AND p.ativa`, r.PathValue("marca"))
		if err != nil {
			return nil, err
		}
		if len(ps) == 0 || !ps[0].aberta {
			return nil, errPagina
		}
		return &ps[0], nil
	}
	m.HandleFunc("GET /api/agendar/{marca}", publica(func(w http.ResponseWriter, r *http.Request) error {
		p, err := abrir(r)
		if err != nil {
			return err
		}
		hs, err := a.livres(r.Context(), p)
		if err != nil {
			return err
		}
		var foto int
		a.Sessoes.BD.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM avatares WHERE conta_id = ?`, p.conta).Scan(&foto)
		return responder(w, map[string]any{"titulo": p.Titulo, "descricao": p.Descricao, "local": p.Local, "reuniao": p.Pagina.Link != "", "minutos": p.Minutos, "fuso": p.Fuso, "dono": p.nome, "foto": foto > 0, "horarios": hs})
	}))
	m.HandleFunc("GET /api/agendar/{marca}/foto", publica(func(w http.ResponseWriter, r *http.Request) error {
		p, err := abrir(r)
		if err != nil {
			return err
		}
		var b []byte
		if err := a.Sessoes.BD.QueryRowContext(r.Context(), `SELECT dados FROM avatares WHERE conta_id = ?`, p.conta).Scan(&b); err != nil {
			return erroStatus{http.StatusNotFound, "sem foto"}
		}
		mandarFoto(w, b)
		return nil
	}))
	m.HandleFunc("POST /api/agendar/{marca}", publica(func(w http.ResponseWriter, r *http.Request) error {
		var e struct {
			Inicio                  time.Time
			Nome, Email, Nota, Fuso string
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		p, err := abrir(r)
		if err != nil {
			return err
		}
		x := marcacao{conta: p.conta, inicio: e.Inicio.UTC().Truncate(time.Second), nome: umaLinha(e.Nome, 80), d: dadosMarcacao{Fuso: p.Fuso, Lingua: string(lingua.Do(r.Context())), Ingles: lingua.Do(r.Context()) == lingua.EN, Pagina: p.Pagina}}
		if x.nome == "" {
			return correio.ErrPedido("diga o seu nome")
		}
		if x.email, err = emailCompleto(e.Email); err != nil {
			return err
		}
		if strings.EqualFold(x.email, p.email) {
			return correio.ErrPedido("este é o endereço de quem vai receber você. Use o seu")
		}
		n := []rune(strings.TrimSpace(strings.ToValidUTF8(e.Nota, "")))
		x.d.Nota = string(n[:min(len(n), 1000)])
		if _, err := time.LoadLocation(e.Fuso); err == nil && e.Fuso != "" && e.Fuso != "Local" && len(e.Fuso) < 60 {
			x.d.Fuso = e.Fuso
		}
		x.d.Pagina.Semana = [7][]agenda.Faixa{}
		x.fim = x.inicio.Add(p.Duracao())
		if err := a.ehLivre(r.Context(), p, x.inicio, nil, ""); err != nil {
			return err
		}
		g := a.agendar
		if !g.porIP.tentar(a.ip(r)) || !g.porEmail.tentar(x.email) || !g.porPagina.tentar(p.marca) {
			return erroStatus{http.StatusTooManyRequests, "muitos pedidos seguidos. Espere um pouco e tente de novo"}
		}
		j, err := json.Marshal(x.d)
		if err != nil {
			return err
		}
		res, err := a.Sessoes.BD.ExecContext(r.Context(), `INSERT INTO marcacoes (conta_id, pagina_id, estado, inicio, fim, nome, email, dados, criada_em) VALUES (?,?,'esperando',?,?,?,?,?,UTC_TIMESTAMP())`, x.conta, p.ID, x.inicio, x.fim, x.nome, x.email, j)
		if err != nil {
			return err
		}
		if x.id, err = res.LastInsertId(); err != nil {
			return err
		}
		k, err := rand.Int(rand.Reader, big.NewInt(1e8))
		if err != nil {
			return err
		}
		codigo := fmt.Sprintf("%08d", k)
		if _, err := a.Sessoes.BD.ExecContext(r.Context(), `UPDATE marcacoes SET codigo = ? WHERE id = ?`, a.resumoCodigo(x.id, usoMarcar, codigo), x.id); err != nil {
			return err
		}
		// O nome digitado não vai neste e-mail: ainda não se sabe se o endereço é de quem pediu.
		l := x.d.lingua()
		c := correio.Carta{Lingua: l, Assunto: l.Diz("Código para marcar o horário: ", "Code to book your time: ", "Code für Ihre Terminbuchung: ") + p.Titulo,
			Texto: l.Diz("Olá!\n\nUse este código para confirmar o seu horário com ", "Hello!\n\nUse this code to confirm your time with ", "Guten Tag!\n\nBestätigen Sie mit diesem Code Ihren Termin mit ") + p.nome + ":", Codigo: codigo[:4] + " " + codigo[4:],
			Fim: l.Diz("Ele vale por 15 minutos. Se não foi você, é só ignorar este e-mail.", "It is valid for 15 minutes. If it wasn't you, just ignore this e-mail.", "Er gilt 15 Minuten. Wenn Sie das nicht waren, ignorieren Sie diese E-Mail einfach.")}
		_, dom, _ := strings.Cut(p.email, "@")
		c.Tema, c.Site = a.sv().Cfg.TemaEmails, a.sv().Cfg.Site(dom)
		if err := a.sv().Avisos.Enviar(x.email, c); err != nil {
			slog.Warn("mandando o código do agendamento", "erro", err)
			return correio.ErrPedido("não foi possível mandar o código para esse endereço. Confira se está certo")
		}
		return responder(w, map[string]string{"pedido": a.assinar("pedido", x.id), "email": x.email})
	}))
	m.HandleFunc("POST /api/agendar/{marca}/confirmar", publica(func(w http.ResponseWriter, r *http.Request) error {
		var e struct{ Pedido, Codigo string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		p, err := abrir(r)
		if err != nil {
			return err
		}
		x, err := a.lerMarcacao(r.Context(), "pedido", e.Pedido)
		if err != nil {
			return err
		}
		if x.pagina.Int64 != p.ID {
			return errPagina
		}
		// A tentativa conta antes de comparar: pedidos simultâneos não passam do limite.
		res, err := a.Sessoes.BD.ExecContext(r.Context(), `UPDATE marcacoes SET tentativas = tentativas + 1 WHERE id = ? AND estado = 'esperando' AND tentativas < ? AND criada_em > UTC_TIMESTAMP() - INTERVAL 15 MINUTE`, x.id, maxTentativas)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return errCodigo
		}
		var certo []byte
		if err := a.Sessoes.BD.QueryRowContext(r.Context(), `SELECT codigo FROM marcacoes WHERE id = ?`, x.id).Scan(&certo); err != nil {
			return err
		}
		if !hmac.Equal(certo, a.resumoCodigo(x.id, usoMarcar, strings.Join(strings.Fields(e.Codigo), ""))) {
			return errCodigo
		}
		// Gasto uma vez só, mesmo com dois cliques.
		if res, err = a.Sessoes.BD.ExecContext(r.Context(), `UPDATE marcacoes SET estado = 'gravando' WHERE id = ? AND estado = 'esperando'`, x.id); err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return errCodigo
		}
		x.d.Pagina = p.Pagina // a pessoa pode ter mudado algo nesse meio tempo
		x.d.Pagina.Semana = [7][]agenda.Faixa{}
		if err := a.marcar(context.WithoutCancel(r.Context()), p, x); err != nil {
			a.Sessoes.BD.ExecContext(context.WithoutCancel(r.Context()), `UPDATE marcacoes SET estado = 'esperando' WHERE id = ? AND estado = 'gravando'`, x.id)
			return err
		}
		return responder(w, map[string]string{"horario": a.assinar("horario", x.id)})
	}))

	m.HandleFunc("GET /api/horarios/{chave}", publica(func(w http.ResponseWriter, r *http.Request) error {
		x, err := a.lerMarcacao(r.Context(), "horario", r.PathValue("chave"))
		if err != nil {
			return err
		}
		if x.estado == "marcada" {
			if _, g, err := a.naAgenda(r.Context(), x); err == nil && g == nil {
				x.estado = "sumiu"
			} else if err == nil {
				if i, f, err := agenda.Horario(g.Cal); err == nil { // a pessoa pode ter mudado por lá
					x.inicio, x.fim = i, f
				}
			}
			if x.estado == "marcada" && !x.fim.After(time.Now()) {
				x.estado = "passou"
			}
		}
		pg := ""
		if x.pagina.Valid && x.dono.aberta {
			a.Sessoes.BD.QueryRowContext(r.Context(), `SELECT marca FROM paginas_agendamento WHERE id = ? AND ativa`, x.pagina.Int64).Scan(&pg)
		}
		d := x.d.Pagina
		return responder(w, map[string]any{"estado": x.estado, "titulo": d.Titulo, "descricao": d.Descricao, "local": d.Local, "link": d.Link, "minutos": int(x.fim.Sub(x.inicio).Minutes()), "inicio": x.inicio.UTC(), "fim": x.fim.UTC(),
			"fuso": x.d.Fuso, "dono": x.dono.nome, "nome": x.nome, "email": x.email, "pagina": pg})
	}))
	m.HandleFunc("POST /api/horarios/{chave}/remarcar", publica(func(w http.ResponseWriter, r *http.Request) error {
		var e struct{ Inicio time.Time }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		x, err := a.lerMarcacao(r.Context(), "horario", r.PathValue("chave"))
		if err != nil {
			return err
		}
		if x.estado != "marcada" {
			return correio.ErrPedido("este horário já foi cancelado")
		}
		if !a.agendar.porEmail.tentar("r" + strconv.FormatInt(x.id, 10)) {
			return erroStatus{http.StatusTooManyRequests, "muitas mudanças seguidas. Espere um pouco e tente de novo"}
		}
		return ou(w, ok, a.remarcar(context.WithoutCancel(r.Context()), x, e.Inicio.UTC().Truncate(time.Second)))
	}))
	m.HandleFunc("POST /api/horarios/{chave}/cancelar", publica(func(w http.ResponseWriter, r *http.Request) error {
		var e struct{ Motivo string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		x, err := a.lerMarcacao(r.Context(), "horario", r.PathValue("chave"))
		if err != nil {
			return err
		}
		if x.estado != "marcada" {
			return ou(w, ok, nil)
		}
		return ou(w, ok, a.desmarcar(context.WithoutCancel(r.Context()), x, umaLinha(e.Motivo, 500)))
	}))
}
