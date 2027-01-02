package api

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"

	"hmail/interno/correio"
	"hmail/interno/filtros"
)

const (
	usoEncaminhar      = "encaminhar" // confirma quem vai receber as cópias
	maxEncaminhamentos = 20
)

const errSemRemetente = "o administrador ainda não definiu o remetente dos e-mails do Hmail, e sem ele o código não pode ser enviado"

// encaminhaAgora diz para onde vai a cópia dos e-mails e desde quando, para o aviso no alto da tela.
func (a *API) encaminhaAgora(ctx context.Context, conta int64) (any, error) {
	var x struct {
		Para  string    `json:"para"`
		Desde time.Time `json:"desde"`
	}
	err := a.Sessoes.BD.QueryRowContext(ctx, `SELECT email, ativo_desde FROM encaminhamentos WHERE conta_id = ? AND ativo_desde IS NOT NULL LIMIT 1`, conta).Scan(&x.Para, &x.Desde)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return x, err
}

func (a *API) confirmados(ctx context.Context, conta int64) ([]string, error) {
	rs, err := a.Sessoes.BD.QueryContext(ctx, `SELECT email FROM encaminhamentos WHERE conta_id = ? ORDER BY email`, conta)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r := []string{}
	for rs.Next() {
		var e string
		if err := rs.Scan(&e); err != nil {
			return nil, err
		}
		r = append(r, e)
	}
	return r, rs.Err()
}

func (a *API) confirmado(ctx context.Context, conta int64, email string) (bool, error) {
	cs, err := a.confirmados(ctx, conta)
	return slices.Contains(cs, email), err
}

// lembrarEncaminhamento acompanha o script: é ele que vale, mesmo que o índice tenha sido refeito.
func (a *API) lembrarEncaminhamento(ctx context.Context, conta int64, x *filtros.Encaminhamento) error {
	para, desde := "", sql.NullTime{}
	if x != nil {
		para, desde = x.Para, sql.NullTime{Time: x.Desde.UTC(), Valid: true}
	}
	if _, err := a.Sessoes.BD.ExecContext(ctx, `UPDATE encaminhamentos SET ativo_desde = NULL WHERE conta_id = ? AND email <> ?`, conta, para); err != nil {
		return err
	}
	_, err := a.Sessoes.BD.ExecContext(ctx, `UPDATE encaminhamentos SET ativo_desde = ? WHERE conta_id = ? AND email = ?`, desde, conta, para)
	return err
}

// podeEncaminhar: um filtro só manda cópias para um endereço confirmado. O que já estava em uso antes
// desta regra continua valendo.
func (a *API) podeEncaminhar(ctx context.Context, p pedido, f *filtros.Filtro) error {
	para := strings.ToLower(strings.TrimSpace(f.Acoes.Encaminhar))
	if para == "" {
		return nil
	}
	if ok, err := a.confirmado(ctx, p.s.ContaID, para); ok || err != nil {
		return err
	}
	if f.ID != "" {
		fs, err := a.sv().Filtros.Listar(p.s.Email, p.s.Senha)
		if err != nil {
			return err
		}
		if slices.ContainsFunc(fs, func(x filtros.Filtro) bool { return x.ID == f.ID && x.Acoes.Encaminhar == para }) {
			return nil
		}
	}
	return correio.ErrPedido("confirme antes este endereço em Configurações > Encaminhamento")
}

func (a *API) estadoEncaminhar(ctx context.Context, p pedido) (any, error) {
	x, err := a.sv().Filtros.LerEncaminhamentos(p.s.Email, p.s.Senha)
	if err != nil {
		return nil, err
	}
	if err := a.lembrarEncaminhamento(ctx, p.s.ContaID, x.Geral); err != nil {
		return nil, err
	}
	cs, err := a.confirmados(ctx, p.s.ContaID)
	if err != nil {
		return nil, err
	}
	var pendente string
	err = a.Sessoes.BD.QueryRowContext(ctx, `SELECT destino FROM codigos WHERE conta_id = ? AND uso = ? AND tentativas < ? AND expira_em > UTC_TIMESTAMP()`, p.s.ContaID, usoEncaminhar, maxTentativas).Scan(&pendente)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	return map[string]any{"atual": x.Geral, "enderecos": cs, "pendente": pendente, "outros": append([]string{}, x.Outros...), "doSOGo": x.DoSOGo, "filtros": append([]string{}, x.Filtros...), "mandaEmails": a.mandaEmails()}, nil
}

func (a *API) avisarEncaminhamento(ctx context.Context, p pedido, para string) {
	slog.Info("encaminhamento ativado", "conta", p.s.ContaID)
	a.avisarSeguranca(ctx, p.s.Email, a.emailSeguranca(ctx, p.s.ContaID), "Sua conta está encaminhando os e-mails",
		"A conta "+p.s.Email+" agora encaminha uma cópia dos e-mails que recebe para "+para+". Para mudar, abra Configurações > Encaminhamento.")
}

func (a *API) rotasEncaminhar(m *http.ServeMux) {
	a.porDestino = novoLimite(10, time.Hour)
	ok := map[string]bool{"ok": true}

	m.HandleFunc("GET /api/encaminhamento", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := a.estadoEncaminhar(r.Context(), p)
		return ou(w, x, err)
	}))
	m.HandleFunc("PUT /api/encaminhamento", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			Ativo, SemSpam bool
			Para, Copia    string
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		antes, err := a.sv().Filtros.LerEncaminhamentos(p.s.Email, p.s.Senha)
		if err != nil {
			return err
		}
		var x *filtros.Encaminhamento
		novo := false
		if e.Ativo {
			x = &filtros.Encaminhamento{Para: strings.ToLower(strings.TrimSpace(e.Para)), Copia: e.Copia, SemSpam: e.SemSpam, Desde: time.Now().UTC().Truncate(time.Second)}
			if novo = antes.Geral == nil || antes.Geral.Para != x.Para; novo {
				if ok, err := a.confirmado(r.Context(), p.s.ContaID, x.Para); err != nil {
					return err
				} else if !ok {
					return correio.ErrPedido("confirme este endereço antes de encaminhar para ele")
				}
			} else {
				x.Desde = antes.Geral.Desde
			}
		}
		if err := a.sv().Filtros.Encaminhar(p.s.Email, p.s.Senha, x); err != nil {
			return err
		}
		if err := a.lembrarEncaminhamento(r.Context(), p.s.ContaID, x); err != nil {
			slog.Error("anotando o encaminhamento", "erro", err)
		}
		if novo {
			a.avisarEncaminhamento(r.Context(), p, x.Para)
		}
		p.c.AvisarPerfil()
		s, err := a.estadoEncaminhar(r.Context(), p)
		return ou(w, s, err)
	}))

	m.HandleFunc("POST /api/encaminhamento/enderecos", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		if !a.mandaEmails() {
			return erroStatus{http.StatusNotImplemented, errSemRemetente}
		}
		var e struct{ Email string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		var err error
		if e.Email, err = emailCompleto(e.Email); err != nil {
			return err
		}
		meus := p.c.Enderecos(r.Context())
		if mc := a.sv().Mailcow; mc != nil {
			as, err := mc.Apelidos(r.Context(), p.s.Email)
			if err != nil {
				slog.Warn("lendo os apelidos", "erro", err)
			}
			meus = append(slices.Clone(meus), as...)
		}
		if contem(meus, e.Email) {
			return erroStatus{http.StatusBadRequest, "este endereço já é seu. Escolha o de outra caixa"}
		}
		cs, err := a.confirmados(r.Context(), p.s.ContaID)
		if err != nil {
			return err
		}
		if slices.Contains(cs, e.Email) {
			return erroStatus{http.StatusConflict, "este endereço já está confirmado"}
		}
		if len(cs) >= maxEncaminhamentos {
			return erroStatus{http.StatusBadRequest, "o limite é de 20 endereços. Remova um antes"}
		}
		// Quem achar o Hmail aberto não consegue desviar os e-mails sem saber a senha.
		if err := recentemente(p.s.Confirmada); err != nil {
			return err
		}
		if !a.porDestino.tentar(p.s.Email) || !a.porCodigo.tentar(usoEncaminhar+e.Email) {
			return erroStatus{http.StatusTooManyRequests, "muitos códigos pedidos; aguarde uma hora"}
		}
		cod, err := a.novoCodigo(r.Context(), p.s.ContaID, usoEncaminhar, e.Email)
		if err != nil {
			return err
		}
		if err := a.enviarCarta(r.Context(), p.s.Email, e.Email, correio.Carta{Assunto: "Código do Hmail: " + cod, Codigo: cod,
			Texto: "Olá!\n\nA conta " + p.s.Email + " quer encaminhar para este endereço uma cópia dos e-mails que recebe. Para autorizar, digite este código no Hmail:",
			Fim:   "Ele vale por 15 minutos. Se você não conhece este pedido, ignore a mensagem: sem o código, nada é encaminhado."}); err != nil {
			a.gastarCodigo(r.Context(), p.s.ContaID, usoEncaminhar)
			slog.Error("mandando o código do encaminhamento", "erro", err)
			return erroStatus{http.StatusBadGateway, "não foi possível mandar o código. Confira se o endereço está certo"}
		}
		return responder(w, ok)
	}))
	m.HandleFunc("POST /api/encaminhamento/enderecos/confirmar", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct{ Codigo string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		destino, err := a.conferirCodigo(r.Context(), p.s.ContaID, usoEncaminhar, e.Codigo)
		if err != nil {
			return err
		}
		if _, err := a.Sessoes.BD.ExecContext(r.Context(), `INSERT IGNORE INTO encaminhamentos (conta_id, email, confirmado_em) VALUES (?, ?, UTC_TIMESTAMP())`, p.s.ContaID, destino); err != nil {
			return err
		}
		a.gastarCodigo(r.Context(), p.s.ContaID, usoEncaminhar)
		return responder(w, map[string]string{"email": destino})
	}))
	m.HandleFunc("DELETE /api/encaminhamento/pendente", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		a.gastarCodigo(r.Context(), p.s.ContaID, usoEncaminhar)
		return responder(w, ok)
	}))
	m.HandleFunc("DELETE /api/encaminhamento/enderecos/{email}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		e := r.PathValue("email")
		x, err := a.sv().Filtros.LerEncaminhamentos(p.s.Email, p.s.Senha)
		if err != nil {
			return err
		}
		if slices.Contains(x.Filtros, e) {
			return erroStatus{http.StatusConflict, "um dos seus filtros encaminha para este endereço. Mude o filtro antes"}
		}
		if x.Geral != nil && x.Geral.Para == e {
			if err := a.sv().Filtros.Encaminhar(p.s.Email, p.s.Senha, nil); err != nil {
				return err
			}
		}
		if _, err := a.Sessoes.BD.ExecContext(r.Context(), `DELETE FROM encaminhamentos WHERE conta_id = ? AND email = ?`, p.s.ContaID, e); err != nil {
			return err
		}
		p.c.AvisarPerfil()
		s, err := a.estadoEncaminhar(r.Context(), p)
		return ou(w, s, err)
	}))
}
