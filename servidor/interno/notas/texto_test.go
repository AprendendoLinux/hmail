package notas

import (
	"strings"
	"testing"
)

func TestLimpar(t *testing.T) {
	Limpar := func(s string) string { r, _ := Limpar(s); return r }
	for _, x := range [][2]string{
		{"oi", "oi"},
		{"<h1>Um</h1><p>dois <strong>três</strong></p>", "<h1>Um</h1><div>dois <b>três</b></div>"},
		{`<img src=x onerror=alert(1)><b onclick="x()">a</b><script>alert(1)</script>`, "<b>a</b>"},
		{`<a href="javascript:alert(1)">clique</a>`, "clique"},
		{"1 &lt; 2 &amp; <i>3</i>", "1 &lt; 2 &amp; <i>3</i>"},
		{`<svg><style><img src=x onerror=alert(1)></style></svg>fim`, "fim"},
		{"<noscript><p title=\"</noscript><img src=x onerror=alert(1)>\">", ""},
	} {
		if r := Limpar(x[0]); r != x[1] && !(x[1] == "" && !strings.Contains(r, "<img")) {
			t.Errorf("Limpar(%q) = %q, devia ser %q", x[0], r, x[1])
		}
		if r := Limpar(Limpar(x[0])); r != Limpar(x[0]) {
			t.Errorf("limpar duas vezes mudou %q", r)
		}
	}
	if r := Limpar(strings.Repeat("<div>", 400) + "x"); !strings.Contains(r, "x") || len(r) > 2000 {
		t.Error("aninhado demais", len(r))
	}
	if _, err := conferirTexto(strings.Repeat("<div>", 5000) + "x"); err == nil {
		t.Error("um texto que não dá para ler não pode virar uma nota vazia")
	}
}

func TestJuntar(t *testing.T) {
	// "a b* c" : b está feito.
	ler := func(s string) (r []Item) {
		for _, p := range strings.Fields(s) {
			id, texto, tem := strings.Cut(strings.TrimRight(p, "*"), ":")
			if !tem {
				texto = id
			}
			r = append(r, Item{ID: id, Texto: texto, Feito: strings.HasSuffix(p, "*")})
		}
		return
	}
	ver := func(xs []Item) string {
		var r []string
		for _, x := range xs {
			s := x.ID
			if x.Texto != x.ID {
				s += ":" + x.Texto
			}
			if x.Feito {
				s += "*"
			}
			r = append(r, s)
		}
		return strings.Join(r, " ")
	}
	for _, c := range [][5]string{
		{"cada um marca um", "a b c", "a* b c", "a b c*", "a* b c*"},
		{"cada um põe um", "a b", "a m b", "a b o", "a m b o"},
		{"o outro apagou", "a b c", "a* b c", "a c", "a* c"},
		{"o outro apagou o que mudei", "a b", "a b:novo", "a", "a b:novo"},
		{"apaguei e o outro não mexeu", "a b c", "a c", "a b c*", "a c*"},
		{"apaguei e o outro mudou", "a b", "a", "a b:dele", "a b:dele"},
		{"mudei a ordem e o outro marcou", "a b c", "c a b", "a b* c", "c a b*"},
		{"os dois mudaram o mesmo", "a", "a:eu", "a:ele", "a:eu"},
		{"o outro pôs no começo", "a b", "a b*", "x a b", "x a b*"},
		{"ninguém mais mexeu", "a b", "b a", "a b", "b a"},
	} {
		if r := ver(juntar(ler(c[1]), ler(c[2]), ler(c[3]))); r != c[4] {
			t.Errorf("%s: %q, devia ser %q", c[0], r, c[4])
		}
	}
}

func TestEmTexto(t *testing.T) {
	if r := emTexto("Feira", "", true, []Item{{Texto: "pão", Feito: true}, {Texto: "sal", Recuo: true}}); r != "Feira\n\n[x] pão\n    [ ] sal" {
		t.Errorf("%q", r)
	}
	if r := emTexto("", "<div>um</div><div>dois</div>", false, nil); r != "um\ndois" {
		t.Errorf("%q", r)
	}
}
