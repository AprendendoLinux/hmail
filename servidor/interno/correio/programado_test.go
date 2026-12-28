package correio

import (
	"strings"
	"testing"
	"time"
)

func TestTrocarCabecalho(t *testing.T) {
	msg := "Date: Mon, 01 Jan 2024 00:00:00 +0000\r\nTo: a@b.c\r\nBcc: x@y.z,\r\n w@y.z\r\nBcc-Outro: fica\r\nSubject: oi\r\n\r\nBcc: no corpo\r\n"
	d := time.Date(2026, 12, 29, 8, 0, 0, 0, time.FixedZone("", -3*3600))
	r := string(trocarCabecalho([]byte(msg), d, "Bcc"))
	if r != "Date: Tue, 29 Dec 2026 08:00:00 -0300\r\nTo: a@b.c\r\nBcc-Outro: fica\r\nSubject: oi\r\n\r\nBcc: no corpo\r\n" {
		t.Fatalf("%q", r)
	}
	if !strings.Contains(string(trocarCabecalho([]byte(msg), d)), " w@y.z\r\n") {
		t.Fatal("tirou o Cco da cópia da pessoa")
	}
}
