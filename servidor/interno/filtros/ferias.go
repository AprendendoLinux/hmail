package filtros

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/mail"
	"slices"
	"strings"
	"time"

	"go.guido-berhoerster.org/managesieve"

	"hmail/interno/correio"
)

const (
	marcaFerias    = "# hmail-ferias: "
	marcaFeriasFim = "# hmail-ferias-fim\n"
	maxFerias      = 700 << 10 // o mailcow aceita scripts de até 1 MB
)

// Ausencia é a resposta automática, pronta para virar script.
type Ausencia struct {
	Ferias    correio.Ferias
	Nome      string
	Enderecos []string // os da pessoa: só responde a quem escreveu para um deles
	Contatos  []string // com SoContatos, os únicos que recebem a resposta
	Corpo     func() ([]byte, error)
}

// prazo devolve o primeiro instante e o instante seguinte ao último dia, no fuso da pessoa.
func prazo(f correio.Ferias) (de, ate time.Time, err error) {
	l, e := time.LoadLocation(f.Fuso)
	if e != nil || f.Fuso == "" || f.Fuso == "Local" {
		l = time.UTC
	}
	if de, err = time.ParseInLocation(time.DateOnly, f.Inicio, l); err != nil {
		return de, ate, ErrPedido("informe o primeiro dia")
	}
	if f.Fim != "" {
		if ate, err = time.ParseInLocation(time.DateOnly, f.Fim, l); err != nil {
			return de, ate, ErrPedido("o último dia é inválido")
		}
		if ate.Before(de) {
			return de, ate, ErrPedido("o último dia vem antes do primeiro")
		}
		ate = ate.AddDate(0, 0, 1)
	}
	return de, ate, nil
}

// ConferirFerias recusa datas que não fazem sentido, antes de ligar a resposta automática.
func ConferirFerias(f correio.Ferias, agora time.Time) error {
	_, ate, err := prazo(f)
	if err == nil && !ate.IsZero() && !agora.Before(ate) {
		err = ErrPedido("o último dia já passou")
	}
	return err
}

// Vencida diz se o último dia já passou.
func Vencida(f correio.Ferias, agora time.Time) bool {
	_, ate, err := prazo(f)
	return err != nil || !ate.IsZero() && !agora.Before(ate)
}

func (a Ausencia) marca() string {
	j, _ := json.Marshal([]any{a.Ferias, a.Nome, a.Enderecos, a.Contatos})
	s := sha256.Sum256(j)
	return hex.EncodeToString(s[:12])
}

func lista(vs []string) string {
	r := make([]string, len(vs))
	for i, v := range vs {
		r[i] = texto(v)
	}
	return "[" + strings.Join(r, ", ") + "]"
}

func (a Ausencia) bloco() (string, error) {
	de, ate, err := prazo(a.Ferias)
	if err != nil {
		return "", err
	}
	corpo, err := a.Corpo()
	if err != nil {
		return "", err
	}
	const data = "2006-01-02T15:04:05" // comparada como texto, em UTC
	testes := []string{`string "${aplicar}" "1"`, fmt.Sprintf(`currentdate :zone "+0000" :value "ge" "iso8601" %q`, de.UTC().Format(data))}
	if !ate.IsZero() {
		testes = append(testes, fmt.Sprintf(`currentdate :zone "+0000" :value "lt" "iso8601" %q`, ate.UTC().Format(data)))
	}
	if a.Ferias.SoContatos {
		if len(a.Contatos) == 0 {
			testes = append(testes, "false")
		} else {
			testes = append(testes, `address :is "From" `+lista(a.Contatos))
		}
	}
	assunto := `"Re: ${assunto}"`
	if s := strings.TrimSpace(a.Ferias.Assunto); s != "" {
		assunto = strings.TrimSuffix(texto(s), `"`) + ` Re: ${assunto}"`
	}
	var b strings.Builder
	fmt.Fprintf(&b, "\n%s%s\nif allof(%s) {\n", marcaFerias, a.marca(), strings.Join(testes, ",\n  "))
	b.WriteString("  if header :matches \"Subject\" \"Re: *\" { set \"assunto\" \"${1}\"; }\n  elsif header :matches \"Subject\" \"*\" { set \"assunto\" \"${1}\"; }\n")
	remetente := (&mail.Address{Name: a.Nome, Address: a.Enderecos[0]}).String()
	fmt.Fprintf(&b, "  vacation :days 4 :addresses %s :subject %s :from %s :mime \"%s\";\n  set \"respondida\" \"1\";\n}\n%s",
		lista(a.Enderecos), assunto, texto(remetente), strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(string(corpo)), marcaFeriasFim)
	if b.Len() > maxFerias {
		return "", ErrPedido("a mensagem está grande demais; use imagens menores")
	}
	return b.String(), nil
}

func lerBloco(txt string) string {
	i := strings.Index(txt, "\n"+marcaFerias)
	if i < 0 {
		return ""
	}
	n := strings.Index(txt[i:], marcaFeriasFim)
	if n < 0 {
		return ""
	}
	return txt[i : i+n+len(marcaFeriasFim)]
}

// Ausentar liga, atualiza ou desliga a resposta automática. O script só é gravado se algo mudou.
func (s *Servico) Ausentar(email, senha string, a Ausencia) error {
	ativa := a.Ferias.Ativa && !Vencida(a.Ferias, time.Now())
	slices.Sort(a.Contatos)
	a.Contatos = slices.Compact(a.Contatos)
	return s.usar(email, senha, func(c *managesieve.Client) error {
		e, err := lerEstado(c)
		if err != nil {
			return err
		}
		switch {
		case !ativa && e.ferias == "", ativa && e.ativo && strings.HasPrefix(e.ferias, "\n"+marcaFerias+a.marca()+"\n"):
			return nil
		case !ativa:
			e.ferias = ""
		default:
			if e.ferias, err = a.bloco(); err != nil {
				return err
			}
		}
		return gravarEstado(c, e, email)
	})
}
