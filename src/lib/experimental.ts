/**
 * Constantes y utilidades de la SUSCRIPCIÓN RECURRENTE de Viking.
 * Client-safe: no contiene secretos.
 */

export const EXPERIMENTAL_CURRENCY = "ARS";

/** Prefijo del external_reference de la suscripción. Sin dos puntos, para que el webhook
 *  actual (/api/mp/webhook) no pueda interpretarlo como `coachId:planId` ni matchear
 *  ningún planId → los pagos de la suscripción salen por el early return. */
export const SUSCRIPCION_REF_PREFIX = "exp:";

/** El módulo está habilitado para todos los clientes logueados. */
export const SUSCRIPCION_VISIBLE = process.env.NEXT_PUBLIC_RECURRING_SUBSCRIPTIONS_ENABLED === "true";

// ─────────────────────────── Adicional Viking IA ───────────────────────────

/** Precio del adicional de generación de rutinas con IA (ARS por período). */
export const IA_ADDON_PRECIO = 10000;

/** Generaciones EXITOSAS incluidas por período. La reparación de JSON no consume otra. */
export const IA_GENERACIONES_POR_PERIODO = 20;

export const IA_ADDON_NOMBRE = "Viking IA";

export const IA_ADDON_DESCRIPCION = `Generá rutinas con IA: ${IA_GENERACIONES_POR_PERIODO} generaciones por período.`;

export interface PlanSuscripcion {
  id: string;
  nombre: string;
  /** Lo que muestra la app. */
  precioMuestra: number;
  /** Lo que cobra Mercado Pago (redondeado). */
  precioCobro: number;
  personalizacion: boolean;
  paginaWeb: boolean;
}

/** Los 3 planes Viking en modo suscripción (mensual recurrente). */
export const PLANES_SUSCRIPCION: PlanSuscripcion[] = [
  { id: "viking", nombre: "Viking", precioMuestra: 16999, precioCobro: 17000, personalizacion: false, paginaWeb: false },
  {
    id: "viking_marca",
    nombre: "Viking Marca",
    precioMuestra: 24999,
    precioCobro: 25000,
    personalizacion: true,
    paginaWeb: false,
  },
  {
    id: "viking_marca_web",
    nombre: "Viking Marca + Página web",
    precioMuestra: 34999,
    precioCobro: 35000,
    personalizacion: true,
    paginaWeb: true,
  },
];

/**
 * Plan de suscripción para ALUMNOS (sección "Escanear mi comida").
 * Vive FUERA de PLANES_SUSCRIPCION a propósito: así no aparece en las grillas de
 * coaches, pero planSuscripcionPorId() lo resuelve para que la API de suscripción
 * y el webhook funcionen igual que con los planes de coach.
 */
export const PLAN_ALUMNO_IA: PlanSuscripcion = {
  id: "alumno_ia",
  nombre: "Alumno IA",
  precioMuestra: 7500,
  precioCobro: 7500,
  personalizacion: false,
  paginaWeb: false,
};

export function planSuscripcionPorId(id?: string | null): PlanSuscripcion | undefined {
  const key = (id ?? "").trim();
  return PLANES_SUSCRIPCION.find((p) => p.id === key) ?? (PLAN_ALUMNO_IA.id === key ? PLAN_ALUMNO_IA : undefined);
}

/** Lo que se cobra en Mercado Pago por mes, sumando el adicional de IA si está activo. */
export function montoMensual(plan: PlanSuscripcion, incluyeIA = false): number {
  return plan.precioCobro + (incluyeIA ? IA_ADDON_PRECIO : 0);
}

/** Lo que se muestra en la app, sumando el adicional de IA si está activo. */
export function precioMuestraMensual(plan: PlanSuscripcion, incluyeIA = false): number {
  return plan.precioMuestra + (incluyeIA ? IA_ADDON_PRECIO : 0);
}

/** Formatea el precio de muestra: 16999 → "16.999". */
export function formatearPrecio(precio: number): string {
  return precio.toLocaleString("es-AR");
}

export interface OpcionesRefSuscripcion {
  /** Cambio de plan con inicio futuro (sin cobro hoy). */
  programado?: boolean;
  /** El plan incluye el adicional de rutinas con IA. */
  incluyeIA?: boolean;
}

/**
 * external_reference de la suscripción:
 *   exp:<viking_user_id>:<planId>[:ia][:prog]
 *
 * Se mantiene el formato viejo `exp:<userId>:<planId>[:prog]` para las filas
 * existentes. El tercer argumento acepta un booleano (compatibilidad) o un objeto.
 * `:ia` siempre va antes de `:prog` para que `esCambioProgramadoPorRef()` siga
 * funcionando con `endsWith(":prog")`.
 */
export function refSuscripcion(
  userId: string,
  planId: string,
  programadoOpciones: boolean | OpcionesRefSuscripcion = false
): string {
  const opciones: OpcionesRefSuscripcion =
    typeof programadoOpciones === "boolean" ? { programado: programadoOpciones } : programadoOpciones;
  const sufijos: string[] = [];
  if (opciones.incluyeIA) sufijos.push("ia");
  if (opciones.programado) sufijos.push("prog");
  return `${SUSCRIPCION_REF_PREFIX}${userId}:${planId}${sufijos.length ? `:${sufijos.join(":")}` : ""}`;
}

/** True si el external_reference incluye el adicional de rutinas con IA. */
export function incluyeIADesdeRef(ref?: string | null): boolean {
  const r = (ref ?? "").trim();
  if (!r.startsWith(SUSCRIPCION_REF_PREFIX)) return false;
  const partes = r.slice(SUSCRIPCION_REF_PREFIX.length).split(":");
  return partes.slice(2).includes("ia");
}

/** True si la suscripción se creó como CAMBIO DE PLAN programado (inicio futuro,
 *  sin cobro hoy). Se determina por el sufijo `:prog` del external_reference,
 *  no por comparar planes (el Premium previo puede ser un resto de un pago único). */
export function esCambioProgramadoPorRef(ref?: string | null): boolean {
  const r = (ref ?? "").trim();
  return r.startsWith(SUSCRIPCION_REF_PREFIX) && r.endsWith(":prog");
}

export function userIdDesdeRef(ref?: string | null): string | null {
  const r = (ref ?? "").trim();
  if (!r.startsWith(SUSCRIPCION_REF_PREFIX)) return null;
  const resto = r.slice(SUSCRIPCION_REF_PREFIX.length);
  if (!resto) return null;
  const uid = resto.split(":")[0];
  return uid || null;
}

export function planIdDesdeRef(ref?: string | null): string | null {
  const r = (ref ?? "").trim();
  if (!r.startsWith(SUSCRIPCION_REF_PREFIX)) return null;
  const resto = r.slice(SUSCRIPCION_REF_PREFIX.length);
  const plan = resto.split(":")[1];
  return plan || null;
}

export function formatearFecha(valor?: string | null): string {
  if (!valor) return "—";
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("es-AR", { dateStyle: "medium", timeStyle: "short" });
}

export function esRefSuscripcion(ref?: string | null): boolean {
  return userIdDesdeRef(ref) !== null;
}