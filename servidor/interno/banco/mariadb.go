package banco

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"sync/atomic"
)

// O Hmail nasceu no MySQL 8 e também roda no MariaDB, o banco do próprio mailcow. As consultas servem
// aos dois; só as regras de comparação de texto têm outro nome, trocado aqui antes de cada comando.

var noMariaDB atomic.Bool

var nomesMariaDB = strings.NewReplacer(
	"utf8mb4_0900_ai_ci", "utf8mb4_uca1400_ai_ci",
	"utf8mb4_0900_as_ci", "utf8mb4_uca1400_as_ci",
	"utf8mb4_0900_bin", "utf8mb4_nopad_bin",
)

func traduzir(cmd string) string {
	if noMariaDB.Load() && strings.Contains(cmd, "utf8mb4_0900_") {
		return nomesMariaDB.Replace(cmd)
	}
	return cmd
}

var versaoMariaDB = regexp.MustCompile(`(\d+)\.(\d+)\.\d+-MariaDB`)

func prepararMariaDB(ctx context.Context, db *sql.DB, versao string) error {
	m := versaoMariaDB.FindStringSubmatch(versao)
	noMariaDB.Store(m != nil)
	if m == nil {
		return nil
	}
	a, _ := strconv.Atoi(m[1])
	b, _ := strconv.Atoi(m[2])
	if a < 10 || a == 10 && b < 10 {
		return fmt.Errorf("o MariaDB %s.%s é antigo demais: use o 10.11 ou mais novo", m[1], m[2])
	}
	// A regra padrão do banco vale para as tabelas que o Hmail vai criar: a mesma que ele tem no MySQL.
	var regra string
	var tabelas int
	if err := db.QueryRowContext(ctx, `SELECT DEFAULT_COLLATION_NAME, (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE())
		FROM information_schema.schemata WHERE schema_name = DATABASE()`).Scan(&regra, &tabelas); err != nil {
		return err
	}
	if tabelas > 0 || regra == "utf8mb4_uca1400_ai_ci" || regra == "uca1400_ai_ci" {
		return nil
	}
	_, err := db.ExecContext(ctx, `ALTER DATABASE CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`)
	return err
}

// conector passa cada comando por traduzir. No MySQL, o texto segue como está.
type conector struct{ driver.Connector }

func (c conector) Connect(ctx context.Context) (driver.Conn, error) {
	x, err := c.Connector.Connect(ctx)
	if err != nil {
		return nil, err
	}
	return conexao{x}, nil
}

type conexao struct{ driver.Conn }

func (c conexao) ExecContext(ctx context.Context, cmd string, a []driver.NamedValue) (driver.Result, error) {
	return c.Conn.(driver.ExecerContext).ExecContext(ctx, traduzir(cmd), a)
}

func (c conexao) QueryContext(ctx context.Context, cmd string, a []driver.NamedValue) (driver.Rows, error) {
	return c.Conn.(driver.QueryerContext).QueryContext(ctx, traduzir(cmd), a)
}

func (c conexao) PrepareContext(ctx context.Context, cmd string) (driver.Stmt, error) {
	return c.Conn.(driver.ConnPrepareContext).PrepareContext(ctx, traduzir(cmd))
}

func (c conexao) BeginTx(ctx context.Context, o driver.TxOptions) (driver.Tx, error) {
	return c.Conn.(driver.ConnBeginTx).BeginTx(ctx, o)
}

func (c conexao) Ping(ctx context.Context) error { return c.Conn.(driver.Pinger).Ping(ctx) }
func (c conexao) ResetSession(ctx context.Context) error {
	return c.Conn.(driver.SessionResetter).ResetSession(ctx)
}
func (c conexao) IsValid() bool { return c.Conn.(driver.Validator).IsValid() }
func (c conexao) CheckNamedValue(v *driver.NamedValue) error {
	return c.Conn.(driver.NamedValueChecker).CheckNamedValue(v)
}
