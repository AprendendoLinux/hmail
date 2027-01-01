// Teste da interface num navegador de verdade (Playwright em contêiner).
// Antes: python3 teste/povoar.py ana && python3 teste/povoar.py hostil && python3 teste/filtros.py
import { chromium } from "playwright";
const URL_A = "http://127.0.0.1:20000/", FOTOS = process.env.FOTOS;
const rel = [], ok = (n, c, x = "") => { rel.push([n, !!c]); console.log(`${c ? "  ok   " : "  FALHOU "}${n} ${x}`); };
const b = await chromium.launch();

async function entrar(op, nome, url = URL_A, usuario = "ana") {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...op }), p = await c.newPage();
  p.setDefaultTimeout(8000);
  p.erros = []; p.fora = [];
  p.on("console", (m) => { if (m.type() === "error" && !/401/.test(m.text())) p.erros.push(m.text()); });
  p.on("pageerror", (e) => p.erros.push(e.message));
  p.on("request", (r) => { if (!r.url().startsWith(new URL(url).origin) && !/^(data|about|blob):/.test(r.url())) p.fora.push(r.url()); });
  p.foto = (n) => FOTOS && p.screenshot({ path: `${FOTOS}/${nome}-${n}.png` });
  await p.goto(url);
  await p.getByLabel("Usuário").fill(usuario);
  await p.getByLabel("Senha", { exact: true }).fill(process.env.SENHA);
  await p.getByRole("button", { name: "Entrar" }).click();
  await p.locator(".linha").first().waitFor();
  return p;
}
const linha = (p, t) => p.locator(".linha", { hasText: t });

async function mesa() {
  const p = await entrar({ viewport: { width: 1366, height: 768 } }, "mesa");
  const nome = "Teste " + Date.now().toString(36);
  await p.getByRole("button", { name: "Criar novo marcador" }).click();
  await p.getByLabel("Nome do marcador").fill(nome); await p.foto("novo-marcador");
  await p.getByRole("button", { name: "Criar", exact: true }).click();
  const item = p.locator(".item.marcador", { hasText: nome }); await item.waitFor();
  ok("cria marcador pela interface", true);
  await item.hover(); await item.getByRole("button", { name: /Opções/ }).click(); await p.foto("cor"); await item.getByRole("button", { name: "verde" }).click();
  await item.locator(".etq.cor-verde").waitFor(); ok("troca a cor", true);

  const f = linha(p, "Fotos do evento");
  await f.getByRole("checkbox").click();
  await p.getByRole("button", { name: "Marcadores", exact: true }).click();
  await p.locator(".menu-marcadores").getByRole("menuitemcheckbox", { name: nome }).click(); await p.foto("aplicar");
  await f.locator(".chip.cor-verde").waitFor(); ok("aplica marcador e mostra a etiqueta colorida", true);
  await p.keyboard.press("Escape");
  await f.hover(); await f.getByRole("button", { name: "Arquivar" }).click();
  await f.waitFor({ state: "detached" }); await item.locator("a").click(); await linha(p, "Fotos do evento").waitFor();
  ok("arquivada, continua no marcador", true);
  await p.getByRole("button", { name: "Desfazer" }).click(); await p.locator(".item", { hasText: "Caixa de entrada" }).first().click(); await f.waitFor(); ok("desfazer devolve à entrada", true);
  await p.getByText("Ação desfeita.").waitFor();
  await f.hover(); await f.getByRole("button", { name: "Excluir" }).click(); await f.waitFor({ state: "detached" });
  await p.getByText("movida para a lixeira").waitFor(); await p.waitForTimeout(600);
  await p.getByRole("button", { name: "Desfazer" }).click(); await f.locator(".chip.cor-verde").waitFor(); ok("desfazer a exclusão recoloca o marcador", true);

  await p.getByLabel("Pesquisar e-mail").fill("extrato"); await p.keyboard.press("Enter");
  await p.getByText("Resultados para").waitFor(); await linha(p, "Seu extrato").waitFor(); ok("busca", (await p.locator(".linha").count()) === 1);
  await p.goBack(); await p.getByText("Resultados para").waitFor({ state: "detached" }); await p.locator(".linha").nth(5).waitFor();
  await p.getByRole("button", { name: "Mais antigas" }).click(); await p.getByText(/^51–/).waitFor(); ok("segunda página", true);
  await p.goBack();

  const antes = p.fora.length;
  await linha(p, "Hostil").locator("a").click(); await p.locator(".imagens").waitFor();
  const q = p.frameLocator(".conteudo-email"); await q.getByText("texto visível do ataque").waitFor(); await p.waitForTimeout(1200); await p.foto("hostil");
  ok("e-mail hostil: nenhum script rodou", (await p.evaluate(() => window.INVADIU)) === undefined);
  ok("e-mail hostil: nada foi pedido a servidores de fora", p.fora.length === antes, p.fora.join(" "));
  ok("e-mail hostil: sem formulários, quadros ou scripts", (await q.locator("form,input,button,iframe,object,script,video,svg,base,meta[http-equiv=refresh]").count()) === 0);
  ok("e-mail hostil: links perigosos sem destino", (await q.locator('a[href^="java"],a[href^="data"]').count()) === 0);
  ok("a sessão continua de pé", (await p.evaluate(() => fetch("/api/eu").then((r) => r.status))) === 200);
  await p.getByRole("button", { name: "Exibir agora" }).click(); await p.waitForTimeout(1000);
  ok("mesmo exibindo, imagens passam pelo Hmail", p.fora.length === antes, p.fora.join(" "));

  await p.locator(".trilho").getByLabel("Contatos").click(); await p.getByRole("link", { name: "Abrir os contatos em tela cheia" }).click();
  await p.getByRole("button", { name: "Criar contato" }).click();
  await p.getByLabel("Nome", { exact: true }).fill("Zélia " + nome); await p.getByLabel("E-mail 1").fill("zelia@x.test"); await p.foto("contato");
  await p.getByRole("button", { name: "Salvar" }).click(); const k = p.locator(".contatos li", { hasText: "Zélia " + nome }); await k.waitFor(); await p.foto("contatos"); ok("cria contato", true);
  await k.getByRole("button", { name: "Excluir contato" }).click(); await p.getByRole("button", { name: "Excluir", exact: true }).click(); await k.waitFor({ state: "detached" }); ok("exclui contato", true);
  ok("rodapé com o link certo", await p.locator('.rodape a[href="https://henrique.tec.br"]').isVisible());
  await p.getByRole("button", { name: /^Conta/ }).click(); await p.getByRole("button", { name: "Sair" }).click(); await p.getByLabel("Usuário").waitFor(); ok("sair volta ao login", true);
  ok("console sem erros (computador)", !p.erros.filter((e) => !/Content Security Policy|fora\.invalid|404/.test(e)).length, p.erros.join(" | ").slice(0, 600));
}

async function celular() {
  const p = await entrar({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, "cel");
  const larga = () => p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  ok("celular: lista cabe na tela", !(await larga())); await p.foto("lista");
  await p.locator(".busca").getByRole("button", { name: "Menu principal" }).tap(); await p.waitForTimeout(350); await p.foto("gaveta");
  await p.locator(".lateral a", { hasText: "Financeiro" }).tap(); await linha(p, "Fatura de energia").waitFor(); ok("celular: menu lateral navega", true);
  await linha(p, "Fatura de energia").locator("a").tap(); await p.locator(".conteudo-email").waitFor(); ok("celular: leitura cabe na tela", !(await larga()));
  ok("console sem erros (celular)", !p.erros.length, p.erros.join(" | "));
}

async function filtros() {
  const p = await entrar({ viewport: { width: 1366, height: 768 } }, "fil", URL_A, "dora");
  const nome = "Site " + Date.now().toString(36), painel = p.locator(".painel-busca");
  const papo = p.locator(".linha", { hasText: /Papo/ });
  // Sobras de uma execução interrompida: volta ao modo agrupado.
  await p.evaluate(() => fetch("/api/preferencias", { method: "PUT", headers: { "X-Hmail": "1" }, body: '{"agrupar":true}' })); await p.reload(); await papo.first().waitFor();
  ok("agrupadas: a conversa é uma linha", (await papo.count()) === 1);
  await p.goto(URL_A + "#configuracoes/geral"); await p.getByLabel("Mensagens individuais").check(); await p.foto("geral"); await p.getByRole("button", { name: "Salvar alterações" }).click(); await p.getByText("Suas preferências foram salvas.").waitFor();
  await p.locator(".item", { hasText: "Caixa de entrada" }).first().click(); await papo.nth(1).waitFor(); await p.foto("individuais");
  const antes = await papo.count(); ok("individuais: uma linha por mensagem", antes > 1, String(antes));
  await papo.first().locator("a").click(); await p.locator(".conteudo-email").waitFor(); ok("a leitura mostra só a mensagem", (await p.locator(".mensagem").count()) === 1); await p.goBack();
  await papo.first().hover(); await papo.first().getByRole("button", { name: "Arquivar" }).click(); await p.getByText("Mensagem arquivada.").waitFor(); await p.waitForTimeout(500);
  ok("arquivar tira só ela", (await papo.count()) === antes - 1); await p.getByRole("button", { name: "Desfazer" }).click(); await papo.nth(antes - 1).waitFor(); ok("desfazer traz de volta", true);
  await p.goto(URL_A + "#configuracoes/geral"); await p.getByLabel("Agrupar por conversa").check(); await p.getByRole("button", { name: "Salvar alterações" }).click(); await p.getByText("Suas preferências foram salvas.").waitFor();
  await p.locator(".item", { hasText: "Caixa de entrada" }).first().click(); await papo.first().waitFor(); await p.waitForTimeout(400); ok("e volta a agrupar", (await papo.count()) === 1);

  await p.getByRole("button", { name: "Mostrar opções de pesquisa" }).click(); await painel.getByLabel("De", { exact: true }).fill("ana@x.test"); await painel.getByLabel("Assunto").fill("orcamento"); await painel.getByLabel("Tem anexo").check(); await p.foto("avancada");
  await painel.getByRole("button", { name: "Pesquisar" }).click(); await linha(p, "Orçamento do site").waitFor();
  ok("busca avançada monta a consulta", (await p.getByLabel("Pesquisar e-mail").inputValue()) === "de:ana@x.test assunto:orcamento tem:anexo" && (await p.locator(".linha").count()) === 1); await p.foto("resultado");
  await p.locator(".atalhos").getByRole("button", { name: "Com anexo", pressed: true }).click(); await p.waitForFunction(() => !document.querySelector(".busca input").value.includes("tem:anexo")); ok("desligar o filtro tira o termo", true);
  await p.getByRole("button", { name: "Pesquisa avançada" }).click(); ok("reabrir traz os campos preenchidos", (await painel.getByLabel("De", { exact: true }).inputValue()) === "ana@x.test");
  await painel.getByLabel("Pesquisar em").selectOption({ label: "Entrada" }); await painel.getByRole("button", { name: "Criar filtro" }).click(); await painel.getByText(/ainda vão chegar/).waitFor(); ok("explica critério que não serve para filtro", true); await p.foto("recusa");
  await painel.getByLabel("Pesquisar em").selectOption({ label: "Todos os e-mails" }); await painel.getByRole("button", { name: "Criar filtro" }).click();
  await painel.getByLabel("Pular a entrada").check(); await painel.getByLabel("Marcador do filtro").selectOption("+"); await painel.getByLabel("Nome do novo marcador").fill(nome); await painel.getByLabel(/Aplicar também à mensagem/).check(); await p.foto("acoes");
  await painel.getByRole("button", { name: "Criar filtro" }).click(); await p.getByText("Filtro aplicado a 1 mensagem.").waitFor();
  await p.locator(".item.marcador", { hasText: nome }).locator("a").click(); await linha(p, "Orçamento do site").waitFor(); ok("cria filtro com marcador novo e aplica às antigas", true);

  await linha(p, "Orçamento do site").getByRole("checkbox").click(); await p.locator("main").getByRole("button", { name: "Mais", exact: true }).click(); await p.getByRole("menuitem", { name: "Filtrar mensagens assim" }).click();
  ok("filtrar mensagens assim preenche o remetente", (await painel.getByLabel("De", { exact: true }).inputValue()) === "ana@x.test"); await p.keyboard.press("Escape"); await painel.waitFor({ state: "detached" });
  await p.goto(URL_A + "#configuracoes/geral"); await p.getByRole("link", { name: "Filtros", exact: true }).click(); const li = p.locator(".filtros li", { hasText: nome }); await li.waitFor(); await p.foto("filtros");
  await li.getByRole("button", { name: "Editar" }).click(); await painel.getByLabel("Assunto").fill("proposta"); await painel.getByRole("button", { name: "Continuar" }).click(); ok("editar mantém as ações", await painel.getByLabel("Pular a entrada").isChecked()); await painel.getByLabel("Marcar com estrela").check();
  await painel.getByRole("button", { name: "Atualizar filtro" }).click(); await li.getByText(/assunto:proposta/).waitFor(); ok("altera", await li.getByText(/Marcar com estrela/).isVisible());
  await li.getByRole("button", { name: "Excluir" }).click(); await p.getByRole("button", { name: "Excluir filtro" }).click(); await li.waitFor({ state: "detached" }); ok("exclui", true);
  // Devolve a mensagem à entrada, para o teste poder repetir.
  await p.locator(".item.marcador", { hasText: nome }).locator("a").click(); const o = linha(p, "Orçamento do site"); await o.getByRole("checkbox").click(); await p.getByRole("button", { name: "Mover para a Caixa de entrada" }).click(); await p.getByText("movida para a Caixa de entrada").waitFor();
  ok("console sem erros (filtros)", !p.erros.filter((e) => !/400/.test(e)).length, p.erros.join(" | ").slice(0, 400));

  const c = await entrar({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, "celf", URL_A, "dora");
  await c.getByRole("button", { name: "Mostrar opções de pesquisa" }).tap(); await c.foto("avancada"); const larga = () => c.evaluate(() => document.documentElement.scrollWidth > innerWidth); const l1 = await larga();
  await c.locator(".painel-busca").getByLabel("Assunto").fill("papo"); await c.locator(".painel-busca").getByRole("button", { name: "Criar filtro" }).tap(); await c.getByLabel("Pular a entrada").waitFor(); await c.foto("acoes"); const l2 = await larga();
  await c.goto(URL_A + "#configuracoes/filtros"); await c.getByText("Os filtros a seguir").waitFor(); ok("celular: telas novas cabem", !l1 && !l2 && !(await larga()));
}

async function outroDominio() {
  const p = await entrar({ viewport: { width: 1100, height: 700 } }, "b", "http://127.0.0.1:20001/");
  ok("o mesmo 'ana' no outro domínio abre outra caixa", await linha(p, "Bem-vinda à Empresa B").isVisible() && !(await linha(p, "Fotos do evento").count())); await p.foto("lista");
}
for (const r of await Promise.allSettled([mesa(), celular(), outroDominio(), filtros()])) if (r.status === "rejected") ok("roteiro interrompido", false, r.reason.message.slice(0, 700));
await b.close();
const ruins = rel.filter((r) => !r[1]);
console.log(`\n${rel.length - ruins.length} de ${rel.length} passaram`);
process.exit(ruins.length ? 1 : 0);
