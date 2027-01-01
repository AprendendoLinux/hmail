// Pacote banco abre o MySQL e cria o esquema. As mensagens aqui são só
// um índice, refeito a partir do mailcow; as escolhas de cada pessoa (cores, preferências,
// foto, e-mail de segurança) e a agenda dos envios programados só existem aqui.
package banco

import (
	"context"
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"
)

//go:embed esquema.sql
var esquema string

func Abrir(dsn string) (*sql.DB, error) {
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil {
		return nil, fmt.Errorf("os dados do banco não são válidos: %w", err)
	}
	cfg.ParseTime = true
	cfg.Loc = time.UTC
	cfg.InterpolateParams = true
	if cfg.Params == nil {
		cfg.Params = map[string]string{}
	}
	cfg.Params["time_zone"] = "'+00:00'"
	con, err := mysql.NewConnector(cfg)
	if err != nil {
		return nil, err
	}
	db := sql.OpenDB(conector{con})
	db.SetMaxOpenConns(40)
	db.SetMaxIdleConns(10)
	db.SetConnMaxLifetime(5 * time.Minute)
	ctx, cancela := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancela()
	var versaoServidor string
	if err := db.QueryRowContext(ctx, `SELECT VERSION()`).Scan(&versaoServidor); err != nil {
		db.Close()
		return nil, err
	}
	if err := prepararMariaDB(ctx, db, versaoServidor); err != nil {
		db.Close()
		return nil, err
	}
	if err := migrar(ctx, db); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

// migracoes levam um banco antigo até o esquema atual; a posição é a versão de origem.
var migracoes = []string{
	1: `ALTER TABLE contas ADD agrupar BOOL NOT NULL DEFAULT TRUE;
DELETE FROM mensagens;
DELETE FROM conversas;
DELETE FROM referencias;
UPDATE pastas SET uidvalidity = 0, uidnext = 0, modseq = 0;
ALTER TABLE mensagens ADD cco JSON NOT NULL, ADD destinatarios TEXT NOT NULL, ADD trecho VARCHAR(1200) NOT NULL DEFAULT '',
  ADD nomes_anexos TEXT NOT NULL, ADD lista VARCHAR(300) NOT NULL DEFAULT ''`,
	2: `ALTER TABLE contas ADD nome VARCHAR(255) NOT NULL DEFAULT '', ADD preferencias MEDIUMTEXT NULL`,
	3: `CREATE TABLE IF NOT EXISTS envios (id CHAR(24) CHARACTER SET ascii NOT NULL PRIMARY KEY, conta_id BIGINT UNSIGNED NOT NULL, ref VARCHAR(80) NOT NULL, assunto VARCHAR(300) NOT NULL,
  erro VARCHAR(500) NOT NULL DEFAULT '', pendente BOOL NOT NULL DEFAULT TRUE, criada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT envios_conta FOREIGN KEY (conta_id) REFERENCES contas(id) ON DELETE CASCADE);
ALTER TABLE envios ADD quando DATETIME NULL, ADD iniciado BOOL NOT NULL DEFAULT FALSE, ADD origem BIGINT NOT NULL DEFAULT 0, ADD senha VARBINARY(1024) NULL, ADD mid VARCHAR(255) NOT NULL DEFAULT '', ADD KEY (quando);
ALTER TABLE contas ADD email_seguranca VARCHAR(320) CHARACTER SET ascii NOT NULL DEFAULT ''`,
	4: `ALTER TABLE contas ADD outros_prontos BOOL NOT NULL DEFAULT FALSE`,
	5: `ALTER TABLE pastas ADD na_lista VARCHAR(8) NOT NULL DEFAULT 'mostrar', ADD nas_mensagens BOOL NOT NULL DEFAULT TRUE, ADD inscrita BOOL NOT NULL DEFAULT TRUE`,
	6: `ALTER TABLE sessoes ADD confirmada_em DATETIME NULL`,
}

func executar(ctx context.Context, db *sql.DB, comandos string) error {
	for _, cmd := range strings.Split(comandos, ";\n") {
		if strings.TrimSpace(cmd) == "" {
			continue
		}
		if _, err := db.ExecContext(ctx, cmd); err != nil {
			return err
		}
	}
	return nil
}

func migrar(ctx context.Context, db *sql.DB) error {
	atual := len(migracoes)
	var versao, tabelas int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'contas'`).Scan(&tabelas); err != nil {
		return err
	}
	if err := executar(ctx, db, `CREATE TABLE IF NOT EXISTS esquema (unico BOOL NOT NULL DEFAULT TRUE PRIMARY KEY, versao INT NOT NULL)`); err != nil {
		return err
	}
	switch err := db.QueryRowContext(ctx, `SELECT versao FROM esquema`).Scan(&versao); {
	case err == nil:
	case !errors.Is(err, sql.ErrNoRows):
		return err
	case tabelas > 0:
		versao = 1 // bancos da 0.1.0 não guardavam a versão
	default:
		versao = atual
	}
	if versao > atual {
		return fmt.Errorf("o banco é de uma versão mais nova do Hmail (esquema %d, este entende até %d)", versao, atual)
	}
	for ; versao < atual; versao++ {
		if err := executar(ctx, db, migracoes[versao]); err != nil {
			return fmt.Errorf("migrando o banco da versão %d: %w", versao, err)
		}
		if _, err := db.ExecContext(ctx, `REPLACE INTO esquema (versao) VALUES (?)`, versao+1); err != nil {
			return err
		}
		slog.Info("banco migrado", "esquema", versao+1)
	}
	if err := executar(ctx, db, esquema); err != nil {
		return fmt.Errorf("criando o esquema: %w", err)
	}
	if err := acrescentar(ctx, db); err != nil {
		return fmt.Errorf("completando o esquema: %w", err)
	}
	_, err := db.ExecContext(ctx, `REPLACE INTO esquema (versao) VALUES (?)`, atual)
	return err
}

// acrescentar põe o que as versões anteriores ignoram sem reclamar. Não muda o número do
// esquema: assim dá para voltar à versão anterior trocando só o número da imagem.
func acrescentar(ctx context.Context, db *sql.DB) error {
	var n int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'mensagens' AND column_name = 'respondida'`).Scan(&n); err != nil || n > 0 {
		return err
	}
	// Com modseq zerado, os sinais de todas as mensagens são lidos mais uma vez: as que já
	// tinham sido respondidas também ganham a seta.
	return executar(ctx, db, `UPDATE pastas SET modseq = 0;
ALTER TABLE mensagens ADD respondida BOOL NOT NULL DEFAULT FALSE, ADD encaminhada BOOL NOT NULL DEFAULT FALSE`)
}

// Marcas devolve "(?,?),(?,?)" para n linhas de c colunas, ou "?,?" quando c = 0.
func Marcas(n, c int) string {
	um := "?"
	if c > 0 {
		um = "(" + strings.TrimSuffix(strings.Repeat("?,", c), ",") + ")"
	}
	return strings.TrimSuffix(strings.Repeat(um+",", n), ",")
}

// Args transforma uma lista de números em argumentos de consulta.
func Args[T any](v []T) []any {
	a := make([]any, len(v))
	for i := range v {
		a[i] = v[i]
	}
	return a
}
