package api

import (
	"sync"
	"time"
)

// limite conta falhas de login por chave (IP ou conta) numa janela de tempo. O mailcow
// vê todos os logins vindo do IP do Hmail, então o freio precisa estar aqui.
type limite struct {
	mu     sync.Mutex
	max    int
	vale   func() int // se houver, manda no lugar de max; 0 desliga
	janela time.Duration
	falhas map[string][]time.Time
}

func novoLimite(max int, janela time.Duration) *limite {
	return &limite{max: max, janela: janela, falhas: map[string][]time.Time{}}
}

func (l *limite) recentes(k string) []time.Time {
	corte := time.Now().Add(-l.janela)
	fs := l.falhas[k]
	for len(fs) > 0 && fs[0].Before(corte) {
		fs = fs[1:]
	}
	if len(fs) == 0 {
		delete(l.falhas, k)
	} else {
		l.falhas[k] = fs
	}
	return fs
}

// tentar reserva uma tentativa; devolve falso se o limite estourou. A reserva acontece
// antes da conferência, para pedidos simultâneos não passarem do limite.
func (l *limite) tentar(k string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	max := l.max
	if l.vale != nil {
		if max = l.vale(); max == 0 {
			delete(l.falhas, k)
			return true
		}
	}
	if len(l.recentes(k)) >= max {
		return false
	}
	if len(l.falhas) > 50000 {
		for x := range l.falhas {
			l.recentes(x)
		}
	}
	l.falhas[k] = append(l.falhas[k], time.Now())
	return true
}

// perdoar devolve a reserva mais recente (login certo ou servidor fora do ar).
func (l *limite) perdoar(k string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if fs := l.falhas[k]; len(fs) > 1 {
		l.falhas[k] = fs[:len(fs)-1]
	} else {
		delete(l.falhas, k)
	}
}
