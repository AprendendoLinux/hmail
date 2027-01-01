package api

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	_ "image/png"
	"io"
	"log/slog"
	"math/big"
	"net/http"
	"net/mail"
	"slices"
	"strings"
	"sync"
	"time"

	"hmail/interno/banco"
	"hmail/interno/config"
	"hmail/interno/correio"
	"hmail/interno/mailcow"
)

const (
	validadeCodigo = 15 * time.Minute
	maxTentativas  = 5
	usoSeguranca   = "seguranca" // confirma o e-mail de segurança
	usoSenha       = "senha"     // libera uma senha nova
)

// rotasPerfil: foto, endereços de envio, e-mail de segurança, senha e aparelhos.
func (a *API) rotasPerfil(m *http.ServeMux) {
	a.porPedido = novoLimite(10, time.Hour)
	a.porCodigo = novoLimite(3, time.Hour)
	ok := map[string]bool{"ok": true}

	m.HandleFunc("PUT /api/perfil/avatar", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		versao, foto, err := lerFoto(w, r)
		if err != nil {
			return err
		}
		if _, err := a.Sessoes.BD.ExecContext(r.Context(), `REPLACE INTO avatares (conta_id, versao, dados) VALUES (?,?,?)`, p.s.ContaID, versao, foto); err != nil {
			return err
		}
		p.c.AvisarPerfil()
		return responder(w, map[string]string{"versao": versao})
	}))
	m.HandleFunc("DELETE /api/perfil/avatar", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		_, err := a.Sessoes.BD.ExecContext(r.Context(), `DELETE FROM avatares WHERE conta_id = ?`, p.s.ContaID)
		p.c.AvisarPerfil()
		return ou(w, ok, err)
	}))
	a.rotasFundos(m)
	m.HandleFunc("GET /api/avatares", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := a.avatares(r.Context(), p)
		return ou(w, x, err)
	}))
	m.HandleFunc("GET /api/avatares/{email}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		email := strings.ToLower(r.PathValue("email"))
		vs, err := a.avatares(r.Context(), p)
		if err != nil {
			return err
		}
		if vs[email] == "" {
			return erroStatus{http.StatusNotFound, "sem foto"}
		}
		var b []byte
		if err := a.Sessoes.BD.QueryRowContext(r.Context(), `SELECT a.dados FROM avatares a JOIN contas c ON c.id = a.conta_id WHERE c.email = ?`, email).Scan(&b); err != nil {
			return err
		}
		mandarFoto(w, b)
		return nil
	}))

	m.HandleFunc("GET /api/remetentes/sugestoes", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x := []string{}
		if a.sv().Mailcow != nil {
			as, err := a.sv().Mailcow.Apelidos(r.Context(), p.s.Email)
			if err != nil {
				slog.Warn("lendo os apelidos", "erro", err) // dá para digitar o endereço
			}
			for _, e := range as {
				if !contem(p.c.Enderecos(r.Context()), e) {
					x = append(x, e)
				}
			}
		}
		return responder(w, x)
	}))
	m.HandleFunc("POST /api/remetentes", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e correio.Pessoa
		if err := ler(w, r, &e); err != nil {
			return err
		}
		return ou(w, ok, p.c.JuntarRemetente(r.Context(), e))
	}))

	m.HandleFunc("GET /api/perfil/aparelhos", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		x, err := a.Sessoes.Aparelhos(r.Context(), p.s)
		return ou(w, x, err)
	}))
	m.HandleFunc("DELETE /api/perfil/aparelhos", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		// Um aparelho perdido também não pode mais pular o código.
		if err := a.Protecao.EsquecerAparelhos(r.Context(), p.s.ContaID); err != nil {
			return err
		}
		return ou(w, ok, a.Sessoes.EncerrarOutras(r.Context(), p.s, r.URL.Query().Get("id")))
	}))

	m.HandleFunc("POST /api/perfil/seguranca", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		if !a.sv().Cfg.RecuperaSenha() {
			return erroStatus{http.StatusNotImplemented, "o administrador ainda não ligou a recuperação de senha"}
		}
		var e struct{ Email, Senha string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		var err error
		if e.Email, err = emailCompleto(e.Email); err != nil {
			return err
		}
		if contem(p.c.Enderecos(r.Context()), e.Email) {
			return erroStatus{http.StatusBadRequest, "use um endereço de outra conta: sem a senha, você não conseguiria abrir este para ler o código"}
		}
		if err := a.conferirSenha(r, p, e.Senha); err != nil {
			return err
		}
		if !a.porCodigo.tentar(usoSeguranca + p.s.Email) {
			return erroStatus{http.StatusTooManyRequests, "muitos códigos pedidos; aguarde uma hora"}
		}
		cod, err := a.novoCodigo(r.Context(), p.s.ContaID, usoSeguranca, e.Email)
		if err != nil {
			return err
		}
		if err := a.enviarCarta(r.Context(), p.s.Email, e.Email, correio.Carta{Assunto: "Código do Hmail: " + cod, Texto: "Olá!\n\nVocê está cadastrando este endereço como e-mail de segurança da conta " + p.s.Email + ". Para confirmar, digite este código no Hmail:", Codigo: cod,
			Fim: "Ele vale por 15 minutos. Se não foi você, ignore esta mensagem."}); err != nil {
			return err
		}
		return responder(w, ok)
	}))
	m.HandleFunc("POST /api/perfil/seguranca/confirmar", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct{ Codigo string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		destino, err := a.conferirCodigo(r.Context(), p.s.ContaID, usoSeguranca, e.Codigo)
		if err != nil {
			return err
		}
		antes := a.emailSeguranca(r.Context(), p.s.ContaID)
		if err := a.definirSeguranca(r.Context(), p, destino); err != nil {
			return err
		}
		a.gastarCodigo(r.Context(), p.s.ContaID, usoSeguranca)
		a.gastarRecuperacao(r.Context(), p.s.ContaID) // um código já mandado ao endereço antigo
		a.avisarSeguranca(r.Context(), p.s.Email, antes, "O e-mail de segurança da sua conta mudou", "O e-mail de segurança da conta "+p.s.Email+" agora é "+disfarcar(destino)+".")
		p.c.AvisarPerfil()
		return responder(w, map[string]string{"email": destino})
	}))
	m.HandleFunc("POST /api/perfil/seguranca/remover", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var e struct{ Senha string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		if err := a.conferirSenha(r, p, e.Senha); err != nil {
			return err
		}
		antes := a.emailSeguranca(r.Context(), p.s.ContaID)
		if err := a.definirSeguranca(r.Context(), p, ""); err != nil {
			return err
		}
		a.gastarRecuperacao(r.Context(), p.s.ContaID)
		a.avisarSeguranca(r.Context(), p.s.Email, antes, "O e-mail de segurança da sua conta foi removido", "A conta "+p.s.Email+" não tem mais e-mail de segurança.")
		p.c.AvisarPerfil()
		return responder(w, ok)
	}))
	m.HandleFunc("POST /api/perfil/senha", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		if a.sv().Mailcow == nil {
			return erroStatus{http.StatusNotImplemented, "o administrador ainda não ligou a troca de senha pelo Hmail"}
		}
		var e struct{ Atual, Nova string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		if err := senhaAceita(e.Nova); err != nil {
			return err
		}
		if err := a.conferirSenha(r, p, e.Atual); err != nil {
			return err
		}
		if e.Nova == e.Atual {
			return erroStatus{http.StatusBadRequest, "a senha nova é igual à atual"}
		}
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), time.Minute)
		defer cancela()
		if err := a.trocarSenha(ctx, p.s.ContaID, p.s.Email, e.Nova); err != nil {
			return err
		}
		// Este navegador continua dentro, já com a senha nova; os outros precisam entrar de novo.
		if err := a.Sessoes.EncerrarOutras(ctx, p.s, ""); err != nil {
			slog.Error("encerrando as outras sessões", "erro", err)
		}
		if err := a.Sessoes.TrocarSenha(ctx, cookie(r), e.Nova); err != nil {
			return err
		}
		a.Gerente.Conta(p.s.ContaID, p.s.Email, e.Nova)
		a.avisarSeguranca(r.Context(), p.s.Email, a.emailSeguranca(ctx, p.s.ContaID), "A senha da sua conta mudou", "A senha da conta "+p.s.Email+" foi trocada no Hmail. Os outros aparelhos precisam entrar de novo com a senha nova.")
		return responder(w, ok)
	}))

	m.HandleFunc("POST /api/recuperar", a.recuperar)
	m.HandleFunc("POST /api/recuperar/confirmar", a.recuperarConfirmar)
}

// lerFoto recebe a foto do perfil, de uma caixa ou de um administrador. A imagem é desenhada de novo:
// nada do arquivo original (local da foto, por exemplo) sobra.
func lerFoto(w http.ResponseWriter, r *http.Request) (versao string, foto []byte, err error) {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 3<<20))
	if err != nil {
		return "", nil, erroStatus{http.StatusBadRequest, "a imagem é grande demais"}
	}
	c, _, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil || c.Width > 1024 || c.Height > 1024 || c.Width < 16 || c.Height < 16 {
		return "", nil, erroStatus{http.StatusBadRequest, "esta imagem não pôde ser usada"}
	}
	img, _, err := image.Decode(bytes.NewReader(b))
	if err != nil {
		return "", nil, erroStatus{http.StatusBadRequest, "esta imagem não pôde ser usada"}
	}
	var s bytes.Buffer
	if err := jpeg.Encode(&s, img, &jpeg.Options{Quality: 88}); err != nil {
		return "", nil, err
	}
	h := sha256.Sum256(s.Bytes())
	return hex.EncodeToString(h[:6]), s.Bytes(), nil
}

func mandarFoto(w http.ResponseWriter, foto []byte) {
	h := w.Header()
	h.Set("Content-Type", "image/jpeg")
	h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	h.Set("Cache-Control", "private, max-age=604800") // o endereço muda com a foto
	w.Write(foto)
}

// --- Recuperação pela tela de entrada ------------------------------------------

const (
	usoLink      = "link" // o mesmo pedido da senha nova, pelo link do e-mail
	maxPorPedido = 10     // contas com o mesmo e-mail de segurança
)

func (a *API) dominioParaRecuperar(r *http.Request) (config.Dominio, error) {
	d, ok := a.sv().Cfg.DominioDoHost(r.Host)
	if !ok {
		return d, erroStatus{http.StatusForbidden, "este endereço não está cadastrado no Hmail"}
	}
	if !a.sv().Cfg.RecuperaSenha() {
		return d, erroStatus{http.StatusNotImplemented, "a recuperação de senha não está ligada. Fale com o administrador"}
	}
	return d, nil
}

func emailCompleto(e string) (string, error) {
	e = strings.ToLower(strings.TrimSpace(e))
	if x, err := mail.ParseAddress(e); err != nil || x.Address != e || len(e) > 254 || !strings.Contains(e[strings.LastIndex(e, "@"):], ".") || !ascii(e) {
		return "", erroStatus{http.StatusBadRequest, "o endereço não está completo"}
	}
	return e, nil
}

// recuperar recebe o e-mail de segurança e manda a ele um link e um código para cada conta que o
// usa. Só responde que deu certo se alguma mensagem saiu. Quem pergunta fica sabendo se o endereço
// está cadastrado (decisão do projeto); o limite por IP impede testar listas de endereços.
func (a *API) recuperar(w http.ResponseWriter, r *http.Request) {
	a.semLogin(w, r, func() error {
		var e struct{ Email string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		d, err := a.dominioParaRecuperar(r)
		if err != nil {
			return err
		}
		if e.Email, err = emailCompleto(e.Email); err != nil {
			return err
		}
		if !a.porPedido.tentar(a.ip(r)) {
			return erroStatus{http.StatusTooManyRequests, "muitos pedidos; aguarde uma hora"}
		}
		// Quem fecha a página no meio não deixa metade das contas sem mensagem.
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), 90*time.Second)
		defer cancela()
		cs, err := a.sv().Mailcow.Caixas(ctx, d.Dominio)
		if err != nil {
			return err
		}
		cs = slices.DeleteFunc(cs, func(c mailcow.Caixa) bool { return c.Seguranca != e.Email })
		if len(cs) == 0 {
			if strings.HasSuffix(e.Email, "@"+d.Dominio) {
				return erroStatus{http.StatusNotFound, "este não é o e-mail de segurança de nenhuma conta. Digite o endereço da outra conta, e não o que você quer recuperar"}
			}
			return erroStatus{http.StatusNotFound, "este e-mail de segurança não existe: nenhuma conta de " + d.Dominio + " cadastrou esse endereço"}
		}
		enviadas, falhas := 0, 0
		for _, c := range cs[:min(len(cs), maxPorPedido)] {
			if !a.porCodigo.tentar(usoSenha + c.Email) {
				continue
			}
			if err := a.mandarRecuperacao(ctx, d, c); err != nil {
				slog.Error("mandando a recuperação de senha", "erro", err)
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

func (a *API) mandarRecuperacao(ctx context.Context, d config.Dominio, c mailcow.Caixa) error {
	id, err := a.contaDoEmail(ctx, c.Email) // a pessoa pode ainda não ter usado o Hmail
	if err != nil {
		return err
	}
	cod, err := a.novoCodigo(ctx, id, usoSenha, c.Seguranca)
	if err != nil {
		return err
	}
	b := make([]byte, 32)
	rand.Read(b)
	token := base64.RawURLEncoding.EncodeToString(b)
	if err := a.guardarCodigo(ctx, id, usoLink, c.Seguranca, token); err != nil {
		return err
	}
	esquema := "https://"
	if !a.sv().Cfg.CookieSeguro {
		esquema = "http://"
	}
	// O endereço é o cadastrado, e não o que veio no pedido. O que fica depois do # não vai para registros.
	return a.enviarCarta(ctx, c.Email, c.Seguranca, correio.Carta{Assunto: "Crie uma senha nova para " + c.Email,
		Texto: "Olá!\n\nRecebemos um pedido para criar uma senha nova para a conta " + c.Email + ".",
		Botao: "Criar senha nova", Link: fmt.Sprintf("%s%s/#redefinir/%d.%s", esquema, d.Host, id, token), Codigo: cod,
		Fim: "O link e o código valem por 15 minutos e só podem ser usados uma vez.\n\nSe não foi você, ignore esta mensagem: a senha continua a mesma. Ninguém da equipe vai pedir esse código."})
}

type chaveIdioma struct{}

// comIdioma guarda no pedido a língua da tela, que a interface informa em Accept-Language.
func comIdioma(r *http.Request) *http.Request {
	idioma := ""
	if l := r.Header.Get("Accept-Language"); strings.HasPrefix(l, "de") {
		idioma = "de"
	} else if strings.HasPrefix(l, "en") {
		idioma = "en"
	}
	return r.WithContext(context.WithValue(r.Context(), chaveIdioma{}, idioma))
}

// idiomaDo devolve a língua da tela: "" é o português, "en" o inglês e "de" o alemão.
func idiomaDo(ctx context.Context) string { x, _ := ctx.Value(chaveIdioma{}).(string); return x }

// enviarCarta manda um e-mail do Hmail sobre uma conta, no tema que a pessoa escolheu.
func (a *API) enviarCarta(ctx context.Context, conta, para string, c correio.Carta) error {
	cfg := a.sv().Cfg
	_, dom, _ := strings.Cut(conta, "@")
	c.Tema, c.Site = cfg.TemaEmails, cfg.Site(dom)
	idioma := idiomaDo(ctx) // sem escolha na conta, vale a língua de quem está pedindo
	var j []byte
	if a.Sessoes.BD.QueryRowContext(ctx, `SELECT preferencias FROM contas WHERE email = ?`, conta).Scan(&j) == nil && len(j) > 0 {
		var p struct{ Tema, Idioma string }
		if json.Unmarshal(j, &p); p.Tema != "" {
			c.Tema = p.Tema
		}
		if p.Idioma == "en" || p.Idioma == "de" {
			idioma = p.Idioma
		}
	}
	c = c.Traduzida(idioma)
	return a.sv().Avisos.Enviar(para, c)
}

// contaDoEmail acha ou cria a conta no índice do Hmail.
func (a *API) contaDoEmail(ctx context.Context, email string) (int64, error) {
	res, err := a.Sessoes.BD.ExecContext(ctx, `INSERT INTO contas (email) VALUES (?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`, email)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// porLink confere o link do e-mail, sem gastá-lo. O segredo é longo demais para ser adivinhado,
// então erros não contam: senão qualquer um inutilizaria o link dos outros.
func (a *API) porLink(ctx context.Context, d config.Dominio, link string) (id int64, email, destino string, err error) {
	n, token, _ := strings.Cut(link, ".")
	id = numero(n)
	var certo []byte
	if a.Sessoes.BD.QueryRowContext(ctx, `SELECT k.codigo, k.destino, c.email FROM codigos k JOIN contas c ON c.id = k.conta_id WHERE k.conta_id = ? AND k.uso = ? AND k.expira_em > UTC_TIMESTAMP()`, id, usoLink).Scan(&certo, &destino, &email) != nil ||
		!hmac.Equal(certo, a.resumoCodigo(id, usoLink, token)) || !strings.HasSuffix(email, "@"+d.Dominio) {
		return 0, "", "", correio.ErrPedido("este link venceu ou já foi usado. Peça outro")
	}
	return
}

// porCodigoDigitado procura, entre as contas que usam o endereço digitado, a dona do código.
func (a *API) porCodigoDigitado(ctx context.Context, d config.Dominio, digitado, codigo string) (int64, string, string, error) {
	rs, err := a.Sessoes.BD.QueryContext(ctx, `SELECT c.id, c.email FROM codigos k JOIN contas c ON c.id = k.conta_id WHERE k.uso = ? AND k.destino = ? LIMIT 50`, usoSenha, digitado)
	if err != nil {
		return 0, "", "", err
	}
	defer rs.Close()
	type conta struct {
		id    int64
		email string
	}
	var cs []conta
	for rs.Next() {
		var c conta
		if err := rs.Scan(&c.id, &c.email); err != nil {
			return 0, "", "", err
		}
		if strings.HasSuffix(c.email, "@"+d.Dominio) {
			cs = append(cs, c)
		}
	}
	if err := rs.Err(); err != nil {
		return 0, "", "", err
	}
	for _, c := range cs {
		if destino, err := a.conferirCodigo(ctx, c.id, usoSenha, codigo); err == nil {
			return c.id, c.email, destino, nil
		}
	}
	return 0, "", "", errCodigo
}

func (a *API) recuperarConfirmar(w http.ResponseWriter, r *http.Request) {
	a.semLogin(w, r, func() error {
		// Sem senha nova, o link só diz de que conta ele é.
		var e struct{ Link, Email, Codigo, Nova string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		d, err := a.dominioParaRecuperar(r)
		if err != nil {
			return err
		}
		if e.Link == "" || e.Nova != "" {
			if err := senhaAceita(e.Nova); err != nil {
				return err
			}
		}
		ip := a.ip(r)
		if !a.palpites.tentar(ip) {
			return erroStatus{http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos"}
		}
		var id int64
		var email, destino string
		if e.Link != "" {
			id, email, destino, err = a.porLink(r.Context(), d, e.Link)
		} else {
			id, email, destino, err = a.porCodigoDigitado(r.Context(), d, strings.ToLower(strings.TrimSpace(e.Email)), e.Codigo)
		}
		if err != nil {
			slog.Warn("recuperação de senha recusada", "ip", ip)
			return err
		}
		a.palpites.perdoar(ip)
		if e.Nova == "" {
			return responder(w, map[string]string{"email": email})
		}
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), time.Minute)
		defer cancela()
		// Só vale para o endereço que ainda é o de segurança, mesmo que tenha mudado no mailcow.
		c, err := a.sv().Mailcow.Caixa(ctx, email)
		if err != nil {
			return err
		}
		if c.Seguranca != destino {
			return errCodigo
		}
		if err := a.trocarSenha(ctx, id, email, e.Nova); err != nil {
			if errors.Is(err, mailcow.ErrFraca) && e.Link == "" {
				a.devolverTentativa(ctx, id, usoSenha) // o código estava certo; é só escolher outra senha
			}
			return err
		}
		a.gastarRecuperacao(ctx, id)
		if err := a.Sessoes.EncerrarDaConta(ctx, id); err != nil {
			slog.Error("encerrando as sessões", "erro", err)
		}
		a.avisarSeguranca(r.Context(), email, destino, "A senha da sua conta mudou", "Uma senha nova foi criada para a conta "+email+", a partir do e-mail de segurança. Todos os aparelhos precisam entrar de novo.")
		return responder(w, map[string]string{"email": email})
	})
}

func (a *API) semLogin(w http.ResponseWriter, r *http.Request, f func() error) {
	if err := f(); err != nil && r.Context().Err() == nil {
		a.responderErro(w, err)
	}
}

// --- Apoio --------------------------------------------------------------------

func (a *API) conferirSenha(r *http.Request, p pedido, senha string) error {
	if senha == "" || len(senha) > 512 {
		return erroStatus{http.StatusBadRequest, "digite a sua senha atual"}
	}
	if !a.daSessao.tentar(p.s.Email) {
		return erroStatus{http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos"}
	}
	err := a.conferir(p.s.Email, senha)
	if errors.Is(err, correio.ErrSenha) {
		slog.Warn("senha atual recusada", "ip", a.ip(r))
		return erroStatus{http.StatusForbidden, "a senha atual não confere"}
	}
	a.daSessao.perdoar(p.s.Email)
	return err
}

// senhasRecentes: o Dovecot do mailcow guarda as senhas conferidas por 5 minutos, então a
// antiga ainda entraria. Nesse intervalo, o Hmail só aceita a que acabou de ser criada.
type senhasRecentes struct {
	mu sync.Mutex
	m  map[string]senhaRecente
}

type senhaRecente struct {
	resumo []byte
	ate    time.Time
}

const memoriaDovecot = 5*time.Minute + 10*time.Second

func (s *senhasRecentes) trocou(email string, resumo []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.m == nil {
		s.m = map[string]senhaRecente{}
	}
	for e, x := range s.m {
		if time.Now().After(x.ate) {
			delete(s.m, e)
		}
	}
	s.m[email] = senhaRecente{resumo, time.Now().Add(memoriaDovecot)}
}

func (s *senhasRecentes) antiga(email string, resumo []byte) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	x, tem := s.m[email]
	return tem && time.Now().Before(x.ate) && !hmac.Equal(x.resumo, resumo)
}

func (a *API) resumoSenha(email, senha string) []byte {
	h := hmac.New(sha256.New, a.sv().Cfg.Segredo)
	fmt.Fprintf(h, "hmail/recente/v1\x00%s\x00%s", email, senha)
	return h.Sum(nil)
}

func (a *API) conferir(email, senha string) error {
	if a.recentes.antiga(email, a.resumoSenha(email, senha)) {
		return correio.ErrSenha
	}
	return a.Gerente.Servidor().Conferir(email, senha)
}

func senhaAceita(s string) error {
	switch {
	case len([]rune(s)) < 8:
		return erroStatus{http.StatusBadRequest, "a senha nova precisa de pelo menos 8 caracteres"}
	case len(s) > 256 || strings.ContainsFunc(s, func(r rune) bool { return r < 32 || r == 127 }):
		return erroStatus{http.StatusBadRequest, "a senha nova tem caracteres não permitidos ou é longa demais"}
	}
	return nil
}

func (a *API) trocarSenha(ctx context.Context, id int64, email, nova string) error {
	if err := a.sv().Mailcow.TrocarSenha(ctx, email, nova); err != nil {
		return err
	}
	slog.Info("senha trocada", "conta", id)
	a.recentes.trocou(email, a.resumoSenha(email, nova))
	a.renovarSenhas(ctx, id, nova)
	if err := a.Protecao.EsquecerAparelhos(ctx, id); err != nil {
		slog.Error("esquecendo os aparelhos de confiança", "erro", err)
	}
	return nil
}

func (a *API) emailSeguranca(ctx context.Context, id int64) (e string) {
	a.Sessoes.BD.QueryRowContext(ctx, `SELECT email_seguranca FROM contas WHERE id = ?`, id).Scan(&e)
	return
}

// definirSeguranca grava no mailcow, que é quem manda; o Hmail guarda uma cópia para mostrar.
func (a *API) definirSeguranca(ctx context.Context, p pedido, e string) error {
	if mc := a.sv().Mailcow; mc != nil {
		if err := mc.DefinirSeguranca(ctx, p.s.Email, e); err != nil {
			return err
		}
	}
	_, err := a.Sessoes.BD.ExecContext(ctx, `UPDATE contas SET email_seguranca = ? WHERE id = ?`, e, p.s.ContaID)
	return err
}

// lerSeguranca atualiza a cópia, porque a pessoa pode ter mudado o endereço no mailcow.
func (a *API) lerSeguranca(p pedido) {
	mc := a.sv().Mailcow
	if mc == nil {
		return
	}
	ctx, cancela := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancela()
	c, err := mc.Caixa(ctx, p.s.Email)
	if err != nil {
		slog.Warn("lendo o e-mail de segurança", "conta", p.s.ContaID, "erro", err)
		return
	}
	if !ascii(c.Seguranca) || c.Seguranca == a.emailSeguranca(ctx, p.s.ContaID) {
		return
	}
	if _, err := a.Sessoes.BD.ExecContext(ctx, `UPDATE contas SET email_seguranca = ? WHERE id = ?`, c.Seguranca, p.s.ContaID); err == nil {
		p.c.AvisarPerfil()
	}
}

func (a *API) gastarRecuperacao(ctx context.Context, id int64) {
	a.gastarCodigo(ctx, id, usoSenha)
	a.gastarCodigo(ctx, id, usoLink)
}

// avisarSeguranca conta à pessoa, na caixa e no e-mail de segurança, o que mudou.
func (a *API) avisarSeguranca(ctx context.Context, email, seguranca, assunto, texto string) {
	if !a.sv().Cfg.RecuperaSenha() {
		return
	}
	carta := correio.Carta{Assunto: assunto, Texto: "Olá!\n\n" + texto, Fim: "Se não foi você, fale agora com o administrador do e-mail da sua empresa."}
	go func() {
		for _, para := range []string{email, seguranca} {
			if para == "" {
				continue
			}
			if err := a.enviarCarta(context.WithoutCancel(ctx), email, para, carta); err != nil {
				slog.Error("mandando o aviso de segurança", "erro", err)
			}
		}
	}()
}

const errCodigo = correio.ErrPedido("o código está errado ou venceu. Confira ou peça outro")

func (a *API) resumoCodigo(id int64, uso, codigo string) []byte {
	h := hmac.New(sha256.New, a.sv().Cfg.Segredo)
	fmt.Fprintf(h, "hmail/codigo/v1\x00%d\x00%s\x00%s", id, uso, codigo)
	return h.Sum(nil)
}

// tabelaCodigos separa os códigos dos administradores do painel dos das caixas.
func tabelaCodigos(uso string) string {
	if strings.HasPrefix(uso, "painel-") {
		return "admin_codigos"
	}
	return "codigos"
}

// codigoConfere compara sem contar a tentativa: serve aos links, longos demais para adivinhar.
func (a *API) codigoConfere(ctx context.Context, id int64, uso, codigo, destino string) bool {
	var certo []byte
	err := a.Sessoes.BD.QueryRowContext(ctx, `SELECT codigo FROM `+tabelaCodigos(uso)+` WHERE conta_id = ? AND uso = ? AND destino = ? AND expira_em > UTC_TIMESTAMP()`, id, uso, destino).Scan(&certo)
	return err == nil && hmac.Equal(certo, a.resumoCodigo(id, uso, codigo))
}

// novoCodigo troca o anterior; vem com um espaço no meio, para ler melhor.
func (a *API) novoCodigo(ctx context.Context, id int64, uso, destino string) (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1e8))
	if err != nil {
		return "", err
	}
	c := fmt.Sprintf("%08d", n)
	return c[:4] + " " + c[4:], a.guardarCodigo(ctx, id, uso, destino, c)
}

func (a *API) guardarCodigo(ctx context.Context, id int64, uso, destino, c string) error {
	_, err := a.Sessoes.BD.ExecContext(ctx, `REPLACE INTO `+tabelaCodigos(uso)+` (conta_id, uso, codigo, destino, expira_em) VALUES (?,?,?,?,?)`,
		id, uso, a.resumoCodigo(id, uso, c), destino, time.Now().UTC().Add(validadeCodigo))
	return err
}

// conferirCodigo conta a tentativa antes de comparar: pedidos simultâneos não passam do limite.
func (a *API) conferirCodigo(ctx context.Context, id int64, uso, codigo string) (string, error) {
	codigo = strings.Join(strings.Fields(codigo), "")
	bd := a.Sessoes.BD
	res, err := bd.ExecContext(ctx, `UPDATE `+tabelaCodigos(uso)+` SET tentativas = tentativas + 1 WHERE conta_id = ? AND uso = ? AND tentativas < ? AND expira_em > UTC_TIMESTAMP()`, id, uso, maxTentativas)
	if err != nil {
		return "", err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return "", errCodigo
	}
	var certo []byte
	var destino string
	if err := bd.QueryRowContext(ctx, `SELECT codigo, destino FROM `+tabelaCodigos(uso)+` WHERE conta_id = ? AND uso = ?`, id, uso).Scan(&certo, &destino); err != nil {
		return "", errCodigo
	}
	if !hmac.Equal(certo, a.resumoCodigo(id, uso, codigo)) {
		return "", errCodigo
	}
	return destino, nil
}

func (a *API) devolverTentativa(ctx context.Context, id int64, uso string) {
	a.Sessoes.BD.ExecContext(ctx, `UPDATE `+tabelaCodigos(uso)+` SET tentativas = GREATEST(tentativas - 1, 0) WHERE conta_id = ? AND uso = ?`, id, uso)
}

func (a *API) gastarCodigo(ctx context.Context, id int64, uso string) {
	if _, err := a.Sessoes.BD.ExecContext(ctx, `DELETE FROM `+tabelaCodigos(uso)+` WHERE conta_id = ? AND uso = ?`, id, uso); err != nil {
		slog.Error("apagando o código usado", "erro", err)
	}
}

// avatares diz quem tem foto, entre os colegas do mesmo domínio e quem já trocou mensagens
// com a pessoa: o Hmail pode atender várias empresas, e uma não vê os endereços da outra.
func (a *API) avatares(ctx context.Context, p pedido) (map[string]string, error) {
	rs, err := a.Sessoes.BD.QueryContext(ctx, `SELECT c.email, a.versao FROM avatares a JOIN contas c ON c.id = a.conta_id`)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	_, dom, _ := strings.Cut(p.s.Email, "@")
	r, fora := map[string]string{}, map[string]string{}
	for rs.Next() {
		var e, v string
		if err := rs.Scan(&e, &v); err != nil {
			return nil, err
		}
		if strings.HasSuffix(e, "@"+dom) {
			r[e] = v
		} else {
			fora[e] = v
		}
	}
	if len(fora) == 0 {
		return r, rs.Err()
	}
	var es []string
	for e := range fora {
		es = append(es, e)
	}
	rs2, err := a.Sessoes.BD.QueryContext(ctx, `SELECT DISTINCT de_email FROM mensagens WHERE conta_id = ? AND de_email IN (`+banco.Marcas(len(es), 0)+`)`, append([]any{p.s.ContaID}, banco.Args(es)...)...)
	if err != nil {
		return nil, err
	}
	defer rs2.Close()
	for rs2.Next() {
		var e string
		if err := rs2.Scan(&e); err != nil {
			return nil, err
		}
		r[strings.ToLower(e)] = fora[strings.ToLower(e)]
	}
	return r, rs2.Err()
}

func contem(es []string, e string) bool {
	for _, x := range es {
		if strings.EqualFold(x, e) {
			return true
		}
	}
	return false
}

func ascii(s string) bool {
	return !strings.ContainsFunc(s, func(r rune) bool { return r <= 32 || r > 126 })
}

// disfarcar mostra só o bastante para a pessoa reconhecer o endereço.
func disfarcar(e string) string {
	u, d, _ := strings.Cut(e, "@")
	return u[:1] + "•••@" + d
}
