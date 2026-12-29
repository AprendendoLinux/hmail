package api

import (
	"testing"
	"time"
)

func TestLimiteAjustavel(t *testing.T) {
	max := 3
	l := novoLimite(0, time.Minute)
	l.vale = func() int { return max }
	quantas := func() (n int) {
		for n < 50 && l.tentar("a") {
			n++
		}
		return
	}
	if n := quantas(); n != 3 {
		t.Fatalf("bloqueou depois de %d", n)
	}
	if max = 5; quantas() != 2 {
		t.Error("aumentar não vale na hora")
	}
	if max = 2; l.tentar("a") {
		t.Error("diminuir não vale na hora")
	}
	if max = 0; quantas() != 50 {
		t.Error("desligado, ainda bloqueia")
	}
	if max = 3; quantas() != 3 {
		t.Error("religado, não recomeça do zero")
	}
	if f := novoLimite(2, time.Minute); !f.tentar("a") || !f.tentar("a") || f.tentar("a") {
		t.Error("limite fixo")
	}
}
