package correio

import (
	"bytes"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/html"
)

func contaDeTeste(t *testing.T) *Conta {
	pastaAnexos = t.TempDir()
	return &Conta{ID: 1, Email: "ana@x.test"}
}

func TestMontarESeparar(t *testing.T) {
	c := contaDeTeste(t)
	img, err := c.GuardarAnexo("foto.png", "image/png", strings.NewReader("\x89PNG\r\n\x1a\n123"))
	if err != nil {
		t.Fatal(err)
	}
	pdf, _ := c.GuardarAnexo("Proposta Ação.pdf", "", strings.NewReader("conteúdo\r\ncom quebra"))
	if pdf.Tipo != "application/pdf" {
		t.Error(pdf.Tipo)
	}
	m := &Composicao{ID: "abc@x.test", Para: []Pessoa{{"João, o Câmara", "joao@y.test"}}, Cco: []Pessoa{{"", "oculto@y.test"}},
		Assunto: "Ação\r\nBcc: invasor@x.test", RespostaA: "orig@y.test", Referencias: []string{"a@b", "ruim id", "orig@y.test"},
		HTML: `<p>Olá <b onclick="x()">você</b></p><script>1</script><a href="javascript:1">x</a><img src="/api/anexos/` + img.ID + `"><img data-hmail-src="https://z.test/a.png" src="/api/imagem?u=1">` +
			`<img src="data:image/gif;base64,R0lGODlh"><div class="hmail_quote">Fulano escreveu:<blockquote class="hmail_quote">um<br>dois</blockquote></div>`,
		Anexos: []Anexo{*pdf}}
	for _, interna := range []bool{true, false} {
		b, err := c.montar(m, "Ana Souza", time.Now(), interna, c.AbrirAnexo)
		if err != nil {
			t.Fatal(err)
		}
		if bytes.Contains(b, []byte("oculto@")) != interna {
			t.Errorf("Cco com interna=%v", interna)
		}
		k, err := separar(b)
		if err != nil {
			t.Fatal(err)
		}
		if n := len(k.pessoas("Bcc")); n > 1 || strings.Contains(string(b), "\nBcc: invasor") {
			t.Error("cabeçalho injetado")
		}
		if p := k.pessoas("To"); len(p) != 1 || p[0].Nome != "João, o Câmara" || p[0].Email != "joao@y.test" {
			t.Errorf("Para: %+v", p)
		}
		if r := k.ids("References"); strings.Join(r, " ") != "a@b orig@y.test" || k.MessageID != "abc@x.test" {
			t.Error(r, k.MessageID)
		}
		if strings.Contains(k.HTML, "script") || strings.Contains(k.HTML, "onclick") || !strings.Contains(k.HTML, `src="https://z.test/a.png"`) || !strings.Contains(k.HTML, "cid:"+img.ID+"@hmail") || strings.Contains(k.HTML, "data:") {
			t.Error(k.HTML)
		}
		if !strings.Contains(k.Texto, "Olá você") || !strings.Contains(k.Texto, "> um\r\n> dois") {
			t.Errorf("%q", k.Texto)
		}
		as, cids, err := c.importar(k, true)
		if err != nil || len(as) != 1 || as[0] != *pdf || len(cids) != 2 || cids[img.ID+"@hmail"] != img.ID {
			t.Errorf("anexos: %+v %+v %v", as, cids, err)
		}
	}
	if _, err := c.montar(&Composicao{ID: "a@b", Anexos: []Anexo{{ID: "../../etc/passwd"}}}, "", time.Now(), false, c.AbrirAnexo); err == nil {
		t.Error("ID de anexo não conferido")
	}
}

func TestTextoPuro(t *testing.T) {
	for h, quer := range map[string]string{
		"<div>um</div><div>dois</div><div><br></div><div>três</div>": "um\ndois\n\ntrês",
		"a <b>b</b>c<br>d":              "a bc\nd",
		"<ul><li>x</li><li>y</li></ul>": "- x\n- y",
		`<a href="https://a.test/">a.test</a> e <a href="https://b.test/x">aqui</a>`:                   "a.test e aqui <https://b.test/x>",
		"<table><tr><td>1</td><td>2</td></tr></table>":                                                 "1 2",
		`<blockquote class="hmail_quote">a<blockquote class="hmail_quote">b</blockquote></blockquote>`: "> a\n>> b",
	} {
		no, _ := html.Parse(strings.NewReader(h))
		if g := TextoPuro(no); g != quer {
			t.Errorf("%s\n deu  %q\n quer %q", h, g, quer)
		}
	}
}

func TestEnderecos(t *testing.T) {
	for e, ok := range map[string]bool{"a@b.com": true, "a.b+c@d.com.br": true, "a@b": false, "a": false, "a b@c.com": false, "a@b.com>": false, "é@b.com": false, "": false} {
		if enderecoValido(e) != ok {
			t.Error(e)
		}
	}
	if comPrefixo("RE: x", "Re:") != "RE: x" || comPrefixo("x", "Re:") != "Re: x" || comPrefixo("Fwd: x", "Enc:", "Fwd:") != "Fwd: x" {
		t.Error("prefixo")
	}
}
