package correio

import (
	"strings"
	"testing"

	"hmail/interno/lingua"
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
		assunto, texto, html, err := CartaDoMailcow(tema, "https://webmail.x.com.br", lingua.PT)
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
	if _, _, html, _ := CartaDoMailcow("auto", "", lingua.EN); !strings.Contains(html, "prefers-color-scheme: dark") || !strings.Contains(html, "light dark") {
		t.Error("o automático não segue o aparelho")
	}
}

// Toda carta traduzida sai sem nenhum pedaço em português.
func TestCartasTraduzidas(t *testing.T) {
	for l, sobras := range map[lingua.Lingua][]string{lingua.EN: {"ã", "ç", "é", "ó", " uma ", " senha "}, lingua.DE: {"ã", "ç", "é", "ó", " uma ", " senha ", " the ", "password"}} {
		_, texto, html, err := CartaDoMailcow("claro", "", l)
		if err != nil || !strings.Contains(html, `<html lang="`+string(l)+`">`) {
			t.Fatal(html, err)
		}
		c := Carta{Assunto: "Crie uma senha nova para x", Texto: "Olá!", Link: "l", Codigo: "1", Botao: "Criar senha nova"}.Em(l)
		h, _ := c.html()
		todas := []string{texto, html, c.simples(), h, CartaDeTeste("claro", "").Em(l).simples()}
		for _, x := range trechosDasCartas {
			if x[1] == "" || x[2] == "" {
				t.Errorf("sem tradução: %s", x[0])
			}
			todas = append(todas, Carta{Assunto: x[0]}.Em(l).Assunto)
		}
		for _, s := range todas {
			for _, r := range sobras {
				if strings.Contains(s, r) {
					t.Errorf("%s: sobrou %q em %s", l, r, s)
				}
			}
		}
	}
}
