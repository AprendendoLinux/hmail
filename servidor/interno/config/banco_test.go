package config

import (
	"strings"
	"testing"

	"github.com/go-sql-driver/mysql"
)

func TestBanco(t *testing.T) {
	t.Setenv("HMAIL_SEGREDO", strings.Repeat("s", 32))
	por := func(kv ...string) (*Config, error) {
		for _, n := range []string{"DBSERVER", "DBPORT", "DBNAME", "DBUSER", "DBPASSWD", "HMAIL_BANCO_DSN"} {
			t.Setenv(n, "")
		}
		for i := 0; i < len(kv); i += 2 {
			t.Setenv(kv[i], kv[i+1])
		}
		return Ler()
	}
	if _, err := por(); err == nil || !strings.Contains(err.Error(), "DBSERVER, DBNAME, DBUSER, DBPASSWD") {
		t.Fatalf("devia dizer o que falta: %v", err)
	}
	if _, err := por("DBSERVER", "b", "DBNAME", "n", "DBUSER", "u"); err == nil || !strings.HasSuffix(err.Error(), ": DBPASSWD") {
		t.Fatalf("devia dizer que falta só a senha: %v", err)
	}
	if _, err := por("DBSERVER", "b", "DBPORT", "x", "DBNAME", "n", "DBUSER", "u", "DBPASSWD", "p"); err == nil || !strings.Contains(err.Error(), "DBPORT") {
		t.Fatalf("porta errada passou: %v", err)
	}
	// Senhas com os sinais que separam as partes da linha antiga.
	for _, senha := range []string{"simples123", "a@b:c/d?e=f&g#h%i(j)", "çã é"} {
		for porta, quer := range map[string]string{"": "b:3306", "3307": "b:3307"} {
			c, err := por("DBSERVER", "b", "DBPORT", porta, "DBNAME", "n", "DBUSER", "u", "DBPASSWD", senha, "HMAIL_BANCO_DSN", "velho:x@tcp(outro:3306)/y")
			if err != nil {
				t.Fatal(err)
			}
			m, err := mysql.ParseDSN(c.BancoDSN)
			if err != nil || m.Passwd != senha || m.Addr != quer || m.User != "u" || m.DBName != "n" || m.Net != "tcp" {
				t.Fatalf("%q: %+v %v", senha, m, err)
			}
		}
	}
	velha := "velho:x@tcp(outro:3306)/y"
	if c, err := por("HMAIL_BANCO_DSN", velha); err != nil || c.BancoDSN != velha {
		t.Fatalf("a forma antiga devia continuar valendo: %v", err)
	}
}
