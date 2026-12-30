// Imagens de fora e imagem no texto: node teste/imagens.mjs [chromium|firefox|webkit] [fora,texto,resposta,assinatura,celular]
// Antes: python3 teste/imagens.py. Usa ana e envia para bruno.
import * as pw from "playwright";
import zlib from "node:zlib";
const [nav = "chromium", quais = "fora,texto,resposta,assinatura,celular"] = process.argv.slice(2);
const URL_A = "http://127.0.0.1:20000/", FOTOS = process.env.FOTOS, U = Date.now().toString(36) + nav[0];
let falhas = 0;
const ok = (n, c, x = "") => { if (!c) falhas++; console.log(`${c ? "  ok   " : "  FALHOU "}${n} ${c ? "" : x}`); };
/** Um PNG de verdade, com um degradê, do tamanho pedido. */
function png(w, h) {
  const l = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) l.set([(x * 200 / w) | 0, 90, (y * 200 / h) | 0], y * (w * 3 + 1) + 1 + x * 3);
  const p = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), r = Buffer.alloc(b.length + 8); r.writeUInt32BE(d.length); b.copy(r, 4); r.writeUInt32BE(zlib.crc32(b), b.length + 4); return r; }, c = Buffer.alloc(13); c.writeUInt32BE(w); c.writeUInt32BE(h, 4); c.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), p("IHDR", c), p("IDAT", zlib.deflateSync(l)), p("IEND", Buffer.alloc(0))]);
}
const b = await pw[nav].launch();
async function entrar(op, nome) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...op }), p = await c.newPage();
  p.setDefaultTimeout(9000); p.erros = []; p.pedidas = [];
  p.on("console", (m) => { if (m.type() === "error" && !/401|Blocked script execution in .about:srcdoc/.test(m.text())) p.erros.push(m.text()); }); p.on("pageerror", (e) => p.erros.push(e.message));
  await p.route("**/api/imagem?**", (r) => { p.pedidas.push(r.request().url()); r.fulfill({ contentType: "image/png", body: png(300, 120) }); });
  p.foto = (n) => FOTOS && p.screenshot({ path: `${FOTOS}/img-${nome}-${n}.png` });
  await p.goto(URL_A); await p.getByLabel("Usuário").fill("ana"); await p.getByLabel("Senha", { exact: true }).fill(process.env.SENHA); await p.getByRole("button", { name: "Entrar" }).click(); await p.locator(".linha").first().waitFor();
  p.api = (m, c, corpo) => p.evaluate(async ([m, c, corpo]) => (await fetch("/api" + c, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: corpo && JSON.stringify(corpo) })).json(), [m, c, corpo]);
  await p.api("PUT", "/preferencias", { imagens: false, simples: false, cheia: false, assinaturas: [], assinaturaNova: "", assinaturaResposta: "" }); await p.reload(); await p.locator(".linha").first().waitFor();
  return p;
}
const pr = (f) => f.locator(".barra-foto"), bt = (f, n) => pr(f).getByRole("button", { name: n, exact: true });
const larg = (i) => i.evaluate((x) => Math.round(x.getBoundingClientRect().width));
async function escrever(p, foto) {
  await p.getByRole("button", { name: "Escrever" }).first().click(); const j = p.locator(".janela"); await j.waitFor(); const c = j.frameLocator(".editor iframe").locator("body"); await c.click(); await p.keyboard.type("Antes");
  await p.keyboard.press("Enter"); await j.getByLabel("Inserir foto", { exact: true }).last().setInputFiles({ name: "obra.png", mimeType: "image/png", buffer: foto }); const i = c.locator("img"); await i.waitFor(); await c.locator("img[width]").waitFor(); return { j, c, i };
}
const encosta = async (p, i) => { const a = await i.evaluate((x) => { const r = x.getBoundingClientRect(), q = x.ownerDocument.defaultView.frameElement.getBoundingClientRect(); return [r.x + q.x, r.y + q.y, r.width, r.height]; }), c = await p.locator(".contorno-foto").boundingBox(); return [c.x, c.y, c.width, c.height].every((v, k) => Math.abs(v - a[k]) < 1.5); };
async function puxar(p, canto, dx, dy) { const a = await p.locator(".alca." + canto).boundingBox(), x = a.x + a.width / 2, y = a.y + a.height / 2; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 }); await p.mouse.move(x + dx, y + dy, { steps: 3 }); await p.mouse.up(); }

const partes = {
  async fora() {
    const p = await entrar({ viewport: { width: 1366, height: 900 } }, "fora"), q = p.frameLocator(".conteudo-email");
    const abrir = async () => { await p.goto(URL_A + "#entrada"); await p.locator(".linha", { hasText: "Imagem de fora" }).first().locator(".linha-link").click(); await q.getByText("Oferta").waitFor(); await p.waitForTimeout(400); };
    await abrir(); ok("por padrão, pergunta e não busca nada", (await p.getByRole("button", { name: "Exibir agora" }).count()) === 1 && !p.pedidas.length);
    await p.goto(URL_A + "#configuracoes/geral"); await p.getByText("Imagens", { exact: true }).scrollIntoViewIfNeeded(); await p.foto("opcao"); await p.getByLabel("Sempre exibir imagens externas").check(); await p.getByRole("button", { name: "Salvar alterações" }).click(); await p.getByText("Suas preferências foram salvas.").waitFor();
    await abrir(); await p.waitForFunction(() => document.querySelector(".conteudo-email").contentDocument.querySelector("img")?.naturalWidth === 300); ok("ligada, mostra sem perguntar e pelo servidor do Hmail", (await p.getByRole("button", { name: "Exibir agora" }).count()) === 0 && p.pedidas.length > 0); await p.foto("exibida");
    await p.reload(); await q.getByText("Oferta").waitFor(); await p.goto(URL_A + "#configuracoes/geral"); ok("a escolha fica guardada na conta", await p.getByLabel("Sempre exibir imagens externas").isChecked());
    p.pedidas.length = 0; await p.goto(URL_A + "#spam"); await p.locator(".linha", { hasText: "Spam com imagem" }).first().locator(".linha-link").click(); await q.getByText("Oferta").waitFor(); await p.waitForTimeout(400); ok("no spam continua bloqueada", (await p.getByRole("button", { name: "Exibir agora" }).count()) === 1 && !p.pedidas.length);
    await p.goto(URL_A + "#configuracoes/geral"); await p.getByLabel("Perguntar antes de exibir imagens externas").check(); await p.getByRole("button", { name: "Salvar alterações" }).click(); await p.getByText("Suas preferências foram salvas.").waitFor(); await abrir(); ok("desligada, volta a perguntar", (await p.getByRole("button", { name: "Exibir agora" }).count()) === 1);
    ok("sem erros no console", !p.erros.length, p.erros.join(" | ")); await p.context().close();
  },
  async texto() {
    const p = await entrar({ viewport: { width: 1366, height: 900 } }, "texto"), { j, c, i } = await escrever(p, png(900, 1200));
    const l0 = await larg(i), alt = await j.locator(".editor").evaluate((e) => e.clientHeight); ok("foto grande já entra cabendo na janela", l0 < 520 && l0 * 4 / 3 <= alt && l0 > 100, `${l0} ${alt}`);
    await i.click(); await pr(j).waitFor(); ok("as cinco opções, na ordem", (await pr(j).getByRole("button").allInnerTexts()).join() === "Pequeno,Melhor ajuste,Tamanho original,Editar texto alternativo,Remover"); ok("4 alças em volta da imagem", (await p.locator(".alca").count()) === 4 && await encosta(p, i)); await p.foto("escolhida");
    await bt(j, "Pequeno").click(); ok("Pequeno", (await larg(i)) === 150 && await encosta(p, i), await larg(i)); await p.foto("pequena");
    await puxar(p, "se", 90, 20); const l1 = await larg(i); ok("puxar o canto aumenta, na proporção", Math.abs(l1 - 240) < 3 && await i.evaluate((x) => Math.abs(x.height / x.width - 4 / 3) < 0.02) && await encosta(p, i), l1);
    await puxar(p, "no", 0, 80); ok("puxar o canto de cima para baixo diminui", Math.abs((await larg(i)) - 180) < 3, await larg(i));
    await bt(j, "Melhor ajuste").click(); ok("Melhor ajuste", Math.abs((await larg(i)) - l0) < 2, await larg(i));
    await bt(j, "Tamanho original").click(); ok("Tamanho original, com rolagem", (await larg(i)) === 900); await p.foto("original"); await c.evaluate((x) => x.ownerDocument.defaultView.scrollTo(100, 200)); await p.waitForTimeout(150); ok("o contorno acompanha a rolagem e a barra continua à vista", await encosta(p, i) && await pr(j).isVisible());
    await bt(j, "Melhor ajuste").click(); await bt(j, "Editar texto alternativo").click(); const ta = p.getByLabel("Texto alternativo", { exact: true }); ok("texto alternativo começa com o nome do arquivo", (await ta.inputValue()) === "obra.png"); await p.foto("alternativo"); await ta.fill("A obra em dezembro"); await p.getByRole("button", { name: "Aplicar" }).click(); ok("texto alternativo aplicado", (await i.getAttribute("alt")) === "A obra em dezembro");
    await ta.waitFor({ state: "detached" }); await bt(j, "Editar texto alternativo").click(); await p.keyboard.press("Escape"); await ta.waitFor({ state: "detached" }); ok("Esc fecha só o quadro do texto alternativo", await j.isVisible());
    await i.click(); await p.keyboard.press("Escape"); await pr(j).waitFor({ state: "detached" }); ok("Esc tira a escolha, sem fechar a janela", await j.isVisible());
    await i.click(); await p.keyboard.type("depois"); ok("digitar com a imagem escolhida não a apaga", (await i.count()) === 1 && (await c.innerText()).includes("depois"), await c.innerHTML());
    await i.click(); await bt(j, "Remover").click(); ok("Remover", (await i.count()) === 0 && (await pr(j).count()) === 0); await p.keyboard.press("Control+z"); await p.waitForTimeout(200); ok("Ctrl+Z traz a imagem de volta", (await i.count()) === 1);
    await i.click(); await p.keyboard.press("Delete"); ok("Delete também apaga", (await i.count()) === 0); await p.keyboard.press("Control+z"); await p.waitForTimeout(200);
    await i.click(); await bt(j, "Pequeno").click(); await puxar(p, "ne", 50, 0); const fim = await larg(i); await j.getByLabel("Assunto").click(); await pr(j).waitFor({ state: "detached" }); ok("clicar fora tira a escolha", true);
    await j.getByLabel("Assunto").fill("Foto " + U); await j.locator(".dest-fechado, .dest input").first().click(); await j.getByLabel("Para", { exact: true }).fill("bruno@empresa-a.test"); await p.keyboard.press("Tab"); await j.getByRole("button", { name: "Enviar", exact: true }).click(); await p.getByText("Mensagem enviada").waitFor({ timeout: 15000 });
    ok("sem erros no console", !p.erros.length, p.erros.join(" | ")); await p.waitForTimeout(6500); await p.context().close();
    const q = await (await b.newContext({ locale: "pt-BR" })).newPage(); await q.goto(URL_A); await q.getByLabel("Usuário").fill("bruno"); await q.getByLabel("Senha", { exact: true }).fill(process.env.SENHA); await q.getByRole("button", { name: "Entrar" }).click(); await q.locator(".linha", { hasText: "Foto " + U }).locator(".linha-link").click({ timeout: 15000 });
    const r = q.frameLocator(".conteudo-email").locator("img"); await r.waitFor(); const h = await r.evaluate((x) => [x.getAttribute("width"), x.alt, x.style.maxWidth, [...x.attributes].some((a) => a.name.startsWith("data-"))]); await q.waitForTimeout(500);
    ok("chega com o tamanho escolhido e o texto alternativo", h[0] === String(fim) && h[1] === "A obra em dezembro" && h[2] === "100%" && !h[3] && (await larg(r)) === fim, JSON.stringify([h, fim, await larg(r)])); await q.context().close();
  },
  async resposta() {
    const p = await entrar({ viewport: { width: 1366, height: 900 } }, "resposta"); await p.evaluate(() => { document.documentElement.dataset.tema = "escuro"; });
    await p.locator(".linha", { hasText: "Um PDF" }).first().locator(".linha-link").click({ position: { x: 200, y: 14 } }); await p.locator(".pilulas").getByRole("button", { name: "Responder", exact: true }).click(); const r = p.locator(".resposta"), c = r.frameLocator(".editor iframe").locator("body"); await r.waitFor(); await c.click();
    await r.getByLabel("Inserir foto", { exact: true }).last().setInputFiles({ name: "obra.png", mimeType: "image/png", buffer: png(1600, 900) }); const i = c.locator("img[width]"); await i.waitFor(); await i.click(); await pr(r).waitFor(); await p.waitForTimeout(200); ok("na resposta, dentro da conversa, o contorno encaixa", await encosta(p, i)); ok("e a barra está à vista", await pr(r).evaluate((x) => { const q = x.getBoundingClientRect(); return document.elementFromPoint(q.x + 20, q.y + q.height / 2)?.closest(".barra-foto") === x; })); await p.foto("escuro");
    const l = await larg(i); await puxar(p, "so", 100, 0); ok("e o canto esquerdo redimensiona", Math.abs((await larg(i)) - (l - 100)) < 3 && await encosta(p, i), `${l} ${await larg(i)}`); const bb = await pr(r).boundingBox(), ib = await i.evaluate((x) => x.getBoundingClientRect().bottom + x.ownerDocument.defaultView.frameElement.getBoundingClientRect().bottom - x.ownerDocument.defaultView.innerHeight); ok("a barra fica logo abaixo", bb.y >= ib && bb.y < ib + 8, `${bb.y} ${ib}`);
    await r.getByRole("button", { name: /^Descartar/ }).click(); ok("sem erros no console", !p.erros.length, p.erros.join(" | ")); await p.context().close();
  },
  async assinatura() {
    const p = await entrar({ viewport: { width: 1366, height: 900 } }, "assinatura"); await p.goto(URL_A + "#configuracoes/geral"); await p.getByRole("button", { name: "Criar nova" }).click(); await p.getByLabel("Nome da assinatura").fill("Logo"); await p.locator("dialog").getByRole("button", { name: "Criar" }).click();
    const ed = p.locator(".editor-assinatura").first(), i = ed.frameLocator("iframe").locator("img"); await ed.waitFor(); await ed.locator("input[type=file]").setInputFiles({ name: "l.png", mimeType: "image/png", buffer: png(400, 100) }); await i.waitFor(); await i.click(); await bt(ed, "Pequeno").click(); await puxar(p, "se", -40, 0); const l = await larg(i); ok("a imagem da assinatura também tem as opções", Math.abs(l - 160) < 3, l); await p.foto("assinatura");
    await p.getByRole("button", { name: "Salvar alterações" }).click(); await p.getByText("Suas preferências foram salvas.").waitFor(); const as = (await p.api("GET", "/eu")).preferencias.assinaturas; ok("e o tamanho fica salvo", as[0].html.includes(`width="${l}"`) && !as[0].html.includes("data-ajustar"));
    await p.api("PUT", "/preferencias", { assinaturas: [], assinaturaNova: "", assinaturaResposta: "" }); ok("sem erros no console", !p.erros.length, p.erros.join(" | ")); await p.context().close();
  },
  async celular() {
    const p = await entrar({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, ...(nav === "firefox" ? {} : { isMobile: true }) }, "celular"); await p.locator(".botao-escrever").click(); const j = p.locator(".janela"), c = j.frameLocator(".editor iframe").locator("body"); await j.waitFor(); await c.tap();
    await j.getByLabel("Inserir foto", { exact: true }).last().setInputFiles({ name: "obra.png", mimeType: "image/png", buffer: png(1200, 900) }); const i = c.locator("img[width]"); await i.waitFor(); ok("cabe na largura do celular", (await larg(i)) <= 390); await i.tap(); await pr(j).waitFor(); await p.waitForTimeout(200);
    const r = await pr(j).boundingBox(); ok("a barra cabe na tela", r.x >= 0 && r.x + r.width <= 390, JSON.stringify(r)); await p.foto("barra"); await bt(j, "Pequeno").tap(); ok("Pequeno, com o dedo", (await larg(i)) === 200, await larg(i)); ok("sem erros no console", !p.erros.length, p.erros.join(" | "));
    await j.getByRole("button", { name: /^Descartar/ }).click(); await p.context().close();
  },
};
for (const q of quais.split(",")) { console.log(q); try { await partes[q](); } catch (e) { falhas++; console.log("  FALHOU " + q + " parou: " + e.message.slice(0, 400) + "\n" + e.stack.split("\n").filter((l) => l.includes(".mjs")).join("\n")); } }
await b.close(); console.log(falhas + " falhas"); process.exit(falhas ? 1 : 0);
