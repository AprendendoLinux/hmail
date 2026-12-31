package correio

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"mime/quotedprintable"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-message"
	"github.com/emersion/go-message/charset"
	"golang.org/x/net/html"
)

// Pessoa é um endereço de e-mail com nome.
type Pessoa struct {
	Nome  string `json:"nome"`
	Email string `json:"email"`
}

func pessoas(as []imap.Address) []Pessoa {
	r := []Pessoa{}
	for _, a := range as {
		if a.IsGroupStart() || a.IsGroupEnd() {
			continue
		}
		r = append(r, Pessoa{limpar(a.Name, 250), strings.ToLower(limpar(a.Addr(), 320))})
	}
	return r
}

// emTexto junta nomes e endereços para a busca (o JSON traria os nomes dos campos junto).
func emTexto(grupos ...[]Pessoa) string {
	var b strings.Builder
	for _, g := range grupos {
		for _, p := range g {
			b.WriteString(p.Nome + " " + p.Email + "\n")
		}
	}
	return string(cortarSobra([]byte(b.String()[:min(b.Len(), 60000)])))
}

func paraJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// limpar garante UTF-8 válido, sem controles, com no máximo n caracteres.
func limpar(s string, n int) string {
	s = strings.Map(func(r rune) rune {
		if r == utf8.RuneError || unicode.IsControl(r) {
			return ' '
		}
		return r
	}, strings.ToValidUTF8(s, " "))
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > n {
		s = string(r[:n])
	}
	return s
}

// chaveMensagem identifica a mesma mensagem em pastas diferentes: a cópia IMAP
// preserva o Message-ID e o tamanho exato. A mensagem enviada para si mesmo fica
// separada (a recebida tem cabeçalhos a mais), como duas mensagens de verdade.
func chaveMensagem(e *imap.Envelope, tamanho int64, recebida time.Time) []byte {
	id := strings.TrimSpace(e.MessageID)
	de := ""
	if len(e.From) > 0 {
		de = e.From[0].Addr()
	}
	if id == "" {
		id = fmt.Sprintf("sem-id|%d", recebida.Unix())
	}
	s := sha256.Sum256(fmt.Appendf(nil, "%s|%d|%d|%s|%s", id, tamanho, e.Date.Unix(), de, e.Subject))
	return s[:]
}

// "Em seg., Fulano escreveu:"
var reAtribuicao = regexp.MustCompile(`(?i)^\s*(em|on)\s.{5,200}\s(escreveu|wrote):\s*$`)

var reID = regexp.MustCompile(`<([^<>\s]+)>`)

// resumosDaConversa devolve o resumo do próprio ID (primeiro) e dos citados.
func resumosDaConversa(e *imap.Envelope, referencias []byte) [][16]byte {
	var ids []string
	if e.MessageID != "" {
		ids = append(ids, e.MessageID)
	}
	ids = append(ids, e.InReplyTo...)
	for _, m := range reID.FindAllSubmatch(referencias, 200) {
		ids = append(ids, string(m[1]))
	}
	visto := map[[16]byte]bool{}
	var r [][16]byte
	for _, id := range ids {
		id = strings.Trim(strings.TrimSpace(id), "<>")
		if id == "" {
			continue
		}
		h := sha256.Sum256([]byte(id))
		k := [16]byte(h[:16])
		if !visto[k] {
			visto[k] = true
			r = append(r, k)
		}
	}
	return r
}

// nomeDoAnexo entende também nomes com acento (filename*=utf-8”...) e partidos em
// pedaços (filename*0*=...), que o servidor devolve como vieram.
func nomeDoAnexo(s *imap.BodyStructureSinglePart) string {
	if s.Extended != nil && s.Extended.Disposition != nil {
		if n := parametro(s.Extended.Disposition.Params, "filename"); n != "" {
			return n
		}
	}
	return parametro(s.Params, "name")
}

func parametro(ps map[string]string, nome string) string {
	m := map[string]string{}
	for k, v := range ps {
		m[strings.ToLower(k)] = v
	}
	if v := m[nome]; v != "" {
		if d, err := (&mime.WordDecoder{CharsetReader: charset.Reader}).DecodeHeader(v); err == nil {
			return d
		}
		return v
	}
	var b strings.Builder
	codificado := false
	if v, ok := m[nome+"*"]; ok {
		b.WriteString(v)
		codificado = true
	} else {
		for i := 0; ; i++ {
			k := fmt.Sprintf("%s*%d", nome, i)
			if v, ok := m[k+"*"]; ok {
				codificado = codificado || i == 0
				b.WriteString(v)
			} else if v, ok := m[k]; ok {
				b.WriteString(v)
			} else {
				break
			}
		}
	}
	v := b.String()
	if !codificado {
		return v
	}
	cs, resto, ok := strings.Cut(v, "'")
	if ok {
		if _, resto, ok = strings.Cut(resto, "'"); ok {
			v = resto
		}
	}
	if d, err := url.PathUnescape(v); err == nil {
		v = d
	}
	if r, err := charset.Reader(cs, strings.NewReader(v)); ok && err == nil {
		if d, err := io.ReadAll(r); err == nil {
			v = string(d)
		}
	}
	return v
}

// parteTexto acha a parte legível da mensagem (texto puro de preferência) e os nomes dos anexos.
func parteTexto(bs imap.BodyStructure) (caminho []int, parte *imap.BodyStructureSinglePart, anexos []string) {
	if bs == nil {
		return nil, nil, nil
	}
	var temHTML []int
	var parteHTML *imap.BodyStructureSinglePart
	bs.Walk(func(p []int, b imap.BodyStructure) bool {
		s, ok := b.(*imap.BodyStructureSinglePart)
		if !ok {
			return true
		}
		disp := ""
		if d := s.Disposition(); d != nil {
			disp = strings.ToLower(d.Value)
		}
		tipo := s.MediaType()
		ehTexto := (tipo == "text/plain" || tipo == "text/html") && disp != "attachment" && nomeDoAnexo(s) == ""
		switch {
		case ehTexto && tipo == "text/plain" && parte == nil:
			caminho, parte = append([]int(nil), p...), s
		case ehTexto && tipo == "text/html" && parteHTML == nil:
			temHTML, parteHTML = append([]int(nil), p...), s
		case ehTexto:
		case disp == "inline" && s.ID != "", disp == "" && s.ID != "" && strings.HasPrefix(tipo, "image/"):
			// imagem do corpo, não é anexo
		case tipo == "text/calendar" && disp != "attachment" && nomeDoAnexo(s) == "":
			// o convite que os programas de e-mail entendem; o arquivo dele, se veio, é outra parte
		case tipo == "application/pgp-signature", tipo == "application/pkcs7-signature":
		default:
			anexos = append(anexos, limpar(nomeDoAnexo(s), 200))
		}
		return true
	})
	if parte == nil {
		return temHTML, parteHTML, anexos
	}
	return caminho, parte, anexos
}

// trechoDaParte transforma o começo (possivelmente cortado) de uma parte em texto corrido.
func trechoDaParte(b []byte, p *imap.BodyStructureSinglePart) string {
	var r io.Reader = strings.NewReader(string(b))
	switch strings.ToLower(p.Encoding) {
	case "base64":
		r = base64.NewDecoder(base64.StdEncoding, r)
	case "quoted-printable":
		r = quotedprintable.NewReader(r)
	}
	dec, _ := io.ReadAll(io.LimitReader(r, 64<<10)) // o trecho pode terminar no meio: aproveita o que veio
	if cs := strings.ToLower(p.Params["charset"]); cs != "" && cs != "utf-8" && cs != "us-ascii" {
		if cr, err := charset.Reader(cs, strings.NewReader(string(dec))); err == nil {
			if t, err := io.ReadAll(cr); err == nil {
				dec = t
			}
		}
	}
	return resumirTexto(string(cortarSobra(dec)), p.MediaType() == "text/html")
}

// lerInicio tira as referências, a lista de discussão e o começo do texto da mensagem
// (que pode estar cortada).
func lerInicio(b []byte) (referencias []byte, lista, trecho string) {
	e, _ := message.Read(bytes.NewReader(b))
	if e == nil {
		return nil, "", ""
	}
	referencias = []byte(e.Header.Get("References"))
	lista = limpar(e.Header.Get("List-Id"), 300)
	var html string
	var visitar func(*message.Entity, int)
	visitar = func(e *message.Entity, nivel int) {
		tipo, params, err := e.Header.ContentType()
		if err != nil {
			tipo = "text/plain"
		}
		if mr := e.MultipartReader(); mr != nil && nivel < 20 {
			for trecho == "" {
				p, err := mr.NextPart()
				if p == nil || (err != nil && !message.IsUnknownCharset(err) && !message.IsUnknownEncoding(err)) {
					return
				}
				visitar(p, nivel+1)
			}
			return
		}
		disp, _, _ := e.Header.ContentDisposition()
		if (tipo != "text/plain" && tipo != "text/html") || strings.EqualFold(disp, "attachment") || params["name"] != "" {
			return
		}
		t, _ := io.ReadAll(io.LimitReader(e.Body, 64<<10)) // cortado no meio: vale o que veio
		s := resumirTexto(string(cortarSobra(t)), tipo == "text/html")
		if tipo == "text/plain" {
			trecho = s
		} else if html == "" {
			html = s
		}
	}
	visitar(e, 0)
	if trecho == "" {
		trecho = html
	}
	return referencias, lista, trecho
}

// cortarSobra tira um caractere UTF-8 que ficou pela metade no fim.
func cortarSobra(b []byte) []byte {
	for i := 0; i < 3 && len(b) > 0; i++ {
		if ru, n := utf8.DecodeLastRune(b); ru != utf8.RuneError || n != 1 {
			break
		}
		b = b[:len(b)-1]
	}
	return b
}

func resumirTexto(t string, ehHTML bool) string {
	if ehHTML {
		t = textoDoHTML(t)
	}
	linhas := strings.Split(t, "\n")
	var uteis []string
	for _, l := range linhas {
		if strings.HasPrefix(strings.TrimSpace(l), ">") || reAtribuicao.MatchString(l) { // citação
			continue
		}
		uteis = append(uteis, l)
	}
	return limpar(strings.Map(func(r rune) rune {
		switch r {
		case '\u200b', '\u200c', '\u200d', '\u2060', '\ufeff', '\u034f', '\u00ad': // enchimento invisível de newsletters
			return -1
		}
		return r
	}, strings.Join(uteis, "\n")), 1000)
}

func textoDoHTML(s string) string {
	z := html.NewTokenizer(strings.NewReader(s))
	var b strings.Builder
	pula := ""
	for {
		switch z.Next() {
		case html.ErrorToken:
			return b.String()
		case html.TextToken:
			if pula == "" {
				b.Write(z.Text())
			}
		case html.StartTagToken:
			n, _ := z.TagName()
			switch string(n) {
			case "style", "script", "title", "head":
				if pula == "" {
					pula = string(n)
				}
			case "body":
				pula = ""
			}
			b.WriteByte(' ')
		case html.EndTagToken:
			n, _ := z.TagName()
			if string(n) == pula {
				pula = ""
			}
			b.WriteByte(' ')
		}
	}
}

// temConvite diz se a mensagem traz um convite de agenda, ou a resposta a um.
func temConvite(bs imap.BodyStructure) (tem bool) {
	if bs == nil {
		return false
	}
	bs.Walk(func(_ []int, b imap.BodyStructure) bool {
		if s, ok := b.(*imap.BodyStructureSinglePart); ok {
			tem = tem || ehCalendario(strings.ToLower(s.MediaType()), nomeDoAnexo(s))
		}
		return true
	})
	return
}

func ehCalendario(tipo, nome string) bool {
	return tipo == "text/calendar" || tipo == "application/ics" || (tipo == "application/octet-stream" && strings.HasSuffix(strings.ToLower(nome), ".ics"))
}
