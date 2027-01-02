package agenda

import (
	"strings"
	"testing"
	"time"

	"github.com/emersion/go-ical"

	"hmail/interno/lingua"
)

func TestDescricaoFormatada(t *testing.T) {
	dono := Dono{"Ana", "ana@a.test"}
	eu := func(s string) bool { return s == dono.Email }
	e := Evento{Titulo: "Reunião", Inicio: "2027-03-10T12:00:00Z", Fim: "2027-03-10T13:00:00Z", Fuso: "America/Sao_Paulo", Esconde: true,
		DescricaoHTML: `Levar o <strong onclick="x()">contrato</strong>, sem falta;<div><script>alert(1)</script><img src=x onerror=y><a href="https://a.test/x?a=1&amp;b=2">mapa</a> <a href="javascript:x">ruim</a></div><ul><li>um</li><li>dois</li></ul>`,
		Convidados:    []Convidado{{Nome: "Bia", Email: "bia@b.test"}, {Nome: "Caio", Email: "caio@c.test"}}}
	cal, err := Novo(e, dono)
	if err != nil {
		t.Fatal(err)
	}
	b, err := Bytes(cal)
	if err != nil {
		t.Fatal(err)
	}
	cal, err = ical.NewDecoder(strings.NewReader(string(b))).Decode()
	if err != nil {
		t.Fatal(err)
	}
	c := mestre(cal)
	if c == nil {
		c = eventosDe(cal)[0]
	}
	quer := `Levar o <b>contrato</b>, sem falta;<div><a href="https://a.test/x?a=1&amp;b=2">mapa</a> ruim</div><ul><li>um</li><li>dois</li></ul>`
	if g := htmlDe(c.Props); g != quer {
		t.Errorf("html:\n%s\n%s", g, quer)
	}
	if g, q := texto(c.Props, ical.PropDescription), "Levar o contrato, sem falta;\nmapa <https://a.test/x?a=1&b=2> ruim\n- um\n- dois"; g != q {
		t.Errorf("texto:\n%q\n%q", g, q)
	}
	antes := Clonar(cal)
	ev := montar(c, cal, time.Date(2027, 3, 10, 12, 0, 0, 0, time.UTC), time.Date(2027, 3, 10, 13, 0, 0, 0, time.UTC), false, eu)
	if !ev.Esconde || len(ev.Convidados) != 3 {
		t.Errorf("quem organiza continua vendo todos: %+v", ev)
	}
	// cada um só se vê
	es := Mudanca{Depois: cal}.Envios(time.UTC)
	for _, x := range es {
		b, _ := x.Bytes()
		outro := map[string]string{"bia@b.test": "caio@c.test", "caio@c.test": "bia@b.test"}[x.Para.Email]
		if s := strings.ReplaceAll(string(b), "\r\n ", ""); strings.Contains(s, outro) || !strings.Contains(s, x.Para.Email) || strings.Contains(s, "X-HMAIL") || !strings.Contains(s, "X-ALT-DESC;FMTTYPE=text/html") {
			t.Errorf("convite de %s:\n%s", x.Para.Email, s)
		}
		v := &Convite{Metodo: Pedido, Cal: x.Cal}
		ce, err := v.Evento(time.UTC, func(string) bool { return false })
		if err != nil {
			t.Fatal(err)
		}
		_, txt, h, err := ce.Carta(Convida, "Ana", time.UTC, lingua.PT)
		if err != nil || !strings.Contains(h, "<b>contrato</b>") || strings.Contains(h, outro) || strings.Contains(txt, outro) {
			t.Errorf("carta: %v\n%s", err, h)
		}
	}
	if len(es) != 2 {
		t.Errorf("envios: %d", len(es))
	}
	// gravar de novo sem mudar nada não avisa ninguém; tirar só o negrito avisa
	if err := ev.aplicar(c, cal, dono); err != nil {
		t.Fatal(err)
	}
	if es := (Mudanca{Antes: antes, Depois: cal}).Envios(time.UTC); len(es) != 0 {
		t.Errorf("avisou sem mudança: %d", len(es))
	}
	ev.DescricaoHTML = strings.ReplaceAll(strings.ReplaceAll(ev.DescricaoHTML, "<b>", ""), "</b>", "")
	_ = ev.aplicar(c, cal, dono)
	if es := (Mudanca{Antes: antes, Depois: cal}).Envios(time.UTC); len(es) != 2 {
		t.Errorf("não avisou a formatação: %d", len(es))
	}
	// outro programa mudou só o texto
	c.Props.SetText(ical.PropDescription, "Outra coisa")
	if g := htmlDe(c.Props); g != "" {
		t.Errorf("ficou a formatação velha: %s", g)
	}
	// só texto não ganha a segunda versão
	ev.DescricaoHTML = "linha 1<div>linha 2</div><div><br></div><div>4</div>"
	_ = ev.aplicar(c, cal, dono)
	if texto(c.Props, propHTML) != "" || texto(c.Props, ical.PropDescription) != "linha 1\nlinha 2\n\n4" {
		t.Errorf("texto puro: %q %q", texto(c.Props, propHTML), texto(c.Props, ical.PropDescription))
	}
}
