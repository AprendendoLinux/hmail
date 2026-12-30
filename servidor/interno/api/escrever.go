package api

import (
	"context"
	"net/http"
	"time"

	"hmail/interno/correio"
)

// rotasEscrever: rascunhos, anexos, envio e o que ajuda a escrever.
func (a *API) rotasEscrever(m *http.ServeMux) {
	m.HandleFunc("POST /api/compor", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			Modo     string `json:"modo"`
			Mensagem int64  `json:"mensagem"`
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		x, err := p.c.Comecar(r.Context(), e.Modo, e.Mensagem)
		return ou(w, x, err)
	}))
	m.HandleFunc("PUT /api/rascunho", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := a.composicao(w, r)
		if err != nil {
			return err
		}
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), 2*time.Minute)
		defer cancela()
		if err := p.c.Salvar(ctx, x); err != nil {
			return err
		}
		return responder(w, map[string]string{"ref": x.Ref, "id": x.ID})
	}))
	m.HandleFunc("DELETE /api/rascunho/{ref}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		return ou(w, map[string]bool{"ok": true}, p.c.Descartar(r.Context(), r.PathValue("ref")))
	}))
	m.HandleFunc("POST /api/enviar", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := a.composicao(w, r)
		if err != nil {
			return err
		}
		pref, err := p.c.Preferencias(r.Context())
		if err != nil {
			return err
		}
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), 2*time.Minute)
		defer cancela()
		envio, err := p.c.Enviar(ctx, x, time.Duration(pref.Desfazer)*time.Second)
		if err != nil {
			return err
		}
		return responder(w, map[string]any{"envio": envio, "ref": x.Ref, "id": x.ID, "segundos": pref.Desfazer})
	}))
	m.HandleFunc("POST /api/enviar/{id}/desfazer", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		return ou(w, map[string]bool{"ok": true}, p.c.Cancelar(r.Context(), r.PathValue("id")))
	}))
	m.HandleFunc("POST /api/programar", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			correio.Composicao
			Quando time.Time `json:"quando"`
		}
		if err := lerAte(w, r, &e, 12<<20); err != nil {
			return err
		}
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), 2*time.Minute)
		defer cancela()
		envio, err := p.c.Programar(ctx, &e.Composicao, e.Quando)
		return ou(w, map[string]string{"envio": envio, "ref": e.Ref, "id": e.ID}, err)
	}))
	m.HandleFunc("POST /api/programados/cancelar", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			Envio    string `json:"envio"`
			Mensagem int64  `json:"mensagem"`
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), time.Minute)
		defer cancela()
		ref, err := p.c.CancelarProgramado(ctx, e.Envio, e.Mensagem)
		return ou(w, map[string]string{"ref": ref}, err)
	}))
	m.HandleFunc("GET /api/localizar", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		q := r.URL.Query()
		id, err := p.c.Localizar(r.Context(), q.Get("id"), q.Get("individual") == "1")
		return ou(w, map[string]int64{"id": id}, err)
	}))
	m.HandleFunc("GET /api/mensagens/{id}/original", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		id := numero(r.PathValue("id"))
		if r.URL.Query().Get("baixar") == "" {
			x, err := p.c.ResumoOriginal(r.Context(), id)
			return ou(w, x, err)
		}
		b, err := p.c.Original(r.Context(), id)
		if err != nil {
			return err
		}
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
		h.Set("Content-Type", "message/rfc822")
		h.Set("Content-Disposition", `attachment; filename="mensagem.eml"`)
		w.Write(b)
		return nil
	}))
	m.HandleFunc("GET /api/falhas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := p.c.Falhas(r.Context())
		return ou(w, x, err)
	}))
	m.HandleFunc("DELETE /api/falhas/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		return ou(w, map[string]bool{"ok": true}, p.c.FalhaVista(r.Context(), r.PathValue("id")))
	}))
	m.HandleFunc("POST /api/anexos", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		// Um arquivo grande numa conexão lenta passa do prazo normal dos pedidos.
		rc := http.NewResponseController(w)
		rc.SetReadDeadline(time.Now().Add(20 * time.Minute))
		rc.SetWriteDeadline(time.Now().Add(20 * time.Minute))
		if r.ContentLength > correio.MaxAnexos {
			return correio.ErrGrande
		}
		q := r.URL.Query()
		x, err := p.c.GuardarAnexo(q.Get("nome"), q.Get("tipo"), http.MaxBytesReader(w, r.Body, correio.MaxAnexos+1))
		return ou(w, x, err)
	}))
	m.HandleFunc("GET /api/anexos/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, b, err := p.c.AbrirAnexo(r.PathValue("id"))
		if err != nil {
			return erroStatus{http.StatusNotFound, "anexo não encontrado"}
		}
		servirArquivo(w, r, x.Nome, b)
		return nil
	}))
	m.HandleFunc("GET /api/pessoas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var cs []correio.Pessoa
		// Sem o SOGo ainda há as pessoas com quem se troca mensagens.
		if ag, err := a.sv().Contatos.Agenda(p.s.Email, p.s.Senha); err == nil {
			ctx, cancela := context.WithTimeout(r.Context(), 5*time.Second)
			defer cancela()
			ls, _ := ag.Listar(ctx)
			for _, k := range ls {
				for _, e := range k.Emails {
					cs = append(cs, correio.Pessoa{Nome: k.Nome, Email: e})
				}
			}
		}
		if r.URL.Query().Get("escrever") == "1" {
			x, err := p.c.Destinatarios(r.Context(), cs)
			return ou(w, x, err)
		}
		x, err := p.c.Pessoas(r.Context(), cs)
		return ou(w, x, err)
	}))
}

func (a *API) composicao(w http.ResponseWriter, r *http.Request) (*correio.Composicao, error) {
	x := &correio.Composicao{}
	if err := lerAte(w, r, x, 12<<20); err != nil {
		return nil, err
	}
	return x, nil
}

func (a *API) nomeInicial(p pedido) {
	ctx, cancela := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancela()
	ag, err := a.sv().Contatos.Agenda(p.s.Email, p.s.Senha)
	if err == nil {
		p.c.NomeInicial(ctx, ag.NomeDaPessoa)
	}
}
