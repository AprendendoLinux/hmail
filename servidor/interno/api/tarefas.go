package api

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"time"

	"hmail/interno/agenda"
	"hmail/interno/correio"
)

// minhasAgendas são as da própria pessoa, sem as que ela escondeu.
func minhasAgendas(ctx context.Context, c *agenda.Cliente, ocultas []string) ([]string, error) {
	as, err := c.Agendas(ctx)
	if err != nil {
		return nil, err
	}
	var r []string
	for _, a := range as {
		if !a.Alheia && !slices.Contains(ocultas, a.ID) {
			r = append(r, a.ID)
		}
	}
	return r, nil
}

// lembrete é o aviso de um evento ou de uma tarefa, na hora marcada.
type lembrete struct {
	Chave  string         `json:"chave"`
	Quando time.Time      `json:"quando"`
	Evento *agenda.Evento `json:"evento,omitempty"`
	Tarefa *agenda.Tarefa `json:"tarefa,omitempty"`
	Prazo  bool           `json:"prazo,omitempty"` // é o último dia dela
}

// proximosLembretes devolve os avisos das próximas 25 horas e os que já passaram de eventos que ainda não acabaram.
func proximosLembretes(es []agenda.Evento, ts []agenda.Tarefa, agora time.Time, fuso *time.Location) []lembrete {
	r, fim := []lembrete{}, agora.Add(25*time.Hour)
	for _, e := range es {
		if e.Cancelado || e.Resposta == "nao" {
			continue
		}
		ini, ate := e.Tempos(fuso)
		if e.DiaInteiro { // a meia-noite de quem usa
			ini, ate = time.Date(ini.Year(), ini.Month(), ini.Day(), 0, 0, 0, 0, fuso), time.Date(ate.Year(), ate.Month(), ate.Day(), 0, 0, 0, 0, fuso)
		}
		if !ate.After(agora) {
			continue
		}
		for _, l := range e.Lembretes {
			if q := ini.Add(-time.Duration(l.Minutos) * time.Minute); l.Tipo == "aviso" && q.Before(fim) {
				r = append(r, lembrete{Chave: e.UID + "/" + e.Instancia + "/" + q.UTC().Format(time.RFC3339), Quando: q.UTC(), Evento: &e})
			}
		}
	}
	for _, t := range ts {
		if t.Feita {
			continue
		}
		// Quem não tem hora é lembrado às 9h, e o prazo também, até o dia acabar.
		as9 := func(dia, chave string, prazo bool) {
			if d, err := time.ParseInLocation(time.DateOnly, dia, fuso); err == nil {
				q := time.Date(d.Year(), d.Month(), d.Day(), 9, 0, 0, 0, fuso)
				if q.Before(fim) && agora.Before(d.AddDate(0, 0, 1)) {
					r = append(r, lembrete{Chave: t.ID + "/" + chave + dia, Quando: q.UTC(), Tarefa: &t, Prazo: prazo})
				}
			}
		}
		if q, err := time.Parse(time.RFC3339, t.Vence); err != nil {
			as9(t.Vence, "", false)
		} else if q.Before(fim) && q.After(agora.Add(-12*time.Hour)) {
			r = append(r, lembrete{Chave: t.ID + "/" + t.Vence, Quando: q, Tarefa: &t})
		}
		if t.Prazo != t.Vence {
			as9(t.Prazo, "prazo/", true)
		}
	}
	slices.SortStableFunc(r, func(a, b lembrete) int { return a.Quando.Compare(b.Quando) })
	return r
}

func (a *API) rotasTarefas(m *http.ServeMux) {
	ok := map[string]bool{"ok": true}
	m.HandleFunc("GET /api/agenda/lembretes", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		pref, err := p.c.Preferencias(r.Context())
		if err != nil {
			return err
		}
		as, err := minhasAgendas(r.Context(), c, pref.Agenda.Ocultas)
		if err != nil {
			return err
		}
		agora, l := time.Now(), fusoDe(r)
		es, _, err := c.Eventos(r.Context(), as, agora.Add(-24*time.Hour), agora.AddDate(0, 0, 30), l, eu(r, p))
		if err != nil {
			return err
		}
		ts, err := c.Tarefas(r.Context(), as, l)
		return ou(w, proximosLembretes(es, ts, agora, l), err)
	}))
	m.HandleFunc("GET /api/tarefas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		as, err := minhasAgendas(r.Context(), c, nil)
		if err != nil {
			return err
		}
		ts, err := c.Tarefas(r.Context(), as, fusoDe(r))
		return ou(w, ts, err)
	}))
	// As listas são agendas: as criadas aqui, a principal e qualquer outra em que o celular ou o SOGo pôs tarefas.
	m.HandleFunc("GET /api/tarefas/listas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		as, err := c.Agendas(r.Context())
		return ou(w, slices.DeleteFunc(as, func(x agenda.Agenda) bool { return x.Alheia }), err)
	}))
	gravarLista := a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct{ Nome string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		if e.Nome = strings.Join(strings.Fields(e.Nome), " "); e.Nome == "" || len([]rune(e.Nome)) > 100 {
			return correio.ErrPedido("dê um nome à lista")
		}
		id := r.PathValue("id")
		if id == "" {
			id, err = c.CriarLista(r.Context(), e.Nome)
		} else {
			err = c.MudarLista(r.Context(), id, e.Nome)
		}
		p.c.AvisarAgenda()
		return ou(w, map[string]string{"id": id}, err)
	})
	m.HandleFunc("POST /api/tarefas/listas", gravarLista)
	m.HandleFunc("PUT /api/tarefas/listas/{id}", gravarLista)
	m.HandleFunc("DELETE /api/tarefas/listas/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		err = c.ApagarLista(r.Context(), r.PathValue("id"))
		p.c.AvisarAgenda()
		return ou(w, ok, err)
	}))
	m.HandleFunc("POST /api/tarefas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			agenda.Tarefa
			DaConversa int64 `json:"daConversa"`
			Individual bool  `json:"individual"`
		}
		if err := lerAte(w, r, &e, 256<<10); err != nil {
			return err
		}
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		if e.DaConversa > 0 {
			if e.Conversa, err = p.c.MarcaDaConversa(r.Context(), e.DaConversa, e.Individual); err != nil {
				return err
			}
		}
		t, err := c.CriarTarefa(r.Context(), e.Tarefa)
		p.c.AvisarAgenda()
		return ou(w, t, err)
	}))
	m.HandleFunc("PUT /api/tarefas/{agenda}/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var t agenda.Tarefa
		if err := lerAte(w, r, &t, 256<<10); err != nil {
			return err
		}
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		copia, err := c.MudarTarefa(r.Context(), r.PathValue("agenda"), r.PathValue("id"), t, time.Now().In(fusoDe(r)))
		p.c.AvisarAgenda()
		return ou(w, map[string]any{"copia": copia}, err)
	}))
	m.HandleFunc("DELETE /api/tarefas/{agenda}/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		err = c.ApagarTarefa(r.Context(), r.PathValue("agenda"), r.PathValue("id"), false)
		p.c.AvisarAgenda()
		return ou(w, ok, err)
	}))
	m.HandleFunc("DELETE /api/tarefas/feitas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		c, err := a.agendaDe(p)
		if err != nil {
			return err
		}
		as, err := minhasAgendas(r.Context(), c, nil)
		if err != nil {
			return err
		}
		ts, err := c.Tarefas(r.Context(), as, time.UTC)
		if err != nil {
			return err
		}
		for _, t := range ts {
			if so := r.URL.Query().Get("agenda"); t.Feita && (so == "" || so == t.Agenda) {
				if err = c.ApagarTarefa(r.Context(), t.Agenda, t.ID, true); err != nil {
					break
				}
			}
		}
		p.c.AvisarAgenda()
		return ou(w, ok, err)
	}))
	m.HandleFunc("GET /api/tarefas/conversa/{marca}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		id, err := p.c.ConversaDaMarca(r.Context(), r.PathValue("marca"), r.URL.Query().Get("individual") == "1")
		return ou(w, map[string]int64{"id": id}, err)
	}))
}
