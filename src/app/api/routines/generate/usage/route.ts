import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { correoHabilitadoParaIA } from "@/lib/ai-access";
import { juntaUsos, type UsoIA } from "@/lib/ai-usage";
import { IA_GENERACIONES_POR_PERIODO } from "@/lib/experimental";
import {
  asegurarAccesoLegacyIA,
  esErrorFuncionFaltante,
  getIAAdminClient,
  type EstadoIARutinas,
} from "@/lib/ai-routines-server";

export const dynamic = "force-dynamic";

let debugRenovacion: Record<string, unknown> | null = null;

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/**
 * Lee el estado leyendo directamente las tablas que usa el panel admin.
 *
 * IMPORTANTE: las respuestas GET de PostgREST pueden quedar cacheadas en
 * producción (el panel ve un valor y el coach otro). Por eso cada consulta
 * lleva un filtro `created_at < mañana` con la fecha calculada en cada llamada:
 * la URL cambia siempre y la lectura es fresca.
 */
async function estadoDirecto(
  client: ReturnType<typeof getIAAdminClient>,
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
  debugRenovacion = { userId, fuente: credito?.fuente ?? null, vencido, renovable, fin: credito?.periodo_fin ?? null };
  if (renovable) {
    // El permiso del admin es permanente: se renuevan 20 usos cada 30 días.
    const inicio = ahora.toISOString();
    const fin = new Date(ahora.getTime() + 30 * 86_400_000).toISOString();
    const renovado = await client.from("ai_routine_credits").upsert(
      {
        user_id: userId,
        fuente: credito?.fuente === "legacy" ? "legacy" : "manual",
        periodo_inicio: inicio,
        periodo_fin: fin,
        total: IA_GENERACIONES_POR_PERIODO,
        usadas: 0,
        updated_at: inicio,
      },
      { onConflict: "user_id" }
    );
    debugRenovacion = { ...debugRenovacion, upsertError: renovado.error?.message ?? null };
    credito = (
      await client
        .from("ai_routine_credits")
        .select("fuente,periodo_inicio,periodo_fin,total,usadas")
        .eq("user_id", userId)
        .lt("periodo_inicio", futuro)
        .maybeSingle()
    ).data;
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

    const estado: EstadoIARutinas = await estadoDirecto(admin, userId);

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
        iaVersion: "v7",
        ...(req.nextUrl.searchParams.get("debug") === "ia" ? { debug: debugRenovacion } : {}),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    console.error("routine usage error:", String(err?.message ?? err));
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
