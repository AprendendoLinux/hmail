// Junta as licenças do que vai dentro da interface: node licencas.mjs > dist/licencas.txt
import { existsSync, readdirSync, readFileSync } from "node:fs";
const trava = JSON.parse(readFileSync("package-lock.json", "utf8")).packages;
console.log("O Hmail usa as partes abaixo, feitas por outras pessoas. Cada uma segue a licença dela.\nHmail uses the parts below, made by others. Each one follows its own license.\n");
for (const [pasta, p] of Object.entries(trava).sort()) {
  if (!pasta || p.dev || !existsSync(pasta)) continue;
  const textos = readdirSync(pasta).filter((f) => /^(licen[sc]e|copying|notice)/i.test(f)).map((f) => readFileSync(`${pasta}/${f}`, "utf8").trim());
  console.log(`${"=".repeat(80)}\n${pasta.replace(/^.*node_modules\//, "")} ${p.version} (${p.license})\n${"=".repeat(80)}\n${textos.join("\n\n")}\n`);
}
