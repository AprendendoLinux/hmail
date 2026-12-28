package config

import "testing"

func TestLoginPorDominio(t *testing.T) {
	m, err := lerDominios("webmail.a.com.br=a.com.br|Empresa A, webmail.b.com.br=b.com.br,10.0.0.1:20001=b.com.br")
	if err != nil {
		t.Fatal(err)
	}
	c, err := (&Config{}).Com(Ajustes{Dominios: m})
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range []struct{ host, usuario, quer string }{
		{"webmail.a.com.br", "usuario1", "usuario1@a.com.br"},
		{"WEBMAIL.B.com.br:443", " Usuario1 ", "usuario1@b.com.br"},
		{"webmail.a.com.br", "usuario1@a.com.br", "usuario1@a.com.br"},
		{"webmail.a.com.br", "usuario1@b.com.br", ""},
		{"10.0.0.1:20001", "x", "x@b.com.br"},
		{"webmail.a.com.br", "x*admin", ""},
		{"webmail.a.com.br", "@a.com.br", ""},
		{"webmail.a.com.br", "", ""},
	} {
		d, ok := c.DominioDoHost(x.host)
		if !ok {
			t.Fatalf("host %q não achado", x.host)
		}
		if got, _ := d.EnderecoDoUsuario(x.usuario); got != x.quer {
			t.Errorf("%s + %q = %q, quero %q", x.host, x.usuario, got, x.quer)
		}
	}
	for _, h := range []string{"outro.com", "10.0.0.1:20002", ""} {
		if _, ok := c.DominioDoHost(h); ok {
			t.Errorf("host %q não deveria valer", h)
		}
	}
}

func TestAjustes(t *testing.T) {
	c, err := (&Config{}).Com(Ajustes{Imap: " Mail.Exemplo.com.br:993 ", Dav: "https://mail.exemplo.com.br/SOGo/dav/"})
	if err != nil {
		t.Fatal(err)
	}
	if c.Smtp != "mail.exemplo.com.br:465" || c.Sieve != "mail.exemplo.com.br:4190" || c.Dav != "https://mail.exemplo.com.br/SOGo/dav" || c.Pronto() {
		t.Errorf("deduzidos do IMAP: %+v", c.Ajustes)
	}
	d := func(h, m string) []Dominio { return []Dominio{{Host: h, Dominio: m}} }
	for nome, a := range map[string]Ajustes{
		"sem porta": {Imap: "mail.exemplo.com.br"}, "porta alta": {Smtp: "x:70000"}, "url sem https": {Dav: "mail/dav"}, "url com senha": {MailcowURL: "https://a:b@x", MailcowChave: "k"},
		"api sem chave": {MailcowURL: "https://x"}, "avisos sem senha": {AvisosEmail: "a@b.com"}, "avisos sem domínio": {AvisosEmail: "avisos", AvisosSenha: "x"},
		"host com https": {Dominios: d("https://w.b.com", "b.com")}, "domínio torto": {Dominios: d("w.b.com", "b com")}, "sem domínio": {Dominios: d("w.b.com", "")},
		"repetido": {Dominios: append(d("w.b.com", "b.com"), d("W.b.com", "c.com")...)},
	} {
		if _, err := (&Config{}).Com(a); err == nil {
			t.Errorf("%s deveria ser recusado", nome)
		}
	}
}
