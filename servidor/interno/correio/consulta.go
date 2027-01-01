package correio

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/emersion/go-imap/v2"

	"hmail/interno/banco"
	"hmail/interno/busca"
)

const (
	PorPagina    = 50
	maxPorPagina = 100
	// VisaoQualquer é a de buscas que incluem spam ou lixeira.
	VisaoQualquer = "qualquer"
)

// colunaLista: o que cada linha da lista representa.
func colunaLista(individual bool) string {
	if individual {
		return "c.mensagem_id"
	}
	return "c.conversa_id"
}

type Pasta struct {
	ID       int64  `json:"id"`
	Nome     string `json:"nome"`
	Papel    string `json:"papel"`
	Cor      string `json:"cor"`
	NaoLidas int    `json:"naoLidas"` // conversas com algo não lido
	Total    int    `json:"total"`
	// O que a pessoa escolheu ver de cada marcador.
	NaLista      string `json:"naLista"` // mostrar | ocultar | naolidas
	NasMensagens bool   `json:"nasMensagens"`
	NoIMAP       bool   `json:"noImap"` // nos outros programas
}

// Pastas lista os itens do menu lateral, contando conversas ou mensagens.
func (c *Conta) Pastas(ctx context.Context, individual bool) ([]Pasta, error) {
	col := colunaLista(individual)
	rs, err := c.g.BD.QueryContext(ctx, `SELECT p.id, p.caminho, p.papel, p.principal, p.cor, p.na_lista, p.nas_mensagens, p.inscrita,
		COUNT(DISTINCT IF(c.lida, NULL, `+col+`)), COUNT(DISTINCT `+col+`)
		FROM pastas p LEFT JOIN copias c ON c.pasta_id = p.id WHERE p.conta_id = ? GROUP BY p.id ORDER BY p.caminho COLLATE utf8mb4_0900_ai_ci`, c.ID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r := []Pasta{}
	pos := map[string]int{}
	for rs.Next() {
		var p Pasta
		var principal bool
		if err := rs.Scan(&p.ID, &p.Nome, &p.Papel, &principal, &p.Cor, &p.NaLista, &p.NasMensagens, &p.NoIMAP, &p.NaoLidas, &p.Total); err != nil {
			return nil, err
		}
		if p.Papel != Marcador { // "Trash" e "Lixeira" viram um item só
			if i, ok := pos[p.Papel]; ok {
				r[i].NaoLidas += p.NaoLidas
				r[i].Total += p.Total
				if principal {
					r[i].ID, r[i].Nome = p.ID, p.Nome
				}
				continue
			}
			pos[p.Papel] = len(r)
		}
		r = append(r, p)
	}
	return r, rs.Err()
}

type Etiqueta struct {
	ID    int64  `json:"id"`
	Nome  string `json:"nome"`
	Papel string `json:"papel"`
	Cor   string `json:"cor"`
}

type Participante struct {
	Nome    string `json:"nome"`
	Email   string `json:"email"`
	NaoLida bool   `json:"naoLida"`
}

type Conversa struct {
	ID            int64          `json:"id"`
	Assunto       string         `json:"assunto"`
	Previa        string         `json:"previa"`
	Data          time.Time      `json:"data"`
	NaoLida       bool           `json:"naoLida"`
	Estrela       bool           `json:"estrela"`
	Importante    bool           `json:"importante"`
	Anexos        bool           `json:"anexos"`
	Arquivos      []Anexado      `json:"arquivos"` // os primeiros, para mostrar na lista
	Rascunhos     int            `json:"rascunhos"`
	Quantas       int            `json:"quantas"`
	Participantes []Participante `json:"participantes"`
	Para          []Pessoa       `json:"para"`
	Etiquetas     []Etiqueta     `json:"etiquetas"`
	Quando        *time.Time     `json:"quando,omitempty"` // próximo envio programado
	// Só quando cada linha é uma mensagem: na conversa, a resposta já aparece junto.
	Respondida  bool `json:"respondida,omitempty"`
	Encaminhada bool `json:"encaminhada,omitempty"`
}

type Anexado struct {
	Mensagem int64  `json:"mensagem"`
	Nome     string `json:"nome"`
}

type Lista struct {
	Conversas []Conversa `json:"conversas"`
	Total     int        `json:"total"`
	Pagina    int        `json:"pagina"`
	Parcial   bool       `json:"parcial"` // a busca no texto completo ainda está em andamento
}

// Pedido descreve uma lista. Com Individual, cada linha é uma mensagem.
type Pedido struct {
	Visao      string
	Busca      *busca.No
	Pagina     int
	Individual bool
	Fuso       *time.Location
	Por        int      // linhas por página; 0 é o normal
	Secao      string   // só o que é desta seção da caixa
	Fora       []string // menos o que já apareceu nestas
}

type Mensagem struct {
	ID       int64     `json:"id"`
	Conversa int64     `json:"-"`
	Assunto  string    `json:"assunto"`
	De       Pessoa    `json:"de"`
	Para     []Pessoa  `json:"para"`
	Cc       []Pessoa  `json:"cc"`
	Data     time.Time `json:"data"`
	Lida     bool      `json:"lida"`
	Estrela  bool      `json:"estrela"`
	// Importante vem da regra ou da escolha da pessoa.
	Importante bool       `json:"importante"`
	Anexos     int        `json:"anexos"`
	Nomes      []string   `json:"nomes"`              // dos anexos
	Rascunho   string     `json:"rascunho,omitempty"` // referência, se for um rascunho
	Previa     string     `json:"previa"`
	Etiquetas  []Etiqueta `json:"etiquetas"`
	// Espera a hora de sair: está na pasta dos programados. Quando é nulo se a hora se perdeu.
	Programada bool       `json:"programada,omitempty"`
	Quando     *time.Time `json:"quando,omitempty"`
	ref        string
	respostas
}

// filtroVisao traduz "entrada", "estrela", "marcador:12"... para a condição SQL
// sobre as cópias (c) e pastas (p).
func (c *Conta) filtroVisao(visao string) (string, []any, error) {
	const semDescarte = `p.papel NOT IN ('lixeira','spam')`
	switch visao {
	case Entrada, Enviados, Rascunhos, Programados, Lixeira, Spam:
		return `p.papel = ?`, []any{visao}, nil
	case "estrela":
		return semDescarte + ` AND c.estrela`, nil, nil
	case "todos":
		return semDescarte, nil, nil
	case "importante":
		return semDescarte + ` AND ` + strings.Replace(importante, "%s", "c.mensagem_id", 1), nil, nil
	case VisaoQualquer:
		return `TRUE`, nil, nil
	}
	if s, ok := strings.CutPrefix(visao, "marcador:"); ok {
		if id, err := strconv.ParseInt(s, 10, 64); err == nil {
			return `p.id = ? AND p.papel IN ('marcador','arquivo')`, []any{id}, nil
		}
	}
	return "", nil, ErrPedido("visão desconhecida")
}

// Conversas devolve uma página da lista.
func (c *Conta) Conversas(ctx context.Context, p Pedido) (*Lista, error) {
	if p.Busca != nil {
		p.Visao = "todos"
		if p.Busca.IncluiDescarte() {
			p.Visao = VisaoQualquer
		}
	}
	filtro, args, err := c.filtroVisao(p.Visao)
	if err != nil {
		return nil, err
	}
	l := &Lista{Conversas: []Conversa{}, Pagina: max(1, p.Pagina)}
	de := `copias c JOIN pastas p ON p.id = c.pasta_id`
	onde := `p.conta_id = ? AND ` + filtro
	args = append([]any{c.ID}, args...)
	if p.Busca != nil {
		var cond string
		var a []any
		cond, a, l.Parcial = c.condicao(ctx, p.Busca, p.Fuso, orcamentoTexto)
		de += ` JOIN mensagens m ON m.id = c.mensagem_id`
		onde += ` AND ` + cond
		args = append(args, a...)
	}
	if len(p.Fora) > 5 {
		return nil, ErrPedido("seções demais")
	}
	ss := &secoes{conta: c.ID, individual: p.Individual, vistas: map[string]string{}}
	for i, s := range append([]string{p.Secao}, p.Fora...) {
		if s == "" {
			continue
		}
		cond, err := ss.condicao(s)
		if err != nil {
			return nil, err
		}
		if i > 0 {
			cond = "NOT (" + cond + ")"
		}
		onde += ` AND ` + cond
	}
	de += ss.juncoes
	args = append(ss.args, args...)
	por := PorPagina
	if p.Por > 0 {
		por = min(p.Por, maxPorPagina)
	}
	col := colunaLista(p.Individual)
	if err := c.g.BD.QueryRowContext(ctx, `SELECT COUNT(DISTINCT `+col+`) FROM `+de+` WHERE `+onde, args...).Scan(&l.Total); err != nil {
		return nil, err
	}
	rs, err := c.g.BD.QueryContext(ctx, `SELECT `+col+` FROM `+de+` WHERE `+onde+`
		GROUP BY `+col+` ORDER BY MAX(c.recebida) DESC, `+col+` DESC LIMIT ? OFFSET ?`,
		append(args, por, (l.Pagina-1)*por)...)
	if err != nil {
		return nil, err
	}
	var ids []int64
	for rs.Next() {
		var id int64
		if err := rs.Scan(&id); err != nil {
			rs.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	rs.Close()
	if err := rs.Err(); err != nil || len(ids) == 0 {
		return l, err
	}
	ms, err := c.mensagensDe(ctx, ids, p.Individual, p.Visao)
	if err != nil {
		return nil, err
	}
	grupos := map[int64][]Mensagem{}
	for _, m := range ms {
		grupos[m.Conversa] = append(grupos[m.Conversa], m)
	}
	for _, id := range ids {
		if len(grupos[id]) > 0 {
			x := resumir(id, grupos[id])
			if p.Individual {
				x.Respondida, x.Encaminhada = grupos[id][0].respondida, grupos[id][0].encaminhada
			}
			l.Conversas = append(l.Conversas, x)
		}
	}
	if p.Visao == Programados { // o próximo a sair vem primeiro
		slices.SortStableFunc(l.Conversas, func(a, b Conversa) int {
			if a.Quando == nil || b.Quando == nil {
				return 0
			}
			return a.Quando.Compare(*b.Quando)
		})
	}
	return l, nil
}

func resumir(id int64, ms []Mensagem) Conversa {
	ult := ms[len(ms)-1]
	x := Conversa{ID: id, Assunto: ms[0].Assunto, Previa: ult.Previa, Data: ult.Data, Quantas: len(ms),
		Arquivos: []Anexado{}, Participantes: []Participante{}, Para: ult.Para, Etiquetas: []Etiqueta{}}
	for _, m := range ms {
		x.NaoLida = x.NaoLida || !m.Lida
		x.Estrela = x.Estrela || m.Estrela
		x.Importante = x.Importante || m.Importante
		x.Anexos = x.Anexos || m.Anexos > 0
		for _, n := range m.Nomes {
			// O mesmo arquivo encaminhado ou respondido aparece uma vez só.
			if len(x.Arquivos) < 20 && !slices.ContainsFunc(x.Arquivos, func(a Anexado) bool { return a.Nome == n }) {
				x.Arquivos = append(x.Arquivos, Anexado{m.ID, n})
			}
		}
		if m.Quando != nil && (x.Quando == nil || m.Quando.Before(*x.Quando)) {
			x.Quando = m.Quando
		}
		if m.Rascunho != "" {
			x.Rascunhos++
			if len(ms) > 1 {
				continue // o rascunho não é participante; a lista mostra "Rascunho"
			}
		}
		i := slices.IndexFunc(x.Participantes, func(p Participante) bool { return p.Email == m.De.Email })
		if i < 0 {
			x.Participantes = append(x.Participantes, Participante{m.De.Nome, m.De.Email, !m.Lida})
		} else if !m.Lida {
			x.Participantes[i].NaoLida = true
		}
		for _, e := range m.Etiquetas {
			if !slices.ContainsFunc(x.Etiquetas, func(y Etiqueta) bool { return y.ID == e.ID }) {
				x.Etiquetas = append(x.Etiquetas, e)
			}
		}
	}
	return x
}

// mensagensDe lê as mensagens visíveis das conversas, da mais antiga para a mais nova.
func (c *Conta) mensagensDe(ctx context.Context, ids []int64, individual bool, visao string) ([]Mensagem, error) {
	col := "m.conversa_id"
	if individual {
		col = "m.id"
	}
	rs, err := c.g.BD.QueryContext(ctx, `SELECT m.id, `+col+`, m.assunto, m.de_nome, m.de_email, m.para, m.cc, m.recebida, m.lida, m.estrela, COALESCE(i.sim, FALSE), m.anexos, m.previa, m.nomes_anexos, m.respondida, m.encaminhada,
		p.id, p.caminho, p.papel, p.cor, p.uidvalidity, c.uid
		FROM mensagens m JOIN copias c ON c.mensagem_id = m.id JOIN pastas p ON p.id = c.pasta_id LEFT JOIN importancia i ON i.mensagem_id = m.id
		WHERE m.conta_id = ? AND `+col+` IN (`+banco.Marcas(len(ids), 0)+`)
		ORDER BY m.recebida, m.id, p.papel, p.caminho`, append([]any{c.ID}, banco.Args(ids)...)...)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	var r []Mensagem
	programadas := false
	for rs.Next() {
		var m Mensagem
		var e Etiqueta
		var para, cc []byte
		var nomes string
		var val, uid uint32
		if err := rs.Scan(&m.ID, &m.Conversa, &m.Assunto, &m.De.Nome, &m.De.Email, &para, &cc, &m.Data, &m.Lida, &m.Estrela, &m.Importante, &m.Anexos, &m.Previa, &nomes, &m.respondida, &m.encaminhada,
			&e.ID, &e.Nome, &e.Papel, &e.Cor, &val, &uid); err != nil {
			return nil, err
		}
		if n := len(r); n > 0 && r[n-1].ID == m.ID {
			if !slices.ContainsFunc(r[n-1].Etiquetas, func(y Etiqueta) bool { return y.ID == e.ID }) {
				r[n-1].Etiquetas = append(r[n-1].Etiquetas, e)
			}
			continue
		}
		json.Unmarshal(para, &m.Para)
		json.Unmarshal(cc, &m.Cc)
		m.Nomes = []string{}
		for n := range strings.SplitSeq(nomes, "\n") {
			if n != "" {
				m.Nomes = append(m.Nomes, n)
			}
		}
		if e.Papel == Rascunhos {
			m.Rascunho = refRascunho{e.ID, val, imap.UID(uid)}.String()
		} else if e.Papel == Programados {
			m.Programada, m.ref = true, refRascunho{e.ID, val, imap.UID(uid)}.String()
			programadas = true
		}
		m.Etiquetas = []Etiqueta{e}
		r = append(r, m)
	}
	if err := rs.Err(); err != nil {
		return nil, err
	}
	if programadas {
		horas, err := c.horas(ctx)
		if err != nil {
			return nil, err
		}
		for i := range r {
			if q, ok := horas[r[i].ref]; ok && r[i].Programada {
				r[i].Quando = &q
			}
		}
	}
	if visao == VisaoQualquer {
		return r, nil
	}
	if visao == Lixeira || visao == Spam {
		if err := c.marcadoresDeAntes(ctx, r); err != nil {
			return nil, err
		}
	}
	return slices.DeleteFunc(r, func(m Mensagem) bool {
		if visao == Lixeira || visao == Spam {
			return !slices.ContainsFunc(m.Etiquetas, func(e Etiqueta) bool { return e.Papel == visao })
		}
		return !slices.ContainsFunc(m.Etiquetas, func(e Etiqueta) bool { return e.Papel != Lixeira && e.Papel != Spam })
	}), nil
}

// marcadoresDeAntes acrescenta, no que está na lixeira ou no spam, os marcadores que a
// mensagem tinha.
func (c *Conta) marcadoresDeAntes(ctx context.Context, ms []Mensagem) error {
	por := map[int64]*Mensagem{}
	args := []any{c.ID}
	for i := range ms {
		por[ms[i].ID] = &ms[i]
		args = append(args, ms[i].ID)
	}
	if len(por) == 0 {
		return nil
	}
	rs, err := c.g.BD.QueryContext(ctx, `SELECT l.mensagem_id, p.id, p.caminho, p.papel, p.cor FROM lembradas l JOIN pastas p ON p.id = l.pasta_id
		WHERE p.conta_id = ? AND p.papel = 'marcador' AND l.mensagem_id IN (`+banco.Marcas(len(por), 0)+`) ORDER BY p.caminho`, args...)
	if err != nil {
		return err
	}
	defer rs.Close()
	for rs.Next() {
		var id int64
		var e Etiqueta
		if err := rs.Scan(&id, &e.ID, &e.Nome, &e.Papel, &e.Cor); err != nil {
			return err
		}
		m := por[id]
		if !slices.ContainsFunc(m.Etiquetas, func(y Etiqueta) bool { return y.ID == e.ID }) {
			m.Etiquetas = append(m.Etiquetas, e)
		}
	}
	return rs.Err()
}

// Conversa devolve as mensagens de uma conversa (ou uma só, com individual).
func (c *Conta) Conversa(ctx context.Context, id int64, individual bool, visao string) ([]Mensagem, error) {
	ms, err := c.mensagensDe(ctx, []int64{id}, individual, visao)
	if err == nil && len(ms) == 0 {
		return nil, fmt.Errorf("%w", ErrNaoAchada)
	}
	return ms, err
}

const ErrNaoAchada = ErrPedido("esta conversa não existe mais")
