import { api } from "./api";
import { tr } from "./idioma";

// Chaves de acesso (passkeys). As extensões dos gerenciadores de senha trocam a credencial do navegador
// por uma delas, que nem sempre sabe virar JSON: por isso a conversão é feita aqui.
const texto = (b: ArrayBuffer | null | undefined) => (b ? btoa(Array.from(new Uint8Array(b), (x) => String.fromCharCode(x)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : undefined);
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

interface Descrita { id: string; type: "public-key"; transports?: AuthenticatorTransport[] }
interface OpcoesUsar { challenge: string; rpId: string; timeout?: number; userVerification?: UserVerificationRequirement; allowCredentials?: Descrita[] }
interface OpcoesCriar extends Omit<PublicKeyCredentialCreationOptions, "challenge" | "user" | "excludeCredentials"> { challenge: string; user: { id: string; name: string; displayName: string }; excludeCredentials?: Descrita[] }
export interface Prova { ficha: string; resposta: object }

/** Só existem em HTTPS e em um endereço com nome: o navegador não aceita um IP. */
export const aceitaChaves = () => window.isSecureContext && typeof PublicKeyCredential === "function" && !!navigator.credentials && !/^[\d.]+$|:/.test(location.hostname);

const lista = (l?: Descrita[]) => l?.map((c) => ({ ...c, id: bytes(c.id) }));

/** Desistir não é erro: a janela do navegador ou do gerenciador só foi fechada. */
export class Desistiu extends Error {}

function explicar(e: unknown): never {
  const n = (e as Error).name;
  if (n === "NotAllowedError" || n === "AbortError") throw new Desistiu();
  if (n === "InvalidStateError") throw new Error(tr("Este aparelho ou gerenciador já tem uma chave de acesso desta conta."));
  if (n === "ErroApi" || e instanceof TypeError) throw e;
  throw new Error(tr("Não foi possível usar a chave de acesso neste navegador."));
}

/** Pede a resposta de uma chave. `sozinha`: o navegador a oferece no campo do usuário, sem abrir janela. `painel`: a do administrador. */
export async function usarChave(sinal?: AbortSignal, sozinha = false, painel = false): Promise<Prova> {
  const { ficha, opcoes } = await api<{ ficha: string; opcoes: OpcoesUsar }>("POST", painel ? "/admin/entrar/chave/opcoes" : "/login/chave/opcoes", undefined, sinal);
  try {
    const c = (await navigator.credentials.get({ signal: sinal, ...(sozinha && { mediation: "conditional" as const }), publicKey: { ...opcoes, challenge: bytes(opcoes.challenge), allowCredentials: lista(opcoes.allowCredentials) } })) as PublicKeyCredential | null;
    if (!c) throw new Desistiu();
    const r = c.response as AuthenticatorAssertionResponse;
    return { ficha, resposta: { id: c.id, rawId: texto(c.rawId), type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: texto(r.clientDataJSON), authenticatorData: texto(r.authenticatorData), signature: texto(r.signature), userHandle: texto(r.userHandle) } } };
  } catch (e) { if (e instanceof Desistiu) throw e; explicar(e); }
}

export const ofereceSozinha = async () => aceitaChaves() && !!(await PublicKeyCredential.isConditionalMediationAvailable?.().catch(() => false));

export async function criarChave({ ficha, opcoes }: { ficha: string; opcoes: OpcoesCriar }): Promise<Prova> {
  try {
    const c = (await navigator.credentials.create({ publicKey: { ...opcoes, challenge: bytes(opcoes.challenge), user: { ...opcoes.user, id: bytes(opcoes.user.id) }, excludeCredentials: lista(opcoes.excludeCredentials) } })) as PublicKeyCredential | null;
    if (!c) throw new Desistiu();
    const r = c.response as AuthenticatorAttestationResponse;
    return { ficha, resposta: { id: c.id, rawId: texto(c.rawId), type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: texto(r.clientDataJSON), attestationObject: texto(r.attestationObject), transports: r.getTransports?.() ?? [] } } };
  } catch (e) { if (e instanceof Desistiu) throw e; explicar(e); }
}
export type PedidoCriar = Parameters<typeof criarChave>[0];
