package agenda

import (
	"cmp"
	"context"
	"regexp"
	"slices"
	"strconv"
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
	Nota     string `json:"nota"`     // a nota de que ela é o lembrete
	Criada   string `json:"criada"`

	UID      string   `json:"uid"`
	Mae      string   `json:"mae"` // o UID da tarefa de que esta é parte
	Estrela  bool     `json:"estrela"`
	Desde    string   `json:"desde"` // quando ganhou a estrela
	Prazo    string   `json:"prazo"` // AAAA-MM-DD: o último dia para concluir
	Ordem    int64    `json:"ordem"` // na lista, a maior vem primeiro; quem nunca foi movida usa a hora em que nasceu
	Repete   string   `json:"repete"`
	Proximas []string `json:"proximas,omitempty"` // as próximas datas de uma tarefa que se repete
}

const (
	origem = "X-HMAIL-CONVERSA"
	ordem  = "X-HMAIL-ORDEM"
	desde  = "X-HMAIL-ESTRELA"
	prazo  = "X-HMAIL-PRAZO"
	daNota = "X-HMAIL-NOTA"
)

// DasListas começa o nome interno das agendas criadas só para guardar tarefas. O celular e o SOGo as
// mostram como qualquer outra agenda; no Hmail elas aparecem nas tarefas.
const DasListas = "hmail-tarefas-"

// CriarLista cria uma lista de tarefas.
func (c *Cliente) CriarLista(ctx context.Context, nome string) (string, error) {
	return c.criarAgenda(ctx, DasListas+novoUID(), nome, corDasListas)
}

func (c *Cliente) MudarLista(ctx context.Context, id, nome string) error {
	if !strings.HasPrefix(id, DasListas) || nome == "" {
		return ErrNaoAchado
	}
	return c.MudarAgenda(ctx, id, nome, corDasListas)
}

func (c *Cliente) ApagarLista(ctx context.Context, id string) error {
	if !strings.HasPrefix(id, DasListas) {
		return ErrNaoAchado
	}
	return c.ApagarAgenda(ctx, id)
}

const corDasListas = "#4285f4"

var (
	reOrigem = regexp.MustCompile(`^[0-9a-f]{32}$`)
	reNota   = regexp.MustCompile(`^[0-9A-Za-z]{16}$`)
)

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
	t := Tarefa{ID: g.ID, Agenda: g.Agenda, Titulo: texto(c.Props, ical.PropSummary), Notas: texto(c.Props, ical.PropDescription), Vence: hora(ical.PropDue), Conversa: texto(c.Props, origem), Nota: texto(c.Props, daNota), FeitaEm: hora(ical.PropCompleted)}
	t.Criada = cmp.Or(hora(ical.PropCreated), hora(ical.PropDateTimeStamp))
	if p := c.Props.Get(ical.PropDue); p != nil {
		t.Fuso = p.Params.Get(ical.PropTimezoneID)
	}
	t.Feita = strings.EqualFold(texto(c.Props, ical.PropStatus), "COMPLETED") || t.FeitaEm != "" || texto(c.Props, ical.PropPercentComplete) == "100"
	t.UID, t.Estrela, t.Repete = texto(c.Props, ical.PropUID), importante(c), texto(c.Props, ical.PropRecurrenceRule)
	if t.Estrela {
		t.Desde = texto(c.Props, desde)
	}
	if v := texto(c.Props, prazo); len(v) == len(time.DateOnly) {
		t.Prazo = v
	}
	for _, p := range c.Props[ical.PropRelatedTo] {
		if eMae(p) {
			t.Mae = p.Value
		}
	}
	if t.Ordem, _ = strconv.ParseInt(texto(c.Props, ordem), 10, 64); t.Ordem == 0 {
		if x, err := time.Parse(time.RFC3339, t.Criada); err == nil {
			t.Ordem = x.UnixMilli()
		}
	}
	if t.Repete != "" && !t.Feita {
		t.Proximas = t.proximas(pulados(c, g.Cal, fuso), fuso)
	}
	return t, true
}

func eMae(p ical.Prop) bool {
	r := p.Params.Get(ical.ParamRelationshipType)
	return r == "" || strings.EqualFold(r, "PARENT")
}

// importante: a estrela é a prioridade alta dos outros programas.
func importante(c *ical.Component) bool {
	n, _ := strconv.Atoi(texto(c.Props, ical.PropPriority))
	return n >= 1 && n <= 4
}

// vencimento lê a data da tarefa no fuso dela. Sem hora, é a meia-noite em UTC.
func (t Tarefa) vencimento(padrao *time.Location) (d time.Time, dia bool, err error) {
	if d, err = time.Parse(time.DateOnly, t.Vence); err == nil {
		return d, true, nil
	}
	if d, err = time.Parse(time.RFC3339, t.Vence); err == nil {
		if l := carregar(t.Fuso); l != nil {
			padrao = l
		}
		d = d.In(padrao)
	}
	return d, false, err
}

func escreverVence(d time.Time, dia bool) string {
	if dia {
		return d.Format(time.DateOnly)
	}
	return d.UTC().Format(time.RFC3339)
}

// depois chama f com cada data que vem depois do vencimento, e quantas da regra ficaram para trás, até f dizer que chega.
func (t Tarefa) depois(pula map[string]bool, padrao *time.Location, f func(d time.Time, dia bool, antes int) bool) {
	d, dia, err := t.vencimento(padrao)
	if err != nil {
		return
	}
	r, err := lerRegra(t.Repete, d)
	if err != nil || r == nil {
		return
	}
	prox := r.Iterator()
	for n := range 5000 {
		x, ok := prox()
		if !ok || x.After(d) && !pula[chave(x, dia)] && !f(x, dia, n) {
			return
		}
	}
}

func (t Tarefa) proximas(pula map[string]bool, padrao *time.Location) (r []string) {
	fim := time.Now().AddDate(1, 1, 0)
	t.depois(pula, padrao, func(d time.Time, dia bool, _ int) bool {
		if d.After(fim) {
			return false
		}
		r = append(r, escreverVence(d, dia))
		return len(r) < 400
	})
	return r
}

var reVezes = regexp.MustCompile(`(?i)COUNT=(\d+)`)

// avancar leva uma tarefa que se repete para a próxima data, de hoje em diante. Falso se não há outra.
func (t *Tarefa) avancar(pula map[string]bool, hoje time.Time) bool {
	achou := false
	t.depois(pula, hoje.Location(), func(d time.Time, dia bool, antes int) bool {
		l := d.Location()
		if h := hoje; d.Before(time.Date(h.Year(), h.Month(), h.Day(), 0, 0, 0, 0, l)) {
			return true
		}
		if p, err := time.Parse(time.DateOnly, t.Prazo); err == nil { // o prazo anda junto
			v, _, _ := t.vencimento(l)
			t.Prazo = p.AddDate(0, 0, int(time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, time.UTC).Sub(time.Date(v.Year(), v.Month(), v.Day(), 0, 0, 0, 0, time.UTC)).Hours()/24)).Format(time.DateOnly)
		}
		achou, t.Vence = true, escreverVence(d, dia)
		t.Repete = reVezes.ReplaceAllStringFunc(t.Repete, func(v string) string {
			n, _ := strconv.Atoi(v[len("COUNT="):])
			return "COUNT=" + strconv.Itoa(max(1, n-antes))
		})
		return false
	})
	return achou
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
	if reNota.MatchString(t.Nota) {
		c.Props.Set(&ical.Prop{Name: daNota, Params: ical.Params{}, Value: t.Nota})
	}
	c.Props.Del(ical.PropDue)
	c.Props.Del(ical.PropDuration)
	if t.Vence == "" {
		t.Repete = ""
	} else {
		d, dia, err := t.vencimento(time.UTC)
		if err != nil || d.Year() < 1970 || d.Year() > 2200 {
			return correio.ErrPedido("a data da tarefa não é válida")
		}
		if t.Repete != "" {
			if _, err := lerRegra(t.Repete, d); err != nil || strings.ContainsAny(t.Repete, "\r\n:") {
				return correio.ErrPedido("não entendi a repetição")
			}
		}
		marcar(c.Props, ical.PropDue, d, dia)
		c.Props.Del(ical.PropDateTimeStart) // de outro programa: não pode ficar depois do vencimento
		if t.Repete != "" {
			marcar(c.Props, ical.PropDateTimeStart, d, dia) // é dela que a repetição conta
		}
	}
	porRegra(c, t.Repete)
	por := func(nome, v string) { c.Props.Set(&ical.Prop{Name: nome, Params: ical.Params{}, Value: v}) }
	if t.Estrela != importante(c) {
		c.Props.Del(ical.PropPriority)
		c.Props.Del(desde)
		if t.Estrela {
			por(ical.PropPriority, "1")
			por(desde, agora().Format(time.RFC3339))
		}
	}
	c.Props.Del(prazo)
	if t.Prazo != "" {
		if _, err := time.Parse(time.DateOnly, t.Prazo); err != nil {
			return correio.ErrPedido("a data da tarefa não é válida")
		}
		por(prazo, t.Prazo)
	}
	if t.Ordem > 0 {
		por(ordem, strconv.FormatInt(t.Ordem, 10))
	}
	if len(t.Mae) > 300 || strings.ContainsAny(t.Mae, "\r\n") {
		return ErrNaoAchado
	}
	ligadas := slices.DeleteFunc(slices.Clone(c.Props[ical.PropRelatedTo]), eMae)
	if t.Mae != "" {
		ligadas = append(ligadas, ical.Prop{Name: ical.PropRelatedTo, Params: ical.Params{ical.ParamRelationshipType: {"PARENT"}}, Value: t.Mae})
	}
	c.Props[ical.PropRelatedTo] = ligadas
	if len(ligadas) == 0 {
		c.Props.Del(ical.PropRelatedTo)
	}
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
		return cmp.Compare(b.Ordem, a.Ordem)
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
	t.Agenda, t.ID, t.UID, t.Criada = cmp.Or(t.Agenda, Principal), uid+".ics", uid, agora().Format(time.RFC3339)
	t.Ordem = cmp.Or(t.Ordem, agora().UnixMilli())
	_, err := c.gravar(ctx, t.Agenda, t.ID, cal, "")
	return t, err
}

// MudarTarefa grava a tarefa e a leva para outra lista, se mudou. As partes dela vão junto e, quando ela é
// concluída, também são. Concluir uma que se repete a leva para a próxima data; a vez feita vira uma cópia, que volta aqui.
func (c *Cliente) MudarTarefa(ctx context.Context, agenda, id string, t Tarefa, hoje time.Time) (*Tarefa, error) {
	g, err := c.Abrir(ctx, agenda, id)
	if err != nil {
		return nil, err
	}
	x := tarefaDe(g.Cal)
	if x == nil {
		return nil, ErrNaoAchado
	}
	antes, _ := lerTarefa(*g, hoje.Location())
	para, concluiu := cmp.Or(t.Agenda, agenda), t.Feita && !antes.Feita
	if para != agenda {
		t.Mae = ""
	}
	var copia *Tarefa
	if concluiu && t.Repete != "" {
		feita := t
		if t.avancar(pulados(x, g.Cal, hoje.Location()), hoje) {
			t.Feita, concluiu, feita.Repete, copia = false, false, "", &feita
		}
	}
	if err := t.aplicar(x); err != nil {
		return nil, err
	}
	if _, err = c.gravar(ctx, agenda, id, g.Cal, g.ETag); err != nil {
		return nil, err
	}
	if copia != nil {
		if *copia, err = c.CriarTarefa(ctx, *copia); err != nil {
			return nil, err
		}
	}
	if para != agenda {
		if err = c.levar(ctx, agenda, id, para); err != nil {
			return copia, err
		}
	}
	if !concluiu && para == agenda {
		return copia, nil
	}
	partes, err := c.partes(ctx, agenda, antes.UID)
	for _, p := range partes {
		if err != nil {
			break
		}
		if f, _ := lerTarefa(p, hoje.Location()); concluiu && !f.Feita {
			f.Feita = true
			if err = f.aplicar(tarefaDe(p.Cal)); err == nil {
				_, err = c.gravar(ctx, agenda, p.ID, p.Cal, p.ETag)
			}
		}
		if err == nil && para != agenda {
			err = c.levar(ctx, agenda, p.ID, para)
		}
	}
	return copia, err
}

// partes são as tarefas que ficam dentro de outra.
func (c *Cliente) partes(ctx context.Context, agenda, uid string) ([]Guardado, error) {
	gs, err := c.consultar(ctx, agenda, `<c:comp-filter name="VTODO"/>`)
	return slices.DeleteFunc(gs, func(g Guardado) bool { t, ok := lerTarefa(g, time.UTC); return !ok || uid == "" || t.Mae != uid }), err
}

// ApagarTarefa apaga também as partes dela, a não ser que seja `so` ela.
func (c *Cliente) ApagarTarefa(ctx context.Context, agenda, id string, so bool) error {
	g, err := c.Abrir(ctx, agenda, id)
	if err != nil {
		return err
	}
	x := tarefaDe(g.Cal)
	if x == nil {
		return ErrNaoAchado
	}
	if !so {
		partes, err := c.partes(ctx, agenda, texto(x.Props, ical.PropUID))
		if err != nil {
			return err
		}
		for _, p := range partes {
			if err := c.ApagarNativo(ctx, &p); err != nil {
				return err
			}
		}
	}
	return c.ApagarNativo(ctx, g)
}
