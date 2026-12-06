// Meta Pixel (solo navegador). Centraliza el envío de eventos para evitar
// llamadas inseguras a `fbq` repartidas por el código.
//
// Flujo y garantías:
//   1. La decisión "¿es registro nuevo?" es PURA y vive en
//      `meta-pixel-core.ts` (`user_metadata.rol` ausente = registro nuevo).
//      No depende de `profiles`, `created_at` ni localStorage.
//   2. El evento se dispara sólo después de que `createProfile` terminó sin
//      error (lo controla el onboarding).
//   3. Se espera de forma ACOTADA a que `window.fbq` exista antes de enviar:
//      si el script del Pixel todavía no se inyectó, no se pierde en silencio.
//   4. Si aun así no está disponible, el evento queda PENDIENTE en localStorage
//      y se reintenta solo cuando el Pixel carga (mismo `eventID`).
//   5. Se marca como enviado únicamente DESPUÉS de encolar en `fbq`.
//   6. Logs `[meta-pixel]` claros (sin tokens ni datos sensibles).

import {
  decideCompleteRegistration,
  isReusableEventId,
  type CrDecision,
  type MetaUserLike,
} from "./meta-pixel-core";

declare global {
  interface Window {
    // La librería fbevents.js define `fbq` como global en runtime.
    fbq?: (...args: unknown[]) => void;
  }
}

/** ID del pixel de Viking. Centralizado para evitar duplicar el literal. */
export const META_PIXEL_ID = "1103556165749547";

// Registros por usuario. `viking_meta_cr_fired` = ya encolado; `..._pending`
// = faltó el Pixel y hay que reintentar. Ambos guardan { eventId, at }.
const SENT_KEY = "viking_meta_cr_fired";
const PENDING_KEY = "viking_meta_cr_pending";
const MAX_RECORDS = 100;
const FBQ_WAIT_MS = 5000;
const PENDING_RETRY_WINDOW_MS = 60_000;

type LocalRecord = { eventId: string; at: number };

export type TrackResult = {
  sent: boolean;
  reason: CrDecision["reason"] | "fbq-unavailable" | "fbq-error";
  eventId?: string;
};

function log(msg: string): void {
  try {
    // Diagnóstico. No se registran tokens ni información sensible.
    console.info(`[meta-pixel] ${msg}`);
  } catch {
    // console no disponible: no romper el flujo.
  }
}

function shortId(userId: string): string {
  return userId.slice(0, 8);
}

function readMap(key: string): Record<string, LocalRecord> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, LocalRecord> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v === "object") {
        const rec = v as Record<string, unknown>;
        const at = typeof rec.at === "number" ? rec.at : 0;
        const eventId = isReusableEventId(rec.eventId) ? rec.eventId : "";
        if (eventId) out[k] = { eventId, at };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeMap(key: string, map: Record<string, LocalRecord>): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(map)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, MAX_RECORDS);
    window.localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // localStorage no disponible (modo privado, etc.): el flujo no se rompe.
    // El evento igual se intenta enviar; sólo se pierde la deduplicación local.
  }
}

function getRecord(key: string, userId: string): LocalRecord | null {
  return readMap(key)[userId] ?? null;
}

function setRecord(key: string, userId: string, rec: LocalRecord): void {
  const map = readMap(key);
  map[userId] = rec;
  writeMap(key, map);
}

function removeRecord(key: string, userId: string): void {
  const map = readMap(key);
  if (map[userId]) {
    delete map[userId];
    writeMap(key, map);
  }
}

function generateEventId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // fallthrough
  }
  return `cr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function fbqReady(): boolean {
  return typeof window !== "undefined" && typeof window.fbq === "function";
}

/** Espera acotada a que el script del Pixel defina `window.fbq`. */
function waitForFbq(timeoutMs = FBQ_WAIT_MS): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (fbqReady()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (fbqReady()) {
        resolve(true);
        return;
      }
      if (Date.now() - started >= timeoutMs) {
        resolve(false);
        return;
      }
      window.setTimeout(tick, 100);
    };
    tick();
  });
}

/** Encola el evento en el Pixel. Devuelve `true` sólo si `fbq` lo aceptó. */
function sendToPixel(eventId: string): boolean {
  const fbq = typeof window !== "undefined" ? window.fbq : undefined;
  if (typeof fbq !== "function") return false;
  try {
    fbq("track", "CompleteRegistration", {}, { eventID: eventId });
    return true;
  } catch (err) {
    log(`falló fbq al encolar: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

/**
 * Intenta disparar `CompleteRegistration`. Es idempotente y no bloquea más de
 * lo necesario: si el Pixel tarda en cargar, espera de forma acotada y, si no
 * aparece, deja el evento PENDIENTE para reintento (mismo `eventID`).
 */
export async function trackCompleteRegistration(
  user: MetaUserLike | null | undefined
): Promise<TrackResult> {
  if (typeof window === "undefined") {
    log("omitido: sin window (SSR)");
    return { sent: false, reason: "no-user" };
  }

  const decision = decideCompleteRegistration(user);
  const userId = user?.id ?? "";
  const diag = user?.id
    ? `usuario ${shortId(user.id)}; rol=${String(user.user_metadata?.rol ?? "sin rol")}; created_at=${user.created_at ?? "n/d"}`
    : "sin usuario";

  if (!decision.shouldSend) {
    log(`omitido: ${decision.reason} (${diag})`);
    return { sent: false, reason: decision.reason };
  }
  if (!userId) {
    log(`omitido: no-user-id (${diag})`);
    return { sent: false, reason: "no-user-id" };
  }

  // Reutilizar el eventID de un intento previo permite reintentar sin duplicar
  // (Meta deduplica por eventID). Esto evita que un localStorage "viejo" haga
  // perder el evento: ya no bloquea el envío, sólo reutiliza el identificador.
  const previous = getRecord(SENT_KEY, userId) ?? getRecord(PENDING_KEY, userId);
  const eventId = previous?.eventId ?? generateEventId();

  const ready = await waitForFbq();
  if (!ready) {
    setRecord(PENDING_KEY, userId, { eventId, at: Date.now() });
    log(
      `fbq no disponible tras ${FBQ_WAIT_MS}ms: CompleteRegistration PENDIENTE para reintento (${shortId(userId)}, eventID ${eventId})`
    );
    return { sent: false, reason: "fbq-unavailable", eventId };
  }

  if (!sendToPixel(eventId)) {
    setRecord(PENDING_KEY, userId, { eventId, at: Date.now() });
    log(
      `fbq falló al encolar: queda PENDIENTE para reintento (${shortId(userId)}, eventID ${eventId})`
    );
    return { sent: false, reason: "fbq-error", eventId };
  }

  setRecord(SENT_KEY, userId, { eventId, at: Date.now() });
  removeRecord(PENDING_KEY, userId);
  log(
    `ENCOLADO CompleteRegistration (${shortId(userId)}, eventID ${eventId}, motivo ${decision.reason})`
  );
  return { sent: true, reason: decision.reason, eventId };
}

let flushScheduled = false;

/**
 * Reintenta los eventos pendientes (por falta de `fbq`). Si el Pixel todavía
 * no cargó, programa reintentos acotados (máx. 60s) sin bloquear la UI.
 */
export function flushPendingCompleteRegistrations(): void {
  if (typeof window === "undefined") return;
  const pending = readMap(PENDING_KEY);
  const ids = Object.keys(pending);
  if (ids.length === 0) return;

  if (!fbqReady()) {
    scheduleFlush();
    return;
  }

  for (const userId of ids) {
    const rec = pending[userId];
    if (!isReusableEventId(rec.eventId)) continue;
    if (sendToPixel(rec.eventId)) {
      setRecord(SENT_KEY, userId, { eventId: rec.eventId, at: Date.now() });
      removeRecord(PENDING_KEY, userId);
      log(
        `reintento OK: CompleteRegistration encolado (${shortId(userId)}, eventID ${rec.eventId})`
      );
    }
  }
}

function scheduleFlush(): void {
  if (flushScheduled || typeof window === "undefined") return;
  flushScheduled = true;
  const started = Date.now();
  const tick = () => {
    if (typeof window === "undefined") {
      flushScheduled = false;
      return;
    }
    if (fbqReady() || Date.now() - started > PENDING_RETRY_WINDOW_MS) {
      flushScheduled = false;
      flushPendingCompleteRegistrations();
      return;
    }
    window.setTimeout(tick, 500);
  };
  window.setTimeout(tick, 500);
}

/**
 * Instala el reintento de pendientes una vez por carga de la app. Se llama
 * desde `AuthProvider` (componente global) para cubrir también el caso de una
 * recarga completa con eventos pendientes en localStorage.
 */
export function installMetaPixelFlush(): void {
  if (typeof window === "undefined") return;
  const run = () => flushPendingCompleteRegistrations();
  if (typeof document !== "undefined" && document.readyState === "complete") {
    run();
  } else if (typeof window !== "undefined") {
    window.addEventListener("load", run, { once: true });
  }
  scheduleFlush();
}
