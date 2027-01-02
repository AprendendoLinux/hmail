// Pacote mural guarda e mostra o que as pessoas relatam no site. Nada aparece antes de a equipe aprovar.
package mural

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"net"
	"net/http"
	"net/mail"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"hmail/interno/correio"
	"hmail/interno/lingua"
)

type Mural struct {
	db      *sql.DB
	site    string // https://... sem barra no fim
	equipe  []string
	segredo []byte
	mandar  func(para string, c correio.Carta) error
	fila    chan aviso
	fim     chan struct{}
	limites limites
	mux     *http.ServeMux
	seguro  bool
}

// Abrir lê as variáveis, prepara o banco e as rotas.
func Abrir(env func(string) string) (*Mural, error) {
	var faltam []string
	le := func(n string) string {
		v := strings.TrimSpace(env(n))
		if v == "" {
			faltam = append(faltam, n)
		}
		return v
	}
	m := &Mural{site: strings.TrimRight(le("MURAL_SITE"), "/"), segredo: []byte(le("MURAL_SEGREDO")), fila: make(chan aviso, 2000), fim: make(chan struct{})}
	m.seguro = strings.HasPrefix(m.site, "https://")
	for _, e := range strings.Split(le("MURAL_EQUIPE"), ",") {
		if e = strings.ToLower(strings.TrimSpace(e)); e != "" {
			m.equipe = append(m.equipe, e)
		}
	}
	av := correio.Avisos{SMTP: correio.SMTP{Endereco: le("MURAL_SMTP"), Inseguro: env("MURAL_SMTP_CERTIFICADO_INSEGURO") == "sim"}, Email: le("MURAL_EMAIL"), Senha: le("MURAL_EMAIL_SENHA")}
	av.De = av.Email
	m.mandar = av.Enviar
	porta := env("DBPORT")
	if porta == "" {
		porta = "3306"
	}
	s, n, u, p := le("DBSERVER"), le("DBNAME"), le("DBUSER"), le("DBPASSWD")
	if len(faltam) > 0 {
		return nil, fmt.Errorf("faltam as variáveis %s", strings.Join(faltam, ", "))
	}
	if len(m.segredo) < 32 {
		return nil, errors.New("MURAL_SEGREDO precisa de pelo menos 32 caracteres (openssl rand -hex 32)")
	}
	var err error
	if m.db, err = abrirBanco(s, porta, n, u, p); err != nil {
		return nil, err
	}
	m.rotas()
	go m.carteiro()
	go m.faxina()
	return m, nil
}

// Fechar espera os avisos que faltam, por pouco tempo.
func (m *Mural) Fechar() {
	close(m.fila)
	select {
	case <-m.fim:
	case <-time.After(20 * time.Second):
	}
}

func (m *Mural) faxina() {
	for {
		for _, q := range []string{`DELETE FROM codigos WHERE criado < UTC_TIMESTAMP() - INTERVAL 1 DAY`, `DELETE FROM sessoes WHERE usada < UTC_TIMESTAMP() - INTERVAL 180 DAY`} {
			if _, err := m.db.Exec(q); err != nil {
				slog.Error("limpando o mural", "erro", err)
			}
		}
		m.limites.limpar()
		time.Sleep(time.Hour)
	}
}

func (m *Mural) daEquipe(email string) bool { return slices.Contains(m.equipe, email) }

// --- Limites -----------------------------------------------------------------

type limites struct {
	mu sync.Mutex
	v  map[string][]time.Time
}

// passou conta mais um e diz se já são mais de n no período.
func (l *limites) passou(chave string, n int, em time.Duration) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.v == nil {
		l.v = map[string][]time.Time{}
	}
	corte := time.Now().Add(-em)
	ts := slices.DeleteFunc(l.v[chave], func(t time.Time) bool { return t.Before(corte) })
	if len(ts) >= n {
		l.v[chave] = ts
		return true
	}
	l.v[chave] = append(ts, time.Now())
	return false
}

func (l *limites) limpar() {
	l.mu.Lock()
	defer l.mu.Unlock()
	for k, ts := range l.v {
		if len(ts) == 0 || time.Since(ts[len(ts)-1]) > 24*time.Hour {
			delete(l.v, k)
		}
	}
}

// ip só serve para os limites: quem conseguir mentir aqui ainda esbarra nos limites por e-mail e no geral.
func ip(r *http.Request) string {
	if x := net.ParseIP(r.Header.Get("CF-Connecting-IP")); x != nil {
		if x.To4() == nil {
			return x.Mask(net.CIDRMask(64, 128)).String()
		}
		return x.String()
	}
	if x := strings.Split(r.Header.Get("X-Forwarded-For"), ","); strings.TrimSpace(x[0]) != "" {
		return strings.TrimSpace(x[0])
	}
	h, _, _ := net.SplitHostPort(r.RemoteAddr)
	return h
}

// --- Pedidos -----------------------------------------------------------------

type falha struct {
	codigo string
	status int
}

func (f falha) Error() string { return f.codigo }

var (
	errEntrar   = falha{"entrar", 401}
	errProibido = falha{"proibido", 403}
	errNaoHa    = falha{"nao-ha", 404}
	errDemais   = falha{"demais", 429}
	errInvalido = falha{"invalido", 400}
)

type pessoa struct {
	id          int64
	email, nome string
	lingua      lingua.Lingua
	equipe      bool
}

const cookie = "mural"

func (m *Mural) quem(r *http.Request) *pessoa {
	k, err := r.Cookie(cookie)
	if err != nil {
		return nil
	}
	h := sha256.Sum256([]byte(k.Value))
	p, l := &pessoa{}, ""
	var criada, usada time.Time
	if m.db.QueryRowContext(r.Context(), `SELECT p.id, p.email, p.nome, p.lingua, s.criada, s.usada FROM sessoes s JOIN pessoas p ON p.id = s.pessoa_id WHERE s.hash = ? AND p.bloqueada = 0`, h[:]).Scan(&p.id, &p.email, &p.nome, &l, &criada, &usada) != nil {
		return nil
	}
	p.lingua, p.equipe = lingua.Ler(l), m.daEquipe(p.email)
	if p.equipe && time.Since(criada) > 30*24*time.Hour {
		return nil
	}
	if time.Since(usada) > time.Hour {
		m.db.ExecContext(r.Context(), `UPDATE sessoes SET usada = UTC_TIMESTAMP() WHERE hash = ?`, h[:])
	}
	return p
}

type rota func(w http.ResponseWriter, r *http.Request, p *pessoa) (any, error)

const (
	livre = iota
	logado
	equipe
)

func (m *Mural) em(padrao string, quem int, f rota) {
	m.mux.HandleFunc(padrao, func(w http.ResponseWriter, r *http.Request) {
		v, err := any(nil), error(nil)
		p := m.quem(r)
		switch {
		// O cabeçalho próprio só sai de uma página do site: outro site não consegue agir em nome da pessoa.
		case r.Method != http.MethodGet && r.Header.Get("X-Mural") != "1":
			err = errProibido
		case quem >= logado && p == nil:
			err = errEntrar
		case quem == equipe && !p.equipe:
			err = errProibido
		default:
			v, err = f(w, r, p)
		}
		if err == nil && v == nil {
			return // a rota já respondeu
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		var x falha
		var grande *http.MaxBytesError
		switch {
		case err == nil:
		case errors.As(err, &x):
		case errors.As(err, &grande):
			x = falha{"grande", 413}
		case errors.Is(err, sql.ErrNoRows):
			x = errNaoHa
		default:
			slog.Error("mural", "rota", padrao, "erro", err)
			x = falha{"interno", 500}
		}
		if err != nil {
			w.WriteHeader(x.status)
			v = map[string]string{"erro": x.codigo}
		}
		json.NewEncoder(w).Encode(v)
	})
}

func (m *Mural) ServeHTTP(w http.ResponseWriter, r *http.Request) { m.mux.ServeHTTP(w, r) }

func ler(w http.ResponseWriter, r *http.Request, max int64, v any) error {
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, max)).Decode(v)
	var grande *http.MaxBytesError
	if err != nil && !errors.As(err, &grande) {
		return errInvalido
	}
	return err
}

func numero(r *http.Request, nome string) int { n, _ := strconv.Atoi(r.PathValue(nome)); return n }

// linha limpa um texto de uma linha só; paragrafos guarda as quebras. Os dois tiram caracteres de controle e de direção.
func linha(s string, n int) string { return encurtar(strings.Join(strings.Fields(limpo(s)), " "), n) }

var muitasLinhas = regexp.MustCompile(`\n{3,}`)

func paragrafos(s string) string {
	return strings.TrimSpace(muitasLinhas.ReplaceAllString(limpo(strings.ReplaceAll(s, "\r\n", "\n")), "\n\n"))
}

func limpo(s string) string {
	return strings.Map(func(r rune) rune {
		if r == '\n' || r == '\t' {
			return r
		}
		if unicode.IsControl(r) || r == utf8.RuneError || r >= 0x202A && r <= 0x202E || r >= 0x2066 && r <= 0x2069 {
			return -1
		}
		return r
	}, s)
}

var (
	tipos  = []string{"problema", "ideia", "melhoria"}
	versao = regexp.MustCompile(`^[0-9A-Za-z.+-]{1,20}$`)
)

func linguaCurta(l lingua.Lingua) string { return l.Diz("pt", "en", "de") }

// --- Quem está escrevendo ----------------------------------------------------

func (m *Mural) hashCodigo(email, c string) []byte {
	h := sha256.Sum256([]byte(string(m.segredo) + "\x00" + email + "\x00" + c))
	return h[:]
}

func (m *Mural) pedirCodigo(w http.ResponseWriter, r *http.Request, _ *pessoa) (any, error) {
	var q struct{ Email, Lingua string }
	if err := ler(w, r, 4<<10, &q); err != nil {
		return nil, err
	}
	e := strings.ToLower(strings.TrimSpace(q.Email))
	_, dom, _ := strings.Cut(e, "@")
	if x, err := mail.ParseAddress(e); err != nil || x.Address != e || len(e) > 190 || !strings.Contains(dom, ".") || strings.ContainsAny(e, "\"\\ \r\n") {
		return nil, falha{"email", 400}
	}
	if m.limites.passou("codigo "+ip(r), 10, time.Hour) || m.limites.passou("codigo "+e, 4, time.Hour) || m.limites.passou("codigo", 300, time.Hour) {
		return nil, errDemais
	}
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return nil, err
	}
	c := fmt.Sprintf("%06d", n)
	if _, err := m.db.ExecContext(r.Context(), `REPLACE INTO codigos (email, hash, tentativas, criado) VALUES (?, ?, 0, UTC_TIMESTAMP())`, e, m.hashCodigo(e, c)); err != nil {
		return nil, err
	}
	if err := m.mandar(e, m.cartaDoCodigo(lingua.Ler(q.Lingua), c[:3]+" "+c[3:])); err != nil {
		slog.Error("mandando o código do mural", "erro", err)
		return nil, falha{"envio", 502}
	}
	return map[string]bool{"ok": true}, nil
}

func (m *Mural) confirmar(w http.ResponseWriter, r *http.Request, _ *pessoa) (any, error) {
	var q struct{ Email, Codigo, Nome, Lingua string }
	if err := ler(w, r, 4<<10, &q); err != nil {
		return nil, err
	}
	e, c := strings.ToLower(strings.TrimSpace(q.Email)), strings.Map(func(r rune) rune {
		if r < '0' || r > '9' {
			return -1
		}
		return r
	}, q.Codigo)
	nome := linha(q.Nome, 60)
	if utf8.RuneCountInString(nome) < 2 || strings.Contains(nome, "@") {
		return nil, falha{"nome", 400}
	}
	if m.limites.passou("confirmar "+ip(r), 40, time.Hour) {
		return nil, errDemais
	}
	// A tentativa conta antes de comparar: muitas ao mesmo tempo não passam do limite.
	x, err := m.db.ExecContext(r.Context(), `UPDATE codigos SET tentativas = tentativas + 1 WHERE email = ? AND tentativas < 6 AND criado > UTC_TIMESTAMP() - INTERVAL 15 MINUTE`, e)
	if err != nil {
		return nil, err
	}
	var h []byte
	if n, _ := x.RowsAffected(); n != 1 || m.db.QueryRowContext(r.Context(), `SELECT hash FROM codigos WHERE email = ?`, e).Scan(&h) != nil || subtle.ConstantTimeCompare(h, m.hashCodigo(e, c)) != 1 {
		return nil, falha{"codigo", 400}
	}
	b := make([]byte, 32)
	rand.Read(b)
	t := base64.RawURLEncoding.EncodeToString(b)
	l := lingua.Ler(q.Lingua)
	err = juntos(r.Context(), m.db, func(tx *sql.Tx) error {
		if x, err := tx.Exec(`DELETE FROM codigos WHERE email = ? AND hash = ?`, e, h); err != nil {
			return err
		} else if n, _ := x.RowsAffected(); n != 1 {
			return falha{"codigo", 400} // dois pedidos com o mesmo código: só um entra
		}
		if _, err := tx.Exec(`INSERT INTO pessoas (email, nome, lingua, criada) VALUES (?, ?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE nome = VALUES(nome), lingua = VALUES(lingua)`, e, nome, linguaCurta(l)); err != nil {
			return err
		}
		var id int64
		var fora bool
		if err := tx.QueryRow(`SELECT id, bloqueada FROM pessoas WHERE email = ?`, e).Scan(&id, &fora); err != nil {
			return err
		}
		if fora {
			return falha{"bloqueado", 403}
		}
		s := sha256.Sum256([]byte(t))
		_, err := tx.Exec(`INSERT INTO sessoes (hash, pessoa_id, criada, usada) VALUES (?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`, s[:], id)
		return err
	})
	if err != nil {
		return nil, err
	}
	m.porCookie(w, t, 180*24*3600)
	return eu{nome, e, m.daEquipe(e)}, nil
}

type eu struct {
	Nome   string `json:"nome"`
	Email  string `json:"email"`
	Equipe bool   `json:"equipe"`
}

func (m *Mural) porCookie(w http.ResponseWriter, v string, idade int) {
	http.SetCookie(w, &http.Cookie{Name: cookie, Value: v, Path: "/api/mural", MaxAge: idade, HttpOnly: true, Secure: m.seguro, SameSite: http.SameSiteStrictMode})
}

func (m *Mural) quemSou(w http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	if p == nil {
		return struct{}{}, nil
	}
	return eu{p.nome, p.email, p.equipe}, nil
}

func (m *Mural) sair(w http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	if k, err := r.Cookie(cookie); err == nil {
		h := sha256.Sum256([]byte(k.Value))
		if _, err := m.db.ExecContext(r.Context(), `DELETE FROM sessoes WHERE hash = ?`, h[:]); err != nil {
			return nil, err
		}
	}
	m.porCookie(w, "", -1)
	return struct{}{}, nil
}

// esquecer apaga os dados da pessoa. O que já foi publicado continua, sem o nome.
func (m *Mural) esquecer(w http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	err := juntos(r.Context(), m.db, func(tx *sql.Tx) error {
		for _, q := range []string{`DELETE FROM relatos WHERE pessoa_id = ? AND publicado = 0`, `DELETE FROM comentarios WHERE pessoa_id = ? AND publicado = 0`,
			`UPDATE relatos SET nome = '' WHERE pessoa_id = ?`, `UPDATE comentarios SET nome = '' WHERE pessoa_id = ?`, `DELETE FROM pessoas WHERE id = ?`} {
			if _, err := tx.Exec(q, p.id); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	m.porCookie(w, "", -1)
	return struct{}{}, nil
}

func (m *Mural) parar(w http.ResponseWriter, r *http.Request, _ *pessoa) (any, error) {
	var q struct {
		Relato int
		Pessoa int64
		Chave  string
	}
	if err := ler(w, r, 1<<10, &q); err != nil {
		return nil, err
	}
	if subtle.ConstantTimeCompare([]byte(q.Chave), []byte(m.chaveParar(q.Relato, q.Pessoa))) != 1 {
		return nil, errInvalido
	}
	_, err := m.db.ExecContext(r.Context(), `DELETE FROM acompanham WHERE relato_id = ? AND pessoa_id = ?`, q.Relato, q.Pessoa)
	return struct{}{}, err
}
