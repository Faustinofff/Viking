/**
 * Rate limit simple en memoria (ventana deslizante fija por clave).
 *
 * En Vercel cada instancia tiene su propia memoria, así que esto es una
 * contención básica contra abuso accidental o ráfagas, no un límite global
 * distribuido. Para límites estrictos haría falta un almacén compartido.
 */

type Bucket = { count: number; resetAt: number };

const MAX_BUCKETS = 5000;

const globalStore = globalThis as unknown as { __vikingRateLimit?: Map<string, Bucket> };
const buckets: Map<string, Bucket> = globalStore.__vikingRateLimit ?? new Map();
globalStore.__vikingRateLimit = buckets;

function podar(ahora: number) {
  if (buckets.size <= MAX_BUCKETS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= ahora) buckets.delete(key);
  }
  // Si sigue creciendo, se descarta el más antiguo (FIFO del Map).
  while (buckets.size > MAX_BUCKETS) {
    const first = buckets.keys().next();
    if (first.done) break;
    buckets.delete(first.value);
  }
}

export interface RateLimitResult {
  ok: boolean;
  restantes: number;
  retryAfter: number;
}

/**
 * Cuenta un intento para `key`. Devuelve `ok:false` cuando se superó `limite`
 * dentro de la ventana, con `retryAfter` en segundos.
 */
export function rateLimit(key: string, limite: number, ventanaMs: number): RateLimitResult {
  const ahora = Date.now();
  const actual = buckets.get(key);

  if (!actual || actual.resetAt <= ahora) {
    podar(ahora);
    buckets.set(key, { count: 1, resetAt: ahora + ventanaMs });
    return { ok: true, restantes: Math.max(limite - 1, 0), retryAfter: 0 };
  }

  if (actual.count >= limite) {
    return {
      ok: false,
      restantes: 0,
      retryAfter: Math.max(1, Math.ceil((actual.resetAt - ahora) / 1000)),
    };
  }

  actual.count += 1;
  return { ok: true, restantes: Math.max(limite - actual.count, 0), retryAfter: 0 };
}

/** Clave estable por usuario + ruta. */
export function rateLimitKey(scope: string, userId: string): string {
  return `${scope}:${userId}`;
}
