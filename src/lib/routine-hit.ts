export const HIT_ALLOWED_COACH_EMAIL = "faustinofiordalisi@gmail.com";

export function isHitAllowedForEmail(email?: string | null): boolean {
  return (email ?? "").trim().toLowerCase() === HIT_ALLOWED_COACH_EMAIL;
}

export function routineHasHit(dias: Array<{ ejercicios?: Array<{ hitGroupId?: string | null }> }>): boolean {
  return dias.some((d) => (d.ejercicios ?? []).some((ej) => !!ej.hitGroupId));
}
