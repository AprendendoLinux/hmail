package correio

import (
	"strings"
	"testing"
)

func TestCartaDoMailcow(t *testing.T) {
	for tema, quer := range map[string][2]string{"claro": {"#f6f7fc", "#14151b"}, "": {"#f6f7fc", "#14151b"}, "escuro": {"#14151b", "#f6f7fc"}} {
		assunto, texto, html, err := CartaDoMailcow(tema, "https://webmail.x.com.br")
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
	if _, _, html, _ := CartaDoMailcow("auto", ""); !strings.Contains(html, "prefers-color-scheme: dark") || !strings.Contains(html, "light dark") {
		t.Error("o automático não segue o aparelho")
	}
}
