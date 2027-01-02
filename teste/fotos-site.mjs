// Telas do site, em site/publico/img. Antes: teste/demonstracao.py e a instalação de teste/instalacao.py.
// node fotos-site.mjs PASTA_DE_SAIDA etapa (URL, SENHA, CODIGO e CHAVE no ambiente; FUSO, para as mensagens não ficarem com hora de madrugada). Etapas: painel, portainer, base, seguranca, temas, agenda, lado, notas, recursos, escrita, celular, carta.
import { chromium } from "playwright";
import fs from "node:fs";
const [saida, etapa] = process.argv.slice(2), { URL: U, SENHA, CODIGO, CHAVE } = process.env, PAINEL = "demonstracao-2026";
// LINGUA=en (ou de) faz as telas das páginas em inglês (ou alemão), com a caixa de "demonstracao.py PORTA en". DIC é interface/src/en.ts (ou de.ts).
const L = { en: 1, de: 2 }[process.env.LINGUA] ?? 0, dic = L ? Object.fromEntries([...fs.readFileSync(process.env.DIC, "utf8").matchAll(/^\s*("(?:[^"\\]|\\.)*"): *("(?:[^"\\]|\\.)*"),?$/gm)].map((m) => [JSON.parse(m[1]), JSON.parse(m[2])])) : {};
const g = (s) => { if (L && !(s in dic)) throw new Error("sem tradução: " + s); return L ? dic[s] : s; }, em = (...x) => x[L] ?? x[1];
const b = await chromium.launch({ args: ["--host-resolver-rules=MAP webmail.atelie.test 127.0.0.1"] });
const pagina = async (w, h, op = {}) => { const c = await b.newContext({ locale: em("pt-BR", "en-US", "de-DE"), timezoneId: process.env.FUSO || "America/Sao_Paulo", viewport: { width: w, height: h }, deviceScaleFactor: 2, ignoreHTTPSErrors: true, ...op }), p = await c.newPage(); p.setDefaultTimeout(15000); p.foto = async (n) => { await p.waitForTimeout(700); await p.screenshot({ path: `${saida}/${n}.png` }); console.log(n); }; return p; };
const testa = (n) => g("Testar {0}").replace("{0}", g(n)), M = [1000, 590];

if (etapa === "painel") {
  const p = await pagina(1000, 720); await p.goto(U + "/admin"); await p.getByLabel(g("Código do primeiro acesso")).waitFor(); await p.foto("painel-codigo");
  await p.getByLabel(g("Código do primeiro acesso")).fill(CODIGO); await p.getByLabel(g("Usuário")).fill("admin"); await p.getByLabel(em(/^Senha/, /^Password/, /^Passwort/)).first().fill(PAINEL); await p.getByLabel(g("Repita a senha")).fill(PAINEL); await p.getByRole("button", { name: g("Criar e entrar") }).click(); await p.locator(".topo, .numeros").first().waitFor().catch(async (e) => { console.log(await p.locator("body").innerText()); throw e; }); await p.setViewportSize({ width: M[0], height: M[1] }); await p.waitForTimeout(800);
  const api = (m, c, d) => p.evaluate(([m, c, d]) => fetch("/api/admin" + c, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: d && JSON.stringify(d) }).then(async (r) => [r.status, await r.json()]), [m, c, d]);
  const a = (await api("GET", "/ajustes"))[1].ajustes;
  const r = await api("PUT", "/ajustes", { ...a, imap: "dovecot:993", smtp: "postfix:465", sieve: "dovecot:4190", inseguro: true, dav: "https://nginx:8443/SOGo/dav", davInseguro: true, mailcow: "https://nginx:8443", mailcowChave: CHAVE, dominios: [{ host: "webmail.atelie.test:8443", dominio: "atelie.test", nome: em("Ateliê Jacarandá", "Jacaranda Studio", "Tischlerei Jacaranda") }, { host: "webmail.atelie.test", dominio: "atelie.test", nome: em("Ateliê Jacarandá", "Jacaranda Studio", "Tischlerei Jacaranda") }, { host: "127.0.0.1:8090", dominio: "atelie.test", nome: em("Ateliê Jacarandá", "Jacaranda Studio", "Tischlerei Jacaranda") }] });
  if (r[0] !== 200) throw new Error(JSON.stringify(r));
  // Só na foto: os nomes internos do ambiente de teste viram o endereço do exemplo do manual.
  const limpa = () => p.evaluate((dom) => { const t = (s) => s.replaceAll("https://nginx:8443", "https://mail." + dom).replaceAll("dovecot:", "mail." + dom + ":").replaceAll("postfix:", "mail." + dom + ":").replaceAll("atelie.test", dom);
    for (const i of document.querySelectorAll("input:not([type=checkbox]):not([type=password])")) i.value = t(i.value); const w = document.createTreeWalker(document.body, 4); while (w.nextNode()) w.currentNode.data = t(w.currentNode.data); }, em("empresa.com.br", "example.com"));
  await p.goto(U + "/admin#servidor"); await p.reload(); await p.getByRole("button", { name: testa("Mensagens (IMAP)") }).waitFor();
  for (const n of ["Mensagens (IMAP)", "Envio (SMTP)", "Filtros (Sieve)", "Contatos (CardDAV)"]) { const x = p.getByRole("button", { name: testa(n) }); if (await x.count()) { await x.click(); await p.waitForTimeout(900); } }
  await p.setViewportSize({ width: M[0], height: 900 }); await p.waitForTimeout(400); await p.evaluate(() => document.querySelector("#a-imap, .linha-teste")?.scrollIntoView({ block: "center" })); await limpa(); await p.setViewportSize({ width: M[0], height: M[1] }); await p.foto("painel-servidor");
  await p.goto(U + "/admin#mailcow"); await p.reload(); await p.getByLabel(g("Remetente"), { exact: true }).fill(em("nao-responda", "noreply") + "@atelie.test"); await p.getByLabel(em(/recuperação de senha do mailcow/, /mailcow.s own password recovery/, /Passwortwiederherstellung von mailcow/)).check(); await p.locator(".previa-carta").contentFrame().getByText(em("Criar senha nova", "Create new password", "Neues Passwort festlegen")).waitFor(); await p.setViewportSize({ width: M[0], height: 1020 }); await p.getByRole("heading", { name: em(/^2\. Remetente/, /^2\. Sender/, /^2\. Absender/) }).evaluate((x) => x.scrollIntoView({ block: "start" })); await limpa(); await p.locator(".previa-carta").contentFrame().getByText("maria@").first().evaluate((x, dom) => { const w = document.createTreeWalker(x, 4); while (w.nextNode()) w.currentNode.data = w.currentNode.data.replace("atelie.test", dom); }, em("empresa.com.br", "example.com")); await p.foto("painel-senhas"); await p.setViewportSize({ width: M[0], height: M[1] });
  await p.goto(U + "/admin#seguranca"); await p.reload(); await p.getByRole("button", { name: g("Detectar") }).click(); await p.getByText(em("Encontrei", "Found:", "Gefunden")).waitFor(); await p.getByLabel(em(/passa pela Cloudflare/, /goes through Cloudflare/, /läuft über Cloudflare/)).check(); await p.getByRole("button", { name: g("Salvar"), exact: true }).click(); await p.locator(".aviso-pe").waitFor(); await p.getByText(em("conferidas em", "checked on", "geprüft am")).or(p.getByText(em("faixas em uso", "ranges in use", "Bereiche aktiv"))).first().waitFor(); console.log("visto como", await p.locator(".situacao.ok").first().innerText(), "| redes", await p.getByLabel(g("Redes confiáveis do servidor")).inputValue());
  await p.getByRole("button", { name: g("Fechar") }).click().catch(() => {}); await p.setViewportSize({ width: M[0], height: 990 }); await p.waitForTimeout(500);
  // Só na foto: endereços de exemplo no lugar dos do ambiente de teste.
  await p.evaluate(() => { document.querySelector(".situacao.ok b").textContent = "203.0.113.25"; const t = document.querySelector("#s-redes"); t.value = "172.18.0.0/16"; }); await p.foto("painel-seguranca");
  const c = await api("POST", "/remetente", { email: em("nao-responda", "noreply") + "@atelie.test" }); if (c[0] !== 200) throw new Error(JSON.stringify(c));
}

// O Portainer temporário de teste/instalacao.py, com o texto do manual ainda por preencher.
if (etapa === "portainer") {
  const p = await pagina(1200, 1050, { deviceScaleFactor: 2000 / 1200, colorScheme: "light" }), P = "http://127.0.0.1:20090"; await p.goto(P); await p.getByPlaceholder(/username/i).fill("admin"); await p.getByPlaceholder(/password/i).fill("portainer-de-teste-123"); await p.getByRole("button", { name: /log ?in/i }).click(); await p.waitForTimeout(3500);
  const id = await p.evaluate(async () => (await (await fetch("/api/endpoints")).json())[0].Id); await p.goto(`${P}/#!/${id}/docker/stacks/newstack`); await p.waitForTimeout(3000);
  await p.getByPlaceholder("e.g. mystack").fill("hmail"); await p.locator(".cm-content").first().click(); await p.keyboard.insertText(process.env.TEXTO); await p.keyboard.press("Control+Home"); await p.getByText("Create stack").first().scrollIntoViewIfNeeded(); await p.mouse.move(700, 300); await p.mouse.wheel(0, -3000); await p.waitForTimeout(900); await p.foto("portainer-stack");
}

// As partes da caixa: base, temas, recursos e celular. Todas entram como helena@atelie.test.
const entrar = async (p, pref = {}) => {
  await p.goto(U); await p.getByLabel(g("Usuário")).fill("helena"); await p.getByLabel(g("Senha"), { exact: true }).fill(SENHA); await p.getByRole("button", { name: g("Entrar"), exact: true }).click(); await p.locator(".linha").first().waitFor();
  await p.evaluate(() => fetch("/api/seguranca/depois", { method: "POST", headers: { "X-Hmail": "1" } })); // sem o lembrete semanal nas fotos
  p.por = async (x) => { const s = await p.evaluate((x) => fetch("/api/preferencias", { method: "PUT", headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: JSON.stringify(x) }).then((r) => r.status), x); if (s >= 300) throw new Error("preferências: " + s); await p.goto(U + "/#entrada"); await p.reload(); await p.locator(".linha").first().waitFor(); await p.waitForTimeout(900); };
  await p.por({ ...PADRAO, ...pref });
};
const PADRAO = { tema: "claro", visual: { fundo: "", vinheta: 0, desfoque: 0 }, leitura: "sem", densidade: "padrao" };

if (etapa === "base") {
  const p = await pagina(1200, 750); await entrar(p); await p.mouse.move(600, 5); await p.foto("entrada");
  await p.setViewportSize({ width: 1200, height: 710 }); await p.locator(".linha", { hasText: em("Mesa de jantar", "Dining table", "Esstisch") }).locator(".linha-link").click(); await p.locator(".mensagem").nth(2).waitFor(); await p.waitForTimeout(2000); await p.foto("conversa");
}

// A aba Segurança de quem já ativou tudo. A resposta do servidor é de exemplo.
if (etapa === "seguranca") {
  const p = await pagina(1330, 785, { deviceScaleFactor: 2000 / 1330 }); await p.addInitScript(() => { Object.defineProperty(window, "isSecureContext", { get: () => true }); window.PublicKeyCredential ??= function () {}; if (!navigator.credentials) Object.defineProperty(navigator, "credentials", { value: {} }); }); // como em HTTPS
  await entrar(p); await p.route("**/api/seguranca", (r) => r.fulfill({ json: { duasEtapas: true, desde: "2026-12-14T12:20:00Z", reservas: 10, confiaveis: 1, site: "webmail.atelie.test", chaves: [{ id: 1, nome: "Bitwarden", site: "webmail.atelie.test", criada: "2026-12-14T12:24:00Z", usada: "2026-12-30T11:05:00Z" }] } }));
  await p.goto(U + "/#configuracoes/seguranca"); await p.reload(); await p.locator(".protecoes").waitFor(); await p.mouse.move(600, 5); await p.foto("seguranca");
}

// A semana que teste/demonstracao.py monta, numa terça de manhã.
if (etapa === "agenda") {
  const p = await pagina(1200, 710, { timezoneId: "America/Sao_Paulo" }); await entrar(p); await p.clock.setFixedTime(new Date("2027-01-05T10:20:00-03:00"));
  await p.goto(U + "/#agenda/semana/2027-01-05"); await p.reload(); await p.getByText(em("Colar o tampo", "Glue the top", "Platte verleimen")).first().waitFor(); await p.mouse.move(600, 5); await p.waitForTimeout(1500); await p.locator(".ev", { hasText: em("Voo para", "Flight to", "Flug nach") }).first().evaluate((x) => { let r = x.parentElement; while (r.scrollHeight <= r.clientHeight + 5 || getComputedStyle(r).overflowY === "visible") r = r.parentElement; r.scrollTop -= r.getBoundingClientRect().top - x.getBoundingClientRect().top + 14; }); await p.foto("agenda");
  await p.setViewportSize({ width: 1440, height: 852 }); await p.goto(U + "/#tarefas"); await p.locator(".tarefa").nth(8).waitFor(); await p.mouse.move(600, 5); await p.waitForTimeout(800); await p.foto("tarefas");
}

if (etapa === "notas") {
  const p = await pagina(1440, 852); await entrar(p); await p.goto(U + "/#notas"); await p.locator(".nt-nota").nth(7).waitFor(); await p.mouse.move(600, 5); await p.waitForTimeout(800); await p.foto("notas");
  await p.goto(U + "/#entrada"); await p.locator(".linha", { hasText: em("Mesa de jantar", "Dining table", "Esstisch") }).locator(".linha-link").click(); await p.locator(".mensagem").nth(2).waitFor(); await p.locator(".trilho").getByRole("button", { name: g("Notas") }).click();
  await p.locator(".nt-painel .nt-nota h3", { hasText: em("Mesa do Rafael", "Rafael's table", "Tisch für Rafael") }).click(); await p.locator(".nt-painel .nt-editor").waitFor(); await p.mouse.move(600, 5); await p.waitForTimeout(1200); await p.foto("nota-painel"); await p.locator(".nt-painel .nt-fechar").click();
}

// Os painéis ao lado dos e-mails: a pessoa da conversa e a linha de criar tarefa.
if (etapa === "lado") {
  const p = await pagina(1440, 852); await entrar(p); const trilho = p.locator(".trilho"), com = (n) => trilho.getByRole("button", { name: g(n) });
  await p.locator(".linha", { hasText: em("Mesa de jantar", "Dining table", "Esstisch") }).locator(".linha-link").click(); await p.locator(".mensagem").nth(2).waitFor(); await com("Contatos").click(); await p.locator(".pc-pessoa", { hasText: "Rafael" }).click(); await p.locator(".pc-recentes a").first().waitFor(); await p.mouse.move(600, 5); await p.waitForTimeout(1500); await p.foto("contatos");
  // Só na foto: a tarefa das 20h de São Paulo, às 20h do fuso das mensagens.
  await p.addInitScript(() => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); return /\/api\/tarefas\?/.test(String(u?.url ?? u)) && !o?.body ? new Response((await r.text()).replaceAll("2027-01-05T23:00:00Z", new Date("2027-01-05T20:00:00").toISOString()), r) : r; }; }); await p.reload();
  await p.goto(U + "/#entrada"); await p.locator(".linha").first().waitFor(); await com("Tarefas").click(); await p.locator(".tarefa").nth(3).waitFor(); await p.clock.setFixedTime(new Date(await p.evaluate(() => +new Date("2027-01-05T10:20:00")))); await p.getByRole("button", { name: g("Adicionar uma tarefa") }).click(); await p.keyboard.type(em("Encomendar os puxadores", "Order the handles", "Griffe bestellen")); await p.mouse.move(600, 5); await p.foto("tarefa-nova");
  await p.keyboard.press("Control+A"); await p.keyboard.press("Delete"); await p.keyboard.press("Escape"); await p.locator(".painel-tarefas").getByRole("button", { name: g("Fechar") }).click();
}

if (etapa === "temas") {
  // O tema Montanhas muda com a hora: FUSO escolhe o do fim da tarde.
  const p = await pagina(1200, 675); await entrar(p);
  await p.setViewportSize({ width: 1200, height: 750 }); await p.por({ visual: { fundo: "montanhas", vinheta: 0, desfoque: 0 } }); await p.mouse.move(600, 2); await p.waitForTimeout(500); await p.foto("capa-entrada"); await p.setViewportSize({ width: 1200, height: 675 });
  for (const [n, fundo, tema] of [["padrao", ""], ["escuro", "", "escuro"], ["planetas", "planetas", "escuro"], ["aurora", "aurora", "escuro"], ["dunas", "dunas"], ["cerejeira", "cerejeira"]]) { await p.por({ tema: tema || "claro", visual: { fundo, vinheta: 0, desfoque: 0 } }); await p.mouse.move(600, 2); await p.waitForTimeout(500); await p.foto("tema-" + n); }
  await p.por(PADRAO);
}

if (etapa === "recursos") {
  const p = await pagina(1200, 710); await entrar(p); const x = p.locator("dialog.visor");
  // Configurações Rápidas, com a conversa aberta ao lado da lista.
  await p.setViewportSize({ width: 1440, height: 852 }); await p.por({ leitura: "direita" }); await p.locator(".linha", { hasText: "Beatriz" }).locator(".linha-link").click(); await p.locator(".mensagem").first().waitFor(); await p.getByRole("button", { name: g("Configurações"), exact: true }).click(); await p.locator(".rapidas-painel").waitFor(); await p.mouse.move(700, 845); await p.waitForTimeout(700); await p.foto("rapidas"); await p.setViewportSize({ width: 1200, height: 710 }); await p.por({ leitura: "sem" });
  // Busca, com sugestões.
  const c = p.getByRole("combobox").first(); await c.click(); await p.keyboard.type(em("ma", "wo", "ho"), { delay: 60 }); await p.locator("a.pesq-item").first().waitFor(); await p.waitForTimeout(600); await p.foto("busca"); await p.keyboard.press("Escape");
  // Anexo em tela cheia.
  await p.goto(U + "/#entrada"); await p.reload(); await p.locator(".linha").first().waitFor(); await p.getByText(em("mesa-jacaranda.pdf", "jacaranda-table.pdf", "esstisch-jacaranda.pdf")).first().click(); await x.waitFor(); await p.waitForFunction(() => document.querySelector("dialog.visor canvas")?.width > 100); await p.waitForTimeout(900); await p.foto("anexo"); await p.keyboard.press("Escape");
}

if (etapa === "escrita") {
  const p = await pagina(...M); await entrar(p);
  await p.getByRole("button", { name: g("Mostrar opções de pesquisa") }).click(); await p.getByLabel(g("De"), { exact: true }).fill(em("contabilaurora.test", "auroraaccounting.test", "steuerbueroaurora.test")); await p.getByRole("button", { name: g("Criar filtro") }).click(); await p.getByText(em("Quando chegar uma mensagem", "When a message arrives", "Wenn eine Nachricht eintrifft")).waitFor();
  await p.getByLabel(g("Aplicar o marcador")).first().check(); await p.locator(".pesquisa select, form select").first().selectOption({ label: em("Financeiro", "Finance", "Finanzen") }); await p.getByLabel(g("Marcar com estrela")).check(); await p.foto("filtro"); await p.keyboard.press("Escape");
  await p.goto(U + "/#entrada"); await p.reload(); await p.locator(".linha").first().waitFor(); await p.getByRole("button", { name: g("Escrever") }).first().click(); const j = p.locator(".janela"); await j.waitFor(); await p.keyboard.type(em("bia.lopes@exemplo.test", "bia.lopes@example.test", "bia.lopes@beispiel.test")); await p.keyboard.press("Enter"); await j.getByPlaceholder(g("Assunto")).fill(em("Cadeiras para a sala", "Chairs for the living room", "Stühle für das Wohnzimmer"));
  await j.locator(".editor iframe").contentFrame().locator("body").click(); await p.keyboard.type(em("Oi, Bia!\n\nQue bom que a estante coube certinho. As cadeiras ficam prontas na semana que vem.\n\nUm abraço,\nHelena", "Hi Bia!\n\nI'm glad the bookcase fits so well. The chairs will be ready next week.\n\nBest,\nHelena", "Hallo Bia!\n\nSchön, dass das Regal so gut passt. Die Stühle sind nächste Woche fertig.\n\nViele Grüße\nHelena")); await p.waitForTimeout(2500); await j.getByRole("button", { name: g("Mais opções de envio") }).click(); await p.foto("escrever"); await p.keyboard.press("Escape"); await j.getByRole("button", { name: em(/Descartar/, /Discard/, /verwerfen/i) }).click(); await p.waitForTimeout(800);
}

if (etapa === "celular") {
  const c = await pagina(390, 750, { hasTouch: true, isMobile: true }); await entrar(c); await c.foto("celular"); await c.por({ tema: "escuro" }); await c.foto("celular-escuro"); await c.por(PADRAO);
}
// A carta de verdade: salve antes o HTML dela em PASTA_DE_SAIDA/recuperar.html.
if (etapa === "carta") {
  const p = await pagina(...M); await p.setContent(fs.readFileSync(saida + "/recuperar.html", "utf8"), { waitUntil: "networkidle" }); if (await p.evaluate(() => [...document.images].some((x) => !x.naturalWidth))) throw new Error("o logotipo não carregou"); await p.foto("recuperar");
}
await b.close();
