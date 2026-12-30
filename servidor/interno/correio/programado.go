package correio

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/textproto"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/emersion/go-imap/v2"
	gomail "github.com/emersion/go-message/mail"
)

// O envio programado: a mensagem pronta espera numa pasta do próprio mailcow, e o banco
// guarda só a hora e a senha cifrada, que existe até ela sair ou ser cancelada.

const (
	maxProgramados = 100
	maxPrazo       = 5 * 366 * 24 * time.Hour
	maxAtraso      = 24 * time.Hour // mais tarde que isso, mandar já não faz sentido
)

// Cofre cifra a senha para o servidor poder usá-la com a pessoa fora.
type Cofre interface {
	Guardar(senha, id string) ([]byte, error)
	Recuperar(cifrada []byte, id string) (string, error)
}

const errSenhaMudou = ErrPedido("a senha da sua conta mudou depois que ela foi programada. Programe de novo")

// Programar guarda a mensagem para sair na hora marcada.
func (c *Conta) Programar(ctx context.Context, m *Composicao, quando time.Time) (string, error) {
	quando = quando.UTC().Truncate(time.Second)
	if quando.Before(time.Now().Add(30 * time.Second)) {
		return "", ErrPedido("escolha uma hora no futuro")
	}
	if quando.After(time.Now().Add(maxPrazo)) {
		return "", ErrPedido("escolha uma data nos próximos cinco anos")
	}
	if err := c.arrumar(ctx, m, true); err != nil {
		return "", err
	}
	var n int
	if err := c.g.BD.QueryRowContext(ctx, `SELECT COUNT(*) FROM envios WHERE conta_id = ? AND quando IS NOT NULL AND pendente`, c.ID).Scan(&n); err != nil {
		return "", err
	}
	if n >= maxProgramados {
		return "", ErrPedido(fmt.Sprintf("o limite é de %d mensagens programadas", maxProgramados))
	}
	msg, err := c.montar(m, c.nomeDe(ctx, m.De), quando, true, c.leitorDeAnexos(ctx, m.Ref))
	if err != nil {
		return "", err
	}
	id := aleatorio()
	senha, err := c.g.Cofre.Guardar(c.senha, id)
	if err != nil {
		return "", err
	}
	c.rascunhomu.Lock()
	defer c.rascunhomu.Unlock()
	antiga := m.Ref
	err = c.escrita.usar(ctx, func(s *sessaoIMAP) error {
		p, err := c.pastaDe(ctx, s, Programados, PastaProgramados)
		if err != nil {
			return err
		}
		d, err := s.anexar(p.caminho, msg, imap.FlagDraft, imap.FlagSeen)
		if err != nil {
			return err
		}
		if d.UID == 0 {
			return errors.New("o servidor não informou o número da mensagem (UIDPLUS)")
		}
		ref := refRascunho{p.id, d.UIDValidity, d.UID}.String()
		if _, err := c.g.BD.ExecContext(ctx, `INSERT INTO envios (id, conta_id, ref, assunto, quando, origem, senha, mid) VALUES (?,?,?,?,?,?,?,?)`,
			id, c.ID, ref, limpar(m.Assunto, 300), quando, m.Origem, senha, m.ID); err != nil {
			if e := c.apagarRef(ctx, s, ref); e != nil {
				c.log.Error("tirando a mensagem que não pôde ser programada", "erro", e)
			}
			return err
		}
		m.Ref = ref
		// Daqui em diante ela está programada; um rascunho que sobre não muda isso.
		if err := c.apagarRef(ctx, s, antiga); err != nil {
			c.log.Warn("apagando o rascunho da mensagem programada", "erro", err)
		}
		return nil
	})
	c.mudou()
	c.Sincronizar()
	if err != nil {
		return "", err
	}
	c.g.acordarAgenda()
	return id, nil
}

// CancelarProgramado devolve a mensagem para os rascunhos. Vale pelo número do envio (logo
// depois de programar) ou pelo da mensagem; devolve a referência do rascunho.
func (c *Conta) CancelarProgramado(ctx context.Context, envio string, mensagem int64) (string, error) {
	var ref string
	if envio != "" {
		if err := c.g.BD.QueryRowContext(ctx, `SELECT ref FROM envios WHERE id = ? AND conta_id = ? AND quando IS NOT NULL`, envio, c.ID).Scan(&ref); errors.Is(err, sql.ErrNoRows) {
			return "", ErrPedido("a mensagem já foi enviada")
		} else if err != nil {
			return "", err
		}
	} else {
		var r refRascunho
		var uid uint32
		err := c.g.BD.QueryRowContext(ctx, `SELECT p.id, p.uidvalidity, c.uid FROM copias c JOIN pastas p ON p.id = c.pasta_id WHERE p.conta_id = ? AND c.mensagem_id = ? AND p.papel = 'programados' ORDER BY c.uid DESC LIMIT 1`,
			c.ID, mensagem).Scan(&r.pasta, &r.validade, &uid)
		if errors.Is(err, sql.ErrNoRows) {
			return "", ErrPedido("esta mensagem não está mais programada")
		} else if err != nil {
			return "", err
		}
		r.uid = imap.UID(uid)
		ref = r.String()
	}
	// Quem apaga a linha primeiro (aqui ou na hora do envio) é quem decide.
	res, err := c.g.BD.ExecContext(ctx, `DELETE FROM envios WHERE conta_id = ? AND ref = ? AND (NOT iniciado OR NOT pendente)`, c.ID, ref)
	if err != nil {
		return "", err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		var saindo int
		if err := c.g.BD.QueryRowContext(ctx, `SELECT COUNT(*) FROM envios WHERE conta_id = ? AND ref = ? AND pendente`, c.ID, ref).Scan(&saindo); err != nil {
			return "", err
		}
		if saindo > 0 || envio != "" {
			return "", ErrPedido("a mensagem já foi enviada")
		}
	}
	nova, err := c.paraRascunhos(ctx, ref)
	c.mudou()
	c.Sincronizar()
	return nova, err
}

// paraRascunhos tira a mensagem da pasta dos programados.
func (c *Conta) paraRascunhos(ctx context.Context, ref string) (nova string, err error) {
	c.rascunhomu.Lock()
	defer c.rascunhomu.Unlock()
	err = c.escrita.usar(ctx, func(s *sessaoIMAP) error {
		p, err := c.pastaDe(ctx, s, Rascunhos, "Drafts")
		if err != nil {
			return err
		}
		r, ok, err := c.abrirRef(ctx, s, ref)
		if err != nil {
			return err
		}
		if !ok {
			return ErrPedido("esta mensagem não está mais programada")
		}
		if r.pasta == p.id {
			nova = ref
			return nil
		}
		d, err := s.mover([]imap.UID{r.uid}, p.caminho)
		if err != nil {
			return erroCota(err)
		}
		uid := d[r.uid]
		if uid == 0 {
			return ErrPedido("esta mensagem não existe mais")
		}
		sel, err := s.selecionar(p.caminho)
		if err != nil {
			return err
		}
		nova = refRascunho{p.id, sel.UIDValidity, uid}.String()
		c.bdmu.Lock()
		defer c.bdmu.Unlock()
		_, err = c.g.BD.ExecContext(ctx, `UPDATE IGNORE copias SET pasta_id = ?, uid = ? WHERE pasta_id = ? AND uid = ?`, p.id, uint32(uid), r.pasta, uint32(r.uid))
		return err
	})
	return
}

// horas são os envios ainda marcados: referência → quando.
func (c *Conta) horas(ctx context.Context) (map[string]time.Time, error) {
	rs, err := c.g.BD.QueryContext(ctx, `SELECT ref, quando FROM envios WHERE conta_id = ? AND quando IS NOT NULL AND pendente`, c.ID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r := map[string]time.Time{}
	for rs.Next() {
		var ref string
		var q time.Time
		if err := rs.Scan(&ref, &q); err != nil {
			return nil, err
		}
		r[ref] = q
	}
	return r, rs.Err()
}

// RenovarSenhas troca a senha guardada dos envios programados: a pessoa pode tê-la mudado
// depois de programar.
func (g *Gerente) RenovarSenhas(ctx context.Context, contaID int64, senha string) error {
	rs, err := g.BD.QueryContext(ctx, `SELECT id FROM envios WHERE conta_id = ? AND quando IS NOT NULL AND pendente AND NOT iniciado`, contaID)
	if err != nil {
		return err
	}
	var ids []string
	for rs.Next() {
		var id string
		if err := rs.Scan(&id); err != nil {
			rs.Close()
			return err
		}
		ids = append(ids, id)
	}
	rs.Close()
	for _, id := range ids {
		b, err := g.Cofre.Guardar(senha, id)
		if err != nil {
			return err
		}
		if _, err := g.BD.ExecContext(ctx, `UPDATE envios SET senha = ? WHERE id = ? AND NOT iniciado`, b, id); err != nil {
			return err
		}
	}
	return rs.Err()
}

func (g *Gerente) acordarAgenda() {
	select {
	case g.agenda <- struct{}{}:
	default:
	}
}

// Agenda manda as mensagens programadas quando chega a hora. Roda até ctx acabar e espera
// os envios em andamento.
func (g *Gerente) Agenda(ctx context.Context) {
	vagas := make(chan struct{}, 4)
	var mu sync.Mutex
	adiados := map[string]time.Time{} // falharam por enquanto; só tentar depois da hora
	defer func() {
		for range cap(vagas) {
			vagas <- struct{}{}
		}
	}()
	for {
		espera := time.Minute
		var prox sql.NullTime
		if err := g.BD.QueryRowContext(ctx, `SELECT MIN(quando) FROM envios WHERE quando IS NOT NULL AND pendente AND NOT iniciado`).Scan(&prox); err == nil && prox.Valid {
			espera = min(espera, max(0, time.Until(prox.Time)))
		}
		mu.Lock()
		if len(adiados) > 0 {
			espera = max(espera, 5*time.Second)
		}
		mu.Unlock()
		select {
		case <-ctx.Done():
			return
		case <-g.agenda:
			continue
		case <-time.After(espera):
		}
		rs, err := g.BD.QueryContext(ctx, `SELECT e.id, e.conta_id, c.email FROM envios e JOIN contas c ON c.id = e.conta_id
			WHERE e.quando <= UTC_TIMESTAMP() AND e.pendente AND NOT e.iniciado ORDER BY e.quando LIMIT 50`)
		if err != nil {
			if ctx.Err() == nil {
				slog.Error("lendo os envios programados", "erro", err)
				time.Sleep(5 * time.Second)
			}
			continue
		}
		type item struct {
			id    string
			conta int64
			email string
		}
		var vez []item
		for rs.Next() {
			var x item
			if rs.Scan(&x.id, &x.conta, &x.email) == nil {
				vez = append(vez, x)
			}
		}
		rs.Close()
		for _, x := range vez {
			mu.Lock()
			t := adiados[x.id]
			if !time.Now().Before(t) {
				delete(adiados, x.id)
			}
			mu.Unlock()
			if time.Now().Before(t) {
				continue
			}
			select {
			case vagas <- struct{}{}:
			case <-ctx.Done():
				return
			}
			res, err := g.BD.ExecContext(ctx, `UPDATE envios SET iniciado = TRUE WHERE id = ? AND NOT iniciado`, x.id)
			if n := int64(0); err == nil {
				if n, _ = res.RowsAffected(); n == 1 {
					go func() {
						defer func() { <-vagas }()
						if g.enviarProgramado(x.id, x.conta, x.email) {
							mu.Lock()
							adiados[x.id] = time.Now().Add(time.Minute)
							mu.Unlock()
							if _, err := g.BD.ExecContext(context.Background(), `UPDATE envios SET iniciado = FALSE WHERE id = ?`, x.id); err != nil {
								slog.Error("adiando o envio programado", "erro", err)
							}
						}
					}()
					continue
				}
			}
			<-vagas // cancelada neste instante
		}
	}
}

// temporario: nada saiu e tentar de novo mais tarde pode resolver.
func temporario(err error) bool {
	var t recusaTemporaria
	var ep ErrPedido
	return errors.As(err, &t) || !errors.As(err, &ep)
}

// enviarProgramado devolve verdadeiro se nada saiu e vale tentar daqui a pouco.
func (g *Gerente) enviarProgramado(id string, contaID int64, email string) (adiar bool) {
	ctx, cancela := context.WithTimeout(context.Background(), 6*time.Minute)
	defer cancela()
	log := slog.With("conta", contaID, "envio", id)
	var quando time.Time
	var cifrada []byte
	if err := g.BD.QueryRowContext(ctx, `SELECT quando, senha FROM envios WHERE id = ?`, id).Scan(&quando, &cifrada); err != nil {
		log.Error("lendo o envio programado", "erro", err)
		return true
	}
	c, err := g.contaDaAgenda(contaID, email, cifrada, id)
	if err == nil && time.Since(quando) > maxAtraso {
		err = ErrPedido("o Hmail estava fora do ar na hora marcada")
	}
	if err == nil {
		if err = c.entregarProgramada(ctx, id); errors.Is(err, ErrSenhaEnvio) {
			err = errSenhaMudou
		}
	}
	switch {
	case err == nil:
		if _, err := g.BD.ExecContext(ctx, `DELETE FROM envios WHERE id = ?`, id); err != nil {
			log.Error("dando baixa no envio programado", "erro", err)
		}
		c.avisar(Evento{Tipo: "enviada", Envio: id})
	case temporario(err) && time.Since(quando) < maxAtraso:
		log.Warn("envio programado adiado; nova tentativa em um minuto", "erro", err)
		return true
	default:
		log.Warn("a mensagem programada não saiu", "erro", err)
		texto := "o servidor de envio não respondeu"
		var ep ErrPedido
		if errors.As(err, &ep) {
			texto = ep.Error()
		}
		if _, err := g.BD.ExecContext(ctx, `UPDATE envios SET pendente = FALSE, senha = NULL, erro = ? WHERE id = ?`, limpar(texto, 500), id); err != nil {
			log.Error("registrando a falha do envio programado", "erro", err)
		}
		if c == nil {
			return false // sem a senha não há como mexer na caixa; a pessoa vê o aviso quando entrar
		}
		var ref string
		if g.BD.QueryRowContext(ctx, `SELECT ref FROM envios WHERE id = ?`, id).Scan(&ref) == nil {
			if nova, err := c.paraRascunhos(ctx, ref); err == nil {
				g.BD.ExecContext(ctx, `UPDATE envios SET ref = ? WHERE id = ?`, nova, id)
			}
		}
		c.avisar(Evento{Tipo: "falha-envio"})
	}
	c.mudou()
	c.Sincronizar()
	return false
}

// contaDaAgenda usa a conta já aberta ou a abre com a senha guardada. A senha é conferida
// antes: uma antiga não pode derrubar as sessões de quem já entrou com a nova.
func (g *Gerente) contaDaAgenda(id int64, email string, cifrada []byte, envio string) (*Conta, error) {
	g.mu.Lock()
	c := g.contas[id]
	g.mu.Unlock()
	if c != nil {
		c.tocar()
		return c, nil
	}
	senha, err := g.Cofre.Recuperar(cifrada, envio)
	if err != nil {
		return nil, ErrPedido("o segredo do Hmail mudou depois que ela foi programada. Programe de novo")
	}
	if err := g.Servidor().Conferir(email, senha); errors.Is(err, ErrSenha) {
		return nil, errSenhaMudou
	} else if err != nil {
		return nil, err
	}
	return g.Conta(id, email, senha), nil
}

func (c *Conta) entregarProgramada(ctx context.Context, id string) error {
	var ref, mid string
	var origem int64
	if err := c.g.BD.QueryRowContext(ctx, `SELECT ref, mid, origem FROM envios WHERE id = ?`, id).Scan(&ref, &mid, &origem); err != nil {
		return err
	}
	bruta, ref, err := c.lerProgramada(ctx, ref, mid)
	if err != nil {
		return err
	}
	if bruta == nil { // apagada pela pessoa, aqui ou em outro programa: é uma desistência
		c.log.Info("a mensagem programada foi apagada antes da hora")
		return nil
	}
	k, err := separar(bruta)
	if err != nil {
		return ErrPedido("a mensagem programada foi alterada por outro programa e não pôde ser lida")
	}
	h := gomail.Header{Header: k.cab}
	var para []string
	for _, campo := range []string{"To", "Cc", "Bcc"} {
		as, err := h.AddressList(campo)
		if err != nil {
			return ErrPedido("os destinatários não puderam ser lidos")
		}
		for _, a := range as {
			if !slices.Contains(para, a.Address) {
				para = append(para, a.Address)
			}
		}
	}
	de := c.Email
	if as := k.pessoas("From"); len(as) > 0 {
		de = as[0].Email
	}
	if len(para) == 0 || !slices.Contains(c.Enderecos(ctx), de) {
		return ErrPedido("a mensagem ficou sem destinatário ou com um remetente que não é mais seu")
	}
	agora := time.Now()
	m := &Composicao{Ref: ref, De: de, Origem: origem}
	if r := k.ids("In-Reply-To"); len(r) > 0 {
		m.RespostaA = r[0]
	}
	if r := k.ids("X-Forwarded-Message-Id"); len(r) > 0 {
		m.Encaminha = r[0]
	}
	return c.despacharPronta(ctx, m, slices.Concat(k.pessoas("To"), k.pessoas("Cc"), k.pessoas("Bcc")), para, trocarCabecalho(bruta, agora, "Bcc", "X-Forwarded-Message-Id"), trocarCabecalho(bruta, agora))
}

// lerProgramada lê a mensagem pela referência ou, se a pasta foi recriada, pelo Message-ID.
func (c *Conta) lerProgramada(ctx context.Context, ref, mid string) (bruta []byte, onde string, err error) {
	err = c.escrita.usar(ctx, func(s *sessaoIMAP) error {
		p, err := c.pastaDe(ctx, s, Programados, PastaProgramados)
		if err != nil {
			return err
		}
		d, err := s.selecionar(p.caminho)
		if err != nil {
			return err
		}
		ler := func(uid imap.UID) error {
			ms, err := s.Fetch(imap.UIDSetNum(uid), &imap.FetchOptions{UID: true, BodySection: []*imap.FetchItemBodySection{{Peek: true}}}).Collect()
			if err == nil && len(ms) > 0 && len(ms[0].BodySection) > 0 {
				bruta, onde = ms[0].BodySection[0].Bytes, refRascunho{p.id, d.UIDValidity, uid}.String()
			}
			return err
		}
		if r, ok := lerRefTexto(ref); ok && r.pasta == p.id && r.validade == d.UIDValidity {
			if err := ler(r.uid); err != nil || bruta != nil {
				return err
			}
		}
		x, err := s.UIDSearch(&imap.SearchCriteria{Header: []imap.SearchCriteriaHeaderField{{Key: "Message-ID", Value: "<" + mid + ">"}}}, nil).Wait()
		if err != nil {
			return err
		}
		if us := x.AllUIDs(); len(us) > 0 {
			return ler(us[len(us)-1])
		}
		return nil
	})
	return
}

// trocarCabecalho tira campos do cabeçalho e põe a data do envio, sem tocar no resto.
func trocarCabecalho(msg []byte, data time.Time, tirar ...string) []byte {
	fim := bytes.Index(msg, []byte("\r\n\r\n"))
	if fim < 0 {
		return msg
	}
	var b bytes.Buffer
	pular := false
	for l := range bytes.SplitAfterSeq(msg[:fim+2], []byte("\r\n")) {
		if len(l) == 0 {
			continue
		}
		if l[0] != ' ' && l[0] != '\t' {
			nome, _, _ := bytes.Cut(l, []byte(":"))
			campo := textproto.CanonicalMIMEHeaderKey(string(bytes.TrimSpace(nome)))
			pular = slices.ContainsFunc(tirar, func(t string) bool { return strings.EqualFold(t, campo) })
			if campo == "Date" {
				pular = true
				b.WriteString("Date: " + data.Format("Mon, 02 Jan 2006 15:04:05 -0700") + "\r\n")
			}
		}
		if !pular {
			b.Write(l)
		}
	}
	b.Write(msg[fim+2:])
	return b.Bytes()
}
