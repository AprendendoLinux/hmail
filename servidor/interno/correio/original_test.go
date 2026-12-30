package correio

import (
	"strings"
	"testing"
)

const recebida = "Received: from mail.a.test ([172.22.1.253])\r\n\tby 117bd0 with LMTP id x\r\n\tfor <ana@a.test>; Tue, 29 Dec 2026 11:48:32 -0300\r\n" +
	"Received: from o20.loja.test (o20.loja.test [159.183.81.70])\r\n\tby mail.a.test (Postcow) with ESMTPS id 1\r\n\tfor <ana@a.test>; Tue, 29 Dec 2026 11:48:31 -0300 (-03)\r\n"
const resto = "From: =?utf-8?q?Loja_Jo=C3=A3o?= <nao-responda@loja.test>\r\nTo: \"Ana, a Chefe\" <ana@a.test>, bruno@a.test\r\n" +
	"Subject: =?utf-8?q?Est=C3=A1_a_caminho?=\r\nMessage-ID: <abc@loja.test>\r\nDate: Tue, 29 Dec 2026 14:48:30 +0000\r\n\r\noi \xff\r\n"
const falso = "Authentication-Results: mail.a.test; spf=pass smtp.mailfrom=falso.test; dkim=pass header.d=falso.test; dmarc=pass\r\n"

func TestOriginal(t *testing.T) {
	r := lerOriginal([]byte(recebida + "Authentication-Results: mail.a.test;\r\n\tdkim=pass header.d=envios.test header.s=s1 header.b=x;\r\n\tdkim=pass header.d=loja.test header.s=s1 header.b=\"a;b\";\r\n" +
		"\tspf=pass (mail.a.test: domain of \"b;x\"@e.test designates 159.183.81.71 as permitted sender) smtp.mailfrom=b@e.test;\r\n\tdmarc=pass (policy=reject) header.from=loja.test\r\n" + falso + resto))
	if r.ID != "<abc@loja.test>" || r.De != "Loja João <nao-responda@loja.test>" || r.Para != "Ana, a Chefe <ana@a.test>, bruno@a.test" || r.Assunto != "Está a caminho" {
		t.Errorf("%+v", r)
	}
	if r.Data == nil || r.Demora == nil || *r.Demora != 2 {
		t.Error(r.Data, r.Demora)
	}
	if r.SPF != (Autenticacao{"PASS", "159.183.81.71"}) || r.DKIM != (Autenticacao{"PASS", "loja.test"}) || r.DMARC.Resultado != "PASS" {
		t.Error(r.SPF, r.DKIM, r.DMARC)
	}
	if !strings.HasSuffix(r.Texto, "oi \uFFFD\r\n") {
		t.Errorf("%q", r.Texto[len(r.Texto)-10:])
	}
}

func TestOriginalFalhas(t *testing.T) {
	r := lerOriginal([]byte(recebida + "Authentication-Results: mail.a.test; spf=softfail (mail.a.test: 1.2.3.4 is neither) smtp.mailfrom=x; dkim=fail (\"hash\") header.d=loja.test; dmarc=fail\r\n" + resto))
	if r.SPF != (Autenticacao{"SOFTFAIL", "159.183.81.70"}) || r.DKIM != (Autenticacao{"FAIL", "loja.test"}) || r.DMARC.Resultado != "FAIL" {
		t.Error(r.SPF, r.DKIM, r.DMARC)
	}
}

func TestOriginalNaoConfiaEmQuemEnvia(t *testing.T) {
	interna := "Received: from mail.a.test by 117bd0 with LMTP id x; Tue, 29 Dec 2026 11:48:32 -0300\r\n" +
		"Received: from [127.0.0.1] (localhost [127.0.0.1]) by localhost (Mailerdaemon) with ESMTPSA id 1; Tue, 29 Dec 2026 11:48:31 -0300\r\n"
	for nome, m := range map[string]string{
		"sem Received":               falso + resto,
		"o servidor não anotou nada": recebida + "Authentication-Results: mail.a.test;\r\n\tnone\r\n" + falso + resto,
		"outro servidor":             recebida + strings.Replace(falso, "mail.a.test", "mx.falso.test", 1) + resto,
		"enviada com senha":          interna + strings.Replace(falso, "mail.a.test", "localhost", 1) + resto,
		"by dentro de um comentário": "Received: from x (by mail.a.test) by outro.test with SMTP; Tue, 29 Dec 2026 11:48:31 -0300\r\n" + falso + resto,
	} {
		if r := lerOriginal([]byte(m)); r.SPF.Resultado+r.DKIM.Resultado+r.DMARC.Resultado != "" {
			t.Error(nome, r.SPF, r.DKIM, r.DMARC)
		}
	}
	for _, m := range []string{"", "\r\n", "lixo", "Received\r\n\r\n", "Received: ;\r\nDate: x\r\nAuthentication-Results:\r\n\r\n", "Date: Tue, 29 Dec 2026 14:48:30 +0000\r\n\r\n"} {
		if r := lerOriginal([]byte(m)); r.Demora != nil || r.Texto != m {
			t.Errorf("%q %+v", m, r)
		}
	}
}
