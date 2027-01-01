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
	Ingles         bool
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
<html lang="{{if .Ingles}}en{{else}}pt-BR{{end}}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="{{.Esquema}}"><meta name="supported-color-schemes" content="{{.Esquema}}"><title>{{.Assunto}}</title>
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
{{end}}{{if .Codigo}}{{if .Link}}<p style="margin:0 0 8px">{{if .Ingles}}On another device? Enter this code on the page:{{else}}Está em outro aparelho? Digite este código na página:{{end}}</p>
{{end}}<p style="margin:0 0 24px;font:bold 28px Consolas,Menlo,monospace;letter-spacing:3px">{{.Codigo}}</p>
{{end}}{{range paragrafos .Fim}}<p class="suave" style="margin:0 0 12px;font-size:14px;color:{{$c.Suave}}">{{.}}</p>
{{end}}</td></tr></table></td></tr></table></body></html>
`))

// Os trechos das cartas em inglês. O que fica entre eles (contas e códigos) não muda.
var cartaEmIngles = strings.NewReplacer(
	"Olá!", "Hello!",
	" compartilhou uma nota com você", " shared a note with you", "Abrir a nota", "Open the note",
	"Vocês dois veem e editam a mesma nota. Para não receber notas de outras pessoas, desative o compartilhamento nas configurações das notas.", "You both see and edit the same note. To stop receiving notes from other people, turn sharing off in the notes settings.",
	"Esta é uma mensagem de teste.", "This is a test message.",
	"Se você está vendo esta mensagem, é porque o seu mailcow está enviando os e-mails corretamente.", "If you are seeing this message, your mailcow is sending emails correctly.",
	"Teste do Hmail", "Hmail test",
	"Crie uma senha nova para o painel do Hmail", "Create a new password for the Hmail panel",
	"Crie uma senha nova para ", "Create a new password for ",
	"Recebemos um pedido para criar uma senha nova para a conta ", "We received a request to create a new password for the account ",
	"Criar senha nova", "Create new password",
	"O link vale por {{token_lifetime}} minutos e só pode ser usado uma vez.", "The link is valid for {{token_lifetime}} minutes and can be used only once.",
	"O link e o código valem por 15 minutos e só podem ser usados uma vez.", "The link and the code are valid for 15 minutes and can be used only once.",
	"Se não foi você, ignore esta mensagem: a senha continua a mesma.", "If this wasn't you, ignore this message: the password stays the same.",
	" Ninguém da equipe vai pedir esse código.", " Nobody from the team will ask for this code.",
	"Código do Hmail: ", "Hmail code: ",
	"Você está cadastrando este endereço como e-mail de segurança da conta ", "You are registering this address as the security email of the account ",
	". Para confirmar, digite este código no Hmail:", ". To confirm, enter this code in Hmail:",
	"Ele vale por 15 minutos. Se não foi você, ignore esta mensagem.", "It is valid for 15 minutes. If this wasn't you, ignore this message.",
	"O e-mail de segurança da sua conta mudou", "Your account's security email has changed",
	"O e-mail de segurança da sua conta foi removido", "Your account's security email was removed",
	"O e-mail de segurança da conta ", "The security email of the account ", " agora é ", " is now ",
	" quer encaminhar para este endereço uma cópia dos e-mails que recebe. Para autorizar, digite este código no Hmail:", " wants to forward a copy of its incoming emails to this address. To allow it, enter this code in Hmail:",
	"Ele vale por 15 minutos. Se você não conhece este pedido, ignore a mensagem: sem o código, nada é encaminhado.", "It is valid for 15 minutes. If you don't recognize this request, ignore this message: without the code, nothing is forwarded.",
	"Sua conta está encaminhando os e-mails", "Your account is forwarding its emails",
	" agora encaminha uma cópia dos e-mails que recebe para ", " now forwards a copy of its incoming emails to ", ". Para mudar, abra Configurações > Encaminhamento.", ". To change this, open Settings > Forwarding.",
	"A conta ", "The account ", " não tem mais e-mail de segurança.", " no longer has a security email.",
	"A senha da sua conta mudou", "Your account password has changed",
	"A senha da conta ", "The password of the account ",
	" foi trocada no Hmail. Os outros aparelhos precisam entrar de novo com a senha nova.", " was changed in Hmail. Your other devices need to sign in again with the new password.",
	"Uma senha nova foi criada para a conta ", "A new password was created for the account ",
	", a partir do e-mail de segurança. Todos os aparelhos precisam entrar de novo.", ", using the security email. All devices need to sign in again.",
	"A verificação em duas etapas foi ativada", "Two-step verification was turned on",
	"A proteção da sua conta mudou", "Your account protection changed",
	". Se quiser, ative de novo em Meu perfil.", ". If you want, turn it on again in My profile.",
	" (painel do administrador)", " (admin panel)",
	"Você está cadastrando este endereço como e-mail de recuperação da conta ", "You are setting this address as the recovery email of the account ",
	"O e-mail de recuperação do painel foi removido", "The panel's recovery email was removed", "O e-mail de recuperação do painel mudou", "The panel's recovery email has changed",
	" não tem mais e-mail de recuperação.", " no longer has a recovery email.", "O e-mail de recuperação da conta ", "The recovery email of the account ",
	"A senha do painel mudou", "Your panel password has changed", " foi trocada. Os outros aparelhos precisam entrar de novo com a senha nova.", " was changed. Your other devices need to sign in again with the new password.",
	", a partir do e-mail de recuperação. Todos os aparelhos precisam entrar de novo.", ", using the recovery email. All devices need to sign in again.",
	"Se não foi você, troque agora a senha do painel.", "If this wasn't you, change your panel password now.",
	"A verificação em duas etapas foi desativada", "Two-step verification was turned off",
	" agora pede um código do aplicativo autenticador para entrar no Hmail.", " now asks for a code from the authenticator app to sign in to Hmail.",
	" voltou a pedir só a senha para entrar no Hmail.", " now asks only for the password to sign in to Hmail.",
	"O aplicativo autenticador da sua conta mudou", "Your account's authenticator app has changed",
	" agora usa outro aplicativo autenticador. Os códigos do anterior não valem mais.", " now uses another authenticator app. Codes from the previous one no longer work.",
	"Um código de recuperação foi usado", "A recovery code was used",
	"Alguém entrou na conta ", "Someone signed in to the account ", " com um dos seus códigos de recuperação. Cada um vale uma vez só.", " with one of your recovery codes. Each one works only once.",
	"Uma chave de acesso foi criada", "A passkey was created",
	" tem uma chave de acesso nova: ", " has a new passkey: ", "Chave de acesso", "Passkey", "Senhas da Apple", "Apple Passwords",
	". Com ela, dá para entrar no Hmail sem digitar a senha.", ". It lets you sign in to Hmail without typing the password.",
	"O administrador removeu a verificação em duas etapas e as chaves de acesso da conta ", "The administrator removed two-step verification and the passkeys from the account ", ". Se quiser, ative de novo em Configurações > Segurança.", ". If you want, turn it on again in Settings > Security.",
	"O administrador removeu a verificação em duas etapas da conta ", "The administrator removed two-step verification from the account ", ". Se quiser, ative de novo em Configurações > Segurança.", ". If you want, turn it on again in Settings > Security.",
	"O administrador removeu as chaves de acesso da conta ", "The administrator removed the passkeys from the account ", ". Se quiser, ative de novo em Configurações > Segurança.", ". If you want, turn it on again in Settings > Security.",
	"Se não foi você, fale agora com o administrador do e-mail da sua empresa.", "If this wasn't you, talk to your company's email administrator now.",
)

// EmIngles devolve a carta traduzida.
func (c Carta) EmIngles() Carta {
	c.Ingles = true
	for _, t := range []*string{&c.Assunto, &c.Texto, &c.Botao, &c.Fim} {
		*t = cartaEmIngles.Replace(*t)
	}
	return c
}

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

// CartaDeTeste é a do botão "Enviar teste" do painel.
func CartaDeTeste(tema, site string) Carta {
	return Carta{Tema: tema, Site: site, Assunto: "Teste do Hmail",
		Texto: "Olá!\n\nEsta é uma mensagem de teste.\n\nSe você está vendo esta mensagem, é porque o seu mailcow está enviando os e-mails corretamente."}
}

// CartaDoMailcow é a carta de recuperação que o próprio mailcow manda, com a identidade do Hmail. O
// mailcow troca {{username}}, {{link}} e {{token_lifetime}}; a data ficaria em inglês, e não entra.
func CartaDoMailcow(tema, site string, ingles bool) (assunto, texto, html string, err error) {
	const lugar = "https://link.invalid/" // as chaves não passariam pelo modelo dentro de um endereço
	c := Carta{Tema: tema, Site: site, Assunto: "Crie uma senha nova para {{username}}",
		Texto: "Olá!\n\nRecebemos um pedido para criar uma senha nova para a conta {{username}}.", Botao: "Criar senha nova", Link: lugar,
		Fim: "O link vale por {{token_lifetime}} minutos e só pode ser usado uma vez.\n\nSe não foi você, ignore esta mensagem: a senha continua a mesma."}
	if ingles {
		c = c.EmIngles()
	}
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
			frase := "Está em outro aparelho? Digite este código na página: "
			if c.Ingles {
				frase = "On another device? Enter this code on the page: "
			}
			t += "\n\n" + frase + c.Codigo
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
