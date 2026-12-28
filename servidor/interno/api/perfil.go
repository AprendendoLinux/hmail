package api

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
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
	"strings"
	"sync"
	"time"

	"hmail/interno/banco"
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
		b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 3<<20))
		if err != nil {
			return erroStatus{http.StatusBadRequest, "a imagem é grande demais"}
		}
		// A imagem é desenhada de novo: nada do arquivo original (local da foto, por exemplo) sobra.
		c, _, err := image.DecodeConfig(bytes.NewReader(b))
		if err != nil || c.Width > 1024 || c.Height > 1024 || c.Width < 16 || c.Height < 16 {
			return erroStatus{http.StatusBadRequest, "esta imagem não pôde ser usada"}
		}
		img, _, err := image.Decode(bytes.NewReader(b))
		if err != nil {
			return erroStatus{http.StatusBadRequest, "esta imagem não pôde ser usada"}
		}
		var s bytes.Buffer
		if err := jpeg.Encode(&s, img, &jpeg.Options{Quality: 88}); err != nil {
			return err
		}
		h := sha256.Sum256(s.Bytes())
		versao := hex.EncodeToString(h[:6])
		if _, err := a.Sessoes.BD.ExecContext(r.Context(), `REPLACE INTO avatares (conta_id, versao, dados) VALUES (?,?,?)`, p.s.ContaID, versao, s.Bytes()); err != nil {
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
		h := w.Header()
		h.Set("Content-Type", "image/jpeg")
		h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
		h.Set("Cache-Control", "private, max-age=604800") // o endereço muda com a foto
		w.Write(b)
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
		e.Email = strings.ToLower(strings.TrimSpace(e.Email))
		if x, err := mail.ParseAddress(e.Email); err != nil || x.Address != e.Email || len(e.Email) > 254 || !strings.Contains(e.Email[strings.LastIndex(e.Email, "@"):], ".") || !ascii(e.Email) {
			return erroStatus{http.StatusBadRequest, "o endereço não está completo"}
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
		if err := a.sv().Avisos.Enviar(e.Email, "Código do Hmail: "+cod, fmt.Sprintf("Olá!\n\nVocê está cadastrando este endereço como e-mail de segurança da conta %s no Hmail.\n\nSeu código é: %s\n\nEle vale por 15 minutos. Se não foi você, ignore esta mensagem.", p.s.Email, cod)); err != nil {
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
		if _, err := a.Sessoes.BD.ExecContext(r.Context(), `UPDATE contas SET email_seguranca = ? WHERE id = ?`, destino, p.s.ContaID); err != nil {
			return err
		}
		a.gastarCodigo(r.Context(), p.s.ContaID, usoSeguranca)
		a.gastarCodigo(r.Context(), p.s.ContaID, usoSenha) // um código já mandado ao endereço antigo
		a.avisarSeguranca(p.s.Email, antes, "O e-mail de segurança da sua conta mudou", "O e-mail de segurança da conta "+p.s.Email+" agora é "+disfarcar(destino)+".")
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
		if _, err := a.Sessoes.BD.ExecContext(r.Context(), `UPDATE contas SET email_seguranca = '' WHERE id = ?`, p.s.ContaID); err != nil {
			return err
		}
		a.gastarCodigo(r.Context(), p.s.ContaID, usoSenha)
		a.avisarSeguranca(p.s.Email, antes, "O e-mail de segurança da sua conta foi removido", "A conta "+p.s.Email+" não tem mais e-mail de segurança.")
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
		a.avisarSeguranca(p.s.Email, a.emailSeguranca(ctx, p.s.ContaID), "A senha da sua conta mudou", "A senha da conta "+p.s.Email+" foi trocada no Hmail. Os outros aparelhos precisam entrar de novo com a senha nova.")
		return responder(w, ok)
	}))

	m.HandleFunc("POST /api/recuperar", a.recuperar)
	m.HandleFunc("POST /api/recuperar/confirmar", a.recuperarConfirmar)
}

// --- Recuperação pela tela de entrada ------------------------------------------

// contaDoPedido lê o usuário digitado; existe diz se ele tem conta no Hmail.
func (a *API) contaDoPedido(r *http.Request, usuario string) (id int64, email string, err error) {
	d, ok := a.sv().Cfg.DominioDoHost(r.Host)
	if !ok {
		return 0, "", erroStatus{http.StatusForbidden, "este endereço não está cadastrado no Hmail"}
	}
	if !a.sv().Cfg.RecuperaSenha() {
		return 0, "", erroStatus{http.StatusNotImplemented, "a recuperação de senha não está ligada. Fale com o administrador"}
	}
	if email, err = d.EnderecoDoUsuario(usuario); err != nil {
		return 0, "", erroStatus{http.StatusBadRequest, err.Error()}
	}
	err = a.Sessoes.BD.QueryRowContext(r.Context(), `SELECT id FROM contas WHERE email = ?`, email).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return
}

// recuperar manda o código para o e-mail de segurança. A resposta é sempre a mesma: não
// conta a quem pergunta se a conta existe nem se tem e-mail de segurança.
func (a *API) recuperar(w http.ResponseWriter, r *http.Request) {
	a.semLogin(w, r, func() error {
		var e struct{ Usuario string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		id, email, err := a.contaDoPedido(r, e.Usuario)
		if err != nil {
			return err
		}
		if !a.porPedido.tentar(a.ip(r)) {
			return erroStatus{http.StatusTooManyRequests, "muitos pedidos; aguarde uma hora"}
		}
		// Fora do pedido, para o tempo de resposta também não contar nada.
		go func() {
			ctx, cancela := context.WithTimeout(context.Background(), time.Minute)
			defer cancela()
			destino := a.emailSeguranca(ctx, id)
			if destino == "" || !a.porCodigo.tentar(usoSenha+email) {
				return
			}
			cod, err := a.novoCodigo(ctx, id, usoSenha, destino)
			if err == nil {
				err = a.sv().Avisos.Enviar(destino, "Código para criar uma nova senha: "+cod, fmt.Sprintf("Olá!\n\nRecebemos um pedido para criar uma nova senha para a conta %s no Hmail.\n\nSeu código é: %s\n\nEle vale por 15 minutos. Ninguém da equipe vai pedir esse código a você.\n\nSe não foi você, ignore esta mensagem: a senha continua a mesma.", email, cod))
			}
			if err != nil {
				slog.Error("mandando o código de recuperação", "conta", id, "erro", err)
			}
		}()
		return responder(w, map[string]bool{"ok": true})
	})
}

func (a *API) recuperarConfirmar(w http.ResponseWriter, r *http.Request) {
	a.semLogin(w, r, func() error {
		var e struct{ Usuario, Codigo, Nova string }
		if err := ler(w, r, &e); err != nil {
			return err
		}
		id, email, err := a.contaDoPedido(r, e.Usuario)
		if err != nil {
			return err
		}
		if err := senhaAceita(e.Nova); err != nil {
			return err
		}
		ip := a.ip(r)
		if !a.porIP.tentar(ip) {
			return erroStatus{http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos"}
		}
		destino, err := a.conferirCodigo(r.Context(), id, usoSenha, e.Codigo)
		if err != nil {
			slog.Warn("código de recuperação recusado", "ip", ip)
			return err
		}
		a.porIP.perdoar(ip)
		// O código só vale para o endereço que ainda é o de segurança.
		if a.emailSeguranca(r.Context(), id) != destino {
			return errCodigo
		}
		ctx, cancela := context.WithTimeout(context.WithoutCancel(r.Context()), time.Minute)
		defer cancela()
		if err := a.trocarSenha(ctx, id, email, e.Nova); err != nil {
			if errors.Is(err, mailcow.ErrFraca) {
				a.devolverTentativa(ctx, id, usoSenha) // o código estava certo; é só escolher outra senha
			}
			return err
		}
		a.gastarCodigo(ctx, id, usoSenha)
		if err := a.Sessoes.EncerrarDaConta(ctx, id); err != nil {
			slog.Error("encerrando as sessões", "erro", err)
		}
		a.avisarSeguranca(email, destino, "A senha da sua conta mudou", "Uma nova senha foi criada para a conta "+email+" com o código mandado ao e-mail de segurança. Todos os aparelhos precisam entrar de novo.")
		return responder(w, map[string]bool{"ok": true})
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
	if !a.porConta.tentar(p.s.Email) {
		return erroStatus{http.StatusTooManyRequests, "muitas tentativas; aguarde alguns minutos"}
	}
	err := a.conferir(p.s.Email, senha)
	if errors.Is(err, correio.ErrSenha) {
		slog.Warn("senha atual recusada", "ip", a.ip(r))
		return erroStatus{http.StatusForbidden, "a senha atual não confere"}
	}
	a.porConta.perdoar(p.s.Email)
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
	if err := a.Gerente.RenovarSenhas(ctx, id, nova); err != nil {
		slog.Error("renovando a senha dos envios programados", "erro", err)
	}
	return nil
}

func (a *API) emailSeguranca(ctx context.Context, id int64) (e string) {
	a.Sessoes.BD.QueryRowContext(ctx, `SELECT email_seguranca FROM contas WHERE id = ?`, id).Scan(&e)
	return
}

// avisarSeguranca conta à pessoa, na caixa e no e-mail de segurança, o que mudou.
func (a *API) avisarSeguranca(email, seguranca, assunto, texto string) {
	if !a.sv().Cfg.RecuperaSenha() {
		return
	}
	texto = "Olá!\n\n" + texto + "\n\nSe não foi você, fale agora com o administrador do e-mail da sua empresa."
	go func() {
		for _, para := range []string{email, seguranca} {
			if para == "" {
				continue
			}
			if err := a.sv().Avisos.Enviar(para, assunto, texto); err != nil {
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

// novoCodigo troca o anterior; vem com um espaço no meio, para ler melhor.
func (a *API) novoCodigo(ctx context.Context, id int64, uso, destino string) (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1e8))
	if err != nil {
		return "", err
	}
	c := fmt.Sprintf("%08d", n)
	_, err = a.Sessoes.BD.ExecContext(ctx, `REPLACE INTO codigos (conta_id, uso, codigo, destino, expira_em) VALUES (?,?,?,?,?)`,
		id, uso, a.resumoCodigo(id, uso, c), destino, time.Now().UTC().Add(validadeCodigo))
	return c[:4] + " " + c[4:], err
}

// conferirCodigo conta a tentativa antes de comparar: pedidos simultâneos não passam do limite.
func (a *API) conferirCodigo(ctx context.Context, id int64, uso, codigo string) (string, error) {
	codigo = strings.Join(strings.Fields(codigo), "")
	bd := a.Sessoes.BD
	res, err := bd.ExecContext(ctx, `UPDATE codigos SET tentativas = tentativas + 1 WHERE conta_id = ? AND uso = ? AND tentativas < ? AND expira_em > UTC_TIMESTAMP()`, id, uso, maxTentativas)
	if err != nil {
		return "", err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return "", errCodigo
	}
	var certo []byte
	var destino string
	if err := bd.QueryRowContext(ctx, `SELECT codigo, destino FROM codigos WHERE conta_id = ? AND uso = ?`, id, uso).Scan(&certo, &destino); err != nil {
		return "", errCodigo
	}
	if !hmac.Equal(certo, a.resumoCodigo(id, uso, codigo)) {
		return "", errCodigo
	}
	return destino, nil
}

func (a *API) devolverTentativa(ctx context.Context, id int64, uso string) {
	a.Sessoes.BD.ExecContext(ctx, `UPDATE codigos SET tentativas = GREATEST(tentativas - 1, 0) WHERE conta_id = ? AND uso = ?`, id, uso)
}

func (a *API) gastarCodigo(ctx context.Context, id int64, uso string) {
	if _, err := a.Sessoes.BD.ExecContext(ctx, `DELETE FROM codigos WHERE conta_id = ? AND uso = ?`, id, uso); err != nil {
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
