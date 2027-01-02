package filtros

import (
	"slices"
	"strings"
	"time"

	"go.guido-berhoerster.org/managesieve"
)

// FeriasDeFora é a resposta automática que outro programa deixou ligada no script que o Hmail inclui.
// É só para mostrar: quem muda é o próprio programa, que regravaria o script por cima.
type FeriasDeFora struct {
	SOGo    bool   `json:"sogo"`
	Inicio  string `json:"inicio"`  // AAAA-MM-DD, ou vazio
	Fim     string `json:"fim"`     // o último dia em que responde
	Parcial bool   `json:"parcial"` // só em alguns dias da semana ou horários
	Assunto string `json:"assunto"`
	Texto   string `json:"texto"`
}

const maxTextoDeFora = 20000

// peca é um pedaço de um script Sieve (RFC 5228).
type peca struct {
	tipo     byte // 't' :etiqueta, 'i' palavra ou número, 's' texto; nos sinais, o próprio caractere
	v        string
	ini, fim int // onde está no script
}

func (p peca) palavra(v string) bool { return p.tipo == 'i' && p.v == v }

func letraSieve(c byte) bool {
	return c == '_' || c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z'
}

func linhas(s string) string { return strings.ReplaceAll(s, "\r\n", "\n") }

// pecas separa o script, sem os comentários. O que está entre aspas ou em text: nunca vira comando.
func pecas(s string) (r []peca) {
	s = linhas(s)
	for i := 0; i < len(s); {
		ini := i
		junta := func(tipo byte, v string) { r = append(r, peca{tipo, v, ini, min(i, len(s))}) }
		switch c := s[i]; {
		case c == '#':
			n := strings.IndexByte(s[i:], '\n')
			if n < 0 {
				return
			}
			i += n
		case strings.HasPrefix(s[i:], "/*"):
			n := strings.Index(s[i+2:], "*/")
			if n < 0 {
				return
			}
			i += n + 4
		case c == '"':
			var b strings.Builder
			for i++; i < len(s) && s[i] != '"'; i++ {
				if s[i] == '\\' && i+1 < len(s) {
					i++
				}
				b.WriteByte(s[i])
			}
			i++
			junta('s', b.String())
		case letraSieve(c) || c == ':' && i+1 < len(s) && letraSieve(s[i+1]):
			f := i + 1
			for f < len(s) && letraSieve(s[f]) {
				f++
			}
			v := strings.ToLower(s[i:f])
			i = f
			if v == "text" && i < len(s) && s[i] == ':' {
				n := strings.IndexByte(s[i:], '\n')
				if n < 0 {
					return
				}
				i += n + 1
				var ls []string
				for i < len(s) {
					l, _, _ := strings.Cut(s[i:], "\n")
					i = min(len(s), i+len(l)+1)
					if l == "." {
						break
					}
					if strings.HasPrefix(l, "..") {
						l = l[1:]
					}
					ls = append(ls, l)
				}
				junta('s', strings.Join(ls, "\n"))
			} else if c == ':' {
				junta('t', v)
			} else {
				junta('i', v)
			}
		default:
			i++
			if !strings.ContainsRune(" \t\n\r", rune(c)) {
				junta(c, string(c))
			}
		}
	}
	return
}

// periodo junta ao que já se sabe o que a condição de um "if" diz sobre datas. Devolve false se ela nunca vale.
func (f *FeriasDeFora) periodo(ps []peca) bool {
	for i, p := range ps {
		nega := i > 0 && ps[i-1].palavra("not")
		switch {
		case p.palavra("false") && !nega:
			return false
		case p.tipo == 's' && (p.v == "weekday" || p.v == "time"):
			f.Parcial = true
		case p.palavra("currentdate") && !nega:
			op, ss := "", []string{}
			for j := i + 1; j < len(ps) && ps[j].tipo != ',' && ps[j].tipo != ')' && ps[j].tipo != 'i' && ps[j].tipo != '['; j++ {
				if ps[j].tipo != 's' {
					continue
				}
				switch ps[j-1].v {
				case ":value":
					op = ps[j].v
				case ":zone", ":comparator":
				default:
					ss = append(ss, ps[j].v)
				}
			}
			if len(ss) != 2 || ss[0] != "date" && ss[0] != "iso8601" || len(ss[1]) < len(time.DateOnly) {
				continue
			}
			d, err := time.Parse(time.DateOnly, ss[1][:len(time.DateOnly)])
			if err != nil {
				continue
			}
			if ss[0] == "date" && op == "gt" {
				d = d.AddDate(0, 0, 1)
			}
			if ss[0] == "date" && op == "lt" {
				d = d.AddDate(0, 0, -1)
			}
			dia := d.Format(time.DateOnly)
			if op == "ge" || op == "gt" || op == "" {
				f.Inicio = max(f.Inicio, dia)
			}
			if op == "le" || op == "lt" || op == "" {
				if f.Fim == "" || dia < f.Fim {
					f.Fim = dia
				}
			}
		}
	}
	return true
}

// feriasDe acha a resposta automática de um script, ou nil. Com mais de uma, fica a primeira que pode valer.
func feriasDe(txt string) *FeriasDeFora {
	ps := pecas(txt)
	type nivel struct {
		f    FeriasDeFora
		vale bool
	}
	pilha := []nivel{{vale: true}}
	for i := 0; i < len(ps); i++ {
		topo := pilha[len(pilha)-1]
		switch p := ps[i]; {
		case p.palavra("if") || p.palavra("elsif") || p.palavra("else"):
			f := i + 1
			for f < len(ps) && ps[f].tipo != '{' {
				f++
			}
			vale := topo.f.periodo(ps[i+1 : f])
			pilha = append(pilha, nivel{topo.f, vale && topo.vale})
			i = f
		case p.tipo == '}' && len(pilha) > 1:
			pilha = pilha[:len(pilha)-1]
		case p.palavra("vacation") && topo.vale:
			r, mime := topo.f, false
			for i++; i < len(ps) && ps[i].tipo != ';'; i++ {
				switch antes := ps[i-1]; {
				case ps[i].v == ":mime" && ps[i].tipo == 't':
					mime = true
				case ps[i].tipo != 's':
				case antes.v == ":subject" && antes.tipo == 't':
					r.Assunto = ps[i].v
				case antes.tipo == 't' && antes.v != ":mime" || antes.tipo == '[' || antes.tipo == ',':
				default:
					r.Texto = strings.TrimSpace(ps[i].v)
				}
			}
			if mime {
				r.Texto = ""
			}
			if t := []rune(r.Texto); len(t) > maxTextoDeFora {
				r.Texto = string(t[:maxTextoDeFora]) + "…"
			}
			return &r
		}
	}
	return nil
}

// outroScript lê o script de outro programa que continua valendo junto com o do Hmail, sem o que já veio dele.
func outroScript(c *managesieve.Client, e *estado) (string, error) {
	if e.inclui == "" {
		return "", nil
	}
	nomes, _, err := c.ListScripts()
	if err != nil || !slices.Contains(nomes, e.inclui) {
		return "", err
	}
	txt, err := c.GetScript(e.inclui)
	if e.trazido != nil && err == nil {
		txt, _ = semTrazidos(txt, e.trazido.Regras)
	}
	return txt, err
}

// LerFeriasDeFora devolve a resposta automática feita em outro programa, ou nil.
func (s *Servico) LerFeriasDeFora(email, senha string) (r *FeriasDeFora, err error) {
	err = s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err != nil {
			return err
		}
		txt, err := outroScript(c, e)
		if r = feriasDe(txt); r != nil {
			r.SOGo = e.inclui == "sogo"
		}
		return err
	})
	return
}
