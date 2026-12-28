// Pacote admin cuida do painel do administrador: quem entra nele e os ajustes que ele salva.
// O login é próprio, separado das caixas, para funcionar mesmo com o servidor de e-mail mal
// configurado.
package admin

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base32"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
	"strings"
	"sync"
	"time"

	"hmail/interno/config"
	"hmail/interno/correio"
)

const (
	Validade = 12 * time.Hour
	parado   = 2 * time.Hour // sem uso, a sessão do painel acaba antes
	voltas   = 600_000
	SenhaMin = 12
)

var (
	ErrSessao = errors.New("entre no painel")
	ErrLogin  = errors.New("usuário ou senha incorretos")
	ErrCodigo = errors.New("código incorreto. Ele está no registro (log) do contêiner do Hmail")
	ErrExiste = correio.ErrPedido("já existe um administrador com esse nome")
	ehUsuario = regexp.MustCompile(`^[a-z0-9][a-z0-9._@-]{1,99}$`)
)

type Servico struct {
	BD      *sql.DB
	Segredo []byte

	mu     sync.Mutex
	codigo string // do primeiro acesso; vale enquanto não houver administrador
	conta  sync.Mutex
}

type Admin struct {
	ID      int64      `json:"id"`
	Usuario string     `json:"usuario"`
	Criado  time.Time  `json:"criado"`
	Visto   *time.Time `json:"visto"`
	sessao  [32]byte
}

// Falta diz se ainda não há administrador; nesse caso deixa o código do primeiro acesso no registro.
func (s *Servico) Falta(ctx context.Context) (bool, error) {
	var n int
	if err := s.BD.QueryRowContext(ctx, `SELECT COUNT(*) FROM admins`).Scan(&n); err != nil {
		return false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if n > 0 {
		s.codigo = ""
		return false, nil
	}
	if s.codigo == "" {
		b := make([]byte, 10)
		rand.Read(b)
		c := base32.StdEncoding.EncodeToString(b)
		s.codigo = c[:4] + "-" + c[4:8] + "-" + c[8:12] + "-" + c[12:]
		slog.Warn("ainda não há administrador: abra /admin e use este código", "codigo", s.codigo)
	}
	return true, nil
}

// Primeiro cria o administrador inicial, com o código do registro.
func (s *Servico) Primeiro(ctx context.Context, codigo, usuario, senha string) error {
	// Uma criação por vez: dois pedidos juntos não criam dois "primeiros".
	s.conta.Lock()
	defer s.conta.Unlock()
	if falta, err := s.Falta(ctx); err != nil {
		return err
	} else if !falta {
		return correio.ErrPedido("o painel já tem um administrador; entre com ele")
	}
	s.mu.Lock()
	certo := s.codigo
	s.mu.Unlock()
	so := func(x string) string { return strings.NewReplacer("-", "", " ", "").Replace(strings.ToUpper(x)) }
	if subtle.ConstantTimeCompare([]byte(so(codigo)), []byte(so(certo))) != 1 {
		return ErrCodigo
	}
	return s.Criar(ctx, usuario, senha)
}

func derivar(senha string, sal []byte) ([]byte, error) {
	return pbkdf2.Key(sha256.New, senha, sal, voltas, 32)
}

func cifrarSenha(senha string) ([]byte, error) {
	if len([]rune(senha)) < SenhaMin {
		return nil, correio.ErrPedido(fmt.Sprintf("a senha do painel precisa de %d caracteres ou mais", SenhaMin))
	}
	if len(senha) > 512 {
		return nil, correio.ErrPedido("a senha é longa demais")
	}
	sal := make([]byte, 16)
	rand.Read(sal)
	k, err := derivar(senha, sal)
	return append(sal, k...), err
}

func (s *Servico) Criar(ctx context.Context, usuario, senha string) error {
	usuario = strings.ToLower(strings.TrimSpace(usuario))
	if !ehUsuario.MatchString(usuario) {
		return correio.ErrPedido("use letras, números, ponto, traço ou @ no nome de usuário")
	}
	h, err := cifrarSenha(senha)
	if err != nil {
		return err
	}
	r, err := s.BD.ExecContext(ctx, `INSERT IGNORE INTO admins (usuario, senha) VALUES (?, ?)`, usuario, h)
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return ErrExiste
	}
	return nil
}

// Entrar confere a senha e devolve o valor do cookie.
func (s *Servico) Entrar(ctx context.Context, usuario, senha, navegador string) (string, error) {
	var id int64
	h := make([]byte, 48) // com usuário desconhecido, faz a mesma conta e leva o mesmo tempo
	err := s.BD.QueryRowContext(ctx, `SELECT id, senha FROM admins WHERE usuario = ?`, strings.ToLower(strings.TrimSpace(usuario))).Scan(&id, &h)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	if len(senha) > 512 || len(h) != 48 {
		return "", ErrLogin
	}
	k, errK := derivar(senha, h[:16])
	if errK != nil {
		return "", errK
	}
	if subtle.ConstantTimeCompare(k, h[16:]) != 1 || err != nil {
		return "", ErrLogin
	}
	token := make([]byte, 32)
	rand.Read(token)
	sid := sha256.Sum256(token)
	if r := []rune(navegador); len(r) > 250 {
		navegador = string(r[:250])
	}
	_, err = s.BD.ExecContext(ctx, `INSERT INTO admin_sessoes (id, admin_id, navegador, expira_em) VALUES (?,?,?,?)`, sid[:], id, navegador, time.Now().UTC().Add(Validade))
	return base64.RawURLEncoding.EncodeToString(token), err
}

// Abrir valida o cookie do painel.
func (s *Servico) Abrir(ctx context.Context, cookie string) (*Admin, error) {
	token, err := base64.RawURLEncoding.DecodeString(cookie)
	if err != nil || len(token) != 32 {
		return nil, ErrSessao
	}
	a := &Admin{sessao: sha256.Sum256(token)}
	var vista time.Time
	err = s.BD.QueryRowContext(ctx, `SELECT a.id, a.usuario, s.vista_em FROM admin_sessoes s JOIN admins a ON a.id = s.admin_id WHERE s.id = ? AND s.expira_em > UTC_TIMESTAMP() AND s.vista_em > ?`,
		a.sessao[:], time.Now().UTC().Add(-parado)).Scan(&a.ID, &a.Usuario, &vista)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrSessao
	} else if err != nil {
		return nil, err
	}
	if time.Since(vista) > time.Minute {
		s.BD.ExecContext(ctx, `UPDATE admin_sessoes SET vista_em = UTC_TIMESTAMP() WHERE id = ?`, a.sessao[:])
	}
	return a, nil
}

func (s *Servico) Sair(ctx context.Context, a *Admin) error {
	_, err := s.BD.ExecContext(ctx, `DELETE FROM admin_sessoes WHERE id = ?`, a.sessao[:])
	return err
}

func (s *Servico) Listar(ctx context.Context) ([]Admin, error) {
	rs, err := s.BD.QueryContext(ctx, `SELECT a.id, a.usuario, a.criado_em, MAX(s.vista_em) FROM admins a LEFT JOIN admin_sessoes s ON s.admin_id = a.id GROUP BY a.id ORDER BY a.usuario`)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r := []Admin{}
	for rs.Next() {
		var a Admin
		if err := rs.Scan(&a.ID, &a.Usuario, &a.Criado, &a.Visto); err != nil {
			return nil, err
		}
		r = append(r, a)
	}
	return r, rs.Err()
}

// Remover tira outro administrador. Ninguém remove a si mesmo, então sempre sobra um.
func (s *Servico) Remover(ctx context.Context, eu *Admin, id int64) error {
	if id == eu.ID {
		return correio.ErrPedido("você não pode remover a si mesmo")
	}
	_, err := s.BD.ExecContext(ctx, `DELETE FROM admins WHERE id = ?`, id)
	return err
}

// TrocarSenha muda a própria senha e derruba as outras sessões.
func (s *Servico) TrocarSenha(ctx context.Context, eu *Admin, atual, nova string) error {
	var h []byte
	if err := s.BD.QueryRowContext(ctx, `SELECT senha FROM admins WHERE id = ?`, eu.ID).Scan(&h); err != nil {
		return err
	}
	if len(h) != 48 || len(atual) > 512 {
		return correio.ErrPedido("a senha atual não confere")
	}
	k, err := derivar(atual, h[:16])
	if err != nil {
		return err
	}
	if subtle.ConstantTimeCompare(k, h[16:]) != 1 {
		return correio.ErrPedido("a senha atual não confere")
	}
	n, err := cifrarSenha(nova)
	if err != nil {
		return err
	}
	if _, err := s.BD.ExecContext(ctx, `UPDATE admins SET senha = ? WHERE id = ?`, n, eu.ID); err != nil {
		return err
	}
	_, err = s.BD.ExecContext(ctx, `DELETE FROM admin_sessoes WHERE admin_id = ? AND id <> ?`, eu.ID, eu.sessao[:])
	return err
}

func (s *Servico) Limpar(ctx context.Context) {
	s.BD.ExecContext(ctx, `DELETE FROM admin_sessoes WHERE expira_em < UTC_TIMESTAMP()`)
}

// Esquecer apaga os administradores, para recomeçar com um código novo.
func Esquecer(ctx context.Context, bd *sql.DB) (int64, error) {
	r, err := bd.ExecContext(ctx, `DELETE FROM admins`)
	if err != nil {
		return 0, err
	}
	return r.RowsAffected()
}

// ---- ajustes ----

type segredos struct {
	MailcowChave string `json:"mailcowChave"`
	AvisosSenha  string `json:"avisosSenha"`
}

func (s *Servico) cofre() (cipher.AEAD, error) {
	k, err := hkdf.Key(sha256.New, s.Segredo, nil, "hmail/ajustes/v1", 32)
	if err != nil {
		return nil, err
	}
	b, err := aes.NewCipher(k)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(b)
}

// Ler devolve os ajustes salvos pelo painel; tem é falso se nada foi salvo ainda.
func (s *Servico) Ler(ctx context.Context) (a config.Ajustes, tem bool, err error) {
	var v, c []byte
	err = s.BD.QueryRowContext(ctx, `SELECT valores, segredos FROM ajustes`).Scan(&v, &c)
	if errors.Is(err, sql.ErrNoRows) {
		return a, false, nil
	} else if err != nil {
		return a, false, err
	}
	if err := json.Unmarshal(v, &a); err != nil {
		return a, false, fmt.Errorf("lendo os ajustes: %w", err)
	}
	aead, err := s.cofre()
	if err != nil {
		return a, false, err
	}
	if len(c) < aead.NonceSize() {
		return a, false, errors.New("os segredos dos ajustes estão danificados")
	}
	b, err := aead.Open(nil, c[:aead.NonceSize()], c[aead.NonceSize():], nil)
	if err != nil {
		return a, false, errors.New("não foi possível abrir os segredos dos ajustes: o HMAIL_SEGREDO mudou")
	}
	var x segredos
	if err := json.Unmarshal(b, &x); err != nil {
		return a, false, err
	}
	a.MailcowChave, a.AvisosSenha = x.MailcowChave, x.AvisosSenha
	return a, true, nil
}

func (s *Servico) Gravar(ctx context.Context, quem string, a config.Ajustes) error {
	v, err := json.Marshal(a)
	if err != nil {
		return err
	}
	b, err := json.Marshal(segredos{a.MailcowChave, a.AvisosSenha})
	if err != nil {
		return err
	}
	aead, err := s.cofre()
	if err != nil {
		return err
	}
	nonce := make([]byte, aead.NonceSize())
	rand.Read(nonce)
	_, err = s.BD.ExecContext(ctx, `REPLACE INTO ajustes (valores, segredos, alterado_por) VALUES (?, ?, ?)`, string(v), aead.Seal(nonce, nonce, b, nil), quem)
	return err
}

// Descartar volta a valer o que está nas variáveis de ambiente.
func (s *Servico) Descartar(ctx context.Context) error {
	_, err := s.BD.ExecContext(ctx, `DELETE FROM ajustes`)
	return err
}

// Alterado diz quando e por quem os ajustes foram salvos.
func (s *Servico) Alterado(ctx context.Context) (quando *time.Time, quem string) {
	s.BD.QueryRowContext(ctx, `SELECT alterado_em, alterado_por FROM ajustes`).Scan(&quando, &quem)
	return
}
