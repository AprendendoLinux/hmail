package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSegredoEmArquivo(t *testing.T) {
	arq := filepath.Join(t.TempDir(), "segredo")
	if err := os.WriteFile(arq, []byte("do-arquivo\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("HMAIL_X_ARQUIVO", arq)
	if v := valor("HMAIL_X"); v != "do-arquivo" {
		t.Errorf("do arquivo: %q", v)
	}
	t.Setenv("HMAIL_X", "direto")
	if v := valor("HMAIL_X"); v != "direto" {
		t.Errorf("a variável tem preferência: %q", v)
	}
	t.Setenv("HMAIL_X", "")
	t.Setenv("HMAIL_X_ARQUIVO", arq+"-nao-existe")
	var faltam []string
	if v := obrigatoria("HMAIL_X", &faltam); v != "" || len(faltam) != 1 {
		t.Errorf("arquivo ausente deveria faltar: %q %v", v, faltam)
	}
}
