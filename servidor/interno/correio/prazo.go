package correio

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"net"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/emersion/go-imap/v2"

	"hmail/interno/banco"
)

// diasDescarte: como no Gmail, o que fica mais de 30 dias na lixeira ou no spam é excluído
// de vez. Só muda na compilação de teste.
var diasDescarte = "30"

// excluirVencidas conta o prazo pela data em que a mensagem entrou na pasta (SAVEDATE), que
// o servidor guarda e que muda quando ela é movida. A data do e-mail não importa.
func (c *Conta) excluirVencidas(ctx context.Context) {
	dias, err := strconv.Atoi(diasDescarte)
	if err != nil {
		return
	}
	total := 0
	err = c.operar(ctx, func(o *operacao) error {
		for _, p := range o.pastas {
			if !p.descarte() {
				continue
			}
			uids, validade, err := c.g.Servidor().guardadasAntes(ctx, c.Email, c.senha, p.caminho, time.Now().AddDate(0, 0, -dias))
			if err != nil {
				return err
			}
			if len(uids) == 0 {
				continue
			}
			n, err := o.excluirDe(p, uids, validade)
			total += n
			if err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		c.log.Error("excluindo o que passou do prazo na lixeira e no spam", "erro", err)
	}
	if total > 0 {
		c.log.Info("excluídas da lixeira e do spam por passar do prazo", "quantas", total)
		c.mudou()
	}
}

// excluirDe apaga de vez os UIDs indicados de uma pasta de descarte.
func (o *operacao) excluirDe(p *pasta, uids []imap.UID, validade uint32) (n int, err error) {
	if !p.descarte() {
		return 0, fmt.Errorf("a pasta %q não é lixeira nem spam", p.caminho)
	}
	sel, err := o.s.selecionar(p.caminho)
	if err != nil {
		return 0, err
	}
	// Numa pasta recriada por fora, os mesmos números podem ser de outras mensagens.
	if validade != 0 && validade != sel.UIDValidity {
		return 0, ErrPedido("a pasta mudou agora há pouco; atualize a página e tente de novo")
	}
	for lote := range slices.Chunk(uids, 500) {
		rs, err := o.c.g.BD.QueryContext(o.ctx, `SELECT mensagem_id FROM copias WHERE pasta_id = ? AND uid IN (`+banco.Marcas(len(lote), 0)+`)`, append([]any{p.id}, banco.Args(lote)...)...)
		if err != nil {
			return n, err
		}
		var ids []int64
		for rs.Next() {
			var id int64
			if err := rs.Scan(&id); err != nil {
				rs.Close()
				return n, err
			}
			ids = append(ids, id)
		}
		rs.Close()
		if err := rs.Err(); err != nil {
			return n, err
		}
		if err := o.s.expurgar(lote); err != nil {
			return n, err
		}
		if err := o.esquecer(p, lote, nil); err != nil {
			return n, err
		}
		if err := o.c.esquecerSemCopia(o.ctx, ids); err != nil {
			return n, err
		}
		n += len(lote)
	}
	return n, nil
}

// guardadasAntes pergunta quais mensagens entraram na pasta antes do dia. A biblioteca de
// IMAP não conhece SAVEDBEFORE (RFC 8514), então a pergunta vai numa conexão própria.
func (s Servidor) guardadasAntes(ctx context.Context, email, senha, pasta string, dia time.Time) ([]imap.UID, uint32, error) {
	host, _, err := net.SplitHostPort(s.Endereco)
	if err != nil {
		return nil, 0, err
	}
	d := tls.Dialer{NetDialer: &net.Dialer{Timeout: 15 * time.Second}, Config: &tls.Config{ServerName: host, InsecureSkipVerify: s.Inseguro, MinVersion: tls.VersionTLS12}}
	con, err := d.DialContext(ctx, "tcp", s.Endereco)
	if err != nil {
		return nil, 0, err
	}
	defer con.Close()
	con.SetDeadline(time.Now().Add(time.Minute))
	r := bufio.NewReader(con)
	if _, err := r.ReadString('\n'); err != nil {
		return nil, 0, err
	}
	n := 0
	mandar := func(nome, cmd string, linha func(string)) error {
		n++
		marca := fmt.Sprintf("h%d ", n)
		if _, err := con.Write([]byte(marca + cmd + "\r\n")); err != nil {
			return err
		}
		for {
			l, err := r.ReadString('\n')
			if err != nil {
				return err
			}
			l = strings.TrimRight(l, "\r\n")
			if resto, ok := strings.CutPrefix(l, marca); ok {
				if !strings.HasPrefix(resto, "OK") {
					return fmt.Errorf("%s: %s", nome, resto)
				}
				return nil
			}
			linha(l)
		}
	}
	nada := func(string) {}
	if err := mandar("login", "AUTHENTICATE PLAIN "+base64.StdEncoding.EncodeToString([]byte("\x00"+email+"\x00"+senha)), nada); err != nil {
		return nil, 0, err
	}
	var validade uint32
	if err := mandar("abrindo a pasta", "EXAMINE "+nomeIMAP(pasta), func(l string) {
		if _, x, ok := strings.Cut(l, "[UIDVALIDITY "); ok {
			v, _, _ := strings.Cut(x, "]")
			k, _ := strconv.ParseUint(v, 10, 32)
			validade = uint32(k)
		}
	}); err != nil {
		return nil, 0, err
	}
	if validade == 0 {
		return nil, 0, fmt.Errorf("o servidor não informou a validade da pasta %q", pasta)
	}
	var uids []imap.UID
	var ruim error
	if err := mandar("procurando as antigas", "UID SEARCH SAVEDBEFORE "+dia.Format("2-Jan-2006"), func(l string) {
		x, ok := strings.CutPrefix(l, "* SEARCH")
		if !ok {
			return
		}
		for _, f := range strings.Fields(x) {
			u, err := strconv.ParseUint(f, 10, 32)
			if err != nil {
				ruim = fmt.Errorf("resposta inesperada da busca: %q", f)
				return
			}
			uids = append(uids, imap.UID(u))
		}
	}); err != nil {
		return nil, 0, err
	}
	if ruim != nil {
		return nil, 0, ruim
	}
	mandar("saindo", "LOGOUT", nada)
	return uids, validade, nil
}

// nomeIMAP escreve o nome da pasta no formato do protocolo: UTF-7 modificado, entre aspas.
func nomeIMAP(nome string) string {
	var b strings.Builder
	var fora []rune
	soltar := func() {
		if len(fora) == 0 {
			return
		}
		var x []byte
		for _, u := range utf16.Encode(fora) {
			x = binary.BigEndian.AppendUint16(x, u)
		}
		b.WriteString("&" + strings.ReplaceAll(base64.RawStdEncoding.EncodeToString(x), "/", ",") + "-")
		fora = nil
	}
	for _, c := range nome {
		if c < 0x20 || c > 0x7e {
			fora = append(fora, c)
			continue
		}
		soltar()
		switch c {
		case '&':
			b.WriteString("&-")
		case '"', '\\':
			b.WriteString(`\` + string(c))
		default:
			b.WriteRune(c)
		}
	}
	soltar()
	return `"` + b.String() + `"`
}
