package correio

import (
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"hmail/interno/banco"
)

// classificar decide se as mensagens que ainda não passaram por aqui são importantes. O Gmail
// aprende com o uso de todos; aqui a regra é simples e dá para explicar: é importante o que vem
// de alguém para quem a pessoa já escreveu, ou numa conversa de que ela participa. Listas e
// endereços automáticos ficam de fora, e o que a pessoa marcou para um remetente vale mais.
func (c *Conta) classificar(ctx context.Context) error {
	meus := banco.Args(c.Enderecos(ctx))
	marcas := banco.Marcas(len(meus), 0)
	args := append([]any{}, meus...)
	args = append(append(args, c.ID), meus...)
	args = append(append(args, c.ID), meus...)
	c.bdmu.Lock()
	defer c.bdmu.Unlock()
	// Os números só crescem: o que já passou por aqui não precisa ser lido de novo.
	var ate int64
	if err := c.g.BD.QueryRowContext(ctx, `SELECT COALESCE(MAX(id), 0) FROM mensagens WHERE conta_id = ?`, c.ID).Scan(&ate); err != nil || ate == c.classificada {
		return err
	}
	args = append(args, c.ID, c.classificada)
	_, err := c.g.BD.ExecContext(ctx, `INSERT IGNORE INTO importancia (mensagem_id, sim)
		SELECT m.id, COALESCE((SELECT d.sim FROM importancia_de d WHERE d.conta_id = m.conta_id AND d.email = m.de_email AND d.desde <= m.recebida),
			m.lista = '' AND m.de_email NOT IN (`+marcas+`) AND m.de_email NOT REGEXP 'no-?reply|nao-?responda|mailer-daemon' AND (
				m.de_email COLLATE utf8mb4_0900_ai_ci IN (SELECT j.email COLLATE utf8mb4_0900_ai_ci FROM mensagens e, JSON_TABLE(e.para, '$[*]' COLUMNS (email VARCHAR(320) PATH '$.email')) j
					WHERE e.conta_id = ? AND e.de_email IN (`+marcas+`) AND j.email IS NOT NULL)
				OR m.conversa_id IN (SELECT e.conversa_id FROM mensagens e WHERE e.conta_id = ? AND e.de_email IN (`+marcas+`))))
		FROM mensagens m LEFT JOIN importancia i ON i.mensagem_id = m.id WHERE m.conta_id = ? AND m.id > ? AND i.mensagem_id IS NULL`, args...)
	if err == nil {
		c.classificada = ate
	}
	return err
}

// marcarImportancia guarda a escolha da pessoa e a usa nas próximas mensagens do remetente.
func (c *Conta) marcarImportancia(ctx context.Context, ids []int64, individual, sim bool) error {
	col := "conversa_id"
	if individual {
		col = "id"
	}
	rs, err := c.g.BD.QueryContext(ctx, `SELECT id, `+col+`, de_email FROM mensagens WHERE conta_id = ? AND `+col+` IN (`+banco.Marcas(len(ids), 0)+`) ORDER BY recebida, id`,
		append([]any{c.ID}, banco.Args(ids)...)...)
	if err != nil {
		return err
	}
	var v []any
	quem, meus := map[int64]string{}, c.Enderecos(ctx)
	for rs.Next() {
		var id, grupo int64
		var de string
		if err := rs.Scan(&id, &grupo, &de); err != nil {
			rs.Close()
			return err
		}
		v = append(v, id, sim)
		if de = strings.ToLower(de); de != "" && !slices.Contains(meus, de) {
			quem[grupo] = de // fica o último que escreveu
		}
	}
	rs.Close()
	if err := rs.Err(); err != nil {
		return err
	}
	if len(v) == 0 {
		return ErrNaoAchada
	}
	c.bdmu.Lock()
	defer c.bdmu.Unlock()
	if _, err := c.g.BD.ExecContext(ctx, `REPLACE INTO importancia (mensagem_id, sim) VALUES `+banco.Marcas(len(v)/2, 2), v...); err != nil {
		return err
	}
	for _, de := range quem {
		if _, err := c.g.BD.ExecContext(ctx, `REPLACE INTO importancia_de (conta_id, email, sim, desde) VALUES (?, ?, ?, UTC_TIMESTAMP())`, c.ID, de, sim); err != nil {
			return err
		}
	}
	return nil
}

const importante = `EXISTS (SELECT 1 FROM importancia i WHERE i.mensagem_id = %s AND i.sim)`

// secoes traduz as seções da Caixa de entrada. Cada critério vira uma tabela com as conversas
// que o atendem, lida uma vez só: com NOT IN, o MySQL a consultava de novo a cada linha. Olha a
// conversa inteira, como a linha da lista: uma estrela numa resposta já arquivada também conta.
type secoes struct {
	conta      int64
	individual bool
	juncoes    string
	args       []any
	vistas     map[string]string
}

func (s *secoes) tabela(cond string, args ...any) string {
	k := fmt.Sprint(cond, args)
	if s.vistas[k] == "" {
		n, col := fmt.Sprintf("s%d", len(s.vistas)), colunaLista(s.individual)
		s.juncoes += ` LEFT JOIN (SELECT DISTINCT ` + strings.Replace(col, "c.", "cs.", 1) + ` id FROM copias cs JOIN pastas ps ON ps.id = cs.pasta_id
			WHERE ps.conta_id = ? AND ps.papel NOT IN ('lixeira','spam') AND ` + cond + `) ` + n + ` ON ` + n + `.id = ` + col
		s.args = append(append(s.args, s.conta), args...)
		s.vistas[k] = n
	}
	return s.vistas[k] + ".id IS NOT NULL"
}

func (s *secoes) condicao(tipo string) (string, error) {
	const naoLida = "NOT cs.lida"
	imp := strings.Replace(importante, "%s", "cs.mensagem_id", 1)
	switch tipo {
	case SecaoNaoLidas:
		return s.tabela(naoLida), nil
	case SecaoEstrela:
		return s.tabela("cs.estrela"), nil
	case SecaoImportantes:
		return s.tabela(imp), nil
	case SecaoImportantesNaoLidas:
		return "(" + s.tabela(imp) + " AND " + s.tabela(naoLida) + ")", nil
	}
	id, err := strconv.ParseInt(strings.TrimPrefix(tipo, "marcador:"), 10, 64)
	if err != nil {
		return "", ErrPedido("seção desconhecida")
	}
	return s.tabela("ps.id = ?", id), nil
}
