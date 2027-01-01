package correio

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/emersion/go-imap/v2"
)

// familia devolve o marcador e os submarcadores dele, dos mais fundos para o principal.
func familia(ps map[string]*pasta, id int64) (*pasta, []*pasta) {
	var alvo *pasta
	for _, p := range ps {
		if p.id == id && p.papel == Marcador {
			alvo = p
		}
	}
	if alvo == nil {
		return nil, nil
	}
	r := []*pasta{alvo}
	for _, p := range ps {
		if strings.HasPrefix(p.caminho, alvo.caminho+"/") {
			r = append(r, p)
		}
	}
	slices.SortFunc(r, func(a, b *pasta) int { return strings.Compare(b.caminho, a.caminho) })
	return alvo, r
}

// RenomearMarcador muda o nome (ou o lugar) do marcador e dos submarcadores. Usa a conexão
// da sincronização: assim nenhuma rodada vê a mudança pela metade.
func (c *Conta) RenomearMarcador(ctx context.Context, id int64, nome string) (antes, depois string, err error) {
	if nome, err = nomeValido(nome); err != nil {
		return "", "", err
	}
	err = c.sinc.usar(ctx, func(s *sessaoIMAP) error {
		ps, err := c.lerPastas(ctx)
		if err != nil {
			return err
		}
		p, todos := familia(ps, id)
		if p == nil {
			return ErrPedido("marcador não encontrado")
		}
		antes, depois = p.caminho, nome
		if antes == depois {
			return nil
		}
		if strings.HasPrefix(depois, antes+"/") {
			return ErrPedido("um marcador não pode ficar dentro dele mesmo")
		}
		for n, x := range ps {
			if strings.EqualFold(n, depois) && x.id != id {
				return ErrPedido("já existe um marcador com esse nome")
			}
		}
		c.terminarIndice(ctx, todos)
		if s.c.pasta != "" {
			if err := s.Unselect().Wait(); err != nil {
				return err
			}
			s.c.pasta = ""
		}
		if err := s.Rename(antes, depois, nil).Wait(); err != nil {
			var e *imap.Error
			if errors.As(err, &e) {
				return ErrPedido("o servidor recusou esse nome")
			}
			return err
		}
		c.trocarConexoes(s)
		c.bdmu.Lock()
		defer c.bdmu.Unlock()
		for _, x := range todos {
			novo := depois + strings.TrimPrefix(x.caminho, antes)
			s.Unsubscribe(x.caminho).Wait()
			if x.inscrita {
				s.Subscribe(novo).Wait()
			}
			if _, err := c.g.BD.ExecContext(ctx, `UPDATE pastas SET caminho = ? WHERE id = ?`, novo, x.id); err != nil {
				return err
			}
		}
		return nil
	})
	if err == nil {
		c.mudou()
		c.Sincronizar()
	}
	return
}

// Exibicao diz onde um marcador aparece. Só muda o que não é nil.
type Exibicao struct {
	NaLista      *string `json:"naLista"`
	NasMensagens *bool   `json:"nasMensagens"`
	NoIMAP       *bool   `json:"noImap"`
}

var naLista = map[string]bool{"mostrar": true, "ocultar": true, "naolidas": true}

// ExibirMarcador muda onde o marcador aparece. Nos outros programas, quem decide é a inscrição
// da pasta; as do sistema o mailcow mantém sempre inscritas, menos a dos programados, que é nossa.
func (c *Conta) ExibirMarcador(ctx context.Context, id int64, e Exibicao) error {
	if e.NaLista != nil && !naLista[*e.NaLista] {
		return ErrPedido("opção desconhecida")
	}
	// Na conexão da sincronização: nenhuma rodada em curso grava por cima com a lista antiga.
	err := c.sinc.usar(ctx, func(s *sessaoIMAP) error {
		ps, err := c.lerPastas(ctx)
		if err != nil {
			return err
		}
		var p *pasta
		for _, x := range ps {
			if x.id == id && (x.papel == Marcador || x.papel == Programados && e.NaLista == nil && e.NasMensagens == nil) {
				p = x
			}
		}
		if p == nil {
			return ErrPedido("marcador não encontrado")
		}
		if e.NoIMAP != nil {
			cmd := s.Unsubscribe
			if *e.NoIMAP {
				cmd = s.Subscribe
			}
			if err := cmd(p.caminho).Wait(); err != nil {
				return err
			}
		}
		c.bdmu.Lock()
		defer c.bdmu.Unlock()
		_, err = c.g.BD.ExecContext(ctx, `UPDATE pastas SET na_lista = COALESCE(?, na_lista), nas_mensagens = COALESCE(?, nas_mensagens), inscrita = COALESCE(?, inscrita) WHERE id = ?`,
			e.NaLista, e.NasMensagens, e.NoIMAP, id)
		return err
	})
	if err == nil {
		c.mudou()
	}
	return err
}

// ApagarMarcador remove o marcador e os submarcadores, nunca as mensagens: as que só
// estavam ali vão para o Arquivo.
func (c *Conta) ApagarMarcador(ctx context.Context, id int64) (nomes []string, err error) {
	err = c.sinc.usar(ctx, func(s *sessaoIMAP) error {
		ps, err := c.lerPastas(ctx)
		if err != nil {
			return err
		}
		p, todos := familia(ps, id)
		if p == nil {
			return ErrPedido("marcador não encontrado")
		}
		o := &operacao{c: c, ctx: ctx, s: s, pastas: map[int64]*pasta{}}
		for _, x := range ps {
			o.pastas[x.id] = x
		}
		c.terminarIndice(ctx, todos)
		for _, x := range todos {
			if err := o.esvaziar(x); err != nil {
				return err
			}
			if s.c.pasta != "" {
				if err := s.Unselect().Wait(); err != nil {
					return err
				}
				s.c.pasta = ""
			}
			if err := s.Delete(x.caminho).Wait(); err != nil {
				return err
			}
			c.trocarConexoes(s)
			s.Unsubscribe(x.caminho).Wait()
			c.bdmu.Lock()
			_, err := c.g.BD.ExecContext(ctx, `DELETE FROM pastas WHERE id = ?`, x.id)
			c.bdmu.Unlock()
			if err != nil {
				return err
			}
			delete(o.pastas, x.id)
			nomes = append(nomes, x.caminho)
		}
		return nil
	})
	c.mudou()
	c.Sincronizar()
	return
}

func (o *operacao) esvaziar(p *pasta) error {
	rs, err := o.c.g.BD.QueryContext(o.ctx, `SELECT DISTINCT mensagem_id FROM copias WHERE pasta_id = ?`, p.id)
	if err != nil {
		return err
	}
	var ids []int64
	for rs.Next() {
		var id int64
		if err := rs.Scan(&id); err != nil {
			rs.Close()
			return err
		}
		ids = append(ids, id)
	}
	rs.Close()
	if err := rs.Err(); err != nil {
		return err
	}
	for lote := range slices.Chunk(ids, 200) {
		alvos, err := o.carregar(lote, true)
		if err != nil {
			return err
		}
		if err := o.tirarDe(alvos, func(q *pasta) bool { return q.id == p.id }); err != nil {
			return err
		}
	}
	// O que chegou agora e o índice ainda não conhece também vai para o Arquivo.
	if _, err := o.s.selecionar(p.caminho); err != nil {
		return err
	}
	d, err := o.s.UIDSearch(&imap.SearchCriteria{}, nil).Wait()
	if err != nil {
		return err
	}
	if us := d.AllUIDs(); len(us) > 0 {
		arq, err := o.garantir(Arquivo, "Archive")
		if err != nil {
			return err
		}
		if _, err := o.s.mover(us, arq.caminho); err != nil {
			return erroCota(err)
		}
		if d, err = o.s.UIDSearch(&imap.SearchCriteria{}, nil).Wait(); err != nil {
			return err
		}
		if len(d.AllUIDs()) > 0 {
			return errors.New("o marcador ainda tem mensagens; nada mais foi apagado")
		}
	}
	return nil
}
