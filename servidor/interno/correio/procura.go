package correio

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/emersion/go-imap/v2"

	"hmail/interno/banco"
	"hmail/interno/busca"
)

const (
	// Na primeira busca de uma caixa grande o Dovecot ainda vai indexar o texto, o que
	// pode levar mais de um minuto. A pessoa não espera: vê o que o índice achou, e a
	// lista se completa sozinha quando o servidor terminar.
	orcamentoTexto = 2500 * time.Millisecond
	limiteTexto    = 10 * time.Minute
)

type buscaTexto struct {
	pronto  chan struct{}
	geracao int64
	ids     []int64
	err     error
}

type cacheTextos struct {
	mu    sync.Mutex
	itens map[string]*buscaTexto
}

// procurarTexto acha, no servidor, as mensagens com o termo em qualquer parte do corpo.
// (Os cabeçalhos ficam de fora: neles estão os nomes dos servidores e programas.)
// Devolve o que for possível dentro do orçamento; completo diz se deu tempo.
func (c *Conta) procurarTexto(ctx context.Context, termos []string, descarte bool, orcamento time.Duration) (achadas map[string][]int64, completo bool) {
	achadas = map[string][]int64{}
	var faltam []string
	esperar := map[string]*buscaTexto{}
	g := c.geracao.Load()
	c.textos.mu.Lock()
	if c.textos.itens == nil || len(c.textos.itens) > 200 {
		c.textos.itens = map[string]*buscaTexto{}
	}
	chave := func(t string) string { return strconv.FormatBool(descarte) + "|" + strings.ToLower(t) }
	for _, t := range termos {
		if len([]rune(t)) < 2 {
			continue
		}
		b := c.textos.itens[chave(t)]
		if b != nil {
			select {
			case <-b.pronto:
				if b.err != nil || b.geracao != g {
					b = nil
				}
			default:
			}
		}
		if b == nil {
			b = &buscaTexto{pronto: make(chan struct{}), geracao: g}
			c.textos.itens[chave(t)] = b
			faltam = append(faltam, t)
		}
		esperar[t] = b
	}
	novas := map[string]*buscaTexto{}
	for _, t := range faltam {
		novas[t] = esperar[t]
	}
	c.textos.mu.Unlock()
	if len(novas) > 0 {
		inicio := time.Now()
		go func() {
			ctx, cancela := context.WithTimeout(c.ctx, limiteTexto)
			defer cancela()
			r, err := c.textoNoServidor(ctx, faltam, descarte)
			if err != nil && ctx.Err() == nil {
				c.log.Error("busca no texto completo", "erro", err)
			}
			for t, b := range novas {
				b.ids, b.err = r[t], err
				close(b.pronto)
			}
			if err == nil && time.Since(inicio) > orcamento {
				c.avisar(Evento{Tipo: "mudou"}) // a lista que ficou parcial pode ser refeita
			}
		}()
	}
	t := time.NewTimer(orcamento)
	defer t.Stop()
	for termo, b := range esperar {
		select {
		case <-b.pronto:
			if b.err != nil {
				return achadas, true // sem o texto completo; não adianta a tela ficar esperando
			}
			achadas[termo] = b.ids
		case <-t.C:
			return achadas, false
		case <-ctx.Done():
			return achadas, false
		}
	}
	return achadas, true
}

func (c *Conta) textoNoServidor(ctx context.Context, termos []string, descarte bool) (map[string][]int64, error) {
	r := map[string][]int64{}
	err := c.procura.usar(ctx, func(s *sessaoIMAP) error {
		ps, err := c.lerPastas(ctx)
		if err != nil {
			return err
		}
		for _, p := range ps {
			if p.descarte() && !descarte {
				continue
			}
			d, err := s.selecionar(p.caminho)
			if err != nil {
				var e *imap.Error
				if errors.As(err, &e) {
					continue // a pasta acabou de sair do ar
				}
				return err
			}
			if d.NumMessages == 0 {
				continue
			}
			for _, t := range termos {
				x, err := s.UIDSearch(&imap.SearchCriteria{Body: []string{t}}, nil).Wait()
				if err != nil {
					return fmt.Errorf("procurando em %q: %w", p.caminho, err)
				}
				for lote := range slices.Chunk(x.AllUIDs(), 5000) {
					rs, err := c.g.BD.QueryContext(ctx, `SELECT mensagem_id FROM copias WHERE pasta_id = ? AND uid IN (`+banco.Marcas(len(lote), 0)+`)`,
						append([]any{p.id}, banco.Args(lote)...)...)
					if err != nil {
						return err
					}
					for rs.Next() {
						var id int64
						if err := rs.Scan(&id); err != nil {
							rs.Close()
							return err
						}
						r[t] = append(r[t], id)
					}
					rs.Close()
					if err := rs.Err(); err != nil {
						return err
					}
				}
			}
		}
		return nil
	})
	for t := range r {
		slices.Sort(r[t])
		r[t] = slices.Compact(r[t])
	}
	return r, err
}

// condicao traduz a busca para SQL sobre mensagens (m).
func (c *Conta) condicao(ctx context.Context, n *busca.No, fuso *time.Location, orcamento time.Duration) (string, []any, bool) {
	if fuso == nil {
		fuso = time.UTC
	}
	textos, completo := c.procurarTexto(ctx, n.Textos(), n.IncluiDescarte(), orcamento)
	t := &tradutor{conta: c, fuso: fuso, textos: textos, agora: time.Now().In(fuso)}
	return t.no(n), t.args, !completo
}

type tradutor struct {
	conta  *Conta
	fuso   *time.Location
	textos map[string][]int64
	agora  time.Time
	args   []any
}

func (t *tradutor) no(n *busca.No) string {
	switch n.Tipo {
	case busca.Nao:
		return "NOT (" + t.no(n.Filhos[0]) + ")"
	case busca.E, busca.Ou:
		sep := " AND "
		if n.Tipo == busca.Ou {
			sep = " OR "
		}
		p := make([]string, len(n.Filhos))
		for i, f := range n.Filhos {
			p[i] = t.no(f)
		}
		return "(" + strings.Join(p, sep) + ")"
	}
	return "(" + t.folha(n) + ")"
}

func escaparLike(s string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s) + "%"
}

func (t *tradutor) parecido(v string, colunas ...string) string {
	p := make([]string, len(colunas))
	for i, c := range colunas {
		p[i] = c + " LIKE ?"
		t.args = append(t.args, escaparLike(v))
	}
	return strings.Join(p, " OR ")
}

const valoresJSON = `CAST(JSON_EXTRACT(%s, '$[*].*') AS CHAR) COLLATE utf8mb4_0900_ai_ci`

func (t *tradutor) folha(n *busca.No) string {
	v := n.Valor
	min := strings.ToLower(v)
	eu := min == "me" || min == "eu" || min == "mim" || min == "ich" || min == "mir" || min == "mich"
	switch n.Campo {
	case "de":
		if eu {
			es := t.conta.Enderecos(context.Background())
			t.args = append(t.args, banco.Args(es)...)
			return "m.de_email IN (" + banco.Marcas(len(es), 0) + ")"
		}
		if busca.Endereco(v) {
			t.args = append(t.args, min)
			return "m.de_email = ?"
		}
		return t.parecido(v, "m.de_nome", "m.de_email")
	case "para":
		if eu {
			v = t.conta.Email
		}
		if busca.Endereco(v) {
			v = " " + v + "\n" // cada linha é "nome endereço"
		}
		return t.parecido(v, "m.destinatarios")
	case "cc", "cco":
		if eu {
			v = t.conta.Email
		}
		return t.parecido(v, fmt.Sprintf(valoresJSON, "m."+n.Campo))
	case "assunto":
		return t.parecido(v, "m.assunto")
	case "arquivo":
		return t.parecido(v, "m.nomes_anexos")
	case "lista":
		return t.parecido(v, "m.lista")
	case "tem":
		switch min {
		case "attachment", "anexo", "anexos", "anhang", "anhänge":
			return "m.anexos > 0"
		case "userlabels", "marcador", "marcadores":
			return t.temPasta("p2.papel = 'marcador'")
		case "nouserlabels", "nomarcador", "semmarcador":
			return "NOT " + t.temPasta("p2.papel = 'marcador'")
		}
		if e := busca.Extensoes[min]; e != "" {
			t.args = append(t.args, `(?im)\.(`+e+`)$`)
			return "m.nomes_anexos REGEXP ?"
		}
		return "FALSE"
	case "esta":
		switch min {
		case "unread", "nao-lida", "não-lida", "naolida", "nao_lida", "ungelesen":
			return "NOT m.lida"
		case "read", "lida", "gelesen":
			return "m.lida"
		case "starred", "com-estrela", "estrela", "markiert":
			return "m.estrela"
		case "important", "importante", "wichtig":
			return strings.Replace(importante, "%s", "m.id", 1)
		}
		return t.lugar(v)
	case "em":
		return t.lugar(v)
	case "marcador":
		if busca.Lugar(v) == "" {
			return t.lugar(v)
		}
		// Um marcador pode se chamar "Entrada" ou "Programados": existindo, ele vale mais que a pasta do sistema.
		n := strings.NewReplacer(" ", "-", "/", "-").Replace(v)
		t.args = append(t.args, n, t.conta.ID, n)
		const nome = "papel = 'marcador' AND REPLACE(REPLACE(%s.caminho, ' ', '-'), '/', '-') COLLATE utf8mb4_0900_ai_ci = ?"
		return "(" + t.temPasta("p2."+fmt.Sprintf(nome, "p2")) + " OR (NOT EXISTS (SELECT 1 FROM pastas p3 WHERE p3.conta_id = ? AND p3." + fmt.Sprintf(nome, "p3") + ") AND " + t.lugar(v) + "))"
	case "maior", "menor":
		b, ok := busca.Tamanho(v)
		if !ok {
			return "FALSE"
		}
		t.args = append(t.args, b)
		if n.Campo == "maior" {
			return "m.tamanho > ?"
		}
		return "m.tamanho < ?"
	case "depois", "antes":
		d, ok := lerData(v, t.fuso)
		if !ok {
			return "FALSE"
		}
		t.args = append(t.args, d.UTC())
		if n.Campo == "depois" {
			return "m.recebida >= ?"
		}
		return "m.recebida < ?"
	case "mais_antigo", "mais_novo":
		d, ok := recuar(t.agora, min)
		if !ok {
			return "FALSE"
		}
		t.args = append(t.args, d.UTC())
		if n.Campo == "mais_novo" {
			return "m.recebida >= ?"
		}
		return "m.recebida < ?"
	}
	r := t.parecido(v, "m.assunto", "m.de_nome", "m.de_email", "m.destinatarios", "m.trecho", "m.nomes_anexos")
	if ids := t.textos[v]; len(ids) > 0 {
		b := make([]byte, 0, len(ids)*8)
		for i, id := range ids {
			if i > 0 {
				b = append(b, ',')
			}
			b = strconv.AppendInt(b, id, 10)
		}
		r += " OR m.id IN (" + string(b) + ")"
	}
	return r
}

func (t *tradutor) temPasta(cond string) string {
	return "EXISTS (SELECT 1 FROM copias c2 JOIN pastas p2 ON p2.id = c2.pasta_id WHERE c2.mensagem_id = m.id AND " + cond + ")"
}

func (t *tradutor) lugar(v string) string {
	switch l := busca.Lugar(v); l {
	case "qualquer":
		return "TRUE"
	case "":
		// "Clientes/Padaria Central" também vale como clientes-padaria-central.
		t.args = append(t.args, strings.NewReplacer(" ", "-", "/", "-").Replace(v))
		return t.temPasta("p2.papel IN ('marcador','arquivo') AND REPLACE(REPLACE(p2.caminho, ' ', '-'), '/', '-') COLLATE utf8mb4_0900_ai_ci = ?")
	default:
		t.args = append(t.args, l)
		return t.temPasta("p2.papel = ?")
	}
}

func lerData(v string, fuso *time.Location) (time.Time, bool) {
	if n, err := strconv.ParseInt(v, 10, 64); err == nil && n > 1e8 {
		return time.Unix(n, 0), true
	}
	v = strings.NewReplacer("-", "/", ".", "/").Replace(v)
	for _, f := range []string{"2006/1/2", "2/1/2006", "2006/1", "2006"} {
		if d, err := time.ParseInLocation(f, v, fuso); err == nil && d.Year() > 1970 && d.Year() < 3000 {
			return d, true
		}
	}
	return time.Time{}, false
}

func recuar(d time.Time, v string) (time.Time, bool) {
	if len(v) < 2 {
		return d, false
	}
	n, err := strconv.Atoi(v[:len(v)-1])
	if err != nil || n < 0 || n > 10000 {
		return d, false
	}
	switch v[len(v)-1] {
	case 'h':
		return d.Add(-time.Duration(n) * time.Hour), true
	case 'd', 't': // Tage
		return d.AddDate(0, 0, -n), true
	case 'w', 's': // semanas
		return d.AddDate(0, 0, -7*n), true
	case 'm':
		return d.AddDate(0, -n, 0), true
	case 'y', 'a', 'j': // anos
		return d.AddDate(-n, 0, 0), true
	}
	return d, false
}

// AcaoLote é o que fazer com cada mensagem encontrada.
type AcaoLote struct {
	Nome     string
	Marcador int64
}

// AplicarEmLote procura as mensagens que combinam (fora spam e lixeira) e executa as
// ações nelas, em segundo plano. O andamento vai pelos eventos.
func (c *Conta) AplicarEmLote(n *busca.No, acoes []AcaoLote) error {
	if !c.lote.CompareAndSwap(false, true) {
		return ErrPedido("já há um filtro sendo aplicado; espere ele terminar")
	}
	go func() {
		defer c.lote.Store(false)
		feito, total, err := c.aplicar(n, acoes)
		c.mudou()
		c.Sincronizar()
		if err != nil {
			c.log.Error("aplicando filtro às mensagens antigas", "erro", err, "feito", feito, "total", total)
			c.avisar(Evento{Tipo: "aplicado", Feito: feito, Total: total, Erro: "O filtro foi aplicado só em parte das mensagens antigas. Tente de novo."})
			return
		}
		c.avisar(Evento{Tipo: "aplicado", Feito: feito, Total: total})
	}()
	return nil
}

func (c *Conta) aplicar(n *busca.No, acoes []AcaoLote) (feito, total int, err error) {
	cond, args, parcial := c.condicao(c.ctx, n, nil, limiteTexto)
	if parcial {
		return 0, 0, errors.New("a busca no texto não terminou")
	}
	rs, err := c.g.BD.QueryContext(c.ctx, `SELECT DISTINCT m.id FROM mensagens m JOIN copias c ON c.mensagem_id = m.id JOIN pastas p ON p.id = c.pasta_id
		WHERE m.conta_id = ? AND p.papel NOT IN ('lixeira','spam','rascunhos','programados') AND `+cond, append([]any{c.ID}, args...)...)
	if err != nil {
		return 0, 0, err
	}
	var ids []int64
	for rs.Next() {
		var id int64
		if err := rs.Scan(&id); err != nil {
			rs.Close()
			return 0, 0, err
		}
		ids = append(ids, id)
	}
	rs.Close()
	if err := rs.Err(); err != nil {
		return 0, 0, err
	}
	total = len(ids)
	for lote := range slices.Chunk(ids, 200) {
		for _, a := range acoes {
			ctx, cancela := context.WithTimeout(c.ctx, 2*time.Minute)
			_, err := c.agir(ctx, lote, true, a.Nome, "todos", a.Marcador)
			cancela()
			if err != nil {
				return feito, total, err
			}
		}
		feito += len(lote)
		if total > 200 {
			c.avisar(Evento{Tipo: "aplicando", Feito: feito, Total: total})
		}
	}
	return feito, total, nil
}

// MarcadorPorNome acha o marcador pelo caminho completo ("Clientes/Padaria").
func (c *Conta) MarcadorPorNome(ctx context.Context, nome string) (id int64, err error) {
	ps, err := c.lerPastas(ctx)
	if err != nil {
		return 0, err
	}
	for _, p := range ps {
		if p.papel == Marcador && p.caminho == nome {
			return p.id, nil
		}
	}
	return 0, ErrPedido("o marcador do filtro não existe mais")
}
