package agenda

import (
	"context"
	"net/http"
	"time"

	"github.com/emersion/go-ical"
)

// Liberar deixa outra conta ler, criar e apagar em uma agenda desta pessoa, e em mais nenhuma.
func (c *Cliente) Liberar(ctx context.Context, id, para string) error {
	return c.acesso(ctx, id, `<set-roles user="`+seguro(para)+`"><PublicViewer/><ConfidentialDAndTViewer/><PrivateDAndTViewer/><ObjectCreator/><ObjectEraser/></set-roles>`)
}

// Fechar desfaz Liberar.
func (c *Cliente) Fechar(ctx context.Context, id, para string) error {
	return c.acesso(ctx, id, `<remove-user user="`+seguro(para)+`"/>`)
}

func (c *Cliente) acesso(ctx context.Context, id, pedido string) error {
	cam, err := c.caminho(id, "")
	if err != nil {
		return err
	}
	r, err := c.pedir(ctx, http.MethodPost, cam, `<?xml version="1.0" encoding="utf-8"?><acl-query xmlns="urn:inverse:params:xml:ns:inverse-dav">`+pedido+`</acl-query>`)
	if err != nil {
		return err
	}
	return r.conferir("mudando quem usa a agenda")
}

// Em usa a senha desta conta nas agendas que outra pessoa liberou para ela.
func (c *Cliente) Em(dono string) *Cliente {
	x, err := c.s.Cliente(c.email, c.senha)
	if err != nil {
		return c
	}
	y, _ := c.s.Cliente(dono, "")
	x.raiz = y.raiz
	return x
}

// Existe diz se a pessoa ainda tem a agenda.
func (c *Cliente) Existe(ctx context.Context, id string) (bool, error) {
	as, err := c.Agendas(ctx)
	for _, a := range as {
		if a.ID == id {
			return true, nil
		}
	}
	return false, err
}

// Por cria ou troca um evento na agenda liberada. Quem só pode criar e apagar troca assim: tira e põe.
// O mailcow não manda e-mails: os avisos são do Hmail.
func (c *Cliente) Por(ctx context.Context, g *Guardado) error {
	cal := Clonar(g.Cal)
	calar(cal)
	if g.ETag != "" {
		if err := c.Tirar(ctx, g); err != nil {
			return err
		}
	}
	_, err := c.gravar(ctx, g.Agenda, g.ID, cal, "")
	return err
}

func (c *Cliente) Tirar(ctx context.Context, g *Guardado) error { return c.ApagarNativo(ctx, g) }

// Marcar escreve o evento de um horário marcado: quem marcou já entra confirmado.
func Marcar(e Evento, dono Dono) (*Cal, error) {
	cal, err := Novo(e, dono)
	if err != nil {
		return nil, err
	}
	confirmar(cal)
	return cal, nil
}

func confirmar(cal *Cal) {
	for _, c := range eventosDe(cal) {
		for i := range c.Props[ical.PropAttendee] {
			p := c.Props[ical.PropAttendee][i].Params
			p.Set(ical.ParamParticipationStatus, "ACCEPTED")
			p.Del(ical.ParamRSVP)
		}
	}
}

// Remarcar muda o horário e deixa o resto como está.
func Remarcar(cal *Cal, ini, fim time.Time, fuso *time.Location) (*Cal, error) {
	x := Clonar(cal)
	c := principal(x)
	if c == nil {
		return nil, ErrNaoAchado
	}
	marcar(c.Props, ical.PropDateTimeStart, ini.In(fuso), false)
	marcar(c.Props, ical.PropDateTimeEnd, fim.In(fuso), false)
	c.Props.Del(ical.PropDuration)
	subir(c)
	tocado(c)
	confirmar(x)
	return x, nil
}

// Horario é quando o evento está marcado agora.
func Horario(cal *Cal) (ini, fim time.Time, err error) {
	c := principal(cal)
	if c == nil {
		return ini, fim, ErrNaoAchado
	}
	ini, fim, _, err = intervalo(c, cal, time.UTC)
	return
}

// NoPeriodo diz o UID do que está na agenda entre as datas.
func (c *Cliente) NoPeriodo(ctx context.Context, agenda string, de, ate time.Time) (map[string]time.Time, error) {
	gs, err := c.noPeriodo(ctx, agenda, de, ate)
	r := map[string]time.Time{}
	for _, g := range gs {
		if i, _, err := Horario(g.Cal); err == nil && !Cancelado(g.Cal) {
			r[UID(g.Cal)] = i
		}
	}
	return r, err
}

// EnviadoPor anota nos convites quem os entrega em nome de quem organiza.
func EnviadoPor(cal *Cal, email string) {
	for _, c := range eventosDe(cal) {
		if o := c.Props.Get(ical.PropOrganizer); o != nil {
			o.Params.Set("SENT-BY", "mailto:"+email)
		}
	}
}
