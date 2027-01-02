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

/** O programa só é pedido depois do dicionário da língua (inicio.ts). Avisar antes poupa uma ida ao servidor. */
function adiantarPrograma(): Plugin {
  return {
    name: "adiantar-programa",
    transformIndexHtml: { order: "post", handler(_, { bundle = {} }) {
      const m = Object.values(bundle).find((x) => x.type === "chunk" && x.facadeModuleId?.endsWith("/src/main.tsx"));
      return m?.type === "chunk" ? [m.fileName, ...m.imports].map((f) => ({ tag: "link", injectTo: "head" as const, attrs: { rel: "modulepreload", crossorigin: true, href: "/" + f } })) : [];
    } },
  };
}

export default defineConfig({
  plugins: [react(), recursosDoPDF(), adiantarPrograma()],
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 700 },
});
