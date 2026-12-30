// Gera o card do site (site/publico/img/card.jpg) a partir de site/card/card.html. Rode em um contêiner com
// o Playwright, com a pasta do projeto montada: node teste/card-site.mjs PASTA_DO_PROJETO
import { chromium } from "playwright";
const raiz = process.argv[2];
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1200, height: 630 } });
await p.goto(`file://${raiz}/site/card/card.html`); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
await p.screenshot({ path: `${raiz}/site/publico/img/card.jpg`, type: "jpeg", quality: 90 });
await b.close();
