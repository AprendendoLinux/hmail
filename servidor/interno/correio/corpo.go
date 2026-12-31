package correio

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"strings"
	"sync"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-message"
	_ "github.com/emersion/go-message/charset"
)

// Parte é um pedaço da mensagem que pode ser baixado (anexo ou imagem do corpo).
type Parte struct {
	N        int    `json:"n"`
	Nome     string `json:"nome"`
	Tipo     string `json:"tipo"`
	Tamanho  int    `json:"tamanho"`
	CID      string `json:"cid,omitempty"`
	Embutida bool   `json:"embutida"` // aparece dentro do corpo, não na lista de anexos
	dados    []byte
}

func (p *Parte) Dados() []byte { return p.dados }

// Corpo é a mensagem aberta. O HTML vai como veio: quem limpa e isola é a interface.
type Corpo struct {
	HTML      string  `json:"html"`
	Texto     string  `json:"texto"`
	Partes    []Parte `json:"partes"`
	MessageID string  `json:"messageId"`
	cab       message.Header
	tamanho   int
}

const (
	maxTexto  = 5 << 20
	maxCache  = 40 << 20
	maxPartes = 500
)

type cacheCorpos struct {
	mu    sync.Mutex
	itens map[int64]*Corpo
	fila  []int64
	total int
}

func (k *cacheCorpos) ler(id int64) *Corpo {
	k.mu.Lock()
	defer k.mu.Unlock()
	return k.itens[id]
}

func (k *cacheCorpos) guardar(id int64, c *Corpo) {
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.itens == nil {
		k.itens = map[int64]*Corpo{}
	}
	if k.itens[id] != nil || c.tamanho > maxCache/2 {
		return
	}
	k.itens[id] = c
	k.fila = append(k.fila, id)
	k.total += c.tamanho
	for k.total > maxCache {
		v := k.fila[0]
		k.fila = k.fila[1:]
		k.total -= k.itens[v].tamanho
		delete(k.itens, v)
	}
}

// Corpo baixa a mensagem do mailcow e a separa em texto, HTML e anexos.
func (c *Conta) Corpo(ctx context.Context, mensagemID int64) (*Corpo, error) {
	if k := c.corpos.ler(mensagemID); k != nil {
		return k, nil
	}
	bruta, err := c.Original(ctx, mensagemID)
	if err != nil {
		return nil, err
	}
	k, err := separar(bruta)
	if err != nil {
		return nil, err
	}
	c.corpos.guardar(mensagemID, k)
	return k, nil
}

// Original baixa a mensagem como está no servidor.
func (c *Conta) Original(ctx context.Context, mensagemID int64) ([]byte, error) {
	rs, err := c.g.BD.QueryContext(ctx, `SELECT p.caminho, c.uid FROM copias c JOIN pastas p ON p.id = c.pasta_id WHERE p.conta_id = ? AND c.mensagem_id = ?`, c.ID, mensagemID)
	if err != nil {
		return nil, err
	}
	type onde struct {
		caminho string
		uid     imap.UID
	}
	var locais []onde
	for rs.Next() {
		var o onde
		if err := rs.Scan(&o.caminho, &o.uid); err != nil {
			rs.Close()
			return nil, err
		}
		locais = append(locais, o)
	}
	rs.Close()
	var bruta []byte
	err = c.uso.usar(ctx, func(s *sessaoIMAP) error {
		for _, o := range locais {
			if err := s.abrirPasta(o.caminho); err != nil {
				return err
			}
			ms, err := s.Fetch(imap.UIDSetNum(o.uid), &imap.FetchOptions{UID: true, BodySection: []*imap.FetchItemBodySection{{Peek: true}}}).Collect()
			if err != nil {
				return err
			}
			if len(ms) > 0 && len(ms[0].BodySection) > 0 {
				bruta = ms[0].BodySection[0].Bytes
				return nil
			}
		}
		return ErrPedido("esta mensagem não existe mais")
	})
	return bruta, err
}

func separar(bruta []byte) (*Corpo, error) {
	e, err := message.Read(bytes.NewReader(bruta))
	if e == nil {
		return nil, fmt.Errorf("lendo a mensagem: %w", err)
	}
	k := &Corpo{Partes: []Parte{}}
	k.MessageID = strings.Trim(e.Header.Get("Message-Id"), "<> ")
	k.cab = e.Header.Copy()
	k.percorrer(e, 0)
	k.tamanho = len(k.HTML) + len(k.Texto)
	for i := range k.Partes {
		p := &k.Partes[i]
		k.tamanho += len(p.dados)
		p.Embutida = p.Embutida || p.CID != "" && strings.Contains(k.HTML, p.CID)
	}
	return k, nil
}

func (k *Corpo) percorrer(e *message.Entity, nivel int) {
	tipo, params, err := e.Header.ContentType()
	if err != nil {
		tipo = "application/octet-stream"
	}
	tipo = strings.ToLower(tipo)
	if mr := e.MultipartReader(); mr != nil && nivel < 20 {
		for len(k.Partes) < maxPartes {
			p, err := mr.NextPart()
			if p == nil || (err != nil && !message.IsUnknownCharset(err) && !message.IsUnknownEncoding(err)) {
				break
			}
			k.percorrer(p, nivel+1)
		}
		return
	}
	dados, err := io.ReadAll(e.Body)
	if err != nil && len(dados) == 0 && !errors.Is(err, io.ErrUnexpectedEOF) {
		return
	}
	disp, dp, _ := e.Header.ContentDisposition()
	nome := dp["filename"]
	if nome == "" {
		nome = params["name"]
	}
	if d, err := (&mime.WordDecoder{CharsetReader: message.CharsetReader}).DecodeHeader(nome); err == nil {
		nome = d
	}
	if (tipo == "text/plain" || tipo == "text/html") && !strings.EqualFold(disp, "attachment") && nome == "" {
		if len(dados) > maxTexto {
			dados = dados[:maxTexto]
		}
		t := strings.ToValidUTF8(string(dados), "\uFFFD")
		if tipo == "text/html" {
			k.HTML += t
		} else {
			if k.Texto != "" {
				k.Texto += "\n"
			}
			k.Texto += t
		}
		return
	}
	convite := tipo == "text/calendar" && nome == "" && !strings.EqualFold(disp, "attachment") // vira o cartão do convite
	nome = limpar(strings.NewReplacer("/", "_", `\`, "_").Replace(nome), 200)
	if nome == "" {
		nome = "anexo"
		if tipo == "message/rfc822" {
			nome = "mensagem.eml"
		} else if ex, _ := mime.ExtensionsByType(tipo); len(ex) > 0 {
			nome += ex[0]
		}
	}
	k.Partes = append(k.Partes, Parte{N: len(k.Partes), Nome: nome, Tipo: tipo, Tamanho: len(dados),
		CID: strings.Trim(e.Header.Get("Content-Id"), "<> "), Embutida: convite, dados: dados})
}
