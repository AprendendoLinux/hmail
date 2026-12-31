// Encaminhamento pela interface: node teste/encaminhar.mjs [chromium|firefox|webkit]
// Antes: python3 teste/encaminhar.py preparar. O código é lido na caixa de igor, pelo próprio Hmail.
import * as pw from "playwright";
const motor = process.argv[2] ?? "chromium", FOTOS = process.env.FOTOS, RAIZ = "http://127.0.0.1:20000/", ABA = RAIZ + "#configuracoes/encaminhar", IGOR = "igor@empresa-a.test";
const rel = [], ok = (n, c, x = "") => { rel.push(!!c); console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${n} ${c ? "" : x}`); };
const b = await pw[motor].launch();
async function entrar(u, op = {}, antes) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", viewport: { width: 1366, height: 768 }, ...op }), p = await c.newPage(); p.setDefaultTimeout(10000); p.erros = []; if (antes) await p.addInitScript(antes);
  p.on("console", (m) => { if (m.type() === "error" && !/40[01349]|Content.Security.Policy/i.test(m.text())) p.erros.push(m.text()); }); p.on("pageerror", (e) => p.erros.push(e.message));
  p.foto = (n) => FOTOS && motor === "chromium" && p.screenshot({ path: `${FOTOS}/en-${n}.png` });
  p.api = (m, r, d) => p.evaluate(async ([m, r, d]) => { const x = await fetch("/api" + r, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: d && JSON.stringify(d) }); return x.json().catch(() => null); }, [m, r, d]);
  await p.goto(RAIZ); await p.locator("#usuario").fill(u); await p.locator("#senha").fill(process.env.SENHA); await p.keyboard.press("Enter"); await p.locator(".lateral").waitFor({ state: "attached" }); return p;
}
const visivel = (l) => l.waitFor().then(() => true, () => false), aviso = (p, t) => visivel(p.locator(".aviso-pe", { hasText: t }));
try {
  const p = await entrar("eva"), i = await entrar("igor"), d = p.locator("dialog[open]"), liga = p.getByRole("radio", { name: /Encaminhar uma cópia/ }), spam = p.getByRole("checkbox", { name: /marcadas como spam/ });
  await p.goto(ABA); await liga.waitFor(); ok("sem endereço, só dá para adicionar um", await liga.isDisabled() && await p.getByRole("radio", { name: "Desativar" }).isChecked() && await p.getByRole("button", { name: "Salvar alterações" }).isDisabled()); ok("a opção do spam vem marcada", await spam.isChecked()); await p.foto("vazio");
  let velha = true; await p.route("**/api/encaminhamento/enderecos", (r) => (velha ? ((velha = false), r.fulfill({ status: 403, headers: { "X-Confirmar": "1", "Content-Type": "application/json" }, body: '{"erro":"confirme que é você"}' })) : r.fallback()));
  await p.getByRole("button", { name: "Adicionar um endereço" }).click(); await d.getByLabel("Endereço de e-mail").fill(IGOR); await p.foto("adicionar"); await d.getByRole("button", { name: "Enviar código" }).click();
  await d.last().getByLabel("Sua senha atual").fill(process.env.SENHA); await p.foto("senha"); await d.last().getByRole("button", { name: "Continuar" }).click();
  const cod = p.getByLabel("Código de confirmação"); ok("pede a senha e depois o código", await visivel(cod)); await p.waitForTimeout(300); await p.foto("codigo");
  await cod.fill("0000 0001"); await p.getByRole("button", { name: "Confirmar", exact: true }).click(); ok("código errado é explicado", /errado/.test(await p.locator("[role=alert]").innerText()));
  await p.goto(RAIZ + "#entrada"); await p.goto(ABA); ok("sair e voltar não perde o pedido", await visivel(cod));
  let n; for (let k = 0; k < 40 && !n; k++) { n = (await i.api("GET", "/conversas?visao=entrada&q=&individual=1&fuso=UTC")).conversas?.map((c) => c.assunto.match(/Código do Hmail: (\d{4} \d{4})/)?.[1]).find(Boolean); if (!n) await i.waitForTimeout(500); }
  await i.goto(RAIZ + "#entrada"); await i.locator(".linha", { hasText: "Código do Hmail" }).first().click(); await i.waitForTimeout(900); await i.foto("carta");
  await cod.fill(n); await p.getByRole("button", { name: "Confirmar", exact: true }).click(); ok("o certo confirma e já escolhe o endereço", await aviso(p, "Endereço confirmado") && await liga.isChecked() && (await p.getByLabel("Endereço de encaminhamento", { exact: true }).inputValue()) === IGOR); await p.foto("confirmado");
  ok("nada é encaminhado antes de salvar", (await p.api("GET", "/encaminhamento")).atual === null);
  await p.evaluate(() => { location.hash = "#entrada"; }); ok("sair sem salvar pergunta", await visivel(d.getByText("Você mudou as configurações"))); await d.getByRole("button", { name: "Cancelar" }).click();
  await p.getByLabel("O que fazer com a cópia").selectOption("arquivar"); await p.getByRole("button", { name: "Salvar alterações" }).click(); const faixa = p.locator(".faixa-ferias", { hasText: IGOR }); ok("salva e avisa no alto da tela", await aviso(p, "preferências foram salvas") && await visivel(faixa) && /7 dias/.test(await faixa.innerText())); await p.waitForTimeout(300); await p.foto("faixa");
  let x = (await p.api("GET", "/encaminhamento")).atual; ok("como foi escolhido", x.para === IGOR && x.copia === "arquivar" && x.semSpam, JSON.stringify(x));
  await faixa.getByRole("link").click(); await spam.uncheck(); await p.getByRole("button", { name: "Salvar alterações" }).click(); await aviso(p, "preferências foram salvas"); await p.waitForTimeout(300); ok("desmarca a opção do spam", (await p.api("GET", "/encaminhamento")).atual.semSpam === false);
  await p.goto(ABA); await p.getByRole("button", { name: "criando um filtro!" }).click(); await p.locator(".painel-busca").getByLabel("Assunto").fill("nota"); await p.getByRole("button", { name: "Criar filtro" }).click(); await p.getByLabel("Encaminhar para", { exact: true }).check(); ok("o filtro oferece os endereços confirmados", (await p.getByLabel("Endereço para encaminhar").inputValue()) === IGOR); await p.foto("filtro"); await p.getByRole("button", { name: "Criar filtro" }).click(); ok("e é criado", await aviso(p, "Filtro criado"));
  await p.getByLabel("Endereço de encaminhamento", { exact: true }).selectOption("-" + IGOR); await d.getByRole("button", { name: "Remover" }).click(); ok("em uso num filtro, não remove", /filtros/.test(await p.locator("[role=alert]").innerText()));
  for (const f of await p.api("GET", "/filtros")) await p.api("DELETE", "/filtros/" + f.id);
  const c = await entrar("eva", { viewport: { width: 390, height: 844 }, hasTouch: true }, () => localStorage.setItem("hmail.tema", "escuro")); await c.goto(ABA); await c.getByLabel("Endereço de encaminhamento", { exact: true }).waitFor(); await c.waitForTimeout(300); await c.foto("celular"); ok("cabe no celular", await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".encaminhar *")].every((x) => x.getBoundingClientRect().right <= innerWidth + 1)));
  await p.getByLabel("Endereço de encaminhamento", { exact: true }).selectOption("-" + IGOR); await p.foto("remover"); await d.getByRole("button", { name: "Remover" }).click(); ok("remover desliga e tira o aviso", await aviso(p, "Endereço removido") && await faixa.waitFor({ state: "detached" }).then(() => true, () => false) && await liga.isDisabled());
  const e = await entrar("eva", { locale: "en-US" }); await e.route("**/api/encaminhamento", (r) => r.fulfill({ json: { atual: { para: IGOR, desde: new Date().toISOString(), copia: "manter", semSpam: true }, enderecos: [IGOR], pendente: "eu@fora.test", outros: ["outro@fora.test"], filtros: [], mandaEmails: true } })); await e.goto(ABA); ok("em inglês", await visivel(e.getByText("Don't forward messages marked as spam"))); await e.foto("ingles");
  ok("nenhum erro no navegador", ![p, i, c, e].some((x) => x.erros.length), JSON.stringify([p, i, c, e].map((x) => x.erros)));
} catch (e) { ok("até o fim", false, e.message.slice(0, 600)); }
await b.close(); console.log(`${rel.filter(Boolean).length}/${rel.length} ok`); process.exit(rel.every(Boolean) ? 0 : 1);
