package correio

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/go-sql-driver/mysql"
	"golang.org/x/text/unicode/norm"

	"hmail/interno/busca"
)

const (
	maxSugestoes = 5
	// Entre as mais recentes que combinam, quantas são comparadas para escolher as melhores.
	janelaSugestoes = 300
	maxPesquisas    = 100
)

// Sugestoes são as mensagens que aparecem embaixo da pesquisa enquanto a pessoa digita.
// Usa só o índice (assunto, pessoas, anexos e começo do texto): precisa responder a cada letra.
func (c *Conta) Sugestoes(ctx context.Context, p Pedido) ([]Conversa, error) {
	r := []Conversa{}
	if p.Busca == nil {
		return r, nil
	}
	visao := "todos"
	if p.Busca.IncluiDescarte() {
		visao = VisaoQualquer
	}
	filtro, args, err := c.filtroVisao(visao)
	if err != nil {
		return nil, err
	}
	if p.Fuso == nil {
		p.Fuso = time.UTC
	}
	t := &tradutor{conta: c, fuso: p.Fuso, agora: time.Now().In(p.Fuso)}
	cond := t.no(p.Busca)
	args = append(append([]any{c.ID}, args...), t.args...)
	col := "m.conversa_id"
	if p.Individual {
		col = "m.id"
	}
	rs, err := c.g.BD.QueryContext(ctx, `SELECT /*+ MAX_EXECUTION_TIME(2000) */ `+col+`, m.assunto, m.de_nome, m.de_email, m.destinatarios, m.nomes_anexos, m.trecho
		FROM mensagens m WHERE m.conta_id = ? AND EXISTS (SELECT 1 FROM copias c JOIN pastas p ON p.id = c.pasta_id WHERE c.mensagem_id = m.id AND `+filtro+`) AND `+cond+`
		ORDER BY m.recebida DESC LIMIT ?`, append(args, janelaSugestoes)...)
	if demorou(err) {
		return r, nil
	} else if err != nil {
		return nil, err
	}
	defer rs.Close()
	termos := p.Busca.Textos()
	for i := range termos {
		termos[i] = dobrar(termos[i])
	}
	meus := c.Enderecos(ctx)
	type achada struct {
		id     int64
		pontos int
	}
	var as []achada
	for rs.Next() {
		var a achada
		var assunto, nome, email, dest, anexos, trecho string
		if err := rs.Scan(&a.id, &assunto, &nome, &email, &dest, &anexos, &trecho); err != nil {
			return nil, err
		}
		if len(termos) > 0 {
			// O endereço da própria pessoa está em tudo e não diz nada sobre a mensagem.
			a.pontos = distancia(termos, dobrar(assunto+"\n"+anexos+"\n"+semMeus(nome+" "+email+"\n"+dest, meus)), dobrar(trecho))
		}
		as = append(as, a)
	}
	if err := rs.Err(); err != nil && !demorou(err) { // se demorou, vale o que já foi achado
		return nil, err
	}
	slices.SortStableFunc(as, func(a, b achada) int { return a.pontos - b.pontos })
	var ids []int64
	for _, a := range as {
		if len(ids) < maxSugestoes && !slices.Contains(ids, a.id) {
			ids = append(ids, a.id)
		}
	}
	if len(ids) == 0 {
		return r, nil
	}
	ms, err := c.mensagensDe(ctx, ids, p.Individual, visao)
	if err != nil {
		return nil, err
	}
	por := map[int64][]Mensagem{}
	for _, m := range ms {
		por[m.Conversa] = append(por[m.Conversa], m)
	}
	for _, id := range ids {
		if len(por[id]) > 0 {
			r = append(r, resumir(id, por[id]))
		}
	}
	return r, nil
}

// demorou: numa caixa enorme, é melhor sugerir menos do que segurar o banco.
func demorou(err error) bool {
	var e *mysql.MySQLError
	return errors.As(err, &e) && e.Number == 3024
}

// distancia é menor quanto melhor a mensagem combina: 0 se cada termo começa uma palavra do
// assunto, das pessoas ou dos anexos; mais se só começa uma do texto ou está no meio de outra.
func distancia(termos []string, principal, texto string) (n int) {
	for _, t := range termos {
		if comecaPalavra(principal, t) {
			continue
		}
		if n++; !comecaPalavra(texto, t) {
			n++
		}
	}
	return n
}

func comecaPalavra(s, t string) bool {
	if t == "" {
		return false
	}
	antes := ' '
	for i, r := range s {
		if !unicode.IsLetter(antes) && !unicode.IsDigit(antes) && strings.HasPrefix(s[i:], t) {
			return true
		}
		antes = r
	}
	return false
}

func semMeus(linhas string, meus []string) string {
	var b strings.Builder
	for l := range strings.SplitSeq(linhas, "\n") {
		if !slices.ContainsFunc(meus, func(e string) bool { return strings.HasSuffix(l, " "+e) }) {
			b.WriteString(l + "\n")
		}
	}
	return b.String()
}

// dobrar deixa em minúsculas e sem acentos, como o banco compara.
func dobrar(s string) string {
	return strings.ToLower(strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Mn, r) {
			return -1
		}
		return r
	}, norm.NFD.String(s)))
}

// Pesquisas são as últimas que a pessoa fez, da mais nova para a mais antiga.
func (c *Conta) Pesquisas(ctx context.Context) ([]string, error) {
	rs, err := c.g.BD.QueryContext(ctx, `SELECT texto FROM pesquisas WHERE conta_id = ? ORDER BY feita_em DESC LIMIT ?`, c.ID, maxPesquisas)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r := []string{}
	for rs.Next() {
		var t string
		if err := rs.Scan(&t); err != nil {
			return nil, err
		}
		r = append(r, t)
	}
	return r, rs.Err()
}

func (c *Conta) LembrarPesquisa(ctx context.Context, texto string) error {
	if texto = limpar(texto, 300); busca.Ler(texto) == nil {
		return nil
	}
	if _, err := c.g.BD.ExecContext(ctx, `INSERT INTO pesquisas (conta_id, texto, feita_em) VALUES (?, ?, NOW(6)) ON DUPLICATE KEY UPDATE texto = VALUES(texto), feita_em = VALUES(feita_em)`, c.ID, texto); err != nil {
		return err
	}
	_, err := c.g.BD.ExecContext(ctx, `DELETE FROM pesquisas WHERE conta_id = ? AND feita_em < (SELECT feita_em FROM (SELECT feita_em FROM pesquisas WHERE conta_id = ? ORDER BY feita_em DESC LIMIT 1 OFFSET ?) x)`, c.ID, c.ID, maxPesquisas-1)
	return err
}

func (c *Conta) EsquecerPesquisa(ctx context.Context, texto string) error {
	_, err := c.g.BD.ExecContext(ctx, `DELETE FROM pesquisas WHERE conta_id = ? AND texto = ?`, c.ID, texto)
	return err
}
