// Prévia e visualizador de anexos: node teste/anexos.mjs [chromium|firefox|webkit] [pdf,outros,hostis,celular]
// Antes: python3 teste/anexos.py
import * as pw from "playwright";
const [nav = "chromium", quais = "pdf,outros,hostis,celular"] = process.argv.slice(2);
const URL_A = "http://127.0.0.1:20000/", FOTOS = process.env.FOTOS;
let falhas = 0;
const ok = (n, c, x = "") => { if (!c) falhas++; console.log(`${c ? "  ok   " : "  FALHOU "}${n} ${c ? "" : x}`); };
const b = await pw[nav].launch();

async function entrar(op, nome) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...op }), p = await c.newPage();
  p.setDefaultTimeout(12000); p.erros = [];
  p.on("console", (m) => { if (m.type() === "error" && !/401|Blocked script execution in .about:srcdoc/ /* o clique do Playwright dentro do iframe, no WebKit */.test(m.text())) p.erros.push(m.text()); });
  p.on("pageerror", (e) => p.erros.push(e.message));
  p.foto = (n) => FOTOS && p.screenshot({ path: `${FOTOS}/anexos-${nome}-${n}.png` });
  await p.goto(URL_A);
  await p.getByLabel("Usuário").fill("ana"); await p.getByLabel("Senha", { exact: true }).fill(process.env.SENHA);
  await p.getByRole("button", { name: "Entrar" }).click(); await p.locator(".linha").first().waitFor();
  p.v = p.locator("dialog.visor"); p.nome = p.v.locator(".visor-nome h2");
  p.bt = (n) => p.v.getByRole("button", { name: n, exact: true });
  p.ver = async (assunto) => { await p.locator(".linha", { hasText: assunto }).first().locator(".linha-link").click({ position: { x: 200, y: 14 } }); await p.locator(".anexo").first().waitFor(); };
  p.cartao = (n) => p.locator(".anexo", { hasText: n }).locator(".anexo-abrir");
  p.espera = (f, x) => p.waitForFunction(f, x);
  return p;
}
const folhas = (p) => p.espera(() => { const c = document.querySelector('[data-pagina="1"] canvas'); return c && c.width > 100 && document.querySelector('[data-pagina="1"] .textLayer span'); });
/** Um canvas pintado tem a faixa azul do cabeçalho do PDF de teste. */
const azul = (p) => p.evaluate(() => { const c = document.querySelector('[data-pagina="1"] canvas'), d = c.getContext("2d").getImageData(c.width / 2, c.height * 0.055, 1, 1).data; return d[2] > 150 && d[0] < 120; });
const pct = (p) => p.v.locator(".visor-zoom").innerText().then((t) => parseInt(t));

const partes = {
  async pdf() {
    const p = await entrar({ viewport: { width: 1366, height: 768 } }, "mesa");
    const ficha = p.locator(".linha", { hasText: "Um PDF" }).first().locator(".linha-anexos a").first();
    ok("a lista mostra a ficha do anexo", (await ficha.innerText()).endsWith("proposta.pdf")); await p.foto("lista");
    const antes = p.url(); await ficha.click(); await p.v.waitFor(); await folhas(p);
    ok("a ficha abre o visualizador sem sair da lista", (await p.nome.innerText()) === "proposta.pdf" && p.url().includes("?projector=1"), p.url());
    ok("a página foi desenhada", await azul(p)); ok("1 de 5, a 100%", (await p.v.getByLabel("Página", { exact: true }).inputValue()) === "1" && /\/ 5/.test(await p.v.locator(".visor-pagina").innerText()) && (await pct(p)) === 100);
    const l = await p.v.locator('[data-pagina="1"]').boundingBox(); ok("a 100% a folha A4 tem 794 px", Math.abs(l.width - 794) < 2, l.width);
    await p.v.locator(".visor-painel li img").nth(3).waitFor(); await p.waitForTimeout(300); await p.foto("pdf");
    await p.goBack(); await p.v.waitFor({ state: "detached" }); ok("o voltar do navegador fecha", p.url() === antes, p.url());
    await p.ver("Um PDF"); await p.locator(".anexo-amostra img").waitFor(); ok("título '1 anexo'", (await p.locator(".anexos h3").innerText()).trim() === "1 anexo");
    const c = await p.cartao("proposta.pdf").boundingBox(); ok("cartão de 180 × 120", c.width === 180 && c.height === 120); await p.foto("cartao");
    await p.cartao("proposta.pdf").hover(); await p.waitForTimeout(250); await p.foto("cartao-mouse");
    const [d] = await Promise.all([p.waitForEvent("download"), p.getByRole("link", { name: "Fazer o download de proposta.pdf" }).click()]); ok("o botão do cartão baixa", d.suggestedFilename() === "proposta.pdf");
    await p.cartao("proposta.pdf").click(); await folhas(p);
    const pg = p.v.getByLabel("Página", { exact: true });
    await pg.fill("4"); await p.keyboard.press("Enter"); await p.espera(() => document.querySelector('[data-pagina="4"] canvas')?.width > 100); await p.espera(() => document.querySelector('.visor-painel [aria-current]')?.getAttribute("aria-label") === "Página 4"); ok("ir para a página 4", true);
    await p.v.getByRole("button", { name: "Página 2", exact: true }).click(); await p.espera(() => document.querySelector(".visor-pagina input").value === "2"); ok("a miniatura leva à página 2", true);
    await p.bt("Aumentar o zoom").click(); await p.espera(() => document.querySelector(".visor-zoom").innerText.startsWith("110")); await p.bt("Diminuir o zoom").click(); await p.bt("Diminuir o zoom").click(); await p.espera(() => document.querySelector(".visor-zoom").innerText.startsWith("90")); ok("zoom: 110% e 90%, na mesma página", (await pg.inputValue()) === "2");
    await p.v.locator(".visor-zoom").click(); await p.foto("zoom"); await p.getByRole("menuitem", { name: "Ajustar à página" }).click(); await p.waitForTimeout(300);
    ok("ajustar à página cabe inteira", await p.evaluate(() => document.querySelector('[data-pagina="1"]').offsetHeight <= document.querySelector(".visor-rolagem").clientHeight));
    await p.keyboard.press("0"); await p.espera(() => document.querySelector(".visor-zoom").innerText.startsWith("100"));
    await p.keyboard.press("Control+f"); const q = p.v.getByRole("textbox", { name: "Pesquisar no arquivo" }); await q.fill("INSTALACAO e manutenção, item 5.2"); await p.v.getByText("1 de 10").waitFor(); await p.v.locator("mark.atual").waitFor(); await p.waitForTimeout(300);
    ok("pesquisa sem acento nem maiúsculas acha 10 e vai até a página 5", (await p.v.locator("mark.atual").innerText()).startsWith("instalação") && (await p.v.locator("mark.atual").evaluate((m) => { const r = m.getBoundingClientRect(); return r.top > 100 && r.bottom < innerHeight; }))); await p.foto("pesquisa");
    await p.keyboard.press("Enter"); await p.v.getByText("2 de 10").waitFor(); await p.keyboard.press("Escape"); await q.waitFor({ state: "detached" }); ok("Esc na pesquisa fecha só a pesquisa", await p.v.isVisible());
    await p.bt("Ocultar as miniaturas").click(); await p.v.locator(".visor-painel").waitFor({ state: "detached" }); await p.bt("Mostrar as miniaturas").click(); await p.v.locator(".visor-painel").waitFor(); ok("recolher e abrir o painel", true);
    await pg.fill("1"); await p.keyboard.press("Enter"); await p.v.locator(".visor-link").first().waitFor(); ok("link do PDF abre noutra guia, sem dizer de onde veio", await p.v.locator(".visor-link").first().evaluate((a) => a.href === "https://henrique.tec.br/" && a.target === "_blank" && a.rel === "noopener noreferrer"));
    await p.evaluate(() => { window.folha = null; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.className === "folha") n.addEventListener("load", () => { n.contentWindow.print = () => { window.folha = { t: n.contentDocument.title, n: n.contentDocument.images.length, ok: [...n.contentDocument.images].every((i) => i.naturalWidth > 1000) }; }; }, true); }).observe(document.querySelector("dialog.visor"), { childList: true, subtree: true }); });
    await p.bt("Imprimir").click(); await p.espera(() => window.folha); const im = await p.evaluate(() => window.folha); ok("imprime as 5 páginas", im.n === 5 && im.ok && im.t === "proposta.pdf", JSON.stringify(im));
    if (nav !== "webkit") { await p.bt("Tela cheia").click(); await p.espera(() => document.fullscreenElement?.className === "visor-tela"); await p.bt("Sair da tela cheia").click(); await p.espera(() => !document.fullscreenElement); ok("tela cheia, ida e volta", true); }
    await p.bt("Ajuda").click(); await p.getByRole("menuitem", { name: "Atalhos do teclado" }).click(); await p.v.getByText("Arquivo anterior / próximo").waitFor(); await p.foto("ajuda"); await p.bt("Fechar os atalhos").click();
    await p.keyboard.press("Escape"); await p.v.waitFor({ state: "detached" }); await p.waitForTimeout(200); ok("Esc fecha e a conversa continua aberta", !p.url().includes("projector") && (await p.locator(".anexo").count()) === 1, p.url());
    await p.locator(".pilulas").getByRole("button", { name: "Encaminhar" }).click(); await p.locator(".anexos-escrita a").click(); await folhas(p); ok("anexo da mensagem sendo escrita também abre", (await p.nome.innerText()) === "proposta.pdf");
    await p.keyboard.press("Escape"); await p.v.waitFor({ state: "detached" }); ok("Esc fecha o visualizador, e não a escrita", await p.locator(".anexos-escrita a").isVisible()); await p.getByRole("button", { name: /^Descartar/ }).first().click(); await p.locator(".anexos-escrita").waitFor({ state: "detached" });
    ok("sem erros no console", !p.erros.length, p.erros.join(" | ")); await p.context().close();
  },
  async outros() {
    const p = await entrar({ viewport: { width: 1366, height: 768 }, colorScheme: "dark" }, "escuro"); await p.evaluate(() => { document.documentElement.dataset.tema = "escuro"; });
    await p.ver("Anexos para ver"); ok("8 anexos", (await p.locator(".anexos h3").innerText()).includes("8 anexos")); await p.locator(".anexos").scrollIntoViewIfNeeded(); await p.locator(".anexo-amostra iframe").nth(3).waitFor(); await p.locator(".anexo-amostra img").nth(1).waitFor(); await p.waitForTimeout(600); await p.foto("cartoes");
    const [z] = await Promise.all([p.waitForEvent("download"), p.getByRole("link", { name: "Fazer o download de todos os anexos" }).click()]); ok("baixar todos dá um zip", z.suggestedFilename() === "anexos.zip");
    await p.cartao("paisagem.jpg").click(); const im = p.v.locator(".visor-imagem"); await p.espera(() => document.querySelector(".visor-imagem")?.offsetWidth > 100);
    const cx = await im.boundingBox(); ok("a foto grande cabe na tela", cx.width < 1334 && cx.height < 640 && Math.abs(cx.width / cx.height - 1.5) < 0.02, JSON.stringify(cx)); await p.foto("imagem");
    await p.bt("Aumentar o zoom").click(); await p.espera((w) => document.querySelector(".visor-imagem").offsetWidth > w * 1.2, cx.width); await p.bt("Ajustar à tela").click(); await p.espera((w) => Math.abs(document.querySelector(".visor-imagem").offsetWidth - w) < 2, cx.width); ok("zoom da foto e ajustar à tela", true);
    await p.bt("Próximo").click(); const doc = p.v.frameLocator(".visor-documento"); await doc.getByText("Contrato de serviço").waitFor(); ok("Próximo abre o Word", (await p.nome.innerText()) === "contrato.docx" && (await doc.locator("td").count()) === 4 && (await doc.locator("img").count()) === 1); await p.waitForTimeout(300); await p.foto("word");
    await p.keyboard.press("ArrowRight"); await doc.getByText("Produto 30").waitFor(); ok("seta abre a planilha, com número e data daqui", /Produto 1\s+1\.234,50\s+01\/12\/2026\s+12,5%/.test(await doc.locator("tr").nth(2).innerText()) && (await doc.locator("h2").count()) === 2, await doc.locator("tr").nth(2).innerText()); await p.foto("planilha");
    await doc.getByText("Produto 2", { exact: true }).click(); await p.keyboard.press("ArrowRight"); await doc.getByText("Niterói").waitFor(); ok("com o foco no documento a seta funciona; CSV lê aspas e acentos", (await doc.locator("td").allInnerTexts()).includes('São "Zé"; do Sul'));
    await p.keyboard.press("ArrowRight"); await doc.getByText("Anotações").waitFor(); ok("texto aparece como texto", (await doc.locator("pre").innerText()).includes("<script>")); await p.foto("texto");
    await doc.locator("pre").click(); await p.keyboard.press("ArrowRight"); await p.v.locator("audio").waitFor(); await p.espera(() => document.querySelector(".visor audio").readyState > 0); ok("o áudio toca", true);
    await p.bt("Próximo").click(); await p.v.getByText("Nenhuma visualização disponível").waitFor(); ok("o zip oferece o download, e é o último", (await p.v.getByRole("link", { name: "Fazer o download" }).count()) === 2 && (await p.bt("Próximo").count()) === 0); await p.foto("sem-previa");
    await p.v.locator(".visor-rolagem").click({ position: { x: 300, y: 20 } }); await p.v.waitFor({ state: "detached" }); ok("clicar no escuro fecha", true);
    ok("sem erros no console", !p.erros.length, p.erros.join(" | ")); await p.context().close();
  },
  async hostis() {
    const p = await entrar({ viewport: { width: 1366, height: 768 } }, "hostis"); p.on("dialog", (d) => { p.erros.push("dialog " + d.message()); d.dismiss(); });
    await p.ver("Anexos hostis"); await p.waitForTimeout(1500); await p.foto("cartoes");
    await p.cartao("script.pdf").click(); await folhas(p); ok("PDF com script abre sem rodar nada", await azul(p));
    await p.bt("Próximo").click(); const s = p.v.getByLabel("Senha"); await s.fill("0000"); await p.bt("Abrir").click(); await p.v.getByText("Senha errada").waitFor(); await p.foto("senha"); await s.fill("1234"); await p.bt("Abrir").click(); await folhas(p); ok("PDF com senha: erra, acerta e abre", await azul(p));
    await p.bt("Próximo").click(); await p.v.getByText(/Não deu para mostrar/).waitFor(); ok("PDF quebrado explica e oferece o download", true);
    await p.bt("Próximo").click(); await p.espera(() => document.querySelector(".visor-imagem")?.offsetWidth > 100); ok("SVG aparece como imagem", (await p.v.locator(".visor-imagem").getAttribute("src")).startsWith("data:image/svg+xml"));
    await p.bt("Próximo").click(); await p.v.frameLocator(".visor-documento").locator("pre").waitFor(); ok("HTML aparece como código", (await p.v.frameLocator(".visor-documento").locator("h1").count()) === 0);
    await p.bt("Próximo").click(); await p.v.getByText(/grande demais/).waitFor(); ok("Word que incha para 300 MB é recusado", true);
    ok("nenhum script rodou", (await p.evaluate(() => window.invadido)) === undefined && !p.erros.some((e) => /dialog/.test(e)));
    ok("sem erros no console", !p.erros.length, p.erros.join(" | ")); await p.context().close();
  },
  async celular() {
    const p = await entrar({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, ...(nav === "firefox" ? {} : { isMobile: true }) }, "celular"); await p.foto("lista");
    await p.ver("Anexos para ver"); await p.locator(".anexos").scrollIntoViewIfNeeded(); await p.waitForTimeout(1500); await p.foto("cartoes");
    await p.cartao("proposta.pdf").click(); await folhas(p); const l = await p.v.locator('[data-pagina="1"]').boundingBox(); ok("a folha cabe na largura", l.width <= 380 && l.width > 340, l.width);
    ok("a barra cabe na tela", await p.evaluate(() => { const b = document.querySelector(".visor-barra"); return b.scrollWidth <= b.clientWidth && document.documentElement.scrollWidth <= innerWidth; })); await p.foto("pdf");
    await p.bt("Próximo").click(); await p.espera(() => document.querySelector(".visor-imagem")?.offsetWidth > 100); await p.foto("imagem");
    await p.bt("Próximo").click(); const d = p.v.frameLocator(".visor-documento"); await d.getByText("Contrato de serviço").waitFor(); await p.waitForTimeout(400); ok("o Word cabe na largura", (await pct(p)) < 60, await pct(p)); await p.foto("word");
    await p.goBack(); await p.v.waitFor({ state: "detached" }); ok("voltar fecha e fica na conversa", (await p.locator(".anexo").count()) === 8);
    ok("sem erros no console", !p.erros.length, p.erros.join(" | ")); await p.context().close();
  },
};
for (const q of quais.split(",")) { console.log(q); try { await partes[q](); } catch (e) { falhas++; console.log("  FALHOU " + q + " parou: " + e.message.slice(0, 500)); } }
await b.close(); console.log(falhas + " falhas"); process.exit(falhas ? 1 : 0);
