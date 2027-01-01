// Pacote notas guarda as notas e as listas de cada pessoa. O mailcow não tem onde guardá-las:
// elas ficam no banco do Hmail.
package notas

import (
	"slices"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"

	"hmail/interno/correio"
)

// Item é uma linha de uma lista. Recuo diz que ele fica dentro do de cima.
type Item struct {
	ID    string `json:"id"`
	Texto string `json:"texto"`
	Feito bool   `json:"feito"`
	Recuo bool   `json:"recuo"`
}

var marcas = map[atom.Atom]string{atom.B: "b", atom.Strong: "b", atom.I: "i", atom.Em: "i", atom.U: "u", atom.S: "s", atom.Strike: "s", atom.H1: "h1", atom.H2: "h2", atom.Div: "div", atom.P: "div", atom.Li: "div", atom.Tr: "div"}

// Limpar deixa só a formatação que as notas têm. O que volta pode ir direto para a tela. Falha se houver
// marcas demais umas dentro das outras.
func Limpar(s string) (string, error) {
	doc, err := html.Parse(strings.NewReader(s))
	if err != nil {
		return "", correio.ErrPedido("a formatação desta nota é complicada demais")
	}
	var b strings.Builder
	var andar func(*html.Node, int)
	andar = func(n *html.Node, fundo int) {
		t := ""
		switch n.Type {
		case html.TextNode:
			b.WriteString(html.EscapeString(n.Data))
			return
		case html.ElementNode:
			switch n.DataAtom {
			case atom.Script, atom.Style, atom.Head, atom.Template, atom.Iframe, atom.Object, atom.Svg, atom.Math, atom.Noscript, atom.Textarea, atom.Title, atom.Select:
				return
			case atom.Br:
				b.WriteString("<br>")
				return
			}
			if fundo < 60 {
				t = marcas[n.DataAtom]
			}
		}
		if t != "" {
			b.WriteString("<" + t + ">")
		}
		for f := n.FirstChild; f != nil; f = f.NextSibling {
			andar(f, fundo+1)
		}
		if t != "" {
			b.WriteString("</" + t + ">")
		}
	}
	andar(doc, 0)
	return strings.TrimSpace(b.String()), nil
}

// Puro é o texto de uma nota sem a formatação.
func Puro(s string) string {
	n, err := html.Parse(strings.NewReader(s))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(correio.TextoPuro(n))
}

// emTexto é a nota inteira num arquivo de texto.
func emTexto(titulo, texto string, lista bool, itens []Item) string {
	var b strings.Builder
	if titulo != "" {
		b.WriteString(titulo + "\n\n")
	}
	if !lista {
		b.WriteString(Puro(texto))
		return strings.TrimSpace(b.String())
	}
	for _, i := range itens {
		if i.Recuo {
			b.WriteString("    ")
		}
		if i.Feito {
			b.WriteString("[x] ")
		} else {
			b.WriteString("[ ] ")
		}
		b.WriteString(i.Texto + "\n")
	}
	return strings.TrimRight(b.String(), "\n")
}

// juntar leva para a lista de agora o que mudou entre a lista que a tela tinha (base) e a que ela manda
// (minha). Duas pessoas marcando itens da mesma lista não desfazem o que a outra fez.
func juntar(base, minha, agora []Item) []Item {
	por := func(xs []Item) map[string]Item {
		m := make(map[string]Item, len(xs))
		for _, x := range xs {
			m[x.ID] = x
		}
		return m
	}
	b, a, m := por(base), por(agora), por(minha)
	r := make([]Item, 0, len(minha))
	for _, x := range minha {
		antes, tinha := b[x.ID]
		outro, tem := a[x.ID]
		switch {
		case !tinha: // é novo
		case !tem:
			if x.Texto == antes.Texto {
				continue // alguém apagou, e aqui ninguém mexeu
			}
		default:
			if x.Texto == antes.Texto {
				x.Texto = outro.Texto
			}
			if x.Feito == antes.Feito {
				x.Feito = outro.Feito
			}
			if x.Recuo == antes.Recuo {
				x.Recuo = outro.Recuo
			}
		}
		r = append(r, x)
	}
	// O que outra pessoa pôs entra depois do item que o antecede lá.
	for i, x := range agora {
		if antes, tinha := b[x.ID]; tinha && x.Texto == antes.Texto {
			continue // ou está em minha, ou foi apagado aqui
		}
		if _, tem := m[x.ID]; tem {
			continue
		}
		onde := 0
		for k := i - 1; k >= 0; k-- {
			if p := slices.IndexFunc(r, func(y Item) bool { return y.ID == agora[k].ID }); p >= 0 {
				onde = p + 1
				break
			}
		}
		r = slices.Insert(r, onde, x)
	}
	return r
}
