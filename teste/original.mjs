// "Mostrar original" e desativar o desfazer envio: node teste/original.mjs [chromium|firefox|webkit] [pagina,casos,grande,celular,desfazer]
// Antes: python3 teste/original.py. Usa ana e envia para bruno.
import * as pw from "playwright";
const [nav = "chromium", quais = "pagina,casos,grande,celular,desfazer"] = process.argv.slice(2);
const URL_A = "http://127.0.0.1:20000/", FOTOS = process.env.FOTOS, U = Date.now().toString(36) + nav[0];
let falhas = 0;
const ok = (n, c, x = "") => { if (!c) falhas++; console.log(`${c ? "  ok   " : "  FALHOU "}${n} ${c ? "" : x}`); };
const b = await pw[nav].launch();
async function entrar(op = {}) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", viewport: { width: 1600, height: 1000 }, ...op }), p = await c.newPage();
  c.setDefaultTimeout(nav === "webkit" ? 30000 : 9000); const erros = []; c.on("page", (q) => q.on("pageerror", (e) => erros.push(e.message))); c.on("console", (m) => { if (m.type() === "error" && !/401|Blocked script execution in .about:srcdoc/.test(m.text())) erros.push(m.text()); });
  p.fim = async () => { ok("sem erros no console", !erros.length, erros.join(" | ")); await c.close(); };
  await p.goto(URL_A); await p.getByLabel("Usuário").fill("ana"); await p.getByLabel("Senha", { exact: true }).fill(process.env.SENHA); await p.getByRole("button", { name: "Entrar" }).click(); await p.locator(".linha").first().waitFor();
  p.api = (m, q, corpo) => p.evaluate(async ([m, q, corpo]) => (await fetch("/api" + q, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: corpo && JSON.stringify(corpo) })).json(), [m, q, corpo]);
  p.original = async (assunto) => {
    await p.goto(URL_A + "#entrada"); await p.locator(".linha", { hasText: assunto }).first().locator(".linha-link").click(); await p.locator(".mensagem").first().waitFor();
    await p.getByRole("button", { name: "Mais opções da mensagem" }).or(p.locator(".mensagem").getByRole("button", { name: /^Mais/ })).last().click(); const [q] = await Promise.all([c.waitForEvent("page"), p.getByRole("menuitem", { name: "Mostrar original" }).click()]); await q.locator("pre").waitFor(); return q;
  };
  return p;
}
const quadro = (q) => q.locator("tr").evaluateAll((ts) => Object.fromEntries(ts.map((t) => [t.cells[0].innerText, t.cells[1].innerText.replace(/\s+/g, " ")])));
const foto = (q, n) => FOTOS && q.screenshot({ path: `${FOTOS}/orig-${n}.png` });
const lerCopia = async (q) => { await q.evaluate(() => { const t = document.createElement("textarea"); document.body.append(t); t.focus(); window.cola = new Promise((r) => t.addEventListener("paste", (e) => { e.preventDefault(); r(e.clipboardData.getData("text/plain")); })); }); await q.keyboard.press("ControlOrMeta+v"); return q.evaluate(() => window.cola); };

const partes = {
  async pagina() {
    const p = await entrar(), q = await p.original("Original completa"), t = await quadro(q);
    ok("abre em outra aba, com o quadro em ordem", Object.keys(t).join() === "ID da mensagem,Criado em:,De:,Para:,Assunto:,SPF:,DKIM:,DMARC:", Object.keys(t).join());
    ok("identificação", /^<orig.*@loja\.test>$/.test(t["ID da mensagem"]) && t["De:"] === "Loja <nao-responda@loja.test>" && t["Para:"] === "Ana Souza <ana@empresa-a.test>" && t["Assunto:"] === "Original completa", JSON.stringify(t));
    ok("data e tempo até a entrega", /^\d+ de \S+ de \d{4} às \d\d:\d\d \(entregue após \d segundos\)$/.test(t["Criado em:"]), t["Criado em:"]);
    ok("SPF, DKIM e DMARC", t["SPF:"] === "PASS com o IP 159.183.81.70 Saiba mais" && t["DKIM:"] === "'PASS' com o domínio loja.test Saiba mais" && t["DMARC:"] === "'PASS' Saiba mais", JSON.stringify(t));
    ok("o código aparece como texto, sem executar", (await q.locator("pre").innerText()).includes("<script>alert(1)</script>") && !(await q.locator("pre script").count())); await foto(q, "pagina");
    ok("rodapé", /Hmail - Versão \d+\.\d+\.\d+ - Desenvolvido por Henrique Fagundes/.test(await q.locator("footer").innerText()));
    await q.getByRole("button", { name: "Copiar para a área de transferência" }).click(); await q.getByText("Copiado").waitFor(); const c = await lerCopia(q); ok("copiar leva a mensagem inteira", c.includes("Message-ID: <orig") && c.includes("Seu pedido saiu.") && c.startsWith("Return-Path"), c.slice(0, 80));
    const [d] = await Promise.all([q.waitForEvent("download"), q.getByRole("link", { name: "Baixar mensagem original" }).click()]); ok("baixar", d.suggestedFilename() === "mensagem.eml", d.suggestedFilename());
    await q.evaluate(() => localStorage.setItem("hmail.tema", "escuro")); await q.reload(); await q.locator("pre").waitFor(); await foto(q, "escuro"); await q.evaluate(() => localStorage.setItem("hmail.tema", "claro"));
    await p.fim();
  },
  async casos() {
    const p = await entrar(); let q = await p.original("Original reprovada"), t = await quadro(q);
    ok("reprovações", t["SPF:"].startsWith("SOFTFAIL com o IP 159.183.81.70") && t["DKIM:"].startsWith("'NONE'") && t["DMARC:"].startsWith("'FAIL'") && (await q.locator(".ruim").count()) === 2 && t["Criado em:"].endsWith("(entregue após 2 horas)"), JSON.stringify(t)); await q.close();
    q = await p.original("Original forjada"); t = await quadro(q); ok("um PASS escrito por quem enviou não aparece", !t["SPF:"] && !t["DKIM:"] && !t["DMARC:"], JSON.stringify(t));
    await q.goto(URL_A + "original/999999999"); await q.getByRole("link", { name: "Ir para o Hmail" }).waitFor(); ok("mensagem que não existe avisa", true);
    await p.context().clearCookies(); await q.reload(); await q.getByText("Entre no Hmail para ver esta mensagem.").waitFor(); ok("sem entrar, não mostra nada", !(await q.locator("pre").count())); await p.context().close();
  },
  async grande() {
    const p = await entrar(), q = await p.original("Original grande"); const t0 = Date.now(); await q.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r)))); ok("a grande não trava a página", Date.now() - t0 < (nav === "webkit" ? 4000 : 1500), Date.now() - t0); ok("a grande mostra só o começo e avisa", (await q.locator("pre").evaluate((x) => x.textContent.length)) === 1 << 19 && await q.getByText("aqui aparece só o começo").isVisible());
    await q.getByRole("button", { name: /^Copiar/ }).click(); await q.getByText("Copiado").waitFor(); ok("mas copia tudo", (await lerCopia(q)).trimEnd().endsWith("FIM DE TUDO")); await p.fim();
  },
  async celular() {
    const p = await entrar({ viewport: { width: 390, height: 780 }, ...(nav === "firefox" ? {} : { isMobile: true }), hasTouch: true }), q = await p.original("Original completa");
    ok("cabe na tela do celular", await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await foto(q, "celular"); await p.fim();
  },
  async desfazer() {
    const p = await entrar(); await p.api("PUT", "/preferencias", { desfazer: 20, simples: false, cheia: false, assinaturaNova: "" });
    const tela = async () => { await p.goto(URL_A + "#configuracoes/geral"); await s.waitFor(); }, s = p.getByRole("combobox", { name: "Período de cancelamento de envio" }), por = async (v) => { await s.selectOption(v); await p.getByRole("button", { name: "Salvar alterações" }).click(); await p.getByText("Suas preferências foram salvas.").waitFor(); };
    await tela(); await p.reload(); await s.waitFor(); ok("começa ligado, com o tempo escolhido", await s.inputValue() === "20"); await foto(p, "ligado");
    await s.selectOption("0"); await foto(p, "desligado"); await por("0"); await tela(); await p.reload(); await s.waitFor(); ok("desativado continua depois de recarregar", await s.inputValue() === "0");
    const mandar = async (a) => { await p.getByRole("button", { name: "Escrever" }).first().click(); const j = p.locator(".janela"); await j.waitFor(); await j.getByLabel("Para", { exact: true }).fill("bruno@empresa-a.test"); await p.keyboard.press("Enter"); await j.getByLabel("Assunto").fill(a); const f = j.frameLocator(".editor iframe").locator("body"); await f.click(); await p.keyboard.type("oi"); await j.getByRole("button", { name: "Enviar", exact: true }).click(); return Date.now(); };
    const t = await mandar("Sem espera " + U); await p.getByRole("button", { name: "Ver mensagem" }).waitFor(); const dt = Date.now() - t; ok("sai na hora, sem o botão Desfazer", dt < 5000 && !(await p.getByRole("button", { name: "Desfazer", exact: true }).count()), dt);
    await tela(); await por("5"); await mandar("Com espera " + U); await p.getByRole("button", { name: "Desfazer", exact: true }).click(); await p.locator(".janela").waitFor(); ok("e o Desfazer volta a funcionar", true); await p.locator(".janela").getByRole("button", { name: /^Descartar/ }).click(); await p.waitForTimeout(500);
    await p.fim();
  },
};
for (const n of quais.split(",")) { console.log(n); try { await partes[n](); } catch (e) { ok(n, false, e.stack.slice(0, 700)); } }
console.log(falhas + " falhas"); await b.close(); process.exit(falhas ? 1 : 0);
