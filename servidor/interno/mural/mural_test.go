package mural

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"hmail/interno/lingua"
)

func TestTextos(t *testing.T) {
	if r := linha("  a\tb\n\u202ec\x00 ", 10); r != "a b c" {
		t.Errorf("linha: %q", r)
	}
	if r := linha(strings.Repeat("ã", 20), 5); r != "ããããã…" {
		t.Errorf("encurtar: %q", r)
	}
	if r := paragrafos("a\r\nb\n\n\n\n\nc\n"); r != "a\nb\n\nc" {
		t.Errorf("paragrafos: %q", r)
	}
}

func TestLimites(t *testing.T) {
	var l limites
	for i := range 3 {
		if l.passou("a", 3, time.Hour) {
			t.Error("cedo demais", i)
		}
	}
	if !l.passou("a", 3, time.Hour) || l.passou("b", 3, time.Hour) || l.passou("a", 3, 0) {
		t.Error("devia barrar só a, e só dentro do período")
	}
}

func TestIP(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.Header.Set("X-Forwarded-For", "1.2.3.4, 10.0.0.1")
	if ip(r) != "1.2.3.4" {
		t.Error(ip(r))
	}
	r.Header.Set("CF-Connecting-IP", "2001:db8:1:2:3:4:5:6")
	if ip(r) != "2001:db8:1:2::" {
		t.Error("IPv6 conta pela rede:", ip(r))
	}
}

func TestRefazer(t *testing.T) {
	m := image.NewRGBA(image.Rect(0, 0, 40, 30))
	m.Set(3, 3, color.RGBA{200, 10, 10, 255})
	var j, p bytes.Buffer
	jpeg.Encode(&j, m, nil)
	png.Encode(&p, m)
	// Um segredo no meio do JPEG, como o local onde a foto foi tirada.
	com := append([]byte{0xff, 0xd8, 0xff, 0xe1, 0, 18}, "Exif\x00\x00GPS-SECRETO"[:16]...)
	com = append(com, j.Bytes()[2:]...)
	if f, ok := refazer(com); !ok || f.tipo != "image/jpeg" || f.largura != 40 || f.altura != 30 || bytes.Contains(f.dados, []byte("GPS-SECRE")) {
		t.Error("o que estava escondido na foto devia sair", ok, f.tipo)
	}
	if f, ok := refazer(p.Bytes()); !ok || f.tipo != "image/png" {
		t.Error("PNG")
	}
	for _, b := range [][]byte{nil, []byte("<svg onload=alert(1)>"), []byte("GIF89a"), p.Bytes()[:40]} {
		if _, ok := refazer(b); ok {
			t.Errorf("devia recusar %q", b)
		}
	}
}

func TestSituacoesNasTresLinguas(t *testing.T) {
	for k, f := range situacoes {
		if f.em(lingua.PT) == "" || f.em(lingua.EN) == "" || f.em(lingua.DE) == "" {
			t.Error(k)
		}
	}
}
