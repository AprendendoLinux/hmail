package api

import (
	"context"
	"errors"
	"net"
	"slices"
	"strings"
	"time"

	"hmail/interno/config"
	"hmail/interno/correio"
	"hmail/interno/lingua"
	"hmail/interno/mailcow"
)

// DefinirRemetente faz os e-mails do Hmail saírem com o endereço escolhido e devolve a configuração
// nova, ainda sem gravar. Quem se autentica no envio é uma caixa que o Hmail cria no mailcow, com
// permissão só para esse endereço. Com NoMailcow nos ajustes, a recuperação de senha do próprio
// mailcow passa a usar o mesmo remetente e, com VisualHmail, a mesma carta.
func DefinirRemetente(ctx context.Context, cfg *config.Config, email string) (*config.Config, error) {
	email, err := emailCompleto(email)
	if err != nil {
		return nil, err
	}
	if cfg.MailcowURL == "" {
		return nil, correio.ErrPedido("configure e salve antes a API do mailcow")
	}
	aj := cfg.Ajustes
	aj.Remetente = email
	if aj.AvisosEmail == "" {
		aj.AvisosEmail, aj.AvisosSenha = email, "x"
	}
	if _, err := cfg.Com(aj); err != nil { // antes de criar algo no mailcow
		return nil, correio.ErrPedido(err.Error())
	}
	mc := mailcow.Novo(cfg.MailcowURL, cfg.MailcowChave, cfg.Inseguro)
	aj.AvisosEmail, aj.AvisosSenha = cfg.AvisosEmail, cfg.AvisosSenha
	ds, err := mc.Dominios(ctx)
	if err != nil {
		return nil, err
	}
	if len(ds) == 0 {
		return nil, correio.ErrPedido("o mailcow ainda não tem nenhum domínio")
	}
	_, dom, _ := strings.Cut(email, "@")
	envio := correio.SMTP{Endereco: cfg.Smtp, Inseguro: cfg.Inseguro}
	pronta := aj.AvisosEmail != "" && mc.CaixaDoHmail(ctx, aj.AvisosEmail)
	if pronta { // e a senha guardada ainda serve
		_, err := envio.PodeEnviarComo(aj.AvisosEmail, aj.AvisosSenha, aj.AvisosEmail)
		pronta = err == nil
	}
	// Endereço livre em um domínio do mailcow: a caixa de envio nasce com ele.
	if slices.Contains(ds, dom) && !(pronta && aj.AvisosEmail == email) {
		if senha, err := mc.CriarCaixaDeEnvio(ctx, email); err == nil {
			aj.AvisosEmail, aj.AvisosSenha, pronta = email, senha, true
		} else if !errors.Is(err, mailcow.ErrOcupado) {
			return nil, err
		}
	}
	// Endereço de fora, ou já em uso: outra caixa envia por ele.
	if !pronta {
		if !slices.Contains(ds, dom) {
			dom = ds[0]
			if i := slices.IndexFunc(cfg.Dominios, func(d config.Dominio) bool { return slices.Contains(ds, d.Dominio) }); i >= 0 {
				dom = cfg.Dominios[i].Dominio
			}
		}
		aj.AvisosEmail = "hmail-envio@" + dom
		if aj.AvisosSenha, err = mc.CriarCaixaDeEnvio(ctx, aj.AvisosEmail); err != nil {
			return nil, err
		}
	}
	if err := mc.PermitirRemetente(ctx, aj.AvisosEmail, email); err != nil {
		return nil, err
	}
	pode := false
	for i := range 4 { // a caixa nova pode levar um instante para valer
		if i > 0 {
			time.Sleep(2 * time.Second)
		}
		if pode, err = envio.PodeEnviarComo(aj.AvisosEmail, aj.AvisosSenha, email); pode {
			break
		}
	}
	if err != nil {
		return nil, correio.ErrPedido("o servidor de envio não aceitou a caixa " + aj.AvisosEmail + ": " + err.Error())
	}
	if !pode {
		return nil, correio.ErrPedido("o servidor de envio não aceitou " + email + " como remetente")
	}
	if cfg.NoMailcow {
		// Vazios, os textos voltam aos modelos do mailcow.
		assunto, texto, html := "Recuperação de senha - {{hostname}}", "", ""
		if cfg.VisualHmail {
			if assunto, texto, html, err = correio.CartaDoMailcow(cfg.TemaEmails, cfg.Site(""), lingua.Do(ctx)); err != nil {
				return nil, err
			}
		}
		if err := mc.DefinirRecuperacao(ctx, email, assunto, texto, html); err != nil {
			return nil, err
		}
	}
	return cfg.Com(aj)
}

// semSPF diz se o domínio do remetente não autoriza nenhum servidor a enviar por ele. Sem resposta
// do DNS, não acusa nada.
func semSPF(ctx context.Context, email string) bool {
	_, dom, _ := strings.Cut(email, "@")
	ctx, cancela := context.WithTimeout(ctx, 4*time.Second)
	defer cancela()
	ts, err := net.DefaultResolver.LookupTXT(ctx, dom)
	if err != nil {
		e, ok := err.(*net.DNSError)
		return ok && e.IsNotFound
	}
	return !slices.ContainsFunc(ts, func(t string) bool { return strings.HasPrefix(strings.ToLower(t), "v=spf1") })
}
