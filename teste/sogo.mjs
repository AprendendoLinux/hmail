// Trazer do SOGo pela interface: node teste/sogo.mjs [chromium|firefox|webkit]. Antes: python3 teste/sogo.py preparar.
// Termina como começou, porque desfaz o que trouxe.
import * as pw from "playwright";
const motor = process.argv[2] ?? "chromium", FOTOS = process.env.FOTOS, RAIZ = "http://127.0.0.1:20000/", ABA = RAIZ + "#configuracoes/filtros";
const rel = [], ok = (n, c, x = "") => { rel.push(!!c); console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${n} ${c ? "" : x}`); };
const b = await pw[motor].launch(), erros = [];
async function entrar(op = {}, tema) {
  const c = await b.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", viewport: { width: 1366, height: 900 }, ...op }), p = await c.newPage(); p.setDefaultTimeout(10000); if (tema) await p.addInitScript((t) => localStorage.setItem("hmail.tema", t), tema);
  p.on("console", (m) => { if (m.type() === "error" && !/40[01349]|Content.Security.Policy/i.test(m.text())) erros.push(m.text()); }); p.on("pageerror", (e) => erros.push(e.message));
  p.foto = (n) => FOTOS && motor === "chromium" && p.screenshot({ path: `${FOTOS}/so-${n}.png` });
  await p.goto(RAIZ); await p.locator("#usuario").fill("eva"); await p.locator("#senha").fill(process.env.SENHA); await p.keyboard.press("Enter"); await p.locator(".lateral").waitFor({ state: "attached" }); return p;
}
const visivel = (l) => l.waitFor().then(() => true, () => false), cabe = (p) => p.evaluate(() => [document.documentElement, document.querySelector(".ajustes-rolagem"), ...document.querySelectorAll("dialog[open], dialog[open] *")].every((e) => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === "inline"));
try {
  const p = await entrar(), d = p.locator("dialog[open]"), caixa = p.locator(".do-sogo"), filtros = p.locator(".filtros > ul > li");
  await p.goto(RAIZ + "#configuracoes/geral/ferias"); const elo = p.locator("#ferias, .ajustes").getByRole("link", { name: "Trazer para o Hmail" }).first(); ok("as férias do SOGo levam ao botão", await visivel(elo)); await elo.click();
  ok("e a janela já abre", await visivel(d.getByText("Trazer regras do SOGo")) && await p.evaluate(() => location.hash) === "#configuracoes/filtros"); const t = await d.innerText();
  ok("diz o que vem", /Vêm para o Hmail[\s\S]*assunto:promoção[\s\S]*Excluir[\s\S]*assunto:obra OR de:obras@fora.test[\s\S]*Obras[\s\S]*férias[\s\S]*Fora do escritório[\s\S]*igor@empresa-a.test[\s\S]*Mantém a cópia[\s\S]*Continuam no SOGo/.test(t), t);
  ok("e o que fica, com o motivo", /Continuam no SOGo[\s\S]*“Convite recusado”[\s\S]*critério[\s\S]*Comercial[\s\S]*critério/.test(t), t); await p.foto("janela");
  await d.getByRole("button", { name: "Cancelar" }).click(); ok("cancelar não traz nada", await filtros.count() === 0); await p.foto("caixa");
  await caixa.getByRole("button", { name: "Trazer para o Hmail" }).click(); await d.getByRole("button", { name: "Trazer", exact: true }).click();
  ok("traz e avisa", await visivel(p.locator(".aviso-pe", { hasText: "Regras trazidas" })) && await visivel(filtros.nth(1)) && await filtros.count() === 2); await p.waitForTimeout(400); await p.foto("depois"); ok("as duas que ficaram continuam à vista", /2 regras do SOGo[\s\S]*não consegue trazer[\s\S]*Você trouxe/.test(await caixa.innerText()), await caixa.innerText());
  ok("as faixas do alto são do Hmail", await visivel(p.locator(".faixa-ferias", { hasText: "igor@empresa-a.test" })) && await p.locator(".faixa-ferias").count() === 2, await p.locator(".faixa-ferias").allInnerTexts());
  await p.goto(RAIZ + "#configuracoes/geral/ferias"); ok("as férias podem ser editadas aqui", await visivel(p.getByRole("textbox", { name: "Assunto" })) && (await p.locator("#ferias").innerText().catch(() => "")).length >= 0 && await p.locator('input[value="Fora do escritório"]').count() === 1); await p.foto("ferias");
  await p.goto(ABA); await caixa.getByRole("button", { name: "Desfazer" }).click(); await p.foto("desfazer"); await d.getByRole("button", { name: "Desfazer" }).click();
  ok("desfazer devolve tudo", await visivel(p.locator(".aviso-pe", { hasText: "voltaram a valer" })) && await visivel(caixa.getByRole("button", { name: "Trazer para o Hmail" })) && await filtros.count() === 0 && /6 regras/.test(await caixa.innerText()), await caixa.innerText());
  for (const [l, botao] of [["en-US", "Bring into Hmail"], ["de-DE", "In Hmail übernehmen"]]) for (const [n, op, tema] of [["mesa", {}], ["celular", { viewport: { width: 360, height: 740 }, hasTouch: true, colorScheme: l === "de-DE" ? "dark" : "light" }, l === "de-DE" ? "escuro" : ""]]) {
    const q = await entrar({ locale: l, ...op }, tema); await q.goto(ABA); await q.getByRole("button", { name: botao }).click(); await q.waitForTimeout(300); const s = await q.locator("dialog[open]").innerText();
    ok(`${l}, ${n}: traduzida e sem sobrar na largura`, await cabe(q) && !/Mantém|Continuam|critério|Filtro com/.test(s), s); await q.foto(l.slice(0, 2) + "-" + n); await q.context().close();
  }
  ok("nenhum erro no navegador", !erros.length, erros.join("\n"));
} catch (e) { ok("até o fim", false, e.message.slice(0, 600)); }
await b.close(); console.log(`${rel.filter(Boolean).length}/${rel.length} ok`); process.exit(rel.every(Boolean) ? 0 : 1);
