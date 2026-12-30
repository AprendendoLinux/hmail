const ingles = document.documentElement.lang === "en", COPIAR = ingles ? "Copy" : "Copiar";
// A escolha da bandeira já ficou guardada: tira o ?idioma= do endereço. Trocar de língua mantém a parte da página.
if (new URLSearchParams(location.search).has("idioma")) history.replaceState(null, "", location.pathname + location.hash);
for (const a of document.querySelectorAll(".linguas a")) a.addEventListener("click", () => { a.hash = location.hash; });
// Botão de copiar nos blocos de comando.
for (const pre of document.querySelectorAll("pre")) {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = COPIAR;
  b.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(pre.querySelector("code").textContent.trimEnd()); b.textContent = ingles ? "Copied" : "Copiado"; }
    catch { b.textContent = ingles ? "Select and copy" : "Selecione e copie"; }
    setTimeout(() => { b.textContent = COPIAR; }, 2000);
  });
  pre.parentElement.append(b);
}
// O índice fica aberto no computador e recolhido no celular.
const indice = document.querySelector(".indice"), largo = matchMedia("(min-width: 961px)");
if (indice) {
  const ajustar = () => { indice.open = largo.matches; };
  ajustar(); largo.addEventListener("change", ajustar);
  indice.addEventListener("click", (e) => { if (e.target.closest("a") && !largo.matches) indice.open = false; });
}
