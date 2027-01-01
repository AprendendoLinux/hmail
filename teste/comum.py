"""Funções comuns aos scripts de teste. Só falam com o mailcow DE TESTE (127.0.0.1)."""
import base64, http.client, imaplib, json, os, pathlib, smtplib, socket, ssl, subprocess, time
from email.header import decode_header, make_header

RAIZ = pathlib.Path(__file__).resolve().parent.parent
SENHA = (RAIZ / "dados/senha-contas-teste").read_text().strip()
_ctx = ssl._create_unverified_context()


def imap(email):
    m = imaplib.IMAP4_SSL("127.0.0.1", 2993, ssl_context=_ctx)
    m.login(email, SENHA)
    return m


class Api:
    def __init__(self, porta=20000, host=None):
        if porta in (20000, 20001): porta += int(os.environ.get("HMAIL_PORTA", 20000)) - 20000  # para testar outra instalação, como a do MariaDB
        self.porta, self.host, self.cookie = porta, host or f"127.0.0.1:{porta}", None

    def __call__(self, metodo, caminho, corpo=None, **extra):
        c = http.client.HTTPConnection("127.0.0.1", self.porta, timeout=60)
        h = {"Host": self.host, "X-Hmail": "1", **extra}
        if self.cookie:
            h["Cookie"] = self.cookie
        if corpo is not None:
            corpo = json.dumps(corpo)
            h["Content-Type"] = "application/json"
        c.request(metodo, "/api" + caminho, corpo, h)
        r = c.getresponse()
        b = r.read()
        k = r.getheader("Set-Cookie")
        if k:
            self.cookie = k.split(";")[0]
        self.cabecalhos = r.headers
        try:
            return r.status, json.loads(b)
        except ValueError:
            return r.status, b

    def entrar(self, usuario, senha=SENHA):
        return self("POST", "/login", {"usuario": usuario, "senha": senha, "manter": True})


def esperar(f, limite=12, passo=0.1):
    """Espera f() ficar verdadeira; devolve quanto demorou."""
    t = time.time()
    while time.time() - t < limite:
        if f():
            return time.time() - t
        time.sleep(passo)
    raise AssertionError(f"não aconteceu em {limite}s")


_lmtp = None


def entregar(para, m):
    """Entrega como o Postfix faria (LMTP), passando pelos filtros da caixa."""
    global _lmtp
    _lmtp = _lmtp or subprocess.check_output(["docker", "inspect", "-f", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}",
                                              "mailcowdockerized-dovecot-mailcow-1"], text=True).strip()
    with smtplib.LMTP(_lmtp, 24) as l:
        l.sendmail("fora@x.test", [para], m if isinstance(m, bytes) else m.as_bytes())


class Sieve:
    """Cliente mínimo do serviço de filtros; faz o papel do SOGo."""

    def __init__(self, email):
        k = socket.create_connection(("127.0.0.1", 24190), timeout=20)
        self.f = k.makefile("rwb"); self._ler(); self("STARTTLS")
        self.k = _ctx.wrap_socket(k)
        self.f = self.k.makefile("rwb"); self._ler()
        self('AUTHENTICATE "PLAIN" "%s"' % base64.b64encode(f"\0{email}\0{SENHA}".encode()).decode())

    def __call__(self, cmd):
        self.f.write(cmd.encode() + b"\r\n"); self.f.flush()
        return self._ler()

    def _ler(self):
        o = b""
        while True:
            l = self.f.readline(); o += l
            if l.startswith((b"OK", b"NO", b"BYE")):
                r = o.decode()
                assert l.startswith(b"OK"), r + (self.f.read(200).decode() if l.rstrip().endswith(b"}") else "")
                return r

    def gravar(self, nome, txt):
        self('PUTSCRIPT "%s" {%d+}\r\n%s' % (nome, len(txt.encode()), txt))


def procurar(m, campo, trecho, faixa="1:*"):
    """UIDs da pasta aberta cujo cabeçalho contém o trecho. Lê os cabeçalhos em vez de usar
    SEARCH: o índice de texto do Dovecot fica errado em pastas apagadas e recriadas."""
    m.noop()
    if not m.uid("SEARCH", None, "ALL")[1][0]:
        return []
    r = m.fetch(faixa, f"(UID BODY.PEEK[HEADER.FIELDS ({campo})])")[1]
    return [x[0].split(b"UID ")[1].split()[0] for x in r if isinstance(x, tuple) and trecho.lower() in str(make_header(decode_header(x[1].decode()))).lower()]
