import react from "@vitejs/plugin-react";
import { readdirSync, readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

/** As fontes e tabelas que o leitor de PDF busca só quando um arquivo precisa delas. */
function recursosDoPDF(): Plugin {
  const pdf = "node_modules/pdfjs-dist/", versao = JSON.parse(readFileSync(pdf + "package.json", "utf8")).version;
  return {
    name: "recursos-do-pdf",
    generateBundle() {
      for (const pasta of ["cmaps", "standard_fonts", "iccs", "wasm"]) {
        for (const a of readdirSync(pdf + pasta)) if (!a.endsWith(".wasm") && !a.startsWith("quickjs")) this.emitFile({ type: "asset", fileName: `assets/pdfjs-${versao}/${pasta}/${a}`, source: readFileSync(pdf + pasta + "/" + a) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), recursosDoPDF()],
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 700 },
});
