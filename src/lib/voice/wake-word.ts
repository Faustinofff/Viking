"use client";

export type WakeWordStatus = "idle" | "loading" | "listening" | "paused" | "error";

export interface WakeWordCallbacks {
  onWake: (texto: string) => void;
  onStatus?: (status: WakeWordStatus) => void;
  onError?: (mensaje: string) => void;
  onLevel?: (rms: number) => void;
  onPartial?: (texto: string) => void;
}

const MODELO_URL =
  "https://xybyaiumxzwtrhggzwon.supabase.co/storage/v1/object/public/voice-models/vosk-model-small-es-0.3.tar.gz";

const WAKE_RE = /\b(viking|viquin|vikin|biking|baiking|biquin|vikingo|wiking)\b/i;

function normTexto(s: string) {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function contieneWakeWord(texto: string): boolean {
  const n = normTexto(texto);
  if (!n) return false;
  if (WAKE_RE.test(n)) return true;
  // Tolerancia extra: palabras cercanas por distancia simple de edición corta.
  const tokens = n.split(" ").filter(Boolean);
  for (const t of tokens) {
    if (t.length < 4 || t.length > 8) continue;
    if (levenshtein(t, "viking") <= 2) return true;
  }
  return false;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

type VoskModule = any;

export class VikingWakeWord {
  private cb: WakeWordCallbacks;
  private status: WakeWordStatus = "idle";
  private model: any = null;
  private recognizer: any = null;
  private audioCtx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private gain: GainNode | null = null;
  private stream: MediaStream | null = null;
  private paused = false;
  private destroyed = false;
  private wakeCooldownUntil = 0;
  private loadingPromise: Promise<void> | null = null;
  private vosk: VoskModule | null = null;

  constructor(cb: WakeWordCallbacks) {
    this.cb = cb;
  }

  getStatus() {
    return this.status;
  }

  private setStatus(s: WakeWordStatus) {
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
    if (this.status === "listening") return;
    // Tras un pause() el grafo sigue vivo: reanudar sin reconstruir el modelo.
    if (this.status === "paused" && this.recognizer) {
      this.resume();
      return;
    }
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = this._start().finally(() => {
      this.loadingPromise = null;
    });
    return this.loadingPromise;
  }

  private async _start(): Promise<void> {
    this.setStatus("loading");
    try {
      if (!this.vosk) {
        const mod: any = await import("vosk-browser");
        this.vosk = mod?.default ?? mod;
      }
      if (this.destroyed) return;

      if (!this.model) {
        this.model = await this.vosk.createModel(MODELO_URL);
      }
      if (this.destroyed) return;

      if (!this.stream || !this.stream.active) {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
      }
      if (this.destroyed) return;

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!this.audioCtx || this.audioCtx.state === "closed") {
        // 16kHz es lo que espera el modelo; Chrome re-muestrea si hace falta.
        this.audioCtx = new AudioCtx({ sampleRate: 16000 });
      }
      if (this.audioCtx.state === "suspended") {
        await this.audioCtx.resume().catch(() => undefined);
      }

      this.teardownGraph();

      this.recognizer = new this.model.KaldiRecognizer(this.audioCtx.sampleRate);
      // Vocabulario acotado mejora mucho la detección de la wake word en modelos chicos.
      try {
        this.recognizer.setWords?.(false);
      } catch {
        // No crítico.
      }

      this.recognizer.on("result", (message: any) => {
        if (this.destroyed || this.paused) return;
        const texto = String(message?.result?.text ?? "").trim();
        if (texto) this.cb.onPartial?.(texto);
        this.maybeWake(texto);
      });
      this.recognizer.on("partialresult", (message: any) => {
        if (this.destroyed || this.paused) return;
        const partial = String(message?.result?.partial ?? "").trim();
        if (partial) {
          this.cb.onPartial?.(partial);
          this.maybeWake(partial);
        }
      });

      this.source = this.audioCtx.createMediaStreamSource(this.stream);
      this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
      this.gain = this.audioCtx.createGain();
      this.gain.gain.value = 0; // evita eco por el grafo

      this.processor.onaudioprocess = (ev: AudioProcessingEvent) => {
        if (this.destroyed || this.paused) return;
        try {
          const input = ev.inputBuffer.getChannelData(0);
          // Nivel RMS para VAD visual/externo.
          let sum = 0;
          for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
          const rms = Math.sqrt(sum / input.length);
          this.cb.onLevel?.(rms);
          this.recognizer?.acceptWaveform(ev.inputBuffer);
        } catch {
          // Evitar romper el audio graph por un frame malo.
        }
      };

      this.source.connect(this.processor);
      this.processor.connect(this.gain);
      this.gain.connect(this.audioCtx.destination);

      this.paused = false;
      this.setStatus("listening");
    } catch (e: any) {
      console.error("[VikingWakeWord] start error", e);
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

  private maybeWake(texto: string) {
    if (!texto) return;
    const now = Date.now();
    if (now < this.wakeCooldownUntil) return;
    if (!contieneWakeWord(texto)) return;
    this.wakeCooldownUntil = now + 2500;
    try {
      this.recognizer?.reset?.();
    } catch {
      // Ignorado.
    }
    this.cb.onWake(texto);
  }

  pause() {
    this.paused = true;
    if (this.status === "listening") this.setStatus("paused");
  }

  resume() {
    if (this.destroyed) return;
    this.paused = false;
    this.wakeCooldownUntil = Date.now() + 800; // evita que se dispare con la cola del TTS
    try {
      this.recognizer?.reset?.();
    } catch {
      // Ignorado.
    }
    if (this.recognizer && this.audioCtx) this.setStatus("listening");
  }

  async stop() {
    this.destroyed = true;
    this.paused = true;
    this.teardownGraph();
    try {
      this.recognizer?.remove?.();
    } catch {
      // Ignorado.
    }
    this.recognizer = null;
    try {
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // Ignorado.
    }
    this.stream = null;
    try {
      if (this.audioCtx && this.audioCtx.state !== "closed") await this.audioCtx.close();
    } catch {
      // Ignorado.
    }
    this.audioCtx = null;
    try {
      this.model?.terminate?.();
    } catch {
      // Ignorado.
    }
    this.model = null;
    this.setStatus("idle");
  }

  /** Libera micrófono/grafo pero conserva el modelo cargado para reanudar rápido. */
  async suspend() {
    this.paused = true;
    this.teardownGraph();
    try {
      this.recognizer?.remove?.();
    } catch {
      // Ignorado.
    }
    this.recognizer = null;
    try {
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // Ignorado.
    }
    this.stream = null;
    try {
      if (this.audioCtx && this.audioCtx.state !== "closed") await this.audioCtx.close();
    } catch {
      // Ignorado.
    }
    this.audioCtx = null;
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
