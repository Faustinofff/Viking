/**
 * Lógica PURA (sin DOM, sin red) para decidir si corresponde enviar
 * `CompleteRegistration`. Se separa de `meta-pixel.ts` para poder probarla en
 * Node sin navegador y sin crear cuentas reales.
 *
 * Criterio de "registro nuevo": el usuario NO tiene `rol` en su
 * `user_metadata`. Ese `rol` se escribe (server-side, en Supabase Auth) recién
 * cuando la persona completa el onboarding. Por lo tanto:
 *
 *   - Cuenta nueva de Google: no tiene `rol`  -> es registro nuevo.
 *   - Usuario existente:      ya tiene `rol`  -> nunca es registro nuevo.
 *
 * La decisión NO depende de:
 *   - `profiles` (otra capa podría crearlo antes; no prueba novedad),
 *   - `created_at` (puede ser viejo si se reutiliza una cuenta de auth),
 *   - `localStorage` (es por navegador y puede quedar en estado viejo).
 */

export type MetaUserLike = {
  id?: string | null;
  /** Sólo para diagnóstico en logs. NO se usa para decidir. */
  created_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

export type CrReason =
  | "new-registration"
  | "no-user"
  | "no-user-id"
  | "existing-user-has-role";

export type CrDecision = {
  shouldSend: boolean;
  isNewRegistration: boolean;
  reason: CrReason;
};

/** `true` si el usuario ya tiene un rol persistido en Supabase Auth. */
export function hasRoleMetadata(user: MetaUserLike | null | undefined): boolean {
  const rol = user?.user_metadata?.rol;
  return typeof rol === "string" && rol.trim().length > 0;
}

/**
 * Decisión determinista de "¿es un registro nuevo?".
 * Función pura: mismo input -> mismo output. Es la única fuente de verdad.
 */
export function decideCompleteRegistration(
  user: MetaUserLike | null | undefined
): CrDecision {
  if (!user) {
    return { shouldSend: false, isNewRegistration: false, reason: "no-user" };
  }
  if (!user.id) {
    return { shouldSend: false, isNewRegistration: false, reason: "no-user-id" };
  }
  if (hasRoleMetadata(user)) {
    return {
      shouldSend: false,
      isNewRegistration: false,
      reason: "existing-user-has-role",
    };
  }
  return { shouldSend: true, isNewRegistration: true, reason: "new-registration" };
}

/**
 * Valida un `eventID` guardado localmente para poder reutilizarlo. Reutilizar
 * el mismo `eventID` permite reintentar sin duplicar: Meta deduplica por
 * `eventID` (si el primer intento sí llegó, el reintento se descarta).
 */
export function isReusableEventId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 100;
}
