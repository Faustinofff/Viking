/**
 * Validación de la wake word para Vosk.
 *
 * El modelo inglés interpreta "Viking" como `viking`/`biking` y "Vaiking" como
 * `biking`/`baiking`. Antes se usaba una gramática con sólo esas palabras: eso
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
 * - Se aceptan variantes fonéticas ACOTADAS para que una pronunciación real de
 *   "Viking"/"Vaiking" no se pierda cuando el modelo pequeño devuelve
 *   `making`, `miking`, `biking`, `baking`, etc. No se acepta cualquier palabra
 *   parecida: sólo las que comparten la terminación característica
 *   `-iking`/`-aiking` o el patrón labial `-aking` (`making`, `baking`,
 *   `waking`, `faking`). Palabras comunes como `talking`, `walking`,
 *   `parking`, `marking`, `taking`, `raking` quedan fuera.
 * - Las variantes fonéticas pueden activar solas o seguidas de un pedido de
 *   rutina claro ("making, generame una rutina"). Si están dentro de una frase
 *   común sin pedido ("making a cake") no activan.
 * - Las variantes débiles (posibles malinterpretaciones de "Vaiking", como
 *   `bacon`/`begin`) sólo activan si son TODA la locución: nunca dentro de una
 *   frase.
 */

export interface PalabraVosk {
  word: string;
  start?: number;
  end?: number;
  conf?: number;
}

export type ClaseWake = "fuerte" | "fonetica" | "debil";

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
  /** Clase de coincidencia que activó la wake. */
  clase?: ClaseWake;
}

/**
 * Tokens inequívocos: no aparecen en una conversación normal. Aceptan palabras
 * después de la wake porque el coach puede encadenar el pedido.
 */
export const WAKE_TOKENS_FUERTES = new Set([
  "viking",
  "vikings",
  "vicking",
  "vikingo",
  "wiking",
  "baiking",
  "baiquin",
  "vaiking",
  "vaiquin",
  "vayking",
  "bayking",
]);

/**
 * Variantes que el modelo pequeño suele devolver para una pronunciación
 * española de "Vaiking" y que no comparten la terminación característica.
 * Son palabras comunes, así que sólo activan cuando constituyen TODA la
 * locución y con confianza alta: "bacon" solo, nunca "bacon and eggs".
 */
export const WAKE_TOKENS_DEBILES = new Set([
  "bacon",
  "begin",
  "began",
  "begun",
]);

/** Unión de todos los tokens exactos, útil para tests y diagnósticos. */
export const WAKE_TOKENS = new Set([
  ...WAKE_TOKENS_FUERTES,
  ...WAKE_TOKENS_DEBILES,
]);

/**
 * Confianza mínima de la palabra clave (Vosk entrega 0..1).
 *
 * En decodificación libre el modelo no está forzado a elegir entre dos
 * palabras, por lo que una pronunciación correcta puede quedar en ~0.5. El
 * valor anterior (0.7) descartaba la mayoría de las activaciones reales. Los
 * tokens fuertes ya son inequívocos, así que un piso bajo no abre falsos
 * positivos.
 */
export const CONFIANZA_WAKE_MIN = 0.2;

/**
 * Las variantes fonéticas son la salida habitual del modelo pequeño cuando
 * interpreta mal una pronunciación real. El patrón ya es muy específico, así
 * que la confianza NO filtra estas variantes: un `making` claro puede venir
 * con confianza casi nula porque el modelo está dudando entre palabras.
 */
export const CONFIANZA_WAKE_FONETICA_MIN = 0.01;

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

/**
 * Palabras que indican que después de la wake viene un pedido de rutina. Se
 * usan para permitir variantes fonéticas encadenadas ("making, generame una
 * rutina") sin activar con frases comunes ("making a cake").
 */
const PEDIDO_RUTINA = new Set([
  "rutina",
  "rutinas",
  "entrenamiento",
  "entrenamientos",
  "plan",
  "planes",
  "ejercicio",
  "ejercicios",
  "gym",
  "gimnasio",
  "workout",
  "routine",
  "routines",
  "training",
  "exercise",
  "genera",
  "generame",
  "generar",
  "generamela",
  "crea",
  "creame",
  "crear",
  "hace",
  "haceme",
  "hacelo",
  "haz",
  "hazme",
  "arma",
  "armame",
  "prepara",
  "preparame",
  "quiero",
  "necesito",
  "dame",
  "pone",
  "poneme",
  "decime",
  "mostrame",
  "fuerza",
  "hipertrofia",
  "volumen",
  "definicion",
  "perder",
  "ganar",
  "peso",
  "semana",
  "semanas",
  "dia",
  "dias",
  "sesion",
  "sesiones",
  "full",
  "body",
  "push",
  "pull",
  "legs",
  "torso",
  "superior",
  "inferior",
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

/**
 * Patrones fonéticos acotados. La idea es cubrir cómo el modelo pequeño
 * confunde "Viking"/"Vaiking" sin aceptar palabras comunes que sólo riman.
 *
 * - `-iking`: miking, biking, hiking, liking, wiking, diking, fiking, siking,
 *   piking, vikin, bikin… (la rima /aɪkɪŋ/ es la pista más fuerte).
 * - `-aiking`/`-ayking`/`-eiking`: vaiking, baiking, bayking, vayking…
 * - `-aking` con arranque labial (v/b/m/w/f/p): making, baking, waking,
 *   faking, paking, vaking. Se excluye t/r/l/n para no aceptar `taking`,
 *   `raking`, `laking`, `naking`.
 */
const CONSONANTE = "[bcdfghjklmnpqrstvwxyz]";
const RE_FONETICA_IKIN = new RegExp(`^${CONSONANTE}ikin(?:g|gs)?$`);
const RE_FONETICA_AIKIN = new RegExp(
  `^${CONSONANTE}(?:ai|ay|ei)kin(?:g|gs)?$`,
);
const RE_FONETICA_AKIN = /^[vbmwfp]ak(?:e|i)n(?:g|gs)?$/;

export function esVarianteFonetica(token: string): boolean {
  const t = normToken(token);
  // El modelo a veces duplica letras ("vikking", "vaaiking"). Se comparan
  // ambas formas para no perder una pronunciación válida por ese detalle.
  const colapsado = t.replace(/(.)\1+/g, "$1");
  if (colapsado.length < 5 || colapsado.length > 9) return false;
  return [t, colapsado].some(
    (v) =>
      RE_FONETICA_IKIN.test(v) ||
      RE_FONETICA_AIKIN.test(v) ||
      RE_FONETICA_AKIN.test(v),
  );
}

export function clasificarTokenWake(token: string): ClaseWake | null {
  const t = normToken(token);
  if (!t) return null;
  if (WAKE_TOKENS_FUERTES.has(t)) return "fuerte";
  if (esVarianteFonetica(t)) return "fonetica";
  if (WAKE_TOKENS_DEBILES.has(t)) return "debil";
  return null;
}

interface CandidatoWake {
  indice: number;
  token: string;
  clase: ClaseWake;
}

function rechazo(motivo: EvaluacionWake["motivo"]): EvaluacionWake {
  return { ok: false, motivo };
}

function antesValido(tokens: string[], indiceWake: number): boolean {
  if (indiceWake > 2) return false;
  return tokens.slice(0, indiceWake).every((token) => RELLENO_WAKE.has(token));
}

function candidatosDe(tokens: string[]): CandidatoWake[] {
  const out: CandidatoWake[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const clase = clasificarTokenWake(tokens[i]);
    if (clase) out.push({ indice: i, token: tokens[i], clase });
  }
  return out;
}

function hayPedidoDeRutina(tokens: string[]): boolean {
  return tokens.some((t) => PEDIDO_RUTINA.has(t));
}

/**
 * Una variante fonética es aceptable si es la última palabra de la locución
 * (aunque haya muletillas antes) o si lo que sigue contiene un pedido de rutina
 * claro. Así "making" solo activa, pero "making a cake" no.
 */
function varianteFoneticaAceptable(tokens: string[], indice: number): boolean {
  if (indice === tokens.length - 1) return true;
  return hayPedidoDeRutina(tokens.slice(indice + 1));
}

function evaluarCandidato(
  tokens: string[],
  candidato: CandidatoWake,
  opciones?: {
    confianza?: number;
    duracionPalabra?: number;
    duracionFrase?: number;
  },
): EvaluacionWake {
  if (!tokens.length) return rechazo("sin_palabras");
  if (!antesValido(tokens, candidato.indice)) return rechazo("relleno_invalido");

  if (candidato.clase === "debil") {
    // Una variante débil sólo vale como locución completa y aislada.
    if (tokens.length !== 1) return rechazo("texto_extra");
  } else if (candidato.clase === "fonetica") {
    if (!varianteFoneticaAceptable(tokens, candidato.indice)) {
      return rechazo("texto_extra");
    }
  }

  const confianza = opciones?.confianza;
  if (confianza !== undefined && Number.isFinite(confianza)) {
    const confMin =
      candidato.clase === "debil"
        ? CONFIANZA_WAKE_DEBIL_MIN
        : candidato.clase === "fonetica"
          ? CONFIANZA_WAKE_FONETICA_MIN
          : CONFIANZA_WAKE_MIN;
    if (confianza < confMin) return rechazo("confianza_baja");
  }

  const duracionPalabra = opciones?.duracionPalabra;
  if (
    duracionPalabra !== undefined &&
    duracionPalabra > 0 &&
    duracionPalabra < DURACION_WAKE_MIN
  ) {
    return rechazo("duracion_corta");
  }

  const duracionFrase = opciones?.duracionFrase;
  if (duracionFrase !== undefined && duracionFrase > 0) {
    const maxFrase =
      candidato.clase === "debil"
        ? DURACION_FRASE_DEBIL_MAX
        : DURACION_FRASE_MAX;
    if (duracionFrase > maxFrase) return rechazo("frase_larga");
  }

  return {
    ok: true,
    motivo: "ok",
    token: candidato.token,
    confianza:
      confianza !== undefined && Number.isFinite(confianza)
        ? confianza
        : undefined,
    debil: candidato.clase === "debil",
    clase: candidato.clase,
  };
}

/**
 * Evalúa un resultado PARCIAL de Vosk.
 *
 * Acepta la wake al inicio (con muletillas opcionales) aunque el coach siga
 * hablando: "Viking, generame una rutina" activa en cuanto aparece la wake. Las
 * variantes fonéticas también activan si están aisladas o seguidas de un pedido
 * claro, para no disparar con frases comunes como "making a cake". Las
 * variantes débiles nunca se aceptan en parciales.
 */
export function evaluarTextoParcialWake(texto: string): EvaluacionWake {
  const tokens = tokensTexto(texto);
  if (!tokens.length) return rechazo("sin_palabras");

  const candidatos = candidatosDe(tokens);
  if (candidatos.length === 0) return rechazo("sin_wake");
  if (candidatos.length > 1) return rechazo("wake_repetida");

  const candidato = candidatos[0];
  if (candidato.clase === "debil") return rechazo("sin_wake");

  return evaluarCandidato(tokens, candidato);
}

/**
 * Evalúa el resultado final de Vosk.
 *
 * Reglas:
 * - Variante fuerte: exactamente una, al inicio (hasta dos muletillas). Se
 *   permiten palabras después (pedido encadenado). Confianza >= 0.2,
 *   duración de palabra >= 0.12 s y locución <= 6 s cuando hay tiempos.
 * - Variante fonética: exactamente una, al inicio. Si no es la última palabra,
 *   lo que sigue debe contener un pedido de rutina. La confianza no filtra
 *   (basta > 0.01) y se exige duración plausible.
 * - Variante débil: exactamente una y debe ser TODA la locución. Confianza
 *   >= 0.5 y locución <= 2 s.
 * - Sin datos de palabras se valida por texto (mismas reglas).
 */
export function evaluarResultadoWake(
  texto: string,
  palabras: PalabraVosk[],
): EvaluacionWake {
  const tokens = tokensTexto(texto);
  if (!tokens.length) return rechazo("sin_palabras");

  const candidatosTexto = candidatosDe(tokens);
  if (candidatosTexto.length > 1) return rechazo("wake_repetida");

  // Sin datos de palabras: fallback por texto.
  if (!Array.isArray(palabras) || palabras.length === 0) {
    if (candidatosTexto.length === 0) return rechazo("sin_wake");
    return evaluarCandidato(tokens, candidatosTexto[0]);
  }

  const normalizadas = palabras.map((p) => {
    const conf = Number(p?.conf ?? NaN);
    return {
      token: normToken(String(p?.word ?? "")),
      start: Number(p?.start ?? 0),
      end: Number(p?.end ?? 0),
      // Algunos builds devuelven 0 cuando no tienen confianza real. Lo tratamos
      // como desconocido para no descartar una variante válida por ese 0.
      conf: Number.isFinite(conf) && conf > 0 ? conf : NaN,
    };
  });

  const candidatosPalabras = candidatosDe(normalizadas.map((p) => p.token));
  if (candidatosPalabras.length === 0) return rechazo("sin_wake");
  if (candidatosPalabras.length > 1) return rechazo("wake_repetida");

  const candidatoPalabra = candidatosPalabras[0];
  const wake = normalizadas[candidatoPalabra.indice];

  // Consistencia palabra/tiempo: la entrada detectada debe coincidir con el
  // texto. Si Vosk devuelve basura, no activamos.
  if (!tokens.includes(candidatoPalabra.token)) return rechazo("sin_wake");
  if (
    candidatosTexto.length === 1 &&
    candidatosTexto[0].token !== candidatoPalabra.token
  ) {
    return rechazo("sin_wake");
  }

  // La posición y las palabras siguientes se evalúan sobre el texto (que es lo
  // que ve el usuario), no sobre los índices de las palabras de Vosk.
  const candidatoTexto: CandidatoWake = {
    ...candidatoPalabra,
    indice: tokens.indexOf(candidatoPalabra.token),
  };
  if (candidatoTexto.indice < 0) return rechazo("sin_wake");

  const tieneTiemposPalabra = wake.end > wake.start && wake.start >= 0;
  const duracionPalabra = tieneTiemposPalabra
    ? wake.end - wake.start
    : undefined;

  const inicios = normalizadas.map((p) => p.start).filter((v) => v >= 0);
  const fines = normalizadas.map((p) => p.end).filter((v) => v >= 0);
  let duracionFrase: number | undefined;
  if (inicios.length && fines.length) {
    const inicioFrase = Math.min(...inicios);
    const finFrase = Math.max(...fines);
    if (finFrase > inicioFrase) duracionFrase = finFrase - inicioFrase;
  }

  return evaluarCandidato(tokens, candidatoTexto, {
    confianza: Number.isFinite(wake.conf) ? wake.conf : undefined,
    duracionPalabra,
    duracionFrase,
  });
}
