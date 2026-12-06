"use client";

/**
 * Wake word local con Vosk (WASM).
 *
 * Modelo inglés pequeño 0.15 SIN gramática: el modelo elige libremente entre
 * todo su vocabulario. La gramática anterior (`["viking","biking","[unk]"]`)
 * era la causa principal de las activaciones falsas: forzaba a cualquier
 * conversación o ruido a decodificarse como una de esas dos palabras.
 *
 * Sobre la decodificación libre, la validación es estricta pero tolerante con
 * las confusiones reales del modelo (ver wake-match): acepta `viking`,
 * `vaiking`, `biking` y variantes fonéticas acotadas como `making`, `miking` o
 * `baking`, siempre al inicio, con confianza/duración plausibles y locución
 * corta. Los parciales activan cuando la variante está aislada o seguida de un
 * pedido de rutina claro; nunca una frase común que la contiene en el medio.
 *
 * No se usa AGC, normalización de picos, filtros ni cancelación de eco: las
 * pruebas con audio real mostraron que no mejoran y a veces degradan la
 * señal. El TTS no puede auto-disparar porque la wake se pausa antes de hablar.
 */

import {
  evaluarResultadoWake,
  evaluarTextoParcialWake,
  type PalabraVosk,
} from "./wake-match";

export type WakeWordStatus =
  | "idle"
  | "loading"
  | "calibrating"
  | "listening"
  | "paused"
  | "error";

export type WakeQuality = "buena" | "moderada" | "ruidosa";

export interface WakeCalibration {
  /** RMS mediano del ruido ambiente durante la calibración. */
  ruido: number;
  /** Umbral de voz calculado a partir del ruido ambiente. */
  umbralVoz: number;
  /** Estimación adaptativa del nivel habitual de voz. */
  nivelVoz: number;
  calidad: WakeQuality;
  mensaje: string;
}

export interface WakeLevel {
  rms: number;
  /** Nivel normalizado 0..1 para el indicador visual. */
  relativo: number;
  calidad: WakeQuality;
}

export interface WakeWordCallbacks {
  onWake: (texto: string) => void;
  onStatus?: (status: WakeWordStatus) => void;
  onError?: (mensaje: string) => void;
  onLevel?: (nivel: WakeLevel) => void;
  onCalibration?: (info: WakeCalibration) => void;
  onPartial?: (texto: string) => void;
}

const MODELO_URL =
  "https://xybyaiumxzwtrhggzwon.supabase.co/storage/v1/object/public/voice-models/vosk-model-small-en-us-0.15.tar.gz";

const SAMPLE_RATE = 16000;
const FRAME = 2048;
const CALIBRACION_MS = 900;
/** Evita re-disparos por la cola del TTS o por un segundo resultado de Vosk. */
const COOLDOWN_MS = 3000;
/** Ventana hacia atrás para medir la energía de la locución detectada. */
const VENTANA_ENERGIA_MS = 2000;
/**
 * Piso absoluto para exigir que hubo voz real y no un click. Se calibró con
 * voz normal/baja: 0.004 todavía descartaba micrófonos con ganancia baja, así
 * que se bajó a 0.0015. El ruido ambiente se sigue exigiendo por encima de la
 * calibración (ver `maybeWake`).
 */
const UMBRAL_ENERGIA_MIN = 0.0015;
/** Si el grafo deja de entregar frames, se intenta reactivar el audio. */
const WATCHDOG_MS = 2000;
const SIN_FRAMES_MS = 4000;
/** Cuánto debe sostenerse un parcial exactamente igual a la wake. */
const PARCIAL_ESTABLE_MS = 260;

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

type VoskModule = any;

interface MuestraNivel {
  t: number;
  rms: number;
}

export class VikingWakeWord {
  private cb: WakeWordCallbacks;
  private status: WakeWordStatus = "idle";
  private model: any = null;
  private modelPromise: Promise<any> | null = null;
  private recognizer: any = null;
  private audioCtx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private gain: GainNode | null = null;
  private stream: MediaStream | null = null;
  private paused = false;
  private destroyed = false;
  private wakeConsumida = false;
  private cooldownUntil = 0;
  /** Seguimiento del parcial que podría ser sólo la wake. */
  private parcialWakeToken: string | null = null;
  private parcialWakeDesde = 0;
  private parcialWakeHits = 0;
  private calibrating = false;
  private calibFrames: number[] = [];
  private calibInicio = 0;
  private ultimoRms = 0;
  private picoVoz = 0;
  private niveles: MuestraNivel[] = [];
  private calibracion: WakeCalibration = {
    ruido: 0.002,
    umbralVoz: 0.008,
    nivelVoz: 0,
    calidad: "buena",
    mensaje: "Calibrando micrófono…",
  };
  private ultimoNivelEmitido = 0;
  private ultimaCalibEmitida = 0;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private ultimoFrameEn = 0;
  private startPromise: Promise<void> | null = null;
  private generation = 0;
  private vosk: VoskModule | null = null;

  constructor(cb: WakeWordCallbacks) {
    this.cb = cb;
  }

  getStatus() {
    return this.status;
  }

  /** Stream crudo del micrófono, reutilizable por la captura del comando. */
  getStream(): MediaStream | null {
    return this.stream?.active ? this.stream : null;
  }

  getCalibration(): WakeCalibration {
    return { ...this.calibracion };
  }

  private setStatus(s: WakeWordStatus) {
    if (this.status === s) return;
    this.status = s;
    this.cb.onStatus?.(s);
  }

  private emitError(msg: string) {
    if (this.destroyed) return;
    const yaEnError = this.status === "error";
    this.setStatus("error");
    // Evita repetir avisos y suspensiones si Vosk emite varios errores.
    if (!yaEnError) this.cb.onError?.(msg);
  }

  async start(): Promise<void> {
    if (this.destroyed) return;
    // Si la pestaña estuvo en segundo plano, el AudioContext puede quedar
    // suspendido aunque el estado siga en "listening". Reanudarlo acá evita
    // que la wake deje de responder sin necesidad de refrescar la página.
    if (this.audioCtx?.state === "suspended") {
      await this.audioCtx.resume().catch(() => undefined);
    }
    if (this.status === "listening" || this.status === "calibrating") return;
    // Tras un pause() el modelo y el grafo siguen vivos: reanudar sin
    // reconstruir el modelo ni volver a pedir permiso.
    if (
      this.status === "paused" &&
      this.model &&
      this.audioCtx &&
      this.audioCtx.state !== "closed" &&
      this.stream?.active
    ) {
      this.resume();
      return;
    }
    if (this.startPromise) return this.startPromise;
    this.startPromise = this._start().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async _start(): Promise<void> {
    const gen = ++this.generation;
    this.paused = false;
    this.setStatus("loading");
    try {
      if (!this.vosk) {
        const mod: any = await import("vosk-browser");
        this.vosk = mod?.default ?? mod;
      }
      if (this.destroyed || gen !== this.generation) return;

      if (!this.modelPromise) {
        const modelPromise = Promise.resolve(this.vosk.createModel(MODELO_URL))
          .then((m: any) => {
            this.model = m;
            return m;
          })
          .catch((e: any) => {
            this.modelPromise = null;
            throw e;
          });
        // Evita un "unhandled rejection" mientras se espera el permiso de
        // micrófono; el error real se propaga al await de más abajo.
        modelPromise.catch(() => undefined);
        this.modelPromise = modelPromise;
      }

      if (!this.stream || !this.stream.active) {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            // Señal cruda: en las pruebas AGC, noiseSuppression y
            // normalización no mejoraron la detección y a veces la
            // degradaron. La wake se pausa antes de cada TTS, así que no
            // hace falta echoCancellation para evitar el auto-disparo.
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 1,
            sampleRate: { ideal: SAMPLE_RATE },
          },
        });
      }
      if (this.destroyed || gen !== this.generation) {
        this.liberarStream();
        return;
      }

      // Si el permiso se revoca en caliente, avisamos en vez de quedarnos
      // escuchando un stream muerto. Ignoramos el `ended` de un stop propio
      // comparando la instancia: al suspender, `this.stream` pasa a null.
      const streamActual = this.stream;
      streamActual?.getAudioTracks?.().forEach((track) => {
        track.onended = () => {
          if (this.destroyed || this.stream !== streamActual) return;
          this.emitError(
            "Se perdió el acceso al micrófono. Volvé a activar el asistente."
          );
        };
      });

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!this.audioCtx || this.audioCtx.state === "closed") {
        try {
          this.audioCtx = new AudioCtx({
            sampleRate: SAMPLE_RATE,
            latencyHint: "interactive",
          });
        } catch {
          // Algunos dispositivos no aceptan forzar 16 kHz; el resampler
          // interno se encarga del fallback.
          this.audioCtx = new AudioCtx();
        }
      }
      if (this.audioCtx.state === "suspended") {
        await this.audioCtx.resume().catch(() => undefined);
      }
      if (this.destroyed || gen !== this.generation) return;

      this.teardownGraph();

      this.source = this.audioCtx.createMediaStreamSource(this.stream);
      this.processor = this.audioCtx.createScriptProcessor(FRAME, 1, 1);
      this.gain = this.audioCtx.createGain();
      this.gain.gain.value = 0; // el grafo se mantiene vivo sin reproducir el micrófono

      this.calibrating = true;
      this.calibFrames = [];
      this.calibInicio = performance.now();
      this.picoVoz = 0;
      this.wakeConsumida = false;
      this.cooldownUntil = 0;
      this.niveles = [];
      this.resetParcialWake();

      this.processor.onaudioprocess = (ev: AudioProcessingEvent) => {
        if (this.destroyed) return;
        this.procesarFrame(ev.inputBuffer.getChannelData(0));
      };

      this.source.connect(this.processor);
      this.processor.connect(this.gain);
      this.gain.connect(this.audioCtx.destination);

      this.ultimoFrameEn = performance.now();
      this.iniciarWatchdog();

      this.setStatus("calibrating");
      this.emitCalibracion(true);

      const model = await this.modelPromise;
      if (this.destroyed) {
        // stop() ocurrió mientras el modelo terminaba de cargar.
        try {
          model?.terminate?.();
        } catch {
          // Ignorado.
        }
        this.model = null;
        this.modelPromise = null;
        return;
      }
      if (gen !== this.generation) return;
      if (!this.stream || !this.audioCtx) {
        // suspend() se ejecutó mientras cargaba el modelo.
        this.setStatus("paused");
        return;
      }

      this.crearReconocedor(model);
      this.intentarActivar();
    } catch (e: any) {
      console.error("[VikingWakeWord] start error", e);
      this.detenerWatchdog();
      this.destruirReconocedor();
      this.teardownGraph();
      this.liberarStream();
      if (this.audioCtx && this.audioCtx.state !== "closed") {
        try {
          await this.audioCtx.close();
        } catch {
          // Ignorado.
        }
      }
      this.audioCtx = null;
      this.calibrating = false;
      this.calibFrames = [];

      const name = String(e?.name ?? "");
      if (name === "NotAllowedError" || name === "SecurityError") {
        this.emitError("Necesito permiso para usar el micrófono.");
      } else if (name === "NotFoundError") {
        this.emitError("No encontramos un micrófono conectado.");
      } else {
        this.emitError("No se pudo iniciar la escucha de la palabra clave.");
      }
      throw e;
    }
  }

  private procesarFrame(input: Float32Array) {
    if (this.destroyed || !input.length) return;
    this.ultimoFrameEn = performance.now();

    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
    const rms = Math.sqrt(sum / input.length);
    this.ultimoRms = rms;

    const ahora = performance.now();

    this.niveles.push({ t: ahora, rms });
    const desde = ahora - VENTANA_ENERGIA_MS - 500;
    while (this.niveles.length && this.niveles[0].t < desde) this.niveles.shift();

    if (this.calibrating) {
      this.calibFrames.push(rms);
      if (ahora - this.calibInicio >= CALIBRACION_MS) this.finalizarCalibracion();
    } else if (rms >= this.calibracion.umbralVoz) {
      // Estimación adaptativa del volumen habitual de voz. No se exige
      // que el usuario grite ni que repita la palabra.
      this.picoVoz = Math.max(rms, this.picoVoz * 0.995);
      const nivelVoz = Math.max(this.picoVoz, this.calibracion.umbralVoz * 2);
      if (
        Math.abs(nivelVoz - this.calibracion.nivelVoz) /
          Math.max(nivelVoz, 1e-6) >
        0.12
      ) {
        this.calibracion = { ...this.calibracion, nivelVoz };
        this.emitCalibracion(false);
      }
    } else {
      this.picoVoz *= 0.999;
    }

    if (ahora - this.ultimoNivelEmitido >= 80) {
      this.ultimoNivelEmitido = ahora;
      this.emitNivel(rms);
    }

    if (this.paused || this.calibrating || !this.recognizer) return;

    try {
      this.recognizer.acceptWaveformFloat(this.a16k(input), SAMPLE_RATE);
    } catch {
      // Un frame malo no debe romper el grafo de audio.
    }
  }

  private a16k(input: Float32Array) {
    const rate = this.audioCtx?.sampleRate ?? SAMPLE_RATE;
    if (rate === SAMPLE_RATE || !input.length) return input;

    // Fallback por si el dispositivo no acepta un AudioContext de 16 kHz.
    const ratio = rate / SAMPLE_RATE;
    const outLen = Math.max(1, Math.floor(input.length / ratio));
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      const a = input[i0] ?? 0;
      const b = input[Math.min(i0 + 1, input.length - 1)] ?? a;
      out[i] = a * (1 - frac) + b * frac;
    }
    return out;
  }

  private finalizarCalibracion() {
    this.calibrating = false;

    const orden = [...this.calibFrames].sort((a, b) => a - b);
    const mediana = orden.length
      ? orden[Math.floor(orden.length / 2)]
      : 0.002;
    const ruido = Math.max(0.0005, mediana);
    const umbralVoz = clamp(ruido * 2.5, 0.008, 0.06);
    const calidad: WakeQuality =
      ruido > 0.03 ? "ruidosa" : ruido > 0.012 ? "moderada" : "buena";
    const mensaje =
      calidad === "ruidosa"
        ? "Hay ruido de fondo. Igual escucho “Viking”; si falla, acercate un poco."
        : calidad === "moderada"
        ? "Micrófono listo (ruido moderado). Decí “Viking” o “Vaiking”."
        : "Micrófono listo. Decí “Viking” o “Vaiking”.";

    this.calibracion = {
      ruido,
      umbralVoz,
      nivelVoz: Math.max(this.picoVoz, umbralVoz * 2),
      calidad,
      mensaje,
    };
    this.calibFrames = [];
    this.emitCalibracion(true);
    if (!this.recognizer) {
      // La calibración terminó antes que la descarga del modelo.
      if (!this.paused) this.setStatus("loading");
      return;
    }
    this.intentarActivar();
  }

  private emitNivel(rms: number) {
    const ref = Math.max(
      this.calibracion.nivelVoz,
      this.calibracion.umbralVoz * 2,
      0.02,
    );
    const relativo = clamp(
      (rms - this.calibracion.ruido) /
        Math.max(0.001, ref - this.calibracion.ruido),
      0,
      1,
    );
    this.cb.onLevel?.({
      rms,
      relativo,
      calidad: this.calibracion.calidad,
    });
  }

  private emitCalibracion(forzar: boolean) {
    const ahora = performance.now();
    if (!forzar && ahora - this.ultimaCalibEmitida < 1200) return;
    this.ultimaCalibEmitida = ahora;
    this.cb.onCalibration?.({ ...this.calibracion });
  }

  private crearReconocedor(model: any) {
    this.destruirReconocedor();
    this.niveles = [];
    this.resetParcialWake();

    // Sin gramática: ver la explicación al inicio del archivo.
    const rec = new model.KaldiRecognizer(SAMPLE_RATE);
    try {
      rec.setWords(true);
    } catch {
      // Sin palabras no podemos medir confianza/duración: wake-match valida
      // por texto y sólo acepta si la wake cierra la locución.
    }

    rec.on("result", (message: any) => {
      if (
        this.destroyed ||
        this.paused ||
        this.calibrating ||
        this.recognizer !== rec
      ) {
        return;
      }
      const result = message?.result;
      const texto = String(result?.text ?? "").trim();
      if (!texto) return;
      this.resetParcialWake();

      const palabras: PalabraVosk[] = Array.isArray(result?.result)
        ? result.result
        : [];
      const evaluacion = evaluarResultadoWake(texto, palabras);
      // Se registran TODOS los finales (aceptados y rechazados) para poder
      // diagnosticar qué escucha Vosk con el micrófono real. `console.debug`
      // sólo aparece con el nivel detallado activo.
      console.debug(
        "[VikingWakeWord] final",
        evaluacion.ok ? "OK" : evaluacion.motivo,
        JSON.stringify(texto).slice(0, 160)
      );
      if (!evaluacion.ok) {
        return;
      }

      this.maybeWake(evaluacion.token ?? "viking", evaluacion.confianza ?? 0);
    });

    rec.on("partialresult", (message: any) => {
      if (
        this.destroyed ||
        this.paused ||
        this.calibrating ||
        this.recognizer !== rec
      ) {
        return;
      }
      const partial = String(message?.result?.partial ?? "").trim();
      if (partial) this.cb.onPartial?.(partial);

      // Activación temprana y acotada: sólo si el parcial ES la wake (con
      // muletillas opcionales) y todavía no apareció el pedido. Así no se
      // pierde el caso "Viking, generame..." y no se dispara por una frase
      // ambiental que contiene la palabra en el medio.
      const evaluacion = evaluarTextoParcialWake(partial);
      if (!evaluacion.ok || !evaluacion.token) {
        this.resetParcialWake();
        return;
      }

      const ahora = performance.now();
      // Exigimos que la wake se sostenga como último token durante un margen
      // real: un parcial fugaz de "viking" dentro de una conversación no
      // alcanza. Si deja de ser exactamente la wake, el reset lo descarta.
      if (this.parcialWakeToken !== evaluacion.token) {
        this.parcialWakeToken = evaluacion.token;
        this.parcialWakeHits = 1;
        this.parcialWakeDesde = ahora;
        return;
      }
      this.parcialWakeHits++;
      if (
        this.parcialWakeHits >= 2 &&
        ahora - this.parcialWakeDesde >= PARCIAL_ESTABLE_MS
      ) {
        this.resetParcialWake();
        this.maybeWake(evaluacion.token, 0.45);
      }
    });

    rec.on("error", (message: any) => {
      if (this.recognizer !== rec) return;
      this.emitError(
        String(message?.error ?? "El reconocimiento de voz se detuvo."),
      );
    });

    this.recognizer = rec;
  }

  private maybeWake(token: string, confianza: number) {
    if (this.destroyed || this.paused || this.calibrating) return;
    if (this.wakeConsumida) return;

    const ahora = performance.now();
    if (ahora < this.cooldownUntil) return;

    // Puerta de energía: exige que en los últimos 2 s haya habido voz real.
    // No exige gritar, pero sí descarta clicks, golpes y ruido de fondo.
    const desde = ahora - VENTANA_ENERGIA_MS;
    let pico = 0;
    for (const muestra of this.niveles) {
      if (muestra.t >= desde && muestra.rms > pico) pico = muestra.rms;
    }
    const minimo = Math.max(
      this.calibracion.ruido * 1.15,
      UMBRAL_ENERGIA_MIN
    );
    if (pico < minimo) {
      console.debug(
        "[VikingWakeWord] energía insuficiente",
        pico.toFixed(4),
        "<",
        minimo.toFixed(4)
      );
      return;
    }

    this.wakeConsumida = true;
    this.cooldownUntil = ahora + COOLDOWN_MS;
    console.debug("[VikingWakeWord] wake válida", token, confianza.toFixed(2));
    this.cb.onWake(token);
  }

  private intentarActivar() {
    if (this.destroyed || this.paused || this.calibrating) return;
    if (!this.recognizer || !this.stream?.active || !this.audioCtx) return;
    this.setStatus("listening");
  }

  /**
   * Vigila que el AudioContext siga corriendo y entregando frames. Chrome
   * suspende el contexto al ocultar la pestaña o después de algunos TTS; sin
   * esto la wake queda "escuchando" pero sorda hasta refrescar la página.
   */
  private iniciarWatchdog() {
    if (this.watchdog || this.destroyed) return;
    this.watchdog = setInterval(() => {
      if (this.destroyed || this.paused || this.calibrating) return;
      const ctx = this.audioCtx;
      if (!ctx || ctx.state === "closed") return;

      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
        return;
      }

      const ahora = performance.now();
      if (
        this.ultimoFrameEn > 0 &&
        ahora - this.ultimoFrameEn > SIN_FRAMES_MS
      ) {
        // El contexto dice "running" pero el grafo no entrega audio. Se
        // registra y se reintenta; el próximo gesto del usuario también
        // fuerza la reanudación desde el componente.
        console.debug(
          "[VikingWakeWord] sin frames de audio, reactivando contexto"
        );
        this.ultimoFrameEn = ahora;
        void ctx.resume().catch(() => undefined);
      }
    }, WATCHDOG_MS);
  }

  private detenerWatchdog() {
    if (!this.watchdog) return;
    clearInterval(this.watchdog);
    this.watchdog = null;
  }

  pause() {
    this.paused = true;
    // Descartamos el reconocedor para no arrastrar audio viejo ni disparar
    // dos veces. Se recrea al reanudar.
    this.destruirReconocedor();
    this.resetParcialWake();
    this.wakeConsumida = true;
    if (this.status !== "idle" && this.status !== "error") {
      this.setStatus("paused");
    }
  }

  resume() {
    if (this.destroyed) return;
    if (!this.audioCtx || !this.stream?.active) {
      void this.start();
      return;
    }
    if (this.audioCtx.state === "suspended") {
      void this.audioCtx.resume().catch(() => undefined);
    }
    this.paused = false;
    this.wakeConsumida = false;
    // Cooldown corto: deja decaer la cola del TTS sin bloquear la siguiente
    // activación cuando el coach vuelve a decir "Viking" enseguida.
    this.cooldownUntil = performance.now() + 500;
    this.niveles = [];
    this.ultimoFrameEn = performance.now();
    this.resetParcialWake();
    this.iniciarWatchdog();
    if (this.model && !this.recognizer) {
      this.crearReconocedor(this.model);
    }
    if (this.recognizer && !this.calibrating) this.setStatus("listening");
  }

  private resetParcialWake() {
    this.parcialWakeToken = null;
    this.parcialWakeHits = 0;
    this.parcialWakeDesde = 0;
  }

  private destruirReconocedor() {
    const rec = this.recognizer;
    this.recognizer = null;
    try {
      rec?.remove?.();
    } catch {
      // Ignorado.
    }
  }

  private liberarStream() {
    try {
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // Ignorado.
    }
    this.stream = null;
  }

  async stop() {
    this.generation++;
    this.destroyed = true;
    this.paused = true;
    this.detenerWatchdog();
    this.teardownGraph();
    this.destruirReconocedor();
    this.liberarStream();
    try {
      if (this.audioCtx && this.audioCtx.state !== "closed") {
        await this.audioCtx.close();
      }
    } catch {
      // Ignorado.
    }
    this.audioCtx = null;
    this.calibrating = false;
    this.calibFrames = [];
    const model = this.model;
    this.model = null;
    this.modelPromise = null;
    try {
      model?.terminate?.();
    } catch {
      // Ignorado.
    }
    this.cb.onLevel?.({
      rms: 0,
      relativo: 0,
      calidad: this.calibracion.calidad,
    });
    this.setStatus("idle");
  }

  /** Libera micrófono/grafo pero conserva el modelo cargado para reanudar rápido. */
  async suspend() {
    this.generation++;
    this.paused = true;
    this.detenerWatchdog();
    this.teardownGraph();
    this.destruirReconocedor();
    this.liberarStream();
    try {
      if (this.audioCtx && this.audioCtx.state !== "closed") {
        await this.audioCtx.close();
      }
    } catch {
      // Ignorado.
    }
    this.audioCtx = null;
    this.calibrating = false;
    this.calibFrames = [];
    if (this.status !== "error") this.setStatus("idle");
  }

  private teardownGraph() {
    try {
      this.processor?.disconnect();
    } catch {}
    try {
      this.source?.disconnect();
    } catch {}
    try {
      this.gain?.disconnect();
    } catch {}
    this.processor = null;
    this.source = null;
    this.gain = null;
  }
}
