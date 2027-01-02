package mural

import (
	"bytes"
	"image"
	"image/jpeg"
	"image/png"
)

const (
	maxImagens   = 4
	maxBytes     = 6 << 20 // de cada imagem, como chega
	maxPontos    = 24_000_000
	maxGuardados = 8 << 20
)

type figura struct {
	tipo            string
	largura, altura int
	dados           []byte
}

// refazer lê a imagem e a escreve de novo: o que ela trazia escondido (local da foto, aparelho, programas) fica para trás.
func refazer(b []byte) (f figura, ok bool) {
	c, tipo, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil || len(b) > maxBytes || tipo != "png" && tipo != "jpeg" || c.Width < 1 || c.Height < 1 || c.Width*c.Height > maxPontos {
		return f, false
	}
	m, _, err := image.Decode(bytes.NewReader(b))
	if err != nil {
		return f, false
	}
	var w bytes.Buffer
	if tipo == "png" {
		err = png.Encode(&w, m)
	} else {
		err = jpeg.Encode(&w, m, &jpeg.Options{Quality: 86})
	}
	if err != nil || w.Len() > maxGuardados {
		return f, false
	}
	return figura{"image/" + tipo, c.Width, c.Height, w.Bytes()}, true
}
