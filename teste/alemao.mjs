// O Hmail em alemão fora da caixa da pessoa: painel do administrador, agendamento, convites e cartas.
// node teste/alemao.mjs [chromium|firefox|webkit] [painel,agendar,convite]. Usa bruno e dora, com o hmail-dev recém-iniciado (há limites por hora).
// Para o painel: docker exec hmail-dev /hmail esquecer-admins; reiniciar; e CODIGO=(o que aparece em docker logs hmail-dev).
import * as pw from "playwright";
const [nav = "chromium", quais = "painel,agendar,convite"] = process.argv.slice(2), FOTOS = process.env.FOTOS, RAIZ = "http://127.0.0.1:20000/", T = Date.now().toString(36), FORTE = "painel-de-teste-123";
let falhas = 0; const ok = (n, c, x = "") => { if (!c) falhas++; console.log(`${c ? "  ok   " : "  FALHOU "}${n} ${c ? "" : x}`); };
const b = await pw[nav].launch(), visivel = (l) => l.waitFor().then(() => true, () => false);
const sobrou = (p) => p.evaluate(() => {
  const r = [], ru = /(?<!\p{L}|\p{L}\.)(não|você|uma?|para|com|dos?|das?|caixa|mensage(m|ns)|conversas?|marcador(es)?|excluir|salvar|abrir|fechar|mostrar|enviar|escrever|assunto|senha|pesquisar?|configurações|configurar|ou|então|quando|mais|pasta|arquivar|lixeira|rascunhos?|enviados)(?!\p{L})/iu, igual = document.documentElement.lang === "de" ? /(?<!\p{L})(um|das|die|an|do)(?!\p{L})/giu : /$^/;
  const usuario = ".linha, [data-dados], .linha-link, .leitura h1, .mensagem-corpo, .de, .etq, .pasta .nome, .lista-contatos, .editor, .contatos li, .filtros li b, .versao, .rodape, footer, iframe, .caixa-voces, option[value^='pt'], .assinatura";
  const andar = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (andar.nextNode()) { const n = andar.currentNode; if (ru.test(n.data.replace(igual, "")) && !n.parentElement.closest(usuario + ", style, script")) r.push(n.data.trim()); }
  for (const e of document.querySelectorAll("[aria-label], [title], [placeholder]")) if (!e.closest(usuario)) for (const a of ["aria-label", "title", "placeholder"]) if (ru.test((e.getAttribute(a) ?? "").replace(igual, ""))) r.push(a + "=" + e.getAttribute(a));
  return [...new Set(r)];
});
const largo = (p) => p.evaluate(() => { const r = []; for (const e of document.querySelectorAll("button, a, label, th, h1, h2, h3, .aba, select")) { const c = e.getBoundingClientRect(); if (!c.width || !c.height || !e.innerText?.trim() || getComputedStyle(e).textOverflow === "ellipsis") continue; if (e.tagName === "BUTTON" && !/^\d+$/.test(e.innerText.trim()) && e.scrollWidth > e.clientWidth + 2) r.push("cortado: " + e.innerText.slice(0, 40)); if (c.right > innerWidth + 1 && !e.closest("[class*=rola], .abas, nav, .filtros-lista")) r.push("fora: " + e.innerText.slice(0, 40)); } if (document.documentElement.scrollWidth > innerWidth) r.push("a página rola para o lado"); return r; });
async function abrir(op = {}) {
  const c = await b.newContext({ locale: "de-DE", timezoneId: "Europe/Berlin", viewport: { width: 1366, height: 800 }, ...op }), p = await c.newPage(); p.setDefaultTimeout(12000); p.erros = [];
  p.on("console", (m) => { if (m.type() === "error" && !/40[01349]|Content.Security.Policy/i.test(m.text())) p.erros.push(m.text()); }); p.on("pageerror", (e) => p.erros.push(e.message));
  p.foto = (n, full) => FOTOS && nav === "chromium" && p.screenshot({ path: `${FOTOS}/de-${n}.png`, fullPage: !!full });
  p.api = (m, r, d) => p.evaluate(async ([m, r, d]) => { const x = await fetch("/api" + r, { method: m, headers: { "X-Hmail": "1", "Content-Type": "application/json" }, body: d && JSON.stringify(d) }); return x.json().catch(() => null); }, [m, r, d]);
  p.ver = async (onde) => { await p.waitForTimeout(400); const s = await sobrou(p), l = await largo(p); ok("nada em português: " + onde, !s.length, JSON.stringify(s).slice(0, 500)); ok("cabe: " + onde, !l.length, l.slice(0, 6).join(" | ")); await p.foto(onde.replace(/\W/g, "")); };
  return p;
}
async function entrar(u, op) { const p = await abrir(op); await p.goto(RAIZ); await p.locator("#usuario").fill(u); await p.locator("#senha").fill(process.env.SENHA); await p.keyboard.press("Enter"); await p.locator(".lateral").waitFor({ state: "attached" }); return p; }
/** A carta cujo assunto passa em re, com o texto dela. */
async function carta(p, re) {
  const olhar = async (c) => { for (const m of (await p.api("GET", "/conversas/" + c.id)).reverse()) if (re.test(m.assunto)) return { id: c.id, assunto: m.assunto, texto: await p.evaluate((h) => new DOMParser().parseFromString(h, "text/html").body.textContent.replace(/\s+/g, " "), (await p.api("GET", `/mensagens/${m.id}/corpo`)).html) }; };
  for (let i = 0; i < 25; i++) { await p.waitForTimeout(700); for (const c of (await p.api("GET", "/conversas?visao=todos")).conversas.slice(0, 6)) { const r = await olhar(c); if (r) return r; } }
  return { assunto: "", texto: "" };
}
const PT = /(?<!\p{L})(você|seu|sua|horário|código|para|com|convite|quando|onde|responder|segunda|terça|quarta|quinta|sexta|sábado|domingo)(?!\p{L})/iu;
const daCarta = (onde, c, re) => { ok(`${onde}: chegou em alemão`, re.test(c.assunto + " " + c.texto), (c.assunto + " | " + c.texto).slice(0, 400)); ok(`${onde}: nada em português`, !!c.texto && !PT.test(c.assunto + " " + c.texto), (c.assunto + " | " + c.texto).slice(0, 400)); };
const partes = {
  async painel() {
    const p = await abrir(); await p.goto(RAIZ + "admin"); await p.locator("h1, h2").first().waitFor();
    if (process.env.CODIGO) { await p.getByLabel("Code für den ersten Zugang").fill(process.env.CODIGO); await p.ver("painel-criar"); await p.getByLabel("Benutzername").fill("chefe"); await p.getByLabel(/^Passwort(?! wieder)/).first().fill(FORTE); await p.getByLabel("Passwort wiederholen").fill(FORTE); await p.getByRole("button", { name: "Anlegen und anmelden" }).click(); }
    else { await p.getByLabel("Benutzername").fill("chefe"); await p.getByLabel("Passwort", { exact: true }).fill(FORTE); await p.getByRole("button", { name: "Anmelden" }).click(); }
    await p.locator(".numeros").waitFor(); const abas = ["resumo", "dominios", "servidor", "mailcow", "seguranca", "contas", "admins", "perfil"]; for (const a of abas) { await p.goto(RAIZ + "admin#" + a); await p.ver("painel-" + a); }
    ok("rodapé em alemão", /Entwickelt von Henrique Fagundes/.test(await p.locator("footer.rodape").innerText())); await p.setViewportSize({ width: 360, height: 740 }); for (const a of abas) { await p.goto(RAIZ + "admin#" + a); await p.ver("painel-cel-" + a); } ok("painel sem erros", !p.erros.length, p.erros.join("|"));
  },
  async agendar() {
    const [p, q] = await Promise.all([entrar("bruno"), entrar("dora")]); const antes = (await p.api("GET", "/eu")).preferencias.idioma; await p.api("PUT", "/preferencias", { idioma: "de" }); await p.reload(); await p.locator(".lateral").waitFor({ state: "attached" });
    const titulo = "Beratung " + T, pg = await p.api("POST", "/agendamentos", { titulo, descricao: "Wir sprechen über Ihr Projekt.", local: "Gartenstraße 10", link: "", minutos: 30, folga: 0, antecedencia: 0, dias: 30, porDia: 0, fuso: "Europe/Berlin", ativa: true, semana: Array(7).fill([{ de: 540, ate: 720 }]) }); ok("cria a página", !!pg?.id, JSON.stringify(pg));
    try {
      await p.goto(RAIZ + "#agenda/semana"); const lat = p.locator(".paginas-agendamento"); await lat.getByText(titulo).waitFor(); await p.ver("agenda"); await lat.getByRole("button", { name: "Buchungsseite erstellen" }).click(); await p.locator("dialog[open]").waitFor(); await p.ver("editor-da-pagina"); await p.locator("dialog[open]").getByRole("button", { name: "Abbrechen" }).click();
      const marca = new URL(pg.endereco, RAIZ).pathname, v = await abrir(); await v.goto(RAIZ.slice(0, -1) + marca); await v.getByRole("heading", { name: titulo }).waitFor(); await v.ver("agendar"); const cel = await abrir({ viewport: { width: 360, height: 740 } }); await cel.goto(RAIZ.slice(0, -1) + marca); await cel.getByRole("heading", { name: titulo }).waitFor(); await cel.ver("agendar-cel");
      const dias = v.locator(".mesinho-grade button:enabled:not(.sel, .fora)"); if (!await dias.count()) await v.getByRole("button", { name: "Nächster Monat" }).click(); await dias.first().click(); await v.locator(".agendar-horas button").nth(1).click(); await v.getByLabel("Name").fill("Dora Besuch"); await v.getByLabel("E-Mail").fill("dora@empresa-a.test"); await v.ver("agendar-dados"); await v.getByRole("button", { name: "Weiter" }).click();
      const c = await carta(q, new RegExp("Code.*" + titulo + "|" + titulo + ".*Code")); daCarta("código", c, /Code/); await v.getByLabel("Code").fill(/\b\d{4} \d{4}\b/.exec(c.texto)?.[0] ?? ""); await v.ver("agendar-codigo"); await v.getByRole("button", { name: "Termin buchen" }).click(); ok("marca", await visivel(v.getByRole("heading", { name: "Termin gebucht" }))); await v.ver("agendar-marcado");
      daCarta("horário marcado, para quem marcou", await carta(q, new RegExp("gebucht.*" + titulo)), /gebucht/i); daCarta("e para quem tem a página", await carta(p, new RegExp(titulo)), /Buchung|gebucht/i);
      await v.getByRole("button", { name: "Termin absagen" }).click(); await v.ver("agendar-cancelar"); await v.locator("dialog[open]").getByRole("button", { name: "Termin absagen" }).click(); ok("cancela", await visivel(v.getByRole("heading", { name: "Termin abgesagt" }))); daCarta("cancelado", await carta(q, new RegExp("(abgesagt|Absage).*" + titulo, "i")), /abgesagt/i); ok("sem erros", ![p, q, v, cel].some((x) => x.erros.length), JSON.stringify([p, q, v, cel].map((x) => x.erros)));
    } finally { await p.api("DELETE", "/agendamentos/" + pg.id); await p.api("PUT", "/preferencias", { idioma: antes === "de" ? "pt-BR" : antes ?? "" }); }
  },
  async convite() {
    const [p, q] = await Promise.all([entrar("bruno"), entrar("dora")]); const antes = (await p.api("GET", "/eu")).preferencias.idioma; await p.api("PUT", "/preferencias", { idioma: "de" }); await p.reload(); await p.locator(".lateral").waitFor({ state: "attached" }); const titulo = "Werkstatt " + T, d = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
    const e = await p.api("POST", "/agenda/eventos?avisar=1&fuso=Europe/Berlin", { agenda: "personal", titulo, inicio: d + "T13:00:00Z", fim: d + "T14:00:00Z", fuso: "Europe/Berlin", local: "Gartenstraße 10", descricao: "Bitte Maße mitbringen.", lembretes: [], convidados: [{ nome: "Dora", email: "dora@empresa-a.test" }] }); ok("cria o evento", !!e && !e.erro, JSON.stringify(e));
    try {
      const c = await carta(q, new RegExp(titulo)); daCarta("convite", c, /Einladung/); ok("data à alemã", /\d{1,2}\. (Januar|Februar|März|Jan|Feb)/.test(c.assunto + c.texto), c.assunto);
      await q.goto(RAIZ + "#entrada/" + c.id); await q.goto(RAIZ + "#entrada"); await q.locator(".linha", { hasText: titulo }).first().click(); await q.locator(".mensagem-corpo").last().waitFor(); await q.waitForTimeout(1000); await q.ver("convite-aberto"); await q.getByRole("button", { name: /^(Ja|Zusagen)$/ }).first().click(); await q.waitForTimeout(2500); // entre contas do mesmo mailcow, quem escreve a carta da resposta é o SOGo
      await p.goto(RAIZ + "#agenda/lista"); await p.locator(".linha-ev", { hasText: titulo }).first().click(); await p.ver("evento"); ok("a resposta aparece no evento", /2 Ja/.test(await p.locator("body").innerText())); ok("sem erros", ![p, q].some((x) => x.erros.length), JSON.stringify([p, q].map((x) => x.erros)));
    } finally { const r = await p.api("GET", `/agenda/eventos?de=${d}&ate=${new Date(Date.parse(d) + 2 * 864e5).toISOString().slice(0, 10)}&fuso=Europe/Berlin&agenda=personal`); for (const x of r?.eventos ?? []) if (/^Werkstatt my/.test(x.titulo)) await p.api("DELETE", `/agenda/eventos/${x.agenda}/${x.id}?escopo=todas`); await p.api("PUT", "/preferencias", { idioma: antes === "de" ? "pt-BR" : antes ?? "" }); }
  },
};
for (const n of quais.split(",")) { console.log(n); try { await partes[n](); } catch (e) { ok("até o fim: " + n, false, e.message.slice(0, 500)); } }
console.log("falhas:", falhas); await b.close(); process.exit(falhas ? 1 : 0);
