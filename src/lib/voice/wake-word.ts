"use client";

/**
 * Wake word local con Vosk (WASM).
 *
 * Modelo inglés pequeño 0.15 + gramática restringida. El modelo inglés
 * reconoce la pronunciación inglesa ("viking") y la española ("vaiking")
 * como el token "biking"; la gramática impide que otras palabras parecidas
 * se cuelen y el matching sólo acepta esos dos tokens exactos.
 *
 * No se usa AGC, normalización de picos, filtros ni cancelación de eco: las
 * pruebas con audio real mostraron que no mejoran y a veces degradan la
 * señal. El TTS no puede auto-disparar porque la wake se pausa antes de hablar.
 */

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

// "biking" es la interpretación acústica que hace el modelo inglés de
// "Vaiking". La gramática evita que "vikingo", "bikini", "vinilo", etc.
// entren como candidatos.
const GRAMATICA = JSON.stringify(["viking", "biking", "[unk]"]);
const SAMPLE_RATE = 16000;
const FRAME = 2048;
const CALIBRACION_MS = 900;
const COOLDOWN_MS = 3000;
const CONFIANZA_MIN = 0.45;
const TOKENS_WAKE = new Set(["viking", "biking"]);

function normToken(s: string) {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function tokensDe(texto: string) {
  return String(texto ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

function tieneWake(texto: string) {
  return tokensDe(texto).some((t) => TOKENS_WAKE.has(t));
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

type VoskModule = any;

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
  private calibrating = false;
  private calibFrames: number[] = [];
  private calibInicio = 0;
  private ultimoRms = 0;
  private picoVoz = 0;
  private calibracion: WakeCalibration = {
    ruido: 0.002,
    umbralVoz: 0.008,
    nivelVoz: 0,
    calidad: "buena",
    mensaje: "Calibrando micrófono…",
  };
  private ultimoNivelEmitido = 0;
  private ultimaCalibEmitida = 0;
  private startPromise: Promise<void> | null = null;
  private generation = 0;
  private vosk: VoskModule | null = null;

  constructor(cb: WakeWordCallbacks) {
    this.cb = cb;
  }

  getStatus() {
    return this.status;
  }

  private setStatus(s: WakeWordStatus) {
    if (this.status === s) return;
    this.status = s;
    this.cb.onStatus?.(s);
  }

  private emitError(msg: string) {
    if (this.destroyed) return;
    this.setStatus("error");
    this.cb.onError?.(msg);
  }

  async start(): Promise<void> {
    if (this.destroyed) return;
    if (this.status === "listening" || this.status === "calibrating") return;
    // Tras un pause() el modelo y el grafo siguen vivos: reanudar sin
    // reconstruir el modelo ni volver a pedir permiso.
    if (
      this.status === "paused" &&
      this.model &&
      this.audioCtx &&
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

      this.processor.onaudioprocess = (ev: AudioProcessingEvent) => {
        if (this.destroyed) return;
        this.procesarFrame(ev.inputBuffer.getChannelData(0));
      };

      this.source.connect(this.processor);
      this.processor.connect(this.gain);
      this.gain.connect(this.audioCtx.destination);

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

    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
    const rms = Math.sqrt(sum / input.length);
    this.ultimoRms = rms;

    const ahora = performance.now();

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

    const rec = new model.KaldiRecognizer(SAMPLE_RATE, GRAMATICA);
    try {
      rec.setWords(true);
    } catch {
      // No crítico: el matching por texto sigue funcionando.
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
      if (texto) this.cb.onPartial?.(texto);

      const palabras: any[] = Array.isArray(result?.result) ? result.result : [];
      const porConfianza = palabras.some((w) => {
        const token = normToken(String(w?.word ?? ""));
        return (
          TOKENS_WAKE.has(token) &&
          Number(w?.conf ?? 0) >= CONFIANZA_MIN
        );
      });
      const porTexto = palabras.length === 0 && tieneWake(texto);

      if (porConfianza || porTexto) this.maybeWake(texto || "viking");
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
      if (!partial) return;
      this.cb.onPartial?.(partial);
      if (tieneWake(partial)) this.maybeWake(partial);
    });

    rec.on("error", (message: any) => {
      if (this.recognizer !== rec) return;
      this.emitError(
        String(message?.error ?? "El reconocimiento de voz se detuvo."),
      );
    });

    this.recognizer = rec;
  }

  private maybeWake(texto: string) {
    if (this.destroyed || this.paused || this.calibrating) return;
    if (this.wakeConsumida) return;

    const ahora = performance.now();
    if (ahora < this.cooldownUntil) return;

    // Puerta de nivel calibrada: evita que un ruido o un click dispare la
    // wake word, sin exigir hablar más fuerte de lo normal.
    if (this.ultimoRms < this.calibracion.umbralVoz * 0.5) return;
    if (!tieneWake(texto)) return;

    this.wakeConsumida = true;
    this.cooldownUntil = ahora + COOLDOWN_MS;
    this.cb.onWake(texto.trim() || "viking");
  }

  private intentarActivar() {
    if (this.destroyed || this.paused || this.calibrating) return;
    if (!this.recognizer || !this.stream?.active || !this.audioCtx) return;
    this.setStatus("listening");
  }

  pause() {
    this.paused = true;
    // Descartamos el reconocedor para no arrastrar audio viejo ni disparar
    // dos veces por partial + result. Se recrea al reanudar.
    this.destruirReconocedor();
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
    this.paused = false;
    this.wakeConsumida = false;
    this.cooldownUntil = performance.now() + 900; // cola del TTS
    if (this.model && !this.recognizer) {
      this.crearReconocedor(this.model);
    }
    if (this.recognizer && !this.calibrating) this.setStatus("listening");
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
