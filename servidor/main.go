// Hmail: webmail para o mailcow.
package main

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata" // fusos horários para as datas da busca

	"hmail/interno/admin"
	"hmail/interno/api"
	"hmail/interno/banco"
	"hmail/interno/config"
	"hmail/interno/correio"
	"hmail/interno/protecao"
	"hmail/interno/sessao"
)

// Versao vai para o rodapé.
const Versao = "0.27.0"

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
	if len(os.Args) > 1 && os.Args[1] == "esquecer-admins" {
		if err := esquecerAdmins(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "guardar-ajustes" {
		if err := guardarAjustes(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if err := rodar(); err != nil {
		slog.Error("o Hmail parou", "erro", err)
		os.Exit(1)
	}
}

// esquecerAdmins é a saída para quem perdeu a senha do painel.
func esquecerAdmins() error {
	cfg, err := config.Ler()
	if err != nil {
		return err
	}
	bd, err := banco.Abrir(cfg.BancoDSN)
	if err != nil {
		return err
	}
	defer bd.Close()
	n, err := admin.Esquecer(context.Background(), bd)
	if err == nil {
		fmt.Printf("%d administrador(es) removido(s). Abra /admin: um código novo vai aparecer no registro do contêiner.\n", n)
	}
	return err
}

// guardarAjustes grava no banco, como o painel faria, os ajustes que estão valendo, para eles poderem
// sair do docker-compose. Com um endereço, também define o remetente dos e-mails de recuperação.
func guardarAjustes(args []string) error {
	cfg, err := config.Ler()
	if err != nil {
		return err
	}
	bd, err := banco.Abrir(cfg.BancoDSN)
	if err != nil {
		return err
	}
	defer bd.Close()
	ctx, cancela := context.WithTimeout(context.Background(), time.Minute)
	defer cancela()
	ad := &admin.Servico{BD: bd, Segredo: cfg.Segredo}
	if salvos, tem, err := ad.Ler(ctx); err != nil {
		return err
	} else if tem {
		if cfg, err = cfg.Com(salvos); err != nil {
			return err
		}
	}
	if !cfg.Pronto() {
		return errors.New("ainda não há o que guardar: faltam o servidor de e-mail e os domínios")
	}
	if len(args) > 0 {
		if cfg, err = api.DefinirRemetente(ctx, cfg, args[0]); err != nil {
			return err
		}
	}
	if err := ad.Gravar(ctx, "terminal", cfg.Ajustes); err != nil {
		return err
	}
	fmt.Println("Ajustes guardados no banco: eles valem mais que o docker-compose.")
	if cfg.Remetente != "" {
		fmt.Printf("Remetente: %s (pela caixa %s)\n", cfg.Remetente, cfg.AvisosEmail)
	}
	if x := config.NoPainel(); len(x) > 0 {
		fmt.Println("Já podem sair do docker-compose:", strings.Join(x, ", "))
	}
	return nil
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
	g := &correio.Gerente{Cofre: ss, BD: bd, SenhaCaiu: func(id int64) { ss.EncerrarDaConta(context.Background(), id) }}
	g.Preparar()
	if err := g.Interrompidos(context.Background()); err != nil {
		return err
	}
	raiz, err := fs.Sub(web, "web")
	if err != nil {
		return err
	}
	ad := &admin.Servico{BD: bd, Segredo: cfg.Segredo}
	a := &api.API{Sessoes: ss, Gerente: g, Admin: ad, Protecao: &protecao.Servico{BD: bd, Cofre: ss}, ProtecaoPainel: &protecao.Servico{BD: bd, Cofre: ss, Painel: true}, Inicial: cfg, Web: raiz, Versao: Versao}
	// O que foi salvo no painel vale mais que as variáveis de ambiente.
	if salvos, tem, err := ad.Ler(context.Background()); err != nil {
		return err
	} else if tem {
		if cfg, err = cfg.Com(salvos); err != nil {
			return fmt.Errorf("ajustes salvos no painel: %w", err)
		}
		slog.Info("usando os ajustes salvos no painel do administrador")
	}
	a.Aplicar(cfg)
	if _, err := ad.Falta(context.Background()); err != nil {
		return err
	}
	if !cfg.Pronto() {
		slog.Warn("falta configurar o servidor de e-mail e os domínios; abra /admin")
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
			ad.Limpar(ctx)
			a.LimparEtapas()
			a.LimparMarcacoes(ctx)
			a.LimparNotas(ctx)
			a.RenovarCloudflare(ctx)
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
