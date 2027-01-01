package api

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"

	"hmail/interno/correio"
	"hmail/interno/protecao"
	"hmail/interno/sessao"
)

const (
	cookieConfianca       = "hmail_aparelho"
	cookieConfiancaPainel = "hmail_admin_aparelho"
	// Mexer na segurança pede que a pessoa tenha provado quem é há pouco: uma sessão esquecida
	// aberta não basta para tirar a proteção da conta.
	recente = 15 * time.Minute
)

// --- Etapas em andamento ----------------------------------------------------------

// etapas guarda, na memória, o que está entre um passo e outro: a senha já conferida que espera o
// código, o desafio de uma chave. Reiniciar o servidor só faz recomeçar.
type etapas struct {
	mu sync.Mutex
	m  map[string]*etapa
}

type etapa struct {
	tipo  string
	ate   time.Time
	erros int
	dados any
}

const maxEtapas = 20000

func (e *etapas) criar(tipo string, validade time.Duration, dados any) (string, error) {
	b := make([]byte, 24)
	rand.Read(b)
	k := base64.RawURLEncoding.EncodeToString(b)
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.m == nil {
		e.m = map[string]*etapa{}
	}
	if len(e.m) >= maxEtapas {
		for x, y := range e.m {
			if time.Now().After(y.ate) {
				delete(e.m, x)
			}
		}
		// Desafios de chaves não custam uma senha certa: são os primeiros a sair.
		for x, y := range e.m {
			if len(e.m) < maxEtapas {
				break
			}
			if strings.HasPrefix(y.tipo, "chave") {
				delete(e.m, x)
			}
		}
		if len(e.m) >= maxEtapas {
			return "", erroStatus{http.StatusServiceUnavailable, "muitos acessos ao mesmo tempo; tente de novo em instantes"}
		}
	}
	e.m[k] = &etapa{tipo: tipo, ate: time.Now().Add(validade), dados: dados}
	return k, nil
}

func (e *etapas) ver(tipo, k string) (any, bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	x := e.m[k]
	if x == nil || x.tipo != tipo {
		return nil, false
	}
	if time.Now().After(x.ate) {
		delete(e.m, k)
		return nil, false
	}
	return x.dados, true
}

// tirar devolve e gasta: um desafio respondido não serve de novo.
func (e *etapas) tirar(tipo, k string) (any, bool) {
	d, ok := e.ver(tipo, k)
	if ok {
		e.mu.Lock()
		defer e.mu.Unlock()
		if _, ainda := e.m[k]; !ainda {
			return nil, false // outro pedido chegou antes
		}
		delete(e.m, k)
	}
	return d, ok
}

// errou conta um erro; no quinto, a etapa acaba.
func (e *etapas) errou(k string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if x := e.m[k]; x != nil {
		if x.erros++; x.erros >= maxTentativas {
			delete(e.m, k)
		}
	}
}

func (e *etapas) limpar() {
	e.mu.Lock()
	defer e.mu.Unlock()
	for k, x := range e.m {
		if time.Now().After(x.ate) {
			delete(e.m, k)
		}
	}
}

// LimparEtapas esquece as senhas de quem desistiu no meio da entrada.
func (a *API) LimparEtapas() { a.etapas.limpar() }

// --- Entrada ------------------------------------------------------------------------

type entrada struct {
	conta        int64
	email, senha string
	manter       bool
}

const errEntrada = correio.ErrPedido("o tempo para digitar o código acabou. Entre de novo com a sua senha")

// segundaEtapa diz se ainda falta o código, e já responde ao pedido se faltar.
func (a *API) segundaEtapa(w http.ResponseWriter, r *http.Request, e entrada) (falta bool, err error) {
	tem, err := a.Protecao.DuasEtapas(r.Context(), e.conta)
	if err != nil || !tem {
		return false, err
	}
	if k, err := r.Cookie(cookieConfianca); err == nil && a.Protecao.Confiavel(r.Context(), e.conta, k.Value) {
		return false, nil
	}
	ficha, err := a.etapas.criar("entrada", 10*time.Minute, e)
	if err != nil {
		return true, err
	}
	return true, responder(w, map[string]any{"etapa": "codigo", "ficha": ficha, "email": e.email})
}

// entrar abre a sessão de quem já provou tudo o que precisava.
func (a *API) entrar(w http.ResponseWriter, r *http.Request, e entrada) error {
	val := sessao.ValidadeDia
	if e.manter {
		val = sessao.Validade
	}
	token, err := a.Sessoes.Criar(r.Context(), e.conta, e.senha, r.UserAgent(), val)
	if err != nil {
		return err
	}
	k := &http.Cookie{Name: cookieNome, Value: token, Path: "/", HttpOnly: true, Secure: a.sv().Cfg.CookieSeguro, SameSite: http.SameSiteLaxMode}
	if e.manter {
		k.MaxAge = int(val.Seconds())
	}
	http.SetCookie(w, k)
	a.Gerente.Conta(e.conta, e.email, e.senha) // já começa a sincronizar
	a.renovarSenhas(r.Context(), e.conta, e.senha)
	return responder(w, map[string]string{"email": e.email})
}

// renovarSenhas atualiza a senha onde ela fica guardada sem a pessoa por perto.
func (a *API) renovarSenhas(ctx context.Context, conta int64, senha string) {
	if err := a.Gerente.RenovarSenhas(ctx, conta, senha); err != nil {
		slog.Error("renovando a senha dos envios programados", "erro", err)
	}
	if err := a.Protecao.RenovarSenha(ctx, conta, senha); err != nil {
		slog.Error("renovando a senha das chaves de acesso", "erro", err)
	}
}

func (a *API) loginCodigo(w http.ResponseWriter, r *http.Request) {
	a.semLogin(w, r, func() error {
		var e struct {
			Ficha, Codigo string
			Confiar       bool
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		d, ok := a.etapas.ver("entrada", e.Ficha)
		if !ok {
			return erroStatus{http.StatusGone, string(errEntrada)}
		}
		x := d.(entrada)
		if dom, ok := a.sv().Cfg.DominioDoHost(r.Host); !ok || !strings.HasSuffix(x.email, "@"+dom.Dominio) {
			return erroStatus{http.StatusForbidden, "este endereço não está cadastrado no Hmail"}
		}
		if err := a.conferirSegundo(r, false, x.conta, x.email, e.Codigo); err != nil {
			if es := (erroStatus{}); errors.As(err, &es) && es.status == http.StatusUnauthorized {
				a.etapas.errou(e.Ficha)
			}
			return err
		}
		if _, ok := a.etapas.tirar("entrada", e.Ficha); !ok {
			return erroStatus{http.StatusGone, string(errEntrada)}
		}
		if e.Confiar {
			if err := a.confiar(w, r, false, x.conta); err != nil {
				return err
			}
		}
		return a.entrar(w, r, x)
	})
}

// confiar faz este aparelho não pedir o código por um tempo.
func (a *API) confiar(w http.ResponseWriter, r *http.Request, painel bool, conta int64) error {
	nome, caminho, antes := cookieConfianca, "/api/login", ""
	if painel {
		nome, caminho = cookieConfiancaPainel, "/api/admin/entrar"
	}
	if k, err := r.Cookie(nome); err == nil {
		antes = k.Value
	}
	v, err := a.protecaoDe(painel).Confiar(r.Context(), conta, antes)
	if err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{Name: nome, Value: v, Path: caminho, MaxAge: int(protecao.Confianca.Seconds()), HttpOnly: true, Secure: a.sv().Cfg.CookieSeguro, SameSite: http.SameSiteStrictMode})
	return nil
}

// protecaoDe escolhe entre a proteção das caixas e a dos administradores do painel.
func (a *API) protecaoDe(painel bool) *protecao.Servico {
	if painel {
		return a.ProtecaoPainel
	}
	return a.Protecao
}

// conferirSegundo confere o código; email é a caixa ou, no painel, o nome do administrador.
func (a *API) conferirSegundo(r *http.Request, painel bool, conta int64, email, codigo string) error {
	limite := email
	if painel {
		limite = "painel:" + email
	}
	if !a.segundos.tentar(limite) {
		return erroStatus{http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos"}
	}
	reserva, err := a.protecaoDe(painel).Conferir(r.Context(), conta, codigo)
	switch {
	case errors.Is(err, protecao.ErrUsado):
		return erroStatus{http.StatusUnauthorized, "este código já foi usado. Espere o próximo aparecer no aplicativo"}
	case errors.Is(err, protecao.ErrCodigo):
		slog.Warn("código da segunda etapa recusado", "ip", a.ip(r), "conta", conta, "painel", painel)
		return erroStatus{http.StatusUnauthorized, "código errado. Confira no aplicativo e tente de novo"}
	case err != nil:
		return err
	}
	a.segundos.perdoar(limite)
	if reserva && painel {
		a.avisarAdmin(r.Context(), a.Admin.Email(r.Context(), conta), "Um código de recuperação foi usado", "Alguém entrou na conta "+noPainel(email)+" com um dos seus códigos de recuperação. Cada um vale uma vez só.")
		slog.Warn("painel: código de recuperação usado", "admin", email, "ip", a.ip(r))
	} else if reserva {
		a.avisarSeguranca(r.Context(), email, a.emailSeguranca(r.Context(), conta), "Um código de recuperação foi usado", "Alguém entrou na conta "+email+" com um dos seus códigos de recuperação. Cada um vale uma vez só.")
	}
	return nil
}

// --- Chaves de acesso ---------------------------------------------------------------

// siteDaChave é o nome do endereço, sem a porta. As chaves não funcionam em um IP.
func siteDaChave(host string) string {
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	host = strings.ToLower(strings.TrimSuffix(host, "."))
	if net.ParseIP(strings.Trim(host, "[]")) != nil {
		return ""
	}
	return host
}

// painelNoAplicativo é como o painel aparece no autenticador e no gerenciador de senhas.
func painelNoAplicativo(ctx context.Context) string {
	switch idiomaDo(ctx) {
	case "en":
		return "Hmail - Administration"
	case "de":
		return "Hmail - Verwaltung"
	}
	return "Hmail - Administração"
}

func (a *API) webauthn(r *http.Request, painel bool) (*webauthn.WebAuthn, string, error) {
	nome := painelNoAplicativo(r.Context()) // o painel abre até em um endereço ainda não cadastrado
	if !painel {
		d, ok := a.sv().Cfg.DominioDoHost(r.Host)
		if !ok {
			return nil, "", erroStatus{http.StatusForbidden, "este endereço não está cadastrado no Hmail"}
		}
		nome = "Hmail - " + d.Nome
	}
	site := siteDaChave(r.Host)
	if site == "" {
		return nil, "", erroStatus{http.StatusBadRequest, "as chaves de acesso não funcionam em um endereço numérico"}
	}
	origens := []string{"https://" + site, "https://" + strings.ToLower(r.Host)}
	// O proxy pode não repassar a porta. O navegador informa de onde veio, e o nome tem que ser o mesmo.
	if u, err := url.Parse(r.Header.Get("Origin")); err == nil && strings.EqualFold(u.Hostname(), site) && (u.Scheme == "https" || site == "localhost") {
		origens = append(origens, u.Scheme+"://"+strings.ToLower(u.Host))
	}
	w, err := webauthn.New(&webauthn.Config{RPID: site, RPDisplayName: nome, RPOrigins: origens, AttestationPreference: protocol.PreferNoAttestation,
		// Alguns gerenciadores de senha respondem mais do que foi perguntado.
		ExtensionsUnsolicitedOutputPolicy: protocol.UnsolicitedOutputPolicyIgnore})
	return w, site, err
}

const errResposta = correio.ErrPedido("não foi possível usar esta chave de acesso. Tente de novo")

// pedirChave monta o desafio que qualquer chave deste endereço pode responder. A chave sempre
// confere quem é a pessoa (digital, rosto, PIN ou senha-mestra): por isso ela vale pelas duas etapas.
func (a *API) pedirChave(w http.ResponseWriter, r *http.Request, painel bool) error {
	if !a.desafios.tentar(a.ip(r)) {
		return erroStatus{http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos"}
	}
	wa, _, err := a.webauthn(r, painel)
	if err != nil {
		return err
	}
	o, s, err := wa.BeginDiscoverableLogin(webauthn.WithUserVerification(protocol.VerificationRequired))
	if err != nil {
		return err
	}
	ficha, err := a.etapas.criar(etapaChave(painel), time.Hour, *s) // a tela de entrada pode ficar aberta
	if err != nil {
		return err
	}
	return responder(w, map[string]any{"ficha": ficha, "opcoes": o.Response})
}

func etapaChave(painel bool) string {
	if painel {
		return "chave do painel"
	}
	return "chave"
}

func (a *API) provarChave(r *http.Request, painel bool, ficha string, resposta json.RawMessage) (*protecao.Pessoa, error) {
	d, ok := a.etapas.tirar(etapaChave(painel), ficha)
	if !ok {
		return nil, erroStatus{http.StatusGone, "o tempo acabou. Tente de novo"}
	}
	wa, site, err := a.webauthn(r, painel)
	if err != nil {
		return nil, err
	}
	p, err := protocol.ParseCredentialRequestResponseBytes(resposta)
	if err != nil {
		return nil, errResposta
	}
	var achada *protecao.Pessoa
	var falha error
	var outroLado bool
	c, err := wa.ValidateDiscoverableLogin(func(id, dono []byte) (webauthn.User, error) {
		achada, falha = a.protecaoDe(painel).PorChave(r.Context(), id, dono, site)
		if errors.Is(falha, protecao.ErrChave) { // o navegador oferece juntas as do painel e as das caixas
			if _, err := a.protecaoDe(!painel).PorChave(r.Context(), id, dono, site); err == nil {
				outroLado = true
			}
		}
		if falha != nil {
			return nil, falha
		}
		return achada, nil
	}, d.(webauthn.SessionData), p)
	switch {
	case outroLado && painel:
		return nil, erroStatus{http.StatusUnauthorized, "esta chave de acesso é de uma caixa de e-mail, e não do painel"}
	case outroLado:
		return nil, erroStatus{http.StatusUnauthorized, "esta chave de acesso é do painel do administrador, e não de uma caixa de e-mail"}
	case errors.Is(falha, protecao.ErrChave):
		return nil, erroStatus{http.StatusUnauthorized, "esta chave de acesso não está mais cadastrada. Entre com a sua senha e crie outra"}
	case falha != nil:
		return nil, falha
	case err != nil:
		slog.Warn("chave de acesso recusada", "ip", a.ip(r), "erro", err)
		return nil, erroStatus{http.StatusUnauthorized, string(errResposta)}
	case c.Authenticator.CloneWarning:
		slog.Warn("chave de acesso com contador atrasado: pode ser uma cópia", "ip", a.ip(r), "conta", achada.Conta, "painel", painel)
		return nil, erroStatus{http.StatusUnauthorized, string(errResposta)}
	}
	return achada, a.protecaoDe(painel).UsouChave(r.Context(), achada.Chave, c)
}

func (a *API) loginChave(w http.ResponseWriter, r *http.Request) {
	a.semLogin(w, r, func() error {
		var e struct {
			Ficha    string
			Resposta json.RawMessage
			Manter   bool
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		ip := a.ip(r)
		if !a.palpites.tentar(ip) {
			return erroStatus{http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos"}
		}
		p, err := a.provarChave(r, false, e.Ficha, e.Resposta)
		if err != nil {
			return err
		}
		a.palpites.perdoar(ip)
		if d, ok := a.sv().Cfg.DominioDoHost(r.Host); !ok || !strings.HasSuffix(p.Email, "@"+d.Dominio) {
			return erroStatus{http.StatusForbidden, "esta chave de acesso é de outro endereço"}
		}
		senha, err := a.Protecao.Senha(r.Context(), p.Conta)
		if err == nil {
			err = a.conferir(p.Email, senha)
		}
		if errors.Is(err, correio.ErrSenha) || errors.Is(err, sessao.ErrInvalida) {
			return erroStatus{http.StatusConflict, "a senha do seu e-mail mudou. Entre com ela esta vez; depois a chave de acesso volta a funcionar"}
		} else if err != nil {
			slog.Error("login com chave", "erro", err)
			return erroStatus{http.StatusBadGateway, "o servidor de e-mail não respondeu; tente de novo em instantes"}
		}
		return a.entrar(w, r, entrada{p.Conta, p.Email, senha, e.Manter})
	})
}

// gerenciadores reconhece quem guardou a chave, para ela já nascer com um nome.
var gerenciadores = map[string]string{
	"d548826e79b4db40a3d811116f7e8349": "Bitwarden", "bada5566a7aa401fbd9645619a55120d": "1Password", "531126d6e717415c93203d9aa6981239": "Dashlane",
	"50726f746f6e5061737350726f746f6e": "Proton Pass", "fdb141b25d84443e8a354698c205a502": "KeePassXC", "b84e404815dc4dd08640f4f60813c8af": "NordPass",
	"fbfc3007154e4ecc8c0b6e020557d7bd": "Senhas da Apple", "dd4ec289e01d41c9bb8970fa845d4bf2": "Senhas da Apple",
	"08987058cadc4b81b6e130de50dcbe96": "Windows Hello", "9ddd1817af5a4672a2b93e3dd95000a9": "Windows Hello", "6028b017b1d44c02b4b3afcdafc96bb2": "Windows Hello",
}

// --- Rotas ----------------------------------------------------------------------------

type errConfirmar struct{}

func (errConfirmar) Error() string { return "confirme que é você" }

// quem é a pessoa que mexe na própria proteção: de uma caixa ou do painel.
type quem struct {
	id             int64
	usuario, nome  string // o que a identifica e como aparece
	conta          string // como os avisos a chamam
	emissor        string // o nome do Hmail no aplicativo autenticador
	senha          string // da caixa; o painel não tem o que guardar
	confirmada     time.Time
	conferirSenha  func(senha string) error
	confirmar      func() error
	encerrarOutras func() error
	mudou          func(assunto, texto string) // conta a quem precisa saber
}

type fQuem func(http.ResponseWriter, *http.Request, quem) error

// recentemente exige uma prova recente de quem é a pessoa. Sem ela, a tela pede e repete o pedido.
func recentemente(confirmada time.Time) error {
	if time.Since(confirmada) > recente {
		return errConfirmar{}
	}
	return nil
}

func nomeDaChave(n string) (string, error) {
	if n = strings.Join(strings.Fields(n), " "); n == "" || utf8.RuneCountInString(n) > 60 {
		return "", correio.ErrPedido("dê um nome de até 60 letras")
	}
	return n, nil
}

func (a *API) rotasSeguranca(m *http.ServeMux) {
	m.HandleFunc("POST /api/login/codigo", a.loginCodigo)
	m.HandleFunc("POST /api/login/chave", a.loginChave)
	m.HandleFunc("POST /api/login/chave/opcoes", func(w http.ResponseWriter, r *http.Request) {
		a.semLogin(w, r, func() error { return a.pedirChave(w, r, false) })
	})
	a.rotasProtecao(m, "/api/seguranca", false, func(f fQuem) http.HandlerFunc {
		return a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
			d, _ := a.sv().Cfg.DominioDoHost(r.Host)
			return f(w, r, quem{id: p.s.ContaID, usuario: p.s.Email, conta: p.s.Email, nome: p.c.Nome(r.Context()), emissor: d.Nome, senha: p.s.Senha, confirmada: p.s.Confirmada,
				conferirSenha:  func(s string) error { return a.conferirSenha(r, p, s) },
				confirmar:      func() error { return a.Sessoes.Confirmar(r.Context(), p.s.ID) },
				encerrarOutras: func() error { return a.Sessoes.EncerrarOutras(r.Context(), p.s, "") },
				mudou: func(assunto, texto string) {
					if assunto != "" {
						a.avisarSeguranca(r.Context(), p.s.Email, a.emailSeguranca(r.Context(), p.s.ContaID), assunto, texto)
					}
					p.c.AvisarPerfil()
				}})
		})
	})
}

// rotasProtecao cuida do aplicativo, dos códigos, dos aparelhos de confiança e das chaves de acesso
// de quem já entrou. com descobre quem é a pessoa.
func (a *API) rotasProtecao(m *http.ServeMux, base string, painel bool, com func(fQuem) http.HandlerFunc) {
	ok, pr := map[string]bool{"ok": true}, a.protecaoDe(painel)
	seguro := func(f fQuem) http.HandlerFunc {
		return com(func(w http.ResponseWriter, r *http.Request, q quem) error {
			if err := recentemente(q.confirmada); err != nil {
				return err
			}
			return f(w, r, q)
		})
	}
	etapa := func(tipo string, q quem) string { // o andamento de uma pessoa não serve a outra
		if painel {
			tipo = "painel " + tipo
		}
		return tipo + ":" + q.usuario
	}

	m.HandleFunc("GET "+base, com(func(w http.ResponseWriter, r *http.Request, q quem) error {
		e, err := pr.Estado(r.Context(), q.id)
		if err != nil {
			return err
		}
		return responder(w, struct {
			*protecao.Estado
			Site string `json:"site"` // vazio onde não dá para usar chaves
		}{e, siteDaChave(r.Host)})
	}))
	m.HandleFunc("POST "+base+"/depois", com(func(w http.ResponseWriter, r *http.Request, q quem) error {
		return ou(w, ok, pr.Adiar(r.Context(), q.id))
	}))
	// A prova de que é a pessoa: a senha ou uma chave de acesso da própria conta.
	m.HandleFunc("POST "+base+"/confirmar", com(func(w http.ResponseWriter, r *http.Request, q quem) error {
		var e struct {
			Senha, Ficha string
			Resposta     json.RawMessage
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		if e.Ficha != "" {
			x, err := a.provarChave(r, painel, e.Ficha, e.Resposta)
			if err != nil {
				var es erroStatus
				if errors.As(err, &es) && es.status == http.StatusUnauthorized {
					es.status = http.StatusForbidden // a sessão continua valendo
					return es
				}
				return err
			}
			if x.Conta != q.id {
				return erroStatus{http.StatusForbidden, "esta chave de acesso é de outra conta"}
			}
		} else if err := q.conferirSenha(e.Senha); err != nil {
			return err
		}
		return ou(w, ok, q.confirmar())
	}))

	m.HandleFunc("POST "+base+"/app", seguro(func(w http.ResponseWriter, r *http.Request, q quem) error {
		segredo, x, err := pr.NovoApp(q.usuario, q.emissor)
		if err != nil {
			return err
		}
		ficha, err := a.etapas.criar(etapa("app", q), 30*time.Minute, segredo)
		if err != nil {
			return err
		}
		return responder(w, struct {
			*protecao.App
			Ficha string `json:"ficha"`
		}{x, ficha})
	}))
	m.HandleFunc("POST "+base+"/app/ativar", seguro(func(w http.ResponseWriter, r *http.Request, q quem) error {
		var e struct{ Ficha, Codigo string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		segredo, tem := a.etapas.ver(etapa("app", q), e.Ficha)
		if !tem {
			return erroStatus{http.StatusGone, "o tempo acabou. Comece de novo"}
		}
		tinha, err := pr.DuasEtapas(r.Context(), q.id)
		if err != nil {
			return err
		}
		cs, err := pr.Ativar(r.Context(), q.id, segredo.([]byte), e.Codigo)
		if errors.Is(err, protecao.ErrCodigo) {
			return erroStatus{http.StatusBadRequest, "o código não confere. Veja se leu o QR code mais recente e se a hora do celular está certa"}
		} else if err != nil {
			return err
		}
		a.etapas.tirar(etapa("app", q), e.Ficha)
		if !tinha { // quem já estava dentro sem o código precisa entrar de novo
			if err := q.encerrarOutras(); err != nil {
				slog.Error("encerrando as outras sessões", "erro", err)
			}
			q.mudou("A verificação em duas etapas foi ativada", "A conta "+q.conta+" agora pede um código do aplicativo autenticador para entrar no Hmail.")
		} else {
			q.mudou("O aplicativo autenticador da sua conta mudou", "A conta "+q.conta+" agora usa outro aplicativo autenticador. Os códigos do anterior não valem mais.")
		}
		return responder(w, map[string][]string{"codigos": cs})
	}))
	m.HandleFunc("POST "+base+"/app/desativar", seguro(func(w http.ResponseWriter, r *http.Request, q quem) error {
		if err := pr.Desativar(r.Context(), q.id); err != nil {
			return err
		}
		q.mudou("A verificação em duas etapas foi desativada", "A conta "+q.conta+" voltou a pedir só a senha para entrar no Hmail.")
		return responder(w, ok)
	}))
	m.HandleFunc("POST "+base+"/codigos", seguro(func(w http.ResponseWriter, r *http.Request, q quem) error {
		if tem, err := pr.DuasEtapas(r.Context(), q.id); err != nil {
			return err
		} else if !tem {
			return correio.ErrPedido("ative primeiro a verificação em duas etapas")
		}
		cs, err := pr.NovasReservas(r.Context(), q.id)
		return ou(w, map[string][]string{"codigos": cs}, err)
	}))
	m.HandleFunc("POST "+base+"/confiaveis/esquecer", seguro(func(w http.ResponseWriter, r *http.Request, q quem) error {
		return ou(w, ok, pr.EsquecerAparelhos(r.Context(), q.id))
	}))

	m.HandleFunc("POST "+base+"/chaves/opcoes", seguro(func(w http.ResponseWriter, r *http.Request, q quem) error {
		wa, _, err := a.webauthn(r, painel)
		if err != nil {
			return err
		}
		x, err := pr.Pessoa(r.Context(), q.id, q.usuario, q.nome)
		if err != nil {
			return err
		}
		if len(x.Credenciais) >= protecao.MaxChaves {
			return correio.ErrPedido("o limite é de 20 chaves de acesso. Remova uma que não usa mais")
		}
		o, s, err := wa.BeginRegistration(x, webauthn.WithAuthenticatorSelection(protocol.AuthenticatorSelection{ResidentKey: protocol.ResidentKeyRequirementRequired, RequireResidentKey: protocol.ResidentKeyRequired(), UserVerification: protocol.VerificationRequired}),
			webauthn.WithExclusions(webauthn.Credentials(x.Credenciais).CredentialDescriptors()))
		if err != nil {
			return err
		}
		ficha, err := a.etapas.criar(etapa("nova", q), 10*time.Minute, *s)
		if err != nil {
			return err
		}
		return responder(w, map[string]any{"ficha": ficha, "opcoes": o.Response})
	}))
	m.HandleFunc("POST "+base+"/chaves", seguro(func(w http.ResponseWriter, r *http.Request, q quem) error {
		var e struct {
			Ficha, Nome string
			Resposta    json.RawMessage
		}
		if err := ler(w, r, &e); err != nil {
			return err
		}
		d, tem := a.etapas.tirar(etapa("nova", q), e.Ficha)
		if !tem {
			return erroStatus{http.StatusGone, "o tempo acabou. Tente de novo"}
		}
		wa, site, err := a.webauthn(r, painel)
		if err != nil {
			return err
		}
		x, err := pr.Pessoa(r.Context(), q.id, q.usuario, "")
		if err != nil {
			return err
		}
		v, err := protocol.ParseCredentialCreationResponseBytes(e.Resposta)
		if err != nil {
			slog.Warn("chave de acesso ilegível", "erro", err)
			return correio.ErrPedido("não foi possível criar a chave de acesso. Tente de novo")
		}
		c, err := wa.CreateCredential(x, d.(webauthn.SessionData), v)
		if err != nil {
			slog.Warn("chave de acesso não criada", "erro", err)
			return correio.ErrPedido("não foi possível criar a chave de acesso. Tente de novo")
		}
		nome := gerenciadores[hex.EncodeToString(c.Authenticator.AAGUID)]
		if nome == "" {
			if nome, err = nomeDaChave(e.Nome); err != nil {
				nome = "Chave de acesso"
			}
		}
		id, err := pr.GuardarChave(r.Context(), q.id, c, site, nome, q.senha)
		if err != nil {
			return err
		}
		q.mudou("Uma chave de acesso foi criada", "A conta "+q.conta+" tem uma chave de acesso nova: "+nome+". Com ela, dá para entrar no Hmail sem digitar a senha.")
		return responder(w, map[string]any{"id": id, "nome": nome})
	}))
	m.HandleFunc("PATCH "+base+"/chaves/{id}", com(func(w http.ResponseWriter, r *http.Request, q quem) error {
		var e struct{ Nome string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		n, err := nomeDaChave(e.Nome)
		if err != nil {
			return err
		}
		return ou(w, ok, pr.RenomearChave(r.Context(), q.id, numero(r.PathValue("id")), n))
	}))
	m.HandleFunc("DELETE "+base+"/chaves/{id}", seguro(func(w http.ResponseWriter, r *http.Request, q quem) error {
		err := pr.ApagarChave(r.Context(), q.id, numero(r.PathValue("id")))
		if errors.Is(err, protecao.ErrChave) {
			return erroStatus{http.StatusNotFound, "esta chave de acesso já foi removida"}
		}
		q.mudou("", "")
		return ou(w, ok, err)
	}))
}
