// Pacote protecao guarda a segunda camada de segurança das caixas e do painel: o aplicativo autenticador, os
// códigos de reserva, os aparelhos de confiança e as chaves de acesso (passkeys).
package protecao

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/go-webauthn/webauthn/webauthn"

	"hmail/interno/sessao"
)

const (
	usoTOTP  = "hmail/totp/v1"
	usoSenha = "hmail/chave/v1"

	Reservas       = 10
	Confianca      = 30 * 24 * time.Hour
	EntreLembretes = 7 * 24 * time.Hour
	MaxChaves      = 20
)

var (
	ErrCodigo = errors.New("código errado")
	ErrUsado  = errors.New("código já usado")
	ErrChave  = errors.New("chave desconhecida")
)

type Servico struct {
	BD     *sql.DB
	Cofre  *sessao.Sessoes // cifra com o segredo do servidor
	Painel bool            // protege os administradores do painel, e não as caixas
}

// q aponta a consulta para as tabelas certas. As do painel são iguais às das caixas, com "admin_" na
// frente, e nelas conta_id é o administrador.
func (s *Servico) q(consulta string) string {
	if s.Painel {
		return strings.ReplaceAll(consulta, "@", "admin_")
	}
	return strings.ReplaceAll(consulta, "@", "")
}

// uso separa o que é cifrado para o painel: a caixa 1 e o administrador 1 não se confundem.
func (s *Servico) uso(u string) string {
	if s.Painel {
		return u + "/painel"
	}
	return u
}

type Chave struct {
	ID     int64      `json:"id"`
	Nome   string     `json:"nome"`
	Site   string     `json:"site"`
	Criada time.Time  `json:"criada"`
	Usada  *time.Time `json:"usada"`
}

type Estado struct {
	DuasEtapas bool       `json:"duasEtapas"`
	Desde      *time.Time `json:"desde"`
	Reservas   int        `json:"reservas"`   // códigos ainda não usados
	Confiaveis int        `json:"confiaveis"` // aparelhos que não pedem o código
	Chaves     []Chave    `json:"chaves"`
}

func (s *Servico) Estado(ctx context.Context, conta int64) (*Estado, error) {
	e := &Estado{Chaves: []Chave{}}
	err := s.BD.QueryRowContext(ctx, s.q(`SELECT totp_desde, (SELECT COUNT(*) FROM @reservas r WHERE r.conta_id = p.conta_id),
		(SELECT COUNT(*) FROM @confiaveis k WHERE k.conta_id = p.conta_id AND k.expira_em > UTC_TIMESTAMP()) FROM @protecao p WHERE conta_id = ?`), conta).Scan(&e.Desde, &e.Reservas, &e.Confiaveis)
	if errors.Is(err, sql.ErrNoRows) {
		return e, nil
	} else if err != nil {
		return nil, err
	}
	e.DuasEtapas = e.Desde != nil
	rs, err := s.BD.QueryContext(ctx, s.q(`SELECT id, nome, site, criada_em, usada_em FROM @chaves WHERE conta_id = ? ORDER BY id`), conta)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	for rs.Next() {
		var c Chave
		if err := rs.Scan(&c.ID, &c.Nome, &c.Site, &c.Criada, &c.Usada); err != nil {
			return nil, err
		}
		e.Chaves = append(e.Chaves, c)
	}
	return e, rs.Err()
}

// dono devolve o identificador aleatório da conta para as chaves de acesso, que não revela o e-mail.
func (s *Servico) dono(ctx context.Context, conta int64) ([]byte, error) {
	b := make([]byte, 32)
	rand.Read(b)
	if _, err := s.BD.ExecContext(ctx, s.q(`INSERT IGNORE INTO @protecao (conta_id, dono) VALUES (?,?)`), conta, b); err != nil {
		return nil, err
	}
	err := s.BD.QueryRowContext(ctx, s.q(`SELECT dono FROM @protecao WHERE conta_id = ?`), conta).Scan(&b)
	return b, err
}

// --- Aplicativo autenticador ----------------------------------------------------

func (s *Servico) DuasEtapas(ctx context.Context, conta int64) (bool, error) {
	var tem bool
	err := s.BD.QueryRowContext(ctx, s.q(`SELECT totp_desde IS NOT NULL FROM @protecao WHERE conta_id = ?`), conta).Scan(&tem)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return tem, err
}

// NovoApp prepara um segredo. Ele só passa a valer em Ativar, com um código que prove que o
// aplicativo foi cadastrado: até lá, o anterior continua.
func (s *Servico) NovoApp(email, emissor string) ([]byte, *App, error) {
	b := novoSegredo()
	x, err := montarApp(b, email, emissor)
	return b, x, err
}

func ConfereNovo(segredo []byte, codigo string) bool {
	return acharPasso(segredo, limpar(codigo), time.Now()) != 0
}

func (s *Servico) Ativar(ctx context.Context, conta int64, segredo []byte, codigo string) ([]string, error) {
	passo := acharPasso(segredo, limpar(codigo), time.Now())
	if passo == 0 {
		return nil, ErrCodigo
	}
	if _, err := s.dono(ctx, conta); err != nil {
		return nil, err
	}
	selado, err := s.Cofre.Selar(s.uso(usoTOTP), segredo, strconv.FormatInt(conta, 10))
	if err != nil {
		return nil, err
	}
	tx, err := s.BD.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, s.q(`UPDATE @protecao SET totp = ?, totp_desde = UTC_TIMESTAMP(), totp_passo = ? WHERE conta_id = ?`), selado, passo, conta); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, s.q(`DELETE FROM @confiaveis WHERE conta_id = ?`), conta); err != nil {
		return nil, err
	}
	cs, err := s.trocarReservas(ctx, tx, conta)
	if err != nil {
		return nil, err
	}
	return cs, tx.Commit()
}

func (s *Servico) Desativar(ctx context.Context, conta int64) error {
	tx, err := s.BD.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, q := range []string{s.q(`UPDATE @protecao SET totp = NULL, totp_desde = NULL, lembrada_em = UTC_TIMESTAMP() WHERE conta_id = ?`), s.q(`DELETE FROM @reservas WHERE conta_id = ?`), s.q(`DELETE FROM @confiaveis WHERE conta_id = ?`)} {
		if _, err := tx.ExecContext(ctx, q, conta); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// Remover é o que o administrador faz por outra pessoa: tira o aplicativo, as chaves de acesso ou os dois.
func (s *Servico) Remover(ctx context.Context, conta int64, app, chaves bool) error {
	if app {
		if err := s.Desativar(ctx, conta); err != nil {
			return err
		}
	}
	if !chaves {
		return nil
	}
	if _, err := s.BD.ExecContext(ctx, s.q(`DELETE FROM @chaves WHERE conta_id = ?`), conta); err != nil {
		return err
	}
	return s.esquecerSenha(ctx, conta)
}

func limpar(codigo string) string {
	return strings.ToLower(strings.Map(func(r rune) rune {
		if r == ' ' || r == '-' || r == '\u00a0' {
			return -1
		}
		return r
	}, codigo))
}

// Conferir aceita o código do aplicativo ou um de reserva. Cada um vale uma vez só.
func (s *Servico) Conferir(ctx context.Context, conta int64, codigo string) (reserva bool, err error) {
	if codigo = limpar(codigo); len(codigo) != 6 {
		if len(codigo) != 8 {
			return false, ErrCodigo
		}
		r, err := s.BD.ExecContext(ctx, s.q(`DELETE FROM @reservas WHERE conta_id = ? AND codigo = ?`), conta, s.resumo(conta, codigo))
		if err != nil {
			return false, err
		}
		if n, _ := r.RowsAffected(); n == 0 {
			return false, ErrCodigo
		}
		return true, nil
	}
	var selado []byte
	if err := s.BD.QueryRowContext(ctx, s.q(`SELECT totp FROM @protecao WHERE conta_id = ? AND totp_desde IS NOT NULL`), conta).Scan(&selado); err != nil {
		return false, err
	}
	segredo, err := s.Cofre.AbrirSelo(s.uso(usoTOTP), selado, strconv.FormatInt(conta, 10))
	if err != nil {
		return false, fmt.Errorf("abrindo o autenticador: %w", err)
	}
	passo := acharPasso(segredo, codigo, time.Now())
	if passo == 0 {
		return false, ErrCodigo
	}
	// Quem viu o código por cima do ombro não consegue usá-lo de novo.
	r, err := s.BD.ExecContext(ctx, s.q(`UPDATE @protecao SET totp_passo = ? WHERE conta_id = ? AND totp_passo < ?`), passo, conta, passo)
	if err != nil {
		return false, err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return false, ErrUsado
	}
	return false, nil
}

// --- Códigos de reserva ---------------------------------------------------------

func (s *Servico) resumo(conta int64, codigo string) []byte {
	h := hmac.New(sha256.New, s.Cofre.Segredo)
	fmt.Fprintf(h, "%s\x00%d\x00%s", s.uso("hmail/reserva/v1"), conta, codigo)
	return h.Sum(nil)
}

type executor interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}

func (s *Servico) trocarReservas(ctx context.Context, bd executor, conta int64) ([]string, error) {
	if _, err := bd.ExecContext(ctx, s.q(`DELETE FROM @reservas WHERE conta_id = ?`), conta); err != nil {
		return nil, err
	}
	cs := make([]string, Reservas)
	for i := range cs {
		b := make([]byte, 5)
		rand.Read(b)
		c := strings.ToLower(base.EncodeToString(b)) // 8 letras e números, sem 0, 1, 8 e 9
		if _, err := bd.ExecContext(ctx, s.q(`INSERT INTO @reservas (conta_id, codigo) VALUES (?,?)`), conta, s.resumo(conta, c)); err != nil {
			return nil, err
		}
		cs[i] = c[:4] + "-" + c[4:]
	}
	return cs, nil
}

func (s *Servico) NovasReservas(ctx context.Context, conta int64) ([]string, error) {
	tx, err := s.BD.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	cs, err := s.trocarReservas(ctx, tx, conta)
	if err != nil {
		return nil, err
	}
	return cs, tx.Commit()
}

// --- Aparelhos de confiança -----------------------------------------------------

func idConfianca(cookie string) []byte {
	b, err := base64.RawURLEncoding.DecodeString(cookie)
	if err != nil || len(b) != 32 {
		return nil
	}
	h := sha256.Sum256(b)
	return h[:]
}

// Confiar devolve o cookie do aparelho; o mesmo serve às várias contas que a pessoa usa nele.
func (s *Servico) Confiar(ctx context.Context, conta int64, cookie string) (string, error) {
	id := idConfianca(cookie)
	if id == nil {
		b := make([]byte, 32)
		rand.Read(b)
		cookie = base64.RawURLEncoding.EncodeToString(b)
		id = idConfianca(cookie)
	}
	_, err := s.BD.ExecContext(ctx, s.q(`REPLACE INTO @confiaveis (conta_id, id, expira_em) VALUES (?,?,?)`), conta, id, time.Now().UTC().Add(Confianca))
	return cookie, err
}

func (s *Servico) Confiavel(ctx context.Context, conta int64, cookie string) bool {
	var x int
	id := idConfianca(cookie)
	return id != nil && s.BD.QueryRowContext(ctx, s.q(`SELECT 1 FROM @confiaveis WHERE conta_id = ? AND id = ? AND expira_em > UTC_TIMESTAMP()`), conta, id).Scan(&x) == nil
}

func (s *Servico) EsquecerAparelhos(ctx context.Context, conta int64) error {
	_, err := s.BD.ExecContext(ctx, s.q(`DELETE FROM @confiaveis WHERE conta_id = ?`), conta)
	return err
}

// --- Lembrete -------------------------------------------------------------------

// Lembrar diz se está na hora de sugerir a verificação em duas etapas a quem não a usa.
func (s *Servico) Lembrar(ctx context.Context, conta int64) (bool, error) {
	var sim bool
	err := s.BD.QueryRowContext(ctx, s.q(`SELECT totp_desde IS NULL AND (lembrada_em IS NULL OR lembrada_em < ?) FROM @protecao WHERE conta_id = ?`), time.Now().UTC().Add(-EntreLembretes), conta).Scan(&sim)
	if errors.Is(err, sql.ErrNoRows) {
		return true, nil
	}
	return sim, err
}

func (s *Servico) Adiar(ctx context.Context, conta int64) error {
	if _, err := s.dono(ctx, conta); err != nil {
		return err
	}
	_, err := s.BD.ExecContext(ctx, s.q(`UPDATE @protecao SET lembrada_em = UTC_TIMESTAMP() WHERE conta_id = ?`), conta)
	return err
}

// --- Chaves de acesso -----------------------------------------------------------

// Pessoa é o que a biblioteca de chaves precisa saber de uma conta.
type Pessoa struct {
	Conta       int64
	Email, Nome string
	Dono        []byte
	Credenciais []webauthn.Credential
	Chave       int64 // a que foi usada para entrar
}

func (p *Pessoa) WebAuthnID() []byte                         { return p.Dono }
func (p *Pessoa) WebAuthnName() string                       { return p.Email }
func (p *Pessoa) WebAuthnDisplayName() string                { return p.Nome }
func (p *Pessoa) WebAuthnCredentials() []webauthn.Credential { return p.Credenciais }

func (s *Servico) Pessoa(ctx context.Context, conta int64, email, nome string) (*Pessoa, error) {
	d, err := s.dono(ctx, conta)
	if err != nil {
		return nil, err
	}
	if nome == "" {
		nome = email
	}
	p := &Pessoa{Conta: conta, Email: email, Nome: nome, Dono: d}
	rs, err := s.BD.QueryContext(ctx, s.q(`SELECT dados FROM @chaves WHERE conta_id = ?`), conta)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	for rs.Next() {
		var j []byte
		var c webauthn.Credential
		if err := rs.Scan(&j); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(j, &c); err != nil {
			return nil, err
		}
		p.Credenciais = append(p.Credenciais, c)
	}
	return p, rs.Err()
}

// PorChave acha de quem é a chave que respondeu.
func (s *Servico) PorChave(ctx context.Context, credencial, dono []byte, site string) (*Pessoa, error) {
	nome, tabela := "email", "contas"
	if s.Painel {
		nome, tabela = "usuario", "admins"
	}
	p := &Pessoa{Dono: dono}
	var j []byte
	var c webauthn.Credential
	err := s.BD.QueryRowContext(ctx, s.q(`SELECT k.id, k.dados, c.id, c.`+nome+` FROM @chaves k JOIN @protecao p ON p.conta_id = k.conta_id JOIN `+tabela+` c ON c.id = k.conta_id
		WHERE k.credencial = ? AND p.dono = ? AND k.site = ?`), credencial, dono, site).Scan(&p.Chave, &j, &p.Conta, &p.Email)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrChave
	} else if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(j, &c); err != nil {
		return nil, err
	}
	p.Credenciais = []webauthn.Credential{c}
	return p, nil
}

// GuardarChave também guarda a senha da caixa, cifrada: o mailcow só abre as mensagens com ela, e
// quem entra com a chave não a digita. No painel não há o que guardar.
func (s *Servico) GuardarChave(ctx context.Context, conta int64, c *webauthn.Credential, site, nome, senha string) (int64, error) {
	j, err := json.Marshal(c)
	if err != nil {
		return 0, err
	}
	if !s.Painel {
		if err := s.guardarSenha(ctx, conta, senha); err != nil {
			return 0, err
		}
	}
	r, err := s.BD.ExecContext(ctx, s.q(`INSERT INTO @chaves (conta_id, credencial, dados, site, nome, criada_em) VALUES (?,?,?,?,?,UTC_TIMESTAMP())`), conta, c.ID, string(j), site, nome)
	if err != nil {
		return 0, err
	}
	return r.LastInsertId()
}

func (s *Servico) guardarSenha(ctx context.Context, conta int64, senha string) error {
	b, err := s.Cofre.Selar(usoSenha, []byte(senha), strconv.FormatInt(conta, 10))
	if err != nil {
		return err
	}
	_, err = s.BD.ExecContext(ctx, s.q(`UPDATE @protecao SET senha = ? WHERE conta_id = ?`), b, conta)
	return err
}

// RenovarSenha atualiza a senha guardada, se a conta tiver alguma chave.
func (s *Servico) RenovarSenha(ctx context.Context, conta int64, senha string) error {
	var x int
	err := s.BD.QueryRowContext(ctx, s.q(`SELECT 1 FROM @chaves WHERE conta_id = ? LIMIT 1`), conta).Scan(&x)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	} else if err != nil {
		return err
	}
	return s.guardarSenha(ctx, conta, senha)
}

func (s *Servico) Senha(ctx context.Context, conta int64) (string, error) {
	var b []byte
	if err := s.BD.QueryRowContext(ctx, s.q(`SELECT senha FROM @protecao WHERE conta_id = ?`), conta).Scan(&b); err != nil {
		return "", err
	}
	x, err := s.Cofre.AbrirSelo(usoSenha, b, strconv.FormatInt(conta, 10))
	return string(x), err
}

// UsouChave grava o contador, que denuncia uma chave copiada.
func (s *Servico) UsouChave(ctx context.Context, id int64, c *webauthn.Credential) error {
	j, err := json.Marshal(c)
	if err != nil {
		return err
	}
	_, err = s.BD.ExecContext(ctx, s.q(`UPDATE @chaves SET dados = ?, usada_em = UTC_TIMESTAMP() WHERE id = ?`), string(j), id)
	return err
}

func (s *Servico) RenomearChave(ctx context.Context, conta, id int64, nome string) error {
	_, err := s.BD.ExecContext(ctx, s.q(`UPDATE @chaves SET nome = ? WHERE id = ? AND conta_id = ?`), nome, id, conta)
	return err
}

func (s *Servico) ApagarChave(ctx context.Context, conta, id int64) error {
	r, err := s.BD.ExecContext(ctx, s.q(`DELETE FROM @chaves WHERE id = ? AND conta_id = ?`), id, conta)
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return ErrChave
	}
	return s.esquecerSenha(ctx, conta)
}

// esquecerSenha apaga a senha guardada quando não resta nenhuma chave que precise dela.
func (s *Servico) esquecerSenha(ctx context.Context, conta int64) error {
	if s.Painel {
		return nil
	}
	_, err := s.BD.ExecContext(ctx, `UPDATE protecao SET senha = NULL WHERE conta_id = ? AND NOT EXISTS (SELECT 1 FROM chaves WHERE chaves.conta_id = protecao.conta_id)`, conta)
	return err
}
