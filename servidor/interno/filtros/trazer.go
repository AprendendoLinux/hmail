package filtros

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strings"
	"time"

	"go.guido-berhoerster.org/managesieve"

	"hmail/interno/busca"
	"hmail/interno/correio"
)

// Trazer do SOGo: as regras que o Hmail sabe escrever viram regras do Hmail. O script do SOGo não é
// tocado. O Hmail anota o que trouxe e passa a incluir uma cópia dele sem essas partes. Assim, salvar
// qualquer coisa no SOGo não traz de volta o que já veio: só o que a pessoa mudar lá volta a valer.

const (
	scriptSOGo   = "sogo"
	nomeResto    = "hmail-resto" // o script do SOGo sem o que já veio
	marcaTrazido = "# hmail-trazido: "
)

type trazido struct {
	Regras    []string `json:"regras"`              // a marca de cada comando que já veio
	Filtros   []string `json:"filtros,omitempty"`   // os filtros do Hmail que nasceram deles
	Ferias    bool     `json:"ferias,omitempty"`    // a resposta automática veio de lá
	Encaminha string   `json:"encaminha,omitempty"` // e o encaminhamento, para este endereço
}

// Por que uma regra continua no SOGo.
const (
	porCondicao  = "condicao" // o critério não existe nos filtros do Hmail
	porAcao      = "acao"     // a ação não existe
	porParar     = "parar"    // depende de um filtro que interrompe os outros
	porEndereco  = "endereco" // falta confirmar o endereço
	porVarios    = "varios"   // encaminha para mais de um endereço
	porJaTem     = "ja-tem"   // o Hmail já tem um, diferente
	porHorario   = "horario"  // só responde em alguns dias ou horários
	porEspecial  = "especial" // um comando que não dá para explicar melhor
	porMuitos    = "muitos"   // passaria do limite de filtros
	notaTodas    = "todas"    // passa a valer também para o que um filtro interrompia
	notaLixeira  = "lixeira"  // apagava de vez; agora vai para a Lixeira
	notaCopia    = "copia"    // o encaminhamento segurava uma cópia na entrada
	notaTroca    = "troca"    // ocupa o lugar do texto de férias guardado no Hmail
	maxTermosDaq = 4
)

// Regra é uma regra do SOGo, como a tela mostra.
type Regra struct {
	Tipo   string        `json:"tipo"` // ferias | encaminha | filtro
	Pode   bool          `json:"pode"`
	Motivo string        `json:"motivo,omitempty"`
	Notas  []string      `json:"notas,omitempty"`
	Busca  string        `json:"busca,omitempty"`
	Acoes  *Acoes        `json:"acoes,omitempty"`
	Para   []string      `json:"para,omitempty"`
	Copia  string        `json:"copia,omitempty"`
	Ferias *FeriasDeFora `json:"ferias,omitempty"`
	Termos []string      `json:"termos,omitempty"` // o que está entre aspas, para reconhecer a que fica

	no     *busca.No
	para   bool     // termina com stop: os filtros seguintes não veem a mensagem
	marcas []string // dos comandos que formam a regra
}

// Traducao é o que o Hmail precisa saber para trazer.
type Traducao struct {
	Email       string
	Lingua      string // dos operadores de busca: "", "en" ou "de"
	Hoje        string // AAAA-MM-DD, onde a pessoa está
	Confirmados []string
	TemFerias   bool // a resposta automática do Hmail está ligada
	TextoFerias bool // há um texto guardado, que seria trocado
}

// --- O script, comando por comando -------------------------------------------

type comando struct {
	ps       []peca
	ini, fim int
}

func (c comando) marca() string {
	h := sha256.New()
	for _, p := range c.ps {
		h.Write([]byte{p.tipo})
		h.Write([]byte(p.v))
		h.Write([]byte{0})
	}
	return hex.EncodeToString(h.Sum(nil)[:10])
}

// comandos separa o nível de fora do script; if, elsif e else formam um só. Falha se algo não fecha.
func comandos(txt string) (r []comando, ok bool) {
	ps := pecas(txt)
	ini, nivel := 0, 0
	for i, p := range ps {
		switch p.tipo {
		case '{', '(', '[':
			nivel++
			continue
		case '}', ')', ']':
			nivel--
		}
		if nivel < 0 {
			return nil, false
		}
		if nivel > 0 || p.tipo != ';' && p.tipo != '}' || i+1 < len(ps) && p.tipo == '}' && (ps[i+1].palavra("elsif") || ps[i+1].palavra("else")) {
			continue
		}
		r = append(r, comando{ps[ini : i+1], ps[ini].ini, p.fim})
		ini = i + 1
	}
	return r, nivel == 0 && ini == len(ps)
}

// responde diz se o script manda mensagens a quem escreveu: o Dovecot falha se dois fizerem isso.
func responde(txt string) bool {
	return slices.ContainsFunc(pecas(txt), func(p peca) bool { return p.palavra("vacation") || p.palavra("reject") || p.palavra("ereject") })
}

// semTrazidos tira do script o que já veio. Devolve o que sobra ("" se não sobra nada que aja) e as
// marcas que ainda existem nele.
func semTrazidos(txt string, marcas []string) (resto string, vivas []string) {
	txt = linhas(txt)
	cs, ok := comandos(txt)
	if !ok {
		return txt, nil
	}
	var b strings.Builder
	age := false
	for _, c := range cs {
		if m := c.marca(); slices.Contains(marcas, m) {
			if !slices.Contains(vivas, m) {
				vivas = append(vivas, m)
			}
			continue
		}
		age = age || !c.ps[0].palavra("require") && !(len(c.ps) == 2 && c.ps[0].palavra("keep"))
		b.WriteString(txt[c.ini:c.fim] + "\n")
	}
	if !age {
		return "", vivas
	}
	return b.String(), vivas
}

// --- Condições ---------------------------------------------------------------

var errSemPar = errors.New("sieve")

type leitorTeste struct {
	ps []peca
	i  int
}

func (l *leitorTeste) ve() peca {
	if l.i < len(l.ps) {
		return l.ps[l.i]
	}
	return peca{}
}

func (l *leitorTeste) pega() peca { p := l.ve(); l.i++; return p }

func (l *leitorTeste) teste() (*busca.No, error) {
	p := l.pega()
	if p.tipo != 'i' {
		return nil, errSemPar
	}
	switch p.v {
	case "not":
		n, err := l.teste()
		if err != nil {
			return nil, err
		}
		return &busca.No{Tipo: busca.Nao, Filhos: []*busca.No{n}}, nil
	case "allof", "anyof":
		if l.pega().tipo != '(' {
			return nil, errSemPar
		}
		var fs []*busca.No
		for {
			n, err := l.teste()
			if err != nil {
				return nil, err
			}
			fs = append(fs, n)
			if s := l.pega(); s.tipo == ')' {
				break
			} else if s.tipo != ',' {
				return nil, errSemPar
			}
		}
		if len(fs) == 1 {
			return fs[0], nil
		}
		t := busca.E
		if p.v == "anyof" {
			t = busca.Ou
		}
		return &busca.No{Tipo: t, Filhos: fs}, nil
	case "size":
		op, v := l.pega(), l.pega()
		if _, ok := busca.Tamanho(v.v); !ok || v.tipo != 'i' || op.v != ":over" && op.v != ":under" {
			return nil, errSemPar
		}
		return &busca.No{Tipo: busca.Folha, Campo: map[string]string{":over": "maior", ":under": "menor"}[op.v], Valor: strings.ToUpper(v.v)}, nil
	case "header", "address":
		op := ""
		for l.ve().tipo == 't' {
			if t := l.pega(); t.v == ":is" || t.v == ":contains" || t.v == ":matches" {
				op = t.v
			} else {
				return nil, errSemPar
			}
		}
		campos, ok1 := l.textos()
		vs, ok2 := l.textos()
		if !ok1 || !ok2 || len(vs) != 1 {
			return nil, errSemPar
		}
		return criterio(op, campos, vs[0])
	}
	return nil, errSemPar
}

// textos lê "a" ou ["a", "b"].
func (l *leitorTeste) textos() (r []string, ok bool) {
	p := l.pega()
	if p.tipo == 's' {
		return []string{p.v}, true
	}
	if p.tipo != '[' {
		return nil, false
	}
	for {
		if p = l.pega(); p.tipo != 's' {
			return nil, false
		}
		r = append(r, p.v)
		if p = l.pega(); p.tipo == ']' {
			return r, true
		} else if p.tipo != ',' {
			return nil, false
		}
	}
}

var campoDoCabecalho = map[string]string{"subject": "assunto", "from": "de", "to": "para", "cc": "cc", "to,cc": "para", "cc,to": "para", "bcc": "cco", "list-id": "lista"}

// criterio traduz uma comparação. "É igual" só serve para endereços: nos textos, o Hmail procura um
// trecho, e um filtro que pega mais do que pegava poderia esconder mensagens.
func criterio(op string, campos []string, v string) (*busca.No, error) {
	c := campoDoCabecalho[strings.ToLower(strings.Join(campos, ","))]
	pessoa := c != "" && c != "assunto" && c != "lista"
	if op == ":matches" {
		dentro, ok := strings.CutPrefix(v, "*")
		if s, final := strings.CutSuffix(dentro, "*"); final {
			dentro = s
		} else if !pessoa || !strings.HasPrefix(dentro, "@") {
			ok = false
		}
		if !ok || strings.ContainsAny(dentro, `*?\`) {
			return nil, errSemPar
		}
		v, op = dentro, ":contains"
	}
	switch strings.ToLower(v) {
	case "me", "eu", "mim", "ich", "mir", "mich":
		if pessoa {
			return nil, errSemPar // no Hmail, isso é o endereço da própria pessoa
		}
	}
	if c == "" || op == ":is" && (!pessoa || !busca.Endereco(v)) || op != ":is" && op != ":contains" || strings.ContainsAny(v, "\"“”\n") || strings.TrimSpace(v) == "" {
		return nil, errSemPar
	}
	return &busca.No{Tipo: busca.Folha, Campo: c, Valor: v}, nil
}

var operadores = map[string]map[string]string{
	"":   {"de": "de", "para": "para", "cc": "cc", "cco": "cco", "assunto": "assunto", "lista": "lista", "maior": "maior", "menor": "menor"},
	"en": {"de": "from", "para": "to", "cc": "cc", "cco": "bcc", "assunto": "subject", "lista": "list", "maior": "larger", "menor": "smaller"},
	"de": {"de": "von", "para": "an", "cc": "cc", "cco": "bcc", "assunto": "betreff", "lista": "liste", "maior": "größer", "menor": "kleiner"},
}

func escrever(n *busca.No, ops map[string]string, dentro bool) string {
	switch n.Tipo {
	case busca.Nao:
		return "-" + escrever(n.Filhos[0], ops, true)
	case busca.E, busca.Ou:
		ps := make([]string, len(n.Filhos))
		for i, f := range n.Filhos {
			ps[i] = escrever(f, ops, true)
		}
		s := strings.Join(ps, map[bool]string{true: " OR ", false: " "}[n.Tipo == busca.Ou])
		if dentro {
			s = "(" + s + ")"
		}
		return s
	}
	v := n.Valor
	if strings.ContainsAny(v, " \t(){}:|-+") || slices.Contains([]string{"OR", "OU", "ODER", "AND"}, v) {
		v = `"` + v + `"`
	}
	return ops[n.Campo] + ":" + v
}

// arrumar junta E dentro de E e Ou dentro de Ou, como a leitura da busca faria.
func arrumar(n *busca.No) *busca.No {
	r := &busca.No{Tipo: n.Tipo, Campo: n.Campo, Valor: strings.Join(strings.Fields(n.Valor), " ")}
	for _, f := range n.Filhos {
		r.Filhos = append(r.Filhos, arrumar(f))
	}
	return r
}

// porEscrito devolve a busca só se, lida de volta, ela disser exatamente a mesma coisa.
func porEscrito(n *busca.No, t Traducao) (string, bool) {
	ops := operadores[t.Lingua]
	if ops == nil {
		ops = operadores[""]
	}
	n = arrumar(n)
	q := escrever(n, ops, false)
	return q, reflect.DeepEqual(busca.Ler(q), n) && ConferirBusca(q, t.Email) == nil
}

// --- Regras ------------------------------------------------------------------

// fica: a regra continua no SOGo. Vale o primeiro motivo, menos o do endereço, que a pessoa resolveria à toa.
func (r *Regra) fica(motivo string) {
	if r.Motivo == "" || r.Motivo == porEndereco {
		r.Motivo = motivo
	}
	r.Pode, r.Notas = false, nil
}

// lerAcoes traduz o que está entre as chaves de um filtro.
func (r *Regra) lerAcoes(ps []peca, t Traducao) {
	a, mantem, sai, lixo := &Acoes{}, false, false, false
	r.Acoes = a
	for len(ps) > 0 {
		f := slices.IndexFunc(ps, func(p peca) bool { return p.tipo == ';' })
		if f < 1 {
			r.fica(porAcao)
			return
		}
		cmd, args := ps[0].v, ps[1:f]
		ps = ps[f+1:]
		copia := false
		var vs []string
		for _, p := range args {
			switch {
			case p.tipo == 't' && p.v == ":copy":
				copia = true
			case p.tipo == 't' && p.v != ":create":
				cmd = ""
			case p.tipo == 's':
				vs = append(vs, p.v)
			}
		}
		switch {
		case cmd == "stop" && len(args) == 0:
			r.para = true
			if len(ps) > 0 {
				r.fica(porAcao)
			}
		case cmd == "keep" && len(args) == 0:
			mantem = true
		case cmd == "discard" && len(args) == 0:
			sai, lixo = true, true
		case cmd == "addflag" && len(vs) > 0:
			for _, v := range vs {
				switch strings.ToLower(v) {
				case `\seen`:
					a.Lida = true
				case `\flagged`:
					a.Estrela = true
				default:
					r.fica(porAcao)
				}
			}
		case cmd == "redirect" && len(vs) == 1 && a.Encaminhar == "":
			a.Encaminhar, sai = vs[0], sai || !copia
			if conferirDestino(&a.Encaminhar, t.Email) != nil {
				r.fica(porAcao)
			} else if !slices.Contains(t.Confirmados, a.Encaminhar) {
				r.fica(porEndereco)
			}
		case cmd == "fileinto" && len(vs) == 1:
			switch v := vs[0]; {
			case strings.EqualFold(v, "INBOX"):
				mantem = true
			case v == "Trash" && !copia:
				a.Excluir, sai = true, true
			case v == "Archive" && !copia:
				a.Arquivar, sai = true, true
			case a.Marcador != "" || slices.Contains([]string{"Trash", "Archive", "Junk", "Sent", "Drafts", correio.PastaProgramados}, v) || strings.ContainsAny(v, `%*\`):
				r.fica(porAcao)
			default:
				a.Marcador, sai = v, sai || !copia
			}
		default:
			r.fica(porAcao)
		}
	}
	if sai && !mantem {
		if a.Marcador != "" {
			a.Arquivar = true
		} else if !a.Arquivar {
			a.Excluir = true
		}
	}
	if a.Excluir && (mantem || a.Marcador != "" || a.Arquivar) || a.Arquivar && mantem {
		r.fica(porAcao)
	}
	if lixo && r.Pode {
		r.Notas = append(r.Notas, notaLixeira)
	}
}

// soDeFerias diz se a condição tem só o que o SOGo põe em volta da resposta automática: datas e a
// exceção das listas, que o Hmail também respeita.
func soDeFerias(ps []peca) bool {
	for i, p := range ps {
		if p.tipo != 'i' {
			continue
		}
		switch p.v {
		case "allof", "not", "exists", "currentdate":
		case "header":
			f := i + 1
			for f < len(ps) && ps[f].tipo != 'i' {
				f++
			}
			if !slices.ContainsFunc(ps[i:f], func(x peca) bool { return x.tipo == 's' && (x.v == "Precedence" || x.v == "Multiple recipients of*") }) {
				return false
			}
		default:
			return false
		}
	}
	return true
}

// regrasDe entende o script do SOGo. A ordem é a do script.
func regrasDe(txt string, t Traducao, geral *Encaminhamento, livres int) []*Regra {
	cs, ok := comandos(linhas(txt))
	if !ok {
		return nil
	}
	var rs []*Regra
	var desvio *Regra
	termos := func(ps []peca) (r []string) {
		for i, p := range ps {
			// Nome de cabeçalho é seguido pelo valor; e o que vem depois de :zone e afins não diz nada à pessoa.
			if p.tipo != 's' || len(r) == maxTermosDaq || slices.Contains(r, p.v) || strings.HasPrefix(p.v, `\`) || campoDoCabecalho[strings.ToLower(p.v)] != "" ||
				i+1 < len(ps) && (ps[i+1].tipo == 's' || ps[i+1].tipo == '[') || i > 0 && slices.Contains([]string{":comparator", ":value", ":count", ":zone"}, ps[i-1].v) {
				continue
			}
			r = append(r, string([]rune(p.v)[:min(80, len([]rune(p.v)))]))
		}
		return
	}
	for _, c := range cs {
		r := &Regra{Tipo: "filtro", Pode: true, marcas: []string{c.marca()}}
		abre := slices.IndexFunc(c.ps, func(p peca) bool { return p.tipo == '{' })
		switch p := c.ps[0]; {
		case p.palavra("require"):
			continue
		case slices.ContainsFunc(c.ps, func(x peca) bool { return x.palavra("vacation") }):
			r.Tipo, r.Ferias = "ferias", feriasDe(linhas(txt)[c.ini:c.fim])
			if r.Ferias == nil || r.Ferias.Fim != "" && r.Ferias.Fim < t.Hoje {
				continue // desligada ou vencida: não responde mais a ninguém
			}
			r.Ferias.SOGo = true
			corpo := c.ps
			if abre >= 0 {
				corpo = c.ps[abre+1 : len(c.ps)-1]
			}
			fim := slices.IndexFunc(corpo, func(x peca) bool { return x.tipo == ';' })
			switch {
			case r.Ferias.Parcial:
				r.fica(porHorario)
			case t.TemFerias:
				r.fica(porJaTem)
			case abre >= 0 && (!p.palavra("if") || !soDeFerias(c.ps[1:abre])) || !corpo[0].palavra("vacation") || fim != len(corpo)-1 || r.Ferias.Texto == "":
				r.fica(porEspecial)
			case t.TextoFerias:
				r.Notas = append(r.Notas, notaTroca)
			}
		case p.palavra("redirect") && len(c.ps) == 3 && c.ps[1].tipo == 's':
			if desvio != nil {
				desvio.marcas = append(desvio.marcas, r.marcas...)
			} else {
				desvio, r.Tipo, r.Copia = r, "encaminha", "excluir"
				rs = append(rs, r)
			}
			if e := strings.ToLower(c.ps[1].v); !slices.Contains(desvio.Para, e) {
				desvio.Para = append(desvio.Para, e)
			}
			continue
		case p.palavra("keep") && len(c.ps) == 2:
			if desvio != nil {
				desvio.Copia, desvio.marcas = "manter", append(desvio.marcas, r.marcas...)
			}
			continue
		case p.palavra("if") && abre > 0 && !slices.ContainsFunc(c.ps[abre+1:], func(x peca) bool { return x.tipo == '{' }):
			r.lerAcoes(c.ps[abre+1:len(c.ps)-1], t)
			l := &leitorTeste{ps: c.ps[1:abre]}
			n, err := l.teste()
			if err != nil || l.i != len(l.ps) {
				r.fica(porCondicao)
			} else if r.no = n; r.Pode {
				if r.Busca, ok = porEscrito(n, t); !ok {
					r.fica(porCondicao)
				}
			}
			r.Termos = termos(c.ps[1:])
		default:
			r.fica(porEspecial)
			r.Termos = termos(c.ps)
		}
		rs = append(rs, r)
	}
	if desvio != nil {
		switch {
		case len(desvio.Para) > 1:
			desvio.fica(porVarios)
		case conferirDestino(&desvio.Para[0], t.Email) != nil:
			desvio.fica(porEspecial)
		case geral != nil && geral.Para != desvio.Para[0]:
			desvio.fica(porJaTem)
		case !slices.Contains(t.Confirmados, desvio.Para[0]):
			desvio.fica(porEndereco)
		}
	}
	if desvio != nil && desvio.Copia == "manter" {
		// O "manter cópia" do SOGo vale até para o que um filtro tirou da entrada sem interromper os outros.
		for _, r := range rs {
			if r.Tipo == "filtro" && r.Pode && !r.para && (r.Acoes.Arquivar || r.Acoes.Excluir) {
				if r.Notas = nil; desvio.Pode {
					r.Notas = []string{notaCopia}
				}
			}
		}
	}
	rs = ordenar(rs, t)
	n := 0
	for _, r := range rs {
		if r.Tipo == "filtro" && r.Pode && *r.Acoes != (Acoes{}) {
			if n++; n > livres {
				r.fica(porMuitos)
				return ordenar(rs, t)
			}
		}
	}
	return rs
}

// ordenar cuida do stop, que no Hmail não existe. Os filtros seguintes ganham um "menos estas", e
// quem vem depois de um stop que ficou no SOGo fica também, para a mensagem não mudar de destino.
func ordenar(rs []*Regra, t Traducao) []*Regra {
	for mudou := true; mudou; {
		mudou = false
		ultima, parou := -1, false
		for i, r := range rs {
			if !r.Pode {
				ultima = i
			}
		}
		var antes []*busca.No
		for i, r := range rs {
			if r.Pode && (parou || r.para && i < ultima) {
				r.fica(porParar)
				mudou = true
				break
			}
			if !r.Pode {
				parou = parou || r.para
				continue
			}
			if r.Tipo != "filtro" {
				if len(antes) > 0 && !slices.Contains(r.Notas, notaTodas) {
					r.Notas = append(r.Notas, notaTodas)
				}
				continue
			}
			if len(antes) > 0 && *r.Acoes != (Acoes{}) {
				fs := []*busca.No{r.no}
				if r.no.Tipo == busca.E {
					fs = slices.Clone(r.no.Filhos)
				}
				for _, n := range antes {
					fs = append(fs, &busca.No{Tipo: busca.Nao, Filhos: []*busca.No{n}})
				}
				q, ok := porEscrito(&busca.No{Tipo: busca.E, Filhos: fs}, t)
				if !ok {
					r.fica(porParar)
					mudou = true
					break
				}
				r.Busca = q
			}
			if r.para {
				antes = append(antes, r.no)
			}
		}
	}
	return rs
}

// --- No servidor -------------------------------------------------------------

func lerTrazido(txt string) *trazido {
	for l := range strings.Lines(txt) {
		if j, ok := strings.CutPrefix(l, marcaTrazido); ok {
			var x trazido
			if json.Unmarshal([]byte(j), &x) == nil && len(x.Regras) > 0 {
				return &x
			}
		}
	}
	return nil
}

// LerDoSOGo mostra as regras do SOGo que ainda valem e diz se alguma já veio.
func (s *Servico) LerDoSOGo(email, senha string, t Traducao) (rs []*Regra, veio bool, err error) {
	t.Email = email
	err = s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err != nil || e.inclui != scriptSOGo {
			return err
		}
		veio = e.trazido != nil
		txt, err := outroScript(c, e)
		rs = regrasDe(txt, t, e.encaminha, maxFiltros-len(e.filtros))
		return err
	})
	return
}

// Trazer passa para o Hmail tudo o que dá. montar prepara a resposta automática, e preparar é chamada
// com os marcadores que os filtros vão usar, antes de gravar.
func (s *Servico) Trazer(email, senha string, t Traducao, montar func(correio.Ferias) (Ausencia, error), preparar func(marcadores []string) error) (f *correio.Ferias, x *Encaminhamento, err error) {
	t.Email = email
	err = s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err != nil {
			return err
		}
		nada := ErrPedido("não há nada no SOGo para trazer")
		if e.inclui != scriptSOGo {
			return nada
		}
		txt, err := outroScript(c, e)
		if err != nil {
			return err
		}
		v := e.trazido
		if v == nil {
			v = &trazido{}
		}
		veio, marcadores := false, []string{}
		for _, r := range regrasDe(txt, t, e.encaminha, maxFiltros-len(e.filtros)) {
			if !r.Pode {
				continue
			}
			veio = true
			v.Regras = append(v.Regras, r.marcas...)
			switch r.Tipo {
			case "filtro":
				if *r.Acoes == (Acoes{}) {
					continue // só interrompia os outros: virou o "menos estas" deles
				}
				b := make([]byte, 6)
				rand.Read(b)
				n := Filtro{ID: hex.EncodeToString(b), Busca: r.Busca, Acoes: *r.Acoes}
				if err := validar(&n, email); err != nil {
					return err
				}
				e.filtros, v.Filtros = append(e.filtros, n), append(v.Filtros, n.ID)
				if m := r.Acoes.Marcador; m != "" && !slices.Contains(marcadores, m) {
					marcadores = append(marcadores, m)
				}
			case "encaminha":
				if e.encaminha == nil {
					e.encaminha = &Encaminhamento{Para: r.Para[0], Copia: r.Copia, SemSpam: true, Desde: time.Now().UTC().Truncate(time.Second)}
					x, v.Encaminha = e.encaminha, r.Para[0]
				}
			case "ferias":
				f = &correio.Ferias{Ativa: true, Inicio: r.Ferias.Inicio, Fim: r.Ferias.Fim, Assunto: strings.Join(strings.Fields(r.Ferias.Assunto), " "), Texto: r.Ferias.Texto, Simples: true}
				if f.Inicio == "" {
					f.Inicio = t.Hoje
				}
				a, err := montar(*f)
				if err != nil {
					return err
				}
				slices.Sort(a.Contatos)
				a.Contatos = slices.Compact(a.Contatos)
				if e.ferias, err = a.bloco(); err != nil {
					return err
				}
				*f, v.Ferias = a.Ferias, true
			}
		}
		if !veio {
			return nada
		}
		if err := preparar(marcadores); err != nil {
			return err
		}
		e.trazido = v
		return gravarEstado(c, e, email)
	})
	if err != nil {
		return nil, nil, err
	}
	return
}

// Devolver desfaz o Trazer: tira do Hmail o que veio do SOGo, e as regras de lá voltam a valer.
func (s *Servico) Devolver(email, senha string) (ferias, encaminha bool, err error) {
	err = s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err != nil {
			return err
		}
		v := e.trazido
		if v == nil {
			return ErrPedido("não há nada para devolver ao SOGo")
		}
		e.filtros = slices.DeleteFunc(e.filtros, func(f Filtro) bool { return slices.Contains(v.Filtros, f.ID) })
		if v.Ferias && e.ferias != "" {
			e.ferias, ferias = "", true
		}
		if e.encaminha != nil && e.encaminha.Para == v.Encaminha {
			e.encaminha, encaminha = nil, true
		}
		e.trazido = nil
		return gravarEstado(c, e, email)
	})
	return
}
