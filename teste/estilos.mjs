// Os estilos da agenda não podem mexer nas outras telas: mede os e-mails antes e depois de carregá-la.
// node teste/estilos.mjs [chromium|firefox|webkit]. Antes: python3 teste/anexos.py. Usa ana.
import * as pw from "playwright";
const motor = process.argv[2] ?? "chromium", FOTOS = process.env.FOTOS, RAIZ = "http://127.0.0.1:20000/"; let falhas = 0;
const ok = (n, c, x = "") => { if (!c) falhas++; console.log(`${c ? "  ok   " : "  FALHOU "}[${motor}] ${n} ${c ? "" : x}`); };
const b = await pw[motor].launch();
for (const [nome, op] of [["mesa", { viewport: { width: 1366, height: 768 } }], ["celular", { viewport: { width: 390, height: 844 } }]]) {
  const p = await (await b.newContext({ locale: "pt-BR", ...op })).newPage(); p.setDefaultTimeout(12000);
  await p.goto(RAIZ); await p.locator("#usuario").fill("ana"); await p.locator("#senha").fill(process.env.SENHA); await p.keyboard.press("Enter"); await p.locator(".linha").first().waitFor();
  /** O lugar e a cara de cada elemento da tela. */
  const medir = () => p.evaluate(() => [...document.querySelectorAll(".corpo .lateral *, .corpo main *, dialog *")].filter((e) => !e.closest(".trilho, time, .carregando")).map((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return `${e.tagName}.${typeof e.className === "string" ? e.className : e.className.baseVal} ${[r.x, r.y, r.width, r.height].map(Math.round)} ${s.color} ${s.backgroundColor} ${s.opacity} ${s.fontSize}`; }));
  const TELAS = [["a lista", "#busca/" + encodeURIComponent("tem:anexo"), ".linha.com-anexos"], ["contatos", "#contatos", "main button"], ["configurações", "#configuracoes/geral", ".config"], ["filtros", "#configuracoes/filtros", ".config"], ["uma conversa", "", ".mensagem-corpo"]];
  const ver = async () => { const r = []; for (const [n, h, espera] of TELAS) { if (h) await p.goto(RAIZ + h); else { await p.goto(RAIZ + TELAS[0][1]); await p.locator(".linha.com-anexos .linha-link").first().click({ position: { x: 150, y: 14 } }); } await p.locator(espera).first().waitFor(); await p.mouse.move(1, 1); await p.waitForTimeout(700); if (n === "a lista" && FOTOS && motor === "chromium") await p.screenshot({ path: `${FOTOS}/es-${nome}-${r.length}.png` }); r.push([n, await medir()]); } return r; };
  await ver(); // abre as mensagens uma vez, para nenhuma mudar de não lida para lida no meio
  let tirados = 0; await p.route(/assets\/.*\.css/, async (r) => { const x = await r.fetch(), c = await x.text(); if (!c.includes(".tela-agenda")) return r.fulfill({ response: x }); tirados++; return r.fulfill({ response: x, body: "" }); });
  await p.reload(); const antes = await ver(); ok(`${nome}: mediu sem os estilos da agenda`, tirados > 0); await p.unroute(/assets\/.*\.css/); await p.reload();
  await p.goto(RAIZ + "#agenda"); await p.locator(".tela-agenda").waitFor(); await p.goto(RAIZ + "#tarefas"); await p.locator(".quadro").waitFor();
  const depois = await ver();
  for (const [i, [n, a]] of antes.entries()) { const d = depois[i][1], x = a.findIndex((v, k) => v !== d[k]); ok(`${nome}: ${n} não muda depois da agenda (${a.length} elementos)`, a.length === d.length && x < 0, `${a.length}/${d.length}\n   ${a[x]}\n   ${d[x]}`); }
}
await b.close(); process.exit(falhas ? 1 : 0);
