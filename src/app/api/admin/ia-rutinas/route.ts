import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { ADMIN_SUPABASE_URL, getAdminClient, isAdmin } from "@/lib/admin";
import { IA_GENERACIONES_POR_PERIODO } from "@/lib/experimental";
import {
  desactivarIARutinasManual,
  esErrorFuncionFaltante,
  otorgarIARutinasManual,
} from "@/lib/ai-routines-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function noStoreHeaders(): Record<string, string> {
  return {
    "Cache-Control": "no-store, max-age=0, must-revalidate",
    Pragma: "no-cache",
    Expires: "0",
  };
}

function error(msg: string, status = 500) {
  return NextResponse.json({ error: msg }, { status, headers: noStoreHeaders() });
}

/**
 * Gate REAL del panel admin: Bearer token de Supabase + email del admin.
 * Las APIs admin viejas no validan esto; esta sí.
 */
async function requireAdmin(req: NextRequest): Promise<{ id: string; email: string } | null> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  if (!anon) return null;
  const cliente = createClient(ADMIN_SUPABASE_URL, anon, { auth: { persistSession: false } });
  const { data, error: authError } = await cliente.auth.getUser(token);
  if (authError || !data?.user) return null;
  if (!isAdmin(data.user.email)) return null;
  return { id: data.user.id, email: data.user.email ?? "" };
}

interface FilaCoach {
  id: string;
  email: string;
  display_name: string;
  created_at: string | null;
  activo: boolean;
  fuente: string | null;
  total: number;
  usadas: number;
  disponibles: number;
  periodo_inicio: string | null;
  periodo_fin: string | null;
  renovacion: string | null;
  notas: string | null;
}

function construirFilas(
  coaches: any[],
  accesos: any[],
  creditos: any[]
): FilaCoach[] {
  const ahora = Date.now();
  const mapaAcceso = new Map(accesos.map((a: any) => [a.user_id, a]));
  const mapaCreditos = new Map(creditos.map((c: any) => [c.user_id, c]));
  return coaches.map((p: any) => {
    const acceso: any = mapaAcceso.get(p.id) ?? null;
    const credito: any = mapaCreditos.get(p.id) ?? null;
    const vencido = !credito?.periodo_fin || Date.parse(String(credito.periodo_fin)) <= ahora;
    const activo = acceso?.activo === true && !vencido;
    const total = Number(credito?.total ?? IA_GENERACIONES_POR_PERIODO);
    const usadas = Number(credito?.usadas ?? 0);
    return {
      id: p.id,
      email: p.email ?? "",
      display_name: p.display_name ?? p.email ?? p.id,
      created_at: p.created_at ?? null,
      activo,
      fuente: acceso?.fuente ?? credito?.fuente ?? null,
      total,
      usadas,
      disponibles: Math.max(total - usadas, 0),
      periodo_inicio: credito?.periodo_inicio ?? null,
      periodo_fin: credito?.periodo_fin ?? null,
      renovacion: credito?.periodo_fin ?? null,
      notas: acceso?.notas ?? null,
    };
  });
}

/** GET /api/admin/ia-rutinas → coaches con su acceso y consumo de Viking IA. */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return error("Acceso denegado", 403);

  try {
    const { searchParams } = new URL(req.url);
    const coachId = String(searchParams.get("coachId") ?? "").trim();

    const client = getAdminClient();
    let query = client
      .from("profiles")
      .select("id, email, display_name, created_at")
      .eq("role", "coach")
      .order("created_at", { ascending: false });
    if (coachId) query = query.eq("id", coachId);

    const { data: coaches, error: coachesError } = await query;
    if (coachesError) throw coachesError;

    const ids = (coaches ?? []).map((c: any) => c.id);
    const futuro = new Date(Date.now() + 86_400_000).toISOString();
    let accesos: any[] = [];
    let creditos: any[] = [];
    if (ids.length > 0) {
      const [resAccesos, resCreditos] = await Promise.all([
        client.from("ai_routine_access").select("*").in("user_id", ids).lt("created_at", futuro),
        client.from("ai_routine_credits").select("*").in("user_id", ids).lt("periodo_inicio", futuro),
      ]);
      if (resAccesos.error) throw resAccesos.error;
      if (resCreditos.error) throw resCreditos.error;
      accesos = resAccesos.data ?? [];
      creditos = resCreditos.data ?? [];
    }

    const filas = construirFilas(coaches ?? [], accesos, creditos);
    return NextResponse.json(
      { coaches: filas, coach: coachId ? (filas[0] ?? null) : undefined },
      { headers: noStoreHeaders() }
    );
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    if (esErrorFuncionFaltante(e) || msg.includes("does not exist") || msg.includes("relation")) {
      return error("Falta aplicar la migración de Viking IA en Supabase (docs/migration-ia-rutinas-addon.sql).", 500);
    }
    return error(msg, 500);
  }
}

/**
 * POST /api/admin/ia-rutinas → activa/desactiva el adicional a un coach.
 * Body: { coachId, enabled, dias?, total?, notas? }
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return error("Acceso denegado", 403);

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return error("JSON inválido", 400);
  }

  const coachId = String(body?.coachId ?? "").trim();
  const enabled = body?.enabled === true;
  if (!coachId || typeof body?.enabled !== "boolean") {
    return error("Parámetros inválidos", 400);
  }

  try {
    const client = getAdminClient();
    const { data: profile, error: perfilError } = await client
      .from("profiles")
      .select("id, role, email, display_name")
      .eq("id", coachId)
      .maybeSingle();
    if (perfilError) throw perfilError;
    if (!profile) return error("Coach no encontrado", 404);
    if (String(profile.role ?? "").toLowerCase() !== "coach") {
      return error("Viking IA solo se asigna a coaches.", 400);
    }

    if (enabled) {
      const dias = Number(body?.dias ?? 30);
      const total = Number(body?.total ?? IA_GENERACIONES_POR_PERIODO);
      await otorgarIARutinasManual(client, {
        userId: coachId,
        dias,
        total,
        notas: typeof body?.notas === "string" ? body.notas.slice(0, 500) : `Habilitado por ${admin.email}`,
      });
    } else {
      await desactivarIARutinasManual(client, coachId);
    }

    const futuro = new Date(Date.now() + 86_400_000).toISOString();
    const { data: acceso } = await client
      .from("ai_routine_access")
      .select("*")
      .eq("user_id", coachId)
      .lt("created_at", futuro)
      .maybeSingle();
    const { data: credito } = await client
      .from("ai_routine_credits")
      .select("*")
      .eq("user_id", coachId)
      .lt("periodo_inicio", futuro)
      .maybeSingle();

    const [fila] = construirFilas([{ ...profile }], acceso ? [acceso] : [], credito ? [credito] : []);
    return NextResponse.json({ success: true, coach: fila }, { headers: noStoreHeaders() });
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    if (esErrorFuncionFaltante(e) || msg.includes("does not exist") || msg.includes("relation")) {
      return error("Falta aplicar la migración de Viking IA en Supabase (docs/migration-ia-rutinas-addon.sql).", 500);
    }
    return error(msg, 500);
  }
}
