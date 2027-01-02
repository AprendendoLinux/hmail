package busca

import (
	"strings"
	"testing"
)

func (n *No) texto() string {
	if n == nil {
		return "∅"
	}
	var f []string
	for _, x := range n.Filhos {
		f = append(f, x.texto())
	}
	switch n.Tipo {
	case E:
		return "E(" + strings.Join(f, ", ") + ")"
	case Ou:
		return "OU(" + strings.Join(f, ", ") + ")"
	case Nao:
		return "NAO(" + f[0] + ")"
	}
	if n.Campo == "" {
		return n.Valor
	}
	return n.Campo + "=" + n.Valor
}

func TestLer(t *testing.T) {
	for q, quer := range map[string]string{
		"":                                  "∅",
		"padaria  central":                  "E(padaria, central)",
		`from:julio subject:"novo site" -x`: "E(de=julio, assunto=novo site, NAO(x))",
		"de:(ana OR bruno) tem:anexo":       "E(OU(de=ana, de=bruno), tem=anexo)",
		"{a b c}":                           "OU(a, b, c)",
		"a OR b OR c d":                     "E(OU(a, b, c), d)",
		"a OR (b c)":                        "OU(a, E(b, c))",
		"-{a b}":                            "NAO(OU(a, b))",
		"-from:(a b)":                       "NAO(E(de=a, de=b))",
		"assunto:{a -b}":                    "OU(assunto=a, NAO(assunto=b))",
		"https://x.com/a:b 10:30":           "E(https://x.com/a:b, 10:30)",
		"from: ana":                         "de=ana",
		"((a":                               "a",
		"a) b":                              "E(a, b)",
		`"a b`:                              "a b",
		"- a -":                             "a",
		"OR a OR":                           "a",
		"larger:5M older_than:3d is:unread": "E(maior=5M, mais_antigo=3d, esta=unread)",
		"de:ana@x.com e-mail":               "E(de=ana@x.com, e-mail)",
		"from:":                             "∅",
		"von:ana betreff:(a ODER b) hat:anhang größer:5M älter_als:3d": "E(de=ana, OU(assunto=a, assunto=b), tem=anhang, maior=5M, mais_antigo=3d)",
		"a (b OR c) OR d":              "E(a, OU(OU(b, c), d))",
		strings.Repeat("(", 200) + "a": "∅",
	} {
		if got := Ler(q).texto(); got != quer {
			t.Errorf("Ler(%.60q) = %s; quero %s", q, got, quer)
		}
	}
	if n := Ler(strings.Repeat("x ", 5000)); len(n.Filhos) > maxFolhas {
		t.Error("sem limite de termos")
	}
	if !Endereco("ana@x.com") || Endereco("@x.com") || Endereco("ana@") || Endereco("ana") {
		t.Error("Endereco")
	}
	if !Ler("a -in:trash").IncluiDescarte() || Ler("in:inbox a").IncluiDescarte() {
		t.Error("IncluiDescarte")
	}
	for v, quer := range map[string]int64{"5M": 5 << 20, "10k": 10 << 10, "7": 7, "2MB": 2 << 20} {
		if n, ok := Tamanho(v); !ok || n != quer {
			t.Error(v, n)
		}
	}
	if _, ok := Tamanho("5x"); ok {
		t.Error("5x não é tamanho")
	}
}

func FuzzLer(f *testing.F) {
	f.Add("a OR (b -{c}) from:\"x")
	f.Fuzz(func(t *testing.T, s string) { Ler(s).Textos() })
}
