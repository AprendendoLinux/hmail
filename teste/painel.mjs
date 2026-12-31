// Perfil e segurança de quem usa o painel: node teste/painel.mjs [chromium|firefox|webkit] [perfil,etapas,chaves,recuperar]
// Antes: python3 teste/painel.py preparar. Depois: python3 teste/painel.py apagar. "chaves" só roda no Chromium.
// Cada parte usa o administrador que não atrapalha as outras: rode uma de cada vez no mesmo preparo.
import * as pw from "playwright";
import { createHmac } from "node:crypto";
const motor = process.argv[2] ?? "chromium", partes = (process.argv[3] || (motor === "chromium" ? "perfil,etapas,chaves,recuperar" : "perfil,etapas,recuperar")).split(","), FOTOS = process.env.FOTOS, FORTE = "painel-de-teste-123", RAIZ = "http://localhost:20000/admin";
const rel = [], ok = (n, c, x = "") => { rel.push(!!c); console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${n} ${c ? "" : x}`); };
const b = await pw[motor].launch();
async function pagina(op = {}) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", viewport: { width: 1366, height: 900 }, ...op }), p = await c.newPage(); p.setDefaultTimeout(9000); p.erros = [];
  p.on("console", (m) => { if (m.type() === "error" && !/40[01349]|410|Content.Security.Policy/i.test(m.text())) p.erros.push(m.text()); }); p.on("pageerror", (e) => p.erros.push(e.message));
  p.foto = (n) => FOTOS && motor === "chromium" && p.screenshot({ path: `${FOTOS}/pn-${n}.png` });
  p.api = (m, r, d) => p.evaluate(async ([m, r, d]) => { const x = await fetch("/api/admin" + r, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: d && JSON.stringify(d) }); return [x.status, await x.json().catch(() => null)]; }, [m, r, d]);
  return p;
}
const aviso = (p, t) => p.locator(".aviso-pe", { hasText: t }).waitFor().then(() => true, () => false), visivel = (l) => l.waitFor().then(() => true, () => false);
const senha = async (p, u = "teste-um", s = FORTE) => { await p.goto(RAIZ); await p.getByLabel("Usuário").fill(u); await p.getByLabel("Senha", { exact: true }).fill(s); await p.getByRole("button", { name: "Entrar", exact: true }).click(); };
const dentro = (p) => visivel(p.locator(".admin nav"));
function codigo(segredo, desvio = 0) {
  const bits = [...segredo.replace(/ /g, "")].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join(""), k = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  const t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + desvio)); const h = createHmac("sha1", k).update(t).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
const feitas = {
  async perfil() {
    const p = await pagina(), d = p.locator("dialog[open]"); await senha(p); ok("entra só com a senha", await dentro(p)); ok("o lembrete aparece na Visão geral", await visivel(p.locator(".lembrete"))); await p.waitForFunction(() => document.querySelectorAll(".situacao.ok").length === 5); await p.foto("resumo");
    await p.getByRole("button", { name: "Conta: teste-um" }).click(); await p.getByRole("link", { name: "Gerenciar seu perfil" }).click(); await p.getByLabel("Nome", { exact: true }).fill("Helena"); await p.getByLabel("Sobrenome").fill("Duarte"); await p.getByRole("button", { name: "Salvar" }).click();
    ok("salva nome e sobrenome", await aviso(p, "Perfil salvo") && await visivel(p.locator(".botao-perfil", { hasText: "Helena" })));
    await p.getByRole("button", { name: "Adicionar uma foto" }).click(); const bytes = await p.evaluate(async () => { const c = document.createElement("canvas"); c.width = c.height = 300; const x = c.getContext("2d"), g = x.createLinearGradient(0, 0, 300, 300); g.addColorStop(0, "#4f46e5"); g.addColorStop(1, "#f97316"); x.fillStyle = g; x.fillRect(0, 0, 300, 300); return c.toDataURL("image/png").split(",")[1]; });
    await d.locator("input[type=file]").setInputFiles({ name: "eu.png", mimeType: "image/png", buffer: Buffer.from(bytes, "base64") }); await d.getByRole("button", { name: "Salvar foto" }).click(); ok("a foto aparece no perfil e no alto da tela", await aviso(p, "Foto salva") && await visivel(p.locator(".cartao-perfil img.avatar")) && await visivel(p.locator(".botao-perfil img.avatar")));
    await p.waitForTimeout(300); await p.foto("perfil"); await p.getByRole("button", { name: "Conta: teste-um" }).click(); await p.foto("menu"); await p.keyboard.press("Escape"); await p.mouse.click(500, 880);
    await p.getByRole("link", { name: "Administradores" }).click(); ok("a lista mostra nome e foto", await visivel(p.locator(".itens li", { hasText: "Helena Duarte" }).locator("img.avatar"))); await p.foto("lista");
    const c = await pagina({ viewport: { width: 390, height: 844 }, hasTouch: true }); await c.addInitScript(() => localStorage.setItem("hmail.tema", "escuro")); await senha(c); await dentro(c); await c.goto(RAIZ + "#perfil"); await c.locator(".protecoes").waitFor(); await c.waitForTimeout(300); await c.foto("celular"); ok("cabe no celular", await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const f = await pagina(); let falhas = 0; await senha(f); await dentro(f); await f.route("**/api/admin/perfil", (r) => (falhas++ ? r.fallback() : r.abort())); await f.reload(); await dentro(f); await f.waitForTimeout(400); await f.getByRole("link", { name: "Meu perfil" }).click(); ok("se a leitura do perfil falhar, abrir a página tenta de novo", await visivel(f.locator(".cartao-perfil")) && falhas > 1);
    ok("nenhum erro no navegador", !p.erros.length && !c.erros.length, JSON.stringify([p.erros, c.erros]));
  },
  async etapas() {
    const p = await pagina(), d = p.locator("dialog[open]"); await senha(p); await dentro(p); await p.locator(".lembrete").getByRole("link", { name: "Ativar" }).click(); await d.locator(".qr").waitFor(); ok("o lembrete leva direto ao assistente", true); await p.foto("assistente");
    await d.getByRole("button", { name: "Não consigo ler" }).click(); const segredo = await d.locator(".chave-manual code").innerText(); await d.getByRole("button", { name: "Continuar" }).click(); await d.getByLabel("Código do aplicativo").pressSequentially(codigo(segredo, -1)); await d.locator(".reservas").waitFor();
    const rs = await d.locator(".reservas code").allInnerTexts(); await d.getByLabel("Já guardei os códigos").check(); await d.getByRole("button", { name: "Concluir" }).click(); ok("ativa", await visivel(p.getByText("Seu acesso ao painel está protegido"))); await p.foto("protegido");
    await p.getByRole("link", { name: "Visão geral" }).click(); await p.locator(".numeros").waitFor(); await p.waitForTimeout(300); ok("e o lembrete some", !(await p.locator(".lembrete").isVisible()));
    const q = await pagina(); await senha(q); await q.locator(".segunda").waitFor(); await q.foto("codigo"); await q.getByLabel("Código do aplicativo").pressSequentially("000000"); ok("código errado", /errado/.test(await q.locator("[role=alert]").innerText())); await q.getByLabel("Código do aplicativo").pressSequentially(codigo(segredo)); ok("o certo entra", await dentro(q));
    const z = await pagina(); await senha(z); await z.getByRole("button", { name: "Estou sem o celular" }).click(); ok("quem ficou sem nada sabe o que fazer", await z.getByText("esquecer-admins").isVisible()); await z.foto("sem-celular"); await z.getByLabel("Código de recuperação").fill(rs[0]); await z.getByRole("button", { name: "Confirmar" }).click(); ok("o código de recuperação entra", await dentro(z));
    const o = await pagina(), od = o.locator("dialog[open]"); await senha(o, "teste-dois"); await dentro(o); await o.goto(RAIZ + "#admins"); const li = o.locator(".itens li", { hasText: "teste-um" }); let velha = true; await o.route("**/api/admin/admins/*/protecao*", (r) => (velha ? ((velha = false), r.fulfill({ status: 403, headers: { "X-Confirmar": "1", "Content-Type": "application/json" }, body: '{"erro":"confirme que é você"}' })) : r.fallback()));
    await li.getByRole("button", { name: /Desativar a proteção/ }).click(); await o.foto("desativar"); await od.getByRole("button", { name: "Desativar" }).click(); await od.last().getByLabel("Sua senha atual").fill(FORTE); await o.foto("confirme"); await od.last().getByRole("button", { name: "Continuar" }).click();
    ok("outro administrador desativa, depois de provar quem é", await aviso(o, "Proteção desativada") && await li.getByText("verificação em duas etapas").waitFor({ state: "detached" }).then(() => true, () => false));
    ok("nenhum erro no navegador", ![p, q, z, o].some((x) => x.erros.length), JSON.stringify([p, q, z, o].map((x) => x.erros)));
  },
  async chaves() {
    const p = await pagina(), cdp = await p.context().newCDPSession(p); await cdp.send("WebAuthn.enable", { enableUI: false }); const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const sozinha = (enabled) => cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled });
    await senha(p, "teste-dois"); await dentro(p); await p.goto(RAIZ + "#perfil"); await p.getByRole("button", { name: "Criar chave de acesso" }).click(); ok("cria a chave", await aviso(p, "Chave de acesso criada") && await visivel(p.locator("#chaves .itens li")));
    await sozinha(false); await p.api("POST", "/sair"); await p.goto("about:blank"); await p.goto(RAIZ); const bt = p.getByRole("button", { name: "Entrar com chave de acesso" }); await bt.waitFor(); await p.foto("entrar"); await sozinha(true); await bt.click(); ok("entra no painel com um clique", await dentro(p));
    ok("e é a pessoa certa", (await p.api("GET", "/perfil"))[1].usuario === "teste-dois");
    await sozinha(false); await p.goto("about:blank"); await p.goto(RAIZ.replace("admin", "")); const caixa = p.getByRole("button", { name: "Entrar com chave de acesso" }); await caixa.waitFor(); await sozinha(true); await caixa.click(); await p.locator("[role=alert]", { hasText: "painel do administrador" }).waitFor(); ok("ela não abre uma caixa de e-mail, e a tela explica", !(await p.locator(".lateral").isVisible()));
    ok("nenhum erro no navegador", !p.erros.length, p.erros);
  },
  async recuperar() {
    const p = await pagina(); await p.route("**/api/admin/recuperar", (r) => r.fulfill({ json: { ok: true } })); await p.goto(RAIZ); await p.getByRole("button", { name: "Esqueceu a senha?" }).click(); await p.foto("esqueceu"); await p.getByLabel("E-mail de recuperação").fill("eu@exemplo.com"); await p.getByRole("button", { name: "Enviar link" }).click(); ok("depois de pedir, espera o código e a senha nova", await visivel(p.getByText("Confira o seu e-mail")) && await p.getByLabel("Senha nova (12 caracteres ou mais)").isVisible()); await p.foto("codigo-email");
    await p.route("**/api/admin/recuperar/confirmar", (r) => r.fulfill({ json: { email: "teste-dois" } })); await p.goto("about:blank"); await p.goto(RAIZ + "#redefinir/1.teste"); await p.getByText("teste-dois").waitFor(); await p.foto("redefinir"); await p.getByLabel(/^Senha nova/).fill(FORTE); await p.getByLabel("Repita a senha nova").fill(FORTE); await p.getByRole("button", { name: "Salvar e entrar" }).click(); ok("o link do e-mail abre no painel e já entra", await dentro(p));
    ok("nenhum erro no navegador", !p.erros.length, p.erros);
  },
};
for (const x of partes) { try { await feitas[x](); } catch (e) { ok(x + " até o fim", false, e.message.slice(0, 500)); } }
await b.close(); console.log(`${rel.filter(Boolean).length}/${rel.length} ok`); process.exit(rel.every(Boolean) ? 0 : 1);
