// A demonstração do site: faz, dentro do navegador, o papel do servidor do Hmail. Nada do que a pessoa escreve sai
// daqui. Os dados fictícios vêm de dados/*.json (teste/gravar_demonstracao.py); o que ela muda fica só nesta aba.
(() => {
  const VERSAO = "0.0.0"; // a montagem da imagem põe a do Hmail
  const GUARDA = "hmail-demo", IDIOMA = "hmail-idioma", DIA = 864e5;
  const guardado = (g, k) => { try { return g.getItem(k); } catch { return null; } };
  const gravar = (g, k, v) => { try { if (v === null) g.removeItem(k); else g.setItem(k, v); } catch { /* só não lembra */ } };
  const pedido = { pt: "pt", en: "en", de: "de" }[new URLSearchParams(location.search).get("l")];
  let S = JSON.parse(guardado(sessionStorage, GUARDA) || "null");
  if (S && pedido && pedido !== S.lingua) S = null; // entrou de novo, por outra língua
  const doNavegador = () => { for (const l of navigator.languages || []) { if (/^pt\b/i.test(l)) return "pt"; if (/^en\b/i.test(l)) return "en"; if (/^de\b/i.test(l)) return "de"; } return "en"; };
  const lingua = S?.lingua || pedido || { "pt-BR": "pt", en: "en", de: "de" }[guardado(localStorage, IDIOMA)] || doNavegador();
  // O idioma da entrada vale só no começo: daí em diante, manda o que a pessoa escolher nas Configurações.
  if (!S) gravar(localStorage, IDIOMA, lingua === "pt" ? "pt-BR" : lingua);
  if (pedido) history.replaceState(null, "", location.pathname + location.hash);
  const fala = (pt, en, de) => ({ en, de })[document.documentElement.lang] ?? pt;

  // ---- Os dados, trazidos para a semana de hoje ----
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const deIso = (s) => { const [a, m, d] = s.split("-").map(Number); return new Date(a, m - 1, d); };
  const mais = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
  const hora = (d) => d.toISOString().replace(/\.\d+Z$/, "Z");

  /** Os textos foram escritos para a semana de 4 de janeiro de 2027: "6 de janeiro" vira o dia certo, e os meses soltos acompanham. */
  const MESES = { pt: ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"],
    en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    de: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"] };
  function noMes(s, segunda) {
    const nomes = MESES[lingua], no = (n) => mais(segunda, Number(n) - 4), meio = mais(segunda, 3), F = "\u0001", soltos = [0, 1, 2, 11].map((i) => nomes[i]).join("|");
    const ordinal = (n) => n + (n > 10 && n < 14 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
    const troca = (x) => { const n = nomes[(meio.getMonth() + nomes.findIndex((k) => k.toLowerCase() === x.toLowerCase())) % 12]; return x[0] === x[0].toUpperCase() ? n[0].toUpperCase() + n.slice(1) : n.toLowerCase(); };
    // Os dias com data certa. O sinal F marca os meses que já estão certos.
    s = { en: () => s.replace(/the (\d+)th\b/g, (_, n) => "the " + ordinal(no(n).getDate())).replace(/January (\d+)/g, (_, n) => { const d = no(n); return `${nomes[d.getMonth()]} ${d.getDate()}${F}`; }),
      de: () => s.replace(/\bam (\d+)\.(?! Januar)/g, (_, n) => `am ${no(n).getDate()}.`).replace(/(\d+)\. Januar/g, (_, n) => { const d = no(n); return `${d.getDate()}. ${F}${nomes[d.getMonth()]}`; }),
      pt: () => s.replace(/dia (\d+)\b(?! de)/g, (_, n) => "dia " + no(n).getDate()).replace(/(\d+) de janeiro/g, (_, n) => { const d = no(n); return `${d.getDate()} de ${F}${nomes[d.getMonth()]}`; }) }[lingua]();
    s = lingua === "en" ? s.replace(new RegExp(`\\b(?:${soltos})\\b(?! \\d+${F})`, "gi"), troca) : s.replace(new RegExp(`(^|[^${F}\\p{L}])(${soltos})(?!\\p{L})`, "giu"), (_, a, x) => a + troca(x));
    return s.replaceAll(F, "").replaceAll("2026", String(new Date(meio.getFullYear(), meio.getMonth(), 0).getFullYear()));
  }

  async function comecar() {
    const r = await pedir(`/demo/dados/${lingua}.json`); if (!r.ok) throw new Error("dados");
    const d = await r.json(), agora = new Date(), segunda = mais(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()), -((agora.getDay() + 6) % 7));
    const semanas = Math.round((+segunda - +deIso(d.semana)) / DIA), texto = (s) => noMes(s, segunda), passou = Date.now() - Date.parse(d.gravado);
    const recente = (s) => s && hora(new Date(Date.parse(s) + passou));
    // Agenda e tarefas: o mesmo dia da semana e a mesma hora no relógio de quem visita, em qualquer fuso.
    const quando = (s) => {
      if (!s) return s; if (s.length === 10) return iso(mais(deIso(s), semanas));
      const b = new Date(Date.parse(s) - 3 * 36e5); return hora(mais(new Date(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate(), b.getUTCHours(), b.getUTCMinutes()), semanas));
    };
    const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return {
      lingua, seq: 1e6, eu: { ...d.eu, preferencias: { ...d.eu.preferencias, idioma: lingua === "pt" ? "pt-BR" : lingua }, lembrarProtecao: false, trocaSenha: false, recuperaSenha: false },
      pastas: d.pastas, agendas: d.agendas, contatos: d.contatos, filtros: [], pesquisas: [], outros: [],
      msgs: d.msgs.map((m) => ({ ...m, assunto: texto(m.assunto), previa: texto(m.previa), texto: texto(m.texto), html: texto(m.html), data: recente(m.data), respondida: d.msgs.some((x) => x.conversa === m.conversa && x.de.email === d.eu.email && m.de.email !== d.eu.email && x.data > m.data) })),
      eventos: d.eventos.map((e) => ({ ...e, titulo: texto(e.titulo), descricao: texto(e.descricao), inicio: quando(e.inicio), fim: quando(e.fim), fuso: e.fuso && fuso })),
      tarefas: d.tarefas.map((t) => ({ ...t, titulo: texto(t.titulo), notas: texto(t.notas), vence: quando(t.vence), prazo: quando(t.prazo), proximas: t.proximas?.map(quando), criada: recente(t.criada), desde: recente(t.desde), feitaEm: recente(t.feitaEm) })),
      notas: d.notas.notas.map((n) => ({ ...n, titulo: texto(n.titulo), texto: texto(n.texto), itens: n.itens.map((i) => ({ ...i, texto: texto(i.texto) })), criada: recente(n.criada), editada: recente(n.editada) })),
      marcadoresNotas: d.notas.marcadores,
    };
  }
  const pedir = window.fetch.bind(window);
  let pronto; const abrir = () => (pronto ??= S ? Promise.resolve() : comecar().then((x) => { S = x; salvar(); }, (e) => { pronto = undefined; throw e; }));
  const salvar = () => gravar(sessionStorage, GUARDA, JSON.stringify(S));
  const novoId = () => ++S.seq;

  // ---- Eventos do servidor para a tela ----
  const ouvintes = new Set();
  class Eventos extends EventTarget {
    constructor() { super(); this.readyState = 1; ouvintes.add(this); setTimeout(() => this.onopen?.(new Event("open"))); }
    close() { this.readyState = 2; ouvintes.delete(this); }
  }
  window.EventSource = Eventos;
  const avisar = (e, ms = 0) => setTimeout(() => ouvintes.forEach((o) => o.onmessage?.({ data: JSON.stringify(e) })), ms);

  // ---- Mensagens ----
  class Erro extends Error { constructor(status, texto) { super(texto); this.status = status; } }
  const naoDa = () => { throw new Erro(403, fala("Isto não funciona na demonstração.", "This doesn't work in the demo.", "Das funktioniert in der Demo nicht.")); };
  const sumiu = () => { throw new Erro(404, "não encontrado"); };
  const pasta = (papel) => S.pastas.find((p) => p.papel === papel), papelDe = (id) => S.pastas.find((p) => p.id === id)?.papel;
  const em = (m, papel) => m.pastas.some((p) => papelDe(p) === papel), fora = (m) => em(m, "lixeira") || em(m, "spam");
  const marca = (p) => ({ id: p.id, nome: p.nome, papel: p.papel, cor: p.cor }), etiquetas = (m) => m.pastas.flatMap((i) => S.pastas.filter((p) => p.id === i)).map(marca);
  const simples = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const nua = (html) => new DOMParser().parseFromString(html.replace(/<(br|\/div|\/p|\/li)\b[^>]*>/gi, "$&\n"), "text/html").body.textContent;
  const tudo = (m) => simples([m.assunto, m.de.nome, m.de.email, ...m.para.flatMap((p) => [p.nome, p.email]), m.texto || nua(m.html), ...m.nomes].join(" "));
  const mensagem = (m) => ({ id: m.id, assunto: m.assunto, de: m.de, para: m.para, cc: m.cc, data: m.data, lida: m.lida, estrela: m.estrela, importante: m.importante, anexos: m.partes.filter((p) => !p.embutida).length, nomes: m.nomes, previa: m.previa, etiquetas: etiquetas(m),
    ...(em(m, "rascunhos") && { rascunho: m.ref }), ...(m.quando && { programada: true, quando: m.quando }) });

  function conversa(ms, id) { // ms em ordem de data
    const u = ms.at(-1), quem = new Map(), rotulos = new Map();
    for (const m of ms) { if (!em(m, "rascunhos")) quem.set(m.de.email, { ...m.de, naoLida: !m.lida || !!quem.get(m.de.email)?.naoLida }); for (const e of etiquetas(m)) rotulos.set(e.id, e); }
    return { id, assunto: ms[0].assunto, previa: u.previa, data: u.data, naoLida: ms.some((m) => !m.lida), estrela: ms.some((m) => m.estrela), importante: ms.some((m) => m.importante), anexos: ms.some((m) => m.nomes.length),
      arquivos: ms.flatMap((m) => m.nomes.map((nome) => ({ mensagem: m.id, nome }))), rascunhos: ms.filter((m) => em(m, "rascunhos") && !m.quando).length, quantas: ms.length, participantes: [...quem.values()], para: u.para, etiquetas: [...rotulos.values()], ...(u.quando && { quando: u.quando }) };
  }
  const visiveis = (visao) => S.msgs.filter((m) => visao === "qualquer" || (visao === "lixeira" ? em(m, "lixeira") : visao === "spam" ? em(m, "spam") : !fora(m)));
  const NA_VISAO = { entrada: (m) => em(m, "entrada"), enviados: (m) => em(m, "enviados"), rascunhos: (m) => em(m, "rascunhos") && !m.quando, programados: (m) => !!m.quando, estrela: (m) => m.estrela, importante: (m) => m.importante };
  const naVisao = (visao) => (visao.startsWith("marcador:") ? (m) => m.pastas.includes(Number(visao.slice(9))) : NA_VISAO[visao] ?? (() => true));
  const ordem = (a, b) => Date.parse(a.data) - Date.parse(b.data);
  function grupos(visao, individual) { const r = new Map(); for (const m of visiveis(visao).sort(ordem)) { const k = individual ? m.id : m.conversa; r.set(k, [...(r.get(k) ?? []), m]); } return r; }
  const SECAO = { importantes: (c) => c.importante, "nao-lidas": (c) => c.naoLida, estrela: (c) => c.estrela, "importantes-nao-lidas": (c) => c.importante && c.naoLida };
  const naSecao = (s) => SECAO[s] ?? ((c) => s.startsWith("marcador:") && c.etiquetas.some((e) => e.id === Number(s.slice(9))));

  // A busca: os termos mais usados, nas três línguas.
  const LUGAR = { inbox: "entrada", entrada: "entrada", sent: "enviados", enviados: "enviados", draft: "rascunhos", drafts: "rascunhos", rascunho: "rascunhos", rascunhos: "rascunhos", scheduled: "programados", programados: "programados", trash: "lixeira", lixeira: "lixeira", spam: "spam", posteingang: "entrada", gesendet: "enviados", entwurfe: "rascunhos", geplant: "programados", papierkorb: "lixeira" };
  const TIPO = { pdf: "pdf", documento: "docx?|odt|txt", document: "docx?|odt|txt", planilha: "xlsx?|ods|csv", spreadsheet: "xlsx?|ods|csv", imagem: "jpe?g|png|gif|webp|svg", image: "jpe?g|png|gif|webp|svg", video: "mp4|mov|webm", apresentacao: "pptx?|odp", presentation: "pptx?|odp", dokument: "docx?|odt|txt", tabelle: "xlsx?|ods|csv", bild: "jpe?g|png|gif|webp|svg", prasentation: "pptx?|odp" };
  const separar = (q) => q.match(/-?(?:[\p{L}_]+:)?(?:\([^)]*\)|\{[^}]*\}|"[^"]*"|[^\s"(){}]+)/gu) ?? [];
  const limites = (v) => { v = v.replace(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, "$3-$2-$1"); const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(v); return m ? +new Date(m[1], m[2] - 1, m[3]) : NaN; };
  const tempo = (v) => { const m = /^(\d+)([dwmyhsatj])/.exec(v); return m ? Date.now() - m[1] * { h: 1 / 24, d: 1, w: 7, s: 7, m: 30, y: 365, a: 365, t: 1, j: 365 }[m[2]] * DIA : NaN; };
  function teste(t) {
    if (t[0] === "-" && t.length > 1) { const f = teste(t.slice(1)); return (m) => !f(m); }
    const [, op = "", bruto] = /^(?:([\p{L}_]+):)?([\s\S]*)$/u.exec(t), miolo = /^[({"]/.test(bruto) ? bruto.slice(1, -1) : bruto;
    if (/^[({]/.test(bruto)) { const fs = separar(miolo).filter((x) => !/^(OR|OU|ODER)$/.test(x)).map((x) => teste((op && op + ":") + x)); return bruto[0] === "{" || / (OR|OU|ODER) /.test(miolo) ? (m) => fs.some((f) => f(m)) : (m) => fs.every((f) => f(m)); }
    const v = simples(miolo), tem = (s) => simples(s).includes(v), eu = /^(mim|me|mir|mich)$/.test(v), gente = (ps) => ps.some((p) => (eu ? p.email === S.eu.email : tem(p.nome + " " + p.email)));
    switch (simples(op)) {
      case "": return (m) => tudo(m).includes(v);
      case "de": case "from": case "von": return (m) => gente([m.de]);
      case "para": case "to": case "an": case "cc": return (m) => gente([...m.para, ...m.cc]);
      case "assunto": case "subject": case "betreff": return (m) => tem(m.assunto);
      case "arquivo": case "filename": case "dateiname": return (m) => m.nomes.some(tem);
      case "tem": case "has": case "hat": return /^(anexos?|attachments?|anhang)$/.test(v) ? (m) => m.nomes.length > 0 : TIPO[v] ? (m) => m.nomes.some((n) => new RegExp(`\\.(${TIPO[v]})$`, "i").test(n)) : () => false;
      case "em": case "in": return /^(anywhere|qualquer-?lugar|uberall)$/.test(v) ? () => true : LUGAR[v] ? naVisao(LUGAR[v]) : (m) => etiquetas(m).some((e) => e.papel === "marcador" && simples(e.nome).replace(/[ /]/g, "-") === v.replace(/[ /]/g, "-"));
      case "marcador": case "label": return (m) => etiquetas(m).some((e) => e.papel === "marcador" && simples(e.nome).replace(/[ /]/g, "-") === v.replace(/[ /]/g, "-"));
      case "esta": case "is": case "ist": return { "nao-lida": (m) => !m.lida, unread: (m) => !m.lida, lida: (m) => m.lida, read: (m) => m.lida, "com-estrela": (m) => m.estrela, starred: (m) => m.estrela, importante: (m) => m.importante, important: (m) => m.importante, ungelesen: (m) => !m.lida, gelesen: (m) => m.lida, markiert: (m) => m.estrela, wichtig: (m) => m.importante }[v] ?? (() => false);
      case "depois": case "after": case "nach": return (m) => !(Date.parse(m.data) < limites(v));
      case "antes": case "before": case "vor": return (m) => !(Date.parse(m.data) >= limites(v));
      case "mais_novo_que": case "newer_than": case "neuer_als": return (m) => !(Date.parse(m.data) < tempo(v));
      case "mais_antigo_que": case "older_than": case "alter_als": return (m) => !(Date.parse(m.data) > tempo(v));
      case "maior": case "larger": case "großer": case "menor": case "smaller": case "kleiner": { const b = /^(\d+)([km]?)/.exec(v), n = b ? b[1] * { "": 1, k: 1024, m: 1048576 }[b[2]] : 0, t2 = (m) => 2000 + m.texto.length + m.partes.reduce((a, p) => a + p.tamanho * 1.37, 0); return /^(maior|larger|großer)$/.test(simples(op)) ? (m) => t2(m) > n : (m) => t2(m) < n; }
      default: return (m) => tudo(m).includes(simples(t));
    }
  }
  function buscar(q) { const ts = separar(q), fs = []; for (let i = 0; i < ts.length; i++) { if (ts[i] === "AND") continue; if (/^(OR|OU|ODER|\|)$/.test(ts[i]) && fs.length && ts[i + 1]) { const a = fs.pop(), b = teste(ts[++i]); fs.push((m) => a(m) || b(m)); } else fs.push(teste(ts[i])); } return (m) => fs.every((f) => f(m)); }

  function listar(p) {
    const q = (p.get("q") || "").trim(), descarte = /(?:^|\s)(?:em|in):(lixeira|trash|papierkorb|spam|anywhere|qualquer-?lugar|überall)(?!\p{L})/iu.test(q), visao = q && descarte ? "qualquer" : p.get("visao") || "todos";
    const individual = p.get("individual") === "1", vale = naVisao(visao), acha = q ? buscar(q) : () => true, por = Number(p.get("por")) || 50, pagina = Math.max(1, Number(p.get("pagina")) || 1);
    let r = [...grupos(visao, individual)].filter(([, ms]) => ms.some((m) => vale(m) && acha(m))).map(([id, ms]) => ({ ...conversa(ms, id), ...(individual && { respondida: ms[0].respondida, encaminhada: ms[0].encaminhada }) })).sort((a, b) => ordem(b, a));
    const s = p.get("secao"), nao = (p.get("fora") || "").split(",").filter(Boolean);
    if (s) r = r.filter(naSecao(s)); if (nao.length) r = r.filter((c) => !nao.some((x) => naSecao(x)(c)));
    return { conversas: r.slice((pagina - 1) * por, pagina * por), total: r.length, pagina, parcial: false };
  }
  const contarPastas = (individual) => S.pastas.map((p) => {
    const g = [...grupos({ lixeira: "lixeira", spam: "spam", posteingang: "entrada", gesendet: "enviados", entwurfe: "rascunhos", geplant: "programados", papierkorb: "lixeira" }[p.papel] ?? "todos", individual).values()].filter((ms) => ms.some((m) => m.pastas.includes(p.id) && !(p.papel === "rascunhos" && m.quando)));
    return { ...p, naoLidas: g.filter((ms) => ms.some((m) => !m.lida && m.pastas.includes(p.id))).length, total: g.length };
  });

  function agir({ conversas, individual, acao, visao, marcador }) {
    const alvos = visiveis(visao === "lixeira" || visao === "spam" ? visao : "todos").filter((m) => conversas.includes(individual ? m.id : m.conversa)).sort(ordem), id = Number(marcador);
    const ultimas = () => [...new Map(alvos.filter((m) => !em(m, "enviados") || !alvos.some((x) => x.conversa === m.conversa && !em(x, "enviados"))).map((m) => [m.conversa, m])).values()];
    const antes = alvos.map((m) => ({ id: m.id, pastas: [...m.pastas] })), tirar = (m, f) => { m.pastas = m.pastas.filter((p) => !f(p)); if (!m.pastas.length) m.pastas = [pasta("arquivo").id]; };
    const por = (m, p) => { m.pastas = [...new Set([...m.pastas.filter((x) => papelDe(x) !== "arquivo"), p])]; }, E = pasta("entrada").id;
    switch (acao) {
      case "lida": alvos.forEach((m) => { m.lida = true; }); return null;
      case "nao-lida": ultimas().forEach((m) => { m.lida = false; }); return null;
      case "estrela": ultimas().forEach((m) => { m.estrela = true; }); return null;
      case "sem-estrela": alvos.forEach((m) => { m.estrela = false; }); return null;
      case "arquivar": alvos.forEach((m) => tirar(m, (p) => p === E)); break;
      case "marcar": alvos.forEach((m) => por(m, id)); break;
      case "desmarcar": alvos.forEach((m) => tirar(m, (p) => p === id)); break;
      case "lixeira": alvos.forEach((m) => { m.pastas = [pasta("lixeira").id]; }); break;
      case "spam": alvos.filter((m) => !em(m, "enviados") && !em(m, "rascunhos")).forEach((m) => { m.pastas = [pasta("spam").id]; }); break;
      case "entrada": case "nao-spam": alvos.forEach((m) => { if (fora(m)) m.pastas = [E]; else if (!em(m, "enviados") && !em(m, "rascunhos")) por(m, E); }); break;
      case "mover": alvos.forEach((m) => { const daqui = visao.startsWith("marcador:") ? Number(visao.slice(9)) : E; if (fora(m)) m.pastas = []; m.pastas = m.pastas.filter((p) => p !== daqui); por(m, id || E); }); break;
      case "definitivo": S.msgs = S.msgs.filter((m) => !alvos.includes(m)); return null;
      default: throw new Erro(400, "ação desconhecida");
    }
    return antes;
  }

  // ---- Escrever ----
  const blobs = new Map(); // anexos que a pessoa pôs: só nesta página aberta
  const resumo = (s) => s.replace(/\s+/g, " ").trim().slice(0, 300);
  function gravarMensagem(c, papel) {
    let m = c.ref && S.msgs.find((x) => x.ref === c.ref);
    const origem = S.msgs.find((x) => x.id === c.origem), segue = c.respostaA && origem;
    if (!m) { const id = novoId(); m = { id, conversa: segue ? origem.conversa : id, ref: "r" + id, messageId: `demo.${id}@atelie.test`, lida: true, estrela: false, importante: false, html: "", texto: "" }; S.msgs.push(m); }
    const texto = c.simples ? c.texto : nua(c.html.replace(/<(div|blockquote)[^>]*class="[^"]*(hmail|gmail)_(quote|signature)[\s\S]*$/, ""));
    Object.assign(m, { assunto: c.assunto, de: { nome: S.eu.preferencias.nome, email: S.eu.email }, para: c.para.length ? c.para : [...c.cc, ...c.cco], cc: c.cc, data: hora(new Date()), html: c.simples ? "" : c.html, texto: c.simples ? c.texto : "", previa: resumo(texto), nomes: c.anexos.map((a) => a.nome),
      partes: c.anexos.map((a, i) => ({ n: i + 1, nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, embutida: false, anexo: a.id })), pastas: [pasta(papel).id], comp: c, quando: undefined });
    return m;
  }
  const semMim = (ps, ...ja) => ps.filter((p, i) => p.email !== S.eu.email && !ja.flat().some((x) => x.email === p.email) && ps.findIndex((x) => x.email === p.email) === i);
  const comecaCom = (s, p) => (new RegExp(`^(${p === "Re: " ? "re|res" : "fwd|fw|enc"}):`, "i").test(s) ? s : p + s);
  function compor({ modo, mensagem: id }) {
    const m = S.msgs.find((x) => x.id === id) ?? sumiu();
    if (modo === "rascunho") return { ...m.comp, ref: m.ref, id: m.messageId, cids: {} };
    const r = { ref: "", id: "", de: "", para: [], cc: [], cco: [], assunto: m.assunto, html: "", texto: "", simples: false, anexos: [], respostaA: "", referencias: [m.messageId], encaminha: "", origem: id, cids: {} };
    if (modo === "encaminhar") return { ...r, assunto: comecaCom(m.assunto, "Fwd: "), encaminha: m.messageId, anexos: m.partes.map((p) => ({ id: p.anexo ?? `m${m.id}-${p.n}`, nome: p.nome, tipo: p.tipo, tamanho: p.tamanho })) };
    r.assunto = comecaCom(m.assunto, "Re: "); r.respostaA = m.messageId; r.para = semMim([m.de]); if (!r.para.length) r.para = semMim(m.para); if (!r.para.length) r.para = [m.de];
    if (modo === "responder-todos") { r.para = [...r.para, ...semMim(m.para, r.para)]; r.cc = semMim(m.cc, r.para); }
    return r;
  }
  function enviar(c) {
    const m = gravarMensagem(c, "enviados"), para = [...c.para, ...c.cc, ...c.cco], envio = "e" + m.id, s = S.eu.preferencias.desfazer;
    if (!para.length) throw new Erro(400, fala("Escolha pelo menos um destinatário.", "Choose at least one recipient.", "Wählen Sie mindestens einen Empfänger aus."));
    if (S.eu.preferencias.guardarContatos) for (const p of para) if (![...S.contatos.flatMap((x) => x.emails), ...S.outros.map((x) => x.email), S.eu.email].includes(p.email)) S.outros.push({ nome: p.nome, email: p.email });
    if (para.some((p) => p.email === S.eu.email)) { m.pastas.push(pasta("entrada").id); m.lida = false; }
    const o = S.msgs.find((x) => x.id === c.origem); sinal = c.encaminha ? "encaminhada" : c.respostaA && "respondida"; if (o && sinal && !o[sinal]) { o[sinal] = true; m.marcou = sinal; }
    avisar({ tipo: "enviada", envio }, s * 1000 + 200);
    return { envio, ref: m.ref, id: m.messageId, segundos: s };
  }
  const original = (m) => { const quem = (p) => (p.nome ? `${p.nome} <${p.email}>` : p.email), d = new Date(m.data), de = quem(m.de), para = m.para.map(quem).join(", ");
    return { id: `<${m.messageId}>`, data: m.data, demora: null, de, para, assunto: m.assunto, spf: { resultado: "", com: "" }, dkim: { resultado: "", com: "" }, dmarc: { resultado: "", com: "" },
      texto: `From: ${de}\r\nTo: ${para}\r\nSubject: ${m.assunto}\r\nDate: ${d.toUTCString().replace("GMT", "+0000")}\r\nMessage-ID: <${m.messageId}>\r\nMIME-Version: 1.0\r\nContent-Type: text/${m.html ? "html" : "plain"}; charset="utf-8"\r\n\r\n${m.html || m.texto}` }; };

  // ---- Agenda e tarefas ----
  const inicioDe = (e) => (e.diaInteiro ? deIso(e.inicio) : new Date(e.inicio)), fimDe = (e) => (e.diaInteiro ? deIso(e.fim) : new Date(e.fim));
  const DIAS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  /** As datas de uma repetição, até `ate`. */
  function datas(ini, regra, ate) {
    const p = Object.fromEntries(regra.split(";").map((x) => x.split("="))), cada = Number(p.INTERVAL) || 1, vezes = Number(p.COUNT) || 1000, u = p.UNTIL, r = [];
    const fim = Math.min(+ate, u ? +(u.length > 8 ? new Date(u.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d).*/, "$1-$2-$3T$4:$5:$6Z")) : mais(deIso(u.replace(/(\d{4})(\d\d)(\d\d)/, "$1-$2-$3")), 1)) : Infinity);
    const dias = (p.BYDAY || "").split(",").filter(Boolean), m = (n, dia) => new Date(ini.getFullYear(), ini.getMonth() + n, dia, ini.getHours(), ini.getMinutes()), por = (d) => { if (+d >= +ini && +d <= fim && r.length < vezes) r.push(d); };
    for (let i = 0; i < 1500 && r.length < vezes; i++) {
      const passo = i * cada; let base;
      if (p.FREQ === "DAILY") por(base = mais(ini, passo));
      else if (p.FREQ === "WEEKLY") { const s = mais(ini, passo * 7 - ini.getDay()); base = s; for (const d of (dias.length ? dias.map((x) => DIAS.indexOf(x)) : [ini.getDay()]).sort()) por(mais(s, d)); }
      else if (p.FREQ === "MONTHLY") {
        base = m(passo, 1); const c = /^(-?\d+)([A-Z]{2})$/.exec(dias[0] || "");
        if (c) { const alvo = DIAS.indexOf(c[2]); if (c[1] > 0) por(mais(base, ((alvo - base.getDay() + 7) % 7) + (c[1] - 1) * 7)); else { const z = m(passo + 1, 0); por(mais(z, -((z.getDay() - alvo + 7) % 7))); } }
        else { const d = m(passo, Number(p.BYMONTHDAY) || ini.getDate()); if (d.getMonth() === base.getMonth()) por(d); }
      } else por(base = new Date(ini.getFullYear() + passo, ini.getMonth(), ini.getDate(), ini.getHours(), ini.getMinutes()));
      if (+base > fim) break;
    }
    return r;
  }
  const escrita = (e, d) => (e.diaInteiro ? iso(d) : hora(d));
  function eventos(p) {
    const de = deIso(p.get("de")), ate = mais(deIso(p.get("ate")), 1), quais = p.getAll("agenda"), r = [];
    for (const e of S.eventos) {
      if (quais.length && !quais.includes(e.agenda)) continue;
      const ini = inicioDe(e), dura = +fimDe(e) - +ini;
      if (!e.repete) { if (+ini < +ate && +ini + dura >= +de) r.push(e); continue; }
      for (const d of datas(ini, e.repete, ate)) { const k = escrita(e, d); if (+d + dura >= +de && !e.menos?.includes(k)) r.push({ ...e, instancia: k, inicio: k, fim: escrita(e, e.diaInteiro ? mais(d, Math.round(dura / DIA)) : new Date(+d + dura)) }); }
    }
    return { eventos: r, falhas: [] };
  }
  const acharEvento = (a, id) => S.eventos.find((e) => e.agenda === a && e.id === id) ?? sumiu();
  function novoEvento(c) { const uid = "demo" + novoId(); const e = { local: "", descricao: "", descricaoHtml: "", esconde: false, link: "", cor: "", livre: false, privado: false, lembretes: [], convidados: [], repete: "", ...c, id: uid + ".ics", uid, instancia: "", resposta: "", cancelado: false, meu: true, excecao: false, menos: undefined };
    if (e.descricaoHtml && !e.descricao) e.descricao = nua(e.descricaoHtml).trim(); S.eventos.push(e); return e; }
  const ate = (regra, d) => regra.replace(/;?(UNTIL|COUNT)=[^;]*/g, "") + ";UNTIL=" + new Date(+d - 1000).toISOString().replace(/[-:]|\.\d+/g, "");
  function mudarEvento(e, q, c) {
    const escopo = q.get("escopo"), i = q.get("instancia"), dia = i && (e.diaInteiro ? deIso(i) : new Date(i));
    if (!e.repete || !i || escopo === "todas" || (escopo === "seguintes" && +dia === +inicioDe(e))) {
      if (!c) { S.eventos = S.eventos.filter((x) => x !== e); return e; }
      if (e.repete && i && c.repete) { // muda a série inteira: a hora nova vale para todas, a partir da primeira
        const dif = +inicioDe(c) - +dia, dura = +fimDe(c) - +inicioDe(c), ini = new Date(+inicioDe(e) + dif); c = { ...c, inicio: escrita(c, ini), fim: escrita(c, new Date(+ini + dura)) };
      }
      return Object.assign(e, c, { id: e.id, uid: e.uid, instancia: "" });
    }
    if (escopo === "esta") { e.menos = [...(e.menos ?? []), i]; return c ? novoEvento({ ...c, repete: "" }) : e; }
    const velha = e.repete; e.repete = ate(velha, dia); return c ? novoEvento({ ...c, repete: c.repete || "" }) : e;
  }
  const acharTarefa = (a, id) => S.tarefas.find((t) => t.agenda === a && t.id === id) ?? sumiu();
  const comProximas = (t) => { if (!t.repete || !t.vence || t.feita) { delete t.proximas; return t; } const d = t.vence.length === 10 ? deIso(t.vence) : new Date(t.vence); t.proximas = datas(d, t.repete, mais(d, 120)).slice(1, 20).map((x) => (t.vence.length === 10 ? iso(x) : hora(x))); return t; };
  function mudarTarefa(t, c) {
    let copia = null;
    if (c.feita && !t.feita && t.repete && comProximas({ ...t }).proximas?.length) {
      const uid = "demo" + novoId(); copia = { ...t, ...c, id: uid + ".ics", uid, repete: "", proximas: undefined }; S.tarefas.push(copia); const [prox] = comProximas({ ...t }).proximas;
      Object.assign(t, c, { feita: false, feitaEm: "", vence: prox }); return { copia, tarefa: comProximas(t) };
    }
    const filhas = S.tarefas.filter((x) => x.agenda === t.agenda && x.mae && x.mae === t.uid);
    if (c.feita && !t.feita) filhas.forEach((x) => { if (!x.feita) Object.assign(x, { feita: true, feitaEm: c.feitaEm }); });
    if (c.agenda && c.agenda !== t.agenda) filhas.forEach((x) => { x.agenda = c.agenda; });
    Object.assign(t, c, { id: t.id, uid: t.uid }); comProximas(t); return { copia };
  }

  // ---- Notas ----
  const nota = (id) => S.notas.find((n) => n.id === id) ?? sumiu();
  function gravarNota(c) {
    const a = c.copiaDe && nota(c.copiaDe), agora = hora(new Date()), dona = { email: S.eu.email, nome: S.eu.preferencias.nome, dono: true }, m = c.daConversa && S.msgs.find((x) => x.conversa === c.daConversa || x.id === c.daConversa);
    const n = { titulo: "", texto: "", lista: false, itens: [], cor: "", fundo: "", marcadores: [], imagens: [], ...(a && JSON.parse(JSON.stringify(a))), ...c, id: c.id, conversa: m ? String(m.conversa) : a?.conversa ?? "", assunto: m?.assunto ?? a?.assunto ?? "", versao: 1, criada: agora, editada: agora, excluida: null,
      fixada: !a && !!c.fixada, arquivada: false, ordem: Date.now(), minha: true, pessoas: [dona] };
    delete n.copiaDe; delete n.daConversa; delete n.individual; S.notas.unshift(n); return n;
  }

  // ---- Rotas ----
  const R = [], rota = (metodo, caminho, f) => R.push([metodo, new RegExp("^" + caminho.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$"), f]), OK = { ok: true };
  const marcador = (id) => S.pastas.find((p) => p.id === Number(id) && p.papel === "marcador") ?? sumiu();
  const caixaMudou = () => avisar({ tipo: "mudou" }, 30);
  const avisando = (f) => (...a) => { const r = f(...a); caixaMudou(); return r; };
  rota("GET", "/config", () => ({ cadastrado: true, dominio: "atelie.test", nome: "Hmail", pronto: true, recuperaSenha: false, versao: VERSAO }));
  rota("GET", "/eu", () => S.eu);
  rota("PUT", "/preferencias", (p, q, c) => { Object.assign(S.eu.preferencias, c); return OK; });
  rota("PUT", "/ferias", (p, q, c) => (S.eu.preferencias.ferias = { ...S.eu.preferencias.ferias, ...c }));
  rota("GET", "/pastas", (p, q) => contarPastas(q.get("individual") === "1"));
  rota("GET", "/conversas", (p, q) => listar(q));
  rota("GET", "/conversas/:id", (p, q) => {
    const id = Number(p.id), v = q.get("visao") || "todos", ms = visiveis(/^(lixeira|spam|qualquer)$/.test(v) ? v : "todos").filter((m) => (q.get("individual") === "1" ? m.id === id : m.conversa === id)).sort(ordem);
    return ms.length ? ms.map(mensagem) : sumiu();
  });
  const msg = (id) => S.msgs.find((m) => m.id === Number(id)) ?? sumiu();
  rota("GET", "/mensagens/:id/corpo", (p) => { const m = msg(p.id); return { html: m.html, texto: m.texto, partes: m.partes, messageId: m.messageId }; });
  rota("GET", "/mensagens/:id/original", (p) => original(msg(p.id)));
  rota("GET", "/localizar", (p, q) => { const m = S.msgs.find((x) => x.messageId === q.get("id")); return { id: m ? (q.get("individual") === "1" ? m.id : m.conversa) : 0 }; });
  rota("GET", "/sugestoes", (p, q) => { q.set("visao", "todos"); q.set("por", "5"); return listar(q).conversas; });
  rota("GET", "/pesquisas", () => S.pesquisas); rota("DELETE", "/pesquisas", (p, q, c) => { S.pesquisas = c?.texto ? S.pesquisas.filter((x) => x !== c.texto) : []; return OK; });
  rota("POST", "/pesquisas", (p, q, c) => { const t = String(c.texto ?? c.busca ?? ""); if (t) S.pesquisas = [t, ...S.pesquisas.filter((x) => x !== t)].slice(0, 10); return OK; });
  rota("POST", "/acoes", avisando((p, q, c) => ({ antes: agir(c) })));
  rota("POST", "/acoes/desfazer", avisando((p, q, c) => { for (const a of c.antes) { const m = S.msgs.find((x) => x.id === a.id); if (m) m.pastas = a.pastas; } return OK; }));
  rota("POST", "/esvaziar/:visao", avisando((p) => { S.msgs = S.msgs.filter((m) => !em(m, p.visao)); return OK; }));
  rota("POST", "/sincronizar", avisando(() => OK));
  rota("POST", "/marcadores", avisando((p, q, c) => {
    const nome = (c.pai ? marcador(c.pai).nome + "/" : "") + c.nome.trim(); if (S.pastas.some((x) => simples(x.nome) === simples(nome))) throw new Erro(400, fala("já existe um marcador com este nome", "a label with this name already exists", "ein Label mit diesem Namen existiert bereits"));
    const id = novoId(); S.pastas.push({ id, nome, papel: "marcador", cor: c.cor || "", naLista: "mostrar", nasMensagens: true, noImap: true }); S.pastas.sort((a, b) => a.nome.localeCompare(b.nome)); return { id };
  }));
  rota("PATCH", "/marcadores/:id", avisando((p, q, c) => { const m = S.pastas.find((x) => x.id === Number(p.id)) ?? sumiu(), velho = m.nome + "/"; if (c.nome && c.nome !== m.nome) S.pastas.forEach((x) => { if (x.nome.startsWith(velho)) x.nome = c.nome + "/" + x.nome.slice(velho.length); }); Object.assign(m, c); return OK; }));
  rota("DELETE", "/marcadores/:id", avisando((p) => { const m = marcador(p.id), saem = S.pastas.filter((x) => x === m || x.nome.startsWith(m.nome + "/")).map((x) => x.id); S.pastas = S.pastas.filter((x) => !saem.includes(x.id)); S.msgs.forEach((x) => { x.pastas = x.pastas.filter((y) => !saem.includes(y)); if (!x.pastas.length) x.pastas = [pasta("arquivo").id]; }); return OK; }));
  rota("POST", "/compor", (p, q, c) => compor(c));
  rota("PUT", "/rascunho", avisando((p, q, c) => { const m = gravarMensagem(c, "rascunhos"); return { ref: m.ref, id: m.messageId }; }));
  rota("DELETE", "/rascunho/:ref", avisando((p) => { S.msgs = S.msgs.filter((m) => m.ref !== p.ref); return OK; }));
  rota("POST", "/enviar", avisando((p, q, c) => enviar(c)));
  rota("POST", "/enviar/:id/desfazer", avisando((p) => { const m = msg(p.id.slice(1)), o = m.marcou && S.msgs.find((x) => x.id === m.comp.origem); if (o) o[m.marcou] = false; m.marcou = ""; m.pastas = [pasta("rascunhos").id]; m.lida = true; return OK; }));
  rota("POST", "/programar", avisando((p, q, c) => { const { quando, ...comp } = c, m = gravarMensagem(comp, "rascunhos"); m.quando = quando; return { envio: "e" + m.id, ref: m.ref, id: m.messageId }; }));
  rota("POST", "/programados/cancelar", avisando((p, q, c) => { const m = S.msgs.find((x) => x.id === Number(c.mensagem ?? c.id) || (c.envio && "e" + x.id === c.envio) || (c.ref && x.ref === c.ref)) ?? sumiu(); m.quando = undefined; return { ref: m.ref }; }));
  rota("GET", "/contatos", () => [...S.contatos].sort((a, b) => a.nome.localeCompare(b.nome))); rota("GET", "/contatos/outros", () => S.outros);
  rota("POST", "/contatos", (p, q, c) => { const x = { nome: "", emails: [], telefones: [], empresa: "", cargo: "", notas: "", aniversario: "", ...c, id: `demo${novoId()}.vcf` }; S.contatos.push(x); return { id: x.id }; });
  rota("PUT", "/contatos/:id", (p, q, c) => { Object.assign(S.contatos.find((x) => x.id === p.id) ?? sumiu(), c, { id: p.id }); return OK; });
  rota("DELETE", "/contatos/outros", (p, q, c) => { const e = c?.email ?? q.get("email"); S.outros = e ? S.outros.filter((x) => x.email !== e) : []; return OK; });
  rota("DELETE", "/contatos/:id", (p) => { S.contatos = S.contatos.filter((x) => x.id !== p.id); return OK; });
  rota("GET", "/pessoas", (p, q) => { const t = simples(q.get("q") || ""); return S.contatos.flatMap((c) => c.emails.map((email) => ({ nome: c.nome, email }))).concat(S.outros).filter((x) => simples(x.nome + " " + x.email).includes(t)); });
  rota("GET", "/agendas", () => S.agendas); rota("GET", "/tarefas/listas", () => S.agendas);
  const novaAgenda = (c, lista) => { const id = "demo" + novoId(); S.agendas.push({ id, nome: c.nome, cor: c.cor || "#4285f4", grava: true, alheia: false, deFora: false, lista }); return { id }; };
  const mudarAgenda = (p, q, c) => { const a = S.agendas.find((x) => x.id === p.id) ?? sumiu(); if (c.nome) a.nome = c.nome; if (c.cor) a.cor = c.cor; return OK; };
  const apagarAgenda = (p) => { S.agendas = S.agendas.filter((x) => x.id !== p.id); S.eventos = S.eventos.filter((x) => x.agenda !== p.id); S.tarefas = S.tarefas.filter((x) => x.agenda !== p.id); return OK; };
  rota("POST", "/agendas", (p, q, c) => novaAgenda(c, false)); rota("PUT", "/agendas/:id", mudarAgenda); rota("DELETE", "/agendas/:id", apagarAgenda);
  rota("POST", "/tarefas/listas", (p, q, c) => novaAgenda(c, true)); rota("PUT", "/tarefas/listas/:id", mudarAgenda); rota("DELETE", "/tarefas/listas/:id", apagarAgenda);
  rota("GET", "/agenda/eventos", (p, q) => eventos(q)); rota("GET", "/agenda/lembretes", () => []); rota("GET", "/agenda/ocupados", (p, q) => Object.fromEntries(q.getAll("quem").map((x) => [x, []])));
  rota("POST", "/agenda/eventos", (p, q, c) => { const e = novoEvento(c); return { agenda: e.agenda, id: e.id, naoAvisados: [] }; });
  rota("PUT", "/agenda/eventos/:agenda/:id", (p, q, c) => { const e = mudarEvento(acharEvento(p.agenda, p.id), q, c); return { agenda: e.agenda, id: e.id, naoAvisados: [] }; });
  rota("DELETE", "/agenda/eventos/:agenda/:id", (p, q) => { mudarEvento(acharEvento(p.agenda, p.id), q); return { naoAvisados: [] }; });
  rota("GET", "/tarefas", () => S.tarefas.map(comProximas));
  rota("POST", "/tarefas", (p, q, c) => { const uid = "demo" + novoId(), t = comProximas({ ...c, id: uid + ".ics", uid }); S.tarefas.push(t); return t; });
  rota("DELETE", "/tarefas/feitas", (p, q) => { S.tarefas = S.tarefas.filter((t) => !(t.feita && t.agenda === q.get("agenda"))); return OK; });
  rota("PUT", "/tarefas/:agenda/:id", (p, q, c) => ({ copia: mudarTarefa(acharTarefa(p.agenda, p.id), c).copia }));
  rota("DELETE", "/tarefas/:agenda/:id", (p) => { const t = acharTarefa(p.agenda, p.id); S.tarefas = S.tarefas.filter((x) => x !== t && !(x.mae && x.mae === t.uid && x.agenda === t.agenda)); return OK; });
  rota("GET", "/tarefas/conversa/:marca", (p) => ({ id: Number(p.marca) || 0 }));
  rota("GET", "/notas", () => ({ notas: S.notas, marcadores: S.marcadoresNotas }));
  rota("POST", "/notas", (p, q, c) => gravarNota(c));
  rota("DELETE", "/notas/lixeira", () => { S.notas = S.notas.filter((n) => !n.excluida); return OK; });
  rota("PATCH", "/notas/:id", (p, q, c) => { const n = nota(p.id), { base, versao, excluida, ...x } = c; Object.assign(n, x); if (excluida !== undefined) n.excluida = excluida ? hora(new Date()) : null; if (["titulo", "texto", "itens", "lista"].some((k) => k in x)) n.editada = hora(new Date()); n.versao++; return n; });
  rota("DELETE", "/notas/:id", (p) => { S.notas = S.notas.filter((n) => n.id !== p.id); return OK; });
  rota("GET", "/notas/:id/versoes", () => []);
  rota("PUT", "/notas/:id/pessoas", (p, q, c) => { const n = nota(p.id); for (const e of c.emails) if (!/^caio@/.test(e)) throw new Erro(400, fala("Na demonstração, só dá para compartilhar com caio@atelie.test.", "In the demo, you can only share with caio@atelie.test.", "In der Demo ist die Freigabe nur für caio@atelie.test möglich.")); n.pessoas = [n.pessoas[0], ...c.emails.map((email) => ({ email, nome: "Caio Mendes", dono: false }))]; return n; });
  rota("POST", "/notas/:id/imagens", (p, q, c) => { const n = nota(p.id), id = "i" + novoId(), b = atob(c.imagem.split(",").pop()), u8 = (i) => b.charCodeAt(i);
    let largura = 800, altura = 600; if (b.startsWith("\x89PNG")) { largura = (u8(18) << 8) | u8(19); altura = (u8(22) << 8) | u8(23); } else for (let i = 2; i < b.length - 9 && u8(i) === 0xff; i += 2 + ((u8(i + 2) << 8) | u8(i + 3))) if (u8(i + 1) >= 0xc0 && u8(i + 1) <= 0xc2) { altura = (u8(i + 5) << 8) | u8(i + 6); largura = (u8(i + 7) << 8) | u8(i + 8); break; }
    fotos.set(id, { url: c.imagem.startsWith("data:") ? c.imagem : `data:image/${b.startsWith("\x89PNG") ? "png" : "jpeg"};base64,${c.imagem}`, tracos: c.tracos });
    const nova = { id, largura, altura, desenho: !!c.tracos }; n.imagens = c.troca ? n.imagens.map((i) => (i.id === c.troca ? nova : i)) : [...n.imagens, nova]; return n; });
  rota("DELETE", "/notas/:id/imagens/:img", (p) => { const n = nota(p.id); n.imagens = n.imagens.filter((i) => i.id !== p.img); return OK; });
  rota("GET", "/notas-imagens/:id/tracos", (p) => fotos.get(p.id)?.tracos ?? null);
  rota("POST", "/notas-marcadores", (p, q, c) => { const m = { id: novoId(), nome: c.nome }; S.marcadoresNotas.push(m); return m; });
  rota("PUT", "/notas-marcadores/:id", (p, q, c) => { (S.marcadoresNotas.find((m) => m.id === Number(p.id)) ?? sumiu()).nome = c.nome; return OK; });
  rota("DELETE", "/notas-marcadores/:id", (p) => { const id = Number(p.id); S.marcadoresNotas = S.marcadoresNotas.filter((m) => m.id !== id); S.notas.forEach((n) => { n.marcadores = n.marcadores.filter((x) => x !== id); }); return OK; });
  rota("GET", "/filtros", () => S.filtros); rota("GET", "/filtros/conferir", () => OK);
  const doFiltro = (c) => { if (c.acoes.encaminhar) naoDa(); return { busca: c.busca, acoes: c.acoes }; };
  rota("POST", "/filtros", avisando((p, q, c) => { const f = { id: "f" + novoId(), ...doFiltro(c) }; S.filtros.push(f); if (c.aplicar) aplicar(f); return f; }));
  rota("PUT", "/filtros/:id", avisando((p, q, c) => { const f = Object.assign(S.filtros.find((x) => x.id === p.id) ?? sumiu(), doFiltro(c)); if (c.aplicar) aplicar(f); return f; })); rota("DELETE", "/filtros/:id", (p) => { S.filtros = S.filtros.filter((f) => f.id !== p.id); return OK; });
  function aplicar({ busca, acoes: a }) {
    const f = buscar(busca), ms = visiveis("todos").filter((m) => !em(m, "enviados") && f(m)), ids = ms.map((m) => m.id), age = (acao, marcador = 0) => agir({ conversas: ids, individual: true, acao, visao: "todos", marcador });
    if (a.lida) age("lida"); if (a.estrela) ms.forEach((m) => { m.estrela = true; }); const p = a.marcador && S.pastas.find((x) => x.nome === a.marcador || String(x.id) === String(a.marcador)); if (p) age("marcar", p.id); if (a.arquivar) age("arquivar"); if (a.excluir) age("lixeira");
    avisar({ tipo: "aplicado", total: ms.length }, 300);
  }
  for (const [c, v] of Object.entries({ "/avatares": {}, "/falhas": [], "/ferias/de-fora": null, "/sogo": { regras: [], veio: false }, "/agendamentos": [], "/fundos": [], "/remetentes/sugestoes": [], "/encaminhamento": { atual: null, enderecos: [], filtros: [], mandaEmails: false, outros: [], pendente: "" } })) rota("GET", c, () => v);
  rota("GET", "/seguranca", () => ({ duasEtapas: false, desde: null, reservas: 0, confiaveis: 0, chaves: [], site: location.hostname })); rota("POST", "/seguranca/depois", () => OK);
  rota("GET", "/perfil/aparelhos", () => { const d = hora(new Date()); return [{ id: "demo", navegador: navigator.userAgent, entrou: d, visto: d, este: true }]; });
  rota("POST", "/sair", () => { fim = true; gravar(sessionStorage, GUARDA, null); setTimeout(() => location.assign(fala("/", "/en/", "/de/")), 50); return OK; });
  let fim = false;

  // ---- Arquivos: o que a tela pede como imagem, link ou anexo ----
  const fotos = new Map();
  async function arquivo(caminho) {
    const [c, q] = caminho.replace(/^\/api/, "").split("?"); let x;
    if ((x = /^\/mensagens\/(\d+)\/partes\/(\d+)$/.exec(c))) {
      let m = msg(x[1]), p = m.partes.find((y) => y.n === Number(x[2])); if (x[2] === "0") { const nome = new URLSearchParams(q).get("nome"); p = m.partes.find((y) => y.nome === nome); }
      if (!p) return; if (p.anexo) return arquivo("/api/anexos/" + p.anexo); const r = await pedir("/demo/dados/" + p.arquivo); return r.ok ? { blob: new Blob([await r.blob()], { type: p.tipo }), nome: p.nome } : undefined;
    }
    if ((x = /^\/anexos\/m(\d+)-(\d+)$/.exec(c))) return arquivo(`/api/mensagens/${x[1]}/partes/${x[2]}`);
    if ((x = /^\/anexos\/(.+)$/.exec(c))) return blobs.get(x[1]);
    if ((x = /^\/notas-imagens\/([^/]+)$/.exec(c)) && fotos.has(x[1])) return { blob: await (await pedir(fotos.get(x[1]).url)).blob(), nome: "nota" };
    if ((x = /^\/mensagens\/(\d+)\/original$/.exec(c))) return { blob: new Blob([original(msg(x[1])).texto], { type: "message/rfc822" }), nome: "mensagem.eml" };
  }
  const EH_ARQUIVO = /^\/api\/(mensagens\/\d+\/(partes\/|anexos\.zip|original\?baixar)|anexos\/|notas-imagens\/[^/]+$|imagem|avatares\/|fundos\/)/;
  const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

  window.fetch = async (alvo, op = {}) => {
    const u = new URL(alvo?.url || alvo, location.href); if (u.origin !== location.origin || !u.pathname.startsWith("/api/")) return pedir(alvo, op);
    try { await abrir(); } catch { return json({ erro: fala("A demonstração não abriu. Tente de novo.", "The demo didn't open. Try again.", "Die Demo hat sich nicht geöffnet. Versuchen Sie es noch einmal.") }, 503); }
    await new Promise((r) => setTimeout(r, 40)); if (op.signal?.aborted) throw new DOMException("", "AbortError");
    const metodo = op.method || "GET", caminho = u.pathname.slice(4);
    try {
      if (metodo === "GET" && EH_ARQUIVO.test(u.pathname + u.search)) { const a = await arquivo(u.pathname + u.search); return a ? new Response(a.blob) : json({ erro: "não encontrado" }, 404); }
      for (const [m, r, f] of R) {
        const x = m === metodo && r.exec(caminho); if (!x) continue;
        const v = f(Object.fromEntries(Object.entries(x.groups ?? {}).map(([k, y]) => [k, decodeURIComponent(y)])), u.searchParams, typeof op.body === "string" ? JSON.parse(op.body) : undefined);
        const resposta = JSON.stringify(v); if (metodo !== "GET" && !fim) salvar(); return new Response(resposta, { headers: { "Content-Type": "application/json" } });
      }
      naoDa();
    } catch (e) { if (!(e instanceof Erro)) console.error(e); return json({ erro: e instanceof Erro ? e.message : fala("Isto não funciona na demonstração.", "This doesn't work in the demo.", "Das funktioniert in der Demo nicht.") }, e.status || 500); }
  };

  // Os anexos sobem por XMLHttpRequest, para mostrar o progresso.
  const XHR = window.XMLHttpRequest;
  window.XMLHttpRequest = class extends XHR {
    open(metodo, u, ...x) { if (String(u).startsWith("/api/anexos?")) this.demo = new URLSearchParams(u.split("?")[1]); else super.open(metodo, u, ...x); }
    setRequestHeader(...x) { if (!this.demo) super.setRequestHeader(...x); }
    abort() { if (this.demo) this.parou = true; else super.abort(); }
    send(f) {
      if (!this.demo) return super.send(f);
      const id = "a" + Date.now() + Math.random().toString(36).slice(2, 8), a = { id, nome: this.demo.get("nome"), tipo: this.demo.get("tipo") || f.type || "application/octet-stream", tamanho: f.size };
      setTimeout(() => { if (this.parou) return; blobs.set(id, { blob: f, nome: a.nome }); for (const [k, v] of [["status", 200], ["responseText", JSON.stringify(a)]]) Object.defineProperty(this, k, { value: v }); this.onload?.(new Event("load")); }, 150);
    }
  };

  // Imagens e links que o navegador abriria direto no servidor.
  const enderecos = new Map();
  const endereco = async (c) => { if (!enderecos.has(c)) enderecos.set(c, abrir().then(() => arquivo(c)).then((a) => a && URL.createObjectURL(a.blob), () => undefined)); return enderecos.get(c); };
  const trocar = async (e) => { const s = e.getAttribute?.("src"); if (!s?.startsWith("/api/")) return; const u = await endereco(s); if (u && e.getAttribute("src") === s) e.src = u; };
  new MutationObserver((ms) => { for (const m of ms) { if (m.type === "attributes") trocar(m.target); else for (const n of m.addedNodes) if (n.nodeType === 1) { trocar(n); n.querySelectorAll('[src^="/api/"]').forEach(trocar); } } }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"] });
  const baixar = async (c, nome) => { const a = await abrir().then(() => arquivo(c)).catch(() => undefined); if (!a) return alert(fala("Isto não funciona na demonstração.", "This doesn't work in the demo.", "Das funktioniert in der Demo nicht.")); const l = document.createElement("a"); l.href = URL.createObjectURL(a.blob); l.download = nome || a.nome; l.click(); };
  addEventListener("click", (e) => { const a = e.target.closest?.('a[href^="/api/"]'); if (!a || e.defaultPrevented) return; e.preventDefault(); baixar(a.getAttribute("href"), a.getAttribute("download")); });
  const janela = window.open.bind(window);
  window.open = (u, ...x) => { if (!String(u).startsWith("/api/")) return janela(u, ...x); endereco(String(u)).then((b) => b && janela(b, "_blank")); return null; };

  // ---- O aviso ----
  addEventListener("DOMContentLoaded", () => {
    if (guardado(sessionStorage, "demo-aviso")) return;
    const d = document.createElement("div"), b = document.createElement("button");
    d.id = "demo-aviso"; d.setAttribute("role", "note");
    d.style.cssText = `position:fixed;left:50%;bottom:${innerWidth < 700 ? 92 : 14}px;transform:translateX(-50%);z-index:2147483000;display:flex;align-items:center;gap:6px;width:max-content;max-width:calc(100vw - 24px);padding:6px 6px 6px 18px;border-radius:24px;background:#14194f;color:#fff;font:14px/1.35 Roboto,Arial,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.35)`;
    d.append(fala("Demonstração: tudo é fictício, e nada do que você escrever é enviado.", "Demo: everything is fictional, and nothing you write is sent.", "Demo: Alles ist erfunden, und nichts, was Sie schreiben, wird gesendet.")); b.type = "button"; b.textContent = fala("Entendi", "Got it", "Verstanden");
    b.style.cssText = "flex:none;min-height:36px;padding:0 14px;border:0;border-radius:18px;background:#fff;color:#14194f;font:500 14px Roboto,Arial,sans-serif;cursor:pointer";
    b.onclick = () => { d.remove(); gravar(sessionStorage, "demo-aviso", "1"); }; d.append(b); document.body.append(d);
  });
})();
