package api

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"log/slog"
	"mime"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"hmail/interno/config"
	"hmail/interno/correio"
	"hmail/interno/notas"
)

// rotasNotas: as notas e as listas de cada pessoa, com as que outras compartilham com ela.
func (a *API) rotasNotas(m *http.ServeMux) {
	s := &notas.Servico{BD: a.Sessoes.BD}
	ok, convites := map[string]bool{"ok": true}, novoLimite(60, time.Hour)
	// avisar faz as telas abertas de quem vê a nota lerem de novo.
	avisar := func(contas ...int64) {
		for _, c := range contas {
			a.Gerente.AvisarNotasDe(c)
		}
	}
	m.HandleFunc("GET /api/notas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		if err := s.Vencidas(r.Context()); err != nil {
			return err
		}
		ns, err := s.Listar(r.Context(), p.s.ContaID, "")
		if err != nil {
			return err
		}
		ms, err := s.Marcadores(r.Context(), p.s.ContaID)
		return ou(w, map[string]any{"notas": ns, "marcadores": ms}, err)
	}))
	m.HandleFunc("POST /api/notas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			notas.Nota
			CopiaDe    string `json:"copiaDe"`
			DaConversa int64  `json:"daConversa"`
			Individual bool   `json:"individual"`
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		e.Conversa = ""
		if e.DaConversa > 0 {
			var err error
			if e.Conversa, err = p.c.MarcaDaConversa(r.Context(), e.DaConversa, e.Individual); err != nil {
				return err
			}
		}
		n, err := s.Criar(r.Context(), p.s.ContaID, e.Nota, e.CopiaDe)
		if err == nil {
			avisar(p.s.ContaID)
		}
		return ou(w, n, err)
	}))
	m.HandleFunc("PATCH /api/notas/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e notas.Mudanca
		if err := lerAte(w, r, &e, 6<<20); err != nil {
			return err
		}
		n, err := s.Mudar(r.Context(), p.s.ContaID, r.PathValue("id"), e)
		if err == nil {
			avisar(s.DeQuem(r.Context(), n.ID)...)
		}
		return ou(w, n, err)
	}))
	m.HandleFunc("DELETE /api/notas/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		quem := s.DeQuem(r.Context(), r.PathValue("id"))
		err := s.Apagar(r.Context(), p.s.ContaID, r.PathValue("id"))
		if err == nil {
			avisar(quem...)
		}
		return ou(w, ok, err)
	}))
	m.HandleFunc("DELETE /api/notas/lixeira", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		err := s.Esvaziar(r.Context(), p.s.ContaID)
		avisar(p.s.ContaID)
		return ou(w, ok, err)
	}))
	m.HandleFunc("PUT /api/notas/{id}/pessoas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct{ Emails []string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		n, err := s.Abrir(r.Context(), p.s.ContaID, r.PathValue("id"))
		if err != nil {
			return err
		}
		if !n.Minha {
			return correio.ErrPedido("só quem criou a nota escolhe com quem ela é compartilhada")
		}
		var contas []int64
		emails := map[int64]string{}
		for _, x := range e.Emails {
			x = strings.ToLower(strings.TrimSpace(x))
			if x == p.s.Email {
				continue
			}
			ja := slices.ContainsFunc(n.Pessoas, func(y notas.Pessoa) bool { return y.Email == x })
			if !ja && !convites.tentar(p.s.Email) {
				return erroStatus{http.StatusTooManyRequests, "você compartilhou com muitas pessoas em pouco tempo. Espere um pouco"}
			}
			id, err := a.colegaDasNotas(r.Context(), p, x, ja)
			if err != nil {
				return err
			}
			if emails[id] == "" {
				contas, emails[id] = append(contas, id), x
			}
		}
		entraram, todos, err := s.Compartilhar(r.Context(), p.s.ContaID, n.ID, contas)
		if err != nil {
			return err
		}
		avisar(todos...)
		for _, c := range entraram {
			go a.contarDaNota(context.WithoutCancel(r.Context()), p, emails[c], n)
		}
		n, err = s.Abrir(r.Context(), p.s.ContaID, n.ID)
		return ou(w, n, err)
	}))

	m.HandleFunc("POST /api/notas/{id}/imagens", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			Imagem string          `json:"imagem"` // em base64
			Tracos json.RawMessage `json:"tracos"` // de um desenho, para continuar depois
			Troca  string          `json:"troca"`
		}
		if err := lerAte(w, r, &e, 16<<20); err != nil {
			return erroStatus{http.StatusBadRequest, "a imagem é grande demais"}
		}
		b, err := base64.StdEncoding.DecodeString(e.Imagem)
		if err != nil {
			return erroStatus{http.StatusBadRequest, "pedido inválido"}
		}
		n, err := s.PorImagem(r.Context(), p.s.ContaID, r.PathValue("id"), b, e.Tracos, e.Troca)
		if err == nil {
			avisar(s.DeQuem(r.Context(), n.ID)...)
		}
		return ou(w, n, err)
	}))
	m.HandleFunc("DELETE /api/notas/{id}/imagens/{img}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		n, err := s.TirarImagem(r.Context(), p.s.ContaID, r.PathValue("id"), r.PathValue("img"))
		if err == nil {
			avisar(s.DeQuem(r.Context(), n.ID)...)
		}
		return ou(w, n, err)
	}))
	m.HandleFunc("GET /api/notas-imagens/{img}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		b, tipo, err := s.VerImagem(r.Context(), p.s.ContaID, r.PathValue("img"), false)
		if err != nil {
			return err
		}
		h := w.Header()
		h.Set("Content-Type", tipo)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
		h.Set("Cache-Control", "private, max-age=604800")
		w.Write(b)
		return nil
	}))
	m.HandleFunc("GET /api/notas-imagens/{img}/tracos", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		b, _, err := s.VerImagem(r.Context(), p.s.ContaID, r.PathValue("img"), true)
		return ou(w, json.RawMessage(b), err)
	}))

	m.HandleFunc("GET /api/notas/{id}/versoes", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		v, err := s.Versoes(r.Context(), p.s.ContaID, r.PathValue("id"))
		return ou(w, v, err)
	}))
	m.HandleFunc("GET /api/notas/{id}/versoes/{v}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		titulo, t, err := s.TextoDaVersao(r.Context(), p.s.ContaID, r.PathValue("id"), numero(r.PathValue("v")))
		if err != nil {
			return err
		}
		if titulo = strings.TrimSpace(umaLinha(foraDoNome.ReplaceAllString(titulo, " "), 60)); titulo == "" {
			titulo = "nota"
		}
		h := w.Header()
		h.Set("Content-Type", "text/plain; charset=utf-8")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Cache-Control", "no-store")
		h.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": titulo + ".txt"}))
		w.Write([]byte(strings.ReplaceAll(t, "\n", "\r\n") + "\r\n"))
		return nil
	}))

	m.HandleFunc("POST /api/notas-marcadores", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct{ Nome string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		x, err := s.CriarMarcador(r.Context(), p.s.ContaID, e.Nome)
		avisar(p.s.ContaID)
		return ou(w, x, err)
	}))
	m.HandleFunc("PUT /api/notas-marcadores/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct{ Nome string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		err := s.MudarMarcador(r.Context(), p.s.ContaID, numero(r.PathValue("id")), e.Nome)
		avisar(p.s.ContaID)
		return ou(w, ok, err)
	}))
	m.HandleFunc("DELETE /api/notas-marcadores/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		err := s.ApagarMarcador(r.Context(), p.s.ContaID, numero(r.PathValue("id")))
		avisar(p.s.ContaID)
		return ou(w, ok, err)
	}))
}

// LimparNotas apaga o que passou do prazo na lixeira das notas.
func (a *API) LimparNotas(ctx context.Context) {
	if err := (&notas.Servico{BD: a.Sessoes.BD}).Vencidas(ctx); err != nil && ctx.Err() == nil {
		slog.Error("limpando a lixeira das notas", "erro", err)
	}
}

var foraDoNome = regexp.MustCompile(`[\x00-\x1f/\\:*?"<>|]+`)

// colegaDasNotas acha a conta de quem vai ver a nota. Ela precisa ter uma caixa neste mesmo mailcow, num
// domínio que o Hmail atende, e aceitar notas de outras pessoas. Quem já está na nota não é conferido de novo.
func (a *API) colegaDasNotas(ctx context.Context, p pedido, email string, ja bool) (int64, error) {
	if ja {
		return a.contaDoEmail(ctx, email)
	}
	_, dom, _ := strings.Cut(email, "@")
	ruim := correio.ErrPedido("não achei uma caixa " + email + " aqui. Só dá para compartilhar com quem usa este Hmail")
	if !slices.ContainsFunc(a.sv().Cfg.Dominios, func(d config.Dominio) bool { return d.Dominio == dom }) {
		return 0, ruim
	}
	var id int64
	if a.Sessoes.BD.QueryRowContext(ctx, `SELECT id FROM contas WHERE email = ? AND sincronizada_em IS NOT NULL`, email).Scan(&id) != nil {
		// Nunca entrou no Hmail: quem diz se a caixa existe é o mailcow.
		c, err := a.agendaDe(p)
		if err != nil {
			return 0, err
		}
		if colega, err := c.Colega(ctx, email); err != nil {
			return 0, err
		} else if !colega {
			return 0, ruim
		}
		if id, err = a.contaDoEmail(ctx, email); err != nil {
			return 0, err
		}
	}
	pref, err := a.Gerente.PreferenciasDe(ctx, id)
	if err != nil {
		return 0, err
	}
	if !pref.Notas.Compartilhar {
		return 0, correio.ErrPedido(email + " não aceita notas compartilhadas")
	}
	return id, nil
}

// contarDaNota manda um e-mail a quem passou a ver a nota.
func (a *API) contarDaNota(ctx context.Context, p pedido, para string, n *notas.Nota) {
	cfg := a.sv().Cfg
	if !cfg.RecuperaSenha() {
		return // não há remetente dos avisos do Hmail
	}
	_, dom, _ := strings.Cut(para, "@")
	quem := p.s.Email
	if nome := p.c.Nome(ctx); nome != "" {
		quem = umaLinha(nome, 100) + " (" + quem + ")"
	}
	texto := "Olá!\n\n" + quem + " compartilhou uma nota com você."
	if n.Titulo != "" {
		texto += "\n\n“" + umaLinha(n.Titulo, 200) + "”"
	}
	if err := a.enviarCarta(ctx, para, para, correio.Carta{Assunto: umaLinha(quem, 120) + " compartilhou uma nota com você", Texto: texto, Botao: "Abrir a nota", Link: cfg.Site(dom) + "/#notas/nota/" + n.ID,
		Fim: "Vocês dois veem e editam a mesma nota. Para não receber notas de outras pessoas, desative o compartilhamento nas configurações das notas."}); err != nil {
		slog.Error("avisando da nota compartilhada", "erro", err)
	}
}
