// O mural do site: problemas, ideias e melhorias que as pessoas mandam. Roda ao lado do site, na mesma imagem.
package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"hmail/interno/mural"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "saude" {
		r, err := (&http.Client{Timeout: 3 * time.Second}).Get("http://127.0.0.1:8080/api/mural/saude")
		if err != nil || r.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		return
	}
	m, err := mural.Abrir(os.Getenv)
	if err != nil {
		slog.Error("o mural não começou", "erro", err)
		os.Exit(1)
	}
	s := &http.Server{Addr: ":8080", Handler: m, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 60 * time.Second, WriteTimeout: 60 * time.Second, IdleTimeout: 90 * time.Second}
	ctx, cancela := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM, syscall.SIGQUIT) // a imagem do site para com SIGQUIT
	defer cancela()
	go func() {
		<-ctx.Done()
		c, f := context.WithTimeout(context.Background(), 10*time.Second)
		defer f()
		s.Shutdown(c)
	}()
	slog.Info("mural no ar")
	if err := s.ListenAndServe(); err != http.ErrServerClosed {
		slog.Error("servindo", "erro", err)
		os.Exit(1)
	}
	m.Fechar()
}
