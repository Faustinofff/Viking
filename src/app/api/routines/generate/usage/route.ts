import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { correoHabilitadoParaIA } from "@/lib/ai-access";
import { juntaUsos, type UsoIA } from "@/lib/ai-usage";
import { IA_GENERACIONES_POR_PERIODO } from "@/lib/experimental";
import {
  accesoHabilitadoPorAdmin,
  asegurarAccesoLegacyIA,
  esErrorFuncionFaltante,
  estadoIARutinas,
  estadoIARutinasDirecto,
  getIAAdminClient,
  type EstadoIARutinas,
} from "@/lib/ai-routines-server";

export const dynamic = "force-dynamic";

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
    let estado: EstadoIARutinas = { acceso: false, motivo: "sin_acceso" };
    let configurado = true;
    try {
      estado = esLegacy
        ? await asegurarAccesoLegacyIA(admin, userId)
        : await estadoIARutinas(admin, userId);
    } catch (e) {
      if (esErrorFuncionFaltante(e)) {
        configurado = false;
        estado = { acceso: false, motivo: "no_configurado" };
      } else {
        throw e;
      }
    }

    // El panel admin es la autoridad para altas y bajas manuales.
    const habilitadoPorAdmin = await accesoHabilitadoPorAdmin(admin, userId);
    const depuracion = req.nextUrl.searchParams.get("debug") === "ia"
      ? {
          build: "ia-directo-v4",
          userId,
          email,
          habilitadoPorAdmin,
          filaAdmin: (await admin.from("ai_routine_access").select("*").eq("user_id", userId).maybeSingle()).data,
          rpc: await estadoIARutinas(admin, userId).catch((e) => ({ error: String((e as any)?.message ?? e) })),
          estadoAntes: estado,
        }
      : null;
    if (habilitadoPorAdmin === false) {
      estado = { acceso: false, motivo: "desactivado", fuente: estado.fuente };
    } else if (!estado.acceso && estado.motivo === "sin_acceso") {
      // Un coach habilitado a mano debe verlo de inmediato, aunque la RPC
      // no vea la fila en este proyecto.
      const directo = await estadoIARutinasDirecto(admin, userId);
      if (directo) estado = directo;
    }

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
        ...(depuracion ? { debug: depuracion } : {}),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    console.error("routine usage error:", String(err?.message ?? err));
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
