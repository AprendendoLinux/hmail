package agenda

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/emersion/go-ical"
)

const (
	soDia   = "20060102"
	comHora = "20060102T150405"
	emUTC   = "20060102T150405Z"
)

// O Outlook e o Exchange dão aos fusos os nomes do Windows.
var fusosDoWindows = map[string]string{
	"E. South America Standard Time": "America/Sao_Paulo", "SA Eastern Standard Time": "America/Cayenne", "Bahia Standard Time": "America/Bahia", "Central Brazilian Standard Time": "America/Cuiaba",
	"SA Western Standard Time": "America/La_Paz", "SA Pacific Standard Time": "America/Bogota", "Tocantins Standard Time": "America/Araguaina", "UTC-02": "America/Noronha", "Argentina Standard Time": "America/Buenos_Aires",
	"Montevideo Standard Time": "America/Montevideo", "Pacific SA Standard Time": "America/Santiago", "Paraguay Standard Time": "America/Asuncion", "Venezuela Standard Time": "America/Caracas",
	"Eastern Standard Time": "America/New_York", "Central Standard Time": "America/Chicago", "Mountain Standard Time": "America/Denver", "Pacific Standard Time": "America/Los_Angeles", "Atlantic Standard Time": "America/Halifax",
	"Central Standard Time (Mexico)": "America/Mexico_City", "GMT Standard Time": "Europe/London", "Greenwich Standard Time": "Atlantic/Reykjavik", "W. Europe Standard Time": "Europe/Berlin", "Romance Standard Time": "Europe/Paris",
	"Central Europe Standard Time": "Europe/Budapest", "Central European Standard Time": "Europe/Warsaw", "E. Europe Standard Time": "Europe/Chisinau", "FLE Standard Time": "Europe/Kiev", "GTB Standard Time": "Europe/Bucharest",
	"Russian Standard Time": "Europe/Moscow", "Turkey Standard Time": "Europe/Istanbul", "Israel Standard Time": "Asia/Jerusalem", "Arabian Standard Time": "Asia/Dubai", "Arab Standard Time": "Asia/Riyadh", "India Standard Time": "Asia/Calcutta",
	"China Standard Time": "Asia/Shanghai", "Singapore Standard Time": "Asia/Singapore", "Tokyo Standard Time": "Asia/Tokyo", "Korea Standard Time": "Asia/Seoul", "AUS Eastern Standard Time": "Australia/Sydney", "New Zealand Standard Time": "Pacific/Auckland",
	"South Africa Standard Time": "Africa/Johannesburg", "W. Central Africa Standard Time": "Africa/Lagos", "UTC": "UTC", "Coordinated Universal Time": "UTC",
}

func carregar(nome string) *time.Location {
	if nome == "" || nome == "Local" {
		return nil
	}
	if l, err := time.LoadLocation(nome); err == nil {
		return l
	}
	return nil
}

// zona acha o fuso de um TZID: pelo nome, pelo nome do Windows ou pela descrição que veio no arquivo.
func zona(id string, cal *ical.Calendar) *time.Location {
	id = strings.Trim(id, `"`)
	if l := carregar(id); l != nil {
		return l
	}
	if l := carregar(fusosDoWindows[id]); l != nil {
		return l
	}
	// "/mozilla.org/20050126_1/America/Sao_Paulo"
	if p := strings.Split(id, "/"); len(p) > 2 {
		if l := carregar(strings.Join(p[len(p)-2:], "/")); l != nil {
			return l
		}
	}
	if cal != nil {
		for _, f := range cal.Children {
			if f.Name != ical.CompTimezone || f.Props.Get(ical.PropTimezoneID) == nil || f.Props.Get(ical.PropTimezoneID).Value != id {
				continue
			}
			if x := f.Props.Get("X-LIC-LOCATION"); x != nil {
				if l := carregar(x.Value); l != nil {
					return l
				}
			}
			for _, o := range f.Children {
				if x := o.Props.Get(ical.PropTimezoneOffsetTo); x != nil && (o.Name == ical.CompTimezoneStandard || len(f.Children) == 1) {
					if s, ok := segundos(x.Value); ok {
						return time.FixedZone(id, s)
					}
				}
			}
		}
	}
	return nil
}

func segundos(s string) (int, bool) {
	var h, m int
	if len(s) < 5 {
		return 0, false
	}
	if _, err := fmt.Sscanf(s[1:5], "%2d%2d", &h, &m); err != nil {
		return 0, false
	}
	n := h*3600 + m*60
	if s[0] == '-' {
		n = -n
	}
	return n, true
}

// momento lê uma data do calendário. Um dia inteiro vira a meia-noite em UTC.
func momento(p *ical.Prop, cal *ical.Calendar, padrao *time.Location) (t time.Time, dia bool, err error) {
	return valorDe(p, p.Value, cal, padrao)
}

func valorDe(p *ical.Prop, v string, cal *ical.Calendar, padrao *time.Location) (t time.Time, dia bool, err error) {
	v = strings.TrimSpace(v)
	switch len(v) {
	case len(soDia):
		t, err = time.ParseInLocation(soDia, v, time.UTC)
		return t, true, err
	case len(emUTC):
		t, err = time.ParseInLocation(emUTC, v, time.UTC)
		return t, false, err
	}
	l := padrao
	if id := p.Params.Get(ical.PropTimezoneID); id != "" {
		if z := zona(id, cal); z != nil {
			l = z
		}
	}
	t, err = time.ParseInLocation(comHora, v, l)
	return t, false, err
}

func duracao(s string) (time.Duration, bool) {
	p := ical.Prop{Name: ical.PropDuration, Params: ical.Params{}, Value: s}
	d, err := p.Duration()
	return d, err == nil
}

// marcar grava uma data no fuso do evento.
func marcar(ps ical.Props, nome string, t time.Time, dia bool) {
	p := ical.NewProp(nome)
	if dia {
		p.SetDate(t)
	} else {
		p.SetDateTime(t)
	}
	ps.Set(p)
}

// chave é como uma repetição é chamada: pelo início original, em UTC.
func chave(t time.Time, dia bool) string {
	if dia {
		return t.Format(soDia)
	}
	return t.UTC().Format(emUTC)
}

func deChave(s string) (t time.Time, dia bool, err error) {
	if len(s) == len(soDia) {
		t, err = time.ParseInLocation(soDia, s, time.UTC)
		return t, true, err
	}
	t, err = time.ParseInLocation(emUTC, s, time.UTC)
	return t, false, err
}

// garantirFusos descreve no arquivo os fusos que os eventos usam: nem todo programa os conhece pelo nome.
func garantirFusos(cal *ical.Calendar) {
	usados, tem := map[string]int{}, map[string]bool{}
	for _, c := range cal.Children {
		if c.Name == ical.CompTimezone {
			if p := c.Props.Get(ical.PropTimezoneID); p != nil {
				tem[p.Value] = true
			}
			continue
		}
		for _, ps := range c.Props {
			for _, p := range ps {
				if id := p.Params.Get(ical.PropTimezoneID); id != "" && len(p.Value) >= 4 {
					ano := 0
					fmt.Sscanf(p.Value[:4], "%4d", &ano)
					if usados[id] == 0 || ano < usados[id] {
						usados[id] = ano
					}
				}
			}
		}
	}
	var fusos, resto []*ical.Component
	for _, c := range cal.Children {
		if c.Name != ical.CompTimezone {
			resto = append(resto, c)
		} else if p := c.Props.Get(ical.PropTimezoneID); p != nil && usados[p.Value] != 0 {
			fusos = append(fusos, c)
		}
	}
	for id, ano := range usados {
		if l := carregar(id); l != nil && !tem[id] {
			fusos = append(fusos, descreverFuso(l, ano))
		}
	}
	cal.Children = append(fusos, resto...)
}

func descreverFuso(l *time.Location, ano int) *ical.Component {
	z := ical.NewComponent(ical.CompTimezone)
	z.Props.Set(&ical.Prop{Name: ical.PropTimezoneID, Params: ical.Params{}, Value: l.String()})
	sinal := func(s int) string {
		c := '+'
		if s < 0 {
			c, s = '-', -s
		}
		return fmt.Sprintf("%c%02d%02d", c, s/3600, s%3600/60)
	}
	parte := func(nome string, inicio time.Time, de, para int, abr, regra string) {
		o := ical.NewComponent(nome)
		for _, x := range [][2]string{{ical.PropDateTimeStart, inicio.Format(comHora)}, {ical.PropTimezoneOffsetFrom, sinal(de)}, {ical.PropTimezoneOffsetTo, sinal(para)}, {ical.PropTimezoneName, abr}, {ical.PropRecurrenceRule, regra}} {
			if x[1] != "" {
				o.Props.Set(&ical.Prop{Name: x[0], Params: ical.Params{}, Value: x[1]})
			}
		}
		z.Children = append(z.Children, o)
	}
	var mudancas []time.Time
	t := time.Date(ano, 1, 1, 0, 0, 0, 0, l)
	for t.Year() <= ano {
		_, fim := t.ZoneBounds()
		if fim.IsZero() || fim.Year() > ano {
			break
		}
		mudancas = append(mudancas, fim)
		t = fim
	}
	if len(mudancas) != 2 {
		abr, s := time.Date(ano, 12, 31, 12, 0, 0, 0, l).Zone()
		parte(ical.CompTimezoneStandard, time.Date(1970, 1, 1, 0, 0, 0, 0, time.UTC), s, s, abr, "")
		return z
	}
	for _, m := range mudancas {
		_, antes := m.Add(-time.Second).Zone()
		abr, depois := m.Zone()
		// A regra é escrita no relógio de antes da mudança.
		r := m.UTC().Add(time.Duration(antes) * time.Second)
		n := (r.Day()-1)/7 + 1
		if r.AddDate(0, 0, 7).Month() != r.Month() {
			n = -1
		}
		nome := ical.CompTimezoneStandard
		if m.IsDST() {
			nome = ical.CompTimezoneDaylight
		}
		parte(nome, r, antes, depois, abr, fmt.Sprintf("FREQ=YEARLY;BYMONTH=%d;BYDAY=%d%s", r.Month(), n, diasDaSemana[r.Weekday()]))
	}
	return z
}

var diasDaSemana = [7]string{"SU", "MO", "TU", "WE", "TH", "FR", "SA"}

// O SOGo tem uma tabela própria de fusos e, nos que já tiveram horário de verão e não têm mais (São Paulo,
// Buenos Aires, Tóquio), faz a conta com uma hora de diferença: erra os horários ocupados e os lembretes
// por e-mail. Com um nome que ele não conhece, vale a descrição que vai no próprio evento.
const nomeProprio = "/hmail/"

func semVerao(l *time.Location, ano int) bool {
	_, s := time.Date(ano, 1, 1, 0, 0, 0, 0, l).Zone()
	for t := time.Date(ano, 1, 1, 0, 0, 0, 0, l); t.Year() <= max(ano, time.Now().Year())+3; t = t.AddDate(0, 0, 14) {
		if _, x := t.Zone(); x != s {
			return false
		}
	}
	return true
}

// trocarFusos muda o nome dos fusos em todo o arquivo.
func trocarFusos(cal *ical.Calendar, troca func(id string) string) {
	var anda func(c *ical.Component)
	anda = func(c *ical.Component) {
		for n, ps := range c.Props {
			for i := range ps {
				if id := ps[i].Params.Get(ical.PropTimezoneID); id != "" {
					ps[i].Params.Set(ical.PropTimezoneID, troca(id))
				} else if n == ical.PropTimezoneID && c.Name == ical.CompTimezone {
					ps[i].Value = troca(ps[i].Value)
				}
			}
		}
		for _, f := range c.Children {
			anda(f)
		}
	}
	anda(cal.Component)
}

func paraOSOGo(cal *ical.Calendar) {
	anos := map[string]int{}
	for _, c := range cal.Children {
		if c.Name == ical.CompTimezone {
			continue
		}
		for _, ps := range c.Props {
			for _, p := range ps {
				if id := p.Params.Get(ical.PropTimezoneID); id != "" && len(p.Value) >= 4 {
					ano := 0
					fmt.Sscanf(p.Value[:4], "%4d", &ano)
					if a := anos[id]; a == 0 || ano < a {
						anos[id] = ano
					}
				}
			}
		}
	}
	nomes := map[string]string{}
	for id, ano := range anos {
		if l := zona(id, cal); l != nil && carregar(l.String()) != nil && l != time.UTC && ano > 1900 && semVerao(l, ano) {
			nomes[id] = nomeProprio + l.String()
		}
	}
	if len(nomes) == 0 {
		return
	}
	cal.Children = slices.DeleteFunc(cal.Children, func(c *ical.Component) bool {
		return c.Name == ical.CompTimezone && nomes[texto(c.Props, ical.PropTimezoneID)] != ""
	})
	trocarFusos(cal, func(id string) string { return cmp.Or(nomes[id], id) })
	feitos := map[string]bool{}
	for id, n := range nomes {
		if !feitos[n] {
			feitos[n] = true
			f := descreverFuso(zonaDe(n), anos[id])
			f.Props.Set(&ical.Prop{Name: ical.PropTimezoneID, Params: ical.Params{}, Value: n})
			cal.Children = append([]*ical.Component{f}, cal.Children...)
		}
	}
}

func zonaDe(nome string) *time.Location { return carregar(strings.TrimPrefix(nome, nomeProprio)) }

func doSOGo(cal *ical.Calendar) {
	trocarFusos(cal, func(id string) string { return strings.TrimPrefix(id, nomeProprio) })
}
