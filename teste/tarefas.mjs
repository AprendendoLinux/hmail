// Tarefas e lembretes pela interface: node teste/tarefas.mjs [chromium|firefox|webkit]
// Antes: python3 teste/tarefas.py preparar. Usa bruno.
import * as pw from "playwright";
const motor = process.argv[2] ?? "chromium", FOTOS = process.env.FOTOS, RAIZ = "http://127.0.0.1:20000/", FUSO = "America/Sao_Paulo";
const rel = [], ok = (n, c, x = "") => { rel.push(!!c); console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${n} ${c ? "" : x}`); };
const b = await pw[motor].launch();
async function entrar(u, op = {}, antes) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: FUSO, viewport: { width: 1366, height: 768 }, ...op }), p = await c.newPage(); p.setDefaultTimeout(10000); p.erros = []; if (antes) await p.addInitScript(antes);
  p.on("console", (m) => { if (m.type() === "error" && !/40[01349]|Content.Security.Policy/i.test(m.text())) p.erros.push(m.text()); }); p.on("pageerror", (e) => p.erros.push(e.message));
  p.foto = async (n) => { if (FOTOS && motor === "chromium") { await p.waitForTimeout(350); await p.screenshot({ path: `${FOTOS}/tf-${n}.png` }); } };
  p.api = (m, r, d) => p.evaluate(async ([m, r, d]) => { const x = await fetch("/api" + r, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: d && JSON.stringify(d) }); return x.json().catch(() => null); }, [m, r, d]);
  await p.goto(RAIZ); await p.locator("#usuario").fill(u); await p.locator("#senha").fill(process.env.SENHA); await p.keyboard.press("Enter"); await p.locator(".lateral").waitFor({ state: "attached" }); return p;
}
const visivel = (l) => l.waitFor().then(() => true, () => false), some = (l) => l.waitFor({ state: "detached" }).then(() => true, () => false), aviso = (p, t) => visivel(p.locator(".aviso-pe", { hasText: t })), iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, z = (d) => new Date(d).toISOString().slice(0, 19) + "Z";
try {
  const p = await entrar("bruno"), t = p.locator(".painel-tarefas"), trilho = p.locator(".trilho");
  await trilho.getByRole("button", { name: "Tarefas" }).click(); ok("abre o painel", await visivel(t.getByText("Nenhuma tarefa ainda")));
  const campo = t.getByLabel("Adicionar uma tarefa"); for (const x of ["Comprar café", "Pagar a conta de luz", "Enviar proposta"]) { await campo.fill(x); await p.keyboard.press("Enter"); await visivel(t.getByText(x)); } ok("cria", await t.locator(".tarefa").count() === 3);
  await t.getByText("Pagar a conta de luz").click(); await t.getByLabel("Detalhes").fill("Vence amanhã\nhttps://luz.test/conta"); await t.getByRole("button", { name: "Hoje" }).click(); await p.foto("editar"); await t.getByRole("button", { name: "Salvar" }).click(); ok("dá data e detalhes", await visivel(t.locator(".tarefa", { hasText: "Pagar a conta" }).getByText("Hoje")));
  await t.getByRole("checkbox", { name: "Concluir “Comprar café”" }).click(); ok("conclui", await aviso(p, "Tarefa concluída") && await visivel(t.getByText("Concluídas (1)"))); await t.getByText("Concluídas (1)").click(); await p.foto("painel"); await p.getByRole("button", { name: "Desfazer" }).click(); ok("desfaz", await aviso(p, "de volta na lista") && await some(t.getByText("Concluídas (1)")));

  // da mensagem para a lista, e de volta
  await p.locator(".linha, .conversa").first().click(); await p.locator(".mensagem-corpo").last().waitFor(); const assunto = (await p.locator(".leitura h1").first().innerText()).split("\n")[0].trim(); await p.locator(".barra-leitura, .leitura-topo, .painel").getByRole("button", { name: "Mais", exact: true }).first().click(); await p.getByRole("menuitem", { name: "Adicionar às Tarefas" }).click(); ok("cria a tarefa de um e-mail", await aviso(p, "Tarefa criada") && await visivel(t.getByRole("button", { name: "Abrir e-mail" }))); await p.goto(RAIZ + "#contatos"); await t.getByRole("button", { name: "Abrir e-mail" }).click(); ok("abre o e-mail pela tarefa", await visivel(p.locator(".leitura h1", { hasText: assunto.slice(0, 20) })), assunto);

  // na agenda
  await p.goto(RAIZ + "#agenda/semana/" + iso(new Date())); ok("a tarefa com data aparece na agenda, com o painel ao lado", await visivel(p.locator(".tira.eh-tarefa", { hasText: "Pagar a conta" })) && await visivel(t)); await p.foto("agenda"); await p.locator(".tira.eh-tarefa", { hasText: "Pagar a conta" }).click(); await p.locator(".balao").getByRole("button", { name: "Marcar como concluída" }).click(); ok("conclui pela agenda", await visivel(p.locator(".eh-tarefa.pronta"))); await p.locator(".lateral-agenda").getByLabel("Tarefas", { exact: true }).uncheck(); ok("dá para esconder", await some(p.locator(".eh-tarefa"))); await p.locator(".lateral-agenda").getByLabel("Tarefas", { exact: true }).check();

  // lembretes
  const n = Date.now(), ini = n + 20 * 6e4; await p.goto(RAIZ + "#entrada"); await p.api("POST", "/agenda/eventos", { agenda: "personal", titulo: "Consulta médica", inicio: z(ini), fim: z(ini + 36e5), fuso: FUSO, local: "Sala 9", link: "https://sala.test/abc", convidados: [], lembretes: [{ tipo: "aviso", minutos: 30 }] }); const l = p.locator(".lembrar");
  ok("avisa na tela", await l.getByText("Consulta médica").waitFor({ timeout: 12000 }).then(() => true, () => false) && /Começa em (19|20) minutos · Sala 9/.test(await l.innerText()), await l.innerText().catch(() => "")); await p.foto("lembrete"); await l.getByRole("button", { name: "Dispensar" }).click(); ok("dispensa", await some(l)); await p.reload(); await p.waitForTimeout(4500); ok("não volta ao recarregar", await l.count() === 0);

  await t.getByRole("button", { name: "Opções das tarefas" }).click(); await p.getByRole("menuitem", { name: "Excluir todas as tarefas concluídas" }).click(); await p.locator("dialog[open]").getByRole("button", { name: "Excluir" }).click(); ok("exclui as concluídas", await some(t.getByText("Concluídas (1)")));
  await p.api("PUT", "/preferencias", { tema: "escuro" }); const m = await entrar("bruno", { viewport: { width: 390, height: 844 }, hasTouch: true, ...(motor === "firefox" ? {} : { isMobile: true }) }); await m.getByRole("button", { name: "Menu principal" }).click(); await m.locator(".lateral").getByRole("link", { name: "Tarefas" }).click(); ok("no celular, pelo menu", await visivel(m.locator(".tela-tarefas").getByText("Comprar café"))); await m.waitForTimeout(3000); await m.foto("cel"); const sobra = await m.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok("sem sobra lateral", sobra <= 0, sobra);
  ok("nenhum erro no navegador", ![p, m].some((x) => x.erros.length), JSON.stringify([p, m].map((x) => x.erros)));
} catch (e) { ok("até o fim", false, e.message.slice(0, 600)); }
try { for (const c of b.contexts()) await c.pages()[0]?.api("PUT", "/preferencias", { tema: "claro" }); } catch { /* a página já fechou */ }
await b.close(); console.log(`${rel.filter(Boolean).length}/${rel.length} ok`); process.exit(rel.every(Boolean) ? 0 : 1);
