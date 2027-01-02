package agenda

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/emersion/go-ical"

	"hmail/interno/lingua"
)

func reuniao(t *testing.T, repete string, quem ...string) *ical.Calendar {
	t.Helper()
	e := ev("Reunião", "03-01", "10:00", "11:00", repete)
	for _, q := range quem {
		e.Convidados = append(e.Convidados, Convidado{Email: q})
	}
	c, err := Novo(e, Dono{"Eu", "eu@x.test"})
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func resumo(es []Envio) string {
	var r []string
	for _, e := range es {
		x := e.Metodo + " " + strings.Split(e.Para.Email, "@")[0]
		if e.Mudou && e.Metodo == Pedido {
			x += " mudou"
		}
		for _, c := range eventosDe(e.Cal) {
			if p := c.Props.Get(ical.PropRecurrenceID); p != nil {
				x += " " + p.Value[:8]
			}
		}
		r = append(r, x)
	}
	return strings.Join(r, "; ")
}

func TestEnvios(t *testing.T) {
	sp, _ := time.LoadLocation("America/Sao_Paulo")
	a, b, dono := "ana@y.test", "bia@y.test", Dono{"Eu", "eu@x.test"}
	muda := func(antes *ical.Calendar, f func(*arquivo) error) string {
		t.Helper()
		x := &arquivo{Clonar(antes), sp}
		if err := f(x); err != nil {
			t.Fatal(err)
		}
		return resumo(Mudanca{Antes: antes, Depois: x.cal}.Envios(sp))
	}
	novo := func(h1, h2, repete string, quem ...string) Evento {
		e := ev("Reunião", "03-01", h1, h2, repete)
		for _, q := range quem {
			e.Convidados = append(e.Convidados, Convidado{Email: q})
		}
		return e
	}
	s := reuniao(t, "FREQ=DAILY;COUNT=5", a, b)
	igual(t, resumo(Mudanca{Depois: s}.Envios(sp)), "REQUEST ana; REQUEST bia")
	igual(t, resumo(Mudanca{Antes: s}.Envios(sp)), "CANCEL ana; CANCEL bia")
	igual(t, muda(s, func(x *arquivo) error {
		return x.mudarTodos("", novo("10:00", "11:00", "FREQ=DAILY;COUNT=5", a, b), dono)
	}), "")
	igual(t, muda(s, func(x *arquivo) error {
		return x.mudarTodos("", novo("12:00", "13:00", "FREQ=DAILY;COUNT=5", a, b), dono)
	}), "REQUEST ana mudou; REQUEST bia mudou")
	igual(t, muda(s, func(x *arquivo) error {
		return x.mudarTodos("", novo("10:00", "11:00", "FREQ=DAILY;COUNT=5", a, "caio@y.test"), dono)
	}), "CANCEL bia; REQUEST caio")
	inst := chave(time.Date(2027, 3, 3, 10, 0, 0, 0, sp), false)
	igual(t, muda(s, func(x *arquivo) error { return x.tirar(inst) }), "CANCEL ana 20270303; CANCEL bia 20270303")
	igual(t, muda(s, func(x *arquivo) error {
		e := novo("15:00", "16:00", "", a, b)
		e.Inicio, e.Fim = strings.Replace(e.Inicio, "-01T", "-03T", 1), strings.Replace(e.Fim, "-01T", "-03T", 1)
		return x.mudarEsta(inst, e, dono)
	}), "REQUEST ana mudou 20270303; REQUEST bia mudou 20270303")
}

func TestIdaEVolta(t *testing.T) {
	sp, _ := time.LoadLocation("America/Sao_Paulo")
	ana := Quem(func(e string) bool { return e == "ana@y.test" })
	serie := reuniao(t, "FREQ=DAILY;COUNT=5", "ana@y.test")
	convite := func(m Mudanca) *Convite {
		t.Helper()
		b, err := m.Envios(sp)[0].Bytes()
		if err != nil {
			t.Fatal(err)
		}
		v, err := LerConvite(b)
		if err != nil || v == nil {
			t.Fatal(err, v)
		}
		return v
	}
	dela, _ := Receber(nil, convite(Mudanca{Depois: serie}), []Lembrete{{"aviso", 15}}, ana, sp)
	igual(t, MinhaResposta(dela, "", ana, sp), "pendente")

	// Sim para a série, não para um dia.
	inst := chave(time.Date(2027, 3, 3, 10, 0, 0, 0, sp), false)
	leva := func(instancia, resposta, de string) bool {
		t.Helper()
		volta, err := Atender(dela, instancia, Esta, resposta, ana, Dono{"Ana", "ana@y.test"}, sp)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := Bytes(volta)
		v, err := LerConvite(b)
		if err != nil {
			t.Fatal(err)
		}
		m, err := AnotarResposta(serie, v, de, sp)
		if err != nil {
			t.Fatal(err)
		}
		return m
	}
	if leva("", "sim", "outro@y.test") {
		t.Fatal("aceitou a resposta de outra pessoa")
	}
	if !leva("", "sim", "ana@y.test") || !leva(inst, "nao", "ana@y.test") {
		t.Fatal("não anotou a resposta")
	}
	olha := func(cal *ical.Calendar) string {
		var r []string
		for _, e := range Expandir(cal, time.Date(2027, 3, 1, 0, 0, 0, 0, sp), time.Date(2027, 3, 9, 0, 0, 0, 0, sp), sp, eu) {
			i := slices.IndexFunc(e.Convidados, func(c Convidado) bool { return c.Email == "ana@y.test" })
			r = append(r, e.Inicio[8:16]+e.Convidados[i].Resposta)
		}
		slices.Sort(r)
		return strings.Join(r, " ")
	}
	igual(t, olha(serie), "01T13:00sim 02T13:00sim 03T13:00nao 04T13:00sim 05T13:00sim")

	// Mudou só o nome: a resposta fica. Mudou o horário: precisa responder de novo.
	for _, x := range [][3]string{{"10:00", "11:00", "sim"}, {"12:00", "13:00", "pendente"}} {
		antes := Clonar(serie)
		e := ev("Outro nome", "03-01", x[0], x[1], "FREQ=DAILY;COUNT=5")
		e.Convidados = []Convidado{{Email: "ana@y.test"}}
		if err := (&arquivo{serie, sp}).mudarTodos("", e, Dono{"Eu", "eu@x.test"}); err != nil {
			t.Fatal(err)
		}
		v := convite(Mudanca{Antes: antes, Depois: serie})
		var m bool
		if dela, m = Receber(dela, v, nil, ana, sp); !m {
			t.Fatal("não recebeu a mudança")
		}
		igual(t, MinhaResposta(dela, "", ana, sp), x[2])
		if n := len(mestre(dela).Children); n != 1 {
			t.Fatal("lembretes:", n)
		}
		if _, m = Receber(dela, v, nil, ana, sp); m {
			t.Fatal("o mesmo convite de novo mudou algo")
		}
	}
	igual(t, map[bool]string{true: "mais novo"}[MaisNovo(dela, convite(Mudanca{Depois: reuniao(t, "", "ana@y.test")}), sp)], "mais novo")

	// Cancelar um dia e depois tudo.
	antes := Clonar(serie)
	inst = chave(time.Date(2027, 3, 4, 12, 0, 0, 0, sp), false)
	if err := (&arquivo{serie, sp}).tirar(inst); err != nil {
		t.Fatal(err)
	}
	if Desmarcar(dela, convite(Mudanca{Antes: antes, Depois: serie}), sp) {
		t.Fatal("tirou tudo")
	}
	if n := len(Expandir(dela, time.Date(2027, 3, 1, 0, 0, 0, 0, sp), time.Date(2027, 3, 9, 0, 0, 0, 0, sp), sp, ana)); n != 4 {
		t.Fatal("sobraram", n)
	}
	if !Desmarcar(dela, convite(Mudanca{Antes: serie}), sp) {
		t.Fatal("não cancelou")
	}
}

func TestFusoParaOSOGo(t *testing.T) {
	for _, x := range [][2]string{{"America/Sao_Paulo", "/hmail/America/Sao_Paulo"}, {"America/New_York", "America/New_York"}} {
		e := ev("a", "06-10", "10:00", "11:00", "")
		e.Fuso = x[0]
		c, err := Novo(e, Dono{})
		if err != nil {
			t.Fatal(err)
		}
		garantirFusos(c)
		paraOSOGo(c)
		b, err := escrever(c)
		if err != nil {
			t.Fatal(err)
		}
		if n := strings.Count(string(b), "TZID="+x[1]+":"); n != 2 || strings.Count(string(b), "TZID:"+x[1]) != 1 || strings.Count(string(b), "BEGIN:VTIMEZONE") != 1 {
			t.Fatalf("%s:\n%s", x[0], b)
		}
		v, err := Ler(b)
		if err != nil {
			t.Fatal(err)
		}
		igual(t, mestre(v).Props.Get(ical.PropDateTimeStart).Params.Get(ical.PropTimezoneID), x[0])
	}
}

func TestCarta(t *testing.T) {
	sp, _ := time.LoadLocation("America/Sao_Paulo")
	e := ev("Revisão <b>", "03-01", "10:00", "11:30", "FREQ=WEEKLY;BYDAY=MO,WE;COUNT=6")
	e.Local, e.Descricao, e.Link = "Sala 2", "Trazer\nnotas", "https://reuniao.test/a"
	as, tx, h, err := e.Carta(Convida, "Bruno", sp, lingua.PT)
	if err != nil {
		t.Fatal(err)
	}
	igual(t, as, "Convite: Revisão <b>, seg., 1 de mar. de 2027, 10:00 – 11:30 (GMT-3)")
	for _, x := range []string{"Bruno convidou você para este evento", "Toda semana: segunda-feira, quarta-feira, 6 vezes", "Entrar na reunião: https://reuniao.test/a", "Onde: Sala 2"} {
		if !strings.Contains(tx, x) {
			t.Fatalf("falta %q em\n%s", x, tx)
		}
	}
	if strings.Contains(h, "<b>") || !strings.Contains(h, "Revisão &lt;b&gt;") {
		t.Fatal(h)
	}
	as, _, _, _ = e.Carta(Nao, "Bruno", sp, lingua.EN)
	igual(t, as, "Declined: Revisão <b>, Mon, Mar 1, 2027, 10:00 AM – 11:30 AM (GMT-3)")
	as, tx, _, _ = e.Carta(Convida, "Bruno", sp, lingua.DE)
	igual(t, as, "Einladung: Revisão <b>, Mo., 1. März 2027, 10:00 – 11:30 Uhr (GMT-3)")
	for _, x := range []string{"Bruno hat Sie zu diesem Termin eingeladen", "Wann: Montag, 1. März 2027", "Wöchentlich: Montag, Mittwoch, 6-mal", "An Besprechung teilnehmen: https://reuniao.test/a", "Wo: Sala 2"} {
		if !strings.Contains(tx, x) {
			t.Fatalf("falta %q em\n%s", x, tx)
		}
	}
}

func TestDeFora(t *testing.T) {
	d, err := LerDeFora([]byte("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:x\r\nX-WR-CALNAME:Aulas\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTAMP:20270101T000000Z\r\nDTSTART:20270301T130000Z\r\nDTEND:20270301T140000Z\r\nRRULE:FREQ=DAILY;COUNT=3\r\nSUMMARY:A\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT5M\r\nEND:VALARM\r\nEND:VEVENT\r\n" +
		"BEGIN:VEVENT\r\nUID:b\r\nDTSTAMP:20270101T000000Z\r\nDTSTART;VALUE=DATE:20270302\r\nSUMMARY:B\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTAMP:20270101T000000Z\r\nRECURRENCE-ID:20270302T130000Z\r\nDTSTART:20270302T150000Z\r\nDTEND:20270302T160000Z\r\nSUMMARY:A2\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"))
	if err != nil {
		t.Fatal(err)
	}
	var r []string
	for _, e := range d.Eventos("link-1", time.Date(2027, 3, 1, 0, 0, 0, 0, sp), time.Date(2027, 3, 9, 0, 0, 0, 0, sp), sp) {
		r = append(r, e.Inicio[8:]+e.Titulo)
		if e.Meu || len(e.Lembretes) != 0 || e.Agenda != "link-1" {
			t.Errorf("%+v", e)
		}
	}
	slices.Sort(r)
	igual(t, d.Nome+" "+strings.Join(r, " "), "Aulas 01T13:00:00ZA 02B 02T15:00:00ZA2 03T13:00:00ZA")
}
