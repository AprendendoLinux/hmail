// Painel do administrador, notificação e som: node teste/admin.mjs [chromium|firefox|webkit] [painel,celular,notificacao]
// Antes: docker exec hmail-dev /hmail esquecer-admins; abrir /admin; e CODIGO=(o que aparece em docker logs hmail-dev).
import * as pw from "playwright";
const motor = process.argv[2] ?? "chromium", FOTOS = process.env.FOTOS, U = Date.now().toString(36) + motor[0], FORTE = "painel-de-teste-123", RAIZ = "http://127.0.0.1:20000/";
const rel = [], ok = (n, c, x = "") => { rel.push([n, !!c]); console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${n} ${c ? "" : x}`); };
const b = await pw[motor].launch(motor === "firefox" ? { firefoxUserPrefs: { "fission.autostart": false, "dom.ipc.processCount": 1, "dom.ipc.processPrelaunch.enabled": false, "browser.tabs.remote.separatePrivilegedContentProcess": false } } : {});
async function pagina(op = {}, antes) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", viewport: { width: 1366, height: 768 }, ...op }), p = await c.newPage();
  if (antes) await p.addInitScript(antes);
  p.setDefaultTimeout(9000); p.erros = [];
  p.on("console", (m) => { if (m.type() === "error" && !/40[0139]|Content.Security.Policy/i.test(m.text())) p.erros.push(m.text()); }); p.on("pageerror", (e) => p.erros.push(e.message));
  p.foto = (n) => FOTOS && motor === "chromium" && p.screenshot({ path: `${FOTOS}/esc-${n}.png` });
  return p;
}
const aviso = (p, t) => p.locator(".aviso-pe", { hasText: t }).waitFor().then(() => true, () => false);

async function painel() {
  const p = await pagina(); await p.goto(RAIZ + "admin"); const d = p.locator("dialog"), ir = (t) => p.getByRole("link", { name: t, exact: true }).click();
  if (process.env.CODIGO) {
    await p.getByLabel("Código do primeiro acesso").waitFor(); await p.foto("adm-criar");
    await p.getByLabel("Código do primeiro acesso").fill("ERRA-DOOO-ERRA-DOOO"); await p.getByLabel("Usuário").fill("chefe"); await p.getByLabel(/^Senha/).fill(FORTE); await p.getByLabel("Repita a senha").fill(FORTE);
    await p.getByRole("button", { name: "Criar e entrar" }).click(); ok("código errado explica onde achar o certo", /registro/.test(await p.locator("[role=alert]").innerText()));
    await p.getByLabel("Código do primeiro acesso").fill(process.env.CODIGO); await p.getByRole("button", { name: "Criar e entrar" }).click();
  } else { await p.getByLabel("Usuário").fill("chefe"); await p.getByLabel("Senha", { exact: true }).fill(FORTE); await p.getByRole("button", { name: "Entrar" }).click(); }
  await p.locator(".numeros").waitFor(); await p.evaluate(() => fetch("/api/admin/ajustes", { method: "DELETE", headers: { "X-Hmail": "1" } })); await p.reload(); // sobra de um teste interrompido
  await p.locator(".numeros").waitFor(); await p.waitForFunction(() => document.querySelectorAll(".situacao.ok").length === 5); ok("visão geral com os cinco serviços respondendo", true); await p.foto("adm-resumo");

  await ir("Servidor de e-mail"); ok("o que veio do compose pode ser salvo sem mudar nada", await p.getByRole("button", { name: "Salvar", exact: true }).isEnabled());
  await ir("Visão geral"); await p.getByRole("button", { name: "Guardar no painel" }).click(); ok("e guardado com um clique", await aviso(p, "guardada") && await p.getByText("Configuração salva neste painel").isVisible());
  await ir("Domínios"); await p.getByRole("button", { name: "Adicionar domínio" }).click(); await p.foto("adm-dominio");
  await d.getByLabel("Domínio de e-mail").fill("empresa-b.test"); await d.getByLabel("Endereço do webmail").fill("https://webmail.empresa-a.test/"); await d.getByRole("button", { name: "Salvar", exact: true }).click();
  ok("endereço repetido é avisado sem perder o que foi digitado", /repetido/.test(await d.locator("[role=alert]").innerText()) && (await d.getByLabel("Domínio de e-mail").inputValue()) === "empresa-b.test");
  await d.getByLabel("Endereço do webmail").fill(`https://${U}.test/`); await d.getByLabel("Nome mostrado").fill("Cliente " + U); await d.getByRole("button", { name: "Salvar", exact: true }).click(); ok("domínio novo já vale", await aviso(p, "já está valendo")); await p.foto("adm-dominios");
  await p.getByRole("button", { name: `Editar ${U}.test` }).click(); await d.getByLabel("Nome mostrado").fill("Outro nome " + U); await d.getByRole("button", { name: "Salvar", exact: true }).click(); await p.locator(".itens li", { hasText: "Outro nome " + U }).waitFor(); ok("edita o nome", true);
  await p.getByRole("button", { name: `Remover ${U}.test` }).click(); await d.getByRole("button", { name: "Remover" }).click(); ok("remove", await aviso(p, "removido") && !(await p.locator(".itens li", { hasText: U }).count()));

  await ir("Servidor de e-mail"); await p.getByRole("button", { name: "Testar Mensagens (IMAP)" }).click(); await p.locator(".situacao.ok").waitFor(); ok("testa o IMAP", true);
  const antes = await p.getByLabel("Mensagens (IMAP)", { exact: true }).inputValue();
  await p.getByRole("textbox", { name: "Endereço do mailcow" }).fill("https://nao-existe.invalid/"); await p.getByRole("button", { name: "Preencher tudo" }).click();
  ok("preenche os quatro endereços", (await p.getByLabel("Contatos (CardDAV)", { exact: true }).inputValue()) === "https://nao-existe.invalid/SOGo/dav" && (await p.getByLabel("Filtros (Sieve)", { exact: true }).inputValue()) === "nao-existe.invalid:4190");
  await p.getByRole("button", { name: "Testar Mensagens (IMAP)" }).click(); await p.locator(".situacao.ruim").waitFor({ timeout: 15000 }); ok("erro explicado antes de salvar", /DNS/.test(await p.locator(".situacao.ruim").innerText())); await p.foto("adm-servidor");
  await p.getByRole("button", { name: "Descartar mudanças" }).click(); ok("descartar volta ao que era", (await p.getByLabel("Mensagens (IMAP)", { exact: true }).inputValue()) === antes);

  await ir("Senhas"); ok("a chave não aparece na tela", (await p.getByLabel("Chave da API").inputValue()) === "" && /Guardada/.test(await p.getByLabel("Chave da API").getAttribute("placeholder")));
  await p.getByRole("button", { name: "Testar Endereço do mailcow" }).click(); await p.locator(".situacao.ok", { hasText: "leitura e escrita" }).waitFor(); await p.foto("adm-mailcow");
  await p.getByRole("textbox", { name: "Endereço do mailcow" }).fill("https://outro.invalid"); await p.getByRole("button", { name: "Salvar", exact: true }).click(); await p.locator("[role=alert]").waitFor(); ok("mudar o endereço pede a chave de novo", /chave de novo/.test(await p.locator("[role=alert]").innerText()));

  await p.getByRole("button", { name: "Descartar mudanças" }).click(); const de = p.getByLabel("Remetente", { exact: true }), salvar = p.getByRole("button", { name: "Salvar remetente" });
  await de.fill("a@b"); await salvar.click(); await p.locator("[role=alert]", { hasText: "completo" }).waitFor(); ok("remetente incompleto é explicado", true);
  await de.fill(`noreply-${U}@mail.fora.test`); await p.getByLabel(/recuperação de senha do mailcow/).uncheck(); await salvar.click(); ok("salva o remetente", await aviso(p, "Remetente salvo") && await p.getByText("Ligado:").isVisible() && await p.getByText("não tem SPF").isVisible()); await p.foto("adm-remetente");
  await p.getByLabel(/recuperação de senha do mailcow/).check(); const previa = p.frameLocator(".previa-carta"); await previa.getByText("Criar senha nova").waitFor(); const fundo = () => previa.locator("body").evaluate((x) => getComputedStyle(x).backgroundColor);
  ok("a prévia começa no tema do painel", (await fundo()) === "rgb(246, 247, 252)" && await previa.locator("img").evaluate((x) => x.naturalWidth > 0)); await p.locator(".previa-carta").scrollIntoViewIfNeeded(); await p.waitForTimeout(400); await p.foto("adm-carta-clara");
  await p.getByLabel("Escuro").check(); for (let i = 0; i < 40 && (await fundo().catch(() => "")) !== "rgb(20, 21, 27)"; i++) await p.waitForTimeout(100); ok("e muda na hora para o escuro", (await fundo()) === "rgb(20, 21, 27)"); await p.foto("adm-carta-escura");
  await salvar.click(); await d.getByRole("button", { name: "Cancelar" }).click(); ok("avisa antes de trocar os textos do mailcow", !(await d.count())); await salvar.click(); await p.foto("adm-carta-aviso"); await d.getByRole("button", { name: "Substituir" }).click();
  ok("salva no mailcow", await aviso(p, "no mailcow")); await p.reload(); await p.getByLabel("Escuro").waitFor(); ok("a escolha continua depois de recarregar", await p.getByLabel("Escuro").isChecked() && await p.getByLabel(/identidade visual/).isChecked());
  await p.getByLabel("Mandar uma mensagem de teste para").fill("lia@empresa-a.test"); await p.route("**/api/admin/testar", async (r) => { await new Promise((ok) => setTimeout(ok, 700)); await r.continue(); }); await p.getByRole("button", { name: "Enviar teste" }).click();
  await p.getByText("Enviando para lia@empresa-a.test...").waitFor(); ok("enquanto envia, avisa e não deixa clicar de novo", await p.getByRole("button", { name: "Enviando..." }).isDisabled()); ok("e a linha do envio está à vista", await p.getByText("Enviando para").evaluate((x) => { const r = x.getBoundingClientRect(), c = document.elementFromPoint(r.x + 5, r.y + r.height / 2); return x === c || x.contains(c); })); await p.foto("adm-enviando"); await p.locator(".situacao.ok", { hasText: "enviada" }).waitFor(); ok("envia o teste, e o aviso de envio some", !(await p.getByText("Enviando para").count())); await p.unroute("**/api/admin/testar"); await p.foto("adm-enviado");
  await p.setExtraHTTPHeaders({ "X-Forwarded-For": "203.0.113.9, 162.158.1.1", "Cf-Ray": "x" }); await ir("Visão geral"); await p.getByText("não está vendo o endereço real").waitFor(); await p.getByRole("link", { name: "Resolver" }).click();
  await p.locator(".situacao.ruim", { hasText: "endereço de um proxy" }).waitFor(); ok("atrás do proxy, avisa que o endereço está errado", true); await p.foto("adm-seguranca-antes");
  await p.getByRole("button", { name: "Detectar" }).click(); await p.getByText("Encontrei").waitFor(); ok("Detectar preenche a rede e a Cloudflare", await p.getByLabel(/passa pela Cloudflare/).isChecked() && /\d+\/\d+/.test(await p.getByLabel("Redes confiáveis do servidor").inputValue()));
  await p.getByLabel("Erros para bloquear a conta").fill("5"); await p.getByRole("button", { name: "Salvar", exact: true }).click(); ok("salva", await aviso(p, "Segurança salva")); await p.locator(".situacao.ok", { hasText: "203.0.113.9" }).waitFor(); ok("e passa a ver o endereço de verdade", (await p.getByLabel("Erros para bloquear a conta").inputValue()) === "5"); await p.waitForTimeout(6500); await p.foto("adm-seguranca");
  await p.getByRole("button", { name: "Detectar" }).click(); await p.getByText("não falta nada").waitFor(); ok("de novo, não repete nada", await p.getByRole("button", { name: "Salvar", exact: true }).isDisabled());
  await p.getByLabel("Redes confiáveis do servidor").fill("0.0.0.0/0"); await p.getByRole("button", { name: "Salvar", exact: true }).click(); await p.locator("[role=alert]", { hasText: "grande demais" }).waitFor(); ok("rede da internet inteira é recusada", true); await p.getByRole("button", { name: "Descartar mudanças" }).click();
  await p.getByLabel(/Bloquear quem erra/).uncheck(); await p.getByText("sem parar").waitFor(); await p.foto("adm-seguranca-desligado"); await p.getByRole("button", { name: "Salvar", exact: true }).click(); await aviso(p, "Segurança salva"); await p.reload(); await p.getByLabel(/Bloquear quem erra/).waitFor(); ok("desligar o bloqueio fica guardado", !(await p.getByLabel(/Bloquear quem erra/).isChecked()));
  await p.setExtraHTTPHeaders({});
  await ir("Contas"); await p.locator(".itens li").first().waitFor(); await p.getByLabel("Procurar conta").fill("lia@"); ok("procura uma conta", (await p.locator(".itens li").count()) === 1); await p.getByLabel("Procurar conta").fill(""); await p.foto("adm-contas");
  // Antes, "python3 teste/seguranca.py ligar" ativa a verificação de nina.
  await p.getByLabel("Procurar conta").fill("nina@"); const nina = p.locator(".itens li"); await nina.getByText("verificação em duas etapas").waitFor(); await p.foto("adm-protegida"); await nina.getByRole("button", { name: /proteção extra/ }).click(); await p.foto("adm-tirar"); await d.getByRole("button", { name: "Tirar a proteção" }).click();
  ok("tira a proteção extra de quem perdeu o celular", await aviso(p, "volta a entrar só com a senha") && await nina.getByRole("button", { name: /proteção extra/ }).waitFor({ state: "detached" }).then(() => true, () => false)); await p.getByLabel("Procurar conta").fill("");
  await ir("Administradores"); await p.getByRole("button", { name: "Adicionar administrador" }).click(); await d.getByLabel("Usuário").fill("ajuda-" + U); await d.getByLabel(/^Senha/).fill(FORTE); await d.getByLabel("Repita a senha").fill(FORTE); await d.getByRole("button", { name: "Adicionar" }).click(); await p.locator(".itens li", { hasText: "ajuda-" + U }).waitFor(); await p.foto("adm-admins");
  await p.getByRole("button", { name: "Remover ajuda-" + U }).click(); await d.getByRole("button", { name: "Remover" }).click(); ok("adiciona e remove administrador", await aviso(p, "Administrador removido"));

  await ir("Visão geral"); await p.getByRole("button", { name: "Voltar à do docker-compose" }).click(); await d.getByRole("button", { name: "Voltar" }).click(); ok("volta à configuração do docker-compose", await aviso(p, "docker-compose"));
  await p.reload(); await p.locator(".numeros").waitFor(); ok("recarregar mantém a sessão", true);
  await p.getByRole("button", { name: "chefe" }).click(); await p.getByRole("menuitem", { name: "Sair" }).click(); await p.getByRole("button", { name: "Entrar" }).waitFor(); ok("sair volta para a entrada", true);
  ok("sem erros no console", !p.erros.length, p.erros); await p.context().close();
}

async function celular() {
  const p = await pagina({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: motor !== "firefox" }); await p.addInitScript(() => { if (window === top) localStorage.setItem("hmail.tema", "escuro"); });
  await p.goto(RAIZ + "admin"); await p.getByLabel("Usuário").fill("chefe"); await p.getByLabel("Senha", { exact: true }).fill(FORTE); await p.getByRole("button", { name: "Entrar" }).click(); await p.locator(".numeros").waitFor();
  let larga = "";
  for (const a of ["resumo", "dominios", "servidor", "mailcow", "seguranca", "contas", "admins"]) { await p.goto(RAIZ + "admin#" + a); await p.waitForTimeout(500); if (a === "mailcow") { await p.getByLabel(/recuperação de senha do mailcow/).check(); await p.locator(".previa-carta").scrollIntoViewIfNeeded(); await p.waitForTimeout(500); } await p.foto("adm-cel-" + a); if (!(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector(".painel").scrollWidth <= innerWidth))) larga += a + " "; }
  ok("as sete telas cabem no celular", !larga, larga); ok("sem erros no console (celular)", !p.erros.length, p.erros); await p.context().close();
}

// O navegador de teste não mostra notificações: aqui se guarda o que o Hmail pediu para mostrar e tocar.
async function notificacao() {
  const espiar = () => {
    window.vistas = []; window.notas = 0; window.foco = true; document.hasFocus = () => window.foco;
    window.Notification = class { static permission = "default"; static async requestPermission() { return (window.Notification.permission = "granted"); } constructor(t, o) { this.t = t; this.o = o; window.vistas.push(this); } close() {} };
    const criar = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function () { window.notas++; return criar.call(this); };
  };
  const p = await pagina({}, espiar); await p.goto(RAIZ); await p.getByLabel("Usuário").fill("lia"); await p.getByLabel("Senha", { exact: true }).fill(process.env.SENHA); await p.getByRole("button", { name: "Entrar" }).click(); await p.locator(".painel").waitFor();
  await p.evaluate(() => fetch("/api/preferencias", { method: "PUT", headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: JSON.stringify({ tema: "claro", agrupar: true }) }));
  await p.goto(RAIZ + "#configuracoes/geral"); await p.getByLabel(/Mostrar uma notificação/).check(); ok("ativar mostra uma de exemplo", (await p.evaluate(() => vistas.map((v) => v.t).join())) === "Notificações ativadas");
  await p.getByLabel(/^Tocar um som/).check(); await p.waitForFunction(() => notas === 2); ok("ligar o som toca uma vez", true); await p.getByRole("heading", { name: "Notificações na área de trabalho" }).scrollIntoViewIfNeeded(); await p.foto("avisos-config"); await p.getByRole("button", { name: "Salvar alterações" }).click(); await p.getByText("Suas preferências foram salvas.").waitFor(); ok("e a escolha fica guardada no navegador", await p.evaluate(() => /"som":true/.test(localStorage.getItem("hmail.avisos"))));
  await p.goto(RAIZ + "#entrada"); await p.waitForTimeout(2500);
  // Quem envia não precisa de outra página aberta: usa a API direto.
  const hugo = await pw.request.newContext({ baseURL: "http://127.0.0.1:20001", extraHTTPHeaders: { "X-Hmail": "1" } });
  const pedir = async (m, c, data) => { const r = await hugo[m]("/api" + c, { data }); if (!r.ok()) throw new Error(c + " " + r.status() + " " + (await r.text())); };
  await pedir("post", "/login", { usuario: "hugo", senha: process.env.SENHA }); await pedir("put", "/preferencias", { tema: "claro", agrupar: true, nome: "Hugo Lima" });
  const mandar = (assunto) => pedir("post", "/enviar", { para: [{ nome: "", email: "lia@empresa-a.test" }], cc: [], cco: [], assunto, html: "<p>Corpo da mensagem</p>", texto: "", anexos: [], referencias: [] });
  await mandar("Olhando " + U); await p.locator(".linha", { hasText: "Olhando " + U }).waitFor({ timeout: 25000 }); await p.waitForFunction(() => notas === 4);
  ok("com o Hmail à vista, aparece na lista sem recarregar e só toca", (await p.evaluate(() => vistas.length)) === 1);
  await p.evaluate(() => { foco = false; }); await mandar("Fora " + U); await p.waitForFunction(() => vistas.length === 2, null, { timeout: 25000 });
  const n = await p.evaluate(() => ({ t: vistas[1].t, c: vistas[1].o.body })); ok("em outra aba, notifica com remetente, assunto e prévia", n.t === "Hugo Lima" && n.c.includes("Fora " + U) && n.c.includes("Corpo da mensagem"), JSON.stringify(n));
  await p.evaluate(() => vistas[1].onclick()); await p.locator(".leitura-rolagem h1", { hasText: "Fora " + U }).waitFor(); ok("clicar abre a mensagem", true);
  ok("sem erros no console (notificação)", !p.erros.length, p.erros); await hugo.dispose(); await p.context().close();
}

const partes = { painel, celular, notificacao };
for (const n of (process.argv[3] || "painel,celular,notificacao").split(",")) try { await partes[n](); } catch (e) { ok(n + " até o fim", false, e.message.slice(0, 900)); }
await b.close();
console.log(`\n${rel.filter((r) => r[1]).length}/${rel.length} passaram em ${motor}`);
process.exit(rel.every((r) => r[1]) ? 0 : 1);
