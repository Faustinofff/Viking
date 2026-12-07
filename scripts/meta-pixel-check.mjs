// Prueba de la lógica de CompleteRegistration (decisión + helper de Pixel).
//
// No usa navegador real, red ni Meta: NO envía eventos ni crea cuentas.
// Transpila en memoria `src/lib/meta-pixel-core.ts` y `src/lib/meta-pixel.ts`,
// simula `window`, `localStorage`, `fbq`, Web Locks y el reloj, y valida:
//   - la decisión pura (incluido el caso real reportado),
//   - que fbq ausente deje el evento PENDIENTE y se reintente al cargar,
//   - que el reintento use el MISMO eventID y no se pierda,
//   - que dos pestañas simultáneas envíen UNA sola vez (Web Locks),
//   - que el fallback sin Web Locks no rompa el flujo,
//   - que un error al guardar metadatos tras encolar no reenvíe,
//   - que un usuario existente no dispare el evento.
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
  hasRoleMetadata,
  hasSentMarker,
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

// Mismo usuario pero con el marcador de envío => no duplicar.
check(
  "caso real ya enviado => omite (already-sent)",
  decideCompleteRegistration(
    {
      ...usuarioReal,
      user_metadata: { ...usuarioReal.user_metadata, meta_cr_sent_at: "2026-12-06T23:07:00.000Z" },
    },
    NOW
  ),
  { shouldSend: false, isNewRegistration: false, reason: "already-sent" }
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

// Marcador presente + identidad vieja y sin rol => ya enviado, no duplicar.
check(
  "marcador presente sin rol => omite",
  decideCompleteRegistration(
    {
      id: "user-ya",
      created_at: "2026-12-06T23:06:00.000Z",
      user_metadata: { meta_cr_sent_at: "2026-12-06T23:07:00.000Z" },
    },
    NOW
  ),
  { shouldSend: false, isNewRegistration: false, reason: "already-sent" }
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
check("hasSentMarker con fecha", hasSentMarker({ user_metadata: { meta_cr_sent_at: "2026-01-01T00:00:00Z" } }), true);
check("hasSentMarker vacío", hasSentMarker({ user_metadata: { meta_cr_sent_at: "  " } }), false);
check(
  "isNewAuthIdentity reciente",
  isNewAuthIdentity({ created_at: "2026-12-06T23:06:23.864931+00:00" }, NOW),
  true
);
check("isNewAuthIdentity vieja", isNewAuthIdentity({ created_at: OLD }, NOW), false);

// Reutilización de eventID (dedup de Meta en reintentos).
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

function makeFbq() {
  const calls = [];
  return { calls, fn: (...args) => calls.push(args) };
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

/** Carga una copia aislada de meta-pixel.ts con reloj y storage falsos. */
function loadPixel({ storage = makeStorage(), fbq = null, locks = null, start } = {}) {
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

  const win = {
    localStorage: storage,
    setTimeout: (fn, ms) => {
      now += ms;
      fn();
    },
  };
  if (fbq) win.fbq = fbq;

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

  return { api: pixelModule.exports, storage, win };
}

console.log("\n[meta-pixel-check] Helper de Pixel (fbq/storage simulados)\n");

// 1) fbq todavía no está: NO se pierde, queda PENDIENTE y NO se marca enviado.
{
  const env = loadPixel({ fbq: null });
  const res = await env.api.trackCompleteRegistration(realUser);
  const pending = env.storage.raw("viking_meta_cr_pending") ?? {};
  const sent = env.storage.raw("viking_meta_cr_fired") ?? {};
  check("fbq ausente: sent=false", res.sent, false);
  check("fbq ausente: motivo", res.reason, "fbq-unavailable");
  check("fbq ausente: queda PENDIENTE", Object.keys(pending), [REAL_USER_ID]);
  check("fbq ausente: NO se marca enviado", Object.keys(sent), []);
  check("fbq ausente: guarda eventID", typeof pending[REAL_USER_ID]?.eventId, "string");

  // 2) Cuando fbq carga, el reintento envía UNA vez con el MISMO eventID.
  const eventId = pending[REAL_USER_ID].eventId;
  const spy = makeFbq();
  env.win.fbq = spy.fn;
  await env.api.flushPendingCompleteRegistrations();
  const after = env.storage.raw("viking_meta_cr_fired") ?? {};
  check("reintento: fbq llamado 1 vez", spy.calls.length, 1);
  check("reintento: mismo eventID", spy.calls[0]?.[3]?.eventID, eventId);
  check("reintento: pasa a enviado", after[REAL_USER_ID]?.eventId, eventId);
  check("reintento: limpia pendiente", env.storage.raw("viking_meta_cr_pending"), {});

  await env.api.flushPendingCompleteRegistrations();
  check("reintento: no duplica si se reintenta otra vez", spy.calls.length, 1);
}

// 3) Dos intentos concurrentes => un solo envío y el mismo eventID.
{
  const spy = makeFbq();
  const env = loadPixel({ fbq: spy.fn });
  const [a, b] = await Promise.all([
    env.api.trackCompleteRegistration(realUser),
    env.api.trackCompleteRegistration(realUser),
  ]);
  check("concurrente: ambos sent=true", [a.sent, b.sent], [true, true]);
  check("concurrente: mismo eventID", [a.eventId, b.eventId], [a.eventId, a.eventId]);
  check("concurrente: fbq llamado 1 vez", spy.calls.length, 1);
}

// 4) Usuario existente (rol + identidad vieja): no dispara.
{
  const spy = makeFbq();
  const env = loadPixel({ fbq: spy.fn });
  const res = await env.api.trackCompleteRegistration({
    id: "user-existente",
    created_at: "2025-01-01T00:00:00.000Z",
    user_metadata: { rol: "alumno" },
  });
  check("existente: sent=false", res.sent, false);
  check("existente: motivo", res.reason, "existing-user-has-role");
  check("existente: fbq NO llamado", spy.calls.length, 0);
}

// 5) Marcador server-side presente: no reenvía aunque la identidad sea nueva.
{
  const spy = makeFbq();
  const env = loadPixel({ fbq: spy.fn });
  const res = await env.api.trackCompleteRegistration({
    ...realUser,
    user_metadata: {
      ...realUser.user_metadata,
      meta_cr_sent_at: "2026-12-06T23:07:00.000Z",
    },
  });
  check("ya enviado: sent=false", res.sent, false);
  check("ya enviado: motivo", res.reason, "already-sent");
  check("ya enviado: fbq NO llamado", spy.calls.length, 0);
}

// 6) Segundo intento en la misma pestaña: el registro local SENT evita
//    reenviar aunque el marcador server-side no se haya escrito.
{
  const spy = makeFbq();
  const env = loadPixel({ fbq: spy.fn });
  const first = await env.api.trackCompleteRegistration(realUser);
  const second = await env.api.trackCompleteRegistration(realUser);
  check("segundo intento: fbq llamado 1 vez", spy.calls.length, 1);
  check(
    "segundo intento: mismo eventID",
    [first.eventId, second.eventId],
    [first.eventId, first.eventId]
  );
  check("segundo intento: ambos sent=true", [first.sent, second.sent], [true, true]);
}

// 7) Dos PESTAÑAS reales: módulos aislados que comparten storage, lock manager
//    y fbq. Web Locks serializa y la segunda ve el SENT => un solo envío.
{
  const storage = makeStorage();
  const locks = makeLockManager();
  const spy = makeFbq();
  const tabA = loadPixel({ storage, locks, fbq: spy.fn });
  const tabB = loadPixel({ storage, locks, fbq: spy.fn });
  const [a, b] = await Promise.all([
    tabA.api.trackCompleteRegistration(realUser),
    tabB.api.trackCompleteRegistration(realUser),
  ]);
  check("dos pestañas: fbq llamado 1 vez", spy.calls.length, 1);
  check("dos pestañas: ambos sent=true", [a.sent, b.sent], [true, true]);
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

// 8) Fallback sin Web Locks: el flujo funciona y el SENT local evita duplicar.
{
  const storage = makeStorage();
  const spy = makeFbq();
  const env = loadPixel({ storage, locks: null, fbq: spy.fn });
  const first = await env.api.trackCompleteRegistration(realUser);
  const second = await env.api.trackCompleteRegistration(realUser);
  check("sin Web Locks: primer envío OK", first.sent, true);
  check("sin Web Locks: fbq llamado 1 vez", spy.calls.length, 1);
  check("sin Web Locks: segundo sent=true (ya enviado)", second.sent, true);
  check(
    "sin Web Locks: mismo eventID",
    [first.eventId, second.eventId],
    [first.eventId, first.eventId]
  );
}

// 9) Web Locks existe pero falla: se cae al lease local sin romper el envío.
{
  const storage = makeStorage();
  const spy = makeFbq();
  const throwingLocks = {
    request() {
      return Promise.reject(new Error("locks boom"));
    },
  };
  const env = loadPixel({ storage, locks: throwingLocks, fbq: spy.fn });
  const res = await env.api.trackCompleteRegistration(realUser);
  check("Web Locks falla: no rechaza", res.sent, true);
  check("Web Locks falla: fbq llamado 1 vez", spy.calls.length, 1);
  const after = env.storage.raw("viking_meta_cr_fired") ?? {};
  check("Web Locks falla: queda SENT", after[REAL_USER_ID]?.eventId, res.eventId);
}

// 10) fbq que LANZA: no marca enviado, el helper resuelve (no rechaza) y el
//     pending se puede reintentar luego con el mismo eventID.
{
  const env = loadPixel({
    fbq: () => {
      throw new Error("fbq boom");
    },
  });
  const res = await env.api.trackCompleteRegistration(realUser);
  const pending = env.storage.raw("viking_meta_cr_pending") ?? {};
  check("fbq lanza: sent=false", res.sent, false);
  check("fbq lanza: motivo", res.reason, "fbq-error");
  check("fbq lanza: queda PENDIENTE", Object.keys(pending), [REAL_USER_ID]);
  check("fbq lanza: NO se marca enviado", env.storage.raw("viking_meta_cr_fired") ?? {}, {});

  const spy = makeFbq();
  env.win.fbq = spy.fn;
  await env.api.flushPendingCompleteRegistrations();
  check("fbq lanza: reintento envía 1 vez", spy.calls.length, 1);
  check("fbq lanza: reintento usa el mismo eventID", spy.calls[0]?.[3]?.eventID, res.eventId);
}

// 11) El evento se encoló pero falló el guardado de metadatos server-side. Un
//     nuevo intento (otra carga) no reenvía: el SENT local lo impide.
{
  const storage = makeStorage();
  const spy = makeFbq();
  const env = loadPixel({ storage, fbq: spy.fn });
  const first = await env.api.trackCompleteRegistration(realUser);
  check("metadata falla: evento encolado 1 vez", spy.calls.length, 1);
  check("metadata falla: primer sent=true", first.sent, true);

  // Misma storage => misma pestaña recargada (nuevo módulo, mismo localStorage).
  const env2 = loadPixel({ storage, fbq: spy.fn });
  const second = await env2.api.trackCompleteRegistration(realUser);
  check("metadata falla: no reenvía", spy.calls.length, 1);
  check("metadata falla: segundo sent=true (ya enviado)", second.sent, true);
  check(
    "metadata falla: mismo eventID",
    [first.eventId, second.eventId],
    [first.eventId, first.eventId]
  );
}

console.log(`\n[meta-pixel-check] ${passed} ok, ${failures.length} fallidos\n`);

if (failures.length > 0) {
  console.error("[meta-pixel-check] FALLÓ:\n" + failures.join("\n\n"));
  process.exit(1);
}
console.log("[meta-pixel-check] Todo OK\n");
