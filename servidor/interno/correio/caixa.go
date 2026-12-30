package correio

import (
	"slices"
	"strconv"
	"strings"
)

// As seções em que a Caixa de entrada pode ser dividida; também vale "marcador:12".
const (
	SecaoNaoLidas            = "nao-lidas"
	SecaoEstrela             = "estrela"
	SecaoImportantes         = "importantes"
	SecaoImportantesNaoLidas = "importantes-nao-lidas"
)

type Secao struct {
	Tipo    string `json:"tipo"`
	Max     int    `json:"max"`
	Ocultar bool   `json:"ocultar"` // quando estiver vazia
}

// Painel é uma das "Várias Caixas de entrada": uma pesquisa com nome.
type Painel struct {
	Nome  string `json:"nome"`
	Busca string `json:"busca"`
}

// CaixaEntrada é como a pessoa escolheu ver a Caixa de entrada.
type CaixaEntrada struct {
	Tipo    string             `json:"tipo"`   // padrao | importantes | nao-lidas | estrela | prioritaria | varias
	Secoes  map[string][]Secao `json:"secoes"` // por tipo; o resto da caixa vem sempre depois
	Paineis []Painel           `json:"paineis"`
	Max     int                `json:"max"`   // linhas de cada painel
	Lugar   string             `json:"lugar"` // dos painéis: direita | acima | abaixo
}

func caixaPadrao() CaixaEntrada {
	return CaixaEntrada{Tipo: "padrao", Max: 10, Lugar: "direita",
		Secoes: map[string][]Secao{
			"importantes": {{SecaoImportantes, 25, false}},
			"nao-lidas":   {{SecaoNaoLidas, 25, false}},
			"estrela":     {{SecaoEstrela, 25, false}},
			"prioritaria": {{SecaoImportantesNaoLidas, 10, false}, {SecaoEstrela, 10, false}},
		},
		Paineis: []Painel{{"Com estrela", "está:com-estrela"}, {"Rascunhos", "em:rascunhos"}}}
}

func (x *CaixaEntrada) conferir() error {
	if !slices.Contains([]string{"padrao", "importantes", "nao-lidas", "estrela", "prioritaria", "varias"}, x.Tipo) {
		return ErrPedido("tipo de caixa de entrada desconhecido")
	}
	if !slices.Contains([]string{"direita", "acima", "abaixo"}, x.Lugar) || x.Max < 1 || x.Max > 50 {
		return ErrPedido("escolha de 1 a 50 linhas por painel")
	}
	padrao := caixaPadrao().Secoes
	for tipo, ss := range x.Secoes {
		limite := 1
		if tipo == "prioritaria" {
			limite = 3
		}
		if padrao[tipo] == nil || len(ss) > limite {
			return ErrPedido("seções demais")
		}
		vistas := map[string]bool{}
		for _, s := range ss {
			_, err := strconv.ParseInt(strings.TrimPrefix(s.Tipo, "marcador:"), 10, 64)
			marcador := strings.HasPrefix(s.Tipo, "marcador:") && err == nil
			if (!marcador && !slices.Contains([]string{SecaoNaoLidas, SecaoEstrela, SecaoImportantes, SecaoImportantesNaoLidas}, s.Tipo)) || vistas[s.Tipo] {
				return ErrPedido("cada seção só pode aparecer uma vez")
			}
			if tipo != "prioritaria" && s.Tipo != padrao[tipo][0].Tipo {
				return ErrPedido("seção desconhecida")
			}
			if !slices.Contains([]int{5, 10, 25, 50}, s.Max) {
				return ErrPedido("escolha 5, 10, 25 ou 50 itens")
			}
			vistas[s.Tipo] = true
		}
	}
	for tipo, ss := range padrao {
		if tipo != "prioritaria" && len(x.Secoes[tipo]) == 0 {
			x.Secoes[tipo] = ss
		}
	}
	if len(x.Paineis) > 5 {
		return ErrPedido("o limite é de 5 painéis")
	}
	for i := range x.Paineis {
		p := &x.Paineis[i]
		if p.Busca = limpar(p.Busca, 500); p.Busca == "" {
			return ErrPedido("escreva a pesquisa de cada painel")
		}
		p.Nome = limpar(p.Nome, 100)
	}
	return nil
}
