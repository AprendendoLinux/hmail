package protecao

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"net/url"
	"strings"
	"time"

	"rsc.io/qr"
)

// Os aplicativos autenticadores só têm em comum esta combinação: SHA-1, 6 números, 30 segundos.
const periodo = 30

var base = base32.StdEncoding.WithPadding(base32.NoPadding)

func novoSegredo() []byte {
	b := make([]byte, 20)
	rand.Read(b)
	return b
}

// passoDe é o número do intervalo de 30 segundos (RFC 6238).
func passoDe(t time.Time) int64 { return t.Unix() / periodo }

func codigoDoPasso(segredo []byte, passo int64) string {
	h := hmac.New(sha1.New, segredo)
	binary.Write(h, binary.BigEndian, uint64(passo))
	s := h.Sum(nil)
	n := binary.BigEndian.Uint32(s[s[len(s)-1]&15:]) & 0x7fffffff
	return fmt.Sprintf("%06d", n%1000000)
}

// acharPasso aceita também o intervalo anterior e o seguinte: o relógio do celular pode estar um
// pouco fora. Devolve zero se o código não for de nenhum dos três.
func acharPasso(segredo []byte, codigo string, agora time.Time) (achado int64) {
	for d := int64(-1); d <= 1; d++ {
		if p := passoDe(agora) + d; hmac.Equal([]byte(codigoDoPasso(segredo, p)), []byte(codigo)) {
			achado = p
		}
	}
	return
}

// App é o que a pessoa precisa para cadastrar o Hmail no autenticador.
type App struct {
	Segredo  string `json:"segredo"`  // para digitar, em grupos de quatro
	Endereco string `json:"endereco"` // abre o aplicativo no celular
	QR       string `json:"qr"`       // o caminho de um desenho em SVG
	Lado     int    `json:"lado"`
}

func montarApp(segredo []byte, email, emissor string) (*App, error) {
	s := base.EncodeToString(segredo)
	esc := func(t string) string { return strings.ReplaceAll(url.QueryEscape(t), "+", "%20") } // nem todo aplicativo entende o +
	emissor = esc(strings.ReplaceAll(emissor, ":", " "))                                       // os dois pontos separam o emissor da conta
	x := &App{Endereco: "otpauth://totp/" + emissor + ":" + esc(email) + "?secret=" + s + "&issuer=" + emissor}
	for i := 0; i < len(s); i += 4 {
		x.Segredo += s[i:min(i+4, len(s))] + " "
	}
	x.Segredo = strings.TrimSpace(x.Segredo)
	c, err := qr.Encode(x.Endereco, qr.M)
	if err != nil {
		return nil, err
	}
	var d strings.Builder
	for y := range c.Size {
		for i := 0; i < c.Size; i++ {
			n := 0
			for i+n < c.Size && c.Black(i+n, y) {
				n++
			}
			if n > 0 {
				fmt.Fprintf(&d, "M%d %dh%dv1h-%dz", i, y, n, n)
				i += n
			}
		}
	}
	x.QR, x.Lado = d.String(), c.Size
	return x, nil
}
