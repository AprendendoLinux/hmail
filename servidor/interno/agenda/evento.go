// Pacote agenda lê e grava os calendários do mailcow por CalDAV: os mesmos que o SOGo mostra e que o
// celular sincroniza. Nada fica copiado no Hmail.
package agenda

import (
	"bytes"
	"cmp"
	"errors"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/emersion/go-ical"
	"github.com/teambition/rrule-go"

	"hmail/interno/correio"
)

type Lembrete struct {
	Tipo    string `json:"tipo"`    // aviso | email
	Minutos int    `json:"minutos"` // antes do início; negativo é depois
}

type Convidado struct {
	Nome        string `json:"nome"`
	Email       string `json:"email"`
	Resposta    string `json:"resposta"` // sim | nao | talvez; vazia se ainda não respondeu
	Opcional    bool   `json:"opcional"`
	Organizador bool   `json:"organizador"`
}

// Evento é um compromisso como a tela o mostra. Um que se repete aparece uma vez por ocorrência.
type Evento struct {
	ID            string      `json:"id"`
	Agenda        string      `json:"agenda"`
	UID           string      `json:"uid"`
	Instancia     string      `json:"instancia"` // qual das repetições
	Titulo        string      `json:"titulo"`
	Local         string      `json:"local"`
	Descricao     string      `json:"descricao"`
	DescricaoHTML string      `json:"descricaoHtml"` // com a formatação; vazia se for só texto
	Esconde       bool        `json:"esconde"`       // os convidados não veem uns aos outros
	Link          string      `json:"link"`
	Inicio        string      `json:"inicio"` // RFC 3339; no dia inteiro, AAAA-MM-DD
	Fim           string      `json:"fim"`    // no dia inteiro, o dia seguinte ao último
	DiaInteiro    bool        `json:"diaInteiro"`
	Fuso          string      `json:"fuso"`
	Repete        string      `json:"repete"` // a regra, como no RRULE
	Cor           string      `json:"cor"`
	Livre         bool        `json:"livre"`
	Privado       bool        `json:"privado"`
	Lembretes     []Lembrete  `json:"lembretes"`
	Convidados    []Convidado `json:"convidados"`
	Resposta      string      `json:"resposta"`  // a minha: sim | nao | talvez | pendente; vazia se o evento é meu
	Cancelado     bool        `json:"cancelado"` // pelo organizador
	Meu           bool        `json:"meu"`       // sou eu quem organiza
	Excecao       bool        `json:"excecao"`   // esta repetição foi mudada sozinha
	Gerir         string      `json:"-"`         // onde quem marcou em uma página remarca ou cancela
}

const ErrMudou = correio.ErrPedido("este evento mudou em outro lugar. Veja como ele está agora e tente de novo")

var ErrNaoAchado = errors.New("evento não encontrado")

// Os nomes das cores no arquivo são os do CSS, que outros programas entendem.
var cores = map[string]string{"tomate": "crimson", "flamingo": "salmon", "tangerina": "orangered", "banana": "gold", "salvia": "mediumseagreen", "manjericao": "green",
	"pavao": "deepskyblue", "mirtilo": "royalblue", "lavanda": "mediumslateblue", "uva": "purple", "grafite": "dimgray"}

var reCorCSS = regexp.MustCompile(`^[a-z]{3,20}$`)

func corDe(css string) string {
	css = strings.ToLower(css)
	for k, v := range cores {
		if v == css {
			return k
		}
	}
	if reCorCSS.MatchString(css) {
		return "css:" + css
	}
	return ""
}

var respostas = map[string]string{"ACCEPTED": "sim", "DECLINED": "nao", "TENTATIVE": "talvez"}

func parteDe(resposta string) string {
	for k, v := range respostas {
		if v == resposta {
			return k
		}
	}
	return "NEEDS-ACTION"
}

func texto(ps ical.Props, nome string) string {
	p := ps.Get(nome)
	if p == nil {
		return ""
	}
	t, err := p.Text()
	if err != nil {
		return p.Value
	}
	return strings.TrimSpace(t)
}

func porTexto(ps ical.Props, nome, v string) {
	v = strings.TrimSpace(strings.ReplaceAll(strings.ReplaceAll(v, "\r\n", "\n"), "\r", "\n"))
	if v == "" {
		ps.Del(nome)
	} else if texto(ps, nome) != v {
		ps.SetText(nome, v)
	}
}

func endereco(p *ical.Prop) string {
	v := strings.TrimSpace(p.Value)
	if len(v) > 7 && strings.EqualFold(v[:7], "mailto:") {
		v = v[7:]
	} else if e := p.Params.Get("EMAIL"); e != "" {
		v = e
	}
	if x, err := url.PathUnescape(v); err == nil {
		v = x
	}
	return strings.ToLower(v)
}

// Ler abre um arquivo de calendário.
func Ler(b []byte) (*ical.Calendar, error) {
	c, err := ical.NewDecoder(bytes.NewReader(b)).Decode()
	if err != nil {
		return nil, err
	}
	doSOGo(c)
	return c, nil
}

func escrever(cal *ical.Calendar) ([]byte, error) {
	garantirFusos(cal)
	cal.Props.SetText(ical.PropVersion, "2.0")
	if cal.Props.Get(ical.PropProductID) == nil {
		cal.Props.SetText(ical.PropProductID, "-//Hmail//Agenda//PT")
	}
	for _, c := range cal.Children { // outros programas às vezes esquecem
		if (c.Name == ical.CompEvent || c.Name == ical.CompToDo) && c.Props.Get(ical.PropDateTimeStamp) == nil {
			c.Props.SetDateTime(ical.PropDateTimeStamp, time.Now().UTC())
		}
	}
	var b bytes.Buffer
	err := ical.NewEncoder(&b).Encode(cal)
	return b.Bytes(), err
}

// mestre é o evento em si; as repetições mudadas uma a uma são componentes à parte.
func mestre(cal *ical.Calendar) *ical.Component {
	for _, c := range cal.Children {
		if c.Name == ical.CompEvent && c.Props.Get(ical.PropRecurrenceID) == nil {
			return c
		}
	}
	return nil
}

func excecoes(cal *ical.Calendar) (r []*ical.Component) {
	for _, c := range cal.Children {
		if c.Name == ical.CompEvent && c.Props.Get(ical.PropRecurrenceID) != nil {
			r = append(r, c)
		}
	}
	return
}

func tirarComp(cal *ical.Calendar, x *ical.Component) {
	cal.Children = slices.DeleteFunc(cal.Children, func(c *ical.Component) bool { return c == x })
}

// intervalo é o início e o fim de um componente.
func intervalo(c *ical.Component, cal *ical.Calendar, padrao *time.Location) (ini, fim time.Time, dia bool, err error) {
	p := c.Props.Get(ical.PropDateTimeStart)
	if p == nil {
		return ini, fim, false, errors.New("evento sem início")
	}
	if ini, dia, err = momento(p, cal, padrao); err != nil {
		return
	}
	fim = ini
	if dia {
		fim = ini.AddDate(0, 0, 1)
	}
	if f := c.Props.Get(ical.PropDateTimeEnd); f != nil {
		if x, _, e := momento(f, cal, padrao); e == nil && !x.Before(ini) {
			fim = x
		}
	} else if d := c.Props.Get(ical.PropDuration); d != nil {
		if x, ok := duracao(d.Value); ok && x >= 0 {
			fim = ini.Add(x)
		}
	}
	return
}

// Quem diz quais endereços são da pessoa.
type Quem func(email string) bool

func montar(c *ical.Component, cal *ical.Calendar, ini, fim time.Time, dia bool, eu Quem) Evento {
	ps := c.Props
	e := Evento{UID: texto(ps, ical.PropUID), Titulo: texto(ps, ical.PropSummary), Local: texto(ps, ical.PropLocation), Descricao: texto(ps, ical.PropDescription), DescricaoHTML: htmlDe(ps), Esconde: texto(ps, propEsconde) != "", DiaInteiro: dia,
		Livre: strings.EqualFold(texto(ps, ical.PropTransparency), "TRANSPARENT"), Cancelado: strings.EqualFold(texto(ps, ical.PropStatus), "CANCELLED"),
		Privado: slices.Contains([]string{"PRIVATE", "CONFIDENTIAL"}, strings.ToUpper(texto(ps, ical.PropClass))), Cor: corDe(texto(ps, "COLOR")), Lembretes: []Lembrete{}, Convidados: []Convidado{}, Meu: true}
	if u := ps.Get(ical.PropURL); u != nil && (strings.HasPrefix(u.Value, "https://") || strings.HasPrefix(u.Value, "http://")) {
		e.Link = u.Value
	} else if u := ps.Get("X-GOOGLE-CONFERENCE"); u != nil && strings.HasPrefix(u.Value, "https://") {
		e.Link = u.Value
	}
	if dia {
		e.Inicio, e.Fim = ini.Format(time.DateOnly), fim.Format(time.DateOnly)
	} else {
		e.Inicio, e.Fim = ini.UTC().Format(time.RFC3339), fim.UTC().Format(time.RFC3339)
		if p := ps.Get(ical.PropDateTimeStart); p != nil && p.Params.Get(ical.PropTimezoneID) != "" {
			if n := ini.Location().String(); carregar(n) != nil {
				e.Fuso = n
			}
		}
	}
	if m := mestre(cal); m != nil {
		if r := m.Props.Get(ical.PropRecurrenceRule); r != nil {
			e.Repete = r.Value
		}
	}
	e.Lembretes = lembretes(c, ini, fim)
	org := ""
	if o := ps.Get(ical.PropOrganizer); o != nil {
		org = endereco(o)
		e.Meu = eu(org) || len(ps[ical.PropAttendee]) == 0
		e.Convidados = append(e.Convidados, Convidado{Nome: o.Params.Get(ical.ParamCommonName), Email: org, Resposta: "sim", Organizador: true})
	}
	for i := range ps[ical.PropAttendee] {
		a := &ps[ical.PropAttendee][i]
		x := Convidado{Nome: a.Params.Get(ical.ParamCommonName), Email: endereco(a), Resposta: respostas[strings.ToUpper(a.Params.Get(ical.ParamParticipationStatus))], Opcional: strings.EqualFold(a.Params.Get(ical.ParamRole), "OPT-PARTICIPANT")}
		if x.Nome == x.Email {
			x.Nome = ""
		}
		if x.Email == org {
			e.Convidados[0].Resposta = x.Resposta
			if x.Nome != "" {
				e.Convidados[0].Nome = x.Nome
			}
			continue
		}
		if eu(x.Email) && !e.Meu {
			e.Resposta = cmp.Or(x.Resposta, "pendente")
		}
		e.Convidados = append(e.Convidados, x)
	}
	if e.Esconde && !e.Meu {
		e.Convidados = slices.DeleteFunc(e.Convidados, func(c Convidado) bool { return !c.Organizador && !eu(c.Email) })
	}
	if len(e.Convidados) == 1 && e.Meu {
		e.Convidados = []Convidado{} // só eu
	}
	return e
}

func lembretes(c *ical.Component, ini, fim time.Time) []Lembrete {
	r := []Lembrete{}
	for _, a := range c.Children {
		g := a.Props.Get(ical.PropTrigger)
		if a.Name != ical.CompAlarm || g == nil {
			continue
		}
		l := Lembrete{Tipo: "aviso"}
		if strings.EqualFold(texto(a.Props, ical.PropAction), "EMAIL") {
			l.Tipo = "email"
		}
		if d, ok := duracao(g.Value); ok {
			if strings.EqualFold(g.Params.Get("RELATED"), "END") {
				d += fim.Sub(ini)
			}
			l.Minutos = int(-d / time.Minute)
		} else if t, _, err := momento(g, nil, time.UTC); err == nil {
			l.Minutos = int(ini.Sub(t) / time.Minute)
		} else {
			continue
		}
		if !slices.Contains(r, l) {
			r = append(r, l)
		}
	}
	return r
}

const maxOcorrencias = 800

// regra monta as repetições. As de hora em hora ou menos ficam de fora: não há agenda que as mostre.
func regra(m *ical.Component, ini time.Time) (*rrule.RRule, error) {
	p := m.Props.Get(ical.PropRecurrenceRule)
	if p == nil {
		return nil, nil
	}
	return lerRegra(p.Value, ini)
}

func lerRegra(v string, ini time.Time) (*rrule.RRule, error) {
	o, err := rrule.StrToROption(v)
	if err != nil {
		return nil, err
	}
	if o.Freq > rrule.DAILY {
		return nil, errors.New("repetição de hora em hora")
	}
	if i := strings.Index(strings.ToUpper(v), "UNTIL="); i >= 0 {
		// Só com o dia, o último dia conta inteiro.
		if u := strings.SplitN(v[i+6:], ";", 2)[0]; len(u) == len(soDia) {
			o.Until = time.Date(o.Until.Year(), o.Until.Month(), o.Until.Day(), 23, 59, 59, 0, ini.Location())
		} else if len(u) == len(comHora) {
			o.Until = time.Date(o.Until.Year(), o.Until.Month(), o.Until.Day(), o.Until.Hour(), o.Until.Minute(), o.Until.Second(), 0, ini.Location())
		}
	}
	o.Dtstart = ini
	return rrule.NewRRule(*o)
}

func pulados(m *ical.Component, cal *ical.Calendar, padrao *time.Location) map[string]bool {
	r := map[string]bool{}
	for i := range m.Props[ical.PropExceptionDates] {
		p := &m.Props[ical.PropExceptionDates][i]
		for _, v := range strings.Split(p.Value, ",") {
			if t, dia, err := valorDe(p, v, cal, padrao); err == nil {
				r[chave(t, dia)] = true
			}
		}
	}
	return r
}

// Expandir devolve as ocorrências que tocam o período.
func Expandir(cal *ical.Calendar, de, ate time.Time, padrao *time.Location, eu Quem) []Evento {
	r := []Evento{}
	toca := func(ini, fim time.Time, dia bool) bool {
		if dia { // o dia inteiro vale no fuso de quem olha
			ini = time.Date(ini.Year(), ini.Month(), ini.Day(), 0, 0, 0, 0, padrao)
			fim = time.Date(fim.Year(), fim.Month(), fim.Day(), 0, 0, 0, 0, padrao)
		}
		return ini.Before(ate) && (fim.After(de) || ini.Equal(fim) && !ini.Before(de))
	}
	mudadas := map[string]bool{}
	for _, x := range excecoes(cal) {
		id, dia, err := momento(x.Props.Get(ical.PropRecurrenceID), cal, padrao)
		if err != nil {
			continue
		}
		mudadas[chave(id, dia)] = true
		if ini, fim, d, err := intervalo(x, cal, padrao); err == nil && toca(ini, fim, d) {
			e := montar(x, cal, ini, fim, d, eu)
			e.Instancia, e.Excecao = chave(id, dia), true
			r = append(r, e)
		}
	}
	m := mestre(cal)
	if m == nil {
		return r
	}
	ini, fim, dia, err := intervalo(m, cal, padrao)
	if err != nil {
		return r
	}
	rr, err := regra(m, ini)
	datas := m.Props[ical.PropRecurrenceDates]
	if (rr == nil || err != nil) && len(datas) == 0 {
		if toca(ini, fim, dia) {
			r = append(r, montar(m, cal, ini, fim, dia, eu))
		}
		return r
	}
	dur, fora := fim.Sub(ini), pulados(m, cal, padrao)
	vistas := map[string]bool{}
	por := func(t time.Time) {
		k := chave(t, dia)
		f := t.Add(dur)
		if dia {
			f = t.AddDate(0, 0, int(dur/(24*time.Hour)))
		}
		if vistas[k] || fora[k] || mudadas[k] || len(vistas) >= maxOcorrencias || !toca(t, f, dia) {
			return
		}
		vistas[k] = true
		e := montar(m, cal, t, f, dia, eu)
		e.Instancia = k
		r = append(r, e)
	}
	if rr != nil {
		for _, t := range rr.Between(de.Add(-dur-26*time.Hour), ate.Add(26*time.Hour), true) {
			por(t)
		}
	} else {
		por(ini)
	}
	for i := range datas {
		for _, v := range strings.Split(datas[i].Value, ",") {
			if t, _, err := valorDe(&datas[i], strings.SplitN(v, "/", 2)[0], cal, padrao); err == nil {
				por(t)
			}
		}
	}
	return r
}
