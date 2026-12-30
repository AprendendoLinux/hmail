package correio

import (
	"cmp"
	"context"
	"slices"
	"strings"

	"hmail/interno/banco"
)

// Outros contatos são as pessoas para quem se escreveu e que não estão na agenda. Servem para
// completar o endereço da próxima vez; não vão para o celular.

func (c *Conta) lembrarContatos(ctx context.Context, gente []Pessoa) {
	p, err := c.Preferencias(ctx)
	if err != nil {
		return
	}
	meus := c.Enderecos(ctx)
	for _, x := range gente {
		e := strings.ToLower(x.Email)
		if !enderecoValido(e) || slices.Contains(meus, e) {
			continue
		}
		if p.GuardarContatos {
			_, err = c.g.BD.ExecContext(ctx, `INSERT INTO outros_contatos (conta_id, email, nome) VALUES (?,?,?)
				ON DUPLICATE KEY UPDATE vezes = vezes + 1, usado_em = CURRENT_TIMESTAMP, nome = IF(VALUES(nome) = '', nome, VALUES(nome))`, c.ID, e, limpar(x.Nome, 200))
		} else { // quem já estava continua, e só a contagem muda
			_, err = c.g.BD.ExecContext(ctx, `UPDATE outros_contatos SET vezes = vezes + 1, usado_em = CURRENT_TIMESTAMP WHERE conta_id = ? AND email = ?`, c.ID, e)
		}
		if err != nil {
			c.log.Warn("guardando em Outros contatos", "erro", err)
			return
		}
	}
}

type OutroContato struct {
	Pessoa
	vezes int
}

// Outros devolve os Outros contatos, dos mais usados para os menos. Na primeira vez, aproveita
// as mensagens que a pessoa já enviou.
func (c *Conta) Outros(ctx context.Context) ([]OutroContato, error) {
	var prontos, sincronizada bool
	if err := c.g.BD.QueryRowContext(ctx, `SELECT outros_prontos, sincronizada_em IS NOT NULL FROM contas WHERE id = ?`, c.ID).Scan(&prontos, &sincronizada); err != nil {
		return nil, err
	}
	if !prontos && sincronizada {
		meus := c.Enderecos(ctx)
		for _, campo := range []string{"para", "cc", "cco"} {
			if _, err := c.g.BD.ExecContext(ctx, `INSERT INTO outros_contatos (conta_id, email, nome, vezes, usado_em)
				SELECT * FROM (SELECT ? AS conta, LOWER(j.email) AS email, LEFT(MAX(j.nome), 200) AS nome, COUNT(*) AS n, MAX(m.recebida) AS quando
				FROM mensagens m, JSON_TABLE(m.`+campo+`, '$[*]' COLUMNS (nome VARCHAR(500) PATH '$.nome', email VARCHAR(500) PATH '$.email')) j
				WHERE m.conta_id = ? AND m.de_email IN (`+banco.Marcas(len(meus), 0)+`) AND j.email REGEXP '^[!-~]+@[!-~]+$' AND CHAR_LENGTH(j.email) <= 320 GROUP BY LOWER(j.email)) t
				ON DUPLICATE KEY UPDATE vezes = outros_contatos.vezes + t.n`, append([]any{c.ID, c.ID}, banco.Args(meus)...)...); err != nil {
				return nil, err
			}
		}
		if _, err := c.g.BD.ExecContext(ctx, `DELETE FROM outros_contatos WHERE conta_id = ? AND email IN (`+banco.Marcas(len(meus), 0)+`)`, append([]any{c.ID}, banco.Args(meus)...)...); err != nil {
			return nil, err
		}
		if _, err := c.g.BD.ExecContext(ctx, `UPDATE contas SET outros_prontos = TRUE WHERE id = ?`, c.ID); err != nil {
			return nil, err
		}
	}
	rs, err := c.g.BD.QueryContext(ctx, `SELECT nome, email, vezes FROM outros_contatos WHERE conta_id = ? ORDER BY vezes DESC, usado_em DESC LIMIT 5000`, c.ID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r := []OutroContato{}
	for rs.Next() {
		var x OutroContato
		if err := rs.Scan(&x.Nome, &x.Email, &x.vezes); err != nil {
			return nil, err
		}
		r = append(r, x)
	}
	return r, rs.Err()
}

func (c *Conta) EsquecerOutro(ctx context.Context, email string) error {
	_, err := c.g.BD.ExecContext(ctx, `DELETE FROM outros_contatos WHERE conta_id = ? AND email = ?`, c.ID, strings.ToLower(email))
	return err
}

// Destinatarios são as sugestões para quem escreve: os contatos e os Outros contatos.
func (c *Conta) Destinatarios(ctx context.Context, contatos []Pessoa) ([]Pessoa, error) {
	outros, err := c.Outros(ctx)
	if err != nil {
		return nil, err
	}
	vezes, ja, meus := map[string]int{}, map[string]bool{}, c.Enderecos(ctx)
	for _, x := range outros {
		vezes[x.Email] = x.vezes
	}
	r := []Pessoa{}
	por := func(p Pessoa) {
		p.Email = strings.ToLower(p.Email)
		if enderecoValido(p.Email) && !ja[p.Email] && !slices.Contains(meus, p.Email) {
			ja[p.Email] = true
			r = append(r, p)
		}
	}
	for _, p := range contatos {
		por(p)
	}
	for _, x := range outros {
		por(x.Pessoa)
	}
	slices.SortStableFunc(r, func(a, b Pessoa) int { return cmp.Compare(vezes[b.Email], vezes[a.Email]) })
	return r[:min(len(r), 5000)], nil
}
