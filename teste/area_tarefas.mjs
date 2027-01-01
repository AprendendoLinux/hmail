// As tarefas em tela cheia: node teste/area_tarefas.mjs [chromium|firefox|webkit]
// Antes: python3 teste/tarefas.py preparar. Usa bruno.
import * as pw from "playwright";
const motor = process.argv[2] ?? "chromium", FOTOS = process.env.FOTOS, RAIZ = "http://127.0.0.1:20000/", FUSO = "America/Sao_Paulo";
const rel = [], ok = (n, c, x = "") => { rel.push(!!c); console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${n} ${c ? "" : x}`); };
const b = await pw[motor].launch();
async function entrar(u, op = {}) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: FUSO, viewport: { width: 1366, height: 768 }, ...op }), p = await c.newPage(); p.setDefaultTimeout(10000); p.erros = [];
  p.on("console", (m) => { if (m.type() === "error" && !/40[01349]|Content.Security.Policy/i.test(m.text())) p.erros.push(m.text()); }); p.on("pageerror", (e) => p.erros.push(e.message));
  p.foto = async (n) => { if (FOTOS && motor === "chromium") { await p.waitForTimeout(400); await p.screenshot({ path: `${FOTOS}/at-${n}.png` }); } };
  p.api = (m, r, d) => p.evaluate(async ([m, r, d]) => { const x = await fetch("/api" + r, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: d && JSON.stringify(d) }); return x.json().catch(() => null); }, [m, r, d]);
  await p.goto(RAIZ); await p.locator("#usuario").fill(u); await p.locator("#senha").fill(process.env.SENHA); await p.keyboard.press("Enter"); await p.locator(".lateral").waitFor({ state: "attached" }); return p;
}
const visivel = (l) => l.waitFor().then(() => true, () => false), some = (l) => l.waitFor({ state: "detached" }).then(() => true, () => false), aviso = (p, t) => visivel(p.locator(".aviso-pe", { hasText: t }));
const ate = async (f, ms = 9000) => { for (const fim = Date.now() + ms; Date.now() < fim;) { if (await f()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const iso = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
try {
  const p = await entrar("bruno"), col = (n) => p.locator(`.coluna[aria-label="${n}"]`), lat = p.locator(".lateral-tarefas"), nomes = (c) => c.locator(".tarefa strong").allInnerTexts(), ordem = (c, q) => ate(async () => (await nomes(c)).join() === q), m = col("Minhas tarefas"), linha = (n) => p.locator(".tarefa", { has: p.getByText(n, { exact: true }) });
  const opcao = async (n, o) => { await linha(n).hover(); await linha(n).getByRole("button", { name: "Opções de " + n }).click(); await p.locator(".menu-caixa").getByText(o, { exact: true }).click(); };
  const nova = async (c, x) => { await c.getByRole("button", { name: "Adicionar uma tarefa" }).click(); await p.keyboard.type(x); await p.keyboard.press("Escape"); await c.locator("strong", { hasText: x }).first().waitFor(); };
  await p.goto(RAIZ + "#agenda"); await p.getByRole("link", { name: "Mudar para as tarefas" }).click(); ok("da agenda para as tarefas", await visivel(m.getByText("Nenhuma tarefa ainda")) && await visivel(lat.getByRole("link", { name: "Todas as tarefas" }))); await p.foto("vazia");
  for (const x of ["Três", "Dois", "Um"]) await nova(m, x); ok("a nova entra em cima", await ordem(m, "Um,Dois,Três"), await nomes(m));

  await lat.getByRole("button", { name: "Criar nova lista" }).click(); await p.getByLabel("Nome da lista").fill("Obra"); await p.keyboard.press("Enter"); const o = col("Obra"); ok("cria uma lista e a mostra ao lado", await visivel(o) && await lat.getByLabel("Obra").isChecked());
  await lat.getByRole("button", { name: "Criar tarefa" }).click(); const j = p.locator("dialog[open]"); await j.getByLabel("Título da tarefa").fill("Pintar a sala"); await j.getByLabel("Detalhes").fill("Duas demãos"); await j.getByRole("button", { name: "Amanhã" }).click(); await j.getByRole("combobox", { name: "Repetição" }).selectOption("FREQ=DAILY"); await j.getByRole("button", { name: "Adicionar prazo" }).click(); await j.getByRole("textbox", { name: "Prazo" }).fill(iso(5)); await j.getByRole("combobox", { name: "Lista" }).selectOption({ label: "Obra" }); await p.foto("janela"); await j.getByRole("button", { name: "Salvar" }).click();
  const pinta = o.locator(".tarefa", { hasText: "Pintar a sala" }); ok("cria pela janela, na outra lista", await visivel(pinta) && /Amanhã/.test(await pinta.innerText()) && /Prazo:/.test(await pinta.innerText()));

  // arrastar
  const gravou = p.waitForResponse((r) => r.request().method() === "PUT" && /tarefas/.test(r.url())); await linha("Três").dragTo(linha("Um"), { targetPosition: { x: 60, y: 4 } }); ok("arrastar muda a ordem", await ordem(m, "Três,Um,Dois"), await nomes(m)); await gravou; await p.reload(); ok("e a ordem fica", await ordem(m, "Três,Um,Dois"), await nomes(m));
  await linha("Dois").dragTo(o.locator(".tarefas-rolagem"), { targetPosition: { x: 100, y: 70 } }); ok("arrastar para outra lista", await visivel(o.getByText("Dois", { exact: true })) && await ordem(m, "Três,Um"), await nomes(m));
  await opcao("Dois", "Minhas tarefas"); ok("e mover pelo menu", await aviso(p, "Tarefa movida para") && await ordem(m, "Dois,Três,Um"), await nomes(m));

  // subtarefas
  await opcao("Três", "Adicionar uma subtarefa"); await p.keyboard.type("Parte A"); await p.keyboard.press("Enter"); await visivel(m.locator(".parte strong", { hasText: "Parte A" })); await p.keyboard.type("Parte B"); await p.keyboard.press("Escape"); ok("subtarefas", await ate(async () => await m.locator(".tarefa.parte strong").count() === 2) && await ordem(m, "Dois,Três,Parte A,Parte B,Um"), await nomes(m));
  await opcao("Um", "Recuar"); ok("recuar", await ate(async () => await m.locator(".tarefa.parte strong").count() === 3)); await opcao("Um", "Tirar o recuo"); ok("tirar o recuo", await ate(async () => await m.locator(".tarefa.parte strong").count() === 2) && await ordem(m, "Dois,Três,Parte A,Parte B,Um"), await nomes(m)); await p.foto("quadro");
  await linha("Três").getByRole("checkbox").click(); ok("concluir leva as partes", await visivel(m.getByText("Concluídas (3)"))); await p.getByRole("button", { name: "Desfazer" }).click(); ok("e desfazer traz de volta", await ordem(m, "Dois,Três,Parte A,Parte B,Um"), await nomes(m));

  // teclado
  await linha("Um").locator(".tarefa-abre").focus(); await p.keyboard.press("Control+ArrowUp"); ok("Ctrl ↑ sobe", await ordem(m, "Dois,Um,Três,Parte A,Parte B"), await nomes(m)); await p.waitForTimeout(400); ok("sem perder o foco", await p.evaluate(() => document.activeElement?.textContent) === "Um"); await p.keyboard.press("s"); ok("s põe a estrela", await visivel(linha("Um").locator(".estrela.ligada"))); await p.waitForTimeout(300); await p.keyboard.press("ArrowUp"); await p.keyboard.press("Space"); ok("espaço conclui", await visivel(m.getByText("Concluídas (1)")) && await ordem(m, "Um,Três,Parte A,Parte B"), await nomes(m));

  // estrela, classificação e impressão
  await lat.getByRole("link", { name: "Com estrela" }).click(); const e = col("Com estrela"); ok("só as com estrela", await ordem(e, "Um") && await visivel(e.getByText("Minhas tarefas")), await nomes(e)); await nova(e, "Urgente"); ok("criada ali já tem estrela", await ordem(e, "Urgente,Um"), await nomes(e)); await p.foto("estrela"); await lat.getByRole("link", { name: "Todas as tarefas" }).click();
  await p.api("POST", "/tarefas", { titulo: "Antiga", vence: iso(-3) }); await visivel(linha("Antiga")); await m.getByRole("button", { name: "Opções de Minhas tarefas" }).click(); await p.foto("menu-lista"); await p.getByRole("menuitemradio", { name: "Data" }).click(); ok("pela data, com as anteriores em cima", await visivel(m.getByRole("heading", { name: "Anteriores" })) && (await nomes(m))[0] === "Antiga", await nomes(m));
  // noutra aba: no Firefox sem tela, a janela de imprimir nunca fecha e trava a página
  const imp = await p.context().newPage(), mi = imp.locator('.coluna[aria-label="Minhas tarefas"]'); imp.setDefaultTimeout(10000); await imp.goto(RAIZ + "#tarefas"); await mi.getByText("Parte A", { exact: true }).waitFor(); await imp.evaluate(() => { window.folha = ""; new MutationObserver((l) => { for (const x of l) for (const n of x.addedNodes) if (n.className === "folha") window.folha = n.srcdoc; }).observe(document.body, { childList: true }); }); await mi.getByRole("button", { name: "Opções de Minhas tarefas" }).click(); await imp.getByRole("menuitem", { name: "Imprimir lista" }).click(); ok("imprime a lista", await ate(() => imp.evaluate(() => /<h1>Minhas tarefas/.test(window.folha) && /Parte A/.test(window.folha))));

  // na agenda
  await p.goto(RAIZ + "#agenda/semana/" + iso(0)); const pend = p.locator(".tira", { hasText: "1 tarefa pendente" }); ok("tarefas pendentes no dia de hoje", await visivel(pend)); await pend.click(); await p.foto("pendentes"); await p.locator(".balao").getByRole("button", { name: "Concluir “Antiga”" }).click(); ok("conclui dali", await some(pend)); await p.keyboard.press("Escape");
  await p.goto(RAIZ + "#agenda/mes/" + iso(1)); ok("a que se repete aparece nos próximos dias, e o prazo no dia dele", await ate(async () => await p.locator(".eh-tarefa", { hasText: "Pintar a sala" }).count() > 5) && await p.locator(".eh-tarefa", { hasText: "Prazo: Pintar" }).count() >= 1); await p.foto("mes");
  await p.goto(RAIZ + "#agenda/dia/" + iso(0)); await p.locator(".lateral-agenda").getByRole("button", { name: "Criar evento" }).click(); await j.getByLabel("Título").fill("Virou tarefa"); await j.getByRole("tab", { name: "Tarefa" }).click(); ok("na janela de criar, troca de evento para tarefa sem perder o título", await j.getByLabel("Título da tarefa").inputValue() === "Virou tarefa"); await p.foto("evento-tarefa"); await j.getByRole("button", { name: "Salvar" }).click(); ok("e cria", await visivel(p.locator(".eh-tarefa", { hasText: "Virou tarefa" })));

  // editar logo depois de criar: a resposta do servidor não pode fechar a edição
  await p.goto(RAIZ + "#tarefas"); await nova(m, "Recém"); await linha("Recém").locator(".tarefa-abre").click(); const ed = m.locator(".editando"), nomeDela = ed.getByLabel("Título da tarefa"); await nomeDela.fill("Recém criada"); await p.waitForTimeout(2500); ok("a edição continua aberta", await ed.count() === 1 && await nomeDela.inputValue() === "Recém criada"); await p.keyboard.press("Escape"); await some(ed); await p.waitForTimeout(1500); await p.reload(); ok("e grava na tarefa certa", await visivel(m.getByText("Recém criada", { exact: true })) && await m.getByText("Recém", { exact: true }).count() === 0);

  // listas
  await p.goto(RAIZ + "#tarefas"); await lat.locator("li", { hasText: "Obra" }).dragTo(lat.locator("li", { hasText: "Minhas tarefas" })); ok("arrastar muda a ordem das listas", await ate(async () => await p.locator(".coluna").first().getAttribute("aria-label") === "Obra")); await lat.getByLabel("Obra").uncheck(); ok("desmarcar tira a coluna", await some(o)); await lat.getByLabel("Obra").check(); await o.getByRole("button", { name: "Opções de Obra" }).click(); await p.getByRole("menuitem", { name: "Renomear lista" }).click(); await p.getByLabel("Nome da lista").fill("Casa"); await p.keyboard.press("Enter"); ok("muda o nome", await visivel(col("Casa")));
  await col("Casa").getByRole("button", { name: "Opções de Casa" }).click(); await p.getByRole("menuitem", { name: "Excluir lista" }).click(); await p.locator("dialog[open]").getByRole("button", { name: "Excluir lista" }).click(); ok("exclui", await some(col("Casa")) && await aviso(p, "Lista excluída"));

  // na agenda, as listas não aparecem como agendas
  const l2 = await p.api("POST", "/tarefas/listas", { nome: "Só tarefas" }); await p.goto(RAIZ + "#agenda"); await p.locator(".lateral-agenda .agendas li").first().waitFor(); ok("a lista não vira agenda no menu", await p.locator(".lateral-agenda .agendas", { hasText: "Só tarefas" }).count() === 0);
  await p.api("PUT", "/preferencias", { tema: "escuro" }); const c = await entrar("bruno", { viewport: { width: 390, height: 844 }, hasTouch: true, ...(motor === "firefox" ? {} : { isMobile: true }) }); await c.goto(RAIZ + "#tarefas"); ok("no celular", await visivel(c.locator(".coluna").getByText("Urgente"))); await c.waitForTimeout(2500); await c.foto("cel"); const sobra = await c.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok("sem sobra lateral", sobra <= 0, sobra); await p.api("DELETE", "/tarefas/listas/" + l2.id);
  ok("nenhum erro no navegador", ![p, c].some((x) => x.erros.length), JSON.stringify([p, c].map((x) => x.erros)));
} catch (e) { ok("até o fim", false, e.message.slice(0, 600)); }
try { for (const c of b.contexts()) await c.pages()[0]?.api("PUT", "/preferencias", { tema: "claro" }); } catch { /* a página já fechou */ }
await b.close(); console.log(`${rel.filter(Boolean).length}/${rel.length} ok`); process.exit(rel.every(Boolean) ? 0 : 1);
