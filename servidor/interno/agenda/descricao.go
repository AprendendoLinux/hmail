package agenda

import (
	"regexp"
	"strings"
	"unicode"

	"github.com/emersion/go-ical"
	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"

	"hmail/interno/correio"
)

// A descrição vai em texto no DESCRIPTION, que todo programa lê, e com a formatação no X-ALT-DESC, como o Outlook faz.
const propHTML = "X-ALT-DESC"

// Quem organiza pode não querer que um convidado veja os outros. O mailcow copia o evento
// inteiro, com a marca, para a agenda dos colegas: ali quem esconde a lista é o Hmail.
const propEsconde = "X-HMAIL-ESCONDER-CONVIDADOS"

var temHTML = regexp.MustCompile(`(?i)<(br|p|a|b|strong|i|em|u|ul|ol|li|div|span|html)[\s/>]`)

var trocas = map[atom.Atom]string{atom.B: "b", atom.Strong: "b", atom.I: "i", atom.Em: "i", atom.U: "u", atom.S: "s", atom.Strike: "s", atom.Ul: "ul", atom.Ol: "ol", atom.Li: "li", atom.Div: "div", atom.P: "p"}

// limparHTML deixa só a formatação que a tela oferece. Diz também se sobrou alguma, além de quebras de linha.
func limparHTML(s string) (limpo string, no *html.Node, formatado bool) {
	doc, err := html.Parse(strings.NewReader(s))
	if err != nil {
		return "", nil, false
	}
	var b strings.Builder
	var andar func(*html.Node)
	andar = func(n *html.Node) {
		filhos := func() {
			for f := n.FirstChild; f != nil; f = f.NextSibling {
				andar(f)
			}
		}
		switch n.Type {
		case html.TextNode:
			b.WriteString(html.EscapeString(n.Data))
		case html.DocumentNode:
			filhos()
		case html.ElementNode:
			switch n.DataAtom {
			case atom.Script, atom.Style, atom.Head, atom.Template, atom.Iframe, atom.Object, atom.Svg, atom.Math, atom.Noscript, atom.Textarea, atom.Title:
				return
			case atom.Br:
				b.WriteString("<br>")
				return
			case atom.A:
				for _, a := range n.Attr {
					if h := strings.TrimSpace(a.Val); a.Key == "href" && regexp.MustCompile(`(?i)^(https?://|mailto:)[^\s]+$`).MatchString(h) {
						formatado = true
						b.WriteString(`<a href="` + html.EscapeString(h) + `">`)
						filhos()
						b.WriteString("</a>")
						return
					}
				}
			}
			t := trocas[n.DataAtom]
			if t == "" {
				filhos()
				return
			}
			formatado = formatado || t != "div" && t != "p"
			b.WriteString("<" + t + ">")
			filhos()
			b.WriteString("</" + t + ">")
		}
	}
	andar(doc)
	limpo = strings.TrimSpace(b.String())
	no, err = html.Parse(strings.NewReader(limpo))
	if err != nil {
		return "", nil, false
	}
	return limpo, no, formatado
}

func soLetras(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return r
		}
		return -1
	}, s)
}

// htmlDe é a descrição formatada, ou vazio se ela for só texto. Um programa que muda o DESCRIPTION e esquece
// a outra versão deixa as duas diferentes: aí vale o texto.
func htmlDe(ps ical.Props) string {
	t := texto(ps, ical.PropDescription)
	if h := texto(ps, propHTML); h != "" {
		if limpo, no, ok := limparHTML(h); ok && soLetras(correio.TextoPuro(no)) == soLetras(t) {
			return limpo
		}
	}
	if temHTML.MatchString(t) {
		if limpo, _, ok := limparHTML(strings.ReplaceAll(t, "\n", "<br>")); ok {
			return limpo
		}
	}
	return ""
}

func (e Evento) descrever(ps ical.Props) {
	if e.DescricaoHTML != "" {
		if limpo, no, ok := limparHTML(e.DescricaoHTML); no != nil {
			porTexto(ps, ical.PropDescription, correio.TextoPuro(no))
			if ok && texto(ps, ical.PropDescription) != "" {
				if texto(ps, propHTML) != limpo {
					p := ical.NewProp(propHTML)
					p.SetText(limpo)
					p.Params = ical.Params{"FMTTYPE": {"text/html"}}
					ps.Set(p)
				}
				return
			}
		}
		ps.Del(propHTML)
		return
	}
	if texto(ps, ical.PropDescription) != strings.TrimSpace(e.Descricao) {
		ps.Del(propHTML) // a versão formatada ficaria com o texto velho
	}
	porTexto(ps, ical.PropDescription, e.Descricao)
}

// soPara tira os outros convidados da cópia de quem não pode vê-los.
func (e *Envio) soPara() {
	cal := Clonar(e.Cal)
	for _, c := range eventosDe(cal) {
		if texto(c.Props, propEsconde) == "" {
			continue
		}
		var fica []ical.Prop
		for _, a := range c.Props[ical.PropAttendee] {
			if endereco(&a) == e.Para.Email {
				fica = append(fica, a)
			}
		}
		c.Props[ical.PropAttendee] = fica
		c.Props.Del(propEsconde)
	}
	e.Cal = cal
}
