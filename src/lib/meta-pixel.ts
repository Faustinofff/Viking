// Meta Pixel (solo navegador). Centraliza el envío de eventos para evitar
// llamadas inseguras a `fbq` repartidas por el código.
//
// - La detección de "registro nuevo" se basa en `user.created_at`: Google
//   OAuth crea el registro de auth en el momento del primer ingreso, por lo
//   que una cuenta recién creada es una señal inequívoca de alta nueva,
//   INDEPENDIENTE de si el perfil ya se creó por otra vía (p. ej. AuthProvider).
// - El envío es idempotente por usuario (localStorage): exactamente una vez.
// - Incluye logs de diagnóstico claros (sin tokens ni datos sensibles).

declare global {
  interface Window {
    // La librería fbevents.js define `fbq` como global en runtime.
    fbq?: (...args: unknown[]) => void;
  }
}

/** ID del pixel de Viking. Centralizado para evitar duplicar el literal. */
export const META_PIXEL_ID = "1103556165749547";

/**
 * Ventana para considerar una cuenta como "recién creada". El alta por Google
 * OAuth crea auth.users en el primer ingreso y el onboarding es inmediato, por
 * lo que una ventana generosa cubre cualquier registro real sin confundir a un
 * usuario existente que inicia sesión (su created_at es siempre más viejo).
 */
export const NEW_ACCOUNT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

// Clave de idempotencia: mapa { userId: timestamp } con los usuarios que ya
// dispararon CompleteRegistration en este navegador.
const CR_FIRED_KEY = "viking_meta_cr_fired";
const CR_FIRED_MAX = 50;

function log(msg: string): void {
  try {
    // Diagnóstico temporal. No se registran tokens ni información sensible.
    console.info(`[meta-pixel] ${msg}`);
  } catch {
    // console no disponible: no romper el flujo.
  }
}

function shortId(userId: string): string {
  return userId.slice(0, 8);
}

function readCrFired(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(CR_FIRED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function writeCrFired(set: Record<string, number>): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(set).sort((a, b) => b[1] - a[1]).slice(0, CR_FIRED_MAX);
    window.localStorage.setItem(CR_FIRED_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // localStorage no disponible (modo privado, etc.): la idempotencia se
    // pierde para esa sesión, pero el flujo principal nunca debe romperse.
  }
}

function hasCompletedRegistration(userId: string): boolean {
  if (!userId) return false;
  return Boolean(readCrFired()[userId]);
}

function generateEventId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // fallthrough
  }
  return `cr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Señal inequívoca de cuenta recién creada (independiente del perfil).
 * Devuelve `true` solo si `created_at` está dentro de la ventana de registro
 * nuevo. Un usuario existente que inicia sesión nunca califica.
 */
export function isNewlyRegisteredUser(user: { created_at?: string | null } | null | undefined): boolean {
  if (!user?.created_at) return false;
  const created = new Date(user.created_at).getTime();
  if (!Number.isFinite(created)) return false;
  return Date.now() - created < NEW_ACCOUNT_WINDOW_MS;
}

/**
 * Dispara CompleteRegistration si y solo si la cuenta es un alta nueva y no se
 * encoló antes en este navegador. Devuelve `true` si encoló el evento.
 *
 * Solo marca como "enviado" después de encolar correctamente en `fbq`; si
 * `fbq` no está disponible o lanza, NO se marca y se puede reintentar.
 */
export function trackCompleteRegistration(
  user: { id?: string | null; created_at?: string | null } | null | undefined
): boolean {
  if (typeof window === "undefined") {
    log("omitido: sin ventana (SSR)");
    return false;
  }
  const userId = user?.id ?? "";
  if (!userId) {
    log("omitido: userId vacío");
    return false;
  }
  if (hasCompletedRegistration(userId)) {
    log(`omitido: ya fue encolado para ${shortId(userId)}`);
    return false;
  }
  if (!isNewlyRegisteredUser(user)) {
    log(`omitido: no es alta nueva (created_at fuera de ventana) para ${shortId(userId)}`);
    return false;
  }
  if (typeof window.fbq !== "function") {
    log("omitido: window.fbq no está disponible");
    return false;
  }

  try {
    const eventId = generateEventId();
    window.fbq("track", "CompleteRegistration", {}, { eventID: eventId });
    const set = readCrFired();
    set[userId] = Date.now();
    writeCrFired(set);
    log(`encolado CompleteRegistration para ${shortId(userId)} (eventID ${eventId})`);
    return true;
  } catch (err) {
    log(`falló al encolar: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}