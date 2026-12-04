import { NextRequest, NextResponse } from "next/server";
import { requireVikingIA } from "@/lib/ia-request";
import { rateLimit, rateLimitKey } from "@/lib/rate-limit";

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const TRANSCRIBE_URL = "https://api.groq.com/openai/v1/audio/transcriptions";

/** Groq acepta hasta 25 MB; dejamos margen para no gastar ancho de banda inútil. */
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
/** Por debajo de esto no hay voz: es un click, silencio o un blob vacío. */
const MIN_AUDIO_BYTES = 1024;
const LIMITE_POR_MINUTO = 20;

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    // Solo coaches con Viking IA activa pueden usar el micrófono de la app.
    const gate = await requireVikingIA(req, { requireCredits: false });
    if (!gate.ok) {
      return NextResponse.json(gate.body, { status: gate.status });
    }

    const limite = rateLimit(rateLimitKey("transcribe", gate.user.id), LIMITE_POR_MINUTO, 60_000);
    if (!limite.ok) {
      return NextResponse.json(
        { error: "Hiciste muchos intentos de dictado seguidos. Esperá unos segundos." },
        { status: 429, headers: { "Retry-After": String(limite.retryAfter) } }
      );
    }

    if (!GROQ_API_KEY) {
      return NextResponse.json({ error: "GROQ_API_KEY no configurada." }, { status: 500 });
    }

    const form = await req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") {
      return NextResponse.json({ error: "No se recibió audio." }, { status: 400 });
    }

    if (file.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "El audio es demasiado largo. Grabá un mensaje más corto." },
        { status: 413 }
      );
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "El audio está vacío." }, { status: 400 });
    }
    if (file.size < MIN_AUDIO_BYTES) {
      return NextResponse.json({ error: "El audio es demasiado corto." }, { status: 400 });
    }
    const tipo = String(file.type ?? "");
    if (tipo && !tipo.startsWith("audio/") && !tipo.startsWith("video/")) {
      return NextResponse.json({ error: "Formato de audio no soportado." }, { status: 415 });
    }

    const models = ["whisper-large-v3-turbo", "whisper-large-v3"];
    let lastStatus = 502;

    for (const model of models) {
      const gfd = new FormData();
      gfd.append("file", file as Blob, "audio.webm");
      gfd.append("model", model);
      gfd.append("language", "es");
      gfd.append("temperature", "0");

      try {
        const res = await fetch(TRANSCRIBE_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
          body: gfd,
        });

        if (res.ok) {
          const data = await res.json();
          const text = (data?.text ?? "").trim();
          return NextResponse.json({ text });
        }

        lastStatus = res.status;
        console.error("[Groq transcribe error]", res.status, model, await res.text());
      } catch (e) {
        console.error("[Groq transcribe fetch error]", model, e);
      }
    }

    return NextResponse.json({ error: "No se pudo transcribir el audio." }, { status: lastStatus });
  } catch (err: any) {
    console.error("transcribe error:", err);
    return NextResponse.json({ error: err?.message || "Error interno" }, { status: 500 });
  }
}
