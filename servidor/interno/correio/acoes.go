package correio

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/emersion/go-imap/v2"

	"hmail/interno/banco"
)

// ErrPedido é um erro que pode ser mostrado à pessoa como está.
type ErrPedido string

func (e ErrPedido) Error() string { return string(e) }

type copiaDe struct {
	pasta *pasta
	uid   imap.UID
}

type alvo struct {
	id       int64
	conversa int64
	lida     bool
	estrela  bool
	minha    bool // enviada por esta conta
	copias   []copiaDe
}

func (a *alvo) em(papel string) bool {
	return slices.ContainsFunc(a.copias, func(c copiaDe) bool { return c.pasta.papel == papel })
}

// naoSaiu: ainda está sendo escrita ou espera a hora de sair.
func (a *alvo) naoSaiu() bool { return a.em(Rascunhos) || a.em(Programados) }

// soDescarte: todas as cópias estão na lixeira ou no spam.
func (a *alvo) soDescarte() bool {
	return !slices.ContainsFunc(a.copias, func(c copiaDe) bool { return !c.pasta.descarte() })
}

type operacao struct {
	c      *Conta
	ctx    context.Context
	s      *sessaoIMAP
	pastas map[int64]*pasta
}

func (o *operacao) principal(papel string) *pasta {
	for _, p := range o.pastas {
		if p.papel == papel && p.principal {
			return p
		}
	}
	return nil
}

// garantir devolve a pasta do papel, criando-a se a caixa não tiver uma.
func (o *operacao) garantir(papel, nome string) (*pasta, error) {
	if p := o.principal(papel); p != nil {
		return p, nil
	}
	if err := o.s.Create(nome, nil).Wait(); err != nil {
		return nil, fmt.Errorf("criando a pasta %q: %w", nome, err)
	}
	o.s.Subscribe(nome).Wait()
	r, err := o.c.g.BD.ExecContext(o.ctx, `INSERT INTO pastas (conta_id, caminho, papel, principal) VALUES (?,?,?,TRUE)
		ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`, o.c.ID, nome, papel)
	if err != nil {
		return nil, err
	}
	id, _ := r.LastInsertId()
	p := &pasta{id: id, caminho: nome, papel: papel, principal: true}
	o.pastas[id] = p
	return p, nil
}

// Agir executa uma ação em conversas inteiras. visao diz de onde a pessoa está
// olhando (a lixeira e o spam só mexem no que está neles). Com individual, os ids são
// de mensagens, e só elas mudam.
// Devolve onde cada mensagem estava, para o Desfazer.
func (c *Conta) Agir(ctx context.Context, ids []int64, individual bool, acao, visao string, marcadorID int64) ([]Antes, error) {
	if len(ids) == 0 {
		return nil, ErrPedido("nada foi selecionado")
	}
	if len(ids) > 200 {
		return nil, ErrPedido("selecione no máximo 200 por vez")
	}
	if acao == "importante" || acao == "nao-importante" { // só existe aqui; o servidor de e-mail não muda
		err := c.marcarImportancia(ctx, ids, individual, acao == "importante")
		c.mudou()
		return nil, err
	}
	antes, err := c.agir(ctx, ids, individual, acao, visao, marcadorID)
	c.mudou()
	c.Sincronizar()
	return antes, err
}

// operar abre uma operação com as pastas da conta já lidas. Se uma pasta foi apagada e
// recriada por outro programa, a conexão aberta continua presa à antiga: repete numa nova.
func (c *Conta) operar(ctx context.Context, f func(*operacao) error) error {
	err := c.umaOperacao(ctx, f)
	if sumiu(err) {
		c.uso.renovar()
		err = c.umaOperacao(ctx, f)
	}
	return err
}

func (c *Conta) umaOperacao(ctx context.Context, f func(*operacao) error) error {
	return c.uso.usar(ctx, func(s *sessaoIMAP) error {
		o := &operacao{c: c, ctx: ctx, s: s, pastas: map[int64]*pasta{}}
		ps, err := c.lerPastas(ctx)
		if err != nil {
			return err
		}
		for _, p := range ps {
			o.pastas[p.id] = p
		}
		return f(o)
	})
}

func (c *Conta) agir(ctx context.Context, ids []int64, individual bool, acao, visao string, marcadorID int64) (antes []Antes, err error) {
	err = c.operar(ctx, func(o *operacao) error {
		alvos, err := o.carregar(ids, individual)
		if err != nil {
			return err
		}
		alvos = slices.DeleteFunc(alvos, func(a *alvo) bool {
			switch visao {
			case Lixeira, Spam:
				return !a.em(visao)
			case VisaoQualquer:
				return false
			}
			return a.soDescarte()
		})
		switch acao {
		case "lida", "nao-lida", "estrela", "sem-estrela", "definitivo": // não mudam de lugar, ou não têm volta
		default:
			if antes == nil { // numa repetição, vale o que se viu na primeira vez
				if antes, err = o.fotografar(alvos); err != nil {
					return err
				}
			}
		}
		return o.executar(alvos, acao, visao, marcadorID)
	})
	return
}

func (o *operacao) carregar(ids []int64, individual bool) ([]*alvo, error) {
	coluna := "m.conversa_id"
	if individual {
		coluna = "m.id"
	}
	eu := o.c.Enderecos(o.ctx)
	rs, err := o.c.g.BD.QueryContext(o.ctx, `SELECT m.id, `+coluna+`, m.lida, m.estrela, m.de_email IN (`+banco.Marcas(len(eu), 0)+`), c.pasta_id, c.uid
		FROM mensagens m JOIN copias c ON c.mensagem_id = m.id
		WHERE m.conta_id = ? AND `+coluna+` IN (`+banco.Marcas(len(ids), 0)+`) ORDER BY m.recebida, m.id`,
		append(append(banco.Args(eu), o.c.ID), banco.Args(ids)...)...)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	por := map[int64]*alvo{}
	var r []*alvo
	for rs.Next() {
		var a alvo
		var pid int64
		var uid imap.UID
		if err := rs.Scan(&a.id, &a.conversa, &a.lida, &a.estrela, &a.minha, &pid, &uid); err != nil {
			return nil, err
		}
		x := por[a.id]
		if x == nil {
			x = &a
			por[a.id] = x
			r = append(r, x)
		}
		if p := o.pastas[pid]; p != nil {
			x.copias = append(x.copias, copiaDe{p, uid})
		}
	}
	return r, rs.Err()
}

func (o *operacao) executar(alvos []*alvo, acao, visao string, marcadorID int64) error {
	marcador := func() (*pasta, error) {
		p := o.pastas[marcadorID]
		if p == nil || p.papel != Marcador {
			return nil, ErrPedido("marcador não encontrado")
		}
		return p, nil
	}
	switch acao {
	case "lida":
		return o.sinalizar(alvos, imap.FlagSeen, "lida", true)
	case "nao-lida":
		// Como no Gmail: só a última mensagem recebida volta a ficar não lida.
		return o.sinalizar(ultimas(alvos), imap.FlagSeen, "lida", false)
	case "estrela":
		return o.sinalizar(ultimas(alvos), imap.FlagFlagged, "estrela", true)
	case "sem-estrela":
		return o.sinalizar(alvos, imap.FlagFlagged, "estrela", false)
	case "arquivar":
		return o.tirarDe(alvos, func(p *pasta) bool { return p.papel == Entrada })
	case "marcar":
		p, err := marcador()
		if err != nil {
			return err
		}
		return o.copiarPara(alvos, p)
	case "desmarcar":
		p, err := marcador()
		if err != nil {
			return err
		}
		return o.tirarDe(alvos, func(q *pasta) bool { return q.id == p.id })
	case "lixeira":
		p, err := o.garantir(Lixeira, "Trash")
		if err != nil {
			return err
		}
		return o.levarTudo(alvos, p)
	case "spam":
		// A cópia para Junk ensina o Rspamd do mailcow (imapsieve). Enviadas ficam de fora.
		p, err := o.garantir(Spam, "Junk")
		if err != nil {
			return err
		}
		return o.levarTudo(slices.DeleteFunc(alvos, func(a *alvo) bool { return a.em(Enviados) || a.naoSaiu() }), p)
	case "entrada", "nao-spam":
		p := o.principal(Entrada)
		if p == nil {
			return errors.New("caixa de entrada não encontrada")
		}
		if visao == Lixeira || visao == Spam {
			return o.tirarDoDescarte(alvos, p)
		}
		return o.trazerParaEntrada(alvos, p)
	case "mover":
		p := o.principal(Entrada)
		if marcadorID != 0 {
			var err error
			if p, err = marcador(); err != nil {
				return err
			}
		}
		if p == nil {
			return errors.New("caixa de entrada não encontrada")
		}
		return o.mudarDe(alvos, visao, p)
	case "definitivo":
		if visao != Lixeira && visao != Spam {
			return ErrPedido("só o que está na Lixeira ou no Spam pode ser excluído definitivamente")
		}
		return o.apagarDeVez(alvos, visao)
	}
	return ErrPedido("ação desconhecida")
}

func ultimas(alvos []*alvo) []*alvo {
	u := map[int64]*alvo{}
	for _, a := range alvos {
		if x := u[a.conversa]; x == nil || !a.em(Enviados) || x.em(Enviados) {
			u[a.conversa] = a
		}
	}
	r := make([]*alvo, 0, len(u))
	for _, a := range u {
		r = append(r, a)
	}
	return r
}

func porPasta(alvos []*alvo, quais func(*alvo, copiaDe) bool) map[*pasta]map[imap.UID]*alvo {
	m := map[*pasta]map[imap.UID]*alvo{}
	for _, a := range alvos {
		for _, k := range a.copias {
			if quais(a, k) {
				if m[k.pasta] == nil {
					m[k.pasta] = map[imap.UID]*alvo{}
				}
				m[k.pasta][k.uid] = a
			}
		}
	}
	return m
}

func chaves(m map[imap.UID]*alvo) []imap.UID {
	r := make([]imap.UID, 0, len(m))
	for u := range m {
		r = append(r, u)
	}
	slices.Sort(r)
	return r
}

func (o *operacao) sinalizar(alvos []*alvo, sinal imap.Flag, coluna string, liga bool) error {
	alvos = slices.DeleteFunc(slices.Clone(alvos), func(a *alvo) bool {
		if coluna == "lida" {
			return a.lida == liga
		}
		return a.estrela == liga
	})
	if len(alvos) == 0 {
		return nil
	}
	for p, m := range porPasta(alvos, func(*alvo, copiaDe) bool { return true }) {
		if err := o.s.abrirPasta(p.caminho); err != nil {
			return err
		}
		if err := o.s.marcar(chaves(m), sinal, liga); err != nil {
			return err
		}
	}
	ids := make([]int64, len(alvos))
	for i, a := range alvos {
		ids[i] = a.id
	}
	o.c.bdmu.Lock()
	defer o.c.bdmu.Unlock()
	_, err := o.c.g.BD.ExecContext(o.ctx, `UPDATE mensagens m JOIN copias c ON c.mensagem_id = m.id SET m.`+coluna+` = ?, c.`+coluna+` = ? WHERE m.conta_id = ? AND m.id IN (`+banco.Marcas(len(ids), 0)+`)`,
		append([]any{liga, liga, o.c.ID}, banco.Args(ids)...)...)
	return err
}

// registrar atualiza o índice depois que o servidor confirmou: as cópias em destino
// passam a existir e, se tiraOrigem, as de origem deixam de existir.
func (o *operacao) registrar(de *pasta, para *pasta, confirmadas map[imap.UID]imap.UID, m map[imap.UID]*alvo, tiraOrigem bool) error {
	if len(confirmadas) == 0 {
		return nil
	}
	o.c.bdmu.Lock()
	defer o.c.bdmu.Unlock()
	tx, err := o.c.g.BD.BeginTx(o.ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for u, d := range confirmadas {
		a := m[u]
		if a == nil {
			continue
		}
		if _, err := tx.ExecContext(o.ctx, `INSERT IGNORE INTO copias (pasta_id, uid, mensagem_id, conversa_id, recebida, lida, estrela)
			SELECT ?, ?, id, conversa_id, recebida, lida, estrela FROM mensagens WHERE id = ?`, para.id, uint32(d), a.id); err != nil {
			return err
		}
		if tiraOrigem {
			if _, err := tx.ExecContext(o.ctx, `DELETE FROM copias WHERE pasta_id = ? AND uid = ?`, de.id, uint32(u)); err != nil {
				return err
			}
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	for u, d := range confirmadas {
		if a := m[u]; a != nil {
			if tiraOrigem {
				a.copias = slices.DeleteFunc(a.copias, func(k copiaDe) bool { return k.pasta == de && k.uid == u })
			}
			a.copias = append(a.copias, copiaDe{para, d})
		}
	}
	return nil
}

func (o *operacao) esquecer(p *pasta, uids []imap.UID, m map[imap.UID]*alvo) error {
	if len(uids) == 0 {
		return nil
	}
	o.c.bdmu.Lock()
	defer o.c.bdmu.Unlock()
	if _, err := o.c.g.BD.ExecContext(o.ctx, `DELETE FROM copias WHERE pasta_id = ? AND uid IN (`+banco.Marcas(len(uids), 0)+`)`,
		append([]any{p.id}, banco.Args(uids)...)...); err != nil {
		return err
	}
	for _, u := range uids {
		if a := m[u]; a != nil {
			a.copias = slices.DeleteFunc(a.copias, func(k copiaDe) bool { return k.pasta == p && k.uid == u })
		}
	}
	return nil
}

func (o *operacao) copiarPara(alvos []*alvo, destino *pasta) error {
	falta := slices.DeleteFunc(slices.Clone(alvos), func(a *alvo) bool {
		return a.naoSaiu() || a.nela(destino)
	})
	return o.copiarQualquer(falta, destino)
}

func (o *operacao) copiarQualquer(alvos []*alvo, destino *pasta) error {
	return o.emRodadas(alvos, func(p *pasta, uids []imap.UID, m map[imap.UID]*alvo) (map[imap.UID]imap.UID, error) {
		r, err := o.s.copiar(uids, destino.caminho)
		if err != nil {
			return nil, erroCota(err)
		}
		return r, o.registrar(p, destino, r, m, false)
	})
}

// emRodadas tenta a operação com a primeira cópia de cada mensagem e, para as que
// o servidor não confirmou (cópia já removida por outro programa), com a seguinte.
func (o *operacao) emRodadas(alvos []*alvo, f func(*pasta, []imap.UID, map[imap.UID]*alvo) (map[imap.UID]imap.UID, error)) error {
	tentadas := map[*alvo]map[copiaDe]bool{}
	for len(alvos) > 0 {
		escolha := map[*alvo]copiaDe{}
		for _, a := range alvos {
			for _, k := range a.copias {
				if !tentadas[a][k] {
					if tentadas[a] == nil {
						tentadas[a] = map[copiaDe]bool{}
					}
					tentadas[a][k] = true
					escolha[a] = k
					break
				}
			}
		}
		if len(escolha) == 0 {
			o.c.log.Warn("mensagens já não existiam no servidor", "quantas", len(alvos))
			return nil
		}
		feitos := map[*alvo]bool{}
		for p, m := range porPasta(alvos, func(a *alvo, k copiaDe) bool { return escolha[a] == k }) {
			if err := o.s.abrirPasta(p.caminho); err != nil {
				return err
			}
			r, err := f(p, chaves(m), m)
			if err != nil {
				return err
			}
			for u := range r {
				feitos[m[u]] = true
			}
		}
		alvos = slices.DeleteFunc(slices.Clone(alvos), func(a *alvo) bool { return feitos[a] })
	}
	return nil
}

// levarTudo move uma cópia para o destino e, só depois da confirmação, apaga as demais.
func (o *operacao) levarTudo(alvos []*alvo, destino *pasta) error {
	if err := o.lembrar(alvos); err != nil {
		return err
	}
	falta := slices.DeleteFunc(slices.Clone(alvos), func(a *alvo) bool {
		return slices.ContainsFunc(a.copias, func(k copiaDe) bool { return k.pasta == destino })
	})
	if err := o.moverPara(falta, destino); err != nil {
		return err
	}
	// Só sobra o que tem cópia confirmada no destino.
	ok, err := o.confirmadasEm(alvos, func(p *pasta) bool { return p == destino })
	if err != nil {
		return err
	}
	return o.apagarCopias(porPasta(alvos, func(a *alvo, k copiaDe) bool { return ok[a] && k.pasta != destino }))
}

// confirmadasEm pergunta ao servidor quais mensagens têm mesmo cópia nas pastas aceitas.
func (o *operacao) confirmadasEm(alvos []*alvo, aceita func(*pasta) bool) (map[*alvo]bool, error) {
	ok := map[*alvo]bool{}
	for p, m := range porPasta(alvos, func(a *alvo, k copiaDe) bool { return aceita(k.pasta) }) {
		if err := o.s.abrirPasta(p.caminho); err != nil {
			return nil, err
		}
		existe, err := o.s.existentes(chaves(m))
		if err != nil {
			return nil, err
		}
		for u, a := range m {
			if existe[u] {
				ok[a] = true
			}
		}
	}
	return ok, nil
}

func (o *operacao) apagarCopias(m map[*pasta]map[imap.UID]*alvo) error {
	for p, us := range m {
		if err := o.s.abrirPasta(p.caminho); err != nil {
			return err
		}
		if err := o.s.expurgar(chaves(us)); err != nil {
			return err
		}
		if err := o.esquecer(p, chaves(us), us); err != nil {
			return err
		}
	}
	return nil
}

// tirarDe remove o marcador (ou a caixa de entrada). A última cópia nunca é apagada:
// ela vai para o Arquivo. "Ter outra cópia" é conferido no servidor, não só no índice.
func (o *operacao) tirarDe(alvos []*alvo, daqui func(*pasta) bool) error {
	alvos = slices.DeleteFunc(slices.Clone(alvos), func(a *alvo) bool {
		return !slices.ContainsFunc(a.copias, func(k copiaDe) bool { return daqui(k.pasta) })
	})
	if len(alvos) == 0 {
		return nil
	}
	ok, err := o.confirmadasEm(alvos, func(p *pasta) bool { return !daqui(p) && !p.descarte() })
	if err != nil {
		return err
	}
	var sozinhas []*alvo
	for _, a := range alvos {
		if !ok[a] {
			sozinhas = append(sozinhas, a)
		}
	}
	if len(sozinhas) > 0 {
		arq, err := o.garantir(Arquivo, "Archive")
		if err != nil {
			return err
		}
		for p, m := range porPasta(sozinhas, func(a *alvo, k copiaDe) bool { return daqui(k.pasta) }) {
			if err := o.s.abrirPasta(p.caminho); err != nil {
				return err
			}
			r, err := o.s.mover(chaves(m), arq.caminho)
			if err != nil {
				return erroCota(err)
			}
			if err := o.registrar(p, arq, r, m, true); err != nil {
				return err
			}
		}
	}
	return o.apagarCopias(porPasta(alvos, func(a *alvo, k copiaDe) bool { return ok[a] && daqui(k.pasta) }))
}

// comSinal diz quais mensagens têm o sinal em alguma das cópias.
func (o *operacao) comSinal(alvos []*alvo, sinal imap.Flag) (map[*alvo]bool, error) {
	tem := map[*alvo]bool{}
	for p, m := range porPasta(alvos, func(*alvo, copiaDe) bool { return true }) {
		if err := o.s.abrirPasta(p.caminho); err != nil {
			return nil, err
		}
		ms, err := o.s.Fetch(imap.UIDSetNum(chaves(m)...), &imap.FetchOptions{UID: true, Flags: true}).Collect()
		if err != nil {
			return nil, err
		}
		for _, x := range ms {
			if a := m[x.UID]; a != nil && slices.ContainsFunc(x.Flags, func(f imap.Flag) bool { return strings.EqualFold(string(f), string(sinal)) }) {
				tem[a] = true
			}
		}
	}
	return tem, nil
}

func (o *operacao) moverPara(alvos []*alvo, destino *pasta) error {
	return o.emRodadas(alvos, func(p *pasta, uids []imap.UID, m map[imap.UID]*alvo) (map[imap.UID]imap.UID, error) {
		r, err := o.s.mover(uids, destino.caminho)
		if err != nil {
			return nil, erroCota(err)
		}
		return r, o.registrar(p, destino, r, m, true)
	})
}

func erroCota(err error) error {
	var e *imap.Error
	if errors.As(err, &e) && e.Code == imap.ResponseCodeOverQuota {
		return ErrPedido("a caixa está sem espaço para esta operação")
	}
	return err
}

// --- Marcadores -------------------------------------------------------------

var cores = map[string]bool{"": true, "cinza": true, "vermelho": true, "laranja": true, "amarelo": true, "verde": true,
	"turquesa": true, "azul": true, "roxo": true, "rosa": true, "marrom": true}

func nomeValido(nome string) (string, error) {
	nome = strings.TrimSpace(nome)
	if nome == "" {
		return "", ErrPedido("dê um nome ao marcador")
	}
	if len([]rune(nome)) > 100 {
		return "", ErrPedido("o nome pode ter até 100 caracteres")
	}
	if limpar(nome, 100) != nome || strings.ContainsAny(nome, "%*\\") || strings.HasPrefix(nome, ".") {
		return "", ErrPedido("o nome tem caracteres não permitidos")
	}
	for _, parte := range strings.Split(nome, "/") {
		if strings.TrimSpace(parte) != parte || parte == "" {
			return "", ErrPedido("nome inválido: confira as barras e os espaços")
		}
	}
	if strings.EqualFold(nome, "INBOX") || strings.EqualFold(nome, PastaProgramados) {
		return "", ErrPedido("este nome é reservado")
	}
	return nome, nil
}

// CriarMarcador cria a pasta IMAP correspondente (aparece também no Outlook e no celular).
func (c *Conta) CriarMarcador(ctx context.Context, nome string, paiID int64, cor string) (int64, error) {
	nome, err := nomeValido(nome)
	if err != nil {
		return 0, err
	}
	if !cores[cor] {
		return 0, ErrPedido("cor desconhecida")
	}
	var id int64
	err = c.uso.usar(ctx, func(s *sessaoIMAP) error {
		ps, err := c.lerPastas(ctx)
		if err != nil {
			return err
		}
		if paiID != 0 {
			pai := ""
			for _, p := range ps {
				if p.id == paiID && p.papel == Marcador {
					pai = p.caminho
				}
			}
			if pai == "" {
				return ErrPedido("o marcador principal não existe mais")
			}
			nome = pai + "/" + nome
		}
		for n := range ps {
			if strings.EqualFold(n, nome) {
				return ErrPedido("já existe um marcador com esse nome")
			}
		}
		if err := s.Create(nome, nil).Wait(); err != nil {
			var e *imap.Error
			if errors.As(err, &e) {
				return ErrPedido("o servidor recusou esse nome")
			}
			return err
		}
		s.Subscribe(nome).Wait() // sem inscrição, alguns programas não mostram a pasta
		c.bdmu.Lock()
		defer c.bdmu.Unlock()
		r, err := c.g.BD.ExecContext(ctx, `INSERT INTO pastas (conta_id, caminho, cor) VALUES (?,?,?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), cor = VALUES(cor)`, c.ID, nome, cor)
		if err != nil {
			return err
		}
		id, err = r.LastInsertId()
		return err
	})
	if err == nil {
		c.mudou()
	}
	return id, err
}

func (c *Conta) ColorirMarcador(ctx context.Context, id int64, cor string) error {
	if !cores[cor] {
		return ErrPedido("cor desconhecida")
	}
	r, err := c.g.BD.ExecContext(ctx, `UPDATE pastas SET cor = ? WHERE id = ? AND conta_id = ? AND papel = 'marcador'`, cor, id, c.ID)
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		var existe int
		if c.g.BD.QueryRowContext(ctx, `SELECT 1 FROM pastas WHERE id = ? AND conta_id = ? AND papel = 'marcador'`, id, c.ID).Scan(&existe) != nil {
			return ErrPedido("marcador não encontrado")
		}
	}
	c.mudou()
	return nil
}
