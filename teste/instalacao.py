"""Segue o manual de instalação do site ao pé da letra, copiando os blocos da própria página.

Uso: python3 teste/instalacao.py subir|apagar. Usa /srv/hmail e a imagem local marcada com a versão do manual.
Troca só o que é do teste: a pasta do mailcow, a porta HTTPS dele e o nome webmail.empresa.com.br."""
import html, pathlib, re, subprocess, sys, time
from comum import RAIZ, esperar

PAG = (RAIZ / "site/publico/instalacao/index.html").read_text()
blocos = [html.unescape(b) for b in re.findall(r"<pre><code>(.*?)</code></pre>", PAG, re.S)]
bloco = lambda t: next(b for b in blocos if t in b)
PASTA, MC = pathlib.Path("/srv/hmail"), RAIZ / "teste/mailcow"
def sh(c, **k):
    r = subprocess.run(["bash", "-ec", c], capture_output=True, text=True, **k); assert r.returncode == 0, (c, r.stdout, r.stderr); return r.stdout + r.stderr


def subir():
    assert not PASTA.exists(), "já existe /srv/hmail"
    sh(bloco("openssl rand"))
    print(sh("ls -ln /srv/hmail/segredos"))
    (PASTA / "docker-compose.yml").write_text(bloco("image: mysql"))
    t = time.time(); up, saude = bloco("api/saude").strip().split("\n"); sh(up + " 2>&1", cwd=PASTA)
    esperar(lambda: subprocess.run(["bash", "-c", saude], capture_output=True, text=True).stdout.strip() == 'ok', 90, 1); print("no ar em", round(time.time() - t), "s")
    # proxy pelo mailcow: junta o acréscimo como a pessoa faria
    y = (PASTA / "docker-compose.yml").read_text(); extra = bloco("mailcowdockerized_mailcow-network")
    y = y.replace("    environment:\n      TZ:", "    networks: [default, mailcow]\n    environment:\n      TZ:", 1) + "\n" + extra[extra.index("networks:\n  mailcow"):]
    (PASTA / "docker-compose.yml").write_text(y); sh("docker compose up -d 2>&1", cwd=PASTA)
    n = bloco("server_name webmail").replace("webmail.empresa.com.br", "webmail.atelie.test").replace("443 ssl", "8443 ssl")
    (MC / "data/conf/nginx/hmail.conf").write_text(n); print(sh("docker exec mailcowdockerized-nginx-mailcow-1 nginx -t && docker exec mailcowdockerized-nginx-mailcow-1 nginx -s reload"))
    esperar(lambda: "ok" in subprocess.run(["curl", "-sk", "--resolve", "webmail.atelie.test:8443:127.0.0.1", "https://webmail.atelie.test:8443/api/saude"], capture_output=True, text=True).stdout, 30, 1); print("pelo mailcow, com HTTPS: ok")
    print(sh(bloco("grep codigo"))); print(sh(bloco("mysqldump")), sh("ls -la /srv/hmail/*.gz; gzip -dc /srv/hmail/*.gz | grep -c 'CREATE TABLE'"))


def apagar():
    (MC / "data/conf/nginx/hmail.conf").unlink(missing_ok=True); sh("docker exec mailcowdockerized-nginx-mailcow-1 nginx -s reload")
    if PASTA.exists(): sh("docker compose down 2>&1", cwd=PASTA); sh("rm -r /srv/hmail")


globals()[sys.argv[1]]()
