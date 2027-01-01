// A seta das respondidas na tela, depois de python3 teste/respondida.py. Uso: node respondida.mjs [chromium|firefox|webkit]
import * as pw from "playwright";
const NAV = process.argv[2] || "chromium", FOTOS = process.env.FOTOS || "/w/shots", URL = "http://127.0.0.1:20000/"; let falhas = 0;
const ok = (n, c, x = "") => { if (!c) falhas++; console.log(`${c ? "  ok   " : "FALHOU "}${n} ${x}`); };
const b = await pw[NAV].launch();
for (const [nome, op] of [["mesa", { viewport: { width: 1366, height: 768 } }], ["escuro", { viewport: { width: 1366, height: 768 }, colorScheme: "dark" }], ["cel", { viewport: { width: 390, height: 844 }, hasTouch: true }]]) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...op }), p = await c.newPage(), erros = []; p.setDefaultTimeout(9000); p.on("pageerror", (e) => erros.push(e.message));
  await p.goto(URL); await p.getByLabel("Usuário").fill("dora@empresa-a.test"); await p.getByLabel("Senha", { exact: true }).fill(process.env.SENHA); await p.getByRole("button", { name: "Entrar" }).click(); await p.locator(".linha").first().waitFor();
  await p.evaluate((tema) => fetch("/api/preferencias", { method: "PUT", headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: JSON.stringify({ tema }) }), nome === "escuro" ? "escuro" : "claro"); await p.reload(); await p.locator(".linha").first().waitFor();
  const l = (t) => p.locator(".linha", { has: p.locator(".assunto", { hasText: t }) }).first(), r = l(/^Responder /), i = l(/^Encaminhar /), d = l(/^As duas /), o = l(/^Só rascunho /);
  await r.waitFor(); await r.scrollIntoViewIfNeeded();
  ok(`${nome}: respondida tem uma seta, com nome`, (await r.locator(".ja-feito").count()) === 1 && (await r.getByRole("img", { name: "Respondida" }).count()) === 1);
  ok(`${nome}: encaminhada`, (await i.getByRole("img", { name: "Encaminhada" }).count()) === 1 && (await i.locator(".ja-feito").count()) === 1); ok(`${nome}: as duas`, (await d.locator(".ja-feito").count()) === 2); ok(`${nome}: as outras não têm`, (await o.locator(".ja-feito").count()) === 0);
  const nomeEm = (x) => x.locator(".quem").evaluate((q) => { const w = document.createTreeWalker(q, NodeFilter.SHOW_TEXT), g = document.createRange(); g.selectNodeContents(w.nextNode()); return g.getBoundingClientRect().x; }), caixa = (x) => x.boundingBox();
  const s = await caixa(r.locator(".ja-feito")), e = await caixa(r.locator(".estrela")), n = await nomeEm(r), sem = await nomeEm(o), q = await caixa(r.locator(".quem")), lr = await caixa(r), lo = await caixa(o);
  ok(`${nome}: fica antes do nome, que vai para a direita`, (nome === "cel" || s.x >= e.x + e.width - 2) && s.x + s.width <= n && n - sem > 20 && n - sem < 40, `${Math.round(n - sem)}px`);
  ok(`${nome}: no meio da linha do nome, sem mudar a altura`, Math.abs(s.y + s.height / 2 - (q.y + q.height / 2)) < 3 && Math.abs(lr.height - lo.height) < 1, `${(s.y + s.height / 2 - q.y - q.height / 2).toFixed(1)} ${lr.height} ${lo.height}`);
  ok(`${nome}: sem erros`, !erros.length, erros.join()); await p.screenshot({ path: `${FOTOS}/respondida-${NAV}-${nome}.png` }); await c.close();
}
await b.close(); console.log("falhas:", falhas); process.exit(falhas ? 1 : 0);
