// O mural: lista, relato, formulário e a parte da equipe. Cada texto vem nas três línguas, nesta ordem: português, inglês, alemão.
(() => {
const LINGUA = { en: 1, de: 2 }[document.documentElement.lang] || 0, CURTA = ["pt", "en", "de"][LINGUA], LOCAL = ["pt-BR", "en-US", "de-DE"][LINGUA];
const t = (...x) => x[LINGUA];
const TIPOS = { problema: t("Problema", "Problem", "Problem"), ideia: t("Ideia", "Idea", "Idee"), melhoria: t("Melhoria", "Improvement", "Verbesserung") };
const SITUACOES = { recebido: t("Recebido", "Received", "Eingegangen"), analise: t("Em análise", "Under review", "In Prüfung"), planejado: t("Planejado", "Planned", "Geplant"), fazendo: t("Em andamento", "In progress", "In Arbeit"), pronto: t("Pronto", "Done", "Erledigt"), recusado: t("Não vamos fazer", "Won't do", "Wird nicht umgesetzt") };
const LINGUAS = { pt: "Português", en: "English", de: "Deutsch" };
const ERROS = {
  email: t("Confira o endereço de e-mail.", "Check the email address.", "Bitte prüfen Sie die E-Mail-Adresse."),
  nome: t("Escreva um nome com pelo menos 2 letras, sem e-mail.", "Enter a name with at least 2 letters, without an email address.", "Geben Sie einen Namen mit mindestens 2 Buchstaben ein, keine E-Mail-Adresse."),
  codigo: t("Código errado ou vencido. Confira ou peça outro.", "Wrong or expired code. Check it or ask for another one.", "Der Code ist falsch oder abgelaufen. Prüfen Sie ihn oder fordern Sie einen neuen an."),
  envio: t("Não conseguimos mandar o código. Tente de novo em alguns minutos.", "We couldn't send the code. Try again in a few minutes.", "Der Code konnte nicht gesendet werden. Versuchen Sie es in ein paar Minuten erneut."),
  demais: t("Foram muitos pedidos em pouco tempo. Tente de novo mais tarde.", "Too many requests in a short time. Try again later.", "Zu viele Anfragen in kurzer Zeit. Versuchen Sie es später erneut."),
  imagem: t("Uma das imagens não pôde ser lida. Use PNG ou JPEG.", "One of the images could not be read. Use PNG or JPEG.", "Eines der Bilder konnte nicht gelesen werden. Verwenden Sie PNG oder JPEG."),
  grande: t("As imagens passaram do tamanho permitido.", "The images are too large.", "Die Bilder sind zu groß."),
  bloqueado: t("Este e-mail não pode mais escrever no mural.", "This email can no longer write on the board.", "Mit dieser E-Mail-Adresse können Sie hier nicht mehr schreiben."),
  juntar: t("Escolha o número de outro relato que já está no mural.", "Choose the number of another post that is already on the board.", "Wählen Sie die Nummer eines anderen veröffentlichten Beitrags."),
  "nao-ha": t("Este relato não existe ou ainda não foi publicado.", "This post does not exist or has not been published yet.", "Diesen Beitrag gibt es nicht oder er ist noch nicht veröffentlicht."),
  invalido: t("Confira os campos e tente de novo.", "Check the fields and try again.", "Bitte prüfen Sie die Felder und versuchen Sie es erneut."),
  rede: t("Não foi possível falar com o mural. Tente de novo em instantes.", "Could not reach the board. Try again in a moment.", "Der Feedback-Bereich ist gerade nicht erreichbar. Versuchen Sie es gleich noch einmal."),
};
const CANCELAR = t("Cancelar", "Cancel", "Abbrechen"), ANONIMO = t("Anônimo", "Anonymous", "Anonym"), AGUARDE = t("Aguarde...", "Please wait...", "Bitte warten …");

const casa = document.getElementById("mural"), abre = document.querySelector(".mural-abre");
let eu = {}, filtro = { tipo: "", situacao: "", lingua: "", ordem: "", busca: "" }, rascunho = null, recado = "";

// h("p", { class: "x", onclick: f }, "texto", outro) monta um elemento. O que as pessoas escrevem entra sempre como texto, nunca como HTML.
function h(tag, a, ...fs) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(a || {})) if (v === undefined || v === null || v === false) continue; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k === "value" || k === "checked") e[k] = v; else e.setAttribute(k, v === true ? "" : v);
  e.append(...fs.flat(9).filter((f) => f !== undefined && f !== null && f !== false && f !== "")); return e;
}
async function api(metodo, rota, corpo) {
  let r;
  try { r = await fetch("/api/mural/" + rota, { method: metodo, headers: { "X-Mural": "1", ...(corpo && { "Content-Type": "application/json" }) }, body: corpo && JSON.stringify(corpo) }); } catch { throw Object.assign(new Error(ERROS.rede), { codigo: "rede" }); }
  const v = await r.json().catch(() => ({ erro: "rede" }));
  if (!r.ok) { if (v.erro === "entrar") eu = {}; throw Object.assign(new Error(ERROS[v.erro] || ERROS.rede), { codigo: v.erro }); }
  return v;
}
const dia = (s) => new Date(s).toLocaleDateString(LOCAL, { day: "numeric", month: "long", year: "numeric" });
const conta = (n, um, varios) => n === 1 ? um : varios.replace("{0}", n.toLocaleString(LOCAL));
const comentarios = (n) => conta(n, t("1 comentário", "1 comment", "1 Kommentar"), t("{0} comentários", "{0} comments", "{0} Kommentare"));
/** Texto de alguém: as quebras de linha ficam e os endereços viram links. */
function escrito(s) {
  return h("div", { class: "escrito" }, s.split("\n\n").map((p) => h("p", {}, p.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/).map((x, i) => i % 2 ? h("a", { href: x, target: "_blank", rel: "nofollow ugc noopener noreferrer" }, x) : x))));
}
function ocupar(b, sim) { if (sim) { b.dataset.diz = b.textContent; b.textContent = AGUARDE; } else if (b.dataset.diz) b.textContent = b.dataset.diz; b.disabled = sim; }
/** Roda f com o botão ocupado e mostra o erro em onde. */
async function tentar(b, onde, f) {
  onde.textContent = ""; ocupar(b, true);
  try { await f(); } catch (e) { onde.textContent = e.message; }
  ocupar(b, false);
}
const Erro = () => h("p", { class: "erro", role: "alert" });
function janela(titulo, ...corpo) {
  const d = h("dialog", { class: "janela", "aria-label": titulo }, h("h2", {}, titulo), corpo);
  d.addEventListener("close", () => d.remove()); document.body.append(d); d.showModal(); return d;
}
function confirmar(titulo, texto, botao, f, ...mais) {
  const erro = Erro(), ok = h("button", { class: "cheio", type: "submit" }, botao);
  const d = janela(titulo, h("form", { onsubmit: (e) => { e.preventDefault(); tentar(ok, erro, async () => { await f(new FormData(e.target)); d.close(); }); } }, h("p", {}, texto), mais, erro, h("p", { class: "acoes" }, ok, h("button", { class: "contorno", type: "button", onclick: () => d.close() }, CANCELAR))));
  return d;
}

// --- Quem está escrevendo -------------------------------------------------------
const pedirCodigo = (email) => api("POST", "codigo", { email, lingua: CURTA });
/** Garante um e-mail confirmado. Devolve false se a pessoa desistir. Com dados ({ nome, email }, já com o código pedido), a janela só pede o código. */
function identificar(dados) {
  if (eu.email) return Promise.resolve(true);
  return new Promise((resolve) => {
    let entrou = false, email = dados?.email || "", nome = dados?.nome || localStorage.getItem("mural.nome") || "";
    const lugar = h("div"), d = janela(t("Confirme o seu e-mail", "Confirm your email", "E-Mail-Adresse bestätigen"), lugar);
    d.addEventListener("close", () => resolve(entrou));
    const pedir = () => pedirCodigo(email);
    const primeiro = () => {
      const erro = Erro(), b = h("button", { class: "cheio" }, t("Receber o código", "Send me the code", "Code anfordern"));
      const n = h("input", { id: "m-nome", autocomplete: "name", required: true, minlength: 2, maxlength: 60, value: nome }), m = h("input", { id: "m-email", type: "email", autocomplete: "email", required: true, maxlength: 190, value: email });
      lugar.replaceChildren(h("form", { onsubmit: (e) => { e.preventDefault(); email = m.value.trim(); nome = n.value.trim(); tentar(b, erro, async () => { await pedir(); localStorage.setItem("mural.nome", nome); segundo(); }); } },
        h("p", {}, t("Mandamos um código para você. Só na primeira vez neste aparelho.", "We will send you a code. Only the first time on this device.", "Sie erhalten einen Code. Das ist auf diesem Gerät nur einmal nötig.")),
        h("label", { for: "m-nome" }, t("Nome, como vai aparecer", "Name, as it will appear", "Name, wie er angezeigt wird")), n, h("label", { for: "m-email" }, t("E-mail, que nunca aparece", "Email, never shown", "E-Mail-Adresse, wird nie angezeigt")), m,
        h("p", { class: "suave miudo" }, t("Usamos o e-mail só para confirmar que é você e avisar sobre os relatos de que participa. Dá para apagar os seus dados quando quiser.", "We use your email only to confirm it is you and to send updates on posts you take part in. You can delete your data at any time.", "Ihre E-Mail-Adresse dient nur der Bestätigung und für Nachrichten zu Beiträgen, an denen Sie beteiligt sind. Sie können Ihre Daten jederzeit löschen.")),
        erro, h("p", { class: "acoes" }, b, h("button", { type: "button", class: "contorno", onclick: () => d.close() }, CANCELAR))));
      (nome ? m : n).focus();
    };
    const segundo = () => {
      const erro = Erro(), b = h("button", { class: "cheio" }, t("Confirmar", "Confirm", "Bestätigen")), c = h("input", { id: "m-codigo", class: "codigo", inputmode: "numeric", autocomplete: "one-time-code", required: true, maxlength: 9, placeholder: "000 000" });
      const outro = h("button", { type: "button", class: "elo", onclick: () => tentar(outro, erro, async () => { await pedir(); erro.textContent = ""; c.value = ""; c.focus(); }) }, t("Mandar outro código", "Send another code", "Neuen Code senden"));
      lugar.replaceChildren(h("form", { onsubmit: (e) => { e.preventDefault(); tentar(b, erro, async () => { eu = await api("POST", "confirmar", { email, nome, codigo: c.value, lingua: CURTA }); entrou = true; d.close(); }); } },
        h("p", {}, t("Digite o código que mandamos para ", "Enter the code we sent to ", "Geben Sie den Code ein, den wir gesendet haben an "), h("strong", {}, email), "."), h("label", { for: "m-codigo" }, t("Código", "Code", "Code")), c,
        h("p", { class: "suave miudo" }, t("Não chegou? Olhe o spam. ", "Didn't arrive? Check your spam. ", "Nichts angekommen? Sehen Sie im Spam nach. "), outro), erro,
        h("p", { class: "acoes" }, b, h("button", { type: "button", class: "contorno", onclick: dados ? () => d.close() : primeiro }, t("Mudar o e-mail", "Change email", "Adresse ändern")))));
      c.focus();
    };
    if (dados) segundo(); else primeiro();
  });
}
function Conta() {
  if (!eu.email) return h("p", { class: "conta" }, h("button", { class: "elo", type: "button", onclick: async () => { if (await identificar()) rota(); } }, t("Já participei: entrar", "I've been here: sign in", "Ich war schon hier: anmelden")));
  return h("p", { class: "conta" }, t("Você está como ", "You are signed in as ", "Angemeldet als "), h("strong", {}, eu.nome), " (", eu.email, "). ",
    h("button", { class: "elo", type: "button", onclick: async () => { await api("POST", "sair").catch(() => {}); eu = {}; rota(); } }, t("Sair", "Sign out", "Abmelden")), " ",
    h("button", { class: "elo", type: "button", onclick: () => confirmar(t("Apagar os seus dados?", "Delete your data?", "Ihre Daten löschen?"), t("Seu e-mail, seus apoios e o que ainda espera aprovação são apagados. O que já foi publicado continua, sem o seu nome. Não dá para desfazer.", "Your email, your support and anything waiting for approval are deleted. What is already published stays, without your name. This cannot be undone.", "Ihre E-Mail-Adresse, Ihre Stimmen und alles, was noch auf Freigabe wartet, werden gelöscht. Veröffentlichtes bleibt ohne Ihren Namen bestehen. Das lässt sich nicht rückgängig machen."), t("Apagar meus dados", "Delete my data", "Meine Daten löschen"), async () => { await api("DELETE", "eu"); localStorage.removeItem("mural.nome"); eu = {}; location.hash = ""; rota(); }) }, t("Apagar meus dados", "Delete my data", "Meine Daten löschen")));
}

// --- Lista ----------------------------------------------------------------------
function Apoio(r) {
  const n = h("strong", {}, r.apoios.toLocaleString(LOCAL)), b = h("button", { type: "button", class: "apoio", "aria-pressed": String(r.apoiei), disabled: !r.publicado || !!r.juntoA });
  const mostrar = () => { n.textContent = r.apoios.toLocaleString(LOCAL); b.setAttribute("aria-pressed", String(r.apoiei)); b.setAttribute("aria-label", (r.tipo === "problema" ? t("Também acontece comigo", "This happens to me too", "Das passiert mir auch") : t("Também quero", "I want this too", "Das möchte ich auch")) + ": " + r.titulo + " (" + r.apoios + ")"); };
  b.append(n, h("span", {}, r.tipo === "problema" ? t("Comigo também", "Me too", "Bei mir auch") : t("Também quero", "I want this", "Will ich auch"))); mostrar();
  b.addEventListener("click", async () => { if (!await identificar()) return; b.disabled = true; try { Object.assign(r, await api(r.apoiei ? "DELETE" : "PUT", `relatos/${r.id}/apoio`)); mostrar(); } catch (e) { avisar(e.message); } b.disabled = false; });
  return b;
}
const Situacao = (r) => h("span", { class: "situacao s-" + r.situacao }, r.situacao === "pronto" && r.prontoEm ? t("Pronto na versão ", "Done in version ", "Erledigt in Version ") + r.prontoEm : SITUACOES[r.situacao]);
const Espera = () => h("span", { class: "situacao s-espera" }, t("Esperando aprovação", "Waiting for approval", "Wartet auf Freigabe"));
function avisar(s) { document.querySelector(".aviso")?.remove(); const a = h("p", { class: "aviso", role: "status" }, s); document.body.append(a); setTimeout(() => a.remove(), 6000); }

async function Lista(fila) {
  const lugar = h("ul", { class: "relatos" }), mais = h("button", { type: "button", class: "contorno" }, t("Mostrar mais", "Show more", "Mehr anzeigen")), erro = Erro(); let pagina = 1, vez = 0;
  const carregar = async (nova) => {
    if (nova) pagina = 1; const esta = ++vez; erro.textContent = "";
    try {
      const v = await api("GET", "relatos?" + new URLSearchParams({ ...(fila ? { fila: 1 } : filtro), pagina })); if (esta !== vez) return;
      const ls = v.relatos.map((r) => h("li", {}, Apoio(r), h("div", {}, h("h2", {}, h("a", { href: "#" + r.id }, r.titulo)), h("p", { class: "dados" }, h("span", { class: "tipo" }, TIPOS[r.tipo]), r.publicado ? Situacao(r) : Espera(), h("span", {}, (r.nome || ANONIMO) + ", " + dia(r.criado)), r.lingua !== CURTA && h("span", {}, LINGUAS[r.lingua]), r.comentarios > 0 && h("span", {}, comentarios(r.comentarios)), r.esperando > 0 && h("span", { class: "situacao s-espera" }, t("Comentário por aprovar", "Comment to approve", "Kommentar freizugeben"))))));
      if (nova) lugar.replaceChildren(); lugar.append(...ls); mais.hidden = !v.mais;
      if (!lugar.children.length) { const limpo = fila || Object.entries(filtro).every(([k, x]) => !x || k === "ordem"); lugar.append(h("li", { class: "vazio" }, fila ? t("Nada esperando aprovação.", "Nothing waiting for approval.", "Nichts wartet auf Freigabe.") : limpo ? t("Ainda não há relatos. Que tal mandar o primeiro?", "No posts yet. Why not send the first one?", "Noch keine Beiträge. Möchten Sie den ersten schreiben?") : t("Nada encontrado com esses filtros.", "Nothing found with these filters.", "Mit diesen Filtern wurde nichts gefunden."))); }
      const f = document.getElementById("m-fila"); if (f) { f.hidden = !v.fila; f.textContent = conta(v.fila || 0, t("1 item esperando aprovação", "1 item waiting for approval", "1 Eintrag wartet auf Freigabe"), t("{0} itens esperando aprovação", "{0} items waiting for approval", "{0} Einträge warten auf Freigabe")); }
    } catch (e) { if (esta === vez) erro.textContent = e.message; }
  };
  mais.hidden = true; mais.addEventListener("click", () => { pagina++; carregar(); });
  const escolher = (k, rotulo, ops) => h("label", {}, h("span", {}, rotulo), h("select", { onchange: (e) => { filtro[k] = e.target.value; carregar(true); } }, ops.map(([v, x]) => h("option", { value: v, selected: filtro[k] === v }, x))));
  let espera; const busca = h("input", { type: "search", value: filtro.busca, maxlength: 100, "aria-label": t("Pesquisar no mural", "Search the board", "Beiträge durchsuchen"), placeholder: t("Pesquisar", "Search", "Suchen"), oninput: () => { clearTimeout(espera); espera = setTimeout(() => { filtro.busca = busca.value.trim(); carregar(true); }, 300); } });
  const todos = t("Todos", "All", "Alle"), e = document.createDocumentFragment();
  e.append(h("p", { class: "acoes" }, h("a", { class: "cheio", href: "#novo" }, t("Escrever um relato", "Write a post", "Beitrag schreiben")), eu.equipe && !fila && h("a", { id: "m-fila", class: "contorno", href: "#fila", hidden: true }), fila && h("a", { class: "contorno", href: "#" }, t("Ver o mural todo", "See the whole board", "Alle Beiträge ansehen"))));
  if (fila) e.append(h("h2", { class: "fila-titulo" }, t("Esperando aprovação", "Waiting for approval", "Wartet auf Freigabe")));
  else e.append(h("div", { class: "filtros", role: "search" }, busca, escolher("tipo", t("Tipo", "Type", "Art"), [["", todos], ...Object.entries({ problema: t("Problemas", "Problems", "Probleme"), ideia: t("Ideias", "Ideas", "Ideen"), melhoria: t("Melhorias", "Improvements", "Verbesserungen") })]), escolher("situacao", t("Situação", "Status", "Status"), [["", todas()], ["abertos", t("Em aberto", "Open", "Offen")], ...Object.entries(SITUACOES)]), escolher("lingua", t("Idioma", "Language", "Sprache"), [["", todos], ...Object.entries(LINGUAS)]), escolher("ordem", t("Ordem", "Order", "Sortierung"), [["", t("Mais recentes", "Most recent", "Neueste")], ["apoios", t("Mais apoiados", "Most supported", "Meiste Stimmen")]])));
  e.append(erro, lugar, h("p", { class: "acoes mais" }, mais), Conta()); casa.replaceChildren(e); await carregar(true);
}
const todas = () => t("Todas", "All", "Alle");

// --- Escrever -------------------------------------------------------------------
/** Diminui a imagem no próprio navegador, para o envio ser leve. */
async function encolher(arq) {
  const m = await createImageBitmap(arq), k = Math.min(1, 2000 / Math.max(m.width, m.height)), c = h("canvas"); c.width = Math.max(1, Math.round(m.width * k)); c.height = Math.max(1, Math.round(m.height * k)); c.getContext("2d").drawImage(m, 0, 0, c.width, c.height); m.close();
  const virar = (tipo) => new Promise((ok) => c.toBlob(ok, tipo, .88)); let b = arq.type === "image/jpeg" ? await virar("image/jpeg") : await virar("image/png"); if (b.size > 2e6 && arq.type !== "image/jpeg") { const g = c.getContext("2d"); g.globalCompositeOperation = "destination-over"; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); b = await virar("image/jpeg"); } return b;
}
const base64 = (b) => new Promise((ok, nao) => { const l = new FileReader(); l.onload = () => ok(l.result.split(",")[1]); l.onerror = nao; l.readAsDataURL(b); });
function Novo() {
  rascunho ??= { tipo: "problema", titulo: "", texto: "", versao: "", imagens: [], nome: localStorage.getItem("mural.nome") || "", email: "" }; const q = rascunho;
  const erro = Erro(), b = h("button", { class: "cheio" }, t("Enviar", "Send", "Absenden")), fotos = h("ul", { class: "fotos" }), arq = h("input", { type: "file", id: "m-arq", accept: "image/png,image/jpeg,image/webp", multiple: true, class: "oculto" }), robo = h("input", { name: "site", tabindex: -1, autocomplete: "off" });
  const juntar = async (fs) => { erro.textContent = ""; for (const f of fs) { if (!f.type.startsWith("image/")) continue; if (q.imagens.length >= 4) { erro.textContent = t("São até 4 imagens por relato.", "Up to 4 images per post.", "Höchstens 4 Bilder pro Beitrag."); break; } try { q.imagens.push(await encolher(f)); } catch { erro.textContent = ERROS.imagem; } } mostrar(); };
  const mostrar = () => fotos.replaceChildren(...q.imagens.map((x, i) => { const u = URL.createObjectURL(x); return h("li", {}, h("img", { src: u, alt: t("Imagem ", "Image ", "Bild ") + (i + 1), onload: () => URL.revokeObjectURL(u) }), h("button", { type: "button", "aria-label": t("Tirar a imagem ", "Remove image ", "Bild entfernen: ") + (i + 1), onclick: () => { q.imagens.splice(i, 1); mostrar(); } }, "×")); }));
  arq.addEventListener("change", () => { juntar([...arq.files]); arq.value = ""; });
  const dica = h("p", { class: "suave miudo" }), dicas = { problema: t("Conte o que você fez, o que esperava e o que aconteceu.", "Tell us what you did, what you expected and what happened.", "Beschreiben Sie, was Sie getan haben, was Sie erwartet haben und was passiert ist."), ideia: t("Conte o que você gostaria de fazer e por que isso ajudaria.", "Tell us what you would like to do and why it would help.", "Beschreiben Sie, was Sie gern tun würden und warum das helfen würde."), melhoria: t("Conte o que já existe e como poderia ficar melhor.", "Tell us what already exists and how it could be better.", "Beschreiben Sie, was es schon gibt und wie es besser sein könnte.") };
  const texto = h("textarea", { id: "m-texto", required: true, minlength: 10, maxlength: 8000, rows: 9, value: q.texto, oninput: (e) => { q.texto = e.target.value; } }); dica.textContent = dicas[q.tipo];
  const f = h("form", { class: "novo", onsubmit: (e) => { e.preventDefault(); tentar(b, erro, async () => { if (!eu.email) { const nome = q.nome.trim(), email = q.email.trim(); if (nome.length < 2 || nome.includes("@")) throw new Error(ERROS.nome); await pedirCodigo(email); localStorage.setItem("mural.nome", nome); if (!await identificar({ nome, email })) return; } const r = await api("POST", "relatos", { tipo: q.tipo, titulo: q.titulo, texto: q.texto, versao: q.versao.trim().replace(/^v/i, ""), lingua: CURTA, site: robo.value, imagens: await Promise.all(q.imagens.map(base64)) }); rascunho = null; recado = r.publicado ? "" : "novo"; location.hash = r.id; }); } },
    eu.email ? h("p", { class: "quem" }, t("Quem está escrevendo: ", "Writing as: ", "Sie schreiben als: "), h("strong", {}, eu.nome), " (", eu.email, "). ", h("button", { type: "button", class: "elo", onclick: async () => { await api("POST", "sair").catch(() => {}); eu = {}; Novo(); } }, t("Não é você?", "Not you?", "Nicht Sie?")))
      : h("div", { class: "quem dupla" }, h("div", {}, h("label", { for: "r-nome" }, t("Seu nome", "Your name", "Ihr Name")), h("input", { id: "r-nome", autocomplete: "name", required: true, minlength: 2, maxlength: 60, value: q.nome, "aria-describedby": "r-dica", oninput: (e) => { q.nome = e.target.value; } })), h("div", {}, h("label", { for: "r-email" }, t("Seu e-mail", "Your email", "Ihre E-Mail-Adresse")), h("input", { id: "r-email", type: "email", autocomplete: "email", required: true, maxlength: 190, value: q.email, "aria-describedby": "r-dica", oninput: (e) => { q.email = e.target.value; } })),
        h("p", { class: "suave miudo", id: "r-dica" }, t("O nome aparece no relato; o e-mail, nunca. Ele serve para confirmar que é você, com um código, e para avisar quando houver resposta.", "Your name appears on the post; your email never does. We use it to confirm it is you, with a code, and to tell you when there is a reply.", "Ihr Name steht beim Beitrag, Ihre E-Mail-Adresse nie. Wir nutzen sie, um Sie mit einem Code zu bestätigen und Ihnen Antworten zu melden."))),
    h("fieldset", {}, h("legend", {}, t("O que você quer contar?", "What would you like to tell us?", "Worum geht es?")), Object.entries({ problema: t("Um problema", "A problem", "Ein Problem"), ideia: t("Uma ideia nova", "A new idea", "Eine neue Idee"), melhoria: t("Uma melhoria", "An improvement", "Eine Verbesserung") }).map(([v, x]) => h("label", {}, h("input", { type: "radio", name: "tipo", value: v, checked: q.tipo === v, onchange: () => { q.tipo = v; dica.textContent = dicas[v]; } }), x))),
    h("label", { for: "m-titulo" }, t("Título", "Title", "Titel")), h("input", { id: "m-titulo", required: true, minlength: 5, maxlength: 140, value: q.titulo, oninput: (e) => { q.titulo = e.target.value; } }),
    h("label", { for: "m-texto" }, t("Detalhes", "Details", "Einzelheiten")), dica, texto,
    h("label", { for: "m-versao" }, t("Versão do Hmail (opcional)", "Hmail version (optional)", "Hmail-Version (optional)")), h("p", { class: "suave miudo" }, t("Ela aparece no rodapé do webmail.", "It is shown at the bottom of the webmail.", "Sie steht unten im Webmail.")), h("input", { id: "m-versao", class: "curto", maxlength: 20, placeholder: "0.0.0", value: q.versao, oninput: (e) => { q.versao = e.target.value; } }),
    h("p", { class: "rotulo" }, t("Imagens (opcional)", "Images (optional)", "Bilder (optional)")), fotos, h("p", {}, arq, h("label", { for: "m-arq", class: "contorno" }, t("Escolher imagens", "Choose images", "Bilder auswählen"))),
    h("div", { class: "oculto", "aria-hidden": "true" }, h("label", {}, "Site", robo)),
    h("p", { class: "nota" }, t("O relato fica público depois de aprovado. Não escreva senhas nem endereços do seu servidor, e confira se as imagens não mostram e-mails de outras pessoas.", "Your post becomes public once approved. Do not write passwords or your server's addresses, and check that images do not show other people's emails.", "Ihr Beitrag wird nach der Freigabe öffentlich. Schreiben Sie keine Passwörter oder Adressen Ihres Servers, und achten Sie darauf, dass Bilder keine fremden E-Mails zeigen.")),
    erro, h("p", { class: "acoes" }, b, h("a", { class: "contorno", href: "#" }, CANCELAR)));
  f.addEventListener("paste", (e) => { const fs = [...e.clipboardData.files]; if (fs.length) { e.preventDefault(); juntar(fs); } }); f.addEventListener("dragover", (e) => e.preventDefault()); f.addEventListener("drop", (e) => { if (e.dataTransfer.files.length) { e.preventDefault(); juntar([...e.dataTransfer.files]); } });
  casa.replaceChildren(Voltar(), h("h2", { class: "titulo" }, t("Escrever um relato", "Write a post", "Beitrag schreiben")), f); mostrar();
}
const Voltar = () => h("p", {}, h("a", { href: "#" }, t("Voltar ao mural", "Back to the board", "Zurück zur Übersicht")));

// --- Um relato ------------------------------------------------------------------
async function Um(id) {
  const r = await api("GET", "relatos/" + id), de = (x) => [h("strong", {}, x.nome || ANONIMO), x.equipe && h("span", { class: "situacao s-equipe" }, t("Equipe do Hmail", "Hmail team", "Hmail-Team"))];
  const novo = recado === "novo"; recado = "";
  const erro = Erro(), b = h("button", { class: "cheio" }, t("Comentar", "Comment", "Kommentieren")), texto = h("textarea", { id: "m-coment", rows: 4, required: true, minlength: 2, maxlength: 4000 });
  casa.replaceChildren(...[Voltar(), novo && h("p", { class: "nota", role: "status" }, t("Recebemos o seu relato, obrigado! Ele aparece no mural assim que for aprovado, e você recebe um e-mail.", "We received your post, thank you! It appears on the board once approved, and you will get an email.", "Ihr Beitrag ist eingegangen, vielen Dank! Er erscheint nach der Freigabe, und Sie erhalten eine E-Mail.")),
    r.juntoA && h("p", { class: "nota" }, t("Este relato foi juntado a outro igual. ", "This post was merged into another one like it. ", "Dieser Beitrag wurde mit einem gleichen zusammengelegt. "), h("a", { href: "#" + r.juntoA }, t("Abrir o outro", "Open the other one", "Zum anderen Beitrag"))),
    h("article", { class: "um" }, Apoio(r), h("div", {}, h("h2", { class: "titulo" }, r.titulo), h("p", { class: "dados" }, h("span", { class: "tipo" }, TIPOS[r.tipo]), r.publicado ? Situacao(r) : Espera(), h("span", {}, de(r)), h("span", {}, dia(r.criado)), r.versao && h("span", {}, t("Versão ", "Version ", "Version ") + r.versao), h("span", {}, t("nº ", "No. ", "Nr. ") + r.id)), eu.equipe && r.email && h("p", { class: "suave miudo" }, r.email),
      h("div", { lang: r.lingua === "pt" ? "pt-BR" : r.lingua }, escrito(r.texto)),
      r.imagens && h("ul", { class: "fotos grandes" }, r.imagens.map((i, n) => h("li", {}, h("a", { href: "/api/mural/imagens/" + i.id, target: "_blank", rel: "noopener" }, h("img", { src: "/api/mural/imagens/" + i.id, width: i.largura, height: i.altura, loading: "lazy", alt: t("Imagem ", "Image ", "Bild ") + (n + 1) + t(" do relato", " of the post", " zum Beitrag") })), eu.equipe && h("button", { type: "button", "aria-label": t("Apagar a imagem ", "Delete image ", "Bild löschen: ") + (n + 1), onclick: () => confirmar(t("Apagar esta imagem?", "Delete this image?", "Dieses Bild löschen?"), t("Não dá para desfazer.", "This cannot be undone.", "Das lässt sich nicht rückgängig machen."), t("Apagar", "Delete", "Löschen"), async () => { await api("DELETE", "imagens/" + i.id); rota(); }) }, "×")))),
      eu.equipe && Equipe(r),
      (r.conversa || !r.juntoA) && h("h3", {}, t("Comentários", "Comments", "Kommentare")),
      r.conversa && h("ul", { class: "conversa" }, r.conversa.map((c) => h("li", { class: c.equipe ? "da-equipe" : undefined }, h("p", { class: "dados" }, h("span", {}, de(c)), h("span", {}, dia(c.criado)), !c.publicado && Espera()), eu.equipe && c.email && !c.equipe && h("p", { class: "suave miudo" }, c.email), escrito(c.texto), eu.equipe && h("p", { class: "acoes pequenas" }, !c.publicado && Fazer(t("Aprovar", "Approve", "Freigeben"), () => api("PATCH", "comentarios/" + c.id)), h("button", { type: "button", class: "elo perigo", onclick: () => apagar(t("Apagar este comentário?", "Delete this comment?", "Diesen Kommentar löschen?"), !c.equipe && c.email, (d) => api("DELETE", "comentarios/" + c.id, { bloquear: !!d.get("bloquear") })) }, t("Apagar", "Delete", "Löschen")))))),
      !r.juntoA && h("form", { class: "novo", onsubmit: async (e) => { e.preventDefault(); if (!await identificar()) return; tentar(b, erro, async () => { const v = await api("POST", `relatos/${r.id}/comentarios`, { texto: texto.value }); await rota(); avisar(v.publicado ? t("Comentário publicado.", "Comment published.", "Kommentar veröffentlicht.") : t("Recebemos o seu comentário. Ele aparece para todos depois de aprovado.", "We received your comment. Everyone will see it once approved.", "Ihr Kommentar ist eingegangen. Nach der Freigabe ist er für alle sichtbar.")); }); } }, h("label", { for: "m-coment" }, r.meu || eu.equipe ? t("Escreva um comentário", "Write a comment", "Kommentar schreiben") : t("Quer acrescentar algo?", "Want to add something?", "Möchten Sie etwas ergänzen?")), texto, erro, h("p", { class: "acoes" }, b)))), Conta()].filter(Boolean));
}

// --- Equipe ---------------------------------------------------------------------
function Fazer(diz, f) { const b = h("button", { type: "button", class: "contorno", onclick: async () => { ocupar(b, true); try { await f(); await rota(); } catch (e) { ocupar(b, false); avisar(e.message); } } }, diz); return b; }
function apagar(titulo, podeBloquear, f, ...mais) {
  confirmar(titulo, t("Some do mural na hora e não dá para desfazer.", "It disappears from the board right away and cannot be undone.", "Der Eintrag verschwindet sofort; das lässt sich nicht rückgängig machen."), t("Apagar", "Delete", "Löschen"), async (d) => { await f(d); if (mais.length) location.hash = ""; else rota(); }, ...mais, podeBloquear && h("label", { class: "marcar" }, h("input", { type: "checkbox", name: "bloquear" }), t("Bloquear quem escreveu (para spam)", "Block the author (for spam)", "Verfasser sperren (bei Spam)")));
}
function Equipe(r) {
  const erro = Erro(), b = h("button", { class: "cheio" }, r.publicado ? t("Salvar", "Save", "Speichern") : t("Aprovar e publicar", "Approve and publish", "Freigeben und veröffentlichen"));
  const s = h("select", { id: "m-sit" }, Object.entries(SITUACOES).map(([v, x]) => h("option", { value: v, selected: v === r.situacao }, x))), v = h("input", { id: "m-pronto", class: "curto", maxlength: 20, placeholder: "0.0.0", value: r.prontoEm || "" }), linhaV = h("p", {}, h("label", { for: "m-pronto" }, t("Pronto na versão", "Done in version", "Erledigt in Version")), v), ver = () => { linhaV.hidden = s.value !== "pronto"; }; s.addEventListener("change", ver); ver();
  const editar = () => { const ti = h("input", { id: "e-titulo", required: true, maxlength: 140, value: r.titulo }), te = h("textarea", { id: "e-texto", required: true, maxlength: 8000, rows: 10, value: r.texto }), tp = h("select", { id: "e-tipo" }, Object.entries(TIPOS).map(([k, x]) => h("option", { value: k, selected: k === r.tipo }, x))), li = h("select", { id: "e-lingua" }, Object.entries(LINGUAS).map(([k, x]) => h("option", { value: k, selected: k === r.lingua }, x))); confirmar(t("Editar o relato", "Edit the post", "Beitrag bearbeiten"), t("Use para tirar dados pessoais ou deixar o título mais claro.", "Use it to remove personal data or make the title clearer.", "Zum Entfernen persönlicher Daten oder für einen klareren Titel."), t("Salvar", "Save", "Speichern"), async () => { await api("PATCH", "relatos/" + r.id, { titulo: ti.value, texto: te.value, tipo: tp.value, lingua: li.value }); rota(); }, h("label", { for: "e-titulo" }, t("Título", "Title", "Titel")), ti, h("label", { for: "e-texto" }, t("Detalhes", "Details", "Einzelheiten")), te, h("label", { for: "e-tipo" }, t("Tipo", "Type", "Art")), tp, h("label", { for: "e-lingua" }, t("Idioma", "Language", "Sprache")), li); };
  const juntar = () => { const n = h("input", { id: "j-n", inputmode: "numeric", pattern: "[0-9]+", required: true, class: "curto" }); confirmar(t("Juntar a outro relato", "Merge into another post", "Mit einem Beitrag zusammenlegen"), t("Para repetidos: os apoios passam para o outro, e este sai da lista.", "For duplicates: support moves to the other one, and this one leaves the list.", "Für Doppeltes: Die Stimmen gehen zum anderen Beitrag, und dieser verschwindet aus der Liste."), t("Juntar", "Merge", "Zusammenlegen"), async () => { await api("POST", `relatos/${r.id}/juntar`, { a: Number(n.value) }); rota(); }, h("label", { for: "j-n" }, t("Número do outro relato", "Number of the other post", "Nummer des anderen Beitrags")), n); };
  return h("form", { class: "equipe", onsubmit: (e) => { e.preventDefault(); tentar(b, erro, async () => { const era = r.publicado; await api("PATCH", "relatos/" + r.id, { publicado: true, situacao: s.value, prontoEm: v.value }); await rota(); avisar(era ? t("Salvo.", "Saved.", "Gespeichert.") : t("Publicado no mural.", "Published on the board.", "Veröffentlicht.")); }); } }, h("h3", {}, t("Só a equipe vê esta parte", "Only the team sees this part", "Nur das Team sieht diesen Teil")), h("p", {}, h("label", { for: "m-sit" }, t("Situação", "Status", "Status")), s), linhaV, erro,
    h("p", { class: "acoes pequenas" }, b, h("button", { type: "button", class: "elo", onclick: editar }, t("Editar", "Edit", "Bearbeiten")), !r.juntoA && h("button", { type: "button", class: "elo", onclick: juntar }, t("Juntar a outro", "Merge", "Zusammenlegen")), r.publicado && h("button", { type: "button", class: "elo", onclick: () => confirmar(t("Tirar do mural?", "Take off the board?", "Beitrag verbergen?"), t("O relato volta a esperar aprovação. Nada é apagado.", "The post goes back to waiting for approval. Nothing is deleted.", "Der Beitrag wartet dann wieder auf Freigabe. Nichts wird gelöscht."), t("Tirar do mural", "Take off the board", "Verbergen"), async () => { await api("PATCH", "relatos/" + r.id, { publicado: false }); rota(); }) }, t("Tirar do mural", "Take off the board", "Verbergen")),
      h("button", { type: "button", class: "elo perigo", onclick: () => apagar(t("Apagar este relato?", "Delete this post?", "Diesen Beitrag löschen?"), !r.meu && r.email, (d) => api("DELETE", "relatos/" + r.id, { motivo: d.get("motivo") || "", bloquear: !!d.get("bloquear") }), h("label", { for: "a-motivo" }, t("Explicação para quem escreveu (opcional, vai por e-mail)", "Explanation to the author (optional, sent by email)", "Erklärung für den Verfasser (optional, per E-Mail)")), h("textarea", { id: "a-motivo", name: "motivo", rows: 3, maxlength: 3000 })) }, t("Apagar", "Delete", "Löschen"))));
}

async function Parar([relato, pessoa, chave]) {
  const erro = Erro(), b = h("button", { type: "button", class: "cheio", onclick: () => tentar(b, erro, async () => { await api("POST", "parar", { relato: Number(relato), pessoa: Number(pessoa), chave }); casa.replaceChildren(Voltar(), h("p", { class: "nota" }, t("Pronto. Você não recebe mais avisos deste relato.", "Done. You will no longer get updates on this post.", "Erledigt. Sie erhalten keine Nachrichten mehr zu diesem Beitrag."))); }) }, t("Parar de receber", "Stop updates", "Abbestellen"));
  casa.replaceChildren(Voltar(), h("p", {}, t("Não quer mais receber e-mails sobre este relato?", "Don't want emails about this post anymore?", "Möchten Sie keine E-Mails mehr zu diesem Beitrag erhalten?")), erro, h("p", { class: "acoes" }, b));
}

let antes;
async function rota() {
  const e = decodeURIComponent(location.hash.slice(1)), mudou = e !== antes; antes = e; abre.hidden = e !== "";
  try {
    if (/^\d+$/.test(e)) await Um(e); else if (e === "novo") Novo(); else if (e.startsWith("parar/")) await Parar(e.split("/").slice(1)); else if (e === "fila" && eu.equipe) await Lista(true); else if (e === "fila") { if (await identificar() && eu.equipe) return rota(); location.hash = ""; } else await Lista();
  } catch (x) { casa.replaceChildren(Voltar(), h("p", { class: "erro", role: "alert" }, x.message), x.codigo === "nao-ha" && !eu.email ? Conta() : ""); }
  if (mudou && e) { scrollTo(0, 0); const x = casa.querySelector("h2"); if (x) { x.tabIndex = -1; x.focus({ preventScroll: true }); } }
}
addEventListener("hashchange", rota);
api("GET", "eu").then((x) => { eu = x; }, () => {}).then(rota);
})();
