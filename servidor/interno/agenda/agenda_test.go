package agenda

import (
	"strings"
	"testing"
	"time"
)

var sp, _ = time.LoadLocation("America/Sao_Paulo")

func eu(e string) bool { return e == "eu@x.test" }

var dono = Dono{"Eu", "eu@x.test"}

func ler(t *testing.T, linhas ...string) *arquivo {
	t.Helper()
	c, err := Ler([]byte("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:x\r\n" + strings.Join(linhas, "\r\n") + "\r\nEND:VCALENDAR\r\n"))
	if err != nil {
		t.Fatal(err)
	}
	return &arquivo{c, sp}
}

func dias(a *arquivo, de, ate string) string {
	x, _ := time.ParseInLocation(time.DateOnly, de, sp)
	y, _ := time.ParseInLocation(time.DateOnly, ate, sp)
	// passa pela gravação, para conferir o que de fato é guardado
	b, err := escrever(a.cal)
	if err != nil {
		return err.Error()
	}
	c, err := Ler(b)
	if err != nil {
		return err.Error()
	}
	var r []string
	for _, e := range Expandir(c, x, y, sp, eu) {
		if e.DiaInteiro {
			r = append(r, e.Inicio[5:]+"/"+e.Fim[5:]+" "+e.Titulo)
			continue
		}
		i, _ := time.Parse(time.RFC3339, e.Inicio)
		f, _ := time.Parse(time.RFC3339, e.Fim)
		r = append(r, i.In(sp).Format("01-02 15:04")+f.In(sp).Format("-15:04")+" "+e.Titulo)
	}
	// as mudadas vêm antes; para o teste, em ordem de data
	for i := range r {
		for j := i + 1; j < len(r); j++ {
			if r[j] < r[i] {
				r[i], r[j] = r[j], r[i]
			}
		}
	}
	return strings.Join(r, "; ")
}

func igual(t *testing.T, tem, quer string) {
	t.Helper()
	if tem != quer {
		t.Errorf("\ntem:  %s\nquer: %s", tem, quer)
	}
}

func semanal(t *testing.T, mais ...string) *arquivo {
	l := append([]string{"BEGIN:VEVENT", "UID:a", "DTSTAMP:20270101T000000Z", "DTSTART;TZID=America/Sao_Paulo:20270104T090000", "DTEND;TZID=America/Sao_Paulo:20270104T100000", "SUMMARY:S"}, mais...)
	return ler(t, append(l, "END:VEVENT")...)
}

func ev(titulo, dia, h1, h2, repete string) Evento {
	p := func(h string) string {
		x, err := time.ParseInLocation("2006-01-02 15:04", "2027-"+dia+" "+h, sp)
		if err != nil {
			panic(err)
		}
		return x.Format(time.RFC3339)
	}
	return Evento{Titulo: titulo, Inicio: p(h1), Fim: p(h2), Fuso: "America/Sao_Paulo", Repete: repete, Lembretes: []Lembrete{}}
}

func TestRepeticoes(t *testing.T) {
	a := semanal(t, "RRULE:FREQ=WEEKLY;COUNT=4", "EXDATE;TZID=America/Sao_Paulo:20270111T090000")
	igual(t, dias(a, "2027-01-01", "2027-03-01"), "01-04 09:00-10:00 S; 01-18 09:00-10:00 S; 01-25 09:00-10:00 S")
	igual(t, dias(a, "2027-01-18", "2027-01-19"), "01-18 09:00-10:00 S")
	a = semanal(t, "RRULE:FREQ=DAILY;UNTIL=20270106")
	igual(t, dias(a, "2027-01-01", "2027-03-01"), "01-04 09:00-10:00 S; 01-05 09:00-10:00 S; 01-06 09:00-10:00 S")
	a = semanal(t, "RRULE:FREQ=HOURLY") // não trava nem enche a tela
	igual(t, dias(a, "2027-01-01", "2027-03-01"), "01-04 09:00-10:00 S")
	a = semanal(t, "RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30")
	igual(t, dias(a, "2027-01-01", "2027-03-01"), "")
}

func TestDiaInteiro(t *testing.T) {
	a := ler(t, "BEGIN:VEVENT", "UID:a", "DTSTAMP:20270101T000000Z", "DTSTART;VALUE=DATE:20270104", "RRULE:FREQ=MONTHLY;BYDAY=1MO;COUNT=3", "SUMMARY:M", "END:VEVENT")
	igual(t, dias(a, "2027-01-01", "2027-06-01"), "01-04/01-05 M; 02-01/02-02 M; 03-01/03-02 M")
	igual(t, dias(a, "2027-01-05", "2027-01-06"), "") // o dia seguinte não conta
}

func TestHorarioDeVerao(t *testing.T) {
	ny, _ := time.LoadLocation("America/New_York")
	a := ler(t, "BEGIN:VEVENT", "UID:a", "DTSTAMP:20270101T000000Z", "DTSTART;TZID=America/New_York:20270311T090000", "DTEND;TZID=America/New_York:20270311T100000", "RRULE:FREQ=DAILY;COUNT=5", "SUMMARY:N", "END:VEVENT")
	for _, e := range Expandir(a.cal, time.Date(2027, 3, 1, 0, 0, 0, 0, ny), time.Date(2027, 4, 1, 0, 0, 0, 0, ny), sp, eu) {
		if i, _ := time.Parse(time.RFC3339, e.Inicio); i.In(ny).Hour() != 9 {
			t.Error("a hora andou com o horário de verão:", e.Inicio)
		}
	}
	b, err := escrever(a.cal)
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range []string{"BYMONTH=3;BYDAY=2SU", "BYMONTH=11;BYDAY=1SU", "TZOFFSETTO:-0400", "TZOFFSETTO:-0500", "BEGIN:DAYLIGHT"} {
		if !strings.Contains(string(b), x) {
			t.Errorf("faltou %s em\n%s", x, b)
		}
	}
	b, _ = escrever(semanal(t).cal)
	if s := string(b); !strings.Contains(s, "TZOFFSETTO:-0300") || strings.Contains(s, "DAYLIGHT") {
		t.Error(s)
	}
}

func TestFusos(t *testing.T) {
	a := ler(t, "BEGIN:VEVENT", "UID:a", "DTSTAMP:20270101T000000Z", "DTSTART;TZID=E. South America Standard Time:20270104T090000", "DURATION:PT30M", "SUMMARY:W", "END:VEVENT")
	igual(t, dias(a, "2027-01-01", "2027-02-01"), "01-04 09:00-09:30 W")
	a = ler(t, "BEGIN:VTIMEZONE", "TZID:Meu", "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0500", "END:STANDARD", "END:VTIMEZONE",
		"BEGIN:VEVENT", "UID:a", "DTSTAMP:20270101T000000Z", "DTSTART;TZID=Meu:20270104T090000", "DTEND;TZID=Meu:20270104T093000", "SUMMARY:F", "END:VEVENT")
	igual(t, dias(a, "2027-01-01", "2027-02-01"), "01-04 11:00-11:30 F")
}

func TestMudarTodas(t *testing.T) {
	a := semanal(t, "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4", "EXDATE;TZID=America/Sao_Paulo:20270111T090000", "X-OUTRO:fica")
	if err := a.mudarEsta("20270118T120000Z", ev("outra", "01-18", "15:00", "16:00", ""), dono); err != nil {
		t.Fatal(err)
	}
	igual(t, dias(a, "2027-01-01", "2027-03-01"), "01-04 09:00-10:00 S; 01-18 15:00-16:00 outra; 01-25 09:00-10:00 S")
	// da segunda para a terça, uma hora mais tarde, a partir da última repetição
	if err := a.mudarTodos("20270125T120000Z", ev("S", "01-26", "10:00", "11:00", "FREQ=WEEKLY;BYDAY=MO;COUNT=4"), dono); err != nil {
		t.Fatal(err)
	}
	igual(t, dias(a, "2027-01-01", "2027-03-01"), "01-05 10:00-11:00 S; 01-18 15:00-16:00 outra; 01-26 10:00-11:00 S")
	b, _ := escrever(a.cal)
	if !strings.Contains(string(b), "X-OUTRO:fica") {
		t.Error("perdeu o que o Hmail não conhece")
	}
	// outra regra: as exceções não fazem mais sentido
	if err := a.mudarTodos("20270105T130000Z", ev("S", "01-05", "10:00", "11:00", "FREQ=DAILY;COUNT=2"), dono); err != nil {
		t.Fatal(err)
	}
	igual(t, dias(a, "2027-01-01", "2027-03-01"), "01-05 10:00-11:00 S; 01-06 10:00-11:00 S")
	// vira dia inteiro
	x := Evento{Titulo: "S", Inicio: "2027-01-06", Fim: "2027-01-07", DiaInteiro: true, Repete: "FREQ=DAILY;COUNT=2"}
	if err := a.mudarTodos("20270106T130000Z", x, dono); err != nil {
		t.Fatal(err)
	}
	igual(t, dias(a, "2027-01-01", "2027-03-01"), "01-05/01-06 S; 01-06/01-07 S")
}

func TestSeguintes(t *testing.T) {
	a := semanal(t, "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=5")
	novo, err := a.dividir("20270118T120000Z", ev("N", "01-19", "14:00", "15:00", "FREQ=WEEKLY;BYDAY=MO;COUNT=5"), dono)
	if err != nil || novo == nil {
		t.Fatal(err)
	}
	igual(t, dias(a, "2027-01-01", "2027-04-01"), "01-04 09:00-10:00 S; 01-11 09:00-10:00 S")
	igual(t, dias(&arquivo{novo, sp}, "2027-01-01", "2027-04-01"), "01-19 14:00-15:00 N; 01-26 14:00-15:00 N; 02-02 14:00-15:00 N")
	if UID(novo) == "a" {
		t.Error("a série nova precisa de outro identificador")
	}
	// a partir da primeira, é a série toda
	novo, err = a.dividir("20270104T120000Z", ev("T", "01-04", "08:00", "09:00", mestre(a.cal).Props.Get("RRULE").Value), dono)
	if err != nil || novo != nil {
		t.Fatal(err, novo)
	}
	igual(t, dias(a, "2027-01-01", "2027-04-01"), "01-04 08:00-09:00 T; 01-11 08:00-09:00 T")
}

func TestExcluir(t *testing.T) {
	a := semanal(t, "RRULE:FREQ=WEEKLY;COUNT=2")
	if err := a.tirar("20270104T120000Z"); err != nil || a.vazia() {
		t.Fatal(err)
	}
	igual(t, dias(a, "2027-01-01", "2027-04-01"), "01-11 09:00-10:00 S")
	if err := a.tirar("20270111T120000Z"); err != nil || !a.vazia() {
		t.Fatal("deveria ter ficado vazia", err)
	}
	if err := a.tirar("lixo"); err == nil {
		t.Error("aceitou uma repetição que não existe")
	}
}

func TestConvidados(t *testing.T) {
	e := ev("R", "01-04", "09:00", "10:00", "")
	e.Convidados = []Convidado{{Email: "Ana@x.test", Nome: "Ana"}, {Email: "eu@x.test"}, {Email: "bia@y.test", Opcional: true}}
	e.Lembretes = []Lembrete{{"aviso", 10}, {"email", 1440}}
	c, err := Novo(e, dono)
	if err != nil {
		t.Fatal(err)
	}
	m := mestre(c)
	if n := len(m.Props["ATTENDEE"]); n != 2 {
		t.Fatal("convidados:", n)
	}
	m.Props["ATTENDEE"][0].Params.Set("PARTSTAT", "ACCEPTED")
	ver := func() Evento {
		b, err := escrever(c)
		if err != nil {
			t.Fatal(err)
		}
		c, _ = Ler(b)
		return Expandir(c, time.Date(2027, 1, 1, 0, 0, 0, 0, sp), time.Date(2027, 2, 1, 0, 0, 0, 0, sp), sp, eu)[0]
	}
	x := ver()
	if !x.Meu || x.Resposta != "" || len(x.Convidados) != 3 || x.Convidados[1].Resposta != "sim" || !x.Convidados[2].Opcional || len(x.Lembretes) != 2 || x.Lembretes[0] != (Lembrete{"email", 1440}) {
		t.Errorf("%+v", x) // o de e-mail vai na frente
	}
	// mudar o título mantém a resposta; mudar a hora pede de novo
	a := &arquivo{c, sp}
	x.Titulo = "R2"
	if err := a.mudarTodos("", x, dono); err != nil {
		t.Fatal(err)
	}
	if x = ver(); x.Convidados[1].Resposta != "sim" {
		t.Error("perdeu a resposta")
	}
	a.cal = c
	x.Fim = ev("", "01-04", "09:00", "11:00", "").Fim
	if err := a.mudarTodos("", x, dono); err != nil {
		t.Fatal(err)
	}
	if x = ver(); x.Convidados[1].Resposta != "" {
		t.Error("deveria perguntar de novo")
	}
	if !calar(c) || c.Children[len(c.Children)-1].Props["ORGANIZER"][0].Params.Get("SCHEDULE-AGENT") != "CLIENT" {
		t.Error("deveria calar o servidor")
	}
}

func TestRecusas(t *testing.T) {
	bom := ev("x", "01-04", "09:00", "10:00", "")
	for nome, f := range map[string]func(*Evento){
		"fim antes":   func(e *Evento) { e.Fim = e.Inicio[:11] + "01:00:00Z" },
		"data":        func(e *Evento) { e.Inicio = "ontem" },
		"regra":       func(e *Evento) { e.Repete = "FREQ=DAILY\r\nX:1" },
		"regra curta": func(e *Evento) { e.Repete = "FREQ=SECONDLY" },
		"email":       func(e *Evento) { e.Convidados = []Convidado{{Email: "a@b.c\r\nX:1"}} },
		"link":        func(e *Evento) { e.Link = "javascript:alert(1)" },
		"fuso":        func(e *Evento) { e.Fuso = "Marte/Base" },
		"cor":         func(e *Evento) { e.Cor = "x" },
	} {
		e := bom
		f(&e)
		if _, err := Novo(e, dono); err == nil {
			t.Error("aceitou", nome)
		}
	}
	if _, err := Novo(bom, dono); err != nil {
		t.Error(err)
	}
	c := &Cliente{raiz: "/dav/x/Calendar/"}
	for _, n := range []string{"..", "a/b", "", "a\\b", "a\nb"} {
		if _, err := c.caminho(n, "e.ics"); err == nil {
			t.Error("aceitou o caminho", n)
		}
	}
}
