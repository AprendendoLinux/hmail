package config

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"sync/atomic"
	"time"
)

// ---- em quem confiar para saber o endereço de quem acessa ----

// lerRedes entende redes (10.0.0.0/24) e endereços sozinhos, e tira as repetidas.
func lerRedes(l []string) (nomes []string, redes []netip.Prefix, err error) {
	nomes = []string{}
	for _, t := range l {
		if t = strings.TrimSpace(t); t == "" {
			continue
		}
		p, err := netip.ParsePrefix(t)
		if err != nil {
			ip, errIP := netip.ParseAddr(t)
			if errIP != nil || ip.Zone() != "" {
				return nil, nil, fmt.Errorf("%q não é uma rede. Use o formato 172.18.0.0/16, ou só o endereço", t)
			}
			ip = ip.Unmap()
			p = netip.PrefixFrom(ip, ip.BitLen())
		}
		if p = p.Masked(); slices.Contains(redes, p) {
			continue
		}
		redes, nomes = append(redes, p), append(nomes, p.String())
	}
	if len(redes) > 200 {
		return nil, nil, errors.New("são redes demais; o limite é 200")
	}
	return nomes, redes, nil
}

// ConferirRedes recusa, no que o administrador acrescentou, redes que abrangem a internet: com
// elas, qualquer pessoa escolheria o endereço com que aparece e escaparia dos limites de senha.
func ConferirRedes(novas, antigas []string) error {
	_, ps, err := lerRedes(novas)
	if err != nil {
		return err
	}
	for _, p := range ps {
		if minimo := map[bool]int{true: 8, false: 7}[p.Addr().Is4()]; p.Bits() < minimo && !slices.Contains(antigas, p.String()) {
			return fmt.Errorf("a rede %s é grande demais: ela inclui endereços de qualquer pessoa. Informe só a rede do proxy", p)
		}
	}
	return nil
}

func contem(l []netip.Prefix, ip netip.Addr) bool {
	ip = ip.Unmap().WithZone("")
	return slices.ContainsFunc(l, func(p netip.Prefix) bool { return p.Contains(ip) })
}

func (c *Config) confiavel(ip netip.Addr) bool {
	return contem(c.redes, ip) || c.Cloudflare && contem(nuvem.Load().faixas, ip)
}

// Cliente diz o endereço de quem acessa. Da direita para a esquerda no X-Forwarded-For, é o
// primeiro que não é de um proxy confiável.
func (c *Config) Cliente(remoto string, encaminhado []string) string {
	ip, saltos, ok := caminho(remoto, encaminhado)
	if !ok {
		return remoto
	}
	for i := len(saltos) - 1; i >= 0 && c.confiavel(ip); i-- {
		x, err := netip.ParseAddr(strings.TrimSpace(saltos[i]))
		if err != nil {
			break
		}
		ip = x
	}
	return ip.Unmap().String()
}

func caminho(remoto string, encaminhado []string) (ip netip.Addr, saltos []string, ok bool) {
	h, _, err := net.SplitHostPort(remoto)
	if err != nil {
		return ip, nil, false
	}
	if ip, err = netip.ParseAddr(h); err != nil {
		return ip, nil, false
	}
	if x := strings.TrimSpace(strings.Join(encaminhado, ",")); x != "" {
		saltos = strings.Split(x, ",")
	}
	return ip.Unmap(), saltos, true
}

// Achado é o que dá para concluir sobre os proxies olhando um acesso do administrador.
type Achado struct {
	Proxy      bool     `json:"proxy"`      // há um proxy na frente
	Redes      []string `json:"redes"`      // o que falta nas redes confiáveis
	Cloudflare bool     `json:"cloudflare"` // o acesso passou pela Cloudflare
	IP         string   `json:"ip"`         // como o Hmail vê a pessoa com os ajustes de agora
	Certo      bool     `json:"certo"`      // e continuaria vendo igual com o que foi achado
}

// Detectar segue o acesso de trás para a frente. A rede do proxy é a da placa por onde ele chegou;
// adiante, só entram a Cloudflare e endereços privados. O primeiro da lista nunca é proxy: é a pessoa.
func (c *Config) Detectar(remoto string, cab http.Header, placas [][]netip.Prefix) Achado {
	enc := cab.Values("X-Forwarded-For")
	a := Achado{Redes: []string{}, IP: c.Cliente(remoto, enc), Certo: true}
	ip, saltos, ok := caminho(remoto, enc)
	if !ok || len(saltos) == 0 {
		return a
	}
	a.Proxy, a.Cloudflare = true, cab.Get("Cf-Ray") != ""
	n := *c
	falta := func(p netip.Prefix) {
		p = p.Masked()
		if !slices.ContainsFunc(n.redes, func(x netip.Prefix) bool { return x.Bits() <= p.Bits() && x.Contains(p.Addr()) }) {
			n.redes, a.Redes = append(slices.Clone(n.redes), p), append(a.Redes, p.String())
		}
	}
	faixas := nuvem.Load().faixas
	if contem(faixas, ip) {
		a.Cloudflare = true
	} else if i := slices.IndexFunc(placas, func(ps []netip.Prefix) bool { return contem(ps, ip) }); i >= 0 {
		for _, p := range placas[i] {
			falta(p)
		}
	} else {
		falta(netip.PrefixFrom(ip, ip.BitLen()))
	}
	for i := len(saltos) - 1; i > 0; i-- {
		x, err := netip.ParseAddr(strings.TrimSpace(saltos[i]))
		if err != nil {
			break
		}
		if x = x.Unmap(); contem(faixas, x) {
			a.Cloudflare = true
		} else if x.IsPrivate() {
			falta(netip.PrefixFrom(x, x.BitLen()))
		} else {
			break
		}
	}
	n.Cloudflare = n.Cloudflare || a.Cloudflare
	a.Certo = n.Cliente(remoto, enc) == a.IP
	return a
}

// Placas são as redes em que este contêiner está, agrupadas por placa.
func Placas() (r [][]netip.Prefix) {
	is, _ := net.Interfaces()
	for _, i := range is {
		if i.Flags&net.FlagLoopback != 0 {
			continue
		}
		var ps []netip.Prefix
		as, _ := i.Addrs()
		for _, a := range as {
			if p, err := netip.ParsePrefix(a.String()); err == nil && !p.Addr().IsLinkLocalUnicast() {
				ps = append(ps, p.Masked())
			}
		}
		r = append(r, ps)
	}
	return
}

// ---- Cloudflare ----

type listaNuvem struct {
	faixas []netip.Prefix
	quando time.Time // zero: a lista que veio com esta versão
}

// A lista é pública e não pede chave de API.
var (
	enderecoNuvem = "https://api.cloudflare.com/client/v4/ips"
	nuvem         atomic.Pointer[listaNuvem]
)

func init() {
	l := &listaNuvem{}
	for _, t := range []string{
		"173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
		"197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
		"2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32"} {
		l.faixas = append(l.faixas, netip.MustParsePrefix(t))
	}
	nuvem.Store(l)
}

// Nuvem diz quantas faixas da Cloudflare estão em uso e quando foram conferidas.
func Nuvem() (int, *time.Time) {
	l := nuvem.Load()
	if l.quando.IsZero() {
		return len(l.faixas), nil
	}
	return len(l.faixas), &l.quando
}

// RenovarNuvem busca a lista da Cloudflare, no máximo uma vez por dia. Se falhar, vale a última boa.
func RenovarNuvem(ctx context.Context) error {
	if time.Since(nuvem.Load().quando) < 24*time.Hour {
		return nil
	}
	ctx, cancela := context.WithTimeout(ctx, 20*time.Second)
	defer cancela()
	rq, err := http.NewRequestWithContext(ctx, "GET", enderecoNuvem, nil)
	if err != nil {
		return err
	}
	r, err := http.DefaultClient.Do(rq)
	if err != nil {
		return err
	}
	defer r.Body.Close()
	if r.StatusCode != http.StatusOK {
		return fmt.Errorf("a Cloudflare respondeu %s", r.Status)
	}
	var v struct {
		Success bool
		Result  struct {
			V4 []string `json:"ipv4_cidrs"`
			V6 []string `json:"ipv6_cidrs"`
		}
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&v); err != nil {
		return err
	}
	if !v.Success || len(v.Result.V4) == 0 || len(v.Result.V6) == 0 || len(v.Result.V4)+len(v.Result.V6) > 500 {
		return errors.New("a lista da Cloudflare veio incompleta")
	}
	l := &listaNuvem{quando: time.Now()}
	for _, t := range append(v.Result.V4, v.Result.V6...) {
		p, err := netip.ParsePrefix(t)
		// Uma faixa grande demais ou privada seria um erro, e daria confiança a qualquer um.
		if err != nil || p.Addr().IsPrivate() || p.Addr().IsLoopback() || p.Addr().Is4() && p.Bits() < 8 || p.Addr().Is6() && p.Bits() < 20 {
			return fmt.Errorf("a lista da Cloudflare trouxe uma faixa estranha: %q", t)
		}
		l.faixas = append(l.faixas, p.Masked())
	}
	nuvem.Store(l)
	return nil
}

// separarNuvem tira de uma lista as faixas da Cloudflare escritas à mão: com alguma delas, liga a opção.
func separarNuvem(l []string) (resto []string, tem bool) {
	faixas := nuvem.Load().faixas
	resto = []string{}
	for _, t := range l {
		if p, err := netip.ParsePrefix(strings.TrimSpace(t)); err == nil && slices.Contains(faixas, p.Masked()) {
			tem = true
		} else {
			resto = append(resto, t)
		}
	}
	return
}
