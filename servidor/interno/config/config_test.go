package config

import "testing"

func TestLoginPorDominio(t *testing.T) {
	m, err := lerDominios("webmail.a.com.br=a.com.br|Empresa A, webmail.b.com.br=b.com.br,10.0.0.1:20001=b.com.br")
	if err != nil {
		t.Fatal(err)
	}
	c := &Config{Dominios: m}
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
