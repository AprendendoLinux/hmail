// Pacote sessao guarda os logins. A senha da caixa (necessária para falar IMAP)
// fica cifrada com uma chave derivada do cookie do navegador e do segredo do
// servidor: quem copiar só o banco, ou só o segredo, não consegue abri-la.
package sessao

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"time"
)

const (
	Validade    = 30 * 24 * time.Hour // "Manter conectado"
	ValidadeDia = 12 * time.Hour
)

var ErrInvalida = errors.New("sessão inválida ou expirada")

type Sessoes struct {
	BD      *sql.DB
	Segredo []byte
}

type Sessao struct {
	ID      [32]byte
	ContaID int64
	Email   string
	Senha   string
}

func (s *Sessoes) cifra(token []byte) (cipher.AEAD, error) {
	return cifraDe(token, s.Segredo, "hmail/senha/v1")
}

func cifraDe(segredo, sal []byte, uso string) (cipher.AEAD, error) {
	chave, err := hkdf.Key(sha256.New, segredo, sal, uso, 32)
	if err != nil {
		return nil, err
	}
	b, err := aes.NewCipher(chave)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(b)
}

// Guardar cifra a senha só com o segredo do servidor, sem depender do cookie: é o que
// permite mandar uma mensagem programada com a pessoa fora. Existe só enquanto houver envio
// programado, e só abre junto com o mesmo id.
func (s *Sessoes) Guardar(senha, id string) ([]byte, error) {
	aead, err := cifraDe(s.Segredo, nil, "hmail/programado/v1")
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, aead.NonceSize())
	rand.Read(nonce)
	return aead.Seal(nonce, nonce, []byte(senha), []byte(id)), nil
}

func (s *Sessoes) Recuperar(cifrada []byte, id string) (string, error) {
	aead, err := cifraDe(s.Segredo, nil, "hmail/programado/v1")
	if err != nil {
		return "", err
	}
	if len(cifrada) < aead.NonceSize() {
		return "", ErrInvalida
	}
	senha, err := aead.Open(nil, cifrada[:aead.NonceSize()], cifrada[aead.NonceSize():], []byte(id))
	if err != nil {
		return "", ErrInvalida
	}
	return string(senha), nil
}

// Criar registra o login e devolve o valor do cookie.
func (s *Sessoes) Criar(ctx context.Context, contaID int64, senha, navegador string, validade time.Duration) (string, error) {
	token := make([]byte, 32)
	rand.Read(token)
	id := sha256.Sum256(token)
	aead, err := s.cifra(token)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, aead.NonceSize())
	rand.Read(nonce)
	cifrada := aead.Seal(nonce, nonce, []byte(senha), id[:])
	if r := []rune(navegador); len(r) > 250 {
		navegador = string(r[:250])
	}
	_, err = s.BD.ExecContext(ctx, `INSERT INTO sessoes (id, conta_id, senha_cifrada, navegador, expira_em) VALUES (?,?,?,?,?)`,
		id[:], contaID, cifrada, navegador, time.Now().UTC().Add(validade))
	return base64.RawURLEncoding.EncodeToString(token), err
}

// Abrir valida o cookie e recupera a senha.
func (s *Sessoes) Abrir(ctx context.Context, cookie string) (*Sessao, error) {
	token, err := base64.RawURLEncoding.DecodeString(cookie)
	if err != nil || len(token) != 32 {
		return nil, ErrInvalida
	}
	x := &Sessao{ID: sha256.Sum256(token)}
	var cifrada []byte
	var vista time.Time
	err = s.BD.QueryRowContext(ctx, `SELECT s.conta_id, c.email, s.senha_cifrada, s.vista_em FROM sessoes s JOIN contas c ON c.id = s.conta_id
		WHERE s.id = ? AND s.expira_em > UTC_TIMESTAMP()`, x.ID[:]).Scan(&x.ContaID, &x.Email, &cifrada, &vista)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrInvalida
	} else if err != nil {
		return nil, err
	}
	aead, err := s.cifra(token)
	if err != nil {
		return nil, err
	}
	if len(cifrada) < aead.NonceSize() {
		return nil, ErrInvalida
	}
	senha, err := aead.Open(nil, cifrada[:aead.NonceSize()], cifrada[aead.NonceSize():], x.ID[:])
	if err != nil {
		return nil, ErrInvalida // o segredo do servidor mudou
	}
	x.Senha = string(senha)
	if time.Since(vista) > 5*time.Minute {
		s.BD.ExecContext(ctx, `UPDATE sessoes SET vista_em = UTC_TIMESTAMP() WHERE id = ?`, x.ID[:])
	}
	return x, nil
}

func (s *Sessoes) Encerrar(ctx context.Context, id [32]byte) error {
	_, err := s.BD.ExecContext(ctx, `DELETE FROM sessoes WHERE id = ?`, id[:])
	return err
}

// EncerrarDaConta derruba todas as sessões (usado quando a senha da caixa muda).
func (s *Sessoes) EncerrarDaConta(ctx context.Context, contaID int64) error {
	_, err := s.BD.ExecContext(ctx, `DELETE FROM sessoes WHERE conta_id = ?`, contaID)
	return err
}

// TrocarSenha guarda a senha nova na sessão deste cookie.
func (s *Sessoes) TrocarSenha(ctx context.Context, cookie, nova string) error {
	token, err := base64.RawURLEncoding.DecodeString(cookie)
	if err != nil || len(token) != 32 {
		return ErrInvalida
	}
	id := sha256.Sum256(token)
	aead, err := s.cifra(token)
	if err != nil {
		return err
	}
	nonce := make([]byte, aead.NonceSize())
	rand.Read(nonce)
	_, err = s.BD.ExecContext(ctx, `UPDATE sessoes SET senha_cifrada = ? WHERE id = ?`, aead.Seal(nonce, nonce, []byte(nova), id[:]), id[:])
	return err
}

// Aparelho é um login em uso.
type Aparelho struct {
	ID        string    `json:"id"`
	Navegador string    `json:"navegador"`
	Entrou    time.Time `json:"entrou"`
	Visto     time.Time `json:"visto"`
	Este      bool      `json:"este"`
}

func (s *Sessoes) Aparelhos(ctx context.Context, x *Sessao) ([]Aparelho, error) {
	rs, err := s.BD.QueryContext(ctx, `SELECT id, navegador, criada_em, vista_em FROM sessoes WHERE conta_id = ? AND expira_em > UTC_TIMESTAMP() ORDER BY id = ? DESC, vista_em DESC LIMIT 100`, x.ContaID, x.ID[:])
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r := []Aparelho{}
	for rs.Next() {
		var a Aparelho
		var id []byte
		if err := rs.Scan(&id, &a.Navegador, &a.Entrou, &a.Visto); err != nil {
			return nil, err
		}
		a.ID, a.Este = hex.EncodeToString(id), string(id) == string(x.ID[:])
		r = append(r, a)
	}
	return r, rs.Err()
}

// EncerrarOutras derruba as outras sessões da mesma conta: uma só, se vier o id, ou todas.
func (s *Sessoes) EncerrarOutras(ctx context.Context, x *Sessao, id string) error {
	if id == "" {
		_, err := s.BD.ExecContext(ctx, `DELETE FROM sessoes WHERE conta_id = ? AND id <> ?`, x.ContaID, x.ID[:])
		return err
	}
	b, err := hex.DecodeString(id)
	if err != nil {
		return nil
	}
	_, err = s.BD.ExecContext(ctx, `DELETE FROM sessoes WHERE conta_id = ? AND id = ? AND id <> ?`, x.ContaID, b, x.ID[:])
	return err
}

func (s *Sessoes) LimparVencidas(ctx context.Context) error {
	s.BD.ExecContext(ctx, `DELETE FROM codigos WHERE expira_em < UTC_TIMESTAMP()`)
	_, err := s.BD.ExecContext(ctx, `DELETE FROM sessoes WHERE expira_em < UTC_TIMESTAMP()`)
	return err
}
