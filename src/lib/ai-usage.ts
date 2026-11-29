/**
 * Medición de consumo de la IA de rutinas (fase de pruebas).
 *
 * Tarifas vigentes consultadas el 2026-11-28 en https://aistudio.google.com/docs/pricing
 * (Gemini Developer API, pago por token). Se expresan en USD por 1M de tokens y
 * se actualizan acá cuando cambien. Son una ESTIMACIÓN: la facturación efectiva
 * es la que muestra Google AI Studio.
 */
export const TARIFAS_GEMINI_USD_POR_MILLON: Record<string, { input: number; output: number; nota?: string }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.8-flash": { input: 0.75, output: 3.75, nota: "Tarifa promocional hasta 2026-12-31" },
};

export const TARIFA_POR_DEFECTO = { input: 0.3, output: 2.5 };

export type UsoIA = {
  id: string;
  fecha: string;
  userId: string;
  /** Identifica la generación lógica: original y reparación comparten el mismo id. */
  generacionId?: string;
  tipo?: "original" | "reparacion";
  modelo: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estado: "exitosa" | "fallida";
  motivo?: string;
  requestId?: string;
  costoInputUsd: number;
  costoOutputUsd: number;
  costoTotalUsd: number;
  notas?: string;
};

const LIMITE_REGISTROS = 50;

/** Redondeo a 6 decimales para evitar falsa precisión en montos tiny. */
function usd(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

function normalizarModelo(modelo: string): string {
  return modelo.replace(/^models\//, "").trim();
}

export function estimarCosto(modelo: string, inputTokens: number, outputTokens: number) {
  const tarifa = TARIFAS_GEMINI_USD_POR_MILLON[normalizarModelo(modelo)] ?? TARIFA_POR_DEFECTO;
  const costoInputUsd = usd((inputTokens / 1_000_000) * tarifa.input);
  const costoOutputUsd = usd((outputTokens / 1_000_000) * tarifa.output);
  return {
    costoInputUsd,
    costoOutputUsd,
    costoTotalUsd: usd(costoInputUsd + costoOutputUsd),
    tarifa,
  };
}

type DatosRegistro = {
  userId: string;
  generacionId?: string;
  tipo?: "original" | "reparacion";
  modelo: string;
  usage?: Record<string, number> | null;
  estado: "exitosa" | "fallida";
  motivo?: string;
  requestId?: string;
  notas?: string;
};

/** Crea el registro de uso con tokens reales devueltos por Gemini. */
export function registrarUsoIA({ userId, generacionId, tipo, modelo, usage, estado, motivo, requestId, notas }: DatosRegistro): UsoIA {
  const inputTokens = Math.max(0, Number(usage?.input ?? usage?.prompt_tokens ?? 0) || 0);
  const outputTokens = Math.max(0, Number(usage?.output ?? usage?.completion_tokens ?? 0) || 0);
  const totalTokens = Math.max(0, Number(usage?.total ?? inputTokens + outputTokens) || 0);
  const costo = estimarCosto(modelo, inputTokens, outputTokens);
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    fecha: new Date().toISOString(),
    userId,
    ...(generacionId ? { generacionId } : {}),
    ...(tipo ? { tipo } : {}),
    modelo: normalizarModelo(modelo),
    inputTokens,
    outputTokens,
    totalTokens,
    estado,
    ...(motivo ? { motivo } : {}),
    ...(requestId ? { requestId } : {}),
    ...costo,
    ...(notas ? { notas } : {}),
  };
}

type TotalesIA = { generaciones: number; llamadas: number; exitosas: number; fallidas: number; inputTokens: number; outputTokens: number; totalTokens: number; costoInputUsd: number; costoOutputUsd: number; costoTotalUsd: number };

export function juntaUsos(usos: UsoIA[]): { usos: UsoIA[]; totales: TotalesIA } {
  const vistos = new Set<string>();
  const totales = usos.reduce(
    (acc, u) => {
      // Las reparaciones se agrupan con su generación original para no contar dos intentos.
      const clave = u.generacionId ?? u.id;
      const nuevaGeneracion = !vistos.has(clave);
      if (nuevaGeneracion) vistos.add(clave);
      return {
        generaciones: acc.generaciones + (nuevaGeneracion ? 1 : 0),
        llamadas: acc.llamadas + 1,
        exitosas: acc.exitosas + (u.estado === "exitosa" ? 1 : 0),
        fallidas: acc.fallidas + (u.estado === "fallida" ? 1 : 0),
        inputTokens: acc.inputTokens + u.inputTokens,
        outputTokens: acc.outputTokens + u.outputTokens,
        totalTokens: acc.totalTokens + u.totalTokens,
        costoInputUsd: usd(acc.costoInputUsd + u.costoInputUsd),
        costoOutputUsd: usd(acc.costoOutputUsd + u.costoOutputUsd),
        costoTotalUsd: usd(acc.costoTotalUsd + (u.costoTotalUsd ?? 0)),
      };
    },
    { generaciones: 0, llamadas: 0, exitosas: 0, fallidas: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, costoInputUsd: 0, costoOutputUsd: 0, costoTotalUsd: 0 },
  );
  return { usos: usos.slice(0, LIMITE_REGISTROS), totales };
}
