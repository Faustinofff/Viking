export const HIT_ALLOWED_COACH_EMAIL = "faustinofiordalisi@gmail.com";

// HIT habilitado para todos los coaches.
export function isHitAllowedForEmail(_email?: string | null): boolean {
  return true;
}

export function routineHasHit(dias: Array<{ ejercicios?: Array<{ hitGroupId?: string | null }> }>): boolean {
  return dias.some((d) => (d.ejercicios ?? []).some((ej) => !!ej.hitGroupId));
}
