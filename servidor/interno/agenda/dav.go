package agenda

import (
	"bytes"
	"cmp"
	"context"
	"crypto/tls"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/emersion/go-ical"

	"hmail/interno/correio"
)

// Principal é a agenda que toda caixa tem. Nela o mailcow põe os convites dos colegas.
const Principal = "personal"

// Agenda é um calendário da pessoa.
type Agenda struct {
	ID     string `json:"id"`
	Nome   string `json:"nome"`
	Cor    string `json:"cor"` // #rrggbb; vazia é a de quem nunca escolheu
	Marca  string `json:"-"`   // muda quando algo dentro dela muda
	Grava  bool   `json:"grava"`
	Alheia bool   `json:"alheia"` // de um colega, assinada no SOGo, ou de fora
	DeFora bool   `json:"deFora"` // lida de um endereço da internet
	Lista  bool   `json:"lista"`  // criada só para tarefas
}

// Servico guarda a conexão HTTP com o SOGo, comum a todas as contas.
type Servico struct {
	url  string
	http *http.Client
}

func NovoServico(davURL string, inseguro bool) *Servico {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.TLSClientConfig = &tls.Config{InsecureSkipVerify: inseguro, MinVersion: tls.VersionTLS12}
	t.MaxIdleConnsPerHost = 8
	return &Servico{strings.TrimRight(davURL, "/"), &http.Client{Transport: t, Timeout: 40 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

// ErrDesligado: quem chega aqui já entrou no IMAP com a mesma senha. A recusa é da permissão da caixa.
const ErrDesligado = correio.ErrPedido("A agenda está desligada para a sua conta. Peça ao administrador para liberar o acesso DAV da caixa no mailcow.")

type Cliente struct {
	s            *Servico
	email, senha string
	base, raiz   string
}

func (s *Servico) Cliente(email, senha string) (*Cliente, error) {
	u, err := url.Parse(s.url)
	if err != nil || u.Host == "" {
		return nil, ErrDesligado
	}
	return &Cliente{s, email, senha, u.Scheme + "://" + u.Host, u.Path + "/" + email + "/Calendar/"}, nil
}

type resposta struct {
	status int
	etag   string
	corpo  []byte
}

const maxResposta = 64 << 20

func (c *Cliente) pedir(ctx context.Context, metodo, caminho, corpo string, cab ...string) (*resposta, error) {
	r, err := http.NewRequestWithContext(ctx, metodo, c.base+caminho, strings.NewReader(corpo))
	if err != nil {
		return nil, err
	}
	r.SetBasicAuth(c.email, c.senha)
	r.Header.Set("Content-Type", "application/xml; charset=utf-8")
	for i := 0; i+1 < len(cab); i += 2 {
		if cab[i+1] != "" {
			r.Header.Set(cab[i], cab[i+1])
		}
	}
	x, err := c.s.http.Do(r)
	if err != nil {
		return nil, err
	}
	defer x.Body.Close()
	b, err := io.ReadAll(io.LimitReader(x.Body, maxResposta))
	if err != nil {
		return nil, err
	}
	if x.StatusCode == http.StatusUnauthorized {
		return nil, ErrDesligado
	}
	return &resposta{x.StatusCode, x.Header.Get("ETag"), b}, nil
}

func (r *resposta) conferir(fazendo string) error {
	switch {
	case r.status == http.StatusNotFound:
		return ErrNaoAchado
	case r.status == http.StatusPreconditionFailed:
		return ErrMudou
	case r.status == http.StatusForbidden:
		return correio.ErrPedido("você não pode mudar esta agenda")
	case r.status >= 300:
		return fmt.Errorf("%s: o SOGo respondeu %d", fazendo, r.status)
	}
	return nil
}

type varias struct {
	R []struct {
		Href string `xml:"DAV: href"`
		P    []struct {
			Status string `xml:"DAV: status"`
			Prop   struct {
				Nome  string `xml:"DAV: displayname"`
				Cor   string `xml:"http://apple.com/ns/ical/ calendar-color"`
				CTag  string `xml:"http://calendarserver.org/ns/ getctag"`
				ETag  string `xml:"DAV: getetag"`
				Dados string `xml:"urn:ietf:params:xml:ns:caldav calendar-data"`
				Tipo  struct {
					Agenda *struct{} `xml:"urn:ietf:params:xml:ns:caldav calendar"`
				} `xml:"DAV: resourcetype"`
				Dono string `xml:"DAV: owner>href"`
				Pode []struct {
					Prender *struct{} `xml:"DAV: bind"`
					Gravar  *struct{} `xml:"DAV: write-content"`
				} `xml:"DAV: current-user-privilege-set>privilege"`
			} `xml:"DAV: prop"`
		} `xml:"DAV: propstat"`
	} `xml:"DAV: response"`
}

func (c *Cliente) varias(ctx context.Context, metodo, caminho, corpo string) (*varias, error) {
	r, err := c.pedir(ctx, metodo, caminho, corpo, "Depth", "1")
	if err != nil {
		return nil, err
	}
	if err := r.conferir("lendo a agenda"); err != nil {
		return nil, err
	}
	var v varias
	// O SOGo às vezes repete no XML caracteres de controle que vieram num evento, e o XML não os aceita.
	b := bytes.Map(func(x rune) rune {
		if x < 32 && x != '\n' && x != '\t' && x != '\r' || x == 0xFFFE || x == 0xFFFF {
			return -1
		}
		return x
	}, r.corpo)
	if err := xml.Unmarshal(b, &v); err != nil {
		return nil, fmt.Errorf("lendo a agenda: %w", err)
	}
	return &v, nil
}

func ultimo(href string) string {
	n := path.Base(strings.TrimRight(href, "/"))
	if x, err := url.PathUnescape(n); err == nil {
		return x
	}
	return n
}

// caminho monta o endereço de uma agenda, ou de um evento dela, sem deixar o nome sair da pasta.
func (c *Cliente) caminho(agenda, id string) (string, error) {
	for _, n := range []string{agenda, id} {
		if len(n) > 500 || strings.ContainsAny(n, "/\\") || n == "." || n == ".." || strings.ContainsFunc(n, unicode.IsControl) {
			return "", ErrNaoAchado
		}
	}
	if agenda == "" {
		return "", ErrNaoAchado
	}
	r := c.raiz + url.PathEscape(agenda) + "/"
	if id != "" {
		r += url.PathEscape(id)
	}
	return r, nil
}

var reCor = regexp.MustCompile(`^#[0-9a-fA-F]{6}`)

func (c *Cliente) Agendas(ctx context.Context) ([]Agenda, error) {
	v, err := c.varias(ctx, "PROPFIND", c.raiz, `<?xml version="1.0" encoding="utf-8"?><propfind xmlns="DAV:" xmlns:a="http://apple.com/ns/ical/" xmlns:s="http://calendarserver.org/ns/"><prop><displayname/><resourcetype/><owner/><current-user-privilege-set/><a:calendar-color/><s:getctag/></prop></propfind>`)
	if err != nil {
		return nil, err
	}
	r := []Agenda{}
	for _, x := range v.R {
		for _, p := range x.P {
			if p.Prop.Tipo.Agenda == nil || !strings.Contains(p.Status, " 200") {
				continue
			}
			a := Agenda{ID: ultimo(x.Href), Nome: p.Prop.Nome, Marca: p.Prop.CTag, Alheia: !strings.EqualFold(ultimo(p.Prop.Dono), c.email)}
			a.Lista = !a.Alheia && strings.HasPrefix(a.ID, DasListas)
			if k := reCor.FindString(p.Prop.Cor); k != "" && !strings.EqualFold(k, "#AAAAAA") { // o cinza é o de quem nunca escolheu
				a.Cor = strings.ToLower(k)
			}
			for _, q := range p.Prop.Pode {
				a.Grava = a.Grava || q.Prender != nil
			}
			r = append(r, a)
		}
	}
	slices.SortFunc(r, func(x, y Agenda) int {
		n := func(b bool) int {
			if b {
				return 1
			}
			return 0
		}
		return cmp.Or(cmp.Compare(n(x.ID != Principal), n(y.ID != Principal)), cmp.Compare(n(x.Alheia), n(y.Alheia)), strings.Compare(strings.ToLower(x.Nome), strings.ToLower(y.Nome)))
	})
	return r, nil
}

func seguro(s string) string {
	var b strings.Builder
	xml.EscapeText(&b, []byte(s))
	return b.String()
}

func conferirAgenda(nome, cor string) error {
	if n := len([]rune(nome)); n == 0 || n > 100 {
		return correio.ErrPedido("dê um nome à agenda")
	}
	if len(cor) != 7 || !reCor.MatchString(cor) {
		return correio.ErrPedido("cor desconhecida")
	}
	return nil
}

func (c *Cliente) CriarAgenda(ctx context.Context, nome, cor string) (string, error) {
	return c.criarAgenda(ctx, novoUID(), nome, cor)
}

func (c *Cliente) criarAgenda(ctx context.Context, id, nome, cor string) (string, error) {
	if err := conferirAgenda(nome, cor); err != nil {
		return "", err
	}
	cam, _ := c.caminho(id, "")
	r, err := c.pedir(ctx, "MKCALENDAR", cam, `<?xml version="1.0" encoding="utf-8"?><c:mkcalendar xmlns="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><set><prop><displayname>`+seguro(nome)+`</displayname></prop></set></c:mkcalendar>`)
	if err == nil {
		err = r.conferir("criando a agenda")
	}
	if err != nil {
		return "", err
	}
	return id, c.MudarAgenda(ctx, id, nome, cor)
}

// MudarAgenda troca a cor e, se vier, o nome.
func (c *Cliente) MudarAgenda(ctx context.Context, id, nome, cor string) error {
	troca := ""
	if nome != "" {
		troca = `<displayname>` + seguro(nome) + `</displayname>`
	}
	if err := conferirAgenda(cmp.Or(nome, "x"), cor); err != nil {
		return err
	}
	cam, err := c.caminho(id, "")
	if err != nil {
		return err
	}
	r, err := c.pedir(ctx, "PROPPATCH", cam, `<?xml version="1.0" encoding="utf-8"?><propertyupdate xmlns="DAV:" xmlns:a="http://apple.com/ns/ical/"><set><prop>`+troca+`<a:calendar-color>`+strings.ToUpper(cor)+`FF</a:calendar-color></prop></set></propertyupdate>`)
	if err != nil {
		return err
	}
	return r.conferir("mudando a agenda")
}

func (c *Cliente) ApagarAgenda(ctx context.Context, id string) error {
	if id == Principal {
		return correio.ErrPedido("a agenda principal não pode ser excluída")
	}
	cam, err := c.caminho(id, "")
	if err != nil {
		return err
	}
	r, err := c.pedir(ctx, http.MethodDelete, cam, "")
	if err != nil {
		return err
	}
	return r.conferir("excluindo a agenda")
}

// Guardado é um arquivo de evento como está no servidor.
type Guardado struct {
	Agenda, ID, ETag string
	Cal              *ical.Calendar
}

func (c *Cliente) consultar(ctx context.Context, agenda, filtro string) ([]Guardado, error) {
	cam, err := c.caminho(agenda, "")
	if err != nil {
		return nil, err
	}
	v, err := c.varias(ctx, "REPORT", cam, `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><prop><getetag/><c:calendar-data/></prop><c:filter><c:comp-filter name="VCALENDAR">`+filtro+`</c:comp-filter></c:filter></c:calendar-query>`)
	if err != nil {
		return nil, err
	}
	r := []Guardado{}
	for _, x := range v.R {
		for _, p := range x.P {
			if p.Prop.Dados == "" {
				continue
			}
			cal, err := Ler([]byte(p.Prop.Dados))
			if err != nil {
				slog.Warn("evento que não deu para ler", "erro", err)
				continue
			}
			r = append(r, Guardado{agenda, ultimo(x.Href), p.Prop.ETag, cal})
		}
	}
	return r, nil
}

func (c *Cliente) noPeriodo(ctx context.Context, agenda string, de, ate time.Time) ([]Guardado, error) {
	return c.consultar(ctx, agenda, `<c:comp-filter name="VEVENT"><c:time-range start="`+de.UTC().Format(emUTC)+`" end="`+ate.UTC().Format(emUTC)+`"/></c:comp-filter>`)
}

// Eventos lê as ocorrências do período em várias agendas. As que falharem voltam na segunda lista.
func (c *Cliente) Eventos(ctx context.Context, agendas []string, de, ate time.Time, fuso *time.Location, eu Quem) ([]Evento, []string, error) {
	var mu sync.Mutex
	var g sync.WaitGroup
	r, falhas := []Evento{}, []string{}
	var erro error
	vez := make(chan struct{}, 4)
	for _, a := range agendas {
		g.Go(func() {
			vez <- struct{}{}
			defer func() { <-vez }()
			gs, err := c.noPeriodo(ctx, a, de.Add(-24*time.Hour), ate.Add(24*time.Hour)) // o dia inteiro é guardado sem fuso
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				falhas = append(falhas, a)
				erro = err
				return
			}
			for _, x := range gs {
				for _, e := range Expandir(x.Cal, de, ate, fuso, eu) {
					e.Agenda, e.ID = a, x.ID
					r = append(r, e)
				}
			}
		})
	}
	g.Wait()
	if len(agendas) > 0 && len(falhas) == len(agendas) {
		return nil, nil, erro
	}
	slices.SortFunc(r, func(x, y Evento) int {
		return cmp.Or(strings.Compare(x.Inicio, y.Inicio), strings.Compare(x.UID, y.UID))
	})
	return r, falhas, nil
}

func (c *Cliente) Abrir(ctx context.Context, agenda, id string) (*Guardado, error) {
	cam, err := c.caminho(agenda, id)
	if err != nil || id == "" {
		return nil, ErrNaoAchado
	}
	r, err := c.pedir(ctx, http.MethodGet, cam, "")
	if err != nil {
		return nil, err
	}
	if err := r.conferir("lendo o evento"); err != nil {
		return nil, err
	}
	cal, err := Ler(r.corpo)
	if err != nil {
		return nil, fmt.Errorf("lendo o evento: %w", err)
	}
	return &Guardado{agenda, id, r.etag, cal}, nil
}

// PorUID procura um evento pelo identificador, em qualquer agenda da pessoa.
func (c *Cliente) PorUID(ctx context.Context, uid string) (*Guardado, error) {
	if uid == "" {
		return nil, ErrNaoAchado
	}
	as, err := c.Agendas(ctx)
	if err != nil {
		return nil, err
	}
	for _, a := range as {
		if a.Alheia {
			continue
		}
		gs, err := c.consultar(ctx, a.ID, `<c:comp-filter name="VEVENT"><c:prop-filter name="UID"><c:text-match collation="i;octet">`+seguro(uid)+`</c:text-match></c:prop-filter></c:comp-filter>`)
		if err != nil {
			return nil, err
		}
		for _, g := range gs {
			if UID(g.Cal) == uid {
				return &g, nil
			}
		}
	}
	return nil, ErrNaoAchado
}

// UID é o identificador do evento, o mesmo na agenda de todos os convidados.
func UID(cal *ical.Calendar) string {
	for _, c := range cal.Children {
		if c.Name == ical.CompEvent {
			return texto(c.Props, ical.PropUID)
		}
	}
	return ""
}

func (c *Cliente) gravar(ctx context.Context, agenda, id string, cal *ical.Calendar, etag string) (string, error) {
	cam, err := c.caminho(agenda, id)
	if err != nil {
		return "", err
	}
	para := Clonar(cal)
	garantirFusos(para)
	paraOSOGo(para)
	b, err := escrever(para)
	if err != nil {
		return "", fmt.Errorf("montando o evento: %w", err)
	}
	se, sem := etag, ""
	if etag == "" {
		sem = "*"
	} else if etag == "qualquer" {
		se = ""
	}
	r, err := c.pedir(ctx, http.MethodPut, cam, string(b), "Content-Type", "text/calendar; charset=utf-8", "If-Match", se, "If-None-Match", sem)
	if err != nil {
		return "", err
	}
	return r.etag, r.conferir("gravando o evento")
}

// Gravar cria (sem etag) ou muda um evento. O mailcow mandaria os e-mails aos convidados do jeito dele e
// em inglês; quem manda é o Hmail. Por isso o evento com convidados vai duas vezes: a primeira avisa que
// outro programa cuida dos convites, e a segunda tira esse aviso, para o que mudar depois, no celular
// ou no SOGo, voltar a ser avisado por lá.
func (c *Cliente) Gravar(ctx context.Context, g *Guardado) error {
	calado := Clonar(g.Cal)
	if !calar(calado) {
		_, err := c.gravar(ctx, g.Agenda, g.ID, g.Cal, g.ETag)
		return err
	}
	etag, err := c.gravar(ctx, g.Agenda, g.ID, calado, g.ETag)
	if err != nil {
		return err
	}
	if etag == "" {
		etag = "qualquer"
	}
	if _, err := c.gravar(ctx, g.Agenda, g.ID, g.Cal, etag); err != nil && !errors.Is(err, ErrMudou) {
		slog.Warn("devolvendo os avisos do evento ao mailcow", "erro", err)
	}
	return nil
}

// calar marca que os convites não são com o servidor. Devolve falso se não há convidados.
func calar(cal *ical.Calendar) bool {
	tem := false
	for _, c := range cal.Children {
		if len(c.Props[ical.PropAttendee]) == 0 {
			continue
		}
		tem = true
		for _, n := range []string{ical.PropAttendee, ical.PropOrganizer} {
			for i := range c.Props[n] {
				c.Props[n][i].Params.Set("SCHEDULE-AGENT", "CLIENT")
			}
		}
	}
	return tem
}

func (c *Cliente) Apagar(ctx context.Context, g *Guardado) error {
	cam, err := c.caminho(g.Agenda, g.ID)
	if err != nil {
		return err
	}
	calado := Clonar(g.Cal)
	if calar(calado) {
		if _, err := c.gravar(ctx, g.Agenda, g.ID, calado, g.ETag); err != nil {
			return err
		}
	}
	r, err := c.pedir(ctx, http.MethodDelete, cam, "")
	if err != nil {
		return err
	}
	return r.conferir("excluindo o evento")
}

// Ocupado é um intervalo em que a pessoa não está livre.
type Ocupado struct{ De, Ate time.Time }

type agendaDosOutros struct {
	R []struct {
		Quem   string `xml:"urn:ietf:params:xml:ns:caldav recipient"`
		Estado string `xml:"urn:ietf:params:xml:ns:caldav request-status"`
		Dados  string `xml:"urn:ietf:params:xml:ns:caldav calendar-data"`
	} `xml:"urn:ietf:params:xml:ns:caldav response"`
}

// Ocupados pergunta quando cada pessoa do mailcow está ocupada, sem dizer com quê. Quem não é de lá não
// aparece na resposta.
func (c *Cliente) Ocupados(ctx context.Context, emails []string, de, ate time.Time) (map[string][]Ocupado, error) {
	cal, f := ical.NewCalendar(), ical.NewComponent(ical.CompFreeBusy)
	cal.Props.SetText(ical.PropMethod, Pedido)
	cal.Props.SetText(ical.PropVersion, "2.0")
	cal.Props.SetText(ical.PropProductID, "-//Hmail//Agenda//PT")
	f.Props.SetText(ical.PropUID, novoUID())
	f.Props.SetDateTime(ical.PropDateTimeStamp, agora())
	f.Props.SetDateTime(ical.PropDateTimeStart, de.UTC())
	f.Props.SetDateTime(ical.PropDateTimeEnd, ate.UTC())
	f.Props.Set(&ical.Prop{Name: ical.PropOrganizer, Params: ical.Params{}, Value: "mailto:" + c.email})
	var para []string
	for _, e := range emails {
		if strings.ContainsAny(e, ",\r\n") {
			continue
		}
		para = append(para, "mailto:"+e)
		f.Props[ical.PropAttendee] = append(f.Props[ical.PropAttendee], ical.Prop{Name: ical.PropAttendee, Params: ical.Params{}, Value: "mailto:" + e})
	}
	r := map[string][]Ocupado{}
	if len(para) == 0 {
		return r, nil
	}
	cal.Children = append(cal.Children, f)
	var b bytes.Buffer
	if err := ical.NewEncoder(&b).Encode(cal); err != nil {
		return nil, err
	}
	cam, _ := c.caminho(Principal, "")
	x, err := c.pedir(ctx, http.MethodPost, cam, b.String(), "Content-Type", "text/calendar; charset=utf-8", "Originator", "mailto:"+c.email, "Recipient", strings.Join(para, ", "))
	if err == nil {
		err = x.conferir("lendo os horários ocupados")
	}
	if err != nil {
		return nil, err
	}
	var v agendaDosOutros
	if err := xml.Unmarshal(x.corpo, &v); err != nil {
		return nil, fmt.Errorf("lendo os horários ocupados: %w", err)
	}
	for _, p := range v.R {
		if !strings.HasPrefix(p.Estado, "2.") {
			continue
		}
		e, o := strings.ToLower(strings.TrimPrefix(p.Quem, "mailto:")), []Ocupado{}
		k, err := ical.NewDecoder(strings.NewReader(p.Dados)).Decode()
		if err != nil {
			return nil, fmt.Errorf("lendo os horários ocupados: %w", err)
		}
		for _, f := range k.Children {
			for _, q := range f.Props[ical.PropFreeBusy] {
				if t := strings.ToUpper(q.Params.Get("FBTYPE")); t == "FREE" {
					continue
				}
				for _, s := range strings.Split(q.Value, ",") {
					a, z, _ := strings.Cut(s, "/")
					i, e1 := time.Parse(emUTC, a)
					j, e2 := time.Parse(emUTC, z)
					if d, ok := duracao(z); ok && e2 != nil {
						j, e2 = i.Add(d), nil
					}
					if e1 == nil && e2 == nil && j.After(i) && i.Before(ate) && j.After(de) {
						o = append(o, Ocupado{i, j})
					}
				}
			}
		}
		slices.SortFunc(o, func(a, b Ocupado) int { return a.De.Compare(b.De) })
		r[e] = o
	}
	return r, nil
}

// Colega diz se o endereço é de uma caixa do mesmo mailcow.
func (c *Cliente) Colega(ctx context.Context, email string) (bool, error) {
	if !strings.Contains(email, "@") {
		return false, nil
	}
	t := time.Now()
	r, err := c.Ocupados(ctx, []string{email}, t, t.Add(time.Hour))
	_, ok := r[strings.ToLower(email)]
	return ok, err
}
