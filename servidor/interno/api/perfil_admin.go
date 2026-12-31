package api

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"hmail/interno/admin"
	"hmail/interno/correio"
)

// O perfil de quem cuida do painel: nome, foto e o e-mail que recupera a senha. Os códigos usam a
// tabela dos administradores (veja tabelaCodigos).
const (
	usoPainelEmail = "painel-email"
	usoPainelSenha = "painel-senha"
	usoPainelLink  = "painel-link"
)

const errLinkPainel = correio.ErrPedido("este link venceu ou já foi usado. Peça outro")

// mandaEmails diz se o Hmail tem por onde mandar os próprios avisos.
func (a *API) mandaEmails() bool { return a.sv().Cfg.AvisosEmail != "" }

// avisarAdmin conta ao administrador, no e-mail de recuperação dele, o que mudou no acesso ao painel.
func (a *API) avisarAdmin(ctx context.Context, email, assunto, texto string) {
	if email == "" || !a.mandaEmails() {
		return
	}
	carta := correio.Carta{Assunto: assunto, Texto: "Olá!\n\n" + texto, Fim: "Se não foi você, troque agora a senha do painel."}
	go func() {
		if err := a.enviarCarta(context.WithoutCancel(ctx), "", email, carta); err != nil {
			slog.Error("mandando o aviso ao administrador", "erro", err)
		}
	}()
}

// noPainel identifica o administrador nos avisos, para ninguém confundir com uma caixa.
func noPainel(usuario string) string { return usuario + " (painel do administrador)" }

func (a *API) rotasPerfilAdmin(m *http.ServeMux, seguro func(fAdmin) http.HandlerFunc) {
	ok := map[string]bool{"ok": true}

	m.HandleFunc("GET /api/admin/perfil", a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		p, err := a.Admin.Perfil(r.Context(), x.ID)
		if err != nil {
			return err
		}
		return responder(w, struct {
			*admin.Admin
			MandaEmails bool `json:"mandaEmails"`
		}{p, a.mandaEmails()})
	}))
	m.HandleFunc("PUT /api/admin/perfil", a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		var e struct{ Nome, Sobrenome string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		for _, n := range []*string{&e.Nome, &e.Sobrenome} {
			if *n = strings.Join(strings.Fields(*n), " "); utf8.RuneCountInString(*n) > 100 {
				return correio.ErrPedido("o nome é longo demais")
			}
		}
		return ou(w, ok, a.Admin.DefinirNome(r.Context(), x.ID, e.Nome, e.Sobrenome))
	}))
	m.HandleFunc("PUT /api/admin/perfil/foto", a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		versao, b, err := lerFoto(w, r)
		if err != nil {
			return err
		}
		return ou(w, map[string]string{"versao": versao}, a.Admin.DefinirFoto(r.Context(), x.ID, versao, b))
	}))
	m.HandleFunc("DELETE /api/admin/perfil/foto", a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		return ou(w, ok, a.Admin.DefinirFoto(r.Context(), x.ID, "", nil))
	}))
	m.HandleFunc("GET /api/admin/fotos/{id}", a.soAdmin(func(w http.ResponseWriter, r *http.Request, _ *admin.Admin) error {
		b, err := a.Admin.Foto(r.Context(), numero(r.PathValue("id")))
		if errors.Is(err, sql.ErrNoRows) || err == nil && len(b) == 0 {
			return erroStatus{http.StatusNotFound, "sem foto"}
		} else if err != nil {
			return err
		}
		mandarFoto(w, b)
		return nil
	}))

	// O e-mail de recuperação só vale depois de confirmado com um código.
	m.HandleFunc("POST /api/admin/perfil/email", seguro(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		if !a.mandaEmails() {
			return erroStatus{http.StatusNotImplemented, "defina antes, em Senhas, o remetente dos e-mails de recuperação"}
		}
		var e struct{ Email string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		var err error
		if e.Email, err = emailCompleto(e.Email); err != nil {
			return err
		}
		if !a.porCodigo.tentar(usoPainelEmail + x.Usuario) {
			return erroStatus{http.StatusTooManyRequests, "muitos códigos pedidos; aguarde uma hora"}
		}
		cod, err := a.novoCodigo(r.Context(), x.ID, usoPainelEmail, e.Email)
		if err != nil {
			return err
		}
		return ou(w, ok, a.enviarCarta(r.Context(), "", e.Email, correio.Carta{Assunto: "Código do Hmail: " + cod, Codigo: cod,
			Texto: "Olá!\n\nVocê está cadastrando este endereço como e-mail de recuperação da conta " + noPainel(x.Usuario) + ". Para confirmar, digite este código no Hmail:",
			Fim:   "Ele vale por 15 minutos. Se não foi você, ignore esta mensagem."}))
	}))
	m.HandleFunc("POST /api/admin/perfil/email/confirmar", a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		var e struct{ Codigo string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		destino, err := a.conferirCodigo(r.Context(), x.ID, usoPainelEmail, e.Codigo)
		if err != nil {
			return err
		}
		return ou(w, map[string]string{"email": destino}, a.trocarEmailAdmin(r.Context(), x, destino))
	}))
	m.HandleFunc("DELETE /api/admin/perfil/email", seguro(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		return ou(w, ok, a.trocarEmailAdmin(r.Context(), x, ""))
	}))

	m.HandleFunc("POST /api/admin/recuperar", a.recuperarAdmin)
	m.HandleFunc("POST /api/admin/recuperar/confirmar", a.recuperarAdminConfirmar)
}

func (a *API) trocarEmailAdmin(ctx context.Context, x *admin.Admin, novo string) error {
	p, err := a.Admin.Perfil(ctx, x.ID)
	if err != nil {
		return err
	}
	if err := a.Admin.DefinirEmail(ctx, x.ID, novo); err != nil {
		return err
	}
	// Um código já mandado ao endereço antigo não serve mais.
	for _, u := range []string{usoPainelEmail, usoPainelSenha, usoPainelLink} {
		a.gastarCodigo(ctx, x.ID, u)
	}
	slog.Info("painel: e-mail de recuperação mudou", "admin", x.Usuario)
	switch {
	case p.Email == novo:
	case novo == "":
		a.avisarAdmin(ctx, p.Email, "O e-mail de recuperação do painel foi removido", "A conta "+noPainel(x.Usuario)+" não tem mais e-mail de recuperação.")
	default:
		a.avisarAdmin(ctx, p.Email, "O e-mail de recuperação do painel mudou", "O e-mail de recuperação da conta "+noPainel(x.Usuario)+" agora é "+disfarcar(novo)+".")
	}
	return nil
}

// enderecoDoPainel é o site do link do e-mail. Vem do cadastro: o que veio no pedido poderia ser
// inventado por quem quer roubar o link.
func (a *API) enderecoDoPainel(host string) string {
	cfg := a.sv().Cfg
	if d, ok := cfg.DominioDoHost(host); ok {
		return cfg.Site(d.Dominio)
	}
	return cfg.Site("")
}

// recuperarAdmin manda um link e um código a cada administrador que cadastrou o endereço.
func (a *API) recuperarAdmin(w http.ResponseWriter, r *http.Request) {
	a.semLogin(w, r, func() error {
		var e struct{ Email string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		if !a.mandaEmails() {
			return erroStatus{http.StatusNotImplemented, "a recuperação de senha não está ligada. Fale com outro administrador"}
		}
		var err error
		if e.Email, err = emailCompleto(e.Email); err != nil {
			return err
		}
		if !a.porPedido.tentar(a.ip(r)) {
			return erroStatus{http.StatusTooManyRequests, "muitos pedidos; aguarde uma hora"}
		}
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), 90*time.Second)
		defer cancela()
		as, err := a.Admin.PorEmail(ctx, e.Email)
		if err != nil {
			return err
		}
		if len(as) == 0 {
			return erroStatus{http.StatusNotFound, "nenhum administrador do painel cadastrou esse endereço"}
		}
		enviadas, falhas := 0, 0
		for _, x := range as[:min(len(as), maxPorPedido)] {
			if !a.porCodigo.tentar(usoPainelSenha + x.Usuario) {
				continue
			}
			if err := a.mandarRecuperacaoAdmin(ctx, a.enderecoDoPainel(r.Host), x); err != nil {
				slog.Error("mandando a recuperação de senha do painel", "erro", err)
				falhas++
				continue
			}
			enviadas++
		}
		switch {
		case enviadas > 0:
			return responder(w, map[string]bool{"ok": true})
		case falhas > 0:
			return erroStatus{http.StatusBadGateway, "não foi possível mandar a mensagem agora. Tente de novo em alguns minutos"}
		}
		return erroStatus{http.StatusTooManyRequests, "já mandamos três mensagens para este endereço. Use a mais recente ou aguarde uma hora"}
	})
}

func (a *API) mandarRecuperacaoAdmin(ctx context.Context, site string, x admin.Admin) error {
	cod, err := a.novoCodigo(ctx, x.ID, usoPainelSenha, x.Email)
	if err != nil {
		return err
	}
	c := correio.Carta{Assunto: "Crie uma senha nova para o painel do Hmail", Codigo: cod,
		Texto: "Olá!\n\nRecebemos um pedido para criar uma senha nova para a conta " + noPainel(x.Usuario) + ".",
		Fim:   "O link e o código valem por 15 minutos e só podem ser usados uma vez.\n\nSe não foi você, ignore esta mensagem: a senha continua a mesma. Ninguém da equipe vai pedir esse código."}
	if site != "" {
		b := make([]byte, 32)
		rand.Read(b)
		token := base64.RawURLEncoding.EncodeToString(b)
		if err := a.guardarCodigo(ctx, x.ID, usoPainelLink, x.Email, token); err != nil {
			return err
		}
		c.Botao, c.Link = "Criar senha nova", fmt.Sprintf("%s/admin#redefinir/%d.%s", site, x.ID, token)
	}
	return a.enviarCarta(ctx, "", x.Email, c)
}

func (a *API) recuperarAdminConfirmar(w http.ResponseWriter, r *http.Request) {
	a.semLogin(w, r, func() error {
		// Sem senha nova, o link só diz de quem ele é.
		var e struct{ Link, Email, Codigo, Nova string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		if e.Link == "" || e.Nova != "" {
			if err := admin.SenhaAceita(e.Nova); err != nil {
				return err
			}
		}
		ip := a.ip(r)
		if !a.palpites.tentar(ip) {
			return erroStatus{http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos"}
		}
		x, err := a.adminDaProva(r.Context(), e.Link, strings.ToLower(strings.TrimSpace(e.Email)), e.Codigo)
		if err != nil {
			slog.Warn("painel: recuperação de senha recusada", "ip", ip)
			return err
		}
		a.palpites.perdoar(ip)
		if e.Nova == "" {
			return responder(w, map[string]string{"email": x.Usuario})
		}
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), time.Minute)
		defer cancela()
		if err := a.Admin.DefinirSenha(ctx, x.ID, e.Nova); err != nil {
			return err
		}
		a.gastarCodigo(ctx, x.ID, usoPainelSenha)
		a.gastarCodigo(ctx, x.ID, usoPainelLink)
		if err := a.ProtecaoPainel.EsquecerAparelhos(ctx, x.ID); err != nil {
			slog.Error("esquecendo os aparelhos de confiança", "erro", err)
		}
		slog.Info("painel: senha recuperada pelo e-mail", "admin", x.Usuario, "ip", ip)
		a.avisarAdmin(ctx, x.Email, "A senha do painel mudou", "Uma senha nova foi criada para a conta "+noPainel(x.Usuario)+", a partir do e-mail de recuperação. Todos os aparelhos precisam entrar de novo.")
		return responder(w, map[string]string{"email": x.Usuario})
	})
}

// adminDaProva acha de quem é o link ou o código. Só vale para o endereço que ainda é o dele.
func (a *API) adminDaProva(ctx context.Context, link, email, codigo string) (*admin.Admin, error) {
	if link != "" {
		n, token, _ := strings.Cut(link, ".")
		x, err := a.Admin.Perfil(ctx, numero(n))
		if errors.Is(err, sql.ErrNoRows) {
			return nil, errLinkPainel
		} else if err != nil {
			return nil, err
		}
		if !a.codigoConfere(ctx, x.ID, usoPainelLink, token, x.Email) {
			return nil, errLinkPainel
		}
		return x, nil
	}
	as, err := a.Admin.PorEmail(ctx, email)
	if err != nil {
		return nil, err
	}
	for _, x := range as {
		if destino, err := a.conferirCodigo(ctx, x.ID, usoPainelSenha, codigo); err == nil && destino == email {
			return &x, nil
		}
	}
	return nil, errCodigo
}
