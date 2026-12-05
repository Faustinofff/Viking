"use client";

/**
 * Asistente de voz "Viking".
 *
 * - Solo coaches con Viking IA activa (acceso fresco por heartbeat).
 * - Solo escritorio Chrome (no mobile/PWA).
 * - Wake word local "Viking"/"Vaiking" con Vosk (WASM) desde Supabase Storage.
 * - Consultas rápidas: Groq. Generación de rutinas: endpoint existente (Gemini).
 *
 * Máquina de estados:
 *   esperando_wake -> saludando -> esperando_comando -> escuchando
 *   -> transcribiendo -> procesando -> respondiendo -> esperando_wake
 *
 * Reglas duras:
 * - La IA sólo se despierta con una wake validada por el motor local.
 * - Nunca se envía a Groq un pedido sin activación válida y contenido real.
 * - La wake se pausa antes de cualquier TTS y se reanuda al terminar.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAppStore } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { cancelarHabla, hablar, preferirVozEspanol, soporteTTS } from "@/lib/voice/speech";
import { mapearDiasIA } from "@/lib/routine-ai";
import {
  VikingWakeWord,
  type WakeCalibration,
  type WakeLevel,
} from "@/lib/voice/wake-word";
import {
  VikingCommandCapture,
  type CommandCancelReason,
} from "@/lib/voice/command-capture";
import { evaluarComando } from "@/lib/voice/command-logic";

const POLL_MS = 60_000;
/** Deja decaer la cola del TTS antes de abrir el micrófono o la wake word. */
const TTS_TAIL_MS = 300;
/** Espera máxima a que la página de rutinas cargue, aplique el draft y confirme. */
const HANDOFF_TIMEOUT_MS = 12_000;
/** Tope del request de generación (el servidor corta Gemini a los 30 s por llamada). */
const GENERATE_TIMEOUT_MS = 90_000;
const CLAVE_ACTIVO = "viking-asistente-activo";
const CLAVE_SILENCIO = "viking-asistente-silenciado";
const CLAVE_WAKE = "viking-asistente-wake";

type Fase =
  | "inactivo"
  | "cargando_modelo"
  | "calibrando"
  | "esperando_wake"
  | "saludando"
  | "esperando_comando"
  | "escuchando"
  | "continuando"
  | "transcribiendo"
  | "procesando"
  | "respondiendo"
  | "generando_rutina"
  | "error";

interface EstadoUso {
  acceso: boolean;
  motivo?: string;
  disponibles?: number;
  total?: number;
  usadas?: number;
  renovacion?: string | null;
  periodo_fin?: string | null;
}

interface MensajeChat {
  role: "user" | "assistant";
  content: string;
}

const FASE_ESCUCHA: Fase[] = [
  "esperando_comando",
  "escuchando",
  "continuando",
  "transcribiendo",
];

function esEscritorioChrome(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  const mobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
  const esChrome = /Chrome\//.test(ua) && !/Edg\//.test(ua) && !/OPR\//.test(ua);
  const desktopLike = window.matchMedia("(min-width: 900px) and (hover: hover) and (pointer: fine)").matches;
  return !mobileUA && esChrome && desktopLike;
}

const TEXTO_FASE: Record<Fase, string> = {
  inactivo: "Tocá el micrófono para activar la escucha de “Viking”.",
  cargando_modelo: "Cargando el modelo de voz… la primera vez puede tardar un poco.",
  calibrando: "Calibrando el micrófono: estoy midiendo el ruido del ambiente…",
  esperando_wake: "Decí “Viking” o “Vaiking” para hablarme.",
  saludando: "¿Sí, entrenador?",
  esperando_comando: "Te escucho… decí tu pedido.",
  escuchando: "Te escucho… podés hacer una pausa, espero a que termines.",
  continuando: "Seguí, te escucho…",
  transcribiendo: "Revisando lo que dijiste…",
  procesando: "Pensando…",
  respondiendo: "Respondiendo…",
  generando_rutina: "Generando la rutina…",
  error: "Algo salió mal.",
};

function dormir(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/** Idempotency key del request de generación (permite liberar si se pierde la respuesta). */
function nuevaSolicitudId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {}
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Espera a que la página de rutinas marque el draft como aplicado (o con
 * error). Se resuelve con `null` si vence el timeout.
 */
function esperarHandoff(
  solicitudId: string,
  timeoutMs: number
): Promise<{ estado: "aplicado" | "error"; detalle?: string } | null> {
  return new Promise((resolve) => {
    let resuelto = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let unsub: () => void = () => {};

    const terminar = (valor: { estado: "aplicado" | "error"; detalle?: string } | null) => {
      if (resuelto) return;
      resuelto = true;
      if (timer) clearTimeout(timer);
      unsub();
      resolve(valor);
    };

    unsub = useAppStore.subscribe((state) => {
      const h = state.vikingVoiceHandoff;
      if (h && h.solicitudId === solicitudId) {
        terminar({ estado: h.estado, detalle: h.detalle });
      }
    });

    const actual = useAppStore.getState().vikingVoiceHandoff;
    if (actual && actual.solicitudId === solicitudId) {
      terminar({ estado: actual.estado, detalle: actual.detalle });
      return;
    }

    timer = setTimeout(() => terminar(null), timeoutMs);
  });
}

function IconoOnda({ activo = false }: { activo?: boolean }) {
  return (
    <span className="flex items-end gap-[3px]" aria-hidden="true">
      {[0.45, 0.9, 0.6, 1, 0.5].map((altura, i) => (
        <span
          key={i}
          className={`w-[3px] rounded-full ${activo ? "bg-current" : "bg-current opacity-60"}`}
          style={{ height: `${altura * 18}px`, animationDelay: activo ? `${i * 90}ms` : undefined }}
        />
      ))}
    </span>
  );
}

function IconoMicro({ muted = false }: { muted?: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="2.5" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <line x1="12" y1="18" x2="12" y2="21.5" />
      <line x1="8.5" y1="21.5" x2="15.5" y2="21.5" />
      {muted && <line x1="4" y1="4" x2="20" y2="20" />}
    </svg>
  );
}

export default function VikingVoiceAssistant() {
  const router = useRouter();
  const usuarioActual = useAppStore((s) => s.usuarioActual);
  const ejercicios = useAppStore((s) => s.ejercicios);
  const ejercicioTutoriales = useAppStore((s) => s.ejercicioTutoriales);
  const setVikingVoiceDraft = useAppStore((s) => s.setVikingVoiceDraft);
  const setVikingVoiceHandoff = useAppStore((s) => s.setVikingVoiceHandoff);
  const esCoach = usuarioActual?.rol === "coach";

  const [desktopChrome, setDesktopChrome] = useState(false);
  const [estado, setEstado] = useState<EstadoUso | null>(null);
  const [fase, setFase] = useState<Fase>("inactivo");
  const [panelAbierto, setPanelAbierto] = useState(false);
  const [activo, setActivo] = useState(true);
  const [silenciado, setSilenciado] = useState(false);
  const [wakeHabilitada, setWakeHabilitada] = useState(false);
  const [despertar, setDespertar] = useState(false);
  const [transcripcion, setTranscripcion] = useState("");
  const [respuesta, setRespuesta] = useState("");
  const [error, setError] = useState("");
  const [historial, setHistorial] = useState<MensajeChat[]>([]);
  const [nivel, setNivel] = useState<WakeLevel>({ rms: 0, relativo: 0, calidad: "buena" });
  const [calibracion, setCalibracion] = useState<WakeCalibration | null>(null);
  const [escuchado, setEscuchado] = useState("");

  const wakeRef = useRef<VikingWakeWord | null>(null);
  const capturaRef = useRef<VikingCommandCapture | null>(null);
  const faseRef = useRef<Fase>("inactivo");
  const silencioRef = useRef(false);
  const accesoRef = useRef(false);
  const activoRef = useRef(true);
  const wakeHabilitadaRef = useRef(false);
  const procesandoRef = useRef(false);
  const capturandoRef = useRef(false);
  const turnoRef = useRef(false);
  const sesionRef = useRef(0);
  const historialRef = useRef<MensajeChat[]>([]);
  const autoWakeIntentadoRef = useRef(false);
  const iniciarTurnoRef = useRef<() => Promise<void>>(async () => {});
  const ultimoParcialRef = useRef(0);
  const ultimoReintentoErrorRef = useRef(0);

  useEffect(() => { faseRef.current = fase; }, [fase]);
  useEffect(() => { silencioRef.current = silenciado; }, [silenciado]);
  useEffect(() => { wakeHabilitadaRef.current = wakeHabilitada; }, [wakeHabilitada]);
  useEffect(() => { activoRef.current = activo; }, [activo]);
  useEffect(() => { historialRef.current = historial; }, [historial]);

  useEffect(() => {
    setDesktopChrome(esEscritorioChrome());
    const mq = window.matchMedia("(min-width: 900px) and (hover: hover) and (pointer: fine)");
    const onChange = () => setDesktopChrome(esEscritorioChrome());
    mq.addEventListener?.("change", onChange);
    window.addEventListener("resize", onChange);
    return () => {
      mq.removeEventListener?.("change", onChange);
      window.removeEventListener("resize", onChange);
    };
  }, []);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(CLAVE_ACTIVO) === "0") setActivo(false);
      if (window.localStorage.getItem(CLAVE_SILENCIO) === "1") setSilenciado(true);
      if (window.localStorage.getItem(CLAVE_WAKE) === "1") setWakeHabilitada(true);
    } catch {}
  }, []);

  useEffect(() => {
    if (!desktopChrome || !soporteTTS()) return;
    const refrescar = () => void preferirVozEspanol();
    refrescar();
    try {
      window.speechSynthesis.addEventListener("voiceschanged", refrescar);
      return () => window.speechSynthesis.removeEventListener("voiceschanged", refrescar);
    } catch { return; }
  }, [desktopChrome]);

  const cargarEstado = useCallback(async () => {
    if (!esCoach || !usuarioActual?.id) { setEstado(null); return; }
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) { setEstado(null); return; }
      const res = await fetch("/api/routines/generate/usage", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) setEstado(null);
        return;
      }
      const data = (await res.json()) as EstadoUso;
      setEstado(data);
    } catch {}
  }, [esCoach, usuarioActual?.id]);

  useEffect(() => {
    if (!esCoach || !desktopChrome) return;
    void cargarEstado();
    const id = setInterval(() => void cargarEstado(), POLL_MS);
    const alVolver = () => { if (document.visibilityState === "visible") void cargarEstado(); };
    window.addEventListener("focus", alVolver);
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", alVolver);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [esCoach, desktopChrome, cargarEstado]);

  const acceso = estado?.acceso === true;
  const disponibles = Math.max(0, Number(estado?.disponibles ?? 0));
  const total = Math.max(0, Number(estado?.total ?? 0));

  useEffect(() => { accesoRef.current = acceso; }, [acceso]);

  const obtenerToken = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token ?? "";
  }, []);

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
          setEstado((prev) => (prev ? { ...prev, ...data.iaCreditos } : prev));
        }
      } catch {
        // Sin red: la reserva vence sola a los 15 minutos sin consumir.
      }
    },
    []
  );

  /** Consume la reserva sólo cuando la rutina ya está cargada en el generador. */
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
              setEstado((prev) => (prev ? { ...prev, ...data.iaCreditos } : prev));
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

  const suspenderWake = useCallback(async () => {
    try { await wakeRef.current?.suspend(); } catch {}
  }, []);

  const reanudarWake = useCallback(async () => {
    if (!wakeHabilitadaRef.current || !accesoRef.current || !activoRef.current) return;
    if (procesandoRef.current || capturandoRef.current || turnoRef.current) return;
    // Si la wake quedó en error, no reintentamos en cada tecla o click: damos
    // 5 s de margen para evitar ráfagas de permisos/descargas. Un intento
    // posterior (o reactivar el asistente) la recupera.
    if (wakeRef.current?.getStatus() === "error") {
      const ahora = performance.now();
      if (ahora - ultimoReintentoErrorRef.current < 5000) return;
      ultimoReintentoErrorRef.current = ahora;
    }
    try {
      await wakeRef.current?.start();
      if (wakeRef.current?.getStatus() === "listening") {
        setFase("esperando_wake");
      }
    } catch {
      // El error ya se muestra por callback del wake.
    }
  }, []);

  const volverAEspera = useCallback(async (esperarTts = false) => {
    if (esperarTts && !silencioRef.current) await dormir(TTS_TAIL_MS);
    turnoRef.current = false;
    setEscuchado("");
    if (!accesoRef.current || !activoRef.current) { setFase("inactivo"); return; }
    if (procesandoRef.current || capturandoRef.current) return;
    setFase(wakeHabilitadaRef.current ? "esperando_wake" : "inactivo");
    await reanudarWake();
  }, [reanudarWake]);

  // Al volver a la pestaña, el navegador puede haber suspendido el
  // AudioContext. Reanudamos la escucha sin pedir permiso ni refrescar. No nos
  // limitamos a la fase "esperando_wake": si la wake estaba activa y no hay un
  // turno en curso, se reintenta igual (cubre estados intermedios y errores
  // recuperables).
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState !== "visible") return;
      if (!wakeHabilitadaRef.current || !accesoRef.current || !activoRef.current) return;
      if (turnoRef.current || procesandoRef.current || capturandoRef.current) return;
      void reanudarWake();
    };
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", alVolver);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", alVolver);
    };
  }, [reanudarWake]);

  // Chrome puede dejar el AudioContext suspendido hasta que haya un gesto del
  // usuario. Cualquier click o tecla reanuda el audio de la wake si hace falta.
  useEffect(() => {
    const alGesto = () => {
      if (!wakeHabilitadaRef.current || !accesoRef.current || !activoRef.current) return;
      if (turnoRef.current || procesandoRef.current || capturandoRef.current) return;
      void reanudarWake();
    };
    window.addEventListener("pointerdown", alGesto, { passive: true });
    window.addEventListener("keydown", alGesto);
    return () => {
      window.removeEventListener("pointerdown", alGesto);
      window.removeEventListener("keydown", alGesto);
    };
  }, [reanudarWake]);

  /** Suelta la captura actual sin procesarla (desactivar, perder acceso, desmontar). */
  const soltarCaptura = useCallback(() => {
    sesionRef.current++;
    turnoRef.current = false;
    capturandoRef.current = false;
    const captura = capturaRef.current;
    capturaRef.current = null;
    try { captura?.cancelar("cancelado"); } catch {}
    setNivel({ rms: 0, relativo: 0, calidad: "buena" });
  }, []);

  const transcribirBlob = useCallback(async (blob: Blob) => {
    const token = await obtenerToken();
    if (!token) throw new Error("Tu sesión expiró. Volvé a entrar.");
    const fd = new FormData();
    fd.append("file", blob, "audio.webm");
    const res = await fetch("/api/transcribe", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 || res.status === 403 || res.status === 429) void cargarEstado();
      throw new Error(String(data?.error ?? "No se pudo transcribir tu pedido."));
    }
    return String(data?.text ?? "").trim();
  }, [cargarEstado, obtenerToken]);

  const hablarRespuesta = useCallback(async (texto: string) => {
    if (!texto) return;
    setFase("respondiendo");
    wakeRef.current?.pause();
    await hablar(texto, { muted: silencioRef.current });
  }, []);

  const generarRutinaPorVoz = useCallback(async (pedido: string) => {
    const token = await obtenerToken();
    if (!token) throw new Error("Tu sesión expiró. Volvé a entrar.");

    const solicitudId = nuevaSolicitudId();
    setFase("generando_rutina");
    setRespuesta("Generando la rutina con el generador real…");
    setVikingVoiceHandoff(null);

    let data: any = {};
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GENERATE_TIMEOUT_MS);
    try {
      const res = await fetch("/api/routines/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          prompt: pedido,
          ejercicios: ejercicios.map((e) => ({ id: e.id, nombre: e.nombre, grupoMuscular: e.grupoMuscular })),
          // Permite liberar la reserva aunque se pierda la respuesta por red.
          solicitudId,
        }),
        signal: controller.signal,
      });
      data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.iaCreditos) setEstado((prev) => ({ ...(prev ?? { acceso: true }), ...data.iaCreditos }));
        throw new Error(String(data?.error ?? "No se pudo generar la rutina."));
      }
    } catch (e: any) {
      // No hay rutina disponible: liberar cualquier reserva de esta solicitud.
      await liberarReservaIA({ solicitudId }, token);
      const detalle = String(e?.message ?? "").trim();
      const timeout = e?.name === "AbortError";
      const generico = !detalle || /fetch|network|load failed/i.test(detalle);
      throw new Error(
        timeout
          ? "La generación tardó demasiado. No se descontó ningún intento."
          : generico
          ? "No pude generar la rutina. No se descontó ningún intento."
          : detalle
      );
    } finally {
      clearTimeout(timeoutId);
    }

    // El servidor liberó la reserva y devolvió el fallback determinista:
    // eso NO es una generación real con Gemini. No se abre ni se cobra.
    if (data?.iaFallida) {
      // Refuerzo idempotente por si la liberación del servidor falló.
      await liberarReservaIA({ solicitudId }, token);
      throw new Error(
        `Gemini no pudo generar la rutina (${String(data?.motivoIA ?? "error")}). No se descontó ningún intento. Probá de nuevo.`
      );
    }

    const reservaId = String(data?.reservaId ?? "").trim();
    const catalogo = ejercicios.map((e) => ({ id: e.id, nombre: e.nombre, grupoMuscular: e.grupoMuscular }));
    const dias = mapearDiasIA(data?.dias, catalogo, ejercicioTutoriales);
    if (!reservaId || dias.length === 0) {
      await liberarReservaIA({ reservaId: reservaId || undefined, solicitudId }, token);
      throw new Error(
        "No pude preparar la rutina con los ejercicios de tu biblioteca. No se descontó ningún intento."
      );
    }

    const nombre = String(data?.nombreSugerido ?? "").trim() || "Rutina por voz";
    setVikingVoiceDraft({ nombre, dias, reservaId, solicitudId });
    setEstado((prev) => prev ? { ...prev, disponibles: Math.max(0, Number(data?.iaCreditos?.disponibles ?? prev.disponibles ?? 0)), usadas: Number(data?.iaCreditos?.usadas ?? prev.usadas ?? 0), total: Number(data?.iaCreditos?.total ?? prev.total ?? 0) } : prev);

    // Navegar no alcanza: esperamos a que la página aplique los días al builder
    // y nos avise. El intento se consume recién después de esa confirmación.
    router.push("/dashboard/rutinas");
    const handoff = await esperarHandoff(solicitudId, HANDOFF_TIMEOUT_MS);
    if (!handoff || handoff.estado !== "aplicado") {
      setVikingVoiceDraft(null);
      await liberarReservaIA({ reservaId, solicitudId }, token);
      throw new Error(
        handoff?.estado === "error"
          ? `No pude abrir el creador con la rutina: ${handoff.detalle ?? "error de preparación"}. No se descontó ningún intento.`
          : "No pude confirmar que el creador se abrió con la rutina. No se descontó ningún intento."
      );
    }

    const consumido = await confirmarReservaIA(reservaId, token);
    if (!consumido) {
      // Falló el registro del consumo: se libera para no dejar saldo retenido.
      await liberarReservaIA({ reservaId, solicitudId }, token);
      const msg = "La rutina quedó cargada en el creador, pero no pude registrar el uso. No se descontó ningún intento; revisala y guardala.";
      setRespuesta(msg);
      await hablar(msg, { muted: silencioRef.current });
      return;
    }

    const msg = "Listo. La rutina quedó cargada en el creador para que la revises antes de guardarla.";
    setRespuesta(msg);
    await hablar(msg, { muted: silencioRef.current });
  }, [ejercicioTutoriales, ejercicios, confirmarReservaIA, liberarReservaIA, obtenerToken, router, setVikingVoiceDraft, setVikingVoiceHandoff]);

  const procesarComando = useCallback(async (texto: string, sesion: number) => {
    if (sesion !== sesionRef.current || !accesoRef.current || !activoRef.current) return;

    const evaluacion = evaluarComando(texto);
    if (!evaluacion.valido) {
      await volverAEspera();
      return;
    }

    procesandoRef.current = true;
    setError("");
    setTranscripcion(evaluacion.texto);
    setFase("procesando");
    wakeRef.current?.pause();

    const mensaje = evaluacion.texto;
    const historialPrevio = historialRef.current.slice(-6);
    const userMsg: MensajeChat = { role: "user", content: mensaje };
    const proxHistorial = [...historialRef.current, userMsg].slice(-8);
    setHistorial(proxHistorial);

    try {
      const token = await obtenerToken();
      if (!token) throw new Error("Tu sesión expiró. Volvé a entrar.");
      if (sesion !== sesionRef.current || !accesoRef.current) return;

      const res = await fetch("/api/assistant/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ mensaje, historial: historialPrevio }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(String(data?.error ?? "No pude responder en este momento."));
      }
      if (sesion !== sesionRef.current || !accesoRef.current) return;

      const respuestaTexto = String(data?.respuesta ?? "").trim() || "Listo.";
      const intent = data?.intent === "crear_rutina" ? "crear_rutina" : "consulta";
      const listo = data?.listo === true;
      const pedidoRutina = String(data?.pedido_rutina ?? "").trim();

      const assistantMsg: MensajeChat = { role: "assistant", content: respuestaTexto };
      setHistorial((h) => [...h, assistantMsg].slice(-8));
      setRespuesta(respuestaTexto);

      if (intent === "crear_rutina" && listo && pedidoRutina) {
        // No repetimos la respuesta de Groq: el modelo podría afirmar que ya
        // abrió/generó algo. Sólo afirmamos lo que el pipeline real confirme.
        await hablar("Perfecto. Genero la rutina y la abro en el creador para que la revises.", { muted: silencioRef.current });
        if (sesion !== sesionRef.current || !accesoRef.current) return;
        await generarRutinaPorVoz(pedidoRutina);
        return;
      }

      await hablarRespuesta(respuestaTexto);
    } catch (e: any) {
      if (sesion !== sesionRef.current) return;
      const msg = String(e?.message ?? "No pude responder en este momento.");
      setError(msg);
      setFase("error");
      wakeRef.current?.pause();
      await hablar(msg, { muted: silencioRef.current }).catch(() => undefined);
    } finally {
      procesandoRef.current = false;
      if (sesion === sesionRef.current && accesoRef.current) {
        await volverAEspera(true);
      }
    }
  }, [generarRutinaPorVoz, hablarRespuesta, obtenerToken, volverAEspera]);

  const finalizarCaptura = useCallback(async (sesion: number, texto: string) => {
    capturandoRef.current = false;
    capturaRef.current = null;
    if (sesion !== sesionRef.current) return;
    setNivel({ rms: 0, relativo: 0, calidad: "buena" });
    await procesarComando(texto, sesion);
  }, [procesarComando]);

  const cancelarTurno = useCallback(async (sesion: number, _motivo: CommandCancelReason) => {
    if (sesion !== sesionRef.current) return;
    capturandoRef.current = false;
    capturaRef.current = null;
    setNivel({ rms: 0, relativo: 0, calidad: "buena" });
    // Silencio, saludo o cancelación: se vuelve a espera sin hablar ni llamar a IA.
    await volverAEspera();
  }, [volverAEspera]);

  const iniciarTurno = useCallback(async () => {
    if (!accesoRef.current || !activoRef.current) return;
    if (turnoRef.current || procesandoRef.current || capturandoRef.current) return;

    turnoRef.current = true;
    const sesion = ++sesionRef.current;

    setError("");
    setRespuesta("");
    setEscuchado("");
    setTranscripcion("");
    setNivel({ rms: 0, relativo: 0, calidad: "buena" });
    setPanelAbierto(true);

    // Estado 2: detener el detector ANTES de que hable el asistente.
    wakeRef.current?.pause();
    setFase("saludando");
    setDespertar(true);
    setTimeout(() => setDespertar(false), 900);

    try {
      await hablar("¿Sí, entrenador?", { muted: silencioRef.current });
    } catch {
      // La voz no es crítica: seguimos con la captura.
    }
    if (sesion !== sesionRef.current || !accesoRef.current || !activoRef.current) return;

    // El micrófono es crudo (sin cancelación de eco): dejamos decaer la cola
    // del TTS para que "¿Sí, entrenador?" no se grabe como comando.
    await dormir(TTS_TAIL_MS);
    if (sesion !== sesionRef.current || !accesoRef.current || !activoRef.current) return;

    const stream = wakeRef.current?.getStream();
    const cal = wakeRef.current?.getCalibration();
    if (!stream || !cal) {
      setError("Se perdió el acceso al micrófono. Volvé a activar el asistente.");
      setFase("error");
      await volverAEspera();
      return;
    }

    // Estado 3: escuchar el comando. La captura no envía nada hasta que el
    // entrenador habló y la frase terminó.
    capturandoRef.current = true;
    setFase("esperando_comando");

    const captura = new VikingCommandCapture({
      stream,
      calibracion: cal,
      transcribir: transcribirBlob,
      onLevel: setNivel,
      onState: (estadoCaptura) => {
        if (sesion !== sesionRef.current) return;
        if (estadoCaptura === "esperando_voz") setFase("esperando_comando");
        else if (estadoCaptura === "escuchando") setFase("escuchando");
        else if (estadoCaptura === "continuando") setFase("continuando");
        else if (estadoCaptura === "transcribiendo") setFase("transcribiendo");
      },
      onComplete: (resultado) => {
        void finalizarCaptura(sesion, resultado.texto);
      },
      onCancel: (motivo) => {
        void cancelarTurno(sesion, motivo);
      },
      onError: (msg) => {
        if (sesion === sesionRef.current) setError(msg);
      },
    });
    capturaRef.current = captura;

    try {
      await captura.start();
    } catch {
      // El error ya se canalizó por onError/onCancel.
    }
  }, [cancelarTurno, finalizarCaptura, transcribirBlob, volverAEspera]);

  useEffect(() => {
    iniciarTurnoRef.current = iniciarTurno;
  }, [iniciarTurno]);

  const asegurarWake = useCallback(async () => {
    if (!accesoRef.current) return;
    if (!wakeRef.current) {
      wakeRef.current = new VikingWakeWord({
        onWake: () => {
          // El motor ya validó confianza, duración y aislamiento.
          setEscuchado("");
          if (!accesoRef.current || !activoRef.current) {
            void reanudarWake();
            return;
          }
          if (turnoRef.current || procesandoRef.current || capturandoRef.current) {
            // Ya hay un turno en curso: no abrimos otro ni dejamos la wake
            // muda. El turno en curso la reanudará al terminar.
            wakeRef.current?.pause();
            return;
          }
          wakeRef.current?.pause();
          void iniciarTurnoRef.current()
            .catch(() => undefined)
            .finally(() => {
              // Si el turno no llegó a arrancar (acceso perdido, error
              // inesperado), la wake no puede quedar pausada para siempre.
              if (!turnoRef.current && !procesandoRef.current && !capturandoRef.current) {
                void reanudarWake();
              }
            });
        },
        onStatus: (s) => {
          if (turnoRef.current || capturandoRef.current || procesandoRef.current) return;
          if (s === "loading") setFase("cargando_modelo");
          else if (s === "calibrating") setFase("calibrando");
          else if (s === "listening") setFase("esperando_wake");
          else if (s === "error") setFase("error");
        },
        onError: (msg) => {
          setError(msg);
          setFase("error");
          // Si el micrófono murió en pleno turno, no dejamos la captura viva.
          soltarCaptura();
          void suspenderWake();
        },
        onLevel: (n) => setNivel(n),
        onCalibration: (c) => setCalibracion(c),
        onPartial: (p) => {
          // Diagnóstico visible: qué está entendiendo Vosk. Se limita la
          // frecuencia para no re-renderizar en cada parcial.
          const ahora = performance.now();
          if (ahora - ultimoParcialRef.current < 150) return;
          ultimoParcialRef.current = ahora;
          setEscuchado(p.slice(-80));
        },
      });
    }
    setWakeHabilitada(true);
    wakeHabilitadaRef.current = true;
    try { window.localStorage.setItem(CLAVE_WAKE, "1"); } catch {}
    await wakeRef.current.start();
  }, [reanudarWake, soltarCaptura, suspenderWake]);

  // Visitas posteriores: si el coach ya activó la wake word en este equipo,
  // se retoma sola (no en la primera visita, para no pedir micrófono sin gesto).
  useEffect(() => {
    if (autoWakeIntentadoRef.current) return;
    if (!desktopChrome || !esCoach || !acceso || !activo || !wakeHabilitada) return;
    autoWakeIntentadoRef.current = true;
    void asegurarWake();
  }, [desktopChrome, esCoach, acceso, activo, wakeHabilitada, asegurarWake]);

  // Perder el acceso, salir de escritorio o desmontar corta todo de raíz.
  useEffect(() => {
    if (acceso && desktopChrome && esCoach) return;
    soltarCaptura();
    cancelarHabla();
    void suspenderWake();
    setTranscripcion("");
    setRespuesta("");
    setError("");
    setFase("inactivo");
    setPanelAbierto(false);
    setNivel({ rms: 0, relativo: 0, calidad: "buena" });
    setCalibracion(null);
    setEscuchado("");
  }, [acceso, desktopChrome, esCoach, soltarCaptura, suspenderWake]);

  useEffect(() => {
    return () => {
      soltarCaptura();
      cancelarHabla();
      void wakeRef.current?.stop();
      wakeRef.current = null;
    };
  }, [soltarCaptura]);

  const alternarEscuchaManual = useCallback(async () => {
    if (["procesando", "respondiendo", "generando_rutina", "saludando", "cargando_modelo", "calibrando"].includes(faseRef.current)) return;
    if (FASE_ESCUCHA.includes(faseRef.current)) {
      capturaRef.current?.terminarAhora();
      return;
    }
    if (!accesoRef.current) { setError("Viking IA no está disponible en este momento."); setFase("error"); return; }
    setPanelAbierto(true);
    await iniciarTurno();
  }, [iniciarTurno]);

  const activarWakePorClick = useCallback(async () => {
    setPanelAbierto(true);
    setError("");
    if (wakeHabilitadaRef.current && wakeRef.current) {
      await reanudarWake();
      return;
    }
    await asegurarWake();
  }, [asegurarWake, reanudarWake]);

  const alternarSilencio = () => {
    setSilenciado((prev) => {
      const nuevo = !prev;
      try { window.localStorage.setItem(CLAVE_SILENCIO, nuevo ? "1" : "0"); } catch {}
      if (nuevo) cancelarHabla();
      return nuevo;
    });
  };

  const desactivar = () => {
    soltarCaptura();
    cancelarHabla();
    void suspenderWake();
    setWakeHabilitada(false);
    wakeHabilitadaRef.current = false;
    try { window.localStorage.setItem(CLAVE_WAKE, "0"); } catch {}
    setFase("inactivo");
    setPanelAbierto(false);
    setNivel({ rms: 0, relativo: 0, calidad: "buena" });
    setCalibracion(null);
    setEscuchado("");
    setActivo(false);
    try { window.localStorage.setItem(CLAVE_ACTIVO, "0"); } catch {}
  };

  const reactivar = () => {
    setActivo(true);
    setPanelAbierto(true);
    try { window.localStorage.setItem(CLAVE_ACTIVO, "1"); } catch {}
    void cargarEstado();
  };

  if (!esCoach || !desktopChrome || !estado || !acceso) return null;

  if (!activo) {
    return (
      <button type="button" onClick={reactivar} aria-label="Activar el asistente de voz Viking" title="Activar asistente Viking" className="fixed bottom-6 right-6 z-[60] flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-bg-secondary/80 text-white/25 backdrop-blur-xl transition-all hover:text-accent hover:border-accent/40">
        <IconoMicro muted />
      </button>
    );
  }

  const capturando = FASE_ESCUCHA.includes(fase);
  const escuchando = fase === "escuchando";
  const ocupado = ["procesando", "respondiendo", "generando_rutina", "saludando", "cargando_modelo", "calibrando"].includes(fase);
  const esperandoWake = fase === "esperando_wake";
  const etiquetaBoton = capturando
    ? (fase === "transcribiendo" ? "Terminar y enviar" : "Terminar y enviar")
    : fase === "cargando_modelo"
    ? "Cargando modelo…"
    : fase === "calibrando"
    ? "Calibrando micrófono…"
    : fase === "procesando"
    ? "Pensando…"
    : fase === "generando_rutina"
    ? "Generando rutina…"
    : fase === "respondiendo"
    ? "Respondiendo…"
    : fase === "saludando"
    ? "Un momento…"
    : esperandoWake
    ? "Hablar ahora"
    : wakeHabilitada
    ? "Hablar con Viking"
    : "Activar “Viking”";

  return (
    <div className="fixed bottom-6 right-6 z-[60] flex flex-col items-end gap-3">
      {panelAbierto && (
        <div role="dialog" aria-label="Asistente de voz Viking" className="w-[350px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-7rem)] overflow-y-auto hide-scrollbar rounded-3xl border border-accent/25 bg-[#0B0F10]/95 shadow-[0_18px_60px_rgba(0,0,0,0.55)] backdrop-blur-2xl animate-fade-in">
          <div className="relative flex items-center gap-3 border-b border-white/[0.06] px-4 py-3.5">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/60 to-transparent" />
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl border border-accent/30 bg-accent/10 text-accent">
              <IconoOnda activo={escuchando || esperandoWake || capturando || fase === "calibrando"} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold tracking-wide text-white">Viking</p>
              <p className="text-[11px] text-white/40">Asistente de voz</p>
            </div>
            {total > 0 && (
              <span className="rounded-full border border-accent/20 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold text-accent" title="Generaciones de rutina disponibles">
                {disponibles}/{total}
              </span>
            )}
            <button type="button" onClick={() => setPanelAbierto(false)} aria-label="Cerrar el asistente" className="rounded-full p-1 text-white/35 transition-colors hover:text-white/80">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          <div className="space-y-3 px-4 py-4">
            <p className="flex items-center gap-2 text-xs leading-relaxed text-white/60" aria-live="polite">
              {(escuchando || esperandoWake || capturando || fase === "calibrando") && (
                <span className="flex items-end gap-[2px]" aria-hidden="true">
                  {[0.4, 0.8, 0.55, 1].map((h, i) => (
                    <span key={i} className="viking-wave-bar w-[2px] rounded-full bg-accent" style={{ height: `${h * 12}px`, animationDelay: `${i * 100}ms` }} />
                  ))}
                </span>
              )}
              {error ? error : TEXTO_FASE[fase]}
            </p>

            {wakeHabilitada && (esperandoWake || fase === "calibrando" || capturando) && (
              <div className="space-y-1.5 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-white/40">
                    {fase === "calibrando" ? "Calibrando micrófono" : capturando ? "Escuchando tu pedido" : "Nivel de micrófono"}
                  </p>
                  {calibracion && (
                    <span className={`text-[10px] font-medium ${calibracion.calidad === "ruidosa" ? "text-amber-300/90" : calibracion.calidad === "moderada" ? "text-yellow-200/80" : "text-emerald-300/80"}`}>
                      {calibracion.calidad === "ruidosa" ? "Ruido alto" : calibracion.calidad === "moderada" ? "Ruido moderado" : "Señal buena"}
                    </span>
                  )}
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full transition-[width] duration-100 ${nivel.calidad === "ruidosa" ? "bg-amber-400" : "bg-accent"}`}
                    style={{ width: `${Math.round(Math.min(1, Math.max(0, nivel.relativo)) * 100)}%` }}
                  />
                </div>
                <p className="text-[10px] leading-relaxed text-white/40">
                  {fase === "calibrando"
                    ? "No hace falta hablar: estoy midiendo el ruido del ambiente."
                    : capturando
                    ? "Podés pensar: espero hasta ~3 segundos de silencio antes de cerrar el pedido."
                    : calibracion?.mensaje ?? "Micrófono listo. Decí “Viking” o “Vaiking”."}
                </p>
                {esperandoWake && escuchado && (
                  <p className="truncate text-[10px] leading-relaxed text-accent/70" title={escuchado}>
                    Escuché: “{escuchado}”
                  </p>
                )}
              </div>
            )}

            {transcripcion && (
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.035] px-3 py-2.5">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-accent/80">Tu pedido</p>
                <p className="text-xs leading-relaxed text-white/80">{transcripcion}</p>
              </div>
            )}

            {respuesta && (
              <div className="rounded-2xl border border-accent/15 bg-accent/[0.06] px-3 py-2.5">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-accent/80">Viking</p>
                <p className="text-xs leading-relaxed text-white/85">{respuesta}</p>
              </div>
            )}

            <button
              type="button"
              onClick={() => void (wakeHabilitada || capturando ? alternarEscuchaManual() : activarWakePorClick())}
              disabled={ocupado}
              className={`group flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold transition-all ${
                capturando
                  ? "bg-accent/15 text-accent border border-accent/40"
                  : "bg-accent text-bg-primary border border-accent hover:bg-accent-light active:scale-[0.98]"
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {escuchando || esperandoWake || capturando || fase === "calibrando" ? <IconoOnda activo={escuchando || capturando} /> : <IconoMicro muted={silenciado} />}
              <span>{etiquetaBoton}</span>
            </button>

            {capturando && (
              <button
                type="button"
                onClick={() => { soltarCaptura(); void volverAEspera(); }}
                className="w-full rounded-2xl border border-white/[0.08] px-4 py-2 text-[11px] font-medium text-white/45 transition-colors hover:border-red-400/30 hover:bg-red-500/10 hover:text-red-300"
              >
                Cancelar pedido
              </button>
            )}

            {!wakeHabilitada && (
              <p className="text-center text-[10px] text-white/35">La primera activación descarga el modelo de voz (~41 MB) y pide permiso de micrófono.</p>
            )}
            {wakeHabilitada && esperandoWake && (
              <p className="text-center text-[10px] text-white/35">Wake word local activa: decí “Viking” o “Vaiking”, o tocá el botón para hablar.</p>
            )}
            {silenciado && (
              <p className="text-center text-[10px] text-white/35">La voz está silenciada: las respuestas se muestran en texto.</p>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] px-3 py-2.5">
            <button type="button" onClick={alternarSilencio} className="rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/45 transition-colors hover:bg-white/[0.05] hover:text-white/80">
              {silenciado ? "Activar voz" : "Silenciar voz"}
            </button>
            <button type="button" onClick={desactivar} className="rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/35 transition-colors hover:bg-red-500/10 hover:text-red-300">
              Desactivar
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          if (!panelAbierto) { setPanelAbierto(true); return; }
          if (!wakeHabilitada && !capturando) { void activarWakePorClick(); return; }
          void alternarEscuchaManual();
        }}
        aria-label={capturando ? "Terminar de escuchar" : "Abrir el asistente Viking"}
        title="Asistente Viking"
        className={`relative flex h-14 w-14 items-center justify-center rounded-full border text-bg-primary shadow-glow-strong transition-transform active:scale-95 ${
          escuchando || capturando || fase === "saludando" || fase === "respondiendo" || fase === "generando_rutina"
            ? "border-accent bg-accent text-bg-primary viking-orb-listen"
            : "border-accent/40 bg-gradient-to-br from-accent-light to-accent-dark viking-orb-idle"
        } ${despertar ? "viking-wake" : ""}`}
      >
        {escuchando && <span className="viking-ring pointer-events-none absolute inset-0 rounded-full border border-accent/60" aria-hidden="true" />}
        {ocupado && !escuchando ? (
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-bg-primary/30 border-t-bg-primary" aria-hidden="true" />
        ) : (
          <IconoMicro muted={silenciado} />
        )}
        <span className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/15" aria-hidden="true" />
      </button>
    </div>
  );
}
