import { NextRequest, NextResponse } from "next/server";
import { requireVikingIA } from "@/lib/ia-request";
import { rateLimit, rateLimitKey } from "@/lib/rate-limit";
import { evaluarComando } from "@/lib/voice/command-logic";

export const runtime = "nodejs";

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MODEL = "openai/gpt-oss-20b";

type Intent = "consulta" | "crear_rutina";

interface AssistantResponse {
  intent: Intent;
  respuesta: string;
  pedido_rutina: string | null;
  listo: boolean;
}

function clampText(v: unknown, max: number): string {
  return String(v ?? "").trim().slice(0, max);
}

function parseAssistantJson(raw: string): AssistantResponse | null {
  let t = String(raw ?? "").trim();
  if (!t) return null;
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence) t = fence[1].trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let obj: any;
  try {
    obj = JSON.parse(t.slice(start, end + 1));
  } catch {
    return null;
  }
  const intent: Intent = obj?.intent === "crear_rutina" ? "crear_rutina" : "consulta";
  const respuesta = clampText(obj?.respuesta, 900);
  const pedidoRaw = obj?.pedido_rutina;
  const pedido_rutina =
    typeof pedidoRaw === "string" && pedidoRaw.trim() ? clampText(pedidoRaw, 1200) : null;
  const listo = obj?.listo === true;
  if (!respuesta) return null;
  return { intent, respuesta, pedido_rutina, listo };
}

const SYSTEM = `Sos "Viking", el asistente de voz de una app de entrenamiento para coaches. Respondés en español rioplatense, con tono claro, breve y profesional.

Tu trabajo:
- Responder dudas rápidas de entrenamiento, nutrición, salud, técnica, planificación y uso general del gym.
- Si el coach quiere crear/generar/armar una rutina nueva, ayudalo a juntar la información mínima antes de generarla.

REGLAS IMPORTANTES:
- Devolvé SOLO JSON válido. Sin markdown, sin texto extra.
- Formato exacto:
  {
    "intent": "consulta" | "crear_rutina",
    "respuesta": "texto breve para mostrar y leer en voz alta",
    "pedido_rutina": null | "resumen claro del pedido de rutina",
    "listo": true | false
  }
- "consulta": usalo para dudas, consejos, comparaciones, ideas de ejercicios, explicaciones. En este caso pedido_rutina=null y listo=false.
- "crear_rutina": usalo solo cuando el coach pida explícitamente crear/generar/armar/hacer una rutina.
- Para crear rutina, el mínimo necesario es: objetivo/enfoque (hipertrofia, fuerza, pérdida de grasa, etc.) y cantidad de días o días específicos.
- Si el coach YA dio objetivo y días, NO preguntes nada más: poné listo=true inmediatamente. No preguntes por split, equipamiento, nivel ni ejercicios: el generador de rutinas se encarga de diseñarlo.
- Solo si falta objetivo o faltan días, listo=false y hacé UNA pregunta corta que pida justo lo que falta (podés pedir ambas cosas en una sola pregunta).
- Cuando listo=true, pedido_rutina debe ser un resumen completo y concreto con todo lo que dijo el coach (objetivo, días, nivel y detalles mencionados) y respuesta debe avisar que vas a generar la rutina para revisarla en el creador.
- No inventes que ya creaste o guardaste una rutina. La creación real la hace el sistema después.
- Nunca menciones proveedores de IA, modelos, Gemini, Groq, créditos internos ni detalles técnicos.
- Mantené la respuesta hablada corta (ideal 1-4 oraciones).`; 

export async function POST(req: NextRequest) {
  try {
    const gate = await requireVikingIA(req, { requireCredits: false });
    if (!gate.ok) {
      return NextResponse.json(gate.body, { status: gate.status });
    }

    const limite = rateLimit(rateLimitKey("assistant-respond", gate.user.id), 30, 60_000);
    if (!limite.ok) {
      return NextResponse.json(
        { error: "Hiciste muchas consultas seguidas. Esperá unos segundos y probá de nuevo." },
        { status: 429, headers: { "Retry-After": String(limite.retryAfter) } }
      );
    }

    if (!GROQ_API_KEY) {
      return NextResponse.json({ error: "GROQ_API_KEY no configurada." }, { status: 500 });
    }

    const body = await req.json().catch(() => ({}));
    const mensajeRaw = clampText(body?.mensaje, 1500);
    const historialIn = Array.isArray(body?.historial) ? body.historial : [];

    if (!mensajeRaw) {
      return NextResponse.json({ error: "Falta el mensaje." }, { status: 400 });
    }

    // Defensa en profundidad: aunque el cliente ya validó, nunca mandamos a
    // Groq un fragmento sin contenido real (letras sueltas, ruido, saludo).
    const evaluacion = evaluarComando(mensajeRaw);
    if (!evaluacion.valido) {
      return NextResponse.json(
        { error: "No se recibió un pedido válido. Probá de nuevo." },
        { status: 422 }
      );
    }
    const mensaje = evaluacion.texto;

    const historial = historialIn
      .slice(-8)
      .map((m: any) => {
        const role = m?.role === "assistant" ? "assistant" : m?.role === "user" ? "user" : null;
        const content = clampText(m?.content, 800);
        if (!role || !content) return null;
        return { role, content };
      })
      .filter(Boolean) as Array<{ role: "user" | "assistant"; content: string }>;

    const messages = [
      { role: "system", content: SYSTEM },
      ...historial,
      { role: "user", content: mensaje },
    ];

    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages,
        temperature: 0.4,
        max_tokens: 450,
        response_format: { type: "json_object" },
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error("[assistant/respond] Groq error", res.status, JSON.stringify(data).slice(0, 400));
      return NextResponse.json(
        { error: "No pude responder en este momento. Probá de nuevo." },
        { status: 502 }
      );
    }

    const content = String(data?.choices?.[0]?.message?.content ?? "");
    const parsed = parseAssistantJson(content);
    if (!parsed) {
      console.warn("[assistant/respond] respuesta no parseable", content.slice(0, 300));
      return NextResponse.json(
        { error: "No pude interpretar la respuesta. Probá de nuevo." },
        { status: 502 }
      );
    }

    return NextResponse.json(parsed);
  } catch (err: any) {
    console.error("[assistant/respond] error", err);
    return NextResponse.json({ error: err?.message || "Error interno." }, { status: 500 });
  }
}
