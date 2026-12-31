package api

import (
	"testing"
	"time"

	"hmail/interno/agenda"
)

func TestProximosLembretes(t *testing.T) {
	sp, _ := time.LoadLocation("America/Sao_Paulo")
	agora := time.Date(2027, 3, 10, 9, 0, 0, 0, sp)
	h := func(dia, hora int) string {
		return time.Date(2027, 3, dia, hora, 0, 0, 0, sp).UTC().Format(time.RFC3339)
	}
	av := func(m ...int) (r []agenda.Lembrete) {
		for _, x := range m {
			r = append(r, agenda.Lembrete{Tipo: "aviso", Minutos: x})
		}
		return
	}
	es := []agenda.Evento{
		{UID: "logo", Inicio: h(10, 10), Fim: h(10, 11), Lembretes: append(av(30, 90), agenda.Lembrete{Tipo: "email", Minutos: 10})},
		{UID: "acabou", Inicio: h(10, 7), Fim: h(10, 8), Lembretes: av(10)},
		{UID: "recusei", Inicio: h(10, 10), Fim: h(10, 11), Resposta: "nao", Lembretes: av(10)},
		{UID: "longe", Inicio: h(20, 10), Fim: h(20, 11), Lembretes: av(10)},
		{UID: "semana", Inicio: h(17, 10), Fim: h(17, 11), Lembretes: av(7 * 1440)},
		{UID: "dia", DiaInteiro: true, Inicio: "2027-03-11", Fim: "2027-03-12", Lembretes: av(900)}, // na véspera às 9
	}
	ts := []agenda.Tarefa{{ID: "t1", Vence: h(10, 12)}, {ID: "t2", Vence: h(10, 12), Feita: true}, {ID: "t3", Vence: "2027-03-10"}, {ID: "t4", Vence: "2027-03-09"}, {ID: "t5", Vence: "2027-03-09", Prazo: "2027-03-10"}}
	s := ""
	for _, l := range proximosLembretes(es, ts, agora, sp) {
		n := ""
		if l.Evento != nil {
			n = l.Evento.UID
		} else if n = l.Tarefa.ID; l.Prazo {
			n += " prazo"
		}
		s += n + l.Quando.In(sp).Format(" 15:04; ")
	}
	if q := "logo 08:30; dia 09:00; t3 09:00; t5 prazo 09:00; logo 09:30; semana 10:00; t1 12:00; "; s != q {
		t.Errorf("\ntem:  %s\nquer: %s", s, q)
	}
}
