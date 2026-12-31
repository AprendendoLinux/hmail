package protecao

import (
	"strings"
	"testing"
	"time"
)

// Os exemplos do apêndice B da RFC 6238, com os seis últimos números.
func TestCodigoDoPasso(t *testing.T) {
	segredo := []byte("12345678901234567890")
	for quando, quer := range map[int64]string{59: "287082", 1111111109: "081804", 1111111111: "050471", 1234567890: "005924", 2000000000: "279037", 20000000000: "353130"} {
		if v := codigoDoPasso(segredo, passoDe(time.Unix(quando, 0))); v != quer {
			t.Errorf("em %d: %s, esperava %s", quando, v, quer)
		}
	}
}

func TestAcharPasso(t *testing.T) {
	s, agora := novoSegredo(), time.Unix(1800000000, 0)
	for d, aceita := range map[time.Duration]bool{0: true, -30 * time.Second: true, 30 * time.Second: true, -90 * time.Second: false, 90 * time.Second: false} {
		p := passoDe(agora.Add(d))
		if v := acharPasso(s, codigoDoPasso(s, p), agora); (v == p) != aceita {
			t.Errorf("%v: %d", d, v)
		}
	}
	if acharPasso(s, "", agora) != 0 || acharPasso(s, "12345", agora) != 0 {
		t.Error("aceitou um código incompleto")
	}
}

func TestMontarApp(t *testing.T) {
	x, err := montarApp([]byte("12345678901234567890"), "ana@empresa.com.br", "Empresa: Sol & Mar")
	if err != nil {
		t.Fatal(err)
	}
	if x.Endereco != "otpauth://totp/Empresa%20%20Sol%20%26%20Mar:ana%40empresa.com.br?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Empresa%20%20Sol%20%26%20Mar" {
		t.Error(x.Endereco)
	}
	if x.Segredo != "GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ" || x.Lado < 25 || !strings.HasPrefix(x.QR, "M0 0h7v1h-7z") {
		t.Error(x.Segredo, x.Lado, x.QR[:20])
	}
}
