import { NextRequest, NextResponse } from "next/server";
import { requireCoachAuth } from "@/lib/ia-request";
import {
  consumirIARutinas,
  estadoIARutinasFresco,
} from "@/lib/ai-routines-server";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Confirma el consumo del intento de una rutina que YA quedó cargada en el
 * generador. Es idempotente: confirmar dos veces la misma reserva no descuenta
 * dos veces (lo garantiza `ai_routine_consumir`).
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireCoachAuth(req);
    if (!auth.ok) {
      return NextResponse.json(auth.body, { status: auth.status });
    }

    const body = await req.json().catch(() => ({}));
    const reservaId = String(body?.reservaId ?? "").trim();
    if (!UUID_RE.test(reservaId)) {
      return NextResponse.json(
        { error: "Reserva inválida.", codigo: "reserva_invalida" },
        { status: 400 }
      );
    }

    const estado = await consumirIARutinas(auth.admin, auth.user.id, reservaId);
    if (!estado) {
      const fresco = await estadoIARutinasFresco(auth.admin, auth.user.id).catch(
        () => null
      );
      return NextResponse.json(
        {
          error:
            "La reserva ya no está activa. No se descontó ningún intento.",
          codigo: "reserva_inactiva",
          ...(fresco ? { iaCreditos: fresco } : {}),
        },
        { status: 409 }
      );
    }

    return NextResponse.json({ ok: true, iaCreditos: estado });
  } catch (err: any) {
    console.error(
      "[IA rutinas] error al confirmar reserva",
      String(err?.message ?? err)
    );
    return NextResponse.json(
      { error: "No se pudo confirmar el uso de la generación." },
      { status: 500 }
    );
  }
}
