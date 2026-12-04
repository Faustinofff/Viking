/**
 * Lógica pura de validación de comandos y detección de frases incompletas.
 *
 * Vive separada de la UI y del micrófono para poder testearla y para
 * reutilizarla en el servidor: ningún pedido debe llegar a Groq si no tiene
 * contenido lingüístico real. No usa APIs del navegador.
 */

export type MotivoComando =
  | "valido"
  | "vacio"
  | "corto"
  | "ruido"
  | "saludo"
  | "cancelar";

export interface EvaluacionComando {
  valido: boolean;
  motivo: MotivoComando;
  /** Texto limpio (sin ruido en los bordes ni puntuación suelta). */
  texto: string;
}

/** Normaliza a minúsculas sin acentos ni signos, con espacios simples. */
export function normalizar(texto: string): string {
  return String(texto ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokensDe(texto: string): string[] {
  const n = normalizar(texto);
  return n ? n.split(" ").filter(Boolean) : [];
}

/** Tokens que, en los bordes, son ruido o muletillas y no aportan contenido. */
const RUIDO_BORDE = new Set([
  "eh",
  "e",
  "em",
  "mmm",
  "mm",
  "ah",
  "uh",
  "um",
  "hmm",
  "aj",
  "y",
  "o",
  "u",
  "a",
  "ya",
  "bueno",
]);

/** Palabras sin contenido propio: si todo el pedido es esto, no hay pedido. */
const SIN_CONTENIDO = new Set([
  ...RUIDO_BORDE,
  "la",
  "el",
  "los",
  "las",
  "lo",
  "un",
  "una",
  "unos",
  "unas",
  "de",
  "del",
  "al",
  "en",
  "con",
  "por",
  "se",
  "su",
  "sus",
  "mi",
  "mis",
  "tu",
  "tus",
  "me",
  "te",
  "le",
  "les",
  "es",
  "son",
  "esta",
  "este",
  "esto",
  "eso",
  "esa",
  "aquel",
  "para",
]);

/** Verbos que expresan un pedido cuando acompañan a un contenido. */
const VERBOS_PEDIDO = new Set([
  "dame",
  "dime",
  "decime",
  "contame",
  "arma",
  "armame",
  "hace",
  "haceme",
  "necesito",
  "quiero",
  "mostrame",
  "busca",
  "buscame",
  "pon",
  "pone",
  "agrega",
  "agregame",
  "cambia",
  "cambiame",
  "borra",
  "borrame",
  "explica",
  "explicame",
  "ayuda",
  "ayudame",
  "genera",
  "generame",
  "crea",
  "creame",
  "recomenda",
  "recomendame",
  "sugiere",
  "sugerime",
  "prepara",
  "preparame",
]);

/** Palabras interrogativas: convierten una frase corta en una consulta real. */
const PALABRAS_PREGUNTA = new Set([
  "que",
  "como",
  "cual",
  "cuales",
  "cuando",
  "donde",
  "porque",
  "cuanto",
  "cuanta",
  "cuantos",
  "cuantas",
  "quien",
  "quienes",
]);

/** Frases que son sólo el saludo del asistente o una respuesta corta. */
const SALUDOS_EXACTOS = new Set([
  "si",
  "si entrenador",
  "si senor",
  "si viking",
  "hola",
  "hola entrenador",
  "hola viking",
  "buenas",
  "buenos dias",
  "buenas tardes",
  "buenas noches",
  "ok",
  "okay",
  "dale",
  "listo",
  "gracias",
  "muchas gracias",
  "perfecto",
  "genial",
  "de acuerdo",
  "esta bien",
  "todo bien",
  "viking",
  "vaiking",
  "biking",
  "wiking",
]);

const TOKENS_SALUDO = new Set([
  "si",
  "ok",
  "okay",
  "dale",
  "listo",
  "gracias",
  "hola",
  "buenas",
  "buenos",
  "dias",
  "tardes",
  "noches",
  "entrenador",
  "viking",
  "vaiking",
  "biking",
  "senor",
  "perfecto",
  "genial",
  "de",
  "acuerdo",
  "esta",
  "bien",
  "todo",
]);

/** Frases que significan "cancelá el pedido". */
const CANCELACIONES_EXACTAS = new Set([
  "cancela",
  "cancelar",
  "cancelalo",
  "cancelala",
  "cancelalo por favor",
  "cancelala por favor",
  "olvidalo",
  "olvidala",
  "olvidalo por favor",
  "olvidala por favor",
  "dejalo",
  "dejala",
  "dejalo asi",
  "dejala asi",
  "basta",
  "detente",
  "nada",
  "nada mas",
  "no",
  "no gracias",
  "no nada",
  "no quiero",
  "no quiero nada",
]);

const INICIO_CANCELACION = new Set([
  "cancela",
  "cancelar",
  "cancelalo",
  "cancelala",
  "olvidalo",
  "olvidala",
  "olvida",
  "dejalo",
  "dejala",
  "basta",
  "detente",
]);

/** Conectores que, al final de una frase, indican que el pedido sigue. */
const CONECTORES_FINALES = new Set([
  "a",
  "al",
  "con",
  "de",
  "del",
  "en",
  "entre",
  "hacia",
  "hasta",
  "para",
  "por",
  "segun",
  "sin",
  "sobre",
  "tras",
  "y",
  "o",
  "u",
  "que",
  "como",
  "cuando",
  "donde",
  "porque",
  "aunque",
  "pero",
  "sino",
  "quiero",
  "necesito",
  "dame",
  "decime",
  "mostrame",
  "arma",
  "armame",
  "hace",
  "haceme",
  "genera",
  "generame",
  "busca",
  "buscame",
  "agrega",
  "agregame",
  "cambia",
  "cambiame",
]);

/** Quita puntuación suelta y ruido en los extremos, sin tocar el interior. */
export function limpiarComando(texto: string): string {
  const tokens = String(texto ?? "")
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/^[¿¡"'(«]+|[)"'».,;:!?]+$/g, ""))
    .filter(Boolean);

  while (tokens.length && RUIDO_BORDE.has(normalizar(tokens[0]))) tokens.shift();
  while (tokens.length && RUIDO_BORDE.has(normalizar(tokens[tokens.length - 1]))) {
    tokens.pop();
  }

  return tokens.join(" ").replace(/\s+/g, " ").trim();
}

function esCancelacion(tokens: string[], textoNormalizado: string): boolean {
  if (CANCELACIONES_EXACTAS.has(textoNormalizado)) return true;
  if (tokens.length <= 3 && INICIO_CANCELACION.has(tokens[0])) return true;
  return false;
}

function esSaludo(tokens: string[], textoNormalizado: string): boolean {
  if (SALUDOS_EXACTOS.has(textoNormalizado)) return true;
  if (tokens.length > 0 && tokens.length <= 2 && tokens.every((t) => TOKENS_SALUDO.has(t))) {
    return true;
  }
  return false;
}

/**
 * Valida que `texto` sea un pedido real del entrenador.
 *
 * Rechaza vacío, letras o sonidos aislados, ruido, el saludo del asistente y
 * las cancelaciones. Para aceptar un pedido se exige contenido lingüístico y
 * alguna señal de intención: una frase de al menos 3 palabras, dos palabras
 * con contenido, un verbo de pedido, una palabra interrogativa o (en el caso
 * de una sola palabra) un término sustantivo suficientemente largo.
 */
export function evaluarComando(texto: string): EvaluacionComando {
  const limpio = limpiarComando(texto);
  if (!limpio) return { valido: false, motivo: "vacio", texto: "" };

  const tokens = tokensDe(limpio);
  if (!tokens.length) return { valido: false, motivo: "ruido", texto: "" };

  const n = tokens.join(" ");
  if (esCancelacion(tokens, n)) {
    return { valido: false, motivo: "cancelar", texto: "" };
  }
  if (esSaludo(tokens, n)) {
    return { valido: false, motivo: "saludo", texto: "" };
  }

  const contenido = tokens.filter(
    (t) =>
      !SIN_CONTENIDO.has(t) &&
      !VERBOS_PEDIDO.has(t) &&
      !PALABRAS_PREGUNTA.has(t)
  );
  const tieneVerbo = tokens.some((t) => VERBOS_PEDIDO.has(t));
  const tienePregunta = tokens.some((t) => PALABRAS_PREGUNTA.has(t));

  if (!contenido.length && !tieneVerbo && !tienePregunta) {
    return { valido: false, motivo: "ruido", texto: "" };
  }

  // Repeticiones tipo "la la la" o "y y y": son ruido, no un pedido.
  if (tokens.length > 1 && new Set(tokens).size === 1) {
    return { valido: false, motivo: "ruido", texto: "" };
  }

  const unaSolaPalabraFuerte =
    tokens.length === 1 && contenido.length === 1 && contenido[0].length >= 5;

  // Un verbo o una pregunta solos no alcanzan: "dame", "necesito", "qué".
  if (tokens.length === 1 && (tieneVerbo || tienePregunta)) {
    return { valido: false, motivo: "corto", texto: "" };
  }

  const suficiente =
    tokens.length >= 3 ||
    contenido.length >= 2 ||
    (contenido.length >= 1 && (tieneVerbo || tienePregunta)) ||
    unaSolaPalabraFuerte;

  if (!suficiente) {
    return { valido: false, motivo: "corto", texto: "" };
  }

  if (!contenido.some((t) => t.length >= 3)) {
    return { valido: false, motivo: "corto", texto: "" };
  }

  return { valido: true, motivo: "valido", texto: limpio.slice(0, 1500) };
}

/**
 * ¿La frase parece inconclusa? Se usa para esperar más antes de procesar.
 * Combina puntuación final y conectores gramaticales.
 *
 * Se evalúa sobre el texto crudo (sin limpiar los bordes) para que un "y",
 * "o" o "a" final no se confunda con una muletilla y cierre la frase.
 */
export function fraseIncompleta(texto: string): boolean {
  const raw = String(texto ?? "").trim();
  if (!raw) return true;
  if (/[,;:]$/.test(raw) || /(\.\.\.|…)$/.test(raw)) return true;

  const tokens = tokensDe(raw);
  if (!tokens.length) return true;
  return CONECTORES_FINALES.has(tokens[tokens.length - 1]);
}

/**
 * Une dos transcripciones de un mismo pedido sin duplicar el solape obvio
 * (por ejemplo si el segundo segmento repite las últimas palabras).
 */
export function combinarTranscripciones(partes: string[]): string {
  const limpias = partes
    .map((p) => limpiarComando(p))
    .filter(Boolean);
  if (limpias.length <= 1) return limpias[0] ?? "";

  let resultado = limpias[0];
  for (let i = 1; i < limpias.length; i++) {
    const siguiente = limpias[i];
    const previas = tokensDe(resultado);
    const nuevas = tokensDe(siguiente);
    let solape = 0;
    const max = Math.min(6, previas.length, nuevas.length);
    for (let n = max; n > 0; n--) {
      const a = previas.slice(-n).join(" ");
      const b = nuevas.slice(0, n).join(" ");
      if (a === b) {
        solape = n;
        break;
      }
    }
    // Reconstruimos con las palabras originales del segundo segmento.
    const palabrasSiguiente = String(siguiente).split(/\s+/);
    resultado = `${resultado} ${palabrasSiguiente.slice(solape).join(" ")}`.trim();
  }
  return resultado;
}
