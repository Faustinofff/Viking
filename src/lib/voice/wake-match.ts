/**
 * Validación estricta de la wake word para Vosk.
 *
 * El modelo inglés interpreta "Viking" como `viking` y "Vaiking" como
 * `biking`. Antes se usaba una gramática con sólo esas dos palabras: eso
 * forzaba a cualquier sonido del ambiente a decodificarse como una de ellas y
 * producía activaciones falsas constantes.
 *
 * Ahora se decodifica libre (el modelo elige entre todo su vocabulario) y se
 * exige evidencia fuerte: una única aparición, confianza alta, duración
 * plausible y una locución corta y aislada. Es preferible perder una
 * pronunciación dudosa antes que activar sin que nadie haya llamado.
 */

export interface PalabraVosk {
  word: string;
  start?: number;
  end?: number;
  conf?: number;
}

export interface EvaluacionWake {
  ok: boolean;
  motivo:
    | "ok"
    | "sin_palabras"
    | "sin_wake"
    | "wake_repetida"
    | "confianza_baja"
    | "duracion_corta"
    | "frase_larga"
    | "texto_extra"
    | "relleno_invalido";
  token?: "viking" | "biking";
  confianza?: number;
}

export const WAKE_TOKENS = new Set(["viking", "biking"]);

/** Confianza mínima de la palabra clave (Vosk entrega 0..1). */
export const CONFIANZA_WAKE_MIN = 0.7;

/** Una palabra clave real dura más que un click o un chasquido. */
export const DURACION_WAKE_MIN = 0.22;

/** La locución completa debe ser corta: es la palabra sola, no una frase. */
export const DURACION_FRASE_MAX = 1.8;

/** Como máximo dos muletillas antes de la palabra ("hey viking", "ok viking"). */
const RELLENO_WAKE = new Set([
  "hey",
  "ok",
  "okay",
  "oye",
  "hola",
  "eh",
  "uh",
  "um",
  "mmm",
  "che",
  "dale",
]);

export function normToken(s: string): string {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

export function tokensTexto(texto: string): string[] {
  const n = String(texto ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return n ? n.split(" ").filter(Boolean) : [];
}

function rechazo(motivo: EvaluacionWake["motivo"]): EvaluacionWake {
  return { ok: false, motivo };
}

/**
 * Evalúa el resultado final de Vosk.
 *
 * Reglas:
 * - Debe haber exactamente una palabra `viking`/`biking`.
 * - Su confianza debe ser >= 0.7 y su duración >= 0.22 s.
 * - La locución completa debe durar <= 1.8 s (relativo a su primera palabra).
 * - No puede haber palabras después de la wake (ahí empieza un pedido).
 * - Sólo se permiten hasta dos muletillas antes ("hey viking").
 */
export function evaluarResultadoWake(
  texto: string,
  palabras: PalabraVosk[]
): EvaluacionWake {
  if (!Array.isArray(palabras) || palabras.length === 0) {
    return rechazo("sin_palabras");
  }

  const normalizadas = palabras.map((p) => ({
    token: normToken(String(p?.word ?? "")),
    start: Number(p?.start ?? 0),
    end: Number(p?.end ?? 0),
    conf: Number(p?.conf ?? NaN),
  }));

  const indices = normalizadas
    .map((p, i) => (WAKE_TOKENS.has(p.token) ? i : -1))
    .filter((i) => i >= 0);

  if (indices.length === 0) return rechazo("sin_wake");
  if (indices.length > 1) return rechazo("wake_repetida");

  const indiceWake = indices[0];
  const wake = normalizadas[indiceWake];

  if (!Number.isFinite(wake.conf) || wake.conf < CONFIANZA_WAKE_MIN) {
    return rechazo("confianza_baja");
  }

  const duracionPalabra = wake.end - wake.start;
  if (!(duracionPalabra >= DURACION_WAKE_MIN)) {
    return rechazo("duracion_corta");
  }

  // Los tiempos de Vosk son absolutos al stream: normalizamos restando el
  // inicio de la primera palabra para medir la locución.
  const inicioFrase = Math.min(...normalizadas.map((p) => p.start));
  const finFrase = Math.max(...normalizadas.map((p) => p.end));
  if (finFrase - inicioFrase > DURACION_FRASE_MAX) {
    return rechazo("frase_larga");
  }

  const tokens = tokensTexto(texto);
  const tokensWake = tokens.filter((t) => WAKE_TOKENS.has(t));
  if (tokensWake.length !== 1) {
    return tokensWake.length === 0 ? rechazo("sin_wake") : rechazo("wake_repetida");
  }

  const indiceTexto = tokens.findIndex((t) => WAKE_TOKENS.has(t));
  const despues = tokens.slice(indiceTexto + 1);
  if (despues.length > 0) return rechazo("texto_extra");

  const antes = tokens.slice(0, indiceTexto);
  if (antes.length > 2 || antes.some((t) => !RELLENO_WAKE.has(t))) {
    return rechazo("relleno_invalido");
  }

  // Consistencia palabra/tiempo: la entrada con mayor confianza debe ser la
  // misma que aparece en el texto. Si Vosk devuelve basura, no activamos.
  const tokenTexto = tokensWake[0] as "viking" | "biking";
  if (wake.token !== tokenTexto) return rechazo("sin_wake");

  return {
    ok: true,
    motivo: "ok",
    token: tokenTexto,
    confianza: wake.conf,
  };
}
