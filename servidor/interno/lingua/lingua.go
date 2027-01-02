// Pacote lingua diz em que língua falar com cada pessoa: português, inglês ou alemão.
package lingua

import (
	"context"
	"strings"
)

type Lingua string

const (
	PT Lingua = "pt-BR"
	EN Lingua = "en"
	DE Lingua = "de"
)

// Ler entende a preferência da conta e o Accept-Language que a interface manda. O resto é português.
func Ler(s string) Lingua {
	for _, l := range []Lingua{EN, DE} {
		if strings.HasPrefix(s, string(l)) {
			return l
		}
	}
	return PT
}

// Diz escolhe a frase na língua certa.
func (l Lingua) Diz(pt, en, de string) string {
	switch l {
	case EN:
		return en
	case DE:
		return de
	}
	return pt
}

type chave struct{}

// Com guarda no pedido a língua da tela, e Do a lê.
func Com(ctx context.Context, l Lingua) context.Context { return context.WithValue(ctx, chave{}, l) }

func Do(ctx context.Context) Lingua {
	if l, ok := ctx.Value(chave{}).(Lingua); ok {
		return l
	}
	return PT
}
