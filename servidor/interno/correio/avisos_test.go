package correio

import (
	"strings"
	"testing"
)

func TestCartaDeTeste(t *testing.T) {
	c := CartaDeTeste("escuro", "https://webmail.x.com.br")
	html, err := c.html()
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range []string{`src="https://webmail.x.com.br/hmail-email.png"`, "Esta é uma mensagem de teste.", "o seu mailcow está enviando", "background:#14151b"} {
		if !strings.Contains(html, x) {
			t.Errorf("falta %s", x)
		}
	}
	if strings.Contains(html, "href=") || strings.Contains(html, "senha") {
		t.Error("a mensagem de teste não pede nada")
	}
}

func TestCartaDoMailcow(t *testing.T) {
	for tema, quer := range map[string][2]string{"claro": {"#f6f7fc", "#14151b"}, "": {"#f6f7fc", "#14151b"}, "escuro": {"#14151b", "#f6f7fc"}} {
		assunto, texto, html, err := CartaDoMailcow(tema, "https://webmail.x.com.br", "")
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(html, "background:"+quer[0]) || strings.Contains(html, quer[1]) {
			t.Errorf("tema %q com as cores erradas", tema)
		}
		for _, x := range []string{`href="{{link}}"`, "{{username}}", "{{token_lifetime}}", `src="https://webmail.x.com.br/hmail-email.png"`} {
			if !strings.Contains(html, x) {
				t.Errorf("falta %s no HTML", x)
			}
		}
		if !strings.Contains(assunto, "{{username}}") || !strings.Contains(texto, "\n{{link}}\n") || strings.Contains(html+texto, "link.invalid") || strings.Contains(html, "ZgotmplZ") {
			t.Errorf("assunto ou texto errado: %s / %s", assunto, texto)
		}
	}
	if _, _, html, _ := CartaDoMailcow("auto", "", "en"); !strings.Contains(html, "prefers-color-scheme: dark") || !strings.Contains(html, "light dark") {
		t.Error("o automático não segue o aparelho")
	}
}

// Toda carta em inglês sai sem nenhum pedaço em português.
func TestCartasEmIngles(t *testing.T) {
	_, texto, html, err := CartaDoMailcow("claro", "", "en")
	if err != nil || !strings.Contains(html, `<html lang="en">`) {
		t.Fatal(html, err)
	}
	c := Carta{Assunto: "Crie uma senha nova para x", Texto: "Olá!", Link: "l", Codigo: "1", Botao: "Criar senha nova"}.Traduzida("en")
	h, _ := c.html()
	for _, s := range []string{texto, html, c.simples(), h, CartaDeTeste("claro", "").Traduzida("en").simples()} {
		for _, r := range []string{"ã", "ç", "é", "ó", " uma ", " senha "} {
			if strings.Contains(s, r) {
				t.Errorf("sobrou português (%q) em %s", r, s)
			}
		}
	}
}
