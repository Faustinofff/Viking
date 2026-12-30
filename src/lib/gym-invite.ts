// ============================================================
// VIKING — CONTEXTO FIRMADO DE INVITACIÓN A GIMNASIO (servidor)
// ============================================================
// El enlace público /g/<slug> debe sobrevivir a Google OAuth, onboarding y
// creación de perfil sin depender de estado React ni de localStorage (que no
// sobrevive a un cambio de origen www/apex ni a un redirect de Supabase).
//
// La invitación se firma con HMAC-SHA256 usando un secreto ONLY-server. El
// navegador no puede fabricar ni alterar el slug: /api/gym/join siempre
// re-resuelve el gimnasio en BD y valida que el coach tenga gym_enabled.
// Compatible con Edge Runtime (middleware) y Node (route handlers).

import { normalizeGymSlug } from "@/lib/gym";

export const GYM_INVITE_COOKIE = "viking_gym_invite";
export const GYM_INVITE_TTL_SECONDS = 60 * 60 * 24; // 24 h

export interface InviteCookieDeleteOptions {
  name: string;
  path: string;
  domain?: string;
}

function getSecretBytes(): Uint8Array<ArrayBuffer> {
  const secret =
    process.env.GYM_INVITE_SECRET ??
    process.env.SUPABASE_SECRET_KEY ??
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    "";
  if (!secret) {
    throw new Error("No hay secreto de servidor para firmar invitaciones de gimnasio");
  }
  return Uint8Array.from(new TextEncoder().encode(secret));
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array | null {
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function hmac(payload: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    getSecretBytes(),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
}

/** Firma un slug válido. Sólo contiene slug + expiración (ningún dato personal). */
export async function signGymInvite(
  rawSlug: string,
  ttlSeconds: number = GYM_INVITE_TTL_SECONDS
): Promise<string | null> {
  const slug = normalizeGymSlug(rawSlug);
  if (!slug) return null;
  const payload = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({ s: slug, e: Math.floor(Date.now() / 1000) + ttlSeconds })
    )
  );
  const signature = await hmac(payload);
  return `${payload}.${toBase64Url(signature)}`;
}

/** Verifica firma, expiración y formato. Devuelve el slug o null. */
export async function verifyGymInvite(token: string | null | undefined): Promise<string | null> {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sigB64] = parts;
  const providedSig = fromBase64Url(sigB64);
  if (!providedSig || providedSig.length !== 32) return null;
  const expectedSig = await hmac(payload);
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= providedSig[i] ^ expectedSig[i];
  if (diff !== 0) return null;

  const decoded = fromBase64Url(payload);
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(decoded));
    if (typeof parsed?.s !== "string" || typeof parsed?.e !== "number") return null;
    if (parsed.e < Math.floor(Date.now() / 1000)) return null;
    return normalizeGymSlug(parsed.s);
  } catch {
    return null;
  }
}

/**
 * Comparte la cookie entre `www.viking-fit.com` y `viking-fit.com`.
 * En localhost / IP no fija Domain (cookie host-only).
 */
export function inviteCookieDomain(host: string | null | undefined): string | undefined {
  if (!host) return undefined;
  const hostname = host.split(":")[0].toLowerCase();
  if (hostname === "localhost" || hostname === "127.0.0.1" || !hostname.includes(".")) {
    return undefined;
  }
  const parts = hostname.split(".");
  // www.viking-fit.com → viking-fit.com ; viking-fit.com → viking-fit.com
  const root = parts.length >= 3 && parts[parts.length - 3] === "www"
    ? parts.slice(1).join(".")
    : hostname;
  return root || undefined;
}

export function inviteCookieSetOptions(host: string | null | undefined) {
  const domain = inviteCookieDomain(host);
  return {
    name: GYM_INVITE_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: GYM_INVITE_TTL_SECONDS,
    ...(domain ? { domain } : {}),
  };
}

export function inviteCookieDeleteOptions(host: string | null | undefined): InviteCookieDeleteOptions {
  const domain = inviteCookieDomain(host);
  return {
    name: GYM_INVITE_COOKIE,
    path: "/",
    ...(domain ? { domain } : {}),
  };
}
