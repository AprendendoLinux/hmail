package correio

import (
	"cmp"
	"context"
	"encoding/json"
	"regexp"
	"slices"
	"strings"

	"hmail/interno/banco"
	"hmail/interno/lingua"
)

type Assinatura struct {
	ID   string `json:"id"`
	Nome string `json:"nome"`
	HTML string `json:"html"`
}

// Preferencias são as escolhas da pessoa; valem em qualquer computador.
type Preferencias struct {
	Agrupar            bool              `json:"agrupar"`
	Nome               string            `json:"nome"`           // como aparece para quem recebe
	Desfazer           int               `json:"desfazer"`       // segundos para desfazer o envio
	ResponderTodos     bool              `json:"responderTodos"` // resposta padrão
	Simples            bool              `json:"simples"`        // escrever sem formatação
	Cheia              bool              `json:"cheia"`          // janela de escrever em tela cheia
	Assinaturas        []Assinatura      `json:"assinaturas"`
	AssinaturaNova     string            `json:"assinaturaNova"`
	AssinaturaResposta string            `json:"assinaturaResposta"`
	Tema               string            `json:"tema"` // claro | escuro | auto; com um fundo, a cor atrás do texto
	Visual             Visual            `json:"visual"`
	Densidade          string            `json:"densidade"` // padrao | normal | compacta
	Leitura            string            `json:"leitura"`   // painel de leitura: sem | direita | abaixo
	Caixa              CaixaEntrada      `json:"caixa"`
	Atalhos            bool              `json:"atalhos"` // atalhos de teclado
	Imagens            bool              `json:"imagens"` // sempre exibir as imagens de fora
	Remetentes         []Pessoa          `json:"remetentes"`
	RemetentePadrao    string            `json:"remetentePadrao"`  // vazio é o da própria conta
	ResponderDoMesmo   bool              `json:"responderDoMesmo"` // com o endereço que recebeu
	Idioma             string            `json:"idioma"`           // pt-BR | en | de; vazio acompanha o navegador
	Pagina             int               `json:"pagina"`           // conversas por página
	EnviarArquivar     bool              `json:"enviarArquivar"`   // o botão "Enviar e arquivar" nas respostas
	MarcarLida         int               `json:"marcarLida"`       // no painel de leitura: segundos até a conversa contar como lida; -1 é nunca
	BotoesTexto        bool              `json:"botoesTexto"`      // a barra de ações com palavras, em vez de ícones
	GuardarContatos    bool              `json:"guardarContatos"`  // quem recebe uma mensagem entra em Outros contatos
	Ferias             Ferias            `json:"ferias"`
	Lista              map[string]string `json:"lista"` // itens do menu lateral: mostrar | ocultar | naolidas
	Agenda             AgendaPref        `json:"agenda"`
	Notas              NotasPref         `json:"notas"`
}

// NotasPref são as opções das notas.
type NotasPref struct {
	NovosNoFim   bool `json:"novosNoFim"`   // um item novo entra no fim da lista
	FeitosNoFim  bool `json:"feitosNoFim"`  // os itens marcados descem
	Compartilhar bool `json:"compartilhar"` // aceita notas de outras pessoas
	EmLista      bool `json:"emLista"`      // uma nota por linha, em vez de grade
}

// AgendaPref é o jeito de ver a agenda. Os eventos ficam no mailcow.
type AgendaPref struct {
	Visao        string            `json:"visao"`        // dia | 4dias | semana | mes | ano | lista
	Semana       int               `json:"semana"`       // o primeiro dia dela: 0 domingo, 1 segunda, 6 sábado
	FimDeSemana  bool              `json:"fimDeSemana"`  // sábado e domingo aparecem
	Recusados    bool              `json:"recusados"`    // os convites que a pessoa recusou aparecem
	Duracao      int               `json:"duracao"`      // minutos de um evento novo
	Lembretes    []LembretePadrao  `json:"lembretes"`    // de um evento novo
	LembretesDia []LembretePadrao  `json:"lembretesDia"` // de um evento novo de dia inteiro
	Ocultas      []string          `json:"ocultas"`      // as agendas desmarcadas
	Listas       []string          `json:"listas"`       // a ordem das listas de tarefas; as outras vêm depois
	Cores        map[string]string `json:"cores"`        // das agendas que não guardam a cor no mailcow
	Convites     string            `json:"convites"`     // entram na agenda sozinhos: todos | conhecidos | nunca
}

type LembretePadrao struct {
	Tipo    string `json:"tipo"`
	Minutos int    `json:"minutos"`
}

var reCorHex = regexp.MustCompile(`^#[0-9a-f]{6}$`)

// agendaPadrao começa a semana no domingo; em alemão, na segunda-feira.
func agendaPadrao(l lingua.Lingua) AgendaPref {
	semana := 0
	if l == lingua.DE {
		semana = 1
	}
	return AgendaPref{Visao: "semana", Semana: semana, FimDeSemana: true, Recusados: true, Duracao: 60, Lembretes: []LembretePadrao{{"aviso", 30}}, LembretesDia: []LembretePadrao{}, Ocultas: []string{}, Listas: []string{}, Cores: map[string]string{}, Convites: "conhecidos"}
}

func (a AgendaPref) conferir() error {
	ok := slices.Contains([]string{"dia", "4dias", "semana", "mes", "ano", "lista"}, a.Visao) && slices.Contains([]int{0, 1, 6}, a.Semana) && slices.Contains([]int{15, 30, 45, 60, 90, 120}, a.Duracao) &&
		slices.Contains([]string{"todos", "conhecidos", "nunca"}, a.Convites) && len(a.Lembretes) <= 5 && len(a.LembretesDia) <= 5 && len(a.Ocultas) <= 300 && len(a.Listas) <= 300 && len(a.Cores) <= 300
	for _, l := range slices.Concat(a.Lembretes, a.LembretesDia) {
		ok = ok && (l.Tipo == "aviso" || l.Tipo == "email") && l.Minutos >= -1440 && l.Minutos <= 40320
	}
	for _, o := range slices.Concat(a.Ocultas, a.Listas) {
		ok = ok && len(o) <= 300
	}
	for k, v := range a.Cores {
		ok = ok && len(k) <= 300 && reCorHex.MatchString(v)
	}
	if !ok {
		return ErrPedido("opção desconhecida")
	}
	return nil
}

// listaPadrao é o menu lateral de quem ainda não escolheu; o que está oculto fica em "Mais".
func listaPadrao() map[string]string {
	return map[string]string{"estrela": "mostrar", "importante": "ocultar", Enviados: "mostrar", Programados: "naolidas", Rascunhos: "mostrar", "todos": "ocultar", Spam: "ocultar", Lixeira: "ocultar"}
}

// Ferias é a resposta automática. Quem responde é o próprio mailcow, na entrega.
type Ferias struct {
	Ativa      bool   `json:"ativa"`
	Inicio     string `json:"inicio"` // AAAA-MM-DD, no fuso da pessoa
	Fim        string `json:"fim"`    // o último dia; vazio é sem fim
	Assunto    string `json:"assunto"`
	HTML       string `json:"html"`
	Texto      string `json:"texto"`
	Simples    bool   `json:"simples"`
	SoContatos bool   `json:"soContatos"`
	Fuso       string `json:"fuso"`
}

// Visual é o que fica por trás de tudo: um tema do Hmail ou uma foto da pessoa.
type Visual struct {
	Fundo    string `json:"fundo"`    // vazio, o nome de um tema ou "foto:VERSAO"
	Vinheta  int    `json:"vinheta"`  // cantos escurecidos, de 0 a 100
	Desfoque int    `json:"desfoque"` // de 0 a 100
}

var fundoValido = regexp.MustCompile(`^(|[a-z][a-z-]{1,30}|foto:[0-9a-f]{12})$`)

func (c *Conta) Preferencias(ctx context.Context) (Preferencias, error) {
	return c.g.PreferenciasDe(ctx, c.ID)
}

// PreferenciasDe serve também quando a pessoa não está com o Hmail aberto.
func (g *Gerente) PreferenciasDe(ctx context.Context, conta int64) (Preferencias, error) {
	p := Preferencias{Desfazer: 5, Assinaturas: []Assinatura{}, Tema: "claro", Densidade: "padrao", Leitura: "sem", Caixa: caixaPadrao(), Remetentes: []Pessoa{}, ResponderDoMesmo: true,
		Pagina: 50, MarcarLida: 3, GuardarContatos: true, Lista: listaPadrao(), Agenda: agendaPadrao(lingua.Do(ctx)), Notas: NotasPref{NovosNoFim: true, FeitosNoFim: true, Compartilhar: true}}
	var j []byte
	var agrupar bool
	var nome string
	if err := g.BD.QueryRowContext(ctx, `SELECT agrupar, nome, preferencias FROM contas WHERE id = ?`, conta).Scan(&agrupar, &nome, &j); err != nil {
		return p, err
	}
	if len(j) > 0 {
		if err := json.Unmarshal(j, &p); err != nil {
			return p, err
		}
	}
	p.Agrupar, p.Nome = agrupar, nome
	return p, nil
}

func (c *Conta) GravarPreferencias(ctx context.Context, p Preferencias) error {
	p.Nome = limpar(p.Nome, 200)
	if !slices.Contains([]int{0, 5, 10, 20, 30}, p.Desfazer) {
		return ErrPedido("escolha 5, 10, 20 ou 30 segundos para desfazer o envio")
	}
	if !slices.Contains([]string{"claro", "escuro", "auto"}, p.Tema) {
		return ErrPedido("tema desconhecido")
	}
	if v := p.Visual; !fundoValido.MatchString(v.Fundo) || v.Vinheta < 0 || v.Vinheta > 100 || v.Desfoque < 0 || v.Desfoque > 100 {
		return ErrPedido("tema desconhecido")
	}
	if !slices.Contains([]string{"padrao", "normal", "compacta"}, p.Densidade) || !slices.Contains([]string{"sem", "direita", "abaixo"}, p.Leitura) {
		return ErrPedido("opção desconhecida")
	}
	if !slices.Contains([]string{"", "pt-BR", "en", "de"}, p.Idioma) || !slices.Contains([]int{10, 15, 20, 25, 50, 100}, p.Pagina) || !slices.Contains([]int{-1, 0, 1, 3, 20}, p.MarcarLida) {
		return ErrPedido("opção desconhecida")
	}
	padrao := listaPadrao()
	for k, v := range p.Lista {
		if padrao[k] == "" || !naLista[v] {
			return ErrPedido("opção desconhecida")
		}
	}
	if err := p.Caixa.conferir(); err != nil {
		return err
	}
	if err := p.Agenda.conferir(); err != nil {
		return err
	}
	for i := range p.Remetentes {
		p.Remetentes[i].Nome = limpar(p.Remetentes[i].Nome, 200)
	}
	if !slices.ContainsFunc(p.Remetentes, func(r Pessoa) bool { return r.Email == p.RemetentePadrao }) {
		p.RemetentePadrao = ""
	}
	if len(p.Assinaturas) > 20 {
		return ErrPedido("o limite é de 20 assinaturas")
	}
	for i := range p.Assinaturas {
		a := &p.Assinaturas[i]
		a.Nome = limpar(a.Nome, 100)
		if a.Nome == "" || a.ID == "" || len(a.ID) > 40 {
			return ErrPedido("dê um nome à assinatura")
		}
	}
	j, err := json.Marshal(p)
	if err != nil {
		return err
	}
	if len(j) > 4<<20 {
		return ErrPedido("as assinaturas estão grandes demais; use imagens menores")
	}
	if _, err := c.g.BD.ExecContext(ctx, `UPDATE contas SET agrupar = ?, nome = ?, preferencias = ? WHERE id = ?`, p.Agrupar, p.Nome, string(j), c.ID); err != nil {
		return err
	}
	c.lembrarEnderecos(p)
	c.avisar(Evento{Tipo: "preferencias"})
	return nil
}

// AvisarPerfil faz as outras janelas lerem de novo os dados da pessoa.
func (c *Conta) AvisarPerfil() { c.avisar(Evento{Tipo: "preferencias"}) }

// AvisarAgenda faz as outras janelas lerem a agenda de novo.
func (c *Conta) AvisarAgenda() { c.avisar(Evento{Tipo: "agenda"}) }

// AvisarAgendaDe conta às telas abertas da pessoa, se houver alguma, que a agenda mudou.
func (g *Gerente) AvisarAgendaDe(conta int64) { g.avisarDe(conta, "agenda") }

// AvisarNotasDe conta às telas abertas da pessoa, se houver alguma, que as notas mudaram.
func (g *Gerente) AvisarNotasDe(conta int64) { g.avisarDe(conta, "notas") }

func (g *Gerente) avisarDe(conta int64, tipo string) {
	g.mu.Lock()
	c := g.contas[conta]
	g.mu.Unlock()
	if c != nil {
		c.avisar(Evento{Tipo: tipo})
	}
}

func (c *Conta) Nome(ctx context.Context) (nome string) {
	c.g.BD.QueryRowContext(ctx, `SELECT nome FROM contas WHERE id = ?`, c.ID).Scan(&nome)
	return
}

// NomeInicial usa o nome cadastrado no mailcow enquanto a pessoa não escolhe outro.
func (c *Conta) NomeInicial(ctx context.Context, buscar func(context.Context) (string, error)) {
	if c.Nome(ctx) != "" {
		return
	}
	n, err := buscar(ctx)
	if err != nil {
		c.log.Warn("lendo o nome da pessoa", "erro", err)
		return
	}
	if n = limpar(n, 200); n != "" && n != c.Email {
		if _, err := c.g.BD.ExecContext(ctx, `UPDATE contas SET nome = ? WHERE id = ? AND nome = ''`, n, c.ID); err == nil {
			c.avisar(Evento{Tipo: "preferencias"})
		}
	}
}

// Pessoas são as sugestões para os destinatários: primeiro com quem a pessoa mais fala.
func (c *Conta) Pessoas(ctx context.Context, contatos []Pessoa) ([]Pessoa, error) {
	type ponto struct {
		p Pessoa
		n int
	}
	por := map[string]*ponto{}
	meus := c.Enderecos(ctx)
	somar := func(p Pessoa, n int, nomeCerto bool) {
		e := strings.ToLower(p.Email)
		if !enderecoValido(e) || slices.Contains(meus, e) {
			return
		}
		x := por[e]
		if x == nil {
			x = &ponto{p: Pessoa{p.Nome, e}}
			por[e] = x
		}
		if p.Nome != "" && (nomeCerto || x.p.Nome == "") {
			x.p.Nome = p.Nome
		}
		x.n += n
	}
	rs, err := c.g.BD.QueryContext(ctx, `SELECT de_nome, de_email, LEAST(COUNT(*), 5) FROM (SELECT de_nome, de_email FROM mensagens WHERE conta_id = ? AND lista = '' ORDER BY recebida DESC LIMIT 5000) m
		WHERE de_email NOT REGEXP 'no-?reply|nao-?responda|mailer-daemon' GROUP BY de_nome, de_email`, c.ID)
	if err != nil {
		return nil, err
	}
	for rs.Next() {
		var p Pessoa
		var n int
		if err := rs.Scan(&p.Nome, &p.Email, &n); err != nil {
			rs.Close()
			return nil, err
		}
		somar(p, n, false)
	}
	rs.Close()
	if rs, err = c.g.BD.QueryContext(ctx, `SELECT para, cc, cco FROM mensagens WHERE conta_id = ? AND de_email IN (`+banco.Marcas(len(meus), 0)+`) ORDER BY recebida DESC LIMIT 3000`, append([]any{c.ID}, banco.Args(meus)...)...); err != nil {
		return nil, err
	}
	for rs.Next() {
		var g [3][]byte
		if err := rs.Scan(&g[0], &g[1], &g[2]); err != nil {
			rs.Close()
			return nil, err
		}
		for _, j := range g {
			var ps []Pessoa
			json.Unmarshal(j, &ps)
			for _, p := range ps {
				somar(p, 10, false)
			}
		}
	}
	rs.Close()
	for _, p := range contatos {
		somar(p, 20, true)
	}
	ps := make([]*ponto, 0, len(por))
	for _, x := range por {
		ps = append(ps, x)
	}
	slices.SortFunc(ps, func(a, b *ponto) int {
		return cmp.Or(cmp.Compare(b.n, a.n), strings.Compare(a.p.Email, b.p.Email))
	})
	r := []Pessoa{}
	for _, x := range ps[:min(len(ps), 2000)] {
		r = append(r, x.p)
	}
	return r, nil
}
