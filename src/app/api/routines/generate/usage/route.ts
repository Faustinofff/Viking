import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { correoHabilitadoParaIA } from "@/lib/ai-access";
import { juntaUsos, type UsoIA } from "@/lib/ai-usage";
import { IA_GENERACIONES_POR_PERIODO } from "@/lib/experimental";
import {
  asegurarAccesoLegacyIA,
  esErrorFuncionFaltante,
  estadoIARutinas,
  getIAAdminClient,
  type EstadoIARutinas,
} from "@/lib/ai-routines-server";

export const dynamic = "force-dynamic";

let debugLectura: Record<string, unknown> | null = null;

/**
 * Estado leído directamente de las tablas del panel admin, en esta misma ruta.
 * Las RPCs `ai_routine_estado` pueden devolver un estado desactualizado en
 * algunos despliegues; el flag `ai_routine_access.activo` es la autoridad.
 */
async function estadoDirecto(
  client: ReturnType<typeof getIAAdminClient>,
  userId: string
): Promise<EstadoIARutinas> {
  const ahora = new Date().toISOString();
  const [acceso, creditos, reservas] = await Promise.all([
    client
      .from("ai_routine_access")
      .select("activo,fuente")
      .eq("user_id", userId)
      .maybeSingle(),
    client
      .from("ai_routine_credits")
      .select("fuente,periodo_inicio,periodo_fin,total,usadas")
      .eq("user_id", userId)
      .maybeSingle(),
    client
      .from("ai_routine_reservations")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("estado", "reservada")
      .gt("expires_at", ahora),
  ]);

  debugLectura = {
    accesoData: acceso.data,
    accesoError: acceso.error?.message ?? null,
    creditosData: creditos.data,
    creditosError: creditos.error?.message ?? null,
    reservasCount: reservas.count,
    userId,
  };

  const fila = acceso.data;
  if (!fila) return { acceso: false, motivo: "sin_acceso" };
  if (fila.activo !== true) {
    return { acceso: false, motivo: "desactivado", fuente: fila.fuente ?? undefined };
  }

  const credito = creditos.data;
  if (!credito || !credito.periodo_fin || Date.parse(String(credito.periodo_fin)) <= Date.now()) {
    return {
      acceso: false,
      motivo: "periodo_vencido",
      fuente: credito?.fuente ?? fila.fuente ?? undefined,
      periodo_fin: credito?.periodo_fin ?? null,
    };
  }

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

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/**
 * Estado del adicional de IA para el coach autenticado:
 * acceso, generaciones usadas/disponibles, fecha de renovación y consumo estimado.
 * Devuelve 200 con `acceso:false` cuando el coach no tiene el adicional: el
 * frontend muestra un CTA discreto en lugar de ocultar todo.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = req.headers.get("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      return NextResponse.json({ error: "Servicio no configurado" }, { status: 500 });
    }

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await userClient.auth.getUser(token);
    if (error || !data?.user) return NextResponse.json({ error: "Sesión inválida o expirada" }, { status: 401 });

    const admin = getIAAdminClient();
    const userId = data.user.id;
    const email = String(data.user.email ?? "");
    const { data: profile } = await admin.from("profiles").select("role, avatar_url").eq("id", userId).maybeSingle();
    if (String((profile as any)?.role ?? "").toLowerCase() !== "coach") {
      return NextResponse.json({ error: "Esta información solo está disponible para coaches." }, { status: 403 });
    }

    const esLegacy = correoHabilitadoParaIA(email);
    let configurado = true;
    if (esLegacy) {
      try {
        await asegurarAccesoLegacyIA(admin, userId);
      } catch (e) {
        if (esErrorFuncionFaltante(e)) configurado = false;
        else throw e;
      }
    }

    // Alta/baja del admin = autoridad final, sin depender de las RPCs.
    const estado: EstadoIARutinas = await estadoDirecto(admin, userId);
    const depuracion = req.nextUrl.searchParams.get("debug") === "ia"
      ? {
          userId,
          email,
          lectura: debugLectura,
          fila: (await admin.from("ai_routine_access").select("*").eq("user_id", userId).maybeSingle()).data,
          rpc: await estadoIARutinas(admin, userId).catch((e) => ({ error: String((e as any)?.message ?? e) })),
        }
      : undefined;

    let usos: UsoIA[] = [];
    if (profile?.avatar_url) {
      try {
        const blob = JSON.parse(profile.avatar_url);
        if (Array.isArray(blob?.iaUsage)) usos = blob.iaUsage;
      } catch {
        // Si el blob no es JSON, no hay consumos registrados.
      }
    }

    return NextResponse.json(
      {
        ...estado,
        configurado,
        legado: esLegacy,
        generaciones_por_periodo: IA_GENERACIONES_POR_PERIODO,
        consumo: juntaUsos(usos),
        iaVersion: "v6",
        ...(depuracion ? { debug: depuracion } : {}),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    console.error("routine usage error:", String(err?.message ?? err));
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
