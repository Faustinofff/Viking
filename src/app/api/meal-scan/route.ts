import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { buscarAlimento, calcularMacros, normalizar, sumarMacros, type FoodItem, type Macros } from "@/lib/food-catalog";
import { FRANJAS, MAX_USOS_POR_FRANJA, fechaHoyAR } from "@/lib/meal-log";

// Proveedor de visión configurable. Por defecto usa Groq (gratis, menos preciso).
// Vía gratis hoy: Google Gemini (tier free, sin tarjeta). Key en https://aistudio.google.com/app/apikey
//   VISION_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
//   VISION_API_KEY=AIza...
//   VISION_MODEL=gemini-2.5-flash
// Vía paga precisa: OpenAI directo.
//   VISION_BASE_URL=https://api.openai.com/v1
//   VISION_API_KEY=sk-...
//   VISION_MODEL=gpt-4o-mini   (o gpt-4o)
// Cualquier endpoint compatible con OpenAI Chat Completions sirve.
const VISION_BASE_URL = (process.env.VISION_BASE_URL ?? "https://api.groq.com/openai/v1").replace(/\/$/, "");
const VISION_API_KEY = process.env.VISION_API_KEY ?? process.env.GROQ_API_KEY;
const VISION_MODEL = process.env.VISION_MODEL ?? "qwen/qwen3.8-27b";

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: any;
}

async function llmChat(messages: ChatMessage[], maxTokens: number, signal?: AbortSignal): Promise<string | null> {
  if (!VISION_API_KEY) return null;
  const llamar = async (json: boolean) => {
    const res = await fetch(`${VISION_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${VISION_API_KEY}` },
      signal,
      body: JSON.stringify({
        model: VISION_MODEL,
        messages,
        temperature: 0.2,
        max_tokens: maxTokens,
        ...(json ? { response_format: { type: "json_object" } } : {}),
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.choices?.[0]?.message?.content ?? null;
  };
  const primero = await llamar(true);
  if (primero !== null) return primero;
  // Algunos proveedores (ej. Gemini) no aceptan response_format: reintentamos sin éste.
  return llamar(false);
}



const MAX_IMAGE_CHARS = 4_000_000; // ~3 MB binarios (límite de body en Vercel ~4.5 MB)

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const supabaseServiceKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

const FRANJAS_VALIDAS = new Set(FRANJAS.map((f) => f.id as string));

function getServiceClient() {
  return createClient(supabaseUrl, supabaseServiceKey);
}

function extractBlob(profile: any): { blob: Record<string, any>; originalUrl: string } {
  let blob: Record<string, any> = {};
  let originalUrl = "";
  if (profile?.avatar_url) {
    try {
      const parsed = JSON.parse(profile.avatar_url);
      if (typeof parsed === "object" && !Array.isArray(parsed)) {
        blob = parsed;
        originalUrl = blob._url ?? "";
      }
    } catch {
      originalUrl = profile.avatar_url;
    }
  }
  return { blob, originalUrl };
}

// Lee y consume un uso de IA para la franja del día.
async function consumirUso(
  userId: string,
  franja: string
): Promise<{ bloqueado: boolean; consumido: boolean; restantes: number | null }> {
  if (!supabaseServiceKey) return { bloqueado: false, consumido: false, restantes: null };
  const client = getServiceClient();
  const { data: profile } = await client
    .from("profiles")
    .select("avatar_url")
    .eq("id", userId)
    .maybeSingle();
  const { blob, originalUrl } = extractBlob(profile);
  const fecha = fechaHoyAR();
  const uses = blob.mealScanUses ?? {};
  const dia = uses[fecha] ?? {};
  const actual = Number(dia[franja]) || 0;
  if (actual >= MAX_USOS_POR_FRANJA) return { bloqueado: true, consumido: false, restantes: 0 };
  dia[franja] = actual + 1;
  uses[fecha] = dia;
  blob.mealScanUses = uses;
  if (originalUrl) blob._url = originalUrl;
  await client.from("profiles").update({ avatar_url: JSON.stringify(blob) }).eq("id", userId);
  return { bloqueado: false, consumido: true, restantes: MAX_USOS_POR_FRANJA - dia[franja] };
}

// Devuelve un uso consumido cuando el análisis falla (no se le cobra al alumno).
async function devolverUso(userId: string, franja: string): Promise<void> {
  if (!supabaseServiceKey) return;
  try {
    const client = getServiceClient();
    const { data: profile } = await client
      .from("profiles")
      .select("avatar_url")
      .eq("id", userId)
      .maybeSingle();
    const { blob, originalUrl } = extractBlob(profile);
    const fecha = fechaHoyAR();
    const uses = blob.mealScanUses ?? {};
    const dia = uses[fecha] ?? {};
    dia[franja] = Math.max(0, (Number(dia[franja]) || 0) - 1);
    uses[fecha] = dia;
    blob.mealScanUses = uses;
    if (originalUrl) blob._url = originalUrl;
    await client.from("profiles").update({ avatar_url: JSON.stringify(blob) }).eq("id", userId);
  } catch {}
}

async function usosRestantes(userId: string, franja: string | null): Promise<number | null> {
  if (!supabaseServiceKey || !franja) return null;
  const client = getServiceClient();
  const { data: profile } = await client
    .from("profiles")
    .select("avatar_url")
    .eq("id", userId)
    .maybeSingle();
  const { blob } = extractBlob(profile);
  const actual = Number(blob.mealScanUses?.[fechaHoyAR()]?.[franja]) || 0;
  return Math.max(0, MAX_USOS_POR_FRANJA - actual);
}

const SYSTEM_PROMPT =
  'Sos un nutricionista experto que analiza fotos de comidas. Devolvé SOLO un JSON con esta forma exacta: ' +
  '{"alimentos":[{"nombre":"string","gramos":number,"confianza":number,"kcal":number,"proteina":number,"carbohidratos":number,"grasas":number}]}. ' +
  'Reglas: usá nombres claros y en singular, como se sirve el plato. ' +
  "Detectá TODOS los elementos de comida que se ven en el plato, sin omitir ninguno. " +
  "Identificá cada elemento COMO ESTÁ SERVIDO y como lo conoce la gente: 'milanesa de pollo', 'empanada de carne', 'tarta de verduras', 'hamburguesa', 'pizza', 'guiso', 'arroz', 'puré de papa', 'ensalada'. " +
  "REGLA GENERAL: NUNCA descompongas un plato preparado en sus ingredientes de cocina. Vale para CUALQUIER alimento: una empanada NO es 'carne, masa y huevo', una tarta NO es 'masa, verduras y crema', una milanesa NO es 'pollo, pan rallado y huevo', un guiso NO es sus ingredientes. El elemento es el plato entero (ej: 'empanada de carne'). " +
  "Distingui preparaciones: si la papa está pisada o hecha puré, decí 'puré de papa', NUNCA 'papa hervida'. Si algo está frito o empanizado, decí el nombre del plato (ej: 'milanesa de pollo'). " +
  "Separalos en elementos distintos SOLO cuando son componentes visiblemente separados en el plato que se comen por separado (ej: una milanesa y su puré al lado → 'milanesa de pollo' y 'puré de papa'; carne con guarnición). " +
  "ANTES DE RESPONDER: volvé a mirar la foto y verificá que estén TODOS los alimentos visibles. Si una ensalada tiene varios vegetales (lechuga, pepino, tomate, rúcula, cebolla, etc.), listalos TODOS, no solo los más obvios. " +
  "Nombrá SIEMPRE cada alimento de forma concreta y específica (ej: 'tomate', 'lechuga', 'zanahoria', 'pechuga de pollo'), NUNCA uses términos genéricos o de plato como 'ensalada', 'guarnición', 'acompañamiento' o 'verduras'. Si ves un tomate, decí 'tomate'; si ves lechuga, decí 'lechuga'. " +
  "Si hay varios trozos del mismo alimento, devolvé UN solo elemento con el gramo total. " +
  "gramos = peso NETO del alimento TAL COMO SE SIRVE EN EL PLATO (peso cocido/servido final; NO agregues peso de crudo, NO infles el valor). " +
  "Para estimar los gramos NO uses porciones genéricas por defecto (evitá asumir siempre 150 g de carne o 200 g de carbohidratos). Calculá según referencias visuales: " +
  "1) ANCLA DE ESCALA: si ves el círculo blanco, representa un plato de ~26 cm de diámetro; usalo de regla. Si hay cubiertos, el tenedor o cuchillo mide ~18-20 cm. Usá alimentos de tamaño conocido como ancla: un tomate cherry pesa 15-20 g (cada mitad ~8-10 g), un huevo entero cocido ~50 g, media palta mediana ~75-80 g, una rodaja de pan ~25-30 g. Estimá qué proporción del plato ocupa cada alimento. " +
  "2) GEOMETRÍA Y CORTES: en carnes y alimentos fileteados, contá las piezas o fetas visibles y evaluá el grosor (finas vs. gruesas). Ej: 5-6 fetas diagonales finas de pechuga ≈ media pechuga chica (~110-125 g), NO una pechuga entera. En granos/cereales (arroz, quinoa) y ensaladas, evaluá la altura o profundidad de la capa (si es una base plana o una montaña). " +
  "3) Si no hay NINGUNA referencia visible, recién ahí usá una porción típica de una persona y no exageres: una pechuga ~150-200 g, una guarnición ~150-200 g, un plato principal completo ~350-600 g. Ante la duda, elegí la porción normal, no la grande. " +
  "REGLAS DE CALIBRACIÓN DE CARNES: " +
  "1) HUESO: en cortes con hueso (pata, muslo, costillar, alitas, chuletas) NUNCA cuentes el hueso ni el cartílago como carne; devolvé SOLO la carne comestible NETA (el hueso/cartílago/merma es ~30-40% del volumen). Referencias: una pata de pollo cocida ≈ 45-55 g de carne; un muslo ≈ 70-90 g; un cuarto trasero (pata+muslo) ≈ 140-190 g netos. Una porción individual de pollo no suele superar ~200-220 g netos salvo que sea pollo entero deshuesado. " +
  "2) COHERENCIA: una comida individual aporta típicamente 30-65 g de proteína en total; si tu estimación da más de ~70 g de proteína en un plato individual, inflaste los gramos: recalculá hacia abajo. " +
  "3) PIEL DE AVES: si el pollo está asado o a la parrilla con piel dorada visible, nombralo 'pollo con piel' (NO como pechuga magra) y usá un perfil con piel (~13-15 g de grasa y ~25 g de proteína por 100 g). " +
  "COHERENCIA DE MACRONUTRIENTES (respetá el perfil real de cada alimento): almidones, panes, pastas, cereales, tubérculos, frutas y verduras → el macronutriente dominante son los CARBOHIDRATOS; NUNCA devuelvas 0 g de carbohidratos en ellos ni les asignes proteína de carne (usá entre 1 y 10 g de proteína por 100 g). Carnes y pescados → carbohidratos 0 g (salvo rebozados) y ~22-30 g de proteína por 100 g. Aceites y grasas puras → 100% grasa, 0 g de proteína y 0 g de carbohidratos. " +
  "kcal, proteina, carbohidratos y grasas = valores TOTALES de esa porción (NO por 100 g). " +
  "Estimá SIEMPRE, incluso si dudás: devolvé tu mejor estimación, nunca dejes campos en 0. " +
  "confianza entre 0 y 1. " +
  "Referencias de escala: si en la imagen hay un círculo blanco, representa un plato estándar de ~26 cm de diámetro; usalo para calcular el tamaño real. " +
  'Si el usuario da indicaciones, usalas para aclarar o ajustar alimentos y cantidades (ej: si dice "es una empanada de carne", el elemento es empanada de carne). ' +
  'Si no hay comida reconocible, devolvé {"alimentos":[]}.';

interface ItemIA {
  nombre: string;
  gramos: number;
  confianza: number;
  kcal?: number;
  proteina?: number;
  carbohidratos?: number;
  grasas?: number;
}

interface EstimacionPor100 {
  nombre: string;
  kcal: number;
  proteina: number;
  carbohidratos: number;
  grasas: number;
}

// Red de seguridad: estima macros POR 100 g de un alimento por su nombre, sin catálogo.
// Se usa cuando un alimento fuera del catálogo llega sin macros del análisis visual.
async function estimarMacrosTexto(nombres: string[]): Promise<EstimacionPor100[] | null> {
  if (!VISION_API_KEY || nombres.length === 0) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const content = await llmChat(
      [
        {
          role: "system",
          content:
            'Sos un nutricionista experto. Devolvé SOLO un JSON con esta forma exacta: {"alimentos":[{"nombre":"string","kcal":number,"proteina":number,"carbohidratos":number,"grasas":number}]}. ' +
            'Los valores son POR 100 g de alimento, el campo "nombre" debe repetirse exacto a como viene en la consulta. ' +
            "Estimá valores realistas para una porción típica de ese alimento, aunque sea un plato preparado.",
        },
        { role: "user", content: `Estimá los macros por 100 g de: ${nombres.join(", ")}` },
      ],
      400,
      controller.signal
    );
    if (!content) return null;
    let parsed: any = {};
    try {
      parsed = JSON.parse(content);
    } catch {
      const match = content.match(/\{[\s\S]*\}/);
      if (match) {
        try { parsed = JSON.parse(match[0]); } catch { return null; }
      } else {
        return null;
      }
    }
    const arr = Array.isArray(parsed) ? parsed : parsed?.alimentos;
    if (!Array.isArray(arr)) return null;
    return arr
      .filter((e: any) => e && typeof e.nombre === "string")
      .map((e: any) => ({
        nombre: e.nombre,
        kcal: Math.max(0, Math.round(Number(e.kcal) || 0)),
        proteina: Math.round((Number(e.proteina) || 0) * 10) / 10,
        carbohidratos: Math.round((Number(e.carbohidratos) || 0) * 10) / 10,
        grasas: Math.round((Number(e.grasas) || 0) * 10) / 10,
      }));
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function POST(req: NextRequest) {
  let franjaConsumida: string | null = null;
  let scanUserId = "";
  try {
    if (!VISION_API_KEY) {
      return NextResponse.json({ error: "API de visión no configurada" }, { status: 500 });
    }

    const token = req.headers.get("authorization")?.replace("Bearer ", "");
    if (!token) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const publicClient = createClient(supabaseUrl, supabaseAnonKey);
    const { data: { user }, error: userError } = await publicClient.auth.getUser(token);
    if (userError || !user) {
      return NextResponse.json({ error: "Token inválido" }, { status: 401 });
    }

    

    scanUserId = user.id;

    const body = await req.json().catch(() => null);
    const image: string | undefined = body?.image;
    const indicaciones: string = (body?.indicaciones ?? "").toString().slice(0, 500);
    const franjaRaw = (body?.franja ?? "").toString().toLowerCase();
    const franja: string | null = FRANJAS_VALIDAS.has(franjaRaw) ? franjaRaw : null;

    if (!image || typeof image !== "string" || !image.startsWith("data:image/")) {
      return NextResponse.json({ error: "Imagen inválida" }, { status: 400 });
    }
    if (image.length > MAX_IMAGE_CHARS) {
      return NextResponse.json({ error: "La imagen es demasiado grande" }, { status: 413 });
    }

    // Límite de análisis con IA por franja (solo si viene franja y hay service key).
    let usosRestantesFinal: number | null = null;
    if (franja) {
      const uso = await consumirUso(user.id, franja);
      if (uso.bloqueado) {
        return NextResponse.json(
          { error: "Ya usaste los 3 análisis con IA de esta comida. Podés registrar la comida o editarla a mano.", usosRestantes: 0 },
          { status: 429 }
        );
      }
      if (uso.consumido) {
        franjaConsumida = franja;
        usosRestantesFinal = uso.restantes;
      }
    }

    const userText = indicaciones.trim()
      ? `Analizá la comida de la foto. Indicaciones del usuario: ${indicaciones.trim()}`
      : "Analizá la comida de esta foto y estimá los alimentos y sus gramos.";

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    try {
      if (!VISION_API_KEY) {
        return NextResponse.json({ error: "API de visión no configurada" }, { status: 500 });
      }
      const content = await llmChat(
        [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              { type: "text", text: userText },
              { type: "image_url", image_url: { url: image } },
            ],
          },
        ],
        1200,
        controller.signal
      );

      if (content === null) {
        console.error("[meal-scan] Error del proveedor de visión");
        if (franjaConsumida) { await devolverUso(user.id, franjaConsumida); franjaConsumida = null; usosRestantesFinal = await usosRestantes(user.id, franja); }
        return NextResponse.json({ error: "No se pudo analizar la imagen" }, { status: 502 });
      }

      let parsed: { alimentos?: ItemIA[] } = {};
      try {
        parsed = JSON.parse(content);
      } catch {
        const match = content.match(/\{[\s\S]*\}/);
        if (match) {
          try { parsed = JSON.parse(match[0]); } catch {}
        }
      }

      const crudos = Array.isArray(parsed.alimentos) ? parsed.alimentos : [];
      const alimentos = crudos
        .filter((a) => a && typeof a.nombre === "string" && a.nombre.trim())
        .map((a, i) => {
          const gramos = Math.max(0, Math.round(Number(a.gramos) || 0));
          let confianza = Number(a.confianza);
          if (!Number.isFinite(confianza)) confianza = 0.5;
          if (confianza > 1) confianza = confianza / 100;
          confianza = Math.max(0, Math.min(1, confianza));

          const food = buscarAlimento(a.nombre);
          let fuente: "catalogo" | "ia" = "catalogo";
          let ref: FoodItem;
          if (food) {
            ref = food;
          } else {
            // No está en el catálogo: usamos los macros estimados por la IA.
            fuente = "ia";
            const factor = gramos > 0 ? 100 / gramos : 0;
            const num = (v?: number) => (Number.isFinite(Number(v)) ? Number(v) : 0);
            ref = {
              id: `ia_${i}`,
              nombre: a.nombre.trim(),
              aliases: [],
              kcal: Math.round(num(a.kcal) * factor),
              proteina: Math.round(num(a.proteina) * factor * 10) / 10,
              carbohidratos: Math.round(num(a.carbohidratos) * factor * 10) / 10,
              grasas: Math.round(num(a.grasas) * factor * 10) / 10,
            };
          }

          const macros: Macros = calcularMacros(ref, gramos);

          return {
            nombre: a.nombre.trim(),
            nombreCatalogo: food?.nombre ?? null,
            alimentoId: food?.id ?? null,
            matched: !!food,
            fuente,
            gramos,
            confianza: Math.round(confianza * 100) / 100,
            food: ref,
            macros,
          };
        });

      // Garantía: si algún alimento fuera del catálogo llegó sin macros, lo estimamos por nombre.
      const faltantes = alimentos
        .map((a, idx) => ({ a, idx }))
        .filter(({ a }) => a.fuente === "ia" && a.macros.kcal <= 0);
      if (faltantes.length > 0) {
        try {
          const est = await estimarMacrosTexto(faltantes.map(({ a }) => a.nombre));
          if (est && est.length > 0) {
            const estMap = new Map(est.map((e) => [normalizar(e.nombre), e]));
            for (const { a, idx } of faltantes) {
              const v = estMap.get(normalizar(a.nombre));
              if (v && v.kcal > 0) {
                const ref: FoodItem = {
                  id: `ia_${idx}`,
                  nombre: a.nombre,
                  aliases: [],
                  kcal: v.kcal,
                  proteina: v.proteina,
                  carbohidratos: v.carbohidratos,
                  grasas: v.grasas,
                };
                alimentos[idx] = { ...a, food: ref, macros: calcularMacros(ref, a.gramos) };
              }
            }
          }
        } catch {}
      }

      const totales = sumarMacros(alimentos.map((a) => a.macros));

      if (usosRestantesFinal === null && franja) {
        usosRestantesFinal = await usosRestantes(user.id, franja);
      }

      return NextResponse.json({ alimentos, totales, usosRestantes: usosRestantesFinal });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err: any) {
    if (franjaConsumida && scanUserId) await devolverUso(scanUserId, franjaConsumida);
    if (err?.name === "AbortError") {
      return NextResponse.json({ error: "El análisis tardó demasiado" }, { status: 504 });
    }
    return NextResponse.json({ error: err?.message ?? "Error inesperado" }, { status: 500 });
  }
}
