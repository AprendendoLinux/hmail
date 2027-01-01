package correio

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/emersion/go-imap/v2"

	"hmail/interno/banco"
)

const (
	loteMensagens = 200
	maxAjudantes  = 3 // conexões extras por caixa na primeira carga
)

// Papéis das pastas. Tudo que não é do sistema é marcador.
const (
	Entrada   = "entrada"
	Enviados  = "enviados"
	Rascunhos = "rascunhos"
	Lixeira   = "lixeira"
	Spam      = "spam"
	Arquivo   = "arquivo"
	Marcador  = "marcador"

	Programados = "programados"
	// PastaProgramados guarda as mensagens à espera da hora. O nome diz o que são também a
	// quem abrir a caixa no Outlook.
	PastaProgramados = "Envios programados"
)

type pasta struct {
	id          int64
	caminho     string
	inscrita    bool // aparece nos programas que só mostram as pastas inscritas
	papel       string
	principal   bool
	uidvalidity uint32
	uidnext     imap.UID
	modseq      uint64
}

func (p *pasta) descarte() bool { return p.papel == Lixeira || p.papel == Spam }

type copia struct {
	mensagem      int64
	lida, estrela bool
}

// respostas diz o que a pessoa já fez com a mensagem. Só liga: ninguém desresponde.
type respostas struct{ respondida, encaminhada bool }

func (r respostas) com(x respostas) respostas {
	return respostas{r.respondida || x.respondida, r.encaminhada || x.encaminhada}
}

// rodada compara todas as pastas com o índice e traz só o que mudou.
func (c *Conta) rodada(ctx context.Context) error {
	// Uma conexão pode congelar sem cair (rede que some, por exemplo). O vigia desiste
	// se o servidor não responder; cada lote recebido dá mais tempo.
	ctx, desistir := context.WithCancelCause(ctx)
	defer desistir(nil)
	vigia := time.AfterFunc(30*time.Second, func() { desistir(errCongelou) })
	defer vigia.Stop()
	err := c.rodadaVigiada(ctx, vigia)
	if err != nil && errors.Is(context.Cause(ctx), errCongelou) {
		return errCongelou
	}
	return err
}

var errCongelou = errors.New("o servidor de e-mail parou de responder")

func (c *Conta) rodadaVigiada(ctx context.Context, vigia *time.Timer) error {
	return c.sinc.usar(ctx, func(s *sessaoIMAP) error {
		// Com uma pasta aberta, o Dovecot responde o STATUS dela com a visão antiga da
		// sessão, e a mudança que acabou de chegar passaria despercebida.
		if s.c.pasta != "" {
			if err := s.Unselect().Wait(); err != nil {
				return err
			}
			s.c.pasta = ""
		}
		conhecidas, err := c.lerPastas(ctx)
		if err != nil {
			return err
		}
		lista, err := s.List("", "*", &imap.ListOptions{
			ReturnSpecialUse: true,
			ReturnSubscribed: true,
			ReturnStatus: &imap.StatusOptions{NumMessages: true, UIDNext: true, UIDValidity: true,
				HighestModSeq: s.Caps().Has(imap.CapCondStore)},
		}).Collect()
		if err != nil {
			return fmt.Errorf("listando pastas: %w", err)
		}
		vigia.Reset(2 * time.Minute)
		pastas, mudouLista, err := c.conferirPastas(ctx, lista, conhecidas)
		if err != nil {
			return err
		}
		totais, err := c.totais(ctx)
		if err != nil {
			return err
		}
		if mudouLista {
			for nome := range conhecidas {
				if pastas[nome] == nil { // apagada ou renomeada: o nome pode voltar
					c.trocarConexoes(s)
					break
				}
			}
		}
		mudou := mudouLista
		// A caixa de entrada vem primeiro: é o que a pessoa está esperando ver.
		slices.SortStableFunc(lista, func(a, b *imap.ListData) int {
			return ordem(a.Mailbox) - ordem(b.Mailbox)
		})
		pendentes, feitos := 0, 0
		type tarefa struct {
			p *pasta
			n int
		}
		var tarefas []tarefa
		for _, l := range lista {
			p, st := pastas[l.Mailbox], l.Status
			if p == nil || st == nil || st.NumMessages == nil {
				continue
			}
			n := int(*st.NumMessages)
			if p.uidvalidity == st.UIDValidity && p.uidnext == st.UIDNext && p.modseq == st.HighestModSeq && totais[p.id] == n && st.HighestModSeq != 0 {
				continue
			}
			tarefas = append(tarefas, tarefa{p, n})
			pendentes += max(0, n-totais[p.id])
		}
		for _, t := range tarefas {
			progresso := func(n int) {
				vigia.Reset(2 * time.Minute)
				feitos += n
				if pendentes > loteMensagens {
					c.avisar(Evento{Tipo: "sincronizando", Feito: min(feitos, pendentes), Total: pendentes})
				}
			}
			vigia.Reset(2 * time.Minute)
			m, err := c.sincronizarPasta(ctx, s, t.p, progresso)
			if sumiu(err) {
				c.log.Info("a pasta foi apagada durante a sincronização", "pasta", t.p.caminho)
				c.Sincronizar() // a próxima rodada já não a encontra na lista
				continue
			}
			if err != nil {
				return fmt.Errorf("pasta %q: %w", t.p.caminho, err)
			}
			mudou = mudou || m
		}
		if len(tarefas) > 0 {
			m, err := c.reconciliar(ctx, s)
			if err != nil {
				return err
			}
			mudou = mudou || m
		}
		if mudou {
			c.bdmu.Lock()
			_, err = c.g.BD.ExecContext(ctx, `DELETE m FROM mensagens m LEFT JOIN copias c ON c.mensagem_id = m.id WHERE m.conta_id = ? AND c.uid IS NULL`, c.ID)
			c.bdmu.Unlock()
			if err != nil {
				return err
			}
		}
		if _, err := c.g.BD.ExecContext(ctx, `UPDATE contas SET sincronizada_em = UTC_TIMESTAMP() WHERE id = ?`, c.ID); err != nil {
			return err
		}
		if pendentes > loteMensagens {
			c.avisar(Evento{Tipo: "pronto"})
		}
		if err := c.classificar(ctx); err != nil { // sem isso, só as seções de importantes ficam incompletas
			c.log.Error("classificando as mensagens", "erro", err)
		}
		if mudou {
			c.mudou()
		}
		return nil
	})
}

// presa diz se a recusa pode ser só desta conexão, que ainda vê uma pasta que foi apagada e recriada.
// O Dovecot responde de dois jeitos: que a pasta sumiu ou "erro interno".
func presa(err error) bool {
	var e *imap.Error
	return sumiu(err) || errors.As(err, &e) && e.Code == imap.ResponseCodeServerBug
}

// sumiu diz se o servidor recusou porque a pasta não existe mais.
func sumiu(err error) bool {
	var e *imap.Error
	return errors.As(err, &e) && e.Type == imap.StatusResponseTypeNo &&
		(e.Code == imap.ResponseCodeNonExistent || strings.Contains(e.Text, "Mailbox doesn't exist") || strings.Contains(e.Text, "deleted under us"))
}

func ordem(caminho string) int {
	if strings.EqualFold(caminho, "INBOX") {
		return 0
	}
	return 1
}

// papelDaPasta usa o uso especial informado pelo servidor.
func papelDaPasta(l *imap.ListData) string {
	if strings.EqualFold(l.Mailbox, "INBOX") {
		return Entrada
	}
	if l.Mailbox == PastaProgramados {
		return Programados
	}
	for _, a := range l.Attrs {
		switch a {
		case imap.MailboxAttrSent:
			return Enviados
		case imap.MailboxAttrDrafts:
			return Rascunhos
		case imap.MailboxAttrTrash:
			return Lixeira
		case imap.MailboxAttrJunk:
			return Spam
		case imap.MailboxAttrArchive:
			return Arquivo
		}
	}
	return Marcador
}

// conferirPastas acerta a tabela de pastas com o que existe no servidor. antes são as que o
// índice tinha quando a lista foi pedida: um marcador criado ou renomeado aqui depois disso
// não está na lista, mas existe.
func (c *Conta) conferirPastas(ctx context.Context, lista []*imap.ListData, antes map[string]*pasta) (map[string]*pasta, bool, error) {
	c.bdmu.Lock()
	defer c.bdmu.Unlock()
	atuais, err := c.lerPastas(ctx)
	if err != nil {
		return nil, false, err
	}
	// Vários programas criam a própria lixeira ("Lixeira", "Itens excluídos"...). Todas
	// contam como lixeira, mas só uma recebe o que excluímos: a padrão do mailcow.
	padrao := map[string]string{Lixeira: "Trash", Enviados: "Sent", Spam: "Junk", Rascunhos: "Drafts", Arquivo: "Archive", Entrada: "INBOX", Programados: PastaProgramados}
	principal := map[string]string{}
	for _, l := range lista {
		pp := papelDaPasta(l)
		if pp != Marcador && (principal[pp] == "" || l.Mailbox == padrao[pp]) {
			principal[pp] = l.Mailbox
		}
	}
	mudou := false
	vistas := map[string]bool{}
	for _, l := range lista {
		if slices.Contains(l.Attrs, imap.MailboxAttrNonExistent) || slices.Contains(l.Attrs, imap.MailboxAttrNoSelect) {
			continue
		}
		vistas[l.Mailbox] = true
		pp := papelDaPasta(l)
		pr := principal[pp] == l.Mailbox
		inscrita := slices.Contains(l.Attrs, imap.MailboxAttrSubscribed)
		sep := "/"
		if l.Delim != 0 {
			sep = string(l.Delim)
		}
		if p := atuais[l.Mailbox]; p == nil {
			r, err := c.g.BD.ExecContext(ctx, `INSERT INTO pastas (conta_id, caminho, separador, papel, principal, inscrita) VALUES (?,?,?,?,?,?)`, c.ID, l.Mailbox, sep, pp, pr, inscrita)
			if err != nil {
				return nil, false, err
			}
			id, _ := r.LastInsertId()
			atuais[l.Mailbox] = &pasta{id: id, caminho: l.Mailbox, papel: pp, principal: pr, inscrita: inscrita}
			mudou = true
		} else if p.papel != pp || p.principal != pr || p.inscrita != inscrita {
			if _, err := c.g.BD.ExecContext(ctx, `UPDATE pastas SET papel = ?, principal = ?, inscrita = ? WHERE id = ?`, pp, pr, inscrita, p.id); err != nil {
				return nil, false, err
			}
			p.papel, p.principal, p.inscrita, mudou = pp, pr, inscrita, true
		}
	}
	for nome, p := range atuais {
		if !vistas[nome] {
			if antes[nome] == nil {
				delete(atuais, nome) // fica para a próxima rodada
				continue
			}
			if _, err := c.g.BD.ExecContext(ctx, `DELETE FROM pastas WHERE id = ?`, p.id); err != nil {
				return nil, false, err
			}
			delete(atuais, nome)
			mudou = true
		}
	}
	return atuais, mudou, nil
}

func (c *Conta) lerPastas(ctx context.Context) (map[string]*pasta, error) {
	rs, err := c.g.BD.QueryContext(ctx, `SELECT id, caminho, papel, principal, inscrita, uidvalidity, uidnext, modseq FROM pastas WHERE conta_id = ?`, c.ID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	m := map[string]*pasta{}
	for rs.Next() {
		p := &pasta{}
		if err := rs.Scan(&p.id, &p.caminho, &p.papel, &p.principal, &p.inscrita, &p.uidvalidity, &p.uidnext, &p.modseq); err != nil {
			return nil, err
		}
		m[p.caminho] = p
	}
	return m, rs.Err()
}

func (c *Conta) totais(ctx context.Context) (map[int64]int, error) {
	rs, err := c.g.BD.QueryContext(ctx, `SELECT c.pasta_id, COUNT(*) FROM copias c JOIN pastas p ON p.id = c.pasta_id WHERE p.conta_id = ? GROUP BY c.pasta_id`, c.ID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	m := map[int64]int{}
	for rs.Next() {
		var id int64
		var n int
		if err := rs.Scan(&id, &n); err != nil {
			return nil, err
		}
		m[id] = n
	}
	return m, rs.Err()
}

func (c *Conta) lerCopias(ctx context.Context, pastaID int64) (map[imap.UID]copia, error) {
	rs, err := c.g.BD.QueryContext(ctx, `SELECT uid, mensagem_id, lida, estrela FROM copias WHERE pasta_id = ?`, pastaID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	m := map[imap.UID]copia{}
	for rs.Next() {
		var u imap.UID
		var x copia
		if err := rs.Scan(&u, &x.mensagem, &x.lida, &x.estrela); err != nil {
			return nil, err
		}
		m[u] = x
	}
	return m, rs.Err()
}

func (c *Conta) sincronizarPasta(ctx context.Context, s *sessaoIMAP, p *pasta, progresso func(int)) (bool, error) {
	// O índice é lido antes de abrir a pasta: tudo que está nele o servidor já confirmou, então
	// aparece na visão que vem a seguir. Na ordem inversa, o que uma ação acabou de copiar
	// pareceria ter sumido do servidor.
	conhecidas, err := c.lerCopias(ctx, p.id)
	if err != nil {
		return false, err
	}
	sel, err := s.selecionar(p.caminho)
	if err != nil {
		return false, err
	}
	mudou := false
	if p.uidvalidity != sel.UIDValidity {
		c.bdmu.Lock()
		var err error
		if p.uidvalidity != 0 { // numa pasta nova, as cópias que já existem são das ações feitas aqui
			c.log.Warn("a pasta foi recriada no servidor; refazendo", "pasta", p.caminho)
			c.trocarConexoes(s)
			_, err = c.g.BD.ExecContext(ctx, `DELETE FROM copias WHERE pasta_id = ?`, p.id)
			clear(conhecidas)
		}
		if err == nil {
			_, err = c.g.BD.ExecContext(ctx, `UPDATE pastas SET uidvalidity = ?, uidnext = 0, modseq = 0 WHERE id = ?`, sel.UIDValidity, p.id)
		}
		c.bdmu.Unlock()
		if err != nil {
			return false, err
		}
		p.uidvalidity, p.uidnext, p.modseq, mudou = sel.UIDValidity, 0, 0, true
	}
	primeira := p.uidnext == 0

	var noServidor []imap.UID
	if sel.NumMessages > 0 {
		d, err := s.UIDSearch(&imap.SearchCriteria{}, nil).Wait()
		if err != nil {
			return false, fmt.Errorf("listando mensagens: %w", err)
		}
		noServidor = d.AllUIDs()
	}
	existe := make(map[imap.UID]bool, len(noServidor))
	var novas []imap.UID
	for _, u := range noServidor {
		existe[u] = true
		if _, ok := conhecidas[u]; !ok {
			novas = append(novas, u)
		}
	}
	// Sem QRESYNC na biblioteca, as exclusões saem desta comparação.
	var sumidas []imap.UID
	for u := range conhecidas {
		if !existe[u] {
			sumidas = append(sumidas, u)
			delete(conhecidas, u)
		}
	}
	if len(sumidas) > 0 {
		c.bdmu.Lock()
		for lote := range slices.Chunk(sumidas, 1000) {
			if _, err := c.g.BD.ExecContext(ctx, `DELETE FROM copias WHERE pasta_id = ? AND uid IN (`+banco.Marcas(len(lote), 0)+`)`,
				append([]any{p.id}, banco.Args(lote)...)...); err != nil {
				c.bdmu.Unlock()
				return false, err
			}
		}
		c.bdmu.Unlock()
		mudou = true
	}

	if len(conhecidas) > 0 && (sel.HighestModSeq == 0 || sel.HighestModSeq != p.modseq) {
		m, err := c.sincronizarSinais(ctx, s, p, conhecidas)
		if err != nil {
			return false, err
		}
		mudou = mudou || m
	}

	slices.SortFunc(novas, func(a, b imap.UID) int { return int(int64(b) - int64(a)) }) // mais recentes primeiro
	var chegaram []int64
	var avisos []Nova
	var convites []int64
	err = c.buscarLotes(ctx, s, p, slices.Collect(slices.Chunk(novas, loteMensagens)), func(ms []*mensagemNova) error {
		ids, err := c.gravarMensagens(ctx, p, ms)
		if err != nil {
			return err
		}
		chegaram = append(chegaram, ids...)
		if p.papel == Entrada && !primeira {
			avisos = append(avisos, c.paraNotificar(ctx, ms)...)
		}
		if (p.papel == Entrada || p.papel == Marcador) && !primeira {
			for _, m := range ms {
				if m.convite && m.nova != nil {
					convites = append(convites, m.nova.ID)
				}
			}
		}
		mudou = true
		progresso(len(ms))
		if len(novas) > loteMensagens {
			c.mudou()
		}
		return nil
	})
	if err != nil {
		return false, err
	}
	if len(avisos) > 0 {
		c.avisar(Evento{Tipo: "nova", Total: len(avisos), Novas: avisos[:min(3, len(avisos))]})
	}
	if len(convites) > 0 && c.g.Convites != nil {
		slices.Reverse(convites) // na ordem em que chegaram
		go c.g.Convites(c, convites)
	}
	if p.descarte() && !primeira && len(chegaram) > 0 {
		if err := c.propagarDescarte(ctx, s, p, chegaram); err != nil {
			return false, err
		}
	}
	p.uidnext, p.modseq = sel.UIDNext, sel.HighestModSeq
	_, err = c.g.BD.ExecContext(ctx, `UPDATE pastas SET uidnext = ?, modseq = ? WHERE id = ?`, uint32(p.uidnext), p.modseq, p.id)
	return mudou, err
}

// paraNotificar separa as que acabaram de chegar: não lidas, recentes, de outra pessoa e
// que o Hmail ainda não conhecia. O que foi movido ou restaurado não conta.
func (c *Conta) paraNotificar(ctx context.Context, ms []*mensagemNova) (r []Nova) {
	var meus []string
	for _, m := range ms {
		if m.nova == nil || m.lida || time.Since(m.recebida) > folgaNova {
			continue
		}
		if meus == nil {
			meus = append(c.Enderecos(ctx), c.Email)
		}
		if !slices.Contains(meus, m.nova.De.Email) {
			r = append(r, *m.nova)
		}
	}
	return r
}

// sincronizarSinais traz os sinais alterados por outros programas.
func (c *Conta) sincronizarSinais(ctx context.Context, s *sessaoIMAP, p *pasta, conhecidas map[imap.UID]copia) (bool, error) {
	var todas imap.UIDSet
	todas.AddRange(1, 0) // 1:*
	op := &imap.FetchOptions{UID: true, Flags: true}
	if p.modseq > 0 && s.Caps().Has(imap.CapCondStore) {
		op.ChangedSince = p.modseq
	}
	ms, err := s.Fetch(todas, op).Collect()
	if err != nil {
		return false, fmt.Errorf("lendo sinais: %w", err)
	}
	c.bdmu.Lock()
	defer c.bdmu.Unlock()
	mudou, feitas := false, map[int64]respostas{}
	for _, m := range ms {
		antes, ok := conhecidas[m.UID]
		if !ok {
			continue
		}
		if r := lerRespostas(m.Flags); r != (respostas{}) {
			feitas[antes.mensagem] = feitas[antes.mensagem].com(r)
		}
		lida, estrela := sinais(m.Flags)
		if lida == antes.lida && estrela == antes.estrela {
			continue
		}
		mudou = true
		tx, err := c.g.BD.BeginTx(ctx, nil)
		if err != nil {
			return false, err
		}
		// A mudança feita nesta cópia passa a valer para a mensagem inteira;
		// reconciliar() leva o novo valor às outras cópias.
		_, err = tx.ExecContext(ctx, `UPDATE copias SET lida = ?, estrela = ? WHERE pasta_id = ? AND uid = ?`, lida, estrela, p.id, uint32(m.UID))
		if err == nil && lida != antes.lida {
			_, err = tx.ExecContext(ctx, `UPDATE mensagens SET lida = ? WHERE id = ?`, lida, antes.mensagem)
		}
		if err == nil && estrela != antes.estrela {
			_, err = tx.ExecContext(ctx, `UPDATE mensagens SET estrela = ? WHERE id = ?`, estrela, antes.mensagem)
		}
		if err != nil {
			tx.Rollback()
			return false, err
		}
		if err := tx.Commit(); err != nil {
			return false, err
		}
	}
	novas, err := c.gravarRespostas(ctx, c.g.BD, feitas)
	return mudou || novas, err
}

// gravarRespostas anota no índice as mensagens respondidas ou encaminhadas, e diz se alguma
// ainda não estava anotada.
func (c *Conta) gravarRespostas(ctx context.Context, bd interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}, feitas map[int64]respostas) (mudou bool, err error) {
	por := map[respostas][]int64{}
	for id, r := range feitas {
		por[r] = append(por[r], id)
	}
	for r, ids := range por {
		for lote := range slices.Chunk(ids, 1000) {
			x, err := bd.ExecContext(ctx, `UPDATE mensagens SET respondida = respondida OR ?, encaminhada = encaminhada OR ? WHERE conta_id = ? AND (respondida < ? OR encaminhada < ?) AND id IN (`+banco.Marcas(len(lote), 0)+`)`,
				append([]any{r.respondida, r.encaminhada, c.ID, r.respondida, r.encaminhada}, banco.Args(lote)...)...)
			if err != nil {
				return mudou, err
			}
			n, _ := x.RowsAffected()
			mudou = mudou || n > 0
		}
	}
	return mudou, nil
}

func lerRespostas(fs []imap.Flag) (r respostas) {
	for _, f := range fs {
		switch {
		case strings.EqualFold(string(f), string(imap.FlagAnswered)):
			r.respondida = true
		case strings.EqualFold(string(f), string(imap.FlagForwarded)):
			r.encaminhada = true
		}
	}
	return
}

func sinais(fs []imap.Flag) (lida, estrela bool) {
	for _, f := range fs {
		switch {
		case strings.EqualFold(string(f), string(imap.FlagSeen)):
			lida = true
		case strings.EqualFold(string(f), string(imap.FlagFlagged)):
			estrela = true
		}
	}
	return
}

// reconciliar iguala lida/estrela entre as cópias da mesma mensagem.
func (c *Conta) reconciliar(ctx context.Context, s *sessaoIMAP) (bool, error) {
	rs, err := c.g.BD.QueryContext(ctx, `SELECT p.id, p.caminho, c.uid, m.lida, m.estrela, c.lida <> m.lida, c.estrela <> m.estrela
		FROM mensagens m JOIN copias c ON c.mensagem_id = m.id JOIN pastas p ON p.id = c.pasta_id
		WHERE m.conta_id = ? AND (c.lida <> m.lida OR c.estrela <> m.estrela)`, c.ID)
	if err != nil {
		return false, err
	}
	type grupo struct {
		pasta   int64
		caminho string
		estrela bool // qual sinal: false = lida
		liga    bool
	}
	grupos := map[grupo][]imap.UID{}
	for rs.Next() {
		var id int64
		var cam string
		var uid imap.UID
		var lida, estrela, difLida, difEstrela bool
		if err := rs.Scan(&id, &cam, &uid, &lida, &estrela, &difLida, &difEstrela); err != nil {
			rs.Close()
			return false, err
		}
		if difLida {
			g := grupo{id, cam, false, lida}
			grupos[g] = append(grupos[g], uid)
		}
		if difEstrela {
			g := grupo{id, cam, true, estrela}
			grupos[g] = append(grupos[g], uid)
		}
	}
	rs.Close()
	if err := rs.Err(); err != nil {
		return false, err
	}
	for g, uids := range grupos {
		if err := s.abrirPasta(g.caminho); err != nil {
			return false, err
		}
		sinal, coluna := imap.FlagSeen, "lida"
		if g.estrela {
			sinal, coluna = imap.FlagFlagged, "estrela"
		}
		for lote := range slices.Chunk(uids, 500) {
			if err := s.marcar(lote, sinal, g.liga); err != nil {
				return false, fmt.Errorf("igualando sinais em %q: %w", g.caminho, err)
			}
			c.bdmu.Lock()
			_, err := c.g.BD.ExecContext(ctx, `UPDATE copias SET `+coluna+` = ? WHERE pasta_id = ? AND uid IN (`+banco.Marcas(len(lote), 0)+`)`,
				append([]any{g.liga, g.pasta}, banco.Args(lote)...)...)
			c.bdmu.Unlock()
			if err != nil {
				return false, err
			}
		}
	}
	return len(grupos) > 0, nil
}

// propagarDescarte: quando outro programa manda uma mensagem para a lixeira (ou spam),
// as cópias nos marcadores saem também. A cópia da lixeira acabou de ser
// lida do servidor, então o conteúdo continua recuperável.
func (c *Conta) propagarDescarte(ctx context.Context, s *sessaoIMAP, origem *pasta, ids []int64) error {
	for lote := range slices.Chunk(ids, 500) {
		rs, err := c.g.BD.QueryContext(ctx, `SELECT p.id, p.caminho, c.uid, c.mensagem_id FROM copias c JOIN pastas p ON p.id = c.pasta_id
			WHERE p.papel NOT IN ('lixeira','spam') AND c.mensagem_id IN (`+banco.Marcas(len(lote), 0)+`)`, banco.Args(lote)...)
		if err != nil {
			return err
		}
		type outra struct {
			p pasta
			u imap.UID
			m int64
		}
		var outras []outra
		for rs.Next() {
			var x outra
			if err := rs.Scan(&x.p.id, &x.p.caminho, &x.u, &x.m); err != nil {
				rs.Close()
				return err
			}
			outras = append(outras, x)
		}
		rs.Close()
		if err := rs.Err(); err != nil || len(outras) == 0 {
			if err != nil {
				return err
			}
			continue
		}
		// Conferido depois de ler as outras cópias: se a mensagem já saiu do descarte, uma delas
		// pode ser a que acabou de voltar, e apagá-la perderia a mensagem. A espera é porque o
		// servidor, ao mover, põe no destino antes de tirar da origem.
		select {
		case <-time.After(time.Second):
		case <-ctx.Done():
			return ctx.Err()
		}
		ficou, err := c.aindaEm(ctx, s, origem, lote)
		if err != nil {
			return err
		}
		por, onde := map[pasta][]imap.UID{}, map[int64][]int64{}
		for _, x := range outras {
			if ficou[x.m] {
				por[x.p] = append(por[x.p], x.u)
				onde[x.m] = append(onde[x.m], x.p.id)
			}
		}
		if err := c.anotarLugares(ctx, onde); err != nil {
			return err
		}
		for p, uids := range por {
			if err := s.abrirPasta(p.caminho); err != nil {
				return err
			}
			if err := s.expurgar(uids); err != nil {
				return err
			}
			c.bdmu.Lock()
			_, err := c.g.BD.ExecContext(ctx, `DELETE FROM copias WHERE pasta_id = ? AND uid IN (`+banco.Marcas(len(uids), 0)+`)`,
				append([]any{p.id}, banco.Args(uids)...)...)
			c.bdmu.Unlock()
			if err != nil {
				return err
			}
		}
	}
	return nil
}

// aindaEm diz quais das mensagens continuam na pasta, perguntando ao servidor.
func (c *Conta) aindaEm(ctx context.Context, s *sessaoIMAP, p *pasta, ids []int64) (map[int64]bool, error) {
	rs, err := c.g.BD.QueryContext(ctx, `SELECT uid, mensagem_id FROM copias WHERE pasta_id = ? AND mensagem_id IN (`+banco.Marcas(len(ids), 0)+`)`,
		append([]any{p.id}, banco.Args(ids)...)...)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	de := map[imap.UID]int64{}
	for rs.Next() {
		var u imap.UID
		var m int64
		if err := rs.Scan(&u, &m); err != nil {
			return nil, err
		}
		de[u] = m
	}
	if err := rs.Err(); err != nil || len(de) == 0 {
		return nil, err
	}
	if err := s.abrirPasta(p.caminho); err != nil {
		return nil, err
	}
	la, err := s.existentes(slices.Collect(maps.Keys(de)))
	if err != nil {
		return nil, err
	}
	r := map[int64]bool{}
	for u := range la {
		r[de[u]] = true
	}
	return r, nil
}

type mensagemNova struct {
	uid      imap.UID
	chave    string
	env      *imap.Envelope
	recebida time.Time
	tamanho  int64
	lida     bool
	estrela  bool
	respostas
	anexos   []string
	trecho   string
	lista    string
	convite  bool // traz um convite de agenda
	conversa [][16]byte
	nova     *Nova // preenchido ao gravar, se o Hmail ainda não a conhecia
}

// O começo de cada mensagem traz as referências e quase sempre o texto da prévia.
// Ler tudo de uma vez faz o servidor abrir (e decifrar) cada arquivo uma vez só.
var secaoInicio = &imap.FetchItemBodySection{Peek: true, Partial: &imap.SectionPartial{Offset: 0, Size: 24 << 10}}

// buscarMensagens lê os dados de lista de um lote de mensagens.
func buscarMensagens(s *sessaoIMAP, uids []imap.UID) ([]*mensagemNova, error) {
	brutas, err := s.Fetch(imap.UIDSetNum(uids...), &imap.FetchOptions{
		UID: true, Flags: true, Envelope: true, InternalDate: true, RFC822Size: true,
		BodyStructure: &imap.FetchItemBodyStructure{Extended: true},
		BodySection:   []*imap.FetchItemBodySection{secaoInicio},
	}).Collect()
	if err != nil {
		return nil, fmt.Errorf("lendo mensagens: %w", err)
	}
	var r []*mensagemNova
	for _, b := range brutas {
		if b.UID == 0 {
			continue
		}
		if b.Envelope == nil {
			b.Envelope = &imap.Envelope{}
		}
		m := &mensagemNova{uid: b.UID, env: b.Envelope, recebida: b.InternalDate.UTC(), tamanho: b.RFC822Size,
			chave: string(chaveMensagem(b.Envelope, b.RFC822Size, b.InternalDate))}
		m.lida, m.estrela = sinais(b.Flags)
		m.respostas = lerRespostas(b.Flags)
		var inicio []byte
		if len(b.BodySection) > 0 {
			inicio = b.BodySection[0].Bytes
		}
		referencias, lista, trecho := lerInicio(inicio)
		m.conversa, m.lista, m.trecho = resumosDaConversa(b.Envelope, referencias), lista, trecho
		cam, parte, anexos := parteTexto(b.BodyStructure)
		m.anexos, m.convite = anexos, temConvite(b.BodyStructure)
		r = append(r, m)
		// Raro: um anexo ou cabeçalho enorme veio antes do texto.
		if trecho == "" && parte != nil && parte.Size > 0 && m.tamanho > int64(len(inicio)) {
			sec := &imap.FetchItemBodySection{Part: cam, Peek: true, Partial: &imap.SectionPartial{Offset: 0, Size: 6000}}
			ts, err := s.Fetch(imap.UIDSetNum(b.UID), &imap.FetchOptions{UID: true, BodySection: []*imap.FetchItemBodySection{sec}}).Collect()
			if err != nil {
				return nil, fmt.Errorf("lendo prévia: %w", err)
			}
			if len(ts) > 0 && len(ts[0].BodySection) > 0 {
				m.trecho = trechoDaParte(ts[0].BodySection[0].Bytes, parte)
			}
		}
	}
	return r, nil
}

// buscarLotes entrega os lotes em ordem. Numa carga grande, abre conexões extras
// (com um teto para o Hmail inteiro) para não deixar a pessoa esperando.
func (c *Conta) buscarLotes(ctx context.Context, s *sessaoIMAP, p *pasta, lotes [][]imap.UID, entregar func([]*mensagemNova) error) error {
	ajudantes := 0
	if len(lotes) > 3 {
		for ajudantes < maxAjudantes && c.g.ajudantes.TryAcquire() {
			ajudantes++
		}
	}
	defer func() {
		for range ajudantes {
			c.g.ajudantes.Release()
		}
	}()
	if ajudantes == 0 {
		for _, l := range lotes {
			ms, err := buscarMensagens(s, l)
			if err != nil {
				return err
			}
			if err := entregar(ms); err != nil {
				return err
			}
		}
		return nil
	}
	ctx, parar := context.WithCancel(ctx)
	type resultado struct {
		ms  []*mensagemNova
		err error
	}
	saidas := make([]chan resultado, len(lotes))
	for i := range saidas {
		saidas[i] = make(chan resultado, 1)
	}
	fila := make(chan int)
	folga := make(chan struct{}, 3*(ajudantes+1)) // limita o que fica na memória à espera da gravação
	var wg sync.WaitGroup
	defer wg.Wait()
	defer parar()
	trabalhar := func(s *sessaoIMAP) error {
		for i := range fila {
			ms, err := buscarMensagens(s, lotes[i])
			saidas[i] <- resultado{ms, err}
			if err != nil {
				return err
			}
		}
		return nil
	}
	wg.Go(func() {
		defer close(fila)
		for i := range lotes {
			select {
			case folga <- struct{}{}:
			case <-ctx.Done():
				return
			}
			select {
			case fila <- i:
			case <-ctx.Done():
				return
			}
		}
	})
	wg.Go(func() { trabalhar(s) })
	for range ajudantes {
		wg.Go(func() {
			x := conexao{abrir: c.sinc.abrir}
			defer x.fechar()
			// Se a conexão extra não abrir, a principal faz o trabalho sozinha.
			x.usar(ctx, func(s *sessaoIMAP) error {
				d, err := s.selecionar(p.caminho)
				if err != nil {
					return err
				}
				if d.UIDValidity != p.uidvalidity {
					return errors.New("a pasta mudou")
				}
				return trabalhar(s)
			})
		})
	}
	for i := range lotes {
		select {
		case r := <-saidas[i]:
			if r.err != nil {
				return r.err
			}
			if err := entregar(r.ms); err != nil {
				return err
			}
			<-folga
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	return nil
}

// gravarMensagens põe um lote no índice, reaproveitando mensagens que já
// existem em outra pasta e montando as conversas. Devolve os ids das mensagens.
func (c *Conta) gravarMensagens(ctx context.Context, p *pasta, ms []*mensagemNova) ([]int64, error) {
	if len(ms) == 0 {
		return nil, nil
	}
	c.bdmu.Lock()
	defer c.bdmu.Unlock()
	tx, err := c.g.BD.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	type linha struct {
		id, conversa  int64
		lida, estrela bool
		recebida      time.Time
		respostas
	}
	existentes := map[string]*linha{}
	args := []any{c.ID}
	for _, m := range ms {
		args = append(args, []byte(m.chave))
	}
	rs, err := tx.QueryContext(ctx, `SELECT chave, id, conversa_id, lida, estrela, recebida, respondida, encaminhada FROM mensagens WHERE conta_id = ? AND chave IN (`+banco.Marcas(len(ms), 0)+`)`, args...)
	if err != nil {
		return nil, err
	}
	for rs.Next() {
		var k []byte
		l := &linha{}
		if err := rs.Scan(&k, &l.id, &l.conversa, &l.lida, &l.estrela, &l.recebida, &l.respondida, &l.encaminhada); err != nil {
			rs.Close()
			return nil, err
		}
		existentes[string(k)] = l
	}
	rs.Close()

	var novas []*mensagemNova
	vistas := map[string]bool{}
	for _, m := range ms {
		if existentes[m.chave] == nil && !vistas[m.chave] {
			vistas[m.chave] = true
			novas = append(novas, m)
		}
	}
	if len(novas) > 0 {
		conversas, err := c.resolverConversas(ctx, tx, novas)
		if err != nil {
			return nil, err
		}
		var v []any
		for i, m := range novas {
			de := Pessoa{}
			if ps := pessoas(m.env.From); len(ps) > 0 {
				de = ps[0]
			}
			para, cc, cco := pessoas(m.env.To), pessoas(m.env.Cc), pessoas(m.env.Bcc)
			v = append(v, c.ID, []byte(m.chave), conversas[i], limpar(m.env.Subject, 1000), de.Nome, de.Email,
				paraJSON(para), paraJSON(cc), m.recebida, m.tamanho, m.lida, m.estrela, len(m.anexos), limpar(m.trecho, 200),
				paraJSON(cco), emTexto(para, cc, cco), m.trecho, strings.Join(m.anexos, "\n"), m.lista, m.respondida, m.encaminhada)
		}
		r, err := tx.ExecContext(ctx, `INSERT INTO mensagens (conta_id, chave, conversa_id, assunto, de_nome, de_email, para, cc, recebida, tamanho, lida, estrela, anexos, previa, cco, destinatarios, trecho, nomes_anexos, lista, respondida, encaminhada) VALUES `+banco.Marcas(len(novas), 21), v...)
		if err != nil {
			return nil, fmt.Errorf("gravando mensagens: %w", err)
		}
		// Um INSERT de várias linhas recebe ids em sequência.
		id, _ := r.LastInsertId()
		for i, m := range novas {
			existentes[m.chave] = &linha{id + int64(i), conversas[i], m.lida, m.estrela, m.recebida, m.respostas}
			m.nova = &Nova{ID: id + int64(i), Conversa: conversas[i], Assunto: limpar(m.env.Subject, 200), Previa: limpar(m.trecho, 200)}
			if ps := pessoas(m.env.From); len(ps) > 0 {
				m.nova.De = ps[0]
			}
		}
	}
	var v []any
	ids, feitas := make([]int64, 0, len(ms)), map[int64]respostas{}
	for _, m := range ms {
		l := existentes[m.chave]
		ids = append(ids, l.id)
		// Cópia nova: se qualquer uma está lida (ou com estrela), a mensagem está.
		if (m.lida && !l.lida) || (m.estrela && !l.estrela) {
			l.lida, l.estrela = l.lida || m.lida, l.estrela || m.estrela
			if _, err := tx.ExecContext(ctx, `UPDATE mensagens SET lida = ?, estrela = ? WHERE id = ?`, l.lida, l.estrela, l.id); err != nil {
				return nil, err
			}
		}
		if r := l.respostas.com(m.respostas); r != l.respostas {
			l.respostas, feitas[l.id] = r, r
		}
		v = append(v, p.id, uint32(m.uid), l.id, l.conversa, l.recebida, m.lida, m.estrela)
	}
	if _, err := tx.ExecContext(ctx, `INSERT IGNORE INTO copias (pasta_id, uid, mensagem_id, conversa_id, recebida, lida, estrela) VALUES `+banco.Marcas(len(ms), 7), v...); err != nil {
		return nil, fmt.Errorf("gravando cópias: %w", err)
	}
	if _, err := c.gravarRespostas(ctx, tx, feitas); err != nil {
		return nil, err
	}
	if !p.descarte() { // saiu da lixeira por outro programa: o que estava anotado não vale mais
		if _, err := tx.ExecContext(ctx, `DELETE FROM lembradas WHERE mensagem_id IN (`+banco.Marcas(len(ids), 0)+`)`, banco.Args(ids)...); err != nil {
			return nil, err
		}
	}
	return ids, tx.Commit()
}

// resolverConversas decide a conversa de cada mensagem nova pelos IDs citados,
// juntando conversas quando uma mensagem liga duas que estavam separadas.
func (c *Conta) resolverConversas(ctx context.Context, tx *sql.Tx, novas []*mensagemNova) ([]int64, error) {
	conhecidos := map[[16]byte]int64{}
	var todos [][16]byte
	for _, m := range novas {
		for _, h := range m.conversa {
			if _, ok := conhecidos[h]; !ok {
				conhecidos[h] = 0
				todos = append(todos, h)
			}
		}
	}
	for lote := range slices.Chunk(todos, 1000) {
		args := []any{c.ID}
		for _, h := range lote {
			args = append(args, h[:])
		}
		rs, err := tx.QueryContext(ctx, `SELECT resumo, conversa_id FROM referencias WHERE conta_id = ? AND resumo IN (`+banco.Marcas(len(lote), 0)+`)`, args...)
		if err != nil {
			return nil, err
		}
		for rs.Next() {
			var h []byte
			var id int64
			if err := rs.Scan(&h, &id); err != nil {
				rs.Close()
				return nil, err
			}
			conhecidos[[16]byte(h)] = id
		}
		rs.Close()
	}
	// Reserva um id por mensagem; os que sobrarem são apagados.
	r, err := tx.ExecContext(ctx, `INSERT INTO conversas (conta_id) VALUES `+banco.Marcas(len(novas), 1), slices.Repeat([]any{c.ID}, len(novas))...)
	if err != nil {
		return nil, err
	}
	base, _ := r.LastInsertId()
	resultado := make([]int64, len(novas))
	var sobras []int64
	alterados := map[[16]byte]bool{}
	juntar := func(fica, sai int64) error {
		for _, t := range []string{"mensagens", "referencias"} {
			if _, err := tx.ExecContext(ctx, `UPDATE `+t+` SET conversa_id = ? WHERE conta_id = ? AND conversa_id = ?`, fica, c.ID, sai); err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, `UPDATE copias c JOIN mensagens m ON m.id = c.mensagem_id SET c.conversa_id = ? WHERE m.conta_id = ? AND m.conversa_id = ?`, fica, c.ID, fica); err != nil {
			return err
		}
		for h, id := range conhecidos {
			if id == sai {
				conhecidos[h] = fica
			}
		}
		for i := range resultado {
			if resultado[i] == sai {
				resultado[i] = fica
			}
		}
		sobras = append(sobras, sai)
		return nil
	}
	for i, m := range novas {
		id := base + int64(i)
		var conversa int64
		for _, h := range m.conversa {
			k := conhecidos[h]
			switch {
			case k == 0 || k == conversa:
			case conversa == 0:
				conversa = k
			default:
				fica, sai := min(conversa, k), max(conversa, k)
				if err := juntar(fica, sai); err != nil {
					return nil, err
				}
				conversa = fica
			}
		}
		if conversa == 0 {
			conversa = id
		} else {
			sobras = append(sobras, id)
		}
		resultado[i] = conversa
		for _, h := range m.conversa {
			if conhecidos[h] != conversa {
				conhecidos[h] = conversa
			}
			alterados[h] = true
		}
	}
	var v []any
	n := 0
	for h := range alterados {
		v = append(v, c.ID, h[:], conhecidos[h])
		n++
	}
	if n > 0 {
		if _, err := tx.ExecContext(ctx, `INSERT INTO referencias (conta_id, resumo, conversa_id) VALUES `+banco.Marcas(n, 3)+` ON DUPLICATE KEY UPDATE conversa_id = VALUES(conversa_id)`, v...); err != nil {
			return nil, err
		}
	}
	for lote := range slices.Chunk(sobras, 1000) {
		if _, err := tx.ExecContext(ctx, `DELETE FROM conversas WHERE id IN (`+banco.Marcas(len(lote), 0)+`)`, banco.Args(lote)...); err != nil {
			return nil, err
		}
	}
	return resultado, nil
}
