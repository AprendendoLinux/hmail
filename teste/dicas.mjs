// As dicas dos botões não podem fazer aparecer barra de rolagem: node teste/dicas.mjs MOTOR com [0,1,2,3]
// Passa o mouse em cada botão e mede a página. Os números escolhem o tamanho da tela; "sem" desliga o ajuste que traz a dica para dentro.
// Só imprime o que passou da borda. Usa ana.
import * as pw from "playwright";
const nav = process.argv[2], sem = process.argv[3] === "sem", SO = process.argv[4]; let vistas = 0, ruins = 0; const b = await pw[nav].launch();
for (const [w, h, z, tema] of [[1366,768,1],[1280,720,1],[1000,700,1],[1366,768,1.25]].filter((_, i) => !SO || SO.includes(i))) {
  const c = await b.newContext({ viewport: { width: Math.round(w / z), height: Math.round(h / z) }, deviceScaleFactor: z, locale: "pt-BR" }), p = await c.newPage();
  await p.goto(process.env.URL ?? "http://127.0.0.1:20000/");
  await p.fill("#usuario", "ana"); await p.fill("#senha", process.env.SENHA); await p.keyboard.press("Enter");
  if (!(await p.locator(".engrenagem").waitFor({ timeout: 8000 }).then(() => 1, () => 0))) { await c.close(); continue; } await p.waitForTimeout(900); if (sem) await p.addStyleTag({ content: "[data-dica] { --puxar: 0px !important; }" });
  const medir = () => p.evaluate(() => { const r = []; for (const x of document.querySelectorAll("*")) { const s = getComputedStyle(x), raiz = x === document.documentElement; if (!raiz && !/auto|scroll/.test(s.overflowX + s.overflowY)) continue; const a = x.scrollWidth - x.clientWidth, v = x.scrollHeight - x.clientHeight; if (a > 0 || v > 0) r.push((raiz ? "html" : x.className || x.tagName) + ` +${a}/${v}`); } return r; });
  for (const onde of ["", "#configuracoes"]) {
    if (onde) { await p.evaluate((o) => { location.hash = o; }, onde); await p.waitForTimeout(500); }
    await p.mouse.move(400, h / z - 5); await p.waitForTimeout(150); const base = await medir();
    for (const e of await p.locator("[data-dica]:visible, .conta:visible").all()) {
      const d = await e.getAttribute("data-dica").catch(() => null); try { await e.hover({ timeout: 600, force: true }); } catch { continue; } await p.waitForTimeout(40);
      const n = (await medir()).filter((x) => !base.includes(x)); vistas++; if (n.length) ruins++, console.log(`${w}x${h} z${z} ${onde || "caixa"} [${d}]`, n.join(" | "));
    }
  }
  await c.close();
}
await b.close(); console.log(`${vistas} dicas; passaram da borda: ${ruins}`); process.exit(ruins || !vistas ? 1 : 0);
