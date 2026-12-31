package agenda

import (
	"strings"
	"testing"
	"time"
)

func paginaTeste() Pagina {
	p := Pagina{Titulo: "Conversa", Minutos: 30, Dias: 60, Fuso: "America/Sao_Paulo"}
	for d := 1; d <= 5; d++ {
		p.Semana[d] = []Faixa{{540, 660}, {840, 900}} // 9h-11h e 14h-15h
	}
	return p
}

func horas(ts []time.Time, l *time.Location) string {
	var r []string
	for _, t := range ts {
		r = append(r, t.In(l).Format("02 15:04"))
	}
	return strings.Join(r, ",")
}

func TestLivres(t *testing.T) {
	sp := carregar("America/Sao_Paulo")
	em := func(d, h, m int) time.Time { return time.Date(2027, 3, d, h, m, 0, 0, sp) }
	seg, ter, dom := em(8, 0, 0), em(9, 0, 0), em(7, 0, 0)
	for _, x := range []struct {
		nome, quer string
		muda       func(p *Pagina)
		de, ate    time.Time
		agora      time.Time
		ocupados   []Ocupado
		porDia     map[string]int
	}{
		{nome: "um dia", quer: "08 09:00,08 09:30,08 10:00,08 10:30,08 14:00,08 14:30"},
		{nome: "fim de semana sem horários", de: dom, ate: seg, quer: ""},
		{nome: "ocupado encosta mas não atrapalha", ocupados: []Ocupado{{em(8, 9, 30), em(8, 10, 0)}}, quer: "08 09:00,08 10:00,08 10:30,08 14:00,08 14:30"},
		{nome: "ocupado pega dois", ocupados: []Ocupado{{em(8, 9, 45), em(8, 10, 15)}, {em(8, 13, 0), em(8, 18, 0)}}, quer: "08 09:00,08 10:30"},
		{nome: "folga", muda: func(p *Pagina) { p.Folga = 15 }, ocupados: []Ocupado{{em(8, 14, 40), em(8, 15, 0)}}, quer: "08 09:00,08 09:45,08 10:30"},
		{nome: "antecedência", muda: func(p *Pagina) { p.Antecedencia = 4 }, agora: em(8, 6, 15), quer: "08 10:30,08 14:00,08 14:30"},
		{nome: "o que já passou", agora: em(8, 14, 10), quer: "08 14:30"},
		{nome: "longe demais", muda: func(p *Pagina) { p.Dias = 2 }, agora: em(6, 9, 20), quer: "08 09:00"},
		{nome: "limite do dia", muda: func(p *Pagina) { p.PorDia = 2 }, porDia: map[string]int{"2027-03-08": 2}, quer: ""},
		{nome: "abaixo do limite", muda: func(p *Pagina) { p.PorDia = 2; p.Minutos = 60 }, porDia: map[string]int{"2027-03-08": 1}, quer: "08 09:00,08 10:00,08 14:00"},
	} {
		p := paginaTeste()
		if x.muda != nil {
			x.muda(&p)
		}
		if x.de.IsZero() {
			x.de, x.ate = seg, ter
		}
		if x.agora.IsZero() {
			x.agora = em(1, 8, 0)
		}
		if err := p.Conferir(); err != nil {
			t.Fatal(x.nome, err)
		}
		if tem := horas(p.Livres(x.de.UTC(), x.ate.UTC(), x.agora, x.ocupados, x.porDia), sp); tem != x.quer {
			t.Errorf("%s:\n tem  %s\n quer %s", x.nome, tem, x.quer)
		}
	}
	// No dia em que o relógio muda, valem as horas do relógio.
	p := paginaTeste()
	p.Fuso, p.Semana[0] = "America/New_York", []Faixa{{60, 300}}
	p.Minutos = 60
	ny := p.Zona()
	if tem := horas(p.Livres(time.Date(2027, 3, 14, 0, 0, 0, 0, ny), time.Date(2027, 3, 15, 0, 0, 0, 0, ny), em(1, 8, 0), nil, nil), ny); tem != "14 01:00,14 03:00,14 04:00" {
		t.Error(tem)
	}
}

func TestConferirPagina(t *testing.T) {
	for nome, muda := range map[string]func(p *Pagina){
		"sem título": func(p *Pagina) { p.Titulo = " " }, "duração": func(p *Pagina) { p.Minutos = 0 }, "fuso": func(p *Pagina) { p.Fuso = "Marte/Base" }, "link": func(p *Pagina) { p.Link = "javascript:alert(1)" },
		"sobrepõe": func(p *Pagina) { p.Semana[1] = []Faixa{{600, 700}, {540, 601}} }, "ao contrário": func(p *Pagina) { p.Semana[1] = []Faixa{{600, 500}} },
		"não cabe": func(p *Pagina) { p.Minutos = 180 }, "nenhum horário": func(p *Pagina) { p.Semana = [7][]Faixa{} }, "dias": func(p *Pagina) { p.Dias = 900 },
	} {
		p := paginaTeste()
		if muda(&p); p.Conferir() == nil {
			t.Error("aceitou:", nome)
		}
	}
}
