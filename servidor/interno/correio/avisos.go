package correio

import (
	"bytes"
	"html/template"
	"io"
	"strings"
	"time"

	"github.com/emersion/go-message/mail"
)

// Avisos manda os e-mails do próprio Hmail: códigos, links e avisos de segurança.
type Avisos struct {
	SMTP         SMTP
	Email, Senha string // quem se autentica
	De           string // o remetente
}

// Carta é um e-mail do Hmail. Os parágrafos são separados por linhas em branco.
type Carta struct {
	Assunto, Texto string
	Botao, Link    string // um botão depois do texto
	Codigo         string // em destaque
	Fim            string
	Tema, Site     string // o tema e o endereço de onde vem o logotipo
}

func paragrafos(s string) (r []string) {
	for _, p := range strings.Split(s, "\n\n") {
		if p = strings.TrimSpace(p); p != "" {
			r = append(r, p)
		}
	}
	return
}

type coresCarta struct{ Fundo, Papel, Texto, Suave, Botao, NoBotao, Nome string }

// As mesmas cores da interface.
var (
	cartaClara  = coresCarta{"#f6f7fc", "#ffffff", "#1f1f1f", "#5b5f6b", "#3b46c4", "#ffffff", "#3f4350"}
	cartaEscura = coresCarta{"#14151b", "#1d1e26", "#e4e5ec", "#a3a7b5", "#aab2ff", "#14194f", "#e4e5ec"}
)

// Estilos nos próprios elementos: é o que os programas de e-mail respeitam. No tema automático, as
// classes trocam as cores em quem segue o tema do aparelho; nos outros, fica o claro.
var modelo = template.Must(template.New("carta").Funcs(template.FuncMap{"paragrafos": paragrafos}).Parse(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="{{.Esquema}}"><meta name="supported-color-schemes" content="{{.Esquema}}"><title>{{.Assunto}}</title>
<style>:root { color-scheme: {{.Esquema}}; }{{if .Auto}}
@media (prefers-color-scheme: dark) {
.fundo { background: #14151b !important; } .papel { background: #1d1e26 !important; } .texto { color: #e4e5ec !important; } .suave { color: #a3a7b5 !important; }
.botao { background: #aab2ff !important; color: #14194f !important; }
}{{end}}</style></head>
{{$c := .Cores}}<body class="fundo" style="margin:0;padding:0;background:{{$c.Fundo}}">
<table role="presentation" class="fundo" width="100%" cellpadding="0" cellspacing="0" style="background:{{$c.Fundo}}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px"><tr><td style="padding:0 8px 18px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="padding-right:10px"><img src="{{.Site}}/hmail-email.png" width="36" height="36" alt="" style="display:block;border:0"></td><td class="texto" style="font:600 24px Roboto,Arial,sans-serif;color:{{$c.Nome}}">Hmail</td></tr></table>
</td></tr><tr><td class="papel texto" style="padding:32px;background:{{$c.Papel}};border-radius:16px;font:16px/1.55 Roboto,Arial,sans-serif;color:{{$c.Texto}}">
{{range paragrafos .Texto}}<p style="margin:0 0 16px">{{.}}</p>
{{end}}{{if .Link}}<p style="margin:24px 0"><a class="botao" href="{{.Link}}" style="display:inline-block;background:{{$c.Botao}};color:{{$c.NoBotao}};text-decoration:none;font-weight:bold;padding:13px 28px;border-radius:24px">{{.Botao}}</a></p>
{{end}}{{if .Codigo}}{{if .Link}}<p style="margin:0 0 8px">Está em outro aparelho? Digite este código na página:</p>
{{end}}<p style="margin:0 0 24px;font:bold 28px Consolas,Menlo,monospace;letter-spacing:3px">{{.Codigo}}</p>
{{end}}{{range paragrafos .Fim}}<p class="suave" style="margin:0 0 12px;font-size:14px;color:{{$c.Suave}}">{{.}}</p>
{{end}}</td></tr></table></td></tr></table></body></html>
`))

// html monta a carta no tema dela (claro, escuro ou auto).
func (c Carta) html() (string, error) {
	x := struct {
		Carta
		Cores   coresCarta
		Esquema string
		Auto    bool
	}{c, cartaClara, "light", c.Tema == "auto"}
	switch c.Tema {
	case "escuro":
		x.Cores, x.Esquema = cartaEscura, "dark"
	case "auto":
		x.Esquema = "light dark"
	}
	var b strings.Builder
	err := modelo.Execute(&b, x)
	return b.String(), err
}

func cartaDeSenha(tema, site, conta, link, minutos string) Carta {
	return Carta{Tema: tema, Site: site, Assunto: "Crie uma senha nova para " + conta,
		Texto: "Olá!\n\nRecebemos um pedido para criar uma senha nova para a conta " + conta + ".", Botao: "Criar senha nova", Link: link,
		Fim: "O link vale por " + minutos + " minutos e só pode ser usado uma vez.\n\nSe não foi você, ignore esta mensagem: a senha continua a mesma."}
}

// CartaDeTeste é a mesma carta da prévia do painel. O botão só abre o webmail.
func CartaDeTeste(tema, site, conta string) Carta {
	c := cartaDeSenha(tema, site, conta, site, "15")
	c.Assunto = "Teste do Hmail: " + c.Assunto
	c.Fim += "\n\nEste é só um teste do painel do Hmail: nenhuma senha foi pedida, e o botão abre a página do webmail."
	return c
}

// CartaDoMailcow é a carta de recuperação que o próprio mailcow manda, com a identidade do Hmail. O
// mailcow troca {{username}}, {{link}} e {{token_lifetime}}; a data ficaria em inglês, e não entra.
func CartaDoMailcow(tema, site string) (assunto, texto, html string, err error) {
	const lugar = "https://link.invalid/" // as chaves não passariam pelo modelo dentro de um endereço
	c := cartaDeSenha(tema, site, "{{username}}", lugar, "{{token_lifetime}}")
	html, err = c.html()
	return c.Assunto, strings.ReplaceAll(c.simples(), lugar, "{{link}}") + "\n", strings.ReplaceAll(html, lugar, "{{link}}"), err
}

func (c Carta) simples() string {
	t := c.Texto
	if c.Link != "" {
		t += "\n\n" + c.Botao + ":\n" + c.Link
	}
	if c.Codigo != "" {
		if c.Link != "" {
			t += "\n\nEstá em outro aparelho? Digite este código na página: " + c.Codigo
		} else {
			t += "\n\n" + c.Codigo
		}
	}
	if c.Fim != "" {
		t += "\n\n" + c.Fim
	}
	return t
}

func (a Avisos) Enviar(para string, c Carta) error {
	var h mail.Header
	h.SetDate(time.Now())
	h.SetAddressList("From", []*mail.Address{{Name: "Hmail", Address: a.De}})
	h.SetAddressList("To", []*mail.Address{{Address: para}})
	h.SetSubject(c.Assunto)
	_, dom, _ := strings.Cut(a.De, "@")
	h.SetMessageID(aleatorio() + "@" + dom)
	h.Set("Auto-Submitted", "auto-generated") // sem respostas automáticas de volta
	h.Set("Mime-Version", "1.0")
	var b bytes.Buffer
	html, err := c.html()
	if err != nil {
		return err
	}
	w, err := mail.CreateInlineWriter(&b, h)
	if err != nil {
		return err
	}
	for _, x := range [][2]string{{"text/plain", c.simples() + "\n"}, {"text/html", html}} {
		var ph mail.InlineHeader
		ph.SetContentType(x[0], map[string]string{"charset": "utf-8"})
		ph.Set("Content-Transfer-Encoding", "quoted-printable")
		p, err := w.CreatePart(ph)
		if err != nil {
			return err
		}
		if _, err := io.WriteString(p, strings.ReplaceAll(x[1], "\n", "\r\n")); err != nil {
			return err
		}
		if err := p.Close(); err != nil {
			return err
		}
	}
	if err := w.Close(); err != nil {
		return err
	}
	return a.SMTP.Enviar(a.Email, a.Senha, a.De, []string{para}, b.Bytes())
}
