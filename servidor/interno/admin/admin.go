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
	codigo string                 // do primeiro acesso; vale enquanto não houver administrador
	provas map[[32]byte]time.Time // sessões que provaram de novo quem são; reiniciar só faz pedir outra vez
	conta  sync.Mutex
}

type Admin struct {
	ID         int64      `json:"id"`
	Usuario    string     `json:"usuario"`
	Nome       string     `json:"nome"`
	Sobrenome  string     `json:"sobrenome"`
	Email      string     `json:"email"` // recebe o link para criar outra senha
	Foto       string     `json:"foto"`  // a versão dela; vazio sem foto
	Criado     time.Time  `json:"criado"`
	Visto      *time.Time `json:"visto"`
	DuasEtapas bool       `json:"duasEtapas"`
	Chaves     int        `json:"chaves"`
	Confirmada time.Time  `json:"-"` // quando esta sessão provou quem é: ao entrar ou depois
	sessao     [32]byte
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

// SenhaAceita diz se a senha serve para o painel.
func SenhaAceita(senha string) error {
	if len([]rune(senha)) < SenhaMin {
		return correio.ErrPedido(fmt.Sprintf("a senha do painel precisa de %d caracteres ou mais", SenhaMin))
	}
	if len(senha) > 512 {
		return correio.ErrPedido("a senha é longa demais")
	}
	return nil
}

func cifrarSenha(senha string) ([]byte, error) {
	if err := SenhaAceita(senha); err != nil {
		return nil, err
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

// Conferir diz de quem são o usuário e a senha.
func (s *Servico) Conferir(ctx context.Context, usuario, senha string) (*Admin, error) {
	a := &Admin{}
	h := make([]byte, 48) // com usuário desconhecido, faz a mesma conta e leva o mesmo tempo
	err := s.BD.QueryRowContext(ctx, `SELECT id, usuario, senha FROM admins WHERE usuario = ?`, strings.ToLower(strings.TrimSpace(usuario))).Scan(&a.ID, &a.Usuario, &h)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if len(senha) > 512 || len(h) != 48 {
		return nil, ErrLogin
	}
	k, errK := derivar(senha, h[:16])
	if errK != nil {
		return nil, errK
	}
	if subtle.ConstantTimeCompare(k, h[16:]) != 1 || err != nil {
		return nil, ErrLogin
	}
	return a, nil
}

// Entrar abre a sessão de quem já provou quem é e devolve o valor do cookie.
func (s *Servico) Entrar(ctx context.Context, id int64, navegador string) (string, error) {
	token := make([]byte, 32)
	rand.Read(token)
	sid := sha256.Sum256(token)
	if r := []rune(navegador); len(r) > 250 {
		navegador = string(r[:250])
	}
	_, err := s.BD.ExecContext(ctx, `INSERT INTO admin_sessoes (id, admin_id, navegador, expira_em) VALUES (?,?,?,?)`, sid[:], id, navegador, time.Now().UTC().Add(Validade))
	return base64.RawURLEncoding.EncodeToString(token), err
}

// Confirmar anota que a sessão acabou de provar de novo quem é.
func (s *Servico) Confirmar(a *Admin) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.provas == nil {
		s.provas = map[[32]byte]time.Time{}
	}
	s.provas[a.sessao] = time.Now()
}

// EncerrarOutras derruba as outras sessões da pessoa.
func (s *Servico) EncerrarOutras(ctx context.Context, eu *Admin) error {
	_, err := s.BD.ExecContext(ctx, `DELETE FROM admin_sessoes WHERE admin_id = ? AND id <> ?`, eu.ID, eu.sessao[:])
	return err
}

// Abrir valida o cookie do painel.
func (s *Servico) Abrir(ctx context.Context, cookie string) (*Admin, error) {
	token, err := base64.RawURLEncoding.DecodeString(cookie)
	if err != nil || len(token) != 32 {
		return nil, ErrSessao
	}
	a := &Admin{sessao: sha256.Sum256(token)}
	var vista time.Time
	err = s.BD.QueryRowContext(ctx, `SELECT a.id, a.usuario, s.vista_em, s.criada_em FROM admin_sessoes s JOIN admins a ON a.id = s.admin_id WHERE s.id = ? AND s.expira_em > UTC_TIMESTAMP() AND s.vista_em > ?`,
		a.sessao[:], time.Now().UTC().Add(-parado)).Scan(&a.ID, &a.Usuario, &vista, &a.Confirmada)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrSessao
	} else if err != nil {
		return nil, err
	}
	if time.Since(vista) > time.Minute {
		s.BD.ExecContext(ctx, `UPDATE admin_sessoes SET vista_em = UTC_TIMESTAMP() WHERE id = ?`, a.sessao[:])
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if p, tem := s.provas[a.sessao]; tem {
		a.Confirmada = p
	}
	return a, nil
}

func (s *Servico) Sair(ctx context.Context, a *Admin) error {
	_, err := s.BD.ExecContext(ctx, `DELETE FROM admin_sessoes WHERE id = ?`, a.sessao[:])
	return err
}

func (s *Servico) Listar(ctx context.Context) ([]Admin, error) {
	rs, err := s.BD.QueryContext(ctx, `SELECT a.id, a.usuario, COALESCE(MAX(f.nome), ''), COALESCE(MAX(f.sobrenome), ''), COALESCE(MAX(f.foto_versao), ''), a.criado_em, MAX(s.vista_em), EXISTS (SELECT 1 FROM admin_protecao p WHERE p.conta_id = a.id AND p.totp_desde IS NOT NULL), (SELECT COUNT(*) FROM admin_chaves k WHERE k.conta_id = a.id) FROM admins a LEFT JOIN admin_perfis f ON f.conta_id = a.id LEFT JOIN admin_sessoes s ON s.admin_id = a.id GROUP BY a.id ORDER BY a.usuario`)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r := []Admin{}
	for rs.Next() {
		var a Admin
		if err := rs.Scan(&a.ID, &a.Usuario, &a.Nome, &a.Sobrenome, &a.Foto, &a.Criado, &a.Visto, &a.DuasEtapas, &a.Chaves); err != nil {
			return nil, err
		}
		r = append(r, a)
	}
	return r, rs.Err()
}

const lerPerfil = `SELECT a.id, a.usuario, a.criado_em, COALESCE(f.nome, ''), COALESCE(f.sobrenome, ''), COALESCE(f.email, ''), COALESCE(f.foto_versao, '') FROM admins a LEFT JOIN admin_perfis f ON f.conta_id = a.id WHERE `

func (a *Admin) perfil() []any {
	return []any{&a.ID, &a.Usuario, &a.Criado, &a.Nome, &a.Sobrenome, &a.Email, &a.Foto}
}

func (s *Servico) Perfil(ctx context.Context, id int64) (*Admin, error) {
	a := &Admin{}
	return a, s.BD.QueryRowContext(ctx, lerPerfil+`a.id = ?`, id).Scan(a.perfil()...)
}

// Email é o endereço de recuperação, ou vazio.
func (s *Servico) Email(ctx context.Context, id int64) (e string) {
	s.BD.QueryRowContext(ctx, `SELECT email FROM admin_perfis WHERE conta_id = ?`, id).Scan(&e)
	return
}

// PorEmail acha quem usa o endereço para recuperar a senha.
func (s *Servico) PorEmail(ctx context.Context, email string) ([]Admin, error) {
	rs, err := s.BD.QueryContext(ctx, lerPerfil+`f.email = ? AND f.email <> '' ORDER BY a.id`, email)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	var l []Admin
	for rs.Next() {
		var a Admin
		if err := rs.Scan(a.perfil()...); err != nil {
			return nil, err
		}
		l = append(l, a)
	}
	return l, rs.Err()
}

func (s *Servico) DefinirNome(ctx context.Context, id int64, nome, sobrenome string) error {
	_, err := s.BD.ExecContext(ctx, `INSERT INTO admin_perfis (conta_id, nome, sobrenome) VALUES (?,?,?) ON DUPLICATE KEY UPDATE nome = VALUES(nome), sobrenome = VALUES(sobrenome)`, id, nome, sobrenome)
	return err
}

func (s *Servico) DefinirEmail(ctx context.Context, id int64, email string) error {
	_, err := s.BD.ExecContext(ctx, `INSERT INTO admin_perfis (conta_id, email) VALUES (?,?) ON DUPLICATE KEY UPDATE email = VALUES(email)`, id, email)
	return err
}

func (s *Servico) DefinirFoto(ctx context.Context, id int64, versao string, foto []byte) error {
	_, err := s.BD.ExecContext(ctx, `INSERT INTO admin_perfis (conta_id, foto_versao, foto) VALUES (?,?,?) ON DUPLICATE KEY UPDATE foto_versao = VALUES(foto_versao), foto = VALUES(foto)`, id, versao, foto)
	return err
}

func (s *Servico) Foto(ctx context.Context, id int64) (b []byte, err error) {
	err = s.BD.QueryRowContext(ctx, `SELECT foto FROM admin_perfis WHERE conta_id = ?`, id).Scan(&b)
	return
}

// DefinirSenha cria outra senha para quem a recuperou, e derruba todas as sessões da pessoa.
func (s *Servico) DefinirSenha(ctx context.Context, id int64, nova string) error {
	h, err := cifrarSenha(nova)
	if err != nil {
		return err
	}
	if _, err := s.BD.ExecContext(ctx, `UPDATE admins SET senha = ? WHERE id = ?`, h, id); err != nil {
		return err
	}
	_, err = s.BD.ExecContext(ctx, `DELETE FROM admin_sessoes WHERE admin_id = ?`, id)
	return err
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
	return s.EncerrarOutras(ctx, eu)
}

func (s *Servico) Limpar(ctx context.Context) {
	s.BD.ExecContext(ctx, `DELETE FROM admin_sessoes WHERE expira_em < UTC_TIMESTAMP()`)
	s.BD.ExecContext(ctx, `DELETE FROM admin_codigos WHERE expira_em < UTC_TIMESTAMP()`)
	s.BD.ExecContext(ctx, `DELETE FROM admin_confiaveis WHERE expira_em < UTC_TIMESTAMP()`)
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, t := range s.provas {
		if time.Since(t) > Validade {
			delete(s.provas, k)
		}
	}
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
