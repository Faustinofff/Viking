"use client";

/**
 * Asistente de voz "Viking" (Fase 1).
 *
 * - Solo se renderiza para coaches con Viking IA activa y créditos disponibles.
 * - Consulta el estado real cada minuto (y al volver el foco) y se apaga solo
 *   si el acceso se revoca o se agotan las generaciones.
 * - La Fase 1 cubre el shell visual, la voz (TTS), el permiso de micrófono y el
 *   dictado protegido. La wake word local llega en la Fase 2.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useAppStore } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { cancelarHabla, hablar, preferirVozEspanol, soporteTTS } from "@/lib/voice/speech";

const POLL_MS = 60_000;
const MAX_GRABACION_MS = 12_000;
const CLAVE_ACTIVO = "viking-asistente-activo";
const CLAVE_SILENCIO = "viking-asistente-silenciado";

type Fase = "inactivo" | "preparando" | "saludando" | "escuchando" | "procesando" | "error";

interface EstadoUso {
  acceso: boolean;
  motivo?: string;
  disponibles?: number;
  total?: number;
  usadas?: number;
  renovacion?: string | null;
  periodo_fin?: string | null;
}

const TEXTO_FASE: Record<Fase, string> = {
  inactivo: "Tocá el micrófono y contame qué rutina necesitás.",
  preparando: "Preparando el micrófono…",
  saludando: "¿Sí, entrenador?",
  escuchando: "Te escucho…",
  procesando: "Transcribiendo tu pedido…",
  error: "Algo salió mal.",
};

function IconoOnda({ activo = false }: { activo?: boolean }) {
  return (
    <span className="flex items-end gap-[3px]" aria-hidden="true">
      {[0.45, 0.9, 0.6, 1, 0.5].map((altura, i) => (
        <span
          key={i}
          className={`w-[3px] rounded-full ${activo ? "bg-current" : "bg-current opacity-60"}`}
          style={{
            height: `${altura * 18}px`,
            animationDelay: activo ? `${i * 90}ms` : undefined,
          }}
        />
      ))}
    </span>
  );
}

function IconoMicro({ muted = false }: { muted?: boolean }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="h-5 w-5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="2.5" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <line x1="12" y1="18" x2="12" y2="21.5" />
      <line x1="8.5" y1="21.5" x2="15.5" y2="21.5" />
      {muted && <line x1="4" y1="4" x2="20" y2="20" />}
    </svg>
  );
}

export default function VikingVoiceAssistant() {
  const usuarioActual = useAppStore((s) => s.usuarioActual);
  const esCoach = usuarioActual?.rol === "coach";

  const [estado, setEstado] = useState<EstadoUso | null>(null);
  const [fase, setFase] = useState<Fase>("inactivo");
  const [panelAbierto, setPanelAbierto] = useState(false);
  const [activo, setActivo] = useState(true);
  const [silenciado, setSilenciado] = useState(false);
  const [despertar, setDespertar] = useState(false);
  const [transcripcion, setTranscripcion] = useState("");
  const [error, setError] = useState("");

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const faseRef = useRef<Fase>("inactivo");
  const silencioRef = useRef(false);
  const accesoRef = useRef(false);

  useEffect(() => {
    faseRef.current = fase;
  }, [fase]);

  useEffect(() => {
    silencioRef.current = silenciado;
  }, [silenciado]);

  // Preferencias locales (activado / silenciado) sin desajustes de hidratación.
  useEffect(() => {
    try {
      if (window.localStorage.getItem(CLAVE_ACTIVO) === "0") setActivo(false);
      if (window.localStorage.getItem(CLAVE_SILENCIO) === "1") setSilenciado(true);
    } catch {
      // Sin localStorage: se usan los valores por defecto.
    }
  }, []);

  // Las voces del navegador cargan de forma asíncrona.
  useEffect(() => {
    if (!soporteTTS()) return;
    const refrescar = () => void preferirVozEspanol();
    refrescar();
    try {
      window.speechSynthesis.addEventListener("voiceschanged", refrescar);
      return () => window.speechSynthesis.removeEventListener("voiceschanged", refrescar);
    } catch {
      return;
    }
  }, []);

  const cargarEstado = useCallback(async () => {
    if (!esCoach || !usuarioActual?.id) {
      setEstado(null);
      return;
    }
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) {
        setEstado(null);
        return;
      }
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
    } catch {
      // Sin red se conserva el último estado conocido; el próximo latido reintenta.
    }
  }, [esCoach, usuarioActual?.id]);

  // Heartbeat + revalidación al volver el foco o la pestaña.
  useEffect(() => {
    if (!esCoach) return;
    void cargarEstado();
    const id = setInterval(() => void cargarEstado(), POLL_MS);
    const alVolver = () => {
      if (document.visibilityState === "visible") void cargarEstado();
    };
    window.addEventListener("focus", alVolver);
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", alVolver);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [esCoach, cargarEstado]);

  const acceso = estado?.acceso === true && Math.max(0, Number(estado?.disponibles ?? 0)) > 0;
  const disponibles = Math.max(0, Number(estado?.disponibles ?? 0));
  const total = Math.max(0, Number(estado?.total ?? 0));

  useEffect(() => {
    accesoRef.current = acceso;
  }, [acceso]);

  const soltarMicrofono = useCallback(() => {
    const rec = recorderRef.current;
    if (rec) {
      try {
        rec.onstop = null;
        rec.onerror = null;
        if (rec.state !== "inactive") rec.stop();
      } catch {
        // Ya estaba detenido.
      }
    }
    recorderRef.current = null;
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {
      // Stream ya cerrado.
    }
    streamRef.current = null;
    chunksRef.current = [];
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
  }, []);

  const detenerEscucha = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
        return;
      } catch {
        // Se fuerza la limpieza abajo.
      }
    }
    setFase("inactivo");
  }, []);

  // Corte inmediato por pérdida de acceso o al desmontar.
  useEffect(() => {
    if (acceso) return;
    soltarMicrofono();
    cancelarHabla();
    setTranscripcion("");
    setError("");
    setFase("inactivo");
    setPanelAbierto(false);
  }, [acceso, soltarMicrofono]);

  useEffect(() => {
    return () => {
      soltarMicrofono();
      cancelarHabla();
    };
  }, [soltarMicrofono]);

  const obtenerStream = useCallback(async (): Promise<MediaStream> => {
    if (streamRef.current && streamRef.current.active) return streamRef.current;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      throw new Error("Tu navegador no soporta el micrófono. Probá con Chrome en computadora.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    streamRef.current = stream;
    return stream;
  }, []);

  const transcribir = useCallback(
    async (blob: Blob) => {
      setFase("procesando");
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        if (!token) {
          setError("Tu sesión expiró. Volvé a entrar.");
          setFase("error");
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
          setError(String(data?.error ?? "No se pudo transcribir tu pedido."));
          setFase("error");
          if (res.status === 401 || res.status === 403 || res.status === 429) void cargarEstado();
          return;
        }
        const texto = String(data?.text ?? "").trim();
        if (!texto) {
          setError("No te escuché. Probá de nuevo, un poco más cerca del micrófono.");
          setFase("error");
          return;
        }
        setTranscripcion(texto);
        setError("");
        setFase("inactivo");
        // Confirmación breve. En la Fase 3 acá se interpreta y se genera la rutina.
        await hablar("Listo, entrenador.", { muted: silencioRef.current });
      } catch (e: any) {
        setError(String(e?.message ?? "No se pudo transcribir tu pedido."));
        setFase("error");
      }
    },
    [cargarEstado]
  );

  const iniciarGrabacion = useCallback(async () => {
    const stream = streamRef.current;
    if (!stream) {
      setError("No pudimos acceder al micrófono.");
      setFase("error");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setError("Tu navegador no puede grabar audio. Probá con Chrome.");
      setFase("error");
      return;
    }

    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find(
      (t) => MediaRecorder.isTypeSupported(t)
    );
    let mr: MediaRecorder;
    try {
      mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    } catch {
      setError("No pudimos iniciar la grabación. Probá con Chrome.");
      setFase("error");
      return;
    }

    chunksRef.current = [];
    mr.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    mr.onstop = () => {
      if (stopTimerRef.current) {
        clearTimeout(stopTimerRef.current);
        stopTimerRef.current = null;
      }
      recorderRef.current = null;
      // Liberamos el micrófono en cuanto termina la grabación: la app no
      // mantiene el stream abierto mientras espera la transcripción.
      try {
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        // Stream ya cerrado.
      }
      if (streamRef.current === stream) streamRef.current = null;
      const chunks = chunksRef.current;
      chunksRef.current = [];
      if (!chunks.length) {
        setFase("inactivo");
        return;
      }
      const blob = new Blob(chunks, { type: mime || "audio/webm" });
      void transcribir(blob);
    };
    mr.onerror = () => {
      if (stopTimerRef.current) {
        clearTimeout(stopTimerRef.current);
        stopTimerRef.current = null;
      }
      recorderRef.current = null;
      try {
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        // Stream ya cerrado.
      }
      if (streamRef.current === stream) streamRef.current = null;
      setError("Error al grabar. Intentá de nuevo.");
      setFase("error");
    };

    recorderRef.current = mr;
    try {
      mr.start();
    } catch {
      recorderRef.current = null;
      setError("No pudimos iniciar la grabación. Probá con Chrome.");
      setFase("error");
      return;
    }
    setFase("escuchando");
    stopTimerRef.current = setTimeout(() => detenerEscucha(), MAX_GRABACION_MS);
  }, [detenerEscucha, transcribir]);

  const alternarEscucha = useCallback(async () => {
    if (faseRef.current === "procesando" || faseRef.current === "preparando" || faseRef.current === "saludando") return;
    if (faseRef.current === "escuchando") {
      detenerEscucha();
      return;
    }
    if (!accesoRef.current) {
      setError("Viking IA no está disponible en este momento.");
      setFase("error");
      return;
    }

    setPanelAbierto(true);
    setError("");
    setTranscripcion("");
    setFase("preparando");
    setDespertar(true);
    setTimeout(() => setDespertar(false), 900);

    try {
      await obtenerStream();
      if (!silencioRef.current) {
        setFase("saludando");
        await hablar("¿Sí, entrenador?", { muted: silencioRef.current });
      }
      if (!accesoRef.current) {
        setFase("inactivo");
        return;
      }
      await iniciarGrabacion();
    } catch (e: any) {
      const nombre = String(e?.name ?? "");
      if (nombre === "NotAllowedError" || nombre === "SecurityError") {
        setError("Necesito permiso para usar el micrófono. Habilitalo desde el candado del navegador.");
      } else if (nombre === "NotFoundError") {
        setError("No encontramos un micrófono conectado.");
      } else {
        setError(String(e?.message ?? "No pudimos iniciar el asistente."));
      }
      setFase("error");
    }
  }, [detenerEscucha, iniciarGrabacion, obtenerStream]);

  const alternarSilencio = () => {
    setSilenciado((prev) => {
      const nuevo = !prev;
      try {
        window.localStorage.setItem(CLAVE_SILENCIO, nuevo ? "1" : "0");
      } catch {
        // Sin persistencia: aplica solo en esta sesión.
      }
      if (nuevo) cancelarHabla();
      return nuevo;
    });
  };

  const desactivar = () => {
    soltarMicrofono();
    cancelarHabla();
    setFase("inactivo");
    setPanelAbierto(false);
    setActivo(false);
    try {
      window.localStorage.setItem(CLAVE_ACTIVO, "0");
    } catch {
      // Sin persistencia: el botón fantasma permite reactivarlo en esta sesión.
    }
  };

  const reactivar = () => {
    setActivo(true);
    setPanelAbierto(true);
    try {
      window.localStorage.setItem(CLAVE_ACTIVO, "1");
    } catch {
      // Ignorado.
    }
    void cargarEstado();
  };

  if (!esCoach || !estado || !acceso) return null;

  if (!activo) {
    return (
      <button
        type="button"
        onClick={reactivar}
        aria-label="Activar el asistente de voz Viking"
        title="Activar asistente Viking"
        className="fixed bottom-24 right-4 md:bottom-6 md:right-6 z-[60] flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-bg-secondary/80 text-white/25 backdrop-blur-xl transition-all hover:text-accent hover:border-accent/40"
      >
        <IconoMicro muted />
      </button>
    );
  }

  const escuchando = fase === "escuchando";
  const ocupado = fase === "procesando" || fase === "preparando" || fase === "saludando";
  const etiquetaBoton = escuchando
    ? "Terminar y transcribir"
    : fase === "procesando"
    ? "Transcribiendo…"
    : fase === "preparando" || fase === "saludando"
    ? "Un segundo…"
    : "Hablar con Viking";

  return (
    <div className="fixed bottom-24 right-4 md:bottom-6 md:right-6 z-[60] flex flex-col items-end gap-3">
      {panelAbierto && (
        <div
          role="dialog"
          aria-label="Asistente de voz Viking"
          className="w-[334px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-9rem)] overflow-y-auto hide-scrollbar rounded-3xl border border-accent/25 bg-[#0B0F10]/95 shadow-[0_18px_60px_rgba(0,0,0,0.55)] backdrop-blur-2xl animate-fade-in"
        >
          <div className="relative flex items-center gap-3 border-b border-white/[0.06] px-4 py-3.5">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/60 to-transparent" />
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl border border-accent/30 bg-accent/10 text-accent">
              <IconoOnda activo={escuchando} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold tracking-wide text-white">Viking</p>
              <p className="text-[11px] text-white/40">Asistente de voz</p>
            </div>
            {total > 0 && (
              <span className="rounded-full border border-accent/20 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold text-accent">
                {disponibles}/{total}
              </span>
            )}
            <button
              type="button"
              onClick={() => setPanelAbierto(false)}
              aria-label="Cerrar el asistente"
              className="rounded-full p-1 text-white/35 transition-colors hover:text-white/80"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          <div className="space-y-3 px-4 py-4">
            <p className="flex items-center gap-2 text-xs leading-relaxed text-white/60" aria-live="polite">
              {escuchando && (
                <span className="flex items-end gap-[2px]" aria-hidden="true">
                  {[0.4, 0.8, 0.55, 1].map((h, i) => (
                    <span
                      key={i}
                      className="viking-wave-bar w-[2px] rounded-full bg-accent"
                      style={{ height: `${h * 12}px`, animationDelay: `${i * 100}ms` }}
                    />
                  ))}
                </span>
              )}
              {fase === "error" && error ? error : TEXTO_FASE[fase]}
            </p>

            {transcripcion && (
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.035] px-3 py-2.5">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-accent/80">Tu pedido</p>
                <p className="text-xs leading-relaxed text-white/80">{transcripcion}</p>
              </div>
            )}

            <button
              type="button"
              onClick={() => void alternarEscucha()}
              disabled={ocupado}
              className={`group flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold transition-all ${
                escuchando
                  ? "bg-accent/15 text-accent border border-accent/40"
                  : "bg-accent text-bg-primary border border-accent hover:bg-accent-light active:scale-[0.98]"
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {escuchando ? <IconoOnda activo /> : <IconoMicro muted={silenciado} />}
              <span>{etiquetaBoton}</span>
            </button>

            {silenciado && (
              <p className="text-center text-[10px] text-white/35">La voz está silenciada: solo se muestra el texto.</p>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] px-3 py-2.5">
            <button
              type="button"
              onClick={alternarSilencio}
              className="rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/45 transition-colors hover:bg-white/[0.05] hover:text-white/80"
            >
              {silenciado ? "Activar voz" : "Silenciar voz"}
            </button>
            <button
              type="button"
              onClick={desactivar}
              className="rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/35 transition-colors hover:bg-red-500/10 hover:text-red-300"
            >
              Desactivar
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          if (!panelAbierto) {
            setPanelAbierto(true);
            return;
          }
          void alternarEscucha();
        }}
        aria-label={escuchando ? "Terminar de escuchar" : "Abrir el asistente Viking"}
        title="Asistente Viking"
        className={`relative flex h-14 w-14 items-center justify-center rounded-full border text-bg-primary shadow-glow-strong transition-transform active:scale-95 ${
          escuchando || fase === "saludando"
            ? "border-accent bg-accent text-bg-primary viking-orb-listen"
            : "border-accent/40 bg-gradient-to-br from-accent-light to-accent-dark viking-orb-idle"
        } ${despertar ? "viking-wake" : ""}`}
      >
        {escuchando && (
          <span className="viking-ring pointer-events-none absolute inset-0 rounded-full border border-accent/60" aria-hidden="true" />
        )}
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
