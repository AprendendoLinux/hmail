// A pesquisa enquanto a pessoa digita: node teste/pesquisa.mjs [chromium|firefox|webkit] [mesa,resultados,pastas,celular]
// Antes: python3 teste/povoar.py ana
import * as pw from "playwright";
const [nav = "chromium", quais = "mesa,resultados,pastas,celular"] = process.argv.slice(2);
const URL_A = "http://127.0.0.1:20000/", FOTOS = process.env.FOTOS;
let falhas = 0;
const ok = (n, c, x = "") => { if (!c) falhas++; console.log(`${c ? "  ok   " : "  FALHOU "}${n} ${c ? "" : x}`); };
const b = await pw[nav].launch();

async function entrar(op, nome) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...op }), p = await c.newPage();
  p.setDefaultTimeout(8000); p.erros = []; p.pedidos = [];
  p.on("console", (m) => { if (m.type() === "error" && !/401/.test(m.text())) p.erros.push(m.text()); });
  p.on("pageerror", (e) => p.erros.push(e.message));
  p.on("request", (r) => { if (r.url().includes("/api/sugestoes")) p.pedidos.push(new URL(r.url()).searchParams.get("q")); });
  p.foto = (n) => FOTOS && p.screenshot({ path: `${FOTOS}/pesq-${nome}-${n}.png` });
  await p.goto(URL_A);
  await p.getByLabel("Usuário").fill("ana"); await p.getByLabel("Senha", { exact: true }).fill(process.env.SENHA);
  await p.getByRole("button", { name: "Entrar" }).click(); await p.locator(".linha").first().waitFor();
  p.api = (m, c, corpo) => p.evaluate(async ([m, c, corpo]) => (await fetch("/api" + c, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: corpo && JSON.stringify(corpo) })).json(), [m, c, corpo]);
  for (const t of await p.api("GET", "/pesquisas")) await p.api("DELETE", "/pesquisas", { texto: t });
  p.campo = p.getByLabel("Pesquisar e-mail"); p.previa = p.locator(".pesq"); p.op = p.previa.getByRole("option");
  p.pesq0 = () => p.previa.locator(".pesq-item.alta:not(a)");
  return p;
}
const hash = (p) => p.evaluate(() => decodeURIComponent(location.hash));
const chegar = (p, t) => p.waitForFunction((t) => decodeURIComponent(location.hash) === t, t);
const msgs = (p) => p.previa.locator("a.pesq-item");

const partes = {
  async mesa() {
    const p = await entrar({ viewport: { width: 1366, height: 768 } }, "mesa");
    await p.campo.click(); await p.previa.waitFor();
    ok("ao clicar abre os filtros, sem mensagens", (await p.previa.locator(".atalho").allInnerTexts()).join() === "Com anexo,Últimos 7 dias,Enviadas por mim" && (await p.op.count()) === 0);
    await p.keyboard.type("a"); await msgs(p).nth(4).waitFor(); await p.pesq0().nth(1).waitFor();
    ok("uma letra: 2 pessoas, 5 mensagens e todos os resultados", (await p.previa.locator(".pesq-item.alta:not(a)").count()) === 2 && (await msgs(p).count()) === 5 && /Todos os resultados da pesquisa por "a"\s*Pressione ENTER/.test(await p.op.last().innerText()), await p.previa.innerText());
    await p.foto("uma-letra");
    await p.campo.fill("j"); await p.previa.getByText("julio@padariacentral.test").waitFor();
    ok("negrito só na letra, no nome", (await p.previa.locator(".pesq-item.alta:not(a) strong b").first().innerText()) === "J");
    await p.campo.fill("orc"); await msgs(p).first().waitFor(); await p.waitForFunction(() => document.querySelector("a.pesq-item b")?.textContent === "Orçamento"); ok("no assunto, a palavra inteira, sem ligar para acento", true);
    // teclado
    await p.keyboard.press("ArrowDown"); ok("seta marca a primeira", (await p.op.first().getAttribute("aria-selected")) === "true" && (await p.campo.getAttribute("aria-activedescendant")) === "pesq-0");
    await p.keyboard.press("ArrowUp"); await p.keyboard.press("ArrowUp"); ok("seta para cima dá a volta", (await p.op.last().getAttribute("aria-selected")) === "true");
    await p.keyboard.press("Escape"); ok("Esc fecha e mantém o texto", (await p.previa.count()) === 0 && (await p.campo.inputValue()) === "orc");
    await p.keyboard.press("ArrowDown"); await p.previa.waitFor(); await p.keyboard.press("Escape");
    // digitação rápida: vale o último texto, e o mouse parado não escolhe nada
    await p.mouse.move(600, 300); await p.campo.fill(""); p.pedidos = [];
    await p.keyboard.type("contrato", { delay: 15 }); await p.previa.locator("a", { hasText: "Contrato assinado" }).waitFor(); ok("digitando rápido, não pede a cada letra se a anterior não voltou", p.pedidos.length <= 8 && p.pedidos.at(-1) === "contrato", p.pedidos.join());
    await p.keyboard.press("Enter"); await chegar(p, "#busca/contrato"); await p.locator(".linha", { hasText: "Contrato assinado" }).waitFor(); ok("Enter pesquisa e fecha", (await p.previa.count()) === 0 && !(await p.campo.evaluate((x) => x === document.activeElement)));
    // mensagem abre direto; voltar vai para os resultados
    await p.campo.fill("extrato"); await msgs(p).first().click(); await p.locator(".leitura h1", { hasText: "Seu extrato" }).waitFor(); ok("clicar na mensagem abre ela", /^#busca\/extrato\/\d+$/.test(await hash(p)) && (await p.campo.inputValue()) === "extrato", await hash(p));
    await p.keyboard.press("Escape"); await p.getByRole("button", { name: /Voltar/ }).or(p.getByRole("link", { name: /Voltar/ })).first().click(); await chegar(p, "#busca/extrato"); ok("voltar mostra os resultados", true);
    // pessoa
    await p.campo.fill("júlio"); await p.previa.getByText("julio@padariacentral.test").first().click(); await chegar(p, "#busca/julio@padariacentral.test"); await p.locator(".linha").first().waitFor(); ok("clicar na pessoa mostra o que trocou com ela", true);
    // recentes
    await p.getByRole("button", { name: "Limpar pesquisa" }).click(); await chegar(p, "#entrada"); await p.campo.click(); await p.op.nth(1).waitFor();
    ok("recentes ao clicar, a última primeiro", (await p.op.allInnerTexts()).join() === "julio@padariacentral.test,contrato", (await p.op.allInnerTexts()).join()); await p.op.first().hover(); await p.foto("recentes");
    await p.keyboard.type("cont"); await p.op.first().waitFor(); ok("recente que começa igual vem primeiro", (await p.op.first().innerText()) === "contrato"); await p.campo.fill("");
    await p.op.first().hover(); await p.op.first().getByRole("button", { name: /Remover/ }).click(); await p.waitForFunction(() => document.querySelectorAll(".pesq [role=option]").length === 1); ok("remove uma recente sem fechar", await p.previa.isVisible());
    await p.keyboard.press("ArrowDown"); await p.keyboard.press("Delete"); await p.waitForFunction(() => !document.querySelector(".pesq [role=option]")); ok("Delete remove a marcada", (await p.api("GET", "/pesquisas")).length === 0);
    // filtros
    await p.keyboard.type("a"); await msgs(p).nth(4).waitFor(); await p.previa.getByRole("button", { name: "Com anexo" }).click(); await p.waitForFunction(() => document.querySelector(".busca input").value === "tem:anexo a"); await p.waitForTimeout(300);
    ok("Com anexo filtra as sugestões e deixa continuar digitando", (await msgs(p).locator(".pesq-data .so-leitor").count()) === (await msgs(p).count()) && (await p.campo.evaluate((x) => x === document.activeElement && x.selectionStart === x.value.length))); await p.foto("filtro");
    await p.previa.getByRole("button", { name: "Com anexo" }).click(); ok("clicar de novo tira", (await p.campo.inputValue()) === "a");
    // marcadores e operadores
    await p.campo.fill("fin"); await p.op.filter({ hasText: "Marcador" }).first().click(); await chegar(p, "#busca/marcador:financeiro"); await p.waitForFunction(() => document.querySelectorAll(".linha").length === 2); ok("sugere marcador", true);
    await p.campo.fill("de:jul"); await p.op.first().click(); await chegar(p, "#busca/de:julio@padariacentral.test"); ok("completa de:", true);
    await p.campo.fill("contrato em:ent"); await p.op.filter({ hasText: "em:entrada" }).click(); await chegar(p, "#busca/contrato em:entrada"); ok("completa em:, sem perder o resto", true);
    // painel e pesquisa não abrem juntos
    await p.campo.click(); await p.getByRole("button", { name: "Mostrar opções de pesquisa" }).click(); ok("opções de pesquisa fecham as sugestões", (await p.previa.count()) === 0 && (await p.locator(".painel-busca").isVisible()));
    await p.campo.click(); ok("e o contrário", (await p.previa.isVisible()) && (await p.locator(".painel-busca").count()) === 0);
    await p.mouse.click(700, 760); ok("clicar fora fecha", (await p.previa.count()) === 0);
    await p.campo.fill('<img src=x onerror=alert(1)>'); await p.op.last().waitFor(); ok("o texto digitado é só texto", (await p.previa.locator("img[src=x]").count()) === 0);
    await p.api("PUT", "/preferencias", { tema: "escuro" }); await p.waitForFunction(() => /escuro/.test(document.documentElement.outerHTML.slice(0, 300))); await p.campo.fill("a"); await msgs(p).nth(4).waitFor(); await p.foto("escuro"); await p.api("PUT", "/preferencias", { tema: "claro" });
    ok("sem erros no console", !p.erros.length, p.erros.join("|"));
  },
  async resultados() {
    const p = await entrar({ viewport: { width: 1366, height: 768 } }, "res"), at = p.locator(".lista-area .atalhos");
    await p.goto(URL_A + "#busca/a"); await at.waitFor(); await p.locator(".linha").first().waitFor();
    ok("filtros em ordem", (await at.getByRole("button").allInnerTexts()).map((x) => x.trim()).join() === "De,Qualquer período,Com anexo,Para,Não lidas,Pesquisa avançada", (await at.getByRole("button").allInnerTexts()).join());
    const f = (n) => at.locator(".ficha-filtro").nth(n);
    await f(0).getByRole("button").click(); await f(0).getByLabel("Nome ou e-mail").fill("jul"); await f(0).getByRole("checkbox").first().check(); await f(0).getByLabel("Nome ou e-mail").fill("bancohorizonte"); await f(0).getByRole("checkbox").nth(1).check(); await p.foto("de");
    await f(0).getByRole("button", { name: "Aplicar" }).click(); await chegar(p, "#busca/a de:(julio@padariacentral.test OR avisos@bancohorizonte.test)"); await f(0).getByRole("button", { name: "De: Júlio Martins +1", exact: true }).waitFor(); await p.locator(".linha").first().waitFor(); ok("De, com duas pessoas", (await p.locator(".linha").count()) >= 2, await f(0).innerText());
    await f(0).getByRole("button", { name: /Tirar/ }).click(); await chegar(p, "#busca/a"); ok("o X tira o filtro", true);
    await f(1).getByRole("button").click(); await p.foto("data"); await f(1).getByRole("menuitemradio", { name: "Há mais de uma semana" }).click(); await chegar(p, "#busca/a mais_antigo_que:7d"); await p.locator(".linha", { hasText: "Contrato assinado" }).waitFor(); ok("data", (await p.locator(".linha", { hasText: "Seu extrato" }).count()) === 0);
    await f(0).getByRole("button").first().click(); await f(0).getByRole("menuitemradio", { name: "Intervalo personalizado..." }).click(); await f(0).getByLabel("De", { exact: false }).first().fill("2026-12-20"); await f(0).getByLabel("Até").fill("2026-12-27"); await f(0).getByRole("button", { name: "Aplicar" }).click(); await chegar(p, "#busca/a depois:2026/12/20 antes:2026/12/28"); await f(0).getByRole("button", { name: "Intervalo personalizado", exact: true }).waitFor(); ok("intervalo, com o último dia dentro", true);
    await f(0).getByRole("button", { name: /Tirar/ }).click(); await chegar(p, "#busca/a");
    await at.getByRole("button", { name: "Com anexo" }).click(); await chegar(p, "#busca/a tem:anexo"); await at.getByRole("button", { name: "Com anexo", pressed: true }).click(); await chegar(p, "#busca/a"); ok("Com anexo liga e desliga", true);
    await p.goto(URL_A + "#busca/a%20tem:pdf"); await at.getByRole("button", { name: "PDF", pressed: true }).waitFor(); ok("tem:pdf escrito à mão aparece no filtro", true);
    await at.getByRole("button", { name: "Não lidas" }).click(); await chegar(p, "#busca/a tem:pdf está:não-lida"); ok("filtros se somam", true);
    await p.goto(URL_A + "#busca/está:não-lida"); await at.getByRole("button", { name: "Não lidas", pressed: true }).click(); await chegar(p, "#todos"); ok("tirar o único filtro mostra todos os e-mails", true);
    await p.goto(URL_A + "#busca/em:enviados"); await at.waitFor(); ok("nos enviados não há De nem Não lidas", (await at.getByRole("button").allInnerTexts()).map((x) => x.trim()).join() === "Qualquer período,Com anexo,Para,Pesquisa avançada");
    ok("os filtros ficam acima da barra", await p.evaluate(() => document.querySelector(".lista-area .atalhos").getBoundingClientRect().bottom <= document.querySelector(".lista-area .barra").getBoundingClientRect().top + 1)); await p.foto("enviados");
    ok("sem erros no console", !p.erros.length, p.erros.join("|"));
  },
  async pastas() {
    const p = await entrar({ viewport: { width: 1366, height: 768 } }, "pastas"), at = p.locator(".lista-area .atalhos"), nomes = async () => (await at.getByRole("button").allInnerTexts()).map((x) => x.trim()).join(), linha = p.locator(".linha").first();
    ok("na Caixa de entrada não há filtros", (await at.count()) === 0 && (await p.campo.inputValue()) === "");
    await p.goto(URL_A + "#enviados"); await at.waitFor(); await linha.waitFor(); await p.foto("enviados");
    ok("Enviados: período, anexo e Para", (await nomes()) === "Qualquer período,Com anexo,Para,Pesquisa avançada", await nomes()); ok("a pesquisa mostra em:enviados", (await p.campo.inputValue()) === "em:enviados");
    const f = (n) => at.locator(".ficha-filtro").nth(n);
    await f(0).getByRole("button").click(); ok("os períodos", (await f(0).getByRole("menuitemradio").allInnerTexts()).map((x) => x.trim()).join() === "Qualquer período,Há mais de uma semana,Há mais de um mês,Há mais de seis meses,Há mais de um ano,Intervalo personalizado..." && (await f(0).getByRole("menuitemradio", { checked: true }).innerText()).trim() === "Qualquer período"); await p.foto("periodo"); await p.keyboard.press("Escape");
    await f(1).getByRole("button").click(); await f(1).locator(".pessoa-filtro").nth(1).waitFor(); ok("Para começa por mim, com nome e e-mail", /ana@empresa-a\.test/.test(await f(1).locator(".pessoa-filtro").first().innerText())); await p.foto("para");
    await f(1).getByLabel("Nome ou e-mail").fill("bru"); await f(1).locator(".pessoa-filtro", { hasText: "bruno@empresa-a.test" }).getByRole("button").click(); await chegar(p, "#busca/em:enviados para:bruno@empresa-a.test"); await linha.waitFor(); ok("um clique na pessoa já filtra, e De aparece", /^Para: Bruno.*,,De,Qualquer período,Com anexo,Pesquisa avançada$/.test(await nomes()), await nomes());
    await f(0).getByRole("button", { name: /Tirar/ }).click(); await chegar(p, "#enviados"); ok("tirar o filtro volta para a pasta", true);
    await at.getByRole("button", { name: "Com anexo" }).click(); await chegar(p, "#busca/em:enviados tem:anexo"); await at.getByRole("button", { name: "PDF" }).waitFor(); await p.foto("anexo"); ok("Com anexo vai para a frente e abre os tipos", (await nomes()) === "Com anexo,PDF,Imagem,Arquivo (zip),Vídeo,De,Qualquer período,Para,Pesquisa avançada", await nomes());
    for (const [n, q] of [["Arquivo (zip)", "zip"], ["Vídeo", "vídeo"], ["PDF", "pdf"]]) { await at.getByRole("button", { name: n, exact: true }).click(); await chegar(p, "#busca/em:enviados tem:" + q); await at.getByRole("button", { name: n, exact: true, pressed: true }).waitFor(); }
    ok("os tipos trocam entre si", (await at.locator("[aria-pressed=true]").allInnerTexts()).map((x) => x.trim()).join() === "Com anexo,PDF"); await at.getByRole("button", { name: "PDF", pressed: true }).click(); await chegar(p, "#busca/em:enviados tem:anexo"); await at.getByRole("button", { name: "Com anexo", pressed: true }).click(); await chegar(p, "#enviados"); ok("desligar volta para Enviados", true);
    // Um marcador, com nome que atrapalharia a pesquisa.
    const ps = await p.api("GET", "/pastas"), m = ps.find((x) => x.papel === "marcador" && x.total > 0); await p.goto(URL_A + "#marcador/" + m.id); await linha.waitFor(); ok("no computador, sem título repetido", (await p.locator("h1.titulo-visao").boundingBox()).height <= 1); const antes = await p.locator(".linha").count(), txt = await p.campo.inputValue(); ok("marcador: texto e filtros", txt.startsWith("marcador:") && (await nomes()) === "De,Qualquer período,Com anexo,Para,Não lidas,Pesquisa avançada", txt + " | " + await nomes()); await p.foto("marcador");
    await p.api("GET", `/conversas?visao=todos&q=${encodeURIComponent(txt)}`).then(async (r) => ok("o texto do marcador traz as mesmas conversas", r.total === (await p.api("GET", `/conversas?visao=marcador:${m.id}&q=`)).total && antes > 0, r.total));
    await at.getByRole("button", { name: "Não lidas" }).click(); await chegar(p, `#busca/${txt} está:não-lida`); await at.getByRole("button", { name: "Não lidas", pressed: true }).click(); await chegar(p, "#marcador/" + m.id); ok("e volta para o marcador", true);
    // A caixa de pesquisa, dentro da pasta.
    await p.goto(URL_A + "#enviados"); await linha.waitFor(); await p.campo.click(); ok("ao clicar, pronta para continuar o texto", (await p.campo.inputValue()) === "em:enviados "); await p.keyboard.press("Enter"); await p.waitForTimeout(200); ok("Enter sem mudar nada fica na pasta", (await hash(p)) === "#enviados");
    await p.campo.click(); await p.keyboard.press("End"); await p.keyboard.type("a"); await p.keyboard.press("Enter"); await chegar(p, "#busca/em:enviados a"); ok("escrever pesquisa dentro da pasta", true);
    await p.goto(URL_A + "#enviados"); await linha.waitFor(); await at.getByRole("button", { name: "Pesquisa avançada" }).click(); ok("Pesquisa avançada já vem com a pasta", (await p.getByLabel("Pesquisar em").inputValue()) === "em:enviados"); await p.keyboard.press("Escape");
    await p.goto(URL_A + "#estrela"); await p.goto(URL_A + "#enviados"); await p.getByRole("button", { name: "Limpar pesquisa" }).click(); await chegar(p, "#entrada"); ok("o X volta para a Caixa de entrada", true);
    for (const [v, q] of [["estrela", "está:com-estrela"], ["importante", "está:importante"], ["rascunhos", "em:rascunhos"], ["spam", "em:spam"], ["lixeira", "em:lixeira"], ["todos", ""], ["programados", "em:programados"]]) { await p.goto(URL_A + "#" + v); await p.waitForTimeout(350); ok(v, (await p.campo.inputValue()) === q && (await at.count()) === (v === "programados" ? 0 : 1), await p.campo.inputValue()); }
    await p.goto(URL_A + "#todos"); await at.getByRole("button", { name: "Com anexo" }).click(); await chegar(p, "#busca/tem:anexo"); await at.getByRole("button", { name: "Com anexo", pressed: true }).click(); await chegar(p, "#todos"); ok("Todos os e-mails", true);
    await p.api("PUT", "/preferencias", { tema: "escuro" }); await p.goto(URL_A + "#enviados"); await at.waitFor(); await p.waitForTimeout(400); await f(1).getByRole("button").click(); await f(1).locator(".pessoa-filtro").nth(1).waitFor(); await p.foto("escuro"); await p.api("PUT", "/preferencias", { tema: "claro" });
    ok("sem erros no console", !p.erros.length, p.erros.join("|"));
  },
  async celular() {
    const p = await entrar({ viewport: { width: 390, height: 780 }, hasTouch: true, ...(nav === "firefox" ? {} : { isMobile: true }) }, "cel");
    await p.campo.tap(); await p.previa.waitFor(); await p.keyboard.type("a"); await msgs(p).nth(4).waitFor(); await p.foto("uma-letra");
    ok("ocupa a tela toda, sem sobrar para o lado", await p.evaluate(() => { const r = document.querySelector(".pesq").getBoundingClientRect(); return r.top === 60 && r.width === 390 && innerWidth === 390 && Math.round(r.bottom) === innerHeight && document.documentElement.scrollWidth <= innerWidth; }));
    await p.locator(".busca").getByRole("button", { name: "Voltar" }).tap(); ok("a seta volta para a caixa", (await p.previa.count()) === 0 && (await p.campo.inputValue()) === "");
    await p.campo.tap(); await p.keyboard.type("extrato"); await msgs(p).first().tap(); await p.locator(".leitura h1", { hasText: "Seu extrato" }).waitFor(); ok("tocar na mensagem abre ela", true);
    await p.goto(URL_A + "#busca/a"); const at = p.locator(".lista-area .atalhos"); await at.waitFor(); await p.foto("resultados");
    ok("os filtros ficam em uma linha", (await at.boundingBox()).height < 52); for (const n of [0, 1, 2]) { await at.locator(".ficha-filtro").nth(n).getByRole("button").tap(); const r = await at.locator(".menu-caixa").boundingBox(); ok(`o menu ${n + 1} cabe na tela`, r.x >= 0 && r.x + r.width <= 390, JSON.stringify(r)); if (n === 2) await p.foto("menu"); await p.keyboard.press("Escape"); }
    await p.goto(URL_A + "#enviados"); await at.waitFor(); await p.foto("pasta"); ok("na pasta, os filtros aparecem e a pesquisa fica vazia", (await p.campo.inputValue()) === "" && (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390); await at.locator(".ficha-filtro").nth(1).getByRole("button").tap(); await at.locator(".pessoa-filtro").nth(1).waitFor(); await p.foto("pasta-para");
    ok("sem erros no console", !p.erros.length, p.erros.join("|"));
  },
};
for (const k of quais.split(",")) { console.log(k); try { await partes[k](); } catch (e) { ok(k, false, (e.stack ?? e.message).slice(0, 900)); } }
await b.close();
console.log("falhas:", falhas); process.exit(falhas ? 1 : 0);
