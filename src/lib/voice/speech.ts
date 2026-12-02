/**
 * Voz del asistente Viking (Text-to-Speech).
 *
 * Usa la API nativa del navegador (`speechSynthesis`): no envía texto a
 * servicios externos y no requiere claves. El reconocimiento de la wake word
 * (Fase 2) tendrá que pausarse mientras se habla para no escucharse a sí mismo.
 */

let cacheVoces: SpeechSynthesisVoice[] | null = null;

export function soporteTTS(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.SpeechSynthesisUtterance !== "undefined"
  );
}

function cargarVoces(): SpeechSynthesisVoice[] {
  if (!soporteTTS()) return [];
  try {
    const voces = window.speechSynthesis.getVoices();
    if (voces.length) cacheVoces = voces;
  } catch {
    // Algunos navegadores lanzan si se consulta antes de estar listo.
  }
  return cacheVoces ?? [];
}

/** La mejor voz española disponible (prioriza es-AR / es-419). */
export function preferirVozEspanol(): SpeechSynthesisVoice | null {
  const voces = cargarVoces();
  if (!voces.length) return null;
  const normalizar = (lang: string) => lang.toLowerCase().replace("_", "-");
  const espanolas = voces.filter((v) => normalizar(v.lang).startsWith("es"));
  if (!espanolas.length) return null;
  for (const lang of ["es-ar", "es-419", "es-mx", "es-us", "es-es"]) {
    const exacta = espanolas.find((v) => normalizar(v.lang) === lang);
    if (exacta) return exacta;
  }
  return espanolas[0];
}

export function cancelarHabla(): void {
  if (!soporteTTS()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Sin soporte real: nada que cancelar.
  }
}

export interface OpcionesHabla {
  muted?: boolean;
  onStart?: () => void;
}

/**
 * Habla `texto` y resuelve cuando termina (o cuando falla). Nunca rechaza:
 * el asistente no debe romperse si el navegador no tiene voces instaladas.
 */
export function hablar(texto: string, opciones: OpcionesHabla = {}): Promise<void> {
  const limpio = String(texto ?? "").trim();
  if (!limpio || opciones.muted || !soporteTTS()) return Promise.resolve();

  return new Promise<void>((resolve) => {
    const synth = window.speechSynthesis;
    let resuelto = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const terminar = () => {
      if (resuelto) return;
      resuelto = true;
      if (timer) clearTimeout(timer);
      resolve();
    };

    try {
      synth.cancel();
    } catch {
      // Ignorado: se intenta hablar igual.
    }

    const utterance = new SpeechSynthesisUtterance(limpio);
    const voz = preferirVozEspanol();
    if (voz) utterance.voice = voz;
    utterance.lang = voz?.lang ?? "es-AR";
    utterance.rate = 1.03;
    utterance.pitch = 1;
    utterance.volume = 1;
    utterance.onend = terminar;
    utterance.onerror = terminar;

    // Respaldo: algunos navegadores no disparan `onend` si la pestaña pierde foco.
    const espera = Math.min(25_000, 2_500 + limpio.length * 95);
    timer = setTimeout(terminar, espera);

    try {
      opciones.onStart?.();
      synth.speak(utterance);
    } catch {
      terminar();
    }
  });
}
