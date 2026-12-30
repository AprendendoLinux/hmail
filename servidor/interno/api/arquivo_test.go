package api

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestServirArquivo(t *testing.T) {
	mp4 := "\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2" + strings.Repeat("\x00", 40)
	for _, x := range []struct{ nome, dados, url, tipo, disp string }{
		{"a.png", "\x89PNG\r\n\x1a\n", "/x", "image/png", "inline"},
		{"a.png", "\x89PNG\r\n\x1a\n", "/x?baixar=1", "image/png", "attachment"},
		{"a.pdf", "%PDF-1.7", "/x", "application/octet-stream", "attachment"},
		{"a.svg", "<svg onload=alert(1)>", "/x", "application/octet-stream", "attachment"},
		{"a.mp4", mp4, "/x", "video/mp4", "inline"},
		{"a.mp3", "\xff\xfb\x90\x00\x00", "/x", "audio/mpeg", "inline"},
		{"a.mp4", "<html><script>alert(1)</script>", "/x", "application/octet-stream", "attachment"},
		{"a.png", "<html><script>alert(1)</script>", "/x", "application/octet-stream", "attachment"},
	} {
		w := httptest.NewRecorder()
		servirArquivo(w, httptest.NewRequest("GET", x.url, nil), x.nome, []byte(x.dados))
		h := w.Header()
		if h.Get("Content-Type") != x.tipo || !strings.HasPrefix(h.Get("Content-Disposition"), x.disp) || !strings.Contains(h.Get("Content-Security-Policy"), "sandbox") {
			t.Errorf("%s %.8q: %v", x.nome, x.dados, h)
		}
	}
	w, r := httptest.NewRecorder(), httptest.NewRequest("GET", "/x", nil)
	r.Header.Set("Range", "bytes=0-3")
	servirArquivo(w, r, "a.mp4", []byte(mp4))
	if w.Code != 206 || w.Body.Len() != 4 {
		t.Errorf("trecho: %d, %d bytes", w.Code, w.Body.Len())
	}
}

func TestNomeLivre(t *testing.T) {
	u := map[string]bool{}
	for _, x := range [][2]string{{"nota.pdf", "nota.pdf"}, {"Nota.pdf", "Nota (1).pdf"}, {"nota.pdf", "nota (2).pdf"}, {"..", "anexo"}, {"sem", "sem"}} {
		if n := nomeLivre(x[0], u); n != x[1] {
			t.Errorf("%q: %q, esperado %q", x[0], n, x[1])
		}
	}
}
