package correio

import (
	"context"
	"fmt"
	"slices"

	"github.com/emersion/go-imap/v2"

	"hmail/interno/banco"
)

// Aqui fica o que muda uma mensagem de lugar como o Gmail faz: arrastar entre marcadores,
// tirar da lixeira com os marcadores de antes, desfazer e excluir de vez.

// Antes diz onde uma mensagem estava antes de uma ação.
type Antes struct {
	ID      int64   `json:"id"`
	Pastas  []int64 `json:"pastas"`
	Lembrar []int64 `json:"lembrar,omitempty"` // na lixeira ou no spam: onde ela estava antes de ir para lá
}

func (a *alvo) nela(p *pasta) bool {
	return slices.ContainsFunc(a.copias, func(k copiaDe) bool { return k.pasta == p })
}

func (o *operacao) fotografar(alvos []*alvo) ([]Antes, error) {
	lem, err := o.lembradas(alvos)
	if err != nil {
		return nil, err
	}
	r := make([]Antes, 0, len(alvos))
	for _, a := range alvos {
		x := Antes{ID: a.id}
		for _, k := range a.copias {
			if !slices.Contains(x.Pastas, k.pasta.id) {
				x.Pastas = append(x.Pastas, k.pasta.id)
			}
		}
		for _, p := range lem[a.id] {
			x.Lembrar = append(x.Lembrar, p.id)
		}
		r = append(r, x)
	}
	return r, nil
}

// lembradas: em que pastas estavam as mensagens que agora estão na lixeira ou no spam.
func (o *operacao) lembradas(alvos []*alvo) (map[int64][]*pasta, error) {
	r := map[int64][]*pasta{}
	for lote := range slices.Chunk(alvos, 500) {
		ids := make([]int64, len(lote))
		for i, a := range lote {
			ids[i] = a.id
		}
		rs, err := o.c.g.BD.QueryContext(o.ctx, `SELECT mensagem_id, pasta_id FROM lembradas WHERE mensagem_id IN (`+banco.Marcas(len(ids), 0)+`) ORDER BY pasta_id`, banco.Args(ids)...)
		if err != nil {
			return nil, err
		}
		for rs.Next() {
			var m, p int64
			if err := rs.Scan(&m, &p); err != nil {
				rs.Close()
				return nil, err
			}
			if x := o.pastas[p]; x != nil {
				r[m] = append(r[m], x)
			}
		}
		rs.Close()
		if err := rs.Err(); err != nil {
			return nil, err
		}
	}
	return r, nil
}

// lembrar anota os lugares de quem está indo para a lixeira ou o spam. Como no Gmail, os
// marcadores continuam aparecendo lá e voltam junto com a mensagem.
func (o *operacao) lembrar(alvos []*alvo) error {
	onde := map[int64][]int64{}
	for _, a := range alvos {
		if a.soDescarte() {
			continue // do spam para a lixeira: vale o que já estava anotado
		}
		onde[a.id] = nil
		for _, k := range a.copias {
			if !k.pasta.descarte() && !slices.Contains(onde[a.id], k.pasta.id) {
				onde[a.id] = append(onde[a.id], k.pasta.id)
			}
		}
	}
	return o.c.anotarLugares(o.ctx, onde)
}

// anotarLugares troca o que estava anotado de cada mensagem.
func (c *Conta) anotarLugares(ctx context.Context, onde map[int64][]int64) error {
	if len(onde) == 0 {
		return nil
	}
	var ids []int64
	var v []any
	for m, ps := range onde {
		ids = append(ids, m)
		for _, p := range ps {
			v = append(v, m, p)
		}
	}
	c.bdmu.Lock()
	defer c.bdmu.Unlock()
	tx, err := c.g.BD.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for lote := range slices.Chunk(ids, 500) {
		if _, err := tx.ExecContext(ctx, `DELETE FROM lembradas WHERE mensagem_id IN (`+banco.Marcas(len(lote), 0)+`)`, banco.Args(lote)...); err != nil {
			return err
		}
	}
	for lote := range slices.Chunk(v, 1000) {
		if _, err := tx.ExecContext(ctx, `INSERT IGNORE INTO lembradas (mensagem_id, pasta_id) VALUES `+banco.Marcas(len(lote)/2, 2), lote...); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// mudarDe leva para o destino e tira de onde a pessoa está olhando: a entrada, um marcador,
// a lixeira ou o spam. Das outras listas (Enviados, Com estrela, busca...) não há de onde
// tirar, então só acrescenta o marcador, como no Gmail.
func (o *operacao) mudarDe(alvos []*alvo, visao string, destino *pasta) error {
	var origem func(*pasta) bool
	var id int64
	switch {
	case visao == Lixeira || visao == Spam:
		return o.tirarDoDescarte(alvos, destino)
	case visao == Entrada:
		origem = func(p *pasta) bool { return p.papel == Entrada }
	default:
		if n, _ := fmt.Sscanf(visao, "marcador:%d", &id); n == 1 {
			origem = func(p *pasta) bool { return p.id == id }
		}
	}
	if origem != nil && !origem(destino) {
		// Mover direto não ocupa espaço a mais na caixa.
		so := slices.DeleteFunc(slices.Clone(alvos), func(a *alvo) bool { return a.nela(destino) || a.naoSaiu() })
		if destino.papel == Entrada {
			so = paraEntrada(so, alvos)
		}
		for p, m := range porPasta(so, func(_ *alvo, k copiaDe) bool { return origem(k.pasta) }) {
			if err := o.s.abrirPasta(p.caminho); err != nil {
				return err
			}
			r, err := o.s.mover(chaves(m), destino.caminho)
			if err != nil {
				return erroCota(err)
			}
			if err := o.registrar(p, destino, r, m, true); err != nil {
				return err
			}
		}
	}
	var err error
	if destino.papel == Entrada {
		err = o.trazerParaEntrada(alvos, destino)
	} else {
		err = o.copiarPara(alvos, destino)
	}
	if err != nil || origem == nil || origem(destino) {
		return err
	}
	return o.tirarDe(alvos, origem)
}

// paraEntrada separa, entre as candidatas, as que vão para a Caixa de entrada: as recebidas.
// As enviadas só vão quando a conversa inteira é de enviadas; senão ficariam repetidas na
// entrada do Outlook e do celular sem mudar nada na lista.
func paraEntrada(candidatas, todas []*alvo) []*alvo {
	recebida := map[int64]bool{}
	for _, a := range todas {
		if !a.naoSaiu() && !a.enviada() {
			recebida[a.conversa] = true
		}
	}
	return slices.DeleteFunc(slices.Clone(candidatas), func(a *alvo) bool {
		return a.naoSaiu() || (a.enviada() && recebida[a.conversa])
	})
}

func (a *alvo) enviada() bool { return a.em(Enviados) || (a.minha && a.soDescarte()) }

// trazerParaEntrada desfaz arquivar, excluir e spam.
func (o *operacao) trazerParaEntrada(alvos []*alvo, entrada *pasta) error {
	var fora, dentro []*alvo
	for _, a := range alvos {
		if a.soDescarte() {
			dentro = append(dentro, a)
		} else if !a.em(Entrada) {
			fora = append(fora, a)
		}
	}
	// Se só está no arquivo, move; se está em algum marcador, copia.
	var mover, copiar []*alvo
	for _, a := range paraEntrada(fora, alvos) {
		if slices.ContainsFunc(a.copias, func(k copiaDe) bool { return k.pasta.papel != Arquivo && !k.pasta.descarte() }) {
			copiar = append(copiar, a)
		} else {
			mover = append(mover, a)
		}
	}
	if err := o.copiarPara(copiar, entrada); err != nil {
		return err
	}
	if err := o.moverPara(mover, entrada); err != nil {
		return err
	}
	return o.tirarDoDescarte(dentro, entrada)
}

// tirarDoDescarte leva da lixeira (ou do spam) para o destino, com os marcadores que a
// mensagem tinha. As enviadas voltam para Enviados e os rascunhos, para Rascunhos.
func (o *operacao) tirarDoDescarte(alvos []*alvo, destino *pasta) error {
	if len(alvos) == 0 {
		return nil
	}
	lem, err := o.lembradas(alvos)
	if err != nil {
		return err
	}
	rasc, err := o.comSinal(alvos, imap.FlagDraft)
	if err != nil {
		return err
	}
	// Um envio programado excluído volta como rascunho, para não sair sem a pessoa querer.
	enviada := func(a *alvo) bool {
		return a.minha && !slices.ContainsFunc(lem[a.id], func(p *pasta) bool { return p.papel == Entrada }) ||
			slices.ContainsFunc(lem[a.id], func(p *pasta) bool { return p.papel == Enviados })
	}
	recebida := map[int64]bool{}
	for _, a := range alvos {
		if !rasc[a] && !enviada(a) {
			recebida[a.conversa] = true
		}
	}
	quer := map[*alvo][]*pasta{}
	for _, a := range alvos {
		if rasc[a] {
			p, err := o.garantir(Rascunhos, "Drafts")
			if err != nil {
				return err
			}
			quer[a] = []*pasta{p}
			continue
		}
		if destino.papel != Entrada || !enviada(a) || !recebida[a.conversa] {
			quer[a] = append(quer[a], destino)
		}
		if enviada(a) {
			p, err := o.garantir(Enviados, "Sent")
			if err != nil {
				return err
			}
			quer[a] = append(quer[a], p)
		}
		voltam := lem[a.id]
		for _, k := range a.copias { // uma cópia que outro programa deixou fora da lixeira fica onde está
			if !k.pasta.descarte() {
				voltam = append(slices.Clone(voltam), k.pasta)
			}
		}
		for _, p := range voltam {
			if (p.papel == Marcador || a.nela(p)) && !slices.Contains(quer[a], p) {
				quer[a] = append(quer[a], p)
			}
		}
	}
	return o.ajustar(quer)
}

// ajustar deixa cada mensagem exatamente nas pastas pedidas. Só apaga uma cópia depois de
// conferir no servidor que a mensagem está em uma das pastas pedidas.
func (o *operacao) ajustar(quer map[*alvo][]*pasta) error {
	alvos := make([]*alvo, 0, len(quer))
	for a, ps := range quer {
		if len(ps) > 0 {
			alvos = append(alvos, a)
		}
	}
	slices.SortFunc(alvos, func(a, b *alvo) int { return int(a.id - b.id) })
	// Quem não está em nenhuma delas vai movida para a primeira: não ocupa espaço a mais.
	mover := map[*pasta][]*alvo{}
	for _, a := range alvos {
		if !slices.ContainsFunc(quer[a], a.nela) {
			mover[quer[a][0]] = append(mover[quer[a][0]], a)
		}
	}
	for p, as := range mover {
		if err := o.moverPara(as, p); err != nil {
			return err
		}
	}
	copiar := map[*pasta][]*alvo{}
	for _, a := range alvos {
		for _, p := range quer[a] {
			if !a.nela(p) {
				copiar[p] = append(copiar[p], a)
			}
		}
	}
	for p, as := range copiar {
		if err := o.copiarQualquer(as, p); err != nil {
			return err
		}
	}
	ok := map[*alvo]bool{}
	for p, m := range porPasta(alvos, func(a *alvo, k copiaDe) bool { return slices.Contains(quer[a], k.pasta) }) {
		if err := o.s.abrirPasta(p.caminho); err != nil {
			return err
		}
		existe, err := o.s.existentes(chaves(m))
		if err != nil {
			return err
		}
		for u, a := range m {
			ok[a] = ok[a] || existe[u]
		}
	}
	return o.apagarCopias(porPasta(alvos, func(a *alvo, k copiaDe) bool { return ok[a] && !slices.Contains(quer[a], k.pasta) }))
}

// Desfazer devolve as mensagens para onde estavam antes de uma ação.
func (c *Conta) Desfazer(ctx context.Context, antes []Antes) error {
	if len(antes) == 0 {
		return ErrPedido("não há o que desfazer")
	}
	err := c.operar(ctx, func(o *operacao) error {
		for lote := range slices.Chunk(antes, 500) {
			ids := make([]int64, len(lote))
			por := map[int64]Antes{}
			for i, x := range lote {
				ids[i], por[x.ID] = x.ID, x
			}
			alvos, err := o.carregar(ids, true)
			if err != nil {
				return err
			}
			quer, notas := map[*alvo][]*pasta{}, map[int64][]int64{}
			for _, a := range alvos {
				descarte := false
				for _, id := range por[a.id].Pastas {
					p := o.pastas[id]
					if p == nil {
						continue // a pasta foi apagada nesse meio-tempo
					}
					if p.papel == Programados && !a.nela(p) {
						if p, err = o.garantir(Rascunhos, "Drafts"); err != nil {
							return err
						}
					}
					descarte = descarte || p.descarte()
					quer[a] = append(quer[a], p)
				}
				if descarte {
					notas[a.id] = slices.DeleteFunc(slices.Clone(por[a.id].Lembrar), func(id int64) bool { return o.pastas[id] == nil })
				}
			}
			if err := o.ajustar(quer); err != nil {
				return err
			}
			if err := c.anotarLugares(ctx, notas); err != nil {
				return err
			}
		}
		return nil
	})
	c.mudou()
	c.Sincronizar()
	return err
}

// apagarDeVez exclui as cópias da lixeira. Não tem volta.
func (o *operacao) apagarDeVez(alvos []*alvo) error {
	if err := o.apagarCopias(porPasta(alvos, func(_ *alvo, k copiaDe) bool { return k.pasta.papel == Lixeira })); err != nil {
		return err
	}
	ids := make([]int64, len(alvos))
	for i, a := range alvos {
		ids[i] = a.id
	}
	return o.c.esquecerSemCopia(o.ctx, ids)
}

// esquecerSemCopia tira do índice o assunto e o trecho do que já não existe em pasta nenhuma.
func (c *Conta) esquecerSemCopia(ctx context.Context, ids []int64) error {
	c.bdmu.Lock()
	defer c.bdmu.Unlock()
	for lote := range slices.Chunk(ids, 500) {
		if _, err := c.g.BD.ExecContext(ctx, `DELETE m FROM mensagens m LEFT JOIN copias c ON c.mensagem_id = m.id
			WHERE m.conta_id = ? AND c.mensagem_id IS NULL AND m.id IN (`+banco.Marcas(len(lote), 0)+`)`, append([]any{c.ID}, banco.Args(lote)...)...); err != nil {
			return err
		}
	}
	return nil
}

// EsvaziarLixeira exclui de vez o que a pessoa vê na Lixeira. O que chegar lá enquanto isso fica.
func (c *Conta) EsvaziarLixeira(ctx context.Context) (n int, err error) {
	err = c.operar(ctx, func(o *operacao) error {
		for _, p := range o.pastas {
			if p.papel != Lixeira {
				continue
			}
			rs, err := c.g.BD.QueryContext(ctx, `SELECT uid, mensagem_id FROM copias WHERE pasta_id = ? ORDER BY uid`, p.id)
			if err != nil {
				return err
			}
			var uids []imap.UID
			var ids []int64
			for rs.Next() {
				var u imap.UID
				var id int64
				if err := rs.Scan(&u, &id); err != nil {
					rs.Close()
					return err
				}
				uids, ids = append(uids, u), append(ids, id)
			}
			rs.Close()
			if err := rs.Err(); err != nil {
				return err
			}
			if len(uids) == 0 {
				continue
			}
			sel, err := o.s.selecionar(p.caminho)
			if err != nil {
				return err
			}
			// Numa pasta recriada por fora, os mesmos números podem ser de outras mensagens.
			if p.uidvalidity != 0 && p.uidvalidity != sel.UIDValidity {
				return ErrPedido("a Lixeira mudou agora há pouco; atualize a página e tente de novo")
			}
			for i := 0; i < len(uids); i += 500 {
				f := min(i+500, len(uids))
				if err := o.s.expurgar(uids[i:f]); err != nil {
					return err
				}
				if err := o.esquecer(p, uids[i:f], nil); err != nil {
					return err
				}
				if err := c.esquecerSemCopia(ctx, ids[i:f]); err != nil {
					return err
				}
				n += f - i
			}
		}
		return nil
	})
	c.mudou()
	c.Sincronizar()
	return n, err
}
