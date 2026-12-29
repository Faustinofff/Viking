/**
 * Acceso y créditos del adicional "Viking IA — Rutinas".
 *
 * TODO el estado vive en tablas server-only (`ai_routine_*`) y se modifica con
 * funciones RPC atómicas en Postgres. Nunca se autoriza IA leyendo
 * `profiles.avatar_url` ni datos enviados por el navegador.
 *
 * Requiere aplicar `docs/migration-ia-rutinas-addon.sql` en Supabase.
 */

import crypto from "crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getAdminClient } from "./admin";
import { IA_GENERACIONES_POR_PERIODO } from "./experimental";

/**
 * Cliente único para TODO el estado de Viking IA.
 *
 * El panel admin usa `getAdminClient()`. Si el coach consultara el estado con
 * otro cliente (por ejemplo, uno armado con variables de entorno distintas),
 * la activación del admin no se vería reflejada. Todas las lecturas y escrituras
 * de `ai_routine_*` pasan por este cliente.
 */
export function getIAAdminClient(): SupabaseClient {
  return getAdminClient();
}

/**
 * Segundo cliente con las variables de entorno del servidor. En algunos
 * despliegues las RPCs se ejecutan contra este proyecto, mientras que el panel
 * admin usa el cliente hardcoded. Las altas/bajas del admin se escriben en
 * ambos para que nunca queden desincronizados.
 */
export function getIAEnvClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Flag explícito del panel admin: `null` cuando todavía no hay fila. */
export async function accesoHabilitadoPorAdmin(
  client: SupabaseClient,
  userId: string
): Promise<boolean | null> {
  const { data, error } = await client
    .from("ai_routine_access")
    .select("activo")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return data.activo === true;
}

export interface EstadoIARutinas {
  acceso: boolean;
  configurado?: boolean;
  fuente?: string;
  motivo?: string;
  total?: number;
  usadas?: number;
  reservadas?: number;
  disponibles?: number;
  periodo_inicio?: string | null;
  periodo_fin?: string | null;
  renovacion?: string | null;
}

/** El RPC no existe: falta aplicar la migración en Supabase. */
export class FuncionIAMissingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FuncionIAMissingError";
  }
}

export function esErrorFuncionFaltante(err: unknown): boolean {
  const e = err as any;
  const codigo = String(e?.code ?? "");
  const mensaje = String(e?.message ?? e ?? "").toLowerCase();
  return (
    err instanceof FuncionIAMissingError ||
    codigo === "PGRST202" ||
    mensaje.includes("could not find the function") ||
    mensaje.includes("does not exist") ||
    mensaje.includes("no existe la función")
  );
}

function normalizar(data: any): EstadoIARutinas {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { acceso: false, motivo: "sin_respuesta" };
  }
  return data as EstadoIARutinas;
}

async function rpc(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<any> {
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    const codigo = String((error as any)?.code ?? "");
    const mensaje = String(error.message ?? "").toLowerCase();
    if (
      codigo === "PGRST202" ||
      mensaje.includes("could not find the function") ||
      mensaje.includes("does not exist")
    ) {
      throw new FuncionIAMissingError(error.message);
    }
    throw error;
  }
  return data;
}

/** Estado actual: acceso, créditos usados/disponibles y fecha de renovación. */
export async function estadoIARutinas(
  client: SupabaseClient,
  userId: string
): Promise<EstadoIARutinas> {
  return normalizar(await rpc(client, "ai_routine_estado", { p_user: userId }));
}

/**
 * Estado leyendo directamente las tablas que usa el panel admin.
 * Se usa como respaldo si la RPC `ai_routine_estado` no ve el acceso recién
 * otorgado: la activación del admin SIEMPRE debe reflejarse en el coach.
 */
export async function estadoIARutinasDirecto(
  client: SupabaseClient,
  userId: string
): Promise<EstadoIARutinas | null> {
  const ahora = new Date().toISOString();
  const [acceso, creditos, reservas] = await Promise.all([
    client
      .from("ai_routine_access")
      .select("activo, fuente")
      .eq("user_id", userId)
      .maybeSingle(),
    client
      .from("ai_routine_credits")
      .select("fuente, periodo_inicio, periodo_fin, total, usadas")
      .eq("user_id", userId)
      .maybeSingle(),
    client
      .from("ai_routine_reservations")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("estado", "reservada")
      .gt("expires_at", ahora),
  ]);

  if (acceso.error || creditos.error || reservas.error) return null;
  if (acceso.data?.activo !== true || !creditos.data) return null;
  if (Date.parse(String(creditos.data.periodo_fin ?? 0)) <= Date.now()) return null;

  const total = Math.max(0, Number(creditos.data.total ?? 0));
  const usadas = Math.max(0, Number(creditos.data.usadas ?? 0));
  const reservadas = Math.max(0, Number(reservas.count ?? 0));
  return {
    acceso: true,
    fuente: String(creditos.data.fuente ?? acceso.data.fuente ?? "manual"),
    total,
    usadas,
    reservadas,
    disponibles: Math.max(total - usadas - reservadas, 0),
    periodo_inicio: creditos.data.periodo_inicio ?? null,
    periodo_fin: creditos.data.periodo_fin ?? null,
    renovacion: creditos.data.periodo_fin ?? null,
  };
}

/**
 * Estado fresco leyendo directamente las tablas que usa el panel admin.
 *
 * IMPORTANTE: las respuestas GET de PostgREST pueden quedar cacheadas en
 * producción (el panel ve un valor y el coach otro). Por eso cada consulta
 * lleva un filtro `created_at < mañana` con la fecha calculada en cada llamada:
 * la URL cambia siempre y la lectura es fresca.
 *
 * Incluye la renovación automática del permiso manual/legacy: el permiso del
 * admin es permanente y se renuevan las generaciones cada 30 días.
 */
export async function estadoIARutinasFresco(
  client: SupabaseClient,
  userId: string
): Promise<EstadoIARutinas> {
  const ahora = new Date();
  const futuro = new Date(ahora.getTime() + 86_400_000).toISOString();
  const [acceso, creditos] = await Promise.all([
    client
      .from("ai_routine_access")
      .select("activo,fuente")
      .eq("user_id", userId)
      .lt("created_at", futuro)
      .maybeSingle(),
    client
      .from("ai_routine_credits")
      .select("fuente,periodo_inicio,periodo_fin,total,usadas")
      .eq("user_id", userId)
      .lt("periodo_inicio", futuro)
      .maybeSingle(),
  ]);

  const fila = acceso.data;
  if (!fila) return { acceso: false, motivo: "sin_acceso" };
  if (fila.activo !== true) {
    return { acceso: false, motivo: "desactivado", fuente: fila.fuente ?? undefined };
  }

  let credito: any = creditos.data;
  const vencido = !credito?.periodo_fin || Date.parse(String(credito.periodo_fin)) <= ahora.getTime();
  const renovable = vencido && ["manual", "legacy", null, undefined].includes(credito?.fuente ?? null);
  if (renovable) {
    const inicio = ahora.toISOString();
    const fin = new Date(ahora.getTime() + 30 * 86_400_000).toISOString();
    const fuente = credito?.fuente === "legacy" ? "legacy" : "manual";
    const renovado = await client.from("ai_routine_credits").upsert(
      {
        user_id: userId,
        fuente,
        periodo_inicio: inicio,
        periodo_fin: fin,
        total: IA_GENERACIONES_POR_PERIODO,
        usadas: 0,
        updated_at: inicio,
      },
      { onConflict: "user_id" }
    );
    // No se vuelve a leer la fila: el GET podría devolver la respuesta anterior
    // cacheada. Se usa el período recién escrito.
    if (!renovado.error) {
      credito = {
        fuente,
        periodo_inicio: inicio,
        periodo_fin: fin,
        total: IA_GENERACIONES_POR_PERIODO,
        usadas: 0,
      };
    }
  }

  if (!credito || !credito.periodo_fin || Date.parse(String(credito.periodo_fin)) <= ahora.getTime()) {
    return {
      acceso: false,
      motivo: "periodo_vencido",
      fuente: credito?.fuente ?? fila.fuente ?? undefined,
      periodo_fin: credito?.periodo_fin ?? null,
    };
  }

  const reservas = await client
    .from("ai_routine_reservations")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("estado", "reservada")
    .gt("expires_at", ahora.toISOString());

  const total = Math.max(0, Number(credito.total ?? 0));
  const usadas = Math.max(0, Number(credito.usadas ?? 0));
  const reservadas = Math.max(0, Number(reservas.count ?? 0));
  return {
    acceso: true,
    fuente: String(credito.fuente ?? fila.fuente ?? "manual"),
    total,
    usadas,
    reservadas,
    disponibles: Math.max(total - usadas - reservadas, 0),
    periodo_inicio: credito.periodo_inicio ?? null,
    periodo_fin: credito.periodo_fin ?? null,
    renovacion: credito.periodo_fin ?? null,
  };
}

/**
 * Acceso legacy de prueba (allowlist por email). Si el coach todavía no tiene
 * fila de créditos, o su período venció, se le crea un período manual de 30 días.
 * Si ya tiene un período vigente (por ejemplo, de una suscripción paga), no lo toca.
 */
export async function asegurarAccesoLegacyIA(
  client: SupabaseClient,
  userId: string
): Promise<EstadoIARutinas> {
  return normalizar(
    await rpc(client, "ai_routine_legacy", {
      p_user: userId,
      p_total: IA_GENERACIONES_POR_PERIODO,
    })
  );
}

export interface ReservaIA {
  ok: boolean;
  reservaId: string;
  motivo?: string;
  estado: EstadoIARutinas;
}

/** Reserva atómica de UNA generación antes de llamar al proveedor de IA. */
export async function reservarIARutinas(
  client: SupabaseClient,
  userId: string,
  generacionId: string
): Promise<ReservaIA> {
  const reservaId = crypto.randomUUID();
  const data = await rpc(client, "ai_routine_reservar", {
    p_user: userId,
    p_reserva: reservaId,
    p_generacion: generacionId,
  });
  const d = (data ?? {}) as any;
  const ok = d.ok === true;
  const motivo = typeof d.motivo === "string" ? d.motivo : undefined;
  // Sin créditos NO es lo mismo que sin acceso: el coach conserva el adicional
  // y la UI debe mostrar 20/20 con el mensaje de renovación.
  const acceso = ok || motivo === "sin_creditos";
  return {
    ok,
    reservaId,
    motivo,
    estado: {
      acceso,
      motivo,
      fuente: d.fuente,
      total: typeof d.total === "number" ? d.total : undefined,
      usadas: typeof d.usadas === "number" ? d.usadas : undefined,
      reservadas: typeof d.reservadas === "number" ? d.reservadas : undefined,
      disponibles:
        typeof d.total === "number" && typeof d.usadas === "number"
          ? Math.max(d.total - d.usadas - (typeof d.reservadas === "number" ? d.reservadas : 0), 0)
          : undefined,
      periodo_fin: d.periodo_fin ?? null,
      renovacion: d.periodo_fin ?? null,
    },
  };
}

/** La generación terminó bien: convierte la reserva en consumo definitivo. */
export async function consumirIARutinas(
  client: SupabaseClient,
  userId: string,
  reservaId: string
): Promise<EstadoIARutinas | null> {
  try {
    const data = await rpc(client, "ai_routine_consumir", {
      p_user: userId,
      p_reserva: reservaId,
    });
    const d = (data ?? {}) as any;
    if (d.ok !== true) return null;
    return {
      acceso: true,
      fuente: d.fuente,
      total: typeof d.total === "number" ? d.total : undefined,
      usadas: typeof d.usadas === "number" ? d.usadas : undefined,
      disponibles:
        typeof d.total === "number" && typeof d.usadas === "number"
          ? Math.max(d.total - d.usadas, 0)
          : undefined,
      periodo_fin: d.periodo_fin ?? null,
      renovacion: d.periodo_fin ?? null,
    };
  } catch (e) {
    console.warn("[IA rutinas] no se pudo consumir la reserva", String((e as any)?.message ?? e));
    return null;
  }
}

/** La generación falló: libera la reserva para que no consuma crédito. */
export async function liberarIARutinas(
  client: SupabaseClient,
  userId: string,
  reservaId: string
): Promise<void> {
  try {
    await rpc(client, "ai_routine_liberar", { p_user: userId, p_reserva: reservaId });
  } catch (e) {
    console.warn("[IA rutinas] no se pudo liberar la reserva", String((e as any)?.message ?? e));
  }
}

export interface RenovacionIA {
  ok: boolean;
  renovado?: boolean;
  estado?: EstadoIARutinas;
}

/**
 * Renueva el período de créditos de forma idempotente. Solo debe llamarse
 * cuando Mercado Pago confirmó un pago (o cuando el admin habilita a mano).
 * Si el nuevo `periodoFin` no supera al actual, NO reinicia el consumo.
 */
export async function renovarIARutinas(
  client: SupabaseClient,
  args: {
    userId: string;
    fuente: "suscripcion" | "manual" | "legacy";
    periodoInicio: string;
    periodoFin: string;
    total?: number;
  }
): Promise<RenovacionIA> {
  try {
    const data = await rpc(client, "ai_routine_renovar", {
      p_user: args.userId,
      p_fuente: args.fuente,
      p_periodo_inicio: args.periodoInicio,
      p_periodo_fin: args.periodoFin,
      p_total: args.total ?? IA_GENERACIONES_POR_PERIODO,
    });
    const d = (data ?? {}) as any;
    return {
      ok: d.ok === true,
      renovado: d.renovado === true,
      estado: {
        acceso: d.ok === true,
        fuente: args.fuente,
        total: typeof d.total === "number" ? d.total : args.total ?? IA_GENERACIONES_POR_PERIODO,
        usadas: typeof d.usadas === "number" ? d.usadas : undefined,
        disponibles:
          typeof d.total === "number" && typeof d.usadas === "number"
            ? Math.max(d.total - d.usadas, 0)
            : undefined,
        periodo_fin: d.periodo_fin ?? args.periodoFin,
        renovacion: d.periodo_fin ?? args.periodoFin,
      },
    };
  } catch (e) {
    console.warn("[IA rutinas] no se pudo renovar", String((e as any)?.message ?? e));
    return { ok: false };
  }
}

/** Desactiva el acceso SOLO si provenía de una suscripción (no toca permisos manuales). */
export async function desactivarIARutinasDeSuscripcion(
  client: SupabaseClient,
  userId: string
): Promise<void> {
  try {
    await rpc(client, "ai_routine_desactivar_suscripcion", { p_user: userId });
  } catch (e) {
    console.warn("[IA rutinas] no se pudo desactivar el acceso de suscripción", String((e as any)?.message ?? e));
  }
}

/** Habilita a mano el adicional por N días (panel admin). */
export async function otorgarIARutinasManual(
  client: SupabaseClient,
  args: { userId: string; dias?: number; total?: number; notas?: string | null }
): Promise<EstadoIARutinas> {
  const dias = Math.min(Math.max(Math.round(Number(args.dias) || 30), 1), 365);
  const ahora = new Date();
  const fin = new Date(ahora.getTime() + dias * 24 * 60 * 60 * 1000);
  await renovarIARutinas(client, {
    userId: args.userId,
    fuente: "manual",
    periodoInicio: ahora.toISOString(),
    periodoFin: fin.toISOString(),
    total: args.total ?? IA_GENERACIONES_POR_PERIODO,
  });

  // `notas` es informativo para el admin; no participa de la autorización.
  try {
    await client
      .from("ai_routine_access")
      .update({ activo: true, notas: args.notas ?? null, updated_at: ahora.toISOString() })
      .eq("user_id", args.userId);
  } catch {
    // La tabla puede no existir todavía si falta la migración.
  }

  const segundo = getIAEnvClient();
  if (segundo) {
    await renovarIARutinas(segundo, {
      userId: args.userId,
      fuente: "manual",
      periodoInicio: ahora.toISOString(),
      periodoFin: fin.toISOString(),
      total: args.total ?? IA_GENERACIONES_POR_PERIODO,
    });
    try {
      await segundo
        .from("ai_routine_access")
        .update({ activo: true, notas: args.notas ?? null, updated_at: ahora.toISOString() })
        .eq("user_id", args.userId);
    } catch {
      // Proyecto sin la migración: no bloquea la activación en el principal.
    }
  }

  // Alta manual = período nuevo con las 20 generaciones completas.
  // Escritura directa (PATCH) para no depender del estado que devuelve la RPC.
  const clientesEscritura = [client, getIAEnvClient()].filter(Boolean) as SupabaseClient[];
  await Promise.all(
    clientesEscritura.map(async (c) => {
      await c.from("ai_routine_credits").upsert(
        {
          user_id: args.userId,
          fuente: "manual",
          periodo_inicio: ahora.toISOString(),
          periodo_fin: fin.toISOString(),
          total: args.total ?? IA_GENERACIONES_POR_PERIODO,
          usadas: 0,
          updated_at: ahora.toISOString(),
        },
        { onConflict: "user_id" }
      );
    })
  );

  return estadoIARutinas(client, args.userId);
}

/** Quita el acceso (panel admin). No borra el historial de consumo. */
export async function desactivarIARutinasManual(
  client: SupabaseClient,
  userId: string
): Promise<void> {
  const ahora = new Date().toISOString();
  const clientes = [client, getIAEnvClient()].filter(Boolean) as SupabaseClient[];
  await Promise.all(
    clientes.map(async (c) => {
      try {
        await rpc(c, "ai_routine_desactivar", { p_user: userId });
      } catch (e) {
        console.warn("[IA rutinas] no se pudo desactivar el acceso", String((e as any)?.message ?? e));
      }
      // Escritura directa: la RPC puede no ver la fila en algunos proyectos.
      try {
        await c
          .from("ai_routine_access")
          .update({ activo: false, updated_at: ahora })
          .eq("user_id", userId);
      } catch {
        // Tabla aún no migrada en este proyecto.
      }
    })
  );
}
