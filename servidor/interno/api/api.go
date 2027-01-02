// Pacote api atende a interface web.
package api

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"mime"
	"net/http"
	"net/mail"
	"net/url"
	"path"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"hmail/interno/admin"
	"hmail/interno/agenda"
	"hmail/interno/busca"
	"hmail/interno/config"
	"hmail/interno/contatos"
	"hmail/interno/correio"
	"hmail/interno/filtros"
	"hmail/interno/mailcow"
	"hmail/interno/notas"
	"hmail/interno/protecao"
	"hmail/interno/sessao"
)

type API struct {
	deFora         agendasLidas
	agendar        *agendar
	Sessoes        *sessao.Sessoes
	Gerente        *correio.Gerente
	Admin          *admin.Servico
	Protecao       *protecao.Servico
	ProtecaoPainel *protecao.Servico // dos administradores
	Inicial        *config.Config    // o que veio das variáveis de ambiente
	Web            fs.FS
	Versao         string

	servicos atomic.Pointer[Servicos]

	porIP, porConta      *limite // erros de senha ao entrar; o administrador ajusta
	palpites, daSessao   *limite // de códigos, e da senha atual de quem já entrou; sempre ligados
	porPedido, porCodigo *limite // pedidos de código
	porDestino           *limite // códigos para encaminhar, por conta
	segundos, desafios   *limite // códigos da segunda etapa e pedidos de chave de acesso
	recentes             senhasRecentes
	etapas               etapas
}

// Servicos é tudo o que depende dos ajustes; é trocado de uma vez quando o administrador salva.
type Servicos struct {
	Cfg      *config.Config
	Contatos *contatos.Servico
	Agenda   *agenda.Servico
	Filtros  *filtros.Servico
	Mailcow  *mailcow.Cliente // nulo se a API não foi configurada
	Avisos   correio.Avisos
}

func (a *API) sv() *Servicos { return a.servicos.Load() }

// Aplicar põe uma configuração em uso, sem reiniciar.
func (a *API) Aplicar(cfg *config.Config) {
	envio := correio.SMTP{Endereco: cfg.Smtp, Inseguro: cfg.Inseguro}
	s := &Servicos{Cfg: cfg, Contatos: contatos.Novo(cfg.Dav, cfg.DavInseguro), Agenda: agenda.NovoServico(cfg.Dav, cfg.DavInseguro), Filtros: filtros.Novo(cfg.Sieve, cfg.Inseguro),
		Avisos: correio.Avisos{SMTP: envio, Email: cfg.AvisosEmail, Senha: cfg.AvisosSenha, De: cfg.Remetente}}
	if cfg.MailcowURL != "" {
		s.Mailcow = mailcow.Novo(cfg.MailcowURL, cfg.MailcowChave, cfg.Inseguro)
	}
	a.servicos.Store(s)
	a.Gerente.Trocar(correio.Servidor{Endereco: cfg.Imap, Inseguro: cfg.Inseguro}, envio)
}

const cookieNome = "hmail"

type pedido struct {
	s *sessao.Sessao
	c *correio.Conta
}

func (a *API) Rotas() http.Handler {
	a.porIP, a.porConta = novoLimite(0, 15*time.Minute), novoLimite(0, 15*time.Minute)
	quando := func(n func(*config.Config) int) func() int {
		return func() int {
			if c := a.sv().Cfg; !c.SemBloqueio {
				return n(c)
			}
			return 0
		}
	}
	a.porIP.vale = quando(func(c *config.Config) int { return c.ErrosIP })
	a.porConta.vale = quando(func(c *config.Config) int { return c.ErrosConta })
	a.palpites, a.daSessao = novoLimite(20, 15*time.Minute), novoLimite(8, 15*time.Minute)
	m := http.NewServeMux()
	m.HandleFunc("GET /api/saude", func(w http.ResponseWriter, r *http.Request) {
		if err := a.Sessoes.BD.PingContext(r.Context()); err != nil {
			http.Error(w, "banco fora do ar", http.StatusServiceUnavailable)
			return
		}
		w.Write([]byte("ok"))
	})
	m.HandleFunc("GET /api/config", a.config)
	m.HandleFunc("POST /api/login", a.login)
	m.HandleFunc("POST /api/sair", a.logado(a.sair))
	m.HandleFunc("GET /api/eu", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		pref, err := p.c.Preferencias(r.Context())
		if err != nil {
			return err
		}
		if pref.Ferias.Ativa && filtros.Vencida(pref.Ferias, time.Now()) {
			pref.Ferias.Ativa = false // o último dia passou
		}
		// Se o SOGo tiver tomado o lugar do script do Hmail, os filtros voltam a valer aqui.
		go func() {
			a.sv().Filtros.Conferir(p.s.Email, p.s.Senha)
			a.renovarFerias(p)
		}()
		go a.lerSeguranca(p)
		if pref.Nome == "" {
			go a.nomeInicial(p)
		}
		seg, versao := a.emailSeguranca(r.Context(), p.s.ContaID), ""
		a.Sessoes.BD.QueryRowContext(r.Context(), `SELECT versao FROM avatares WHERE conta_id = ?`, p.s.ContaID).Scan(&versao)
		protegida, err := a.Protecao.DuasEtapas(r.Context(), p.s.ContaID)
		if err != nil {
			return err
		}
		encaminha, err := a.encaminhaAgora(r.Context(), p.s.ContaID)
		if err != nil {
			return err
		}
		lembrar, err := a.Protecao.Lembrar(r.Context(), p.s.ContaID)
		if err != nil {
			return err
		}
		return responder(w, map[string]any{"encaminha": encaminha, "duasEtapas": protegida, "lembrarProtecao": lembrar, "email": p.s.Email, "preferencias": pref, "avatar": versao, "seguranca": seg, "trocaSenha": a.sv().Cfg.TrocaSenha(), "recuperaSenha": a.sv().Cfg.RecuperaSenha()})
	}))
	m.HandleFunc("PUT /api/preferencias", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		// Só muda o que veio no pedido.
		e, err := p.c.Preferencias(r.Context())
		if err != nil {
			return err
		}
		// Um remetente novo passa pela conferência em POST /api/remetentes; aqui só sai ou muda de nome.
		meus, ferias := p.c.Enderecos(r.Context()), e.Ferias
		e.Remetentes = slices.Clone(e.Remetentes)
		if err := lerAte(w, r, &e, 6<<20); err != nil {
			return err
		}
		e.Ferias = ferias // só mudam em PUT /api/ferias, junto com o script
		e.Remetentes = slices.DeleteFunc(e.Remetentes, func(x correio.Pessoa) bool { return x.Email == p.s.Email || !slices.Contains(meus, x.Email) })
		return ou(w, e, p.c.GravarPreferencias(r.Context(), e))
	}))
	m.HandleFunc("PUT /api/ferias", a.logado(a.gravarFerias))
	m.HandleFunc("GET /api/ferias/de-fora", a.logado(a.feriasDeFora))
	a.rotasEncaminhar(m)
	a.rotasSOGo(m)
	a.rotasAgenda(m)
	a.rotasNotas(m)
	m.HandleFunc("GET /api/filtros", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := a.sv().Filtros.Listar(p.s.Email, p.s.Senha)
		return ou(w, x, err)
	}))
	m.HandleFunc("GET /api/filtros/conferir", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		return ou(w, map[string]bool{"ok": true}, filtros.ConferirBusca(r.URL.Query().Get("q"), p.s.Email))
	}))
	m.HandleFunc("POST /api/filtros", a.logado(a.gravarFiltro))
	m.HandleFunc("PUT /api/filtros/{id}", a.logado(a.gravarFiltro))
	m.HandleFunc("DELETE /api/filtros/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		return ou(w, map[string]bool{"ok": true}, a.sv().Filtros.Apagar(p.s.Email, p.s.Senha, r.PathValue("id")))
	}))
	m.HandleFunc("GET /api/pastas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := p.c.Pastas(r.Context(), r.URL.Query().Get("individual") == "1")
		return ou(w, x, err)
	}))
	m.HandleFunc("POST /api/marcadores", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			Nome string `json:"nome"`
			Pai  int64  `json:"pai"`
			Cor  string `json:"cor"`
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		id, err := p.c.CriarMarcador(r.Context(), e.Nome, e.Pai, e.Cor)
		return ou(w, map[string]int64{"id": id}, err)
	}))
	m.HandleFunc("PATCH /api/marcadores/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			Cor  *string `json:"cor"`
			Nome *string `json:"nome"`
			correio.Exibicao
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		id := numero(r.PathValue("id"))
		if e.Nome != nil {
			antes, depois, err := p.c.RenomearMarcador(r.Context(), id, *e.Nome)
			if err != nil {
				return err
			}
			if err := a.sv().Filtros.TrocarMarcador(p.s.Email, p.s.Senha, func(n string) string {
				if n == antes || strings.HasPrefix(n, antes+"/") {
					return depois + strings.TrimPrefix(n, antes)
				}
				return n
			}); err != nil {
				return err
			}
		}
		if e.Cor != nil {
			if err := p.c.ColorirMarcador(r.Context(), id, *e.Cor); err != nil {
				return err
			}
		}
		if e.Exibicao != (correio.Exibicao{}) {
			if err := p.c.ExibirMarcador(r.Context(), id, e.Exibicao); err != nil {
				return err
			}
		}
		return responder(w, map[string]bool{"ok": true})
	}))
	m.HandleFunc("DELETE /api/marcadores/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), 3*time.Minute)
		defer cancela()
		nomes, err := p.c.ApagarMarcador(ctx, numero(r.PathValue("id")))
		if err != nil {
			return err
		}
		return ou(w, map[string]bool{"ok": true}, a.sv().Filtros.TrocarMarcador(p.s.Email, p.s.Senha, func(n string) string {
			if slices.Contains(nomes, n) {
				return ""
			}
			return n
		}))
	}))
	m.HandleFunc("GET /api/conversas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		q := r.URL.Query()
		fuso, err := time.LoadLocation(q.Get("fuso"))
		if err != nil {
			fuso = time.UTC
		}
		x, err := p.c.Conversas(r.Context(), correio.Pedido{Visao: q.Get("visao"), Busca: busca.Ler(q.Get("q")),
			Pagina: int(min(numero(q.Get("pagina")), 1e6)), Individual: q.Get("individual") == "1", Fuso: fuso,
			Por: int(min(numero(q.Get("por")), 1e6)), Secao: q.Get("secao"), Fora: strings.Split(q.Get("fora"), ",")})
		return ou(w, x, err)
	}))
	m.HandleFunc("GET /api/sugestoes", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		q := r.URL.Query()
		fuso, err := time.LoadLocation(q.Get("fuso"))
		if err != nil {
			fuso = time.UTC
		}
		x, err := p.c.Sugestoes(r.Context(), correio.Pedido{Busca: busca.Ler(q.Get("q")), Individual: q.Get("individual") == "1", Fuso: fuso})
		return ou(w, x, err)
	}))
	m.HandleFunc("GET /api/pesquisas", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := p.c.Pesquisas(r.Context())
		return ou(w, x, err)
	}))
	pesquisa := func(f func(*correio.Conta, context.Context, string) error) func(http.ResponseWriter, *http.Request, pedido) error {
		return func(w http.ResponseWriter, r *http.Request, p pedido) error {
			var e struct {
				Texto string `json:"texto"`
			}
			if err := ler(w, r, &e); err != nil {
				return err
			}
			return ou(w, map[string]bool{"ok": true}, f(p.c, r.Context(), e.Texto))
		}
	}
	m.HandleFunc("POST /api/pesquisas", a.logado(pesquisa((*correio.Conta).LembrarPesquisa)))
	m.HandleFunc("DELETE /api/pesquisas", a.logado(pesquisa((*correio.Conta).EsquecerPesquisa)))
	m.HandleFunc("GET /api/conversas/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := p.c.Conversa(r.Context(), numero(r.PathValue("id")), r.URL.Query().Get("individual") == "1", r.URL.Query().Get("visao"))
		return ou(w, x, err)
	}))
	m.HandleFunc("POST /api/sincronizar", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		p.c.Sincronizar()
		return responder(w, map[string]bool{"ok": true})
	}))
	m.HandleFunc("POST /api/acoes", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			Conversas  []int64 `json:"conversas"`
			Individual bool    `json:"individual"` // os números são de mensagens, não de conversas
			Acao       string  `json:"acao"`
			Visao      string  `json:"visao"`
			Marcador   int64   `json:"marcador"`
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		// Uma ação começada vai até o fim, mesmo que a pessoa feche a aba.
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), 2*time.Minute)
		defer cancela()
		antes, err := p.c.Agir(ctx, e.Conversas, e.Individual, e.Acao, e.Visao, e.Marcador)
		return ou(w, map[string]any{"ok": true, "antes": antes}, err)
	}))
	m.HandleFunc("POST /api/acoes/desfazer", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			Antes []correio.Antes `json:"antes"`
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), 2*time.Minute)
		defer cancela()
		return ou(w, map[string]bool{"ok": true}, p.c.Desfazer(ctx, e.Antes))
	}))
	m.HandleFunc("POST /api/esvaziar/{visao}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), 5*time.Minute)
		defer cancela()
		n, err := p.c.Esvaziar(ctx, r.PathValue("visao"))
		return ou(w, map[string]int{"excluidas": n}, err)
	}))
	m.HandleFunc("GET /api/mensagens/{id}/corpo", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := p.c.Corpo(r.Context(), numero(r.PathValue("id")))
		return ou(w, x, err)
	}))
	m.HandleFunc("GET /api/mensagens/{id}/partes/{n}", a.logado(a.parte))
	m.HandleFunc("GET /api/mensagens/{id}/anexos.zip", a.logado(a.todosAnexos))
	a.rotasEscrever(m)
	a.rotasPerfil(m)
	a.segundos, a.desafios = novoLimite(10, 15*time.Minute), novoLimite(300, 15*time.Minute)
	a.rotasSeguranca(m)
	a.rotasAdmin(m)
	m.HandleFunc("GET /api/imagem", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		b, tipo, err := baixarImagem(r.Context(), r.URL.Query().Get("u"))
		if err != nil {
			http.Error(w, "imagem indisponível", http.StatusNotFound)
			return nil
		}
		w.Header().Set("Content-Type", tipo)
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		w.Header().Set("Cache-Control", "private, max-age=86400")
		w.Write(b)
		return nil
	}))
	m.HandleFunc("GET /api/eventos", a.logado(a.eventos))
	m.HandleFunc("GET /api/contatos", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		ag, err := a.sv().Contatos.Agenda(p.s.Email, p.s.Senha)
		if err != nil {
			return err
		}
		x, err := ag.Listar(r.Context())
		return ou(w, x, err)
	}))
	m.HandleFunc("GET /api/contatos/outros", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := p.c.Outros(r.Context())
		return ou(w, x, err)
	}))
	m.HandleFunc("DELETE /api/contatos/outros", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct {
			Email string `json:"email"`
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		return ou(w, map[string]bool{"ok": true}, p.c.EsquecerOutro(r.Context(), e.Email))
	}))
	m.HandleFunc("POST /api/contatos", a.logado(a.gravarContato))
	m.HandleFunc("PUT /api/contatos/{id}", a.logado(a.gravarContato))
	m.HandleFunc("DELETE /api/contatos/{id}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		ag, err := a.sv().Contatos.Agenda(p.s.Email, p.s.Senha)
		if err != nil {
			return err
		}
		err = ag.Apagar(r.Context(), r.PathValue("id"))
		go a.renovarFerias(p)
		return ou(w, map[string]bool{"ok": true}, err)
	}))
	m.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) { falhar(w, http.StatusNotFound, "não encontrado") })
	m.HandleFunc("/", a.estaticos)
	return a.protecoes(m)
}

// protecoes aplica os cabeçalhos de segurança e barra pedidos de outros sites.
func (a *API) protecoes(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c := w.Header()
		c.Set("X-Content-Type-Options", "nosniff")
		if strings.HasPrefix(r.URL.Path, "/agendar/") { // quem recebe o link abre; os buscadores não listam
			c.Set("X-Robots-Tag", "noindex")
		}
		c.Set("Referrer-Policy", "no-referrer")
		c.Set("X-Frame-Options", "DENY")
		c.Set("Cross-Origin-Opener-Policy", "same-origin")
		c.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; "+
			"font-src 'self' data:; connect-src 'self'; manifest-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			c.Set("Cache-Control", "no-store")
			r = comIdioma(r)
			// Um site de fora não consegue mandar este cabeçalho sem permissão (CORS).
			if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Header.Get("X-Hmail") != "1" {
				falhar(w, http.StatusForbidden, "pedido recusado")
				return
			}
		}
		h.ServeHTTP(w, r)
	})
}

func (a *API) estaticos(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "método não aceito", http.StatusMethodNotAllowed)
		return
	}
	nome := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if nome == "" {
		nome = "index.html"
	}
	if st, err := fs.Stat(a.Web, nome); err != nil || st.IsDir() {
		if path.Ext(nome) != "" {
			http.NotFound(w, r)
			return
		}
		nome = "index.html"
	}
	if strings.HasPrefix(nome, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else if strings.HasPrefix(nome, "temas/") {
		w.Header().Set("Cache-Control", "public, max-age=604800")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	http.ServeFileFS(w, r, a.Web, nome)
}

func (a *API) config(w http.ResponseWriter, r *http.Request) {
	d, ok := a.sv().Cfg.DominioDoHost(r.Host)
	responder(w, map[string]any{"cadastrado": ok, "dominio": d.Dominio, "nome": d.Nome, "versao": a.Versao, "pronto": a.sv().Cfg.Pronto(), "recuperaSenha": a.sv().Cfg.RecuperaSenha()})
}

func (a *API) ip(r *http.Request) string {
	return a.sv().Cfg.Cliente(r.RemoteAddr, r.Header.Values("X-Forwarded-For"))
}

// RenovarCloudflare mantém em dia a lista de endereços dela, se estiver em uso.
func (a *API) RenovarCloudflare(ctx context.Context) {
	if !a.sv().Cfg.Cloudflare {
		return
	}
	if err := config.RenovarNuvem(ctx); err != nil && !errors.Is(err, context.Canceled) {
		slog.Warn("não deu para conferir a lista de endereços da Cloudflare; vale a última", "erro", err)
	}
}

func (a *API) login(w http.ResponseWriter, r *http.Request) {
	var e struct {
		Usuario string `json:"usuario"`
		Senha   string `json:"senha"`
		Manter  bool   `json:"manter"`
	}
	if err := ler(w, r, &e); err != nil {
		falhar(w, http.StatusBadRequest, err.Error())
		return
	}
	d, ok := a.sv().Cfg.DominioDoHost(r.Host)
	if !ok {
		falhar(w, http.StatusForbidden, "este endereço não está cadastrado no Hmail")
		return
	}
	email, err := d.EnderecoDoUsuario(e.Usuario)
	if err != nil {
		falhar(w, http.StatusBadRequest, err.Error())
		return
	}
	if e.Senha == "" || len(e.Senha) > 512 {
		falhar(w, http.StatusBadRequest, "informe a senha")
		return
	}
	ip := a.ip(r)
	if !a.porIP.tentar(ip) {
		falhar(w, http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos")
		return
	}
	if !a.porConta.tentar(email) {
		a.porIP.perdoar(ip)
		falhar(w, http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos")
		return
	}
	err = a.conferir(email, e.Senha)
	if errors.Is(err, correio.ErrSenha) {
		slog.Warn("login recusado", "ip", ip, "dominio", d.Dominio)
		falhar(w, http.StatusUnauthorized, "usuário ou senha incorretos")
		return
	}
	a.porIP.perdoar(ip)
	a.porConta.perdoar(email)
	if err != nil {
		slog.Error("login", "erro", err)
		falhar(w, http.StatusBadGateway, "o servidor de e-mail não respondeu; tente de novo em instantes")
		return
	}
	id, err := a.contaDoEmail(r.Context(), email)
	if err != nil {
		erroInterno(w, err)
		return
	}
	x := entrada{id, email, e.Senha, e.Manter}
	falta, err := a.segundaEtapa(w, r, x)
	if err == nil && !falta {
		err = a.entrar(w, r, x)
	}
	if err != nil {
		a.responderErro(w, err)
	}
}

func (a *API) sair(w http.ResponseWriter, r *http.Request, p pedido) error {
	if err := a.Sessoes.Encerrar(r.Context(), p.s.ID); err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{Name: cookieNome, Path: "/", MaxAge: -1, HttpOnly: true, Secure: a.sv().Cfg.CookieSeguro, SameSite: http.SameSiteLaxMode})
	return responder(w, map[string]bool{"ok": true})
}

func (a *API) logado(f func(http.ResponseWriter, *http.Request, pedido) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		k, err := r.Cookie(cookieNome)
		if err != nil {
			falhar(w, http.StatusUnauthorized, "entre na sua conta")
			return
		}
		s, err := a.Sessoes.Abrir(r.Context(), k.Value)
		if errors.Is(err, sessao.ErrInvalida) {
			falhar(w, http.StatusUnauthorized, "entre na sua conta")
			return
		} else if err != nil {
			if r.Context().Err() == nil {
				erroInterno(w, err)
			}
			return
		}
		// Uma sessão só vale no endereço do próprio domínio.
		if d, ok := a.sv().Cfg.DominioDoHost(r.Host); !ok || !strings.HasSuffix(s.Email, "@"+d.Dominio) {
			falhar(w, http.StatusUnauthorized, "entre na sua conta")
			return
		}
		err = f(w, r, pedido{s, a.Gerente.Conta(s.ContaID, s.Email, s.Senha)})
		if err != nil && r.Context().Err() == nil {
			a.responderErro(w, err)
		}
	}
}

func (a *API) responderErro(w http.ResponseWriter, err error) {
	var ep correio.ErrPedido
	var es erroStatus
	var ef filtros.ErrPedido
	switch {
	case errors.Is(err, correio.ErrNaoAchada), errors.Is(err, contatos.ErrNaoAchado), errors.Is(err, agenda.ErrNaoAchado), errors.Is(err, notas.ErrNaoAchada):
		falhar(w, http.StatusNotFound, err.Error())
	case errors.As(err, &ef):
		falhar(w, http.StatusBadRequest, ef.Error())
	case errors.As(err, &ep):
		falhar(w, http.StatusBadRequest, ep.Error())
	case errors.As(err, &errConfirmar{}):
		w.Header().Set("X-Confirmar", "1") // a tela pede a senha e repete
		falhar(w, http.StatusForbidden, err.Error())
	case errors.As(err, &es):
		falhar(w, es.status, es.texto)
	default:
		erroInterno(w, err)
	}
}

func (a *API) parte(w http.ResponseWriter, r *http.Request, p pedido) error {
	k, err := p.c.Corpo(r.Context(), numero(r.PathValue("id")))
	if err != nil {
		return err
	}
	n, err := strconv.Atoi(r.PathValue("n"))
	if q := r.URL.Query().Get("nome"); q != "" {
		n = slices.IndexFunc(k.Partes, func(x correio.Parte) bool { return x.Nome == q })
	}
	if err != nil || n < 0 || n >= len(k.Partes) {
		return erroStatus{http.StatusNotFound, "anexo não encontrado"}
	}
	x := &k.Partes[n]
	servirArquivo(w, r, x.Nome, x.Dados())
	return nil
}

// Vídeo e áudio tocam na página; o navegador só os abre com o tipo certo.
var tiposMidia = map[string]string{
	".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/mp4", ".webm": "video/webm",
	".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg", ".wav": "audio/wav", ".flac": "audio/flac",
}

func servirArquivo(w http.ResponseWriter, r *http.Request, nome string, dados []byte) {
	// Só imagens comuns, vídeo e áudio abrem direto; o resto (HTML, SVG, PDF...) sempre é
	// baixado. Quem mostra PDF, Word e planilhas é a interface, que os lê como dados.
	disp, tipo := "attachment", "application/octet-stream"
	det, _, _ := strings.Cut(http.DetectContentType(dados), ";")
	if m := tiposMidia[strings.ToLower(path.Ext(nome))]; m != "" && (det == tipo || det == "application/ogg" || strings.HasPrefix(det, "video/") || strings.HasPrefix(det, "audio/")) {
		det = m
	}
	if tiposImagem[det] || strings.HasPrefix(det, "video/") || strings.HasPrefix(det, "audio/") {
		tipo = det
		if r.URL.Query().Get("baixar") == "" {
			disp = "inline"
		}
	}
	h := w.Header()
	h.Set("Content-Type", tipo)
	h.Set("Content-Disposition", mime.FormatMediaType(disp, map[string]string{"filename": nome}))
	h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	h.Set("Cache-Control", "private, max-age=3600")
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(dados)) // aceita pedidos de um trecho, que o vídeo faz
}

// todosAnexos entrega os anexos da mensagem num arquivo só.
func (a *API) todosAnexos(w http.ResponseWriter, r *http.Request, p pedido) error {
	k, err := p.c.Corpo(r.Context(), numero(r.PathValue("id")))
	if err != nil {
		return err
	}
	h := w.Header()
	h.Set("Content-Type", "application/zip")
	h.Set("Content-Disposition", `attachment; filename="anexos.zip"`)
	z := zip.NewWriter(w)
	usados := map[string]bool{}
	for i := range k.Partes {
		x := &k.Partes[i]
		if x.Embutida {
			continue
		}
		f, err := z.CreateHeader(&zip.FileHeader{Name: nomeLivre(x.Nome, usados), Method: zip.Deflate, Modified: time.Now()})
		if err != nil {
			return err
		}
		if _, err := f.Write(x.Dados()); err != nil {
			return nil // a pessoa cancelou
		}
	}
	z.Close()
	return nil
}

// nomeLivre evita dois arquivos com o mesmo nome: "nota.pdf", "nota (1).pdf".
func nomeLivre(nome string, usados map[string]bool) string {
	if strings.Trim(nome, ". ") == "" {
		nome = "anexo"
	}
	ext := path.Ext(nome)
	base, n := strings.TrimSuffix(nome, ext), nome
	for i := 1; usados[strings.ToLower(n)]; i++ {
		n = fmt.Sprintf("%s (%d)%s", base, i, ext)
	}
	usados[strings.ToLower(n)] = true
	return n
}

// eventos mantém o canal que avisa o navegador das mudanças (SSE).
func (a *API) eventos(w http.ResponseWriter, r *http.Request, p pedido) error {
	rc := http.NewResponseController(w)
	rc.SetWriteDeadline(time.Time{})
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("X-Accel-Buffering", "no")
	ch, parar := p.c.Ouvir()
	defer parar()
	fmt.Fprint(w, "retry: 3000\n\n")
	if err := rc.Flush(); err != nil {
		return nil
	}
	t := time.NewTicker(25 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-r.Context().Done():
			return nil
		case e := <-ch:
			b, _ := json.Marshal(e)
			fmt.Fprintf(w, "data: %s\n\n", b)
			if e.Tipo == "sair" {
				rc.Flush()
				return nil
			}
		case <-t.C:
			// A sessão pode ter sido encerrada em outra aba; e a conta, trocada por queda.
			if _, err := a.Sessoes.Abrir(r.Context(), cookie(r)); errors.Is(err, sessao.ErrInvalida) {
				fmt.Fprint(w, "data: {\"tipo\":\"sair\"}\n\n")
				rc.Flush()
				return nil
			}
			if p.c != a.Gerente.Conta(p.s.ContaID, p.s.Email, p.s.Senha) {
				return nil // o navegador reconecta e pega a conta nova
			}
			fmt.Fprint(w, ": vivo\n\n")
		}
		if rc.Flush() != nil {
			return nil
		}
	}
}

func cookie(r *http.Request) string {
	if k, err := r.Cookie(cookieNome); err == nil {
		return k.Value
	}
	return ""
}

func (a *API) gravarContato(w http.ResponseWriter, r *http.Request, p pedido) error {
	var x contatos.Contato
	if err := ler(w, r, &x); err != nil {
		return err
	}
	x.ID = r.PathValue("id")
	x.Nome = strings.Join(strings.Fields(x.Nome), " ")
	if x.Nome == "" && len(x.Emails) > 0 {
		x.Nome = strings.TrimSpace(x.Emails[0])
	}
	if x.Nome == "" {
		return erroStatus{http.StatusBadRequest, "dê um nome ao contato"}
	}
	for _, e := range x.Emails {
		if e = strings.TrimSpace(e); e != "" {
			if _, err := mail.ParseAddress(e); err != nil {
				return erroStatus{http.StatusBadRequest, "e-mail inválido: " + e}
			}
		}
	}
	if x.Aniversario != "" && !contatos.AniversarioValido(x.Aniversario) {
		return erroStatus{http.StatusBadRequest, "confira a data do aniversário"}
	}
	ag, err := a.sv().Contatos.Agenda(p.s.Email, p.s.Senha)
	if err != nil {
		return err
	}
	id, err := ag.Gravar(r.Context(), x)
	go a.renovarFerias(p)
	return ou(w, map[string]string{"id": id}, err)
}

// gravarFiltro cria ou altera um filtro e, se pedido, aplica às mensagens que já existem.
func (a *API) gravarFiltro(w http.ResponseWriter, r *http.Request, p pedido) error {
	var e struct {
		filtros.Filtro
		Aplicar bool `json:"aplicar"`
	}
	if err := ler(w, r, &e); err != nil {
		return err
	}
	e.ID = r.PathValue("id")
	var acoes []correio.AcaoLote
	if e.Acoes.Marcador != "" {
		id, err := p.c.MarcadorPorNome(r.Context(), e.Acoes.Marcador)
		if err != nil {
			return err
		}
		acoes = append(acoes, correio.AcaoLote{Nome: "marcar", Marcador: id})
	}
	for _, x := range []struct {
		liga bool
		nome string
	}{{e.Acoes.Estrela, "estrela"}, {e.Acoes.Lida, "lida"}, {e.Acoes.Arquivar && !e.Acoes.Excluir, "arquivar"}, {e.Acoes.Excluir, "lixeira"}} {
		if x.liga {
			acoes = append(acoes, correio.AcaoLote{Nome: x.nome})
		}
	}
	if err := a.podeEncaminhar(r.Context(), p, &e.Filtro); err != nil {
		return err
	}
	id, err := a.sv().Filtros.Gravar(p.s.Email, p.s.Senha, e.Filtro)
	if err != nil {
		return err
	}
	if e.Aplicar && len(acoes) > 0 {
		if err := p.c.AplicarEmLote(busca.Ler(e.Busca), acoes); err != nil {
			return erroStatus{http.StatusConflict, "o filtro foi salvo, mas " + err.Error()}
		}
	}
	return responder(w, map[string]string{"id": id})
}

type erroStatus struct {
	status int
	texto  string
}

func (e erroStatus) Error() string { return e.texto }

func ler(w http.ResponseWriter, r *http.Request, v any) error { return lerAte(w, r, v, 1<<20) }

func lerAte(w http.ResponseWriter, r *http.Request, v any, limite int64) error {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, limite))
	if err := d.Decode(v); err != nil {
		return erroStatus{http.StatusBadRequest, "pedido inválido"}
	}
	return nil
}

func numero(s string) int64 { n, _ := strconv.ParseInt(s, 10, 64); return n }

func ou(w http.ResponseWriter, v any, err error) error {
	if err != nil {
		return err
	}
	return responder(w, v)
}

func responder(w http.ResponseWriter, v any) error {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	return json.NewEncoder(w).Encode(v)
}

func falhar(w http.ResponseWriter, status int, texto string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]string{"erro": texto})
}

func erroInterno(w http.ResponseWriter, err error) {
	var ue *url.Error
	if errors.As(err, &ue) {
		err = ue.Err // sem o endereço completo no registro
	}
	slog.Error("pedido falhou", "erro", err)
	falhar(w, http.StatusInternalServerError, "algo deu errado; tente de novo")
}
