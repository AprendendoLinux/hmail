// Verificação em duas etapas, chaves de acesso e lembrete: node teste/seguranca.mjs [chromium|firefox|webkit] [etapas,chaves,aparencia]
// Antes: python3 teste/seguranca.py preparar. "chaves" só roda no Chromium, que tem um autenticador virtual.
import * as pw from "playwright";
import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
const motor = process.argv[2] ?? "chromium", FOTOS = process.env.FOTOS, S0 = process.env.SENHA, RAIZ = "http://localhost:20000/";
const quem = { chromium: "nilo", firefox: "nair", webkit: "noel" }[motor], outra = quem + "2"; // quem desativa ou adia fica uma semana sem o lembrete
const VIRTUAL = { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true };
const rel = [], ok = (n, c, x = "") => { rel.push(!!c); console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${n} ${c ? "" : x}`); };
const b = await pw[motor].launch(motor === "firefox" ? { firefoxUserPrefs: { "fission.autostart": false, "dom.ipc.processCount": 1 } } : {});
async function pagina(op = {}) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", viewport: { width: 1366, height: 768 }, ...op }), p = await c.newPage();
  p.setDefaultTimeout(9000); p.erros = [];
  p.on("console", (m) => { if (m.type() === "error" && !/40[0139]|410|Content.Security.Policy/i.test(m.text())) p.erros.push(m.text()); }); p.on("pageerror", (e) => p.erros.push(e.message));
  p.foto = (n) => FOTOS && motor === "chromium" && p.screenshot({ path: `${FOTOS}/seg-${n}.png` });
  p.api = (m, r, d) => p.evaluate(async ([m, r, d]) => { const x = await fetch("/api" + r, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: d && JSON.stringify(d) }); return [x.status, await x.json().catch(() => null)]; }, [m, r, d]);
  return p;
}
const aviso = (p, t) => p.locator(".aviso-pe", { hasText: t }).waitFor().then(() => true, () => false), visivel = (l) => l.waitFor().then(() => true, () => false);
async function senha(p, u = quem) { await p.goto(RAIZ); await p.getByLabel("Usuário").fill(u); await p.getByLabel("Senha", { exact: true }).fill(S0); await p.getByRole("button", { name: "Entrar", exact: true }).click(); }
const dentro = (p) => visivel(p.locator(".lateral"));
function codigo(segredo, desvio = 0) {
  const bits = [...segredo.replace(/ /g, "")].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join(""), k = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  const t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + desvio)); const h = createHmac("sha1", k).update(t).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
const semSobra = async (p, n) => ok(`${n} cabe na tela`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
const envelhecer = (p) => p.route("**/api/seguranca/app", async (r) => { if (p.velha) { p.velha = false; await r.fulfill({ status: 403, headers: { "X-Confirmar": "1", "Content-Type": "application/json" }, body: '{"erro":"confirme que é você"}' }); } else await r.fallback(); });

async function etapas() {
  const p = await pagina(), d = p.locator("dialog[open]"); await senha(p); ok("sem proteção, entra direto", await dentro(p));
  const l = p.locator(".lembrete"); ok("o lembrete aparece na Caixa de entrada", await visivel(l)); await p.foto("lembrete");
  await p.goto(RAIZ + "#enviados"); await p.waitForTimeout(400); ok("e só nela", !(await l.isVisible())); await p.goto(RAIZ + "#entrada"); await l.waitFor();
  p.velha = true; await envelhecer(p); await l.getByRole("link", { name: "Ativar" }).click();
  ok("mexer na segurança pede a senha", await visivel(d.getByRole("heading", { name: "Confirme que é você" }))); await p.foto("confirme");
  await d.getByLabel("Sua senha atual").fill("errada-mesmo"); await d.getByRole("button", { name: "Continuar" }).click(); ok("a errada não passa", /não confere/.test(await d.locator("[role=alert]").innerText()));
  await d.getByLabel("Sua senha atual").fill(S0); await d.getByRole("button", { name: "Continuar" }).click();
  await d.locator(".qr").waitFor(); ok("o assistente abre no desenho", true); await p.foto("passo1");
  await p.mouse.click(5, 5); await p.keyboard.press("Escape"); await p.keyboard.press("Escape"); await p.waitForTimeout(200); ok("clicar fora ou apertar Esc não fecha", await d.locator(".qr").isVisible());
  await d.getByRole("button", { name: "Não consigo ler o desenho" }).click(); const segredo = await d.locator(".chave-manual code").innerText(); ok("a chave também pode ser digitada", /^([A-Z2-7]{4} ?){8}$/.test(segredo), segredo); await p.foto("passo1-chave");
  await d.getByRole("button", { name: "Continuar" }).click(); const c = d.getByLabel("Código do aplicativo"); await c.pressSequentially("00a 0000"); await d.locator("[role=alert]").waitFor(); ok("código errado é explicado e o campo volta vazio", /não confere/.test(await d.locator("[role=alert]").innerText()) && (await c.inputValue()) === ""); await p.foto("passo2");
  await c.pressSequentially(codigo(segredo, -1)); await d.locator(".reservas").waitFor(); const rs = await d.locator(".reservas code").allInnerTexts(); ok("completo, o código segue sozinho e aparecem os dez de recuperação", rs.length === 10, rs.length); await p.foto("passo3");
  const fim = d.getByRole("button", { name: "Concluir" }); ok("só conclui quem guardou", await fim.isDisabled());
  const [baixa] = await Promise.all([p.waitForEvent("download"), d.getByRole("button", { name: "Baixar" }).click()]); ok("dá para baixar", baixa.suggestedFilename() === "codigos-de-recuperacao-hmail.txt"); 
  await d.getByLabel("Já guardei os códigos").check(); await fim.click(); ok("avisa que ativou, e não que trocou", await aviso(p, "Pronto!")); ok("a tela fica verde", await visivel(p.locator(".escudo.bem"))); await p.foto("protegida");
  ok("sem o lembrete", await (async () => { await p.goto(RAIZ + "#entrada"); await p.locator(".lista-area").waitFor(); await p.waitForTimeout(400); return !(await l.isVisible()); })());

  const q = await pagina(); await senha(q); await q.locator(".segunda").waitFor(); ok("a senha não basta mais", true); await q.foto("codigo");
  await q.getByLabel("Código do aplicativo").pressSequentially("000000"); ok("código errado", /errado/.test(await q.locator("[role=alert]").innerText()));
  await q.getByLabel("Não pedir o código").check(); await q.getByLabel("Código do aplicativo").pressSequentially(codigo(segredo)); ok("o certo entra", await dentro(q));
  await q.locator("button.conta").click(); await q.getByRole("button", { name: "Sair" }).click(); await q.getByLabel("Usuário").waitFor(); await senha(q); ok("no aparelho de confiança, a senha basta", await dentro(q));
  const z = await pagina(); await senha(z); await z.getByRole("button", { name: "Estou sem o celular" }).click(); await z.foto("reserva"); await z.getByLabel("Código de recuperação").fill(rs[0]); await z.getByRole("button", { name: "Confirmar" }).click(); ok("o código de recuperação entra", await dentro(z));

  const y = await pagina(); await y.route("**/api/recuperar/confirmar", (r) => r.fulfill({ json: { email: quem + "@empresa-a.test" } })); await y.goto(RAIZ + "#redefinir/1.teste"); await y.getByLabel(/^Senha nova/).fill(S0); await y.getByLabel("Repita a senha nova").fill(S0); await y.getByRole("button", { name: "Salvar e entrar" }).click();
  await y.getByRole("button", { name: "Estou sem o celular" }).click(); await y.getByLabel("Código de recuperação").fill(rs[2]); await y.getByRole("button", { name: "Confirmar" }).click(); ok("quem recupera a senha pelo e-mail também precisa do código", await dentro(y));
  await p.goto(RAIZ + "#configuracoes/seguranca"); await p.getByText("Restam 8 códigos").waitFor(); ok("a tela conta os códigos que restam", true); ok("e os aparelhos de confiança", await p.getByText("1 aparelho não pede").isVisible());
  await p.getByRole("button", { name: "Gerar novos" }).click(); await d.locator(".reservas").waitFor(); ok("gera outros", !(await d.locator(".reservas code").allInnerTexts()).includes(rs[1])); await d.getByLabel("Já guardei os códigos").check(); await d.getByRole("button", { name: "Concluir" }).click();
  await p.getByRole("button", { name: "Desativar" }).click(); await d.getByRole("button", { name: "Desativar" }).click(); ok("desativa", await visivel(p.locator(".escudo.falta")));
  ok("nenhum erro no navegador", ![p, q, z, y].some((x) => x.erros.length), JSON.stringify([p, q, z, y].map((x) => x.erros)));
}

async function chaves() {
  const p = await pagina(), d = p.locator("dialog[open]"), cdp = await p.context().newCDPSession(p); await cdp.send("WebAuthn.enable", { enableUI: false });
  const nova = () => cdp.send("WebAuthn.addVirtualAuthenticator", { options: VIRTUAL });
  const { authenticatorId } = await nova();
  await senha(p); await dentro(p); await p.goto(RAIZ + "#configuracoes/seguranca"); await p.getByRole("button", { name: "Criar chave de acesso" }).click();
  ok("cria a chave", await aviso(p, "Chave de acesso criada")); const li = p.locator("#chaves .itens li"); await li.waitFor(); await p.foto("chave"); ok("ela ganha um nome", /Chrome/.test(await li.innerText()), await li.innerText());
  await p.getByRole("button", { name: "Criar outra chave" }).click(); ok("a mesma não é criada duas vezes", await aviso(p, "já tem uma chave"));
  await li.getByRole("button", { name: /Mudar o nome/ }).click(); await d.getByLabel("Nome").fill("Meu Bitwarden"); await d.getByRole("button", { name: "Salvar" }).click(); ok("muda de nome", await visivel(li.getByText("Meu Bitwarden")));
  await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: false });
  await p.api("POST", "/sair"); await p.goto("about:blank"); await p.goto(RAIZ); const bt = p.getByRole("button", { name: "Entrar com chave de acesso" }); await bt.waitFor(); await p.foto("entrar"); ok("a tela de entrada oferece a chave", true);
  await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: true }); await bt.click(); ok("entra com um clique, sem senha", await dentro(p));
  const e = (await p.api("GET", "/seguranca"))[1]; ok("e fica registrado o uso", !!e.chaves[0].usada);
  ok("lê a caixa com a senha guardada", (await p.api("GET", "/pastas"))[0] === 200);
  const sair = async () => { await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: false }); await p.api("POST", "/sair"); await p.goto("about:blank"); await p.goto(RAIZ); await bt.waitFor(); await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: true }); };
  const app = (await p.api("POST", "/seguranca/app"))[1], at = await p.api("POST", "/seguranca/app/ativar", { ficha: app.ficha, codigo: codigo(app.segredo) }); await sair(); await clicar(bt); ok("com as duas etapas ativas, a chave vale pelas duas", at[0] === 200 && await dentro(p));
  await p.api("POST", "/seguranca/app/desativar"); const S1 = S0 + "-Nova1", troca = (await p.api("POST", "/perfil/senha", { atual: S0, nova: S1 }))[0]; await sair(); await clicar(bt); ok("depois de trocar a senha no Hmail, a chave continua entrando", troca === 200 && await dentro(p), troca); await p.api("POST", "/perfil/senha", { atual: S1, nova: S0 });
  await p.goto(RAIZ + "#configuracoes/seguranca"); await li.getByRole("button", { name: /Remover/ }).click(); await d.getByRole("button", { name: "Remover" }).click(); ok("remove", await aviso(p, "removida"));
  await sair(); await clicar(bt);
  ok("removida, ela não entra mais", /não está mais cadastrada/.test(await p.locator("[role=alert]").innerText())); ok("nenhum erro no navegador", !p.erros.length, p.erros.join());
}

async function aparencia() {
  const p = await pagina(); await senha(p, outra); await dentro(p); const pref = (await p.api("GET", "/eu"))[1].preferencias;
  await p.api("PUT", "/preferencias", { ...pref, tema: "escuro" }); await p.reload(); await p.locator(".lembrete").waitFor(); await p.waitForTimeout(500); await p.foto("lembrete-escuro"); await p.goto(RAIZ + "#configuracoes/seguranca"); await p.locator(".protecoes").waitFor(); await p.foto("aba-escuro");
  await p.api("PUT", "/preferencias", pref);
  const k = await pagina({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, ...(motor !== "firefox" && { isMobile: true, hasTouch: true }) }); await k.goto(RAIZ); await k.getByLabel("Usuário").waitFor(); await k.foto("cel-entrar"); await semSobra(k, "a entrada");
  await senha(k, outra); await k.locator(".lembrete").waitFor(); await k.waitForTimeout(500); await k.foto("cel-lembrete"); await semSobra(k, "o lembrete");
  await k.goto(RAIZ + "#configuracoes/seguranca"); await k.locator(".protecoes").waitFor(); await k.waitForTimeout(300); await k.foto("cel-aba"); await semSobra(k, "a aba");
  await k.locator(".protecao").first().getByRole("button", { name: "Ativar" }).click(); await k.locator(".qr").waitFor(); await k.waitForTimeout(300); await k.foto("cel-passo1"); if (motor !== "firefox") ok("no celular, dá para abrir direto no aplicativo", /^otpauth:/.test(await k.locator(".abrir-app").getAttribute("href")));
  await k.getByRole("button", { name: "Cancelar" }).click(); await k.goto(RAIZ + "#entrada"); await k.locator(".lembrete").getByRole("button", { name: "Agora não" }).click(); ok("“Agora não” fecha o lembrete", await aviso(k, "daqui a uma semana") && !(await k.locator(".lembrete").isVisible()));
  await k.reload(); await dentro(k).catch(() => {}); await k.waitForTimeout(600); ok("e ele não volta ao recarregar", !(await k.locator(".lembrete").isVisible()));
}
// A senha mudou fora do Hmail: rode "guardar", depois python3 teste/seguranca.py outra-senha, e então "mudou".
async function guardar() {
  const p = await pagina(), cdp = await p.context().newCDPSession(p); await cdp.send("WebAuthn.enable", { enableUI: false }); const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: VIRTUAL });
  await senha(p, outra); await dentro(p); await p.goto(RAIZ + "#configuracoes/seguranca"); await p.getByRole("button", { name: "Criar chave de acesso" }).click(); ok("cria", await aviso(p, "Chave de acesso criada"));
  writeFileSync(FOTOS + "/chave-virtual.json", JSON.stringify((await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials));
}
async function mudou() {
  const p = await pagina(), cdp = await p.context().newCDPSession(p); await cdp.send("WebAuthn.enable", { enableUI: false }); const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { ...VIRTUAL, automaticPresenceSimulation: false } });
  for (const credential of JSON.parse(readFileSync(FOTOS + "/chave-virtual.json"))) await cdp.send("WebAuthn.addCredential", { authenticatorId, credential });
  const bt = p.getByRole("button", { name: "Entrar com chave de acesso" }), liga = (enabled) => cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled });
  await p.goto(RAIZ); await bt.waitFor(); await liga(true); await clicar(bt); await p.waitForTimeout(1500); await p.foto("mudou"); ok("a senha mudou fora: explica o que fazer", /senha do seu e-mail mudou/.test(await p.locator("[role=alert]").innerText())); await p.foto("mudou");
  await p.getByLabel("Usuário").fill(outra); await p.getByLabel("Senha", { exact: true }).fill(S0 + "-Fora1"); await p.getByRole("button", { name: "Entrar", exact: true }).click(); ok("entra com a nova", await dentro(p));
  await liga(false); await p.api("POST", "/sair"); await p.goto("about:blank"); await p.goto(RAIZ); await bt.waitFor(); await liga(true); await clicar(bt); ok("e a chave volta a funcionar", await dentro(p));
}
// Com o autenticador pronto, a sugestão no campo do usuário pode responder antes do clique: vale do mesmo jeito.
const clicar = (bt) => bt.click({ timeout: 1500 }).catch(() => {});
const partes = { etapas, chaves, aparencia, guardar, mudou };
for (const n of (process.argv[3] ?? "etapas,chaves,aparencia").split(",")) if (!/chaves|guardar|mudou/.test(n) || motor === "chromium") try { await partes[n](); } catch (e) { ok(n + " até o fim", false, e.message.slice(0, 700)); }
await b.close(); console.log(`${rel.filter(Boolean).length}/${rel.length} ok`); process.exit(rel.every(Boolean) ? 0 : 1);
