"""Segue o manual de instalação do site ao pé da letra, copiando os textos da própria página.

Uso: python3 teste/instalacao.py abrir_portainer|subir|terminal|apagar
  abrir_portainer  só o Portainer temporário, para a foto da tela de criar a stack, sem os avisos de nome repetido
  subir     cria a stack em um Portainer temporário (127.0.0.1:20090) e usa o mailcow de teste como proxy
  terminal  o caminho "Sem o Portainer"
  apagar    desfaz tudo
Usa /srv/hmail e a imagem local marcada com a versão do manual. Troca só o que é do teste: a pasta do
mailcow, a porta HTTPS dele e o nome webmail.empresa.com.br."""
import html, json, pathlib, re, subprocess, sys, time, urllib.error, urllib.request
from comum import RAIZ, esperar

PAG = (RAIZ / "site/publico/instalacao/index.html").read_text()
blocos = [html.unescape(b) for b in re.findall(r"<pre><code>(.*?)</code></pre>", PAG, re.S)]
bloco = lambda t: next(b for b in blocos if t in b)
PASTA, MC, PORT, SENHA_P = pathlib.Path("/srv/hmail"), RAIZ / "teste/mailcow", "http://127.0.0.1:20090/api", "portainer-de-teste-123"
def sh(c, **k):
    r = subprocess.run(["bash", "-ec", c], capture_output=True, text=True, **k); assert r.returncode == 0, (c, r.stdout, r.stderr); return r.stdout + r.stderr


def gerar():
    r = sh(bloco("openssl rand")).strip(); assert re.fullmatch("[0-9a-f]{64}", r), r; return r


def preenchido(segredo=True):
    y = bloco("image: mysql"); assert [y.count("TROQUE_" + x) for x in ("A_SENHA", "O_SEGREDO", "A_REDE")] == [2, 1, 1] and y.count("TROQUE") == 4
    y = y.replace("TROQUE_A_SENHA", gerar()).replace("TROQUE_A_REDE", re.search(r"é <code>(mailcow\S+?)</code>", PAG)[1])
    return y.replace("TROQUE_O_SEGREDO", gerar()) if segredo else y


def portainer(m, c, d=None, jwt=None, ficha=None):
    r = urllib.request.Request(PORT + c, json.dumps(d).encode() if d is not None else None, {"Content-Type": "application/json", **({"Authorization": "Bearer " + jwt} if jwt else {}), **({"X-Setup-Token": ficha} if ficha else {})}, method=m)
    try: b = urllib.request.urlopen(r, timeout=170).read()
    except urllib.error.HTTPError as e: raise AssertionError((c, e.code, e.read().decode())) from None
    return json.loads(b) if b else None


saudavel = lambda n: subprocess.run(["docker", "inspect", "-f", "{{.State.Health.Status}}", n], capture_output=True, text=True).stdout.strip() == "healthy"


def abrir_portainer():
    if subprocess.run(["docker", "inspect", "portainer-teste"], capture_output=True).returncode:
        sh("docker run -d --name portainer-teste -p 127.0.0.1:20090:9000 -v /var/run/docker.sock:/var/run/docker.sock portainer/portainer-ce:lts"); time.sleep(4)
        ficha = re.search(r"token[\"=: ]+\s*([A-Za-z0-9_-]{16,})", re.sub(r"\x1b\[\d+m", "", sh("docker logs portainer-teste 2>&1")), re.I)[1]
        portainer("POST", "/users/admin/init", {"Username": "admin", "Password": SENHA_P}, ficha=ficha)
    j = portainer("POST", "/auth", {"Username": "admin", "Password": SENHA_P})["jwt"]
    if not portainer("GET", "/endpoints", jwt=j):
        sh(f"curl -sf -H 'Authorization: Bearer {j}' -F Name=servidor -F EndpointCreationType=1 {PORT}/endpoints")
    return j


def subir():
    assert not PASTA.exists(), "já existe /srv/hmail"
    j = abrir_portainer(); e = portainer("GET", "/endpoints", jwt=j)[0]["Id"]; y = preenchido(False); t = time.time()
    portainer("POST", f"/stacks/create/standalone/string?endpointId={e}", {"name": "hmail", "stackFileContent": y}, j); # o Portainer responde antes de a stack terminar de subir
    esperar(lambda: "HMAIL_SEGREDO" in subprocess.run(["docker", "logs", "hmail"], capture_output=True, text=True).stderr, 120, 1); print("sem trocar o segredo, o Hmail não inicia e os Logs dizem por quê")
    s = portainer("GET", "/stacks", jwt=j)[0]["Id"]
    portainer("PUT", f"/stacks/{s}?endpointId={e}", {"stackFileContent": y.replace("TROQUE_O_SEGREDO", gerar()), "prune": False, "pullImage": False}, j)
    esperar(lambda: saudavel("hmail") and saudavel("hmail-banco"), 90, 1); print("stack criada pelo Portainer, os dois healthy em", round(time.time() - t), "s")
    n = bloco("server_name webmail").replace("webmail.empresa.com.br", "webmail.atelie.test").replace("443 ssl", "8443 ssl")
    (MC / "data/conf/nginx/hmail.conf").write_text(n); print(sh("docker exec mailcowdockerized-nginx-mailcow-1 nginx -t && docker exec mailcowdockerized-nginx-mailcow-1 nginx -s reload"))
    esperar(lambda: "ok" in subprocess.run(["curl", "-sk", "--resolve", "webmail.atelie.test:8443:127.0.0.1", "https://webmail.atelie.test:8443/api/saude"], capture_output=True, text=True).stdout, 30, 1); print("pelo mailcow, com HTTPS: ok")
    comum()


def comum():
    r = sh("docker logs hmail 2>&1"); assert "/tmp" not in r and "ERROR" not in r and re.search(r"codigo=\S+$", r, re.M), r
    print("código do primeiro acesso no fim da linha, como diz o manual: ok")
    sh(bloco("mysqldump")); print("cópia do banco:", sh("gzip -dc /srv/hmail/*.gz | grep -c 'CREATE TABLE'").strip(), "tabelas")


def terminal():
    assert not PASTA.exists(), "já existe /srv/hmail"
    PASTA.mkdir(); (PASTA / "docker-compose.yml").write_text(preenchido()); *up, log = bloco("chmod 600").strip().split("\n")
    sh("\n".join(up) + " 2>&1"); esperar(lambda: saudavel("hmail"), 90, 1); print("no ar pelo terminal; código:", bool(sh(log))); comum()


def apagar():
    (MC / "data/conf/nginx/hmail.conf").unlink(missing_ok=True); sh("docker exec mailcowdockerized-nginx-mailcow-1 nginx -s reload")
    subprocess.run("docker rm -f hmail hmail-banco portainer-teste; docker network rm hmail_interna", shell=True, capture_output=True)
    if PASTA.exists(): sh("rm -r /srv/hmail")


globals()[sys.argv[1]]()
