package agenda

import (
	"cmp"
	"context"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/emersion/go-ical"

	"hmail/interno/correio"
)

// Tarefa fica na mesma agenda dos eventos: o celular e o SOGo a mostram na lista de tarefas deles.
type Tarefa struct {
	ID       string `json:"id"`
	Agenda   string `json:"agenda"`
	Titulo   string `json:"titulo"`
	Notas    string `json:"notas"`
	Vence    string `json:"vence"` // AAAA-MM-DD, ou RFC 3339 se tem hora; vazia sem data
	Fuso     string `json:"fuso"`
	Feita    bool   `json:"feita"`
	FeitaEm  string `json:"feitaEm"`
	Conversa string `json:"conversa"` // a marca da conversa de onde ela veio
	Criada   string `json:"criada"`
}

const origem = "X-HMAIL-CONVERSA"

var reOrigem = regexp.MustCompile(`^[0-9a-f]{32}$`)

func tarefaDe(cal *Cal) *ical.Component {
	for _, c := range cal.Children {
		if c.Name == ical.CompToDo {
			return c
		}
	}
	return nil
}

func lerTarefa(g Guardado, fuso *time.Location) (Tarefa, bool) {
	c := tarefaDe(g.Cal)
	if c == nil {
		return Tarefa{}, false
	}
	hora := func(nome string) string {
		if p := c.Props.Get(nome); p != nil {
			if t, dia, err := momento(p, g.Cal, fuso); err == nil {
				if dia {
					return t.Format(time.DateOnly)
				}
				return t.UTC().Format(time.RFC3339)
			}
		}
		return ""
	}
	t := Tarefa{ID: g.ID, Agenda: g.Agenda, Titulo: texto(c.Props, ical.PropSummary), Notas: texto(c.Props, ical.PropDescription), Vence: hora(ical.PropDue), Conversa: texto(c.Props, origem), FeitaEm: hora(ical.PropCompleted)}
	t.Criada = cmp.Or(hora(ical.PropCreated), hora(ical.PropDateTimeStamp))
	if p := c.Props.Get(ical.PropDue); p != nil {
		t.Fuso = p.Params.Get(ical.PropTimezoneID)
	}
	t.Feita = strings.EqualFold(texto(c.Props, ical.PropStatus), "COMPLETED") || t.FeitaEm != "" || texto(c.Props, ical.PropPercentComplete) == "100"
	return t, true
}

func (t Tarefa) aplicar(c *ical.Component) error {
	if t.Titulo = strings.TrimSpace(t.Titulo); t.Titulo == "" || len(t.Titulo) > 2000 || len(t.Notas) > 40000 {
		return correio.ErrPedido("escreva o título da tarefa")
	}
	porTexto(c.Props, ical.PropSummary, t.Titulo)
	porTexto(c.Props, ical.PropDescription, t.Notas)
	if reOrigem.MatchString(t.Conversa) {
		c.Props.Set(&ical.Prop{Name: origem, Params: ical.Params{}, Value: t.Conversa})
	}
	c.Props.Del(ical.PropDue)
	c.Props.Del(ical.PropDuration)
	if t.Vence != "" {
		d, err := time.Parse(time.DateOnly, t.Vence)
		dia := err == nil
		if !dia {
			if d, err = time.Parse(time.RFC3339, t.Vence); err != nil {
				return correio.ErrPedido("a data da tarefa não é válida")
			}
			if l := carregar(t.Fuso); l != nil {
				d = d.In(l)
			}
		}
		if d.Year() < 1970 || d.Year() > 2200 {
			return correio.ErrPedido("a data da tarefa não é válida")
		}
		marcar(c.Props, ical.PropDue, d, dia)
		if s := c.Props.Get(ical.PropDateTimeStart); s != nil {
			c.Props.Del(ical.PropDateTimeStart) // de outro programa: não pode ficar depois do vencimento
		}
	}
	por := func(nome, v string) { c.Props.Set(&ical.Prop{Name: nome, Params: ical.Params{}, Value: v}) }
	antes := strings.EqualFold(texto(c.Props, ical.PropStatus), "COMPLETED")
	if t.Feita && !antes {
		por(ical.PropStatus, "COMPLETED")
		por(ical.PropPercentComplete, "100")
		c.Props.SetDateTime(ical.PropCompleted, agora())
	} else if !t.Feita {
		por(ical.PropStatus, "NEEDS-ACTION")
		c.Props.Del(ical.PropPercentComplete)
		c.Props.Del(ical.PropCompleted)
	}
	tocado(c)
	return nil
}

// Tarefas lê as de várias agendas: primeiro as que faltam, pela data, e as feitas mais recentes.
func (c *Cliente) Tarefas(ctx context.Context, agendas []string, fuso *time.Location) ([]Tarefa, error) {
	r := []Tarefa{}
	var erro error
	for _, a := range agendas {
		gs, err := c.consultar(ctx, a, `<c:comp-filter name="VTODO"/>`)
		if err != nil {
			erro = err
			continue
		}
		for _, g := range gs {
			if t, ok := lerTarefa(g, fuso); ok {
				r = append(r, t)
			}
		}
	}
	if len(r) == 0 && erro != nil {
		return nil, erro
	}
	slices.SortStableFunc(r, func(a, b Tarefa) int {
		if a.Feita != b.Feita {
			if a.Feita {
				return 1
			}
			return -1
		}
		if a.Feita {
			return strings.Compare(b.FeitaEm, a.FeitaEm)
		}
		return strings.Compare(b.Criada, a.Criada)
	})
	return r, nil
}

func (c *Cliente) CriarTarefa(ctx context.Context, t Tarefa) (Tarefa, error) {
	cal, x := ical.NewCalendar(), ical.NewComponent(ical.CompToDo)
	uid := novoUID()
	x.Props.SetText(ical.PropUID, uid)
	x.Props.SetDateTime(ical.PropCreated, agora())
	if err := t.aplicar(x); err != nil {
		return t, err
	}
	cal.Children = append(cal.Children, x)
	t.Agenda, t.ID = cmp.Or(t.Agenda, Principal), uid+".ics"
	_, err := c.gravar(ctx, t.Agenda, t.ID, cal, "")
	return t, err
}

func (c *Cliente) MudarTarefa(ctx context.Context, agenda, id string, t Tarefa) error {
	g, err := c.Abrir(ctx, agenda, id)
	if err != nil {
		return err
	}
	x := tarefaDe(g.Cal)
	if x == nil {
		return ErrNaoAchado
	}
	if err := t.aplicar(x); err != nil {
		return err
	}
	_, err = c.gravar(ctx, agenda, id, g.Cal, g.ETag)
	return err
}

func (c *Cliente) ApagarTarefa(ctx context.Context, agenda, id string) error {
	g, err := c.Abrir(ctx, agenda, id)
	if err != nil {
		return err
	}
	if tarefaDe(g.Cal) == nil {
		return ErrNaoAchado
	}
	return c.ApagarNativo(ctx, g)
}
