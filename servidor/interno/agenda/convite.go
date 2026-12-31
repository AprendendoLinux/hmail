package agenda

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/emersion/go-ical"

	"hmail/interno/correio"
)

// Os e-mails de um evento: o convite (ou a mudança), o cancelamento e a resposta de quem foi convidado.
const (
	Pedido   = "REQUEST"
	Cancela  = "CANCEL"
	Responde = "REPLY"
)

// Convite é o calendário que vem dentro de um e-mail.
type Convite struct {
	Metodo string
	Cal    *ical.Calendar
}

// LerConvite devolve nulo quando o arquivo não é um convite, um cancelamento nem uma resposta.
func LerConvite(b []byte) (*Convite, error) {
	cal, err := Ler(b)
	if err != nil {
		return nil, err
	}
	m := strings.ToUpper(texto(cal.Props, ical.PropMethod))
	if m == "PUBLISH" || m == "" {
		m = "PUBLISH"
	} else if m != Pedido && m != Cancela && m != Responde {
		return nil, nil
	}
	if UID(cal) == "" {
		return nil, nil
	}
	return &Convite{m, cal}, nil
}

// principal é o evento em si, ou a única repetição de que o e-mail trata.
func principal(cal *ical.Calendar) *ical.Component {
	if m := mestre(cal); m != nil {
		return m
	}
	if x := excecoes(cal); len(x) > 0 {
		return x[0]
	}
	return nil
}

// Evento é o que o cartão mostra. Se a série já começou, continua sendo a primeira vez dela.
func (v *Convite) Evento(fuso *time.Location, eu Quem) (Evento, error) {
	c := principal(v.Cal)
	ini, fim, dia, err := intervalo(c, v.Cal, fuso)
	if err != nil {
		return Evento{}, err
	}
	e := montar(c, v.Cal, ini, fim, dia, eu)
	if r := c.Props.Get(ical.PropRecurrenceID); r != nil {
		if t, d, err := momento(r, v.Cal, fuso); err == nil {
			e.Instancia, e.Excecao = chave(t, d), true
		}
	}
	return e, nil
}

func organizador(c *ical.Component) string {
	if o := c.Props.Get(ical.PropOrganizer); o != nil {
		return endereco(o)
	}
	return ""
}

func Organizador(cal *ical.Calendar) string {
	if c := principal(cal); c != nil {
		return organizador(c)
	}
	return ""
}

func (v *Convite) Organizador() string { return Organizador(v.Cal) }

func sequencia(c *ical.Component) int {
	n, _ := strconv.Atoi(texto(c.Props, ical.PropSequence))
	return n
}

// QuemResponde é quem respondeu e o que disse.
func (v *Convite) QuemResponde() (email, nome, resposta string) {
	as := principal(v.Cal).Props[ical.PropAttendee]
	if v.Metodo != Responde || len(as) != 1 {
		return
	}
	return endereco(&as[0]), as[0].Params.Get(ical.ParamCommonName), respostas[strings.ToUpper(as[0].Params.Get(ical.ParamParticipationStatus))]
}

func eventosDe(cal *ical.Calendar) (r []*ical.Component) {
	for _, c := range cal.Children {
		if c.Name == ical.CompEvent {
			r = append(r, c)
		}
	}
	return
}

func achar(ps []ical.Prop, eu Quem) *ical.Prop {
	for i := range ps {
		if eu(endereco(&ps[i])) {
			return &ps[i]
		}
	}
	return nil
}

func responder(p *ical.Prop, resposta string) bool {
	parte := parteDe(resposta)
	if strings.EqualFold(p.Params.Get(ical.ParamParticipationStatus), parte) {
		return false
	}
	p.Params.Set(ical.ParamParticipationStatus, parte)
	p.Params.Del(ical.ParamRSVP)
	return true
}

// AnotarResposta põe no evento guardado o que um convidado respondeu. `de` é quem mandou o e-mail: só
// vale a resposta do próprio convidado.
func AnotarResposta(cal *ical.Calendar, v *Convite, de string, fuso *time.Location) (mudou bool, err error) {
	email, _, resposta := v.QuemResponde()
	if email == "" || resposta == "" || !strings.EqualFold(email, de) {
		return false, nil
	}
	a := &arquivo{cal, fuso}
	for _, r := range eventosDe(v.Cal) {
		var alvos []*ical.Component
		if p := r.Props.Get(ical.PropRecurrenceID); p != nil {
			t, dia, err := momento(p, v.Cal, fuso)
			if err != nil {
				return mudou, err
			}
			x, err := a.separar(chave(t, dia))
			if err != nil {
				return mudou, err
			}
			alvos = append(alvos, x)
		} else {
			alvos = eventosDe(cal)
		}
		for _, c := range alvos {
			if sequencia(r) < sequencia(c) && r.Props.Get(ical.PropSequence) != nil {
				continue // respondeu ao horário antigo
			}
			if p := achar(c.Props[ical.PropAttendee], func(e string) bool { return strings.EqualFold(e, email) }); p != nil && responder(p, resposta) {
				mudou = true
			}
		}
	}
	return mudou, nil
}

// separar devolve o componente de uma repetição, criando-o igual à série se ela ainda não tinha o seu.
func (c *arquivo) separar(id string) (*ical.Component, error) {
	if x := c.excecao(id); x != nil {
		return x, nil
	}
	t, dia, err := c.ocorrencia(id)
	if err != nil {
		return nil, err
	}
	m := mestre(c.cal)
	ini, fim, _, err := intervalo(m, c.cal, c.padrao)
	if err != nil {
		return nil, err
	}
	x := copiar(m)
	for _, n := range []string{ical.PropRecurrenceRule, ical.PropExceptionDates, ical.PropRecurrenceDates, ical.PropDuration} {
		x.Props.Del(n)
	}
	marcar(x.Props, ical.PropRecurrenceID, t, dia)
	marcar(x.Props, ical.PropDateTimeStart, t, dia)
	marcar(x.Props, ical.PropDateTimeEnd, t.Add(fim.Sub(ini)), dia)
	c.cal.Children = append(c.cal.Children, x)
	return x, nil
}

// Receber junta um convite (ou a mudança dele) ao que já havia na agenda. A cor, os lembretes e a resposta
// da pessoa continuam; a resposta volta a ficar pendente se o horário mudou.
func Receber(atual *ical.Calendar, v *Convite, lembrar []Lembrete, eu Quem, fuso *time.Location) (cal *ical.Calendar, mudou bool) {
	novo := Clonar(v.Cal)
	novo.Props.Del(ical.PropMethod)
	for _, c := range eventosDe(novo) {
		c.Children = slices.DeleteFunc(c.Children, func(x *ical.Component) bool { return x.Name == ical.CompAlarm }) // os lembretes são de cada um
	}
	if atual == nil {
		for _, c := range eventosDe(novo) {
			for _, l := range lembrar {
				c.Children = append(c.Children, alarme(l, texto(c.Props, ical.PropSummary), Dono{}))
			}
		}
		return novo, true
	}
	cal = Clonar(atual)
	a, b := &arquivo{cal, fuso}, &arquivo{novo, fuso}
	junta := func(velho, c *ical.Component) {
		if velho != nil && (sequencia(c) < sequencia(velho) || (sequencia(c) == sequencia(velho) && assinatura(c, novo, fuso) == assinatura(velho, cal, fuso) && c.Props.Get(ical.PropExceptionDates) == nil)) {
			return
		}
		if velho != nil {
			for _, n := range []string{"COLOR", ical.PropTransparency, ical.PropClass} {
				if p := velho.Props[n]; len(p) > 0 {
					c.Props[n] = p
				}
			}
			for _, x := range velho.Children {
				if x.Name == ical.CompAlarm {
					c.Children = append(c.Children, x)
				}
			}
			i1, f1, _, e1 := intervalo(velho, cal, fuso)
			i2, f2, _, e2 := intervalo(c, novo, fuso)
			meu, dele := achar(velho.Props[ical.PropAttendee], eu), achar(c.Props[ical.PropAttendee], eu)
			if e1 == nil && e2 == nil && i1.Equal(i2) && f1.Equal(f2) && meu != nil && dele != nil {
				dele.Params.Set(ical.ParamParticipationStatus, cmp.Or(meu.Params.Get(ical.ParamParticipationStatus), "NEEDS-ACTION"))
			}
			tirarComp(cal, velho)
		}
		cal.Children = append(cal.Children, c)
		mudou = true
	}
	if m := mestre(novo); m != nil {
		if velho := mestre(cal); velho != nil && (texto(velho.Props, ical.PropRecurrenceRule) != texto(m.Props, ical.PropRecurrenceRule) || quando(velho, cal, fuso) != quando(m, novo, fuso)) {
			for _, x := range excecoes(cal) { // a série é outra
				tirarComp(cal, x)
			}
		}
		junta(mestre(cal), m)
	}
	for _, x := range excecoes(novo) {
		if t, dia, err := momento(x.Props.Get(ical.PropRecurrenceID), novo, fuso); err == nil {
			junta(a.excecao(chave(t, dia)), b.excecao(chave(t, dia)))
		}
	}
	for _, f := range novo.Children { // os fusos que o convite trouxe
		if f.Name == ical.CompTimezone && !slices.ContainsFunc(cal.Children, func(x *ical.Component) bool {
			return x.Name == ical.CompTimezone && texto(x.Props, ical.PropTimezoneID) == texto(f.Props, ical.PropTimezoneID)
		}) {
			cal.Children = append(cal.Children, f)
		}
	}
	return cal, mudou
}

// Desmarcar tira do arquivo o que um cancelamento manda. Devolve se não sobrou nada.
func Desmarcar(cal *ical.Calendar, v *Convite, fuso *time.Location) (vazia bool) {
	a := &arquivo{cal, fuso}
	if mestre(v.Cal) != nil {
		return true
	}
	for _, x := range excecoes(v.Cal) {
		t, dia, err := momento(x.Props.Get(ical.PropRecurrenceID), v.Cal, fuso)
		if err != nil {
			continue
		}
		if mestre(cal) == nil {
			if y := a.excecao(chave(t, dia)); y != nil {
				tirarComp(cal, y)
			}
		} else {
			a.tirar(chave(t, dia))
		}
	}
	return len(eventosDe(cal)) == 0 || a.vazia()
}

// Atender grava a resposta da pessoa no arquivo dela e devolve o e-mail para o organizador.
func Atender(cal *ical.Calendar, instancia, escopo, resposta string, eu Quem, dono Dono, fuso *time.Location) (*ical.Calendar, error) {
	if resposta != "sim" && resposta != "nao" && resposta != "talvez" {
		return nil, correio.ErrPedido("escolha sim, não ou talvez")
	}
	alvos := eventosDe(cal)
	so := instancia != "" && escopo == Esta
	if so {
		x, err := (&arquivo{cal, fuso}).separar(instancia)
		if err != nil {
			return nil, err
		}
		alvos = []*ical.Component{x}
	}
	achou := false
	volta := ical.NewCalendar()
	volta.Props.SetText(ical.PropMethod, Responde)
	for _, c := range alvos {
		p := achar(c.Props[ical.PropAttendee], eu)
		if p == nil {
			continue
		}
		achou = true
		responder(p, resposta)
		tocado(c)
		if !so && c.Props.Get(ical.PropRecurrenceID) != nil && mestre(cal) != nil {
			continue // a resposta para a série vale para todas
		}
		r := ical.NewComponent(ical.CompEvent)
		for _, n := range []string{ical.PropUID, ical.PropRecurrenceID, ical.PropDateTimeStart, ical.PropDateTimeEnd, ical.PropDuration, ical.PropSummary, ical.PropLocation, ical.PropSequence, ical.PropOrganizer, ical.PropRecurrenceRule} {
			if v := c.Props[n]; len(v) > 0 {
				r.Props[n] = copiar(&ical.Component{Props: ical.Props{n: v}}).Props[n]
			}
		}
		r.Props.SetDateTime(ical.PropDateTimeStamp, agora())
		eu := ical.Prop{Name: ical.PropAttendee, Params: ical.Params{}, Value: "mailto:" + endereco(p)}
		if n := cmp.Or(dono.Nome, p.Params.Get(ical.ParamCommonName)); n != "" {
			eu.Params.Set(ical.ParamCommonName, strings.ReplaceAll(n, `"`, "'"))
		}
		eu.Params.Set(ical.ParamParticipationStatus, parteDe(resposta))
		r.Props[ical.PropAttendee] = []ical.Prop{eu}
		volta.Children = append(volta.Children, r)
	}
	if !achou {
		return nil, correio.ErrPedido("você não está entre os convidados deste evento")
	}
	copiarFusos(volta, cal)
	return volta, nil
}

func copiarFusos(para, de *ical.Calendar) {
	for _, f := range de.Children {
		if f.Name == ical.CompTimezone {
			para.Children = append(para.Children, copiar(f))
		}
	}
}

// Envio é um e-mail para um convidado.
type Envio struct {
	Metodo string
	Mudou  bool // o convite já tinha ido e algo mudou
	Para   Convidado
	Cal    *ical.Calendar
}

func quando(c *ical.Component, cal *ical.Calendar, fuso *time.Location) string {
	i, f, d, err := intervalo(c, cal, fuso)
	return fmt.Sprint(i.UTC(), f.UTC(), d, err)
}

// assinatura junta o que interessa a quem foi convidado: se ela não muda, não há por que mandar outro e-mail.
func assinatura(c *ical.Component, cal *ical.Calendar, fuso *time.Location) string {
	r := []string{quando(c, cal, fuso)}
	for _, n := range []string{ical.PropSummary, ical.PropLocation, ical.PropDescription, ical.PropURL, ical.PropRecurrenceRule, ical.PropStatus, propHTML, propEsconde} {
		r = append(r, texto(c.Props, n))
	}
	return strings.Join(r, "\x00")
}

func convidadosDe(cal *ical.Calendar) map[string]Convidado {
	r := map[string]Convidado{}
	if cal == nil {
		return r
	}
	for _, c := range eventosDe(cal) {
		org := organizador(c)
		for i := range c.Props[ical.PropAttendee] {
			p := &c.Props[ical.PropAttendee][i]
			if e := endereco(p); e != org && strings.Contains(e, "@") {
				r[e] = Convidado{Nome: p.Params.Get(ical.ParamCommonName), Email: e, Resposta: respostas[strings.ToUpper(p.Params.Get(ical.ParamParticipationStatus))]}
			}
		}
	}
	return r
}

// paraMandar prepara os componentes escolhidos para irem num e-mail, sem o que é só de quem organiza.
func paraMandar(metodo string, cal *ical.Calendar, cs []*ical.Component) *ical.Calendar {
	r := ical.NewCalendar()
	r.Props.SetText(ical.PropMethod, metodo)
	r.Props.SetText("CALSCALE", "GREGORIAN")
	copiarFusos(r, cal)
	for _, c := range cs {
		x := copiar(c)
		x.Children = nil
		for n := range x.Props {
			if n == "COLOR" || n == ical.PropTransparency && metodo == Pedido || strings.HasPrefix(n, "X-SOGO") || strings.HasPrefix(n, "X-MOZ") || n == "X-HMAIL" {
				delete(x.Props, n)
			}
		}
		x.Props.SetDateTime(ical.PropDateTimeStamp, agora())
		if metodo == Cancela {
			x.Props.SetText(ical.PropStatus, "CANCELLED")
			subir(x)
		} else if x.Props.Get(ical.PropStatus) == nil {
			x.Props.SetText(ical.PropStatus, "CONFIRMED")
		}
		if x.Props.Get(ical.PropSequence) == nil {
			x.Props.Set(&ical.Prop{Name: ical.PropSequence, Params: ical.Params{}, Value: "0"})
		}
		r.Children = append(r.Children, x)
	}
	return r
}

// Envios diz quem precisa saber de uma mudança, e o que mandar a cada um.
func (m Mudanca) Envios(fuso *time.Location) (r []Envio) {
	antes, depois := convidadosDe(m.Antes), convidadosDe(m.Depois)
	soMestre := func(cal *ical.Calendar) []*ical.Component {
		if x := mestre(cal); x != nil {
			return []*ical.Component{x}
		}
		return eventosDe(cal)
	}
	for e, c := range antes {
		if _, fica := depois[e]; !fica {
			r = append(r, Envio{Cancela, true, c, paraMandar(Cancela, m.Antes, soMestre(m.Antes))})
		}
	}
	if m.Depois == nil {
		return ordenar(r)
	}
	todos := eventosDe(m.Depois)
	var mudaram []*ical.Component
	var tiradas *ical.Calendar
	inteiro := false
	if m.Antes != nil {
		a := &arquivo{m.Antes, fuso}
		x, y := mestre(m.Antes), mestre(m.Depois)
		if x != nil && y != nil {
			inteiro = assinatura(x, m.Antes, fuso) != assinatura(y, m.Depois, fuso)
			antes, copia := pulados(x, m.Antes, fuso), &arquivo{Clonar(m.Antes), fuso}
			var fora []*ical.Component
			for k := range pulados(y, m.Depois, fuso) {
				if !antes[k] {
					if c, err := copia.separar(k); err == nil {
						fora = append(fora, c)
					}
				}
			}
			if len(fora) > 0 && !inteiro {
				tiradas = paraMandar(Cancela, m.Antes, fora)
			}
		}
		for _, c := range excecoes(m.Depois) {
			t, dia, err := momento(c.Props.Get(ical.PropRecurrenceID), m.Depois, fuso)
			if err != nil {
				continue
			}
			velha := a.excecao(chave(t, dia))
			if velha == nil && a.valida(chave(t, dia)) {
				velha, _ = (&arquivo{Clonar(m.Antes), fuso}).separar(chave(t, dia))
			}
			if velha == nil || assinatura(velha, m.Antes, fuso) != assinatura(c, m.Depois, fuso) {
				mudaram = append(mudaram, c)
			}
		}
	}
	for e, c := range depois {
		_, tinha := antes[e]
		switch {
		case !tinha:
			r = append(r, Envio{Pedido, false, c, paraMandar(Pedido, m.Depois, todos)})
		case inteiro:
			r = append(r, Envio{Pedido, true, c, paraMandar(Pedido, m.Depois, todos)})
		default:
			if len(mudaram) > 0 {
				r = append(r, Envio{Pedido, true, c, paraMandar(Pedido, m.Depois, mudaram)})
			}
			if tiradas != nil {
				r = append(r, Envio{Cancela, true, c, tiradas})
			}
		}
	}
	return ordenar(r)
}

func (c *arquivo) valida(id string) bool { _, _, err := c.ocorrencia(id); return err == nil }

func ordenar(r []Envio) []Envio {
	for i := range r {
		r[i].soPara()
	}
	slices.SortStableFunc(r, func(a, b Envio) int { return strings.Compare(a.Para.Email, b.Para.Email) })
	return r
}

// Bytes é o arquivo pronto para ir no e-mail.
func (e Envio) Bytes() ([]byte, error) { return escrever(e.Cal) }

func Bytes(cal *ical.Calendar) ([]byte, error) { return escrever(cal) }

// mudarMinha muda, num evento que outra pessoa organiza, só o que é de cada um: a cor, os lembretes e se
// a pessoa fica livre ou ocupada.
func (e Evento) mudarMinha(cal *ical.Calendar, dono Dono, fuso *time.Location) error {
	for _, c := range eventosDe(cal) {
		ini, fim, _, err := intervalo(c, cal, fuso)
		if err != nil {
			return err
		}
		e.pessoal(c, ini, fim, dono)
		tocado(c)
	}
	return nil
}

// GravarMudo guarda o evento de outra pessoa sem que o mailcow mande nada ao organizador. Ele compara a
// resposta com a que já conhecia; passando antes por um evento sem convidados, não há com o que comparar.
func (c *Cliente) GravarMudo(ctx context.Context, g *Guardado) error {
	etag := g.ETag
	if etag != "" {
		so := Clonar(g.Cal)
		for _, x := range eventosDe(so) {
			x.Props.Del(ical.PropAttendee)
			x.Props.Del(ical.PropOrganizer)
		}
		n, err := c.gravar(ctx, g.Agenda, g.ID, so, etag)
		if err != nil {
			return err
		}
		etag = cmp.Or(n, "qualquer")
	}
	calado := Clonar(g.Cal)
	calar(calado)
	_, err := c.gravar(ctx, g.Agenda, g.ID, calado, etag)
	return err
}

// ApagarMudo tira da agenda o evento de outra pessoa, sem recusar o convite em nome de quem apaga.
func (c *Cliente) ApagarMudo(ctx context.Context, g *Guardado) error {
	so := Clonar(g.Cal)
	for _, x := range eventosDe(so) {
		x.Props.Del(ical.PropAttendee)
		x.Props.Del(ical.PropOrganizer)
	}
	if _, err := c.gravar(ctx, g.Agenda, g.ID, so, g.ETag); err != nil {
		return err
	}
	return c.Apagar(ctx, &Guardado{g.Agenda, g.ID, "qualquer", so})
}

// GravarNativo grava uma vez só: o mailcow leva a resposta para a agenda do colega que organiza.
func (c *Cliente) GravarNativo(ctx context.Context, g *Guardado) error {
	for _, x := range eventosDe(g.Cal) {
		for _, n := range []string{ical.PropAttendee, ical.PropOrganizer} {
			for i := range x.Props[n] {
				x.Props[n][i].Params.Del("SCHEDULE-AGENT")
			}
		}
	}
	_, err := c.gravar(ctx, g.Agenda, g.ID, g.Cal, g.ETag)
	return err
}

// EMeu diz se quem usa o Hmail organiza o evento.
func EMeu(cal *ical.Calendar, eu Quem) bool {
	c := principal(cal)
	if c == nil {
		return true
	}
	org := organizador(c)
	return org == "" || len(c.Props[ical.PropAttendee]) == 0 || eu(org)
}

// Cal é um arquivo de calendário.
type Cal = ical.Calendar

// ParaGuardar prepara um evento que ainda não estava na agenda.
func ParaGuardar(cal *Cal) *Guardado {
	n := UID(cal)
	if len(n) > 200 || strings.ContainsFunc(n, func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || strings.ContainsRune("-_@.", r))
	}) || strings.HasPrefix(n, ".") {
		n = novoUID()
	}
	return &Guardado{Agenda: Principal, ID: n + ".ics", Cal: cal}
}

func minhaEm(cal *Cal, instancia string, fuso *time.Location) *ical.Component {
	if x := (&arquivo{cal, fuso}).excecao(instancia); instancia != "" && x != nil {
		return x
	}
	return principal(cal)
}

// MinhaResposta é vazia se a pessoa não foi convidada, e "pendente" se ainda não respondeu.
func MinhaResposta(cal *Cal, instancia string, eu Quem, fuso *time.Location) string {
	c := minhaEm(cal, instancia, fuso)
	if c == nil || eu(organizador(c)) {
		return ""
	}
	p := achar(c.Props[ical.PropAttendee], eu)
	if p == nil {
		return ""
	}
	return cmp.Or(respostas[strings.ToUpper(p.Params.Get(ical.ParamParticipationStatus))], "pendente")
}

func Cancelado(cal *Cal) bool {
	c := principal(cal)
	return c != nil && strings.EqualFold(texto(c.Props, ical.PropStatus), "CANCELLED")
}

// Tirar apaga uma repetição só.
func Tirar(cal *Cal, instancia string, fuso *time.Location) error {
	return (&arquivo{cal, fuso}).tirar(instancia)
}

// MaisNovo diz se o que está na agenda já é mais novo que o convite.
func MaisNovo(cal *Cal, v *Convite, fuso *time.Location) bool {
	a := &arquivo{cal, fuso}
	for _, c := range eventosDe(v.Cal) {
		velho := mestre(cal)
		if p := c.Props.Get(ical.PropRecurrenceID); p != nil {
			if t, dia, err := momento(p, v.Cal, fuso); err == nil {
				if x := a.excecao(chave(t, dia)); x != nil {
					velho = x
				}
			}
		}
		if velho == nil {
			velho = principal(cal)
		}
		if velho != nil && sequencia(velho) > sequencia(c) {
			return true
		}
	}
	return false
}

// ApagarNativo apaga e deixa o mailcow avisar o colega que organiza.
func (c *Cliente) ApagarNativo(ctx context.Context, g *Guardado) error {
	cam, err := c.caminho(g.Agenda, g.ID)
	if err != nil {
		return err
	}
	r, err := c.pedir(ctx, http.MethodDelete, cam, "")
	if err != nil {
		return err
	}
	return r.conferir("excluindo o evento")
}
