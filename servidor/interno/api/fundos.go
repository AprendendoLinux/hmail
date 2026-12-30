package api

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"image"
	"image/jpeg"
	"io"
	"net/http"
)

const maxFundos = 10

// rotasFundos: "Minhas fotos", as imagens que a pessoa pôs como fundo do Hmail. Só ela vê as dela.
func (a *API) rotasFundos(m *http.ServeMux) {
	ruim := erroStatus{http.StatusBadRequest, "esta imagem não pôde ser usada"}
	m.HandleFunc("GET /api/fundos", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		rs, err := a.Sessoes.BD.QueryContext(r.Context(), `SELECT versao FROM fundos WHERE conta_id = ? ORDER BY criado DESC, versao`, p.s.ContaID)
		if err != nil {
			return err
		}
		defer rs.Close()
		vs := []string{}
		for rs.Next() {
			var v string
			if err := rs.Scan(&v); err != nil {
				return err
			}
			vs = append(vs, v)
		}
		return ou(w, vs, rs.Err())
	}))
	m.HandleFunc("POST /api/fundos", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var n int
		if err := a.Sessoes.BD.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM fundos WHERE conta_id = ?`, p.s.ContaID).Scan(&n); err != nil {
			return err
		}
		if n >= maxFundos {
			return erroStatus{http.StatusBadRequest, "o limite é de 10 fotos. Remova uma para pôr outra"}
		}
		b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 6<<20))
		if err != nil {
			return erroStatus{http.StatusBadRequest, "a imagem é grande demais"}
		}
		// Desenhada de novo, como a foto do perfil: nada do arquivo original sobra.
		c, _, err := image.DecodeConfig(bytes.NewReader(b))
		if err != nil || c.Width > 2600 || c.Height > 2600 || c.Width < 200 || c.Height < 200 {
			return ruim
		}
		img, _, err := image.Decode(bytes.NewReader(b))
		if err != nil {
			return ruim
		}
		var s bytes.Buffer
		if err := jpeg.Encode(&s, img, &jpeg.Options{Quality: 84}); err != nil {
			return err
		}
		h := sha256.Sum256(s.Bytes())
		versao := hex.EncodeToString(h[:6])
		if _, err := a.Sessoes.BD.ExecContext(r.Context(), `REPLACE INTO fundos (conta_id, versao, dados) VALUES (?,?,?)`, p.s.ContaID, versao, s.Bytes()); err != nil {
			return err
		}
		return responder(w, map[string]string{"versao": versao})
	}))
	m.HandleFunc("GET /api/fundos/{versao}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		var b []byte
		if err := a.Sessoes.BD.QueryRowContext(r.Context(), `SELECT dados FROM fundos WHERE conta_id = ? AND versao = ?`, p.s.ContaID, r.PathValue("versao")).Scan(&b); err != nil {
			return erroStatus{http.StatusNotFound, "esta foto não existe mais"}
		}
		h := w.Header()
		h.Set("Content-Type", "image/jpeg")
		h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
		h.Set("Cache-Control", "private, max-age=604800")
		w.Write(b)
		return nil
	}))
	m.HandleFunc("DELETE /api/fundos/{versao}", a.logado(func(w http.ResponseWriter, r *http.Request, p pedido) error {
		_, err := a.Sessoes.BD.ExecContext(r.Context(), `DELETE FROM fundos WHERE conta_id = ? AND versao = ?`, p.s.ContaID, r.PathValue("versao"))
		return ou(w, map[string]bool{"ok": true}, err)
	}))
}
