package filtros

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"hmail/interno/correio"
)

// Gravado pela tela do SOGo do mailcow.
const doSOGo = `require ["mailbox","fileinto","regex","body","imap4flags","reject","vacation"];
if anyof (header :contains "subject" "obra", address :is "from" "bruno@empresa-a.test") {
    fileinto :create "INBOX/Obras";
    stop;
}
if allof (not address :contains "to" "x\"y", size :over 500K, body :text :contains "contrato") {
    addflag "\\Seen";
    addflag "$label1";
    keep;
}
if anyof (address :contains "from" "spammer") {
    discard;
}
if anyof (header :is "subject" "nao") {
    reject text:
Não aceito; if true { stop; }
.
;
}
if allof ( not exists ["list-help", "list-id"], not header :comparator "i;ascii-casemap" :is "Precedence" ["list", "bulk"], not header :comparator "i;ascii-casemap" :matches "To" "Multiple recipients of*" ) { vacation :days 4 :addresses ["gil@empresa-a.test"] "Fora";
}
redirect "igor@empresa-a.test";
keep;
`

func resumo(rs []*Regra) string {
	var r []string
	for _, x := range rs {
		s := x.Tipo + "=" + x.Motivo
		if x.Pode {
			s = x.Tipo
			if x.Tipo == "filtro" {
				s += fmt.Sprintf("[%s]%+v", x.Busca, *x.Acoes)
			} else if x.Tipo == "encaminha" {
				s += "[" + strings.Join(x.Para, ",") + " " + x.Copia + "]"
			}
		}
		if len(x.Notas) > 0 {
			s += "!" + strings.Join(x.Notas, ",")
		}
		r = append(r, s)
	}
	return strings.Join(r, "\n")
}

func TestRegrasDoSOGo(t *testing.T) {
	com := func(a Acoes) string { return fmt.Sprintf("%+v", a) }
	obras, lixo := com(Acoes{Arquivar: true, Marcador: "Obras"}), com(Acoes{Excluir: true})
	tudo := Traducao{Email: "gil@empresa-a.test", Hoje: "2027-01-02", Confirmados: []string{"igor@empresa-a.test"}}
	f := func(teste, acoes string) string { return "if " + teste + " { " + acoes + " }\n" }
	a, b := f(`header :contains "subject" "a"`, `fileinto "Obras"; stop;`), f(`header :contains "subject" "b"`, `discard;`)
	recusa := f(`header :contains "subject" "c"`, `reject "x";`)
	for nome, x := range map[string]struct {
		script, quer string
		muda         func(*Traducao)
	}{
		"um stop antes do que fica segura tudo": {doSOGo, "filtro=parar\nfiltro=acao\nfiltro=parar\nfiltro=acao\nferias=parar\nencaminha=parar", nil},
		"o stop vira menos estas": {a + b + "redirect \"igor@empresa-a.test\";",
			"filtro[assunto:a]" + obras + "\nfiltro[assunto:b -assunto:a]" + lixo + "!lixeira\nencaminha[igor@empresa-a.test excluir]!todas", nil},
		"o que vem depois pode ficar":        {b + recusa, "filtro[assunto:b]" + lixo + "!lixeira\nfiltro=acao", nil},
		"em inglês":                          {f(`anyof(address :contains ["to","cc"] "a b", size :under 9000K)`, `redirect :copy "igor@empresa-a.test";`), `filtro[to:"a b" OR smaller:9000K]` + com(Acoes{Encaminhar: "igor@empresa-a.test"}), func(t *Traducao) { t.Lingua = "en" }},
		"em alemão":                          {f(`allof(not address :matches "from" "*@a.test", size :over 1M)`, `addflag "\\Flagged"; keep;`), `filtro[-von:@a.test größer:1M]` + com(Acoes{Estrela: true}), func(t *Traducao) { t.Lingua = "de" }},
		"E dentro de OU":                     {f(`anyof(allof(header :contains "subject" "a", header :contains "List-Id" "l"), address :is "from" "x@y.test")`, `fileinto "Archive";`), "filtro[(assunto:a lista:l) OR de:x@y.test]" + com(Acoes{Arquivar: true}), nil},
		"só protege dos outros":              {f(`address :is "from" "chefe@x.test"`, `keep; stop;`) + b, "filtro[de:chefe@x.test]" + com(Acoes{}) + "\nfiltro[assunto:b -de:chefe@x.test]" + lixo + "!lixeira", nil},
		"endereço sem confirmar":             {f(`header :contains "subject" "a"`, `redirect "fora@x.test";`) + `redirect "fora@x.test"; keep;`, "filtro=endereco\nencaminha=endereco", nil},
		"dois endereços":                     {`redirect "igor@empresa-a.test"; redirect "b@x.test"; keep;`, "encaminha=varios", nil},
		"para a própria caixa":               {`redirect "gil@empresa-a.test";`, "encaminha=especial", nil},
		"assunto igual não é contém":         {f(`header :is "subject" "nao"`, `discard;`), "filtro=condicao", nil},
		"mim é outra coisa no Hmail":         {f(`address :contains "from" "mim"`, `discard;`), "filtro=condicao", nil},
		"aspas e curingas":                   {f(`header :contains "subject" "x\"y"`, `discard;`) + f(`header :matches "subject" "a*b"`, `discard;`) + f(`header :regex "subject" "a"`, `discard;`), "filtro=condicao\nfiltro=condicao\nfiltro=condicao", nil},
		"texto que parece operador":          {f(`header :contains "subject" "de:x OR (y)"`, `discard;`), `filtro[assunto:"de:x OR (y)"]` + lixo + "!lixeira", nil},
		"uma cópia continua na entrada":      {f(`header :contains "subject" "a"`, `fileinto "Obras"; fileinto "INBOX";`), "filtro[assunto:a]" + com(Acoes{Marcador: "Obras"}), nil},
		"pasta que não é marcador":           {f(`header :contains "subject" "a"`, `fileinto "Sent";`), "filtro=acao", nil},
		"o manter cópia segurava na entrada": {b + "redirect \"igor@empresa-a.test\"; keep;", "filtro[assunto:b]" + lixo + "!copia\nencaminha[igor@empresa-a.test manter]", nil},
		"senão":                              {"if header :contains \"subject\" \"a\" { discard; } else { keep; }", "filtro=especial", nil},
		"férias vencidas não contam":         {`if currentdate :value "le" "date" "2027-01-01" { vacation "x"; }`, "", nil},
		"férias até hoje":                    {`if currentdate :value "le" "date" "2027-01-02" { vacation "x"; }`, "ferias", nil},
		"férias com horário":                 {`if date :value "ge" :zone "-0300" "date" "time" "08:00:00" { vacation "x"; }`, "ferias=horario", nil},
		"férias e descarte":                  {`if allof(true) { vacation "x"; discard; }`, "ferias=especial", nil},
		"férias com outra regra":             {`if header :contains "subject" "a" { vacation "x"; }`, "ferias=especial", nil},
		"o Hmail já responde":                {`vacation "x";`, "ferias=ja-tem", func(t *Traducao) { t.TemFerias = true }},
		"troca o texto guardado":             {`vacation "x";`, "ferias!troca", func(t *Traducao) { t.TextoFerias = true }},
		"script que não fecha":               {`if true { keep;`, "", nil},
		"nada":                               {"", "", nil},
	} {
		tr := tudo
		if x.muda != nil {
			x.muda(&tr)
		}
		if r := resumo(regrasDe(x.script, tr, nil, maxFiltros)); r != x.quer {
			t.Errorf("%s:\n%s\n-- devia ser:\n%s", nome, r, x.quer)
		}
	}
	if r := resumo(regrasDe(`redirect "igor@empresa-a.test";`, tudo, &Encaminhamento{Para: "x@x.test"}, maxFiltros)); r != "encaminha=ja-tem" {
		t.Error("com outro encaminhamento no Hmail:", r)
	}
	if r := resumo(regrasDe(a+b, tudo, nil, 1)); !strings.HasPrefix(r, "filtro=parar\nfiltro=muitos") {
		t.Error("no limite de filtros:", r)
	}
}

func TestSemTrazidos(t *testing.T) {
	cs, ok := comandos(doSOGo)
	if !ok || len(cs) != 8 {
		t.Fatal("comandos:", len(cs), ok)
	}
	resto, vivas := semTrazidos(strings.ReplaceAll(doSOGo, "\n", "\r\n"), []string{cs[1].marca(), cs[6].marca(), "de outro tempo"})
	if strings.Contains(resto, "Obras") || strings.Contains(resto, "redirect") || !strings.Contains(resto, "Não aceito; if true { stop; }\n.\n;") || !strings.Contains(resto, "vacation :days") || len(vivas) != 2 || slices.Contains(vivas, "de outro tempo") {
		t.Errorf("sobrou:\n%s\n%v", resto, vivas)
	}
	var todas []string
	for _, c := range cs[1 : len(cs)-1] {
		todas = append(todas, c.marca())
	}
	if resto, _ := semTrazidos(doSOGo, todas); resto != "" {
		t.Errorf("só require e keep não precisam continuar:\n%s", resto)
	}
}

func TestMarcaTrazido(t *testing.T) {
	e := &estado{inclui: "sogo", trazido: &trazido{Regras: []string{"ab"}, Filtros: []string{"x"}, Ferias: true}}
	txt, err := gerar(e, "a@b.test")
	if err != nil || strings.Contains(txt, "include :personal") {
		t.Fatal("sem resto, nada a incluir:", err, txt)
	}
	if v := lerTrazido(txt); v == nil || !v.Ferias || v.Regras[0] != "ab" {
		t.Errorf("não leu de volta: %+v", v)
	}
	if _, inclui, _ := interpretar(txt); inclui != "sogo" {
		t.Error("perdeu de onde veio:", inclui)
	}
	e.resto = true
	if txt, _ := gerar(e, "a@b.test"); !strings.Contains(txt, `include :personal :optional "hmail-resto";`) {
		t.Error("devia incluir o resto:", txt)
	}
}

func TestSoGuardaQuemResponde(t *testing.T) {
	a := Ausencia{Ferias: correio.Ferias{Ativa: true, Inicio: "2027-01-01", Texto: "x", Simples: true, Fuso: "UTC"}, Enderecos: []string{"a@b.test"}, Corpo: func() ([]byte, error) { return []byte("x"), nil }}
	f, err := a.bloco()
	if err != nil {
		t.Fatal(err)
	}
	for sem, quer := range map[bool]bool{true: false, false: true} {
		txt, err := gerar(&estado{inclui: "sogo", ferias: f, calado: sem}, "a@b.test")
		if err != nil || strings.Contains(txt, `if not string "${respondida}"`) != quer {
			t.Error("calado", sem, err, txt)
		}
	}
}

func FuzzRegras(f *testing.F) {
	f.Add(doSOGo)
	f.Add("if allof(not header :contains \"subject\" \"a\") { stop; }")
	f.Fuzz(func(t *testing.T, s string) {
		for _, r := range regrasDe(s, Traducao{Email: "a@b.test", Hoje: "2027-01-02"}, nil, 5) {
			if r.Pode && r.Tipo == "filtro" && ConferirBusca(r.Busca, "a@b.test") != nil {
				t.Error(r.Busca)
			}
			semTrazidos(s, r.marcas)
		}
	})
}
