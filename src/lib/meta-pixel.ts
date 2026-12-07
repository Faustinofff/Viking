// Meta Pixel (solo navegador). Centraliza el envío de eventos para evitar
// llamadas inseguras a `fbq` repartidas en el código.
//
// Flujo y garantías:
//   1. La decisión "¿es registro nuevo?" es PURA y vive en
//      `meta-pixel-core.ts`. Idempotencia real: `user_metadata.meta_cr_sent_at`
//      (se escribe sólo cuando el Pixel aceptó el evento). `created_at` reciente
//      recupera altas nuevas aunque ya tengan `rol`; sin `rol` también se envía.
//   2. El evento se dispara sólo después de que `createProfile` terminó sin
//      error (lo controla el onboarding).
//   3. Se espera de forma ACOTADA a que `window.fbq` exista antes de enviar:
//      si el script del Pixel todavía no se inyectó, no se pierde en silencio.
//   4. Concurrencia entre pestañas: se serializa por `userId` con Web Locks
//      (`navigator.locks`). Si el navegador no la soporta, se usa un lease en
//      localStorage con token + expiración (fallback best-effort). Dentro del
//      lock se re-lee el registro `SENT`: si otra pestaña ya encoló, se omite.
//   5. El `eventID` es estable por `userId` (`cr_<userId>`), pero NO se usa como
//      garantía de deduplicación browser-browser: Meta sólo deduplica entre
//      Pixel y Conversions API. Ver `completeRegistrationEventId` en el core.
//   6. Si `fbq` no está disponible, el evento queda PENDIENTE y se reintenta
//      solo cuando el Pixel carga (mismo `eventID`).
//   7. Se marca como enviado únicamente DESPUÉS de encolar en `fbq`. Si ya hay
//      un registro local `SENT`, no se vuelve a llamar a `fbq` (no duplica).
//   8. La API pública nunca rechaza: un fallo de Meta no puede bloquear el
//      onboarding. Logs `[meta-pixel]` claros (sin tokens ni datos sensibles).

import {
  completeRegistrationEventId,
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
const LEASE_PREFIX = "viking_meta_cr_lease:";
const MAX_RECORDS = 100;
const FBQ_WAIT_MS = 5000;
const PENDING_RETRY_WINDOW_MS = 60_000;
const LEASE_MS = 10_000;
const LEASE_WAIT_MS = 2_000;

type LocalRecord = { eventId: string; at: number };
type LeaseRecord = { token: string; expires: number };

export type TrackResult = {
  sent: boolean;
  reason: CrDecision["reason"] | "fbq-unavailable" | "fbq-error";
  eventId?: string;
  /** Momento en que el evento se encoló (para `meta_cr_sent_at`). */
  sentAt?: number;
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

function storageGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Sin localStorage no hay lease; se sigue con el flujo best-effort.
  }
}

function storageRemove(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // noop
  }
}

function generateToken(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // fallthrough
  }
  return `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function readLease(userId: string): LeaseRecord | null {
  const raw = storageGet(LEASE_PREFIX + userId);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LeaseRecord>;
    if (typeof parsed.token !== "string" || typeof parsed.expires !== "number") {
      return null;
    }
    return { token: parsed.token, expires: parsed.expires };
  } catch {
    return null;
  }
}

function writeLease(userId: string, rec: LeaseRecord): void {
  storageSet(LEASE_PREFIX + userId, JSON.stringify(rec));
}

function clearLease(userId: string, token: string): void {
  const current = readLease(userId);
  if (current?.token === token) storageRemove(LEASE_PREFIX + userId);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve();
      return;
    }
    window.setTimeout(resolve, ms);
  });
}

/**
 * Fallback sin Web Locks: lease en localStorage con token y expiración. Se
 * escribe el token y se vuelve a leer tras un pequeño jitter para detectar si
 * otra pestaña lo pisó. No es atómico entre procesos, pero es acotado y, dentro
 * de la sección crítica, `runTrackLocked` vuelve a chequear `SENT`.
 */
async function withLocalLease<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const token = generateToken();
  const deadline = Date.now() + LEASE_WAIT_MS;

  while (Date.now() < deadline) {
    const current = readLease(userId);
    const now = Date.now();
    if (!current || current.expires <= now) {
      writeLease(userId, { token, expires: now + LEASE_MS });
      // Dejar que una pestaña competidora escriba antes de confirmar.
      await delay(15 + Math.floor(Math.random() * 25));
      const confirmed = readLease(userId);
      if (confirmed?.token === token) {
        try {
          return await fn();
        } finally {
          clearLease(userId, token);
        }
      }
    }
    await delay(30 + Math.floor(Math.random() * 50));
  }

  log(`no se pudo obtener lease local (${shortId(userId)}): intento best-effort`);
  return fn();
}

type NavigatorLocks = {
  request<T>(
    name: string,
    options: { mode: "exclusive" },
    callback: () => Promise<T>
  ): Promise<T>;
};

function getNavigatorLocks(): NavigatorLocks | null {
  try {
    if (typeof navigator === "undefined") return null;
    const locks = (navigator as Navigator & { locks?: NavigatorLocks }).locks;
    return locks && typeof locks.request === "function" ? locks : null;
  } catch {
    return null;
  }
}

/**
 * Serializa el envío por usuario. Web Locks es la protección primaria entre
 * pestañas; si no existe o falla, usa el lease local. El callback está acotado
 * (espera máxima de `fbq` + envío síncrono), así que no se retiene el lock
 * indefinidamente.
 */
async function withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const locks = getNavigatorLocks();
  if (locks) {
    let ran = false;
    try {
      return await locks.request(
        `viking-meta-cr:${userId}`,
        { mode: "exclusive" },
        async () => {
          ran = true;
          return fn();
        }
      );
    } catch (err) {
      if (ran) throw err;
      log(
        `Web Locks no disponible/falló (${
          err instanceof Error ? err.message : String(err)
        }): uso lease local`
      );
    }
  }
  return withLocalLease(userId, fn);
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
 * Envíos en curso por usuario (misma pestaña). Es una optimización para evitar
 * trabajo duplicado; la protección real entre pestañas es `withUserLock`.
 */
const inFlight = new Map<string, Promise<TrackResult>>();

async function runTrackLocked(
  userId: string,
  decision: CrDecision
): Promise<TrackResult> {
  // Otra pestaña pudo haberlo encolado mientras esperábamos el lock.
  const already = getRecord(SENT_KEY, userId);
  if (already) {
    log(
      `omitido: ya encolado en este navegador (${shortId(userId)}, eventID ${
        already.eventId
      })`
    );
    return {
      sent: true,
      reason: "already-sent",
      eventId: already.eventId,
      sentAt: already.at,
    };
  }

  // Reutilizar el eventID de un intento pendiente conserva el reintento. Para
  // un alta nueva se usa el ID estable por userId.
  const pending = getRecord(PENDING_KEY, userId);
  const eventId = pending?.eventId ?? completeRegistrationEventId(userId);

  // Reclamar el eventID ANTES de esperar al Pixel. Si la pestaña se cierra, el
  // pendiente queda para el reintento con este mismo ID.
  setRecord(PENDING_KEY, userId, { eventId, at: Date.now() });

  const ready = await waitForFbq();
  if (!ready) {
    log(
      `fbq no disponible tras ${FBQ_WAIT_MS}ms: CompleteRegistration PENDIENTE para reintento (${shortId(
        userId
      )}, eventID ${eventId})`
    );
    return { sent: false, reason: "fbq-unavailable", eventId };
  }

  if (!sendToPixel(eventId)) {
    log(
      `fbq falló al encolar: queda PENDIENTE para reintento (${shortId(
        userId
      )}, eventID ${eventId})`
    );
    return { sent: false, reason: "fbq-error", eventId };
  }

  const at = Date.now();
  setRecord(SENT_KEY, userId, { eventId, at });
  removeRecord(PENDING_KEY, userId);
  log(
    `ENCOLADO CompleteRegistration (${shortId(userId)}, eventID ${eventId}, motivo ${
      decision.reason
    })`
  );
  return { sent: true, reason: decision.reason, eventId, sentAt: at };
}

/**
 * Intenta disparar `CompleteRegistration`. Es idempotente, serializa pestañas
 * y no bloquea más de lo necesario. Nunca rechaza: ante cualquier error
 * inesperado devuelve `sent: false` para no romper el onboarding.
 */
export function trackCompleteRegistration(
  user: MetaUserLike | null | undefined
): Promise<TrackResult> {
  if (typeof window === "undefined") {
    log("omitido: sin window (SSR)");
    return Promise.resolve({ sent: false, reason: "no-user" });
  }

  const decision = decideCompleteRegistration(user);
  const userId = user?.id ?? "";

  if (!decision.shouldSend) {
    log(
      `omitido: ${decision.reason} (usuario ${
        userId ? shortId(userId) : "sin usuario"
      }; rol=${String(user?.user_metadata?.rol ?? "sin rol")}; created_at=${
        user?.created_at ?? "n/d"
      })`
    );
    return Promise.resolve({ sent: false, reason: decision.reason });
  }
  if (!userId) {
    log("omitido: no-user-id");
    return Promise.resolve({ sent: false, reason: "no-user-id" });
  }

  const running = inFlight.get(userId);
  if (running) {
    log(`reutiliza envío en curso (${shortId(userId)})`);
    return running;
  }

  const promise: Promise<TrackResult> = withUserLock(userId, () =>
    runTrackLocked(userId, decision)
  )
    .catch((err) => {
      log(
        `error inesperado en CompleteRegistration: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
      return { sent: false, reason: "fbq-error" as const };
    })
    .finally(() => {
      if (inFlight.get(userId) === promise) inFlight.delete(userId);
    });
  inFlight.set(userId, promise);
  return promise;
}

let flushScheduled = false;

/**
 * Reintenta los eventos pendientes (por falta de `fbq`). Si el Pixel todavía
 * no cargó, programa reintentos acotados (máx. 60s) sin bloquear la UI. Usa el
 * mismo lock por usuario para no competir con un onboarding en curso.
 */
export async function flushPendingCompleteRegistrations(): Promise<void> {
  if (typeof window === "undefined") return;
  const pending = readMap(PENDING_KEY);
  const ids = Object.keys(pending);
  if (ids.length === 0) return;

  if (!fbqReady()) {
    scheduleFlush();
    return;
  }

  await Promise.all(
    ids.map(async (userId) => {
      try {
        await withUserLock(userId, async () => {
          // Otra pestaña pudo encolarlo: no reenviar.
          if (getRecord(SENT_KEY, userId)) {
            removeRecord(PENDING_KEY, userId);
            return;
          }
          const rec = getRecord(PENDING_KEY, userId);
          if (!rec || !isReusableEventId(rec.eventId)) return;
          if (sendToPixel(rec.eventId)) {
            setRecord(SENT_KEY, userId, { eventId: rec.eventId, at: Date.now() });
            removeRecord(PENDING_KEY, userId);
            log(
              `reintento OK: CompleteRegistration encolado (${shortId(
                userId
              )}, eventID ${rec.eventId})`
            );
          }
        });
      } catch (err) {
        log(
          `reintento falló para ${shortId(userId)}: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    })
  );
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
      void flushPendingCompleteRegistrations();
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
  const run = () => {
    void flushPendingCompleteRegistrations();
  };
  if (typeof document !== "undefined" && document.readyState === "complete") {
    run();
  } else if (typeof window !== "undefined") {
    window.addEventListener("load", run, { once: true });
  }
}
