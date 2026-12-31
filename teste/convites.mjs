// Convites pela interface: node teste/convites.mjs [chromium|firefox|webkit]
// Antes: python3 teste/convites.py tela. Usa bruno e dora.
import * as pw from "playwright";
const motor = process.argv[2] ?? "chromium", FOTOS = process.env.FOTOS, RAIZ = "http://127.0.0.1:20000/", FUSO = "America/Sao_Paulo", H = "dora@empresa-a.test";
const rel = [], ok = (n, c, x = "") => { rel.push(!!c); console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${n} ${c ? "" : x}`); };
const b = await pw[motor].launch();
async function entrar(u, op = {}, antes) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: FUSO, viewport: { width: 1366, height: 768 }, ...op }), p = await c.newPage(); p.setDefaultTimeout(10000); p.erros = []; if (antes) await p.addInitScript(antes);
  p.on("console", (m) => { if (m.type() === "error" && !/40[01349]|Content.Security.Policy/i.test(m.text())) p.erros.push(m.text()); }); p.on("pageerror", (e) => p.erros.push(e.message));
  p.foto = async (n) => { if (FOTOS && motor === "chromium") { await p.waitForTimeout(350); await p.screenshot({ path: `${FOTOS}/cv-${n}.png` }); } };
  p.api = (m, r, d) => p.evaluate(async ([m, r, d]) => { const x = await fetch("/api" + r, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: d && JSON.stringify(d) }); return x.json().catch(() => null); }, [m, r, d]);
  p.abrir = async (t) => { await p.goto(RAIZ + "#entrada"); await p.locator(".conversa, .linha", { hasText: t }).first().click(); await p.locator(".mensagem-corpo").last().waitFor(); };
  await p.goto(RAIZ); await p.locator("#usuario").fill(u); await p.locator("#senha").fill(process.env.SENHA); await p.keyboard.press("Enter"); await p.locator(".lateral").waitFor({ state: "attached" }); return p;
}
const visivel = (l) => l.waitFor().then(() => true, () => false), aviso = (p, t) => visivel(p.locator(".aviso-pe", { hasText: t }));
const eventos = async (p) => (await p.api("GET", `/agenda/eventos?de=2027-03-01&ate=2027-04-05&fuso=${FUSO}&agenda=personal`)).eventos, resposta = async (p, t, m) => (await eventos(p)).find((e) => e.titulo === t)?.convidados.find((c) => c.email === m)?.resposta;
try {
  const [p, q] = await Promise.all([entrar("bruno"), entrar("dora")]), d = p.locator("dialog[open]"), dq = q.locator("dialog[open]"), col = (x, dia) => x.locator(`[data-coluna="${dia}"]`), titulo = "Projeto " + Date.now().toString(36);

  // bruno convida
  await p.goto(RAIZ + "#agenda/semana/2027-03-10"); await col(p, "2027-03-10").waitFor(); await p.locator(".grade-rolagem").evaluate((e) => { e.scrollTop = 12 * 60; }); const c = await col(p, "2027-03-10").boundingBox(); await p.mouse.click(c.x + 30, c.y + 14.6 * 60); await p.foto("clique");
  await d.getByLabel("Título").fill(titulo); const cv = d.getByLabel("Adicionar convidados"); await cv.fill(H); await p.keyboard.press("Enter"); await cv.fill("convidado@fora.test"); await p.keyboard.press("Enter");
  await d.getByRole("button", { name: "Ver os horários dos convidados" }).click(); ok("mostra que a colega está ocupada", await visivel(d.getByText("Alguém está ocupado neste horário")), await d.locator(".horarios").innerText().catch(() => "")); ok("quem é de fora não aparece como livre", await visivel(d.getByText("É de fora: o horário dele não aparece aqui"))); await p.foto("horarios");
  await d.getByRole("button", { name: /^Usar / }).click(); ok("usa o próximo horário livre", await visivel(d.getByText("Horário livre para todos os colegas")) && (await d.getByLabel("Hora de início").inputValue()) === "15:30", await d.getByLabel("Hora de início").inputValue());
  await d.getByRole("button", { name: "Salvar" }).click(); const av = p.locator("dialog.avisar-convidados"); ok("pergunta se envia os convites", await visivel(av.getByText("Enviar convites?"))); await p.foto("enviar"); await av.getByRole("button", { name: "Enviar", exact: true }).click(); ok("cria e envia", await aviso(p, "Evento criado e convites enviados"));

  // dora responde pela mensagem
  await q.locator(".conversa, .linha", { hasText: titulo }).first().waitFor({ timeout: 25000 }); await q.abrir(titulo); const k = q.locator(".convite"); ok("a mensagem traz o cartão", await visivel(k.getByRole("button", { name: "Sim" })) && await visivel(k.getByText("Sua agenda nesse dia"))); ok("com o que já há no dia", await visivel(k.getByText("Treino"))); await q.foto("cartao-colega");
  await k.getByRole("button", { name: "Sim" }).click(); ok("responde Sim", await visivel(k.getByText("Resposta enviada")) && await k.getByRole("button", { name: "Sim" }).getAttribute("aria-pressed") === "true"); ok("quem organiza vê a resposta", await resposta(p, titulo, H) === "sim", await resposta(p, titulo, H));
  await k.getByRole("link", { name: "Ver na agenda" }).click(); await q.getByText(titulo).first().click(); const bal = q.locator(".balao"); ok("no cartão da agenda também dá para responder", await visivel(bal.getByRole("group", { name: "Sua resposta" }))); await q.foto("agenda-colega"); await bal.getByRole("button", { name: "Talvez" }).click(); ok("muda para Talvez", await aviso(q, "Resposta enviada") && await resposta(p, titulo, H) === "talvez");
  await q.getByText(titulo).first().click(); await bal.getByRole("button", { name: "Cor e lembretes" }).click(); ok("só muda o que é seu", await visivel(dq.getByText("vale só para você")) && await dq.getByLabel("Título").count() === 0); await dq.getByRole("radio", { name: "Uva" }).click(); await q.foto("minha"); await dq.getByRole("button", { name: "Salvar" }).click(); await aviso(q, "Evento salvo"); ok("a cor é só dela", (await eventos(q)).find((e) => e.titulo === titulo).cor === "uva" && (await eventos(p)).find((e) => e.titulo === titulo).cor === "");

  // alguém de fora
  await q.abrir("Visita técnica"); ok("convite de fora com cartão", await visivel(k.getByText("Convite de Rita")) && await visivel(k.getByText("Rua das Flores, 100"))); await q.foto("cartao-fora"); await k.getByRole("button", { name: "Sim" }).click(); ok("responder põe na agenda", await visivel(k.getByText("Resposta enviada")) && (await eventos(q)).some((e) => e.titulo.trim() === "Visita técnica" && e.resposta === "sim"));
  await q.abrir("Curso de vendas"); ok("cancelamento", await visivel(k.getByText("Este evento foi cancelado"))); await q.foto("cancelado"); await p.abrir("Vistoria do telhado"); ok("resposta de fora", await visivel(p.locator(".convite").getByText("Rita vai participar"))); await p.foto("resposta");
  ok("a resposta entrou na agenda", await resposta(p, "Vistoria do telhado", "convidado@fora.test") === "sim");

  // tirar da agenda e cancelar
  await q.goto(RAIZ + "#agenda/dia/2027-03-10"); await q.locator(".ev", { hasText: titulo }).click(); await bal.getByRole("button", { name: "Tirar da minha agenda" }).click(); ok("avisa que a pessoa vai saber", await visivel(dq.getByText("recebe um e-mail dizendo que você não vai"))); await dq.getByRole("button", { name: "Tirar da agenda" }).click(); ok("sai da agenda", await aviso(q, "Evento fora da sua agenda") && await resposta(p, titulo, H) === "nao", await resposta(p, titulo, H));
  await p.goto(RAIZ + "#agenda/dia/2027-03-10"); await p.locator(".ev", { hasText: titulo }).click(); await p.locator(".balao").getByRole("button", { name: "Excluir evento" }).click(); ok("pergunta antes de cancelar", await visivel(av.getByText("dizendo que o evento foi cancelado"))); await av.getByRole("button", { name: "Não enviar" }).click(); ok("exclui sem avisar", await aviso(p, "Evento excluído"));

  // agenda por link
  await p.goto(RAIZ + "#agenda/semana/2027-03-10"); await p.getByRole("button", { name: "Adicionar por link" }).click(); await d.getByLabel("Endereço da agenda").fill("http://127.0.0.1:20000/a.ics"); await d.getByRole("button", { name: "Adicionar" }).click(); ok("endereço de dentro da rede é recusado", await visivel(d.getByText("não foi possível ler esse endereço"))); await p.foto("link"); await d.getByRole("button", { name: "Cancelar" }).click();

  await q.api("PUT", "/preferencias", { tema: "escuro" }); const m = await entrar("dora", { viewport: { width: 390, height: 844 }, hasTouch: true, ...(motor === "firefox" ? {} : { isMobile: true }) }); await m.abrir("Visita técnica"); await visivel(m.locator(".convite").getByRole("button", { name: "Talvez" })); await m.foto("cel"); const sobra = await m.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok("no celular sem sobra", sobra <= 0, sobra);
  ok("nenhum erro no navegador", ![p, q, m].some((x) => x.erros.length), JSON.stringify([p, q, m].map((x) => x.erros)));
} catch (e) { ok("até o fim", false, e.message.slice(0, 600)); }
try { for (const c of b.contexts()) await c.pages()[0]?.api("PUT", "/preferencias", { tema: "claro" }); } catch { /* a página já fechou */ }
await b.close(); console.log(`${rel.filter(Boolean).length}/${rel.length} ok`); process.exit(rel.every(Boolean) ? 0 : 1);
