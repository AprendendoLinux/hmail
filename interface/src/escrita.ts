import { useSyncExternalStore } from "react";
import { api, ErroApi, type Anexo, type Composicao, type Pessoa } from "./api";
import { textoDe } from "./citacao";
import { tr, trServidor } from "./idioma";

export type Modo = "nova" | "responder" | "responder-todos" | "encaminhar" | "rascunho";
export interface Envio { chave: number; nome: string; tamanho: number; feito: number; erro?: string; anexo?: Anexo; cancelar?: () => void; pronto?: Promise<void> }
export const MAXIMO = 25 * 1024 * 1024;
export const emailValido = (e: string) => /^[^\s<>()[\]\\,;:"@]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(e) && e.length <= 254;

let seq = 0;

/**
 * Uma mensagem sendo escrita. Vive fora dos componentes: a mesma escrita pode sair da
 * conversa para uma janela, ser minimizada ou voltar depois de "Desfazer" sem perder nada.
 */
export class Escrita {
  chave = ++seq;
  modo: Modo = "nova";
  de = ""; // endereço de envio; vazio é o da conta
  para: Pessoa[] = []; cc: Pessoa[] = []; cco: Pessoa[] = [];
  assunto = ""; html = ""; citacao = ""; texto = ""; simples = false;
  anexos: Envio[] = [];
  ref = ""; id = ""; respostaA = ""; referencias: string[] = []; encaminha = ""; origem = 0;
  dentro = 0; // número da conversa em que está aberta; 0 = janela
  depoisDe = 0; // mensagem sob a qual aparece
  estado: "normal" | "minimizada" | "tela-toda" = "normal";
  salvo: "" | "salvando" | "salvo" | "erro" = "";
  sujo = false;
  giro = 0; // muda quando o editor precisa ser refeito com outro conteúdo
  refs = new Set<string>(); // todos os números que este rascunho já teve
  assinatura = "";
  private morta = false;
  private versao = 0;
  private relogio?: ReturnType<typeof setTimeout>;
  private fila: Promise<unknown> = Promise.resolve();
  private ouvintes = new Set<() => void>();

  constructor(d: Partial<Escrita> = {}) { Object.assign(this, d); if (this.ref) this.refs.add(this.ref); }

  ouvir = (f: () => void) => { this.ouvintes.add(f); return () => { this.ouvintes.delete(f); }; };
  foto = () => this.versao;
  /** Muda só a aparência. */
  mostrar(d: Partial<Escrita>) { Object.assign(this, d); this.versao++; this.ouvintes.forEach((f) => f()); }
  /** Muda o conteúdo e agenda o salvamento. */
  mudar(d: Partial<Escrita>) { this.mostrar(d); this.tocar(); }
  tocar() {
    if (this.morta) return;
    this.sujo = true;
    clearTimeout(this.relogio);
    this.relogio = setTimeout(() => this.salvar(), 1500);
  }

  get titulo() { return this.assunto.trim() || (this.modo === "nova" || this.modo === "rascunho" ? tr("Nova mensagem") : tr("(sem assunto)")); }
  get subindo() { return this.anexos.some((a) => !a.anexo && !a.erro); }
  get destinatarios() { return [...this.para, ...this.cc, ...this.cco]; }
  textoProprio() {
    if (this.simples) return this.texto.replace(/^\s*>.*$/gm, "").trim();
    const b = new DOMParser().parseFromString(this.html, "text/html").body;
    b.querySelectorAll(".hmail_signature, .hmail_quote").forEach((x) => x.remove());
    return textoDe(b.innerHTML).trim() + (b.querySelector("img") ? " " : "");
  }
  get vazia() { return !this.destinatarios.length && !this.assunto.trim() && !this.anexos.length && !this.textoProprio(); }

  private corpo(): Composicao {
    return { ref: this.ref, id: this.id, de: this.de, para: this.para, cc: this.cc, cco: this.cco, assunto: this.assunto, html: this.simples ? "" : this.html + this.citacao, texto: this.simples ? this.texto : "", simples: this.simples,
      anexos: this.anexos.flatMap((a) => a.anexo ?? []), respostaA: this.respostaA, referencias: this.referencias, encaminha: this.encaminha, origem: this.origem };
  }
  private guardar(r: { ref: string; id: string }) { this.ref = r.ref; this.id = r.id; this.refs.add(r.ref); }

  salvar(): Promise<unknown> {
    clearTimeout(this.relogio);
    return (this.fila = this.fila.then(async () => {
      if (!this.sujo || this.morta) return;
      this.sujo = false;
      this.mostrar({ salvo: "salvando" });
      try {
        this.guardar(await api<{ ref: string; id: string }>("PUT", "/rascunho", this.corpo()));
        this.mostrar({ salvo: "salvo" });
      } catch (e) {
        this.sujo = true;
        this.mostrar({ salvo: "erro" });
        if (!(e instanceof ErroApi && e.status === 401)) this.relogio = setTimeout(() => this.salvar(), 10000);
      }
    }));
  }

  /** Espera os anexos e os salvamentos em andamento; daí em diante, quem cuida é o servidor. */
  enviar() { return this.despachar<{ envio: string; segundos: number }>("/enviar"); }
  programar(quando: Date) { return this.despachar<{ envio: string }>("/programar", { quando: quando.toISOString() }); }
  private async despachar<T>(caminho: string, mais = {}): Promise<T> {
    await Promise.all(this.anexos.map((a) => a.pronto));
    this.morta = true;
    clearTimeout(this.relogio);
    await this.fila;
    try {
      const r = await api<T & { ref: string; id: string }>("POST", caminho, { ...this.corpo(), ...mais });
      this.guardar(r);
      return r;
    } catch (e) { this.morta = false; this.tocar(); throw e; }
  }

  async descartar() {
    this.morta = true;
    clearTimeout(this.relogio);
    this.anexos.forEach((a) => a.cancelar?.());
    await this.fila;
    if (this.ref) await api("DELETE", "/rascunho/" + this.ref);
    this.ref = "";
  }
  /** O rascunho voltou com outro número, depois de cancelar o envio programado. */
  renumerar(ref: string) { this.guardar({ ref, id: this.id }); }
  /** Volta a valer depois de "Desfazer". */
  reviver(salvar: boolean) { this.morta = false; this.giro++; if (salvar) this.tocar(); }

  async subir(arquivos: File[], pronto?: (a: Anexo) => void) {
    let fila = Promise.resolve(); // as fotos entram no texto na ordem escolhida, e não na ordem em que terminam de subir
    for (const f of arquivos) {
      const antes = fila;
      const x: Envio = { chave: ++seq, nome: f.name || "imagem.png", tamanho: f.size, feito: 0 };
      if (!pronto) this.mostrar({ anexos: [...this.anexos, x] });
      x.pronto = new Promise((ok) => {
        const r = new XMLHttpRequest();
        r.open("POST", `/api/anexos?nome=${encodeURIComponent(x.nome)}&tipo=${encodeURIComponent(f.type)}`);
        r.setRequestHeader("X-Hmail", "1");
        r.upload.onprogress = (e) => { x.feito = e.loaded / Math.max(1, e.total); this.mostrar({}); };
        r.onload = () => {
          let j: Anexo & { erro?: string } | undefined;
          try { j = JSON.parse(r.responseText); } catch { /* resposta de um intermediário */ }
          if (r.status === 200 && j) { const a = j; x.anexo = a; if (pronto) { antes.then(() => { pronto(a); ok(); }); return; } this.mudar({}); }
          else { x.erro = j?.erro ? trServidor(j.erro) : tr("não foi possível enviar"); this.mostrar({}); }
          ok();
        };
        r.onerror = () => { x.erro = tr("sem conexão"); this.mostrar({}); ok(); };
        x.cancelar = () => { r.abort(); ok(); };
        r.send(f);
      });
      fila = Promise.all([antes, x.pronto]).then(() => {});
    }
  }
  tirar(x: Envio) { if (!x.anexo) x.cancelar?.(); this.mudar({ anexos: this.anexos.filter((a) => a !== x) }); }
}

export function useEscrita(e: Escrita) { useSyncExternalStore(e.ouvir, e.foto); }
