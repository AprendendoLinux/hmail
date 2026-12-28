package correio

import "testing"

func TestParametro(t *testing.T) {
	for _, c := range []struct {
		ps   map[string]string
		quer string
	}{
		{map[string]string{"filename": "a b.pdf"}, "a b.pdf"},
		{map[string]string{"FILENAME*": "utf-8''Proposta%20A%C3%A7%C3%A3o.pdf"}, "Proposta Ação.pdf"},
		{map[string]string{"filename*": "iso-8859-1'pt'A%E7%E3o.pdf"}, "Ação.pdf"},
		{map[string]string{"filename*0*": "utf-8''A%C3%A7", "filename*1*": "%C3%A3o", "filename*2": ".pdf"}, "Ação.pdf"},
		{map[string]string{"filename*0": "longo ", "filename*1": "nome.txt"}, "longo nome.txt"},
		{map[string]string{"filename": "=?utf-8?Q?A=C3=A7=C3=A3o.pdf?="}, "Ação.pdf"},
		{map[string]string{}, ""},
	} {
		if g := parametro(c.ps, "filename"); g != c.quer {
			t.Errorf("%v: %q; quero %q", c.ps, g, c.quer)
		}
	}
}
