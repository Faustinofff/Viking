/**
 * Gate server-side de Viking IA para endpoints del asistente de voz.
 *
 * Fuente de verdad: `ai_routine_access` + `ai_routine_credits` (las mismas
 * tablas que usa el panel admin y el generador de rutinas). No se confía en
 * nada que mande el navegador: el token se valida contra Supabase y el rol se
 * lee del perfil con el cliente admin.
 */

import { NextRequest } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { correoHabilitadoParaIA } from "./ai-access";
import {
  asegurarAccesoLegacyIA,
  esErrorFuncionFaltante,
  estadoIARutinasFresco,
  getIAAdminClient,
  type EstadoIARutinas,
} from "./ai-routines-server";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export interface UsuarioVikingIA {
  id: string;
  email: string;
  rol: string;
}

export type RequireVikingIAOk = {
  ok: true;
  user: UsuarioVikingIA;
  admin: SupabaseClient;
  estado: EstadoIARutinas;
  legado: boolean;
};

export type RequireVikingIAError = {
  ok: false;
  status: number;
  body: Record<string, unknown>;
};

export type RequireVikingIAResult = RequireVikingIAOk | RequireVikingIAError;

export type RequireCoachAuthOk = {
  ok: true;
  user: UsuarioVikingIA;
  admin: SupabaseClient;
};

export type RequireCoachAuthError = {
  ok: false;
  status: number;
  body: Record<string, unknown>;
};

/**
 * Autenticación mínima de coach para operaciones sobre una reserva ya creada
 * (confirmar/liberar consumo). No exige créditos disponibles: si el admin
 * desactiva la IA mientras una rutina está en vuelo, el coach todavía debe
 * poder confirmar o liberar esa reserva sin perder el intento.
 */
export async function requireCoachAuth(
  req: NextRequest
): Promise<RequireCoachAuthOk | RequireCoachAuthError> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) {
    return { ok: false, status: 401, body: { error: "No autorizado" } };
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return { ok: false, status: 500, body: { error: "Servicio no configurado" } };
  }

  let admin: SupabaseClient;
  try {
    admin = getIAAdminClient();
  } catch {
    return {
      ok: false,
      status: 500,
      body: { error: "El servicio de IA no está configurado en el servidor." },
    };
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data?.user) {
    return { ok: false, status: 401, body: { error: "Sesión inválida o expirada" } };
  }

  const userId = data.user.id;
  const email = String(data.user.email ?? "");
  const { data: profile } = await admin
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  const rol = String((profile as any)?.role ?? "").toLowerCase();
  if (rol !== "coach") {
    return {
      ok: false,
      status: 403,
      body: { error: "La generación de rutinas con IA está disponible solo para coaches." },
    };
  }

  return { ok: true, user: { id: userId, email, rol }, admin };
}

export function mensajeAccesoIA(motivo?: string): string {
  switch (motivo) {
    case "sin_creditos":
      return "Usaste las generaciones de Viking IA de este período. Se renuevan con tu próximo pago confirmado.";
    case "periodo_vencido":
      return "Tu período de Viking IA venció. Se renueva automáticamente con tu próximo pago confirmado.";
    case "desactivado":
      return "Viking IA está desactivado para tu cuenta. Podés activarlo desde Planes.";
    case "sin_acceso":
      return "Viking IA no está incluido en tu plan actual. Sumalo como adicional desde Planes.";
    default:
      return "Viking IA no está disponible en tu cuenta en este momento.";
  }
}

/**
 * Valida la petición y devuelve el usuario con su estado fresco de Viking IA.
 *
 * - `requireCredits: true` (por defecto) exige al menos una generación
 *   disponible: el asistente no debe ejecutar operaciones que consumen crédito
 *   sin saldo.
 * - `requireCredits: false` sirve para endpoints auxiliares (por ejemplo la
 *   transcripción de audio): solo exige tener Viking IA activa.
 */
export async function requireVikingIA(
  req: NextRequest,
  opts: { requireCredits?: boolean } = {}
): Promise<RequireVikingIAResult> {
  const requireCredits = opts.requireCredits !== false;

  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) {
    return { ok: false, status: 401, body: { error: "No autorizado" } };
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return { ok: false, status: 500, body: { error: "Servicio no configurado" } };
  }

  let admin: SupabaseClient;
  try {
    admin = getIAAdminClient();
  } catch {
    return { ok: false, status: 500, body: { error: "El servicio de IA no está configurado en el servidor." } };
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data?.user) {
    return { ok: false, status: 401, body: { error: "Sesión inválida o expirada" } };
  }

  const userId = data.user.id;
  const email = String(data.user.email ?? "");
  const { data: profile } = await admin
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  const rol = String((profile as any)?.role ?? "").toLowerCase();
  if (rol !== "coach") {
    return {
      ok: false,
      status: 403,
      body: { error: "El asistente de Viking IA está disponible solo para coaches." },
    };
  }

  // Acceso legacy de prueba: se traduce a un período manual de 30 días.
  const legado = correoHabilitadoParaIA(email);
  if (legado) {
    try {
      await asegurarAccesoLegacyIA(admin, userId);
    } catch (e) {
      if (esErrorFuncionFaltante(e)) {
        return {
          ok: false,
          status: 503,
          body: {
            error: "Viking IA todavía no está configurado. Falta aplicar la migración de la base de datos.",
            configurado: false,
          },
        };
      }
      console.warn("[Viking IA] no se pudo preparar el acceso legacy", String((e as any)?.message ?? e));
    }
  }

  const estado = await estadoIARutinasFresco(admin, userId);
  const user: UsuarioVikingIA = { id: userId, email, rol };

  if (estado.acceso !== true) {
    return {
      ok: false,
      status: 403,
      body: {
        error: mensajeAccesoIA(estado.motivo),
        codigo: "sin_acceso_ia",
        iaCreditos: estado,
      },
    };
  }

  if (requireCredits && Math.max(0, Number(estado.disponibles ?? 0)) <= 0) {
    return {
      ok: false,
      status: 429,
      body: {
        error: mensajeAccesoIA("sin_creditos"),
        codigo: "sin_creditos_ia",
        iaCreditos: estado,
      },
    };
  }

  return { ok: true, user, admin, estado, legado };
}
