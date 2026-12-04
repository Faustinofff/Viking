"use client";

/**
 * Captura del comando del entrenador con endpointing inteligente.
 *
 * Vive separada del componente para que la máquina de estados de audio sea
 * explícita:
 *
 *   esperando_voz -> escuchando -> transcribiendo
 *        ^                |              |
 *        |                v              v
 *        +---- continuando (si la frase parece incompleta)
 *
 * Reglas:
 * - No se envía nada hasta confirmar que hubo voz real y que la frase terminó.
 * - Pausas de hasta ~2.2 s no cortan el pedido.
 * - Si el entrenador sigue hablando mientras transcribimos, el audio NO se
 *   pierde: un grabador de continuidad arranca en el mismo instante en que se
 *   cierra el segmento. Si la frase quedó incompleta se promueve ese buffer y
 *   se une la transcripción.
 * - Si el entrenador no habla, se cancela en silencio (sin llamar a ninguna IA).
 * - Un tope duro evita quedar escuchando para siempre.
 */

import {
  combinarTranscripciones,
  evaluarComando,
  fraseIncompleta,
} from "./command-logic";
import type { WakeCalibration, WakeLevel } from "./wake-word";

export type CommandCaptureState =
  | "esperando_voz"
  | "escuchando"
  | "continuando"
  | "transcribiendo";

export type CommandCancelReason = "sin_voz" | "silencio" | "cancelado" | "error";

export interface CommandCaptureResult {
  texto: string;
  duracionMs: number;
  segmentos: number;
}

export interface CommandCaptureOptions {
  stream: MediaStream;
  calibracion: WakeCalibration;
  transcribir: (blob: Blob) => Promise<string>;
  onComplete: (resultado: CommandCaptureResult) => void;
  onCancel: (motivo: CommandCancelReason) => void;
  onError?: (mensaje: string) => void;
  onState?: (estado: CommandCaptureState) => void;
  onLevel?: (nivel: WakeLevel) => void;
  esperaVozMs?: number;
  silencioBaseMs?: number;
  silencioCortoMs?: number;
  esperaContinuacionMs?: number;
  maxMs?: number;
}

/** Silencio que se tolera tras hablar antes de cerrar el segmento. */
const SILENCIO_BASE_MS = 2200;
/** Más paciencia si el entrenador habló muy poco (frase probablemente cortada). */
const SILENCIO_CORTO_MS = 3600;
/** Ventana extra para retomar cuando la frase quedó incompleta. */
const ESPERA_CONTINUACION_MS = 6000;
/** Espera inicial para que el entrenador empiece a hablar tras el saludo. */
const ESPERA_VOZ_MS = 6000;
/** Tope duro de toda la captura (incluidas continuaciones). */
const MAX_MS = 30_000;
/** Ventana extra para detectar que el entrenador retoma tras una pausa larga. */
const GRACIA_FIN_MS = 800;
/** Voz mínima dentro de la gracia para considerarla una continuación real. */
const VOZ_MIN_CONTINUACION_MS = 220;
/** Debajo de esto la locución se considera demasiado corta para confiar. */
const VOZ_CORTA_MS = 1200;
/** Un webm/opus real de una palabra supera este tamaño. */
const MIN_BLOB_BYTES = 1500;
/** Máximo de segmentos que se pueden unir para un mismo pedido. */
const MAX_SEGMENTOS = 4;

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

/** Umbral de voz para la captura: algo más permisivo que la wake word. */
export function umbralComando(calibracion: WakeCalibration): number {
  return clamp(calibracion.ruido * 1.8 + 0.004, 0.008, 0.045);
}

export class VikingCommandCapture {
  private opts: CommandCaptureOptions;
  private umbral: number;

  private estado:
    | "inactivo"
    | "esperando_voz"
    | "grabando"
    | "transcribiendo" = "inactivo";
  private terminado = false;
  private transcribiendo = false;
  private forzarAlTerminar = false;
  private grabandoSegmento = false;

  private inicioGlobal = 0;
  private inicioSegmento = 0;
  private continuacionDesde = 0;
  private ultimoFrame = 0;
  private ultimaVoz = 0;
  private silencioDesde: number | null = null;
  private vozSegmento = 0;
  private vozTotalMs = 0;
  private esperandoContinuacion = false;
  private intentosInvalidos = 0;
  private segmentos = 0;
  private partes: string[] = [];

  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private data: Float32Array<ArrayBuffer> | null = null;
  private raf: number | null = null;

  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private mime = "";

  // Grabador provisional que arranca al cerrar un segmento. Su audio se usa
  // sólo si la frase quedó incompleta; si la frase estaba completa se descarta.
  private bufferRecorder: MediaRecorder | null = null;
  private bufferChunks: Blob[] = [];
  private bufferMime = "";
  private bufferInicio = 0;
  private bufferVozMs = 0;
  private bufferUltimaVoz = 0;
  private bufferActivo = false;

  constructor(opts: CommandCaptureOptions) {
    this.opts = opts;
    this.umbral = umbralComando(opts.calibracion);
  }

  getEstado() {
    return this.estado;
  }

  async start(): Promise<void> {
    if (this.terminado || this.estado !== "inactivo") return;
    this.inicioGlobal = performance.now();
    this.ultimoFrame = this.inicioGlobal;
    this.continuacionDesde = this.inicioGlobal;
    this.partes = [];
    this.vozTotalMs = 0;
    this.intentosInvalidos = 0;
    this.segmentos = 0;

    try {
      const AudioCtx =
        window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: "interactive" });
      if (this.ctx.state === "suspended") {
        await this.ctx.resume().catch(() => undefined);
      }
      this.source = this.ctx.createMediaStreamSource(this.opts.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.2;
      this.source.connect(this.analyser);
      this.data = new Float32Array(this.analyser.fftSize);
    } catch {
      this.fallar("No pude preparar el micrófono para escuchar tu pedido.");
      return;
    }

    if (this.terminado) return;
    this.iniciarSegmento(false);
    this.raf = requestAnimationFrame(this.tick);
  }

  /** El entrenador tocó "Terminar y enviar": cierra y procesa lo dicho. */
  terminarAhora() {
    if (this.terminado) return;
    if (this.transcribiendo) {
      this.forzarAlTerminar = true;
      return;
    }
    if (this.grabandoSegmento) {
      void this.cerrarSegmento(true);
      return;
    }
    this.cancelar("cancelado");
  }

  cancelar(motivo: CommandCancelReason = "cancelado") {
    if (this.terminado) return;
    this.limpiar();
    this.opts.onCancel(motivo);
  }

  private mimeSoportado(): string | null {
    if (typeof MediaRecorder === "undefined") return null;
    return (
      [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg",
      ].find((t) => MediaRecorder.isTypeSupported(t)) ?? null
    );
  }

  private iniciarSegmento(continuando: boolean) {
    if (this.terminado) return;
    this.segmentos++;
    this.inicioSegmento = performance.now();
    this.vozSegmento = 0;
    this.silencioDesde = null;
    this.ultimaVoz = 0;
    this.esperandoContinuacion = continuando;
    this.continuacionDesde = performance.now();
    this.estado = "esperando_voz";
    this.opts.onState?.(continuando ? "continuando" : "esperando_voz");

    if (typeof MediaRecorder === "undefined") {
      this.fallar("Tu navegador no soporta la grabación de audio.");
      return;
    }

    try {
      const mime = this.mimeSoportado();
      const rec = new MediaRecorder(
        this.opts.stream,
        mime ? { mimeType: mime } : undefined
      );
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onerror = () => this.fallar("Error al grabar el pedido.");
      this.recorder = rec;
      this.chunks = chunks;
      this.mime = mime || "audio/webm";
      this.grabandoSegmento = true;
      rec.start();
    } catch {
      this.fallar("No pude empezar a grabar tu pedido.");
    }
  }

  /** Arranca ya mismo un grabador para no perder la continuación. */
  private iniciarBuffer() {
    if (this.terminado || this.bufferActivo) return;
    if (typeof MediaRecorder === "undefined") return;
    try {
      const mime = this.mimeSoportado();
      const rec = new MediaRecorder(
        this.opts.stream,
        mime ? { mimeType: mime } : undefined
      );
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onerror = () => undefined;
      rec.start();
      this.bufferRecorder = rec;
      this.bufferChunks = chunks;
      this.bufferMime = mime || "audio/webm";
      this.bufferInicio = performance.now();
      this.bufferVozMs = 0;
      this.bufferUltimaVoz = 0;
      this.bufferActivo = true;
    } catch {
      // Si no se puede abrir el buffer, la captura sigue con el fallback.
      this.bufferActivo = false;
    }
  }

  /** Convierte el buffer provisional en el segmento activo. */
  private promoverBuffer(): boolean {
    if (!this.bufferRecorder) return false;
    const teniaVoz = this.bufferVozMs > 0;
    this.recorder = this.bufferRecorder;
    this.chunks = this.bufferChunks;
    this.mime = this.bufferMime;
    this.bufferRecorder = null;
    this.bufferChunks = [];
    this.bufferMime = "";
    this.bufferActivo = false;

    this.segmentos++;
    this.inicioSegmento = this.bufferInicio;
    this.vozSegmento = this.bufferVozMs;
    this.vozTotalMs += this.bufferVozMs;
    this.ultimaVoz = this.bufferUltimaVoz;
    this.silencioDesde = teniaVoz ? this.bufferUltimaVoz : null;
    this.esperandoContinuacion = true;
    this.continuacionDesde = performance.now();
    this.grabandoSegmento = true;
    this.estado = teniaVoz ? "grabando" : "esperando_voz";
    this.opts.onState?.(teniaVoz ? "escuchando" : "continuando");
    return true;
  }

  private tick = () => {
    if (this.terminado) return;

    const ahora = performance.now();
    const dt = Math.min(120, Math.max(0, ahora - this.ultimoFrame));
    this.ultimoFrame = ahora;
    const rms = this.leerRms();
    this.opts.onLevel?.(this.construirNivel(rms));

    // Energía del buffer de continuidad (se mide aunque estemos transcribiendo).
    if (this.bufferActivo && rms >= this.umbral) {
      this.bufferVozMs += dt;
      this.bufferUltimaVoz = ahora;
    }

    if (!this.grabandoSegmento) {
      this.raf = requestAnimationFrame(this.tick);
      return;
    }

    if (rms >= this.umbral) {
      this.vozTotalMs += dt;
      this.vozSegmento += dt;
      this.ultimaVoz = ahora;
      this.silencioDesde = null;
      if (this.estado === "esperando_voz") {
        this.estado = "grabando";
        this.opts.onState?.("escuchando");
      }
    } else if (this.estado === "grabando") {
      if (this.silencioDesde == null) this.silencioDesde = ahora;
      const limite =
        this.vozTotalMs < VOZ_CORTA_MS
          ? this.opts.silencioCortoMs ?? SILENCIO_CORTO_MS
          : this.opts.silencioBaseMs ?? SILENCIO_BASE_MS;
      if (ahora - this.silencioDesde >= limite) {
        void this.cerrarSegmento(false);
      }
    } else if (
      this.estado === "esperando_voz" &&
      this.esperandoContinuacion
    ) {
      const espera = this.opts.esperaContinuacionMs ?? ESPERA_CONTINUACION_MS;
      if (ahora - this.continuacionDesde >= espera) {
        this.cancelar("silencio");
        return;
      }
    }

    if (
      !this.esperandoContinuacion &&
      this.estado === "esperando_voz" &&
      ahora - this.inicioGlobal >= (this.opts.esperaVozMs ?? ESPERA_VOZ_MS)
    ) {
      this.cancelar("sin_voz");
      return;
    }

    if (ahora - this.inicioGlobal >= (this.opts.maxMs ?? MAX_MS)) {
      void this.cerrarSegmento(true);
    }

    this.raf = requestAnimationFrame(this.tick);
  };

  private async cerrarSegmento(forzar: boolean): Promise<void> {
    if (this.terminado) return;
    if (this.transcribiendo) {
      if (forzar) this.forzarAlTerminar = true;
      return;
    }

    this.transcribiendo = true;
    this.grabandoSegmento = false;
    this.estado = "transcribiendo";
    this.opts.onState?.("transcribiendo");

    const rec = this.recorder;
    const chunks = this.chunks;
    const mime = this.mime;
    this.recorder = null;
    this.chunks = [];

    // Arrancamos la continuidad ANTES de esperar la red: si el entrenador
    // reanuda la frase mientras transcribimos, ese audio queda registrado.
    if (!forzar) this.iniciarBuffer();

    const blob = await this.detenerGrabador(rec, chunks, mime);
    if (this.terminado) return;

    let texto = "";
    if (blob && blob.size >= MIN_BLOB_BYTES) {
      try {
        texto = String(await this.opts.transcribir(blob)).trim();
      } catch (e: any) {
        this.transcribiendo = false;
        await this.descartarBuffer();
        this.fallar(String(e?.message ?? "No pude transcribir tu pedido."));
        return;
      }
    }
    if (this.terminado) return;

    if (texto) this.partes.push(texto);
    const combinado = combinarTranscripciones(this.partes);
    const evaluacion = evaluarComando(combinado);
    const duracion = performance.now() - this.inicioGlobal;
    const forzado = forzar || this.forzarAlTerminar;
    this.forzarAlTerminar = false;

    // Nada de pedido: el silencio, el saludo o una cancelación no van a la IA.
    if (
      !forzado &&
      (evaluacion.motivo === "cancelar" || evaluacion.motivo === "saludo") &&
      !this.partes.some((p) => evaluarComando(p).valido)
    ) {
      await this.descartarBuffer();
      this.cancelar(
        evaluacion.motivo === "cancelar" ? "cancelado" : "silencio"
      );
      return;
    }

    const completa = evaluacion.valido && !fraseIncompleta(evaluacion.texto);

    if (completa && !forzado) {
      // Aunque la frase parezca completa, damos una ventana corta por si el
      // entrenador retoma después de una pausa larga (2-3 s). Si habla, se
      // promueve el buffer y se une la transcripción en lugar de ignorarla.
      const retomo = await this.esperarVozBuffer(
        GRACIA_FIN_MS,
        VOZ_MIN_CONTINUACION_MS
      );
      if (this.terminado) return;
      if (this.forzarAlTerminar) {
        this.forzarAlTerminar = false;
        await this.descartarBuffer();
        this.completar(evaluacion.texto, duracion);
        return;
      }
      if (
        retomo &&
        this.bufferActivo &&
        this.segmentos < MAX_SEGMENTOS
      ) {
        this.transcribiendo = false;
        if (this.promoverBuffer()) return;
      }
      await this.descartarBuffer();
      this.completar(evaluacion.texto, duracion);
      return;
    }

    if (forzado) {
      await this.descartarBuffer();
      if (evaluacion.valido) {
        this.completar(evaluacion.texto, duracion);
      } else {
        this.cancelar("silencio");
      }
      return;
    }

    const invalido =
      evaluacion.motivo === "vacio" ||
      evaluacion.motivo === "corto" ||
      evaluacion.motivo === "ruido";
    const puedeSeguir =
      duracion < (this.opts.maxMs ?? MAX_MS) - 1200 &&
      this.segmentos < MAX_SEGMENTOS;

    // Frase válida pero inconclusa ("...para"): esperar la continuación.
    // Texto inválido y muy corto: dar una sola oportunidad más, siempre que
    // haya habido poca voz (probablemente el reconocimiento se cortó).
    const reintentarInvalido =
      invalido &&
      this.intentosInvalidos < 1 &&
      this.vozTotalMs + this.bufferVozMs < 3000;

    if (puedeSeguir && (evaluacion.valido || reintentarInvalido)) {
      if (invalido) this.intentosInvalidos++;
      this.transcribiendo = false;
      if (this.bufferActivo && this.promoverBuffer()) return;
      this.iniciarSegmento(true);
      return;
    }

    // Si quedó incompleto y no siguió, no se manda un pedido a medias.
    await this.descartarBuffer();
    this.cancelar("silencio");
  }

  /**
   * Espera hasta `ms` a que el buffer registre al menos `minVozMs` de voz
   * nueva. Devuelve true si el entrenador retomó la frase.
   */
  private esperarVozBuffer(ms: number, minVozMs: number): Promise<boolean> {
    const inicio = performance.now();
    return new Promise((resolve) => {
      const chequear = () => {
        if (this.terminado || this.forzarAlTerminar) {
          resolve(false);
          return;
        }
        // Incluye la voz que ya haya entrado mientras transcribíamos.
        if (this.bufferVozMs >= minVozMs) {
          resolve(true);
          return;
        }
        if (performance.now() - inicio >= ms) {
          resolve(false);
          return;
        }
        setTimeout(chequear, 40);
      };
      chequear();
    });
  }

  private completar(texto: string, duracionMs: number) {
    if (this.terminado) return;
    const limpio = texto.trim();
    if (!limpio) {
      this.cancelar("silencio");
      return;
    }
    this.limpiar();
    this.opts.onComplete({
      texto: limpio,
      duracionMs,
      segmentos: this.segmentos,
    });
  }

  private fallar(mensaje: string) {
    if (this.terminado) return;
    this.limpiar();
    this.opts.onError?.(mensaje);
    this.opts.onCancel("error");
  }

  private limpiar() {
    this.terminado = true;
    this.grabandoSegmento = false;
    if (this.raf != null) {
      cancelAnimationFrame(this.raf);
      this.raf = null;
    }
    this.soltarGrabador(this.recorder);
    this.recorder = null;
    this.chunks = [];
    this.soltarGrabador(this.bufferRecorder);
    this.bufferRecorder = null;
    this.bufferChunks = [];
    this.bufferMime = "";
    this.bufferActivo = false;
    try {
      this.source?.disconnect();
    } catch {}
    try {
      this.analyser?.disconnect();
    } catch {}
    this.source = null;
    this.analyser = null;
    this.data = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== "closed") {
      void ctx.close().catch(() => undefined);
    }
  }

  private soltarGrabador(rec: MediaRecorder | null) {
    if (!rec) return;
    try {
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.onerror = null;
      if (rec.state !== "inactive") rec.stop();
    } catch {
      // Ignorado.
    }
  }

  private async descartarBuffer(): Promise<void> {
    const rec = this.bufferRecorder;
    const chunks = this.bufferChunks;
    const mime = this.bufferMime;
    this.bufferRecorder = null;
    this.bufferChunks = [];
    this.bufferMime = "";
    this.bufferActivo = false;
    if (!rec) return;
    await this.detenerGrabador(rec, chunks, mime);
  }

  private detenerGrabador(
    rec: MediaRecorder | null,
    chunks: Blob[],
    mime: string
  ): Promise<Blob | null> {
    return new Promise((resolve) => {
      let resuelto = false;
      const finalizar = () => {
        if (resuelto) return;
        resuelto = true;
        resolve(
          chunks.length
            ? new Blob(chunks, { type: mime || "audio/webm" })
            : null
        );
      };
      if (!rec || rec.state === "inactive") {
        finalizar();
        return;
      }
      rec.onstop = finalizar;
      rec.onerror = finalizar;
      try {
        rec.stop();
      } catch {
        finalizar();
      }
    });
  }

  private leerRms(): number {
    if (!this.analyser || !this.data) return 0;
    try {
      this.analyser.getFloatTimeDomainData(this.data);
    } catch {
      return 0;
    }
    let sum = 0;
    for (let i = 0; i < this.data.length; i++) {
      const v = this.data[i];
      sum += v * v;
    }
    return Math.sqrt(sum / this.data.length);
  }

  private construirNivel(rms: number): WakeLevel {
    const { ruido, nivelVoz, umbralVoz, calidad } = this.opts.calibracion;
    const ref = Math.max(nivelVoz, umbralVoz * 2, 0.02);
    const relativo = clamp(
      (rms - ruido) / Math.max(0.001, ref - ruido),
      0,
      1
    );
    return { rms, relativo, calidad };
  }
}
