package correio

import (
	"bytes"
	"html/template"
	"io"
	"strings"
	"time"

	"github.com/emersion/go-message/mail"

	"hmail/interno/lingua"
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
	Saida, SaidaDe string // link discreto no fim, como o de parar de receber: o texto e o endereço
	Tema, Site     string // o tema e o endereço de onde vem o logotipo
	Lingua         lingua.Lingua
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
<html lang="{{or .Lingua "pt-BR"}}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="{{.Esquema}}"><meta name="supported-color-schemes" content="{{.Esquema}}"><title>{{.Assunto}}</title>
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
{{end}}{{if .Codigo}}{{if .Link}}<p style="margin:0 0 8px">{{.OutroAparelho}}</p>
{{end}}<p style="margin:0 0 24px;font:bold 28px Consolas,Menlo,monospace;letter-spacing:3px">{{.Codigo}}</p>
{{end}}{{range paragrafos .Fim}}<p class="suave" style="margin:0 0 12px;font-size:14px;color:{{$c.Suave}}">{{.}}</p>
{{end}}{{if .Saida}}<p class="suave" style="margin:0 0 12px;font-size:14px;color:{{$c.Suave}}"><a class="suave" href="{{.SaidaDe}}" style="color:{{$c.Suave}}">{{.Saida}}</a></p>
{{end}}</td></tr></table></td></tr></table></body></html>
`))

// Os trechos das cartas em português, inglês e alemão. O que fica entre eles (contas e códigos) não muda.
var trechosDasCartas = [][3]string{
	{"Olá!", "Hello!", "Guten Tag!"},
	{" compartilhou uma nota com você", " shared a note with you", " hat eine Notiz für Sie freigegeben"},
	{"Abrir a nota", "Open the note", "Notiz öffnen"},
	{"Vocês dois veem e editam a mesma nota. Para não receber notas de outras pessoas, desative o compartilhamento nas configurações das notas.", "You both see and edit the same note. To stop receiving notes from other people, turn sharing off in the notes settings.", "Sie beide sehen und bearbeiten dieselbe Notiz. Wenn Sie keine Notizen von anderen erhalten möchten, deaktivieren Sie die Freigabe in den Einstellungen der Notizen."},
	{"Esta é uma mensagem de teste.", "This is a test message.", "Dies ist eine Testnachricht."},
	{"Se você está vendo esta mensagem, é porque o seu mailcow está enviando os e-mails corretamente.", "If you are seeing this message, your mailcow is sending emails correctly.", "Wenn Sie diese Nachricht sehen, sendet Ihr mailcow die E-Mails richtig."},
	{"Teste do Hmail", "Hmail test", "Test von Hmail"},
	{"Crie uma senha nova para o painel do Hmail", "Create a new password for the Hmail panel", "Neues Passwort für die Verwaltung von Hmail festlegen"},
	{"Crie uma senha nova para ", "Create a new password for ", "Neues Passwort für "},
	{"Recebemos um pedido para criar uma senha nova para a conta ", "We received a request to create a new password for the account ", "Angefordert wurde ein neues Passwort für das Konto "},
	{"Criar senha nova", "Create new password", "Neues Passwort festlegen"},
	{"O link vale por {{token_lifetime}} minutos e só pode ser usado uma vez.", "The link is valid for {{token_lifetime}} minutes and can be used only once.", "Der Link gilt {{token_lifetime}} Minuten und kann nur einmal verwendet werden."},
	{"O link e o código valem por 15 minutos e só podem ser usados uma vez.", "The link and the code are valid for 15 minutes and can be used only once.", "Der Link und der Code gelten 15 Minuten und können nur einmal verwendet werden."},
	{"Se não foi você, ignore esta mensagem: a senha continua a mesma.", "If this wasn't you, ignore this message: the password stays the same.", "Wenn Sie das nicht waren, ignorieren Sie diese Nachricht: Das Passwort bleibt unverändert."},
	{" Ninguém da equipe vai pedir esse código.", " Nobody from the team will ask for this code.", " Niemand aus dem Team wird Sie nach diesem Code fragen."},
	{"Código do Hmail: ", "Hmail code: ", "Hmail-Code: "},
	{"Você está cadastrando este endereço como e-mail de segurança da conta ", "You are registering this address as the security email of the account ", "Sie hinterlegen diese Adresse gerade als Sicherheits-E-Mail-Adresse für das Konto "},
	{". Para confirmar, digite este código no Hmail:", ". To confirm, enter this code in Hmail:", ". Geben Sie zur Bestätigung diesen Code in Hmail ein:"},
	{"Ele vale por 15 minutos. Se não foi você, ignore esta mensagem.", "It is valid for 15 minutes. If this wasn't you, ignore this message.", "Er gilt 15 Minuten. Wenn Sie das nicht waren, ignorieren Sie diese Nachricht."},
	{"O e-mail de segurança da sua conta mudou", "Your account's security email has changed", "Die Sicherheits-E-Mail-Adresse Ihres Kontos wurde geändert"},
	{"O e-mail de segurança da sua conta foi removido", "Your account's security email was removed", "Die Sicherheits-E-Mail-Adresse Ihres Kontos wurde entfernt"},
	{"O e-mail de segurança da conta ", "The security email of the account ", "Die Sicherheits-E-Mail-Adresse des Kontos "},
	{" agora é ", " is now ", " ist jetzt "},
	{" quer encaminhar para este endereço uma cópia dos e-mails que recebe. Para autorizar, digite este código no Hmail:", " wants to forward a copy of its incoming emails to this address. To allow it, enter this code in Hmail:", " möchte eine Kopie der eingehenden E-Mails an diese Adresse weiterleiten. Um das zu erlauben, geben Sie diesen Code in Hmail ein:"},
	{"Ele vale por 15 minutos. Se você não conhece este pedido, ignore a mensagem: sem o código, nada é encaminhado.", "It is valid for 15 minutes. If you don't recognize this request, ignore this message: without the code, nothing is forwarded.", "Er gilt 15 Minuten. Wenn Sie diese Anfrage nicht kennen, ignorieren Sie die Nachricht: Ohne den Code wird nichts weitergeleitet."},
	{"Sua conta está encaminhando os e-mails", "Your account is forwarding its emails", "Ihr Konto leitet E-Mails weiter"},
	{" agora encaminha uma cópia dos e-mails que recebe para ", " now forwards a copy of its incoming emails to ", " leitet jetzt eine Kopie der eingehenden E-Mails weiter an "},
	{". Para mudar, abra Configurações > Encaminhamento.", ". To change this, open Settings > Forwarding.", ". Um das zu ändern, öffnen Sie Einstellungen > Weiterleitung."},
	{"A conta ", "The account ", "Das Konto "},
	{" não tem mais e-mail de segurança.", " no longer has a security email.", " hat keine Sicherheits-E-Mail-Adresse mehr."},
	{"A senha da sua conta mudou", "Your account password has changed", "Das Passwort Ihres Kontos wurde geändert"},
	{"A senha da conta ", "The password of the account ", "Das Passwort des Kontos "},
	{" foi trocada no Hmail. Os outros aparelhos precisam entrar de novo com a senha nova.", " was changed in Hmail. Your other devices need to sign in again with the new password.", " wurde in Hmail geändert. Ihre anderen Geräte müssen sich mit dem neuen Passwort anmelden."},
	{"Uma senha nova foi criada para a conta ", "A new password was created for the account ", "Festgelegt wurde ein neues Passwort für das Konto "},
	{", a partir do e-mail de segurança. Todos os aparelhos precisam entrar de novo.", ", using the security email. All devices need to sign in again.", ", und zwar über die Sicherheits-E-Mail-Adresse. Alle Geräte müssen sich neu anmelden."},
	{"A verificação em duas etapas foi ativada", "Two-step verification was turned on", "Die Zwei-Faktor-Authentifizierung wurde aktiviert"},
	{"A proteção da sua conta mudou", "Your account protection changed", "Der Schutz Ihres Kontos hat sich geändert"},
	{". Se quiser, ative de novo em Meu perfil.", ". If you want, turn it on again in My profile.", ". Bei Bedarf aktivieren Sie den Schutz wieder unter „Mein Profil“."},
	{" (painel do administrador)", " (admin panel)", " (Verwaltung)"},
	{"Você está cadastrando este endereço como e-mail de recuperação da conta ", "You are setting this address as the recovery email of the account ", "Sie hinterlegen diese Adresse gerade als Wiederherstellungs-E-Mail-Adresse für das Konto "},
	{"O e-mail de recuperação do painel foi removido", "The panel's recovery email was removed", "Die Wiederherstellungs-E-Mail-Adresse der Verwaltung wurde entfernt"},
	{"O e-mail de recuperação do painel mudou", "The panel's recovery email has changed", "Die Wiederherstellungs-E-Mail-Adresse der Verwaltung wurde geändert"},
	{" não tem mais e-mail de recuperação.", " no longer has a recovery email.", " hat keine Wiederherstellungs-E-Mail-Adresse mehr."},
	{"O e-mail de recuperação da conta ", "The recovery email of the account ", "Die Wiederherstellungs-E-Mail-Adresse des Kontos "},
	{"A senha do painel mudou", "Your panel password has changed", "Das Passwort der Verwaltung wurde geändert"},
	{" foi trocada. Os outros aparelhos precisam entrar de novo com a senha nova.", " was changed. Your other devices need to sign in again with the new password.", " wurde geändert. Ihre anderen Geräte müssen sich mit dem neuen Passwort anmelden."},
	{", a partir do e-mail de recuperação. Todos os aparelhos precisam entrar de novo.", ", using the recovery email. All devices need to sign in again.", ", und zwar über die Wiederherstellungs-E-Mail-Adresse. Alle Geräte müssen sich neu anmelden."},
	{"Se não foi você, troque agora a senha do painel.", "If this wasn't you, change your panel password now.", "Wenn Sie das nicht waren, ändern Sie jetzt das Passwort der Verwaltung."},
	{"A verificação em duas etapas foi desativada", "Two-step verification was turned off", "Die Zwei-Faktor-Authentifizierung wurde deaktiviert"},
	{" agora pede um código do aplicativo autenticador para entrar no Hmail.", " now asks for a code from the authenticator app to sign in to Hmail.", " fragt bei der Anmeldung in Hmail jetzt nach einem Code der Authentifizierungs-App."},
	{" voltou a pedir só a senha para entrar no Hmail.", " now asks only for the password to sign in to Hmail.", " fragt bei der Anmeldung in Hmail wieder nur nach dem Passwort."},
	{"O aplicativo autenticador da sua conta mudou", "Your account's authenticator app has changed", "Die Authentifizierungs-App Ihres Kontos wurde gewechselt"},
	{" agora usa outro aplicativo autenticador. Os códigos do anterior não valem mais.", " now uses another authenticator app. Codes from the previous one no longer work.", " verwendet jetzt eine andere Authentifizierungs-App. Die Codes der vorigen gelten nicht mehr."},
	{"Um código de recuperação foi usado", "A recovery code was used", "Ein Wiederherstellungscode wurde verwendet"},
	{"Alguém entrou na conta ", "Someone signed in to the account ", "Jemand hat sich beim Konto "},
	{" com um dos seus códigos de recuperação. Cada um vale uma vez só.", " with one of your recovery codes. Each one works only once.", " mit einem Ihrer Wiederherstellungscodes angemeldet. Jeder gilt nur einmal."},
	{"Uma chave de acesso foi criada", "A passkey was created", "Ein Passkey wurde erstellt"},
	{" tem uma chave de acesso nova: ", " has a new passkey: ", " hat einen neuen Passkey: "},
	{"Chave de acesso", "Passkey", "Passkey"},
	{"Senhas da Apple", "Apple Passwords", "Apple Passwörter"},
	{". Com ela, dá para entrar no Hmail sem digitar a senha.", ". It lets you sign in to Hmail without typing the password.", ". Damit ist die Anmeldung bei Hmail ohne Passwort möglich."},
	{"O administrador removeu a verificação em duas etapas e as chaves de acesso da conta ", "The administrator removed two-step verification and the passkeys from the account ", "Der Administrator hat Folgendes entfernt: die Zwei-Faktor-Authentifizierung und die Passkeys des Kontos "},
	{". Se quiser, ative de novo em Configurações > Segurança.", ". If you want, turn it on again in Settings > Security.", ". Bei Bedarf aktivieren Sie den Schutz wieder unter Einstellungen > Sicherheit."},
	{"O administrador removeu a verificação em duas etapas da conta ", "The administrator removed two-step verification from the account ", "Der Administrator hat Folgendes entfernt: die Zwei-Faktor-Authentifizierung des Kontos "},
	{"O administrador removeu as chaves de acesso da conta ", "The administrator removed the passkeys from the account ", "Der Administrator hat Folgendes entfernt: die Passkeys des Kontos "},
	{"Se não foi você, fale agora com o administrador do e-mail da sua empresa.", "If this wasn't you, talk to your company's email administrator now.", "Wenn Sie das nicht waren, wenden Sie sich sofort an den E-Mail-Administrator Ihres Unternehmens."},
}

var cartaEm = map[lingua.Lingua]*strings.Replacer{lingua.EN: trocas(1), lingua.DE: trocas(2)}

func trocas(n int) *strings.Replacer {
	var r []string
	for _, t := range trechosDasCartas {
		r = append(r, t[0], t[n])
	}
	return strings.NewReplacer(r...)
}

// Em devolve a carta traduzida.
func (c Carta) Em(l lingua.Lingua) Carta {
	c.Lingua = l
	if r := cartaEm[l]; r != nil {
		for _, t := range []*string{&c.Assunto, &c.Texto, &c.Botao, &c.Fim} {
			*t = r.Replace(*t)
		}
	}
	return c
}

func (c Carta) outroAparelho() string {
	return c.Lingua.Diz("Está em outro aparelho? Digite este código na página:", "On another device? Enter this code on the page:", "Anderes Gerät? Geben Sie diesen Code auf der Seite ein:")
}

// html monta a carta no tema dela (claro, escuro ou auto).
func (c Carta) html() (string, error) {
	x := struct {
		Carta
		Cores   coresCarta
		Esquema string
		Auto    bool

		OutroAparelho string
	}{c, cartaClara, "light", c.Tema == "auto", c.outroAparelho()}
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
func CartaDoMailcow(tema, site string, l lingua.Lingua) (assunto, texto, html string, err error) {
	const lugar = "https://link.invalid/" // as chaves não passariam pelo modelo dentro de um endereço
	c := Carta{Tema: tema, Site: site, Assunto: "Crie uma senha nova para {{username}}",
		Texto: "Olá!\n\nRecebemos um pedido para criar uma senha nova para a conta {{username}}.", Botao: "Criar senha nova", Link: lugar,
		Fim: "O link vale por {{token_lifetime}} minutos e só pode ser usado uma vez.\n\nSe não foi você, ignore esta mensagem: a senha continua a mesma."}
	c = c.Em(l)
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
			t += "\n\n" + c.outroAparelho() + " " + c.Codigo
		} else {
			t += "\n\n" + c.Codigo
		}
	}
	if c.Fim != "" {
		t += "\n\n" + c.Fim
	}
	if c.Saida != "" {
		t += "\n\n" + c.Saida + ": " + c.SaidaDe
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
