package api

import (
	"cmp"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"hmail/interno/agenda"
	"hmail/interno/correio"
	"hmail/interno/lingua"
)

// avisar manda aos convidados o que mudou. Espera um pouco para poder dizer se algum não foi; o que
// demorar termina sozinho.
func (a *API) avisarConvidados(ctx context.Context, c *correio.Conta, ms []agenda.Mudanca, eu agenda.Quem, fuso *time.Location, l lingua.Lingua) (falhas []string) {
	var es []agenda.Envio
	for _, m := range ms {
		if m.Antes != nil && !agenda.EMeu(m.Antes, eu) {
			continue
		}
		es = append(es, m.Envios(fuso)...)
	}
	if len(es) == 0 {
		return nil
	}
	var mu sync.Mutex
	var g sync.WaitGroup
	respondido, vez := false, make(chan struct{}, 4)
	ctx = context.WithoutCancel(ctx)
	for _, e := range es {
		g.Go(func() {
			vez <- struct{}{}
			defer func() { <-vez }()
			que := agenda.Convida
			if e.Metodo == agenda.Cancela {
				que = agenda.Cancelo
			} else if e.Mudou {
				que = agenda.Muda
			}
			err := a.mandarDeAgenda(ctx, c, &agenda.Convite{Metodo: e.Metodo, Cal: e.Cal}, que, "", correio.Pessoa{Nome: e.Para.Nome, Email: e.Para.Email}, eu, fuso, l)
			if err == nil {
				return
			}
			slog.Warn("um convite não foi enviado", "conta", c.ID, "erro", err)
			mu.Lock()
			defer mu.Unlock()
			if respondido {
				c.ConviteNaoFoi(e.Para.Email)
			} else {
				falhas = append(falhas, e.Para.Email)
			}
		})
	}
	fim := make(chan struct{})
	go func() { g.Wait(); close(fim) }()
	select {
	case <-fim:
	case <-time.After(12 * time.Second):
	}
	mu.Lock()
	defer mu.Unlock()
	respondido = true
	return falhas
}

func (a *API) mandarDeAgenda(ctx context.Context, c *correio.Conta, v *agenda.Convite, que agenda.Que, de string, para correio.Pessoa, eu agenda.Quem, fuso *time.Location, l lingua.Lingua) error {
	e, err := v.Evento(fuso, eu)
	if err != nil {
		return err
	}
	if de == "" {
		de = c.Email
		if o := v.Organizador(); eu(o) {
			de = o
		}
	}
	quem := correio.Pessoa{Nome: c.NomeDe(ctx, de), Email: de}
	assunto, texto, html, err := e.Carta(que, cmp.Or(quem.Nome, quem.Email), fuso, l)
	if err != nil {
		return err
	}
	ics, err := agenda.Bytes(v.Cal)
	if err != nil {
		return err
	}
	return c.MandarDeAgenda(correio.EmailDeAgenda{De: quem, Para: para, Assunto: assunto, Texto: texto, HTML: html, Metodo: v.Metodo, ICS: ics, Automatico: true})
}

// euDe é como eu, mas sem um pedido do navegador.
func euDe(ctx context.Context, c *correio.Conta) agenda.Quem {
	meus := c.Enderecos(ctx)
	return func(e string) bool { return strings.EqualFold(e, c.Email) || contem(meus, e) }
}

// atender grava a resposta a um convite e a leva ao organizador. Quando ele é colega, do mesmo mailcow, quem
// leva é o próprio mailcow, que já põe a resposta na agenda dele; para os de fora, vai um e-mail do Hmail.
func (a *API) atender(ctx context.Context, c *correio.Conta, cli *agenda.Cliente, g *agenda.Guardado, instancia, escopo, resposta string, eu agenda.Quem, fuso *time.Location, l lingua.Lingua) error {
	volta, err := agenda.Atender(g.Cal, instancia, escopo, resposta, eu, agenda.Dono{Nome: c.Nome(ctx), Email: c.Email}, fuso)
	if err != nil {
		return err
	}
	org := agenda.Organizador(g.Cal)
	colega, err := cli.Colega(ctx, org)
	if err != nil {
		return err
	}
	if colega {
		return cli.GravarNativo(ctx, g)
	}
	if err := cli.GravarMudo(ctx, g); err != nil {
		return err
	}
	return a.mandarResposta(ctx, c, volta, resposta, org, eu, fuso, l)
}

func (a *API) mandarResposta(ctx context.Context, c *correio.Conta, volta *agenda.Cal, resposta, org string, eu agenda.Quem, fuso *time.Location, l lingua.Lingua) error {
	v := &agenda.Convite{Metodo: agenda.Responde, Cal: volta}
	de, _, _ := v.QuemResponde()
	if !contem(c.Enderecos(ctx), de) {
		de = c.Email
	}
	if err := a.mandarDeAgenda(ctx, c, v, agenda.Que(resposta), de, correio.Pessoa{Email: org}, eu, fuso, l); err != nil {
		return correio.ErrPedido("sua resposta foi guardada na agenda, mas não chegou ao organizador: " + err.Error())
	}
	return nil
}

// sairDoEvento tira da agenda um evento de outra pessoa. Quem organiza fica sabendo que a pessoa não vai, a não ser
// que o evento já estivesse cancelado ou recusado.
func (a *API) sairDoEvento(ctx context.Context, c *correio.Conta, cli *agenda.Cliente, g *agenda.Guardado, instancia, escopo string, eu agenda.Quem, fuso *time.Location, l lingua.Lingua) error {
	org := agenda.Organizador(g.Cal)
	colega, err := cli.Colega(ctx, org)
	if err != nil {
		return err
	}
	so, minha, cancelado := instancia != "" && escopo == agenda.Esta, agenda.MinhaResposta(g.Cal, instancia, eu, fuso), agenda.Cancelado(g.Cal)
	var volta *agenda.Cal
	if minha != "nao" && !cancelado {
		volta, err = agenda.Atender(agenda.Clonar(g.Cal), instancia, escopo, "nao", eu, agenda.Dono{Nome: c.Nome(ctx), Email: c.Email}, fuso)
		if err != nil {
			volta = nil // não estava na lista: só sai da agenda
		}
	}
	switch {
	case so:
		if err = agenda.Tirar(g.Cal, instancia, fuso); err == nil {
			err = cli.GravarMudo(ctx, g)
		}
	case colega && volta != nil:
		return cli.ApagarNativo(ctx, g)
	default:
		err = cli.ApagarMudo(ctx, g)
	}
	if err != nil || volta == nil {
		return err
	}
	return a.mandarResposta(ctx, c, volta, "nao", org, eu, fuso, l)
}

type conviteAberto struct {
	Metodo    string            `json:"metodo"`
	Evento    agenda.Evento     `json:"evento"`
	Responde  *agenda.Convidado `json:"responde,omitempty"` // numa resposta, quem respondeu
	Agenda    string            `json:"agenda"`             // onde está, se já está na agenda
	ID        string            `json:"id"`
	Resposta  string            `json:"resposta"` // a minha, se fui convidado; "pendente" se falta responder
	Convidado bool              `json:"convidado"`
	Estado    string            `json:"estado"` // novo | na-agenda | antigo | sumiu
	Spam      bool              `json:"spam"`
	guardado  *agenda.Guardado
	convite   *agenda.Convite
	mensagem  *correio.Calendario
}

func (a *API) abrirConvite(ctx context.Context, c *correio.Conta, cli *agenda.Cliente, id int64, eu agenda.Quem, fuso *time.Location) (*conviteAberto, error) {
	m, err := c.Calendario(ctx, id)
	if err != nil || m == nil {
		return nil, err
	}
	v, err := agenda.LerConvite(m.Dados)
	if err != nil {
		slog.Info("um calendário recebido não pôde ser lido", "erro", err)
		return nil, nil
	}
	if v == nil {
		return nil, nil
	}
	e, err := v.Evento(fuso, eu)
	if err != nil {
		return nil, nil
	}
	r := &conviteAberto{Metodo: v.Metodo, Evento: e, Spam: m.Spam, Estado: "novo", convite: v, mensagem: m}
	for _, x := range e.Convidados {
		if !x.Organizador && eu(x.Email) {
			r.Convidado, r.Resposta = true, cmp.Or(string(x.Resposta), "pendente")
		}
	}
	if email, nome, resposta := v.QuemResponde(); resposta != "" {
		if nome == "" && strings.EqualFold(m.De.Email, email) {
			nome = m.De.Nome
		}
		r.Responde = &agenda.Convidado{Nome: nome, Email: email, Resposta: resposta}
	}
	g, err := cli.PorUID(ctx, e.UID)
	if errors.Is(err, agenda.ErrNaoAchado) {
		if v.Metodo == agenda.Cancela {
			r.Estado = "sumiu"
		}
		return r, nil
	}
	if err != nil {
		return nil, err
	}
	r.guardado, r.Agenda, r.ID, r.Estado = g, g.Agenda, g.ID, "na-agenda"
	if x := agenda.MinhaResposta(g.Cal, e.Instancia, eu, fuso); x != "" {
		r.Resposta = x
	}
	if agenda.MaisNovo(g.Cal, v, fuso) {
		r.Estado = "antigo"
	}
	return r, nil
}

func (a *API) rotasConvites(m *http.ServeMux) {
	ok := map[string]bool{"ok": true}
	abrir := func(r *http.Request, p pedido) (*agenda.Cliente, *conviteAberto, error) {
		id, err := idDe(r)
		if err != nil {
			return nil, nil, err
		}
		cli, err := a.agendaDe(p)
		if err != nil {
			return nil, nil, err
		}
		x, err := a.abrirConvite(r.Context(), p.c, cli, id, eu(r, p), fusoDe(r))
		return cli, x, err
	}
	m.HandleFunc("GET /api/mensagens/{id}/convite", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		_, x, err := abrir(r, p)
		return ou(w, x, err)
	}))
	m.HandleFunc("POST /api/mensagens/{id}/convite", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct{ Resposta string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		cli, x, err := abrir(r, p)
		if err != nil {
			return err
		}
		if x == nil || x.Metodo == agenda.Responde || x.Metodo == agenda.Cancela {
			return correio.ErrPedido("esta mensagem não traz um convite")
		}
		if x.Estado == "antigo" {
			return correio.ErrPedido("este convite foi substituído por outro mais novo")
		}
		quem, fuso, ctx := eu(r, p), fusoDe(r), r.Context()
		pref, err := p.c.Preferencias(ctx)
		if err != nil {
			return err
		}
		lembrar := pref.Agenda.Lembretes
		if x.Evento.DiaInteiro {
			lembrar = pref.Agenda.LembretesDia
		}
		g := x.guardado
		if g == nil {
			cal, _ := agenda.Receber(nil, x.convite, lembretesDe(lembrar), quem, fuso)
			g = agenda.ParaGuardar(cal)
		} else if g.Cal, _ = agenda.Receber(g.Cal, x.convite, nil, quem, fuso); e.Resposta == "" {
			return ou(w, ok, nil)
		}
		if e.Resposta == "" || !x.Convidado { // um evento avulso, só para guardar
			err = cli.GravarMudo(ctx, g)
		} else {
			err = a.atender(ctx, p.c, cli, g, x.Evento.Instancia, agenda.Esta, e.Resposta, quem, fuso, lingua.Do(ctx))
		}
		p.c.AvisarAgenda()
		return ou(w, map[string]string{"agenda": g.Agenda, "id": g.ID}, err)
	}))
	m.HandleFunc("POST /api/agenda/eventos/{agenda}/{id}/resposta", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct{ Resposta, Instancia, Escopo string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		cli, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		g, err := cli.Abrir(r.Context(), r.PathValue("agenda"), r.PathValue("id"))
		if err != nil {
			return err
		}
		err = a.atender(r.Context(), p.c, cli, g, e.Instancia, e.Escopo, e.Resposta, eu(r, p), fusoDe(r), lingua.Do(r.Context()))
		p.c.AvisarAgenda()
		return ou(w, ok, err)
	}))
	m.HandleFunc("GET /api/agenda/ocupados", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		de, ate, _, err := periodo(r, 62)
		if err != nil {
			return err
		}
		es := r.URL.Query()["quem"]
		if len(es) > 50 {
			return correio.ErrPedido("pessoas demais de uma vez")
		}
		cli, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		x, err := cli.Ocupados(r.Context(), es, de, ate)
		return ou(w, x, err)
	}))
}

// chegaramConvites cuida dos convites que acabaram de chegar: anota as respostas nos eventos da pessoa,
// acompanha o que os organizadores mudam e, conforme a preferência, põe os convites novos na agenda.
func (a *API) chegaramConvites(c *correio.Conta, mensagens []int64) {
	ctx, parar := context.WithTimeout(context.Background(), 2*time.Minute)
	defer parar()
	cli, err := a.sv().Agenda.Cliente(c.Email, c.Senha())
	if err != nil {
		return
	}
	mudou := false
	for _, id := range mensagens {
		m, err := a.receberConvite(ctx, c, cli, id)
		if err != nil {
			slog.Warn("não foi possível levar um convite à agenda", "conta", c.ID, "erro", err)
		}
		mudou = mudou || m
	}
	if mudou {
		c.AvisarAgenda()
	}
}

func (a *API) receberConvite(ctx context.Context, c *correio.Conta, cli *agenda.Cliente, id int64) (bool, error) {
	quem, fuso := euDe(ctx, c), time.UTC
	x, err := a.abrirConvite(ctx, c, cli, id, quem, fuso)
	if err != nil || x == nil || x.Spam {
		return false, err
	}
	v, g, org := x.convite, x.guardado, x.convite.Organizador()
	if v.Metodo == agenda.Responde {
		if g == nil || !agenda.EMeu(g.Cal, quem) {
			return false, nil
		}
		de := x.mensagem.De.Email
		if r := x.Responde; r != nil && a.veioDe(x.mensagem, r.Email) {
			de = r.Email
		}
		m, err := agenda.AnotarResposta(g.Cal, v, de, fuso)
		if err != nil || !m {
			return false, err
		}
		return true, cli.Gravar(ctx, g)
	}
	// Só quem organiza muda ou cancela, e o que os colegas organizam o próprio mailcow já acompanha.
	if org == "" || quem(org) || !a.veioDe(x.mensagem, org) {
		return false, nil
	}
	if g != nil && (x.Estado == "antigo" || !strings.EqualFold(agenda.Organizador(g.Cal), org)) {
		return false, nil
	}
	if v.Metodo != agenda.Pedido && v.Metodo != agenda.Cancela || (g == nil && (v.Metodo == agenda.Cancela || !x.Convidado)) {
		return false, nil
	}
	if !a.doAgendamento(x.mensagem) {
		if colega, err := cli.Colega(ctx, org); err != nil || colega {
			return false, err
		}
	}
	if v.Metodo == agenda.Cancela {
		if agenda.Desmarcar(g.Cal, v, fuso) {
			return true, cli.ApagarMudo(ctx, g)
		}
		return true, cli.GravarMudo(ctx, g)
	}
	if g != nil {
		cal, m := agenda.Receber(g.Cal, v, nil, quem, fuso)
		if !m {
			return false, nil
		}
		g.Cal = cal
		return true, cli.GravarMudo(ctx, g)
	}
	pref, err := c.Preferencias(ctx)
	if err != nil || pref.Agenda.Convites == "nunca" {
		return false, err
	}
	if pref.Agenda.Convites != "todos" {
		ps, err := c.Destinatarios(ctx, a.contatosDe(ctx, c))
		if err != nil {
			return false, err
		}
		conhece := false
		for _, p := range ps {
			conhece = conhece || strings.EqualFold(p.Email, org)
		}
		if !conhece {
			return false, nil
		}
	}
	lembrar := pref.Agenda.Lembretes
	if x.Evento.DiaInteiro {
		lembrar = pref.Agenda.LembretesDia
	}
	cal, _ := agenda.Receber(nil, v, lembretesDe(lembrar), quem, fuso)
	return true, cli.GravarMudo(ctx, agenda.ParaGuardar(cal))
}

// O serviço de agenda que manda por este endereço, em nome de quem convida ou responde, quando o domínio da
// pessoa não o deixa usar o endereço dela. Ninguém mais consegue se passar por ele: o domínio exige assinatura.
const entregadorDeConvites = "calendar-notification@google.com"

// veioDe diz se quem mandou o e-mail é mesmo a pessoa de que o convite fala.
func (a *API) veioDe(m *correio.Calendario, email string) bool {
	return strings.EqualFold(m.De.Email, email) || a.doAgendamento(m) && contem(m.Outros, strings.ToLower(email)) || strings.EqualFold(m.De.Email, entregadorDeConvites) && contem(m.Outros, strings.ToLower(email))
}

// doAgendamento: a conta dos avisos do Hmail manda, em nome da pessoa, os horários marcados na página dela.
func (a *API) doAgendamento(m *correio.Calendario) bool {
	r := a.sv().Cfg.Remetente
	return r != "" && strings.EqualFold(m.De.Email, r)
}

func (a *API) contatosDe(ctx context.Context, c *correio.Conta) []correio.Pessoa {
	r := []correio.Pessoa{}
	ag, err := a.sv().Contatos.Agenda(c.Email, c.Senha())
	if err != nil {
		return r
	}
	cs, err := ag.Listar(ctx)
	if err != nil {
		slog.Warn("lendo os contatos", "conta", c.ID, "erro", err)
	}
	for _, x := range cs {
		for _, e := range x.Emails {
			r = append(r, correio.Pessoa{Nome: x.Nome, Email: e})
		}
	}
	return r
}

func lembretesDe(ls []correio.LembretePadrao) (r []agenda.Lembrete) {
	for _, l := range ls {
		r = append(r, agenda.Lembrete{Tipo: l.Tipo, Minutos: l.Minutos})
	}
	return
}

func idDe(r *http.Request) (int64, error) {
	n := numero(r.PathValue("id"))
	if n <= 0 {
		return 0, correio.ErrPedido("mensagem inválida")
	}
	return n, nil
}
