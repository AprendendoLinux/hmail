package agenda

import (
	"context"
	"time"

	"github.com/emersion/go-ical"

	"hmail/interno/correio"
)

// O que uma mudança alcança num evento que se repete.
const (
	Esta      = "esta"
	Seguintes = "seguintes"
	Todas     = "todas"
)

// Mudanca é o que uma gravação fez, para os convidados serem avisados.
type Mudanca struct {
	Antes, Depois *ical.Calendar // nulos se não havia, ou se não há mais
	Agenda, ID    string
}

func (c *Cliente) Criar(ctx context.Context, e Evento, dono Dono) (Mudanca, error) {
	cal, err := Novo(e, dono)
	if err != nil {
		return Mudanca{}, err
	}
	g := &Guardado{Agenda: e.Agenda, ID: UID(cal) + ".ics", Cal: cal}
	return Mudanca{nil, cal, g.Agenda, g.ID}, c.Gravar(ctx, g)
}

// Mudar altera um evento. Com outra agenda em e.Agenda, também o leva para lá.
func (c *Cliente) Mudar(ctx context.Context, agenda, id, instancia, escopo string, e Evento, dono Dono, fuso *time.Location, eu Quem) ([]Mudanca, error) {
	if err := e.conferir(); err != nil {
		return nil, err
	}
	g, err := c.Abrir(ctx, agenda, id)
	if err != nil {
		return nil, err
	}
	antes := Clonar(g.Cal)
	a := &arquivo{g.Cal, fuso}
	var novo *ical.Calendar
	meu := EMeu(g.Cal, eu)
	switch {
	case !meu:
		if err = e.mudarMinha(g.Cal, dono, fuso); err == nil {
			err = c.GravarNativo(ctx, g)
		}
	case instancia == "" || escopo == Todas:
		err = a.mudarTodos(instancia, e, dono)
	case escopo == Seguintes:
		novo, err = a.dividir(instancia, e, dono)
	case escopo == Esta:
		err = a.mudarEsta(instancia, e, dono)
	default:
		err = correio.ErrPedido("escolha o que mudar: este evento, os seguintes ou todos")
	}
	if err != nil {
		return nil, err
	}
	// A série nova nasce antes de a antiga ser encurtada: se algo falhar, sobra evento em vez de faltar.
	var ms []Mudanca
	if novo != nil {
		n := &Guardado{Agenda: agenda, ID: UID(novo) + ".ics", Cal: novo}
		if err := c.Gravar(ctx, n); err != nil {
			return nil, err
		}
		ms = append(ms, Mudanca{nil, novo, agenda, n.ID})
	}
	if meu { // o dos outros já foi gravado
		if err := c.Gravar(ctx, g); err != nil {
			if novo != nil {
				c.Apagar(context.WithoutCancel(ctx), &Guardado{Agenda: agenda, ID: UID(novo) + ".ics", Cal: novo, ETag: "qualquer"})
			}
			return nil, err
		}
	}
	ms = append(ms, Mudanca{antes, g.Cal, agenda, id})
	if e.Agenda != "" && e.Agenda != agenda && (!meu || escopo == Todas || instancia == "") {
		if err := c.levar(ctx, agenda, id, e.Agenda); err != nil {
			return ms, err
		}
		ms[len(ms)-1].Agenda = e.Agenda
	}
	return ms, nil
}

func (c *Cliente) levar(ctx context.Context, de, id, para string) error {
	x, err := c.caminho(de, id)
	if err != nil {
		return err
	}
	y, err := c.caminho(para, id)
	if err != nil {
		return err
	}
	r, err := c.pedir(ctx, "MOVE", x, "", "Destination", c.base+y, "Overwrite", "F")
	if err != nil {
		return err
	}
	return r.conferir("mudando o evento de agenda")
}

func (c *Cliente) Excluir(ctx context.Context, agenda, id, instancia, escopo string, fuso *time.Location) (Mudanca, error) {
	g, err := c.Abrir(ctx, agenda, id)
	if err != nil {
		return Mudanca{}, err
	}
	m := Mudanca{Antes: Clonar(g.Cal), Agenda: agenda, ID: id}
	a := &arquivo{g.Cal, fuso}
	if instancia != "" && escopo != Todas {
		switch escopo {
		case Esta:
			err = a.tirar(instancia)
		case Seguintes:
			var t time.Time
			var dia bool
			if t, dia, err = a.ocorrencia(instancia); err == nil {
				a.encerrar(t, dia)
			}
		default:
			err = correio.ErrPedido("escolha o que excluir: este evento, os seguintes ou todos")
		}
		if err != nil {
			return m, err
		}
		if !a.vazia() {
			m.Depois = g.Cal
			return m, c.Gravar(ctx, g)
		}
	}
	return m, c.Apagar(ctx, &Guardado{agenda, id, g.ETag, m.Antes})
}
