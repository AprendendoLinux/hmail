package correio

import "testing"

func TestDistancia(t *testing.T) {
	for _, x := range []struct {
		termo, principal, texto string
		quer                    int
	}{
		{"a", "[CASE 17] [AWS Settings]\n", "", 0},
		{"a", "Marcos Araújo\n", "", 0},
		{"ara", "Marcos ARAÚJO marcos@x.test\n", "", 0},
		{"a", "Coruja\n", "segue o anexo", 1},
		{"a", "Coruja\n", "tudo certo", 2},
		{"orcam", "Re: Orçamento", "", 0},
		{"pichau", "Atendimento sac@pichau.test\n", "", 0},
		{"dimento", "Atendimento", "", 2},
	} {
		if n := distancia([]string{dobrar(x.termo)}, dobrar(x.principal), dobrar(x.texto)); n != x.quer {
			t.Errorf("%q em %q / %q: %d, esperado %d", x.termo, x.principal, x.texto, n, x.quer)
		}
	}
	if s := semMeus("Ana ana@x.test\nMariana mariana@x.test\n eu@y.test\n", []string{"ana@x.test", "eu@y.test"}); s != "Mariana mariana@x.test\n\n" {
		t.Errorf("semMeus: %q", s)
	}
}
