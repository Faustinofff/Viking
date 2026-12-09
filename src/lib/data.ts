import { supabase } from "./supabase";
import { routineHasHit, isHitAllowedForEmail } from "./routine-hit";

const NUTRITION_PREFIX = "NUTRITION: ";

async function assertHitAllowedIfPresent(dias: any[]) {
  if (!routineHasHit(dias as any)) return;
  const { data } = await supabase.auth.getUser();
  const email = data?.user?.email ?? null;
  if (!isHitAllowedForEmail(email)) {
    throw new Error("HIT no está habilitado para esta cuenta.");
  }
  // Verificación server-side (token real autenticado)
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error("Sesión inválida.");
    const res = await fetch("/api/routines/validate-hit", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body?.error || "HIT no está habilitado para esta cuenta.");
    }
  } catch (e: any) {
    if (e?.message) throw e;
    throw new Error("HIT no está habilitado para esta cuenta.");
  }
}

// ─── Coach onboarding ────────────────────────────────────
// El estado se guarda dentro del blob JSON existente de profiles.avatar_url.
// No agregamos tablas ni columnas: el blob ya es el mecanismo de persistencia
// por usuario de la app y hereda las políticas RLS actuales del perfil.

export type CoachOnboardingStatus = "not_started" | "in_progress" | "completed" | "dismissed";
export type CoachOnboardingPhase = "tour" | "routine_success" | "students";

export interface CoachOnboardingState {
  status: CoachOnboardingStatus;
  phase: CoachOnboardingPhase;
  step: number;
  completedSteps: string[];
  firstRoutineCreated: boolean;
  studentsHandled: boolean;
  checklistHidden: boolean;
  updatedAt?: string;
}

/** Estado de un coach nuevo: se escribe al crear el perfil. */
export const NEW_COACH_ONBOARDING_STATE: CoachOnboardingState = {
  status: "not_started",
  phase: "tour",
  step: 0,
  completedSteps: [],
  firstRoutineCreated: false,
  studentsHandled: false,
  checklistHidden: false,
};

/** Los coaches preexistentes no tienen la clave: para ellos el onboarding ya terminó. */
const LEGACY_COACH_ONBOARDING_STATE: CoachOnboardingState = {
  ...NEW_COACH_ONBOARDING_STATE,
  status: "completed",
  firstRoutineCreated: true,
  studentsHandled: true,
  checklistHidden: true,
};

// ─── Profiles ───────────────────────────────────────────────

export async function getProfile(id: string) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, display_name, role")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function createProfile(
  id: string,
  email: string,
  displayName: string,
  role: "coach" | "alumno"
) {
  // Solo los coaches nuevos estrenan la guía. Si el perfil ya existía,
  // conservamos su blob y su experiencia actual sin tocar nada.
  const { data: existing } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", id)
    .maybeSingle();

  const payload: Record<string, any> = {
    id,
    email,
    display_name: displayName,
    role: role === "alumno" ? "student" : role,
    onboarded: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (role === "coach" && !existing) {
    payload.avatar_url = JSON.stringify({
      coachOnboarding: { ...NEW_COACH_ONBOARDING_STATE, status: "not_started" },
    });
  }

  const { error } = await supabase.from("profiles").upsert(payload, { onConflict: "id" });
  if (error) throw error;
}

// ─── Week helpers ────────────────────────────────────────────

/** Returns 0-based week index (0-3) based on 7-day periods since the given date, or calendar month if no startDate. */
export function getCurrentWeekIndex(startDate?: string): number {
  if (startDate) {
    const start = new Date(startDate);
    const now = new Date();
    if (isNaN(start.getTime())) {
      console.warn("getCurrentWeekIndex: invalid startDate", startDate);
      const day = now.getDate();
      return Math.min(Math.floor((day - 1) / 7), 3);
    }
    const diffMs = now.getTime() - start.getTime();
    const diffWeeks = Math.floor(diffMs / (7 * 24 * 60 * 60 * 1000));
    return Math.min(Math.max(diffWeeks, 0), 3);
  }
  const day = new Date().getDate();
  return Math.min(Math.floor((day - 1) / 7), 3);
}

/** Parse weekly indications from the plan's description JSON: {"wi":["text1","text2","text3","text4"]} */
export function parseIndicacionesSemanales(description?: string | null): string[] | undefined {
  if (!description) return undefined;
  try {
    const parsed = JSON.parse(description);
    if (Array.isArray(parsed.wi) && parsed.wi.length > 0) return parsed.wi;
  } catch {}
  return undefined;
}

/** Serialize weekly indications into a JSON string for the plan's description field. */
export function serializeIndicacionesSemanales(indicaciones: string[]): string {
  return JSON.stringify({ wi: indicaciones });
}

/** Returns the week-appropriate value from an exercise's per-week array, or falls back to the scalar. */
export function ejercicioWeekValue<T>(ej: { seriesPorSemana?: T[]; repsPorSemana?: T[]; descansoPorSemana?: T[]; notasPorSemana?: string[] }, field: "series" | "reps" | "descanso" | "notas", scalar: T, weekIndex?: number): T {
  const idx = weekIndex ?? getCurrentWeekIndex();
  if (field === "notas") {
    const arr = ej.notasPorSemana;
    if (arr && arr.length > idx && arr[idx] !== undefined && arr[idx] !== null) return arr[idx] as T;
    return scalar;
  }
  const map: Record<string, T[] | undefined> = {
    series: ej.seriesPorSemana as T[] | undefined,
    reps: ej.repsPorSemana as T[] | undefined,
    descanso: ej.descansoPorSemana as T[] | undefined,
  };
  const arr = map[field];
  if (arr && arr.length > idx && arr[idx] !== undefined && arr[idx] !== null) return arr[idx];
  return scalar;
}

// ─── Coach-Students ─────────────────────────────────────────

export async function findStudentByEmail(email: string) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, display_name, role")
    .eq("email", email)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function linkStudentToCoach(coachId: string, studentId: string) {
  const { error } = await supabase.from("coach_students").upsert(
    { coach_id: coachId, student_id: studentId, status: "active" },
    { onConflict: "coach_id, student_id" }
  );
  if (error) throw error;
}

export async function getCoachWorkoutPlans(coachId: string) {
  const { data, error } = await supabase
    .from("workout_plans")
    .select(`
      id, name, description, student_id, created_at,
      workout_days(
        id, day_name, week_day, sort_order, notes
      )
    `)
    .eq("coach_id", coachId)
    .not("name", "ilike", `${NUTRITION_PREFIX}%`)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function getCoachNutritionPlans(coachId: string) {
  const { data, error } = await supabase
    .from("workout_plans")
    .select("id, name, description, student_id, created_at")
    .eq("coach_id", coachId)
    .ilike("name", `${NUTRITION_PREFIX}%`)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((p: any) => {
    let dias: any[] = [];
    try { dias = JSON.parse(p.description || "[]"); } catch {}
    return {
      id: p.id,
      coachId,
      nombre: p.name.replace(NUTRITION_PREFIX, ""),
      alumnoId: p.student_id,
      dias,
      activo: true,
      creadoEn: p.created_at,
    };
  });
}

export async function deleteWorkoutPlan(planId: string) {
  const { error } = await supabase.from("workout_plans").delete().eq("id", planId);
  if (error) throw error;
}

export async function getCoachStudents(coachId: string) {
  const { data, error } = await supabase
    .from("coach_students")
    .select("student_id, profiles!coach_students_student_id_fkey(id, email, display_name)")
    .eq("coach_id", coachId)
    .eq("status", "active");
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    id: r.student_id,
    nombre: r.profiles?.display_name ?? "",
    email: r.profiles?.email ?? "",
    coachId,
  }));
}

export async function getCoachByStudentEmail(studentEmail: string) {
  const { data: profile, error: profileErr } = await supabase
    .from("profiles")
    .select("id")
    .eq("email", studentEmail)
    .eq("role", "student")
    .maybeSingle();
  if (profileErr || !profile) return null;

  const { data, error } = await supabase
    .from("coach_students")
    .select("coach_id")
    .eq("student_id", profile.id)
    .eq("status", "active")
    .maybeSingle();
  if (error || !data) return null;
  return data.coach_id;
}

// ─── Workout Plans ──────────────────────────────────────────

export async function createWorkoutPlan(
  coachId: string,
  studentId: string,
  nombre: string,
  descripcion: string | undefined,
  _mes: number,
  _anio: number,
  dias: { id: string; nombre: string; diaSemana: string; ejercicios: { id: string; ejercicioId: string; ejercicioNombre: string; grupoMuscular: string; series: number; reps: number; descansoSegundos: number; notas?: string; videoUrl?: string; seriesPorSemana?: number[]; repsPorSemana?: number[]; descansoPorSemana?: number[]; notasPorSemana?: string[]; hitGroupId?: string }[] }[],
  ejerciciosGlobales: { id: string; nombre: string; grupoMuscular: string }[],
  indicacionesSemanales?: string[]
) {
  await assertHitAllowedIfPresent(dias as any);
  const finalDesc = indicacionesSemanales?.length
    ? serializeIndicacionesSemanales(indicacionesSemanales)
    : (descripcion ?? "");
  const { data: plan, error: planErr } = await supabase
    .from("workout_plans")
    .insert({
      name: nombre,
      description: finalDesc,
      coach_id: coachId,
      student_id: studentId,
      is_template: false,
      weeks: 4,
    })
    .select()
    .single();
  if (planErr || !plan) throw planErr ?? new Error("No plan created");

  for (const dia of dias) {
    const dayName = dia.diaSemana === "lunes" ? "monday" :
      dia.diaSemana === "martes" ? "tuesday" :
      dia.diaSemana === "miercoles" ? "wednesday" :
      dia.diaSemana === "jueves" ? "thursday" :
      dia.diaSemana === "viernes" ? "friday" :
      dia.diaSemana === "sabado" ? "saturday" : "sunday";

    const ejerciciosData = dia.ejercicios.map((ej) => {
      const globalEj = ejerciciosGlobales.find((g) => g.id === ej.ejercicioId);
      return {
        ejercicioId: ej.ejercicioId,
        ejercicioNombre: globalEj?.nombre ?? ej.ejercicioNombre,
        grupoMuscular: globalEj?.grupoMuscular ?? ej.grupoMuscular,
        series: ej.series,
        reps: ej.reps,
        descansoSegundos: ej.descansoSegundos,
        notas: ej.notas ?? "",
        videoUrl: ej.videoUrl ?? "",
        seriesPorSemana: ej.seriesPorSemana ?? [ej.series, ej.series, ej.series, ej.series],
        repsPorSemana: ej.repsPorSemana ?? [ej.reps, ej.reps, ej.reps, ej.reps],
        descansoPorSemana: ej.descansoPorSemana ?? [ej.descansoSegundos, ej.descansoSegundos, ej.descansoSegundos, ej.descansoSegundos],
        notasPorSemana: ej.notasPorSemana ?? [ej.notas ?? "", "", "", ""],
        ...(ej.hitGroupId ? { hitGroupId: ej.hitGroupId } : {}),
      };
    });

    const { data: day, error: dayErr } = await supabase
      .from("workout_days")
      .insert({
        plan_id: plan.id,
        day_name: dia.nombre,
        week_day: dayName,
        sort_order: 0,
        notes: JSON.stringify(ejerciciosData),
      })
      .select()
      .single();
    if (dayErr || !day) continue;
  }

  return plan;
}

export async function updateWorkoutPlan(
  planId: string,
  nombre: string,
  descripcion: string | undefined,
  dias: { id: string; nombre: string; diaSemana: string; ejercicios: { id: string; ejercicioId: string; ejercicioNombre: string; grupoMuscular: string; series: number; reps: number; descansoSegundos: number; notas?: string; videoUrl?: string; seriesPorSemana?: number[]; repsPorSemana?: number[]; descansoPorSemana?: number[]; notasPorSemana?: string[]; hitGroupId?: string }[] }[],
  ejerciciosGlobales: { id: string; nombre: string; grupoMuscular: string }[],
  indicacionesSemanales?: string[]
) {
  await assertHitAllowedIfPresent(dias as any);
  const finalDesc = indicacionesSemanales?.length
    ? serializeIndicacionesSemanales(indicacionesSemanales)
    : (descripcion ?? "");
  const { error: planErr } = await supabase
    .from("workout_plans")
    .update({ name: nombre, description: finalDesc })
    .eq("id", planId);
  if (planErr) throw planErr;

  // Delete existing workout_days
  await supabase.from("workout_days").delete().eq("plan_id", planId);

  // Re-insert days with updated exercises
  for (const dia of dias) {
    const dayName = dia.diaSemana === "lunes" ? "monday" :
      dia.diaSemana === "martes" ? "tuesday" :
      dia.diaSemana === "miercoles" ? "wednesday" :
      dia.diaSemana === "jueves" ? "thursday" :
      dia.diaSemana === "viernes" ? "friday" :
      dia.diaSemana === "sabado" ? "saturday" : "sunday";

    const ejerciciosData = dia.ejercicios.map((ej) => {
      const globalEj = ejerciciosGlobales.find((g) => g.id === ej.ejercicioId);
      return {
        ejercicioId: ej.ejercicioId,
        ejercicioNombre: globalEj?.nombre ?? ej.ejercicioNombre,
        grupoMuscular: globalEj?.grupoMuscular ?? ej.grupoMuscular,
        series: ej.series,
        reps: ej.reps,
        descansoSegundos: ej.descansoSegundos,
        notas: ej.notas ?? "",
        videoUrl: ej.videoUrl ?? "",
        seriesPorSemana: ej.seriesPorSemana ?? [ej.series, ej.series, ej.series, ej.series],
        repsPorSemana: ej.repsPorSemana ?? [ej.reps, ej.reps, ej.reps, ej.reps],
        descansoPorSemana: ej.descansoPorSemana ?? [ej.descansoSegundos, ej.descansoSegundos, ej.descansoSegundos, ej.descansoSegundos],
        notasPorSemana: ej.notasPorSemana ?? [ej.notas ?? "", "", "", ""],
        ...(ej.hitGroupId ? { hitGroupId: ej.hitGroupId } : {}),
      };
    });

    const { error: dayErr } = await supabase
      .from("workout_days")
      .insert({
        plan_id: planId,
        day_name: dia.nombre,
        week_day: dayName,
        sort_order: 0,
        notes: JSON.stringify(ejerciciosData),
      });
    if (dayErr) console.error("Error updating workout_day:", dayErr);
  }
}

export async function getStudentWorkoutPlans(studentId: string) {
  const { data, error } = await supabase
    .from("workout_plans")
    .select(`
      id, name, description, coach_id, created_at,
      workout_days(
        id, day_name, week_day, sort_order, notes
      )
    `)
    .eq("student_id", studentId)
    .not("name", "ilike", `${NUTRITION_PREFIX}%`)
    .order("created_at", { ascending: false });
  if (error) throw error;

  return (data ?? []).map((plan: any) => ({
    ...plan,
    workout_days: (plan.workout_days ?? []).map((day: any) => {
      let ejercicios: any[] = [];
      try {
        const parsed = JSON.parse(day.notes || "[]");
        if (Array.isArray(parsed)) {
          ejercicios = parsed.map((ej: any, idx: number) => ({
            id: `syn_${day.id}_${idx}`,
            sort_order: idx,
            notes: JSON.stringify({
              n: ej.ejercicioNombre,
              g: ej.grupoMuscular,
              c: ej.notas ?? "",
              v: ej.videoUrl ?? "",
              sps: ej.seriesPorSemana ?? null,
              rps: ej.repsPorSemana ?? null,
              dps: ej.descansoPorSemana ?? null,
              nps: ej.notasPorSemana ?? null,
              hit: ej.hitGroupId ?? null,
            }),
            exercise_id: ej.ejercicioId ?? null,
            exercise_sets: Array.from({ length: ej.series ?? 0 }, (_: any, s: number) => ({
              id: `syn_set_${day.id}_${idx}_${s}`,
              set_number: s + 1,
              reps: ej.reps ?? 0,
              rest_seconds: ej.descansoSegundos ?? 90,
            })),
          }));
        }
      } catch {}
      return { ...day, workout_exercises: ejercicios };
    }),
  }));
}

// ─── Nutrition Plans ───────────────────────────────────────────

export async function saveNutritionPlan(
  coachId: string,
  studentId: string,
  nombre: string,
  dias: { id: string; diaSemana: string; comidas: { id: string; tipo: string; nombre: string; alimentos: string[]; instrucciones?: string }[] }[]
) {
  const { data: plan, error } = await supabase
    .from("workout_plans")
    .insert({
      name: NUTRITION_PREFIX + nombre,
      description: JSON.stringify(dias),
      coach_id: coachId,
      student_id: studentId,
      is_template: false,
      weeks: 1,
    })
    .select()
    .single();
  if (error) throw error;
  return plan;
}

export async function getStudentNutritionPlans(studentId: string) {
  const { data, error } = await supabase
    .from("workout_plans")
    .select("id, name, description, coach_id, created_at")
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? [])
    .filter((p: any) => p.name?.startsWith(NUTRITION_PREFIX))
    .map((p: any) => {
      let dias: any[] = [];
      try { dias = JSON.parse(p.description || "[]"); } catch {}
      return {
        id: p.id,
        coachId: p.coach_id ?? "",
        nombre: p.name.replace(NUTRITION_PREFIX, ""),
        alumnoId: studentId,
        dias,
        activo: true,
        creadoEn: p.created_at,
      };
    });
}

// ─── Exercises ──────────────────────────────────────────────

export async function getGlobalExercises() {
  const { data, error } = await supabase
    .from("exercises")
    .select("id, name, muscle_groups, equipment")
    .eq("is_global", true);
  if (error) throw error;
  return (data ?? []).map((e: any) => ({
    id: e.id,
    nombre: e.name,
    grupoMuscular: e.muscle_groups?.[0] ?? "",
    equipo: e.equipment?.[0] ?? "",
  }));
}

// ─── Profile Blob Helpers ─────────────────────────────────────
// Store/read arbitrary JSON data in profiles.avatar_url

async function readProfileBlob(userId: string): Promise<{ data: Record<string, any>; originalUrl: string }> {
  const { data: profile } = await supabase
    .from("profiles")
    .select("avatar_url")
    .eq("id", userId)
    .maybeSingle();
  let data: Record<string, any> = {};
  let originalUrl = "";
  if (profile?.avatar_url) {
    try {
      data = JSON.parse(profile.avatar_url);
      if (typeof data !== "object" || Array.isArray(data)) data = {};
      originalUrl = data._url ?? "";
    } catch {
      originalUrl = profile.avatar_url;
    }
  }
  return { data, originalUrl };
}

async function ensureProfileBlob(userId: string): Promise<void> {
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, avatar_url")
    .eq("id", userId)
    .maybeSingle();
  if (!profile) {
    await supabase.from("profiles").insert({
      id: userId,
      email: `${userId}@placeholder.local`,
      display_name: "Usuario",
      role: "student",
      onboarded: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).maybeSingle();
  }
}

async function saveProfileBlob(userId: string, blob: Record<string, any>, originalUrl: string) {
  if (originalUrl) blob._url = originalUrl;
  await supabase.from("profiles").update({ avatar_url: JSON.stringify(blob) }).eq("id", userId);
}

/** Lee el estado de onboarding del coach. Ausente = coach preexistente (ya terminó). */
export async function getCoachOnboardingState(userId: string): Promise<CoachOnboardingState> {
  const { data } = await readProfileBlob(userId);
  const raw = data.coachOnboarding;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...LEGACY_COACH_ONBOARDING_STATE };
  }
  const statuses: CoachOnboardingStatus[] = ["not_started", "in_progress", "completed", "dismissed"];
  const phases: CoachOnboardingPhase[] = ["tour", "routine_success", "students"];
  return {
    status: statuses.includes(raw.status) ? raw.status : LEGACY_COACH_ONBOARDING_STATE.status,
    phase: phases.includes(raw.phase) ? raw.phase : LEGACY_COACH_ONBOARDING_STATE.phase,
    step: Number.isInteger(raw.step) && raw.step >= 0 ? raw.step : 0,
    completedSteps: Array.isArray(raw.completedSteps) ? raw.completedSteps.filter((s: any) => typeof s === "string") : [],
    firstRoutineCreated: Boolean(raw.firstRoutineCreated),
    studentsHandled: Boolean(raw.studentsHandled),
    checklistHidden: Boolean(raw.checklistHidden),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
  };
}

/** Guarda el estado sin alterar ninguna otra clave del blob del perfil. */
export async function saveCoachOnboardingState(userId: string, state: CoachOnboardingState) {
  await ensureProfileBlob(userId);
  const { data, originalUrl } = await readProfileBlob(userId);
  data.coachOnboarding = { ...state, updatedAt: new Date().toISOString() };
  await saveProfileBlob(userId, data, originalUrl);
}

// ─── Water Tracking ────────────────────────────────────────────

export async function saveWaterEntry(studentId: string, vasos: number) {
  const { data, originalUrl } = await readProfileBlob(studentId);
  const water = data.water ?? {};
  const hoy = new Date().toISOString().split("T")[0];
  water[hoy] = (water[hoy] ?? 0) + vasos;
  data.water = water;
  await saveProfileBlob(studentId, data, originalUrl);
}

export async function getWaterToday(studentId: string): Promise<number> {
  const { data } = await readProfileBlob(studentId);
  const hoy = new Date().toISOString().split("T")[0];
  return data.water?.[hoy] ?? 0;
}

export async function removeWaterEntry(studentId: string, vasos: number) {
  const { data, originalUrl } = await readProfileBlob(studentId);
  const water = data.water ?? {};
  const hoy = new Date().toISOString().split("T")[0];
  water[hoy] = Math.max(0, (water[hoy] ?? 0) - vasos);
  data.water = water;
  await saveProfileBlob(studentId, data, originalUrl);
}

// ─── Student Activities ────────────────────────────────────────

export interface StudentActivity {
  id: string;
  tipo: "peso" | "entreno" | "agua" | "logro";
  alumnoId: string;
  alumnoNombre: string;
  mensaje: string;
  timestamp: string;
}

export async function saveStudentActivity(studentId: string, activity: StudentActivity) {
  const { data, originalUrl } = await readProfileBlob(studentId);
  const activities = data.activities ?? [];
  activities.unshift(activity);
  if (activities.length > 100) activities.length = 100;
  data.activities = activities;
  await saveProfileBlob(studentId, data, originalUrl);
}

export async function getStudentsActivities(studentIds: string[], coachId?: string): Promise<StudentActivity[]> {
  if (!studentIds.length) return [];

  // Fetch student activities via the API route (uses service key server-side)
  try {
    const { supabase } = await import("./supabase");
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token) {
      const res = await fetch(`/api/activities?studentIds=${studentIds.join(",")}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (res.ok) {
        const { activities } = await res.json();
        if (activities?.length > 0) return activities;
      }
    }
  } catch {}

  // Fallback: read directly from student blobs (may be RLS-limited)
  const all: StudentActivity[] = [];
  const seen = new Set<string>();

  for (const sid of studentIds) {
    try {
      const { data } = await readProfileBlob(sid);
      if (!data.activities) continue;
      for (const act of data.activities) {
        if (!seen.has(act.id)) { seen.add(act.id); all.push(act); }
      }
    } catch {}
  }

  all.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  return all.slice(0, 50);
}

// ─── Workout Completions ──────────────────────────────────────

function getWeekCode(date?: Date): string {
  const d = date ?? new Date();
  const start = new Date(d.getFullYear(), 0, 1);
  const diff = d.getTime() - start.getTime();
  const dayOfYear = Math.floor(diff / 86400000);
  const weekNum = Math.ceil((dayOfYear + start.getDay() + 1) / 7);
  return `${d.getFullYear()}-W${String(weekNum).padStart(2, "0")}`;
}

export async function saveWorkoutCompletion(
  userId: string,
  dayId: string,
  sets: { ejercicioId: string; serie: number; completada: boolean; pesoUsado?: number; repsHechas?: number }[],
  routineWeek?: number
) {
  const { data, originalUrl } = await readProfileBlob(userId);
  const completions = data.completions ?? {};
  const weekCode = getWeekCode();
  const weekKey = routineWeek ? `${dayId}_w${routineWeek}_${weekCode}` : `${dayId}_${weekCode}`;
  completions[weekKey] = { completed: true, completedAt: new Date().toISOString(), sets };
  data.completions = completions;
  await saveProfileBlob(userId, data, originalUrl);
}

export async function getCompletionsBatch(
  userId: string,
  routineWeek?: number
): Promise<Record<string, boolean>> {
  if (!userId) return {};
  const { data } = await readProfileBlob(userId);
  const weekCode = getWeekCode();
  const prefix = routineWeek ? `${routineWeek}` : "";
  const result: Record<string, boolean> = {};
  const completions = data.completions ?? {};
  for (const [key, val] of Object.entries(completions)) {
    const suffix = routineWeek ? `_w${routineWeek}_${weekCode}` : `_${weekCode}`;
    if (key.endsWith(suffix)) {
      const dayId = key.slice(0, -suffix.length);
      result[dayId] = (val as any).completed;
    }
  }
  return result;
}

export async function getWeeksCompletadas(
  userId: string
): Promise<Record<string, number[]>> {
  if (!userId) return {};
  const { data } = await readProfileBlob(userId);
  const completions = data.completions ?? {};
  const result: Record<string, number[]> = {};
  for (const key of Object.keys(completions)) {
    // key format: dayId_w[weekNum]_YYYY-Www
    const match = key.match(/^(.+)_w(\d+)_\d{4}-W\d{2}$/);
    if (match) {
      const dayId = match[1];
      const weekNum = parseInt(match[2], 10);
      if (!result[dayId]) result[dayId] = [];
      if (!result[dayId].includes(weekNum)) result[dayId].push(weekNum);
    }
  }
  return result;
}

export async function getLastWeights(
  userId: string,
  dayId: string
): Promise<Record<string, number>> {
  if (!userId || !dayId) return {};
  try {
    const { data } = await readProfileBlob(userId);
    const completions = data.completions ?? {};
    const prefix = dayId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const keys = Object.keys(completions).filter(
      (k) => k.startsWith(dayId + "_w") && /_\d{4}-W\d{2}$/.test(k) && new RegExp(`^${prefix}_w\\d+_\\d{4}-W\\d{2}$`).test(k)
    );
    if (!keys.length) return {};
    keys.sort(
      (a, b) =>
        new Date((completions[b] as any).completedAt ?? 0).getTime() -
        new Date((completions[a] as any).completedAt ?? 0).getTime()
    );
    const sets: { ejercicioId: string; pesoUsado?: number }[] = (completions[keys[0]] as any)?.sets ?? [];
    const result: Record<string, number> = {};
    for (const s of sets) {
      if (typeof s.pesoUsado === "number") {
        result[s.ejercicioId] = Math.max(result[s.ejercicioId] ?? 0, s.pesoUsado);
      }
    }
    return result;
  } catch {
    return {};
  }
}

// Devuelve las fechas locales (YYYY-MM-DD) con al menos un entrenamiento completado.
// Sirve para la tarjeta de racha (un +1 por día, sin importar cuántos entrenos hizo).
export async function getWorkoutCompletionDates(userId: string): Promise<string[]> {
  if (!userId) return [];
  try {
    const { data } = await readProfileBlob(userId);
    const completions = data.completions ?? {};
    const set = new Set<string>();
    for (const val of Object.values(completions)) {
      const at = (val as any)?.completedAt;
      if (!at) continue;
      const d = new Date(at);
      if (isNaN(d.getTime())) continue;
      set.add(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
      );
    }
    return [...set];
  } catch {
    return [];
  }
}

export async function removeStudentFromCoach(coachId: string, studentId: string) {
  const { data: plans } = await supabase
    .from("workout_plans")
    .select("id")
    .eq("student_id", studentId);
  if (plans && plans.length > 0) {
    const ids = plans.map((p: any) => p.id);
    await supabase.from("workout_days").delete().in("plan_id", ids);
    await supabase.from("workout_plans").delete().in("id", ids);
  }
  const { error } = await supabase
    .from("coach_students")
    .delete()
    .eq("coach_id", coachId)
    .eq("student_id", studentId);
  if (error) throw error;
}

// ─── Coach Custom Exercises ──────────────────────────────────────

export async function saveCoachExercises(coachId: string, ejercicios: { id: string; nombre: string; grupoMuscular: string; equipo: string }[]) {
  const { data, originalUrl } = await readProfileBlob(coachId);
  data.customExercises = ejercicios;
  await saveProfileBlob(coachId, data, originalUrl);
}

export async function getCoachExercises(coachId: string): Promise<{ id: string; nombre: string; grupoMuscular: string; equipo: string }[]> {
  const { data } = await readProfileBlob(coachId);
  return data.customExercises ?? [];
}

// ─── Student Weight ──────────────────────────────────────────────

export async function saveStudentWeight(studentId: string, peso: number) {
  const { data, originalUrl } = await readProfileBlob(studentId);
  data.weight = peso;
  data.weightDate = new Date().toISOString().split("T")[0];
  await saveProfileBlob(studentId, data, originalUrl);
}

export async function getStudentWeight(studentId: string): Promise<{ peso: number; fecha: string } | null> {
  const { data } = await readProfileBlob(studentId);
  if (data.weight != null) {
    return { peso: data.weight, fecha: data.weightDate ?? "" };
  }
  return null;
}

// ─── Student Phone ─────────────────────────────────────────────

export async function saveStudentPhone(studentId: string, phone: string) {
  const { data, originalUrl } = await readProfileBlob(studentId);
  data.phone = phone;
  await saveProfileBlob(studentId, data, originalUrl);
}

export async function getStudentPhone(studentId: string): Promise<string> {
  const { data } = await readProfileBlob(studentId);
  return data.phone ?? "";
}

// ─── Agenda sync (stored in COACH's blob — RLS blocks coach writing student blob) ───

export async function saveAgendaForCoach(
  coachId: string,
  sessions: { id: string; coachId: string; diaSemana: string; hora: string; titulo: string; grupoMuscular: string; alumnoIds: string[]; alumnoEmails?: string[]; fecha?: string }[]
) {
  const { data, originalUrl } = await readProfileBlob(coachId);
  data.agenda = sessions;
  await saveProfileBlob(coachId, data, originalUrl);
}

export async function getCoachAgenda(coachId: string): Promise<any[]> {
  const { data } = await readProfileBlob(coachId);
  return data.agenda ?? [];
}

// ─── Redes sync (stored in COACH's blob) ───

export async function saveRedesForCoach(
  coachId: string,
  redes: { id: string; coachId: string; nombre: string; tipo: string; alumnoIds: string[] }[]
) {
  const { data, originalUrl } = await readProfileBlob(coachId);
  data.redes = redes;
  await saveProfileBlob(coachId, data, originalUrl);
}

export async function getCoachRedes(coachId: string): Promise<any[]> {
  const { data } = await readProfileBlob(coachId);
  return data.redes ?? [];
}

// ─── Unassigned Routines (stored in COACH's blob) ───

export async function saveCoachUnassignedRoutines(coachId: string, routines: any[]) {
  const { data, originalUrl } = await readProfileBlob(coachId);
  data.unassignedRoutines = routines;
  await saveProfileBlob(coachId, data, originalUrl);
}

export async function getCoachUnassignedRoutines(coachId: string): Promise<any[]> {
  const { data } = await readProfileBlob(coachId);
  return data.unassignedRoutines ?? [];
}

// ─── Unassigned Nutrition Plans (stored in COACH's blob) ───

export async function saveCoachUnassignedPlans(coachId: string, plans: any[]) {
  const { data, originalUrl } = await readProfileBlob(coachId);
  data.unassignedPlans = plans;
  await saveProfileBlob(coachId, data, originalUrl);
}

export async function getCoachUnassignedPlans(coachId: string): Promise<any[]> {
  const { data } = await readProfileBlob(coachId);
  return data.unassignedPlans ?? [];
}

// Read coach phone from their blob (needed by students)
export async function getCoachPhone(coachId: string): Promise<string> {
  const { data } = await readProfileBlob(coachId);
  return data.phone ?? "";
}

// ─── Premium Plans ─────────────────────────────────────────

/** Emails de coaches que usan el sistema gratis (ej: tu suegro) */
export const COACH_GRATIS_EMAILS: string[] = ["faustinofiordalisi@gmail.com", "maxi22albaracin@gmail.com"];

export function esCoachGratuito(email?: string | null) {
  if (!email) return false;
  return COACH_GRATIS_EMAILS.includes(email);
}

export interface PremiumPlan {
  id: string;
  nombre: string;
  dias: number;
  precio: number;
  ahorro?: string;
  destacado?: string;
  /** Mostrado en la grilla pública/de planes (los 3 planes Viking). */
  tier?: boolean;
  /** El plan incluye Personalización (marca del coach) mientras esté vigente. */
  personalizacion?: boolean;
  /** El plan incluye la Página web (landing pública /l/<slug>) mientras esté vigente. */
  paginaWeb?: boolean;
}

export const PLANES_PREMIUM: PremiumPlan[] = [
  // ── Planes Viking (mensuales, con selector de meses) ────────
  { id: "viking",          nombre: "Viking",                          dias: 30, precio: 16999, tier: true, destacado: undefined },
  { id: "viking_marca",    nombre: "Viking Marca",                    dias: 30, precio: 24999, tier: true, personalizacion: true, destacado: "Más popular" },
  { id: "viking_marca_web",nombre: "Viking Marca + Página web",       dias: 30, precio: 34999, tier: true, personalizacion: true, paginaWeb: true },

  // ── Prueba interna (activación manual del admin) ────────────
  { id: "prueba",          nombre: "Prueba (1 día)",                   dias: 1,  precio: 1000 },

  // ── Planes legacy (históricos, ocultos; se conservan para que los
  //    PremiumData existentes sigan resolviéndose con find()) ───
  { id: "mensual",     nombre: "Mensual",     dias: 30,  precio: 14999,  ahorro: undefined,              destacado: undefined },
  { id: "trimestral",  nombre: "Trimestral",  dias: 90,  precio: 31999,  ahorro: "Ahorra 29%",             destacado: "Más Popular" },
  { id: "semestral",   nombre: "Semestral",   dias: 180, precio: 54999,  ahorro: "Ahorra 39%",             destacado: undefined },
  { id: "anual",       nombre: "Anual",       dias: 365, precio: 89999,  ahorro: "Ahorra 50%",             destacado: "Mejor Valor" },
] as const;

/** Los 3 planes Viking que se ofrecen (los únicos que se muestran). */
export const PLANES_TIER = PLANES_PREMIUM.filter((p) => p.tier === true);

export function esPlanConPersonalizacion(planId?: string | null): boolean {
  if (!planId) return false;
  const plan = PLANES_PREMIUM.find((p) => p.id === planId);
  return plan?.personalizacion === true;
}

export function esPlanConPaginaWeb(planId?: string | null): boolean {
  if (!planId) return false;
  const plan = PLANES_PREMIUM.find((p) => p.id === planId);
  return plan?.paginaWeb === true;
}

/** Permisos que otorga el plan actual, solo mientras el premium esté vigente. */
export function premiumHabilitaPersonalizacion(premium?: PremiumData | null): boolean {
  return !!premium && new Date(premium.premiumExpiresAt).getTime() > Date.now() && esPlanConPersonalizacion(premium.planId);
}

export function premiumHabilitaPaginaWeb(premium?: PremiumData | null): boolean {
  return !!premium && new Date(premium.premiumExpiresAt).getTime() > Date.now() && esPlanConPaginaWeb(premium.planId);
}

export interface PremiumData {
  planId: string;
  planName: string;
  planDurationDays: number;
  planPrice: number;
  premiumExpiresAt: string;
  paymentStatus: string;
  paymentDate: string;
  /** Informativo: indica que el plan incluye el adicional de rutinas con IA.
   *  NO autoriza IA por sí solo (el navegador puede editar el blob); la
   *  autorización real vive en las tablas server-only `ai_routine_*`. */
  incluyeIA?: boolean;
}

export async function getPremium(coachId: string): Promise<PremiumData | null> {
  const { data } = await readProfileBlob(coachId);
  return data.premium ?? null;
}

export async function savePremium(coachId: string, premium: PremiumData) {
  const { data, originalUrl } = await readProfileBlob(coachId);
  data.premium = premium;
  await saveProfileBlob(coachId, data, originalUrl);
}

// Legacy alias for compatibility during migration
export const PLANES = PLANES_PREMIUM;
export type PlanId = string;
export async function getCoachSubscription(coachId: string): Promise<{ planId: string; desde?: string } | null> {
  const premium = await getPremium(coachId);
  if (!premium) return null;
  return { planId: premium.planId, desde: premium.paymentDate };
}
export async function saveCoachSubscription(coachId: string, planId: string) {
  // No-op: subscriptions are managed via premium payments
}

// Coach reads student completions via API route (cross-machine, bypasses RLS)
export async function getCoachCompletionsBatch(
  studentId: string
): Promise<Record<string, boolean>> {
  if (!studentId) return {};
  try {
    const { supabase } = await import("./supabase");
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return {};
    const res = await fetch(`/api/activities?studentId=${studentId}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (res.ok) {
      const { completions } = await res.json();
      if (!completions) return {};
      // Filter by current week code and strip the suffix
      const weekCode = getWeekCode();
      const result: Record<string, boolean> = {};
      for (const [key, val] of Object.entries(completions)) {
        if (key.endsWith(`_${weekCode}`)) {
          const dayId = key.slice(0, -(weekCode.length + 1));
          result[dayId] = Boolean(val);
        }
      }
      return result;
    }
  } catch {}
  return {};
}

// ─── Apodos (Nicknames) ────────────────────────────────────

export async function saveStudentApodo(coachId: string, studentId: string, apodo: string) {
  const { data, originalUrl } = await readProfileBlob(coachId);
  data.apodos = { ...(data.apodos ?? {}), [studentId]: apodo };
  await saveProfileBlob(coachId, data, originalUrl);
}

export async function loadStudentApodos(coachId: string): Promise<Record<string, string>> {
  const { data } = await readProfileBlob(coachId);
  return data.apodos ?? {};
}

// ─── Ejercicio Tutoriales (per-coach) ─────────────────────

export async function saveEjercicioTutorial(coachId: string, ejercicioId: string, videoUrl: string) {
  const { data, originalUrl } = await readProfileBlob(coachId);
  data.ejercicioTutoriales = { ...(data.ejercicioTutoriales ?? {}), [ejercicioId]: videoUrl };
  await saveProfileBlob(coachId, data, originalUrl);
}

export async function loadEjercicioTutoriales(coachId: string): Promise<Record<string, string>> {
  const { data } = await readProfileBlob(coachId);
  return data.ejercicioTutoriales ?? {};
}

export async function saveEjercicioTutoriales(coachId: string, tutoriales: Record<string, string>) {
  const { data, originalUrl } = await readProfileBlob(coachId);
  data.ejercicioTutoriales = { ...(data.ejercicioTutoriales ?? {}), ...tutoriales };
  await saveProfileBlob(coachId, data, originalUrl);
}

// ─── Payment Tracking ──────────────────────────────────────

function getMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export async function savePaymentStatus(coachId: string, studentId: string, paid: boolean) {
  const { data, originalUrl } = await readProfileBlob(coachId);
  const payments = data.payments ?? {};
  const month = getMonthKey();
  if (!payments[month]) payments[month] = {};
  payments[month][studentId] = paid;
  data.payments = payments;
  await saveProfileBlob(coachId, data, originalUrl);
}

export async function loadPaymentStatus(coachId: string): Promise<Record<string, boolean>> {
  const { data } = await readProfileBlob(coachId);
  const month = getMonthKey();
  return data.payments?.[month] ?? {};
}

export async function resetMonthPayments(coachId: string, studentIds: string[]) {
  const { data, originalUrl } = await readProfileBlob(coachId);
  const payments = data.payments ?? {};
  const month = getMonthKey();
  payments[month] = {};
  for (const id of studentIds) {
    payments[month][id] = false;
  }
  data.payments = payments;
  await saveProfileBlob(coachId, data, originalUrl);
}

export async function getCoachStudentWeeklyStats(
  studentId: string,
  totalDays: number
): Promise<{ completedDays: number; totalDays: number; percentage: number }> {
  const weekData = await getCompletionsBatch(studentId);
  const completedDays = Object.values(weekData).filter(Boolean).length;
  return { completedDays, totalDays, percentage: totalDays > 0 ? Math.round((completedDays / totalDays) * 100) : 0 };
}

// ─── Student Current Week ─────────────────────────────────────

export async function getStudentCurrentWeek(studentId: string): Promise<number | null> {
  const { data } = await readProfileBlob(studentId);
  return data.current_week ?? null;
}

export async function saveStudentCurrentWeek(studentId: string, week: number): Promise<void> {
  const { data, originalUrl } = await readProfileBlob(studentId);
  data.current_week = week;
  await saveProfileBlob(studentId, data, originalUrl);
}

// ─── Routine Duration (per-route, coach-side) ──────────────────

export interface RoutineMeta {
  dias: number;
  inicio: string;
}

export async function saveRoutineMeta(coachId: string, planId: string, meta: RoutineMeta): Promise<void> {
  const { data, originalUrl } = await readProfileBlob(coachId);
  data.routineMeta = { ...(data.routineMeta ?? {}), [planId]: meta };
  await saveProfileBlob(coachId, data, originalUrl);
}

export async function loadRoutineMeta(coachId: string): Promise<Record<string, RoutineMeta>> {
  const { data } = await readProfileBlob(coachId);
  return data.routineMeta ?? {};
}

export const DIAS_AVISO_RUTINA = 7;

export type EstadoRutina = "sin_periodo" | "activa" | "por_vencer" | "vencida";

export interface ResultadoEstadoRutina {
  estado: EstadoRutina;
  diasRestantes: number | null;
  fechaCambio: Date | null;
}

export function calcularEstadoRutina(
  fechaAsignacion?: string | null,
  diasDuracion?: number | null,
  hoy: Date = new Date()
): ResultadoEstadoRutina {
  if (!fechaAsignacion || !diasDuracion || diasDuracion <= 0) {
    return { estado: "sin_periodo", diasRestantes: null, fechaCambio: null };
  }
  const inicio = new Date(fechaAsignacion);
  if (isNaN(inicio.getTime())) {
    return { estado: "sin_periodo", diasRestantes: null, fechaCambio: null };
  }
  const fechaCambio = new Date(inicio.getTime());
  fechaCambio.setDate(fechaCambio.getDate() + diasDuracion);
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diasRestantes = Math.round((startOfDay(fechaCambio) - startOfDay(hoy)) / 86400000);
  const estado: EstadoRutina =
    diasRestantes < 0 ? "vencida" : diasRestantes <= DIAS_AVISO_RUTINA ? "por_vencer" : "activa";
  return { estado, diasRestantes, fechaCambio };
}

export function formatearFechaCorta(fecha?: string | Date | null): string {
  if (!fecha) return "";
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
}


