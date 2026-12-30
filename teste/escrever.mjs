// Escrever pela interface, num navegador de verdade: node teste/escrever.mjs [chromium|firefox|webkit] [enviar,responder,avisos,celular]
// Cada navegador usa um par de caixas, para os três poderem rodar ao mesmo tempo.
import * as pw from "playwright";
const motor = process.argv[2] ?? "chromium", FOTOS = process.env.FOTOS, U = Date.now().toString(36) + motor[0];
const rel = [], ok = (n, c, x = "") => { rel.push([n, !!c]); console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${n} ${c ? "" : x}`); };
const [A, B, NOME] = { chromium: ["elis", "fabio", "Fábio Nunes"], firefox: ["gil", "hugo", "Hugo Lima"], webkit: ["iara", "joel", "Joel Dias"] }[motor];
// Um processo só para as páginas: no Firefox, cada aba e iframe ganharia o seu, e falta memória.
const b = await pw[motor].launch(motor === "firefox" ? { firefoxUserPrefs: { "fission.autostart": false, "dom.ipc.processCount": 1, "dom.ipc.processPrelaunch.enabled": false, "browser.tabs.remote.separatePrivilegedContentProcess": false } } : {});

async function entrar(usuario, porta, op = {}) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", viewport: { width: 1366, height: 768 }, ...op }), p = await c.newPage();
  p.setDefaultTimeout(9000); p.erros = [];
  p.on("console", (m) => { if (m.type() === "error" && !/401|Content.Security.Policy/i.test(m.text())) p.erros.push(m.text()); });
  p.on("pageerror", (e) => p.erros.push(e.message));
  p.foto = (n) => FOTOS && motor === "chromium" && p.screenshot({ path: `${FOTOS}/esc-${n}.png` });
  await p.goto(`http://127.0.0.1:${porta}/`);
  await p.getByLabel("Usuário").fill(usuario); await p.getByLabel("Senha", { exact: true }).fill(process.env.SENHA);
  await p.getByRole("button", { name: "Entrar" }).click(); await p.locator(".painel").waitFor();
  p.put = (c, d, m = "PUT") => p.evaluate(([c, d, m]) => fetch("/api" + c, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: JSON.stringify(d) }).then((r) => r.status), [c, d, m]);
  return p;
}
const linha = (p, t) => p.locator(".linha", { hasText: t });
const corpo = (j) => j.frameLocator(".editor iframe").locator("body");
let FOTO;

let T = "";
async function enviar() {
  // Uma sessão aberta por vez, para caber em máquinas com pouca memória.
  const f = await entrar(B, 20001);
  await f.put("/preferencias", { desfazer: 5, agrupar: true, assinaturas: [], assinaturaNova: "", assinaturaResposta: "", simples: false, cheia: false, responderTodos: false });
  await f.context().close();
  const p = await entrar(A, 20000);
  if (!(await p.evaluate(() => fetch("/api/pessoas").then((r) => r.text()))).includes(B + "@empresa-b.test")) await p.put("/contatos", { nome: NOME, emails: [B + "@empresa-b.test"], telefones: [], empresa: "", cargo: "", notas: "" }, "POST");
  await p.put("/preferencias", { desfazer: 5, simples: false, cheia: false, nome: "Elis Regina", agrupar: true, responderTodos: false, assinaturas: [{ id: "a1", nome: "Trabalho", html: "<b>Elis Regina</b><div>Empresa A</div>" }], assinaturaNova: "a1", assinaturaResposta: "" });
  await p.reload(); await p.locator(".lateral").waitFor();

  await p.getByRole("button", { name: "Escrever", exact: true }).first().click();
  FOTO = await p.screenshot({ clip: { x: 0, y: 0, width: 180, height: 64 } });
  const j = p.locator(".janela"); await j.waitFor();
  ok("Escrever abre “Nova mensagem” com o cursor em Para", (await j.locator("h2").innerText()) === "Nova mensagem" && await j.getByLabel("Para", { exact: true }).evaluate((x) => x === document.activeElement));
  ok("a assinatura padrão já vem no corpo", /--\s*Elis Regina\s*Empresa A/.test(await corpo(j).innerText())); await p.foto("nova");
  await j.getByLabel("Para", { exact: true }).fill(B.slice(0, 3)); await j.locator(".sugestoes li").first().waitFor(); await p.foto("sugestoes");
  await p.keyboard.press("Enter"); ok("completa o destinatário", (await j.locator(".ficha").getAttribute("title")) === B + "@empresa-b.test", await j.locator(".ficha").innerText());
  await j.getByRole("button", { name: "Cco" }).click(); await j.getByLabel("Cco", { exact: true }).fill("errado@"); await p.keyboard.press("Tab");
  await j.locator(".ruim").first().waitFor(); ok("endereço errado fica em vermelho", true);
  T = "Visita na obra " + U;
  await j.getByLabel("Assunto").fill(T); ok("o assunto vai para o título da janela", (await j.locator("h2").innerText()).startsWith(T));
  ok("ao sair, os destinatários se recolhem", await j.locator(".dest-fechado").isVisible()); await j.locator(".dest-fechado").click();
  await j.locator(".ficha.ruim button").click();
  await corpo(j).click({ position: { x: 20, y: 14 } }); await p.keyboard.press("Control+Home");
  await p.keyboard.type("Oi, "); await p.keyboard.press("Control+b"); await p.keyboard.type("negrito"); await p.keyboard.press("Control+b"); await p.keyboard.type(" segue anexo.");
  await j.getByRole("button", { name: "Opções de formatação" }).click(); await p.keyboard.press("Enter");
  await j.getByRole("button", { name: /Lista com marcadores/ }).click(); await p.keyboard.type("um"); await p.keyboard.press("Enter"); await p.keyboard.type("dois"); await p.keyboard.press("Enter"); await p.keyboard.press("Enter");
  await j.getByRole("button", { name: "Cor do texto" }).click(); await p.foto("cores"); await j.locator('.paleta-cores [title="#cc0000"]').click(); await p.keyboard.type("vermelho ");
  await j.getByRole("button", { name: "Tamanho" }).click(); await j.getByRole("menuitem", { name: "Grande" }).click(); await p.keyboard.type("grande ");
  await j.getByRole("button", { name: "Inserir emoji" }).click(); await p.foto("emojis"); await j.locator(".emojis button", { hasText: "🚀" }).click(); await corpo(j).click({ position: { x: 300, y: 120 } });
  let h = await corpo(j).innerHTML();
  ok("negrito, lista, cor, tamanho e emoji", /<(b|strong)>negrito|font-weight:\s*(bold|700)[^>]*>negrito/.test(h) && /<li>um<\/li>/.test(h.replace(/<li[^>]*>/g, "<li>").replace(/<br>/g, "")) && /(204, 0, 0|#cc0000)/.test(h) && /large|size="4"/.test(h) && h.includes("🚀"), h);
  ok("clicar no texto fecha o menu aberto", (await j.locator(".menu-caixa").count()) === 0);
  await p.keyboard.press("Control+k"); await j.getByLabel("Texto do link").fill("nosso site"); await j.getByLabel("Endereço do link").fill("empresa-a.test"); await p.foto("link"); await j.getByRole("button", { name: "Aplicar" }).click();
  ok("insere link", (await corpo(j).locator('a[href="https://empresa-a.test"]').innerText()) === "nosso site");
  await j.getByLabel("Inserir foto", { exact: true }).last().setInputFiles({ name: "obra.png", mimeType: "image/png", buffer: FOTO }); await corpo(j).locator("img").waitFor();
  ok("foto entra no corpo", await corpo(j).locator("img").evaluate((x) => new Promise((r) => { if (x.complete) r(x.naturalWidth > 0); else { x.onload = () => r(true); x.onerror = () => r(false); } })));
  await j.getByLabel("Anexar arquivos", { exact: true }).last().setInputFiles([{ name: "Orçamento.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 teste") }, { name: "medidas.xlsx", mimeType: "application/vnd.ms-excel", buffer: Buffer.alloc(200000, 7) }]);
  await j.locator(".anexos-escrita a").nth(1).waitFor(); await p.foto("completa");
  await p.waitForFunction(() => document.querySelector(".janela header small")?.textContent === "Rascunho salvo"); ok("salva sozinho como rascunho", true);

  await j.getByRole("button", { name: "Minimizar" }).click(); ok("minimiza", (await j.boundingBox()).height <= 41); await p.foto("minimizada");
  await j.getByRole("button", { name: "Maximizar" }).click(); await j.getByRole("button", { name: "Tela cheia" }).click(); await p.foto("tela-cheia"); ok("tela cheia", (await j.boundingBox()).width > 1100);
  await j.getByRole("button", { name: "Sair da tela cheia" }).click();
  await j.getByRole("button", { name: "Salvar e fechar" }).click(); await j.waitFor({ state: "detached" });
  await p.locator(".item", { hasText: "Rascunhos" }).click(); await linha(p, T).waitFor(); await p.waitForTimeout(700); await linha(p, T).locator(".linha-link").click(); await j.waitFor();
  h = await corpo(j).innerHTML();
  ok("reabre o rascunho igual", h.includes("🚀") && h.includes("/api/anexos/") && (await j.locator(".anexos-escrita li").count()) === 2 && (await j.locator(".dest-fechado").innerText()).length > 3, h.slice(0, 300));
  await corpo(j).click({ position: { x: 20, y: 14 } }); await p.keyboard.press("Control+Enter");
  await p.getByText("Mensagem enviada").waitFor(); await p.foto("enviada"); await p.getByRole("button", { name: "Desfazer" }).click(); await j.waitFor(); ok("Desfazer reabre a mensagem", (await corpo(j).innerText()).includes("negrito"));
  await p.getByText("Envio desfeito.").waitFor(); await j.getByRole("button", { name: "Enviar", exact: true }).click();
  await p.getByRole("button", { name: "Ver mensagem" }).waitFor({ timeout: 15000 }); await p.getByRole("button", { name: "Ver mensagem" }).click();
  await p.locator(".leitura h1", { hasText: T }).waitFor(); ok("Ver mensagem abre a enviada", true);

  ok("console sem erros (enviar)", !p.erros.length, p.erros.join(" | ").slice(0, 500));
  await p.context().close();
}

// Do outro lado: recebe, responde, encaminha. Sozinho, usa a última mensagem que enviar() mandou.
async function responder() {
  const f = await entrar(B, 20001);
  await linha(f, "Visita na obra").first().waitFor({ timeout: 15000 });
  T ||= await f.locator(".linha:not(:has(.rascunho)):not(:has(.n))", { hasText: "Visita na obra" }).first().locator(".assunto").innerText();
  await linha(f, T).waitFor({ timeout: 15000 }); await f.waitForTimeout(400); await f.foto("lista-anexos");
  ok("a lista mostra os anexos pelo nome", (await linha(f, T).locator(".linha-anexos a > span").allInnerTexts()).join() === "Orçamento.pdf,medidas.xlsx");
  await linha(f, T).locator(".linha-link").click(); await f.locator(".conteudo-email").waitFor(); await f.frameLocator(".conteudo-email").getByText("vermelho").waitFor(); await f.waitForTimeout(500); await f.foto("recebida");
  ok("chega formatada, com a foto", (await f.frameLocator(".conteudo-email").locator("img").evaluate((x) => x.naturalWidth)) === 180 && (await f.locator(".anexos li").count()) === 2);
  await f.locator(".pilulas").getByRole("button", { name: "Responder", exact: true }).click(); const r = f.locator(".resposta"); await r.waitFor();
  ok("Responder abre dentro da conversa, com o cursor no texto", (await r.locator(".dest-fechado").innerText()).includes("Elis"));
  await f.waitForTimeout(300); await f.keyboard.type("Combinado, Elis!"); ok("texto digitado antes da citação", (await corpo(r).innerText()).startsWith("Combinado")); await f.waitForTimeout(400); await f.foto("resposta");
  await r.getByRole("button", { name: "Mostrar conteúdo cortado" }).click(); await corpo(r).getByText("escreveu:").waitFor(); ok("••• mostra a mensagem citada", (await corpo(r).locator("blockquote").innerText()).includes("negrito")); await f.waitForTimeout(300); await f.foto("resposta-citacao");
  await r.getByRole("button", { name: "Tipo de resposta" }).click(); await f.foto("tipo"); await r.getByRole("menuitem", { name: "Encaminhar" }).click(); await r.locator(".anexos-escrita li").nth(1).waitFor();
  ok("trocar para Encaminhar leva anexos e mantém o texto", (await corpo(r).innerText()).includes("Combinado") && (await corpo(r).innerText()).includes("Mensagem encaminhada")); await f.foto("encaminhar");
  await r.getByRole("button", { name: "Tipo de resposta" }).click(); await r.getByRole("menuitem", { name: "Responder", exact: true }).click(); await r.locator(".anexos-escrita").waitFor({ state: "detached" });
  await r.getByRole("button", { name: "Abrir em uma janela" }).click(); const jf = f.locator(".janela"); await jf.waitFor(); ok("abre a resposta em uma janela sem perder o texto", (await corpo(jf).innerText()).includes("Combinado")); await f.foto("resposta-janela");
  await f.waitForFunction(() => document.querySelector(".janela header small")?.textContent === "Rascunho salvo");
  await jf.getByRole("button", { name: "Salvar e fechar" }).click(); await f.getByRole("button", { name: "Voltar" }).click(); await linha(f, T).locator(".rascunho").waitFor(); ok("a lista mostra “Rascunho” na conversa", true); await f.foto("lista-rascunho");
  await f.waitForTimeout(500); await linha(f, T).locator(".linha-link").click(); await r.waitFor(); ok("a conversa reabre com o rascunho pronto", (await corpo(r).innerText()).includes("Combinado"));
  await r.getByRole("button", { name: "Enviar", exact: true }).click(); await f.getByText("Mensagem enviada").waitFor();
  await f.getByRole("button", { name: "Ver mensagem" }).waitFor({ timeout: 15000 }); const erros = f.erros; await f.context().close();

  const p = await entrar(A, 20000); await linha(p, T).waitFor({ timeout: 15000 }); await linha(p, T).locator(".linha-link").click();
  await p.locator(".mensagem .conteudo-email").first().waitFor(); const q = p.frameLocator(".conteudo-email").last(); await q.locator("summary").waitFor();
  ok("na leitura, a citação vem recolhida em •••", !(await q.locator("blockquote").first().isVisible())); await p.waitForTimeout(400); await p.foto("conversa");
  await p.locator(".mensagem-acoes").last().getByRole("button", { name: "Mais" }).click(); await p.foto("menu-mensagem"); await p.keyboard.press("Escape");
  await p.context().close();
  ok("console sem erros (responder)", ![...erros, ...p.erros].length, [...erros, ...p.erros].join(" | ").slice(0, 500));
}

async function avisos() {
  const p = await entrar(A, 20000), j = p.locator(".janela");
  await p.getByRole("button", { name: "Escrever", exact: true }).first().click(); await j.waitFor();
  await j.getByRole("button", { name: "Enviar", exact: true }).click(); await p.getByText("Especifique pelo menos um destinatário.").waitFor(); await p.getByRole("button", { name: "OK" }).click(); ok("avisa se falta destinatário", true);
  await j.locator(".dest-fechado, .dest input").first().click(); await j.getByLabel("Para", { exact: true }).fill("fulano@errado"); await j.getByRole("button", { name: "Enviar", exact: true }).click(); await p.getByText("não foi reconhecido").waitFor(); await p.foto("erro"); await p.getByRole("button", { name: "OK" }).click(); ok("avisa se o endereço está errado", true);
  await j.locator(".dest-fechado").click(); await j.locator(".ficha button").click(); await j.getByLabel("Para", { exact: true }).fill(`"Nunes, Fábio" <${B}@empresa-b.test>, ana@empresa-b.test`); await p.keyboard.press("Enter"); ok("aceita vários endereços colados", (await j.locator(".ficha").count()) === 2);
  await j.getByLabel("Assunto").fill("Sem anexo " + U); await corpo(j).click(); await p.keyboard.press("Control+Home"); await p.keyboard.type("Segue em anexo o contrato."); await j.getByRole("button", { name: "Enviar", exact: true }).click(); await p.getByText("faltou anexar").waitFor(); await p.foto("faltou"); await p.getByRole("button", { name: "Cancelar" }).click(); ok("lembra do anexo esquecido", true);
  await j.getByRole("button", { name: "Mais opções", exact: true }).click(); await j.getByRole("menuitemcheckbox", { name: "Modo de texto simples" }).click(); if (await p.getByRole("button", { name: "Converter" }).isVisible().catch(() => false)) await p.getByRole("button", { name: "Converter" }).click();
  await j.locator("textarea").waitFor(); ok("modo de texto simples mantém o texto", (await j.locator("textarea").inputValue()).startsWith("Segue em anexo")); await p.foto("simples");
  await j.getByRole("button", { name: "Descartar rascunho" }).click(); await p.getByText("Rascunho descartado.").waitFor(); await p.getByRole("button", { name: "Desfazer" }).click(); await j.waitFor(); ok("descartar tem Desfazer", (await j.locator("textarea").inputValue()).startsWith("Segue em anexo"));
  await j.getByRole("button", { name: "Descartar rascunho" }).click(); await j.waitFor({ state: "detached" });
  for (let i = 0; i < 3; i++) await p.getByRole("button", { name: "Escrever", exact: true }).first().click();
  ok("três janelas: as antigas minimizam", (await p.locator(".janela").count()) === 3 && (await p.locator(".janela.minimizada").count()) >= 1); await p.foto("varias");
  const caixas = await p.locator(".janela").evaluateAll((js) => js.map((x) => x.getBoundingClientRect().left)); ok("nenhuma janela sai da tela", caixas.every((x) => x >= 0), caixas.join());
  while (await p.locator(".janela").count()) await p.locator(".janela").first().getByRole("button", { name: "Salvar e fechar" }).click();
  await p.goto("http://127.0.0.1:20000/#configuracoes/geral"); await p.getByRole("button", { name: "Criar nova" }).click(); await p.getByLabel("Nome da assinatura").fill("Festa " + U); await p.getByRole("button", { name: "Criar", exact: true }).click();
  const ea = p.frameLocator(".assinaturas-caixa .editor-assinatura iframe").locator("body"); await ea.click(); await p.keyboard.type("Abraços, Elis"); await p.foto("assinaturas"); await p.getByRole("button", { name: "Salvar alterações" }).click(); await p.getByText("Suas preferências foram salvas.").waitFor(); await p.goto("http://127.0.0.1:20000/#configuracoes/geral"); await p.reload(); await p.getByRole("button", { name: "Festa " + U }).waitFor(); ok("cria assinatura e ela continua depois de recarregar", true);

  const n = "Tarefa " + U; await p.getByRole("button", { name: "Criar novo marcador" }).click(); await p.getByLabel("Nome do marcador").fill(n); await p.getByRole("button", { name: "Criar", exact: true }).click();
  const it = p.locator(".item.marcador", { hasText: n }); await it.hover(); await it.getByRole("button", { name: /Opções/ }).click(); await p.foto("menu-marcador"); await it.getByRole("menuitem", { name: "Editar" }).click(); await p.getByLabel("Nome do marcador").fill(n + " B"); await p.locator("dialog").getByRole("button", { name: "Salvar", exact: true }).click();
  const it2 = p.locator(".item.marcador", { hasText: n + " B" }); await it2.waitFor(); ok("renomeia o marcador", true); await it2.hover(); await it2.getByRole("button", { name: /Opções/ }).click(); await it2.getByRole("menuitem", { name: "Remover marcador" }).click(); await p.foto("remover-marcador"); await p.getByRole("button", { name: "Excluir", exact: true }).click(); await it2.waitFor({ state: "detached" }); ok("remove o marcador", true);
  await p.context().close();
  ok("console sem erros (avisos)", !p.erros.length, p.erros.join(" | ").slice(0, 500));
}

async function celular() {
  const p = await entrar(B, 20001, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, ...(motor === "firefox" ? {} : { isMobile: true, hasTouch: true }) }), j = p.locator(".janela");
  await p.locator(".linha").first().waitFor(); await p.foto("cel-lista"); await p.locator(".botao-escrever").click(); await j.waitFor(); await p.waitForTimeout(300); await p.foto("cel-nova");
  const larga = () => p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  ok("celular: escrever ocupa a tela e cabe", !(await larga()) && (await j.boundingBox()).width === 390);
  const pe = await j.getByRole("button", { name: "Descartar rascunho" }).boundingBox(); ok("celular: todos os botões à vista", pe.x + pe.width <= 390, JSON.stringify(pe));
  await j.getByRole("button", { name: "Opções de formatação" }).click(); await p.foto("cel-formatar"); await j.getByRole("button", { name: "Opções de formatação" }).click(); await j.getByRole("button", { name: "Salvar e fechar" }).click(); await j.waitFor({ state: "detached" });
  await p.locator(".linha:not(:has(.rascunho)) .linha-link").first().click(); await p.locator(".pilulas").getByRole("button", { name: "Responder", exact: true }).click(); await p.locator(".resposta").waitFor(); await p.waitForTimeout(600); await p.foto("cel-resposta"); ok("celular: resposta cabe na tela", !(await larga()));
  await p.locator(".resposta").getByRole("button", { name: "Descartar rascunho" }).click();
  ok("console sem erros (celular)", !p.erros.length, p.erros.join(" | ").slice(0, 500));
}

const partes = { enviar, responder, avisos, celular };
for (const f of process.argv[3] ? process.argv[3].split(",").map((n) => partes[n]) : Object.values(partes)) await f().catch((e) => ok(f.name + " até o fim", false, e.message.slice(0, 700)));
await b.close();
const ruins = rel.filter(([, c]) => !c);
console.log(`\n[${motor}] ${rel.length - ruins.length}/${rel.length} passaram`);
process.exit(ruins.length ? 1 : 0);
