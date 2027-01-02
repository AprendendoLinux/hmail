import "@fontsource-variable/roboto/wght.css";
import "@fontsource-variable/outfit/wght.css";
import "./estilo.css";
import { carregarIdioma } from "./idioma";

// As telas montam os textos ao serem carregadas: o dicionário vem antes.
carregarIdioma().catch((e) => console.error(e)).then(() => import("./main"));
