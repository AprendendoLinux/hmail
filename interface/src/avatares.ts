import { useSyncExternalStore } from "react";
import { ler } from "./api";

// Fotos de quem usa o Hmail neste servidor: endereço → versão da foto.
let fotos: Record<string, string> = {}, meus = new Set<string>(), eu = "";
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

export function carregarFotos() { ler<Record<string, string>>("/avatares").then((x) => { fotos = x; avisar(); }, () => {}); }
/** Os endereços da própria pessoa: o da conta e os de envio. */
export function meusEnderecos(conta: string, outros: string[]) { eu = conta; meus = new Set([conta, ...outros]); }
export const souEu = (email: string) => meus.has(email);
export function useFoto(email: string) {
  const e = email.toLowerCase(), dono = meus.has(e) ? eu : e;
  const v = useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => fotos[dono]);
  return v ? `/api/avatares/${encodeURIComponent(dono)}?v=${v}` : "";
}
