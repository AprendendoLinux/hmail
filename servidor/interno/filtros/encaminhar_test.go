package filtros

import (
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestEncaminhar(t *testing.T) {
	x := &Encaminhamento{Para: "eu@fora.com", Copia: "lida", SemSpam: true, Desde: time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)}
	txt, err := gerar(&estado{encaminha: x, filtros: []Filtro{{ID: "1", Busca: "a", Acoes: Acoes{NuncaSpam: true}}}}, "eu@x.com")
	if err != nil {
		t.Fatal(err)
	}
	if y, err := lerEncaminhamento(txt); err != nil || !reflect.DeepEqual(x, y) {
		t.Errorf("%v %+v", err, y)
	}
	salva, desvia, age := strings.Index(txt, `set "salvo"`), strings.Index(txt, `if string "${aplicar}" "1" { redirect :copy "eu@fora.com"; }`), strings.Index(txt, `addflag "\\Seen"`)
	if salva < 0 || desvia < salva || age < desvia {
		t.Errorf("ordem errada: %d %d %d\n%s", salva, desvia, age, txt)
	}
	x.SemSpam, x.Copia = false, "excluir"
	if txt, _ = gerar(&estado{encaminha: x}, "eu@x.com"); !strings.Contains(txt, `if true { redirect :copy "eu@fora.com"; }`) || !strings.Contains(txt, `set "excluir" "1"`) {
		t.Error(txt)
	}
	if txt, _ = gerar(&estado{}, "eu@x.com"); strings.Contains(txt, "redirect") {
		t.Error("não deveria encaminhar")
	}
}

func TestDesvios(t *testing.T) {
	g := desviosDe("require [\"copy\"];\n# redirect \"nao@x.com\";\nif true {\n  redirect :copy \"A@x.com\";\n}\nif false { redirect \"b@x.com\"; }\nredirect \"a@x.com\";\nkeep;\n")
	if !reflect.DeepEqual(g, []string{"a@x.com", "b@x.com"}) {
		t.Error(g)
	}
}
