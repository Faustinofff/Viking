/**
 * Lógica PURA (sin DOM, sin red) para decidir si corresponde enviar
 * `CompleteRegistration`. Se separa de `meta-pixel.ts` para poder probarla en
 * Node sin navegador y sin crear cuentas reales.
 *
 * HISTORIAL DEL BUG (commit a07117f):
 * La decisión usaba sólo `user_metadata.rol` como "ya no es registro nuevo".
 * Ese `rol` lo escribe el PROPIO onboarding (no Google), así que:
 *
 *   1. Un intento de onboarding que falla ANTES de enviar el evento ya deja
 *      `rol` persistido.
 *   2. Cualquier intento posterior (misma identidad de Auth, perfil nuevo)
 *      caía en `existing-user-has-role` y NO enviaba el evento.
 *
 * Es decir, se confundía "tiene rol asignado" con "el registro ya fue
 * contabilizado". No existe ningún trigger de Supabase que cree perfiles ni
 * que escriba roles: el rol lo escribe la app en el onboarding.
 *
 * NUEVO CRITERIO:
 *   - `meta_cr_sent_at` (en user_metadata) = el evento YA se encoló. Es el
 *     único marcador de idempotencia real. Se escribe SÓLO después de que el
 *     Pixel aceptó el evento.
 *   - `created_at` reciente = la identidad de Auth es nueva. Si es nueva, se
 *     envía aunque ya exista `rol`/perfil (caso del usuario real).
 *   - Sin `rol` = primera vez que completa onboarding (aunque `created_at`
 *     sea viejo). Se envía.
 *   - Con `rol` y `created_at` viejo = usuario existente. No se envía.
 *
 * Ya NO se usa `profiles` ni `localStorage` para decidir.
 */

export type MetaUserLike = {
  id?: string | null;
  created_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

export type CrReason =
  | "new-registration"
  | "no-user"
  | "no-user-id"
  | "already-sent"
  | "existing-user-has-role";

export type CrDecision = {
  shouldSend: boolean;
  isNewRegistration: boolean;
  reason: CrReason;
};

/**
 * Ventana para considerar "identidad de Auth recién creada". El alta por
 * Google crea `auth.users` en el primer ingreso y el onboarding es inmediato,
 * así que cubre de sobra un registro real. Se usa para RECUPERAR un registro
 * cuyo envío anterior falló (ya tenía `rol`), no para bloquear.
 */
export const NEW_IDENTITY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Tolerancia para relojes desfasados (created_at "en el futuro"). */
const CLOCK_SKEW_MS = 10 * 60 * 1000;

/** `true` si el usuario ya tiene un rol persistido en Supabase Auth. */
export function hasRoleMetadata(user: MetaUserLike | null | undefined): boolean {
  const rol = user?.user_metadata?.rol;
  return typeof rol === "string" && rol.trim().length > 0;
}

/** `true` si CompleteRegistration ya fue encolado para este usuario. */
export function hasSentMarker(user: MetaUserLike | null | undefined): boolean {
  const sentAt = user?.user_metadata?.meta_cr_sent_at;
  return typeof sentAt === "string" && sentAt.trim().length > 0;
}

/** `true` si la identidad de Auth fue creada dentro de la ventana. */
export function isNewAuthIdentity(
  user: MetaUserLike | null | undefined,
  now: number = Date.now()
): boolean {
  if (!user?.created_at) return false;
  const created = new Date(user.created_at).getTime();
  if (!Number.isFinite(created)) return false;
  const diff = now - created;
  // Futuro dentro de tolerancia => reloj desfasado, se considera nueva.
  if (diff < 0) return -diff <= CLOCK_SKEW_MS;
  return diff <= NEW_IDENTITY_WINDOW_MS;
}

/**
 * Decisión determinista de "¿corresponde enviar CompleteRegistration?".
 * Función pura: mismo input + mismo `now` => mismo output.
 */
export function decideCompleteRegistration(
  user: MetaUserLike | null | undefined,
  now: number = Date.now()
): CrDecision {
  if (!user) {
    return { shouldSend: false, isNewRegistration: false, reason: "no-user" };
  }
  if (!user.id) {
    return { shouldSend: false, isNewRegistration: false, reason: "no-user-id" };
  }
  // Idempotencia real: ya se encoló una vez.
  if (hasSentMarker(user)) {
    return { shouldSend: false, isNewRegistration: false, reason: "already-sent" };
  }
  // Identidad nueva: enviar aunque ya exista rol/perfil (recupera envíos
  // fallidos de intentos previos de onboarding).
  if (isNewAuthIdentity(user, now)) {
    return { shouldSend: true, isNewRegistration: true, reason: "new-registration" };
  }
  // Sin rol: primera vez que completa onboarding (aunque created_at sea viejo).
  if (!hasRoleMetadata(user)) {
    return { shouldSend: true, isNewRegistration: true, reason: "new-registration" };
  }
  // Rol + identidad vieja: usuario existente.
  return {
    shouldSend: false,
    isNewRegistration: false,
    reason: "existing-user-has-role",
  };
}

/**
 * Valida un `eventID` guardado localmente para poder reutilizarlo. Reutilizar
 * el mismo `eventID` permite reintentar sin duplicar: Meta deduplica por
 * `eventID` (si el primer intento sí llegó, el reintento se descarta).
 */
export function isReusableEventId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 100;
}

/**
 * `eventID` estable por identidad de Auth. Sirve como clave de idempotencia
 * local y como identificador consistente para una futura integración con
 * Conversions API.
 *
 * LIMITACIÓN IMPORTANTE (verificada en la documentación de Meta):
 * Meta deduplica `eventID` entre un evento de **Meta Pixel** y un evento de
 * **Conversions API** (misma combinación `eventID`/`event` y
 * `event_id`/`event_name`, dentro de 48 h). NO deduplica dos eventos enviados
 * únicamente desde el navegador: dos eventos de browser consecutivos con la
 * misma información se conservan aunque compartan `eventID`.
 *
 * Por eso la prevención de duplicados browser-browser NO puede depender de este
 * ID: se garantiza con Web Locks + el registro `SENT` local + el marcador
 * server-side `meta_cr_sent_at`. Este ID sólo aporta estabilidad entre
 * reintentos y pestañas cuando el lock/registro local no está disponible.
 */
export function completeRegistrationEventId(userId: string): string {
  return `cr_${userId}`;
}
