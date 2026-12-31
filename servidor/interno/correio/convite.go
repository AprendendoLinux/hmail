package correio

import (
	"bytes"
	"context"
	"strings"
	"time"

	"github.com/emersion/go-message"
	"github.com/emersion/go-message/mail"
)

// Calendario é o arquivo de agenda que veio numa mensagem.
type Calendario struct {
	Dados  []byte
	De     Pessoa
	Outros []string // quem mais aparece como remetente: Sender e Reply-To
	Spam   bool
}

// Calendario devolve nulo se a mensagem não traz nenhum.
func (c *Conta) Calendario(ctx context.Context, mensagem int64) (*Calendario, error) {
	k, err := c.Corpo(ctx, mensagem)
	if err != nil {
		return nil, err
	}
	var melhor *Parte
	for i := range k.Partes {
		p := &k.Partes[i]
		if ehCalendario(p.Tipo, p.Nome) && len(p.dados) > 0 && len(p.dados) < 2<<20 && (melhor == nil || p.Tipo == "text/calendar" && melhor.Tipo != "text/calendar") {
			melhor = p
		}
	}
	if melhor == nil {
		return nil, nil
	}
	r := &Calendario{Dados: melhor.dados}
	if ps := k.pessoas("From"); len(ps) > 0 {
		r.De = ps[0]
	}
	for _, x := range []string{"Sender", "Reply-To"} {
		for _, p := range k.pessoas(x) {
			r.Outros = append(r.Outros, p.Email)
		}
	}
	err = c.g.BD.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM copias x JOIN pastas p ON p.id = x.pasta_id WHERE p.conta_id = ? AND x.mensagem_id = ? AND p.papel IN (?, ?))`, c.ID, mensagem, Spam, Lixeira).Scan(&r.Spam)
	return r, err
}

// EmailDeAgenda é um convite, uma mudança, um cancelamento ou uma resposta.
type EmailDeAgenda struct {
	De, Para             Pessoa
	Assunto, Texto, HTML string
	Metodo               string
	ICS                  []byte
	Automatico           bool   // sem respostas automáticas de volta
	Responder            Pessoa // para quem vão as respostas, se não for o remetente
}

// Montar escreve o e-mail do jeito que os programas de agenda reconhecem: o calendário entre as versões do
// corpo, para mostrarem os botões de resposta, e o mesmo arquivo em anexo, para quem não os mostra.
func (m EmailDeAgenda) Montar(id string) ([]byte, error) {
	var h mail.Header
	h.SetDate(time.Now())
	h.SetAddressList("From", []*mail.Address{{Name: limpar(m.De.Nome, 200), Address: m.De.Email}})
	h.SetAddressList("To", []*mail.Address{{Name: limpar(m.Para.Nome, 200), Address: m.Para.Email}})
	if m.Responder.Email != "" {
		h.SetAddressList("Reply-To", []*mail.Address{{Name: limpar(m.Responder.Nome, 200), Address: m.Responder.Email}})
	}
	h.SetSubject(limpar(m.Assunto, 900))
	h.SetMessageID(id)
	h.Set("X-Mailer", "Hmail")
	if m.Automatico {
		h.Set("Auto-Submitted", "auto-generated")
	}
	h.Set("Mime-Version", "1.0")
	folha := func(tipo string, params map[string]string, cte string, dados []byte, anexo string) parteMIME {
		return func(cria func(message.Header) (*message.Writer, error), h message.Header) error {
			h.SetContentType(tipo, params)
			h.Set("Content-Transfer-Encoding", cte)
			if anexo != "" {
				h.SetContentDisposition("attachment", map[string]string{"filename": anexo})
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
	linhas := func(s string) []byte { return []byte(strings.ReplaceAll(s, "\n", "\r\n") + "\r\n") }
	raiz := varias("multipart/mixed",
		varias("multipart/alternative",
			folha("text/plain", map[string]string{"charset": "utf-8"}, "quoted-printable", linhas(m.Texto), ""),
			folha("text/html", map[string]string{"charset": "utf-8"}, "quoted-printable", linhas(m.HTML), ""),
			folha("text/calendar", map[string]string{"charset": "utf-8", "method": m.Metodo}, "base64", m.ICS, "")),
		folha("application/ics", map[string]string{"name": "convite.ics"}, "base64", m.ICS, "convite.ics"))
	var b bytes.Buffer
	err := raiz(func(h message.Header) (*message.Writer, error) { return message.CreateWriter(&b, h) }, h.Header)
	return b.Bytes(), err
}

// MandarDeAgenda envia pela conta da pessoa. Não fica cópia em Enviados.
func (c *Conta) MandarDeAgenda(m EmailDeAgenda) error {
	_, dom, _ := strings.Cut(m.De.Email, "@")
	b, err := m.Montar(aleatorio() + "@" + dom)
	if err != nil {
		return err
	}
	return c.g.SMTP().Enviar(c.Email, c.senha, m.De.Email, []string{m.Para.Email}, b)
}

// MandarDeAgenda envia um convite pela conta que manda os avisos do Hmail.
func (a Avisos) MandarDeAgenda(m EmailDeAgenda) error {
	m.De.Email = a.De
	_, dom, _ := strings.Cut(a.De, "@")
	b, err := m.Montar(aleatorio() + "@" + dom)
	if err != nil {
		return err
	}
	return a.SMTP.Enviar(a.Email, a.Senha, a.De, []string{m.Para.Email}, b)
}

// NomeDe é o nome que acompanha um dos endereços da pessoa.
func (c *Conta) NomeDe(ctx context.Context, email string) string { return c.nomeDe(ctx, email) }

// ConviteNaoFoi avisa na tela que um convite não chegou a alguém.
func (c *Conta) ConviteNaoFoi(quem string) { c.avisar(Evento{Tipo: "falha-convite", Erro: quem}) }
