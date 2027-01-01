package notas

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-sql-driver/mysql"

	"hmail/interno/banco"
	"hmail/interno/correio"
)

const (
	DiasNaLixeira = 7
	maxNotas      = 5000
	maxTexto      = 60000
	maxItens      = 1000
	maxMarcadores = 50
	maxPessoas    = 50
	maxImagens    = 20
	maxGuardado   = 300 << 20 // as imagens de uma pessoa
	maxVersoes    = 50
	entreVersoes  = 10 * time.Minute
)

var (
	ErrNaoAchada = errNaoAchada{}
	reID         = regexp.MustCompile(`^[0-9A-Za-z]{16}$`)
	reItem       = regexp.MustCompile(`^[0-9A-Za-z]{1,24}$`)
	cores        = []string{"", "coral", "pessego", "areia", "menta", "salvia", "nevoa", "tempestade", "crepusculo", "flor", "argila", "giz"}
	fundos       = []string{"", "mercado", "comida", "musica", "receitas", "estudo", "lugares", "viagem", "video", "festa"}
)

type errNaoAchada struct{}

func (errNaoAchada) Error() string { return "esta nota não existe mais" }

type Pessoa struct {
	Email string `json:"email"`
	Nome  string `json:"nome"`
	Dono  bool   `json:"dono"`
	conta int64
}

type Imagem struct {
	ID      string `json:"id"`
	Largura int    `json:"largura"`
	Altura  int    `json:"altura"`
	Desenho bool   `json:"desenho"`
}

// Nota é o que uma pessoa vê de uma nota. O conteúdo é de todos; a cor, o lugar e os marcadores são de cada um.
type Nota struct {
	ID         string     `json:"id"`
	Titulo     string     `json:"titulo"`
	Texto      string     `json:"texto"`
	Lista      bool       `json:"lista"`
	Itens      []Item     `json:"itens"`
	Conversa   string     `json:"conversa"` // a marca da conversa de onde ela veio; só o dono a vê
	Assunto    string     `json:"assunto"`
	Versao     int        `json:"versao"`
	Criada     time.Time  `json:"criada"`
	Editada    time.Time  `json:"editada"`
	Excluida   *time.Time `json:"excluida"`
	Cor        string     `json:"cor"`
	Fundo      string     `json:"fundo"`
	Fixada     bool       `json:"fixada"`
	Arquivada  bool       `json:"arquivada"`
	Ordem      float64    `json:"ordem"`
	Minha      bool       `json:"minha"`
	Marcadores []int64    `json:"marcadores"`
	Imagens    []Imagem   `json:"imagens"`
	Pessoas    []Pessoa   `json:"pessoas"`
}

type Marcador struct {
	ID   int64  `json:"id"`
	Nome string `json:"nome"`
}

// Mudanca traz só o que mudou. Versao e Base são o que a tela tinha quando a pessoa começou a escrever.
type Mudanca struct {
	Titulo     *string  `json:"titulo"`
	Texto      *string  `json:"texto"`
	Lista      *bool    `json:"lista"`
	Itens      *[]Item  `json:"itens"`
	Versao     int      `json:"versao"`
	Base       []Item   `json:"base"`
	Cor        *string  `json:"cor"`
	Fundo      *string  `json:"fundo"`
	Fixada     *bool    `json:"fixada"`
	Arquivada  *bool    `json:"arquivada"`
	Ordem      *float64 `json:"ordem"`
	Marcadores *[]int64 `json:"marcadores"`
	Excluida   *bool    `json:"excluida"`
}

type Servico struct{ BD *sql.DB }

func conferirTitulo(t string) (string, error) {
	t = strings.Join(strings.Fields(strings.ToValidUTF8(t, "")), " ")
	if utf8.RuneCountInString(t) > 999 {
		return "", correio.ErrPedido("o título é grande demais")
	}
	return t, nil
}

func conferirTexto(t string) (string, error) {
	if len(t) > 8*maxTexto {
		return "", correio.ErrPedido("a nota é grande demais")
	}
	t, err := Limpar(strings.ToValidUTF8(t, ""))
	if err != nil {
		return "", err
	}
	if utf8.RuneCountInString(t) > maxTexto {
		return "", correio.ErrPedido("a nota é grande demais")
	}
	return t, nil
}

func conferirItens(xs []Item) ([]Item, error) {
	if len(xs) > maxItens {
		return nil, correio.ErrPedido("o limite é de 1000 itens em cada lista")
	}
	vistos := map[string]bool{}
	for i := range xs {
		x := &xs[i]
		if !reItem.MatchString(x.ID) || vistos[x.ID] {
			return nil, correio.ErrPedido("pedido inválido")
		}
		vistos[x.ID] = true
		x.Texto = strings.TrimSpace(strings.ReplaceAll(strings.ToValidUTF8(x.Texto, ""), "\n", " "))
		if utf8.RuneCountInString(x.Texto) > 2000 {
			return nil, correio.ErrPedido("um item da lista é grande demais")
		}
		x.Recuo = x.Recuo && i > 0
	}
	if xs == nil {
		xs = []Item{}
	}
	return xs, nil
}

func conferirVisual(cor, fundo *string) error {
	if cor != nil && !slices.Contains(cores, *cor) || fundo != nil && !slices.Contains(fundos, *fundo) {
		return correio.ErrPedido("opção desconhecida")
	}
	return nil
}

func emJSON(v any) string { b, _ := json.Marshal(v); return string(b) }

// Listar traz tudo o que a pessoa vê; com `so`, apenas uma nota.
func (s *Servico) Listar(ctx context.Context, conta int64, so string) ([]Nota, error) {
	rs, err := s.BD.QueryContext(ctx, `SELECT n.id, n.conta_id, n.titulo, n.texto, n.lista, n.itens, n.conversa, n.assunto, n.versao, n.criada, n.editada, n.excluida, p.cor, p.fundo, p.fixada, p.arquivada, p.ordem
		FROM notas_pessoas p JOIN notas n ON n.id = p.nota_id WHERE p.conta_id = ? AND (? = '' OR n.id = ?) AND (n.excluida IS NULL OR n.conta_id = p.conta_id) ORDER BY p.ordem DESC`, conta, so, so)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r, onde := []Nota{}, map[string]int{}
	for rs.Next() {
		n := Nota{Itens: []Item{}, Marcadores: []int64{}, Imagens: []Imagem{}, Pessoas: []Pessoa{}}
		var dono int64
		var itens []byte
		if err := rs.Scan(&n.ID, &dono, &n.Titulo, &n.Texto, &n.Lista, &itens, &n.Conversa, &n.Assunto, &n.Versao, &n.Criada, &n.Editada, &n.Excluida, &n.Cor, &n.Fundo, &n.Fixada, &n.Arquivada, &n.Ordem); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(itens, &n.Itens); err != nil {
			return nil, err
		}
		if n.Minha = dono == conta; !n.Minha {
			n.Conversa, n.Assunto = "", ""
		}
		onde[n.ID] = len(r)
		r = append(r, n)
	}
	if err := rs.Err(); err != nil || len(r) == 0 {
		return r, err
	}
	por := func(f func(*Nota, *sql.Rows) error, sql string) error {
		rs, err := s.BD.QueryContext(ctx, sql, conta, so, so)
		if err != nil {
			return err
		}
		defer rs.Close()
		for rs.Next() {
			var id string
			x := Nota{}
			if err := f(&x, rs); err != nil {
				return err
			}
			if id = x.ID; id == "" {
				continue
			}
			if i, ok := onde[id]; ok {
				r[i].Marcadores = append(r[i].Marcadores, x.Marcadores...)
				r[i].Imagens = append(r[i].Imagens, x.Imagens...)
				r[i].Pessoas = append(r[i].Pessoas, x.Pessoas...)
			}
		}
		return rs.Err()
	}
	err = errors.Join(
		por(func(n *Nota, rs *sql.Rows) error {
			var m int64
			err := rs.Scan(&n.ID, &m)
			n.Marcadores = []int64{m}
			return err
		}, `SELECT x.nota_id, x.marcador_id FROM notas_marcadas x JOIN notas_marcadores m ON m.id = x.marcador_id WHERE m.conta_id = ? AND (? = '' OR x.nota_id = ?) ORDER BY m.nome`),
		por(func(n *Nota, rs *sql.Rows) error {
			var i Imagem
			err := rs.Scan(&n.ID, &i.ID, &i.Largura, &i.Altura, &i.Desenho)
			n.Imagens = []Imagem{i}
			return err
		}, `SELECT i.nota_id, i.id, i.largura, i.altura, i.tracos IS NOT NULL FROM notas_imagens i JOIN notas_pessoas p ON p.nota_id = i.nota_id WHERE p.conta_id = ? AND (? = '' OR i.nota_id = ?) ORDER BY i.n`),
		por(func(n *Nota, rs *sql.Rows) error {
			var p Pessoa
			err := rs.Scan(&n.ID, &p.Email, &p.Nome, &p.Dono)
			n.Pessoas = []Pessoa{p}
			return err
		}, `SELECT o.nota_id, c.email, c.nome, n.conta_id = o.conta_id FROM notas_pessoas p JOIN notas_pessoas o ON o.nota_id = p.nota_id JOIN contas c ON c.id = o.conta_id JOIN notas n ON n.id = p.nota_id
			WHERE p.conta_id = ? AND (? = '' OR p.nota_id = ?) ORDER BY n.conta_id <> o.conta_id, c.email`))
	return r, err
}

func (s *Servico) Abrir(ctx context.Context, conta int64, id string) (*Nota, error) {
	if !reID.MatchString(id) {
		return nil, ErrNaoAchada
	}
	ns, err := s.Listar(ctx, conta, id)
	if err != nil {
		return nil, err
	}
	if len(ns) == 0 {
		return nil, ErrNaoAchada
	}
	return &ns[0], nil
}

// DeQuem são as contas que veem a nota.
func (s *Servico) DeQuem(ctx context.Context, id string) (r []int64) {
	rs, err := s.BD.QueryContext(ctx, `SELECT conta_id FROM notas_pessoas WHERE nota_id = ?`, id)
	if err != nil {
		return nil
	}
	defer rs.Close()
	for rs.Next() {
		var c int64
		if rs.Scan(&c) == nil {
			r = append(r, c)
		}
	}
	return r
}

func (s *Servico) emTransacao(ctx context.Context, f func(*sql.Tx) error) error {
	for vez := 0; ; vez++ {
		tx, err := s.BD.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		if err = f(tx); err == nil {
			err = tx.Commit()
		}
		tx.Rollback()
		var me *mysql.MySQLError
		if errors.As(err, &me) && me.Number == 1213 && vez < 4 { // duas telas ao mesmo tempo
			continue
		}
		return err
	}
}

// Criar usa o id que a tela escolheu: repetir o pedido depois de uma queda não cria outra nota.
func (s *Servico) Criar(ctx context.Context, conta int64, n Nota, copiaDe string) (*Nota, error) {
	if !reID.MatchString(n.ID) {
		return nil, correio.ErrPedido("pedido inválido")
	}
	if copiaDe != "" {
		o, err := s.Abrir(ctx, conta, copiaDe)
		if err != nil {
			return nil, err
		}
		n.Titulo, n.Texto, n.Lista, n.Itens, n.Cor, n.Fundo, n.Marcadores = o.Titulo, o.Texto, o.Lista, o.Itens, o.Cor, o.Fundo, o.Marcadores
	}
	var err error
	if n.Titulo, err = conferirTitulo(n.Titulo); err != nil {
		return nil, err
	}
	if n.Texto, err = conferirTexto(n.Texto); err != nil {
		return nil, err
	}
	if n.Itens, err = conferirItens(n.Itens); err != nil {
		return nil, err
	}
	if err = conferirVisual(&n.Cor, &n.Fundo); err != nil {
		return nil, err
	}
	a := []rune(strings.ToValidUTF8(n.Assunto, ""))
	n.Assunto = string(a[:min(len(a), 300)])
	err = s.emTransacao(ctx, func(tx *sql.Tx) error {
		var quantas int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM notas WHERE conta_id = ?`, conta).Scan(&quantas); err != nil {
			return err
		}
		if quantas >= maxNotas {
			return correio.ErrPedido("o limite é de 5000 notas. Exclua algumas para criar outras")
		}
		res, err := tx.ExecContext(ctx, `INSERT INTO notas (id, conta_id, titulo, texto, lista, itens, conversa, assunto, criada, editada, editada_por) VALUES (?,?,?,?,?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP(),?) ON DUPLICATE KEY UPDATE id = id`,
			n.ID, conta, n.Titulo, n.Texto, n.Lista, emJSON(n.Itens), n.Conversa, n.Assunto, conta)
		if err != nil {
			return err
		}
		if novas, _ := res.RowsAffected(); novas == 0 {
			return nil // já existe: se for de outra pessoa, o Abrir abaixo não a acha
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO notas_pessoas (nota_id, conta_id, cor, fundo, fixada, arquivada, ordem) VALUES (?,?,?,?,?,?,?)`, n.ID, conta, n.Cor, n.Fundo, n.Fixada, n.Arquivada, ordemOu(n.Ordem)); err != nil {
			return err
		}
		if err = marcar(ctx, tx, conta, n.ID, n.Marcadores); err != nil {
			return err
		}
		if copiaDe != "" {
			rs, err := tx.QueryContext(ctx, `SELECT id FROM notas_imagens WHERE nota_id = ? ORDER BY n`, copiaDe)
			if err != nil {
				return err
			}
			var ids []string
			for rs.Next() {
				var id string
				rs.Scan(&id)
				ids = append(ids, id)
			}
			rs.Close()
			for _, id := range ids {
				if _, err := tx.ExecContext(ctx, `INSERT INTO notas_imagens (id, nota_id, n, tipo, largura, altura, tamanho, dados, tracos) SELECT ?, ?, n, tipo, largura, altura, tamanho, dados, tracos FROM notas_imagens WHERE id = ?`, novoID(), n.ID, id); err != nil {
					return err
				}
			}
			return s.cabe(ctx, tx, conta)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.Abrir(ctx, conta, n.ID)
}

func ordemOu(o float64) float64 {
	if o <= 0 || o > 1e15 {
		return float64(time.Now().UnixMilli())
	}
	return o
}

// marcar troca os marcadores que a pessoa pôs na nota. Os de outra pessoa não são tocados nem aceitos.
func marcar(ctx context.Context, tx *sql.Tx, conta int64, id string, ms []int64) error {
	if _, err := tx.ExecContext(ctx, `DELETE x FROM notas_marcadas x JOIN notas_marcadores m ON m.id = x.marcador_id WHERE x.nota_id = ? AND m.conta_id = ?`, id, conta); err != nil {
		return err
	}
	if len(ms) == 0 {
		return nil
	}
	if len(ms) > maxMarcadores {
		return correio.ErrPedido("pedido inválido")
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO notas_marcadas (nota_id, marcador_id) SELECT ?, id FROM notas_marcadores WHERE conta_id = ? AND id IN (`+banco.Marcas(len(ms), 0)+`)`, append([]any{id, conta}, banco.Args(ms)...)...)
	return err
}

// Mudar grava o que veio. Se outra pessoa mudou a mesma nota nesse meio tempo, as listas são juntadas; num
// texto vale o último, e o anterior fica no histórico.
func (s *Servico) Mudar(ctx context.Context, conta int64, id string, m Mudanca) (*Nota, error) {
	if !reID.MatchString(id) {
		return nil, ErrNaoAchada
	}
	if err := conferirVisual(m.Cor, m.Fundo); err != nil {
		return nil, err
	}
	err := s.emTransacao(ctx, func(tx *sql.Tx) error {
		var dono, por int64
		var n Nota
		var itens []byte
		if err := tx.QueryRowContext(ctx, `SELECT n.conta_id, n.titulo, n.texto, n.lista, n.itens, n.versao, n.excluida, n.editada_por FROM notas n JOIN notas_pessoas p ON p.nota_id = n.id WHERE n.id = ? AND p.conta_id = ? FOR UPDATE`, id, conta).
			Scan(&dono, &n.Titulo, &n.Texto, &n.Lista, &itens, &n.Versao, &n.Excluida, &por); errors.Is(err, sql.ErrNoRows) {
			return ErrNaoAchada
		} else if err != nil {
			return err
		}
		if err := json.Unmarshal(itens, &n.Itens); err != nil {
			return err
		}
		if n.Excluida != nil && dono != conta {
			return ErrNaoAchada
		}
		if m.Excluida != nil {
			if dono != conta {
				return correio.ErrPedido("só quem criou a nota pode excluí-la")
			}
			if _, err := tx.ExecContext(ctx, `UPDATE notas SET excluida = IF(?, COALESCE(excluida, UTC_TIMESTAMP()), NULL) WHERE id = ?`, *m.Excluida, id); err != nil {
				return err
			}
			if *m.Excluida {
				if _, err := tx.ExecContext(ctx, `UPDATE notas_pessoas SET fixada = FALSE WHERE nota_id = ?`, id); err != nil {
					return err
				}
				n.Excluida = nil // pode vir junto com o último texto
			}
		}
		if m.Titulo != nil || m.Texto != nil || m.Lista != nil || m.Itens != nil {
			if n.Excluida != nil && (m.Excluida == nil || *m.Excluida) {
				return correio.ErrPedido("restaure a nota para mudá-la")
			}
			if err := s.mudarConteudo(ctx, tx, conta, por, id, n, m); err != nil {
				return err
			}
		}
		if m.Fixada != nil && *m.Fixada && m.Arquivada == nil {
			nao := false
			m.Arquivada = &nao // fixar tira do arquivo, e arquivar solta
		} else if m.Arquivada != nil && *m.Arquivada && m.Fixada == nil {
			nao := false
			m.Fixada = &nao
		}
		if m.Ordem != nil && (*m.Ordem <= 0 || *m.Ordem > 1e15) {
			return correio.ErrPedido("pedido inválido")
		}
		if _, err := tx.ExecContext(ctx, `UPDATE notas_pessoas SET cor = COALESCE(?, cor), fundo = COALESCE(?, fundo), fixada = COALESCE(?, fixada), arquivada = COALESCE(?, arquivada), ordem = COALESCE(?, ordem) WHERE nota_id = ? AND conta_id = ?`,
			m.Cor, m.Fundo, m.Fixada, m.Arquivada, m.Ordem, id, conta); err != nil {
			return err
		}
		if m.Marcadores != nil {
			return marcar(ctx, tx, conta, id, *m.Marcadores)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.Abrir(ctx, conta, id)
}

func (s *Servico) mudarConteudo(ctx context.Context, tx *sql.Tx, conta, por int64, id string, n Nota, m Mudanca) (err error) {
	novo := n
	if m.Titulo != nil {
		if novo.Titulo, err = conferirTitulo(*m.Titulo); err != nil {
			return err
		}
	}
	if m.Texto != nil {
		if novo.Texto, err = conferirTexto(*m.Texto); err != nil {
			return err
		}
	}
	if m.Lista != nil {
		novo.Lista = *m.Lista
	}
	if m.Itens != nil {
		novo.Itens = *m.Itens
		if m.Versao != n.Versao && m.Base != nil && novo.Lista && n.Lista {
			novo.Itens = juntar(m.Base, novo.Itens, n.Itens)
		}
		if novo.Itens, err = conferirItens(novo.Itens); err != nil {
			return err
		}
	}
	antes := emTexto(n.Titulo, n.Texto, n.Lista, n.Itens)
	if novo.Titulo == n.Titulo && novo.Texto == n.Texto && novo.Lista == n.Lista && slices.Equal(novo.Itens, n.Itens) {
		return nil
	}
	if antes != "" && antes != emTexto(novo.Titulo, novo.Texto, novo.Lista, novo.Itens) {
		var ultima sql.NullTime
		if err := tx.QueryRowContext(ctx, `SELECT MAX(quando) FROM notas_versoes WHERE nota_id = ?`, id).Scan(&ultima); err != nil {
			return err
		}
		// Uma versão por vez que se escreve, e sempre a de outra pessoa que vai ser trocada.
		if !ultima.Valid || time.Since(ultima.Time) > entreVersoes || por != conta || m.Versao != n.Versao && m.Texto != nil {
			if _, err := tx.ExecContext(ctx, `INSERT INTO notas_versoes (nota_id, quando, conta_id, texto) SELECT id, UTC_TIMESTAMP(), editada_por, ? FROM notas WHERE id = ?`, antes, id); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `DELETE FROM notas_versoes WHERE nota_id = ? AND id <= (SELECT id FROM (SELECT id FROM notas_versoes WHERE nota_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?) x)`, id, id, maxVersoes); err != nil {
				return err
			}
		}
	}
	_, err = tx.ExecContext(ctx, `UPDATE notas SET titulo = ?, texto = ?, lista = ?, itens = ?, versao = versao + 1, editada = UTC_TIMESTAMP(), editada_por = ? WHERE id = ?`, novo.Titulo, novo.Texto, novo.Lista, emJSON(novo.Itens), conta, id)
	return err
}

// Apagar tira de vez uma nota que está na lixeira. Quem não é o dono só deixa de vê-la.
func (s *Servico) Apagar(ctx context.Context, conta int64, id string) error {
	n, err := s.Abrir(ctx, conta, id)
	if err != nil {
		return err
	}
	if !n.Minha {
		return s.sair(ctx, id, conta)
	}
	if n.Excluida == nil {
		return correio.ErrPedido("mande a nota para a lixeira antes")
	}
	_, err = s.BD.ExecContext(ctx, `DELETE FROM notas WHERE id = ? AND conta_id = ? AND excluida IS NOT NULL`, id, conta)
	return err
}

func (s *Servico) sair(ctx context.Context, id string, conta int64) error {
	return s.emTransacao(ctx, func(tx *sql.Tx) error {
		if err := marcar(ctx, tx, conta, id, nil); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `DELETE p FROM notas_pessoas p JOIN notas n ON n.id = p.nota_id WHERE p.nota_id = ? AND p.conta_id = ? AND n.conta_id <> p.conta_id`, id, conta)
		return err
	})
}

func (s *Servico) Esvaziar(ctx context.Context, conta int64) error {
	_, err := s.BD.ExecContext(ctx, `DELETE FROM notas WHERE conta_id = ? AND excluida IS NOT NULL`, conta)
	return err
}

// Vencidas apaga o que está na lixeira há mais de sete dias.
func (s *Servico) Vencidas(ctx context.Context) error {
	_, err := s.BD.ExecContext(ctx, `DELETE FROM notas WHERE excluida < UTC_TIMESTAMP() - INTERVAL ? DAY`, DiasNaLixeira)
	return err
}

// Compartilhar troca as pessoas que veem a nota. Devolve as que entraram e todas as que precisam saber.
func (s *Servico) Compartilhar(ctx context.Context, conta int64, id string, pessoas []int64) (entraram, avisar []int64, err error) {
	if !reID.MatchString(id) {
		return nil, nil, ErrNaoAchada
	}
	if len(pessoas) > maxPessoas {
		return nil, nil, correio.ErrPedido("o limite é de 50 pessoas em cada nota")
	}
	avisar = append(s.DeQuem(ctx, id), pessoas...)
	err = s.emTransacao(ctx, func(tx *sql.Tx) error {
		entraram = nil
		var n int
		if err := tx.QueryRowContext(ctx, `SELECT 1 FROM notas WHERE id = ? AND conta_id = ? AND excluida IS NULL FOR UPDATE`, id, conta).Scan(&n); errors.Is(err, sql.ErrNoRows) {
			return ErrNaoAchada
		} else if err != nil {
			return err
		}
		ficam := append([]any{id, conta}, banco.Args(pessoas)...)
		marcas := banco.Marcas(len(pessoas)+1, 0)
		if _, err := tx.ExecContext(ctx, `DELETE x FROM notas_marcadas x JOIN notas_marcadores m ON m.id = x.marcador_id WHERE x.nota_id = ? AND m.conta_id NOT IN (`+marcas+`)`, ficam...); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM notas_pessoas WHERE nota_id = ? AND conta_id NOT IN (`+marcas+`)`, ficam...); err != nil {
			return err
		}
		for _, p := range pessoas {
			r, err := tx.ExecContext(ctx, `INSERT IGNORE INTO notas_pessoas (nota_id, conta_id, ordem) VALUES (?,?,?)`, id, p, ordemOu(0))
			if err != nil {
				return err
			}
			if novas, _ := r.RowsAffected(); novas > 0 {
				entraram = append(entraram, p)
			}
		}
		return nil
	})
	return
}

// --- Marcadores -------------------------------------------------------------

func (s *Servico) Marcadores(ctx context.Context, conta int64) ([]Marcador, error) {
	rs, err := s.BD.QueryContext(ctx, `SELECT id, nome FROM notas_marcadores WHERE conta_id = ? ORDER BY nome`, conta)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r := []Marcador{}
	for rs.Next() {
		var m Marcador
		if err := rs.Scan(&m.ID, &m.Nome); err != nil {
			return nil, err
		}
		r = append(r, m)
	}
	return r, rs.Err()
}

func repetido(err error) bool {
	var me *mysql.MySQLError
	return errors.As(err, &me) && me.Number == 1062
}

func nomeDeMarcador(n string) (string, error) {
	n = strings.Join(strings.Fields(strings.ToValidUTF8(n, "")), " ")
	if n == "" || utf8.RuneCountInString(n) > 50 {
		return "", correio.ErrPedido("dê ao marcador um nome de até 50 letras")
	}
	return n, nil
}

var errMarcador = correio.ErrPedido("já existe um marcador com esse nome")

func (s *Servico) CriarMarcador(ctx context.Context, conta int64, nome string) (m Marcador, err error) {
	if m.Nome, err = nomeDeMarcador(nome); err != nil {
		return
	}
	res, err := s.BD.ExecContext(ctx, `INSERT INTO notas_marcadores (conta_id, nome) SELECT ?, ? FROM DUAL WHERE (SELECT COUNT(*) FROM notas_marcadores WHERE conta_id = ?) < ?`, conta, m.Nome, conta, maxMarcadores)
	if repetido(err) {
		return m, errMarcador
	} else if err != nil {
		return m, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return m, correio.ErrPedido("o limite é de 50 marcadores")
	}
	m.ID, err = res.LastInsertId()
	return
}

func (s *Servico) MudarMarcador(ctx context.Context, conta, id int64, nome string) error {
	nome, err := nomeDeMarcador(nome)
	if err != nil {
		return err
	}
	if _, err = s.BD.ExecContext(ctx, `UPDATE notas_marcadores SET nome = ? WHERE id = ? AND conta_id = ?`, nome, id, conta); repetido(err) {
		return errMarcador
	}
	return err
}

func (s *Servico) ApagarMarcador(ctx context.Context, conta, id int64) error {
	_, err := s.BD.ExecContext(ctx, `DELETE FROM notas_marcadores WHERE id = ? AND conta_id = ?`, id, conta)
	return err
}

// --- Imagens e desenhos -----------------------------------------------------

const errImagem = correio.ErrPedido("esta imagem não pôde ser usada")

// redesenhar refaz a imagem: nada do arquivo original (o lugar da foto, por exemplo) sobra.
func redesenhar(b []byte) (r []byte, tipo string, l, a int, err error) {
	c, formato, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil || c.Width > 4096 || c.Height > 4096 || c.Width < 1 || c.Height < 1 || formato != "png" && formato != "jpeg" {
		return nil, "", 0, 0, errImagem
	}
	img, _, err := image.Decode(bytes.NewReader(b))
	if err != nil {
		return nil, "", 0, 0, errImagem
	}
	var s bytes.Buffer
	if tipo = "image/" + formato; formato == "png" {
		err = png.Encode(&s, img)
	} else {
		err = jpeg.Encode(&s, img, &jpeg.Options{Quality: 86})
	}
	return s.Bytes(), tipo, c.Width, c.Height, err
}

func (s *Servico) cabe(ctx context.Context, tx *sql.Tx, dono int64) error {
	var total int64
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(i.tamanho), 0) FROM notas_imagens i JOIN notas n ON n.id = i.nota_id WHERE n.conta_id = ?`, dono).Scan(&total); err != nil {
		return err
	}
	if total > maxGuardado {
		return correio.ErrPedido("as imagens das suas notas passaram de 300 MB. Exclua algumas para pôr outras")
	}
	return nil
}

// PorImagem acrescenta uma imagem ou um desenho, ou troca um desenho que já existe (`troca`).
func (s *Servico) PorImagem(ctx context.Context, conta int64, id string, b []byte, tracos json.RawMessage, troca string) (*Nota, error) {
	n, err := s.Abrir(ctx, conta, id)
	if err != nil {
		return nil, err
	}
	if n.Excluida != nil {
		return nil, correio.ErrPedido("restaure a nota para mudá-la")
	}
	dados, tipo, l, a, err := redesenhar(b)
	if err != nil {
		return nil, err
	}
	var t any
	if len(tracos) > 0 && string(tracos) != "null" {
		if len(tracos) > 4<<20 {
			return nil, correio.ErrPedido("o desenho é grande demais")
		}
		t = string(tracos)
	}
	err = s.emTransacao(ctx, func(tx *sql.Tx) error {
		var dono, lugar int64
		if err := tx.QueryRowContext(ctx, `SELECT conta_id FROM notas WHERE id = ? FOR UPDATE`, id).Scan(&dono); err != nil {
			return err
		}
		lugar = time.Now().UnixMicro()
		if troca != "" {
			if err := tx.QueryRowContext(ctx, `SELECT n FROM notas_imagens WHERE id = ? AND nota_id = ?`, troca, id).Scan(&lugar); err != nil && !errors.Is(err, sql.ErrNoRows) {
				return err
			}
			// Com outro nome, o navegador não mostra a versão que guardou.
			if _, err := tx.ExecContext(ctx, `DELETE FROM notas_imagens WHERE id = ? AND nota_id = ?`, troca, id); err != nil {
				return err
			}
		}
		var quantas int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM notas_imagens WHERE nota_id = ?`, id).Scan(&quantas); err != nil {
			return err
		}
		if quantas >= maxImagens {
			return correio.ErrPedido("o limite é de 20 imagens em cada nota")
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO notas_imagens (id, nota_id, n, tipo, largura, altura, tamanho, dados, tracos) VALUES (?,?,?,?,?,?,?,?,?)`, novoID(), id, lugar, tipo, l, a, len(dados), dados, t); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE notas SET editada = UTC_TIMESTAMP() WHERE id = ?`, id); err != nil {
			return err
		}
		return s.cabe(ctx, tx, dono)
	})
	if err != nil {
		return nil, err
	}
	return s.Abrir(ctx, conta, id)
}

func (s *Servico) TirarImagem(ctx context.Context, conta int64, id, img string) (*Nota, error) {
	if _, err := s.BD.ExecContext(ctx, `DELETE i FROM notas_imagens i JOIN notas n ON n.id = i.nota_id JOIN notas_pessoas p ON p.nota_id = i.nota_id WHERE i.id = ? AND i.nota_id = ? AND p.conta_id = ? AND n.excluida IS NULL`, img, id, conta); err != nil {
		return nil, err
	}
	return s.Abrir(ctx, conta, id)
}

// VerImagem devolve os bytes, ou os traços de um desenho, a quem vê a nota.
func (s *Servico) VerImagem(ctx context.Context, conta int64, img string, tracos bool) (b []byte, tipo string, err error) {
	coluna := "i.dados"
	if tracos {
		coluna = "COALESCE(i.tracos, 'null')"
	}
	err = s.BD.QueryRowContext(ctx, `SELECT `+coluna+`, i.tipo FROM notas_imagens i JOIN notas n ON n.id = i.nota_id JOIN notas_pessoas p ON p.nota_id = i.nota_id WHERE i.id = ? AND p.conta_id = ? AND (n.excluida IS NULL OR n.conta_id = p.conta_id)`, img, conta).Scan(&b, &tipo)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNaoAchada
	}
	return
}

// --- Histórico --------------------------------------------------------------

type Versao struct {
	ID     int64     `json:"id"` // zero é a de agora
	Quando time.Time `json:"quando"`
	Quem   string    `json:"quem"`
	Previa string    `json:"previa"`
}

func (s *Servico) Versoes(ctx context.Context, conta int64, id string) ([]Versao, error) {
	n, err := s.Abrir(ctx, conta, id)
	if err != nil {
		return nil, err
	}
	r := []Versao{}
	rs, err := s.BD.QueryContext(ctx, `SELECT v.id, v.quando, COALESCE(c.email, ''), v.texto FROM notas_versoes v LEFT JOIN contas c ON c.id = v.conta_id WHERE v.nota_id = ? ORDER BY v.id DESC`, n.ID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	for rs.Next() {
		var v Versao
		var t string
		if err := rs.Scan(&v.ID, &v.Quando, &v.Quem, &t); err != nil {
			return nil, err
		}
		x := []rune(strings.Join(strings.Fields(t), " "))
		v.Previa = string(x[:min(len(x), 120)])
		r = append(r, v)
	}
	return r, rs.Err()
}

// TextoDaVersao é o arquivo de texto de uma versão; zero é a de agora.
func (s *Servico) TextoDaVersao(ctx context.Context, conta int64, id string, v int64) (titulo, texto string, err error) {
	n, err := s.Abrir(ctx, conta, id)
	if err != nil {
		return "", "", err
	}
	if v == 0 {
		return n.Titulo, emTexto(n.Titulo, n.Texto, n.Lista, n.Itens), nil
	}
	if err = s.BD.QueryRowContext(ctx, `SELECT texto FROM notas_versoes WHERE id = ? AND nota_id = ?`, v, id).Scan(&texto); errors.Is(err, sql.ErrNoRows) {
		err = ErrNaoAchada
	}
	return n.Titulo, texto, err
}
