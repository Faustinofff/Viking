import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { correoHabilitadoParaIA } from "@/lib/ai-access";
import { registrarUsoIA, type UsoIA } from "@/lib/ai-usage";
import { IA_GENERACIONES_POR_PERIODO } from "@/lib/experimental";
import {
  asegurarAccesoLegacyIA,
  esErrorFuncionFaltante,
  getIAAdminClient,
  liberarIARutinas,
  reservarIARutinas,
  type EstadoIARutinas,
} from "@/lib/ai-routines-server";

export const dynamic = "force-dynamic";

// Misma base URL y key que el escáner: mismo proyecto y facturación de Google AI Studio.
const VISION_BASE_URL = (process.env.VISION_BASE_URL ?? "").replace(/\/$/, "");
const VISION_API_KEY = process.env.VISION_API_KEY;
const VISION_MODEL = (process.env.VISION_MODEL ?? "").trim();
// Variable opcional para cambiar el modelo sin tocar código. Por defecto, el del escáner.
const ROUTINES_GEMINI_MODEL = (process.env.ROUTINES_GEMINI_MODEL ?? "").trim();

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

async function getUserFromToken(token: string): Promise<{ id: string; email: string; rol: string } | null> {
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) return null;
  let rol = "";
  try {
    const admin = getIAAdminClient();
    const { data: profile } = await admin.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
    rol = String((profile as any)?.role ?? "").toLowerCase();
  } catch {
    // Si falla la consulta, el gate de IA rechaza el acceso por rol.
  }
  return { id: data.user.id, email: String(data.user.email ?? ""), rol };
}

/** Mismo cliente que usa el panel admin: activar IA habilita al coach al instante. */
function getServiceClient() {
  try {
    return getIAAdminClient();
  } catch {
    return null;
  }
}

function mensajeAccesoIA(motivo?: string): string {
  switch (motivo) {
    case "sin_creditos":
      return `Usaste las ${IA_GENERACIONES_POR_PERIODO} generaciones de Viking IA de este período. Se renuevan con tu próximo pago confirmado.`;
    case "periodo_vencido":
      return "Tu período de Viking IA venció. Se renueva automáticamente con tu próximo pago confirmado.";
    case "desactivado":
      return "Viking IA está desactivado para tu cuenta. Podés activarlo desde Planes.";
    case "sin_acceso":
      return "Viking IA no está incluido en tu plan actual. Sumalo como adicional desde Planes.";
    default:
      return "Viking IA no está disponible en tu cuenta en este momento.";
  }
}

function statusAccesoIA(motivo?: string): number {
  return motivo === "sin_creditos" ? 429 : 403;
}

type EjercicioInput = { id: string; nombre: string; grupoMuscular: string };
type EjercicioOut = { ejercicioId: string; series?: number; reps?: number; descansoSegundos?: number; notas?: string };
type DiaOut = { nombre: string; diaSemana: string; ejercicios: EjercicioOut[] };
type RutinaResult = { nombreSugerido: string; dias: DiaOut[]; noEncontrados: string[]; aclaraciones: string };

const DIAS_VALIDOS = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];

/**
 * Esquema estricto del endpoint OpenAI-compatible de Gemini.
 * Los campos opcionales se omiten cuando son valores por defecto: el servidor
 * los completa en resolveRoutine. Esto reduce tokens de salida sin perder datos.
 */
const SCHEMA_RUTINA = {
  type: "object",
  additionalProperties: false,
  properties: {
    nombreSugerido: { type: "string" },
    dias: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          nombre: { type: "string" },
          diaSemana: { type: "string", enum: DIAS_VALIDOS },
          ejercicios: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                ejercicioId: { type: "string" },
                series: { type: "integer", minimum: 1, maximum: 20 },
                reps: { type: "integer", minimum: 1, maximum: 200 },
                descansoSegundos: { type: "integer", minimum: 10, maximum: 600 },
                notas: { type: "string" },
              },
              required: ["ejercicioId"],
            },
          },
        },
        required: ["nombre", "diaSemana", "ejercicios"],
      },
    },
    noEncontrados: { type: "array", items: { type: "string" } },
    aclaraciones: { type: "string" },
  },
  required: ["nombreSugerido", "dias"],
};

const RESPONSE_FORMAT_RUTINA = {
  type: "json_schema",
  json_schema: { name: "rutina", strict: true, schema: SCHEMA_RUTINA },
};

// ─── Normalización y matching ───────────────────────────────

function norm(s: string) {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function scoreMatch(query: string, target: string) {
  const q = norm(query);
  const t = norm(target);
  if (!q || !t) return 0;
  if (q === t) return 100;
  if (t.includes(q) || q.includes(t)) return 80;
  const qTokens = q.split(" ").filter(Boolean);
  const tTokens = new Set(t.split(" ").filter(Boolean));
  if (qTokens.length === 0) return 0;
  let hits = 0;
  for (const tok of qTokens) if (tTokens.has(tok)) hits++;
  return (hits / qTokens.length) * 60;
}

function findBestMatch(name: string, ejercicios: EjercicioInput[], minScore = 40): EjercicioInput | null {
  let best: EjercicioInput | null = null;
  let bestScore = 0;
  for (const e of ejercicios) {
    const s = Math.max(scoreMatch(name, e.nombre), scoreMatch(name, `${e.nombre} ${e.grupoMuscular}`));
    if (s > bestScore) {
      bestScore = s;
      best = e;
    }
  }
  return bestScore >= minScore ? best : null;
}

// ─── Músculos (detección y selección determinista) ──────────

interface Mus { key: string; words: string[]; label: string }

const MUSCULOS: Mus[] = [
  { key: "pecho", words: ["pecho", "pectoral"], label: "Pecho" },
  { key: "espalda", words: ["espalda", "dorsal"], label: "Espalda" },
  { key: "hombros", words: ["hombro", "deltoid"], label: "Hombros" },
  { key: "biceps", words: ["biceps"], label: "Bíceps" },
  { key: "triceps", words: ["triceps"], label: "Tríceps" },
  { key: "cuadriceps", words: ["cuadricep"], label: "Cuádriceps" },
  { key: "isquios", words: ["isquiotibial", "isquio", "femoral"], label: "Isquiotibiales" },
  { key: "gluteos", words: ["gluteo"], label: "Glúteos" },
  { key: "aductores", words: ["aductor"], label: "Aductores" },
  { key: "gemelos", words: ["gemelo", "pantorrill"], label: "Gemelos" },
  { key: "abdomen", words: ["abdom", "core"], label: "Abdomen" },
  { key: "antebrazos", words: ["antebraz"], label: "Antebrazos" },
  { key: "cardio", words: ["cardio"], label: "Cardio" },
];

function detectMuscles(text: string): string[] {
  const seg = norm(text);
  const found: string[] = [];
  const add = (k: string) => { if (!found.includes(k)) found.push(k); };

  if (seg.includes("piern")) ["cuadriceps", "isquios", "gluteos", "aductores", "gemelos"].forEach(add);
  if (seg.includes("brazo")) ["biceps", "triceps", "antebrazos"].forEach(add); // "brazo" genérico

  for (const m of MUSCULOS) {
    for (const w of m.words) {
      if (seg.includes(w)) { add(m.key); break; }
    }
  }
  return found;
}

function exercisesForMuscle(key: string, catalog: EjercicioInput[]): EjercicioInput[] {
  const mus = MUSCULOS.find((m) => m.key === key);
  if (!mus) return [];
  return catalog.filter((e) => {
    const g = norm(e.grupoMuscular);
    return mus.words.some((w) => g.includes(w));
  });
}

function extractCount(segment: string, key: string): number {
  const mus = MUSCULOS.find((m) => m.key === key);
  if (!mus) return 0;
  const seg = norm(segment);
  for (const w of mus.words) {
    const re = new RegExp(`(\\d+)\\s*(?:ej(?:ercicios?|s)?\\s*)?(?:de\\s*)?${escapeRe(w)}`);
    const m = seg.match(re);
    if (m) return parseInt(m[1], 10);
  }
  return 0;
}

function detectDaySegments(prompt: string): { diaSemana: string; segment: string }[] | null {
  const lower = prompt.toLowerCase();
  const dayPatterns: Array<[string, RegExp]> = [
    ["lunes", /(?:el\s+|los\s+)?lunes/],
    ["martes", /(?:el\s+|los\s+)?martes/],
    ["miercoles", /(?:el\s+|los\s+)?mi[ée]rcoles/],
    ["jueves", /(?:el\s+|los\s+)?jueves/],
    ["viernes", /(?:el\s+|los\s+)?viernes/],
    ["sabado", /(?:el\s+|los\s+)?s[áa]bado/],
    ["domingo", /(?:el\s+|los\s+)?domingo/],
  ];
  const matches: { idx: number; diaSemana: string }[] = [];
  for (const [dia, re] of dayPatterns) {
    const m = re.exec(lower);
    if (m) matches.push({ idx: m.index, diaSemana: dia });
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => a.idx - b.idx);
  const seen = new Set<string>();
  const clean = matches.filter((m) => (seen.has(m.diaSemana) ? false : (seen.add(m.diaSemana), true)));
  return clean.map((m, i) => {
    const start = m.idx;
    const end = i + 1 < clean.length ? clean[i + 1].idx : prompt.length;
    return { diaSemana: m.diaSemana, segment: prompt.slice(start, end) };
  });
}

function extractExplicit(text: string, ejercicios: EjercicioInput[]): EjercicioInput[] {
  const chunks = text
    .split(/,|\n|\by\b|\be\b|\bcon\b|\/|\+|;|\./i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
  const stops = /^(rutina|rutinas|crea|crear|genera|generar|arme|arma|armar|hace|hacer|haz|quiero|quisiera|una|un|de|para|dia|día|dias|los|las|el|la|lunes|martes|miercoles|miércoles|jueves|viernes|sabado|sábado|domingo|pon|pone|pones|pongas|poneme|inclui|incluir|incluye|incluime|inclui|x|agrega|agregar|agregale|agregame|ejercicio|ejercicios|musculo|músculo|musculos|cantidad|donde|que|cuando|de)$/i;
  const out: EjercicioInput[] = [];
  for (const c of chunks) {
    if (stops.test(norm(c))) continue;
    const best = findBestMatch(c, ejercicios);
    if (best) out.push(best);
  }
  return out;
}

function dayName(muscles: string[]): string {
  const labels = muscles.map((k) => MUSCULOS.find((m) => m.key === k)?.label ?? k);
  return labels.length ? labels.join(" y ") : "Día";
}

// ─── Variedad / selección inteligente ───────────────────────

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function pickDiverse(pool: EjercicioInput[], count: number, usedIds: Set<string>, usedCounts: Map<string, number>, seed: number): EjercicioInput[] {
  if (count <= 0) return [];
  // Ordenar por menor uso global, con rotación por seed para variar entre días
  const scored = pool.map((e, i) => ({
    e,
    u: usedCounts.get(e.id) ?? 0,
    r: (hashStr(e.id + ":" + seed) + i) % 1000,
  }));
  scored.sort((a, b) => (a.u - b.u) || (a.r - b.r));
  const picked: EjercicioInput[] = [];
  for (const s of scored) {
    if (picked.length >= count) break;
    if (usedIds.has(s.e.id)) continue;
    picked.push(s.e);
  }
  return picked;
}

function markUsed(picked: EjercicioInput[], usedIds: Set<string>, usedCounts: Map<string, number>) {
  for (const e of picked) {
    usedIds.add(e.id);
    usedCounts.set(e.id, (usedCounts.get(e.id) ?? 0) + 1);
  }
}

function detectDayCount(prompt: string): number {
  const p = norm(prompt);
  const m = p.match(/(\d+)\s*dias?/);
  if (m) { const n = parseInt(m[1], 10); if (n >= 1 && n <= 7) return n; }
  const words: Record<string, number> = { un: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7 };
  for (const [w, n] of Object.entries(words)) {
    if (new RegExp(`\\b${w}\\s+dias?\\b`).test(p)) return n;
  }
  return 0;
}

function defaultSplit(dayCount: number): string[][] {
  // Cada entrada es array de muscle keys para ese día
  if (dayCount <= 1) return [["pecho", "espalda", "cuadriceps", "hombros", "biceps", "triceps"]];
  if (dayCount === 2) return [["pecho", "hombros", "triceps", "cuadriceps"], ["espalda", "biceps", "isquios", "gluteos"]];
  if (dayCount === 3) return [["pecho", "hombros", "triceps"], ["espalda", "biceps"], ["cuadriceps", "isquios", "gluteos", "gemelos"]];
  if (dayCount === 4) return [["pecho", "triceps"], ["espalda", "biceps"], ["cuadriceps", "isquios", "gluteos"], ["hombros", "abdomen", "gemelos"]];
  if (dayCount === 5) return [["pecho", "triceps"], ["espalda", "biceps"], ["cuadriceps", "isquios"], ["hombros", "abdomen"], ["gluteos", "gemelos", "biceps", "triceps"]];
  // 6-7
  return [["pecho", "triceps"], ["espalda", "biceps"], ["cuadriceps", "isquios"], ["hombros", "abdomen"], ["gluteos", "gemelos"], ["pecho", "espalda", "biceps"]].slice(0, dayCount);
}

function diversifyRoutine(routine: RutinaResult, catalog: EjercicioInput[]): RutinaResult {
  if (routine.dias.length <= 1) return routine;
  const usedCounts = new Map<string, number>();
  for (const d of routine.dias) for (const ej of d.ejercicios) usedCounts.set(ej.ejercicioId, (usedCounts.get(ej.ejercicioId) ?? 0) + 1);

  // Detectar días idénticos o casi idénticos
  const signatures = routine.dias.map((d) => d.ejercicios.map((e) => e.ejercicioId).sort().join(","));
  const sigCounts = new Map<string, number>();
  for (const s of signatures) sigCounts.set(s, (sigCounts.get(s) ?? 0) + 1);

  const hasDupes = [...sigCounts.values()].some((c) => c > 1);
  if (!hasDupes) return routine;

  // Reasignar ejercicios en días duplicados, manteniendo estructura pero variando picks
  const globalUsed = new Map<string, number>();
  const newDias = routine.dias.map((d, dayIdx) => {
    const dayUsed = new Set<string>();
    const newEjs: EjercicioOut[] = [];
    for (const ej of d.ejercicios) {
      const orig = catalog.find((c) => c.id === ej.ejercicioId);
      if (!orig) { newEjs.push(ej); continue; }
      const count = globalUsed.get(ej.ejercicioId) ?? 0;
      // Si ya se usó mucho, intentar reemplazar por otro del mismo grupo muscular
      if (count >= 1 && dayIdx > 0) {
        const pool = exercisesForMuscle(
          MUSCULOS.find((m) => m.words.some((w) => norm(orig.grupoMuscular).includes(w)))?.key ?? "",
          catalog
        ).filter((c) => !dayUsed.has(c.id));
        const replacement = pickDiverse(pool.length ? pool : catalog, 1, dayUsed, globalUsed, dayIdx * 100 + newEjs.length);
        if (replacement.length > 0) {
          const r = replacement[0];
          dayUsed.add(r.id);
          globalUsed.set(r.id, (globalUsed.get(r.id) ?? 0) + 1);
          newEjs.push({ ...ej, ejercicioId: r.id });
          continue;
        }
      }
      dayUsed.add(ej.ejercicioId);
      globalUsed.set(ej.ejercicioId, count + 1);
      newEjs.push(ej);
    }
    return { ...d, ejercicios: newEjs };
  });
  return { ...routine, dias: newDias };
}

function buildDeterministic(prompt: string, ejercicios: EjercicioInput[]): RutinaResult {
  const dias: DiaOut[] = [];
  const noEncontrados: string[] = [];
  const globalUsedCounts = new Map<string, number>();

  const buildDay = (diaSemana: string, segment: string, seed: number, fallbackMuscles?: string[]): DiaOut | null => {
    const musclesDetected = detectMuscles(segment);
    const muscles = musclesDetected.length > 0 ? musclesDetected : (fallbackMuscles ?? []);
    const explicits = extractExplicit(segment, ejercicios);
    const out: EjercicioOut[] = [];
    const usedIds = new Set<string>();

    for (const ex of explicits) {
      if (!usedIds.has(ex.id) && !globalUsedCounts.has(ex.id)) { usedIds.add(ex.id); out.push({ ejercicioId: ex.id }); markUsed([ex], usedIds, globalUsedCounts); }
    }
    // Si todos los explícitos ya se usaron, permitir reutilizar solo si el día quedaría vacío
    if (out.length === 0) {
      for (const ex of explicits) {
        if (!usedIds.has(ex.id)) { usedIds.add(ex.id); out.push({ ejercicioId: ex.id }); markUsed([ex], usedIds, globalUsedCounts); }
      }
    }
    for (const mk of muscles) {
      const explicitCount = extractCount(segment, mk);
      const cap = explicitCount > 0 ? explicitCount : (3 + ((seed + hashStr(mk)) % 2)); // 3 o 4 si no se aclara
      const pool = exercisesForMuscle(mk, ejercicios);
      const alreadyByMuscle = explicits.filter((ex) => pool.some((p) => p.id === ex.id)).length;
      let remaining = cap - alreadyByMuscle;
      if (remaining > 0) {
        const picks = pickDiverse(pool, remaining, usedIds, globalUsedCounts, seed + hashStr(mk));
        for (const e of picks) {
          if (remaining <= 0) break;
          if (!usedIds.has(e.id)) { usedIds.add(e.id); out.push({ ejercicioId: e.id }); markUsed([e], usedIds, globalUsedCounts); remaining--; }
        }
      }
    }
    if (out.length === 0) {
      // Sin músculos ni explícitos: armar día variado usando split o muestra diversa
      const fallbackPool = ejercicios.filter((e) => !usedIds.has(e.id));
      const picks = pickDiverse(fallbackPool.length ? fallbackPool : ejercicios, 5, new Set(), globalUsedCounts, seed);
      for (const e of picks) { if (!usedIds.has(e.id)) { usedIds.add(e.id); out.push({ ejercicioId: e.id }); markUsed([e], usedIds, globalUsedCounts); } }
    }
    if (out.length === 0) return null;
    const name = muscles.length > 0 ? dayName(muscles) : "Entrenamiento";
    return { nombre: name, diaSemana, ejercicios: out };
  };

  const segments = detectDaySegments(prompt);
  const usedDays = new Set<string>();
  const requestedCount = detectDayCount(prompt);

  if (segments && segments.length) {
    // Si hay días nombrados pero sin músculos, asignar split por defecto
    const anyMuscle = segments.some((s) => detectMuscles(s.segment).length > 0 || extractExplicit(s.segment, ejercicios).length > 0);
    const split = defaultSplit(segments.length);
    segments.forEach((seg, idx) => {
      const segHasContent = detectMuscles(seg.segment).length > 0 || extractExplicit(seg.segment, ejercicios).length > 0;
      const fb = !segHasContent ? split[idx % split.length] : undefined;
      const day = buildDay(seg.diaSemana, seg.segment, idx + 1, fb);
      if (day && !usedDays.has(day.diaSemana)) {
        usedDays.add(day.diaSemana);
        if (!segHasContent && fb) day.nombre = dayName(fb);
        dias.push(day);
      }
    });
  } else if (requestedCount > 1) {
    // "rutina de 4 dias" sin nombrar días
    const split = defaultSplit(requestedCount);
    const dayNames = DIAS_VALIDOS.slice(0, requestedCount);
    dayNames.forEach((dn, idx) => {
      const fb = split[idx % split.length];
      const day = buildDay(dn, prompt, idx + 1, fb);
      if (day) { day.nombre = dayName(fb); day.diaSemana = dn; usedDays.add(dn); dias.push(day); }
    });
  } else {
    const day = buildDay("lunes", prompt, 1);
    if (day) {
      if (detectMuscles(prompt).length === 0 && extractExplicit(prompt, ejercicios).length === 0) {
        day.nombre = "Full Body";
      }
      dias.push(day);
    }
  }

  // Garantizar diaSemana únicos y válidos
  dias.forEach((d, i) => {
    if (!DIAS_VALIDOS.includes(d.diaSemana)) {
      const free = DIAS_VALIDOS.find((dv) => !dias.some((x) => x.diaSemana === dv));
      d.diaSemana = free ?? DIAS_VALIDOS[i % 7];
    }
  });

  const nombreSugerido = dias.length > 1 ? `Rutina ${dias.length} días` : (dias[0]?.nombre ? `Rutina ${dias[0].nombre}` : "");
  return { nombreSugerido, dias, noEncontrados, aclaraciones: "" };
}

// ─── Parsing de JSON robusto ────────────────────────────────

function stripTrailingCommas(s: string) {
  return s.replace(/,(\s*[}\]])/g, "$1");
}

function tryParseConDetalle(s: string, primerError: { mensaje: string }): any | null {
  const variants = [
    s,
    s.replace(/\bNone\b/g, "null").replace(/\bTrue\b/g, "true").replace(/\bFalse\b/g, "false").replace(/\bundefined\b/g, "null"),
    s.replace(/'/g, '"'),
  ];
  for (const v of variants) {
    try { const p = JSON.parse(v); if (p && typeof p === "object") return p; } catch (e: any) {
      if (!primerError.mensaje) primerError.mensaje = String(e?.message ?? "JSON inválido");
    }
  }
  return null;
}

/** Igual que extractJson, pero devuelve el motivo concreto para la reparación. */
function extractJsonDetallado(text: string): { parsed: any | null; error?: string } {
  let t = String(text ?? "").replace(/^\uFEFF/, "").trim();
  if (!t) return { parsed: null, error: "La respuesta está vacía." };

  const fence = t.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence) t = fence[1].trim();

  const primerError = { mensaje: "" };
  const direct = tryParseConDetalle(t, primerError);
  if (direct) return { parsed: direct };

  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start !== -1 && end > start) {
    const cleaned = stripTrailingCommas(t.slice(start, end + 1));
    const parsed = tryParseConDetalle(cleaned, primerError);
    if (parsed) return { parsed };
  }
  return {
    parsed: null,
    error: primerError.mensaje
      ? `No se pudo parsear el JSON (${primerError.mensaje}).`
      : "No se encontró un objeto JSON en la respuesta.",
  };
}

// ─── Resolución de rutina a partir de JSON parseado ─────────

function canonDia(s: string): string {
  const n = norm(s);
  for (const d of DIAS_VALIDOS) if (n.includes(d)) return d;
  return n;
}

function clampInt(v: any, min: number, max: number, dflt: number): number {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}

function resolveRoutine(parsed: any, ejercicios: EjercicioInput[]): RutinaResult {
  const byId = new Map(ejercicios.map((e) => [e.id, e]));
  const byNormName = new Map(ejercicios.map((e) => [norm(e.nombre), e]));

  const diasIn: any[] = Array.isArray(parsed?.dias) ? parsed.dias : [];
  const usedDays = new Set<string>();

  const dias: DiaOut[] = diasIn.slice(0, 7).map((d: any, i: number) => {
    let diaSemana = canonDia(typeof d?.diaSemana === "string" ? d.diaSemana : "");
    if (!DIAS_VALIDOS.includes(diaSemana) || usedDays.has(diaSemana)) {
      diaSemana = DIAS_VALIDOS.find((fd) => !usedDays.has(fd)) ?? DIAS_VALIDOS[i % 7];
    }
    usedDays.add(diaSemana);

    const ejIn: any[] = Array.isArray(d?.ejercicios) ? d.ejercicios : [];
    const out: EjercicioOut[] = [];
    for (const ej of ejIn) {
      let resolved: EjercicioInput | null = null;
      const eid = typeof ej?.ejercicioId === "string" ? ej.ejercicioId : "";
      if (eid && byId.has(eid)) resolved = byId.get(eid)!;
      if (!resolved) {
        for (const key of ["nombre", "ejercicioNombre", "name", "ejercicio"]) {
          if (typeof ej?.[key] === "string" && ej[key].trim()) {
            resolved = byNormName.get(norm(ej[key])) ?? findBestMatch(ej[key], ejercicios);
            if (resolved) break;
          }
        }
      }
      if (!resolved) continue;
      out.push({
        ejercicioId: resolved.id,
        series: clampInt(ej?.series, 1, 20, 4),
        reps: clampInt(ej?.reps, 1, 200, 10),
        descansoSegundos: clampInt(ej?.descansoSegundos, 10, 600, 90),
        notas: typeof ej?.notas === "string" ? ej.notas.slice(0, 300) : "",
      });
    }

    return {
      nombre: (typeof d?.nombre === "string" && d.nombre.trim()) ? d.nombre.trim().slice(0, 60) : `Día ${i + 1}`,
      diaSemana,
      ejercicios: out,
    };
  }).filter((d) => d.ejercicios.length > 0);

  const noEncontrados = Array.isArray(parsed?.noEncontrados)
    ? parsed.noEncontrados.filter((x: any) => typeof x === "string").slice(0, 20)
    : [];
  const aclaraciones = typeof parsed?.aclaraciones === "string" ? parsed.aclaraciones.slice(0, 500) : "";
  const nombreSugerido = typeof parsed?.nombreSugerido === "string" ? parsed.nombreSugerido.slice(0, 80) : "";

  return { nombreSugerido, dias, noEncontrados, aclaraciones };
}

type ValidacionRoutine = { routine?: RutinaResult; error?: string; tipo?: "formato" | "contenido" };

/** Valida la estructura acordada con el esquema y conserva los datos válidos. */
function validarYResolver(parsed: any, ejercicios: EjercicioInput[]): ValidacionRoutine {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: "La respuesta debe ser un objeto con nombreSugerido y dias.", tipo: "formato" };
  }
  if (typeof parsed.nombreSugerido !== "string" || !parsed.nombreSugerido.trim()) {
    return { error: "Falta 'nombreSugerido' como cadena no vacía.", tipo: "formato" };
  }
  if (!Array.isArray(parsed.dias)) {
    return { error: "Falta 'dias' como array.", tipo: "formato" };
  }
  if (parsed.dias.length === 0) {
    return { error: "El array 'dias' está vacío.", tipo: "formato" };
  }
  if (parsed.noEncontrados !== undefined && !Array.isArray(parsed.noEncontrados)) {
    return { error: "'noEncontrados' debe ser un array de cadenas.", tipo: "formato" };
  }
  if (parsed.aclaraciones !== undefined && typeof parsed.aclaraciones !== "string") {
    return { error: "'aclaraciones' debe ser una cadena.", tipo: "formato" };
  }

  for (let i = 0; i < parsed.dias.length; i++) {
    const d = parsed.dias[i];
    if (!d || typeof d !== "object" || Array.isArray(d)) {
      return { error: `dias[${i}] debe ser un objeto.`, tipo: "formato" };
    }
    if (typeof d.nombre !== "string" || !d.nombre.trim()) {
      return { error: `dias[${i}].nombre debe ser una cadena no vacía.`, tipo: "formato" };
    }
    if (typeof d.diaSemana !== "string" || !DIAS_VALIDOS.includes(canonDia(d.diaSemana))) {
      return { error: `dias[${i}].diaSemana debe ser un día válido (lunes..domingo).`, tipo: "formato" };
    }
    if (!Array.isArray(d.ejercicios)) {
      return { error: `dias[${i}].ejercicios debe ser un array.`, tipo: "formato" };
    }
    for (let j = 0; j < d.ejercicios.length; j++) {
      const ej = d.ejercicios[j];
      if (!ej || typeof ej !== "object" || Array.isArray(ej) || typeof ej.ejercicioId !== "string" || !ej.ejercicioId.trim()) {
        return { error: `dias[${i}].ejercicios[${j}].ejercicioId debe ser una cadena no vacía.`, tipo: "formato" };
      }
    }
  }

  const routine = diversifyRoutine(resolveRoutine(parsed, ejercicios), ejercicios);
  if (routine.dias.length === 0) {
    return { error: "Ningún ejercicioId coincide con el catálogo; no quedaron días válidos.", tipo: "contenido" };
  }
  return { routine };
}

// ─── Selección de catálogo (evita límites de tokens) ────────

function selectCatalog(prompt: string, ejercicios: EjercicioInput[]): EjercicioInput[] {
  if (ejercicios.length <= 220) return ejercicios;

  const tokens = new Set(norm(prompt).split(" ").filter((t) => t.length >= 3));
  const muscles = detectMuscles(prompt);
  const explicit = extractExplicit(prompt, ejercicios);
  const explicitIds = new Set(explicit.map((e) => e.id));

  const scored = ejercicios.map((e) => {
    const n = norm(e.nombre);
    const g = norm(e.grupoMuscular);
    let s = 0;
    for (const t of tokens) {
      if (n.includes(t)) s += 4;
      else if (g.includes(t)) s += 1;
    }
    for (const mk of muscles) {
      const mus = MUSCULOS.find((m) => m.key === mk);
      if (mus && mus.words.some((w) => g.includes(w))) s += 5;
    }
    s += Math.min(10, Math.floor(scoreMatch(prompt, e.nombre) / 10));
    return { e, s };
  });

  const picked: EjercicioInput[] = [];
  const seen = new Set<string>();
  const add = (e: EjercicioInput) => { if (!seen.has(e.id)) { seen.add(e.id); picked.push(e); } };

  for (const ex of explicit) add(ex);

  // Priorizar matches directos del prompt
  scored.sort((a, b) => b.s - a.s);
  for (const x of scored) {
    if (picked.length >= 140) break;
    if (x.s > 0) add(x.e);
  }

  // Garantizar diversidad: al menos algunos ejercicios por grupo muscular
  const byGroup = new Map<string, EjercicioInput[]>();
  for (const e of ejercicios) {
    const g = norm(e.grupoMuscular) || "otros";
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g)!.push(e);
  }
  for (const [, group] of byGroup) {
    if (picked.length >= 210) break;
    let added = 0;
    for (const e of group) {
      if (added >= 4) break;
      if (!seen.has(e.id)) { add(e); added++; }
    }
  }

  // Rellenar hasta el tope con el resto priorizado
  for (const x of scored) {
    if (picked.length >= 220) break;
    add(x.e);
  }
  return picked;
}

// ─── Llamada a Gemini (OpenAI-compatible) ───────────────────

type TipoLlamadaIA = "original" | "reparacion";

type LlamadaIA = {
  content: string;
  usage: Record<string, number>;
  requestId: string;
  finishReason: string;
  status: number;
  modelo: string;
  tipo: TipoLlamadaIA;
  notas?: string;
};

/** Adaptador OpenAI-compatible de Gemini: el mismo proyecto/key que usa el escáner. */
async function callGemini(
  messages: { role: string; content: string }[],
  responseFormat: Record<string, any> | undefined,
  tipo: TipoLlamadaIA,
): Promise<LlamadaIA> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  const startedAt = Date.now();
  const modelo = ROUTINES_GEMINI_MODEL || VISION_MODEL;
  try {
    const body: Record<string, any> = {
      model: modelo,
      messages,
      temperature: 0.7,
      max_tokens: 2200,
    };
    if (responseFormat) body.response_format = responseFormat;
    const res = await fetch(`${VISION_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${VISION_API_KEY}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const raw = await res.text();
    const data = safeJson(raw);
    const usage = data?.usage ?? data?.usageMetadata ?? {};
    const requestId = res.headers.get("x-request-id") ?? data?.id ?? "";
    const base: Omit<LlamadaIA, "content"> = {
      usage: {
        ...(typeof usage.prompt_tokens === "number" ? { input: usage.prompt_tokens } : {}),
        ...(typeof usage.completion_tokens === "number" ? { output: usage.completion_tokens } : {}),
        ...(typeof usage.total_tokens === "number" ? { total: usage.total_tokens } : {}),
      },
      requestId,
      finishReason: data?.choices?.[0]?.finish_reason ?? "",
      status: res.status,
      modelo,
      tipo,
    };

    if (!res.ok) {
      const motivo = datosErrorIA(res.status, raw, data);
      console.warn("[Gemini routine] llamada fallida", JSON.stringify({
        status: res.status, modelo, tipo, motivo, requestId, usage: base.usage,
      }));
      const err: any = new Error(motivo);
      err.detalle = { ...base, content: "" };
      throw err;
    }

    const content = data?.choices?.[0]?.message?.content ?? "";
    console.info("[Gemini routine] llamada", JSON.stringify({
      status: res.status, modelo, tipo, finishReason: base.finishReason, requestId,
      usage: base.usage, ms: Date.now() - startedAt,
    }));
    return { ...base, content };
  } catch (e: any) {
    if (e?.name === "AbortError") {
      console.warn("[Gemini routine] timeout", JSON.stringify({ modelo, ms: Date.now() - startedAt }));
      throw new Error("gemini_timeout");
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }
}

function safeJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Errores estandarizados: nunca incluyen el body crudo (puede contener datos sensibles). */
function datosErrorIA(status: number, raw: string, data?: any): string {
  const msg = String(data?.error?.message ?? "").toLowerCase();
  if (status === 401 || status === 403 || msg.includes("api key")) return "gemini_auth";
  if (status === 429 || msg.includes("rate") || msg.includes("quota")) return "gemini_rate_limit";
  if (status >= 500) return "gemini_provider";
  if (!raw.trim()) return "gemini_empty_response";
  return `gemini_${status}`;
}

type EvaluacionIA = {
  routine?: RutinaResult;
  motivo?: string;
  error?: string;
  reparable?: boolean;
  parsed?: any;
};

/** Convierte la respuesta en rutina o en un error concreto, sin inventar ni descartar datos válidos. */
function evaluarRespuesta(contenido: string, ejercicios: EjercicioInput[], finishReason: string): EvaluacionIA {
  if (!contenido.trim()) {
    return { motivo: "gemini_empty_response", error: "La respuesta del proveedor está vacía." };
  }
  const { parsed, error: errorParse } = extractJsonDetallado(contenido);
  if (!parsed) {
    return { motivo: "json_invalido", reparable: true, parsed: null, error: errorParse ?? "JSON inválido." };
  }
  const validacion = validarYResolver(parsed, ejercicios);
  if (validacion.routine && finishReason !== "length") {
    return { routine: validacion.routine, parsed };
  }
  if (validacion.error) {
    return {
      motivo: validacion.tipo === "contenido" ? "rutina_incompleta" : "json_invalido",
      reparable: validacion.tipo === "formato" || finishReason === "length",
      parsed,
      error: validacion.error,
    };
  }
  return {
    motivo: "json_invalido",
    reparable: true,
    parsed,
    error: finishReason === "length" ? "La respuesta se truncó por el límite de tokens." : "La respuesta no cumple el formato esperado.",
  };
}

/** Reparación mínima: solo el JSON defectuoso + el error concreto + reglas breves. */
function instruccionesReparacion(errorValidacion: string): string {
  return `Corregí SOLO el JSON del siguiente mensaje. No expliques nada, no repitas el catálogo ni el pedido original, no uses markdown.
Error concreto de validación: ${errorValidacion}
Reglas mínimas: devolvé un objeto con "nombreSugerido" (cadena) y "dias" (array). Cada día necesita "nombre", "diaSemana" y "ejercicios". Cada ejercicio necesita "ejercicioId". Conservá todos los datos válidos del JSON original y cambiá solo lo necesario; no inventes IDs nuevos.`;
}

function jsonParaReparar(contenido: string, parsed: any | null): string {
  if (parsed !== null) {
    try { return JSON.stringify(parsed).slice(0, 12000); } catch {}
  }
  return contenido.trim().slice(0, 12000);
}

// ─── Endpoint ───────────────────────────────────────────────

export async function POST(req: NextRequest) {
  let usuario: { id: string; email: string; rol: string } | null = null;
  let clienteIA: ReturnType<typeof getServiceClient> = null;
  let reservaIAId: string | null = null;
  let reservaResuelta = false;
  let estadoReserva: EstadoIARutinas | null = null;
  try {
    const auth = req.headers.get("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      console.error("[Gemini routine] Supabase no configurado");
      return NextResponse.json({ error: "Servicio no configurado" }, { status: 500 });
    }
    usuario = await getUserFromToken(token);
    if (!usuario) return NextResponse.json({ error: "Sesión inválida o expirada" }, { status: 401 });
    if (usuario.rol !== "coach") {
      return NextResponse.json({ error: "La generación de rutinas con IA está disponible solo para coaches." }, { status: 403 });
    }
    if (!VISION_BASE_URL || !VISION_API_KEY) {
      return NextResponse.json({ error: "El proveedor de IA no está configurado." }, { status: 500 });
    }

    clienteIA = getServiceClient();
    if (!clienteIA) {
      return NextResponse.json({ error: "El servicio de IA no está configurado en el servidor." }, { status: 500 });
    }

    // Acceso legacy de prueba: se traduce a un período manual de 30 días.
    // No pisa créditos vigentes de una suscripción paga.
    if (correoHabilitadoParaIA(usuario.email)) {
      try {
        await asegurarAccesoLegacyIA(clienteIA, usuario.id);
      } catch (e) {
        if (esErrorFuncionFaltante(e)) {
          return NextResponse.json(
            { error: "Viking IA todavía no está configurado. Falta aplicar la migración de la base de datos." },
            { status: 503 }
          );
        }
        console.warn("[Gemini routine] no se pudo preparar el acceso legacy", String((e as any)?.message ?? e));
      }
    }

    const body = await req.json();
    const prompt: string = (body?.prompt ?? "").toString().trim();
    const ejercicios: EjercicioInput[] = Array.isArray(body?.ejercicios) ? body.ejercicios : [];

    if (!prompt) return NextResponse.json({ error: "Escribí qué rutina querés crear." }, { status: 400 });
    if (ejercicios.length === 0) {
      return NextResponse.json({ error: "No hay ejercicios cargados en tu sistema." }, { status: 400 });
    }

    // Flag del panel admin: lectura fresca (la URL cambia en cada llamada para
    // evitar respuestas GET cacheadas por PostgREST en producción).
    const ahoraIA = new Date();
    const futuroIA = new Date(ahoraIA.getTime() + 86_400_000).toISOString();
    const { data: filaAcceso } = await clienteIA
      .from("ai_routine_access")
      .select("activo")
      .eq("user_id", usuario.id)
      .lt("created_at", futuroIA)
      .maybeSingle();
    if (filaAcceso && filaAcceso.activo !== true) {
      return NextResponse.json(
        { error: mensajeAccesoIA("desactivado"), codigo: "sin_acceso_ia" },
        { status: 403 }
      );
    }

    // El permiso del admin es permanente: se renuevan 20 usos cada 30 días.
    const { data: creditoActual } = await clienteIA
      .from("ai_routine_credits")
      .select("fuente,periodo_fin")
      .eq("user_id", usuario.id)
      .lt("periodo_inicio", futuroIA)
      .maybeSingle();
    if (
      filaAcceso?.activo === true &&
      creditoActual &&
      ["manual", "legacy"].includes(String(creditoActual.fuente)) &&
      (!creditoActual.periodo_fin || Date.parse(String(creditoActual.periodo_fin)) <= ahoraIA.getTime())
    ) {
      await clienteIA.from("ai_routine_credits").upsert(
        {
          user_id: usuario.id,
          fuente: String(creditoActual.fuente) as "manual" | "legacy",
          periodo_inicio: ahoraIA.toISOString(),
          periodo_fin: new Date(ahoraIA.getTime() + 30 * 86_400_000).toISOString(),
          total: IA_GENERACIONES_POR_PERIODO,
          usadas: 0,
          updated_at: ahoraIA.toISOString(),
        },
        { onConflict: "user_id" }
      );
    }

    // Una generación lógica del entrenador = máximo 2 llamadas: original + una reparación.
    // Si el cliente manda un `solicitudId` estable, se usa como idempotency key
    // para que un reintento de red no cree otra reserva.
    const solicitudIdRaw = String(body?.solicitudId ?? "").trim();
    const solicitudIdValida = /^[A-Za-z0-9._:-]{6,120}$/.test(solicitudIdRaw);
    const generacionId = solicitudIdValida
      ? solicitudIdRaw
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    if (solicitudIdValida) {
      const { data: existente } = await clienteIA
        .from("ai_routine_reservations")
        .select("id,estado,expires_at")
        .eq("user_id", usuario.id)
        .eq("generacion_id", generacionId)
        .in("estado", ["reservada", "usada"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existente) {
        if (existente.estado === "usada") {
          return NextResponse.json(
            {
              error:
                "Esta solicitud ya fue procesada. No se descontó otro intento.",
              codigo: "solicitud_duplicada",
            },
            { status: 409 }
          );
        }
        const vence = Date.parse(String(existente.expires_at ?? ""));
        if (Number.isFinite(vence) && vence > Date.now()) {
          return NextResponse.json(
            {
              error: "Esta solicitud ya está en proceso. Esperá un momento.",
              codigo: "solicitud_en_proceso",
            },
            { status: 409 }
          );
        }
      }
    }

    // Reserva atómica ANTES de llamar al proveedor. Si falla la generación,
    // la reserva se libera y no consume crédito. El consumo definitivo NO se
    // hace acá: lo confirma el cliente cuando la rutina quedó disponible.
    try {
      const reserva = await reservarIARutinas(clienteIA, usuario.id, generacionId);
      if (!reserva.ok) {
        return NextResponse.json(
          {
            error: mensajeAccesoIA(reserva.motivo),
            codigo: reserva.motivo === "sin_creditos" ? "sin_creditos_ia" : "sin_acceso_ia",
            iaCreditos: reserva.estado,
          },
          { status: statusAccesoIA(reserva.motivo) }
        );
      }
      reservaIAId = reserva.reservaId;
      estadoReserva = reserva.estado;
    } catch (e) {
      if (esErrorFuncionFaltante(e)) {
        return NextResponse.json(
          { error: "Viking IA todavía no está configurado. Falta aplicar la migración de la base de datos." },
          { status: 503 }
        );
      }
      console.error("[Gemini routine] no se pudo reservar crédito", String((e as any)?.message ?? e));
      return NextResponse.json({ error: "No pudimos verificar tus créditos de IA. Probá de nuevo." }, { status: 500 });
    }

    const catalog = selectCatalog(prompt, ejercicios);
    const catalogText = catalog.map((c) => `${c.id}|${c.nombre}|${c.grupoMuscular}`).join("\n");

    const system = `Sos un asistente experto en programación de entrenamiento. Recibís un pedido en lenguaje natural de un coach y un CATÁLOGO de ejercicios disponibles (formato: id|nombre|grupo muscular).

Tu tarea: interpretar el pedido con la MÁXIMA comprensión y devolver UN ÚNICO objeto JSON válido. Nada de markdown, nada de texto antes ni después. Solo el JSON.

REGLAS DE ORO:
1. SOLO CATÁLOGO: Usá únicamente ejercicios del CATÁLOGO. Jamás inventes ejercicios ni IDs. El catálogo incluye ejercicios propios del coach (pueden tener nombres no típicos, ej. "pecho inclinado en polea") y debés considerarlos y usarlos cuando encajan.
2. COMPRENSIÓN TOTAL: Interpretá el contexto completo: cantidad de días, nivel (principiante/intermedio/avanzado), objetivo (hipertrofia, fuerza, pérdida de grasa, etc.), género si se menciona, restricciones, y cualquier detalle. Adaptá la rutina a eso (volumen, selección, complejidad, series/reps/descanso).
3. DÍAS Y SPLIT:
   - Si el coach indica días concretos ("lunes..., martes..."), creá un día por cada uno, respetando lo pedido.
   - Si pide "rutina de N días" sin especificar músculos por día, diseñá un split lógico y variado (ej: 3 días = push/pull/legs o full body; 4 días = torso/pierna o push/pull/legs+hombros; 5 días = bro split o PPLUL). NO repitas el mismo esquema ni los mismos ejercicios en todos los días.
   - Si pide músculos sin aclarar días, elegí días coherentes (lunes en adelante) sin repetir diaSemana.
4. VARIEDAD OBLIGATORIA:
   - NUNCA repitas la misma lista de ejercicios en días distintos. Aunque dos días trabajen el mismo músculo, VARIÁ los ejercicios (ej. pecho día 1: press banca, aperturas; pecho día 3: press inclinado, cruces en polea).
   - Dentro del mismo músculo, elegí ejercicios distintos y complementarios del catálogo; no te quedes siempre con los 3-4 más "típicos". Mezclá opciones del catálogo, incluyendo las que agregó el coach.
   - Evitá repetir un mismo ejercicio en más de un día salvo que el usuario lo pida explícitamente o la estructura lo justifique claramente (y aun así variá el resto).
5. CANTIDAD POR MÚSCULO:
   - Si el coach pide un músculo SIN aclarar cuántos ejercicios, incluí 3 o 4 ejercicios de ese músculo (MÁXIMO 4, NUNCA más de 4).
   - Si el coach SÍ aclara la cantidad ("3 de pecho", "5 ejercicios de espalda", "incluí 2 de bíceps"), respetá EXACTAMENTE esa cantidad, incluso si es mayor a 4.
6. MEZCLA DE FORMAS EN UN MISMO DÍA/PEDIDO:
   - "martes incluí 3 ejercicios de pecho y press militar y elevaciones laterales" → 3 de Pecho MÁS Press Militar y Elevaciones Laterales (los específicos se agregan aparte, NO cuentan dentro de los 3 de pecho).
   - "miércoles incluí sentadilla, prensa, sillón de cuádriceps y gemelos" → los 3 nombrados de cuádriceps MÁS 3 o 4 de Gemelos (cantidad no aclarada para gemelos). Si el coach lista ejercicios concretos de un músculo, respetá esa lista y no agregues más de ese músculo salvo que lo pida.
7. MAPEO DE NOMBRES: Si pide un ejercicio por nombre, mapealo al más equivalente del catálogo (sinónimos: press banca/plano = press de pecho; dominadas/jalón = tirón vertical; sillón de cuádriceps = extensión de cuádriceps; peso muerto rumano = RDL; etc.). Si no hay equivalente, ponelo en "noEncontrados".
8. PARÁMETROS: series/reps/descanso coherentes con el contexto. Por defecto: series 4, reps 10, descansoSegundos 90. Principiante: menos volumen/descanso moderado. Fuerza: menos reps, más descanso. Hipertrofia: 8-12 reps. Resistencia: más reps.
9. diaSemana sin repetir (lunes..domingo). Máximo 7 días. Respetá los días pedidos.
10. EL PROVEEDOR VALIDA UN ESQUEMA ESTRICTO: devolvé Solo el JSON, sin markdown ni texto extra, y no agregues claves fuera del esquema.
11. AHORRO DE TOKENS: "noEncontrados" y "aclaraciones" son opcionales; omitilos si están vacíos. En cada ejercicio, "series", "reps", "descansoSegundos" y "notas" también son opcionales: incluilos SOLO si el coach pide valores distintos de 4 / 10 / 90 / "". NUNCA omitas "ejercicioId".

FORMATO EXACTO DE SALIDA (solo este JSON):
{
  "nombreSugerido": "nombre corto de la rutina",
  "dias": [
    {
      "nombre": "nombre del día",
      "diaSemana": "lunes",
      "ejercicios": [
        { "ejercicioId": "id_del_catalogo" }
      ]
    }
  ]
}
Los campos opcionales solo aparecen cuando aportan información; el servidor completa los omitidos con 4 / 10 / 90 / "".

Ejemplo (pedido mezclado, días con músculos y con ejercicios específicos + cantidad):
Pedido: "lunes espalda y bíceps; martes incluí 3 de pecho y press militar y elevaciones laterales; miércoles incluí sentadilla, prensa, sillón de cuádriceps y gemelos; jueves pecho y tríceps"
Respuesta:
{
  "nombreSugerido": "Rutina 4 días",
  "dias": [
    { "nombre": "Espalda y Bíceps", "diaSemana": "lunes", "ejercicios": [ {"ejercicioId":"<espalda_1>"}, {"ejercicioId":"<espalda_2>"}, {"ejercicioId":"<espalda_3>"}, {"ejercicioId":"<biceps_1>"}, {"ejercicioId":"<biceps_2>"}, {"ejercicioId":"<biceps_3>"} ] },
    { "nombre": "Pecho y Hombros", "diaSemana": "martes", "ejercicios": [ {"ejercicioId":"<pecho_1>"}, {"ejercicioId":"<pecho_2>"}, {"ejercicioId":"<pecho_3>"}, {"ejercicioId":"<press_militar>"}, {"ejercicioId":"<elevaciones_laterales>"} ] },
    { "nombre": "Piernas y Gemelos", "diaSemana": "miercoles", "ejercicios": [ {"ejercicioId":"<sentadilla>"}, {"ejercicioId":"<prensa>"}, {"ejercicioId":"<extension_cuadriceps>"}, {"ejercicioId":"<gemelo_1>"}, {"ejercicioId":"<gemelo_2>"}, {"ejercicioId":"<gemelo_3>"} ] },
    { "nombre": "Pecho y Tríceps", "diaSemana": "jueves", "ejercicios": [ {"ejercicioId":"<pecho_4_distinto>"}, {"ejercicioId":"<pecho_5_distinto>"}, {"ejercicioId":"<pecho_6_distinto>"}, {"ejercicioId":"<triceps_1>"}, {"ejercicioId":"<triceps_2>"}, {"ejercicioId":"<triceps_3>"} ] }
  ]
}`;

    const user = `CATÁLOGO DE EJERCICIOS (id|nombre|grupo):\n${catalogText}\n\nPEDIDO DEL COACH:\n${prompt}`;

    const mensajes = [{ role: "system", content: system }, { role: "user", content: user }];
    const llamadas: LlamadaIA[] = [];
    let motivoFallo = "";
    let errorValidacion = "";
    let reparar = false;
    let contenidoOriginal = "";
    let parsedOriginal: any = null;
    let exitosa: LlamadaIA | null = null;
    let routineFinal: RutinaResult | null = null;

    try {
      const llamada = await callGemini(mensajes, RESPONSE_FORMAT_RUTINA, "original");
      llamadas.push(llamada);
      contenidoOriginal = llamada.content;
      const evaluacion = evaluarRespuesta(llamada.content, ejercicios, llamada.finishReason);
      parsedOriginal = evaluacion.parsed ?? null;
      if (evaluacion.routine) {
        exitosa = llamada;
        routineFinal = evaluacion.routine;
      } else {
        motivoFallo = evaluacion.motivo ?? "gemini_error";
        errorValidacion = evaluacion.error ?? "";
        reparar = Boolean(evaluacion.reparable);
      }
    } catch (e: any) {
      if (e?.detalle) llamadas.push(e.detalle);
      motivoFallo = e?.message ?? "gemini_error";
    }

    // Reparación única: solo el JSON defectuoso, el error concreto y reglas mínimas.
    if (!exitosa && reparar && contenidoOriginal.trim()) {
      try {
        const reparada = await callGemini(
          [
            { role: "system", content: instruccionesReparacion(errorValidacion || "La respuesta no cumple el formato esperado.") },
            { role: "user", content: jsonParaReparar(contenidoOriginal, parsedOriginal) },
          ],
          RESPONSE_FORMAT_RUTINA,
          "reparacion",
        );
        llamadas.push(reparada);
        const evaluacion = evaluarRespuesta(reparada.content, ejercicios, reparada.finishReason);
        if (evaluacion.routine) {
          exitosa = reparada;
          routineFinal = evaluacion.routine;
          motivoFallo = "";
        } else {
          motivoFallo = evaluacion.motivo ?? "gemini_error";
        }
      } catch (e: any) {
        if (e?.detalle) llamadas.push(e.detalle);
        motivoFallo = e?.message ?? "gemini_error";
      }
    }

    if (exitosa && routineFinal) {
      await persistirLlamadas(usuario.id, generacionId, llamadas, exitosa, "");

      // La reserva queda viva y se devuelve al cliente. El consumo se confirma
      // recién cuando la rutina se cargó en el generador (confirm endpoint);
      // si el cliente no la aplica, la reserva se libera o vence sin gastar.
      reservaResuelta = true;
      return NextResponse.json({
        ...routineFinal,
        ...(reservaIAId ? { reservaId: reservaIAId } : {}),
        ...(estadoReserva ? { iaCreditos: estadoReserva } : {}),
      });
    }

    // Registramos el consumo real de TODAS las llamadas, aunque la generación haya fallado.
    await persistirLlamadas(usuario.id, generacionId, llamadas, null, motivoFallo || "gemini_error");

    // Generación fallida: se libera la reserva para que no consuma un crédito.
    if (reservaIAId && clienteIA) {
      await liberarIARutinas(clienteIA, usuario.id, reservaIAId);
      reservaResuelta = true;
    }

    // Fallback determinista: se conserva, pero NUNCA se contabiliza como IA exitosa.
    const det = diversifyRoutine(buildDeterministic(prompt, ejercicios), ejercicios);
    if (det.dias.length > 0) {
      det.aclaraciones = (det.aclaraciones ? det.aclaraciones + " · " : "") + `No se pudo completar la generación con IA (${motivoFallo || "error"}). Armado automáticamente. Revisá series/reps antes de guardar.`;
      return NextResponse.json({ ...det, iaFallida: true, motivoIA: motivoFallo || "gemini_error" });
    }

    return NextResponse.json({ error: `No se pudo generar la rutina con IA (${mensajeAmigable(motivoFallo)}). Probá de nuevo.` }, { status: 502 });
  } catch (err: any) {
    if (reservaIAId && !reservaResuelta && clienteIA && usuario) {
      await liberarIARutinas(clienteIA, usuario.id, reservaIAId);
      reservaResuelta = true;
    }
    console.error("routine generate error:", String(err?.message ?? err));
    return NextResponse.json({ error: "Error interno al generar la rutina." }, { status: 500 });
  }
}

/** Persiste cada llamada real. Solo la que entregó la rutina se marca como exitosa. */
async function persistirLlamadas(userId: string, generacionId: string, llamadas: LlamadaIA[], exitosa: LlamadaIA | null, motivoFallo: string): Promise<void> {
  for (const llamada of llamadas) {
    const esExitosa = exitosa !== null && llamada === exitosa;
    const notas = [llamada.notas, llamada.finishReason ? `finish:${llamada.finishReason}` : ""].filter(Boolean).join(" · ");
    await guardarUso(userId, registrarUsoIA({
      userId,
      generacionId,
      tipo: llamada.tipo,
      modelo: llamada.modelo,
      usage: llamada.usage,
      estado: esExitosa ? "exitosa" : "fallida",
      ...(esExitosa ? {} : { motivo: motivoFallo || "gemini_error" }),
      requestId: llamada.requestId,
      ...(notas ? { notas } : {}),
    }));
  }
}

/** Persiste en profiles.avatar_url (mismo blob JSON del escáner) sin tocar otras claves. */
async function guardarUso(userId: string, uso: UsoIA): Promise<void> {
  try {
    console.info("[Gemini routine] uso", JSON.stringify({
      userId: uso.userId, fecha: uso.fecha, generacionId: uso.generacionId, tipo: uso.tipo,
      modelo: uso.modelo, input: uso.inputTokens, output: uso.outputTokens, total: uso.totalTokens,
      estado: uso.estado, motivo: uso.motivo, requestId: uso.requestId,
      costoInputUsd: uso.costoInputUsd, costoOutputUsd: uso.costoOutputUsd,
      costoTotalUsd: uso.costoTotalUsd, estimado: true,
    }));
    const client = getIAAdminClient();
    const { data: profile } = await client.from("profiles").select("avatar_url").eq("id", userId).maybeSingle();
    let blob: Record<string, any> = {};
    let originalUrl = "";
    if (profile?.avatar_url) {
      try {
        const parsed = JSON.parse(profile.avatar_url);
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          blob = parsed;
          originalUrl = typeof parsed._url === "string" ? parsed._url : "";
        } else {
          originalUrl = profile.avatar_url;
        }
      } catch {
        originalUrl = profile.avatar_url;
      }
    }
    const usos = Array.isArray(blob.iaUsage) ? blob.iaUsage : [];
    usos.unshift(uso);
    if (usos.length > 50) usos.length = 50;
    blob.iaUsage = usos;
    if (originalUrl) blob._url = originalUrl;
    const { error } = await client.from("profiles").update({ avatar_url: JSON.stringify(blob) }).eq("id", userId);
    if (error) console.warn("[Gemini routine] no se pudo persistir consumo", error.message);
  } catch (e: any) {
    console.warn("[Gemini routine] no se pudo persistir consumo", String(e?.message ?? e));
  }
}

function mensajeAmigable(motivo: string): string {
  if (motivo === "gemini_auth") return "error de autenticación del proveedor";
  if (motivo === "gemini_rate_limit") return "cuota o límite del proveedor";
  if (motivo === "gemini_timeout") return "tiempo de espera agotado";
  if (motivo === "gemini_provider") return "error temporal del proveedor";
  if (motivo === "json_invalido") return "respuesta inválida del modelo";
  return motivo || "error desconocido";
}
