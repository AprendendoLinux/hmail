package agenda

import (
	"slices"
	"strings"
	"time"

	"github.com/emersion/go-ical"
)

// DeFora é uma agenda publicada num endereço da internet: só se lê.
type DeFora struct {
	Nome string
	cs   []*Cal // um por evento, com as mudanças de cada repetição
}

func LerDeFora(b []byte) (*DeFora, error) {
	cal, err := Ler(b)
	if err != nil {
		return nil, err
	}
	r := &DeFora{Nome: strings.TrimSpace(texto(cal.Props, "X-WR-CALNAME"))}
	por := map[string]*Cal{}
	for _, c := range eventosDe(cal) {
		u := texto(c.Props, ical.PropUID)
		k := por[u]
		if k == nil {
			k = ical.NewCalendar()
			for _, f := range cal.Children {
				if f.Name == ical.CompTimezone {
					k.Children = append(k.Children, f) // são os mesmos: ninguém muda esta agenda
				}
			}
			por[u] = k
			r.cs = append(r.cs, k)
		}
		c.Children = nil // os lembretes são de quem publicou
		k.Children = append(k.Children, c)
	}
	return r, nil
}

func (d *DeFora) Eventos(id string, de, ate time.Time, fuso *time.Location) []Evento {
	r := []Evento{}
	for _, c := range d.cs {
		for _, e := range Expandir(c, de, ate, fuso, func(string) bool { return false }) {
			e.Agenda, e.ID, e.Meu, e.Resposta = id, e.UID, false, ""
			r = append(r, e)
		}
	}
	return r
}

// OrdenarEventos põe em ordem o que veio de agendas diferentes.
func OrdenarEventos(es []Evento) {
	slices.SortStableFunc(es, func(x, y Evento) int { return strings.Compare(x.Inicio, y.Inicio) })
}
