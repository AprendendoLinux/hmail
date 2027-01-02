package filtros

import (
	"encoding/json"
	"fmt"
	"strings"

	"hmail/interno/busca"
)

// texto escreve s como string do Sieve. "${" iniciaria uma variável; por isso o cifrão
// sai de outra ("${d}" vale "$").
func texto(s string) string {
	s = strings.NewReplacer("\r", " ", "\n", " ", "\x00", "").Replace(s)
	s = strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(s)
	return `"` + strings.ReplaceAll(s, "${", "${d}{") + `"`
}

func gerar(e *estado, eu string) (string, error) {
	fs, inclui, ferias := e.filtros, e.inclui, e.ferias
	var b strings.Builder
	b.WriteString("# Filtros do Hmail. Não edite aqui: use Configurações > Filtros, no Hmail.\n")
	j, _ := json.Marshal(inclui)
	fmt.Fprintf(&b, "%s%s\n", marcaInclui, j)
	if e.trazido != nil {
		j, _ := json.Marshal(e.trazido)
		fmt.Fprintf(&b, "%s%s\n", marcaTrazido, j)
		if inclui = ""; e.resto {
			inclui = nomeResto
		}
	}
	mais := ""
	if ferias != "" {
		mais = `, "vacation", "date", "relational"`
	}
	b.WriteString(`require ["fileinto", "copy", "include", "imap4flags", "variables", "body", "regex", "mime", "mailbox"` + mais + `];
set "d" "$";
set "aplicar" "1";
if header :contains "X-Spam-Flag" "YES" { set "aplicar" ""; set "spam" "1"; }
`)
	b.WriteString(ferias) // antes das ações: vale também para o que um filtro arquiva ou exclui
	// Primeiro decide tudo; só depois age, para lida e estrela valerem em todas as cópias.
	for i, f := range fs {
		j, err := json.Marshal(f)
		if err != nil {
			return "", err
		}
		teste, err := condicao(busca.Ler(f.Busca), eu)
		if err != nil {
			return "", err
		}
		fmt.Fprintf(&b, "\n%s%s\nif %s {\n  set \"f%d\" \"1\";\n", marcaFiltro, j, teste, i)
		if f.Acoes.NuncaSpam {
			b.WriteString("  if string \"${spam}\" \"1\" { set \"salvo\" \"1\"; set \"aplicar\" \"1\"; }\n")
		}
		b.WriteString("}\n")
	}
	if e.encaminha != nil {
		t, err := e.encaminha.antes()
		if err != nil {
			return "", err
		}
		b.WriteString(t)
	}
	b.WriteString("\n# Spam que nenhum filtro salvou segue o caminho normal do mailcow.\nif string \"${aplicar}\" \"1\" {\n")
	acao := func(i int, corpo string) { fmt.Fprintf(&b, "  if string \"${f%d}\" \"1\" { %s }\n", i, corpo) }
	if e.encaminha != nil {
		b.WriteString(e.encaminha.copia())
	}
	for i, f := range fs {
		if f.Acoes.Lida {
			acao(i, `addflag "\\Seen";`)
		}
		if f.Acoes.Estrela {
			acao(i, `addflag "\\Flagged";`)
		}
		if f.Acoes.Arquivar {
			acao(i, `set "arquivar" "1";`)
		}
		if f.Acoes.Excluir {
			acao(i, `set "excluir" "1";`)
		}
		if f.Acoes.Encaminhar != "" {
			acao(i, "redirect :copy "+texto(f.Acoes.Encaminhar)+";")
		}
	}
	b.WriteString("  if string \"${excluir}\" \"1\" { fileinto :create \"Trash\"; stop; }\n")
	for i, f := range fs {
		if m := f.Acoes.Marcador; m != "" {
			// Se o marcador não existe mais, a mensagem segue sem ele, em vez de dar erro.
			fmt.Fprintf(&b, "  if allof(string \"${f%d}\" \"1\", mailboxexists %s) { fileinto :copy %s; set \"marcada\" \"1\"; }\n", i, texto(m), texto(m))
		}
	}
	b.WriteString(`  if string "${arquivar}" "1" {
    if string "${marcada}" "1" { discard; } else { fileinto :create "Archive"; }
  } elsif string "${salvo}" "1" {
    fileinto "INBOX";
  }
}
`)
	if inclui != "" {
		incluir := "include :personal :optional " + texto(inclui) + ";"
		if ferias != "" && !e.calado { // duas respostas automáticas para a mesma mensagem dariam erro na entrega
			incluir = "if not string \"${respondida}\" \"1\" { " + incluir + " }"
		}
		fmt.Fprintf(&b, "\n# O script que já estava em uso continua valendo.\n%s\n", incluir)
	}
	return b.String(), nil
}

// Letras que valem com e sem acento, como na busca do Hmail.
var acentos = map[rune]string{}

func init() {
	for _, g := range []string{"aáàâãäAÁÀÂÃÄ", "cçCÇ", "eéèêëEÉÈÊË", "iíìîïIÍÌÎÏ", "nñNÑ", "oóòôõöOÓÒÔÕÖ", "uúùûüUÚÙÛÜ"} {
		rs := []rune(g)
		var alt []string
		for _, r := range rs {
			if r < 'A' || r > 'Z' { // maiúsculas sem acento já são equivalentes no Sieve
				alt = append(alt, string(r))
			}
		}
		for _, r := range rs {
			acentos[r] = "(" + strings.Join(alt, "|") + ")"
		}
	}
}

// expressao monta a expressão regular que acha v dentro de um texto.
func expressao(v string) string {
	var b strings.Builder
	for _, r := range v {
		switch {
		case r == ' ':
			b.WriteString("[[:space:]]+")
		case acentos[r] != "":
			b.WriteString(acentos[r])
		case strings.ContainsRune(`.[]{}()\*+?^$|`, r):
			b.WriteString(`\` + string(r))
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

func condicao(n *busca.No, eu string) (string, error) {
	switch n.Tipo {
	case busca.Nao:
		t, err := condicao(n.Filhos[0], eu)
		return "not " + t, err
	case busca.E, busca.Ou:
		p := make([]string, len(n.Filhos))
		for i, f := range n.Filhos {
			t, err := condicao(f, eu)
			if err != nil {
				return "", err
			}
			p[i] = t
		}
		nome := "allof"
		if n.Tipo == busca.Ou {
			nome = "anyof"
		}
		return nome + "(" + strings.Join(p, ", ") + ")", nil
	}
	v := n.Valor
	switch n.Campo {
	case "de", "para", "cc", "cco":
		switch strings.ToLower(v) {
		case "me", "eu", "mim", "ich", "mir", "mich":
			v = eu
		}
	}
	re := texto(expressao(v))
	pessoa := func(campos string) string {
		if busca.Endereco(v) {
			return "address :is " + campos + " " + texto(v)
		}
		return "header :regex " + campos + " " + re
	}
	const nomeAnexo = `header :mime :anychild :param ["filename", "name"] :regex ["Content-Disposition", "Content-Type"] `
	switch n.Campo {
	case "":
		return `anyof(header :regex ["Subject", "From", "To", "Cc"] ` + re + `, body :text :regex ` + re + `, ` + nomeAnexo + re + `)`, nil
	case "de":
		return pessoa(`"From"`), nil
	case "para":
		return pessoa(`["To", "Cc", "Bcc"]`), nil
	case "cc":
		return pessoa(`"Cc"`), nil
	case "cco":
		return pessoa(`"Bcc"`), nil
	case "assunto":
		return `header :regex "Subject" ` + re, nil
	case "lista":
		return `header :regex "List-Id" ` + re, nil
	case "arquivo":
		return nomeAnexo + re, nil
	case "maior", "menor":
		b, ok := busca.Tamanho(v)
		if !ok {
			return "", ErrPedido("tamanho inválido: use, por exemplo, 5M ou 500K")
		}
		if n.Campo == "maior" {
			return fmt.Sprintf("size :over %d", b), nil
		}
		return fmt.Sprintf("size :under %d", b), nil
	case "tem":
		switch l := strings.ToLower(v); l {
		case "attachment", "anexo", "anexos", "anhang", "anhänge":
			return `header :mime :anychild :type :is "Content-Disposition" "attachment"`, nil
		default:
			if e := busca.Extensoes[l]; e != "" {
				return nomeAnexo + texto(`\.(`+e+`)$`), nil
			}
		}
	}
	return "", ErrPedido("filtros valem para mensagens que ainda vão chegar, por isso não aceitam critérios de lugar, situação ou data (como em:, marcador:, está: e depois:)")
}
