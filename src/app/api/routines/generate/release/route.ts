import { NextRequest, NextResponse } from "next/server";
import { requireCoachAuth } from "@/lib/ia-request";
import {
  estadoIARutinasFresco,
  liberarIARutinas,
} from "@/lib/ai-routines-server";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SOLICITUD_RE = /^[A-Za-z0-9._:-]{6,120}$/;

/**
 * Libera la reserva de una generación que no llegó a quedar disponible en el
 * generador (fallo de preparación, de navegación, de red o timeout). Es
 * idempotente y sólo afecta reservas en estado `reservada`.
 *
 * Acepta `reservaId` (respuesta normal del generate) o `solicitudId`
 * (idempotency key que el cliente genera ANTES del request). El segundo caso
 * permite liberar aunque la respuesta del servidor se haya perdido por red.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireCoachAuth(req);
    if (!auth.ok) {
      return NextResponse.json(auth.body, { status: auth.status });
    }

    const body = await req.json().catch(() => ({}));
    let reservaId = String(body?.reservaId ?? "").trim();
    const solicitudId = String(body?.solicitudId ?? "").trim();

    if (reservaId && !UUID_RE.test(reservaId)) {
      return NextResponse.json(
        { error: "Reserva inválida.", codigo: "reserva_invalida" },
        { status: 400 }
      );
    }
    if (!reservaId && solicitudId && !SOLICITUD_RE.test(solicitudId)) {
      return NextResponse.json(
        { error: "Solicitud inválida.", codigo: "solicitud_invalida" },
        { status: 400 }
      );
    }
    if (!reservaId && !solicitudId) {
      return NextResponse.json(
        { error: "Falta la reserva o la solicitud.", codigo: "sin_identificador" },
        { status: 400 }
      );
    }

    // Sin reservaId explícita, buscamos la reserva activa de esa solicitud.
    // Se filtra por user_id: nunca se puede liberar una reserva ajena.
    if (!reservaId && solicitudId) {
      const { data } = await auth.admin
        .from("ai_routine_reservations")
        .select("id")
        .eq("user_id", auth.user.id)
        .eq("generacion_id", solicitudId)
        .eq("estado", "reservada")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      reservaId = String((data as any)?.id ?? "");
    }

    if (reservaId) {
      await liberarIARutinas(auth.admin, auth.user.id, reservaId);
    }

    const fresco = await estadoIARutinasFresco(auth.admin, auth.user.id).catch(
      () => null
    );

    return NextResponse.json({
      ok: true,
      liberada: Boolean(reservaId),
      ...(fresco ? { iaCreditos: fresco } : {}),
    });
  } catch (err: any) {
    console.error(
      "[IA rutinas] error al liberar reserva",
      String(err?.message ?? err)
    );
    // La liberación nunca debe romper el flujo del cliente: la reserva vence
    // sola a los 15 minutos y no consume el intento.
    return NextResponse.json({ ok: true, liberada: false });
  }
}
