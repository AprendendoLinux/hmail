// Miniaturas dos desenhos dos temas, depois de `python3 ferramentas/temas.py`. Precisa do Playwright (Chromium):
// node ferramentas/miniaturas.mjs interface/public/temas
import * as pw from "playwright";
import fs from "node:fs";
const pasta = process.argv[2], b = await pw.chromium.launch(), p = await b.newPage();
for (const f of fs.readdirSync(pasta).filter((x) => /^[a-z]+(-dia)?\.svg$/.test(x))) {
  const w = await p.evaluate(async (svg) => {
    const i = new Image(); i.src = "data:image/svg+xml;base64," + svg; await i.decode();
    const c = document.createElement("canvas"); c.width = 320; c.height = 200; const k = Math.max(320 / i.width, 200 / i.height), l = i.width * k, a = i.height * k;
    c.getContext("2d").drawImage(i, (320 - l) / 2, (200 - a) / 2, l, a); return c.toDataURL("image/webp", 0.76).split(",")[1];
  }, fs.readFileSync(`${pasta}/${f}`).toString("base64"));
  fs.writeFileSync(`${pasta}/${f.replace(".svg", "-mini.webp")}`, Buffer.from(w, "base64"));
}
await b.close();
