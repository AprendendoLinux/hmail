// Feriados da agenda em cada idioma, contra datas conhecidas: node teste/feriados.mjs (Node 24 ou mais novo)
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { pathToFileURL } from "node:url"; import { execFileSync } from "node:child_process";
const QUER = {
  "pt-BR": ["Feriados no Brasil", { "2027-02-09": "Carnaval", "2027-03-26": "Sexta-feira Santa", "2027-09-07": "Independência", "2026-11-20": "Consciência Negra" }, ["2027-07-05", "2027-10-03"]],
  en: ["Holidays in the United States", { "2026-01-19": "Martin Luther King", "2026-05-25": "Memorial", "2027-05-31": "Memorial", "2027-02-15": "Presidents", "2027-09-06": "Labor", "2027-10-11": "Columbus", "2026-11-26": "Thanksgiving", "2027-11-25": "Thanksgiving", "2027-07-04": "Independence" }, ["2027-09-07", "2027-10-03", "2020-06-19"]],
  de: ["Feiertage in Deutschland", { "2027-10-03": "Einheit", "2027-03-29": "Ostermontag", "2027-05-06": "Himmelfahrt", "2027-05-17": "Pfingstmontag", "2026-12-26": "Weihnacht" }, ["2027-09-07", "2027-07-04"]],
};
if (process.argv[2]) {
  Object.defineProperty(globalThis, "navigator", { value: { language: process.argv[2], languages: [process.argv[2]] }, configurable: true }); globalThis.document = { documentElement: {} }; globalThis.localStorage = { getItem: () => null };
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "f")), s = new URL("../interface/src/", import.meta.url); fs.copyFileSync(new URL("idioma.ts", s), d + "/idioma.ts"); fs.writeFileSync(d + "/feriados.ts", fs.readFileSync(new URL("feriados.ts", s), "utf8").replaceAll('"./idioma"', '"./idioma.ts"'));
  const m = await import(pathToFileURL(d + "/feriados.ts")), [nome, sim, nao] = QUER[process.argv[2]], iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`, ver = (dia) => m.feriados(+dia.slice(0, 4)).find((f) => iso(f.dia) === dia)?.nome ?? "";
  const erros = [...(m.nomeDosFeriados() === nome ? [] : [m.nomeDosFeriados()]), ...Object.entries(sim).filter(([k, v]) => !ver(k).includes(v)).map(([k, v]) => `${k} ${v}: ${ver(k)}`), ...nao.filter((k) => ver(k)).map((k) => `${k} não é feriado: ${ver(k)}`)];
  console.log(erros.length ? "  FALHOU" : "  ok  ", process.argv[2], erros.join("; ")); process.exit(erros.length ? 1 : 0);
}
let mal = 0; for (const l of Object.keys(QUER)) try { process.stdout.write(execFileSync(process.execPath, ["--no-warnings", process.argv[1], l])); } catch (e) { mal++; process.stdout.write(e.stdout + String(e.stderr).slice(0, 400)); }
process.exit(mal ? 1 : 0);
