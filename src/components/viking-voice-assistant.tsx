"use client";

/**
 * Asistente de voz "Viking".
 *
 * - Solo coaches con Viking IA activa (acceso fresco por heartbeat).
 * - Solo escritorio Chrome (no mobile/PWA).
 * - Wake word local "Viking" con Vosk (WASM) desde Supabase Storage.
 * - Consultas rápidas: Groq. Generación de rutinas: endpoint existente (Gemini),
 *   con 1 crédito igual que la UI.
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

const POLL_MS = 60_000;
const MAX_GRABACION_MS = 15_000;
const SILENCIO_MS = 1800;
const RMS_VOZ = 0.018;
const CLAVE_ACTIVO = "viking-asistente-activo";
const CLAVE_SILENCIO = "viking-asistente-silenciado";
const CLAVE_WAKE = "viking-asistente-wake";

type Fase =
  | "inactivo"
  | "cargando_modelo"
  | "calibrando"
  | "esperando_wake"
  | "saludando"
  | "escuchando"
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
  escuchando: "Te escucho…",
  procesando: "Pensando…",
  respondiendo: "Respondiendo…",
  generando_rutina: "Generando la rutina…",
  error: "Algo salió mal.",
};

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

  const wakeRef = useRef<VikingWakeWord | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vadRafRef = useRef<number | null>(null);
  const vadAudioCtxRef = useRef<AudioContext | null>(null);
  const vadSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const vadAnalyserRef = useRef<AnalyserNode | null>(null);
  const vozDetectadaRef = useRef(false);
  const silencioDesdeRef = useRef<number | null>(null);
  const vadInicioRef = useRef(0);
  const faseRef = useRef<Fase>("inactivo");
  const silencioRef = useRef(false);
  const accesoRef = useRef(false);
  const wakeHabilitadaRef = useRef(false);
  const procesandoRef = useRef(false);
  const grabandoRef = useRef(false);
  const historialRef = useRef<MensajeChat[]>([]);
  const autoWakeIntentadoRef = useRef(false);
  const iniciarGrabacionRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => { faseRef.current = fase; }, [fase]);
  useEffect(() => { silencioRef.current = silenciado; }, [silenciado]);
  useEffect(() => { wakeHabilitadaRef.current = wakeHabilitada; }, [wakeHabilitada]);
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

  const limpiarVAD = useCallback(() => {
    if (vadRafRef.current) { cancelAnimationFrame(vadRafRef.current); vadRafRef.current = null; }
    try { vadSourceRef.current?.disconnect(); } catch {}
    try { vadAnalyserRef.current?.disconnect(); } catch {}
    vadSourceRef.current = null;
    vadAnalyserRef.current = null;
    const ctx = vadAudioCtxRef.current;
    vadAudioCtxRef.current = null;
    if (ctx && ctx.state !== "closed") { void ctx.close().catch(() => undefined); }
    vozDetectadaRef.current = false;
    silencioDesdeRef.current = null;
  }, []);

  const soltarMicrofono = useCallback(() => {
    const rec = recorderRef.current;
    if (rec) {
      try { rec.onstop = null; rec.onerror = null; if (rec.state !== "inactive") rec.stop(); } catch {}
    }
    recorderRef.current = null;
    try { streamRef.current?.getTracks().forEach((t) => t.stop()); } catch {}
    streamRef.current = null;
    chunksRef.current = [];
    grabandoRef.current = false;
    if (stopTimerRef.current) { clearTimeout(stopTimerRef.current); stopTimerRef.current = null; }
    limpiarVAD();
  }, [limpiarVAD]);

  const detenerEscucha = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try { rec.stop(); return; } catch {}
    }
    grabandoRef.current = false;
    if (faseRef.current === "escuchando") setFase(wakeHabilitadaRef.current ? "esperando_wake" : "inactivo");
  }, []);

  const suspenderWake = useCallback(async () => {
    try { await wakeRef.current?.suspend(); } catch {}
  }, []);

  const reanudarWake = useCallback(async () => {
    if (!wakeHabilitadaRef.current || !accesoRef.current || !activo) return;
    if (procesandoRef.current || grabandoRef.current) return;
    try {
      await wakeRef.current?.start();
      // start() puede volver mientras todavía calibra; en ese caso el
      // callback onStatus se encarga de pasar a esperando_wake.
      if (wakeRef.current?.getStatus() === "listening") {
        setFase("esperando_wake");
      }
    } catch {
      // El error ya se muestra por callback del wake.
    }
  }, [activo]);

  useEffect(() => {
    if (acceso && desktopChrome && esCoach) return;
    soltarMicrofono();
    cancelarHabla();
    void suspenderWake();
    setTranscripcion("");
    setRespuesta("");
    setError("");
    setFase("inactivo");
    setPanelAbierto(false);
    setNivel({ rms: 0, relativo: 0, calidad: "buena" });
    setCalibracion(null);
  }, [acceso, desktopChrome, esCoach, soltarMicrofono, suspenderWake]);

  useEffect(() => {
    return () => {
      soltarMicrofono();
      cancelarHabla();
      void wakeRef.current?.stop();
      wakeRef.current = null;
    };
  }, [soltarMicrofono]);

  const obtenerToken = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token ?? "";
  }, []);

  const hablarRespuesta = useCallback(async (texto: string) => {
    if (!texto) return;
    setFase("respondiendo");
    wakeRef.current?.pause();
    await hablar(texto, { muted: silencioRef.current });
    // La reanudación de la wake word la decide el flujo que llama (al terminar
    // de procesar), para no reactivarla mientras todavía hay trabajo pendiente.
    setFase(wakeHabilitadaRef.current ? "esperando_wake" : "inactivo");
  }, []);

  const generarRutinaPorVoz = useCallback(async (pedido: string) => {
    const token = await obtenerToken();
    if (!token) throw new Error("Tu sesión expiró. Volvé a entrar.");

    setFase("generando_rutina");
    setRespuesta("Generando la rutina para que la revises en el creador…");

    const res = await fetch("/api/routines/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        prompt: pedido,
        ejercicios: ejercicios.map((e) => ({ id: e.id, nombre: e.nombre, grupoMuscular: e.grupoMuscular })),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data?.iaCreditos) setEstado((prev) => ({ ...(prev ?? { acceso: true }), ...data.iaCreditos }));
      throw new Error(String(data?.error ?? "No se pudo generar la rutina."));
    }

    const dias = mapearDiasIA(data?.dias, ejercicios.map((e) => ({ id: e.id, nombre: e.nombre, grupoMuscular: e.grupoMuscular })), ejercicioTutoriales);
    if (dias.length === 0) {
      throw new Error("No pude armar la rutina con los ejercicios disponibles.");
    }

    const nombre = String(data?.nombreSugerido ?? "").trim() || "Rutina por voz";
    setVikingVoiceDraft({ nombre, dias });
    setEstado((prev) => prev ? { ...prev, disponibles: Math.max(0, Number(data?.iaCreditos?.disponibles ?? prev.disponibles ?? 0)), usadas: Number(data?.iaCreditos?.usadas ?? prev.usadas ?? 0), total: Number(data?.iaCreditos?.total ?? prev.total ?? 0) } : prev);

    const msg = "Listo. Armé la rutina y te la abrí en el creador para que la revises antes de guardarla.";
    setRespuesta(msg);
    await hablar(msg, { muted: silencioRef.current });
    router.push("/dashboard/rutinas");
  }, [ejercicioTutoriales, ejercicios, obtenerToken, router, setVikingVoiceDraft]);

  const procesarTexto = useCallback(async (texto: string) => {
    const limpio = texto.trim();
    if (!limpio) return;
    procesandoRef.current = true;
    setError("");
    setTranscripcion(limpio);
    setFase("procesando");
    wakeRef.current?.pause();

    const historialPrevio = historialRef.current.slice(-6);
    const userMsg: MensajeChat = { role: "user", content: limpio };
    const proxHistorial = [...historialRef.current, userMsg].slice(-8);
    setHistorial(proxHistorial);

    try {
      const token = await obtenerToken();
      if (!token) throw new Error("Tu sesión expiró. Volvé a entrar.");

      const res = await fetch("/api/assistant/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ mensaje: limpio, historial: historialPrevio }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(String(data?.error ?? "No pude responder en este momento."));
      }

      const respuestaTexto = String(data?.respuesta ?? "").trim() || "Listo.";
      const intent = data?.intent === "crear_rutina" ? "crear_rutina" : "consulta";
      const listo = data?.listo === true;
      const pedidoRutina = String(data?.pedido_rutina ?? "").trim();

      const assistantMsg: MensajeChat = { role: "assistant", content: respuestaTexto };
      setHistorial((h) => [...h, assistantMsg].slice(-8));
      setRespuesta(respuestaTexto);

      if (intent === "crear_rutina" && listo && pedidoRutina) {
        if (disponibles <= 0) {
          const sinCred = "No tenés generaciones disponibles para crear la rutina ahora. Podés pedirme ideas o ajustes, y la rutina se genera cuando tengas créditos.";
          const sinCredMsg: MensajeChat = { role: "assistant", content: sinCred };
          setRespuesta(sinCred);
          setHistorial((h) => [...h.slice(0, -1), sinCredMsg].slice(-8));
          await hablarRespuesta(sinCred);
          return;
        }
        await hablar(respuestaTexto, { muted: silencioRef.current });
        await generarRutinaPorVoz(pedidoRutina);
        return;
      }

      await hablarRespuesta(respuestaTexto);
    } catch (e: any) {
      const msg = String(e?.message ?? "No pude responder en este momento.");
      setError(msg);
      setFase("error");
      wakeRef.current?.pause();
      await hablar(msg, { muted: silencioRef.current }).catch(() => undefined);
    } finally {
      procesandoRef.current = false;
      if (wakeHabilitadaRef.current && accesoRef.current) {
        await reanudarWake();
      } else {
        setFase("inactivo");
      }
    }
  }, [disponibles, generarRutinaPorVoz, hablarRespuesta, obtenerToken, reanudarWake]);

  const transcribirBlob = useCallback(async (blob: Blob) => {
    setFase("procesando");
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

  const iniciarVAD = useCallback((stream: MediaStream, onSilencio: () => void) => {
    limpiarVAD();
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtx();
      vadAudioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      vadSourceRef.current = source;
      vadAnalyserRef.current = analyser;
      const data = new Uint8Array(analyser.fftSize);
      vozDetectadaRef.current = false;
      silencioDesdeRef.current = null;
      vadInicioRef.current = Date.now();

      const tick = () => {
        if (!vadAnalyserRef.current) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        const ahora = Date.now();
        if (rms > RMS_VOZ) {
          vozDetectadaRef.current = true;
          silencioDesdeRef.current = null;
        } else if (vozDetectadaRef.current) {
          if (silencioDesdeRef.current == null) silencioDesdeRef.current = ahora;
          if (ahora - silencioDesdeRef.current >= SILENCIO_MS) {
            onSilencio();
            return;
          }
        } else if (ahora - vadInicioRef.current >= 5000) {
          // No se detectó voz tras el saludo: cortamos para no grabar silencio.
          onSilencio();
          return;
        }
        vadRafRef.current = requestAnimationFrame(tick);
      };
      vadRafRef.current = requestAnimationFrame(tick);
    } catch {
      // Si VAD falla, queda el timeout máximo.
    }
  }, [limpiarVAD]);

  const iniciarGrabacionComando = useCallback(async () => {
    if (!accesoRef.current) return;
    wakeRef.current?.pause();
    setError("");
    setRespuesta("");
    setTranscripcion("");
    setFase("saludando");
    setDespertar(true);
    setTimeout(() => setDespertar(false), 900);

    try {
      await hablar("¿Sí, entrenador?", { muted: silencioRef.current });
      if (!accesoRef.current) return;

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        throw new Error("Tu navegador no soporta el micrófono.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      streamRef.current = stream;

      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t));
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data); };
      mr.onstop = async () => {
        if (stopTimerRef.current) { clearTimeout(stopTimerRef.current); stopTimerRef.current = null; }
        limpiarVAD();
        recorderRef.current = null;
        try { stream.getTracks().forEach((t) => t.stop()); } catch {}
        if (streamRef.current === stream) streamRef.current = null;
        const chunks = chunksRef.current;
        chunksRef.current = [];
        if (!chunks.length) {
          grabandoRef.current = false;
          setFase(wakeHabilitadaRef.current ? "esperando_wake" : "inactivo");
          if (wakeHabilitadaRef.current) void reanudarWake();
          return;
        }
        const blob = new Blob(chunks, { type: mime || "audio/webm" });
        try {
          const texto = await transcribirBlob(blob);
          if (!texto) {
            grabandoRef.current = false;
            const msg = "No te escuché bien. Probá de nuevo.";
            setError(msg);
            setFase("error");
            await hablar(msg, { muted: silencioRef.current }).catch(() => undefined);
            if (wakeHabilitadaRef.current) await reanudarWake();
            return;
          }
          grabandoRef.current = false;
          await procesarTexto(texto);
        } catch (e: any) {
          grabandoRef.current = false;
          const msg = String(e?.message ?? "No pude procesar tu pedido.");
          setError(msg);
          setFase("error");
          await hablar(msg, { muted: silencioRef.current }).catch(() => undefined);
          if (wakeHabilitadaRef.current) await reanudarWake();
        }
      };
      mr.onerror = () => {
        if (stopTimerRef.current) { clearTimeout(stopTimerRef.current); stopTimerRef.current = null; }
        limpiarVAD();
        recorderRef.current = null;
        grabandoRef.current = false;
        try { stream.getTracks().forEach((t) => t.stop()); } catch {}
        if (streamRef.current === stream) streamRef.current = null;
        setError("Error al grabar. Intentá de nuevo.");
        setFase("error");
        if (wakeHabilitadaRef.current) void reanudarWake();
      };

      recorderRef.current = mr;
      grabandoRef.current = true;
      mr.start();
      setFase("escuchando");
      iniciarVAD(stream, () => detenerEscucha());
      stopTimerRef.current = setTimeout(() => detenerEscucha(), MAX_GRABACION_MS);
    } catch (e: any) {
      grabandoRef.current = false;
      const nombre = String(e?.name ?? "");
      if (nombre === "NotAllowedError" || nombre === "SecurityError") {
        setError("Necesito permiso para usar el micrófono. Habilitalo desde el candado del navegador.");
      } else if (nombre === "NotFoundError") {
        setError("No encontramos un micrófono conectado.");
      } else {
        setError(String(e?.message ?? "No pude iniciar la escucha."));
      }
      setFase("error");
      if (wakeHabilitadaRef.current) void reanudarWake();
    }
  }, [detenerEscucha, hablar, iniciarVAD, limpiarVAD, procesarTexto, reanudarWake, transcribirBlob]);

  useEffect(() => {
    iniciarGrabacionRef.current = iniciarGrabacionComando;
  }, [iniciarGrabacionComando]);

  const asegurarWake = useCallback(async () => {
    if (!accesoRef.current) return;
    if (!wakeRef.current) {
      wakeRef.current = new VikingWakeWord({
        onWake: () => {
          setPanelAbierto(true);
          void iniciarGrabacionRef.current();
        },
        onStatus: (s) => {
          if (grabandoRef.current || procesandoRef.current) return;
          if (s === "loading") setFase("cargando_modelo");
          else if (s === "calibrating") setFase("calibrando");
          else if (s === "listening") setFase("esperando_wake");
          else if (s === "paused") { /* estado controlado por flujo */ }
          else if (s === "error") setFase("error");
        },
        onError: (msg) => { setError(msg); setFase("error"); },
        onLevel: (n) => setNivel(n),
        onCalibration: (c) => setCalibracion(c),
      });
    }
    setWakeHabilitada(true);
    wakeHabilitadaRef.current = true;
    try { window.localStorage.setItem(CLAVE_WAKE, "1"); } catch {}
    await wakeRef.current.start();
  }, []);

  // Visitas posteriores: si el coach ya activó la wake word en este equipo,
  // se retoma sola (no en la primera visita, para no pedir micrófono sin gesto).
  useEffect(() => {
    if (autoWakeIntentadoRef.current) return;
    if (!desktopChrome || !esCoach || !acceso || !activo || !wakeHabilitada) return;
    autoWakeIntentadoRef.current = true;
    void asegurarWake();
  }, [desktopChrome, esCoach, acceso, activo, wakeHabilitada, asegurarWake]);

  const alternarEscuchaManual = useCallback(async () => {
    if (["procesando", "respondiendo", "generando_rutina", "saludando", "calibrando"].includes(faseRef.current)) return;
    if (faseRef.current === "escuchando") { detenerEscucha(); return; }
    if (!accesoRef.current) { setError("Viking IA no está disponible en este momento."); setFase("error"); return; }
    setPanelAbierto(true);
    await iniciarGrabacionComando();
  }, [detenerEscucha, iniciarGrabacionComando]);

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
    soltarMicrofono();
    cancelarHabla();
    void suspenderWake();
    setWakeHabilitada(false);
    wakeHabilitadaRef.current = false;
    try { window.localStorage.setItem(CLAVE_WAKE, "0"); } catch {}
    setFase("inactivo");
    setPanelAbierto(false);
    setNivel({ rms: 0, relativo: 0, calidad: "buena" });
    setCalibracion(null);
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

  const escuchando = fase === "escuchando";
  const ocupado = ["procesando", "respondiendo", "generando_rutina", "saludando", "cargando_modelo", "calibrando"].includes(fase);
  const esperandoWake = fase === "esperando_wake";
  const etiquetaBoton = escuchando
    ? "Terminar y enviar"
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
              <IconoOnda activo={escuchando || esperandoWake || fase === "calibrando"} />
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
              {(escuchando || esperandoWake || fase === "calibrando") && (
                <span className="flex items-end gap-[2px]" aria-hidden="true">
                  {[0.4, 0.8, 0.55, 1].map((h, i) => (
                    <span key={i} className="viking-wave-bar w-[2px] rounded-full bg-accent" style={{ height: `${h * 12}px`, animationDelay: `${i * 100}ms` }} />
                  ))}
                </span>
              )}
              {error ? error : TEXTO_FASE[fase]}
            </p>

            {wakeHabilitada && (esperandoWake || fase === "calibrando") && (
              <div className="space-y-1.5 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-white/40">
                    {fase === "calibrando" ? "Calibrando micrófono" : "Nivel de micrófono"}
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
                    : calibracion?.mensaje ?? "Micrófono listo. Decí “Viking” o “Vaiking”."}
                </p>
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
              onClick={() => void (wakeHabilitada ? alternarEscuchaManual() : activarWakePorClick())}
              disabled={ocupado}
              className={`group flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold transition-all ${
                escuchando
                  ? "bg-accent/15 text-accent border border-accent/40"
                  : "bg-accent text-bg-primary border border-accent hover:bg-accent-light active:scale-[0.98]"
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {escuchando || esperandoWake || fase === "calibrando" ? <IconoOnda activo={escuchando} /> : <IconoMicro muted={silenciado} />}
              <span>{etiquetaBoton}</span>
            </button>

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
          if (!wakeHabilitada) { void activarWakePorClick(); return; }
          void alternarEscuchaManual();
        }}
        aria-label={escuchando ? "Terminar de escuchar" : "Abrir el asistente Viking"}
        title="Asistente Viking"
        className={`relative flex h-14 w-14 items-center justify-center rounded-full border text-bg-primary shadow-glow-strong transition-transform active:scale-95 ${
          escuchando || fase === "saludando" || fase === "respondiendo" || fase === "generando_rutina"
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
