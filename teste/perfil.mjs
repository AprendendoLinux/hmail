// Envio programado, tema, atalhos, impressão, remetentes e perfil: node teste/perfil.mjs [chromium|firefox|webkit] [programar,extras,perfil,celular]
// Precisa dos apelidos comercial@, apelido-gil@ e apelido-iara@ (com permissão de envio) e da caixa lia@.
import * as pw from "playwright";
const motor = process.argv[2] ?? "chromium", FOTOS = process.env.FOTOS, U = Date.now().toString(36) + motor[0];
const rel = [], ok = (n, c, x = "") => { rel.push([n, !!c]); console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${n} ${c ? "" : x}`); };
const [A, B, APELIDO] = { chromium: ["elis", "fabio", "comercial"], firefox: ["gil", "hugo", "apelido-gil"], webkit: ["iara", "joel", "apelido-iara"] }[motor];
const b = await pw[motor].launch(motor === "firefox" ? { firefoxUserPrefs: { "print.always_print_silent": true /* a janela de impressão prenderia a página */, "fission.autostart": false, "dom.ipc.processCount": 1, "dom.ipc.processPrelaunch.enabled": false, "browser.tabs.remote.separatePrivilegedContentProcess": false } } : {});

async function abrir(porta, op = {}) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", viewport: { width: 1366, height: 768 }, ...op }), p = await c.newPage();
  // A folha de impressão some depois de impressa; aqui se guarda o que foi para ela.
  await p.addInitScript(() => { if (window === top) new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.className === "folha") window.folha = n.srcdoc; }))).observe(document, { childList: true, subtree: true }); });
  p.setDefaultTimeout(9000); p.erros = [];
  p.on("console", (m) => { if (m.type() === "error" && !/40[0134]|Content.Security.Policy|Blocked script execution in .about:srcdoc/i /* o script de espionar a folha, que o isolamento barra nos iframes */.test(m.text())) p.erros.push(m.text()); });
  p.on("pageerror", (e) => p.erros.push(e.message));
  p.foto = (n) => FOTOS && motor === "chromium" && p.screenshot({ path: `${FOTOS}/esc-${n}.png` });
  p.api = (m, c, d) => p.evaluate(([m, c, d]) => fetch("/api" + c, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: d && JSON.stringify(d) }).then(async (r) => [r.status, await r.json().catch(() => null)]), [m, c, d]);
  await p.goto(`http://127.0.0.1:${porta}/`);
  return p;
}
async function entrar(usuario, porta, op, senha = process.env.SENHA) {
  const p = await abrir(porta, op);
  await p.getByLabel("Usuário").fill(usuario); await p.getByLabel("Senha", { exact: true }).fill(senha);
  await p.getByRole("button", { name: "Entrar" }).click(); await p.locator(".painel").waitFor();
  return p;
}
const linha = (p, t) => p.locator(".linha", { hasText: t }), aviso = (p, t) => p.locator(".aviso-pe", { hasText: t }).waitFor({ timeout: 15000 }).then(() => true, () => false);
const corpo = (j) => j.frameLocator(".editor iframe").locator("body"), html = (p) => p.locator("html");
const PADRAO = { tema: "claro", atalhos: false, remetentes: [], remetentePadrao: "", assinaturas: [], assinaturaNova: "", assinaturaResposta: "", simples: false, cheia: false, agrupar: true, desfazer: 5 };

/** Textos visíveis com contraste baixo contra o fundo. */
const contraste = (p) => p.evaluate(() => {
  const cv = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const cor = (s) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = s; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const L = (c) => c.slice(0, 3).map((v) => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  const r = new Set(), w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const e = w.currentNode.parentElement, t = w.currentNode.textContent.trim();
    if (!t || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest("svg, script, style, :disabled")) continue;
    let f = [0, 0, 0, 0]; for (let x = e; x && f[3] < 1; x = x.parentElement) { const g = cor(getComputedStyle(x).backgroundColor); f = f.map((v, i) => i < 3 ? v * f[3] + g[i] * g[3] * (1 - f[3]) : v + g[3] * (1 - f[3])); }
    const a = L(cor(getComputedStyle(e).color)), z = L(f), k = (Math.max(a, z) + .05) / (Math.min(a, z) + .05);
    if (k < 4.5) r.add(`${t.slice(0, 24)} (${e.className || e.tagName}) ${k.toFixed(1)}`);
  }
  return [...r];
});
let ruins = [];
const conferir = async (p, onde) => { ruins.push(...(await contraste(p)).map((x) => `${onde}: ${x}`)); };

async function programar() {
  const p = await entrar(A, 20000), T = "Reunião " + U;
  await p.api("PUT", "/preferencias", PADRAO); await p.reload(); await p.locator(".lateral").waitFor();
  await p.getByRole("button", { name: "Escrever", exact: true }).first().click();
  const j = p.locator(".janela"); await j.getByLabel("Para", { exact: true }).fill(B + "@empresa-b.test"); await p.keyboard.press("Enter");
  await j.getByLabel("Assunto").fill(T); await corpo(j).click(); await p.keyboard.type("Confirmado para amanhã.");
  await j.getByRole("button", { name: "Mais opções de envio" }).click(); await p.foto("prog-menu"); await j.getByRole("menuitem", { name: "Programar envio" }).click();
  const d = p.locator("dialog"); await d.waitFor(); await p.foto("prog-dialogo");
  const op = await d.locator("li").allInnerTexts(); ok("sugere horários", op.length >= 3 && op.some((x) => /(Amanhã|Hoje) de manhã[^]*08:00/.test(x)) && /Escolher data e hora/.test(op.at(-1)), op);
  await d.getByText("Escolher data e hora").click(); await d.locator(".calendario").waitFor(); await p.foto("prog-hora");
  await d.getByLabel("Data").fill("2020-01-01"); ok("data passada não é aceita", await d.getByRole("button", { name: "Programar envio" }).isDisabled());
  await d.getByRole("button", { name: "Próximo mês" }).click(); const dia = d.locator(".dias button:not(.fora):not(:disabled)").nth(14); await dia.click();
  await d.getByLabel("Hora").fill("09:15"); await d.getByRole("button", { name: "Programar envio" }).click();
  ok("avisa que programou", await aviso(p, /Envio programado para .*09:15/)); await p.foto("prog-aviso");
  const it = p.locator(".lateral .item", { hasText: "Programados" }); await it.waitFor(); await it.click(); await linha(p, T).waitFor();
  ok("a lista mostra a hora marcada", /09:15/.test(await linha(p, T).locator("time").innerText()), await linha(p, T).locator("time").innerText()); await p.foto("prog-lista");
  await linha(p, T).locator(".linha-link").click(); await p.locator(".programada").waitFor(); await p.foto("prog-mensagem");
  ok("a mensagem diz quando sai e não oferece responder", /Envio programado para .*09:15/.test(await p.locator(".programada").innerText()) && !(await p.locator(".pilulas").count()));
  await p.getByRole("button", { name: "Cancelar envio" }).click(); await j.waitFor();
  ok("cancelar reabre como rascunho", (await j.locator("h2").innerText()).startsWith(T) && (await corpo(j).innerText()).includes("Confirmado"));
  await p.waitForTimeout(400); await j.getByRole("button", { name: "Mais opções de envio" }).click(); await j.getByRole("menuitem", { name: "Programar envio" }).click(); await d.getByText(/(Amanhã|Hoje) de manhã/).click();
  await aviso(p, "Envio programado"); await p.getByRole("button", { name: "Desfazer" }).click(); await j.waitFor();
  ok("desfazer traz a janela de volta", (await j.locator("h2").innerText()).startsWith(T));
  await corpo(j).click(); await p.keyboard.press("Control+End"); await p.keyboard.type(" Até lá."); await p.waitForFunction(() => document.querySelector(".janela header small")?.textContent === "Rascunho salvo");
  const [, r] = await p.api("GET", "/conversas?visao=rascunhos"), [, g] = await p.api("GET", "/conversas?visao=programados");
  ok("sem cópias sobrando", r.conversas.filter((c) => c.assunto === T).length === 1 && !g.conversas.some((c) => c.assunto === T), JSON.stringify([r.conversas.length, g.conversas.length]));
  await j.getByRole("button", { name: "Descartar rascunho" }).click(); await aviso(p, "descartado");
  ok("sem erros no console", !p.erros.length, p.erros); await p.context().close();
}

async function extras() {
  const f = await entrar(B, 20001), T = "Proposta " + U; await f.api("PUT", "/preferencias", { ...PADRAO, nome: "Fábio Nunes" });
  const mandar = (assunto, h) => f.api("POST", "/enviar", { para: [{ nome: "", email: APELIDO + "@empresa-a.test" }], cc: [], cco: [], assunto, html: h, texto: "", anexos: [], referencias: [] });
  await mandar(T, `<div>Segue a proposta.</div>${"<p>Item da proposta com os detalhes combinados na visita.</p>".repeat(70)}<div>Fim da proposta</div>`); await mandar("Colorida " + U, '<div style="background:#ffeecc;color:#222;padding:12px">Oferta <b style="color:#c00">vermelha</b></div>');
  await f.context().close();
  const p = await entrar(A, 20000);
  await p.api("PUT", "/preferencias", { ...PADRAO, nome: "Elis Regina" }); await p.reload(); await linha(p, T).waitFor({ timeout: 20000 }); await linha(p, "Colorida " + U).waitFor({ timeout: 20000 });
  await conferir(p, "claro lista");

  // endereço de envio
  await p.goto(p.url().split("#")[0] + "#configuracoes/perfil"); await p.getByRole("button", { name: "Adicionar outro endereço" }).click();
  const d = p.locator("dialog"); await d.getByLabel("Endereço de e-mail").fill(B + "@empresa-b.test"); await d.getByRole("button", { name: "Adicionar", exact: true }).click(); await d.locator("[role=alert]").waitFor();
  ok("endereço dos outros é recusado com explicação", /administrador/.test(await d.locator("[role=alert]").innerText())); await p.foto("rem-recusado");
  await d.locator(".atalho", { hasText: APELIDO }).click(); await d.getByLabel("Nome que aparece").fill("Vendas"); await d.getByRole("button", { name: "Adicionar", exact: true }).click(); await d.waitFor({ state: "detached" });
  ok("o apelido entra na lista", await p.locator(".itens li", { hasText: APELIDO }).waitFor().then(() => true, () => false)); await conferir(p, "claro perfil"); await p.foto("perfil");

  // tema
  await p.goto(p.url().split("#")[0] + "#configuracoes/temas"); await p.getByRole("button", { name: "Escolher tema" }).click(); await p.getByRole("radio", { name: "Escuro" }).click(); await p.getByRole("button", { name: "Salvar" }).click(); await p.locator("dialog").waitFor({ state: "detached" }); ok("tema escuro na hora", (await html(p).getAttribute("data-tema")) === "escuro"); await p.foto("escuro-config"); await conferir(p, "escuro config");
  await p.route("**/api/eu", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"email":' })); await p.reload(); await p.getByText("Sem conexão").waitFor();
  await p.unroute("**/api/eu"); await p.getByRole("button", { name: "Tentar de novo" }).click(); await p.locator(".lateral").waitFor(); ok("resposta cortada no meio avisa e deixa tentar de novo", true);
  await p.reload(); await p.locator(".lateral").waitFor(); ok("e continua depois de recarregar", (await html(p).getAttribute("data-tema")) === "escuro");
  await p.goto(p.url().split("#")[0] + "#configuracoes/geral"); await p.getByLabel("Atalhos do teclado ativados").check(); await conferir(p, "escuro geral"); await p.getByRole("button", { name: "Salvar alterações" }).click(); await p.getByText("Suas preferências foram salvas.").waitFor();

  // atalhos
  const tecla = async (...ks) => { for (const k of ks) { await p.keyboard.press(k); await p.waitForTimeout(60); } };
  await p.locator(".topo-marca a").focus(); await tecla("g", "i"); await linha(p, T).waitFor(); await p.foto("escuro-lista"); await conferir(p, "escuro lista");
  await tecla("j", "x"); ok("j e x andam e selecionam", (await p.locator(".linha.cursor.sel").count()) === 1); await tecla("*", "n"); ok("* n desmarca", (await p.locator(".linha.sel").count()) === 0);
  await tecla("Shift+?"); await d.waitFor(); await p.foto("atalhos"); await conferir(p, "escuro atalhos"); await p.keyboard.press("Escape"); await d.waitFor({ state: "detached" });
  await tecla("c"); const j = p.locator(".janela"); await j.waitFor(); ok("c abre a janela de escrever, sem digitar a letra", (await j.getByLabel("Para", { exact: true }).inputValue()) === "");
  await corpo(j).click(); await p.keyboard.type("c e # não são atalhos aqui"); ok("digitando, as teclas são só texto", (await p.locator(".janela").count()) === 1 && (await corpo(j).innerText()).includes("c e # não"));
  const ce = await corpo(j).evaluate((x) => [getComputedStyle(x).color, getComputedStyle(x).backgroundColor]); ok("no tema escuro, o editor continua claro", ce[0] === "rgb(34, 34, 34)" && (await j.evaluate((x) => getComputedStyle(x).backgroundColor)) === "rgb(255, 255, 255)", ce);
  await j.locator(".dest-fechado").click(); await j.getByRole("button", { name: /^De:/ }).click(); await p.foto("escuro-de"); await j.getByRole("menuitemradio", { name: /Vendas/ }).click();
  ok("escolhe o remetente no campo De", /Vendas <.+@empresa-a.test>/.test(await j.getByRole("button", { name: /^De:/ }).innerText())); await conferir(p, "escuro escrever");
  await j.getByRole("button", { name: "Descartar rascunho" }).click(); await j.waitFor({ state: "detached" });

  // leitura no escuro, resposta e impressão
  await p.waitForTimeout(200); await p.locator(".topo-marca a").focus(); await tecla("/"); ok("/ vai para a pesquisa", await p.locator(".busca input").evaluate((x) => x === document.activeElement)); await p.keyboard.press("Tab");
  await linha(p, "Colorida " + U).locator(".linha-link").click(); await p.locator(".conteudo-email").first().waitFor(); ok("no tema escuro, a mensagem fica sobre branco", (await p.locator(".leitura-rolagem").evaluate((x) => getComputedStyle(x).backgroundColor)) === "rgb(255, 255, 255)"); await p.waitForTimeout(300); await p.foto("escuro-colorida");
  await tecla("u"); await linha(p, T).locator(".linha-link").click(); await p.locator(".conteudo-email").first().waitFor();
  ok("e-mail simples também: letra escura no branco", (await p.frameLocator(".conteudo-email").locator("body").evaluate((x) => getComputedStyle(x).color)) === "rgb(31, 31, 31)"); await conferir(p, "escuro leitura");
  await p.frameLocator(".conteudo-email").locator("body").click({ position: { x: 60, y: 10 } }); await tecla("r"); const r = p.locator(".resposta"); await r.waitFor();
  await corpo(r).click(); await p.keyboard.type("Fechado!"); await p.foto("escuro-resposta");
  ok("r responde, mesmo com o clique no texto do e-mail", (await corpo(r).innerText()).includes("Fechado!"));
  await r.locator(".dest-fechado").click(); ok("a resposta sai do endereço que recebeu", (await r.getByRole("button", { name: /^De:/ }).innerText()).includes(APELIDO));
  await r.getByRole("button", { name: "Enviar", exact: true }).click(); await aviso(p, "Mensagem enviada"); await p.locator(".mensagem:not(:has(.rascunho))").nth(1).waitFor({ timeout: 20000 });
  await p.getByRole("button", { name: "Imprimir tudo" }).click(); await p.waitForFunction(() => window.folha); const folha = await p.evaluate(() => window.folha);
  ok("a folha tem assunto, as duas mensagens e o histórico oculto", folha.includes(T) && folha.includes("2 mensagens") && (folha.match(/<section>/g) ?? []).length === 2 && folha.includes("anteriores oculto") && !/<script/i.test(folha), folha.slice(-900));
  if (motor === "chromium") {
    const q = await p.context().newPage(); await q.goto("http://127.0.0.1:20000/"); await q.setContent(folha); await q.waitForTimeout(400);
    const pdf = await q.pdf({ path: FOTOS && FOTOS + "/folha.pdf", format: "A4", preferCSSPageSize: true }); const n = (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
    ok("uma mensagem longa continua na página seguinte", n >= 2 && (await q.locator("[data-corpo]").first().innerText()).includes("Fim da proposta"), n); await q.close();
  }
  if (motor !== "webkit") await p.locator("iframe.folha").waitFor({ state: "detached" }); // enquanto imprime, o navegador fica com o teclado
  await p.locator(".topo-marca a").focus(); await tecla("e"); ok("e arquiva", await aviso(p, "arquivada")); await tecla("z"); ok("z desfaz", await aviso(p, "desfeita"));
  await p.api("PUT", "/preferencias", { ...PADRAO, tema: "auto" }); await p.waitForTimeout(400); await p.emulateMedia({ colorScheme: "dark" }); await p.waitForFunction(() => document.documentElement.dataset.tema === "escuro"); await p.emulateMedia({ colorScheme: "light" }); await p.waitForFunction(() => document.documentElement.dataset.tema === "claro"); ok("o automático segue o sistema", true);
  await p.api("PUT", "/preferencias", PADRAO);
  ok("contraste de leitura em todas as telas", !ruins.length, "\n         " + ruins.join("\n         "));
  ok("sem erros no console", !p.erros.length, p.erros); await p.context().close();
}

/** Outra pessoa sem abrir outra página: poupa memória, que falta ao WebKit. */
async function pelaApi(usuario, porta) {
  const o = { method: "POST", headers: { "X-Hmail": "1", "Content-Type": "application/json" } }, u = `http://127.0.0.1:${porta}/api`;
  const r = await fetch(u + "/login", { ...o, body: JSON.stringify({ usuario, senha: process.env.SENHA, manter: false }) }), cookie = r.headers.get("set-cookie").split(";")[0];
  return { api: async (method, c, d) => { const x = await fetch(u + c, { method, headers: { ...o.headers, cookie }, body: d && JSON.stringify(d) }); return [x.status, await x.json().catch(() => null)]; } };
}

async function perfil() {
  const JOEL = "joel@empresa-b.test", S1 = "Nova-Senha-" + U, S0 = process.env.SENHA;
  const jo = await pelaApi("joel", 20001), codigos = async () => { const [, l] = await jo.api("GET", "/conversas?visao=todos&q=" + encodeURIComponent("de:avisos@empresa-a.test")); return l.conversas.flatMap((c) => c.assunto.match(/\d{4} \d{4}/) ?? []); };
  // O link vem no corpo do e-mail de recuperação.
  const links = async () => { const [, l] = await jo.api("GET", "/conversas?visao=todos&q=" + encodeURIComponent("de:avisos@empresa-a.test assunto:nova")); const r = []; for (const c of l.conversas.slice(0, 1)) for (const m of (await jo.api("GET", "/conversas/" + c.id))[1]) { const [, k] = await jo.api("GET", `/mensagens/${m.id}/corpo`); const t = JSON.stringify(k).match(/#redefinir\/[\w.-]+/); if (t) r.push(t[0]); } return r; };
  const pegar = async (antes) => { for (let i = 0; i < 60; i++) { const n = (await codigos()).find((c) => !antes.includes(c)); if (n) return n; await p.waitForTimeout(400); } throw new Error("o código não chegou"); };
  const p = await entrar("lia", 20000); await p.api("PUT", "/preferencias", { ...PADRAO, nome: "Lia" }); await p.api("DELETE", "/perfil/avatar"); await p.api("POST", "/perfil/seguranca/remover", { senha: S0 }); await p.reload(); await p.locator(".lateral").waitFor();
  await p.locator("button.conta").click(); await p.foto("conta"); await p.getByRole("link", { name: "Gerenciar seu perfil" }).click();
  await p.locator(".perfil .foto-grande").click(); const d = p.locator("dialog"); await d.waitFor();
  const cor = await p.locator(".topo-marca").screenshot(); await d.locator("input[type=file]").setInputFiles({ name: "eu.png", mimeType: "image/png", buffer: cor }); await d.locator(".recorte-area img").waitFor();
  const cx = await d.locator(".recorte-area").boundingBox(); await p.mouse.move(cx.x + 100, cx.y + 100); await p.mouse.down(); await p.mouse.move(cx.x + 40, cx.y + 100, { steps: 4 }); await p.mouse.up(); await d.getByLabel("Zoom").fill("1.4"); await p.foto("foto");
  await d.getByRole("button", { name: "Salvar foto" }).click(); await d.waitFor({ state: "detached" }); await p.locator(".conta img.avatar").waitFor();
  ok("a foto aparece no topo", await p.locator(".conta img.avatar").evaluate((x) => new Promise((r) => { const f = () => r(x.naturalWidth === 320); if (x.complete) f(); else x.onload = f; })));
  await p.getByRole("textbox", { name: "Seu nome" }).fill("Lia Campos"); await p.locator(".perfil form button").click(); ok("o nome é salvo", await aviso(p, "Nome salvo"));

  await p.getByRole("link", { name: "Segurança", exact: true }).first().click(); await p.locator(".seguranca").waitFor();
  let antes = await codigos(); await p.getByRole("group", { name: "E-mail de segurança" }).getByRole("button", { name: "Cadastrar" }).click();
  await d.getByLabel("Endereço de outra conta sua").fill(JOEL); await d.getByLabel("Sua senha atual").fill("errada"); await d.getByRole("button", { name: "Enviar código" }).click(); await d.locator("[role=alert]").waitFor();
  ok("senha errada é avisada no diálogo", /não confere/.test(await d.locator("[role=alert]").innerText()));
  await d.getByLabel("Sua senha atual").fill(S0); await d.getByRole("button", { name: "Enviar código" }).click(); await d.getByLabel("Código").waitFor(); await p.foto("codigo"); await d.getByLabel("Código").fill(await pegar(antes));
  const cod = await d.getByLabel("Código").inputValue(); for (const [x, y] of [[20, 400], [700, 15], [1200, 700]]) await p.mouse.click(x, y); for (let i = 0; i < 4; i++) await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  ok("clicar fora ou Esc não fecha a janela nem perde o código", await d.isVisible() && (await d.getByLabel("Código").inputValue()) === cod);
  await d.getByRole("button", { name: "Confirmar" }).click(); await d.waitFor({ state: "detached" });
  await p.locator(".seguranca b", { hasText: JOEL }).waitFor(); ok("o e-mail de segurança fica na tela", true); await p.foto("perfil-completo");

  await p.getByRole("button", { name: "Trocar senha" }).click(); await d.getByLabel("Senha atual").fill(S0); await d.getByLabel(/^Senha nova/).fill(S1); await d.getByLabel("Repita a senha nova").fill(S1 + "x"); await d.getByRole("button", { name: "Trocar senha" }).click(); await d.locator("[role=alert]").waitFor();
  ok("senhas diferentes são avisadas", /não são iguais/.test(await d.locator("[role=alert]").innerText())); await p.foto("senha");
  await d.getByLabel("Repita a senha nova").fill(S1); await d.getByRole("button", { name: "Trocar senha" }).click(); ok("troca a senha e continua dentro", await aviso(p, "Senha trocada") && (await p.api("GET", "/pastas"))[0] === 200);
  await p.locator("button.conta").click(); await p.getByRole("button", { name: "Sair" }).click();

  antes = await links(); await p.getByRole("button", { name: "Esqueceu a senha?" }).click(); await p.getByLabel("E-mail de segurança").fill("ninguem@fora.test"); await p.getByRole("button", { name: "Enviar link" }).click(); await p.locator(".login [role=alert]").waitFor(); await p.foto("recuperar-nao-existe");
  ok("endereço não cadastrado: avisa e não abre a tela do código", /não existe/.test(await p.locator(".login [role=alert]").innerText()) && !(await p.getByRole("heading", { name: "Confira o seu e-mail" }).count()));
  await p.getByLabel("E-mail de segurança").fill(JOEL); await p.foto("recuperar");
  await p.getByRole("button", { name: "Enviar link" }).click(); await p.getByRole("heading", { name: "Confira o seu e-mail" }).waitFor(); await p.foto("recuperar-codigo");
  let l; for (let i = 0; i < 60 && !l; i++) { l = (await links()).find((x) => !antes.includes(x)); if (!l) await p.waitForTimeout(400); }
  await p.evaluate((h) => { location.hash = h; }, l); await p.getByRole("heading", { name: "Criar uma senha nova" }).waitFor(); ok("o link mostra de que conta é", /lia@empresa-a\.test/.test(await p.locator(".login form").innerText())); await p.foto("redefinir");
  await p.getByLabel(/^Senha nova/).fill(S0); await p.getByLabel("Repita a senha nova").fill(S0); await p.getByRole("button", { name: "Salvar e entrar" }).click(); await p.locator(".painel").waitFor({ timeout: 15000 });
  ok("cria outra senha pelo link e entra", (await p.locator(".conta img.avatar").count()) === 1 && !p.url().includes("redefinir"));
  await p.api("POST", "/perfil/seguranca/remover", { senha: S0 });
  ok("sem erros no console", !p.erros.length, p.erros); await p.context().close();
  const q = await abrir(20000); await q.goto("http://127.0.0.1:20000/" + l); await q.getByText("venceu ou já foi usado").waitFor(); await q.foto("link-usado"); await q.getByRole("button", { name: "Ir para a entrada" }).click(); await q.getByLabel("Usuário").waitFor(); ok("link usado é explicado e leva à entrada", true); await q.context().close();
}

async function celular() {
  const p = await entrar(A, 20000, { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: motor !== "firefox" }), largura = async (n) => ok(n + " cabe na tela", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await p.evaluate(() => document.documentElement.scrollWidth));
  await p.api("PUT", "/preferencias", { ...PADRAO, tema: "escuro" }); const raiz = p.url().split("#")[0];
  await p.goto(raiz + "#configuracoes/perfil"); await p.reload(); await p.locator(".perfil").waitFor(); await p.waitForTimeout(400); await p.foto("cel-perfil"); await largura("o perfil");
  await p.goto(raiz + "#entrada"); await p.locator(".linha").first().waitFor(); await p.foto("cel-escuro"); await p.locator(".botao-escrever").click();
  const j = p.locator(".janela"); await j.getByLabel("Para", { exact: true }).fill("x@empresa-b.test"); await p.keyboard.press("Enter"); await j.getByLabel("Assunto").fill("Do celular " + U); await j.getByRole("button", { name: "Mais opções de envio" }).click(); await p.foto("cel-menu"); await j.getByRole("menuitem", { name: "Programar envio" }).click();
  const d = p.locator("dialog"); await d.getByText("Escolher data e hora").click(); await d.locator(".calendario").waitFor(); await p.foto("cel-hora"); const cx = await d.boundingBox(); ok("o calendário cabe na tela", cx.x >= 0 && cx.x + cx.width <= 390 && cx.y >= 0 && cx.y + cx.height <= 780, JSON.stringify(cx));
  await d.getByRole("button", { name: "Cancelar" }).click(); await j.getByRole("button", { name: "Descartar rascunho" }).click();
  await p.api("PUT", "/preferencias", PADRAO); ok("sem erros no console", !p.erros.length, p.erros); await p.context().close();
}

const partes = { programar, extras, perfil, celular };
for (const n of (process.argv[3] ?? "programar,extras,perfil,celular").split(",")) try { await partes[n](); } catch (e) { ok(n + " até o fim", false, e.message.slice(0, 900)); }
await b.close();
console.log(`\n${rel.filter((r) => r[1]).length}/${rel.length} passaram em ${motor}`);
process.exit(rel.every((r) => r[1]) ? 0 : 1);
