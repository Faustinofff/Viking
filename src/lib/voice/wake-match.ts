/**
 * Validación de la wake word para Vosk.
 *
 * El modelo inglés interpreta "Viking" como `viking` y "Vaiking" como
 * `biking`. Antes se usaba una gramática con sólo esas dos palabras: eso
 * forzaba a cualquier sonido del ambiente a decodificarse como una de ellas y
 * producía activaciones falsas constantes.
 *
 * Ahora se decodifica libre (el modelo elige entre todo su vocabulario) y se
 * valida sobre el resultado:
 *
 * - La wake debe estar al inicio de la locución (se permiten hasta dos
 *   muletillas: "hey viking", "ok viking").
 * - Se aceptan palabras después de la wake: el coach suele decir
 *   "Viking, generame una rutina" en la misma respiración. Antes se exigía una
 *   pausa de 60 ms que el habla real casi nunca deja; por eso la wake no
 *   respondía.
 * - Si Vosk entrega confianza/tiempos, se exigen valores plausibles. Si no los
 *   entrega (algunos builds no soportan `setWords`), se valida por texto para
 *   no perder pronunciaciones válidas.
 * - Los resultados parciales activan cuando la wake es la primera palabra (con
 *   muletillas opcionales), aunque el coach siga hablando.
 * - Las variantes débiles (posibles malinterpretaciones de "Vaiking", como
 *   `bacon`/`baking`/`begin`) sólo activan si son TODA la locución: nunca
 *   dentro de una frase.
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
  token?: string;
  confianza?: number;
  /** true si la activación provino de una variante débil (sólo locución aislada). */
  debil?: boolean;
}

/**
 * Tokens inequívocos: no aparecen en una conversación normal. Aceptan palabras
 * después de la wake porque el coach puede encadenar el pedido.
 */
export const WAKE_TOKENS_FUERTES = new Set([
  "viking",
  "vikings",
  "vikingo",
  "wiking",
  "biking",
  "bikings",
  "baiking",
  "baiquin",
  "vaiking",
  "vaiquin",
  "vayking",
  "bayking",
]);

/**
 * Variantes que el modelo pequeño suele devolver para una pronunciación
 * española de "Vaiking". Son palabras comunes, así que sólo activan cuando
 * constituyen TODA la locución y con confianza alta: "bacon" solo, nunca
 * "bacon and eggs".
 */
export const WAKE_TOKENS_DEBILES = new Set([
  "bacon",
  "baking",
  "baken",
  "bakin",
  "begin",
  "began",
  "begun",
]);

/** Unión de todos los tokens, útil para tests y diagnósticos. */
export const WAKE_TOKENS = new Set([
  ...WAKE_TOKENS_FUERTES,
  ...WAKE_TOKENS_DEBILES,
]);

/**
 * Confianza mínima de la palabra clave (Vosk entrega 0..1).
 *
 * En decodificación libre el modelo no está forzado a elegir entre dos
 * palabras, por lo que una pronunciación correcta puede quedar en ~0.5. El
 * valor anterior (0.7) descartaba la mayoría de las activaciones reales.
 */
export const CONFIANZA_WAKE_MIN = 0.45;

/** Las variantes débiles exigen algo más de confianza. */
export const CONFIANZA_WAKE_DEBIL_MIN = 0.5;

/** Una palabra clave real dura más que un click o un chasquido. */
export const DURACION_WAKE_MIN = 0.12;

/** La locución completa no puede ser un monólogo: como máximo 6 s. */
export const DURACION_FRASE_MAX = 6;

/** Una variante débil solo puede ser una palabra aislada y breve. */
export const DURACION_FRASE_DEBIL_MAX = 2;

/**
 * Muletillas aceptables antes de la wake ("hey viking", "ok viking", "hola
 * viking"). Se excluyen palabras inglesas genéricas ("the", "a", "and", "so")
 * porque aparecen en conversaciones normales y facilitarían falsos positivos.
 */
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
  "bueno",
  "pues",
  "este",
  "esto",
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

function antesValido(tokens: string[], indiceWake: number): boolean {
  if (indiceWake > 2) return false;
  return tokens.slice(0, indiceWake).every((token) => RELLENO_WAKE.has(token));
}

function indicesDe(tokens: string[], set: Set<string>): number[] {
  return tokens.map((t, i) => (set.has(t) ? i : -1)).filter((i) => i >= 0);
}

/**
 * Evalúa un resultado PARCIAL de Vosk.
 *
 * Acepta cuando la wake es la primera palabra (opcionalmente precedida por
 * muletillas), aunque el coach siga hablando: "Viking, generame una rutina"
 * activa en cuanto aparece "Viking". No se aceptan variantes débiles en
 * parciales para no disparar con palabras comunes antes de oír la frase
 * completa.
 */
export function evaluarTextoParcialWake(texto: string): EvaluacionWake {
  const tokens = tokensTexto(texto);
  if (!tokens.length) return rechazo("sin_palabras");

  const indices = indicesDe(tokens, WAKE_TOKENS_FUERTES);
  if (indices.length === 0) return rechazo("sin_wake");
  if (indices.length > 1) return rechazo("wake_repetida");

  const indiceWake = indices[0];
  if (!antesValido(tokens, indiceWake)) return rechazo("relleno_invalido");

  return { ok: true, motivo: "ok", token: tokens[indiceWake] };
}

/**
 * Evalúa el resultado final de Vosk.
 *
 * Reglas:
 * - Variante fuerte: exactamente una, al inicio (hasta dos muletillas). Se
 *   permiten palabras después (pedido encadenado). Confianza >= 0.45,
 *   duración de palabra >= 0.12 s y locución <= 6 s cuando hay tiempos.
 * - Variante débil: exactamente una y debe ser TODA la locución. Confianza
 *   >= 0.5 y locución <= 2 s.
 * - Sin datos de palabras se valida por texto (mismas reglas).
 */
export function evaluarResultadoWake(
  texto: string,
  palabras: PalabraVosk[]
): EvaluacionWake {
  const tokens = tokensTexto(texto);

  const fuertesTexto = indicesDe(tokens, WAKE_TOKENS_FUERTES);
  const debilesTexto = indicesDe(tokens, WAKE_TOKENS_DEBILES);
  if (fuertesTexto.length > 1 || debilesTexto.length > 1) {
    return rechazo("wake_repetida");
  }
  if (fuertesTexto.length === 1 && debilesTexto.length === 1) {
    // Ambigua: la misma locución contiene una variante fuerte y una débil.
    return rechazo("wake_repetida");
  }

  // Sin datos de palabras: fallback por texto.
  if (!Array.isArray(palabras) || palabras.length === 0) {
    if (!tokens.length) return rechazo("sin_palabras");

    if (fuertesTexto.length === 1) {
      const indiceWake = fuertesTexto[0];
      if (!antesValido(tokens, indiceWake)) return rechazo("relleno_invalido");
      return { ok: true, motivo: "ok", token: tokens[indiceWake] };
    }
    if (debilesTexto.length === 1) {
      if (tokens.length !== 1) return rechazo("texto_extra");
      return { ok: true, motivo: "ok", token: tokens[0], debil: true };
    }
    return rechazo("sin_wake");
  }

  const normalizadas = palabras.map((p) => ({
    token: normToken(String(p?.word ?? "")),
    start: Number(p?.start ?? 0),
    end: Number(p?.end ?? 0),
    conf: Number(p?.conf ?? NaN),
  }));

  const fuertes = normalizadas
    .map((p, i) => (WAKE_TOKENS_FUERTES.has(p.token) ? i : -1))
    .filter((i) => i >= 0);
  const debiles = normalizadas
    .map((p, i) => (WAKE_TOKENS_DEBILES.has(p.token) ? i : -1))
    .filter((i) => i >= 0);

  if (fuertes.length === 0 && debiles.length === 0) return rechazo("sin_wake");
  if (fuertes.length > 1 || debiles.length > 1) return rechazo("wake_repetida");
  if (fuertes.length === 1 && debiles.length === 1) return rechazo("wake_repetida");

  const esDebil = debiles.length === 1;
  const indiceWake = esDebil ? debiles[0] : fuertes[0];
  const wake = normalizadas[indiceWake];

  const confMin = esDebil ? CONFIANZA_WAKE_DEBIL_MIN : CONFIANZA_WAKE_MIN;
  if (Number.isFinite(wake.conf) && wake.conf < confMin) {
    return rechazo("confianza_baja");
  }

  // Los tiempos pueden venir en 0 si el build no los expone: sólo validamos
  // cuando son coherentes.
  const tieneTiempos = wake.end > wake.start && wake.start >= 0;
  if (tieneTiempos && wake.end - wake.start < DURACION_WAKE_MIN) {
    return rechazo("duracion_corta");
  }

  const inicios = normalizadas.map((p) => p.start).filter((v) => v >= 0);
  const fines = normalizadas.map((p) => p.end).filter((v) => v >= 0);
  if (inicios.length && fines.length) {
    const inicioFrase = Math.min(...inicios);
    const finFrase = Math.max(...fines);
    const maxFrase = esDebil ? DURACION_FRASE_DEBIL_MAX : DURACION_FRASE_MAX;
    if (finFrase > inicioFrase && finFrase - inicioFrase > maxFrase) {
      return rechazo("frase_larga");
    }
  }

  if (!tokens.length) return rechazo("sin_palabras");

  // Consistencia palabra/tiempo: la entrada detectada debe coincidir con el
  // texto. Si Vosk devuelve basura, no activamos.
  const tokenTexto = esDebil
    ? tokens.find((t) => WAKE_TOKENS_DEBILES.has(t))
    : tokens.find((t) => WAKE_TOKENS_FUERTES.has(t));
  if (!tokenTexto || wake.token !== tokenTexto) return rechazo("sin_wake");

  if (esDebil) {
    // Una variante débil sólo vale como locución completa y aislada.
    if (tokens.length !== 1) return rechazo("texto_extra");
    return {
      ok: true,
      motivo: "ok",
      token: tokenTexto,
      confianza: Number.isFinite(wake.conf) ? wake.conf : undefined,
      debil: true,
    };
  }

  const indiceTexto = tokens.findIndex((t) => WAKE_TOKENS_FUERTES.has(t));
  if (!antesValido(tokens, indiceTexto)) return rechazo("relleno_invalido");

  // A diferencia de la versión anterior, NO se exige una pausa entre la wake y
  // el pedido: en habla real la pausa suele ser de ~30 ms y bloqueaba la
  // activación de "Viking, generame una rutina". La frase completa sigue
  // acotada por DURACION_FRASE_MAX y la wake debe estar al inicio.

  return {
    ok: true,
    motivo: "ok",
    token: tokenTexto,
    confianza: Number.isFinite(wake.conf) ? wake.conf : undefined,
  };
}
