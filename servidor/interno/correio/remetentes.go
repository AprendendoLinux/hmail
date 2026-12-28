package correio

import (
	"context"
	"slices"
	"strings"
)

// Enderecos são todos os da pessoa: o da caixa e os que ela usa como remetente.
func (c *Conta) Enderecos(ctx context.Context) []string {
	if p := c.enderecos.Load(); p != nil {
		return *p
	}
	r := []string{c.Email}
	pref, err := c.Preferencias(ctx)
	if err != nil {
		return r
	}
	c.lembrarEnderecos(pref)
	return *c.enderecos.Load()
}

func (c *Conta) lembrarEnderecos(p Preferencias) {
	r := []string{c.Email}
	for _, x := range p.Remetentes {
		r = append(r, x.Email)
	}
	c.enderecos.Store(&r)
}

// nomeDe é o nome que acompanha o endereço de envio.
func (c *Conta) nomeDe(ctx context.Context, email string) string {
	if email != "" && email != c.Email {
		if p, err := c.Preferencias(ctx); err == nil {
			for _, r := range p.Remetentes {
				if r.Email == email && r.Nome != "" {
					return r.Nome
				}
			}
		}
	}
	return c.Nome(ctx)
}

// JuntarRemetente acrescenta (ou renomeia) um endereço de envio, depois de confirmar com o
// servidor que a conta pode usá-lo.
func (c *Conta) JuntarRemetente(ctx context.Context, r Pessoa) error {
	r.Nome, r.Email = limpar(r.Nome, 200), strings.ToLower(strings.TrimSpace(r.Email))
	if !enderecoValido(r.Email) {
		return ErrPedido("o endereço não está completo")
	}
	if r.Email == c.Email {
		return ErrPedido("este já é o endereço da sua conta")
	}
	pode, err := c.g.SMTP().PodeEnviarComo(c.Email, c.senha, r.Email)
	if err != nil {
		return err
	}
	if !pode {
		return ErrPedido("o servidor não deixa a sua conta enviar como " + r.Email + ". Peça ao administrador para liberar esse endereço para você no mailcow")
	}
	p, err := c.Preferencias(ctx)
	if err != nil {
		return err
	}
	if i := slices.IndexFunc(p.Remetentes, func(x Pessoa) bool { return x.Email == r.Email }); i >= 0 {
		p.Remetentes[i] = r
	} else if len(p.Remetentes) >= 50 {
		return ErrPedido("o limite é de 50 endereços")
	} else {
		p.Remetentes = append(p.Remetentes, r)
	}
	return c.GravarPreferencias(ctx, p)
}

// remetenteDaResposta escolhe o endereço que recebeu a mensagem ou, se ela é da própria
// pessoa, o que ela usou.
func (c *Conta) remetenteDaResposta(ctx context.Context, k *Corpo) string {
	p, err := c.Preferencias(ctx)
	if err != nil {
		return c.Email
	}
	padrao := p.RemetentePadrao
	if padrao == "" {
		padrao = c.Email
	}
	if !p.ResponderDoMesmo {
		return padrao
	}
	meus := c.Enderecos(ctx)
	for _, campo := range []string{"From", "To", "Cc", "Delivered-To", "X-Original-To"} {
		var achado string
		for _, x := range k.pessoas(campo) {
			// Se veio para os dois, o da própria conta ganha.
			if slices.Contains(meus, x.Email) && (achado == "" || x.Email == c.Email) {
				achado = x.Email
			}
		}
		if achado != "" {
			return achado
		}
	}
	return padrao
}
