package correio

import (
	"strings"
	"testing"
)

func TestIDPesquisavel(t *testing.T) {
	for id, quer := range map[string]bool{
		"CAF=x1Yz-_a+b9@mail.exemplo.test": true,
		"000001d9a1b2$c3d4$e5f6$@x.test":   true,
		"abc/def/12@github.test":           true,
		"":                                 false,
		"a@b":                              false,
		`"com espaço"@x.test`:              false,
		"ação-12345@x.test":                false,
		"1\r\nA1 LOGOUT@x.test":            false,
		strings.Repeat("a", 300) + "@x":    false,
	} {
		if r := idPesquisavel(id); r != quer {
			t.Errorf("%q: %v", id, r)
		}
	}
}
