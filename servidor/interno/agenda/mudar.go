package agenda

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/mail"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/emersion/go-ical"

	"hmail/interno/correio"
)

const maxConvidados = 200

func novoUID() string {
	b := make([]byte, 16)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// tempos lê o início e o fim que vieram da tela.
func (e Evento) tempos() (ini, fim time.Time, err error) {
	if e.DiaInteiro {
		if ini, err = time.Parse(time.DateOnly, e.Inicio); err == nil {
			fim, err = time.Parse(time.DateOnly, e.Fim)
		}
		if err == nil && !fim.After(ini) {
			err = correio.ErrPedido("o fim precisa ser depois do início")
		}
	} else {
		if ini, err = time.Parse(time.RFC3339, e.Inicio); err == nil {
			fim, err = time.Parse(time.RFC3339, e.Fim)
		}
		l := time.UTC
		if e.Fuso != "" {
			if l = carregar(e.Fuso); l == nil {
				return ini, fim, correio.ErrPedido("fuso horário desconhecido")
			}
		}
		ini, fim = ini.In(l), fim.In(l)
		if err == nil && fim.Before(ini) {
			err = correio.ErrPedido("o fim precisa ser depois do início")
		}
	}
	if _, ok := err.(correio.ErrPedido); err != nil && !ok {
		err = correio.ErrPedido("confira a data e a hora")
	}
	if err == nil && (ini.Year() < 1900 || ini.Year() > 2200 || fim.Sub(ini) > 5*366*24*time.Hour) {
		err = correio.ErrPedido("confira a data e a hora")
	}
	return
}

func (e Evento) conferir() error {
	if len(e.Titulo) > 1000 || len(e.Local) > 2000 || len(e.Descricao) > 100000 || len(e.DescricaoHTML) > 200000 || len(e.Lembretes) > 10 {
		return correio.ErrPedido("o evento ficou grande demais")
	}
	if len(e.Convidados) > maxConvidados {
		return correio.ErrPedido("o limite é de 200 convidados")
	}
	for _, c := range e.Convidados {
		if x, err := mail.ParseAddress(c.Email); err != nil || x.Address != c.Email || strings.ContainsAny(c.Email, "\r\n") {
			return correio.ErrPedido("e-mail inválido: " + c.Email)
		}
	}
	if e.Link != "" {
		if u, err := url.Parse(e.Link); err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
			return correio.ErrPedido("o link da reunião precisa começar com https://")
		}
	}
	if _, ok := cores[e.Cor]; e.Cor != "" && !ok && !strings.HasPrefix(e.Cor, "css:") {
		return correio.ErrPedido("cor desconhecida")
	}
	ini, _, err := e.tempos()
	if err != nil {
		return err
	}
	if e.Repete != "" {
		if _, err := lerRegra(e.Repete, ini); err != nil || strings.ContainsAny(e.Repete, "\r\n:") {
			return correio.ErrPedido("não entendi a repetição")
		}
	}
	return nil
}

func agora() time.Time { return time.Now().UTC().Truncate(time.Second) }

func subir(c *ical.Component) {
	n := 0
	if p := c.Props.Get(ical.PropSequence); p != nil {
		n, _ = strconv.Atoi(p.Value)
	}
	c.Props.Set(&ical.Prop{Name: ical.PropSequence, Params: ical.Params{}, Value: strconv.Itoa(n + 1)})
}

func tocado(c *ical.Component) {
	c.Props.SetDateTime(ical.PropDateTimeStamp, agora())
	c.Props.SetDateTime(ical.PropLastModified, agora())
}

// Dono é quem organiza os eventos criados aqui.
type Dono struct{ Nome, Email string }

// aplicar põe no componente o que a tela mostra. O resto do arquivo, que o Hmail não conhece, fica como está.
func (e Evento) aplicar(c *ical.Component, cal *ical.Calendar, dono Dono) error {
	ini, fim, err := e.tempos()
	if err != nil {
		return err
	}
	ps := c.Props
	mudouHora := true
	if ps.Get(ical.PropDateTimeStart) != nil {
		if i, f, d, err := intervalo(c, cal, ini.Location()); err == nil {
			mudouHora = d != e.DiaInteiro || !i.Equal(ini) || !f.Equal(fim)
		}
		if mudouHora {
			subir(c)
		}
	}
	marcar(ps, ical.PropDateTimeStart, ini, e.DiaInteiro)
	marcar(ps, ical.PropDateTimeEnd, fim, e.DiaInteiro)
	ps.Del(ical.PropDuration)
	porTexto(ps, ical.PropSummary, strings.Join(strings.Fields(e.Titulo), " "))
	porTexto(ps, ical.PropLocation, e.Local)
	e.descrever(ps)
	ps.Del(propEsconde)
	if e.Esconde {
		ps.SetText(propEsconde, "TRUE")
	}
	if e.Link == "" {
		ps.Del(ical.PropURL)
	} else {
		ps.Set(&ical.Prop{Name: ical.PropURL, Params: ical.Params{}, Value: e.Link})
	}
	classe := strings.ToUpper(texto(ps, ical.PropClass))
	if e.Privado != (classe == "PRIVATE" || classe == "CONFIDENTIAL") {
		ps.SetText(ical.PropClass, map[bool]string{true: "PRIVATE", false: "PUBLIC"}[e.Privado])
	}
	e.pessoal(c, ini, fim, dono)
	e.convidar(c, dono, mudouHora)
	tocado(c)
	return nil
}

// pessoal é o que cada convidado muda na própria cópia.
func (e Evento) pessoal(c *ical.Component, ini, fim time.Time, dono Dono) {
	ps := c.Props
	if e.Cor == "" {
		ps.Del("COLOR")
	} else if css := cores[e.Cor]; css != "" {
		ps.Set(&ical.Prop{Name: "COLOR", Params: ical.Params{}, Value: css})
	}
	ps.Del(ical.PropTransparency)
	if e.Livre {
		ps.SetText(ical.PropTransparency, "TRANSPARENT")
	}
	if !slices.Equal(lembretes(c, ini, fim), e.Lembretes) {
		c.Children = slices.DeleteFunc(c.Children, func(x *ical.Component) bool { return x.Name == ical.CompAlarm })
		// O mailcow manda por e-mail só o primeiro aviso de cada evento.
		ls := slices.Clone(e.Lembretes)
		slices.SortStableFunc(ls, func(a, b Lembrete) int { return strings.Compare(b.Tipo, a.Tipo) })
		for _, l := range ls {
			c.Children = append(c.Children, alarme(l, e.Titulo, dono))
		}
	}
}

func alarme(l Lembrete, titulo string, dono Dono) *ical.Component {
	a := ical.NewComponent(ical.CompAlarm)
	d := time.Duration(l.Minutos) * time.Minute
	sinal := "-"
	if d < 0 {
		sinal, d = "", -d
	}
	a.Props.Set(&ical.Prop{Name: ical.PropTrigger, Params: ical.Params{}, Value: fmt.Sprintf("%sPT%dM", sinal, int(d.Minutes()))})
	if titulo == "" {
		titulo = "(sem título)"
	}
	a.Props.SetText(ical.PropDescription, titulo)
	if l.Tipo == "email" {
		a.Props.SetText(ical.PropAction, "EMAIL")
		a.Props.SetText(ical.PropSummary, titulo)
		p := ical.NewProp(ical.PropAttendee)
		p.Value = "mailto:" + dono.Email
		a.Props.Set(p)
	} else {
		a.Props.SetText(ical.PropAction, "DISPLAY")
	}
	return a
}

// convidar acerta a lista de convidados. Quem continua mantém a resposta que deu, a não ser que o horário mude.
func (e Evento) convidar(c *ical.Component, dono Dono, mudouHora bool) {
	ps := c.Props
	antigos := map[string]ical.Prop{}
	for _, a := range ps[ical.PropAttendee] {
		antigos[endereco(&a)] = a
	}
	org := ""
	if o := ps.Get(ical.PropOrganizer); o != nil {
		org = endereco(o)
	}
	var novos []ical.Prop
	for _, x := range e.Convidados {
		email := strings.ToLower(x.Email)
		if x.Organizador || email == org || email == dono.Email || slices.ContainsFunc(novos, func(p ical.Prop) bool { return endereco(&p) == email }) {
			continue
		}
		a, tem := antigos[email]
		if !tem {
			a = ical.Prop{Name: ical.PropAttendee, Params: ical.Params{}, Value: "mailto:" + email}
		}
		if n := strings.Join(strings.Fields(strings.ReplaceAll(x.Nome, `"`, "'")), " "); n != "" {
			a.Params.Set(ical.ParamCommonName, n)
		}
		a.Params.Set(ical.ParamRole, map[bool]string{true: "OPT-PARTICIPANT", false: "REQ-PARTICIPANT"}[x.Opcional])
		if !tem || mudouHora {
			a.Params.Set(ical.ParamParticipationStatus, "NEEDS-ACTION")
			a.Params.Set(ical.ParamRSVP, "TRUE")
		}
		novos = append(novos, a)
	}
	if len(novos) == 0 {
		ps.Del(ical.PropAttendee)
		ps.Del(ical.PropOrganizer)
		return
	}
	ps[ical.PropAttendee] = novos
	if org == "" {
		o := ical.Prop{Name: ical.PropOrganizer, Params: ical.Params{}, Value: "mailto:" + dono.Email}
		if dono.Nome != "" {
			o.Params.Set(ical.ParamCommonName, strings.ReplaceAll(dono.Nome, `"`, "'"))
		}
		ps[ical.PropOrganizer] = []ical.Prop{o}
	}
}

// Novo cria o arquivo de um evento.
func Novo(e Evento, dono Dono) (*ical.Calendar, error) {
	if err := e.conferir(); err != nil {
		return nil, err
	}
	cal := ical.NewCalendar()
	c := ical.NewComponent(ical.CompEvent)
	uid := e.UID
	if uid == "" {
		uid = novoUID()
	}
	c.Props.SetText(ical.PropUID, uid)
	c.Props.SetDateTime(ical.PropCreated, agora())
	if err := e.aplicar(c, cal, dono); err != nil {
		return nil, err
	}
	porRegra(c, e.Repete)
	cal.Children = append(cal.Children, c)
	return cal, nil
}

func porRegra(c *ical.Component, r string) {
	c.Props.Del(ical.PropRecurrenceRule)
	if r != "" {
		c.Props.Set(&ical.Prop{Name: ical.PropRecurrenceRule, Params: ical.Params{}, Value: r})
	}
}

func copiar(c *ical.Component) *ical.Component {
	n := &ical.Component{Name: c.Name, Props: ical.Props{}}
	for k, ps := range c.Props {
		for _, p := range ps {
			q := ical.Prop{Name: p.Name, Params: ical.Params{}, Value: p.Value}
			for x, v := range p.Params {
				q.Params[x] = slices.Clone(v)
			}
			n.Props[k] = append(n.Props[k], q)
		}
	}
	for _, f := range c.Children {
		n.Children = append(n.Children, copiar(f))
	}
	return n
}

// Clonar copia o arquivo, para guardar como ele era.
func Clonar(cal *ical.Calendar) *ical.Calendar {
	return &ical.Calendar{Component: copiar(cal.Component)}
}

// relogio lê uma hora como ela aparece no relógio, para contas entre dias com horário de verão.
func relogio(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), t.Minute(), t.Second(), 0, time.UTC)
}

func (c *arquivo) excecao(id string) *ical.Component {
	for _, x := range excecoes(c.cal) {
		if t, dia, err := momento(x.Props.Get(ical.PropRecurrenceID), c.cal, c.padrao); err == nil && chave(t, dia) == id {
			return x
		}
	}
	return nil
}

// arquivo é um evento guardado, com todas as suas repetições.
type arquivo struct {
	cal    *ical.Calendar
	padrao *time.Location
}

// ocorrencia acha o horário original de uma repetição, no fuso do evento.
func (c *arquivo) ocorrencia(id string) (t time.Time, dia bool, err error) {
	m := mestre(c.cal)
	t, dia, err = deChave(id)
	if m == nil || err != nil {
		return t, dia, ErrNaoAchado
	}
	ini, _, d, err := intervalo(m, c.cal, c.padrao)
	if err != nil || d != dia {
		return t, dia, ErrNaoAchado
	}
	return t.In(ini.Location()), dia, nil
}

// mudarTodos muda a série inteira. A tela mostrava uma das repetições: o que anda é a diferença.
func (c *arquivo) mudarTodos(id string, e Evento, dono Dono) error {
	m := mestre(c.cal)
	if m == nil {
		return c.mudarEsta(id, e, dono)
	}
	ini, fim, dia, err := intervalo(m, c.cal, c.padrao)
	if err != nil {
		return err
	}
	novoIni, novoFim, err := e.tempos()
	if err != nil {
		return err
	}
	velha := ""
	if r := m.Props.Get(ical.PropRecurrenceRule); r != nil {
		velha = r.Value
	}
	if id != "" {
		base := ini
		if x := c.excecao(id); x != nil {
			if base, _, _, err = intervalo(x, c.cal, c.padrao); err != nil {
				return err
			}
		} else if base, _, err = c.ocorrencia(id); err != nil {
			return err
		}
		dur := novoFim.Sub(novoIni)
		if dia == e.DiaInteiro {
			anda := relogio(novoIni).Sub(relogio(base.In(novoIni.Location())))
			n := relogio(ini.In(novoIni.Location())).Add(anda)
			novoIni = time.Date(n.Year(), n.Month(), n.Day(), n.Hour(), n.Minute(), n.Second(), 0, novoIni.Location())
		} else {
			p := ini.In(novoIni.Location())
			novoIni = time.Date(p.Year(), p.Month(), p.Day(), novoIni.Hour(), novoIni.Minute(), 0, 0, novoIni.Location())
		}
		novoFim = novoIni.Add(dur)
	}
	// Uma repetição semanal acompanha o dia para onde o evento foi.
	if e.Repete == velha && velha != "" && ini.Weekday() != novoIni.Weekday() {
		p, n := "BYDAY="+diasDaSemana[ini.Weekday()], "BYDAY="+diasDaSemana[novoIni.Weekday()]
		if strings.HasSuffix(velha, p) || strings.Contains(velha, p+";") {
			e.Repete = strings.Replace(velha, p, n, 1)
			velha = e.Repete
		}
	}
	if e.DiaInteiro {
		e.Inicio, e.Fim = novoIni.Format(time.DateOnly), novoFim.Format(time.DateOnly)
	} else {
		e.Inicio, e.Fim = novoIni.Format(time.RFC3339), novoFim.Format(time.RFC3339)
	}
	mudou := dia != e.DiaInteiro || !ini.Equal(novoIni) || !fim.Equal(novoFim)
	switch {
	case e.Repete != velha || dia != e.DiaInteiro:
		for _, x := range excecoes(c.cal) {
			tirarComp(c.cal, x)
		}
		m.Props.Del(ical.PropExceptionDates)
		m.Props.Del(ical.PropRecurrenceDates)
	case mudou: // as que foram mudadas ou apagadas continuam sendo as mesmas
		anda := relogio(novoIni).Sub(relogio(ini.In(novoIni.Location())))
		mover := func(t time.Time) time.Time {
			n := relogio(t.In(novoIni.Location())).Add(anda)
			return time.Date(n.Year(), n.Month(), n.Day(), n.Hour(), n.Minute(), n.Second(), 0, novoIni.Location())
		}
		if i := strings.Index(e.Repete, "UNTIL="); i >= 0 { // o fim da série anda junto
			u := strings.SplitN(e.Repete[i+6:], ";", 2)[0]
			if t, d, err := deChave(u); err == nil {
				n := mover(t).UTC().Format(emUTC)
				if d {
					n = t.Add(anda).Format(soDia)
				}
				e.Repete = strings.Replace(e.Repete, u, n, 1)
			}
		}
		for _, x := range excecoes(c.cal) {
			if t, _, err := momento(x.Props.Get(ical.PropRecurrenceID), c.cal, c.padrao); err == nil {
				marcar(x.Props, ical.PropRecurrenceID, mover(t), dia)
			}
		}
		var ex []ical.Prop
		for i := range m.Props[ical.PropExceptionDates] {
			p := &m.Props[ical.PropExceptionDates][i]
			for _, v := range strings.Split(p.Value, ",") {
				if t, _, err := valorDe(p, v, c.cal, c.padrao); err == nil {
					ex = append(ex, propData(ical.PropExceptionDates, mover(t), dia))
				}
			}
		}
		if len(ex) > 0 {
			m.Props[ical.PropExceptionDates] = ex
		}
	}
	if err := e.aplicar(m, c.cal, dono); err != nil {
		return err
	}
	porRegra(m, e.Repete)
	return nil
}

func propData(nome string, t time.Time, dia bool) ical.Prop {
	ps := ical.Props{}
	marcar(ps, nome, t, dia)
	return ps[nome][0]
}

// mudarEsta muda uma repetição só.
func (c *arquivo) mudarEsta(id string, e Evento, dono Dono) error {
	x, err := c.separar(id)
	if err != nil {
		return err
	}
	return e.aplicar(x, c.cal, dono)
}

// encerrar faz a série acabar antes de uma repetição.
func (c *arquivo) encerrar(t time.Time, dia bool) {
	m := mestre(c.cal)
	r := []string{}
	for _, p := range strings.Split(m.Props.Get(ical.PropRecurrenceRule).Value, ";") {
		if u := strings.ToUpper(p); !strings.HasPrefix(u, "UNTIL=") && !strings.HasPrefix(u, "COUNT=") {
			r = append(r, p)
		}
	}
	fim := t.Add(-time.Second).UTC().Format(emUTC)
	if dia {
		fim = t.AddDate(0, 0, -1).Format(soDia)
	}
	porRegra(m, strings.Join(append(r, "UNTIL="+fim), ";"))
	for _, x := range excecoes(c.cal) {
		if q, _, err := momento(x.Props.Get(ical.PropRecurrenceID), c.cal, c.padrao); err == nil && !q.Before(t) {
			tirarComp(c.cal, x)
		}
	}
	subir(m)
	tocado(m)
}

// dividir muda esta repetição e as seguintes: a série antiga acaba antes dela e nasce outra. Devolve a
// nova, ou nada se era a primeira repetição (aí muda a série toda).
func (c *arquivo) dividir(id string, e Evento, dono Dono) (*ical.Calendar, error) {
	t, dia, err := c.ocorrencia(id)
	if err != nil {
		return nil, err
	}
	m := mestre(c.cal)
	ini, _, _, err := intervalo(m, c.cal, c.padrao)
	if err != nil {
		return nil, err
	}
	rr, err := regra(m, ini)
	if err != nil || rr == nil || !t.After(ini) {
		return nil, c.mudarTodos(id, e, dono)
	}
	// "Termina após 10 vezes" conta desde o começo.
	if velha := m.Props.Get(ical.PropRecurrenceRule).Value; e.Repete == velha && rr.OrigOptions.Count > 0 {
		antes := len(rr.Between(ini, t.Add(-time.Second), true))
		e.Repete = strings.Replace(velha, "COUNT="+strconv.Itoa(rr.OrigOptions.Count), "COUNT="+strconv.Itoa(max(1, rr.OrigOptions.Count-antes)), 1)
	}
	if n, _, err := e.tempos(); err == nil && n.Weekday() != t.Weekday() {
		p, q := "BYDAY="+diasDaSemana[t.Weekday()], "BYDAY="+diasDaSemana[n.Weekday()]
		if strings.HasSuffix(e.Repete, p) || strings.Contains(e.Repete, p+";") {
			e.Repete = strings.Replace(e.Repete, p, q, 1)
		}
	}
	novo := ical.NewCalendar()
	x := copiar(m)
	for _, n := range []string{ical.PropExceptionDates, ical.PropRecurrenceDates, ical.PropSequence} {
		x.Props.Del(n)
	}
	x.Props.SetText(ical.PropUID, novoUID())
	if err := e.aplicar(x, novo, dono); err != nil {
		return nil, err
	}
	porRegra(x, e.Repete)
	novo.Children = append(novo.Children, x)
	c.encerrar(t, dia)
	return novo, nil
}

// tirar apaga uma repetição só.
func (c *arquivo) tirar(id string) error {
	x := c.excecao(id)
	t, dia, err := c.ocorrencia(id)
	if err != nil {
		if x != nil {
			tirarComp(c.cal, x)
			return nil
		}
		return err
	}
	if x != nil {
		tirarComp(c.cal, x)
	}
	m := mestre(c.cal)
	m.Props[ical.PropExceptionDates] = append(m.Props[ical.PropExceptionDates], propData(ical.PropExceptionDates, t, dia))
	subir(m)
	tocado(m)
	return nil
}

// vazia diz se não sobrou nenhuma repetição.
func (c *arquivo) vazia() bool {
	if len(excecoes(c.cal)) > 0 {
		return false
	}
	m := mestre(c.cal)
	if m == nil {
		return true
	}
	ini, _, _, err := intervalo(m, c.cal, c.padrao)
	if err != nil {
		return false
	}
	rr, err := regra(m, ini)
	if err != nil || rr == nil {
		return false
	}
	fora := pulados(m, c.cal, c.padrao)
	_, dia, _ := momento(m.Props.Get(ical.PropDateTimeStart), c.cal, c.padrao)
	prox := rr.Iterator()
	for range 1000 {
		t, ok := prox()
		if !ok {
			return true
		}
		if !fora[chave(t, dia)] {
			return false
		}
	}
	return false
}
