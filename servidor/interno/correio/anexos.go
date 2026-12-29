package correio

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Anexo de uma mensagem que está sendo escrita. Fica num arquivo temporário, só para não
// baixar e subir tudo a cada salvamento: a cópia que vale é a do rascunho, no mailcow. O ID
// sai do conteúdo, então o mesmo anexo lido de volta do rascunho recebe o mesmo ID.
type Anexo struct {
	ID      string `json:"id"`
	Nome    string `json:"nome"`
	Tipo    string `json:"tipo"`
	Tamanho int64  `json:"tamanho"`
}

const (
	// MaxAnexos é o limite do Gmail para a soma dos anexos.
	MaxAnexos     = 25 << 20
	validadeAnexo = 24 * time.Hour
)

var pastaAnexos = filepath.Join(os.TempDir(), "hmail-anexos")

var reAnexo = regexp.MustCompile(`^[0-9a-f]{24}$`)

var errSemAnexo = errors.New("anexo fora do armazenamento temporário")

const ErrGrande = ErrPedido("os anexos podem somar até 25 MB")

const errSemLugar = ErrPedido("o servidor está sem lugar para guardar arquivos. Avise o administrador")

// conferirPasta avisa logo ao ligar se não dá para guardar anexos.
func conferirPasta() {
	err := os.MkdirAll(pastaAnexos, 0o700)
	if err == nil {
		var f *os.File
		if f, err = os.CreateTemp(pastaAnexos, "teste-*"); err == nil {
			f.Close()
			os.Remove(f.Name())
		}
	}
	if err != nil {
		slog.Error("não dá para gravar em /tmp: anexos e imagens não vão funcionar. No docker-compose, acrescente ao serviço: tmpfs: [/tmp]", "erro", err)
	}
}

func (c *Conta) dirAnexos() string { return filepath.Join(pastaAnexos, strconv.FormatInt(c.ID, 10)) }

func tipoSeguro(tipo, nome string) string {
	t, _, err := mime.ParseMediaType(tipo)
	if err != nil || !strings.Contains(t, "/") {
		t, _, _ = mime.ParseMediaType(mime.TypeByExtension(strings.ToLower(path.Ext(nome))))
	}
	if t == "" || strings.HasPrefix(t, "multipart/") || strings.HasPrefix(t, "message/") {
		return "application/octet-stream" // estruturas de e-mail dentro do anexo confundem os leitores
	}
	return t
}

// GuardarAnexo recebe um arquivo da pessoa (ou de outra mensagem).
func (c *Conta) GuardarAnexo(nome, tipo string, r io.Reader) (*Anexo, error) {
	nome = limpar(strings.NewReplacer("/", "_", `\`, "_").Replace(nome), 200)
	if nome == "" {
		nome = "anexo"
	}
	a := &Anexo{Nome: nome, Tipo: tipoSeguro(tipo, nome)}
	if err := os.MkdirAll(c.dirAnexos(), 0o700); err != nil {
		slog.Error("guardando um anexo", "erro", err)
		return nil, errSemLugar
	}
	f, err := os.CreateTemp(c.dirAnexos(), "novo-*")
	if err != nil {
		slog.Error("guardando um anexo", "erro", err)
		return nil, errSemLugar
	}
	defer os.Remove(f.Name())
	defer f.Close()
	h := sha256.New()
	fmt.Fprintf(h, "%s\x00%s\x00", a.Nome, a.Tipo)
	if a.Tamanho, err = io.Copy(io.MultiWriter(f, h), io.LimitReader(r, MaxAnexos+1)); err != nil {
		return nil, err
	}
	if a.Tamanho > MaxAnexos {
		return nil, ErrGrande
	}
	a.ID = hex.EncodeToString(h.Sum(nil)[:12])
	if err := f.Close(); err != nil {
		return nil, err
	}
	base := filepath.Join(c.dirAnexos(), a.ID)
	if err := os.Rename(f.Name(), base); err != nil {
		return nil, err
	}
	m, _ := json.Marshal(a)
	return a, os.WriteFile(base+".json", m, 0o600)
}

// AbrirAnexo devolve os dados do anexo guardado.
func (c *Conta) AbrirAnexo(id string) (*Anexo, []byte, error) {
	if !reAnexo.MatchString(id) {
		return nil, nil, errSemAnexo
	}
	base := filepath.Join(c.dirAnexos(), id)
	m, err := os.ReadFile(base + ".json")
	if err != nil {
		return nil, nil, errSemAnexo
	}
	b, err := os.ReadFile(base)
	if err != nil {
		return nil, nil, errSemAnexo
	}
	a := &Anexo{}
	if err := json.Unmarshal(m, a); err != nil {
		return nil, nil, errSemAnexo
	}
	agora := time.Now()
	os.Chtimes(base, agora, agora)
	os.Chtimes(base+".json", agora, agora)
	return a, b, nil
}

// limparAnexos apaga o que ninguém usa há um dia.
func limparAnexos() {
	filepath.WalkDir(pastaAnexos, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if i, err := d.Info(); err == nil && time.Since(i.ModTime()) > validadeAnexo {
			os.Remove(p)
		}
		return nil
	})
}
