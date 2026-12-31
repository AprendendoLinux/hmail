package correio

import (
	"context"
	"database/sql"
	"encoding/hex"
	"errors"
)

// MarcaDaConversa é um nome da conversa que continua valendo mesmo que o índice seja refeito. Com as
// mensagens separadas, `id` é o de uma mensagem.
func (c *Conta) MarcaDaConversa(ctx context.Context, id int64, individual bool) (string, error) {
	q := `SELECT resumo FROM referencias WHERE conta_id = ? AND conversa_id = ? ORDER BY resumo LIMIT 1`
	if individual {
		q = `SELECT r.resumo FROM mensagens m JOIN referencias r ON r.conta_id = m.conta_id AND r.conversa_id = m.conversa_id WHERE m.conta_id = ? AND m.id = ? ORDER BY r.resumo LIMIT 1`
	}
	var b []byte
	err := c.g.BD.QueryRowContext(ctx, q, c.ID, id).Scan(&b)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return hex.EncodeToString(b), err
}

func (c *Conta) ConversaDaMarca(ctx context.Context, marca string, individual bool) (int64, error) {
	b, err := hex.DecodeString(marca)
	if err != nil || len(b) != 16 {
		return 0, ErrPedido("conversa inválida")
	}
	q := `SELECT conversa_id FROM referencias WHERE conta_id = ? AND resumo = ?`
	if individual {
		q = `SELECT m.id FROM referencias r JOIN mensagens m ON m.conta_id = r.conta_id AND m.conversa_id = r.conversa_id WHERE r.conta_id = ? AND r.resumo = ? ORDER BY m.recebida DESC, m.id DESC LIMIT 1`
	}
	var id int64
	err = c.g.BD.QueryRowContext(ctx, q, c.ID, b).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrPedido("esta conversa não existe mais")
	}
	return id, err
}
