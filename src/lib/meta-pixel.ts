// Meta Pixel (solo navegador). Centraliza el envío de eventos para evitar
// llamadas inseguras a `fbq` repartidas en el código.
//
// SEMÁNTICA (importante):
//   - "Pixel listo" = la librería REAL de Meta cargó (`fbq.callMethod` o
//     `fbq.getState`). El stub del snippet define `fbq` y `fbq.loaded = true`
//     desde el primer instante, por eso NO alcanza con `typeof fbq ===
//     "function"` ni con `fbq.loaded`.
//   - "Despachado" = llamamos a `fbq('track', ...)` sobre la librería real sin
//     excepción. NO significa entrega confirmada: Meta Pixel no expone callback
//     ni promesa de recepción y `fbq()` no confirma el request HTTP.
//   - "Recibido por Meta" no puede garantizarse desde este código sin
//     Conversions API (que hoy no está configurada).
//   - `meta_cr_dispatched_at` se escribe SOLO cuando el evento fue despachado a
//     la librería real. No es prueba de recepción.
//
// Flujo y garantías:
//   1. La decisión "¿es registro nuevo?" es PURA y vive en
//      `meta-pixel-core.ts`.
//   2. El evento se dispara sólo después de que `createProfile` terminó sin
//      error (lo controla el onboarding).
//   3. Se espera de forma ACOTADA a que la librería real esté lista:
//      - flujo interactivo: 1.500 ms;
//      - flush en background: 8.000 ms.
//      Si el stub está presente pero `fbevents.js` no cargó (bloqueo, red o
//      timeout), el evento queda PENDIENTE. Nunca se llama al stub.
//   4. Concurrencia entre pestañas: se serializa por `userId` con Web Locks
//      (`navigator.locks`). Si el navegador no la soporta, se usa un lease en
//      localStorage con token + expiración (fallback best-effort). Dentro del
//      lock se re-lee el registro local de despacho: si otra pestaña ya
//      despachó, se omite.
//   5. El `eventID` es estable por `userId` (`cr_<userId>`). Meta sólo
//      deduplica Pixel <-> Conversions API, NO dos eventos de navegador; ver
//      `completeRegistrationEventId` en el core.
//   6. Si la librería no está lista, el evento queda PENDIENTE y se reintenta
//      con el MISMO `eventID` cuando el Pixel carga. Los pendientes vencen a
//      los 7 días: se descartan con log explícito y NO se marcan como
//      despachados.
//   7. Después de despachar se espera una gracia breve (~250 ms) para que
//      `fbevents.js` procese su cola antes de una navegación. Es una mitigación,
//      no una confirmación.
//   8. Se marca localmente como despachado únicamente DESPUÉS de llamar a la
//      librería real. Si ya hay registro local o marcador server-side, no se
//      vuelve a llamar a `fbq` (no duplica en el mismo navegador).
//   9. La API pública nunca rechaza: un fallo de Meta no puede bloquear el
//      onboarding. Logs `[meta-pixel]` claros (sin tokens ni datos sensibles).

import {
  completeRegistrationEventId,
  decideCompleteRegistration,
  isReusableEventId,
  type CrDecision,
  type MetaUserLike,
} from "./meta-pixel-core";

type FbqFunction = {
  (...args: unknown[]): void;
  /** La librería real lo define al cargar; el stub NO. */
  callMethod?: (...args: unknown[]) => void;
  /** Presente en la librería real; el stub NO lo define. */
  getState?: () => unknown;
  /** El stub también lo pone en `true`: no sirve como señal de carga real. */
  loaded?: boolean;
  queue?: unknown[];
};

declare global {
  interface Window {
    // La librería fbevents.js define `fbq` como global en runtime.
    fbq?: FbqFunction;
    vikingMetaPixel?: {
      recoverCompleteRegistration: (
        userOrId: MetaUserLike | string,
        options?: { confirmDuplicateRisk?: boolean }
      ) => Promise<RecoveryResult>;
      flushPendingCompleteRegistrations: () => Promise<void>;
      isLibraryReady: () => boolean;
    };
    __vikingFbqErrorWatcher?: boolean;
    __vikingMetaFlushInstalled?: boolean;
  }
}

/** ID del pixel de Viking. Centralizado para evitar duplicar el literal. */
export const META_PIXEL_ID = "1103556165749547";

// Registros por usuario. `viking_meta_cr_fired` = ya despachado; `..._pending`
// = falta la librería real y hay que reintentar. Ambos guardan { eventId, at }.
// Se conserva el nombre histórico de la clave para no perder la deduplicación
// local de usuarios que ya tienen registros.
const DISPATCHED_KEY = "viking_meta_cr_fired";
const PENDING_KEY = "viking_meta_cr_pending";
const LEASE_PREFIX = "viking_meta_cr_lease:";
const DEBUG_FLAG_KEY = "viking_meta_debug";
const MAX_RECORDS = 100;

const FBQ_INTERACTIVE_TIMEOUT_MS = 1_500;
const FBQ_BACKGROUND_TIMEOUT_MS = 8_000;
const FBQ_POLL_MS = 100;
const DISPATCH_GRACE_MS = 250;
const PENDING_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PENDING_RETRY_WINDOW_MS = 60_000;
const LEASE_MS = 10_000;
const LEASE_WAIT_MS = 2_000;
const HARD_NAV_DISPATCH_WAIT_MS = 2_500;

type LocalRecord = { eventId: string; at: number };
type LeaseRecord = { token: string; expires: number };
type FbqFailureReason = "timeout" | "script-error" | "unavailable";
type FbqWaitResult = { ready: true } | { ready: false; reason: FbqFailureReason };

export type TrackFailureReason =
  | "no-window"
  | "fbq-unavailable"
  | "fbq-timeout"
  | "fbq-script-error"
  | "fbq-error"
  | "dispatch-failed";

export type TrackResult = {
  /** `true` = despachado a la librería REAL. No confirma recepción por Meta. */
  dispatched: boolean;
  reason: CrDecision["reason"] | TrackFailureReason;
  eventId?: string;
  /** Momento del despacho a la librería (para `meta_cr_dispatched_at`). */
  dispatchedAt?: number;
};

export type RecoveryResult = {
  performed: boolean;
  reason:
    | "debug-disabled"
    | "confirmation-required"
    | "no-user-id"
    | "not-ready"
    | "dispatch-failed"
    | "dispatched";
  eventId?: string;
  dispatchedAt?: number;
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

// ── Detección de la librería real ────────────────────────────────────
// El stub del snippet (layout.tsx) define `window.fbq`, `fbq.loaded = true`,
// `fbq.queue = []` y encola llamadas. Confundirlo con la librería real es lo
// que hacía perder CompleteRegistration. `callMethod`/`getState` sólo existen
// cuando `fbevents.js` ya cargó y procesa la cola.

function isRealFbq(value: unknown): value is FbqFunction {
  if (typeof value !== "function") return false;
  const candidate = value as FbqFunction;
  return (
    typeof candidate.callMethod === "function" ||
    typeof candidate.getState === "function"
  );
}

function fbqReady(): boolean {
  return typeof window !== "undefined" && isRealFbq(window.fbq);
}

let fbqScriptErrorAt = 0;

function isFbeventsScriptError(event: Event): boolean {
  const target = event.target as { src?: unknown } | null;
  const src = typeof target?.src === "string" ? target.src : "";
  return src.includes("fbevents.js");
}

/**
 * Escucha errores de carga de `fbevents.js` (bloqueo por adblock, red, CSP).
 * Los errores de recursos no burbujean, por eso se capturan en fase de captura.
 * Es un watcher persistente para los errores que ocurren después de instalar
 * este módulo. Si el error ocurrió antes (el snippet inline corre antes que el
 * bundle), el timeout acotado igual conserva el pendiente y no llama al stub.
 */
function installFbqErrorWatcher(): void {
  if (typeof window === "undefined") return;
  if (typeof window.addEventListener !== "function") return;
  if (window.__vikingFbqErrorWatcher) return;
  window.__vikingFbqErrorWatcher = true;
  window.addEventListener(
    "error",
    (event) => {
      if (isFbeventsScriptError(event)) {
        fbqScriptErrorAt = Date.now();
        log(
          "fbevents.js no se pudo cargar (bloqueo/red/CSP): se conservarán los pendientes"
        );
      }
    },
    true
  );
}

function waitForFbq(timeoutMs: number): Promise<FbqWaitResult> {
  if (typeof window === "undefined") {
    return Promise.resolve({ ready: false, reason: "unavailable" });
  }
  if (fbqReady()) return Promise.resolve({ ready: true });
  if (fbqScriptErrorAt > 0) {
    return Promise.resolve({ ready: false, reason: "script-error" });
  }

  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (fbqReady()) {
        resolve({ ready: true });
        return;
      }
      if (fbqScriptErrorAt > 0) {
        resolve({ ready: false, reason: "script-error" });
        return;
      }
      const elapsed = Date.now() - started;
      if (elapsed >= timeoutMs) {
        resolve({ ready: false, reason: "timeout" });
        return;
      }
      window.setTimeout(tick, Math.min(FBQ_POLL_MS, timeoutMs - elapsed));
    };
    tick();
  });
}

function mapWaitFailure(reason: FbqFailureReason): TrackFailureReason {
  if (reason === "script-error") return "fbq-script-error";
  if (reason === "timeout") return "fbq-timeout";
  return "fbq-unavailable";
}

/** Llama a la librería REAL. El stub nunca se invoca. */
function dispatchToPixel(eventId: string): boolean {
  const fbq = typeof window !== "undefined" ? window.fbq : undefined;
  if (!isRealFbq(fbq)) {
    log("dispatch bloqueado: fbq es el stub o la librería real no está lista");
    return false;
  }
  try {
    // Meta Pixel no ofrece callback de entrega. Esta llamada sólo entrega el
    // evento a la librería; no confirma el request ni la recepción en Meta.
    fbq("track", "CompleteRegistration", {}, { eventID: eventId });
    return true;
  } catch (err) {
    log(`falló fbq al despachar: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

// ── Barrera de navegación ────────────────────────────────────────────
// AuthProvider hace `window.location.replace` en algunos flujos. Si eso ocurre
// mientras esperamos la librería o durante la gracia posterior al despacho, el
// documento puede destruirse antes de que `fbevents.js` procese el evento.
// Esta barrera permite que las navegaciones duras esperen (acotadamente) a que
// no haya un despacho en curso.

let activeDispatches = 0;
const dispatchIdleWaiters = new Set<() => void>();

function beginDispatch(): void {
  activeDispatches += 1;
}

function endDispatch(): void {
  activeDispatches = Math.max(0, activeDispatches - 1);
  if (activeDispatches === 0) {
    for (const resolve of dispatchIdleWaiters) resolve();
    dispatchIdleWaiters.clear();
  }
}

export function isMetaPixelDispatchInProgress(): boolean {
  return activeDispatches > 0;
}

/**
 * Espera acotada a que no haya un despacho de Pixel en curso. Devuelve `true`
 * si quedó idle, `false` si venció el timeout. Nunca rechaza.
 */
export function waitForMetaPixelDispatch(
  timeoutMs: number = HARD_NAV_DISPATCH_WAIT_MS
): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(true);
  if (activeDispatches === 0) return Promise.resolve(true);

  return new Promise((resolve) => {
    let finished = false;
    let timer: number | undefined;
    const finish = (idle: boolean) => {
      if (finished) return;
      finished = true;
      dispatchIdleWaiters.delete(onIdle);
      if (timer !== undefined && typeof window.clearTimeout === "function") {
        window.clearTimeout(timer);
      }
      resolve(idle);
    };
    const onIdle = () => finish(true);
    dispatchIdleWaiters.add(onIdle);
    timer = window.setTimeout(() => finish(false), timeoutMs);
  });
}

// ── Envío y marcadores ───────────────────────────────────────────────

/**
 * Aviso de despacho para persistir `meta_cr_dispatched_at` en Supabase. Es
 * opcional y best-effort: el marcador local ya evita duplicados en este
 * navegador. No implica confirmación de recepción por Meta.
 */
export type MetaPixelDispatchListener = (
  userId: string,
  dispatchedAt: number
) => void;

const dispatchListeners = new Set<MetaPixelDispatchListener>();

export function onMetaPixelDispatch(
  listener: MetaPixelDispatchListener
): () => void {
  dispatchListeners.add(listener);
  return () => {
    dispatchListeners.delete(listener);
  };
}

function notifyMetaPixelDispatched(userId: string, dispatchedAt: number): void {
  for (const listener of dispatchListeners) {
    try {
      listener(userId, dispatchedAt);
    } catch (err) {
      log(
        `listener de despacho falló: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }
}

function isPendingExpired(rec: LocalRecord | null | undefined, now = Date.now()): boolean {
  if (!rec) return true;
  if (!Number.isFinite(rec.at) || rec.at <= 0) return true;
  return now - rec.at > PENDING_MAX_AGE_MS;
}

/**
 * Despacha a la librería real y, sólo si eso ocurrió, escribe el marcador local
 * y espera la gracia. Si falla, no toca `DISPATCHED_KEY` ni borra el pendiente.
 * La barrera de navegación la maneja el llamador (sección crítica completa).
 */
async function dispatchWithGrace(
  userId: string,
  eventId: string
): Promise<{ dispatched: boolean; at?: number }> {
  if (!dispatchToPixel(eventId)) return { dispatched: false };
  const at = Date.now();
  setRecord(DISPATCHED_KEY, userId, { eventId, at });
  removeRecord(PENDING_KEY, userId);
  notifyMetaPixelDispatched(userId, at);
  // Gracia: deja que fbevents.js procese su cola antes de una navegación.
  // No confirma entrega; sólo reduce la ventana de pérdida.
  await delay(DISPATCH_GRACE_MS);
  return { dispatched: true, at };
}

/** Descarta pendientes vencidos con log explícito. Nunca los marca enviados. */
function discardExpiredPending(now: number): string[] {
  const pending = readMap(PENDING_KEY);
  const fresh: string[] = [];
  for (const [userId, rec] of Object.entries(pending)) {
    if (isPendingExpired(rec, now)) {
      removeRecord(PENDING_KEY, userId);
      log(
        `PENDIENTE descartado por antigüedad > 7 días (${shortId(
          userId
        )}, eventID ${rec.eventId}); NO se marca como despachado`
      );
    } else {
      fresh.push(userId);
    }
  }
  return fresh;
}

/**
 * Fallback sin Web Locks: lease en localStorage con token y expiración. Se
 * escribe el token y se vuelve a leer tras un pequeño jitter para detectar si
 * otra pestaña lo pisó. No es atómico entre procesos, pero es acotado y, dentro
 * de la sección crítica, `runTrackLocked` vuelve a chequear el despacho local.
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
 * (espera máxima de la librería + despacho + gracia), así que no se retiene el
 * lock indefinidamente.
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

/**
 * Envíos en curso por usuario (misma pestaña). Es una optimización para evitar
 * trabajo duplicado; la protección real entre pestañas es `withUserLock`.
 */
const inFlight = new Map<string, Promise<TrackResult>>();

/**
 * Sección crítica completa: desde la espera de la librería hasta la gracia
 * posterior al despacho. La barrera permite que una navegación dura espere
 * (acotadamente) a que esto termine antes de destruir el documento.
 */
async function runTrackLocked(
  userId: string,
  decision: CrDecision
): Promise<TrackResult> {
  beginDispatch();
  try {
    return await runTrackLockedBody(userId, decision);
  } finally {
    endDispatch();
  }
}

async function runTrackLockedBody(
  userId: string,
  decision: CrDecision
): Promise<TrackResult> {
  // Otra pestaña pudo haberlo despachado mientras esperábamos el lock.
  const already = getRecord(DISPATCHED_KEY, userId);
  if (already) {
    log(
      `omitido: ya despachado en este navegador (${shortId(userId)}, eventID ${
        already.eventId
      })`
    );
    return {
      dispatched: true,
      reason: "already-dispatched",
      eventId: already.eventId,
      dispatchedAt: already.at,
    };
  }

  // Reutilizar el eventID de un intento pendiente conserva el reintento. Un
  // pendiente vencido se descarta y no se marca como despachado.
  let pending = getRecord(PENDING_KEY, userId);
  if (pending && isPendingExpired(pending)) {
    removeRecord(PENDING_KEY, userId);
    log(
      `PENDIENTE vencido (> 7 días) descartado antes de reintentar (${shortId(
        userId
      )}, eventID ${pending.eventId})`
    );
    pending = null;
  }
  const eventId = pending?.eventId ?? completeRegistrationEventId(userId);

  // Reclamar el eventID ANTES de esperar al Pixel. Si la pestaña se cierra, el
  // pendiente queda para el reintento con este mismo ID. Si ya existía uno
  // fresco, se conserva su antigüedad original: reintentar no extiende la vida
  // máxima de 7 días.
  setRecord(PENDING_KEY, userId, { eventId, at: pending?.at ?? Date.now() });

  const ready = await waitForFbq(FBQ_INTERACTIVE_TIMEOUT_MS);
  if (!ready.ready) {
    const reason = mapWaitFailure(ready.reason);
    log(
      `Pixel real NO listo (${ready.reason}) tras ${FBQ_INTERACTIVE_TIMEOUT_MS}ms: CompleteRegistration PENDIENTE para reintento (${shortId(
        userId
      )}, eventID ${eventId}). No se llamó al stub ni se marcó como despachado.`
    );
    scheduleFlush();
    return { dispatched: false, reason, eventId };
  }

  const outcome = await dispatchWithGrace(userId, eventId);
  if (!outcome.dispatched) {
    log(
      `falló el despacho a la librería real: queda PENDIENTE para reintento (${shortId(
        userId
      )}, eventID ${eventId})`
    );
    scheduleFlush();
    return { dispatched: false, reason: "dispatch-failed", eventId };
  }

  log(
    `DESPACHADO CompleteRegistration a la librería real (${shortId(
      userId
    )}, eventID ${eventId}, motivo ${decision.reason}). No confirma recepción por Meta.`
  );
  return {
    dispatched: true,
    reason: decision.reason,
    eventId,
    dispatchedAt: outcome.at,
  };
}

/**
 * Intenta disparar `CompleteRegistration`. Es idempotente, serializa pestañas
 * y no bloquea más de lo necesario. Nunca rechaza: ante cualquier error
 * inesperado devuelve `dispatched: false` para no romper el onboarding.
 */
export function trackCompleteRegistration(
  user: MetaUserLike | null | undefined
): Promise<TrackResult> {
  if (typeof window === "undefined") {
    log("omitido: sin window (SSR)");
    return Promise.resolve({ dispatched: false, reason: "no-window" });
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
    return Promise.resolve({ dispatched: false, reason: decision.reason });
  }
  if (!userId) {
    log("omitido: no-user-id");
    return Promise.resolve({ dispatched: false, reason: "no-user-id" });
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
      return { dispatched: false, reason: "fbq-error" as const };
    })
    .finally(() => {
      if (inFlight.get(userId) === promise) inFlight.delete(userId);
    });
  inFlight.set(userId, promise);
  return promise;
}

let flushScheduled = false;

/**
 * Reintenta los eventos pendientes. Espera como máximo 8 s a la librería real
 * en background; si no carga, conserva los pendientes (no los marca enviados).
 * Usa el mismo lock por usuario para no competir con un onboarding en curso.
 */
export async function flushPendingCompleteRegistrations(
  options: { timeoutMs?: number } = {}
): Promise<void> {
  if (typeof window === "undefined") return;

  const freshIds = discardExpiredPending(Date.now());
  if (freshIds.length === 0) return;

  if (!fbqReady()) {
    const timeoutMs = options.timeoutMs ?? FBQ_BACKGROUND_TIMEOUT_MS;
    const ready = await waitForFbq(timeoutMs);
    if (!ready.ready) {
      log(
        `flush: Pixel real no disponible (${ready.reason}) tras ${timeoutMs}ms; pendientes conservados`
      );
      return;
    }
  }

  await Promise.all(
    freshIds.map(async (userId) => {
      try {
        await withUserLock(userId, async () => {
          beginDispatch();
          try {
            // Otra pestaña pudo despacharlo: no reenviar.
            if (getRecord(DISPATCHED_KEY, userId)) {
              removeRecord(PENDING_KEY, userId);
              return;
            }
            const rec = getRecord(PENDING_KEY, userId);
            if (!rec || !isReusableEventId(rec.eventId)) return;
            if (isPendingExpired(rec, Date.now())) {
              removeRecord(PENDING_KEY, userId);
              log(
                `PENDIENTE vencido (> 7 días) descartado durante flush (${shortId(
                  userId
                )}, eventID ${rec.eventId}); NO se marca como despachado`
              );
              return;
            }
            const outcome = await dispatchWithGrace(userId, rec.eventId);
            if (outcome.dispatched) {
              log(
                `reintento DESPACHADO a la librería real (${shortId(
                  userId
                )}, eventID ${rec.eventId}). No confirma recepción por Meta.`
              );
            } else {
              log(
                `reintento: falló el despacho; se conserva PENDIENTE (${shortId(
                  userId
                )}, eventID ${rec.eventId})`
              );
            }
          } finally {
            endDispatch();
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

/**
 * Sondeo acotado: si la librería carga dentro de los próximos 60 s, se hace un
 * flush inmediato. Si no, los pendientes quedan para la próxima carga.
 */
function scheduleFlush(): void {
  if (flushScheduled || typeof window === "undefined") return;
  flushScheduled = true;
  const started = Date.now();
  const tick = () => {
    if (typeof window === "undefined") {
      flushScheduled = false;
      return;
    }
    if (fbqReady()) {
      flushScheduled = false;
      void flushPendingCompleteRegistrations({ timeoutMs: 0 });
      return;
    }
    if (Date.now() - started > PENDING_RETRY_WINDOW_MS) {
      flushScheduled = false;
      log("reintento de pendientes agotado: se conservan para la próxima carga");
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
  if (window.__vikingMetaFlushInstalled) return;
  window.__vikingMetaFlushInstalled = true;
  const run = () => {
    void flushPendingCompleteRegistrations();
  };
  if (typeof document !== "undefined" && document.readyState === "complete") {
    run();
  } else {
    window.addEventListener("load", run, { once: true });
  }
}

// ── Recuperación manual (gated, nunca automática) ────────────────────

/**
 * Recupera un evento histórico de forma MANUAL. Requisitos:
 *   - `localStorage.viking_meta_debug === "1"`;
 *   - confirmación explícita `{ confirmDuplicateRisk: true }`.
 *
 * No se ejecuta sola desde ningún flujo. Antes de despachar advierte que Meta
 * NO garantiza deduplicación entre dos eventos de Pixel del navegador: si el
 * evento original sí llegó, esto puede registrar un duplicado.
 */
export async function recoverCompleteRegistrationManually(
  userOrId: MetaUserLike | string | null | undefined,
  options: { confirmDuplicateRisk?: boolean } = {}
): Promise<RecoveryResult> {
  if (typeof window === "undefined") {
    return { performed: false, reason: "no-user-id" };
  }

  const userId = typeof userOrId === "string" ? userOrId : userOrId?.id ?? "";
  if (!userId) {
    return { performed: false, reason: "no-user-id" };
  }

  if (storageGet(DEBUG_FLAG_KEY) !== "1") {
    log(
      `recuperación manual bloqueada (${shortId(
        userId
      )}): falta localStorage.${DEBUG_FLAG_KEY} = "1"`
    );
    return { performed: false, reason: "debug-disabled" };
  }

  if (options.confirmDuplicateRisk !== true) {
    log(
      `recuperación manual cancelada (${shortId(
        userId
      )}): requiere confirmDuplicateRisk: true. Meta no garantiza deduplicación browser-browser.`
    );
    return { performed: false, reason: "confirmation-required" };
  }

  const pending = getRecord(PENDING_KEY, userId);
  const eventId = pending?.eventId ?? completeRegistrationEventId(userId);
  log(
    `ADVERTENCIA recuperación manual (${shortId(
      userId
    )}, eventID ${eventId}): Meta NO garantiza deduplicación entre dos eventos de Pixel del navegador. Si el original llegó, se registrará un duplicado. Se despachará a la librería real; no hay confirmación de recepción.`
  );

  beginDispatch();
  try {
    const ready = await waitForFbq(FBQ_BACKGROUND_TIMEOUT_MS);
    if (!ready.ready) {
      log(
        `recuperación manual: Pixel real no disponible (${ready.reason}); no se marca nada`
      );
      return { performed: false, reason: "not-ready", eventId };
    }

    const outcome = await dispatchWithGrace(userId, eventId);
    if (!outcome.dispatched) {
      log("recuperación manual: falló el despacho; no se marca nada");
      return { performed: false, reason: "dispatch-failed", eventId };
    }

    log(
      `recuperación manual DESPACHADA a la librería real (${shortId(
        userId
      )}, eventID ${eventId}). No confirma recepción por Meta.`
    );
    return {
      performed: true,
      reason: "dispatched",
      eventId,
      dispatchedAt: outcome.at,
    };
  } finally {
    endDispatch();
  }
}

/**
 * Expone la recuperación manual en `window.vikingMetaPixel` sólo si el flag de
 * debug está activo. No ejecuta ninguna recuperación por sí sola.
 */
export function installMetaPixelDebugTools(): void {
  if (typeof window === "undefined") return;
  if (storageGet(DEBUG_FLAG_KEY) !== "1") return;
  if (window.vikingMetaPixel) return;
  window.vikingMetaPixel = {
    recoverCompleteRegistration: (userOrId, options) =>
      recoverCompleteRegistrationManually(userOrId, options),
    flushPendingCompleteRegistrations: () => flushPendingCompleteRegistrations(),
    isLibraryReady: () => fbqReady(),
  };
  log(
    `herramientas de recuperación manual disponibles en window.vikingMetaPixel (${DEBUG_FLAG_KEY}=1)`
  );
}

// Se instala al importar el módulo en el cliente, antes de cualquier despacho.
installFbqErrorWatcher();
installMetaPixelDebugTools();
