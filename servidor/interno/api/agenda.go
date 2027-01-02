package api

import (
	"context"
	"net/http"
	"strings"
	"time"

	"hmail/interno/agenda"
	"hmail/interno/correio"
	"hmail/interno/lingua"
)

func (a *API) agendaDe(p pedido) (*agenda.Cliente, error) {
	return a.sv().Agenda.Cliente(p.s.Email, p.s.Senha)
}

// eu diz se um endereço é da pessoa: o da conta e os outros com que ela envia.
func eu(r *http.Request, p pedido) agenda.Quem {
	meus := p.c.Enderecos(r.Context())
	return func(e string) bool { return strings.EqualFold(e, p.s.Email) || contem(meus, e) }
}

func fusoDe(r *http.Request) *time.Location {
	if l, err := time.LoadLocation(r.URL.Query().Get("fuso")); err == nil && l.String() != "Local" {
		return l
	}
	return time.UTC
}

// periodo lê ?de= e ?ate= (AAAA-MM-DD, o fim de fora) no fuso da pessoa.
func periodo(r *http.Request, maximo int) (de, ate time.Time, l *time.Location, err error) {
	l = fusoDe(r)
	de, e1 := time.ParseInLocation(time.DateOnly, r.URL.Query().Get("de"), l)
	ate, e2 := time.ParseInLocation(time.DateOnly, r.URL.Query().Get("ate"), l)
	if e1 != nil || e2 != nil || !ate.After(de) || ate.Sub(de) > time.Duration(maximo)*24*time.Hour {
		err = correio.ErrPedido("período inválido")
	}
	return
}

func (a *API) rotasAgenda(m *http.ServeMux) {
	a.rotasConvites(m)
	a.rotasTarefas(m)
	a.rotasAgendar(m)
	a.Gerente.Convites = a.chegaramConvites
	ok := map[string]bool{"ok": true}

	m.HandleFunc("GET /api/agendas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		x, err := c.Agendas(r.Context())
		if err != nil {
			return err
		}
		go a.conferirAgendamentos(context.WithoutCancel(r.Context()), p.c)
		f, err := a.agendasDeFora(r.Context(), p.c.ID)
		return ou(w, append(x, f...), err)
	}))
	gravarAgenda := a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct{ Nome, Cor string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		e.Nome = strings.Join(strings.Fields(e.Nome), " ")
		id := r.PathValue("id")
		if n, ok := numeroDeFora(id); ok {
			err = a.mudarDeFora(r.Context(), p.c.ID, n, e.Nome, e.Cor)
		} else if id == "" {
			id, err = c.CriarAgenda(r.Context(), e.Nome, e.Cor)
		} else {
			err = c.MudarAgenda(r.Context(), id, e.Nome, e.Cor)
		}
		p.c.AvisarAgenda()
		return ou(w, map[string]string{"id": id}, err)
	})
	m.HandleFunc("POST /api/agendas", gravarAgenda)
	m.HandleFunc("POST /api/agendas/de-fora", a.logado(a.assinarAgenda))
	m.HandleFunc("PUT /api/agendas/{id}", gravarAgenda)
	m.HandleFunc("DELETE /api/agendas/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		if n, ok := numeroDeFora(r.PathValue("id")); ok {
			err = a.apagarDeFora(r.Context(), p.c.ID, n)
		} else if a.agendaDosAgendamentos(r.Context(), p.c.ID, r.PathValue("id")) {
			return correio.ErrPedido("esta agenda recebe os horários das suas páginas de agendamento. Desative as páginas antes de excluir")
		} else {
			err = c.ApagarAgenda(r.Context(), r.PathValue("id"))
		}
		p.c.AvisarAgenda()
		return ou(w, ok, err)
	}))

	m.HandleFunc("GET /api/agenda/eventos", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		de, ate, l, err := periodo(r, 400)
		if err != nil {
			return err
		}
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		as := r.URL.Query()["agenda"]
		if len(as) > 100 {
			return correio.ErrPedido("agendas demais")
		}
		as, fora, semLer := a.juntarDeFora(r.Context(), p.c.ID, as, de, ate, l)
		es, falhas, err := c.Eventos(r.Context(), as, de, ate, l, eu(r, p))
		es, falhas = append(es, fora...), append(falhas, semLer...)
		agenda.OrdenarEventos(es)
		return ou(w, map[string]any{"eventos": es, "falhas": falhas}, err)
	}))

	gravar := a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e agenda.Evento
		if err := lerAte(w, r, &e, 1<<20); err != nil {
			return err
		}
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		dono, q := agenda.Dono{Nome: p.c.Nome(r.Context()), Email: p.s.Email}, r.URL.Query()
		var ms []agenda.Mudanca
		if r.Method == http.MethodPost {
			var x agenda.Mudanca
			e.UID = ""
			x, err = c.Criar(r.Context(), e, dono)
			ms = append(ms, x)
		} else {
			ms, err = c.Mudar(r.Context(), r.PathValue("agenda"), r.PathValue("id"), q.Get("instancia"), q.Get("escopo"), e, dono, fusoDe(r), eu(r, p))
		}
		p.c.AvisarAgenda()
		if err != nil {
			return err
		}
		falhas := []string{}
		if q.Get("avisar") == "1" {
			falhas = append(falhas, a.avisarConvidados(r.Context(), p.c, ms, eu(r, p), fusoDe(r), lingua.Do(r.Context()))...)
		}
		return responder(w, map[string]any{"agenda": ms[len(ms)-1].Agenda, "id": ms[len(ms)-1].ID, "naoAvisados": falhas})
	})
	m.HandleFunc("POST /api/agenda/eventos", gravar)
	m.HandleFunc("PUT /api/agenda/eventos/{agenda}/{id}", gravar)
	m.HandleFunc("DELETE /api/agenda/eventos/{agenda}/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		q, quem, falhas := r.URL.Query(), eu(r, p), []string{}
		g, err := c.Abrir(r.Context(), r.PathValue("agenda"), r.PathValue("id"))
		if err != nil {
			return err
		}
		if !agenda.EMeu(g.Cal, quem) {
			err = a.sairDoEvento(r.Context(), p.c, c, g, q.Get("instancia"), q.Get("escopo"), quem, fusoDe(r), lingua.Do(r.Context()))
			p.c.AvisarAgenda()
			return ou(w, map[string]any{"naoAvisados": falhas}, err)
		}
		x, err := c.Excluir(r.Context(), g.Agenda, g.ID, q.Get("instancia"), q.Get("escopo"), fusoDe(r))
		p.c.AvisarAgenda()
		if err == nil && q.Get("avisar") == "1" {
			falhas = append(falhas, a.avisarConvidados(r.Context(), p.c, []agenda.Mudanca{x}, quem, fusoDe(r), lingua.Do(r.Context()))...)
		}
		return ou(w, map[string]any{"naoAvisados": falhas}, err)
	}))
}
