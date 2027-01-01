import type { CSSProperties } from "react";

// Desenhos simples, no canto de baixo da nota: [fundo claro, fundo escuro, traços do claro, traços do escuro, formas].
// Nas formas, A e B são as duas cores.
const F: Record<string, [string, string, string, string, string]> = {
  mercado: ["#eaf4e4", "#26382a", "#b9dcaa,#8dc07a", "#3d5c42,#557f5a", `<path d="M214 62h62l-9 58h-44z" fill="A"/><path d="M226 62c0-26 38-26 38 0" fill="none" stroke="B" stroke-width="5"/><circle cx="170" cy="100" r="20" fill="B"/><path d="M170 82q2-12 12-14" fill="none" stroke="A" stroke-width="5"/><path d="M118 120q-4-34 16-46 20 12 16 46z" fill="A"/>`],
  comida: ["#fdeee2", "#43301f", "#f6c9a4,#ee9f63", "#67482d,#8f6239", `<circle cx="222" cy="86" r="38" fill="A"/><circle cx="222" cy="86" r="24" fill="B"/><path d="M164 50v28m8-28v28m8-28v28m-8 0v42" stroke="B" stroke-width="5" fill="none"/><path d="M280 50q-14 18 0 38v32" stroke="B" stroke-width="6" fill="none"/>`],
  musica: ["#ece8fb", "#2f2a45", "#c9bef2,#9f8fe0", "#4a4270,#6c60a0", `<path d="M196 100V48l54-12v52" fill="none" stroke="B" stroke-width="7"/><ellipse cx="184" cy="102" rx="14" ry="11" fill="B"/><ellipse cx="238" cy="90" rx="14" ry="11" fill="B"/><path d="M270 120V90m14 30V74m14 46V98M130 120v-20m14 20V86" stroke="A" stroke-width="8"/>`],
  receitas: ["#fbf3d9", "#3d3721", "#f0dc96,#d9bb4f", "#5f5531,#8a7a3f", `<path d="M196 74h76v30q0 16-16 16h-44q-16 0-16-16z" fill="B"/><path d="M186 74h96" stroke="A" stroke-width="8"/><path d="M218 62q-8-10 0-20m16 20q-8-10 0-20m16 20q-8-10 0-20" stroke="A" stroke-width="5" fill="none"/><path d="M140 120V60m-10-16q10-14 20 0v18h-20z" stroke="A" stroke-width="6" fill="A"/>`],
  estudo: ["#e3eef9", "#22344a", "#a9cbee,#6ea3da", "#375678,#4f7cac", `<path d="M178 108h104v12H178z" fill="B"/><path d="M188 94h86v14h-86z" fill="A"/><path d="M196 78h74v16h-74z" fill="B"/><path d="M228 38l42 16-42 16-42-16z" fill="A"/><path d="M262 58v18" stroke="A" stroke-width="4"/>`],
  lugares: ["#e2f3f1", "#1f3c3a", "#a5dad4,#64b5ab", "#316660,#46918a", `<path d="M120 120q40-46 84-22 40-36 96 6v16z" fill="A"/><path d="M236 92q-26-30-26-46a26 26 0 0 1 52 0q0 16-26 46z" fill="B"/><circle cx="236" cy="46" r="10" fill="A"/>`],
  viagem: ["#e4f1fc", "#1e3550", "#aed5f5,#6fb1e6", "#33587f,#4c80b5", `<path d="M130 112h170" stroke="A" stroke-width="6" stroke-dasharray="14 10"/><path d="M180 78l92-30q18-2 10 12l-46 22-10 24-12 2 2-20-28 8z" fill="B"/><path d="M130 60q10-16 24-6 16-8 20 8h-44z" fill="A"/>`],
  video: ["#fbe6ea", "#45262e", "#f2b6c2,#e07f93", "#6d3d49,#9c5768", `<path d="M182 66h100v54H182z" fill="A"/><path d="M180 62l98-24 4 16-98 24z" fill="B"/><path d="M222 82l24 12-24 12z" fill="B"/>`],
  festa: ["#f7e8f8", "#3d2741", "#e3b7e6,#c583cb", "#623f68,#8d5b95", `<path d="M200 120l24-52 30 30z" fill="B"/><path d="M262 76q14-16 30-8M240 56q-2-18 12-28M268 96h24" stroke="A" stroke-width="6" fill="none"/><circle cx="276" cy="48" r="6" fill="B"/><circle cx="214" cy="40" r="6" fill="A"/><circle cx="160" cy="88" r="6" fill="A"/><path d="M168 56l10 10m0-10l-10 10" stroke="B" stroke-width="5"/>`],
};
/** O desenho de fundo de uma nota; a cor escolhida fica por baixo dele. */
export function estiloDoFundo(nome: string, comCor: boolean, escuro: boolean): CSSProperties | undefined {
  const f = F[nome]; if (!f) return undefined;
  const [a, b] = f[escuro ? 3 : 2].split(","), svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="100 20 200 100"><g opacity=".6">${f[4].replace(/"A"/g, `"${a}"`).replace(/"B"/g, `"${b}"`)}</g></svg>`;
  return { backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`, ...(!comCor && { backgroundColor: f[escuro ? 1 : 0] }) };
}
