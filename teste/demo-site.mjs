// A demonstração do site, usada como uma pessoa usaria: node demo-site.mjs chromium|firefox|webkit [pt,en,de,cel]. SITE é o endereço (padrão http://localhost:20002).
import { chromium, firefox, webkit } from "playwright";
const N = process.argv[2], PARTES = (process.argv[3] || "pt,en,de,cel").split(","), B = process.env.SITE || "http://localhost:20002", F = (process.env.FOTOS || "/tmp") + "/demo-site-"; let mal = 0;
const ok = (n, x, d = "") => { console.log(x ? "  ok " : "FALHOU", n, x ? "" : JSON.stringify(d)); if (!x) mal++; };
const b = await ({ chromium, firefox, webkit }[N]).launch();
async function abrir(l, op = {}) {
  const c = await b.newContext({ locale: { en: "en-US", de: "de-DE" }[l] || "pt-BR", viewport: { width: 1366, height: 800 }, acceptDownloads: true, ...op }), p = await c.newPage(), erros = [], saiu = []; p.setDefaultTimeout(9000);
  p.on("console", (m) => m.type() === "error" && !/'unsafe-inline' does not appear/.test(m.text()) && erros.push(m.text())); p.on("pageerror", (e) => erros.push(e.message)); // a foto do WebKit põe um estilo que a página recusa
  c.on("request", (r) => { const u = new URL(r.url()); if (/^https?:/.test(u.protocol) && (u.origin !== B || u.pathname.startsWith("/api/"))) saiu.push(r.url()); });
  return { c, p, erros, saiu };
}
const passo = async (n, f) => { try { await f(); } catch (e) { ok(n, false, String(e.message).slice(0, 260)); } };
for (const l of PARTES.filter((x) => x !== "cel")) {
  const t = (pt, e, d = e) => ({ en: e, de: d })[l] ?? pt, { c, p, erros, saiu } = await abrir(l), linhas = () => p.locator(".linha"), corpo = async (k = 0) => { const f = p.locator("iframe.conteudo-email").nth(k); await f.waitFor(); await p.waitForTimeout(400); return f.contentFrame().locator("body").textContent(); }, ir = (h) => p.goto(B + "/demo" + h);
  await p.goto(B + t("/", "/en/", "/de/")); await p.locator(".capa .cheio").click(); await linhas().first().waitFor(); ok(`${l}: o botão do site abre a caixa`, new URL(p.url()).pathname === "/demo" && await linhas().count() === 16, [p.url(), await linhas().count()]);
  await p.screenshot({ path: `${F}${N}-${l}-caixa.png` }); ok(`${l}: aviso`, (await p.locator("#demo-aviso").textContent()).startsWith(t("Demonstração", "Demo"))); await p.locator("#demo-aviso button").click();
  const datas = await p.evaluate(async () => (await (await fetch("/api/conversas?visao=entrada")).json()).conversas.map((x) => Date.now() - Date.parse(x.data))); ok(`${l}: as mensagens são de agora, e nenhuma do futuro`, Math.min(...datas) > 0 && Math.min(...datas) < 72e5, Math.min(...datas));
  await passo("setas", async () => {
    const pref = (agrupar) => p.evaluate((agrupar) => fetch("/api/preferencias", { method: "PUT", body: JSON.stringify({ agrupar }) }), agrupar), setas = () => p.locator(".linha .ja-feito").count();
    ok(`${l}: agrupada, sem seta`, (await setas()) === 0); await pref(false); await p.reload(); await linhas().first().waitFor(); await p.waitForTimeout(500);
    ok(`${l}: sem agrupar, a respondida tem seta`, (await setas()) === 1 && (await p.locator(".linha", { has: p.locator(".ja-feito") }).textContent()).includes("Rafael"), await setas());
    await pref(true); await p.reload(); await linhas().first().waitFor();
  });
  await passo("ler e arquivar", async () => {
    await linhas().filter({ hasText: t("A estante ficou linda", "The bookcase is beautiful", "Das Regal ist wunderschön") }).first().click(); ok(`${l}: abre a mensagem`, /Helena/.test(await corpo()));
    await p.keyboard.press("Escape"); await ir("#entrada"); await linhas().first().waitFor(); const nome = t("Boletim da Madeira", "The Wood Letter", "Der Holzbrief"), x = linhas().filter({ hasText: nome }).first(); await x.hover();
    await x.getByRole("button", { name: t("Arquivar", "Archive", "Archivieren") }).click(); await p.waitForTimeout(700); ok(`${l}: arquiva`, await linhas().filter({ hasText: nome }).count() === 0);
    await p.getByRole("button", { name: t("Desfazer", "Undo", "Rückgängig") }).click(); await p.waitForTimeout(700); ok(`${l}: desfaz`, await linhas().filter({ hasText: nome }).count() === 1);
  });
  await passo("PDF", async () => {
    await p.getByText(t("mesa-jacaranda.pdf", "jacaranda-table.pdf", "esstisch-jacaranda.pdf")).first().click(); await p.waitForFunction(() => [...document.querySelectorAll("canvas")].some((k) => k.width > 300), null, { timeout: 15000 }); ok(`${l}: o PDF abre`, true); await p.screenshot({ path: `${F}${N}-${l}-pdf.png` }); await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  });
  await passo("busca", async () => {
    await ir("#busca/" + encodeURIComponent(t("tem:anexo de:rafael", "has:attachment from:rafael", "hat:anhang von:rafael"))); await p.waitForTimeout(800); ok(`${l}: busca por termos`, await linhas().count() === 1, await linhas().count());
    await ir("#entrada"); const q = p.getByRole("combobox").or(p.locator("header input[type=search], .busca input")).first(); await q.fill(t("passagem", "ticket", "flugticket")); await p.waitForTimeout(600); await q.press("Enter"); await p.waitForTimeout(700); ok(`${l}: busca por palavra`, await linhas().count() === 1, await linhas().count());
  });
  await passo("escrever", async () => {
    await ir("#entrada"); await p.getByRole("button", { name: t("Escrever", "Compose", "Schreiben"), exact: true }).click(); const j = p.locator(".janela"), ed = j.frameLocator(".editor iframe").locator("body"); await j.waitFor();
    await j.getByLabel(t("Para", "To", "An"), { exact: true }).fill("livia@galeriaprado.test"); await p.keyboard.press("Tab"); await j.getByPlaceholder(t("Assunto", "Subject", "Betreff")).fill("Visita na sexta"); await ed.click(); await p.keyboard.type("Posso passar aí às 15h?");
    await j.locator("input[type=file]").first().setInputFiles({ name: "recado.txt", mimeType: "text/plain", buffer: Buffer.from("um recado") }); await p.waitForTimeout(700); await j.getByRole("button", { name: t("Enviar", "Send", "Senden"), exact: true }).first().click(); await p.waitForTimeout(900);
    await ir("#enviados"); await p.waitForTimeout(700); ok(`${l}: a enviada aparece em Enviados`, await linhas().filter({ hasText: "Visita na sexta" }).count() === 1); await linhas().filter({ hasText: "Visita na sexta" }).first().click();     ok(`${l}: com o texto e o anexo`, /às 15h/.test(await corpo()) && await p.getByText("recado.txt").count() > 0);
    await ir("#entrada"); await linhas().filter({ hasText: t("Pedro Sales", "Pedro Sales") }).first().click(); await p.locator(".mensagem-corpo").first().waitFor(); await p.getByRole("button", { name: t("Responder", "Reply", "Antworten"), exact: true }).last().click(); const r = p.frameLocator(".editor iframe").locator("body"); await r.waitFor(); await r.click(); await p.keyboard.type("Combinado!");
    await p.getByRole("button", { name: t("Enviar", "Send", "Senden"), exact: true }).last().click(); await p.waitForTimeout(1200); ok(`${l}: a resposta entra na conversa`, await p.getByText("Combinado!").count() > 0 && await p.locator(".editor iframe").count() === 0);
  });
  await passo("agenda", async () => {
    await ir("#agenda/semana"); await p.getByText(t("Reunião com o Caio", "Meeting with Caio", "Besprechung mit Caio")).first().waitFor(); ok(`${l}: a agenda mostra a semana de hoje`, true); await p.waitForTimeout(500); await p.screenshot({ path: `${F}${N}-${l}-agenda.png` });
    const r = await p.evaluate(async () => { const h = { method: "POST", body: JSON.stringify({ agenda: "personal", titulo: "Toda terça", inicio: "2027-01-05T12:00:00Z", fim: "2027-01-05T13:00:00Z", diaInteiro: false, repete: "FREQ=WEEKLY;BYDAY=TU;COUNT=5" }) }, e = await (await fetch("/api/agenda/eventos", h)).json(), de = "/api/agenda/eventos?de=2027-01-01&ate=2027-03-31", l = async () => (await (await fetch(de)).json()).eventos.filter((x) => x.id === e.id), a = await l(); await fetch(`/api/agenda/eventos/personal/${e.id}?instancia=${a[1].instancia}&escopo=esta`, { method: "DELETE" }); const d = (await l()).length; await fetch(`/api/agenda/eventos/personal/${e.id}?escopo=todas`, { method: "DELETE" }); return [a.length, d, (await l()).length]; });
    ok(`${l}: evento que se repete, exceção e exclusão`, String(r) === "5,4,0", r);
  });
  await passo("tarefas e notas", async () => {
    await ir("#tarefas"); await p.getByText(t("Separar as pranchas", "Set the boards aside", "Bretter beiseitelegen")).first().waitFor({ timeout: 5000 }).catch(() => {}); ok(`${l}: tarefas`, await p.evaluate(async () => (await (await fetch("/api/tarefas")).json()).length) === 13); await p.screenshot({ path: `${F}${N}-${l}-tarefas.png` });
    await ir("#notas"); await p.waitForTimeout(800); await p.screenshot({ path: `${F}${N}-${l}-notas.png` }); ok(`${l}: notas`, await p.getByText(t("Mesa do Rafael: conferir", "Rafael's table: check", "Tisch für Rafael: prüfen")).count() > 0); await ir("#contatos"); await p.getByText("Beatriz Lopes").first().waitFor(); ok(`${l}: contatos`, true);
  });
  await passo("idioma", async () => {
    for (const [v, e] of [[t("en", "de", "pt-BR"), t("en", "de", "pt-BR")], ["", t("pt-BR", "en", "de")]]) { await ir("#configuracoes/geral"); const s = p.locator("select:has(option[value='pt-BR'])").first(); await s.waitFor(); await s.selectOption(v); const g = p.getByRole("button", { name: /^(Salvar alterações|Save changes|Änderungen speichern|Salvar|Save|Speichern)$/ }).first(); if (await g.count()) await g.click();
      await p.waitForTimeout(1500); let cargas = 0; const f = (x) => x === p.mainFrame() && cargas++; p.on("framenavigated", f); await p.waitForTimeout(2500); p.off("framenavigated", f); ok(`${l}: idioma "${v}", e a tela para quieta`, cargas === 0 && await p.evaluate(() => document.documentElement.lang) === e, cargas); }
  });
  await passo("guardar e sair", async () => {
    await ir("#enviados"); await p.reload(); await linhas().first().waitFor(); ok(`${l}: recarregar não perde o que a pessoa fez`, await linhas().filter({ hasText: "Visita na sexta" }).count() === 1);
    const [o] = await Promise.all([c.waitForEvent("page"), p.evaluate(() => { const a = document.createElement("a"); a.href = "/original/" + 0; fetch("/api/conversas?visao=entrada").then((r) => r.json()).then((r) => fetch(`/api/conversas/${r.conversas[3].id}?visao=entrada`)).then((r) => r.json()).then((r) => { a.href = "/original/" + r[0].id; a.target = "_blank"; a.rel = "noreferrer"; document.body.append(a); a.click(); }); })]); await o.locator("pre").waitFor(); ok(`${l}: mostrar original em outra aba`, /Message-ID/.test(await o.locator("pre").textContent())); await o.close();
    await p.evaluate(() => fetch("/api/sair", { method: "POST" })); await p.waitForURL(B + t("/", "/en/", "/de/")); ok(`${l}: sair volta ao site`, true); await p.goto(B + "/demo"); await linhas().first().waitFor(); await p.goto(B + "/demo#enviados"); await p.waitForTimeout(600); ok(`${l}: e a próxima entrada começa do zero`, await linhas().filter({ hasText: "Visita na sexta" }).count() === 0);
  });
  ok(`${l}: nada saiu para um servidor`, !saiu.length, saiu.slice(0, 4)); ok(`${l}: sem erros no navegador`, !erros.length, erros.slice(0, 4)); await c.close();
}
if (PARTES.includes("cel")) for (const [l, d] of [["pt", "2027-07-14T15:00:00Z"], ["en", "2028-02-29T05:00:00Z"], ["de", "2027-07-14T09:00:00Z"]]) { // em outras datas, no celular
  const { c, p, erros, saiu } = await abrir(l, { viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: "dark", timezoneId: l === "pt" ? "America/Sao_Paulo" : "Europe/Berlin" }); await c.clock.install({ time: new Date(d) });
  await p.goto(B + "/demo?l=" + l); await p.locator(".linha").first().waitFor(); await p.screenshot({ path: `${F}${N}-${l}-cel.png` }); ok(`celular ${l}: sem sobra lateral`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const x = await p.evaluate(async () => { const g = async (r) => (await fetch("/api" + r)).json(), s = new Date(), i = new Date(s.getFullYear(), s.getMonth(), s.getDate() - (s.getDay() + 6) % 7), iso = (k) => `${k.getFullYear()}-${String(k.getMonth() + 1).padStart(2, "0")}-${String(k.getDate()).padStart(2, "0")}`; const e = (await g(`/agenda/eventos?de=${iso(i)}&ate=${iso(new Date(+i + 6 * 864e5))}`)).eventos; return { n: e.length, h: e.filter((y) => !y.diaInteiro).map((y) => new Date(y.inicio).getHours()), textos: JSON.stringify((await g("/conversas?visao=entrada")).conversas.map((y) => y.assunto + " " + y.previa)) }; });
  ok(`celular ${l}: a agenda está na semana, em horário de trabalho`, x.n >= 10 && x.h.every((h) => h >= 7 && h <= 20), [x.n, x.h]); ok(`celular ${l}: os textos acompanham o mês`, l === "pt" ? /julho/.test(x.textos) && !/janeiro|dezembro/.test(x.textos) : l === "de" ? /\b1[0-9]\. Juli/.test(x.textos) && !/Januar|Dezember/.test(x.textos) : /February|March/.test(x.textos) && !/December/.test(x.textos), x.textos.match(/[^".]*(janeiro|dezembro|Januar|Dezember|December)[^".]*/g));
  ok(`celular ${l}: nada saiu, sem erros`, !saiu.length && !erros.length, [saiu.slice(0, 3), erros.slice(0, 3)]); await c.close();
}
console.log("falhas:", mal); await b.close(); process.exit(mal ? 1 : 0);
