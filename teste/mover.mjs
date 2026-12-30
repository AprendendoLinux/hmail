// Arrastar para os marcadores e a Lixeira, num navegador de verdade (Playwright em contêiner).
// Antes: python3 teste/mover.py preparar. Uso: node mover.mjs [chromium|firefox|webkit]
import * as pw from "playwright";
const motor = process.argv[2] ?? "chromium", FOTOS = process.env.FOTOS, URL = "http://127.0.0.1:20000/";
let n = 0, bons = 0;
const ok = (t, c, x = "") => { n++; bons += !!c; console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${t} ${c ? "" : JSON.stringify(x)}`); };
const b = await pw[motor].launch(), c = await b.newContext({ locale: "pt-BR", viewport: { width: 1366, height: 768 }, colorScheme: "dark" }); await c.addInitScript(() => localStorage.setItem("hmail.mais", '["sistema"]')); const p = await c.newPage();
p.setDefaultTimeout(9000); const erros = [];
p.on("pageerror", (e) => erros.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/401/.test(m.text())) erros.push(m.text()); });
const foto = (t) => FOTOS && p.screenshot({ path: `${FOTOS}/mover-${motor}-${t}.png` });
const linha = (t) => p.locator(".linha", { hasText: t }), item = (t) => p.locator(".lateral .item", { hasText: t }).first(), aviso = (t) => p.locator(".aviso-pe", { hasText: t }).waitFor();
const meio = async (l) => { const r = await l.boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
/** Pega a linha e leva até o item; solta só se pedirem. */
async function arrastar(de, para, { solta = true, x = 420 } = {}) {
  const r = await de.boundingBox(); await p.mouse.move(r.x + x, r.y + r.height / 2); await p.mouse.down();
  await p.mouse.move(r.x + x - 30, r.y + r.height / 2 + 5, { steps: 3 }); await p.locator(".arrasto-placa").waitFor();
  await p.mouse.move(...(await meio(para)), { steps: 8 }); await p.waitForTimeout(motor === "webkit" ? 300 : 80);
  if (solta) await p.mouse.up();
}
const placa = () => p.locator(".arrasto-placa").innerText(), chips = (l) => l.locator(".chip").allInnerTexts();
const ir = async (t, v) => { await item(t).click(); await p.waitForFunction((v) => location.hash === v || location.hash.startsWith(v + "/"), v); await p.waitForTimeout(300); };

try {
  await p.goto(URL); await p.getByLabel("Usuário").fill("bruno"); await p.getByLabel("Senha", { exact: true }).fill(process.env.SENHA); await p.getByRole("button", { name: "Entrar" }).click(); await p.locator(".lateral").waitFor(); await p.evaluate(() => fetch("/api/preferencias", { method: "PUT", headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: JSON.stringify({ tema: "auto", agrupar: true }) })); await p.reload();
  await linha("Assunto 0").waitFor(); await item("Obras").waitFor();
  await p.evaluate(() => fetch("/api/preferencias", { method: "PUT", headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: JSON.stringify({ tema: "escuro" }) })); await p.reload(); await linha("Assunto 0").waitFor();

  await arrastar(linha("Assunto 0"), item("Obras"), { solta: false });
  ok("da entrada, a placa diz Mover", (await placa()) === "Mover 1 conversa", await placa());
  ok("o marcador acende em amarelo, com o nome ao lado", (await item("Obras").getAttribute("class")).includes("alvo-arrasto") && (await p.locator(".arrasto-dica").innerText()) === "Obras");
  ok("a linha fica azul", (await linha("Assunto 0").getAttribute("class")).includes("arrastada")); await foto("mover");
  await p.mouse.up(); await linha("Assunto 0").waitFor({ state: "detached" }); await aviso("Conversa movida para “Obras”."); ok("soltar move e tira da entrada", true);
  ok("soltar não abre a conversa nem o marcador", (await p.evaluate(() => location.hash)).replace("#entrada", "") === "", await p.evaluate(() => location.hash));
  await p.getByRole("button", { name: "Desfazer" }).click(); await linha("Assunto 0").waitFor(); ok("desfazer devolve", true);

  await arrastar(linha("Assunto 1"), item("Enviados"), { solta: false }); ok("Enviados não aceita", !(await item("Enviados").getAttribute("class")).includes("alvo-arrasto") && await p.locator(".arrasto.nao-aceita").count() === 1);
  await p.mouse.up(); ok("soltar ali não faz nada", (await linha("Assunto 1").count()) === 1 && (await p.locator(".arrasto").count()) === 0);
  await arrastar(linha("Assunto 1"), item("Lixeira"), { solta: false }); await p.keyboard.press("Escape"); await p.mouse.up(); await p.waitForTimeout(200); ok("Esc desiste", (await linha("Assunto 1").count()) === 1 && (await p.locator(".arrasto").count()) === 0);
  for (const t of ["Assunto 1", "Assunto 2"]) await linha(t).getByRole("checkbox").click();
  await arrastar(linha("Assunto 2"), item("Clientes"), { solta: false }); ok("selecionadas vão juntas", (await placa()) === "Mover 2 conversas" && (await p.locator(".linha.arrastada").count()) === 2, await placa());
  await p.mouse.move(...(await meio(item("Padaria"))), { steps: 3 }); await p.mouse.up(); await aviso("2 conversas movidas para “Clientes/Padaria”."); ok("soltar num submarcador", (await linha("Assunto 1").count()) + (await linha("Assunto 2").count()) === 0);
  ok("a seleção acaba", (await p.locator(".linha.sel").count()) === 0);
  await arrastar(linha("Assunto 3"), item("Com estrela")); await linha("Assunto 3").locator(".estrela.ligada").waitFor(); ok("em Com estrela, ganha a estrela e fica na lista", true);

  await ir("Padaria", "#marcador"); await linha("Assunto 1").waitFor(); await arrastar(linha("Assunto 1"), item("Backup")); await linha("Assunto 1").waitFor({ state: "detached" });
  await ir("Todos os e-mails", "#todos"); ok("de um marcador para outro, a etiqueta troca", (await chips(linha("Assunto 1"))).join() === "Backup", await chips(linha("Assunto 1")));
  await ir("Backup", "#marcador"); await arrastar(linha("Assunto 1"), item("Caixa de entrada")); await linha("Assunto 1").waitFor({ state: "detached" }); await ir("Caixa de entrada", "#entrada"); await linha("Assunto 1").waitFor(); ok("de um marcador para a entrada", (await chips(linha("Assunto 1"))).length === 0);

  await ir("Enviados", "#enviados"); await arrastar(linha("Você é o cara"), item("Caixa de entrada"), { solta: false });
  ok("de Enviados, a placa diz Marcar", (await placa()) === "Marcar 1 conversa", await placa()); await foto("marcar");
  await p.mouse.up(); await linha("Você é o cara").locator(".chip", { hasText: "Caixa de entrada" }).waitFor(); ok("continua em Enviados, com a etiqueta Caixa de entrada", true); await foto("enviados");
  await ir("Caixa de entrada", "#entrada"); await linha("Você é o cara").waitFor(); ok("e aparece na entrada", true);

  await p.getByRole("button", { name: "Menu principal" }).first().click(); await p.locator(".caixa.recolhida").waitFor();
  await arrastar(linha("Assunto 4"), p.locator('[data-solta="lixeira"]'), { solta: false }); ok("com o menu recolhido, ele abre enquanto se arrasta", await item("Obras").isVisible() && await p.locator(".caixa.recolhida").count() === 0);
  await p.mouse.move(...(await meio(item("Obras"))), { steps: 3 }); await p.waitForTimeout(300); await p.mouse.up(); await aviso("movida para “Obras”"); ok("e volta a recolher ao soltar", await p.locator(".caixa.recolhida").count() === 1);
  await p.getByRole("button", { name: "Menu principal" }).first().click();

  await ir("Obras", "#marcador"); await arrastar(linha("Assunto 4"), item("Lixeira")); await linha("Assunto 4").waitFor({ state: "detached" });
  await ir("Lixeira", "#lixeira"); await linha("Assunto 4").locator(".chip", { hasText: "Obras" }).waitFor(); ok("na lixeira, o marcador continua aparecendo", true); await foto("lixeira");
  ok("cada linha tem o ícone de excluir no lugar da estrela", (await p.locator(".linha .de-vez").count()) === 3 && (await p.locator(".linha .estrela").count()) === 0);
  await linha("Seu Pix").getByRole("button", { name: "Excluir definitivamente" }).click(); await p.locator("dialog").getByText("Não dá para desfazer").waitFor(); await foto("excluir");
  await p.getByRole("button", { name: "Cancelar" }).click(); ok("cancelar não exclui", (await linha("Seu Pix").count()) === 1);
  await linha("Seu Pix").getByRole("button", { name: "Excluir definitivamente" }).click(); await p.locator("dialog").getByRole("button", { name: "Excluir" }).click(); await linha("Seu Pix").waitFor({ state: "detached" }); await aviso("excluída definitivamente"); ok("excluir uma só", (await p.locator(".linha").count()) === 2 && (await p.getByRole("button", { name: "Desfazer" }).count()) === 0);
  ok("o texto da faixa", (await p.locator(".faixa-lixeira span").innerText()) === "As mensagens que ficarem na pasta “Lixeira” por mais de 30 dias serão excluídas automaticamente.");
  await arrastar(linha("Assunto 4"), item("Backup")); await linha("Assunto 4").waitFor({ state: "detached" }); await ir("Backup", "#marcador"); ok("da lixeira para um marcador, os de antes voltam", (await linha("Assunto 4").count()) === 1 && (await chips(linha("Assunto 4"))).join() === "Obras", await chips(linha("Assunto 4")));
  await linha("Assunto 4").getByRole("checkbox").click(); await p.getByRole("button", { name: "Mover para", exact: true }).click(); await p.locator(".menu-marcadores").waitFor(); await foto("mover-para"); await p.locator(".menu-marcadores").getByRole("menuitem", { name: "Lixeira" }).click(); await aviso("movida para a lixeira"); ok("“Mover para” faz o mesmo sem arrastar", true);
  await ir("Lixeira", "#lixeira"); await linha("Assunto 4").locator("a").first().click(); await p.locator(".leitura .mensagem").waitFor(); await p.locator(".leitura .barra").getByRole("button", { name: "Excluir definitivamente" }).waitFor(); ok("dentro da conversa também dá para excluir de vez", true); await foto("leitura");
  await p.getByRole("button", { name: "Voltar" }).click(); await p.getByRole("button", { name: "Esvaziar a lixeira agora" }).click(); await p.locator("dialog").getByText("As 2 conversas da Lixeira serão excluídas definitivamente").waitFor(); await foto("esvaziar");
  await p.locator("dialog").getByRole("button", { name: "Esvaziar" }).click(); await p.getByText("A lixeira está vazia.").waitFor(); await aviso("A lixeira foi esvaziada."); ok("esvaziar a lixeira", (await p.locator(".faixa-lixeira").count()) === 0);
  await ir("Caixa de entrada", "#entrada"); await arrastar(linha("Assunto 0"), item("Spam")); await linha("Assunto 0").waitFor({ state: "detached" }); await ir("Spam", "#spam"); await linha("Assunto 0").waitFor(); await foto("spam");
  await linha("Assunto 0").getByRole("checkbox").click(); ok("no spam: Excluir definitivamente e Não é spam", await p.getByRole("button", { name: "Excluir definitivamente" }).isVisible()); await p.getByRole("button", { name: "Não é spam" }).click(); await linha("Assunto 0").waitFor({ state: "detached" });
  await ir("Caixa de entrada", "#entrada"); await linha("Assunto 0").waitFor(); ok("o resto continua no lugar", (await linha("Assunto").count()) === 4, await linha("Assunto").count());

  await linha("Assunto 5").locator("a").first().click(); await p.locator(".leitura .mensagem").waitFor(); ok("um clique normal ainda abre a conversa", true); await p.getByRole("button", { name: "Voltar" }).click();
  await p.evaluate(() => fetch("/api/preferencias", { method: "PUT", headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: JSON.stringify({ tema: "claro", agrupar: false }) })); await p.reload(); await linha("Assunto 5").waitFor();
  await arrastar(linha("Assunto 5"), item("Obras"), { solta: false }); ok("sem agrupar, a placa fala em mensagem", (await placa()) === "Mover 1 mensagem", await placa()); await foto("claro"); await p.mouse.up(); await aviso("Mensagem movida para “Obras”."); ok("e move", true);
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300); await linha("Assunto 3").getByRole("checkbox").click(); await foto("celular"); ok("no celular a barra cabe na tela", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector(".barra").scrollWidth <= innerWidth));
} catch (e) { ok("até o fim", false, e.message.slice(0, 600)); await foto("erro"); }
await p.evaluate(() => fetch("/api/preferencias", { method: "PUT", headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: JSON.stringify({ tema: "auto", agrupar: true }) }));
ok("nenhum erro no console", !erros.length, erros);
console.log(`\n[${motor}] ${bons}/${n} passaram`); await b.close(); process.exit(bons === n ? 0 : 1);
