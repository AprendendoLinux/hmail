package lingua

import (
	"context"
	"testing"
)

func TestLingua(t *testing.T) {
	for s, quer := range map[string]Lingua{"": PT, "pt-BR": PT, "en": EN, "en-US,en;q=0.9": EN, "de": DE, "de-AT": DE, "fr": PT} {
		if Ler(s) != quer {
			t.Errorf("Ler(%q) = %s", s, Ler(s))
		}
	}
	if Do(context.Background()) != PT || Do(Com(context.Background(), DE)) != DE || DE.Diz("a", "b", "c") != "c" {
		t.Error("a língua do pedido se perdeu")
	}
}
