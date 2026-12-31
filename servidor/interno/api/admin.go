package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"hmail/interno/admin"
	"hmail/interno/config"
	"hmail/interno/contatos"
	"hmail/interno/correio"
	"hmail/interno/filtros"
	"hmail/interno/mailcow"
)

const cookieAdmin = "hmail_admin"

// ajustesDaTela é o que o painel manda. Um segredo vazio quer dizer "continua o mesmo".
type ajustesDaTela struct {
	config.Ajustes
	Chave string `json:"mailcowChave"`
	Senha string `json:"avisosSenha"`
}

// juntar completa os segredos com os que já estão em uso. Um segredo guardado nunca segue para
// outro endereço: quem muda o destino precisa digitá-lo de novo.
func (e ajustesDaTela) juntar(em config.Ajustes) (config.Ajustes, error) {
	a := e.Ajustes
	if a.MailcowChave = strings.TrimSpace(e.Chave); a.MailcowChave == "" && a.MailcowURL != "" && em.MailcowChave != "" {
		if !mesmoServidor(a.MailcowURL, em.MailcowURL) {
			return a, correio.ErrPedido("o endereço da API mudou; digite a chave de novo")
		}
		a.MailcowChave = em.MailcowChave
	}
	if a.AvisosSenha = e.Senha; a.AvisosSenha == "" && a.AvisosEmail != "" && em.AvisosSenha != "" {
		if !strings.EqualFold(strings.TrimSpace(a.AvisosEmail), em.AvisosEmail) {
			return a, correio.ErrPedido("a caixa de envio mudou; digite a senha dela")
		}
		a.AvisosSenha = em.AvisosSenha
	}
	return a, nil
}

func mesmoServidor(a, b string) bool {
	x, err1 := url.Parse(strings.TrimSpace(a))
	y, err2 := url.Parse(b)
	return err1 == nil && err2 == nil && x.Scheme == y.Scheme && strings.EqualFold(x.Host, y.Host)
}

type fAdmin func(http.ResponseWriter, *http.Request, *admin.Admin) error

func (a *API) soAdmin(f fAdmin) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		k, err := r.Cookie(cookieAdmin)
		if err != nil {
			falhar(w, http.StatusUnauthorized, admin.ErrSessao.Error())
			return
		}
		x, err := a.Admin.Abrir(r.Context(), k.Value)
		if errors.Is(err, admin.ErrSessao) {
			falhar(w, http.StatusUnauthorized, err.Error())
			return
		}
		if err == nil {
			err = f(w, r, x)
		}
		if err != nil && r.Context().Err() == nil {
			a.responderErro(w, err)
		}
	}
}

func (a *API) biscoitoAdmin(valor string, idade int) *http.Cookie {
	return &http.Cookie{Name: cookieAdmin, Value: valor, Path: "/api/admin", MaxAge: idade, HttpOnly: true, Secure: a.sv().Cfg.CookieSeguro, SameSite: http.SameSiteStrictMode}
}

func (a *API) rotasAdmin(m *http.ServeMux) {
	porIP, porNome := novoLimite(10, 15*time.Minute), novoLimite(30, 15*time.Minute)
	// abrir põe no painel quem já provou tudo o que precisava.
	abrir := func(w http.ResponseWriter, r *http.Request, id int64, usuario string) error {
		v, err := a.Admin.Entrar(r.Context(), id, r.UserAgent())
		if err != nil {
			return err
		}
		http.SetCookie(w, a.biscoitoAdmin(v, int(admin.Validade.Seconds())))
		slog.Info("painel: entrada", "admin", usuario, "ip", a.ip(r))
		return responder(w, map[string]string{"usuario": usuario})
	}
	entrar := func(w http.ResponseWriter, r *http.Request, usuario, senha string) error {
		x, err := a.Admin.Conferir(r.Context(), usuario, senha)
		if err != nil {
			return err
		}
		if tem, err := a.ProtecaoPainel.DuasEtapas(r.Context(), x.ID); err != nil {
			return err
		} else if tem {
			if k, err := r.Cookie(cookieConfiancaPainel); err != nil || !a.ProtecaoPainel.Confiavel(r.Context(), x.ID, k.Value) {
				ficha, err := a.etapas.criar("entrada do painel", 10*time.Minute, x)
				return ou(w, map[string]string{"etapa": "codigo", "ficha": ficha, "usuario": x.Usuario}, err)
			}
		}
		return abrir(w, r, x.ID, x.Usuario)
	}
	// aberta atende sem sessão, com limite de tentativas. Só o erro de senha ou código conta.
	aberta := func(f func(http.ResponseWriter, *http.Request, map[string]string) error) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			var e map[string]string
			if err := ler(w, r, &e); err != nil {
				falhar(w, http.StatusBadRequest, err.Error())
				return
			}
			ip, nome := a.ip(r), strings.ToLower(strings.TrimSpace(e["usuario"]))
			if !porIP.tentar(ip) {
				falhar(w, http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos")
				return
			}
			if !porNome.tentar(nome) {
				porIP.perdoar(ip)
				falhar(w, http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos")
				return
			}
			err := f(w, r, e)
			if errors.Is(err, admin.ErrLogin) || errors.Is(err, admin.ErrCodigo) {
				slog.Warn("painel: acesso recusado", "ip", ip)
				falhar(w, http.StatusUnauthorized, err.Error())
				return
			}
			porIP.perdoar(ip)
			porNome.perdoar(nome)
			if err != nil {
				a.responderErro(w, err)
			}
		}
	}
	m.HandleFunc("GET /api/admin/estado", func(w http.ResponseWriter, r *http.Request) {
		falta, err := a.Admin.Falta(r.Context())
		if err != nil {
			erroInterno(w, err)
			return
		}
		usuario, lembrar := "", false
		if k, err := r.Cookie(cookieAdmin); err == nil {
			if x, err := a.Admin.Abrir(r.Context(), k.Value); err == nil {
				usuario = x.Usuario
				if lembrar, err = a.ProtecaoPainel.Lembrar(r.Context(), x.ID); err != nil {
					slog.Error("lendo o lembrete do painel", "erro", err)
				}
			}
		}
		responder(w, map[string]any{"criar": falta, "usuario": usuario, "lembrar": lembrar, "versao": a.Versao, "recupera": a.mandaEmails()})
	})
	m.HandleFunc("POST /api/admin/criar", aberta(func(w http.ResponseWriter, r *http.Request, e map[string]string) error {
		if err := a.Admin.Primeiro(r.Context(), e["codigo"], e["usuario"], e["senha"]); err != nil {
			return err
		}
		return entrar(w, r, e["usuario"], e["senha"])
	}))
	m.HandleFunc("POST /api/admin/entrar", aberta(func(w http.ResponseWriter, r *http.Request, e map[string]string) error {
		return entrar(w, r, e["usuario"], e["senha"])
	}))
	m.HandleFunc("POST /api/admin/entrar/codigo", func(w http.ResponseWriter, r *http.Request) {
		a.semLogin(w, r, func() error {
			var e struct {
				Ficha, Codigo string
				Confiar       bool
			}
			if err := ler(w, r, &e); err != nil {
				return err
			}
			d, ok := a.etapas.ver("entrada do painel", e.Ficha)
			if !ok {
				return erroStatus{http.StatusGone, string(errEntrada)}
			}
			x := d.(*admin.Admin)
			if err := a.conferirSegundo(r, true, x.ID, x.Usuario, e.Codigo); err != nil {
				if es := (erroStatus{}); errors.As(err, &es) && es.status == http.StatusUnauthorized {
					a.etapas.errou(e.Ficha)
				}
				return err
			}
			if _, ok := a.etapas.tirar("entrada do painel", e.Ficha); !ok {
				return erroStatus{http.StatusGone, string(errEntrada)}
			}
			if e.Confiar {
				if err := a.confiar(w, r, true, x.ID); err != nil {
					return err
				}
			}
			return abrir(w, r, x.ID, x.Usuario)
		})
	})
	m.HandleFunc("POST /api/admin/entrar/chave/opcoes", func(w http.ResponseWriter, r *http.Request) {
		a.semLogin(w, r, func() error { return a.pedirChave(w, r, true) })
	})
	m.HandleFunc("POST /api/admin/entrar/chave", func(w http.ResponseWriter, r *http.Request) {
		a.semLogin(w, r, func() error {
			var e struct {
				Ficha    string
				Resposta json.RawMessage
			}
			if err := ler(w, r, &e); err != nil {
				return err
			}
			ip := a.ip(r)
			if !porIP.tentar(ip) {
				return erroStatus{http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos"}
			}
			p, err := a.provarChave(r, true, e.Ficha, e.Resposta)
			if err != nil {
				return err
			}
			porIP.perdoar(ip)
			return abrir(w, r, p.Conta, p.Email)
		})
	})
	// conferirSenha confere de novo a senha de quem já está no painel.
	conferirSenha := func(r *http.Request, x *admin.Admin, senha string) error {
		if !porNome.tentar(x.Usuario) {
			return erroStatus{http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos"}
		}
		_, err := a.Admin.Conferir(r.Context(), x.Usuario, senha)
		if errors.Is(err, admin.ErrLogin) {
			slog.Warn("painel: senha atual recusada", "admin", x.Usuario, "ip", a.ip(r))
			return erroStatus{http.StatusForbidden, "a senha atual não confere"}
		}
		porNome.perdoar(x.Usuario)
		return err
	}
	a.rotasProtecao(m, "/api/admin/protecao", true, func(f fQuem) http.HandlerFunc {
		return a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
			return f(w, r, quem{id: x.ID, usuario: x.Usuario, conta: noPainel(x.Usuario), nome: x.Usuario + " (" + painelNoAplicativo(r.Context()) + ")", emissor: painelNoAplicativo(r.Context()), confirmada: x.Confirmada,
				conferirSenha:  func(s string) error { return conferirSenha(r, x, s) },
				confirmar:      func() error { a.Admin.Confirmar(x); return nil },
				encerrarOutras: func() error { return a.Admin.EncerrarOutras(r.Context(), x) },
				mudou: func(assunto, texto string) {
					if assunto != "" {
						a.avisarAdmin(r.Context(), a.Admin.Email(r.Context(), x.ID), assunto, texto)
						slog.Info("painel: segurança", "admin", x.Usuario, "mudou", assunto)
					}
				}})
		})
	})
	// Quem mexe na segurança dos outros também prova de novo quem é.
	soAdminSeguro := func(f fAdmin) http.HandlerFunc {
		return a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
			if err := recentemente(x.Confirmada); err != nil {
				return err
			}
			return f(w, r, x)
		})
	}
	a.rotasPerfilAdmin(m, soAdminSeguro)
	m.HandleFunc("POST /api/admin/sair", a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		http.SetCookie(w, a.biscoitoAdmin("", -1))
		return ou(w, map[string]bool{"ok": true}, a.Admin.Sair(r.Context(), x))
	}))
	m.HandleFunc("GET /api/admin/ajustes", a.soAdmin(func(w http.ResponseWriter, r *http.Request, _ *admin.Admin) error {
		return responder(w, a.telaAjustes(r.Context()))
	}))
	// Um salvamento por vez, para o que está em uso ser sempre o último gravado.
	var salvando sync.Mutex
	m.HandleFunc("PUT /api/admin/ajustes", a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		salvando.Lock()
		defer salvando.Unlock()
		// Só muda o que veio no pedido.
		em := a.sv().Cfg.Ajustes
		e := ajustesDaTela{Ajustes: em}
		e.Dominios, e.Redes = nil, nil
		if err := ler(w, r, &e); err != nil {
			return err
		}
		if e.Dominios == nil {
			e.Dominios = em.Dominios
		}
		if e.Redes == nil {
			e.Redes = em.Redes
		} else if err := config.ConferirRedes(e.Redes, em.Redes); err != nil {
			return correio.ErrPedido(err.Error())
		}
		aj, err := e.juntar(em)
		if err != nil {
			return err
		}
		if aj.AvisosEmail != em.AvisosEmail && aj.Remetente == em.Remetente {
			aj.Remetente = "" // a permissão era da caixa antiga
		}
		cfg, err := a.sv().Cfg.Com(aj)
		if err != nil {
			return correio.ErrPedido(err.Error())
		}
		if err := a.Admin.Gravar(r.Context(), x.Usuario, cfg.Ajustes); err != nil {
			return err
		}
		a.Aplicar(cfg)
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), 5*time.Second)
		defer cancela()
		a.RenovarCloudflare(ctx)
		slog.Info("painel: ajustes salvos", "admin", x.Usuario)
		return responder(w, a.telaAjustes(r.Context()))
	}))
	// O remetente dos e-mails de recuperação: o Hmail prepara no mailcow tudo o que falta para usá-lo.
	m.HandleFunc("POST /api/admin/remetente", a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		var e struct {
			Email   string
			Mailcow bool   // gravar também na recuperação de senha do mailcow
			Visual  bool   // com a carta do Hmail
			Tema    string // dela
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		salvando.Lock()
		defer salvando.Unlock()
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), time.Minute)
		defer cancela()
		aj := a.sv().Cfg.Ajustes
		if aj.NoMailcow, aj.VisualHmail = e.Mailcow, e.Mailcow && e.Visual; e.Tema != "" {
			aj.TemaEmails = e.Tema
		}
		cfg, err := a.sv().Cfg.Com(aj)
		if err != nil {
			return correio.ErrPedido(err.Error())
		}
		if cfg, err = DefinirRemetente(ctx, cfg, e.Email); err != nil {
			return err
		}
		if err := a.Admin.Gravar(ctx, x.Usuario, cfg.Ajustes); err != nil {
			return err
		}
		a.Aplicar(cfg)
		slog.Info("painel: remetente definido", "admin", x.Usuario, "remetente", cfg.Remetente, "caixa", cfg.AvisosEmail, "no_mailcow", e.Mailcow)
		t := a.telaAjustes(ctx)
		t["semSPF"] = semSPF(ctx, cfg.Remetente)
		return responder(w, t)
	}))
	// Como fica a carta que o mailcow manda, com dados de exemplo.
	m.HandleFunc("GET /api/admin/carta", a.soAdmin(func(w http.ResponseWriter, r *http.Request, _ *admin.Admin) error {
		_, _, html, err := correio.CartaDoMailcow(r.URL.Query().Get("tema"), "", emIngles(r.Context()))
		dom := "empresa.com.br"
		if ds := a.sv().Cfg.Dominios; len(ds) > 0 {
			dom = ds[0].Dominio
		}
		return ou(w, map[string]string{"html": strings.NewReplacer("{{username}}", "maria@"+dom, "{{token_lifetime}}", "15", "{{link}}", "#").Replace(html)}, err)
	}))
	m.HandleFunc("DELETE /api/admin/ajustes", a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		salvando.Lock()
		defer salvando.Unlock()
		if !a.Inicial.Pronto() {
			return correio.ErrPedido("o docker-compose não tem a configuração completa para voltar a ela")
		}
		if err := a.Admin.Descartar(r.Context()); err != nil {
			return err
		}
		a.Aplicar(a.Inicial)
		slog.Info("painel: de volta às variáveis de ambiente", "admin", x.Usuario)
		return responder(w, a.telaAjustes(r.Context()))
	}))
	m.HandleFunc("POST /api/admin/testar", a.soAdmin(func(w http.ResponseWriter, r *http.Request, _ *admin.Admin) error {
		em := a.sv().Cfg.Ajustes
		e := struct {
			ajustesDaTela
			Que  string `json:"que"`
			Para string `json:"para"`
		}{ajustesDaTela: ajustesDaTela{Ajustes: em}}
		e.Dominios, e.Redes = nil, nil
		if err := ler(w, r, &e); err != nil {
			return err
		}
		aj, err := e.juntar(em)
		if err != nil {
			return err
		}
		aj.Dominios = nil
		// Cada teste precisa só da parte dele.
		if e.Que != "api" && e.Que != "avisos" {
			aj.MailcowURL, aj.AvisosEmail = "", ""
		} else if e.Que == "api" {
			aj.AvisosEmail = ""
		} else {
			aj.MailcowURL = ""
		}
		cfg, err := a.sv().Cfg.Com(aj)
		if err != nil {
			return correio.ErrPedido(err.Error())
		}
		cfg.Dominios = a.sv().Cfg.Dominios // o endereço do logotipo da mensagem de teste
		ctx, cancela := context.WithTimeout(r.Context(), 30*time.Second)
		defer cancela()
		t, err := testar(ctx, cfg, e.Que, strings.TrimSpace(e.Para))
		return ou(w, map[string]string{"detalhe": t}, err)
	}))
	m.HandleFunc("GET /api/admin/dominios", a.soAdmin(func(w http.ResponseWriter, r *http.Request, _ *admin.Admin) error {
		mc := a.sv().Mailcow
		if mc == nil {
			return responder(w, []string{})
		}
		ds, err := mc.Dominios(r.Context())
		return ou(w, ds, err)
	}))
	// Como este acesso chegou até aqui, para achar o proxy sem ninguém precisar saber a rede dele.
	m.HandleFunc("GET /api/admin/rede", a.soAdmin(func(w http.ResponseWriter, r *http.Request, _ *admin.Admin) error {
		n, quando := config.Nuvem()
		return responder(w, struct {
			config.Achado
			Faixas     int        `json:"faixas"`
			Conferidas *time.Time `json:"conferidas"`
		}{a.sv().Cfg.Detectar(r.RemoteAddr, r.Header, config.Placas()), n, quando})
	}))
	m.HandleFunc("GET /api/admin/resumo", a.soAdmin(a.resumo))
	m.HandleFunc("GET /api/admin/contas", a.soAdmin(a.contasAdmin))
	m.HandleFunc("DELETE /api/admin/contas/{id}/sessoes", a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		id := numero(r.PathValue("id"))
		slog.Info("painel: conta desconectada", "admin", x.Usuario, "conta", id)
		if err := a.Protecao.EsquecerAparelhos(r.Context(), id); err != nil {
			return err
		}
		return ou(w, map[string]bool{"ok": true}, a.Sessoes.EncerrarDaConta(r.Context(), id))
	}))
	// Desativar a proteção de alguém: de quem perdeu o celular e os códigos, por exemplo.
	oQue := func(r *http.Request) (app, chaves bool, texto string, err error) {
		app, chaves = r.URL.Query().Get("app") == "1", r.URL.Query().Get("chaves") == "1"
		switch {
		case app && chaves:
			texto = "a verificação em duas etapas e as chaves de acesso"
		case app:
			texto = "a verificação em duas etapas"
		case chaves:
			texto = "as chaves de acesso"
		default:
			err = correio.ErrPedido("escolha o que desativar")
		}
		return
	}
	m.HandleFunc("DELETE /api/admin/contas/{id}/protecao", soAdminSeguro(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		app, chaves, texto, err := oQue(r)
		if err != nil {
			return err
		}
		id := numero(r.PathValue("id"))
		var email string
		if a.Sessoes.BD.QueryRowContext(r.Context(), `SELECT email FROM contas WHERE id = ?`, id).Scan(&email) != nil {
			return erroStatus{http.StatusNotFound, "conta não encontrada"}
		}
		if err := a.Protecao.Remover(r.Context(), id, app, chaves); err != nil {
			return err
		}
		slog.Info("painel: proteção de uma conta desativada", "admin", x.Usuario, "conta", id, "tirou", texto)
		a.avisarSeguranca(r.Context(), email, a.emailSeguranca(r.Context(), id), "A proteção da sua conta mudou", "O administrador removeu "+texto+" da conta "+email+". Se quiser, ative de novo em Configurações > Segurança.")
		return responder(w, map[string]bool{"ok": true})
	}))
	m.HandleFunc("DELETE /api/admin/admins/{id}/protecao", soAdminSeguro(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		app, chaves, texto, err := oQue(r)
		if err != nil {
			return err
		}
		id := numero(r.PathValue("id"))
		slog.Info("painel: proteção de um administrador desativada", "admin", x.Usuario, "de", id, "tirou", texto)
		if err := a.ProtecaoPainel.Remover(r.Context(), id, app, chaves); err != nil {
			return err
		}
		if p, err := a.Admin.Perfil(r.Context(), id); err == nil {
			a.avisarAdmin(r.Context(), p.Email, "A proteção da sua conta mudou", "O administrador removeu "+texto+" da conta "+noPainel(p.Usuario)+". Se quiser, ative de novo em Meu perfil.")
		}
		return responder(w, map[string]bool{"ok": true})
	}))
	m.HandleFunc("GET /api/admin/admins", a.soAdmin(func(w http.ResponseWriter, r *http.Request, _ *admin.Admin) error {
		l, err := a.Admin.Listar(r.Context())
		return ou(w, l, err)
	}))
	m.HandleFunc("POST /api/admin/admins", soAdminSeguro(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		var e struct{ Usuario, Senha string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		slog.Info("painel: novo administrador", "admin", x.Usuario, "novo", e.Usuario)
		return ou(w, map[string]bool{"ok": true}, a.Admin.Criar(r.Context(), e.Usuario, e.Senha))
	}))
	m.HandleFunc("DELETE /api/admin/admins/{id}", soAdminSeguro(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		slog.Info("painel: administrador removido", "admin", x.Usuario, "removido", r.PathValue("id"))
		return ou(w, map[string]bool{"ok": true}, a.Admin.Remover(r.Context(), x, numero(r.PathValue("id"))))
	}))
	m.HandleFunc("POST /api/admin/senha", a.soAdmin(func(w http.ResponseWriter, r *http.Request, x *admin.Admin) error {
		var e struct{ Atual, Nova string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		if !porNome.tentar(x.Usuario) {
			return erroStatus{http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos"}
		}
		err := a.Admin.TrocarSenha(r.Context(), x, e.Atual, e.Nova)
		if err == nil {
			porNome.perdoar(x.Usuario)
			a.avisarAdmin(r.Context(), a.Admin.Email(r.Context(), x.ID), "A senha do painel mudou", "A senha da conta "+noPainel(x.Usuario)+" foi trocada. Os outros aparelhos precisam entrar de novo com a senha nova.")
			err = a.ProtecaoPainel.EsquecerAparelhos(r.Context(), x.ID)
		}
		return ou(w, map[string]bool{"ok": true}, err)
	}))
}

// telaAjustes mostra os ajustes em uso, sem os segredos: só se existem.
func (a *API) telaAjustes(ctx context.Context) map[string]any {
	c := a.sv().Cfg.Ajustes
	if c.Dominios == nil {
		c.Dominios = []config.Dominio{}
	}
	quando, quem := a.Admin.Alterado(ctx)
	return map[string]any{"ajustes": c, "temChave": c.MailcowChave != "", "temSenha": c.AvisosSenha != "", "alterado": quando, "por": quem, "temInicial": a.Inicial.Pronto()}
}

func testar(ctx context.Context, c *config.Config, que, para string) (string, error) {
	switch que {
	case "imap":
		return correio.Servidor{Endereco: c.Imap, Inseguro: c.Inseguro}.Testar()
	case "smtp":
		return correio.SMTP{Endereco: c.Smtp, Inseguro: c.Inseguro}.Testar()
	case "sieve":
		return filtros.Novo(c.Sieve, c.Inseguro).Testar()
	case "dav":
		return contatos.Novo(c.Dav, c.DavInseguro).Testar(ctx)
	case "api":
		if c.MailcowURL == "" {
			return "", correio.ErrPedido("informe o endereço da API")
		}
		return mailcow.Novo(c.MailcowURL, c.MailcowChave, c.Inseguro).Testar(ctx)
	case "avisos":
		if c.AvisosEmail == "" {
			return "", correio.ErrPedido("informe a caixa de envio")
		}
		if !strings.Contains(para, "@") || strings.ContainsAny(para, " \r\n<>,") {
			return "", correio.ErrPedido("informe um e-mail para receber o teste")
		}
		av := correio.Avisos{SMTP: correio.SMTP{Endereco: c.Smtp, Inseguro: c.Inseguro}, Email: c.AvisosEmail, Senha: c.AvisosSenha, De: c.Remetente}
		teste := correio.CartaDeTeste(c.TemaEmails, c.Site(""))
		if emIngles(ctx) {
			teste = teste.EmIngles()
		}
		if err := av.Enviar(para, teste); err != nil {
			if errors.Is(err, correio.ErrSenhaEnvio) {
				return "", correio.ErrPedido("o servidor não aceitou a senha da caixa de envio")
			}
			return "", correio.ErrPedido(err.Error())
		}
		return "Mensagem de teste enviada para " + para, nil
	}
	return "", correio.ErrPedido("teste desconhecido")
}

type situacao struct {
	Que     string `json:"que"`
	Ligado  bool   `json:"ligado"`
	Ok      bool   `json:"ok"`
	Detalhe string `json:"detalhe"`
}

// resumo é a primeira tela: números e o estado de cada serviço, conferidos na hora.
func (a *API) resumo(w http.ResponseWriter, r *http.Request, _ *admin.Admin) error {
	c := a.sv().Cfg
	var n struct {
		Contas     int `json:"contas"`
		Hoje       int `json:"hoje"`
		Sessoes    int `json:"sessoes"`
		Programado int `json:"programados"`
	}
	if err := a.Sessoes.BD.QueryRowContext(r.Context(), `SELECT (SELECT COUNT(*) FROM contas),
		(SELECT COUNT(DISTINCT conta_id) FROM sessoes WHERE vista_em > UTC_TIMESTAMP() - INTERVAL 1 DAY),
		(SELECT COUNT(*) FROM sessoes WHERE expira_em > UTC_TIMESTAMP()),
		(SELECT COUNT(*) FROM envios WHERE quando IS NOT NULL AND pendente)`).Scan(&n.Contas, &n.Hoje, &n.Sessoes, &n.Programado); err != nil {
		return err
	}
	ctx, cancela := context.WithTimeout(r.Context(), 12*time.Second)
	defer cancela()
	s := []situacao{{"imap", c.Imap != "", false, ""}, {"smtp", c.Smtp != "", false, ""}, {"sieve", c.Sieve != "", false, ""}, {"dav", c.Dav != "", false, ""}, {"api", c.MailcowURL != "", false, ""}}
	var wg sync.WaitGroup
	for i := range s {
		if s[i].Ligado {
			wg.Go(func() {
				t, err := testar(ctx, c, s[i].Que, "")
				if s[i].Ok, s[i].Detalhe = err == nil, t; err != nil {
					s[i].Detalhe = err.Error()
				}
			})
		}
	}
	wg.Wait()
	return responder(w, map[string]any{"numeros": n, "servicos": s, "dominios": len(c.Dominios), "avisos": c.AvisosEmail != "", "versao": a.Versao,
		"redeCerta": c.Detectar(r.RemoteAddr, r.Header, config.Placas()).Certo})
}

func (a *API) contasAdmin(w http.ResponseWriter, r *http.Request, _ *admin.Admin) error {
	type conta struct {
		ID      int64      `json:"id"`
		Email   string     `json:"email"`
		Nome    string     `json:"nome"`
		Desde   time.Time  `json:"desde"`
		Visto   *time.Time `json:"visto"`
		Sessoes int        `json:"sessoes"`
		Mensag  int        `json:"mensagens"`
		Duas    bool       `json:"duasEtapas"`
		Chaves  int        `json:"chaves"`
	}
	rs, err := a.Sessoes.BD.QueryContext(r.Context(), `SELECT c.id, c.email, c.nome, c.criada_em, s.visto, COALESCE(s.n, 0), (SELECT COUNT(*) FROM mensagens m WHERE m.conta_id = c.id),
		EXISTS (SELECT 1 FROM protecao p WHERE p.conta_id = c.id AND p.totp_desde IS NOT NULL), (SELECT COUNT(*) FROM chaves k WHERE k.conta_id = c.id)
		FROM contas c LEFT JOIN (SELECT conta_id, MAX(vista_em) visto, COUNT(*) n FROM sessoes WHERE expira_em > UTC_TIMESTAMP() GROUP BY conta_id) s ON s.conta_id = c.id ORDER BY s.visto IS NULL, s.visto DESC, c.email LIMIT 1000`)
	if err != nil {
		return err
	}
	defer rs.Close()
	l := []conta{}
	for rs.Next() {
		var c conta
		if err := rs.Scan(&c.ID, &c.Email, &c.Nome, &c.Desde, &c.Visto, &c.Sessoes, &c.Mensag, &c.Duas, &c.Chaves); err != nil {
			return fmt.Errorf("lendo as contas: %w", err)
		}
		l = append(l, c)
	}
	if err := rs.Err(); err != nil {
		return err
	}
	return responder(w, l)
}
