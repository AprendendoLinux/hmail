package agenda

import (
	"net/url"
	"slices"
	"strings"
	"time"

	"hmail/interno/correio"
)

// Faixa é um pedaço do dia, em minutos desde a meia-noite.
type Faixa struct {
	De  int `json:"de"`
	Ate int `json:"ate"`
}

// Pagina é o que a pessoa decide sobre uma página de agendamento.
type Pagina struct {
	Titulo       string     `json:"titulo"`
	Descricao    string     `json:"descricao"`
	Local        string     `json:"local"`
	Link         string     `json:"link"` // da reunião; só quem marcou recebe
	Minutos      int        `json:"minutos"`
	Folga        int        `json:"folga"`        // minutos livres antes e depois de cada compromisso
	Antecedencia int        `json:"antecedencia"` // horas, no mínimo
	Dias         int        `json:"dias"`         // até quando dá para marcar
	PorDia       int        `json:"porDia"`       // no máximo; zero é sem limite
	Fuso         string     `json:"fuso"`
	Semana       [7][]Faixa `json:"semana"` // começa no domingo
}

func (p *Pagina) Conferir() error {
	p.Titulo, p.Local, p.Link = strings.Join(strings.Fields(p.Titulo), " "), strings.TrimSpace(p.Local), strings.TrimSpace(p.Link)
	p.Descricao = strings.TrimSpace(p.Descricao)
	switch {
	case p.Titulo == "":
		return correio.ErrPedido("dê um título à página")
	case len(p.Titulo) > 200 || len(p.Local) > 500 || len(p.Descricao) > 4000 || len(p.Link) > 1000:
		return correio.ErrPedido("um dos textos é longo demais")
	case p.Minutos < 5 || p.Minutos > 720:
		return correio.ErrPedido("a duração vai de 5 minutos a 12 horas")
	case p.Folga < 0 || p.Folga > 240 || p.Antecedencia < 0 || p.Antecedencia > 24*60 || p.Dias < 1 || p.Dias > 365 || p.PorDia < 0 || p.PorDia > 100:
		return correio.ErrPedido("um dos números está fora do limite")
	case carregar(p.Fuso) == nil:
		return correio.ErrPedido("fuso horário desconhecido")
	}
	if u, err := url.Parse(p.Link); p.Link != "" && (err != nil || u.Scheme != "https" && u.Scheme != "http" || u.Host == "") {
		return correio.ErrPedido("o link da reunião precisa começar com https://")
	}
	tem := false
	for d := range p.Semana {
		fs := p.Semana[d]
		if len(fs) > 10 {
			return correio.ErrPedido("horários demais no mesmo dia")
		}
		slices.SortFunc(fs, func(a, b Faixa) int { return a.De - b.De })
		for i, f := range fs {
			if f.De < 0 || f.Ate > 1440 || f.Ate <= f.De {
				return correio.ErrPedido("em cada dia, o fim precisa ser depois do início")
			}
			if i > 0 && f.De < fs[i-1].Ate {
				return correio.ErrPedido("há horários que se sobrepõem no mesmo dia")
			}
			tem = tem || f.Ate-f.De >= p.Minutos
		}
		if fs == nil {
			p.Semana[d] = []Faixa{} // na tela, uma lista vazia
		}
	}
	if !tem {
		return correio.ErrPedido("ofereça pelo menos um horário em que caiba a duração")
	}
	return nil
}

func (p Pagina) Zona() *time.Location {
	if l := carregar(p.Fuso); l != nil {
		return l
	}
	return time.UTC
}

func (p Pagina) Duracao() time.Duration { return time.Duration(p.Minutos) * time.Minute }

// Livres são os inícios que ainda dá para marcar entre de e ate. porDia diz quantos já há em cada data
// (AAAA-MM-DD, no fuso da página).
func (p Pagina) Livres(de, ate, agora time.Time, ocupados []Ocupado, porDia map[string]int) []time.Time {
	l, dura, folga, r := p.Zona(), p.Duracao(), time.Duration(p.Folga)*time.Minute, []time.Time{}
	cedo, tarde := agora.Add(time.Duration(p.Antecedencia)*time.Hour), agora.AddDate(0, 0, p.Dias)
	if de.After(cedo) {
		cedo = de
	}
	if ate.Before(tarde) {
		tarde = ate
	}
	c := cedo.In(l)
	for d := time.Date(c.Year(), c.Month(), c.Day(), 12, 0, 0, 0, l); ; d = d.AddDate(0, 0, 1) {
		dia := time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, l)
		if !dia.Before(tarde) {
			return r
		}
		if p.PorDia > 0 && porDia[d.Format(time.DateOnly)] >= p.PorDia {
			continue
		}
		for _, f := range p.Semana[d.Weekday()] {
			// Pelo relógio da pessoa, mesmo no dia em que ele muda.
			fim := time.Date(d.Year(), d.Month(), d.Day(), 0, f.Ate, 0, 0, l)
			for t := time.Date(d.Year(), d.Month(), d.Day(), 0, f.De, 0, 0, l); !t.Add(dura).After(fim); t = t.Add(dura + folga) {
				if t.Before(cedo) || !t.Before(tarde) {
					continue
				}
				i, z := t.Add(-folga), t.Add(dura+folga)
				if !slices.ContainsFunc(ocupados, func(o Ocupado) bool { return o.De.Before(z) && o.Ate.After(i) }) {
					r = append(r, t.UTC())
				}
			}
		}
	}
}
