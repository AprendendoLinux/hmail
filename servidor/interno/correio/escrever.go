package correio

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"net/mail"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/emersion/go-imap/v2"
	gomail "github.com/emersion/go-message/mail"
)

const maxDestinatarios = 500

func (m *Composicao) grupos() []*[]Pessoa { return []*[]Pessoa{&m.Para, &m.Cc, &m.Cco} }

func aleatorio() string {
	b := make([]byte, 12)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func enderecoValido(e string) bool {
	a, err := mail.ParseAddress(e)
	if err != nil || a.Address != e || len(e) > 254 {
		return false
	}
	_, dom, _ := strings.Cut(e, "@")
	return !strings.ContainsFunc(e, func(r rune) bool { return r > 126 || r <= 32 }) && strings.Contains(dom, ".")
}

// arrumar confere o que veio do navegador. No rascunho, endereço incompleto é aceito e
// só fica de fora; no envio, é erro.
func (c *Conta) arrumar(ctx context.Context, m *Composicao, envio bool) error {
	if m.De = strings.ToLower(strings.TrimSpace(m.De)); m.De != "" && !slices.Contains(c.Enderecos(ctx), m.De) {
		if envio {
			return ErrPedido("o endereço " + m.De + " não está mais entre os seus. Escolha outro no campo “De”")
		}
		m.De = ""
	}
	n := 0
	for i, g := range m.grupos() {
		var ok []Pessoa
		for _, p := range *g {
			p.Email = strings.TrimSpace(p.Email)
			if at := strings.LastIndex(p.Email, "@"); at > 0 {
				p.Email = p.Email[:at] + strings.ToLower(p.Email[at:])
			}
			if !enderecoValido(p.Email) {
				if envio {
					return ErrPedido(fmt.Sprintf("o endereço “%s”, no campo “%s”, não foi reconhecido. Confira se está completo", p.Email, []string{"Para", "Cc", "Cco"}[i]))
				}
				continue
			}
			if !slices.ContainsFunc(ok, func(x Pessoa) bool { return strings.EqualFold(x.Email, p.Email) }) {
				ok = append(ok, p)
			}
		}
		*g = ok
		n += len(ok)
	}
	if envio && n == 0 {
		return ErrPedido("especifique pelo menos um destinatário")
	}
	if n > maxDestinatarios {
		return ErrPedido(fmt.Sprintf("o limite é de %d destinatários por mensagem", maxDestinatarios))
	}
	if !reMsgID.MatchString(m.ID) || len(m.ID) > 200 {
		_, dom, _ := strings.Cut(c.Email, "@")
		m.ID = aleatorio() + "@" + dom
	}
	return nil
}

// leitorDeAnexos lê do armazenamento temporário; o que faltar é recuperado do rascunho.
func (c *Conta) leitorDeAnexos(ctx context.Context, ref string) func(string) (*Anexo, []byte, error) {
	tentou := false
	return func(id string) (*Anexo, []byte, error) {
		a, b, err := c.AbrirAnexo(id)
		if err == nil || tentou || ref == "" {
			if err != nil {
				err = ErrPedido("um dos anexos expirou. Remova e anexe de novo")
			}
			return a, b, err
		}
		tentou = true
		if bruta, err := c.lerRef(ctx, ref); err == nil {
			if k, err := separar(bruta); err == nil {
				c.importar(k, true)
			}
		}
		if a, b, err = c.AbrirAnexo(id); err != nil {
			err = ErrPedido("um dos anexos expirou. Remova e anexe de novo")
		}
		return a, b, err
	}
}

// importar copia as partes de uma mensagem para o armazenamento temporário.
func (c *Conta) importar(k *Corpo, anexos bool) (lista []Anexo, cids map[string]string, err error) {
	lista, cids = []Anexo{}, map[string]string{}
	for i := range k.Partes {
		p := &k.Partes[i]
		if !p.Embutida && !anexos {
			continue
		}
		a, err := c.GuardarAnexo(p.Nome, p.Tipo, bytes.NewReader(p.dados))
		if err != nil {
			return nil, nil, err
		}
		if p.Embutida {
			cids[p.CID] = a.ID
		} else {
			lista = append(lista, *a)
		}
	}
	return lista, cids, nil
}

// --- Rascunhos ----------------------------------------------------------------

type refRascunho struct {
	pasta    int64
	validade uint32
	uid      imap.UID
}

func (r refRascunho) String() string { return fmt.Sprintf("%d-%d-%d", r.pasta, r.validade, r.uid) }

func lerRefTexto(s string) (r refRascunho, ok bool) {
	p := strings.Split(s, "-")
	if len(p) != 3 {
		return r, false
	}
	a, e1 := strconv.ParseInt(p[0], 10, 64)
	b, e2 := strconv.ParseUint(p[1], 10, 32)
	u, e3 := strconv.ParseUint(p[2], 10, 32)
	return refRascunho{a, uint32(b), imap.UID(u)}, e1 == nil && e2 == nil && e3 == nil && u > 0
}

// abrirRef abre a pasta do rascunho; falso se ele não existe mais.
func (c *Conta) abrirRef(ctx context.Context, s *sessaoIMAP, ref string) (refRascunho, bool, error) {
	r, ok := lerRefTexto(ref)
	if !ok {
		return r, false, nil
	}
	ps, err := c.lerPastas(ctx)
	if err != nil {
		return r, false, err
	}
	for _, p := range ps {
		if p.id == r.pasta && (p.papel == Rascunhos || p.papel == Programados) {
			d, err := s.selecionar(p.caminho)
			if err != nil {
				return r, false, err
			}
			return r, d.UIDValidity == r.validade, nil
		}
	}
	return r, false, nil
}

func (c *Conta) lerRef(ctx context.Context, ref string) (bruta []byte, err error) {
	err = c.escrita.usar(ctx, func(s *sessaoIMAP) error {
		r, ok, err := c.abrirRef(ctx, s, ref)
		if err != nil {
			return err
		}
		if ok {
			ms, err := s.Fetch(imap.UIDSetNum(r.uid), &imap.FetchOptions{UID: true, BodySection: []*imap.FetchItemBodySection{{Peek: true}}}).Collect()
			if err != nil {
				return err
			}
			if len(ms) > 0 && len(ms[0].BodySection) > 0 {
				bruta = ms[0].BodySection[0].Bytes
				return nil
			}
		}
		return ErrPedido("este rascunho não existe mais")
	})
	return
}

func (s *sessaoIMAP) anexar(caminho string, msg []byte, sinais ...imap.Flag) (*imap.AppendData, error) {
	cmd := s.Append(caminho, int64(len(msg)), &imap.AppendOptions{Flags: sinais})
	if _, err := cmd.Write(msg); err != nil {
		return nil, err
	}
	if err := cmd.Close(); err != nil {
		return nil, err
	}
	d, err := cmd.Wait()
	return d, erroCota(err)
}

func (c *Conta) pastaDe(ctx context.Context, s *sessaoIMAP, papel, nome string) (*pasta, error) {
	o := &operacao{c: c, ctx: ctx, s: s, pastas: map[int64]*pasta{}}
	ps, err := c.lerPastas(ctx)
	if err != nil {
		return nil, err
	}
	for _, p := range ps {
		o.pastas[p.id] = p
	}
	return o.garantir(papel, nome)
}

// Salvar grava o rascunho no mailcow (aparece também no Outlook e no celular) e só
// depois apaga a versão anterior.
func (c *Conta) Salvar(ctx context.Context, m *Composicao) error {
	if err := c.arrumar(ctx, m, false); err != nil {
		return err
	}
	msg, err := c.montar(m, c.nomeDe(ctx, m.De), time.Now(), true, c.leitorDeAnexos(ctx, m.Ref))
	if err != nil {
		return err
	}
	c.rascunhomu.Lock()
	defer c.rascunhomu.Unlock()
	antiga := m.Ref
	err = c.escrita.usar(ctx, func(s *sessaoIMAP) error {
		p, err := c.pastaDe(ctx, s, Rascunhos, "Drafts")
		if err != nil {
			return err
		}
		d, err := s.anexar(p.caminho, msg, imap.FlagDraft, imap.FlagSeen)
		if err != nil {
			return err
		}
		if d.UID == 0 {
			return errors.New("o servidor não informou o número do rascunho (UIDPLUS)")
		}
		m.Ref = refRascunho{p.id, d.UIDValidity, d.UID}.String()
		if err := c.apagarRef(ctx, s, antiga); err != nil {
			return err
		}
		return c.apagarVersoes(ctx, s, p, m.ID, d.UID)
	})
	c.Sincronizar()
	return err
}

func (c *Conta) apagarRef(ctx context.Context, s *sessaoIMAP, ref string) error {
	r, ok, err := c.abrirRef(ctx, s, ref)
	if err != nil || !ok {
		return err
	}
	if err := s.expurgar([]imap.UID{r.uid}); err != nil {
		return err
	}
	c.bdmu.Lock()
	defer c.bdmu.Unlock()
	_, err = c.g.BD.ExecContext(ctx, `DELETE c FROM copias c JOIN pastas p ON p.id = c.pasta_id WHERE p.conta_id = ? AND c.pasta_id = ? AND c.uid = ?`, c.ID, r.pasta, uint32(r.uid))
	return err
}

// apagarVersoes tira as versões anteriores do mesmo rascunho que ficaram para trás, como
// quando a rede cai antes de a interface saber o número da última gravação.
func (c *Conta) apagarVersoes(ctx context.Context, s *sessaoIMAP, p *pasta, id string, atual imap.UID) error {
	if _, err := s.selecionar(p.caminho); err != nil {
		return err
	}
	d, err := s.UIDSearch(&imap.SearchCriteria{Header: []imap.SearchCriteriaHeaderField{{Key: "Message-ID", Value: "<" + id + ">"}}}, nil).Wait()
	if err != nil {
		return fmt.Errorf("procurando versões do rascunho: %w", err)
	}
	velhas := slices.DeleteFunc(d.AllUIDs(), func(u imap.UID) bool { return u >= atual })
	if len(velhas) == 0 {
		return nil
	}
	return s.expurgar(velhas)
}

// Descartar apaga o rascunho.
func (c *Conta) Descartar(ctx context.Context, ref string) error {
	c.rascunhomu.Lock()
	defer c.rascunhomu.Unlock()
	err := c.escrita.usar(ctx, func(s *sessaoIMAP) error { return c.apagarRef(ctx, s, ref) })
	c.mudou()
	c.Sincronizar()
	return err
}

// --- Começar uma mensagem -----------------------------------------------------

// Inicio é o que a interface precisa para abrir a janela de escrever.
type Inicio struct {
	Composicao
	CIDs map[string]string `json:"cids"` // imagens do corpo original: cid → anexo
}

func semEu(ps []Pessoa, eu []string, ja ...[]Pessoa) []Pessoa {
	r := []Pessoa{}
	for _, p := range ps {
		tem := func(l []Pessoa) bool {
			return slices.ContainsFunc(l, func(x Pessoa) bool { return strings.EqualFold(x.Email, p.Email) })
		}
		if p.Email == "" || slices.Contains(eu, strings.ToLower(p.Email)) || tem(r) || slices.ContainsFunc(ja, tem) {
			continue
		}
		r = append(r, p)
	}
	return r
}

func (k *Corpo) pessoas(campo string) []Pessoa {
	h := gomail.Header{Header: k.cab}
	as, _ := h.AddressList(campo)
	r := []Pessoa{}
	for _, a := range as {
		r = append(r, Pessoa{limpar(a.Name, 250), strings.ToLower(limpar(a.Address, 320))})
	}
	return r
}

func (k *Corpo) ids(campo string) []string {
	r := []string{}
	for _, m := range reID.FindAllStringSubmatch(k.cab.Get(campo), 200) {
		r = append(r, m[1])
	}
	return r
}

// comPrefixo põe "Re: " ou "Enc: " só se ainda não houver.
func comPrefixo(assunto, p string, outros ...string) string {
	a := strings.ToLower(strings.TrimSpace(assunto))
	for _, o := range append(outros, p) {
		if strings.HasPrefix(a, strings.ToLower(o)) {
			return assunto
		}
	}
	return strings.TrimSpace(p + " " + assunto)
}

// Comecar prepara a resposta, o encaminhamento ou a reabertura de um rascunho.
func (c *Conta) Comecar(ctx context.Context, modo string, id int64) (*Inicio, error) {
	k, err := c.Corpo(ctx, id)
	if err != nil {
		return nil, err
	}
	i := &Inicio{Composicao: Composicao{Para: []Pessoa{}, Cc: []Pessoa{}, Cco: []Pessoa{}, Referencias: []string{}}}
	if i.Anexos, i.CIDs, err = c.importar(k, modo == "encaminhar" || modo == "rascunho"); err != nil {
		return nil, err
	}
	h := gomail.Header{Header: k.cab}
	assunto, _ := h.Subject()
	assunto = limpar(assunto, 900)
	de, para, cc := k.pessoas("From"), k.pessoas("To"), k.pessoas("Cc")
	eu := c.Enderecos(ctx)
	switch modo {
	case "rascunho":
		var pasta int64
		var val, uid uint32
		err := c.g.BD.QueryRowContext(ctx, `SELECT p.id, p.uidvalidity, c.uid FROM copias c JOIN pastas p ON p.id = c.pasta_id WHERE p.conta_id = ? AND c.mensagem_id = ? AND p.papel = 'rascunhos' ORDER BY c.uid DESC LIMIT 1`,
			c.ID, id).Scan(&pasta, &val, &uid)
		if err != nil {
			return nil, ErrPedido("este rascunho não existe mais")
		}
		i.Ref, i.ID, i.Assunto = refRascunho{pasta, val, imap.UID(uid)}.String(), k.MessageID, assunto
		i.Para, i.Cc, i.Cco = para, cc, k.pessoas("Bcc")
		if len(de) > 0 && slices.Contains(eu, de[0].Email) {
			i.De = de[0].Email
		}
		i.HTML, i.Simples = k.HTML, k.HTML == ""
		i.Texto = strings.TrimSuffix(strings.ReplaceAll(k.Texto, "\r\n", "\n"), "\n")
		i.Referencias = k.ids("References")
		if r := k.ids("In-Reply-To"); len(r) > 0 {
			i.RespostaA = r[0]
		}
		if r := k.ids("X-Forwarded-Message-Id"); len(r) > 0 {
			i.Encaminha = r[0]
		}
		return i, nil
	case "responder", "responder-todos":
		quem := k.pessoas("Reply-To")
		if len(quem) == 0 {
			quem = de
		}
		if i.Para = semEu(quem, eu); len(i.Para) == 0 { // responder a uma enviada continua com quem recebeu
			if i.Para = semEu(para, eu); len(i.Para) == 0 {
				i.Para = quem
			}
		}
		if modo == "responder-todos" {
			i.Para = append(i.Para, semEu(para, eu, i.Para)...)
			i.Cc = semEu(cc, eu, i.Para)
		}
		i.Assunto = comPrefixo(assunto, "Re:", "RES:")
		i.RespostaA = k.MessageID
	case "encaminhar":
		i.Assunto = comPrefixo(assunto, "Enc:", "Fwd:", "Fw:")
		i.Encaminha = k.MessageID
	default:
		return nil, ErrPedido("modo desconhecido")
	}
	i.Origem = id
	i.De = c.remetenteDaResposta(ctx, k)
	i.Referencias = k.ids("References")
	if len(i.Referencias) == 0 {
		i.Referencias = k.ids("In-Reply-To")
	}
	if k.MessageID != "" {
		i.Referencias = append(i.Referencias, k.MessageID)
	}
	return i, nil
}

// --- Envio --------------------------------------------------------------------

type envio struct {
	m     Composicao
	timer *time.Timer
}

// Enviar guarda a mensagem como rascunho e a envia depois da espera, para dar tempo de
// desfazer. Se o Hmail cair no meio, ela continua nos rascunhos e a pessoa é avisada.
func (c *Conta) Enviar(ctx context.Context, m *Composicao, espera time.Duration) (string, error) {
	if err := c.arrumar(ctx, m, true); err != nil {
		return "", err
	}
	if err := c.Salvar(ctx, m); err != nil {
		return "", err
	}
	id := aleatorio()
	if _, err := c.g.BD.ExecContext(ctx, `INSERT INTO envios (id, conta_id, ref, assunto) VALUES (?,?,?,?)`, id, c.ID, m.Ref, limpar(m.Assunto, 300)); err != nil {
		return "", err
	}
	e := &envio{m: *m}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.envios == nil {
		c.envios = map[string]*envio{}
	}
	c.envios[id] = e
	e.timer = time.AfterFunc(espera, func() { c.despachar(id) })
	return id, nil
}

// Cancelar desfaz o envio, se ainda der tempo. A mensagem fica nos rascunhos.
func (c *Conta) Cancelar(ctx context.Context, id string) error {
	c.mu.Lock()
	e := c.envios[id]
	if e == nil || !e.timer.Stop() {
		c.mu.Unlock()
		return ErrPedido("a mensagem já foi enviada")
	}
	delete(c.envios, id)
	c.mu.Unlock()
	return c.FalhaVista(ctx, id)
}

// enviarPendentes manda na hora o que esperava o fim do prazo de desfazer.
func (c *Conta) enviarPendentes() {
	c.mu.Lock()
	var ids []string
	for id, e := range c.envios {
		if e.timer.Stop() {
			ids = append(ids, id)
		}
	}
	c.mu.Unlock()
	for _, id := range ids {
		c.despachar(id)
	}
}

func (c *Conta) despachar(id string) {
	c.mu.Lock()
	e := c.envios[id]
	c.mu.Unlock()
	if e == nil {
		return
	}
	ctx, cancela := context.WithTimeout(context.Background(), 6*time.Minute)
	defer cancela()
	err := c.entregar(ctx, &e.m)
	if err != nil {
		texto := "o servidor de envio não respondeu"
		var ep ErrPedido
		if errors.As(err, &ep) {
			texto = ep.Error()
		}
		c.log.Warn("mensagem não enviada", "erro", err)
		if _, err := c.g.BD.ExecContext(ctx, `UPDATE envios SET pendente = FALSE, erro = ? WHERE id = ?`, limpar(texto, 500), id); err != nil {
			c.log.Error("registrando a falha de envio", "erro", err)
		}
	} else if err := c.FalhaVista(ctx, id); err != nil {
		c.log.Error("dando baixa no envio", "erro", err)
	}
	c.mu.Lock()
	delete(c.envios, id)
	c.mu.Unlock()
	if err != nil {
		c.avisar(Evento{Tipo: "falha-envio"})
	} else {
		c.avisar(Evento{Tipo: "enviada", Envio: id})
	}
	c.mudou()
	c.Sincronizar()
}

func (c *Conta) entregar(ctx context.Context, m *Composicao) error {
	data, nome, ler := time.Now(), c.nomeDe(ctx, m.De), c.leitorDeAnexos(ctx, m.Ref)
	msg, err := c.montar(m, nome, data, false, ler)
	if err != nil {
		return err
	}
	copia, err := c.montar(m, nome, data, true, ler)
	if err != nil {
		return err
	}
	var para []string
	for _, g := range m.grupos() {
		for _, p := range *g {
			if !slices.Contains(para, p.Email) {
				para = append(para, p.Email)
			}
		}
	}
	return c.despacharPronta(ctx, m, slices.Concat(m.Para, m.Cc, m.Cco), para, msg, copia)
}

// despacharPronta entrega a mensagem, guarda a cópia em Enviados e apaga a de origem.
func (c *Conta) despacharPronta(ctx context.Context, m *Composicao, gente []Pessoa, para []string, msg, copia []byte) error {
	de := m.De
	if de == "" {
		de = c.Email
	}
	if err := c.g.SMTP().Enviar(c.Email, c.senha, de, para, msg); err != nil {
		return err
	}
	// Daqui em diante a mensagem já saiu: nada pode virar "não enviada", senão a pessoa mandaria de novo.
	guardar := func() error {
		c.rascunhomu.Lock()
		defer c.rascunhomu.Unlock()
		return c.escrita.usar(ctx, func(s *sessaoIMAP) error {
			p, err := c.pastaDe(ctx, s, Enviados, "Sent")
			if err != nil {
				return err
			}
			if _, err := s.anexar(p.caminho, copia, imap.FlagSeen); err != nil {
				return err
			}
			return c.apagarRef(ctx, s, m.Ref)
		})
	}
	if err := guardar(); err != nil {
		time.Sleep(2 * time.Second)
		if err = guardar(); err != nil {
			c.log.Error("mensagem enviada, mas a cópia não foi guardada em Enviados", "erro", err)
		}
	}
	c.marcarOrigem(ctx, m)
	c.lembrarContatos(ctx, gente)
	return nil
}

// marcarOrigem põe na mensagem original o sinal de respondida ou encaminhada: é a seta da
// lista, que o Outlook e o celular também mostram.
func (c *Conta) marcarOrigem(ctx context.Context, m *Composicao) {
	sinal, mid, r := imap.FlagAnswered, m.RespostaA, respostas{respondida: true}
	if m.Encaminha != "" {
		sinal, mid, r = imap.FlagForwarded, m.Encaminha, respostas{encaminhada: true}
	}
	if m.Origem == 0 || mid == "" {
		return
	}
	if k, err := c.Corpo(ctx, m.Origem); err != nil || k.MessageID != mid {
		return
	}
	err := c.uso.usar(ctx, func(s *sessaoIMAP) error {
		o := &operacao{c: c, ctx: ctx, s: s, pastas: map[int64]*pasta{}}
		ps, err := c.lerPastas(ctx)
		if err != nil {
			return err
		}
		for _, p := range ps {
			o.pastas[p.id] = p
		}
		alvos, err := o.carregar([]int64{m.Origem}, true)
		if err != nil {
			return err
		}
		for p, us := range porPasta(alvos, func(*alvo, copiaDe) bool { return true }) {
			if err := s.abrirPasta(p.caminho); err != nil {
				return err
			}
			if err := s.marcar(chaves(us), sinal, true); err != nil {
				return err
			}
		}
		c.bdmu.Lock()
		defer c.bdmu.Unlock()
		_, err = c.gravarRespostas(ctx, c.g.BD, map[int64]respostas{m.Origem: r})
		return err
	})
	if err != nil {
		c.log.Warn("marcando a original como respondida", "erro", err)
	}
}

// Falha é uma mensagem que não saiu; fica registrada até a pessoa ver.
type Falha struct {
	ID         string `json:"id"`
	Assunto    string `json:"assunto"`
	Erro       string `json:"erro"`
	Mensagem   int64  `json:"mensagem"`   // o rascunho, se ainda existir
	Programada bool   `json:"programada"` // ainda está na pasta dos programados
}

func (c *Conta) Falhas(ctx context.Context) ([]Falha, error) {
	rs, err := c.g.BD.QueryContext(ctx, `SELECT f.id, f.assunto, f.erro, COALESCE(c.mensagem_id, 0), COALESCE((SELECT papel = 'programados' FROM pastas WHERE id = c.pasta_id), FALSE) FROM envios f
		LEFT JOIN copias c ON CONCAT(c.pasta_id, '-', (SELECT uidvalidity FROM pastas WHERE id = c.pasta_id), '-', c.uid) = f.ref AND c.pasta_id = SUBSTRING_INDEX(f.ref, '-', 1)
		WHERE f.conta_id = ? AND NOT f.pendente ORDER BY f.criada_em`, c.ID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	r := []Falha{}
	for rs.Next() {
		var f Falha
		if err := rs.Scan(&f.ID, &f.Assunto, &f.Erro, &f.Mensagem, &f.Programada); err != nil {
			return nil, err
		}
		r = append(r, f)
	}
	return r, rs.Err()
}

func (c *Conta) FalhaVista(ctx context.Context, id string) error {
	_, err := c.g.BD.ExecContext(ctx, `DELETE FROM envios WHERE conta_id = ? AND id = ?`, c.ID, id)
	return err
}

// Interrompidos transforma em aviso os envios que estavam em andamento quando o Hmail parou.
func (g *Gerente) Interrompidos(ctx context.Context) error {
	_, err := g.BD.ExecContext(ctx, `UPDATE envios SET pendente = FALSE, erro = 'o Hmail foi reiniciado durante o envio. Veja em Enviados se ela saiu antes de mandar de novo', senha = NULL WHERE pendente AND (quando IS NULL OR iniciado)`)
	return err
}

// Localizar acha a conversa (ou, com individual, a mensagem enviada) de um Message-ID; 0 se
// ela ainda não entrou no índice.
func (c *Conta) Localizar(ctx context.Context, messageID string, individual bool) (id int64, err error) {
	r := resumosDaConversa(&imap.Envelope{MessageID: messageID}, nil)
	if len(r) == 0 {
		return 0, nil
	}
	q := `SELECT r.conversa_id FROM referencias r JOIN copias c ON c.conversa_id = r.conversa_id JOIN pastas p ON p.id = c.pasta_id WHERE r.conta_id = ? AND r.resumo = ? AND p.papel = 'enviados' LIMIT 1`
	if individual {
		q = `SELECT m.id FROM referencias r JOIN mensagens m ON m.conta_id = r.conta_id AND m.conversa_id = r.conversa_id JOIN copias c ON c.mensagem_id = m.id JOIN pastas p ON p.id = c.pasta_id
			WHERE r.conta_id = ? AND r.resumo = ? AND p.papel = 'enviados' ORDER BY m.recebida DESC, m.id DESC LIMIT 1`
	}
	if err = c.g.BD.QueryRowContext(ctx, q, c.ID, r[0][:]).Scan(&id); errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return
}
