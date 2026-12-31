package filtros

import (
	"reflect"
	"strings"
	"testing"

	"hmail/interno/busca"
)

func TestIdaEVolta(t *testing.T) {
	fs := []Filtro{
		{ID: "1", Busca: `de:ana@x.com assunto:"a \ b" ${d} "x`, Acoes: Acoes{Marcador: `Cli${d}"entes\`, Lida: true}},
		{ID: "2", Busca: "é\u2028# hmail-filtro: {}", Acoes: Acoes{Excluir: true, NuncaSpam: true}},
	}
	txt, err := gerar(&estado{filtros: fs, inclui: `so"go`}, "eu@x.com")
	if err != nil {
		t.Fatal(err)
	}
	got, inc, err := interpretar(txt)
	if err != nil || inc != `so"go` || !reflect.DeepEqual(got, fs) {
		t.Fatalf("%v %q %+v\n%s", err, inc, got, txt)
	}
}

func TestTexto(t *testing.T) {
	for s, quer := range map[string]string{`a"b\c`: `"a\"b\\c"`, "x${y}": `"x${d}{y}"`, "a\r\nb": `"a  b"`} {
		if g := texto(s); g != quer {
			t.Errorf("texto(%q) = %s; quero %s", s, g, quer)
		}
	}
	if g := expressao("a.b"); g != `(a|á|à|â|ã|ä|Á|À|Â|Ã|Ä)\.b` {
		t.Error(g)
	}
}

func TestCondicao(t *testing.T) {
	for _, q := range []string{"em:entrada", "a depois:2026/1/1", "-está:lida", "maior:x", "marcador:x"} {
		if _, err := condicao(busca.Ler(q), "eu@x.com"); err == nil {
			t.Error("deveria recusar", q)
		}
	}
	g, err := condicao(busca.Ler("de:eu OR -para:b@x.com"), "eu@x.com")
	if err != nil || g != `anyof(address :is "From" "eu@x.com", not address :is ["To", "Cc", "Bcc"] "b@x.com")` {
		t.Error(g, err)
	}
	for _, f := range []Filtro{{Busca: ""}, {Busca: "a"}, {Busca: "a", Acoes: Acoes{Encaminhar: "x"}}, {Busca: "a", Acoes: Acoes{Encaminhar: "eu@x.com"}}} {
		if validar(&f, "eu@x.com") == nil {
			t.Errorf("deveria recusar %+v", f)
		}
	}
	if !strings.Contains(texto("${"), "${d}{") {
		t.Error("variável vazando")
	}
}
