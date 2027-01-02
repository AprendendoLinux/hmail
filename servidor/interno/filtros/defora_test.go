package filtros

import "testing"

// Os quatro primeiros saíram do SOGo do mailcow, gravados pela tela dele.
func TestFeriasDeFora(t *testing.T) {
	for nome, x := range map[string]struct {
		script string
		quer   *FeriasDeFora
	}{
		"SOGo completo": {"require [\"vacation\",\"date\",\"relational\"];\r\nif allof ( not exists [\"list-help\", \"list-id\"], not header :comparator \"i;ascii-casemap\" :is \"Precedence\" [\"list\", \"bulk\"], currentdate :value \"ge\" \"date\" \"2027-01-02\", currentdate :value \"le\" \"date\" \"2027-02-01\" ) { vacation :days 7 :subject \"Férias do \\\"Gil\\\"\" :addresses [\"gil@empresa-a.test\"] text:\r\nEstou de férias.\r\n..linha com ponto\r\n\r\nVolto \"logo\".\r\n.\r\n;\r\n}\r\n",
			&FeriasDeFora{Inicio: "2027-01-02", Fim: "2027-02-01", Assunto: `Férias do "Gil"`, Texto: "Estou de férias.\n.linha com ponto\n\nVolto \"logo\"."}},
		"SOGo simples": {`require ["vacation"]; vacation :days 1 :addresses ["gil@empresa-a.test", "gil2@empresa-a.test"] "Simples";`, &FeriasDeFora{Texto: "Simples"}},
		"SOGo com horário": {`if allof ( currentdate :value "ge" "date" "2027-01-02", anyof ( date :value "ge" :zone "-0300" "date" "time" "18:30:00", date :value "lt" :zone "-0300" "date" "time" "08:00:00" ), currentdate :is "weekday" ["0", "6"] ) { vacation :days 4 :addresses ["gil@empresa-a.test"] "Com horas"; discard; }`,
			&FeriasDeFora{Inicio: "2027-01-02", Parcial: true, Texto: "Com horas"}},
		"com filtros e encaminhamento": {`require ["fileinto"]; if anyof (header :contains "subject" "vacation") { fileinto "INBOX/Obras"; } redirect "x@fora.test"; vacation "Oi"; keep;`, &FeriasDeFora{Texto: "Oi"}},
		"sem resposta":                 {`require ["fileinto", "vacation"]; if header :contains "subject" "vacation \"x\";" { fileinto "a"; }`, nil},
		"comentada":                    {"# vacation \"a\";\n/* vacation \"b\"; */ keep;", nil},
		"dentro de um texto":           {"redirect text:\nvacation \"x\";\n.\n;", nil},
		"desligada":                    {`if false { vacation "x"; }`, nil},
		"desligada por fora":           {`if false { if true { vacation "x"; } } keep;`, nil},
		"um bloco não passa ao outro":  {`if currentdate :value "le" "date" "2020-01-01" { keep; } vacation "Oi";`, &FeriasDeFora{Texto: "Oi"}},
		"limites abertos":              {`if allof(currentdate :zone "+0000" :value "gt" "date" "2027-01-31", currentdate :value "lt" "date" "2027-03-01") { vacation :seconds 60 :from "a@b.test" :handle "h" "Oi"; }`, &FeriasDeFora{Inicio: "2027-02-01", Fim: "2027-02-28", Texto: "Oi"}},
		"mime":                         {`vacation :subject "Fora" :mime "Content-Type: text/html\n\n<b>x</b>";`, &FeriasDeFora{Assunto: "Fora"}},
		"quebrado":                     {`vacation :subject "sem fim`, &FeriasDeFora{Assunto: "sem fim"}},
		"barra no fim":                 {`vacation "a\`, &FeriasDeFora{Texto: `a\`}},
		"vazio":                        {"", nil},
	} {
		r := feriasDe(x.script)
		if (r == nil) != (x.quer == nil) || r != nil && *r != *x.quer {
			t.Errorf("%s: veio %+v, devia ser %+v", nome, r, x.quer)
		}
	}
}

func FuzzFeriasDeFora(f *testing.F) {
	f.Add("if allof(true) { vacation :days 1 text:\nx\n.\n; }")
	f.Add("\"\\")
	f.Add("/*")
	f.Fuzz(func(t *testing.T, s string) { feriasDe(s) })
}
