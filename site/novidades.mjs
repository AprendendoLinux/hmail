// Escreve as páginas de novidades nas três línguas a partir de notas/*.md: node site/novidades.mjs PASTA_DO_SITE PASTA_DAS_NOTAS
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
const [site, notas] = process.argv.slice(2);
const datas = Object.fromEntries(readFileSync(`${notas}/datas.txt`, "utf8").trim().split("\n").map((l) => l.split(" ")));
const num = (v) => v.slice(1).split(".").reduce((a, x) => a * 1000 + Number(x), 0);
const versoes = readdirSync(notas).filter((f) => /^v[\d.]+\.md$/.test(f)).map((f) => f.slice(0, -3)).filter((v) => num(v) >= 7000).sort((a, b) => num(b) - num(a));
const puro = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const dentro = (s) => puro(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, t, u) => /github\.com/.test(u) ? t : `<a href="${u}">${t}</a>`).replace(/&lt;(https?:[^&]+)&gt;/g, '<a href="$1">$1</a>');
function html(md) {
  let s = "", lista = ""; const fechar = () => { if (lista) s += `</${lista}>`; lista = ""; };
  for (const l of md.split("\n")) {
    const i = l.match(/^(-|\d+\.) (.*)/);
    if (i) { const t = i[1] === "-" ? "ul" : "ol"; if (lista !== t) { fechar(); s += `<${t}>`; lista = t; } s += `<li>${dentro(i[2])}</li>`; continue; }
    if (!l.trim()) continue; fechar();
    s += l.startsWith("#") ? `<h3>${dentro(l.replace(/^#+ /, ""))}</h3>` : `<p>${dentro(l)}</p>`;
  }
  fechar(); return s + "\n";
}
const LINGUAS = [
  { l: "pt", x: "", f: "novidades", data: "pt-BR", versao: "Versão", titulo: "Novidades do Hmail", h1: "Novidades", resumo: "O que mudou em cada versão do Hmail.", antes: "Versões anteriores", parte: (t) => t.split(/^---$/m)[0] },
  { l: "en", x: "-en", f: "en/news", data: "en-US", versao: "Version", titulo: "What's new in Hmail", h1: "What's new", resumo: "What changed in each version of Hmail.", antes: "Earlier versions", parte: (t) => t.match(/^\*\*In English\.\*\* ([\s\S]*?)(?=^\*\*Auf Deutsch|$(?![\s\S]))/m)?.[1] },
  { l: "de", x: "-de", f: "de/neues", data: "de-DE", versao: "Version", titulo: "Neues in Hmail", h1: "Neues", resumo: "Was sich in jeder Version von Hmail geändert hat.", antes: "Frühere Versionen", parte: (t) => t.match(/^\*\*Auf Deutsch\.\*\* ([\s\S]*)/m)?.[1], fim: '<p>Was sich davor geändert hat, steht auf der <a href="/en/news/">englischen Seite</a>.</p>' },
];
for (const g of LINGUAS) {
  const partes = versoes.map((v) => [v, g.parte(readFileSync(`${notas}/${v}.md`, "utf8"))]).filter(([, t]) => t?.trim()).map(([v, t]) => `<section id="${v}"><h2>${g.versao} ${v.slice(1)}</h2>${datas[v] ? `<p class="suave miudo">${new Date(datas[v] + "T12:00Z").toLocaleDateString(g.data, { day: "numeric", month: "long", year: "numeric" })}</p>` : ""}${html(t.trim())}</section>\n`);
  if (!partes.length) throw new Error("sem notas em " + g.l);
  mkdirSync(`${site}/${g.f}`, { recursive: true });
  writeFileSync(`${site}/${g.f}/index.html`, `<!--#set var="titulo" value="${g.titulo}" --><!--#set var="resumo" value="${g.resumo}" --><!--#set var="pt" value="/novidades/" --><!--#set var="en" value="/en/news/" --><!--#set var="de" value="/de/neues/" --><!--#set var="pagina" value="novidades" -->
<!--#include virtual="/partes/topo${g.x}.html" -->
<main id="conteudo" class="mural leitura">
<h1>${g.h1}</h1>
${partes.slice(0, 5).join("")}${partes.length > 5 ? `<details><summary>${g.antes}</summary>\n${partes.slice(5).join("")}</details>\n` : ""}${g.fim || ""}
</main>
<!--#include virtual="/partes/rodape${g.x}.html" -->
`);
}
