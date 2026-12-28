// Hmail: webmail para o mailcow.
package main

import (
	"context"
	"embed"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
	_ "time/tzdata" // fusos horários para as datas da busca

	"hmail/interno/api"
	"hmail/interno/banco"
	"hmail/interno/config"
	"hmail/interno/contatos"
	"hmail/interno/correio"
	"hmail/interno/filtros"
	"hmail/interno/mailcow"
	"hmail/interno/sessao"
)

// Versao vai para o rodapé.
const Versao = "0.4.0"

//go:embed all:web
var web embed.FS

func main() {
	if len(os.Args) > 1 && os.Args[1] == "saude" {
		r, err := (&http.Client{Timeout: 4 * time.Second}).Get("http://127.0.0.1:8080/api/saude")
		if err != nil || r.StatusCode != 200 {
			os.Exit(1)
		}
		return
	}
	if err := rodar(); err != nil {
		slog.Error("o Hmail parou", "erro", err)
		os.Exit(1)
	}
}

func rodar() error {
	cfg, err := config.Ler()
	if err != nil {
		return err
	}
	bd, err := banco.Abrir(cfg.BancoDSN)
	if err != nil {
		return err
	}
	defer bd.Close()
	ss := &sessao.Sessoes{BD: bd, Segredo: cfg.Segredo}
	envio := correio.SMTP{Endereco: cfg.SMTPEndereco, Inseguro: cfg.ImapInseguro}
	g := &correio.Gerente{Cofre: ss, BD: bd, Servidor: correio.Servidor{Endereco: cfg.ImapEndereco, Inseguro: cfg.ImapInseguro}, SMTP: envio,
		SenhaCaiu: func(id int64) { ss.EncerrarDaConta(context.Background(), id) }}
	g.Preparar()
	if err := g.Interrompidos(context.Background()); err != nil {
		return err
	}
	raiz, err := fs.Sub(web, "web")
	if err != nil {
		return err
	}
	a := &api.API{Cfg: cfg, Sessoes: ss, Gerente: g, Contatos: contatos.Novo(cfg.DavURL, cfg.DavInseguro), Filtros: filtros.Novo(cfg.SieveEndereco, cfg.ImapInseguro), Web: raiz, Versao: Versao,
		Avisos: correio.Avisos{SMTP: envio, Email: cfg.AvisosEmail, Senha: cfg.AvisosSenha}}
	if cfg.MailcowURL != "" {
		a.Mailcow = mailcow.Novo(cfg.MailcowURL, cfg.MailcowChave, cfg.ImapInseguro)
	}

	ctx, parar := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer parar()
	agenda := make(chan struct{})
	go func() { g.Agenda(ctx); close(agenda) }()
	srv := &http.Server{Addr: cfg.Escuta, Handler: a.Rotas(), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: time.Minute, WriteTimeout: 3 * time.Minute, IdleTimeout: 2 * time.Minute}
	go func() {
		t := time.NewTicker(time.Hour)
		defer t.Stop()
		for {
			ss.LimparVencidas(ctx)
			select {
			case <-ctx.Done():
				return
			case <-t.C:
			}
		}
	}()
	go func() {
		<-ctx.Done()
		fim, cancela := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancela()
		srv.Shutdown(fim)
	}()
	slog.Info("Hmail no ar", "versao", Versao, "escuta", cfg.Escuta, "dominios", len(cfg.Dominios))
	if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	// Antes de sair, manda o que ainda esperava o prazo de desfazer.
	fim := make(chan struct{})
	go func() { <-agenda; g.Desligar(); close(fim) }()
	select {
	case <-fim:
	case <-time.After(40 * time.Second):
		slog.Warn("saindo com envios pendentes; eles continuam nos rascunhos")
	}
	return nil
}
