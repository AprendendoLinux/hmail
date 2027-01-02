"""Grava em site/demo/dados os dados fictícios da demonstração do site, a partir da caixa de teste/demonstracao.py.

Uso: python3 teste/demonstracao.py PORTA [en|de] e, em seguida, python3 teste/gravar_demonstracao.py PORTA [en|de],
com o Hmail atendendo 127.0.0.1:PORTA para o domínio atelie.test. Só precisa rodar quando os textos mudarem."""
import json, pathlib, sys, urllib.parse
from datetime import datetime, timezone
from comum import Api, RAIZ

L = next((x for x in sys.argv[2:] if x in ("en", "de")), "pt"); D = RAIZ / "site/demo/dados"; a = Api(int(sys.argv[1])); assert a.entrar("helena")[0] == 200
def g(r): s, x = a("GET", r); assert s == 200, (r, s, x); return x
eu = g("/eu"); pastas = g("/pastas?individual=0"); agendas = g("/agendas"); f = "&fuso=America/Sao_Paulo"
msgs, vistos = [], set()
for v in ("todos", "lixeira", "spam"):
    for c in g(f"/conversas?visao={v}&individual=0&fuso=180&por=100")["conversas"]:
        for m in g(f"/conversas/{c['id']}?visao={v}&individual=0"):
            if m["id"] in vistos: continue
            vistos.add(m["id"]); k = g(f"/mensagens/{m['id']}/corpo"); partes = []
            for p in k["partes"]:
                _, b = a("GET", f"/mensagens/{m['id']}/partes/{p['n']}"); b = b if isinstance(b, bytes) else json.dumps(b).encode()
                nome = f"{L}-{p['nome']}"; (D / nome).write_bytes(b); partes.append({**p, "arquivo": nome})
            msgs.append({**{x: m[x] for x in ("id", "assunto", "de", "para", "cc", "data", "lida", "estrela", "importante", "previa", "nomes")},
                         "conversa": c["id"], "pastas": [e["id"] for e in m["etiquetas"]], "html": k["html"], "texto": k["texto"], "partes": partes, "messageId": k["messageId"]})
ev = g("/agenda/eventos?de=2026-12-01&ate=2027-02-28" + f + "".join("&agenda=" + urllib.parse.quote(x["id"]) for x in agendas))
assert not ev["falhas"] and not any(e["repete"] for e in ev["eventos"]), "um evento que se repete viria uma vez por dia"
r = {"gravado": datetime.now(timezone.utc).isoformat(), "semana": "2027-01-04", "eu": eu, "pastas": pastas, "msgs": msgs, "contatos": g("/contatos"), "agendas": agendas, "eventos": ev["eventos"],
     "tarefas": g("/tarefas?fuso=America/Sao_Paulo"), "notas": g("/notas")}
(D / f"{L}.json").write_text(json.dumps(r, ensure_ascii=False, separators=(",", ":")))
print(L, len(msgs), "mensagens,", len(ev["eventos"]), "eventos,", len(r["tarefas"]), "tarefas,", len(r["notas"]["notas"]), "notas,", len(r["contatos"]), "contatos,", (D / f"{L}.json").stat().st_size, "bytes")
