// Pacote busca entende a linguagem de pesquisa do Hmail, em português, inglês ou alemão:
//
//	from:julio assunto:(orçamento OR proposta) -rascunho tem:anexo maior:5M depois:2026/12/01
//
// A mesma árvore vira consulta ao índice (pacote correio) e regra Sieve (pacote filtros).
package busca

import (
	"strings"
	"unicode"
)

type Tipo int

const (
	E Tipo = iota
	Ou
	Nao
	Folha
)

// No é um nó da árvore. Folha com Campo vazio é texto livre.
type No struct {
	Tipo   Tipo
	Filhos []*No
	Campo  string
	Valor  string
}

const (
	maxFolhas = 60
	maxNivel  = 25
)

var campos = map[string]string{
	"from": "de", "de": "de", "to": "para", "para": "para", "cc": "cc", "bcc": "cco", "cco": "cco",
	"subject": "assunto", "assunto": "assunto", "has": "tem", "tem": "tem", "filename": "arquivo", "arquivo": "arquivo",
	"label": "marcador", "marcador": "marcador", "in": "em", "em": "em", "is": "esta", "é": "esta", "está": "esta", "esta": "esta",
	"after": "depois", "newer": "depois", "depois": "depois", "before": "antes", "older": "antes", "antes": "antes",
	"older_than": "mais_antigo", "mais_antigo_que": "mais_antigo", "mais_novo_que": "mais_novo", "newer_than": "mais_novo", "larger": "maior", "maior": "maior", "size": "maior", "smaller": "menor", "menor": "menor",
	"list": "lista", "lista": "lista", "liste": "lista",
	"von": "de", "an": "para", "betreff": "assunto", "hat": "tem", "dateiname": "arquivo", "ist": "esta", "nach": "depois", "vor": "antes",
	"älter_als": "mais_antigo", "aelter_als": "mais_antigo", "neuer_als": "mais_novo", "größer": "maior", "grösser": "maior", "groesser": "maior", "kleiner": "menor",
}

type leitor struct {
	r      []rune
	i      int
	folhas int
}

// Ler nunca falha: o que não for operador conhecido é texto.
func Ler(s string) *No {
	l := &leitor{r: []rune(s)}
	var partes []*No
	for l.i < len(l.r) {
		if n := l.lista("", 0, 0); n != nil {
			partes = append(partes, n)
		}
		l.i++ // parêntese de fechamento sobrando
	}
	return juntar(E, partes)
}

func juntar(t Tipo, f []*No) *No {
	switch len(f) {
	case 0:
		return nil
	case 1:
		return f[0]
	}
	return &No{Tipo: t, Filhos: f}
}

func (l *leitor) pular() {
	for l.i < len(l.r) && unicode.IsSpace(l.r[l.i]) {
		l.i++
	}
}

// lista lê até o fechamento. Dentro de { } os termos são alternativas; OR liga só os
// dois vizinhos, e o resto é E.
func (l *leitor) lista(campo string, fecha rune, nivel int) *No {
	var termos []*No
	ou := false
	for {
		l.pular()
		if l.i >= len(l.r) || l.r[l.i] == ')' || l.r[l.i] == '}' {
			break
		}
		if l.palavra("OR") || l.palavra("OU") || l.palavra("ODER") || l.palavra("|") {
			ou = len(termos) > 0
			continue
		}
		if l.palavra("AND") {
			continue
		}
		n := l.termo(campo, nivel)
		if n == nil {
			continue
		}
		if ult := len(termos) - 1; ou && ult >= 0 {
			if termos[ult].Tipo == Ou && termos[ult].Campo == "+" {
				termos[ult].Filhos = append(termos[ult].Filhos, n)
			} else {
				termos[ult] = &No{Tipo: Ou, Campo: "+", Filhos: []*No{termos[ult], n}} // "+": ainda aceita mais um OR
			}
		} else {
			termos = append(termos, n)
		}
		ou = false
	}
	for _, t := range termos {
		if t.Tipo == Ou {
			t.Campo = ""
		}
	}
	if fecha == '}' {
		return juntar(Ou, termos)
	}
	return juntar(E, termos)
}

// palavra consome p se for uma palavra inteira naquele ponto.
func (l *leitor) palavra(p string) bool {
	rs := []rune(p)
	f := l.i + len(rs)
	if f > len(l.r) || string(l.r[l.i:f]) != p {
		return false
	}
	if f < len(l.r) && !unicode.IsSpace(l.r[f]) && l.r[f] != '(' && l.r[f] != '{' && l.r[f] != ')' && l.r[f] != '}' {
		return false
	}
	l.i = f
	return true
}

func (l *leitor) termo(campo string, nivel int) *No {
	if nivel > maxNivel || l.folhas >= maxFolhas {
		l.i = len(l.r)
		return nil
	}
	switch l.r[l.i] {
	case '-':
		if l.i+1 < len(l.r) && !unicode.IsSpace(l.r[l.i+1]) {
			l.i++
			if n := l.termo(campo, nivel+1); n != nil {
				return &No{Tipo: Nao, Filhos: []*No{n}}
			}
			return nil
		}
		l.i++
		return nil
	case '+':
		if l.i+1 < len(l.r) && !unicode.IsSpace(l.r[l.i+1]) {
			l.i++
			return l.termo(campo, nivel+1)
		}
		l.i++
		return nil
	case '(', '{':
		fecha := map[rune]rune{'(': ')', '{': '}'}[l.r[l.i]]
		l.i++
		n := l.lista(campo, fecha, nivel+1)
		if l.i < len(l.r) {
			l.i++
		}
		return n
	case ')', '}':
		return nil
	case '"', '“', '”':
		return l.folha(campo, l.aspas())
	}
	ini := l.i
	for l.i < len(l.r) && !unicode.IsSpace(l.r[l.i]) && !strings.ContainsRune(`(){}"“”`, l.r[l.i]) {
		if l.r[l.i] == ':' {
			if c, ok := campos[strings.ToLower(string(l.r[ini:l.i]))]; ok && campo == "" {
				l.i++
				l.pular()
				if l.i >= len(l.r) {
					return nil
				}
				return l.termo(c, nivel+1)
			}
		}
		l.i++
	}
	return l.folha(campo, string(l.r[ini:l.i]))
}

func (l *leitor) aspas() string {
	l.i++
	ini := l.i
	for l.i < len(l.r) && !strings.ContainsRune(`"“”`, l.r[l.i]) {
		l.i++
	}
	s := string(l.r[ini:l.i])
	if l.i < len(l.r) {
		l.i++
	}
	return s
}

func (l *leitor) folha(campo, v string) *No {
	v = strings.Join(strings.Fields(v), " ")
	if v == "" {
		return nil
	}
	if r := []rune(v); len(r) > 200 {
		v = string(r[:200])
	}
	l.folhas++
	return &No{Tipo: Folha, Campo: campo, Valor: v}
}

// Endereco diz se v é um endereço completo; aí a comparação é exata, para
// ana@x.com não achar mariana@x.com.
func Endereco(v string) bool {
	local, dom, ok := strings.Cut(v, "@")
	return ok && local != "" && strings.Contains(dom, ".") && !strings.ContainsAny(v, " <>,;")
}

// Visitar passa por todas as folhas.
func (n *No) Visitar(f func(*No)) {
	if n == nil {
		return
	}
	if n.Tipo == Folha {
		f(n)
	}
	for _, x := range n.Filhos {
		x.Visitar(f)
	}
}

// Textos devolve os termos de texto livre, sem repetição.
func (n *No) Textos() []string {
	var r []string
	visto := map[string]bool{}
	n.Visitar(func(x *No) {
		if x.Campo == "" && !visto[x.Valor] {
			visto[x.Valor] = true
			r = append(r, x.Valor)
		}
	})
	return r
}

// IncluiDescarte diz se a busca pede spam ou lixeira; sem isso, eles ficam de fora.
func (n *No) IncluiDescarte() bool {
	r := false
	n.Visitar(func(x *No) {
		if x.Campo == "em" || x.Campo == "marcador" {
			switch Lugar(x.Valor) {
			case "lixeira", "spam", "qualquer":
				r = true
			}
		}
	})
	return r
}

// Lugar traduz o valor de in:/em: para o papel da pasta; "" se for nome de marcador.
func Lugar(v string) string {
	switch strings.ToLower(v) {
	case "inbox", "entrada", "posteingang":
		return "entrada"
	case "sent", "enviados", "enviadas", "gesendet":
		return "enviados"
	case "draft", "drafts", "rascunho", "rascunhos", "entwurf", "entwürfe", "entwuerfe":
		return "rascunhos"
	case "scheduled", "programados", "programadas", "geplant":
		return "programados"
	case "trash", "lixeira", "papierkorb":
		return "lixeira"
	case "spam", "junk":
		return "spam"
	case "archive", "arquivo", "arquivados", "archiv":
		return "arquivo"
	case "anywhere", "qualquer-lugar", "qualquerlugar", "überall", "ueberall":
		return "qualquer"
	}
	return ""
}

// Tamanho entende 5M, 500K, 1048576, "5MB".
func Tamanho(v string) (int64, bool) {
	v = strings.TrimSuffix(strings.ToUpper(strings.TrimSpace(v)), "B")
	mult := int64(1)
	switch {
	case strings.HasSuffix(v, "K"):
		mult, v = 1<<10, v[:len(v)-1]
	case strings.HasSuffix(v, "M"):
		mult, v = 1<<20, v[:len(v)-1]
	case strings.HasSuffix(v, "G"):
		mult, v = 1<<30, v[:len(v)-1]
	}
	var n int64
	if v == "" || len(v) > 12 {
		return 0, false
	}
	for _, c := range v {
		if c < '0' || c > '9' {
			return 0, false
		}
		n = n*10 + int64(c-'0')
	}
	return n * mult, true
}

// Extensoes, por tipo de anexo (tem:planilha, has:pdf...).
var Extensoes = map[string]string{
	"pdf": "pdf", "document": "docx?|odt|rtf|txt|pages", "documento": "docx?|odt|rtf|txt|pages",
	"spreadsheet": "xlsx?|xlsm|ods|csv|numbers", "planilha": "xlsx?|xlsm|ods|csv|numbers",
	"presentation": "pptx?|odp|key", "apresentacao": "pptx?|odp|key", "apresentação": "pptx?|odp|key",
	"zip": "zip|rar|7z|gz|tgz|tar|bz2|xz", "compactado": "zip|rar|7z|gz|tgz|tar|bz2|xz",
	"video": "mp4|m4v|mov|avi|mkv|webm|wmv|mpe?g|3gp", "vídeo": "mp4|m4v|mov|avi|mkv|webm|wmv|mpe?g|3gp",
	"dokument": "docx?|odt|rtf|txt|pages", "tabelle": "xlsx?|xlsm|ods|csv|numbers", "präsentation": "pptx?|odp|key", "praesentation": "pptx?|odp|key", "bild": "jpe?g|png|gif|webp|bmp|heic|svg",
	"image": "jpe?g|png|gif|webp|bmp|heic|svg", "imagem": "jpe?g|png|gif|webp|bmp|heic|svg",
}
