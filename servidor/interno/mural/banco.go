package mural

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/go-sql-driver/mysql"
)

// As tabelas são só do mural, em um banco só dele: nada aqui alcança o do webmail.
var tabelas = []string{
	`CREATE TABLE IF NOT EXISTS pessoas (
		id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, email VARCHAR(190) NOT NULL UNIQUE, nome VARCHAR(60) NOT NULL,
		lingua CHAR(2) NOT NULL, bloqueada TINYINT NOT NULL DEFAULT 0, criada DATETIME NOT NULL)`,
	`CREATE TABLE IF NOT EXISTS codigos (
		email VARCHAR(190) NOT NULL PRIMARY KEY, hash BINARY(32) NOT NULL, tentativas INT NOT NULL DEFAULT 0, criado DATETIME NOT NULL)`,
	`CREATE TABLE IF NOT EXISTS sessoes (
		hash BINARY(32) NOT NULL PRIMARY KEY, pessoa_id BIGINT UNSIGNED NOT NULL, criada DATETIME NOT NULL, usada DATETIME NOT NULL,
		FOREIGN KEY (pessoa_id) REFERENCES pessoas (id) ON DELETE CASCADE)`,
	`CREATE TABLE IF NOT EXISTS relatos (
		id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, pessoa_id BIGINT UNSIGNED NULL, nome VARCHAR(60) NOT NULL, tipo VARCHAR(10) NOT NULL,
		titulo VARCHAR(140) NOT NULL, texto TEXT NOT NULL, versao VARCHAR(20) NOT NULL, lingua CHAR(2) NOT NULL,
		situacao VARCHAR(12) NOT NULL DEFAULT 'recebido', pronto_em VARCHAR(20) NOT NULL DEFAULT '', publicado TINYINT NOT NULL DEFAULT 0,
		junto_a INT UNSIGNED NULL, criado DATETIME NOT NULL, mudado DATETIME NOT NULL, KEY lista (publicado, mudado),
		FOREIGN KEY (pessoa_id) REFERENCES pessoas (id) ON DELETE SET NULL, FOREIGN KEY (junto_a) REFERENCES relatos (id) ON DELETE CASCADE)`,
	`CREATE TABLE IF NOT EXISTS comentarios (
		id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, relato_id INT UNSIGNED NOT NULL, pessoa_id BIGINT UNSIGNED NULL, nome VARCHAR(60) NOT NULL,
		texto TEXT NOT NULL, equipe TINYINT NOT NULL DEFAULT 0, publicado TINYINT NOT NULL DEFAULT 0, criado DATETIME NOT NULL,
		FOREIGN KEY (relato_id) REFERENCES relatos (id) ON DELETE CASCADE, FOREIGN KEY (pessoa_id) REFERENCES pessoas (id) ON DELETE SET NULL)`,
	`CREATE TABLE IF NOT EXISTS imagens (
		id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, relato_id INT UNSIGNED NOT NULL, tipo VARCHAR(20) NOT NULL,
		largura INT NOT NULL, altura INT NOT NULL, dados MEDIUMBLOB NOT NULL, FOREIGN KEY (relato_id) REFERENCES relatos (id) ON DELETE CASCADE)`,
	`CREATE TABLE IF NOT EXISTS apoios (
		relato_id INT UNSIGNED NOT NULL, pessoa_id BIGINT UNSIGNED NOT NULL, PRIMARY KEY (relato_id, pessoa_id),
		FOREIGN KEY (relato_id) REFERENCES relatos (id) ON DELETE CASCADE, FOREIGN KEY (pessoa_id) REFERENCES pessoas (id) ON DELETE CASCADE)`,
	`CREATE TABLE IF NOT EXISTS acompanham (
		relato_id INT UNSIGNED NOT NULL, pessoa_id BIGINT UNSIGNED NOT NULL, PRIMARY KEY (relato_id, pessoa_id),
		FOREIGN KEY (relato_id) REFERENCES relatos (id) ON DELETE CASCADE, FOREIGN KEY (pessoa_id) REFERENCES pessoas (id) ON DELETE CASCADE)`,
}

func abrirBanco(servidor, porta, nome, usuario, senha string) (*sql.DB, error) {
	c := mysql.NewConfig()
	c.Net, c.Addr, c.DBName, c.User, c.Passwd = "tcp", servidor+":"+porta, nome, usuario, senha
	c.ParseTime, c.Loc, c.Timeout, c.Collation = true, time.UTC, 8*time.Second, "utf8mb4_unicode_ci"
	c.Params = map[string]string{"time_zone": "'+00:00'"}
	con, err := mysql.NewConnector(c)
	if err != nil {
		return nil, err
	}
	db := sql.OpenDB(con)
	db.SetMaxOpenConns(12)
	db.SetMaxIdleConns(4)
	db.SetConnMaxLifetime(5 * time.Minute)
	ctx, cancela := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancela()
	for _, t := range tabelas {
		if _, err := db.ExecContext(ctx, t+" ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"); err != nil {
			db.Close()
			return nil, fmt.Errorf("preparando o banco: %w", err)
		}
	}
	return db, nil
}

// juntos roda tudo ou nada.
func juntos(ctx context.Context, db *sql.DB, f func(*sql.Tx) error) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := f(tx); err != nil {
		return err
	}
	return tx.Commit()
}
