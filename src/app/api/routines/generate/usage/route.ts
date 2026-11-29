import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { correoHabilitadoParaIA } from "@/lib/ai-access";
import { juntaUsos, type UsoIA } from "@/lib/ai-usage";

export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

/** Consulta de consumo: mismo acceso restringido que la generación. */
export async function GET(req: NextRequest) {
  try {
    const auth = req.headers.get("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_KEY) {
      return NextResponse.json({ error: "Servicio no configurado" }, { status: 500 });
    }

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await userClient.auth.getUser(token);
    if (error || !data?.user) return NextResponse.json({ error: "Sesión inválida o expirada" }, { status: 401 });

    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
    const { data: profile } = await admin.from("profiles").select("role, avatar_url").eq("id", data.user.id).maybeSingle();
    const email = String(data.user.email ?? "");
    if (!correoHabilitadoParaIA(email) || String((profile as any)?.role ?? "").toLowerCase() !== "coach") {
      return NextResponse.json({ error: "Esta información solo está disponible durante la fase de pruebas." }, { status: 403 });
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
    return NextResponse.json(juntaUsos(usos), { headers: { "Cache-Control": "no-store" } });
  } catch (err: any) {
    console.error("routine usage error:", String(err?.message ?? err));
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
