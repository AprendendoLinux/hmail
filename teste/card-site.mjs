// Gera os cards do site (site/publico/img/card.jpg img/en/card.jpg e img/de/card.jpg) a partir de site/card/card.html. Rode em um contêiner com
// o Playwright, com a pasta do projeto montada: node teste/card-site.mjs PASTA_DO_PROJETO
import { chromium } from "playwright";
const raiz = process.argv[2];
const b = await chromium.launch();
for (const [lingua, saida] of [["pt", "card.jpg"], ["en", "en/card.jpg"], ["de", "de/card.jpg"]]) {
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await p.goto(`file://${raiz}/site/card/card.html#${lingua}`); await p.evaluate(() => document.fonts.ready); await p.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth)); await p.waitForTimeout(300);
  await p.screenshot({ path: `${raiz}/site/publico/img/${saida}`, type: "jpeg", quality: 90 }); await p.close();
}
await b.close();
