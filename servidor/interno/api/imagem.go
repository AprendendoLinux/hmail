package api

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"syscall"
	"time"
)

const maxImagem = 10 << 20

var redesInternas = func() []netip.Prefix {
	var r []netip.Prefix
	for _, s := range []string{"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "198.18.0.0/15", "198.51.100.0/24",
		"203.0.113.0/24", "240.0.0.0/4", "64:ff9b::/96", "64:ff9b:1::/48", "2001::/23", "2001:db8::/32", "2002::/16", "100::/64"} {
		r = append(r, netip.MustParsePrefix(s))
	}
	return r
}()

func enderecoPublico(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsValid() || !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return false
	}
	for _, p := range redesInternas {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

var errInterno = errors.New("endereço não permitido")

// clienteImagens busca imagens de fora em nome da pessoa (o remetente não vê o IP
// dela). O endereço é conferido já resolvido, no momento da conexão, inclusive em
// redirecionamentos: um e-mail não consegue alcançar a rede interna.
var clienteImagens = &http.Client{
	Timeout: 15 * time.Second,
	Transport: &http.Transport{
		Proxy: nil,
		DialContext: (&net.Dialer{
			Timeout: 5 * time.Second,
			Control: func(_, endereco string, _ syscall.RawConn) error {
				ap, err := netip.ParseAddrPort(endereco)
				if err != nil || !enderecoPublico(ap.Addr()) || (ap.Port() != 80 && ap.Port() != 443) {
					return errInterno
				}
				return nil
			},
		}).DialContext,
		MaxIdleConns: 50, IdleConnTimeout: 30 * time.Second, TLSHandshakeTimeout: 5 * time.Second, ResponseHeaderTimeout: 10 * time.Second,
	},
	CheckRedirect: func(r *http.Request, via []*http.Request) error {
		if len(via) >= 4 || (r.URL.Scheme != "http" && r.URL.Scheme != "https") {
			return errors.New("redirecionamento recusado")
		}
		r.Header.Del("Referer")
		return nil
	},
}

var tiposImagem = map[string]bool{"image/png": true, "image/jpeg": true, "image/gif": true, "image/webp": true, "image/bmp": true, "image/x-icon": true}

func baixarImagem(ctx context.Context, endereco string) ([]byte, string, error) {
	u, err := url.Parse(endereco)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil || len(endereco) > 4096 {
		return nil, "", errInterno
	}
	rq, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, "", err
	}
	rq.Header.Set("User-Agent", "Mozilla/5.0 (compatible; proxy de imagens)")
	rq.Header.Set("Accept", "image/*")
	rs, err := clienteImagens.Do(rq)
	if err != nil {
		return nil, "", err
	}
	defer rs.Body.Close()
	if rs.StatusCode != http.StatusOK {
		return nil, "", errors.New(rs.Status)
	}
	b, err := io.ReadAll(io.LimitReader(rs.Body, maxImagem+1))
	if err != nil {
		return nil, "", err
	}
	if len(b) > maxImagem {
		return nil, "", errors.New("imagem grande demais")
	}
	// Vale o conteúdo, não o que o servidor de fora declara (SVG fica de fora).
	tipo, _, _ := strings.Cut(http.DetectContentType(b), ";")
	if !tiposImagem[tipo] {
		return nil, "", errors.New("não é uma imagem aceita")
	}
	return bytes.Clone(b), tipo, nil
}
