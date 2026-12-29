// Botão de copiar nos blocos de comando.
for (const pre of document.querySelectorAll("pre")) {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = "Copiar";
  b.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(pre.querySelector("code").textContent.trimEnd()); b.textContent = "Copiado"; }
    catch { b.textContent = "Selecione e copie"; }
    setTimeout(() => { b.textContent = "Copiar"; }, 2000);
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
