package api

import (
	"log/slog"
	"net/http"
	"strings"
	"time"

	"hmail/interno/correio"
	"hmail/interno/filtros"
)

// traducao junta o que decide quais regras do SOGo podem vir para o Hmail.
func (a *API) traducao(r *http.Request, p pedido) (t filtros.Traducao, fuso string, pref correio.Preferencias, err error) {
	if pref, err = p.c.Preferencias(r.Context()); err != nil {
		return
	}
	fuso = r.URL.Query().Get("fuso")
	z, e := time.LoadLocation(fuso)
	if e != nil || fuso == "" || fuso == "Local" {
		z, fuso = time.UTC, "UTC"
	}
	t = filtros.Traducao{Hoje: time.Now().In(z).Format(time.DateOnly), Lingua: r.URL.Query().Get("lingua"),
		TemFerias:   pref.Ferias.Ativa && !filtros.Vencida(pref.Ferias, time.Now()),
		TextoFerias: strings.TrimSpace(pref.Ferias.Assunto+pref.Ferias.Texto+pref.Ferias.HTML) != ""}
	t.Confirmados, err = a.confirmados(r.Context(), p.s.ContaID)
	return
}

// depoisDoSOGo diz à tela como ficaram a resposta automática e o encaminhamento.
func (a *API) depoisDoSOGo(w http.ResponseWriter, r *http.Request, p pedido) error {
	p.c.AvisarPerfil()
	pref, err := p.c.Preferencias(r.Context())
	if err != nil {
		return err
	}
	e, err := a.encaminhaAgora(r.Context(), p.s.ContaID)
	return ou(w, map[string]any{"ferias": pref.Ferias, "encaminha": e}, err)
}

func (a *API) rotasSOGo(m *http.ServeMux) {
	m.HandleFunc("GET /api/sogo", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		t, _, _, err := a.traducao(r, p)
		if err != nil {
			return err
		}
		rs, veio, err := a.sv().Filtros.LerDoSOGo(p.s.Email, p.s.Senha, t)
		return ou(w, map[string]any{"regras": append([]*filtros.Regra{}, rs...), "veio": veio}, err)
	}))
	m.HandleFunc("POST /api/sogo", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		t, fuso, pref, err := a.traducao(r, p)
		if err != nil {
			return err
		}
		f, x, err := a.sv().Filtros.Trazer(p.s.Email, p.s.Senha, t, func(f correio.Ferias) (filtros.Ausencia, error) {
			f.Fuso = fuso
			return a.ausencia(r.Context(), p, f)
		}, func(nomes []string) error {
			for _, n := range nomes {
				if _, err := p.c.MarcadorPorNome(r.Context(), n); err == nil {
					continue
				}
				// No SOGo, a pasta nasce com a primeira mensagem. Aqui o filtro precisa que ela exista.
				if _, err := p.c.CriarMarcador(r.Context(), n, 0, ""); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
		if f != nil {
			pref.Ferias = *f
			if err := p.c.GravarPreferencias(r.Context(), pref); err != nil {
				return err
			}
		}
		if x != nil {
			if err := a.lembrarEncaminhamento(r.Context(), p.s.ContaID, x); err != nil {
				slog.Error("anotando o encaminhamento", "erro", err)
			}
			a.avisarEncaminhamento(r.Context(), p, x.Para)
		}
		slog.Info("regras trazidas do SOGo", "conta", p.s.ContaID)
		return a.depoisDoSOGo(w, r, p)
	}))
	m.HandleFunc("DELETE /api/sogo", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		ferias, encaminha, err := a.sv().Filtros.Devolver(p.s.Email, p.s.Senha)
		if err != nil {
			return err
		}
		if ferias {
			pref, err := p.c.Preferencias(r.Context())
			if err != nil {
				return err
			}
			pref.Ferias.Ativa = false
			if err := p.c.GravarPreferencias(r.Context(), pref); err != nil {
				return err
			}
		}
		if encaminha {
			if err := a.lembrarEncaminhamento(r.Context(), p.s.ContaID, nil); err != nil {
				return err
			}
		}
		return a.depoisDoSOGo(w, r, p)
	}))
}
