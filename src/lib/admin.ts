import { createClient } from "@supabase/supabase-js";

export const ADMIN_EMAIL = "viking.admin.fit@gmail.com";

export function isAdmin(email?: string | null): boolean {
  if (!email) return false;
  return email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
}

const SUPABASE_URL = "https://xybyaiumxzwtrhggzwon.supabase.co";

export { SUPABASE_URL as ADMIN_SUPABASE_URL };

export function getAdminClient() {
  // Prioriza la clave secreta nueva (sb_secret_...); mantiene la legacy
  // service_role como respaldo transitorio durante la migración.
  const serviceRoleKey =
    process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new Error(
      "SUPABASE_SECRET_KEY no está configurada. Agregala como variable de entorno del servidor."
    );
  }
  return createClient(SUPABASE_URL, serviceRoleKey);
}
