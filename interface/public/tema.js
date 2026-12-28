// Antes de a página aparecer, para ela não piscar em claro no tema escuro.
(function () {
  var t = localStorage.getItem("hmail.tema");
  var e = t === "escuro" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.tema = e ? "escuro" : "claro";
})();
