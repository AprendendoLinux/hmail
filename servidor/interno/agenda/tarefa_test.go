package agenda

import (
	"slices"
	"testing"
	"time"

	"github.com/emersion/go-ical"
)

func TestTarefaVaiEVolta(t *testing.T) {
	x := ical.NewComponent(ical.CompToDo)
	x.Props.SetText(ical.PropUID, "u1")
	x.Props.Set(&ical.Prop{Name: ical.PropRelatedTo, Params: ical.Params{ical.ParamRelationshipType: {"SIBLING"}}, Value: "irma"})
	quer := Tarefa{Titulo: "Regar; as plantas", Vence: "2027-01-04T12:00:00Z", Fuso: "America/Sao_Paulo", Estrela: true, Ordem: 77, Mae: "mae-1", Prazo: "2027-01-08", Repete: "FREQ=WEEKLY;BYDAY=MO"}
	if err := quer.aplicar(x); err != nil {
		t.Fatal(err)
	}
	cal := ical.NewCalendar()
	cal.Children = append(cal.Children, x)
	v, ok := lerTarefa(Guardado{Cal: cal}, time.UTC)
	if !ok || v.UID != "u1" || !v.Estrela || v.Ordem != 77 || v.Mae != "mae-1" || v.Repete != quer.Repete || v.Vence != quer.Vence || v.Prazo != quer.Prazo || v.Desde == "" {
		t.Fatalf("%+v", v)
	}
	v.Estrela, v.Mae, v.Vence = false, "", ""
	if err := v.aplicar(x); err != nil {
		t.Fatal(err)
	}
	if v, _ = lerTarefa(Guardado{Cal: cal}, time.UTC); v.Estrela || v.Mae != "" || v.Repete != "" || len(x.Props[ical.PropRelatedTo]) != 1 {
		t.Errorf("%+v %v", v, x.Props[ical.PropRelatedTo])
	}
	if err := (Tarefa{Titulo: "x", Vence: "2027-01-04", Repete: "FREQ=HOURLY"}).aplicar(x); err == nil {
		t.Error("aceitou a repetição de hora em hora")
	}
}

func TestAvancarTarefa(t *testing.T) {
	sp, _ := time.LoadLocation("America/Sao_Paulo")
	for _, c := range []struct{ vence, repete, hoje, quer, regra string }{
		{"2027-01-04", "FREQ=DAILY", "2027-01-04T10:00", "2027-01-05", "FREQ=DAILY"},
		{"2027-01-04", "FREQ=DAILY", "2027-01-09T23:00", "2027-01-09", "FREQ=DAILY"}, // a de hoje ainda falta
		{"2027-01-04", "FREQ=DAILY;COUNT=3", "2027-01-04T10:00", "2027-01-05", "FREQ=DAILY;COUNT=2"},
		{"2027-01-04", "FREQ=DAILY;COUNT=1", "2027-01-04T10:00", "", ""},
		{"2027-01-04", "FREQ=DAILY;UNTIL=20270104", "2027-01-04T10:00", "", ""},
		{"2027-01-04T12:00:00Z", "FREQ=WEEKLY;BYDAY=MO,WE", "2027-01-04T09:30", "2027-01-06T12:00:00Z", "FREQ=WEEKLY;BYDAY=MO,WE"},
		{"2027-01-31", "FREQ=MONTHLY;BYMONTHDAY=31", "2027-01-20T10:00", "2027-03-31", "FREQ=MONTHLY;BYMONTHDAY=31"},
	} {
		hoje, _ := time.ParseInLocation("2006-01-02T15:04", c.hoje, sp)
		x := Tarefa{Vence: c.vence, Repete: c.repete, Fuso: sp.String()}
		if ok := x.avancar(nil, hoje); ok != (c.quer != "") || ok && (x.Vence != c.quer || x.Repete != c.regra) {
			t.Errorf("%s %s: %v %s %s", c.vence, c.repete, ok, x.Vence, x.Repete)
		}
	}
	c := Tarefa{Vence: "2027-01-04T12:00:00Z", Prazo: "2027-01-06", Repete: "FREQ=WEEKLY", Fuso: sp.String()}
	if !c.avancar(nil, time.Date(2027, 1, 4, 10, 0, 0, 0, sp)) || c.Prazo != "2027-01-13" {
		t.Error("o prazo não andou junto", c.Prazo)
	}
	x := Tarefa{Vence: time.Now().Format(time.DateOnly), Repete: "FREQ=WEEKLY;COUNT=4"}
	if p := x.proximas(nil, sp); len(p) != 3 || !slices.IsSorted(p) {
		t.Error(p)
	}
}
