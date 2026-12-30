// ============================================================
// VIKING — MÓDULO GYM: utilidades compartidas (cliente + servidor)
// ============================================================
// La capacidad `gym` reutiliza el mecanismo existente de permisos por coach
// en `profiles` (columna gym_enabled, igual que branding_enabled).

export const GYM_TIMEZONE_DEFAULT = "America/Argentina/Buenos_Aires";
export const GYM_DUE_SOON_DAYS = 3;
export const GYM_DNI_MIN_DIGITS = 7;
export const GYM_DNI_MAX_DIGITS = 8;

export type GymQuotaStatus =
  | "vigente"
  | "proxima_a_vencer"
  | "vence_hoy"
  | "vencida"
  | "sin_pago";

export interface GymQuotaRow {
  status: GymQuotaStatus;
  due_date: string | null;
  days_remaining: number | null;
  last_paid_on: string | null;
  last_amount: number | string | null;
}

export interface GymMemberRow {
  id: string;
  gym_id: string;
  coach_id: string;
  student_id: string;
  joined_at: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface GymPaymentRow {
  id: string;
  gym_id: string;
  member_id: string;
  paid_on: string;
  amount: number | string;
  due_date: string;
  notes: string;
  confirmed: boolean;
  recorded_by: string | null;
  created_at: string;
}

export interface GymEntryAttemptRow {
  id: string;
  gym_id: string;
  member_id: string | null;
  processed_by: string | null;
  attempted_at: string;
  method: "dni";
  result: "allowed" | "denied";
  reason: string;
  quota_status: string;
  days_remaining: number | null;
  due_date: string | null;
}

export interface GymIdentityRow {
  member_id: string;
  gym_id: string;
  student_id: string;
  dni_digits: string;
  verified_at: string;
  created_at: string;
}

/** Normaliza y valida un DNI argentino: 7 u 8 dígitos, sin ceros a la izquierda. */
export function normalizarDni(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  if (!/^[0-9]{7,8}$/.test(raw)) return null;
  if (raw.startsWith("0")) return null;
  return raw;
}

/** Fecha civil (YYYY-MM-DD) en la zona horaria del gimnasio. */
export function gymToday(timezone: string = GYM_TIMEZONE_DEFAULT): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(new Date());
}

/** Diferencia en días entre una fecha YYYY-MM-DD y otra, sin conversión UTC. */
export function diffDays(dateA: string, dateB: string): number {
  const a = Date.UTC(...dateA.split("-").map(Number) as [number, number, number]);
  const b = Date.UTC(...dateB.split("-").map(Number) as [number, number, number]);
  return Math.round((a - b) / 86_400_000);
}

/** Estado de cuota derivado de los pagos confirmados (misma regla que el SQL). */
export function calcularEstadoCuota(
  dueDate: string | null,
  today: string = gymToday()
): { status: GymQuotaStatus; days_remaining: number | null; puedeIngresar: boolean } {
  if (!dueDate) {
    return { status: "sin_pago", days_remaining: null, puedeIngresar: false };
  }
  const dias = diffDays(dueDate, today);
  if (dias < 0) return { status: "vencida", days_remaining: dias, puedeIngresar: false };
  if (dias === 0) return { status: "vence_hoy", days_remaining: 0, puedeIngresar: true };
  if (dias <= GYM_DUE_SOON_DAYS) {
    return { status: "proxima_a_vencer", days_remaining: dias, puedeIngresar: true };
  }
  return { status: "vigente", days_remaining: dias, puedeIngresar: true };
}

/** Slug público del gimnasio: minúsculas, números y guiones, 3-48 chars. */
export function normalizeGymSlug(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  if (s.length < 3) return null;
  if (!/^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/.test(s)) return null;
  if (isReservedGymSlug(s)) return null;
  return s;
}

const RESERVED_GYM_SLUGS = new Set([
  "login", "dashboard", "alumno", "admin", "api", "auth", "l", "g",
  "politica-de-privacidad", "terminos", "privacy", "manifest.json",
  "sw.js", "viking.png", "icon", "favicon.ico", "robots.txt", "sitemap.xml",
]);

export function isReservedGymSlug(slug: string): boolean {
  return RESERVED_GYM_SLUGS.has(slug.toLowerCase());
}

/** Genera un slug base estable a partir del nombre del gimnasio. */
export function slugifyGymName(name: string): string {
  const base = normalizeGymSlug(name) ?? "gimnasio";
  return base;
}

export function formatFechaCorta(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = iso.slice(0, 10);
  const [y, m, day] = d.split("-");
  if (!y || !m || !day) return iso;
  return `${day}/${m}/${y}`;
}

export function formatFechaHora(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: GYM_TIMEZONE_DEFAULT,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatMonto(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return "—";
  const n = Number(value);
  if (Number.isNaN(n)) return "—";
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 2,
  }).format(n);
}

export function etiquetaEstadoCuota(status: GymQuotaStatus | string): string {
  switch (status) {
    case "vigente": return "Vigente";
    case "proxima_a_vencer": return "Próxima a vencer";
    case "vence_hoy": return "Vence hoy";
    case "vencida": return "Vencida";
    case "sin_pago": return "Sin pago vigente";
    default: return status;
  }
}

export function claseEstadoCuota(status: GymQuotaStatus | string): string {
  switch (status) {
    case "vigente": return "bg-accent/10 text-accent border-accent/20";
    case "proxima_a_vencer": return "bg-blue-500/10 text-blue-400 border-blue-500/20";
    case "vence_hoy": return "bg-yellow-500/10 text-yellow-400 border-yellow-500/20";
    case "vencida":
    case "sin_pago": return "bg-red-500/10 text-red-400 border-red-500/20";
    default: return "bg-white/[0.06] text-white/50 border-white/[0.1]";
  }
}
