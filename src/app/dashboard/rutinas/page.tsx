"use client";
import { useState, useCallback, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAppStore, type WeekDay, type DiaRutina, type Rutina, type EjercicioRutina } from "@/lib/store";
import { useConfirmToast } from "@/components/toast";
import { useCoachOnboarding } from "@/components/coach-onboarding";
import { getCurrentWeekIndex, ejercicioWeekValue, updateWorkoutPlan, esCoachGratuito } from "@/lib/data";
import { supabase } from "@/lib/supabase";
import { IA_GENERACIONES_POR_PERIODO } from "@/lib/experimental";
import { mapearDiasIA } from "@/lib/routine-ai";
import { isHitAllowedForEmail } from "@/lib/routine-hit";

interface EstadoIACliente {
  acceso: boolean;
  configurado?: boolean;
  legado?: boolean;
  motivo?: string;
  total?: number;
  usadas?: number;
  reservadas?: number;
  disponibles?: number;
  periodo_fin?: string | null;
  renovacion?: string | null;
  generaciones_por_periodo?: number;
  consumo?: any;
}

const IA_LOADING_STEPS = [
  "Analizando tu pedido…",
  "Seleccionando ejercicios de tu biblioteca…",
  "Balanceando series, repes y descansos…",
  "Armando los días de la rutina…",
];

/** Idempotency key del request de generación (permite liberar si se pierde la respuesta). */
function nuevaSolicitudId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {}
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function dormir(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/** Tope del request de generación (el servidor corta Gemini a los 30 s por llamada). */
const GENERATE_TIMEOUT_MS = 90_000;

const DIAS_SEMANA: { value: WeekDay; label: string }[] = [
  { value: "lunes", label: "Lunes" },
  { value: "martes", label: "Martes" },
  { value: "miercoles", label: "Miércoles" },
  { value: "jueves", label: "Jueves" },
  { value: "viernes", label: "Viernes" },
  { value: "sabado", label: "Sábado" },
  { value: "domingo", label: "Domingo" },
];

const MUSCLE_GROUPS = [
  "Pecho", "Espalda", "Hombros", "Biceps", "Tríceps",
  "Cuádriceps", "Isquiotibiales", "Glúteos", "Aductores", "Gemelos", "Antebrazos",
  "Abdomen", "Deltoides anterior", "Deltoides lateral", "Deltoides posterior",
  "Funcional", "Crossfit", "Calistenia",
  "Movilidad de cadera", "Movilidad de tobillos", "Movilidad torácica", "Movilidad escapular", "Movilidad de muñecas",
  "Full Body"
];

export default function RutinasPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const alumnoIdParam = searchParams.get("alumnoId");
  const editRutinaId = searchParams.get("editRutinaId");

  const alumnos = useAppStore((s) => s.alumnos);
  const ejercicios = useAppStore((s) => s.ejercicios);
  const asignarRutina = useAppStore((s) => s.asignarRutina);
  const agregarEjercicioPersonalizado = useAppStore((s) => s.agregarEjercicioPersonalizado);
  const rutinas = useAppStore((s) => s.rutinas);
  const unassignedRoutines = useAppStore((s) => s.unassignedRoutines);
  const saveUnassignedRoutine = useAppStore((s) => s.saveUnassignedRoutine);
  const assignUnassignedRoutine = useAppStore((s) => s.assignUnassignedRoutine);
  const unassignRoutine = useAppStore((s) => s.unassignRoutine);
  const deleteUnassignedRoutine = useAppStore((s) => s.deleteUnassignedRoutine);
  const usuarioActual = useAppStore((s) => s.usuarioActual);
  const puedeUsarHit = isHitAllowedForEmail(usuarioActual?.email);
  const premium = useAppStore((s) => s.premium);

  const eliminarRutina = useAppStore((s) => s.eliminarRutina);
  const vikingVoiceDraft = useAppStore((s) => s.vikingVoiceDraft);
  const setVikingVoiceDraft = useAppStore((s) => s.setVikingVoiceDraft);
  const setVikingVoiceHandoff = useAppStore((s) => s.setVikingVoiceHandoff);
  const { confirm, toast, ToastUI } = useConfirmToast();
  const onboarding = useCoachOnboarding();
  const syncCoachData = useAppStore((s) => s.syncCoachData);

  const [syncing, setSyncing] = useState(false);
  const handleSync = async () => {
    setSyncing(true);
    await syncCoachData();
    setSyncing(false);
  };

  const draft = useRef(useAppStore.getState().pageDrafts.rutinas ?? {}).current;

  const [nombre, setNombre] = useState(draft.nombre ?? "");
  const [alumnoIds, setAlumnoIds] = useState<string[]>(draft.alumnoIds ?? (alumnoIdParam ? [alumnoIdParam] : []));
  const [noAssign, setNoAssign] = useState(draft.noAssign ?? false);
  const [dias, setDias] = useState<DiaRutina[]>(draft.dias ?? []);
  const [showBuilder, setShowBuilder] = useState(draft.showBuilder ?? false);
  const [editandoId, setEditandoId] = useState<string | null>(draft.editandoId ?? null);
  const [editandoUnassignedId, setEditandoUnassignedId] = useState<string | null>(null);
  const [expandidoId, setExpandidoId] = useState<string | null>(null);
  const [showAssignPicker, setShowAssignPicker] = useState<string | null>(null);
  const [assignSearch, setAssignSearch] = useState("");
  const [assignDiasDuracion, setAssignDiasDuracion] = useState("");
  const [showAssignAdvanced, setShowAssignAdvanced] = useState(false);
  const [indicacionesSemanales, setIndicacionesSemanales] = useState<string[]>(["", "", "", ""]);
  const [showIndicaciones, setShowIndicaciones] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [diasParaTodos, setDiasParaTodos] = useState("");
  const [diasPorAlumno, setDiasPorAlumno] = useState<Record<string, string>>({});

  const parseDiasDuracion = (v?: string): number | undefined => {
    const n = parseInt(v ?? "", 10);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };

  const nombreAlumno = (id: string) => {
    const a = alumnos.find((al) => al.id === id);
    return a?.apodo || a?.nombre || "";
  };

  const mostrarConfirmacionAsignacion = (nombreRutina: string, idsAlumnos: string[]) => {
    const nombres = idsAlumnos.map(nombreAlumno).filter(Boolean);
    toast("La rutina se asignó correctamente a tu alumno.", "success", {
      title: "Rutina asignada correctamente",
      details: [
        `Rutina: ${nombreRutina}`,
        ...(nombres.length > 0
          ? [`Alumno${nombres.length > 1 ? "s" : ""}: ${nombres.join(", ")}`]
          : []),
      ],
    });
  };

  const aplicarDiasATodos = () => {
    const v = parseDiasDuracion(diasParaTodos);
    if (!v) return;
    const next: Record<string, string> = { ...diasPorAlumno };
    for (const id of alumnoIds) next[id] = String(v);
    setDiasPorAlumno(next);
  };

  const abrirEditor = (rutina: Rutina) => {
    setNombre(rutina.nombre);
    setAlumnoIds([rutina.alumnoId]);
    setDias(rutina.dias.map((d) => ({
      id: d.id,
      nombre: d.nombre,
      diaSemana: d.diaSemana,
      ejercicios: d.ejercicios.map((ej) => {
        const base = { ...ej };
        if (!ej.seriesPorSemana) base.seriesPorSemana = [ej.series, ej.series, ej.series, ej.series];
        if (!ej.repsPorSemana) base.repsPorSemana = [ej.reps, ej.reps, ej.reps, ej.reps];
        if (!ej.descansoPorSemana) base.descansoPorSemana = [ej.descansoSegundos, ej.descansoSegundos, ej.descansoSegundos, ej.descansoSegundos];
        if (!ej.notasPorSemana) base.notasPorSemana = [ej.notas ?? "", "", "", ""];
        return base;
      }),
    })));
    setIndicacionesSemanales(rutina.indicacionesSemanales ?? ["", "", "", ""]);
    setShowAdvanced(false);
    setDiasParaTodos("");
    setDiasPorAlumno({});
    setEditandoId(rutina.id);
    setShowBuilder(true);
  };

  // Exercise search state
  const [searchText, setSearchText] = useState(draft.searchText ?? "");
  const [muscleFilter, setMuscleFilter] = useState(draft.muscleFilter ?? "");
  const [diaActivo, setDiaActivo] = useState<string | null>(draft.diaActivo ?? null);
  const [notasAbiertas, setNotasAbiertas] = useState<Set<string>>(new Set(draft.notasAbiertas ?? []));
  const [semanaActiva, setSemanaActiva] = useState<Record<string, number>>(draft.semanaActiva ?? {});
  // HIT: cuando está seteado, el próximo ejercicio agregado se inserta en este grupo HIT
  const [hitAddTarget, setHitAddTarget] = useState<{ diaId: string; hitGroupId: string } | null>(null);

  const setEjercicioTutorial = useAppStore((s) => s.setEjercicioTutorial);

  // Custom exercise modal
  const [showCustomEj, setShowCustomEj] = useState(draft.showCustomEj ?? false);
  const [customNombre, setCustomNombre] = useState(draft.customNombre ?? "");
  const [customMuscle, setCustomMuscle] = useState(draft.customMuscle ?? "Pecho");
  const [customEquipment, setCustomEquipment] = useState(draft.customEquipment ?? "Bodyweight");
  const [customTutorial, setCustomTutorial] = useState("");

  const filteredEjercicios = ejercicios.filter((e) => {
    const matchName = e.nombre.toLowerCase().includes(searchText.toLowerCase());
    const matchMuscle = !muscleFilter || e.grupoMuscular === muscleFilter;
    return matchName && matchMuscle;
  });

  const agregarDia = () => {
    if (dias.length >= 7) return;
    const disponibles = DIAS_SEMANA.filter((d) => !dias.find((dd) => dd.diaSemana === d.value));
    if (disponibles.length === 0) return;
    setDias([...dias, { id: `d_${Date.now()}`, nombre: `Día ${dias.length + 1}`, diaSemana: disponibles[0].value, ejercicios: [] }]);
    onboarding.track("routine_day_added");
  };

  const agregarEjADia = (diaId: string, ejercicioId: string) => {
    const ej = ejercicios.find((e) => e.id === ejercicioId);
    if (!ej) return;
    setDias(dias.map((d) => {
      if (d.id !== diaId) return d;
      const nuevo = crearEjercicioRutina(ej);
      // Si hay un target HIT activo para este día, insertar dentro del grupo y heredar series/descanso
      if (hitAddTarget && hitAddTarget.diaId === diaId) {
        const groupId = hitAddTarget.hitGroupId;
        const miembros = d.ejercicios.filter((x) => x.hitGroupId === groupId);
        if (miembros.length > 0) {
          const ref = miembros[0];
          nuevo.hitGroupId = groupId;
          nuevo.series = ref.series;
          nuevo.descansoSegundos = ref.descansoSegundos;
          nuevo.seriesPorSemana = [...(ref.seriesPorSemana ?? [ref.series, ref.series, ref.series, ref.series])];
          nuevo.descansoPorSemana = [...(ref.descansoPorSemana ?? [ref.descansoSegundos, ref.descansoSegundos, ref.descansoSegundos, ref.descansoSegundos])];
          // insertar después del último miembro del grupo
          let lastIdx = -1;
          d.ejercicios.forEach((x, i) => { if (x.hitGroupId === groupId) lastIdx = i; });
          const next = [...d.ejercicios];
          next.splice(lastIdx + 1, 0, nuevo);
          return { ...d, ejercicios: next };
        }
      }
      return { ...d, ejercicios: [...d.ejercicios, nuevo] };
    }));
    setDiaActivo(null);
    setSearchText("");
    setHitAddTarget(null);
    onboarding.track("routine_exercise_added");
  };

  const nuevoHitGroupId = () => `hit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const activarHit = (diaId: string, ejercicioId: string) => {
    setDias((prev) => prev.map((d) => {
      if (d.id !== diaId) return d;
      const ej = d.ejercicios.find((x) => x.id === ejercicioId);
      if (!ej || ej.hitGroupId) return d;
      const gid = nuevoHitGroupId();
      return {
        ...d,
        ejercicios: d.ejercicios.map((x) => x.id === ejercicioId ? { ...x, hitGroupId: gid } : x),
      };
    }));
  };

  const desagruparHit = (diaId: string, hitGroupId: string) => {
    setDias((prev) => prev.map((d) => {
      if (d.id !== diaId) return d;
      return { ...d, ejercicios: d.ejercicios.map((x) => x.hitGroupId === hitGroupId ? { ...x, hitGroupId: undefined } : x) };
    }));
    setHitAddTarget((t) => (t?.hitGroupId === hitGroupId ? null : t));
  };

  const quitarDeHit = (diaId: string, ejercicioId: string) => {
    setDias((prev) => prev.map((d) => {
      if (d.id !== diaId) return d;
      const target = d.ejercicios.find((x) => x.id === ejercicioId);
      if (!target?.hitGroupId) return d;
      const gid = target.hitGroupId;
      const next = d.ejercicios.map((x) => x.id === ejercicioId ? { ...x, hitGroupId: undefined } : x);
      // si el grupo queda con <2, disolverlo
      const restantes = next.filter((x) => x.hitGroupId === gid);
      if (restantes.length < 2) {
        return { ...d, ejercicios: next.map((x) => x.hitGroupId === gid ? { ...x, hitGroupId: undefined } : x) };
      }
      return { ...d, ejercicios: next };
    }));
  };

  const moverEjercicio = (diaId: string, ejercicioId: string, dir: -1 | 1) => {
    setDias((prev) => prev.map((d) => {
      if (d.id !== diaId) return d;
      const arr = [...d.ejercicios];
      const idx = arr.findIndex((x) => x.id === ejercicioId);
      const to = idx + dir;
      if (idx < 0 || to < 0 || to >= arr.length) return d;
      const item = arr[idx];
      const target = arr[to];
      // Si ambos pertenecen al mismo HIT, permitir swap interno
      // Si el ejercicio está en un HIT, no permitir salir del bloque (evita romper contigüidad)
      if (item.hitGroupId) {
        if (target.hitGroupId !== item.hitGroupId) return d; // no salir del grupo
      } else {
        // si el destino está dentro de un HIT, no insertar en medio
        if (target.hitGroupId) return d;
      }
      const [moved] = arr.splice(idx, 1);
      arr.splice(to, 0, moved);
      return { ...d, ejercicios: arr };
    }));
  };

  const syncHitGroup = (diaId: string, hitGroupId: string, patch: Partial<EjercicioRutina>) => {
    // Sincroniza series/descanso en todos los miembros del grupo HIT
    setDias((prev) => prev.map((d) => {
      if (d.id !== diaId) return d;
      return {
        ...d,
        ejercicios: d.ejercicios.map((x) => x.hitGroupId === hitGroupId ? { ...x, ...patch } : x),
      };
    }));
  };

  const ejercicioTutoriales = useAppStore((s) => s.ejercicioTutoriales);

  const crearEjercicioRutina = (ej: { id: string; nombre: string; grupoMuscular: string }): EjercicioRutina => {
    const s = 4, r = 10, ds = 120;
    return {
      id: `ej_${Date.now()}`,
      ejercicioId: ej.id,
      ejercicioNombre: ej.nombre,
      grupoMuscular: ej.grupoMuscular,
      series: s, reps: r, descansoSegundos: ds, videoUrl: ejercicioTutoriales[ej.id] ?? "",
      seriesPorSemana: [s, s, s, s],
      repsPorSemana: [r, r, r, r],
      descansoPorSemana: [ds, ds, ds, ds],
      notasPorSemana: ["", "", "", ""],
    };
  };

  const handleCreateCustomExercise = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customNombre.trim()) return;
    const ej = agregarEjercicioPersonalizado({ nombre: customNombre.trim(), grupoMuscular: customMuscle, equipo: customEquipment });
    if (customTutorial.trim()) {
      setEjercicioTutorial(ej.id, customTutorial.trim());
    }
    setCustomNombre("");
    setCustomTutorial("");
    setShowCustomEj(false);
  };

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiInfo, setAiInfo] = useState("");
  const [showAi, setShowAi] = useState(false);
  const [aiLoadingStep, setAiLoadingStep] = useState(0);
  const [micListening, setMicListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const mediaRecRef = useRef<any>(null);
  const chunksRef = useRef<Blob[]>([]);

  const stopStream = (stream: any) => {
    try { stream?.getTracks?.().forEach((t: any) => t.stop()); } catch {}
  };

  const transcribe = async (blob: Blob) => {
    setTranscribing(true);
    setAiError("");
    try {
      const token = await tokenSupabase();
      if (!token) {
        setAiError("Sesión expirada. Volvé a entrar para usar el dictado.");
        return;
      }
      const fd = new FormData();
      fd.append("file", blob, "audio.webm");
      const res = await fetch("/api/transcribe", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAiError(data.error || "No se pudo transcribir el audio.");
        // Si el acceso cambió en caliente, se refleja al instante en el panel.
        if (res.status === 401 || res.status === 403 || res.status === 429) {
          void cargarUsoIA();
        }
        return;
      }
      const text = (data.text ?? "").trim();
      if (text) setAiPrompt((p) => (p ? p + " " : "") + text);
      else setAiError("No se detectó voz. Intentá de nuevo.");
    } catch (e: any) {
      setAiError(e?.message || "Error al transcribir.");
    } finally {
      setTranscribing(false);
    }
  };

  const toggleMic = async () => {
    if (micListening) {
      try { mediaRecRef.current?.stop(); } catch {}
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setAiError("Tu navegador no soporta grabación de micrófono. Escribí el pedido.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t));
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      mr.ondataavailable = (ev: any) => { if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data); };
      mr.onstop = () => {
        stopStream(stream);
        setMicListening(false);
        const chunks = chunksRef.current;
        if (!chunks.length) return;
        const blob = new Blob(chunks, { type: mime || "audio/webm" });
        transcribe(blob);
      };
      mr.onerror = () => {
        stopStream(stream);
        setMicListening(false);
        setAiError("Error al grabar. Intentá de nuevo.");
      };
      mediaRecRef.current = mr;
      mr.start();
      setMicListening(true);
    } catch (err: any) {
      stopStream(null);
      setMicListening(false);
      if (err?.name === "NotAllowedError" || err?.name === "SecurityError") {
        setAiError("No se pudo acceder al micrófono. Verificá los permisos del navegador.");
      } else {
        setAiError("No se pudo iniciar la grabación. Escribí el pedido como alternativa.");
      }
    }
  };

  const esCoach = usuarioActual?.rol === "coach";
  const [iaEstado, setIaEstado] = useState<EstadoIACliente | null>(null);
  const [consumoError, setConsumoError] = useState("");

  const tokenSupabase = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token ?? "";
  };

  const cargarUsoIA = useCallback(async () => {
    if (!usuarioActual?.id) return;
    try {
      const token = await tokenSupabase();
      if (!token) return;
      const res = await fetch("/api/routines/generate/usage", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (res.ok) {
        setIaEstado(await res.json());
        setConsumoError("");
      } else {
        setConsumoError("No se pudo consultar el consumo.");
      }
    } catch {
      setConsumoError("No se pudo consultar el consumo.");
    }
  }, [usuarioActual?.id]);

  useEffect(() => {
    if (!esCoach) {
      setIaEstado(null);
      return;
    }
    void cargarUsoIA();
  }, [esCoach, cargarUsoIA]);

  /** Libera una reserva que no llegó a rutina disponible. Nunca descuenta. */
  const liberarReservaIA = useCallback(
    async (ids: { reservaId?: string; solicitudId?: string }, token: string) => {
      try {
        const res = await fetch("/api/routines/generate/release", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify(ids),
        });
        const data = await res.json().catch(() => ({}));
        if (data?.iaCreditos) {
          setIaEstado((prev) => (prev ? { ...prev, ...data.iaCreditos } : prev));
        }
        return data;
      } catch {
        // Sin red: la reserva vence sola a los 15 minutos sin consumir.
        return null;
      }
    },
    []
  );

  /** Consume la reserva sólo cuando la rutina ya está cargada en el builder. */
  const confirmarReservaIA = useCallback(
    async (reservaId: string, token: string): Promise<boolean> => {
      for (let intento = 0; intento < 3; intento++) {
        try {
          const res = await fetch("/api/routines/generate/confirm", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ reservaId }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.ok === true) {
            if (data?.iaCreditos) {
              setIaEstado((prev) => (prev ? { ...prev, ...data.iaCreditos } : prev));
            }
            return true;
          }
          // La reserva ya no existe/está liberada: no reintentar.
          if (res.status === 409) return false;
        } catch {
          // Error de red: reintentamos.
        }
        if (intento < 2) await dormir(400 * (intento + 1));
      }
      return false;
    },
    []
  );

  useEffect(() => {
    if (!aiLoading) { setAiLoadingStep(0); return; }
    const id = setInterval(() => setAiLoadingStep((s) => (s + 1) % 4), 1800);
    return () => clearInterval(id);
  }, [aiLoading]);

  useEffect(() => {
    if (!vikingVoiceDraft) return;
    const draftVoz = vikingVoiceDraft;
    setVikingVoiceDraft(null);

    const solicitudId = draftVoz.solicitudId;
    const diasValidos = Array.isArray(draftVoz.dias) && draftVoz.dias.length > 0;
    if (!diasValidos) {
      if (solicitudId) {
        setVikingVoiceHandoff({
          solicitudId,
          estado: "error",
          detalle: "La rutina llegó sin días válidos.",
        });
      }
      setAiError(
        "No pude abrir la rutina generada por voz. No se descontó ningún intento."
      );
      return;
    }

    setNombre((prev: string) => (prev.trim() ? prev : draftVoz.nombre));
    setDias(draftVoz.dias);
    setShowBuilder(true);
    setEditandoId(null);
    setEditandoUnassignedId(null);
    setNoAssign(true);
    setAlumnoIds([]);
    setDiasPorAlumno({});
    setDiasParaTodos("");
    setAiError("");
    setAiInfo("Rutina generada por el asistente de voz. Revisala y guardala cuando estés conforme.");
    setShowAi(false);

    // El asistente espera esta señal para confirmar el consumo del intento.
    if (solicitudId) {
      setVikingVoiceHandoff({ solicitudId, estado: "aplicado" });
    }
  }, [vikingVoiceDraft, setVikingVoiceDraft, setVikingVoiceHandoff]);

  const iaAcceso = iaEstado?.acceso === true;
  const iaTotal = iaEstado?.total ?? iaEstado?.generaciones_por_periodo ?? IA_GENERACIONES_POR_PERIODO;
  const iaUsadas = Math.max(0, Number(iaEstado?.usadas ?? 0));
  const iaDisponibles = Math.max(0, Number(iaEstado?.disponibles ?? iaTotal - iaUsadas));
  const iaRenovacion = iaEstado?.renovacion ?? iaEstado?.periodo_fin ?? null;
  const iaSinCreditos = iaAcceso && iaDisponibles <= 0;
  const iaPct = iaTotal > 0 ? Math.min(Math.round((iaUsadas / iaTotal) * 100), 100) : 0;
  const iaRestantePct = 100 - iaPct;
  const fechaRenovacion = iaRenovacion ? new Date(iaRenovacion).toLocaleDateString("es-AR") : null;
  const iaInfoEsExito = aiInfo.startsWith("Rutina generada");

  const generarConIA = async () => {
    if (!aiPrompt.trim() || aiLoading) return;
    setAiLoading(true);
    setAiError("");
    setAiInfo("");
    const solicitudId = nuevaSolicitudId();
    let reservaId = "";

    try {
      const token = await tokenSupabase();
      if (!token) throw new Error("Sesión expirada. Volvé a entrar.");

      let data: any = {};
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), GENERATE_TIMEOUT_MS);
      try {
        const res = await fetch("/api/routines/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            prompt: aiPrompt.trim(),
            ejercicios: ejercicios.map((e) => ({ id: e.id, nombre: e.nombre, grupoMuscular: e.grupoMuscular })),
            solicitudId,
          }),
          signal: controller.signal,
        });
        data = await res.json().catch(() => ({}));
        reservaId = String(data?.reservaId ?? "").trim();
        if (!res.ok) {
          // El servidor ya libera la reserva en sus fallos. No liberamos por
          // nuestra cuenta para no tocar una solicitud que siga en proceso.
          if (data?.iaCreditos) {
            setIaEstado((prev) => ({ ...(prev ?? { acceso: false }), ...data.iaCreditos }));
          }
          setAiError(data.error || "No se pudo generar la rutina.");
          if (Array.isArray(data.noEncontrados) && data.noEncontrados.length) {
            setAiInfo(`No encontrados: ${data.noEncontrados.join(", ")}`);
          }
          return;
        }
      } catch (e: any) {
        // Se perdió la respuesta (red o timeout). El servidor pudo haber
        // reservado: liberamos por la idempotency key para no retener el intento.
        await liberarReservaIA({ reservaId: reservaId || undefined, solicitudId }, token);
        const detalle = String(e?.message ?? "").trim();
        setAiError(
          e?.name === "AbortError"
            ? "La generación tardó demasiado. No se descontó ningún intento."
            : !detalle || /fetch|network|load failed/i.test(detalle)
            ? "No se pudo completar la generación. No se descontó ningún intento."
            : detalle
        );
        return;
      } finally {
        clearTimeout(timeoutId);
      }

      const catalogo = ejercicios.map((e) => ({ id: e.id, nombre: e.nombre, grupoMuscular: e.grupoMuscular }));
      const nuevosDias = mapearDiasIA(data.dias, catalogo, ejercicioTutoriales);

      // Gemini falló: el servidor ya liberó la reserva y devolvió el fallback
      // determinista. Se muestra como respaldo, pero NO se consume el intento.
      if (data?.iaFallida) {
        // Refuerzo idempotente por si la liberación del servidor falló.
        await liberarReservaIA({ solicitudId }, token);
        if (nuevosDias.length > 0) {
          if (!nombre.trim() && typeof data.nombreSugerido === "string" && data.nombreSugerido.trim()) {
            setNombre(data.nombreSugerido.trim());
          }
          setDias(nuevosDias);
          setAiError(`Gemini no pudo generar la rutina (${data.motivoIA ?? "error"}). Se armó una rutina automática: no la cuentes como una prueba de IA.`);
          const avisos: string[] = [];
          if (Array.isArray(data.noEncontrados) && data.noEncontrados.length) avisos.push(`No encontrados en tu biblioteca: ${data.noEncontrados.join(", ")}`);
          if (typeof data.aclaraciones === "string" && data.aclaraciones.trim()) avisos.push(data.aclaraciones.trim());
          setAiInfo(avisos.join(" · "));
          setShowAi(true);
        } else {
          setAiError(`Gemini no pudo generar la rutina (${data.motivoIA ?? "error"}). No se descontó ningún intento. Probá de nuevo.`);
        }
        await cargarUsoIA();
        return;
      }

      if (nuevosDias.length === 0) {
        // No llegó a quedar disponible en el builder: liberar sin consumir.
        await liberarReservaIA({ reservaId: reservaId || undefined, solicitudId }, token);
        setAiError("No se pudo armar la rutina con los ejercicios disponibles. No se descontó ningún intento.");
        return;
      }

      if (!nombre.trim() && typeof data.nombreSugerido === "string" && data.nombreSugerido.trim()) {
        setNombre(data.nombreSugerido.trim());
      }
      setDias(nuevosDias);
      const infos: string[] = ["Rutina generada con Viking IA. Revisá los días y ajustá lo que necesites antes de guardar."];
      if (Array.isArray(data.noEncontrados) && data.noEncontrados.length) infos.push(`No encontrados en tu biblioteca: ${data.noEncontrados.join(", ")}`);
      if (typeof data.aclaraciones === "string" && data.aclaraciones.trim()) infos.push(data.aclaraciones.trim());
      setAiInfo(infos.join(" · "));
      setShowAi(false);

      // La rutina ya está aplicada al builder: recién ahora se consume el intento.
      if (reservaId) {
        const consumido = await confirmarReservaIA(reservaId, token);
        if (!consumido) {
          await liberarReservaIA({ reservaId, solicitudId }, token);
          setAiInfo(
            "La rutina quedó cargada en el creador, pero no se pudo confirmar el descuento del intento. Revisá tu saldo antes de continuar."
          );
        }
      } else {
        // Respuesta de una versión anterior sin reserva: refrescamos el saldo real.
        await cargarUsoIA();
      }
    } catch (e: any) {
      setAiError(e?.message || "Error al generar la rutina.");
    } finally {
      setAiLoading(false);
    }
  };

  const handleSave = async () => {
    if (!nombre.trim() || dias.length === 0) return;
    if (!noAssign && alumnoIds.length === 0) return;
    // Validar grupos HIT: cada grupo debe tener al menos 2 ejercicios
    for (const dia of dias) {
      const counts = new Map<string, number>();
      for (const ej of dia.ejercicios) {
        if (!ej.hitGroupId) continue;
        counts.set(ej.hitGroupId, (counts.get(ej.hitGroupId) ?? 0) + 1);
      }
      const incompleto = [...counts.entries()].find(([, n]) => n < 2);
      if (incompleto) {
        setSaveError(`Hay un grupo HIT incompleto en "${dia.nombre}". Agregá al menos 2 ejercicios o desagrupalo.`);
        return;
      }
    }
    const coachId = useAppStore.getState().usuarioActual?.id ?? "";
    const wi = indicacionesSemanales.some((s) => s.trim()) ? indicacionesSemanales : undefined;
    const stPre = useAppStore.getState();
    if (noAssign && !editandoId && !editandoUnassignedId) stPre.verificarCupoRutinas(1);
    else if (!noAssign && !editandoId && !editandoUnassignedId) stPre.verificarCupoRutinas(alumnoIds.length);
    setSaving(true);
    setSaveError("");
    try {
      if (editandoUnassignedId) {
        deleteUnassignedRoutine(editandoUnassignedId);
        if (noAssign) {
          await saveUnassignedRoutine({ coachId, nombre: nombre.trim(), alumnoId: "", mes: new Date().getMonth() + 1, anio: new Date().getFullYear(), dias, activa: true, indicacionesSemanales: wi });
        } else {
          for (const id of alumnoIds) {
            await asignarRutina({ coachId, nombre: nombre.trim(), alumnoId: id, mes: new Date().getMonth() + 1, anio: new Date().getFullYear(), dias, activa: true, indicacionesSemanales: wi, diasDuracion: parseDiasDuracion(diasPorAlumno[id]) ?? parseDiasDuracion(diasParaTodos) });
          }
          mostrarConfirmacionAsignacion(nombre.trim(), alumnoIds);
        }
        onboarding.track("routine_saved");
        setShowBuilder(false);
        resetForm();
      } else if (noAssign) {
        if (editandoId) {
          deleteUnassignedRoutine(editandoId);
          await eliminarRutina(editandoId);
        }
        await saveUnassignedRoutine({ coachId, nombre: nombre.trim(), alumnoId: "", mes: new Date().getMonth() + 1, anio: new Date().getFullYear(), dias, activa: true, indicacionesSemanales: wi });
        onboarding.track("routine_saved");
        setShowBuilder(false);
        resetForm();
      } else if (editandoId) {
        const oldPlan = rutinas.find((r) => r.id === editandoId);
        const oldStudentId = oldPlan?.alumnoId;
        const storeEjercicios = useAppStore.getState().ejercicios;
        for (const studentId of alumnoIds) {
          if (studentId === oldStudentId) {
            await updateWorkoutPlan(editandoId, nombre.trim(), "", dias as any, storeEjercicios, wi);
            useAppStore.setState((s) => ({
              rutinas: s.rutinas.map((r) =>
                r.id === editandoId ? { ...r, nombre: nombre.trim(), dias, indicacionesSemanales: wi } : r
              ),
            }));
          } else {
            await asignarRutina({ coachId, nombre: nombre.trim(), alumnoId: studentId, mes: new Date().getMonth() + 1, anio: new Date().getFullYear(), dias, activa: true, indicacionesSemanales: wi, diasDuracion: parseDiasDuracion(diasPorAlumno[studentId]) ?? parseDiasDuracion(diasParaTodos) });
          }
        }
        if (oldStudentId && !alumnoIds.includes(oldStudentId)) {
          await eliminarRutina(editandoId);
        }
        const alumnosNuevos = alumnoIds.filter((id) => id !== oldStudentId);
        if (alumnosNuevos.length > 0) mostrarConfirmacionAsignacion(nombre.trim(), alumnosNuevos);
        onboarding.track("routine_saved");
        setShowBuilder(false);
        resetForm();
      } else {
        for (const id of alumnoIds) {
          await asignarRutina({ coachId, nombre: nombre.trim(), alumnoId: id, mes: new Date().getMonth() + 1, anio: new Date().getFullYear(), dias, activa: true, indicacionesSemanales: wi, diasDuracion: parseDiasDuracion(diasPorAlumno[id]) ?? parseDiasDuracion(diasParaTodos) });
        }
        mostrarConfirmacionAsignacion(nombre.trim(), alumnoIds);
        onboarding.track("routine_saved");
        setShowBuilder(false);
        resetForm();
      }
    } catch (e: any) {
      setSaveError(e?.message ?? "Error al guardar la rutina. Revisá la consola.");
      console.error("Error saving routine:", e);
    }
    setSaving(false);
  };

  const muscleGroups = [...new Set(ejercicios.map((e) => e.grupoMuscular))];

  const exportRutinaExcel = useCallback((r: Rutina, alumnosList: typeof alumnos) => {
    if (window.innerWidth < 768) { alert("La funcionalidad para exportar a excel funciona unicamente en computadora"); return; }
    const a = alumnosList.find((al) => al.id === r.alumnoId);
    const ext = /iPad|iPhone|iPod/.test(navigator.userAgent) ? ".xlsx" : ".xls";
    const fileName = `${r.nombre.replace(/[^a-zA-Z0-9_ ]/g, "")}_${a?.nombre?.replace(/[^a-zA-Z0-9_ ]/g, "") ?? "alumno"}${ext}`;
    const th = (label: string, bg = "#1e293b") => `<th style="background:${bg};color:#fff;padding:6px 8px;font-weight:600;border:1px solid #334155;font-size:11px">${label}</th>`;
    const td = (val: string | number, opts = "") => `<td style="padding:4px 6px;border:1px solid #e2e8f0;font-size:11px"${opts}>${val}</td>`;
    const sep = () => `<td style="width:20px;border:0;background:transparent"></td>`;
    const WEEK_LABELS = ["Semana 1", "Semana 2", "Semana 3", "Semana 4"];
    const WEEK_COLORS = ["#1e293b", "#2d1b4e", "#1b3a2e", "#3a1b1b"];

    let html = `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="UTF-8"><!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>${r.nombre}</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--></head><body><table style="border-collapse:collapse;font-family:Arial,sans-serif">`;

    r.dias.forEach((dia) => {
      // Day header row spanning all week groups + separators
      const colSpan = 5 * 4 + 3; // 4 weeks × 5 columns + 3 separators
      html += `<tr><td style="background:#f8fafc;font-weight:700;padding:8px 10px;border:1px solid #e2e8f0;font-size:13px;color:#1e293b" colspan="${colSpan}">${dia.nombre} — ${dia.diaSemana}</td></tr>`;

      // Week title row
      html += `<tr>`;
      for (let w = 0; w < 4; w++) {
        html += `<td style="background:${WEEK_COLORS[w]};color:#fff;padding:6px 8px;font-weight:700;border:1px solid #334155;font-size:12px;text-align:center" colspan="5">${WEEK_LABELS[w]}</td>`;
        if (w < 3) html += sep();
      }
      html += `</tr>`;

      // Week sub-headers
      html += `<tr>`;
      for (let w = 0; w < 4; w++) {
        html += th("Músculo", WEEK_COLORS[w]);
        html += th("Ejercicio", WEEK_COLORS[w]);
        html += th("Video", WEEK_COLORS[w]);
        html += th("Descanso", WEEK_COLORS[w]);
        html += th("Indicaciones", WEEK_COLORS[w]);
        if (w < 3) html += sep();
      }
      html += `</tr>`;

      // Exercise rows
      dia.ejercicios.forEach((ej) => {
        html += `<tr>`;
        for (let w = 0; w < 4; w++) {
          const series = (ej.seriesPorSemana ?? [ej.series, ej.series, ej.series, ej.series])[w];
          const reps = (ej.repsPorSemana ?? [ej.reps, ej.reps, ej.reps, ej.reps])[w];
          const desc = (ej.descansoPorSemana ?? [ej.descansoSegundos, ej.descansoSegundos, ej.descansoSegundos, ej.descansoSegundos])[w];
          const notas = (ej.notasPorSemana ?? ["", "", "", ""])[w];
          html += td(ej.grupoMuscular);
          html += td(`${ej.ejercicioNombre} ${series}×${reps}`);
          html += td(ej.videoUrl ? `<a href="${ej.videoUrl}" target="_blank">${ej.videoUrl}</a>` : "");
          html += td(`${desc}s`);
          html += td(notas || "");
          if (w < 3) html += sep();
        }
        html += `</tr>`;
      });

      html += `<tr><td style="height:6px;border:0" colspan="${colSpan}"></td></tr>`;
    });

    html += `</table></body></html>`;
    const blob = new Blob([html], { type: "application/vnd.ms-excel" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, []);

  const resetForm = useCallback(() => {
    setNombre("");
    setAlumnoIds(alumnoIdParam ? [alumnoIdParam] : []);
    setNoAssign(false);
    setDias([]);
    setEditandoId(null);
    setEditandoUnassignedId(null);
    setIndicacionesSemanales(["", "", "", ""]);
    setSearchText("");
    setMuscleFilter("");
    setDiaActivo(null);
    setNotasAbiertas(new Set());
    setSemanaActiva({});
    setShowCustomEj(false);
    setCustomNombre("");
    setCustomMuscle("Pecho");
    setCustomEquipment("Bodyweight");
    setAlumnoSearch("");
    setShowAssignPicker(null);
    setAssignSearch("");
    setShowAdvanced(false);
    setDiasParaTodos("");
    setDiasPorAlumno({});
    setAiPrompt("");
    setAiError("");
    setAiInfo("");
    setShowAi(false);
    useAppStore.getState().setPageDraft("rutinas", {});
  }, [alumnoIdParam]);
  const [alumnoSearch, setAlumnoSearch] = useState("");
  const [busquedaAlumno, setBusquedaAlumno] = useState("");

  // Auto-open editor when coming from alumno detail page
  useEffect(() => {
    if (!editRutinaId) return;
    const rutina = rutinas.find((r) => r.id === editRutinaId);
    if (rutina) abrirEditor(rutina);
  }, [editRutinaId]);

  // Reanudar la guía abre el editor real con el borrador que el coach dejó.
  useEffect(() => {
    if (searchParams.get("onboardingResume") !== "1" || editRutinaId || showBuilder) return;
    setShowBuilder(true);
    router.replace("/dashboard/rutinas");
  }, [searchParams, editRutinaId, showBuilder, router]);

  // Durante el onboarding la primera rutina se guarda como borrador: el coach
  // todavía no tiene por qué elegir alumnos para completar el recorrido.
  useEffect(() => {
    if (!showBuilder || editandoId || editandoUnassignedId) return;
    if (onboarding.state?.status === "in_progress" && onboarding.state.phase === "tour") {
      setNoAssign(true);
    }
  }, [showBuilder, editandoId, editandoUnassignedId, onboarding.state?.status, onboarding.state?.phase]);

  // Save draft when modal closes (cancel or save), not on every keystroke
  useEffect(() => {
    if (!showBuilder) {
      useAppStore.getState().setPageDraft("rutinas", {});
    }
  }, [showBuilder]);
  const rutinasFiltradas = busquedaAlumno
    ? rutinas.filter((r) => {
        const a = alumnos.find((al) => al.id === r.alumnoId);
        return a?.nombre.toLowerCase().includes(busquedaAlumno.toLowerCase());
      })
    : rutinas;

  return (
    <>
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-8 overflow-x-hidden">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-extrabold text-white tracking-tight">Rutinas</h1>
          <p className="text-white/40 mt-1">Creá y asigná rutinas de entrenamiento a tus alumnos.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={handleSync} disabled={syncing} className="btn-ghost text-sm !px-2" title="Sincronizar datos">
            <span className={`inline-block ${syncing ? "animate-spin" : ""}`}>⟳</span>
          </button>
          <button onClick={() => {
            const st = useAppStore.getState();
            const premiumActivo = st.premium && new Date(st.premium.premiumExpiresAt) > new Date();
            if (st.usuarioActual?.rol === "coach" && !esCoachGratuito(st.usuarioActual?.email) && !premiumActivo) {
              const totalRutinas = st.rutinas.length + st.unassignedRoutines.length;
              if (totalRutinas >= 3) {
                st.abrirUpgrade("routines", "Llegaste al límite de 3 rutinas de tu cuenta de prueba. Suscribite a un plan para crear más.");
                return;
              }
            }
            onboarding.track("routine_builder_opened");
            resetForm(); setShowBuilder(true);
          }} className="btn-primary" data-onboarding="new-routine">+ Nueva Rutina</button>
        </div>
      </div>

      <input className="input max-w-md" placeholder="Buscar alumno..." value={busquedaAlumno} onChange={(e) => setBusquedaAlumno(e.target.value)} />

      {/* Unassigned Routines */}
      {unassignedRoutines.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-white">Rutinas Guardadas (sin asignar)</h2>
          <div className="grid gap-3">
            {unassignedRoutines.map((r) => (
              <div key={r.id} className="card-hover" onClick={() => setExpandidoId(expandidoId === r.id ? null : r.id)}>
                <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                  <h3 className="text-white font-semibold truncate min-w-0">{r.nombre}</h3>
                  <div className="flex items-center gap-1.5 justify-end" onClick={(e) => e.stopPropagation()}>
                    <button onClick={(e) => { e.stopPropagation(); exportRutinaExcel(r, alumnos); }} className="btn-ghost text-[10px] !px-1.5 !py-1"><img src="/excel.png" alt="Excel" className="w-3.5 h-3.5 inline-block align-middle" /></button>
                    <button onClick={() => { resetForm(); setNombre(r.nombre); setDias(r.dias); setIndicacionesSemanales(r.indicacionesSemanales ?? ["", "", "", ""]); setEditandoUnassignedId(r.id); setNoAssign(true); setShowBuilder(true); }} className="btn-ghost text-[10px] !px-1.5 !py-1">Editar</button>
                    <button onClick={() => setShowAssignPicker(showAssignPicker === r.id ? null : r.id)} className="text-[10px] font-semibold bg-accent text-bg-primary px-2 py-1 rounded-lg hover:brightness-110 transition-all whitespace-nowrap">Asignar</button>
                    <button onClick={async () => { if (await confirm("¿Eliminar esta rutina guardada?")) deleteUnassignedRoutine(r.id); }} className="btn-danger text-[10px] !px-1.5 !py-1">✕</button>
                  </div>
                  <p className="text-sm text-white/40 truncate col-span-2">{r.dias.length} días · {r.dias.reduce((s, d) => s + d.ejercicios.length, 0)} ejercicios</p>
                </div>
                {expandidoId === r.id && (
                  <div className="mt-4 space-y-3 border-t border-white/[0.06] pt-4">
                    {r.dias.map((dia) => (
                      <div key={dia.id}>
                        <p className="text-xs font-semibold text-accent uppercase tracking-wider mb-2">{dia.nombre} · {dia.diaSemana}</p>
                        <div className="space-y-1.5">
                          {dia.ejercicios.map((ej) => (
                            <div key={ej.id} className="flex items-center justify-between text-sm bg-white/[0.03] rounded-lg px-3 py-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-white/30 font-mono">{ej.grupoMuscular.slice(0, 3).toUpperCase()}</span>
                                <span className="text-white/80">{ej.ejercicioNombre}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-white/40 text-xs">{ej.series}×{ej.reps} · {ej.descansoSegundos}s</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Assign Student Modal */}
      {showAssignPicker && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={() => setShowAssignPicker(null)}>
          <div className="card w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white/70 uppercase tracking-wider">Asignar rutina</h3>
              <button onClick={() => setShowAssignPicker(null)} className="text-white/40 hover:text-white text-lg">✕</button>
            </div>
            <button type="button" onClick={() => setShowAssignAdvanced((v) => !v)}
              className="btn-ghost text-sm w-full border border-dashed border-white/[0.1] py-2 rounded-lg mb-3">
              {showAssignAdvanced ? "Ocultar configuración avanzada" : "⚙️ Configuración avanzada"}
            </button>
            {showAssignAdvanced && (
              <div className="mb-3 glass rounded-xl border border-white/[0.06] p-3">
                <label className="label block mb-1.5">Días de rutina (fecha límite)</label>
                <input type="number" min={1} className="input" placeholder="Ej: 30"
                  value={assignDiasDuracion} onChange={(e) => setAssignDiasDuracion(e.target.value)} />
                <p className="text-[11px] text-white/30 mt-2">Opcional. Si lo dejás vacío, la rutina no vence. El aviso al coach aparece 7 días antes del cambio.</p>
              </div>
            )}
            <input className="input mb-3" placeholder="Buscar alumno..." value={assignSearch} onChange={(e) => setAssignSearch(e.target.value)} autoFocus />
            <div className="max-h-60 overflow-y-auto space-y-1">
              {alumnos.filter((a) => a.nombre.toLowerCase().includes(assignSearch.toLowerCase())).length === 0 && (
                <p className="text-sm text-white/30 text-center py-4">No hay alumnos</p>
              )}
              {alumnos.filter((a) => a.nombre.toLowerCase().includes(assignSearch.toLowerCase())).map((a) => (
                <button key={a.id} onClick={async () => {
                  const rutina = unassignedRoutines.find((r) => r.id === showAssignPicker);
                  await assignUnassignedRoutine(showAssignPicker, a.id, parseDiasDuracion(assignDiasDuracion));
                  if (rutina) mostrarConfirmacionAsignacion(rutina.nombre, [a.id]);
                  setShowAssignPicker(null); setAssignSearch(""); setAssignDiasDuracion(""); setShowAssignAdvanced(false);
                }}
                  className="w-full text-left px-3 py-2.5 text-sm text-white/80 hover:bg-white/[0.06] rounded-lg transition-colors">
                  {a.nombre}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {rutinasFiltradas.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-white">Rutinas Asignadas</h2>
          <div className="grid gap-3">
            {rutinasFiltradas.map((r) => {
              const a = alumnos.find((al) => al.id === r.alumnoId);
              return (
                <div key={r.id} className="card-hover" onClick={() => setExpandidoId(expandidoId === r.id ? null : r.id)}>
                  <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                    <h3 className="text-white font-semibold truncate min-w-0">{r.nombre}</h3>
                    <div className="flex items-center gap-1.5 justify-end" onClick={(e) => e.stopPropagation()}>
                      <button onClick={(e) => { e.stopPropagation(); exportRutinaExcel(r, alumnos); }} className="btn-ghost text-[10px] !px-1.5 !py-1"><img src="/excel.png" alt="Excel" className="w-3.5 h-3.5 inline-block align-middle" /></button>
                      <button onClick={() => abrirEditor(r)} className="btn-ghost text-[10px] !px-1.5 !py-1">Editar</button>
                      <button onClick={async () => { if (await confirm("¿Desasignar esta rutina?")) unassignRoutine(r.id); }} className="text-[10px] font-semibold bg-red-500/90 text-white px-2 py-1 rounded-lg hover:brightness-110 transition-all whitespace-nowrap">Desasignar</button>
                      <button onClick={async () => { if (await confirm("¿Eliminar esta rutina?")) eliminarRutina(r.id); }} className="btn-danger text-[10px] !px-1.5 !py-1">✕</button>
                    </div>
                    <p className="text-sm text-white/40 truncate col-span-2">Para {(a?.apodo || a?.nombre) ?? "?"} · {r.dias.length} días · {r.dias.reduce((s, d) => s + d.ejercicios.length, 0)} ejercicios</p>
                  </div>
                  {expandidoId === r.id && (
                    <div className="mt-4 space-y-3 border-t border-white/[0.06] pt-4">
                      {(() => { const wi = getCurrentWeekIndex(r.creadoEn); return (
                      <>
                        <p className="text-xs text-white/30 text-center">Semana {wi + 1}/4</p>
                        {r.dias.map((dia) => (
                        <div key={dia.id}>
                          <p className="text-xs font-semibold text-accent uppercase tracking-wider mb-2">{dia.nombre} · {dia.diaSemana}</p>
                          <div className="space-y-1.5">
                            {dia.ejercicios.map((ej) => {
                              const s = ejercicioWeekValue(ej, "series", ej.series, wi);
                              const r = ejercicioWeekValue(ej, "reps", ej.reps, wi);
                              const d = ejercicioWeekValue(ej, "descanso", ej.descansoSegundos, wi);
                              return (
                              <div key={ej.id} className="flex items-center justify-between text-sm bg-white/[0.03] rounded-lg px-3 py-2">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs text-white/30 font-mono">{ej.grupoMuscular.slice(0, 3).toUpperCase()}</span>
                                  <span className="text-white/80">{ej.ejercicioNombre}</span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-white/40 text-xs">{s}×{r} · {d}s</span>
                                  {ej.videoUrl && <a href={ej.videoUrl} target="_blank" rel="noopener noreferrer" className="bg-accent/10 text-accent font-medium rounded-lg px-2 py-1 text-[10px] hover:bg-accent/20 transition-all border border-accent/20">Tutorial</a>}
                                </div>
                              </div>
                              );
                            })}
                          </div>
                        </div>
                        ))}
                      </>); })()}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {rutinas.length === 0 && !showBuilder && (
        <div className="card text-center py-12">
          <p className="text-white/30">Aún no hay rutinas. Creá la primera.</p>
        </div>
      )}
      {busquedaAlumno && rutinasFiltradas.length === 0 && rutinas.length > 0 && (
        <div className="card text-center py-12">
          <p className="text-white/30">No hay rutinas para &quot;{busquedaAlumno}&quot;</p>
        </div>
      )}

      {/* Builder Modal */}
      {showBuilder && (
        <div className="fixed inset-0 bg-black/70 flex items-start justify-center z-50 p-4 pt-6 overflow-y-auto" onClick={() => { setShowBuilder(false); resetForm(); }}>
          <div className="card w-full max-w-5xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-bold text-white">{editandoId || editandoUnassignedId ? "Editar Rutina" : "Nueva Rutina"}</h2>
              <button onClick={() => { setShowBuilder(false); resetForm(); }} className="text-white/40 hover:text-white text-lg">✕</button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              <div>
                <label className="label block mb-1.5">Nombre de la rutina</label>
                <input className="input" placeholder="Ej: Push Pull Legs" value={nombre} data-onboarding="routine-name" onChange={(e) => setNombre(e.target.value)} />
              </div>
              <div>
                <label className="label block mb-1.5">Alumnos (seleccioná uno o más)</label>
                <input className="input mb-2 text-sm" placeholder="Buscar alumno..." value={alumnoSearch} onChange={(e) => setAlumnoSearch(e.target.value)} />
                <div className="max-h-40 overflow-y-auto space-y-1 p-2 glass rounded-xl border border-white/[0.06]">
                  {alumnos.filter((a) => a.nombre.toLowerCase().includes(alumnoSearch.toLowerCase())).map((a) => (
                    <label key={a.id} className="flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-white/[0.06] cursor-pointer text-sm">
                      <input type="checkbox" checked={alumnoIds.includes(a.id)} onChange={() => setAlumnoIds(alumnoIds.includes(a.id) ? alumnoIds.filter((id) => id !== a.id) : [...alumnoIds, a.id])} className="accent-accent" />
                      <span className="text-white/80">{a.apodo || a.nombre}</span>
                    </label>
                  ))}
                </div>
                <label className="flex items-center gap-2 mt-2 px-1">
                  <input type="checkbox" checked={noAssign} onChange={(e) => { setNoAssign(e.target.checked); if (e.target.checked) setAlumnoIds([]); }} className="accent-accent" />
                  <span className="text-sm text-white/60">No asignar por ahora (guardar como borrador)</span>
                </label>
              </div>
            </div>

            {!noAssign && !editandoId && alumnoIds.length > 0 && (
              <div className="mb-6">
                <button type="button" onClick={() => setShowAdvanced((v) => !v)}
                  className="btn-ghost text-sm w-full border border-dashed border-white/[0.1] py-2 rounded-lg">
                  {showAdvanced ? "Ocultar configuración avanzada" : "⚙️ Configuración avanzada"}
                </button>
                {showAdvanced && (
                  <div className="mt-3 glass rounded-xl border border-white/[0.06] p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                      <div className="flex-1">
                        <label className="label block mb-1.5">Días de rutina para todos</label>
                        <input type="number" min={1} className="input" placeholder="Ej: 30"
                          value={diasParaTodos} onChange={(e) => setDiasParaTodos(e.target.value)} />
                      </div>
                      <button type="button" onClick={aplicarDiasATodos} disabled={!parseDiasDuracion(diasParaTodos)}
                        className="btn-secondary">Aplicar a todos</button>
                    </div>
                    <div className="space-y-2">
                      {alumnoIds.map((id) => {
                        const a = alumnos.find((al) => al.id === id);
                        return (
                          <div key={id} className="flex items-center gap-2">
                            <span className="flex-1 text-sm text-white/70 truncate">{a?.apodo || a?.nombre || id}</span>
                            <input type="number" min={1} className="input !w-28" placeholder="Sin período"
                              value={diasPorAlumno[id] ?? ""}
                              onChange={(e) => setDiasPorAlumno({ ...diasPorAlumno, [id]: e.target.value })} />
                            <span className="text-[10px] text-white/30 w-8">días</span>
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-white/30">Opcional. Si lo dejás vacío, la rutina no vence. El aviso al coach aparece 7 días antes del cambio.</p>
                  </div>
                )}
              </div>
            )}

            {esCoach && iaEstado && !iaAcceso && (
              <div className="mb-6 relative overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-br from-white/[0.05] via-white/[0.02] to-transparent p-5 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="absolute -top-16 -right-10 h-40 w-40 rounded-full bg-accent/10 blur-3xl pointer-events-none" />
                <div className="relative flex items-start gap-3 flex-1 min-w-0">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-accent">
                    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1" />
                      <circle cx="12" cy="12" r="3.2" />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">Rutinas con Viking IA</p>
                    <p className="text-[11px] leading-relaxed text-white/45 mt-1">
                      {iaEstado.motivo === "desactivado"
                        ? "Tu acceso a Viking IA está desactivado. Podés habilitarlo desde planes para volver a generar rutinas con IA."
                        : `Generá rutinas completas en segundos. Incluye ${IA_GENERACIONES_POR_PERIODO} generaciones por período y se renueva cada 30 días.`}
                    </p>
                  </div>
                </div>
                <Link href="/dashboard/planes-premium" className="btn-secondary relative text-xs shrink-0 text-center">
                  Sumar Viking IA
                </Link>
              </div>
            )}

            {esCoach && iaEstado && iaAcceso && (
              <div className="mb-6 relative overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.05] to-white/[0.015]">
                <div className="pointer-events-none absolute -top-24 right-0 h-56 w-56 rounded-full bg-accent/[0.12] blur-[70px]" />
                <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/40 to-transparent" />

                <div className="relative p-4 sm:p-5">
                  <div className="flex items-start gap-3">
                    <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/[0.08] text-accent animate-ia-float">
                      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1" />
                        <circle cx="12" cy="12" r="3.2" />
                      </svg>
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold tracking-tight text-white">Viking IA</h3>
                        <span className={`badge ${iaSinCreditos ? "bg-red-500/10 text-red-400" : "bg-accent/10 text-accent"}`}>
                          {iaSinCreditos ? "Sin usos" : iaEstado.legado ? "Prueba" : "Activo"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-white/45">
                        Describí lo que necesitás y armamos la rutina con tus ejercicios. Podés editarla antes de guardar.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAi((v) => !v)}
                      disabled={iaSinCreditos}
                      className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-white/70 transition-all hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {showAi ? "Cerrar" : "Abrir"}
                      <svg className={`h-3.5 w-3.5 transition-transform duration-200 ${showAi ? "rotate-180" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M6 9l6 6 6-6" />
                      </svg>
                    </button>
                  </div>

                  <div className="mt-4 rounded-xl border border-white/[0.06] bg-black/20 p-3.5">
                    <div className="flex items-end justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-white/35">Generaciones disponibles</p>
                        <p className="mt-1 flex items-baseline gap-1.5">
                          <span className={`text-2xl font-semibold leading-none tabular-nums ${iaSinCreditos ? "text-red-400" : "text-white"}`}>{iaDisponibles}</span>
                          <span className="text-xs text-white/35">de {iaTotal} en este período</span>
                        </p>
                      </div>
                      <span className="flex items-center gap-1.5 rounded-full border border-white/[0.06] bg-white/[0.03] px-2.5 py-1 text-[10px] text-white/40">
                        <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="3" y="4" width="18" height="18" rx="2" />
                          <path d="M16 2v4M8 2v4M3 10h18" />
                        </svg>
                        {fechaRenovacion ? `Renueva ${fechaRenovacion}` : "Renovación automática"}
                      </span>
                    </div>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${iaSinCreditos ? "bg-red-400/80" : "bg-gradient-to-r from-accent-dark via-accent to-accent-light"}`}
                        style={{ width: `${Math.max(iaSinCreditos ? 0 : iaRestantePct, 2)}%` }}
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[10px]">
                      <span className="text-white/35">{iaUsadas} de {iaTotal} usadas</span>
                      <span className="text-white/30">{iaSinCreditos ? "Se renuevan al cumplirse el período" : "20 usos cada 30 días"}</span>
                    </div>
                  </div>

                  {iaSinCreditos && (
                    <div className="mt-3 flex flex-col gap-2 rounded-xl border border-red-500/20 bg-red-500/[0.06] p-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-[11px] leading-relaxed text-red-300/80">
                        Usaste todas las generaciones de este período. Podés sumar otro adicional para seguir usando Viking IA.
                      </p>
                      <Link href="/dashboard/planes-premium" className="btn-secondary shrink-0 text-center text-xs">
                        Ver planes
                      </Link>
                    </div>
                  )}

                  {showAi && !iaSinCreditos && (
                    <div className="mt-4 space-y-3 animate-fade-in">
                      <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <label htmlFor="ia-prompt" className="text-[11px] font-medium text-white/60">Tu pedido</label>
                          <span className="text-[10px] text-white/25">{aiPrompt.trim() ? `${aiPrompt.trim().length} caracteres` : "Escribí o dictá"}</span>
                        </div>
                        <div className="relative rounded-xl border border-white/[0.08] bg-white/[0.04] transition-colors focus-within:border-accent/50 focus-within:bg-accent/[0.02]">
                          <textarea
                            id="ia-prompt"
                            className="w-full resize-none bg-transparent px-4 pt-3.5 pb-12 text-sm leading-relaxed text-white placeholder:text-white/25 focus:outline-none disabled:opacity-60"
                            rows={4}
                            disabled={aiLoading}
                            placeholder={'Ej: "Rutina de espalda y bíceps para 4 días" o "lunes pecho y tríceps, martes espalda y bíceps"'}
                            value={aiPrompt}
                            onChange={(e) => { setAiPrompt(e.target.value); setAiError(""); }}
                          />
                          <div className="absolute inset-x-2.5 bottom-2.5 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={toggleMic}
                                disabled={transcribing || aiLoading}
                                className={`flex items-center justify-center w-8 h-8 rounded-lg transition-all ${micListening ? "bg-red-500/20 text-red-400 border border-red-500/40 animate-pulse" : "bg-white/[0.06] text-white/50 hover:text-white/80 border border-white/[0.08]"} ${transcribing || aiLoading ? "opacity-50" : ""}`}
                                title={micListening ? "Grabando... tocá para terminar" : "Dictar por voz"}
                              >
                                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
                                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                                  <line x1="12" y1="19" x2="12" y2="22" />
                                  <line x1="8" y1="22" x2="16" y2="22" />
                                </svg>
                              </button>
                              <span className="text-[10px] text-white/30">
                                {micListening ? "Grabando… tocá para terminar" : transcribing ? "Transcribiendo…" : "Dictar por voz"}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                        <button
                          type="button"
                          onClick={generarConIA}
                          disabled={aiLoading || !aiPrompt.trim()}
                          className="btn-primary inline-flex w-full items-center justify-center gap-2 text-sm sm:w-auto"
                        >
                          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1" />
                            <circle cx="12" cy="12" r="3.2" />
                          </svg>
                          {aiLoading ? "Generando…" : "Generar rutina"}
                        </button>
                        <p className="flex-1 text-[11px] leading-relaxed text-white/30">
                          Usa solo ejercicios de tu biblioteca y consume 1 generación.
                        </p>
                      </div>
                    </div>
                  )}

                  {aiLoading && (
                    <div className="mt-3 animate-fade-in rounded-xl border border-accent/20 bg-accent/[0.04] p-4">
                      <div className="flex items-center gap-3">
                        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-accent/30 bg-accent/10 text-accent">
                          <span className="absolute inset-0 rounded-full border border-accent/40 animate-ia-ping" />
                          <svg className="h-4 w-4 animate-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1" />
                            <circle cx="12" cy="12" r="3.2" />
                          </svg>
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-white">Generando tu rutina</p>
                          <p className="text-[11px] text-white/45">{IA_LOADING_STEPS[aiLoadingStep % IA_LOADING_STEPS.length]}</p>
                        </div>
                      </div>
                      <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/[0.08]">
                        <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-accent to-transparent animate-ia-scan" />
                      </div>
                    </div>
                  )}

                  {aiError && (
                    <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-red-500/20 bg-red-500/[0.06] p-3 animate-fade-in">
                      <svg className="mt-0.5 h-4 w-4 shrink-0 text-red-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 8v5M12 16.5v.01" />
                      </svg>
                      <p className="text-xs leading-relaxed text-red-300/90">{aiError}</p>
                    </div>
                  )}
                  {aiInfo && (
                    <div className={`mt-3 flex items-start gap-2.5 rounded-xl p-3 animate-fade-in ${iaInfoEsExito ? "border border-accent/20 bg-accent/[0.05]" : "border border-amber-400/15 bg-amber-400/[0.05]"}`}>
                      <svg className={`mt-0.5 h-4 w-4 shrink-0 ${iaInfoEsExito ? "text-accent" : "text-amber-300/80"}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        {iaInfoEsExito ? <><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></> : <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.01" /></>}
                      </svg>
                      <p className={`text-xs leading-relaxed ${iaInfoEsExito ? "text-accent/85" : "text-amber-200/75"}`}>{aiInfo}</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {esCoach && iaEstado?.consumo?.totales && (
              <details className="mb-6 glass rounded-lg border border-white/[0.06] px-4 py-2 text-[11px] text-white/40">
                <summary className="cursor-pointer select-none">Consumo de IA (estimado)</summary>
                {consumoError ? (
                  <p className="mt-2 text-red-400">{consumoError}</p>
                ) : (
                  <div className="mt-2 space-y-1">
                    <p>
                      {iaEstado.consumo.totales.generaciones} generaciones · {iaEstado.consumo.totales.llamadas ?? (iaEstado.consumo.usos ?? []).length} llamadas ·{" "}
                      {iaEstado.consumo.totales.exitosas} exitosas · {iaEstado.consumo.totales.fallidas} fallidas
                    </p>
                    <p>
                      Tokens: {iaEstado.consumo.totales.inputTokens} entrada / {iaEstado.consumo.totales.outputTokens} salida /{" "}
                      {iaEstado.consumo.totales.totalTokens} total
                    </p>
                    <p>
                      USD estimado: {Number(iaEstado.consumo.totales.costoInputUsd).toFixed(6)} entrada +{" "}
                      {Number(iaEstado.consumo.totales.costoOutputUsd).toFixed(6)} salida ={" "}
                      <span className="text-white/70">${Number(iaEstado.consumo.totales.costoTotalUsd).toFixed(6)}</span>
                    </p>
                    {(iaEstado.consumo.usos ?? []).map((u: any) => (
                      <p key={u.id} className="text-white/30">
                        {new Date(u.fecha).toLocaleString()} · {u.modelo} · {u.tipo ?? "llamada"} · {u.inputTokens}/{u.outputTokens} tokens ·{" "}
                        {u.estado === "exitosa" ? "OK" : `fallida (${u.motivo ?? "error"})`} · ${Number(u.costoTotalUsd).toFixed(6)}
                      </p>
                    ))}
                    <p className="text-white/25">Estimación por tarifas publicadas; no es el importe facturado por Google.</p>
                  </div>
                )}
              </details>
            )}

            <div className="space-y-4 mb-6">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white/70 uppercase tracking-wider">Días</h3>
                <button onClick={agregarDia} disabled={dias.length >= 7} className="btn-ghost text-sm" data-onboarding="add-day">+ Agregar Día</button>
              </div>

              {dias.length === 0 && (
                <div className="card text-center py-10">
                  <p className="text-white/30">Hacé clic en &quot;+ Agregar Día&quot; para empezar</p>
                </div>
              )}

              {dias.map((dia) => (
                <div key={dia.id} className="glass rounded-xl border border-white/[0.06] overflow-hidden">
                  <div className="flex items-center gap-3 p-4 border-b border-white/[0.06] bg-white/[0.02]">
                    <select className="input w-36 text-sm" value={dia.diaSemana} onChange={(e) => setDias(dias.map((d) => d.id === dia.id ? { ...d, diaSemana: e.target.value as WeekDay } : d))}>
                      {DIAS_SEMANA.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                    </select>
                    <input className="input flex-1 text-sm" placeholder="Ej: Push" value={dia.nombre} onChange={(e) => setDias(dias.map((d) => d.id === dia.id ? { ...d, nombre: e.target.value } : d))} />
                    <button onClick={() => setDias(dias.filter((d) => d.id !== dia.id))} className="text-white/20 hover:text-red-400 text-xs p-1">✕</button>
                  </div>

                  <div className="p-4">
                    {/* Ejercicios agregados */}
                    <div className="space-y-2 mb-3">
                      {dia.ejercicios.map((ej, ejIdx) => {
                        const sw = semanaActiva[ej.id] ?? 0;
                        const setSw = (w: number) => setSemanaActiva({ ...semanaActiva, [ej.id]: w });
                        const enHit = !!ej.hitGroupId;
                        const hitMembers = enHit ? dia.ejercicios.filter((x) => x.hitGroupId === ej.hitGroupId) : [];
                        const hitIndex = enHit ? hitMembers.findIndex((x) => x.id === ej.id) : -1;
                        const isHitFirst = enHit && hitIndex === 0;
                        const isHitLast = enHit && hitIndex === hitMembers.length - 1;
                        const hitInvalido = enHit && hitMembers.length < 2;
                        const upd = (partial: Record<string, any>) => setDias(dias.map((d) => {
                          if (d.id !== dia.id) return d;
                          return { ...d, ejercicios: d.ejercicios.map((ex) => {
                            if (ex.id !== ej.id) return ex;
                            return { ...ex, ...partial };
                          }) };
                        }));
                        const updWeek = (field: string, arrKey: string, val: number | string) => {
                          const arr = [...((ej as any)[arrKey] ?? [4, 4, 4, 4])];
                          arr[sw] = val;
                          const patch: any = { [field]: val, [arrKey]: arr };
                          // En HIT, series y descanso se sincronizan en todo el grupo (reps quedan individuales)
                          if (enHit && (field === "series" || field === "descansoSegundos")) {
                            syncHitGroup(dia.id, ej.hitGroupId!, patch);
                            return;
                          }
                          upd(patch);
                        };
                        return (
                        <div key={ej.id} className={`flex flex-col gap-2 rounded-lg px-3 py-2 border ${enHit ? "bg-accent/[0.04] border-accent/25" : "bg-white/[0.04] border-white/[0.05]"} ${enHit && !isHitFirst ? "-mt-1 rounded-t-none border-t-0" : ""} ${enHit && !isHitLast ? "rounded-b-none" : ""}`}>
                          {isHitFirst && (
                            <div className="flex items-center justify-between gap-2 pb-1 border-b border-accent/15">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/25">HIT</span>
                                <span className="text-[10px] text-white/40">{hitMembers.length} ejercicios · sin descanso entre ellos</span>
                                {hitInvalido && <span className="text-[10px] text-amber-400">Agregá otro ejercicio</span>}
                              </div>
                              {puedeUsarHit && (
                                <div className="flex items-center gap-2">
                                  <button type="button" onClick={() => { setHitAddTarget({ diaId: dia.id, hitGroupId: ej.hitGroupId! }); setDiaActivo(dia.id); }}
                                    className="text-[10px] text-accent hover:text-accent/80 font-medium">+ Ejercicio</button>
                                  <button type="button" onClick={() => desagruparHit(dia.id, ej.hitGroupId!)}
                                    className="text-[10px] text-white/35 hover:text-red-400">Desagrupar</button>
                                </div>
                              )}
                            </div>
                          )}
                          <div className="flex flex-col sm:flex-row sm:items-start gap-2">
                          <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                {enHit && <span className="text-[9px] font-semibold text-accent/80 bg-accent/10 px-1.5 py-0.5 rounded">HIT {hitIndex + 1}</span>}
                                <p className="text-sm font-medium text-white truncate">{ej.ejercicioNombre}</p>
                              </div>
                              <p className="text-[10px] text-white/30">{ej.grupoMuscular}</p>
                            </div>
                            <div className="flex gap-1 mt-1.5 sm:mt-0">
                              {[0, 1, 2, 3].map((w) => (
                                <button key={w} type="button" onClick={() => setSw(w)}
                                  className={`text-[10px] px-2 py-0.5 rounded transition-all ${sw === w ? "bg-accent text-bg-primary font-semibold" : "bg-white/[0.06] text-white/40 hover:text-white/70"}`}>
                                  Sem {w + 1}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="flex flex-col gap-1.5" data-onboarding="exercise-settings">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <input type="text" inputMode="numeric" className="input !w-12 !text-center !text-xs !py-1.5"
                                value={(ej.seriesPorSemana ?? [ej.series, ej.series, ej.series, ej.series])[sw]}
                                onChange={(e) => { const v = e.target.value; const n = v === "" ? 0 : parseInt(v); if (!isNaN(n)) updWeek("series", "seriesPorSemana", n); }} />
                              <span className="text-[10px] text-white/30">×</span>
                              <input type="text" inputMode="numeric" className="input !w-12 !text-center !text-xs !py-1.5"
                                value={(ej.repsPorSemana ?? [ej.reps, ej.reps, ej.reps, ej.reps])[sw]}
                                onChange={(e) => { const v = e.target.value; const n = v === "" ? 0 : parseInt(v); if (!isNaN(n)) updWeek("reps", "repsPorSemana", n); }} />
                              <span className="text-[10px] text-white/30">reps</span>
                              <input type="text" inputMode="numeric" className="input !w-14 !text-center !text-xs !py-1.5"
                                value={(ej.descansoPorSemana ?? [ej.descansoSegundos, ej.descansoSegundos, ej.descansoSegundos, ej.descansoSegundos])[sw]}
                                onChange={(e) => { const v = e.target.value; const n = v === "" ? 0 : parseInt(v); if (!isNaN(n)) updWeek("descansoSegundos", "descansoPorSemana", n); }} />
                              <span className="text-[10px] text-white/30">s</span>
                              <div className="flex items-center gap-1 ml-auto sm:ml-1">
                                <button type="button" title="Subir" onClick={() => moverEjercicio(dia.id, ej.id, -1)} className="text-white/25 hover:text-white/70 text-[10px] px-1">↑</button>
                                <button type="button" title="Bajar" onClick={() => moverEjercicio(dia.id, ej.id, 1)} className="text-white/25 hover:text-white/70 text-[10px] px-1">↓</button>
                                {puedeUsarHit && !enHit && (
                                  <button type="button" title="Agrupar como HIT (luego agregá otro ejercicio)" onClick={() => activarHit(dia.id, ej.id)}
                                    className="text-[10px] font-semibold px-2 py-1 rounded border border-accent/25 text-accent/80 hover:bg-accent/10">HIT</button>
                                )}
                                {puedeUsarHit && enHit && (
                                  <button type="button" title="Quitar de este HIT" onClick={() => quitarDeHit(dia.id, ej.id)}
                                    className="text-[10px] px-1.5 py-1 rounded text-white/35 hover:text-amber-300">Quitar HIT</button>
                                )}
                                <button onClick={() => {
                                  setDias(dias.map((d) => {
                                    if (d.id !== dia.id) return d;
                                    const target = d.ejercicios.find((x) => x.id === ej.id);
                                    const next = d.ejercicios.filter((x) => x.id !== ej.id);
                                    if (target?.hitGroupId) {
                                      const restantes = next.filter((x) => x.hitGroupId === target.hitGroupId);
                                      if (restantes.length < 2) return { ...d, ejercicios: next.map((x) => x.hitGroupId === target.hitGroupId ? { ...x, hitGroupId: undefined } : x) };
                                    }
                                    return { ...d, ejercicios: next };
                                  }));
                                }} className="text-white/20 hover:text-red-400 text-xs">✕</button>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {ej.videoUrl && <a href={ej.videoUrl} target="_blank" rel="noopener noreferrer" className="text-[10px] text-accent shrink-0" title={ej.videoUrl}>▶</a>}
                              <input className="input flex-1 min-w-0 !text-[10px] !py-1.5" placeholder="URL video" value={ej.videoUrl ?? ""}
                                onChange={(e) => upd({ videoUrl: e.target.value })} />
                              <button onClick={() => setNotasAbiertas((prev) => { const next = new Set(prev); if (next.has(ej.id)) next.delete(ej.id); else next.add(ej.id); return next; })}
                                className={`text-xs px-1.5 py-1 rounded shrink-0 transition-all ${(ej.notasPorSemana ?? ["", "", "", ""])[sw] ? "text-accent bg-accent/10" : "text-white/30 hover:text-white/60"}`} title="Indicaciones del ejercicio">📝</button>
                            </div>
                            {notasAbiertas.has(ej.id) && (
                              <textarea className="input !text-xs !py-1.5 w-full resize-none" rows={2} placeholder="Ej: mantener codo pegado al cuerpo..."
                                value={(ej.notasPorSemana ?? ["", "", "", ""])[sw]}
                                onChange={(e) => updWeek("notas", "notasPorSemana", e.target.value)} />
                            )}
                          </div>
                          </div>
                          {enHit && isHitLast && hitAddTarget?.hitGroupId === ej.hitGroupId && (
                            <p className="text-[10px] text-accent/70 px-1">Seleccioná el siguiente ejercicio abajo para agregarlo a este HIT.</p>
                          )}
                        </div>
                        );})}
                    </div>

                    {/* Exercise Search */}
                    <div>
                      <button onClick={() => { if (diaActivo === dia.id) { setDiaActivo(null); setHitAddTarget(null); } else { setHitAddTarget(null); setDiaActivo(dia.id); } }}
                        className="btn-ghost text-xs border border-dashed border-white/[0.1] w-full py-2 rounded-lg" data-onboarding="add-exercise">
                        {diaActivo === dia.id ? "Cancelar" : "+ Agregar ejercicio"}
                      </button>

                      {diaActivo === dia.id && (
                        <div className="mt-2">
                          {hitAddTarget?.diaId === dia.id && (
                            <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-accent/25 bg-accent/[0.06] px-3 py-2">
                              <p className="text-[11px] text-accent">Agregando ejercicio al grupo <span className="font-semibold">HIT</span>. Elegí un ejercicio y se va a sumar a la tanda.</p>
                              <button type="button" onClick={() => setHitAddTarget(null)} className="text-[10px] text-white/40 hover:text-white/70 shrink-0">Cancelar HIT</button>
                            </div>
                          )}
                          {/* Filters */}
                          <div className="flex flex-col sm:flex-row gap-2 mb-2">
                            <input className="input text-sm flex-1" placeholder="Buscar ejercicio..." value={searchText}
                              onChange={(e) => setSearchText(e.target.value)} />
                            <div className="flex gap-2">
                              <select className="input flex-1 sm:w-36 text-sm" value={muscleFilter} onChange={(e) => setMuscleFilter(e.target.value)}>
                                <option value="">Todos</option>
                                {muscleGroups.map((g) => <option key={g} value={g}>{g}</option>)}
                              </select>
                              <button onClick={() => setShowCustomEj(true)} className="btn-ghost text-sm px-2 shrink-0" title="Crear ejercicio">+</button>
                            </div>
                          </div>

                          {/* Results */}
                          <div className="max-h-52 overflow-y-auto space-y-1 bg-surface rounded-xl p-2 border border-white/[0.1]">
                            {filteredEjercicios.map((ej) => (
                              <button key={ej.id} onClick={() => agregarEjADia(dia.id, ej.id)}
                                data-onboarding="exercise-pick"
                                className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg hover:bg-white/[0.08] active:bg-white/[0.04] transition-all text-left border border-transparent hover:border-white/[0.06]">
                                <div>
                                  <p className="text-sm text-white font-medium">{ej.nombre}</p>
                                  <p className="text-[11px] text-white/40">{ej.grupoMuscular} · {ej.equipo}</p>
                                </div>
                                <span className="text-xs text-accent font-semibold bg-accent/10 px-3 py-1 rounded-full">+ Agregar</span>
                              </button>
                            ))}
                            {filteredEjercicios.length === 0 && (
                              <div className="text-center py-6">
                                <p className="text-sm text-white/40 mb-2">No se encontraron ejercicios</p>
                                <button onClick={() => { setShowCustomEj(true); }}
                                  className="text-sm text-accent hover:underline font-medium">+ Crear ejercicio personalizado</button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <button type="button" onClick={() => setShowIndicaciones(true)}
              className="btn-ghost text-sm w-full border border-dashed border-white/[0.1] py-2 rounded-lg mb-2">
              {indicacionesSemanales.some((s) => s.trim()) ? "✏️ Indicaciones semanales" : "+ Agregar indicaciones semanales"}
            </button>

            {saveError && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3 text-sm text-red-400">{saveError}</div>
            )}
            <div className="flex gap-2 pt-4 border-t border-white/[0.06]">
              <button onClick={() => { setShowBuilder(false); resetForm(); }} className="btn-secondary flex-1">Cancelar</button>
              <button onClick={handleSave} disabled={!nombre || (!noAssign && alumnoIds.length === 0) || dias.length === 0 || saving} className="btn-primary flex-1" data-onboarding="save-routine">
                {saving ? "Guardando..." : (editandoId || editandoUnassignedId) ? "Guardar Cambios" : noAssign ? "Guardar (sin asignar)" : "Asignar Rutina" + (alumnoIds.length > 1 ? ` (${alumnoIds.length} alumnos)` : "")}
              </button>
            </div>
          </div>
        </div>
      )}

      {showIndicaciones && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" onClick={() => setShowIndicaciones(false)}>
          <div className="fixed inset-0 bg-black/70" />
          <div className="card w-full max-w-lg relative" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-semibold text-white/70 uppercase tracking-wider mb-4">Indicaciones por semana</h3>
            <div className="space-y-3">
              {[0, 1, 2, 3].map((w) => (
                <div key={w}>
                  <label className="text-xs text-white/50 mb-1 block">Semana {w + 1}</label>
                  <textarea className="input !text-sm !py-2 w-full resize-none" rows={2}
                    placeholder="Ej: Hacer 3 series de 10 reps al fallo"
                    value={indicacionesSemanales[w]}
                    onChange={(e) => setIndicacionesSemanales(indicacionesSemanales.map((s, i) => i === w ? e.target.value : s))} />
                </div>
              ))}
            </div>
            <div className="flex gap-2 pt-4">
              <button onClick={() => setShowIndicaciones(false)} className="btn-primary flex-1">Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Exercise Modal */}
      {showCustomEj && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[60] p-6" onClick={() => setShowCustomEj(false)}>
          <div className="card w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold text-white mb-4">Crear Ejercicio</h2>
            <form onSubmit={handleCreateCustomExercise} className="space-y-4">
              <div>
                <label className="label block mb-1.5">Nombre</label>
                <input className="input" placeholder="Ej: Press con mancuernas" value={customNombre} onChange={(e) => setCustomNombre(e.target.value)} required autoFocus />
              </div>
              <div>
                <label className="label block mb-1.5">Grupo muscular</label>
                <select className="input" value={customMuscle} onChange={(e) => setCustomMuscle(e.target.value)}>
                  {MUSCLE_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label className="label block mb-1.5">Equipo</label>
                <select className="input" value={customEquipment} onChange={(e) => setCustomEquipment(e.target.value)}>
                  {["Barra", "Mancuerna", "Máquina", "Cable", "Bodyweight", "Banda", "Kettlebell", "Otro"].map((eq) => (
                    <option key={eq} value={eq}>{eq}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label block mb-1.5">Tutorial <span className="text-white/20">(opcional)</span></label>
                <div className="flex items-center gap-2">
                  <svg className="w-4 h-4 text-white/30 shrink-0" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                  <input className="input flex-1" placeholder="https://youtube.com/..." value={customTutorial} onChange={(e) => setCustomTutorial(e.target.value)} />
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowCustomEj(false)} className="btn-secondary flex-1">Cancelar</button>
                <button type="submit" className="btn-primary flex-1">Crear</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
      {ToastUI}
    </>
  );
}
