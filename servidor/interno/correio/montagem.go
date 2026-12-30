package correio

import (
	"bytes"
	"encoding/base64"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/emersion/go-message"
	"github.com/emersion/go-message/mail"
	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// Composicao é a mensagem que a pessoa está escrevendo.
type Composicao struct {
	Ref         string   `json:"ref"` // rascunho atual no mailcow: pasta-uidvalidity-uid
	ID          string   `json:"id"`  // Message-ID; o mesmo do primeiro rascunho até o envio
	De          string   `json:"de"`  // endereço de envio; vazio é o da própria conta
	Para        []Pessoa `json:"para"`
	Cc          []Pessoa `json:"cc"`
	Cco         []Pessoa `json:"cco"`
	Assunto     string   `json:"assunto"`
	HTML        string   `json:"html"`
	Texto       string   `json:"texto"`
	Simples     bool     `json:"simples"` // só texto, sem formatação
	Anexos      []Anexo  `json:"anexos"`
	RespostaA   string   `json:"respostaA"` // Message-ID da mensagem respondida
	Referencias []string `json:"referencias"`
	Encaminha   string   `json:"encaminha"` // Message-ID da mensagem encaminhada
	Origem      int64    `json:"origem"`    // número, no índice, da respondida ou encaminhada
}

var (
	reAnexoURL = regexp.MustCompile(`^(?:https?://[^/]+)?/api/anexos/([0-9a-f]{24})(?:\?.*)?$`)
	reMsgID    = regexp.MustCompile(`^[^\s<>@]+@[^\s<>@]+$`)
	reDataURL  = regexp.MustCompile(`^data:(image/(?:png|jpeg|gif|webp));base64,`)
)

type embutida struct {
	anexo *Anexo
	dados []byte
}

// prepararHTML transforma o HTML do editor no que vai na mensagem: as imagens do corpo
// viram partes embutidas (cid:), os endereços originais das imagens citadas voltam e o
// que é ativo (scripts, formulários) sai.
func (c *Conta) prepararHTML(src string, ler func(string) (*Anexo, []byte, error)) (string, *html.Node, []embutida, error) {
	corpo := &html.Node{Type: html.ElementNode, Data: "body", DataAtom: atom.Body}
	nos, err := html.ParseFragment(strings.NewReader(src), corpo)
	if err != nil {
		return "", nil, nil, err
	}
	for _, n := range nos {
		corpo.AppendChild(n)
	}
	var imgs []embutida
	vistas := map[string]bool{}
	usar := func(a *Anexo, b []byte) string {
		if !vistas[a.ID] {
			vistas[a.ID] = true
			imgs = append(imgs, embutida{a, b})
		}
		return "cid:" + a.ID + "@hmail"
	}
	var andar func(*html.Node) error
	andar = func(n *html.Node) error {
		for f := n.FirstChild; f != nil; {
			prox := f.NextSibling
			if f.Type == html.CommentNode || f.Type == html.ElementNode && ativos[f.Data] {
				n.RemoveChild(f)
				f = prox
				continue
			}
			if f.Type == html.ElementNode {
				if err := c.arrumarAtributos(f, usar, ler); err != nil {
					return err
				}
			}
			if err := andar(f); err != nil {
				return err
			}
			f = prox
		}
		return nil
	}
	if err := andar(corpo); err != nil {
		return "", nil, nil, err
	}
	var b bytes.Buffer
	for f := corpo.FirstChild; f != nil; f = f.NextSibling {
		if err := html.Render(&b, f); err != nil {
			return "", nil, nil, err
		}
	}
	return b.String(), corpo, imgs, nil
}

var ativos = map[string]bool{"script": true, "iframe": true, "object": true, "embed": true, "base": true, "meta": true, "link": true, "form": true,
	"input": true, "button": true, "textarea": true, "select": true, "svg": true, "math": true, "noscript": true, "template": true, "title": true}

func (c *Conta) arrumarAtributos(n *html.Node, usar func(*Anexo, []byte) string, ler func(string) (*Anexo, []byte, error)) error {
	original := map[string]string{}
	for _, a := range n.Attr {
		if k, ok := strings.CutPrefix(a.Key, "data-hmail-"); ok {
			original[k] = a.Val
		}
	}
	var attrs []html.Attribute
	for _, a := range n.Attr {
		k := strings.ToLower(a.Key)
		if strings.HasPrefix(k, "on") || strings.HasPrefix(k, "data-hmail-") || k == "contenteditable" || k == "srcdoc" || k == "srcset" || k == "spellcheck" {
			continue
		}
		if v, ok := original[k]; ok && (k == "src" || k == "background" || k == "style") {
			a.Val = v
		}
		switch k {
		case "href", "src", "background", "action":
			v := strings.TrimSpace(a.Val)
			if m := reAnexoURL.FindStringSubmatch(v); m != nil {
				x, b, err := ler(m[1])
				if err != nil {
					return err
				}
				a.Val = usar(x, b)
			} else if m := reDataURL.FindStringSubmatch(v); m != nil && n.Data == "img" {
				b, err := base64.StdEncoding.DecodeString(v[len(m[0]):])
				if err != nil {
					continue
				}
				x, err := c.GuardarAnexo("imagem."+strings.TrimPrefix(m[1], "image/"), m[1], bytes.NewReader(b))
				if err != nil {
					return err
				}
				a.Val = usar(x, b)
			} else if u, err := url.Parse(v); err != nil || (u.Scheme != "http" && u.Scheme != "https" && (k != "href" || u.Scheme != "mailto" && u.Scheme != "tel")) {
				continue
			}
		}
		attrs = append(attrs, a)
	}
	n.Attr = attrs
	return nil
}

var blocos = map[atom.Atom]bool{atom.Div: true, atom.P: true, atom.Table: true, atom.Tr: true, atom.Ul: true, atom.Ol: true, atom.Li: true, atom.Blockquote: true,
	atom.H1: true, atom.H2: true, atom.H3: true, atom.H4: true, atom.H5: true, atom.H6: true, atom.Pre: true, atom.Hr: true, atom.Center: true}

// textoPuro é a versão sem formatação que acompanha o HTML.
func textoPuro(n *html.Node) string {
	var linhas []string
	atual := ""
	fechar := func() { linhas = append(linhas, strings.TrimRight(atual, " ")); atual = "" }
	bloco := func() {
		if strings.TrimSpace(atual) != "" {
			fechar()
		} else {
			atual = ""
		}
	}
	var andar func(*html.Node)
	andar = func(n *html.Node) {
		switch n.Type {
		case html.TextNode:
			t := strings.ReplaceAll(n.Data, "\u200b", "")
			if j := strings.Join(strings.Fields(t), " "); j != "" {
				if t[0] == ' ' || t[0] == '\n' || strings.HasPrefix(t, "\u00a0") {
					j = " " + j
				}
				if u := t[len(t)-1]; u == ' ' || u == '\n' || strings.HasSuffix(t, "\u00a0") {
					j += " "
				}
				if atual == "" || strings.HasSuffix(atual, " ") {
					j = strings.TrimLeft(j, " ")
				}
				atual += j
			} else if t != "" && atual != "" && !strings.HasSuffix(atual, " ") {
				atual += " "
			}
			return
		case html.ElementNode:
			switch n.DataAtom {
			case atom.Style:
				return
			case atom.Br:
				fechar()
				return
			case atom.Img:
				for _, a := range n.Attr {
					if a.Key == "alt" && strings.TrimSpace(a.Val) != "" {
						atual += "[" + strings.TrimSpace(a.Val) + "]"
					}
				}
				return
			case atom.Td, atom.Th:
				if atual != "" && !strings.HasSuffix(atual, " ") {
					atual += " "
				}
			case atom.Blockquote:
				bloco()
				ini := len(linhas)
				for f := n.FirstChild; f != nil; f = f.NextSibling {
					andar(f)
				}
				bloco()
				if !strings.Contains(atributo(n, "class"), "quote") {
					return // recuo comum, não citação
				}
				for i := ini; i < len(linhas); i++ {
					if strings.HasPrefix(linhas[i], ">") || linhas[i] == "" {
						linhas[i] = ">" + linhas[i]
					} else {
						linhas[i] = "> " + linhas[i]
					}
				}
				return
			}
		}
		b := n.Type == html.ElementNode && blocos[n.DataAtom]
		if b {
			bloco()
		}
		if n.DataAtom == atom.Li {
			atual = "- "
		}
		for f := n.FirstChild; f != nil; f = f.NextSibling {
			andar(f)
		}
		if n.DataAtom == atom.A {
			if h := atributo(n, "href"); strings.HasPrefix(h, "http") && !strings.Contains(atual, strings.TrimSuffix(strings.TrimPrefix(strings.TrimPrefix(h, "https://"), "http://"), "/")) {
				atual = strings.TrimRight(atual, " ") + " <" + h + ">"
			}
		}
		if b {
			bloco()
		}
		if n.DataAtom == atom.P {
			fechar()
		}
	}
	andar(n)
	bloco()
	return strings.TrimSpace(strings.Join(linhas, "\n"))
}

func atributo(n *html.Node, k string) string {
	for _, a := range n.Attr {
		if a.Key == k {
			return a.Val
		}
	}
	return ""
}

const estiloCorpo = "font-family:Arial,Helvetica,sans-serif;font-size:small"

// montar escreve a mensagem. Com interna, leva também o que só interessa a quem escreve
// (Cco e a ligação com a mensagem de origem); a que vai para os outros não leva.
func (c *Conta) montar(m *Composicao, nome string, data time.Time, interna bool, ler func(string) (*Anexo, []byte, error)) ([]byte, error) {
	var h mail.Header
	h.SetDate(data)
	de := m.De
	if de == "" {
		de = c.Email
	}
	h.SetAddressList("From", []*mail.Address{{Name: nome, Address: de}})
	lista := func(campo string, ps []Pessoa) {
		var as []*mail.Address
		for _, p := range ps {
			as = append(as, &mail.Address{Name: limpar(p.Nome, 200), Address: p.Email})
		}
		if len(as) > 0 {
			h.SetAddressList(campo, as)
		}
	}
	lista("To", m.Para)
	lista("Cc", m.Cc)
	if interna {
		lista("Bcc", m.Cco)
	}
	h.SetSubject(limpar(m.Assunto, 900))
	h.SetMessageID(m.ID)
	if reMsgID.MatchString(m.RespostaA) {
		h.SetMsgIDList("In-Reply-To", []string{m.RespostaA})
	}
	var refs []string
	for _, r := range m.Referencias {
		if reMsgID.MatchString(r) && len(r) < 500 {
			refs = append(refs, r)
		}
	}
	if len(refs) > 30 { // a primeira e as últimas bastam para manter a conversa
		refs = append(refs[:1:1], refs[len(refs)-29:]...)
	}
	if len(refs) > 0 {
		h.SetMsgIDList("References", refs)
	}
	if interna && reMsgID.MatchString(m.Encaminha) {
		h.SetMsgIDList("X-Forwarded-Message-Id", []string{m.Encaminha})
	}
	h.Set("X-Mailer", "Hmail")
	h.Set("Mime-Version", "1.0")
	raiz, err := c.montarCorpo(m, ler, "quoted-printable")
	if err != nil {
		return nil, err
	}
	var saida bytes.Buffer
	err = raiz(func(h message.Header) (*message.Writer, error) { return message.CreateWriter(&saida, h) }, h.Header)
	return saida.Bytes(), err
}

// CorpoMIME é só o corpo, com o próprio Content-Type: o que a resposta automática leva. Em base64,
// porque o texto vai dentro de um script do Sieve, onde cifrão e aspas têm significado.
func (c *Conta) CorpoMIME(m *Composicao) ([]byte, error) {
	raiz, err := c.montarCorpo(m, func(string) (*Anexo, []byte, error) {
		return nil, nil, ErrPedido("uma imagem da mensagem não está mais disponível; insira-a de novo")
	}, "base64")
	if err != nil {
		return nil, err
	}
	var b bytes.Buffer
	err = raiz(func(h message.Header) (*message.Writer, error) { return message.CreateWriter(&b, h) }, message.Header{})
	return b.Bytes(), err
}

func (c *Conta) montarCorpo(m *Composicao, ler func(string) (*Anexo, []byte, error), cte string) (parteMIME, error) {
	texto := strings.ReplaceAll(m.Texto, "\r\n", "\n")
	var corpoHTML string
	var imgs []embutida
	if !m.Simples {
		t, no, es, err := c.prepararHTML(m.HTML, ler)
		if err != nil {
			return nil, err
		}
		corpoHTML, texto, imgs = t, textoPuro(no), es
	}
	total := int64(0)
	for _, e := range imgs {
		total += int64(len(e.dados))
	}
	var anexos []embutida
	for _, a := range m.Anexos {
		x, b, err := ler(a.ID)
		if err != nil {
			return nil, err
		}
		total += int64(len(b))
		if total > MaxAnexos {
			return nil, ErrGrande
		}
		anexos = append(anexos, embutida{x, b})
	}

	folha := func(tipo string, params map[string]string, cte string, dados []byte, mais func(*message.Header)) parteMIME {
		return func(cria func(message.Header) (*message.Writer, error), h message.Header) error {
			h.SetContentType(tipo, params)
			h.Set("Content-Transfer-Encoding", cte)
			if mais != nil {
				mais(&h)
			}
			w, err := cria(h)
			if err != nil {
				return err
			}
			if _, err := w.Write(dados); err != nil {
				return err
			}
			return w.Close()
		}
	}
	utf8 := map[string]string{"charset": "utf-8"}
	crlf := func(s string) []byte { return []byte(strings.ReplaceAll(s, "\n", "\r\n") + "\r\n") }
	raiz := folha("text/plain", utf8, cte, crlf(texto), nil)
	if !m.Simples {
		doc := `<!DOCTYPE html><html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body><div class="hmail_msg" dir="ltr" style="` + estiloCorpo + `">` + corpoHTML + `</div></body></html>`
		raiz = varias("multipart/alternative", raiz, folha("text/html", utf8, cte, crlf(strings.ReplaceAll(doc, "\r\n", "\n")), nil))
		if len(imgs) > 0 {
			ps := []parteMIME{raiz}
			for _, e := range imgs {
				ps = append(ps, folha(e.anexo.Tipo, map[string]string{"name": e.anexo.Nome}, "base64", e.dados, func(h *message.Header) {
					h.SetContentDisposition("inline", map[string]string{"filename": e.anexo.Nome})
					h.Set("Content-Id", "<"+e.anexo.ID+"@hmail>")
				}))
			}
			raiz = varias("multipart/related", ps...)
		}
	}
	if len(anexos) > 0 {
		ps := []parteMIME{raiz}
		for _, e := range anexos {
			ps = append(ps, folha(e.anexo.Tipo, map[string]string{"name": e.anexo.Nome}, "base64", e.dados, func(h *message.Header) {
				h.SetContentDisposition("attachment", map[string]string{"filename": e.anexo.Nome})
			}))
		}
		raiz = varias("multipart/mixed", ps...)
	}
	return raiz, nil
}

type parteMIME func(cria func(message.Header) (*message.Writer, error), h message.Header) error

func varias(tipo string, ps ...parteMIME) parteMIME {
	return func(cria func(message.Header) (*message.Writer, error), h message.Header) error {
		h.SetContentType(tipo, nil)
		w, err := cria(h)
		if err != nil {
			return err
		}
		for _, p := range ps {
			if err := p(w.CreatePart, message.Header{}); err != nil {
				return err
			}
		}
		return w.Close()
	}
}
