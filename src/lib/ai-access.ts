/**
 * Acceso controlado a la generación de rutinas con IA durante la fase de pruebas.
 *
 * Punto único de configuración: cuando se habilite a más coaches, se agregan
 * acá sus emails (o se reemplaza la lista por una regla de negocio). La
 * verificación real SIEMPRE se hace en el backend con el email del token de
 * Supabase; este archivo también se usa en el frontend solo para no mostrar el
 * botón a cuentas que de todos modos serían rechazadas.
 */
export const IA_RUTINAS_EMAILS_PRUEBA = ["faustinofiordalisi@gmail.com"] as const;

export function correoHabilitadoParaIA(correo?: string | null): boolean {
  const normalizado = (correo ?? "").trim().toLowerCase();
  return IA_RUTINAS_EMAILS_PRUEBA.some((email) => email.toLowerCase() === normalizado);
}
