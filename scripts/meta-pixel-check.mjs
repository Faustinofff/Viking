// Prueba de la lógica PURA de CompleteRegistration.
//
// No usa navegador, no usa red y NO envía eventos a Meta ni crea cuentas.
// Transpila `src/lib/meta-pixel-core.ts` en memoria y valida la decisión.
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
  decideCompleteRegistration,
  hasRoleMetadata,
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

console.log("\n[meta-pixel-check] Decisión de CompleteRegistration\n");

// 1) Cuenta nueva de Google (sin rol) => registro nuevo.
check(
  "cuenta nueva sin rol => envía",
  decideCompleteRegistration({ id: "user-nuevo", user_metadata: {} }),
  { shouldSend: true, isNewRegistration: true, reason: "new-registration" }
);

// 2) Coach existente (rol persistido) => nunca es registro.
check(
  "coach existente => omite",
  decideCompleteRegistration({ id: "user-coach", user_metadata: { rol: "coach" } }),
  { shouldSend: false, isNewRegistration: false, reason: "existing-user-has-role" }
);

// 3) Alumno existente (rol persistido) => nunca es registro.
check(
  "alumno existente => omite",
  decideCompleteRegistration({ id: "user-alumno", user_metadata: { rol: "alumno" } }),
  { shouldSend: false, isNewRegistration: false, reason: "existing-user-has-role" }
);

// 4) Rol vacío/inválido no cuenta como "existente".
check(
  "rol vacío => trata como nuevo",
  decideCompleteRegistration({ id: "user-x", user_metadata: { rol: "   " } }),
  { shouldSend: true, isNewRegistration: true, reason: "new-registration" }
);

// 5) created_at viejo NO impide el evento si no hay rol (regresión clave:
//    se reutilizó una cuenta de auth con created_at antiguo).
check(
  "created_at viejo sin rol => envía igual",
  decideCompleteRegistration({
    id: "user-viejo",
    created_at: "2020-01-01T00:00:00.000Z",
    user_metadata: {},
  }),
  { shouldSend: true, isNewRegistration: true, reason: "new-registration" }
);

// 6) Sin usuario => no envía.
check("sin usuario => omite", decideCompleteRegistration(null), {
  shouldSend: false,
  isNewRegistration: false,
  reason: "no-user",
});

// 7) Sin id => no envía.
check("sin id => omite", decideCompleteRegistration({ user_metadata: {} }), {
  shouldSend: false,
  isNewRegistration: false,
  reason: "no-user-id",
});

// 8) user_metadata ausente (no rompe) => registro nuevo.
check(
  "metadata ausente => envía",
  decideCompleteRegistration({ id: "user-sin-meta" }),
  { shouldSend: true, isNewRegistration: true, reason: "new-registration" }
);

// 9) hasRoleMetadata
check("hasRoleMetadata coach", hasRoleMetadata({ user_metadata: { rol: "coach" } }), true);
check("hasRoleMetadata sin rol", hasRoleMetadata({ user_metadata: {} }), false);

// 10) Reutilización de eventID (dedup de Meta en reintentos).
check("eventID válido se reutiliza", isReusableEventId("abc-123"), true);
check("eventID vacío no se reutiliza", isReusableEventId(""), false);
check("eventID no-string no se reutiliza", isReusableEventId(42), false);

console.log(`\n[meta-pixel-check] ${passed} ok, ${failures.length} fallidos\n`);

if (failures.length > 0) {
  console.error("[meta-pixel-check] FALLÓ:\n" + failures.join("\n\n"));
  process.exit(1);
}
console.log("[meta-pixel-check] Todo OK\n");
