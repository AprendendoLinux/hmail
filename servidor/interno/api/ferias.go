package api

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"hmail/interno/correio"
	"hmail/interno/filtros"
)

// ausencia junta o que o script da resposta automática precisa.
func (a *API) ausencia(ctx context.Context, p pedido, f correio.Ferias) (filtros.Ausencia, error) {
	x := filtros.Ausencia{Ferias: f, Nome: p.c.Nome(ctx), Enderecos: p.c.Enderecos(ctx), Corpo: func() ([]byte, error) {
		return p.c.CorpoMIME(&correio.Composicao{HTML: f.HTML, Texto: f.Texto, Simples: f.Simples})
	}}
	if f.Ativa && f.SoContatos {
		ag, err := a.sv().Contatos.Agenda(p.s.Email, p.s.Senha)
		if err != nil {
			return x, err
		}
		cs, err := ag.Listar(ctx)
		if err != nil {
			return x, err
		}
		for _, k := range cs {
			for _, e := range k.Emails {
				x.Contatos = append(x.Contatos, strings.ToLower(strings.TrimSpace(e)))
			}
		}
	}
	return x, nil
}

func (a *API) gravarFerias(w http.ResponseWriter, r *http.Request, p pedido) error {
	var f correio.Ferias
	if err := lerAte(w, r, &f, 2<<20); err != nil {
		return err
	}
	f.Assunto = strings.Join(strings.Fields(f.Assunto), " ")
	if len(f.Assunto) > 500 {
		return erroStatus{http.StatusBadRequest, "o assunto é longo demais"}
	}
	if len(f.HTML)+len(f.Texto) > 600<<10 {
		return erroStatus{http.StatusBadRequest, "a mensagem está grande demais; use imagens menores"}
	}
	if f.Ativa {
		if err := filtros.ConferirFerias(f, time.Now()); err != nil {
			return err
		}
	}
	pref, err := p.c.Preferencias(r.Context())
	if err != nil {
		return err
	}
	x, err := a.ausencia(r.Context(), p, f)
	if err != nil {
		return err
	}
	// Primeiro o script: a tela só diz que está ligada se o mailcow aceitou.
	if err := a.sv().Filtros.Ausentar(p.s.Email, p.s.Senha, x); err != nil {
		return err
	}
	pref.Ferias = f
	return ou(w, f, p.c.GravarPreferencias(r.Context(), pref))
}

// renovarFerias refaz o script quando mudam os contatos, os endereços ou o nome da pessoa, e o tira
// depois do último dia.
func (a *API) renovarFerias(p pedido) {
	ctx, cancela := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancela()
	pref, err := p.c.Preferencias(ctx)
	if err != nil || !pref.Ferias.Ativa {
		return
	}
	x, err := a.ausencia(ctx, p, pref.Ferias)
	if err == nil {
		err = a.sv().Filtros.Ausentar(p.s.Email, p.s.Senha, x)
	}
	if err != nil {
		slog.Warn("renovando a resposta automática", "erro", err)
	}
}

// feriasDeFora mostra a resposta automática que outro programa, como o SOGo, deixou ligada.
func (a *API) feriasDeFora(w http.ResponseWriter, r *http.Request, p pedido) error {
	f, err := a.sv().Filtros.LerFeriasDeFora(p.s.Email, p.s.Senha)
	return ou(w, f, err)
}
