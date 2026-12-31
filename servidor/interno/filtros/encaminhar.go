package filtros

import (
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"

	"go.guido-berhoerster.org/managesieve"
)

const marcaEncaminha = "# hmail-encaminha: "

// Encaminhamento manda uma cópia de tudo o que chega para outro endereço. Fica no script, como os
// filtros: o que está escrito lá é o que vale.
type Encaminhamento struct {
	Para    string    `json:"para"`
	Copia   string    `json:"copia"` // o que fazer com a que fica: manter | lida | arquivar | excluir
	SemSpam bool      `json:"semSpam"`
	Desde   time.Time `json:"desde"`
}

// Encaminhamentos é tudo o que sai da caixa: o encaminhamento geral, os dos filtros e os que outro
// programa (o SOGo, por exemplo) faz no próprio script.
type Encaminhamentos struct {
	Geral   *Encaminhamento
	Filtros []string
	Outros  []string
}

var destinosDaCopia = []string{"manter", "lida", "arquivar", "excluir"}

// antes é o que decide o encaminhamento, depois que os filtros já disseram o que é spam.
func (x *Encaminhamento) antes() (string, error) {
	j, err := json.Marshal(x)
	if err != nil {
		return "", err
	}
	teste := "true"
	if x.SemSpam {
		teste = `string "${aplicar}" "1"`
	}
	return fmt.Sprintf("\n%s%s\nif %s { redirect :copy %s; }\n", marcaEncaminha, j, teste, texto(x.Para)), nil
}

// copia cuida da mensagem que fica. O spam segue sempre para o Spam.
func (x *Encaminhamento) copia() string {
	switch x.Copia {
	case "lida":
		return "  addflag \"\\\\Seen\";\n"
	case "arquivar", "excluir":
		return "  set \"" + x.Copia + "\" \"1\";\n"
	}
	return ""
}

func lerEncaminhamento(txt string) (*Encaminhamento, error) {
	for l := range strings.Lines(txt) {
		if j, ok := strings.CutPrefix(l, marcaEncaminha); ok {
			var x Encaminhamento
			if err := json.Unmarshal([]byte(j), &x); err != nil {
				return nil, fmt.Errorf("script de filtros ilegível: %w", err)
			}
			return &x, nil
		}
	}
	return nil, nil
}

var reRedirect = regexp.MustCompile(`(?im)^[^#\n]*?\bredirect\s+(?::[a-z]+\s+)*"([^"\\\s]+@[^"\\\s]+)"`)

func desviosDe(txt string) (r []string) {
	for _, m := range reRedirect.FindAllStringSubmatch(txt, -1) {
		if e := strings.ToLower(m[1]); !slices.Contains(r, e) {
			r = append(r, e)
		}
	}
	return
}

// LerEncaminhamentos diz para onde saem cópias desta caixa.
func (s *Servico) LerEncaminhamentos(email, senha string) (r Encaminhamentos, err error) {
	err = s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err != nil {
			return err
		}
		r.Geral = e.encaminha
		for _, f := range e.filtros {
			if x := f.Acoes.Encaminhar; x != "" && !slices.Contains(r.Filtros, x) {
				r.Filtros = append(r.Filtros, x)
			}
		}
		if e.inclui == "" {
			return nil
		}
		nomes, _, err := c.ListScripts()
		if err != nil || !slices.Contains(nomes, e.inclui) {
			return err
		}
		txt, err := c.GetScript(e.inclui)
		r.Outros = desviosDe(txt)
		return err
	})
	return
}

// Encaminhar liga, muda ou, com nil, desliga o encaminhamento de tudo o que chega. Quem chama já
// conferiu que o endereço foi confirmado.
func (s *Servico) Encaminhar(email, senha string, x *Encaminhamento) error {
	if x != nil {
		if !slices.Contains(destinosDaCopia, x.Copia) {
			return ErrPedido("opção desconhecida")
		}
		if err := conferirDestino(&x.Para, email); err != nil {
			return err
		}
	}
	return s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err != nil || x == nil && e.encaminha == nil {
			return err
		}
		e.encaminha = x
		return gravarEstado(c, e, email)
	})
}
