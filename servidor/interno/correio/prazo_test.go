package correio

import "testing"

func TestNomeIMAP(t *testing.T) {
	for nome, quer := range map[string]string{
		"Trash": `"Trash"`, "Itens excluídos": `"Itens exclu&AO0-dos"`, `A & "B"`: `"A &- \"B\""`, "Lixo/日本": `"Lixo/&ZeVnLA-"`, "Ação é": `"A&AOcA4w-o &AOk-"`,
	} {
		if r := nomeIMAP(nome); r != quer {
			t.Errorf("%q: %s, queria %s", nome, r, quer)
		}
	}
}

func TestPrazoDescarte(t *testing.T) {
	if diasDescarte != "30" {
		t.Errorf("o prazo da lixeira é %q; o que está publicado precisa ser 30", diasDescarte)
	}
}
