// Confere se todo texto da interface e toda resposta do servidor têm tradução. Roda sem o Hmail no ar:
//   docker run --rm -v $PWD:/p -w /p node:24-alpine node teste/idiomas.mjs [lista]
import fs from "node:fs";
const I = "interface/src/", chaves = new Map(), por = (k, f) => chaves.has(k) || chaves.set(k, f);
/** Lê uma string ou um molde a partir de i. Nos moldes, entra também no que está entre ${}. */
function ler(s, i, f) {
  if (s[i] !== "`") { const m = /^"(?:[^"\\]|\\.)*"/.exec(s.slice(i)); return m && por(JSON.parse(m[0]), f); }
  let k = "", n = 0;
  for (i++; s[i] !== "`"; i++) {
    if (s[i] === "\\") { k += Function(`return "${s.slice(i, i + (s[i + 1] === "u" ? 6 : 2))}"`)(); i += s[i + 1] === "u" ? 5 : 1; continue; }
    if (s.startsWith("${", i)) { let v = 1; k += `{${n++}}`; for (i += 2; v; i++) { if (s[i] === "`") i = fim(s, i); else if (s[i] === "{") v++; else if (s[i] === "}") v--; } i--; } else k += s[i];
  }
  por(k, f);
}
function fim(s, i) { for (i++; s[i] !== "`"; i++) { if (s[i] === "\\") i++; else if (s.startsWith("${", i)) { let v = 1; for (i += 2; v; i++) { if (s[i] === "`") i = fim(s, i); else if (s[i] === "{") v++; else if (s[i] === "}") v--; } i--; } } return i; }
for (const f of fs.readdirSync(I).filter((x) => /\.tsx?$/.test(x) && !["en.ts", "idioma.ts"].includes(x))) { const s = fs.readFileSync(I + f, "utf8"); for (const m of s.matchAll(/(?<![\w.$])tr(?:\((?=")|(?=`))/g)) ler(s, m.index + m[0].length, f); }
// O que o servidor responde à pessoa, e o que ele diz fora dos erros.
for (const k of ["algo deu errado; tente de novo", "banco fora do ar", "entre na sua conta", "método não aceito", "não encontrado", "o servidor de e-mail não respondeu; tente de novo em instantes", "o servidor de envio não respondeu",
  "Servidor de contatos respondendo", "este domínio não existe", "este endereço não existe", "não foi possível salvar", "pedido recusado", "o servidor recusou a mensagem por enquanto: {0}", "o servidor recusou o destinatário {0}: {1}", "Conexão segura e servidor respondendo", "mailcow {0}, chave de leitura e escrita", "Mensagem de teste enviada para {0}", "não foi possível enviar a foto", "O filtro foi aplicado só em parte das mensagens antigas. Tente de novo."]) por(k, "servidor");
for (const d of ["api", "agenda", "correio", "filtros", "busca", "mailcow", "contatos", "notas", "admin", "config", "sessao"].map((x) => `servidor/interno/${x}/`).filter((d) => fs.existsSync(d))) for (const f of fs.readdirSync(d).filter((x) => x.endsWith(".go") && !x.endsWith("_test.go"))) {
  const s = fs.readFileSync(d + f, "utf8");
  if (f === "imagem.go") continue;
  for (const m of s.matchAll(/(?:ErrPedido\(|erroStatus\{[^"\n{}]*?,\s*|errors\.New\(|fmt\.Errorf\((?=".*(?:\)|%[qsd]))|conferido\{[^"\n]*?)(?:fmt\.Sprintf\()?(?=")/g)) {
    let n = 0, k = "", i = m.index + m[0].length;
    for (;;) { // "texto " + valor + " mais texto"
      const l = /^"(?:[^"\\]|\\.)*"/.exec(s.slice(i)); if (!l) break;
      k += JSON.parse(l[0]).replace(/%[a-z]/g, () => `{${n++}}`); i += l[0].length;
      const v = /^ \+ ([^"\n]*?)(?: \+ (?=")|[,)}\n])/.exec(s.slice(i)); if (!v) break;
      k += `{${n++}}`; i += v[0].length; if (!/ \+ $/.test(v[0])) break;
    }
    if (/\p{L}{3}/u.test(k) && / /.test(k)) por(k, f);
  }
}
const lerDic = (arquivo) => {
  const s = fs.readFileSync(I + arquivo, "utf8");
  return Function(s.replace(/: Record<string, string> =/, " =").replace("export default", "return"))();
};
const buracos = (s) => [...s.matchAll(/\{\d\}/g)].map((x) => x[0]).sort().join();
let falhas = 0;
for (const nome of ["en", "de"]) {
  const dic = lerDic(nome + ".ts");
  const faltam = [...chaves].filter(([k]) => !(k in dic));
  const tortas = Object.entries(dic).filter(([k, v]) => [...buracos(v).split(",")].some((x) => x && !k.includes(x)));
  const sobram = Object.keys(dic).filter((k) => !chaves.has(k));
  console.log(`-- ${nome} --`);
  if (process.argv[2] === "lista") { fs.writeFileSync("/dev/stdout", faltam.map(([k, f]) => f + "\t" + JSON.stringify(k)).join("\n") + "\n"); }
  for (const [k, f] of faltam) console.log(`  FALHOU sem tradução (${f}): ${k}`);
  for (const [k] of tortas) console.log(`  FALHOU a tradução usa um valor que não existe: ${k}`);
  if (sobram.length) console.log("sem uso:", sobram.length, process.argv[2] === "sobras" ? sobram : "");
  console.log(`${chaves.size} textos; falhas (${nome}): ${faltam.length + tortas.length}`);
  falhas += faltam.length + tortas.length;
}
process.exit(falhas ? 1 : 0);
