package correio

import (
	"context"
	"errors"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/emersion/go-imap/v2"
)

// O mailcow prepara a busca por texto alguns instantes depois que a mensagem chega. Se a pasta é
// apagada nesse meio-tempo e recriada com o mesmo nome, a nova herda a contagem da antiga, e as
// primeiras mensagens dela ficam fora da busca para sempre. Renomear nesse meio-tempo trava a
// pasta por uns dois minutos. Aqui o Hmail evita os dois casos e conserta o que outro programa causou.

const (
	esperaIndice  = 10 * time.Second // quanto apagar ou renomear espera; passou disso, segue
	folgaIndice   = 3 * time.Second  // entre a sincronização e a conferência: quem recria ainda está enchendo a pasta
	loteIndice    = 100
	saltoMaximo   = 64 << 8   // mensagens vazias de uma vez; ver avancar
	repousoIndice = time.Hour // depois de um erro
)

var errRecriada = errors.New("a pasta foi recriada durante a conferência")

// conferindo limita as conferências ao mesmo tempo no Hmail inteiro.
var conferindo = make(chan struct{}, 2)

// terminarIndice faz o servidor acabar de preparar a busca destas pastas: pesquisar o texto obriga.
func (c *Conta) terminarIndice(ctx context.Context, ps []*pasta) {
	ctx, cancela := context.WithTimeout(ctx, esperaIndice)
	defer cancela()
	x := &conexao{abrir: c.procura.abrir}
	defer x.fechar()
	err := x.usar(ctx, func(s *sessaoIMAP) error {
		for _, p := range ps {
			d, err := s.selecionar(p.caminho)
			if err != nil {
				return err
			}
			if d.NumMessages == 0 {
				continue
			}
			if err := prepararIndice(s); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		c.log.Info("a busca da pasta não ficou pronta a tempo", "erro", err) // se algo ficar de fora, a conferência acha
	}
}

// conferirIndices olha uma vez cada pasta nova ou recriada. Só uma conferência por conta.
func (c *Conta) conferirIndices(ctx context.Context) {
	outra := false
	defer func() {
		c.conferencia.Store(false)
		if outra {
			c.Sincronizar() // pastas que apareceram enquanto esta conferia
		}
	}()
	rs, err := c.g.BD.QueryContext(ctx, `SELECT p.id, p.caminho, p.papel, p.uidvalidity FROM pastas p LEFT JOIN pastas_conferidas f ON f.pasta_id = p.id AND f.uidvalidity = p.uidvalidity
		WHERE p.conta_id = ? AND p.uidvalidity <> 0 AND f.pasta_id IS NULL AND p.papel NOT IN (?, ?, ?, ?) AND EXISTS (SELECT 1 FROM copias c WHERE c.pasta_id = p.id)`,
		c.ID, Lixeira, Spam, Rascunhos, Programados)
	if err != nil {
		return
	}
	var ps []*pasta
	for rs.Next() {
		p := &pasta{}
		if rs.Scan(&p.id, &p.caminho, &p.papel, &p.uidvalidity) == nil && time.Now().After(c.repouso[p.id]) {
			ps = append(ps, p)
		}
	}
	rs.Close()
	if rs.Err() != nil || len(ps) == 0 {
		return
	}
	select {
	case <-ctx.Done():
		return
	case <-time.After(folgaIndice):
	}
	select {
	case <-ctx.Done():
		return
	case conferindo <- struct{}{}:
		defer func() { <-conferindo }()
	}
	outra = true
	x := &conexao{abrir: c.procura.abrir}
	defer x.fechar()
	for _, p := range ps {
		ctx, cancela := context.WithTimeout(ctx, limiteTexto)
		err := c.conferirPasta(ctx, x, p)
		cancela()
		if err != nil && !sumiu(err) && !errors.Is(err, errRecriada) { // nesses dois, a próxima rodada já sabe o que fazer
			if c.repouso == nil {
				c.repouso = map[int64]time.Time{}
			}
			c.repouso[p.id] = time.Now().Add(repousoIndice)
			if c.ctx.Err() == nil {
				c.log.Warn("conferindo a busca da pasta", "pasta", p.id, "erro", err)
			}
		}
	}
}

func (c *Conta) conferirPasta(ctx context.Context, x *conexao, p *pasta) error {
	// O que uma conferência interrompida tenha deixado.
	if err := c.tirarVazias(ctx, p); err != nil {
		return err
	}
	if err := c.tirarCopias(ctx, p); err != nil {
		return err
	}
	for salto := 0; ; {
		fora, err := c.foraDaBusca(ctx, x, p)
		if err != nil {
			return err
		}
		if len(fora) == 0 {
			break
		}
		if salto > 0 {
			if err := c.avancar(ctx, p, salto); err != nil {
				return err
			}
		}
		ok, err := c.recopiar(ctx, x, p, fora)
		if err != nil {
			return err
		}
		if ok {
			c.log.Info("mensagens devolvidas à busca do servidor", "pasta", p.id, "total", len(fora))
			salto = 0
			continue
		}
		// A cópia também ficou de fora: a pasta antiga era maior, e os números ainda não passaram dos dela.
		if salto == saltoMaximo {
			c.log.Warn("a busca do servidor não aceitou as mensagens", "pasta", p.id, "total", len(fora))
			break
		}
		salto = max(64, salto*4)
	}
	_, err := c.g.BD.ExecContext(ctx, `REPLACE INTO pastas_conferidas (pasta_id, uidvalidity) SELECT id, uidvalidity FROM pastas WHERE id = ? AND uidvalidity = ?`, p.id, p.uidvalidity)
	return err
}

const (
	marcaVazia imap.Flag = "$HmailVazia" // só existe para gastar números; ver avancar
	marcaCopia imap.Flag = "$HmailCopia" // cópia que ainda não tomou o lugar da original; ver recopiar
)

// avancar faz a numeração da pasta pular n mensagens: põe n vazias, já lidas e marcadas, e tira todas.
// Com a conexão da sincronização, para o Hmail não as ver.
func (c *Conta) avancar(ctx context.Context, p *pasta, n int) error {
	err := c.sinc.usar(ctx, func(s *sessaoIMAP) error {
		if err := abrirNaValidade(s, p); err != nil {
			return err
		}
		vazia := "Subject: -\r\n\r\n"
		a := s.Append(p.caminho, int64(len(vazia)), &imap.AppendOptions{Flags: []imap.Flag{imap.FlagSeen, imap.FlagDeleted, marcaVazia}})
		if _, err := a.Write([]byte(vazia)); err != nil {
			return err
		}
		if err := a.Close(); err != nil {
			return err
		}
		d, err := a.Wait()
		if err != nil {
			return erroCota(err)
		}
		uids := []imap.UID{d.UID}
		for len(uids) < n {
			if err := s.Noop().Wait(); err != nil {
				return err
			}
			novas, err := s.copiar(uids, p.caminho)
			if err != nil {
				return erroCota(err)
			}
			if len(novas) == 0 {
				return errors.New("o servidor não copiou as mensagens vazias")
			}
			for _, u := range novas {
				uids = append(uids, u)
			}
		}
		return nil
	})
	return errors.Join(err, c.tirarVazias(ctx, p))
}

func (c *Conta) tirarVazias(ctx context.Context, p *pasta) error {
	tirar := func() error {
		return c.sinc.usar(ctx, func(s *sessaoIMAP) error {
			if err := abrirNaValidade(s, p); err != nil {
				return err
			}
			d, err := s.UIDSearch(&imap.SearchCriteria{Flag: []imap.Flag{marcaVazia}}, nil).Wait()
			if err != nil {
				return err
			}
			return s.expurgar(d.AllUIDs())
		})
	}
	return insistir(tirar)
}

// medida é uma mensagem e o Message-ID que a busca precisa achar nela; vazio, não dá para dizer.
type medida struct {
	uid      imap.UID
	mensagem int64
	id       string
}

// foraDaBusca devolve as primeiras mensagens da pasta que a busca não acha. O que fica de fora é
// sempre o começo da pasta: achou uma, dali em diante está tudo certo. Só o Message-ID serve: nos
// números da pasta antiga o índice pode guardar o texto das mensagens antigas.
func (c *Conta) foraDaBusca(ctx context.Context, x *conexao, p *pasta) ([]medida, error) {
	rs, err := c.g.BD.QueryContext(ctx, `SELECT uid, mensagem_id FROM copias WHERE pasta_id = ? ORDER BY uid LIMIT ?`, p.id, loteIndice)
	if err != nil {
		return nil, err
	}
	var ms []medida
	var uids []imap.UID
	for rs.Next() {
		var m medida
		if err := rs.Scan(&m.uid, &m.mensagem); err != nil {
			rs.Close()
			return nil, err
		}
		ms, uids = append(ms, m), append(uids, m.uid)
	}
	rs.Close()
	if err := rs.Err(); err != nil || len(ms) == 0 {
		return nil, err
	}
	falta := false
	n := len(ms)
	err = x.usar(ctx, func(s *sessaoIMAP) error {
		if err := abrirNaValidade(s, p); err != nil {
			return err
		}
		if err := prepararIndice(s); err != nil {
			return err
		}
		ds, err := s.Fetch(imap.UIDSetNum(uids...), &imap.FetchOptions{UID: true, Envelope: true}).Collect()
		if err != nil {
			return err
		}
		ids := map[imap.UID]string{}
		for _, d := range ds {
			if d.Envelope != nil && idPesquisavel(d.Envelope.MessageID) {
				ids[d.UID] = d.Envelope.MessageID
			}
		}
		for i := range ms {
			if ms[i].id = ids[ms[i].uid]; ms[i].id == "" {
				continue
			}
			ok, err := achada(s, ms[i].uid, ms[i].id)
			if err != nil {
				return err
			}
			if ok {
				n = i
				return nil
			}
			falta = true
		}
		return nil
	})
	if err != nil || !falta {
		return nil, err
	}
	return ms[:n], nil
}

// naPasta faz uma parte do conserto com a pasta aberta, na conexão das ações: entre uma parte e outra
// a pessoa pode mexer nas mensagens, e cada uma confere o que ainda existe.
func (c *Conta) naPasta(ctx context.Context, p *pasta, f func(*operacao) error) error {
	ctx, cancela := context.WithTimeout(ctx, time.Minute)
	defer cancela()
	return c.uso.usar(ctx, func(s *sessaoIMAP) error {
		if err := abrirNaValidade(s, p); err != nil {
			return err
		}
		return f(&operacao{c: c, ctx: ctx, s: s, pastas: map[int64]*pasta{p.id: p}})
	})
}

// recopiar põe as mensagens de novo na mesma pasta, onde a busca passa a vê-las, e só depois de
// achar as cópias tira as originais. Se as cópias também não forem achadas, ou se algo falhar no
// meio, quem sai são elas.
func (c *Conta) recopiar(ctx context.Context, x *conexao, p *pasta, ms []medida) (bool, error) {
	nova := map[imap.UID]imap.UID{}
	deu := false
	err := c.naPasta(ctx, p, func(o *operacao) error {
		alvos := map[imap.UID]*alvo{}
		uids := make([]imap.UID, len(ms))
		for i, m := range ms {
			uids[i], alvos[m.uid] = m.uid, &alvo{id: m.mensagem}
		}
		vivas, err := o.s.existentes(uids)
		if err != nil {
			return err
		}
		uids = slices.DeleteFunc(uids, func(u imap.UID) bool { return !vivas[u] })
		if len(uids) == 0 {
			return nil
		}
		if nova, err = o.s.copiar(uids, p.caminho); err != nil {
			return erroCota(err)
		}
		if err := o.s.Noop().Wait(); err != nil {
			return err
		}
		if err := o.s.marcar(slices.Collect(maps.Values(nova)), marcaCopia, true); err != nil {
			return err
		}
		return o.registrar(p, p, nova, alvos, false)
	})
	if err == nil && len(nova) == 0 {
		return true, nil // saíram da pasta antes
	}
	if err == nil {
		deu, err = c.copiasAchadas(ctx, x, p, ms, nova)
	}
	if err == nil && deu {
		err = c.naPasta(ctx, p, func(o *operacao) error {
			vivas, err := o.s.existentes(slices.Concat(slices.Collect(maps.Keys(nova)), slices.Collect(maps.Values(nova))))
			if err != nil {
				return err
			}
			var sai, fica []imap.UID
			for original, copia := range nova {
				if !vivas[copia] {
					continue // a pessoa tirou a cópia da pasta; a original, se existe, continua
				}
				fica = append(fica, copia)
				if vivas[original] {
					sai = append(sai, original)
				}
			}
			if err := o.s.expurgar(sai); err != nil {
				return err
			}
			if err := o.esquecer(p, sai, nil); err != nil {
				return err
			}
			return o.s.marcar(fica, marcaCopia, false)
		})
	}
	if err != nil || !deu {
		err = errors.Join(err, c.tirarCopias(ctx, p))
	}
	c.mudou()
	return deu, err
}

func (c *Conta) copiasAchadas(ctx context.Context, x *conexao, p *pasta, ms []medida, nova map[imap.UID]imap.UID) (bool, error) {
	medidas, achadas := 0, 0
	err := x.usar(ctx, func(s *sessaoIMAP) error {
		if err := abrirNaValidade(s, p); err != nil {
			return err
		}
		if err := prepararIndice(s); err != nil {
			return err
		}
		for _, m := range ms {
			u := nova[m.uid]
			if u == 0 || m.id == "" {
				continue
			}
			ok, err := achada(s, u, m.id)
			if err != nil {
				return err
			}
			medidas++
			if ok {
				achadas++
			}
		}
		return nil
	})
	return achadas*2 > medidas, err
}

// tirarCopias desfaz um conserto que não terminou. A cópia só sai se a original ainda estiver na
// pasta; se não está, ela já tomou o lugar, e só perde o sinal.
func (c *Conta) tirarCopias(ctx context.Context, p *pasta) error {
	tirar := func() error {
		return c.naPasta(ctx, p, func(o *operacao) error {
			d, err := o.s.UIDSearch(&imap.SearchCriteria{Flag: []imap.Flag{marcaCopia}}, nil).Wait()
			if err != nil {
				return err
			}
			copias := d.AllUIDs()
			if len(copias) == 0 {
				return nil
			}
			rs, err := c.g.BD.QueryContext(o.ctx, `SELECT a.uid, b.uid FROM copias a JOIN copias b ON b.pasta_id = a.pasta_id AND b.mensagem_id = a.mensagem_id AND b.uid <> a.uid WHERE a.pasta_id = ?`, p.id)
			if err != nil {
				return err
			}
			defer rs.Close()
			originais := map[imap.UID][]imap.UID{}
			var todas []imap.UID
			for rs.Next() {
				var copia, original imap.UID
				if err := rs.Scan(&copia, &original); err != nil {
					return err
				}
				if slices.Contains(copias, copia) && !slices.Contains(copias, original) {
					originais[copia] = append(originais[copia], original)
					todas = append(todas, original)
				}
			}
			if err := rs.Err(); err != nil {
				return err
			}
			vivas := map[imap.UID]bool{}
			if len(todas) > 0 {
				if vivas, err = o.s.existentes(todas); err != nil {
					return err
				}
			}
			var sai, fica []imap.UID
			for _, u := range copias {
				if slices.ContainsFunc(originais[u], func(a imap.UID) bool { return vivas[a] }) {
					sai = append(sai, u)
				} else {
					fica = append(fica, u)
				}
			}
			if err := o.s.expurgar(sai); err != nil {
				return err
			}
			if err := o.esquecer(p, sai, nil); err != nil {
				return err
			}
			return o.s.marcar(fica, marcaCopia, false)
		})
	}
	return insistir(tirar)
}

// insistir tenta mais uma vez: numa pasta recriada há pouco, o Dovecot às vezes derruba a conexão que a tinha aberta.
func insistir(f func() error) error {
	err := f()
	if err != nil && !errors.Is(err, errRecriada) {
		err = f()
	}
	return err
}

// abrirNaValidade abre a pasta e confere que ela ainda é a mesma: recriada, os números são de outras mensagens.
func abrirNaValidade(s *sessaoIMAP, p *pasta) error {
	d, err := s.selecionar(p.caminho)
	if err != nil {
		return err
	}
	if d.UIDValidity != p.uidvalidity {
		return errRecriada
	}
	return nil
}

// prepararIndice faz o servidor acabar de preparar a busca da pasta aberta: pesquisar o texto obriga.
// Sem isso, a primeira pesquisa pode ser respondida lendo as mensagens, e não pelo índice.
func prepararIndice(s *sessaoIMAP) error {
	ultima := imap.UIDSet{imap.UIDRange{}} // "*"
	_, err := s.UIDSearch(&imap.SearchCriteria{UID: []imap.UIDSet{ultima}, Body: []string{"hmail"}}, nil).Wait()
	return err
}

// achada diz se a busca do servidor conhece a mensagem.
func achada(s *sessaoIMAP, u imap.UID, id string) (bool, error) {
	d, err := s.UIDSearch(&imap.SearchCriteria{UID: []imap.UIDSet{imap.UIDSetNum(u)}, Header: []imap.SearchCriteriaHeaderField{{Key: "Message-ID", Value: id}}}, nil).Wait()
	if err != nil {
		return false, err
	}
	return len(d.AllUIDs()) > 0, nil
}

// idPesquisavel deixa de fora os Message-ID estranhos ou curtos, que o índice pode partir de outro jeito.
func idPesquisavel(id string) bool {
	return len(id) >= 8 && len(id) <= 200 && !strings.ContainsFunc(id, func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || strings.ContainsRune(".@_=+$/-", r))
	})
}
