package config

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"slices"
	"strings"
	"testing"
	"time"
)

func com(t *testing.T, nuvem bool, redes ...string) *Config {
	t.Helper()
	if redes == nil {
		redes = []string{}
	}
	c, err := (&Config{}).Com(Ajustes{Redes: redes, Cloudflare: nuvem})
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestCliente(t *testing.T) {
	for _, x := range []struct {
		c                      *Config
		remoto, enc, quer, por string
	}{
		{com(t, false), "172.18.0.2:5", "9.9.9.9", "172.18.0.2", "sem confiar em ninguém"},
		{com(t, false, "172.18.0.0/16"), "172.18.0.2:5", "9.9.9.9", "9.9.9.9", "um proxy"},
		{com(t, false, "172.18.0.0/16"), "172.18.0.2:5", "9.9.9.9, 162.158.1.1", "162.158.1.1", "Cloudflare desligada"},
		{com(t, true, "172.18.0.0/16"), "172.18.0.2:5", "9.9.9.9, 162.158.1.1", "9.9.9.9", "Cloudflare ligada"},
		{com(t, true, "172.18.0.0/16"), "172.18.0.2:5", "1.1.1.1, 9.9.9.9, 162.158.1.1", "9.9.9.9", "endereço forjado pela pessoa"},
		{com(t, true, "172.18.0.0/16"), "172.18.0.2:5", "1.1.1.1, 9.9.9.9", "9.9.9.9", "direto no proxy, com um forjado"},
		{com(t, true, "172.18.0.0/16"), "8.8.8.8:5", "1.1.1.1", "8.8.8.8", "direto no Hmail, com um forjado"},
		{com(t, true, "172.18.0.0/16"), "[::ffff:172.18.0.2]:5", "2001:db8::1, 2606:4700::1", "2001:db8::1", "IPv6"},
		{com(t, true, "172.18.0.0/16"), "172.18.0.2:5", "lixo", "172.18.0.2", "cabeçalho estragado"},
		{com(t, false, "172.18.0.2"), "172.18.0.2:5", "9.9.9.9", "9.9.9.9", "um endereço só"},
	} {
		if r := x.c.Cliente(x.remoto, []string{x.enc}); r != x.quer {
			t.Errorf("%s: %s, queria %s", x.por, r, x.quer)
		}
	}
}

func TestDetectar(t *testing.T) {
	placas := [][]netip.Prefix{{netip.MustParsePrefix("10.9.0.0/24")}, {netip.MustParsePrefix("192.0.2.0/24"), netip.MustParsePrefix("fd00:1::/64")}}
	for _, x := range []struct {
		por, remoto, enc, ray string
		c                     *Config
		redes                 string
		nuvem, certo          bool
	}{
		{"direto", "192.0.2.1:5", "", "", com(t, false), "", false, true},
		{"proxy e Cloudflare", "192.0.2.24:5", "9.9.9.9, 162.158.1.1", "x", com(t, false), "192.0.2.0/24 fd00:1::/64", true, false},
		{"só o proxy", "192.0.2.24:5", "9.9.9.9", "", com(t, false), "192.0.2.0/24 fd00:1::/64", false, false},
		{"tudo certo", "192.0.2.24:5", "9.9.9.9, 162.158.1.1", "x", com(t, true, "192.0.2.0/24", "fd00:1::/64"), "", true, true},
		{"rede maior já cobre", "192.0.2.24:5", "9.9.9.9", "", com(t, false, "192.0.0.0/16", "fd00::/8"), "", false, true},
		{"proxy em outro servidor", "198.51.100.7:5", "9.9.9.9", "", com(t, false), "198.51.100.7/32", false, false},
		{"dois proxies", "192.0.2.24:5", "9.9.9.9, 10.0.0.5", "", com(t, false), "192.0.2.0/24 fd00:1::/64 10.0.0.5/32", false, false},
		{"pessoa na rede interna não vira proxy", "192.0.2.24:5", "10.0.0.77", "", com(t, false), "192.0.2.0/24 fd00:1::/64", false, false},
		{"endereço forjado não é confiado", "192.0.2.24:5", "1.1.1.1, 9.9.9.9, 162.158.1.1", "x", com(t, false), "192.0.2.0/24 fd00:1::/64", true, false},
		{"proxy que já resolveu a Cloudflare", "192.0.2.24:5", "9.9.9.9, 9.9.9.9", "x", com(t, false), "192.0.2.0/24 fd00:1::/64", true, false},
	} {
		h := http.Header{}
		if x.enc != "" {
			h.Set("X-Forwarded-For", x.enc)
		}
		if x.ray != "" {
			h.Set("Cf-Ray", x.ray)
		}
		a := x.c.Detectar(x.remoto, h, placas)
		if strings.Join(a.Redes, " ") != x.redes || a.Cloudflare != x.nuvem || a.Certo != x.certo || a.Proxy != (x.enc != "") {
			t.Errorf("%s: %+v", x.por, a)
		}
		if n := com(t, x.c.Cloudflare || a.Cloudflare, append(slices.Clone(x.c.Redes), a.Redes...)...); x.enc != "" && n.Cliente(x.remoto, h.Values("X-Forwarded-For")) == a.IP != x.certo {
			t.Errorf("%s: aplicar o que foi achado não dá no mesmo", x.por)
		}
	}
}

func TestRedes(t *testing.T) {
	c := com(t, false, " 10.1.2.3/24 ", "10.1.2.0/24", "", "10.5.5.5", "fd00::1")
	if s := strings.Join(c.Redes, " "); s != "10.1.2.0/24 10.5.5.5/32 fd00::1/128" {
		t.Error(s)
	}
	for _, x := range []string{"casa", "10.0.0.0/33", "10.0.0.0-10.0.0.9", "http://10.0.0.1"} {
		if _, err := (&Config{}).Com(Ajustes{Redes: []string{x}}); err == nil {
			t.Errorf("%q passou", x)
		}
	}
	for _, x := range []string{"0.0.0.0/0", "::/0", "128.0.0.0/1"} {
		if ConferirRedes([]string{x}, nil) == nil {
			t.Errorf("%q passou", x)
		}
		if ConferirRedes([]string{x}, []string{x}) != nil {
			t.Errorf("%q já estava lá e impediu de salvar", x)
		}
	}
	if err := ConferirRedes([]string{"10.0.0.0/8", "fc00::/7"}, nil); err != nil {
		t.Error(err)
	}
}

// Ajustes salvos antes desta versão não falam de redes: continua valendo a variável.
func TestRedesDoCompose(t *testing.T) {
	for k, v := range map[string]string{"DBSERVER": "x", "DBNAME": "x", "DBUSER": "x", "DBPASSWD": "x", "HMAIL_SEGREDO": strings.Repeat("a", 32), "HMAIL_PROXIES_CONFIAVEIS": "192.168.171.0/24,fd00:1::/64, 173.245.48.0/20,103.21.244.0/22"} {
		t.Setenv(k, v)
	}
	c, err := Ler()
	if err != nil {
		t.Fatal(err)
	}
	antigo, err := c.Com(Ajustes{Imap: "a.b:993"})
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range []*Config{c, antigo} {
		if strings.Join(x.Redes, " ") != "192.168.171.0/24 fd00:1::/64" || !x.Cloudflare {
			t.Errorf("%v %v", x.Redes, x.Cloudflare)
		}
		if r := x.Cliente("192.168.171.24:1", []string{"9.9.9.9, 172.70.1.1"}); r != "9.9.9.9" {
			t.Error(r)
		}
	}
	// Uma lista vazia salva no painel é uma escolha, e vale.
	if v, _ := c.Com(Ajustes{Redes: []string{}}); len(v.Redes) != 0 || v.Cloudflare {
		t.Errorf("%v %v", v.Redes, v.Cloudflare)
	}
	if !slices.Contains(NoPainel(), "HMAIL_PROXIES_CONFIAVEIS") {
		t.Error("não diz que já pode sair do compose")
	}
}

func TestRenovarNuvem(t *testing.T) {
	antes, end := nuvem.Load(), enderecoNuvem
	defer func() { nuvem.Store(antes); enderecoNuvem = end }()
	corpo, status := "", 200
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(status); w.Write([]byte(corpo)) }))
	defer s.Close()
	enderecoNuvem = s.URL
	for _, ruim := range []string{``, `<html>`, `{"success":false}`, `{"success":true,"result":{"ipv4_cidrs":[],"ipv6_cidrs":[]}}`,
		`{"success":true,"result":{"ipv4_cidrs":["0.0.0.0/0"],"ipv6_cidrs":["2400:cb00::/32"]}}`, `{"success":true,"result":{"ipv4_cidrs":["10.0.0.0/8"],"ipv6_cidrs":["2400:cb00::/32"]}}`} {
		if corpo = ruim; RenovarNuvem(context.Background()) == nil || nuvem.Load() != antes {
			t.Errorf("aceitou %q", ruim)
		}
	}
	corpo = `{"success":true,"result":{"ipv4_cidrs":["9.8.0.0/16"],"ipv6_cidrs":["2400:cb00::/32"]}}`
	if status = 500; RenovarNuvem(context.Background()) == nil {
		t.Error("aceitou um erro 500")
	}
	if status = 200; RenovarNuvem(context.Background()) != nil {
		t.Error("recusou uma lista boa")
	}
	if n, q := Nuvem(); n != 2 || q == nil || time.Since(*q) > time.Minute || !com(t, true).confiavel(netip.MustParseAddr("9.8.1.1")) {
		t.Error("a lista nova não está valendo")
	}
	if corpo = ""; RenovarNuvem(context.Background()) != nil {
		t.Error("perguntou de novo no mesmo dia")
	}
}
