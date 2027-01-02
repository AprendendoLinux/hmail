package mural

import (
	"database/sql"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"hmail/interno/lingua"
)

func (m *Mural) rotas() {
	m.mux = http.NewServeMux()
	m.em("GET /api/mural/saude", livre, func(_ http.ResponseWriter, r *http.Request, _ *pessoa) (any, error) {
		return struct{}{}, m.db.PingContext(r.Context())
	})
	m.em("GET /api/mural/eu", livre, m.quemSou)
	m.em("DELETE /api/mural/eu", logado, m.esquecer)
	m.em("POST /api/mural/codigo", livre, m.pedirCodigo)
	m.em("POST /api/mural/confirmar", livre, m.confirmar)
	m.em("POST /api/mural/sair", livre, m.sair)
	m.em("POST /api/mural/parar", livre, m.parar)
	m.em("GET /api/mural/relatos", livre, m.listar)
	m.em("POST /api/mural/relatos", logado, m.criar)
	m.em("GET /api/mural/relatos/{id}", livre, m.ver)
	m.em("PUT /api/mural/relatos/{id}/apoio", logado, m.apoiar)
	m.em("DELETE /api/mural/relatos/{id}/apoio", logado, m.apoiar)
	m.em("POST /api/mural/relatos/{id}/comentarios", logado, m.comentar)
	m.em("GET /api/mural/imagens/{id}", livre, m.imagem)
	m.em("PATCH /api/mural/relatos/{id}", equipe, m.mudar)
	m.em("DELETE /api/mural/relatos/{id}", equipe, m.apagar)
	m.em("POST /api/mural/relatos/{id}/juntar", equipe, m.juntar)
	m.em("PATCH /api/mural/comentarios/{id}", equipe, m.aprovarComentario)
	m.em("DELETE /api/mural/comentarios/{id}", equipe, m.apagarComentario)
	m.em("DELETE /api/mural/imagens/{id}", equipe, m.apagarImagem)
}

type relato struct {
	ID          int          `json:"id"`
	Nome        string       `json:"nome"`
	Tipo        string       `json:"tipo"`
	Titulo      string       `json:"titulo"`
	Texto       string       `json:"texto,omitempty"`
	Versao      string       `json:"versao,omitempty"`
	Lingua      string       `json:"lingua"`
	Situacao    string       `json:"situacao"`
	ProntoEm    string       `json:"prontoEm,omitempty"`
	Publicado   bool         `json:"publicado"`
	JuntoA      int          `json:"juntoA,omitempty"`
	Criado      time.Time    `json:"criado"`
	Apoios      int          `json:"apoios"`
	Apoiei      bool         `json:"apoiei"`
	Meu         bool         `json:"meu"`
	Comentarios int          `json:"comentarios"`
	Esperando   int          `json:"esperando,omitempty"` // comentários por aprovar, só para a equipe
	Email       string       `json:"email,omitempty"`     // só para a equipe
	Conversa    []comentario `json:"conversa,omitempty"`
	Imagens     []miniatura  `json:"imagens,omitempty"`
}

type comentario struct {
	ID        int       `json:"id"`
	Nome      string    `json:"nome"`
	Texto     string    `json:"texto"`
	Equipe    bool      `json:"equipe"`
	Publicado bool      `json:"publicado"`
	Criado    time.Time `json:"criado"`
	Email     string    `json:"email,omitempty"`
}

type miniatura struct {
	ID      int `json:"id"`
	Largura int `json:"largura"`
	Altura  int `json:"altura"`
}

const (
	porPagina = 20
	colunas   = `r.id, r.nome, r.tipo, r.titulo, r.texto, r.versao, r.lingua, r.situacao, r.pronto_em, r.publicado, COALESCE(r.junto_a, 0), r.criado, COALESCE(r.pessoa_id, 0),
		(SELECT COUNT(*) FROM apoios a WHERE a.relato_id = r.id), EXISTS(SELECT 1 FROM apoios a WHERE a.relato_id = r.id AND a.pessoa_id = ?),
		(SELECT COUNT(*) FROM comentarios c WHERE c.relato_id = r.id AND c.publicado = 1), (SELECT COUNT(*) FROM comentarios c WHERE c.relato_id = r.id AND c.publicado = 0)`
)

func lerRelato(s interface{ Scan(...any) error }, p *pessoa) (x relato, autor int64, err error) {
	err = s.Scan(&x.ID, &x.Nome, &x.Tipo, &x.Titulo, &x.Texto, &x.Versao, &x.Lingua, &x.Situacao, &x.ProntoEm, &x.Publicado, &x.JuntoA, &x.Criado, &autor, &x.Apoios, &x.Apoiei, &x.Comentarios, &x.Esperando)
	x.Meu = p != nil && autor == p.id
	if p == nil || !p.equipe {
		x.Esperando = 0
	}
	return
}

func idDe(p *pessoa) int64 {
	if p == nil {
		return 0
	}
	return p.id
}

func (m *Mural) listar(_ http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	q := r.URL.Query()
	onde, args := []string{"r.junto_a IS NULL"}, []any{idDe(p)}
	if q.Get("fila") != "" {
		if p == nil || !p.equipe {
			return nil, errProibido
		}
		onde = append(onde, "(r.publicado = 0 OR EXISTS(SELECT 1 FROM comentarios c WHERE c.relato_id = r.id AND c.publicado = 0))")
	} else if p != nil {
		onde, args = append(onde, "(r.publicado = 1 OR r.pessoa_id = ?)"), append(args, p.id)
	} else {
		onde = append(onde, "r.publicado = 1")
	}
	if t := q.Get("tipo"); slices.Contains(tipos, t) {
		onde, args = append(onde, "r.tipo = ?"), append(args, t)
	}
	switch s := q.Get("situacao"); {
	case s == "abertos":
		onde = append(onde, "r.situacao NOT IN ('pronto', 'recusado')")
	case situacoes[s] != frase{}:
		onde, args = append(onde, "r.situacao = ?"), append(args, s)
	}
	if l := q.Get("lingua"); l == "pt" || l == "en" || l == "de" {
		onde, args = append(onde, "r.lingua = ?"), append(args, l)
	}
	for i, t := range strings.Fields(encurtar(q.Get("busca"), 100)) {
		if i == 6 {
			break
		}
		t = "%" + strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(t) + "%"
		onde, args = append(onde, "(r.titulo LIKE ? OR r.texto LIKE ?)"), append(args, t, t)
	}
	ordem := "r.mudado DESC, r.id DESC"
	if q.Get("ordem") == "apoios" {
		ordem = "14 DESC, r.id DESC"
	}
	pag, _ := strconv.Atoi(q.Get("pagina"))
	pag = min(max(pag, 1), 500)
	rs, err := m.db.QueryContext(r.Context(), `SELECT `+colunas+` FROM relatos r WHERE `+strings.Join(onde, " AND ")+` ORDER BY `+ordem+fmt.Sprintf(" LIMIT %d OFFSET %d", porPagina+1, (pag-1)*porPagina), args...)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	l := []relato{}
	for rs.Next() {
		x, _, err := lerRelato(rs, p)
		if err != nil {
			return nil, err
		}
		x.Texto = ""
		l = append(l, x)
	}
	mais := len(l) > porPagina
	res := map[string]any{"relatos": l[:min(len(l), porPagina)], "mais": mais}
	if p != nil && p.equipe {
		var n int
		if err := m.db.QueryRowContext(r.Context(), `SELECT (SELECT COUNT(*) FROM relatos WHERE publicado = 0 AND junto_a IS NULL) + (SELECT COUNT(*) FROM comentarios c JOIN relatos r ON r.id = c.relato_id WHERE c.publicado = 0 AND r.junto_a IS NULL)`).Scan(&n); err != nil {
			return nil, err
		}
		res["fila"] = n
	}
	return res, rs.Err()
}

// achar devolve o relato se a pessoa pode vê-lo: publicado, dela ou para a equipe.
func (m *Mural) achar(r *http.Request, p *pessoa) (relato, int64, error) {
	x, autor, err := lerRelato(m.db.QueryRowContext(r.Context(), `SELECT `+colunas+` FROM relatos r WHERE r.id = ?`, idDe(p), numero(r, "id")), p)
	if err == nil && !x.Publicado && !x.Meu && (p == nil || !p.equipe) {
		err = errNaoHa
	}
	return x, autor, err
}

func (m *Mural) ver(_ http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	x, autor, err := m.achar(r, p)
	if err != nil {
		return nil, err
	}
	chefe := p != nil && p.equipe
	if chefe && autor > 0 {
		m.db.QueryRowContext(r.Context(), `SELECT email FROM pessoas WHERE id = ?`, autor).Scan(&x.Email)
	}
	rs, err := m.db.QueryContext(r.Context(), `SELECT c.id, c.nome, c.texto, c.equipe, c.publicado, c.criado, COALESCE(p.email, '') FROM comentarios c LEFT JOIN pessoas p ON p.id = c.pessoa_id
		WHERE c.relato_id = ? AND (c.publicado = 1 OR ? OR c.pessoa_id = ?) ORDER BY c.id`, x.ID, chefe, idDe(p))
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	for rs.Next() {
		var c comentario
		if err := rs.Scan(&c.ID, &c.Nome, &c.Texto, &c.Equipe, &c.Publicado, &c.Criado, &c.Email); err != nil {
			return nil, err
		}
		if !chefe {
			c.Email = ""
		}
		x.Conversa = append(x.Conversa, c)
	}
	is, err := m.db.QueryContext(r.Context(), `SELECT id, largura, altura FROM imagens WHERE relato_id = ? ORDER BY id`, x.ID)
	if err != nil {
		return nil, err
	}
	defer is.Close()
	for is.Next() {
		var i miniatura
		if err := is.Scan(&i.ID, &i.Largura, &i.Altura); err != nil {
			return nil, err
		}
		x.Imagens = append(x.Imagens, i)
	}
	return x, is.Err()
}

func (m *Mural) imagem(w http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	var tipo string
	var b []byte
	var publicado bool
	var autor int64
	err := m.db.QueryRowContext(r.Context(), `SELECT i.tipo, i.dados, r.publicado, COALESCE(r.pessoa_id, 0) FROM imagens i JOIN relatos r ON r.id = i.relato_id WHERE i.id = ?`, numero(r, "id")).Scan(&tipo, &b, &publicado, &autor)
	if err == nil && !publicado && (p == nil || !p.equipe && autor != p.id) {
		err = errNaoHa
	}
	if err != nil {
		return nil, err
	}
	h := w.Header()
	h.Set("Content-Type", tipo)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'")
	h.Set("Cache-Control", "private, max-age=3600") // apagada pela equipe, some dos navegadores em uma hora
	w.Write(b)
	return nil, nil
}

func (m *Mural) criar(w http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	var q struct {
		Tipo, Titulo, Texto, Versao, Lingua, Site string
		Imagens                                   [][]byte
	}
	if err := ler(w, r, maxImagens*maxBytes*4/3+64<<10, &q); err != nil {
		return nil, err
	}
	titulo, texto, v, l := linha(q.Titulo, 140), paragrafos(q.Texto), strings.TrimSpace(q.Versao), linguaCurta(lingua.Ler(q.Lingua))
	// "Site" é um campo escondido: só robôs o preenchem.
	if q.Site != "" || !slices.Contains(tipos, q.Tipo) || utf8.RuneCountInString(titulo) < 5 || utf8.RuneCountInString(texto) < 10 || utf8.RuneCountInString(texto) > 8000 || v != "" && !versao.MatchString(v) || len(q.Imagens) > maxImagens {
		return nil, errInvalido
	}
	if !p.equipe && (m.limites.passou(fmt.Sprint("relato ", p.id), 8, 24*time.Hour) || m.limites.passou("relato "+ip(r), 15, 24*time.Hour) || m.limites.passou("relato", 300, 24*time.Hour)) {
		return nil, errDemais
	}
	var fs []figura
	for _, b := range q.Imagens {
		f, ok := refazer(b)
		if !ok {
			return nil, falha{"imagem", 400}
		}
		fs = append(fs, f)
	}
	var id int64
	err := juntos(r.Context(), m.db, func(tx *sql.Tx) error {
		x, err := tx.Exec(`INSERT INTO relatos (pessoa_id, nome, tipo, titulo, texto, versao, lingua, publicado, criado, mudado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`, p.id, p.nome, q.Tipo, titulo, texto, v, l, p.equipe)
		if err != nil {
			return err
		}
		id, _ = x.LastInsertId()
		for _, f := range fs {
			if _, err := tx.Exec(`INSERT INTO imagens (relato_id, tipo, largura, altura, dados) VALUES (?, ?, ?, ?, ?)`, id, f.tipo, f.largura, f.altura, f.dados); err != nil {
				return err
			}
		}
		return participa(tx, id, p.id, true)
	})
	if err != nil {
		return nil, err
	}
	if !p.equipe {
		m.avisarEquipe(r.Context(), int(id), "relato", p.nome, titulo, texto)
	}
	return map[string]any{"id": id, "publicado": p.equipe}, nil
}

func participa(tx *sql.Tx, relato, pessoa int64, apoia bool) error {
	_, err := tx.Exec(`INSERT IGNORE INTO acompanham (relato_id, pessoa_id) VALUES (?, ?)`, relato, pessoa)
	if err == nil && apoia {
		_, err = tx.Exec(`INSERT IGNORE INTO apoios (relato_id, pessoa_id) VALUES (?, ?)`, relato, pessoa)
	}
	return err
}

func (m *Mural) apoiar(_ http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	x, _, err := m.achar(r, p)
	if err != nil {
		return nil, err
	}
	if !x.Publicado || x.JuntoA > 0 {
		return nil, errInvalido
	}
	if m.limites.passou(fmt.Sprint("apoio ", p.id), 200, time.Hour) {
		return nil, errDemais
	}
	err = juntos(r.Context(), m.db, func(tx *sql.Tx) error {
		if r.Method == http.MethodPut {
			return participa(tx, int64(x.ID), p.id, true)
		}
		_, err := tx.Exec(`DELETE FROM apoios WHERE relato_id = ? AND pessoa_id = ?`, x.ID, p.id)
		if err == nil && !x.Meu {
			_, err = tx.Exec(`DELETE FROM acompanham WHERE relato_id = ? AND pessoa_id = ?`, x.ID, p.id)
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	x, _, err = m.achar(r, p)
	return map[string]any{"apoios": x.Apoios, "apoiei": x.Apoiei}, err
}

func (m *Mural) comentar(w http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	var q struct{ Texto, Site string }
	if err := ler(w, r, 64<<10, &q); err != nil {
		return nil, err
	}
	x, _, err := m.achar(r, p)
	if err != nil {
		return nil, err
	}
	t := paragrafos(q.Texto)
	if q.Site != "" || x.JuntoA > 0 || utf8.RuneCountInString(t) < 2 || utf8.RuneCountInString(t) > 4000 {
		return nil, errInvalido
	}
	if !p.equipe && (m.limites.passou(fmt.Sprint("comentario ", p.id), 20, 24*time.Hour) || m.limites.passou("comentario "+ip(r), 40, 24*time.Hour) || m.limites.passou("comentario", 800, 24*time.Hour)) {
		return nil, errDemais
	}
	err = juntos(r.Context(), m.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT INTO comentarios (relato_id, pessoa_id, nome, texto, equipe, publicado, criado) VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`, x.ID, p.id, p.nome, t, p.equipe, p.equipe); err != nil {
			return err
		}
		if p.equipe {
			if _, err := tx.Exec(`UPDATE relatos SET mudado = UTC_TIMESTAMP() WHERE id = ?`, x.ID); err != nil {
				return err
			}
		}
		return participa(tx, int64(x.ID), p.id, false)
	})
	if err != nil {
		return nil, err
	}
	if p.equipe {
		m.contarResposta(r, x, p.id, p.nome, t)
	} else {
		m.avisarEquipe(r.Context(), x.ID, "comentario", p.nome, x.Titulo, t)
	}
	return map[string]bool{"publicado": p.equipe}, nil
}

func (m *Mural) contarResposta(r *http.Request, x relato, de int64, nome, texto string) {
	m.avisarQuemAcompanha(r.Context(), x.ID, de, func(l lingua.Lingua, titulo string) (string, string) {
		if nome == "" {
			nome = l.Diz("Alguém", "Someone", "Jemand")
		}
		return l.Diz("Nova resposta: ", "New reply: ", "Neue Antwort: ") + titulo, nome + l.Diz(" respondeu em “", " replied to “", " hat auf „") + titulo + l.Diz("”:", "”:", "“ geantwortet:") + "\n\n" + encurtar(texto, 3000)
	})
}

// --- Equipe ------------------------------------------------------------------

func (m *Mural) mudar(w http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	var q struct {
		Publicado                                       *bool
		Situacao, ProntoEm, Tipo, Titulo, Texto, Lingua *string
	}
	if err := ler(w, r, 64<<10, &q); err != nil {
		return nil, err
	}
	antes, autor, err := m.achar(r, p)
	if err != nil {
		return nil, err
	}
	x := antes
	if q.Publicado != nil {
		x.Publicado = *q.Publicado
	}
	if q.Situacao != nil {
		x.Situacao = *q.Situacao
	}
	if q.ProntoEm != nil {
		x.ProntoEm = strings.TrimPrefix(strings.TrimSpace(*q.ProntoEm), "v")
	}
	if q.Tipo != nil {
		x.Tipo = *q.Tipo
	}
	if q.Titulo != nil {
		x.Titulo = linha(*q.Titulo, 140)
	}
	if q.Texto != nil {
		x.Texto = paragrafos(*q.Texto)
	}
	if q.Lingua != nil {
		x.Lingua = *q.Lingua
	}
	if x.Situacao != "pronto" {
		x.ProntoEm = ""
	}
	if situacoes[x.Situacao] == (frase{}) || !slices.Contains(tipos, x.Tipo) || x.Titulo == "" || x.Texto == "" || utf8.RuneCountInString(x.Texto) > 8000 || x.ProntoEm != "" && !versao.MatchString(x.ProntoEm) || !slices.Contains([]string{"pt", "en", "de"}, x.Lingua) {
		return nil, errInvalido
	}
	noticia := x.Publicado != antes.Publicado || x.Situacao != antes.Situacao || x.ProntoEm != antes.ProntoEm
	if _, err := m.db.ExecContext(r.Context(), `UPDATE relatos SET publicado = ?, situacao = ?, pronto_em = ?, tipo = ?, titulo = ?, texto = ?, lingua = ?, mudado = IF(?, UTC_TIMESTAMP(), mudado) WHERE id = ?`,
		x.Publicado, x.Situacao, x.ProntoEm, x.Tipo, x.Titulo, x.Texto, x.Lingua, noticia, x.ID); err != nil {
		return nil, err
	}
	diz := func(l lingua.Lingua) string {
		s := situacoes[x.Situacao].em(l)
		if x.ProntoEm != "" {
			s += l.Diz(", na versão ", ", in version ", ", in Version ") + x.ProntoEm
		}
		return s
	}
	switch {
	case x.Publicado && !antes.Publicado && autor != p.id:
		m.avisarPessoas(r.Context(), x.ID, `SELECT p.id, p.email, p.lingua, r.titulo FROM relatos r JOIN pessoas p ON p.id = r.pessoa_id JOIN acompanham a ON a.relato_id = r.id AND a.pessoa_id = p.id WHERE r.id = ? AND p.bloqueada = 0`, []any{x.ID}, func(l lingua.Lingua, titulo string) (string, string) {
			t := l.Diz("Olá!\n\nSeu relato “", "Hello!\n\nYour post “", "Guten Tag!\n\nIhr Beitrag „") + titulo + l.Diz("” já está no mural. Obrigado por ajudar a melhorar o Hmail!", "” is now on the board. Thank you for helping to improve Hmail!", "“ ist jetzt im Feedback-Bereich zu sehen. Danke, dass Sie helfen, Hmail zu verbessern!")
			if x.Situacao != "recebido" {
				t += l.Diz("\n\nSituação: ", "\n\nStatus: ", "\n\nStatus: ") + diz(l)
			}
			return l.Diz("Seu relato está no mural: ", "Your post is on the board: ", "Ihr Beitrag ist online: ") + titulo, t
		})
	case x.Publicado && (x.Situacao != antes.Situacao || x.ProntoEm != antes.ProntoEm):
		m.avisarQuemAcompanha(r.Context(), x.ID, p.id, func(l lingua.Lingua, titulo string) (string, string) {
			return diz(l) + ": " + titulo, l.Diz("Olá!\n\nA situação de “", "Hello!\n\nThe status of “", "Guten Tag!\n\nDer Status von „") + titulo + l.Diz("” mudou para: ", "” changed to: ", "“ lautet jetzt: ") + diz(l) + "."
		})
	}
	return struct{}{}, nil
}

func (m *Mural) apagar(w http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	var q struct {
		Motivo   string
		Bloquear bool
	}
	if err := ler(w, r, 16<<10, &q); err != nil {
		return nil, err
	}
	x, autor, err := m.achar(r, p)
	if err != nil {
		return nil, err
	}
	if t := paragrafos(q.Motivo); t != "" && autor > 0 && autor != p.id && !q.Bloquear {
		var e, s string
		if err := m.db.QueryRowContext(r.Context(), `SELECT email, lingua FROM pessoas WHERE id = ?`, autor).Scan(&e, &s); err != nil {
			return nil, err
		}
		l := lingua.Ler(s)
		m.avisar(e, m.carta(l, l.Diz("Sobre o seu relato: ", "About your post: ", "Zu Ihrem Beitrag: ")+x.Titulo, l.Diz("Olá!\n\nSeu relato “", "Hello!\n\nYour post “", "Guten Tag!\n\nIhr Beitrag „")+x.Titulo+l.Diz("” não ficou no mural. A explicação da equipe:", "” was not kept on the board. The team's explanation:", "“ wurde nicht in den Feedback-Bereich übernommen. Die Erklärung des Teams:")+"\n\n"+encurtar(t, 3000), ""))
	}
	err = juntos(r.Context(), m.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM relatos WHERE id = ?`, x.ID); err != nil || !q.Bloquear {
			return err
		}
		return m.bloquear(tx, autor)
	})
	return struct{}{}, err
}

// bloquear impede a pessoa de voltar a escrever e tira o que ela ainda tinha na fila.
func (m *Mural) bloquear(tx *sql.Tx, id int64) error {
	var e string
	if err := tx.QueryRow(`SELECT email FROM pessoas WHERE id = ?`, id).Scan(&e); err == sql.ErrNoRows {
		return nil
	} else if err != nil {
		return err
	}
	if m.daEquipe(e) {
		return errInvalido
	}
	for _, q := range []string{`UPDATE pessoas SET bloqueada = 1 WHERE id = ?`, `DELETE FROM sessoes WHERE pessoa_id = ?`, `DELETE FROM relatos WHERE pessoa_id = ? AND publicado = 0`, `DELETE FROM comentarios WHERE pessoa_id = ? AND publicado = 0`} {
		if _, err := tx.Exec(q, id); err != nil {
			return err
		}
	}
	return nil
}

// juntar leva os apoios e quem acompanha para o outro relato. O repetido sai da lista e aponta para ele.
func (m *Mural) juntar(w http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	var q struct{ A int }
	if err := ler(w, r, 1<<10, &q); err != nil {
		return nil, err
	}
	x, _, err := m.achar(r, p)
	if err != nil {
		return nil, err
	}
	if q.A == x.ID {
		return nil, falha{"juntar", 400}
	}
	err = juntos(r.Context(), m.db, func(tx *sql.Tx) error {
		var ok bool
		if err := tx.QueryRow(`SELECT COUNT(*) FROM relatos WHERE id = ? AND junto_a IS NULL AND publicado = 1`, q.A).Scan(&ok); err != nil || !ok {
			return falha{"juntar", 400}
		}
		for _, s := range []string{`INSERT IGNORE INTO apoios (relato_id, pessoa_id) SELECT ?, pessoa_id FROM apoios WHERE relato_id = ?`, `INSERT IGNORE INTO acompanham (relato_id, pessoa_id) SELECT ?, pessoa_id FROM acompanham WHERE relato_id = ?`,
			`UPDATE relatos SET junto_a = ? WHERE junto_a = ?`, `UPDATE relatos SET junto_a = ? WHERE id = ?`} {
			if _, err := tx.Exec(s, q.A, x.ID); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	m.avisarPessoas(r.Context(), q.A, `SELECT p.id, p.email, p.lingua, r.titulo FROM relatos r JOIN pessoas p ON p.id = r.pessoa_id WHERE r.id = ? AND p.id <> ? AND p.bloqueada = 0`, []any{x.ID, p.id}, func(l lingua.Lingua, titulo string) (string, string) {
		return l.Diz("Juntamos o seu relato a outro: ", "We merged your post into another: ", "Ihr Beitrag wurde zusammengelegt: ") + titulo, l.Diz("Olá!\n\nJá havia um relato igual a “", "Hello!\n\nThere was already a post like “", "Guten Tag!\n\nEs gab bereits einen Beitrag wie „") + titulo + l.Diz("”. Seu apoio passou para ele, e os próximos avisos virão de lá.", "”. Your support moved there, and the next updates will come from it.", "“. Ihre Stimme wurde übertragen, und weitere Nachrichten kommen von dort.")
	})
	return struct{}{}, nil
}

func (m *Mural) aprovarComentario(_ http.ResponseWriter, r *http.Request, p *pessoa) (any, error) {
	var x relato
	var autor sql.NullInt64
	var nome, texto string
	if err := m.db.QueryRowContext(r.Context(), `SELECT r.id, r.titulo, r.publicado, c.pessoa_id, c.nome, c.texto FROM comentarios c JOIN relatos r ON r.id = c.relato_id WHERE c.id = ? AND c.publicado = 0`, numero(r, "id")).Scan(&x.ID, &x.Titulo, &x.Publicado, &autor, &nome, &texto); err != nil {
		return nil, err
	}
	err := juntos(r.Context(), m.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`UPDATE comentarios SET publicado = 1 WHERE id = ?`, numero(r, "id")); err != nil {
			return err
		}
		_, err := tx.Exec(`UPDATE relatos SET mudado = UTC_TIMESTAMP() WHERE id = ?`, x.ID)
		return err
	})
	if err != nil {
		return nil, err
	}
	m.contarResposta(r, x, autor.Int64, nome, texto)
	return struct{}{}, nil
}

func (m *Mural) apagarComentario(w http.ResponseWriter, r *http.Request, _ *pessoa) (any, error) {
	var q struct{ Bloquear bool }
	if err := ler(w, r, 1<<10, &q); err != nil {
		return nil, err
	}
	var autor sql.NullInt64
	if err := m.db.QueryRowContext(r.Context(), `SELECT pessoa_id FROM comentarios WHERE id = ?`, numero(r, "id")).Scan(&autor); err != nil {
		return nil, err
	}
	return struct{}{}, juntos(r.Context(), m.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM comentarios WHERE id = ?`, numero(r, "id")); err != nil || !q.Bloquear {
			return err
		}
		return m.bloquear(tx, autor.Int64)
	})
}

func (m *Mural) apagarImagem(_ http.ResponseWriter, r *http.Request, _ *pessoa) (any, error) {
	_, err := m.db.ExecContext(r.Context(), `DELETE FROM imagens WHERE id = ?`, numero(r, "id"))
	return struct{}{}, err
}
