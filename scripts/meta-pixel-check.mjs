// Prueba de la lógica de CompleteRegistration (decisión + helper de Pixel).
//
// No usa navegador real, red ni Meta: NO envía eventos ni crea cuentas.
// Transpila en memoria `src/lib/meta-pixel-core.ts` y `src/lib/meta-pixel.ts`,
// simula `window`, `localStorage`, `fbq` (stub y librería real), Web Locks, el
// reloj y los timers, y valida:
//   - la decisión pura (incluido el caso real reportado),
//   - que el STUB de fbq (con loaded=true pero sin callMethod) no se confunda
//     con la librería real y NO marque el evento como despachado,
//   - que fbevents.js cargado (callMethod) sí permita el despacho,
//   - error de carga de fbevents.js y timeout: el pendiente se conserva,
//   - navegación dura durante un despacho: espera acotada, no marca antes,
//   - reintentos con el MISMO eventID,
//   - concurrencia entre pestañas (Web Locks) y fallback sin Web Locks,
//   - recuperación de pendientes frescos y descarte de pendientes > 7 días,
//   - recuperación manual gated por viking_meta_debug === "1",
//   - que un usuario existente o con marcador legado no dispare solo.
//
// Uso:  node scripts/meta-pixel-check.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const corePath = resolve(here, "../src/lib/meta-pixel-core.ts");
const source = readFileSync(corePath, "utf8");

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;

const moduleObj = { exports: {} };
vm.runInNewContext(
  compiled,
  { module: moduleObj, exports: moduleObj.exports, console },
  { filename: corePath }
);

const {
  completeRegistrationEventId,
  decideCompleteRegistration,
  hasAnyDispatchMarker,
  hasDispatchedMarker,
  hasLegacySentMarker,
  hasRoleMetadata,
  isNewAuthIdentity,
  isReusableEventId,
} = moduleObj.exports;

let passed = 0;
const failures = [];

function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(`${name}\n       esperado: ${e}\n       obtenido: ${a}`);
    console.log(`  FAIL ${name} (esperado ${e}, obtenido ${a})`);
  }
}

// Fecha fija para que la decisión sea determinista.
const NOW = Date.parse("2026-12-06T23:10:00.000Z");
const OLD = "2025-01-01T00:00:00.000Z";
const DAY_MS = 24 * 60 * 60 * 1000;

// Usuario real reportado: identidad de Auth recién creada + rol coach. Se usa
// tanto en la decisión pura como en las pruebas del helper de navegador.
const REAL_USER_ID = "f3c05f24-7477-4ab5-8a06-02da75170e76";
const realUser = {
  id: REAL_USER_ID,
  created_at: "2026-12-06T23:06:23.864931+00:00",
  user_metadata: { rol: "coach", full_name: "Evaluacion Prueba" },
};

console.log("\n[meta-pixel-check] Decisión de CompleteRegistration\n");

// ── Caso real reportado ─────────────────────────────────────────────
// Usuario f3c05f24-... / evaluacionprueba2@gmail.com
// Identidad de Auth recién creada PERO ya tiene rol/perfil (coach).
// Con a07117f esto caía en `existing-user-has-role` y no enviaba nada.
const usuarioReal = {
  id: "f3c05f24-7477-4ab5-8a06-02da75170e76",
  created_at: "2026-12-06T23:06:23.864931+00:00",
  user_metadata: { rol: "coach", full_name: "Evaluacion Prueba" },
};
check(
  "caso real: identidad nueva + rol existente => ENVÍA",
  decideCompleteRegistration(usuarioReal, NOW),
  { shouldSend: true, isNewRegistration: true, reason: "new-registration" }
);

// Mismo usuario pero con el marcador de despacho actual => no duplicar.
check(
  "caso real ya despachado => omite (already-dispatched)",
  decideCompleteRegistration(
    {
      ...usuarioReal,
      user_metadata: {
        ...usuarioReal.user_metadata,
        meta_cr_dispatched_at: "2026-12-06T23:07:00.000Z",
      },
    },
    NOW
  ),
  { shouldSend: false, isNewRegistration: false, reason: "already-dispatched" }
);

// ── Registro nuevo normal ───────────────────────────────────────────
check(
  "cuenta nueva sin rol => envía",
  decideCompleteRegistration(
    { id: "user-nuevo", created_at: "2026-12-06T23:06:00.000Z", user_metadata: {} },
    NOW
  ),
  { shouldSend: true, isNewRegistration: true, reason: "new-registration" }
);

// ── Usuario existente que inicia sesión ─────────────────────────────
// Identidad vieja + rol. No debe enviar.
check(
  "usuario existente (rol + created_at viejo) => omite",
  decideCompleteRegistration(
    { id: "user-existente", created_at: OLD, user_metadata: { rol: "alumno" } },
    NOW
  ),
  { shouldSend: false, isNewRegistration: false, reason: "existing-user-has-role" }
);

// ── Recuperación de envíos previos fallidos ─────────────────────────
// Identidad nueva + rol (onboarding previo falló antes de enviar) + sin
// marcador => debe enviar. Este es el bug real corregido.
check(
  "identidad nueva + rol + sin marcador => envía (recupera envío fallido)",
  decideCompleteRegistration(
    { id: "user-retry", created_at: "2026-12-06T23:06:00.000Z", user_metadata: { rol: "coach" } },
    NOW
  ),
  { shouldSend: true, isNewRegistration: true, reason: "new-registration" }
);

// Sin rol aunque created_at sea viejo => primera vez que completa onboarding.
check(
  "created_at viejo sin rol => envía igual",
  decideCompleteRegistration({ id: "user-sin-rol", created_at: OLD, user_metadata: {} }, NOW),
  { shouldSend: true, isNewRegistration: true, reason: "new-registration" }
);

// Rol vacío no cuenta como existente.
check(
  "rol vacío => envía",
  decideCompleteRegistration(
    { id: "user-x", created_at: "2026-12-06T23:06:00.000Z", user_metadata: { rol: "   " } },
    NOW
  ),
  { shouldSend: true, isNewRegistration: true, reason: "new-registration" }
);

// Sin marcador pero identidad vieja y con rol => existente, omite.
check(
  "sin marcador + rol + identidad vieja => omite",
  decideCompleteRegistration(
    { id: "user-viejo-rol", created_at: "2024-06-01T00:00:00.000Z", user_metadata: { rol: "coach" } },
    NOW
  ),
  { shouldSend: false, isNewRegistration: false, reason: "existing-user-has-role" }
);

// Marcador actual presente + identidad nueva => ya despachado, no duplicar.
check(
  "marcador actual presente sin rol => omite",
  decideCompleteRegistration(
    {
      id: "user-ya",
      created_at: "2026-12-06T23:06:00.000Z",
      user_metadata: { meta_cr_dispatched_at: "2026-12-06T23:07:00.000Z" },
    },
    NOW
  ),
  { shouldSend: false, isNewRegistration: false, reason: "already-dispatched" }
);

// Marcador LEGADO (`meta_cr_sent_at`) + identidad nueva: se respeta para no
// re-disparar automáticamente eventos históricos. La recuperación es manual.
check(
  "marcador legado meta_cr_sent_at => omite (no re-dispara solo)",
  decideCompleteRegistration(
    {
      id: "user-legado",
      created_at: "2026-12-06T23:06:00.000Z",
      user_metadata: { meta_cr_sent_at: "2026-12-06T23:07:00.000Z" },
    },
    NOW
  ),
  { shouldSend: false, isNewRegistration: false, reason: "already-dispatched" }
);

// ── Casos borde ─────────────────────────────────────────────────────
check("sin usuario => omite", decideCompleteRegistration(null, NOW), {
  shouldSend: false,
  isNewRegistration: false,
  reason: "no-user",
});

check("sin id => omite", decideCompleteRegistration({ user_metadata: {} }, NOW), {
  shouldSend: false,
  isNewRegistration: false,
  reason: "no-user-id",
});

check(
  "created_at inválido + sin rol => envía",
  decideCompleteRegistration({ id: "u", created_at: "no-es-fecha", user_metadata: {} }, NOW),
  { shouldSend: true, isNewRegistration: true, reason: "new-registration" }
);

check(
  "created_at inválido + con rol => omite",
  decideCompleteRegistration({ id: "u", created_at: "no-es-fecha", user_metadata: { rol: "coach" } }, NOW),
  { shouldSend: false, isNewRegistration: false, reason: "existing-user-has-role" }
);

// ── Helpers ─────────────────────────────────────────────────────────
check("hasRoleMetadata coach", hasRoleMetadata({ user_metadata: { rol: "coach" } }), true);
check("hasRoleMetadata sin rol", hasRoleMetadata({ user_metadata: {} }), false);
check(
  "hasDispatchedMarker con fecha",
  hasDispatchedMarker({ user_metadata: { meta_cr_dispatched_at: "2026-01-01T00:00:00Z" } }),
  true
);
check(
  "hasDispatchedMarker vacío",
  hasDispatchedMarker({ user_metadata: { meta_cr_dispatched_at: "  " } }),
  false
);
check(
  "hasDispatchedMarker NO acepta el marcador legado",
  hasDispatchedMarker({ user_metadata: { meta_cr_sent_at: "2026-01-01T00:00:00Z" } }),
  false
);
check(
  "hasLegacySentMarker con fecha",
  hasLegacySentMarker({ user_metadata: { meta_cr_sent_at: "2026-01-01T00:00:00Z" } }),
  true
);
check(
  "hasAnyDispatchMarker incluye el legado",
  hasAnyDispatchMarker({ user_metadata: { meta_cr_sent_at: "2026-01-01T00:00:00Z" } }),
  true
);
check(
  "isNewAuthIdentity reciente",
  isNewAuthIdentity({ created_at: "2026-12-06T23:06:23.864931+00:00" }, NOW),
  true
);
check("isNewAuthIdentity vieja", isNewAuthIdentity({ created_at: OLD }, NOW), false);

// Reutilización de eventID (dedup Pixel <-> CAPI en el futuro).
check("eventID válido se reutiliza", isReusableEventId("abc-123"), true);
check("eventID vacío no se reutiliza", isReusableEventId(""), false);
check("eventID no-string no se reutiliza", isReusableEventId(42), false);

// eventID estable por identidad. NO es una garantía de dedup browser-browser:
// Meta sólo deduplica Pixel <-> Conversions API (ver documentación en el core).
check(
  "eventID determinístico: mismo userId => mismo ID",
  completeRegistrationEventId("user-1"),
  completeRegistrationEventId("user-1")
);
check(
  "eventID determinístico: distinto userId => distinto ID",
  completeRegistrationEventId("user-1") !== completeRegistrationEventId("user-2"),
  true
);
check(
  "eventID determinístico: válido para reutilizar",
  isReusableEventId(completeRegistrationEventId(REAL_USER_ID)),
  true
);

// ── Helper de navegador: window / localStorage / fbq simulados ──────
// No hay navegador real ni red. `fbq` es un espía local: nunca llega a Meta.
const pixelPath = resolve(here, "../src/lib/meta-pixel.ts");
const pixelCompiled = ts.transpileModule(readFileSync(pixelPath, "utf8"), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;

let uuidSeq = 0;

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
    raw: (k) => {
      const v = map.get(k);
      return v ? JSON.parse(v) : null;
    },
  };
}

/**
 * `fbq` espía. Con `real: true` imita a fbevents.js (define `callMethod` y
 * `getState`). Con `real: false` imita al stub del snippet: `loaded = true`,
 * `queue = []`, pero SIN `callMethod` (no debe considerarse listo).
 */
function makeFbq({ real = true } = {}) {
  const calls = [];
  const fn = (...args) => calls.push(args);
  fn.loaded = true;
  fn.queue = [];
  if (real) {
    fn.callMethod = (...args) => calls.push(args);
    fn.getState = () => ({});
  }
  return { calls, fn };
}

/**
 * Web Locks simulado: serializa callbacks por nombre, como el navegador real.
 * Sirve para probar que dos módulos aislados (dos "pestañas") que comparten
 * storage y lock manager sólo envían una vez.
 */
function makeLockManager() {
  const tails = new Map();
  return {
    request(name, _options, callback) {
      const previous = tails.get(name) ?? Promise.resolve();
      const run = previous.then(() => callback());
      // La cola sigue aunque un callback falle.
      tails.set(name, run.then(() => {}, () => {}));
      return run;
    },
  };
}

/**
 * Carga una copia aislada de meta-pixel.ts con reloj y storage falsos.
 *
 * `asyncTimers: true` encola los timers y permite avanzarlos con
 * `await env.advance(ms)` (necesario para probar la barrera de navegación).
 * Por defecto los timers son síncronos (avanzan el reloj y ejecutan al toque).
 */
function loadPixel({
  storage = makeStorage(),
  fbq = null,
  locks = null,
  start,
  asyncTimers = false,
} = {}) {
  let now = start ?? NOW;
  const FakeDate = class extends Date {
    static now() {
      return now;
    }
  };

  // El núcleo se evalúa con el mismo reloj falso.
  const coreModule = { exports: {} };
  vm.runInNewContext(
    compiled,
    { module: coreModule, exports: coreModule.exports, console, Date: FakeDate },
    { filename: corePath }
  );

  const listeners = new Map();
  let timers = [];
  let timerSeq = 0;

  const setTimeoutImpl = asyncTimers
    ? (fn, ms) => {
        const id = ++timerSeq;
        timers.push({ id, at: now + ms, fn });
        return id;
      }
    : (fn, ms) => {
        now += ms;
        fn();
        return ++timerSeq;
      };
  const clearTimeoutImpl = asyncTimers
    ? (id) => {
        timers = timers.filter((t) => t.id !== id);
      }
    : () => {};

  const win = {
    localStorage: storage,
    setTimeout: setTimeoutImpl,
    clearTimeout: clearTimeoutImpl,
    addEventListener: (type, handler) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener: (type, handler) => {
      listeners.get(type)?.delete(handler);
    },
  };
  if (fbq) win.fbq = fbq;

  const emitScriptError = (src) => {
    const event = { target: { src } };
    for (const handler of listeners.get("error") ?? []) handler(event);
  };

  const pixelModule = { exports: {} };
  const context = {
    module: pixelModule,
    exports: pixelModule.exports,
    console: { info: () => {}, log: () => {}, error: () => {} },
    window: win,
    document: { readyState: "complete", addEventListener: () => {} },
    crypto: { randomUUID: () => `evt-${++uuidSeq}` },
    Date: FakeDate,
    // Sin locks => `navigator` no existe y se usa el fallback de lease.
    navigator: locks ? { locks } : undefined,
    require: (spec) => {
      if (spec === "./meta-pixel-core") return coreModule.exports;
      throw new Error(`require inesperado: ${spec}`);
    },
  };
  vm.runInNewContext(pixelCompiled, context, { filename: pixelPath });

  const advance = async (ms = Infinity) => {
    if (!asyncTimers) {
      await new Promise((r) => setImmediate(r));
      return;
    }
    const deadline = ms === Infinity ? Infinity : now + ms;
    while (true) {
      timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = timers[0];
      if (!next || next.at > deadline) {
        if (ms !== Infinity) now = Math.max(now, deadline);
        break;
      }
      timers.shift();
      now = Math.max(now, next.at);
      next.fn();
      // Deja correr microtasks/promesas antes del próximo timer.
      await new Promise((r) => setImmediate(r));
    }
    await new Promise((r) => setImmediate(r));
  };

  return {
    api: pixelModule.exports,
    storage,
    win,
    advance,
    emitScriptError,
    get now() {
      return now;
    },
    pendingTimers: () => timers.length,
  };
}

console.log("\n[meta-pixel-check] Helper de Pixel (fbq/storage simulados)\n");

// 1) STUB sin fbevents.js: NO se confunde con la librería real. No se llama al
//    stub, no se marca despachado y queda PENDIENTE con el eventID.
{
  const stub = makeFbq({ real: false });
  const env = loadPixel({ fbq: stub.fn });
  const res = await env.api.trackCompleteRegistration(realUser);
  const pending = env.storage.raw("viking_meta_cr_pending") ?? {};
  const dispatched = env.storage.raw("viking_meta_cr_fired") ?? {};

  check("stub: dispatched=false", res.dispatched, false);
  check("stub: motivo timeout", res.reason, "fbq-timeout");
  check("stub: NO llama al stub", stub.calls.length, 0);
  check("stub: queda PENDIENTE", Object.keys(pending), [REAL_USER_ID]);
  check("stub: NO se marca despachado", Object.keys(dispatched), []);
  check("stub: guarda eventID", typeof pending[REAL_USER_ID]?.eventId, "string");

  // 2) Cuando fbevents.js carga, el reintento despacha UNA vez con el MISMO ID.
  const eventId = pending[REAL_USER_ID].eventId;
  const real = makeFbq();
  env.win.fbq = real.fn;
  await env.api.flushPendingCompleteRegistrations();
  const after = env.storage.raw("viking_meta_cr_fired") ?? {};
  check("reintento: fbq real llamado 1 vez", real.calls.length, 1);
  check("reintento: mismo eventID", real.calls[0]?.[3]?.eventID, eventId);
  check("reintento: pasa a despachado", after[REAL_USER_ID]?.eventId, eventId);
  check("reintento: limpia pendiente", env.storage.raw("viking_meta_cr_pending"), {});
  check(
    "reintento: motivo already-dispatched al repetir",
    (await env.api.trackCompleteRegistration(realUser)).reason,
    "already-dispatched"
  );
  await env.api.flushPendingCompleteRegistrations();
  check("reintento: no duplica si se reintenta otra vez", real.calls.length, 1);
}

// 3) Librería real disponible: despacha, escribe marcador local y NO invoca
//    ningún callback de entrega (Meta Pixel no lo provee).
{
  const real = makeFbq();
  let callbackCalls = 0;
  real.fn.eventCallback = () => {
    callbackCalls += 1;
  };
  const env = loadPixel({ fbq: real.fn });
  const res = await env.api.trackCompleteRegistration(realUser);
  const dispatched = env.storage.raw("viking_meta_cr_fired") ?? {};

  check("librería real: dispatched=true", res.dispatched, true);
  check("librería real: motivo", res.reason, "new-registration");
  check(
    "librería real: eventID determinístico",
    res.eventId,
    completeRegistrationEventId(REAL_USER_ID)
  );
  check("librería real: fbq llamado 1 vez", real.calls.length, 1);
  check(
    "librería real: argumentos track/CompleteRegistration/eventID",
    real.calls[0],
    ["track", "CompleteRegistration", {}, { eventID: res.eventId }]
  );
  check("librería real: NO invoca eventCallback inexistente", callbackCalls, 0);
  check("librería real: marcador local escrito", dispatched[REAL_USER_ID]?.eventId, res.eventId);
  check("librería real: pending limpio", env.storage.raw("viking_meta_cr_pending"), {});
  check("librería real: dispatchedAt presente", typeof res.dispatchedAt, "number");

  const second = await env.api.trackCompleteRegistration(realUser);
  check("librería real: segundo intento omite", second.reason, "already-dispatched");
  check("librería real: segundo intento no duplica", real.calls.length, 1);
}

// 4) Aviso de despacho: permite persistir el marcador server-side tras un
//    flush/fuera del onboarding. Un listener que falla no rompe el despacho.
{
  const real = makeFbq();
  const env = loadPixel({ fbq: real.fn });
  let notified = null;
  const unsubscribe = env.api.onMetaPixelDispatch((userId, at) => {
    notified = { userId, at };
  });
  const res = await env.api.trackCompleteRegistration(realUser);
  check("listener: notificado", notified?.userId, REAL_USER_ID);
  check("listener: dispatchedAt coincide", notified?.at, res.dispatchedAt);
  unsubscribe();

  const env2 = loadPixel({ fbq: makeFbq().fn });
  env2.api.onMetaPixelDispatch(() => {
    throw new Error("listener boom");
  });
  const res2 = await env2.api.trackCompleteRegistration(realUser);
  check("listener que lanza no rompe el despacho", res2.dispatched, true);
}

// 5) Error al cargar fbevents.js (adblock/red/CSP): no se llama al stub, el
//    pendiente se conserva y NO se marca despachado.
{
  const stub = makeFbq({ real: false });
  const env = loadPixel({ fbq: stub.fn });
  env.emitScriptError("https://connect.facebook.net/en_US/fbevents.js");
  const res = await env.api.trackCompleteRegistration(realUser);
  const pending = env.storage.raw("viking_meta_cr_pending") ?? {};

  check("script error: dispatched=false", res.dispatched, false);
  check("script error: motivo", res.reason, "fbq-script-error");
  check("script error: NO llama al stub", stub.calls.length, 0);
  check("script error: queda PENDIENTE", Object.keys(pending), [REAL_USER_ID]);
  check("script error: NO se marca despachado", env.storage.raw("viking_meta_cr_fired") ?? {}, {});
}

// 6) Flush en background sin librería real: conserva el pendiente y no marca.
{
  const storage = makeStorage({
    viking_meta_cr_pending: JSON.stringify({
      [REAL_USER_ID]: { eventId: completeRegistrationEventId(REAL_USER_ID), at: NOW - 1000 },
    }),
  });
  const env = loadPixel({ storage, fbq: null });
  await env.api.flushPendingCompleteRegistrations({ timeoutMs: 0 });
  check(
    "flush sin pixel: conserva PENDIENTE",
    Object.keys(env.storage.raw("viking_meta_cr_pending") ?? {}),
    [REAL_USER_ID]
  );
  check(
    "flush sin pixel: NO marca despachado",
    env.storage.raw("viking_meta_cr_fired") ?? {},
    {}
  );
}

// 7) Navegación dura durante un despacho en curso (timers asíncronos):
//    la barrera espera, y antes de que la librería esté lista NO hay marcador.
{
  const stub = makeFbq({ real: false });
  const env = loadPixel({ fbq: stub.fn, asyncTimers: true });
  const trackPromise = env.api.trackCompleteRegistration(realUser);

  // Deja adquirir el lease y entrar en la sección crítica.
  await env.advance(50);
  check("navegación: hay despacho en curso", env.api.isMetaPixelDispatchInProgress(), true);
  check(
    "navegación: todavía NO hay marcador",
    env.storage.raw("viking_meta_cr_fired") ?? {},
    {}
  );
  check(
    "navegación: el pendiente ya está reclamado",
    Object.keys(env.storage.raw("viking_meta_cr_pending") ?? {}),
    [REAL_USER_ID]
  );

  const idlePromise = env.api.waitForMetaPixelDispatch(2500);
  const real = makeFbq();
  env.win.fbq = real.fn;
  await env.advance(2000);
  const [res, idle] = await Promise.all([trackPromise, idlePromise]);

  check("navegación: esperó al despacho", idle, true);
  check("navegación: terminó despachando", res.dispatched, true);
  check("navegación: fbq real llamado 1 vez", real.calls.length, 1);
  check(
    "navegación: marcador escrito",
    (env.storage.raw("viking_meta_cr_fired") ?? {})[REAL_USER_ID]?.eventId,
    res.eventId
  );
}

// 8) Si la navegación no puede esperar (timeout acotado), igual no se marca
//    despachado antes de tiempo y el pendiente queda para reintento.
{
  const stub = makeFbq({ real: false });
  const env = loadPixel({ fbq: stub.fn, asyncTimers: true });
  const trackPromise = env.api.trackCompleteRegistration(realUser);
  await env.advance(50);

  const idlePromise = env.api.waitForMetaPixelDispatch(100);
  await env.advance(150);
  const idle = await idlePromise;
  check("navegación timeout: devuelve false", idle, false);
  check(
    "navegación timeout: NO marca despachado",
    env.storage.raw("viking_meta_cr_fired") ?? {},
    {}
  );

  await env.advance(2000);
  const res = await trackPromise;
  check("navegación timeout: track no despachó", res.dispatched, false);
  check(
    "navegación timeout: PENDIENTE conservado",
    Object.keys(env.storage.raw("viking_meta_cr_pending") ?? {}),
    [REAL_USER_ID]
  );
}

// 9) Dos intentos concurrentes en la misma pestaña => un solo despacho.
{
  const real = makeFbq();
  const env = loadPixel({ fbq: real.fn });
  const [a, b] = await Promise.all([
    env.api.trackCompleteRegistration(realUser),
    env.api.trackCompleteRegistration(realUser),
  ]);
  check("concurrente: ambos dispatched=true", [a.dispatched, b.dispatched], [true, true]);
  check("concurrente: mismo eventID", [a.eventId, b.eventId], [a.eventId, a.eventId]);
  check("concurrente: fbq llamado 1 vez", real.calls.length, 1);
}

// 10) Usuario existente (rol + identidad vieja): no dispara.
{
  const real = makeFbq();
  const env = loadPixel({ fbq: real.fn });
  const res = await env.api.trackCompleteRegistration({
    id: "user-existente",
    created_at: "2025-01-01T00:00:00.000Z",
    user_metadata: { rol: "alumno" },
  });
  check("existente: dispatched=false", res.dispatched, false);
  check("existente: motivo", res.reason, "existing-user-has-role");
  check("existente: fbq NO llamado", real.calls.length, 0);
}

// 11) Marcador server-side actual presente: no reenvía aunque la identidad sea
//     nueva.
{
  const real = makeFbq();
  const env = loadPixel({ fbq: real.fn });
  const res = await env.api.trackCompleteRegistration({
    ...realUser,
    user_metadata: {
      ...realUser.user_metadata,
      meta_cr_dispatched_at: "2026-12-06T23:07:00.000Z",
    },
  });
  check("ya despachado: dispatched=false", res.dispatched, false);
  check("ya despachado: motivo", res.reason, "already-dispatched");
  check("ya despachado: fbq NO llamado", real.calls.length, 0);
}

// 12) Marcador LEGADO: tampoco se re-dispara automáticamente. La recuperación
//     histórica es manual y con confirmación.
{
  const real = makeFbq();
  const env = loadPixel({ fbq: real.fn });
  const res = await env.api.trackCompleteRegistration({
    ...realUser,
    user_metadata: {
      ...realUser.user_metadata,
      meta_cr_sent_at: "2026-12-06T23:07:00.000Z",
    },
  });
  check("legado: dispatched=false", res.dispatched, false);
  check("legado: motivo already-dispatched", res.reason, "already-dispatched");
  check("legado: fbq NO llamado", real.calls.length, 0);
}

// 13) Segundo intento en la misma pestaña: el registro local evita reenviar
//     aunque el marcador server-side no se haya escrito.
{
  const real = makeFbq();
  const env = loadPixel({ fbq: real.fn });
  const first = await env.api.trackCompleteRegistration(realUser);
  const second = await env.api.trackCompleteRegistration(realUser);
  check("segundo intento: fbq llamado 1 vez", real.calls.length, 1);
  check(
    "segundo intento: mismo eventID",
    [first.eventId, second.eventId],
    [first.eventId, first.eventId]
  );
  check(
    "segundo intento: dispatched=true (ya despachado)",
    [first.dispatched, second.dispatched],
    [true, true]
  );
}

// 14) Dos PESTAÑAS reales: módulos aislados que comparten storage, lock manager
//     y fbq. Web Locks serializa y la segunda ve el registro => un solo envío.
{
  const storage = makeStorage();
  const locks = makeLockManager();
  const real = makeFbq();
  const tabA = loadPixel({ storage, locks, fbq: real.fn });
  const tabB = loadPixel({ storage, locks, fbq: real.fn });
  const [a, b] = await Promise.all([
    tabA.api.trackCompleteRegistration(realUser),
    tabB.api.trackCompleteRegistration(realUser),
  ]);
  check("dos pestañas: fbq llamado 1 vez", real.calls.length, 1);
  check("dos pestañas: ambos dispatched=true", [a.dispatched, b.dispatched], [true, true]);
  check(
    "dos pestañas: mismo eventID",
    [a.eventId, b.eventId],
    [a.eventId, a.eventId]
  );
  check(
    "dos pestañas: eventID determinístico por userId",
    a.eventId,
    completeRegistrationEventId(REAL_USER_ID)
  );
}

// 15) Fallback sin Web Locks: el flujo funciona y el registro local evita
//     duplicar.
{
  const storage = makeStorage();
  const real = makeFbq();
  const env = loadPixel({ storage, locks: null, fbq: real.fn });
  const first = await env.api.trackCompleteRegistration(realUser);
  const second = await env.api.trackCompleteRegistration(realUser);
  check("sin Web Locks: primer despacho OK", first.dispatched, true);
  check("sin Web Locks: fbq llamado 1 vez", real.calls.length, 1);
  check("sin Web Locks: segundo dispatched=true", second.dispatched, true);
  check(
    "sin Web Locks: mismo eventID",
    [first.eventId, second.eventId],
    [first.eventId, first.eventId]
  );
}

// 16) Web Locks existe pero falla: se cae al lease local sin romper el envío.
{
  const storage = makeStorage();
  const real = makeFbq();
  const throwingLocks = {
    request() {
      return Promise.reject(new Error("locks boom"));
    },
  };
  const env = loadPixel({ storage, locks: throwingLocks, fbq: real.fn });
  const res = await env.api.trackCompleteRegistration(realUser);
  check("Web Locks falla: no rechaza", res.dispatched, true);
  check("Web Locks falla: fbq llamado 1 vez", real.calls.length, 1);
  const after = env.storage.raw("viking_meta_cr_fired") ?? {};
  check("Web Locks falla: queda marcador", after[REAL_USER_ID]?.eventId, res.eventId);
}

// 17) fbq real que LANZA: no marca despachado, el helper resuelve y el pending
//     se reintenta luego con el MISMO eventID.
{
  const throwingReal = (..._args) => {
    throw new Error("fbq boom");
  };
  throwingReal.callMethod = () => {};
  const env = loadPixel({ fbq: throwingReal });
  const res = await env.api.trackCompleteRegistration(realUser);
  const pending = env.storage.raw("viking_meta_cr_pending") ?? {};
  check("fbq lanza: dispatched=false", res.dispatched, false);
  check("fbq lanza: motivo", res.reason, "dispatch-failed");
  check("fbq lanza: queda PENDIENTE", Object.keys(pending), [REAL_USER_ID]);
  check("fbq lanza: NO se marca despachado", env.storage.raw("viking_meta_cr_fired") ?? {}, {});

  const real = makeFbq();
  env.win.fbq = real.fn;
  await env.api.flushPendingCompleteRegistrations();
  check("fbq lanza: reintento despacha 1 vez", real.calls.length, 1);
  check("fbq lanza: reintento usa el mismo eventID", real.calls[0]?.[3]?.eventID, res.eventId);
}

// 18) El evento se despachó pero falló el guardado de metadatos server-side. Un
//     nuevo intento (otra carga) no reenvía: el registro local lo impide.
{
  const storage = makeStorage();
  const real = makeFbq();
  const env = loadPixel({ storage, fbq: real.fn });
  const first = await env.api.trackCompleteRegistration(realUser);
  check("metadata falla: evento despachado 1 vez", real.calls.length, 1);
  check("metadata falla: primer dispatched=true", first.dispatched, true);

  // Misma storage => misma pestaña recargada (nuevo módulo, mismo localStorage).
  const env2 = loadPixel({ storage, fbq: real.fn });
  const second = await env2.api.trackCompleteRegistration(realUser);
  check("metadata falla: no reenvía", real.calls.length, 1);
  check("metadata falla: segundo dispatched=true", second.dispatched, true);
  check(
    "metadata falla: mismo eventID",
    [first.eventId, second.eventId],
    [first.eventId, first.eventId]
  );
}

// 19) Recuperación de un pendiente fresco: mismo eventID.
{
  const storage = makeStorage({
    viking_meta_cr_pending: JSON.stringify({
      [REAL_USER_ID]: { eventId: "cr_custom_fresh", at: NOW - 1000 },
    }),
  });
  const real = makeFbq();
  const env = loadPixel({ storage, fbq: real.fn });
  await env.api.flushPendingCompleteRegistrations();
  check("pendiente fresco: fbq llamado 1 vez", real.calls.length, 1);
  check("pendiente fresco: reutiliza eventID", real.calls[0]?.[3]?.eventID, "cr_custom_fresh");
  check(
    "pendiente fresco: marca despachado",
    (env.storage.raw("viking_meta_cr_fired") ?? {})[REAL_USER_ID]?.eventId,
    "cr_custom_fresh"
  );
}

// 20) Pendiente > 7 días: se descarta con log explícito, NO se despacha y NO se
//     marca como enviado.
{
  const oldAt = NOW - 8 * DAY_MS;
  const storage = makeStorage({
    viking_meta_cr_pending: JSON.stringify({
      [REAL_USER_ID]: { eventId: "cr_old", at: oldAt },
    }),
  });
  const real = makeFbq();
  const env = loadPixel({ storage, fbq: real.fn });
  await env.api.flushPendingCompleteRegistrations();
  check("pendiente vencido: fbq NO llamado", real.calls.length, 0);
  check("pendiente vencido: borra PENDIENTE", env.storage.raw("viking_meta_cr_pending") ?? {}, {});
  check("pendiente vencido: NO marca despachado", env.storage.raw("viking_meta_cr_fired") ?? {}, {});

  // Al reintentar el alta, se usa el eventID determinístico, no el vencido.
  const env2 = loadPixel({
    storage: makeStorage({
      viking_meta_cr_pending: JSON.stringify({
        [REAL_USER_ID]: { eventId: "cr_old", at: oldAt },
      }),
    }),
    fbq: real.fn,
  });
  const res = await env2.api.trackCompleteRegistration(realUser);
  check(
    "pendiente vencido: track usa eventID determinístico",
    res.eventId,
    completeRegistrationEventId(REAL_USER_ID)
  );
}

// 21) Un pendiente fresco conserva su antigüedad al reintentar (no extiende
//     indefinidamente la ventana de 7 días).
{
  const initialAt = NOW - 1000;
  const storage = makeStorage({
    viking_meta_cr_pending: JSON.stringify({
      [REAL_USER_ID]: { eventId: "cr_fresh_age", at: initialAt },
    }),
  });
  const env = loadPixel({ storage, fbq: makeFbq({ real: false }).fn });
  await env.api.trackCompleteRegistration(realUser);
  const rec = (env.storage.raw("viking_meta_cr_pending") ?? {})[REAL_USER_ID];
  check("pendiente fresco: conserva at original", rec?.at, initialAt);
  check("pendiente fresco: conserva eventID", rec?.eventId, "cr_fresh_age");
}

// 22) Recuperación manual: deshabilitada por defecto, requiere flag + confirmación
//     explícita y advierte del riesgo de duplicación.
{
  // Flag apagado.
  const real = makeFbq();
  const env = loadPixel({ fbq: real.fn });
  const res = await env.api.recoverCompleteRegistrationManually(REAL_USER_ID, {
    confirmDuplicateRisk: true,
  });
  check("manual debug off: performed=false", res.performed, false);
  check("manual debug off: motivo", res.reason, "debug-disabled");
  check("manual debug off: fbq NO llamado", real.calls.length, 0);
}

{
  // Flag prendido pero sin confirmación.
  const real = makeFbq();
  const env = loadPixel({
    storage: makeStorage({ viking_meta_debug: "1" }),
    fbq: real.fn,
  });
  const res = await env.api.recoverCompleteRegistrationManually(REAL_USER_ID, {});
  check("manual sin confirmación: performed=false", res.performed, false);
  check("manual sin confirmación: motivo", res.reason, "confirmation-required");
  check("manual sin confirmación: fbq NO llamado", real.calls.length, 0);
}

{
  // Flag + confirmación: despacha manualmente, incluso si hay marcador legado.
  const real = makeFbq();
  const env = loadPixel({
    storage: makeStorage({ viking_meta_debug: "1" }),
    fbq: real.fn,
  });
  const res = await env.api.recoverCompleteRegistrationManually(REAL_USER_ID, {
    confirmDuplicateRisk: true,
  });
  check("manual confirmado: performed=true", res.performed, true);
  check("manual confirmado: motivo", res.reason, "dispatched");
  check("manual confirmado: fbq llamado 1 vez", real.calls.length, 1);
  check(
    "manual confirmado: eventID determinístico",
    res.eventId,
    completeRegistrationEventId(REAL_USER_ID)
  );
  check(
    "manual confirmado: marcador local escrito",
    (env.storage.raw("viking_meta_cr_fired") ?? {})[REAL_USER_ID]?.eventId,
    res.eventId
  );
}

// 23) Herramientas de depuración expuestas sólo con el flag.
{
  const off = loadPixel({ storage: makeStorage() });
  check("debug tools off: undefined", off.win.vikingMetaPixel, undefined);
  const on = loadPixel({ storage: makeStorage({ viking_meta_debug: "1" }) });
  check(
    "debug tools on: recuperación disponible",
    typeof on.win.vikingMetaPixel?.recoverCompleteRegistration,
    "function"
  );
  check(
    "debug tools on: flush disponible",
    typeof on.win.vikingMetaPixel?.flushPendingCompleteRegistrations,
    "function"
  );
}

// 24) Barrera idle: sin despacho en curso, la navegación no espera.
{
  const env = loadPixel({});
  const idle = await env.api.waitForMetaPixelDispatch(10);
  check("barrera idle: true inmediato", idle, true);
}

console.log(`\n[meta-pixel-check] ${passed} ok, ${failures.length} fallidos\n`);

if (failures.length > 0) {
  console.error("[meta-pixel-check] FALLÓ:\n" + failures.join("\n\n"));
  process.exit(1);
}
console.log("[meta-pixel-check] Todo OK\n");
