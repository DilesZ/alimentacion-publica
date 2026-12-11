// Tests P3/P4: login Better Auth + Neon sin base real.
// [P4] Login sencillo con email y contraseña, sin Google: se prueba
// el handler real de Better Auth con su adaptador en memoria
// (registro, acceso, duplicado, contraseña incorrecta genérica) y
// que sin variables de Google todo funciona igual. También rutas con
// sesión/repositorio falsos, validación, caché local y plan por
// defecto en 2150 kcal. El login real espera a tablas en Neon.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
// Import directo del paquete: el re-export de
// "better-auth/adapters/memory" no sobrevive al bundle de esbuild de
// los tests (memoryAdapter llega undefined).
import { memoryAdapter } from "@better-auth/memory-adapter";
import { createAuth } from "../api/_lib/auth";
import { unconfiguredEmailSender } from "../api/_lib/email";
import { MissingServerConfigError, readServerEnv } from "../api/_lib/env";
import type { CloudRepository } from "../api/_lib/repository";
import {
  createMeHandler,
  createMigrateHandler,
  createPlanHandler,
  createProfileHandler
} from "../api/_lib/routes";
import { validateCloudState, ValidationError } from "../api/_lib/validation";
import { DEFAULT_BACKUP_INPUT } from "../src/lib/backup";
import {
  clearUserCache,
  writeCloudStateToStorage,
  type CloudState,
  type SyncMeta
} from "../src/lib/cloudState";
import { generateMonthlyPlan } from "../src/lib/generator";
import { ONBOARDING_STORAGE_KEY, shouldShowOnboarding } from "../src/lib/onboarding";
import type { PersonalProfile } from "../src/lib/personalization";

const profile: PersonalProfile = {
  age: 40,
  sex: "hombre",
  weightKg: 87,
  heightCm: 180,
  activity: "sedentario",
  goal: "mantener",
  people: 1,
  monthlyBudgetEur: 250,
  store: "mercadona",
  diet: "omnivora",
  allergies: []
};

const sampleState = (overrides: Partial<CloudState> = {}): CloudState => ({
  profile,
  plan: {
    input: structuredClone(DEFAULT_BACKUP_INPUT),
    startDate: "2026-12-11",
    eatOuts: [],
    overrides: {},
    cart: { "alimento-1": 2 },
    checkedItems: { "alimento-1": true },
    doneMeals: { "2026-12-11": ["desayuno"] },
    calendarWeek: 0,
    shoppingWeek: 1,
    days: [
      {
        day: 1,
        date: "2026-12-11",
        isEatingOut: false,
        meals: [
          {
            slot: "desayuno",
            recipeSlug: "breakfast-tostada",
            recipeTitle: "Tostada",
            servings: 1,
            kcal: 500,
            proteinG: 25,
            ingredients: [{ foodId: "alimento-1", grams: 100 }],
            steps: ["Tuesta el pan."],
            done: true
          }
        ]
      }
    ],
    totalEstimatedCost: 198.21
  },
  ...overrides
});

const syncMeta = (migrated: boolean): SyncMeta => ({
  deviceId: "device-test",
  clientVersion: 1,
  lastSyncAt: "2026-12-11T09:00:00.000Z",
  migratedFromLocalStorage: migrated,
  migratedAt: migrated ? "2026-12-11T09:00:00.000Z" : null
});

class FakeRepository implements CloudRepository {
  state: CloudState | null = null;
  sync: SyncMeta | null = null;
  deletedUserId: string | null = null;
  migrateWrites = 0;

  async getProfile() {
    return this.state?.profile ?? null;
  }
  async upsertProfile(_userId: string, next: PersonalProfile | null) {
    if (this.state) this.state = { ...this.state, profile: next };
    else if (next) this.state = { profile: next, plan: sampleState().plan };
    return next;
  }
  async getActivePlan() {
    return this.state?.plan ?? null;
  }
  async replaceActivePlan(_userId: string, state: CloudState) {
    this.state = structuredClone(state);
    this.sync = syncMeta(this.sync?.migratedFromLocalStorage ?? false);
    return this.sync;
  }
  async getState() {
    return { state: this.state, sync: this.sync };
  }
  async migrate(_userId: string, state: CloudState) {
    if (this.sync?.migratedFromLocalStorage) {
      return { state: this.state, sync: this.sync, migrated: false, alreadyMigrated: true };
    }
    this.migrateWrites += 1;
    this.state = structuredClone(state);
    this.sync = syncMeta(true);
    return { state: this.state, sync: this.sync, migrated: true, alreadyMigrated: false };
  }
  async deleteUser(userId: string) {
    this.deletedUserId = userId;
    this.state = null;
    this.sync = null;
  }
}

const user = { id: "user-1", email: "persona@example.com", name: "Persona", image: null };
const deps = (repository: CloudRepository, withSession = true) => ({
  getSessionUser: async () => (withSession ? user : null),
  repository
});
const request = (path: string, method: string, body?: unknown) =>
  new Request(`https://example.com${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });

test("sin sesión, todas las rutas de datos responden 401", async () => {
  const repository = new FakeRepository();
  const handlers = [
    createProfileHandler(deps(repository, false)),
    createPlanHandler(deps(repository, false)),
    createMigrateHandler(deps(repository, false)),
    createMeHandler(deps(repository, false))
  ];
  const requests = [
    request("/api/profile", "GET"),
    request("/api/plan", "GET"),
    request("/api/migrate", "POST", { state: sampleState(), deviceId: "d", clientVersion: 1 }),
    request("/api/me", "DELETE")
  ];
  for (const [index, handler] of handlers.entries()) {
    const response = await handler(requests[index]);
    assert.equal(response.status, 401);
  }
});

test("migración idempotente: la segunda vez no duplica ni sobrescribe", async () => {
  const repository = new FakeRepository();
  const handler = createMigrateHandler(deps(repository));
  const first = await handler(
    request("/api/migrate", "POST", { state: sampleState(), deviceId: "device-test", clientVersion: 1 })
  );
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.migrated, true);
  assert.equal(firstBody.alreadyMigrated, false);

  const changed = sampleState();
  changed.plan.cart = { otro: 9 };
  const second = await handler(
    request("/api/migrate", "POST", { state: changed, deviceId: "device-test", clientVersion: 1 })
  );
  const secondBody = await second.json();
  assert.equal(secondBody.migrated, false);
  assert.equal(secondBody.alreadyMigrated, true);
  assert.equal(repository.migrateWrites, 1);
  assert.deepEqual(secondBody.state.plan.cart, { "alimento-1": 2 });
});

test("perfil y plan: guardar y leer con sesión", async () => {
  const repository = new FakeRepository();
  const planHandler = createPlanHandler(deps(repository));
  const putPlan = await planHandler(
    request("/api/plan", "PUT", {
      state: sampleState(),
      sync: { deviceId: "device-test", clientVersion: 1 }
    })
  );
  assert.equal(putPlan.status, 200);

  const getPlan = await planHandler(request("/api/plan", "GET"));
  const planBody = await getPlan.json();
  assert.equal(planBody.plan.startDate, "2026-12-11");
  assert.equal(planBody.profile.age, 40);

  const profileHandler = createProfileHandler(deps(repository));
  const nextProfile = { ...profile, weightKg: 86 };
  const putProfile = await profileHandler(request("/api/profile", "PUT", { profile: nextProfile }));
  assert.equal(putProfile.status, 200);
  const getProfile = await profileHandler(request("/api/profile", "GET"));
  assert.equal((await getProfile.json()).profile.weightKg, 86);
});

test("borrado de cuenta delega en la cascada del repositorio", async () => {
  const repository = new FakeRepository();
  repository.state = sampleState();
  const handler = createMeHandler(deps(repository));
  const response = await handler(request("/api/me", "DELETE"));
  assert.equal(response.status, 200);
  assert.equal(repository.deletedUserId, "user-1");
  assert.equal(repository.state, null);
});

test("validación: fechas y perfiles inválidos se rechazan", () => {
  const badDate = sampleState();
  badDate.plan.startDate = "2026-02-31";
  assert.throws(() => validateCloudState(badDate), ValidationError);

  const minor = sampleState({ profile: { ...profile, age: 17 } });
  assert.throws(() => validateCloudState(minor), ValidationError);

  const hugeCart = sampleState();
  hugeCart.plan.cart = Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`food-${i}`, 1]));
  assert.throws(() => validateCloudState(hugeCart), ValidationError);
});

test("entorno: sin variables de Google no falta nada; la bandera manda", () => {
  assert.throws(
    () => readServerEnv({}),
    (error: unknown) =>
      error instanceof MissingServerConfigError &&
      error.missing.some((name) => name.startsWith("DATABASE_URL")) &&
      error.missing.some((name) => name.startsWith("BETTER_AUTH_SECRET")) &&
      !error.missing.some((name) => name.startsWith("GOOGLE_"))
  );

  // [P4] Estado de producción: Neon + secreto + URL + bandera, y
  // ninguna variable de Google. Debe leerse sin error.
  const env = readServerEnv({
    DATABASE_URL: "postgres://example",
    BETTER_AUTH_SECRET: "x".repeat(32),
    BETTER_AUTH_URL: "https://example.com/",
    AUTH_EMAIL_PASSWORD_ENABLED: "true"
  });
  assert.equal(env.emailPasswordEnabled, true);
  assert.equal(env.googleClientId, null);
  assert.equal(env.googleClientSecret, null);
  assert.equal(env.betterAuthUrl, "https://example.com");

  const sinBandera = readServerEnv({
    DATABASE_URL: "postgres://example",
    BETTER_AUTH_SECRET: "x".repeat(32),
    BETTER_AUTH_URL: "https://example.com"
  });
  assert.equal(sinBandera.emailPasswordEnabled, false);
});

const emailEnv = () =>
  readServerEnv({
    DATABASE_URL: "postgres://example.invalid/db",
    BETTER_AUTH_SECRET: "x".repeat(32),
    BETTER_AUTH_URL: "https://example.com",
    AUTH_EMAIL_PASSWORD_ENABLED: "true"
  });

test("Better Auth P4: email+contraseña activo, sin Google y sin correo", async () => {
  const { auth, pool } = createAuth(emailEnv(), unconfiguredEmailSender);
  try {
    const options = (auth as unknown as { options: Record<string, any> }).options;
    assert.equal(options.basePath, "/api/auth");
    assert.equal(options.socialProviders, undefined);
    assert.equal(options.emailAndPassword.enabled, true);
    assert.equal(options.emailAndPassword.requireEmailVerification, false);
    assert.equal(options.emailAndPassword.minPasswordLength, 8);
    assert.equal(options.emailAndPassword.sendResetPassword, undefined);
    assert.equal(options.emailVerification.sendOnSignUp, false);
    assert.equal(options.emailVerification.sendOnSignIn, false);
    // El sender sigue fallando cerrado: nunca finge enviar correo.
    await assert.rejects(
      () =>
        unconfiguredEmailSender.send({
          to: "persona@example.com",
          subject: "x",
          text: "x",
          url: "https://example.com",
          kind: "password-reset"
        }),
      /proveedor de email todavía no está configurado/
    );
  } finally {
    await pool?.end();
  }
});

test("Better Auth: Google solo se activa si existen sus dos variables", async () => {
  const env = readServerEnv({
    DATABASE_URL: "postgres://example.invalid/db",
    BETTER_AUTH_SECRET: "x".repeat(32),
    BETTER_AUTH_URL: "https://example.com",
    AUTH_EMAIL_PASSWORD_ENABLED: "true",
    GOOGLE_CLIENT_ID: "client-id",
    GOOGLE_CLIENT_SECRET: "client-secret"
  });
  const { auth, pool } = createAuth(env, unconfiguredEmailSender);
  try {
    const options = (auth as unknown as { options: Record<string, any> }).options;
    assert.equal(options.socialProviders.google.clientId, "client-id");
    assert.equal(options.emailAndPassword.enabled, true);
  } finally {
    await pool?.end();
  }
});

// Handler real de Better Auth con adaptador en memoria: registro y
// acceso de verdad, sin base ni variables de Google.
function memoryAuth() {
  const db = { user: [], session: [], account: [], verification: [] };
  const { auth } = createAuth(
    emailEnv(),
    unconfiguredEmailSender,
    memoryAdapter(db) as never
  );
  let ip = 0;
  const call = (path: string, body?: unknown, cookie?: string) =>
    auth.handler(
      new Request(`https://example.com/api/auth${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://example.com",
          // IP distinta por llamada: el rate limit de acceso no debe
          // interferir entre casos del test.
          "x-forwarded-for": `203.0.113.${++ip}`,
          ...(cookie ? { cookie } : {})
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    );
  return { call, db };
}

test("registro con email y contraseña: crea la cuenta y deja sesión", async () => {
  const { call } = memoryAuth();
  const signUp = await call("/sign-up/email", {
    email: "persona@example.com",
    password: "contrasena-segura",
    name: "persona"
  });
  assert.equal(signUp.status, 200);
  const cookie = signUp.headers.get("set-cookie");
  assert.ok(cookie, "el registro debe dejar cookie de sesión (autoSignIn)");

  const session = await call("/get-session", undefined, cookie!.split(";")[0]);
  assert.equal(session.status, 200);
  const body = await session.json();
  assert.equal(body.user.email, "persona@example.com");
});

test("email duplicado: el segundo registro se rechaza", async () => {
  const { call } = memoryAuth();
  const first = await call("/sign-up/email", {
    email: "persona@example.com",
    password: "contrasena-segura",
    name: "persona"
  });
  assert.equal(first.status, 200);
  const second = await call("/sign-up/email", {
    email: "persona@example.com",
    password: "otra-contrasena",
    name: "persona"
  });
  assert.equal(second.status, 422);
  const secondBody = await second.json();
  assert.equal(secondBody.code, "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL");
});

test("contraseña incorrecta y email desconocido: mismo error genérico", async () => {
  const { call } = memoryAuth();
  await call("/sign-up/email", {
    email: "persona@example.com",
    password: "contrasena-segura",
    name: "persona"
  });
  const wrongPassword = await call("/sign-in/email", {
    email: "persona@example.com",
    password: "no-es-esta"
  });
  const unknownEmail = await call("/sign-in/email", {
    email: "nadie@example.com",
    password: "no-es-esta"
  });
  assert.equal(wrongPassword.status, 401);
  assert.equal(unknownEmail.status, 401);
  const wrongBody = await wrongPassword.json();
  const unknownBody = await unknownEmail.json();
  assert.equal(wrongBody.code, unknownBody.code);
  assert.equal(wrongBody.message, unknownBody.message);

  const ok = await call("/sign-in/email", {
    email: "persona@example.com",
    password: "contrasena-segura"
  });
  assert.equal(ok.status, 200);
});

test("contraseña demasiado corta: se rechaza al registrarse", async () => {
  const { call } = memoryAuth();
  const response = await call("/sign-up/email", {
    email: "persona@example.com",
    password: "corta",
    name: "persona"
  });
  assert.ok(response.status >= 400, `contraseña corta debe fallar, fue ${response.status}`);
});

test("caché local: escribir estado nube y limpiar solo claves del usuario", () => {
  const values = new Map<string, string>([["otra-app:clave", "intacta"]]);
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key)
  };
  writeCloudStateToStorage(sampleState(), storage);
  assert.equal(JSON.parse(values.get("alimentacion:profile-v1")!).age, 40);
  assert.equal(JSON.parse(values.get("alimentacion:plan-start-v1")!), "2026-12-11");

  clearUserCache(storage);
  assert.equal(values.get("otra-app:clave"), "intacta");
  assert.equal(values.has("alimentacion:profile-v1"), false);
  assert.equal(values.has("alimentacion:plan-input-v1"), false);
  // [P4.1] El marcador del onboarding sobrevive como «done» (sin datos
  // personales): la puerta no se reabre tapando el acceso.
  assert.equal(values.get(ONBOARDING_STORAGE_KEY), '"done"');
  assert.equal(shouldShowOnboarding(storage), false);
});

test("[P4.1] cerrar sesión o borrar la cuenta: sin datos y sin onboarding tapando el acceso", () => {
  // Estado típico tras registrarse y migrar: plan, perfil, progreso y
  // marcador «done». La limpieza (misma llamada al cerrar sesión y al
  // borrar la cuenta) deja el navegador sin datos del usuario pero con
  // la puerta cerrada: el formulario de acceso queda alcanzable.
  const values = new Map<string, string>([
    ["alimentacion:plan-input-v1", JSON.stringify({ people: 1 })],
    ["alimentacion:plan-start-v1", '"2026-12-11"'],
    ["alimentacion:profile-v1", JSON.stringify(profile)],
    ["alimentacion:onboarding-progress-v1", JSON.stringify({ step: 1, form: { age: 40 } })],
    ["alimentacion:cloud-sync-v1", JSON.stringify({ userId: "u1" })],
    [ONBOARDING_STORAGE_KEY, '"done"']
  ]);
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key)
  };
  clearUserCache(storage);
  for (const key of [
    "alimentacion:plan-input-v1",
    "alimentacion:plan-start-v1",
    "alimentacion:profile-v1",
    "alimentacion:onboarding-progress-v1",
    "alimentacion:cloud-sync-v1"
  ]) {
    assert.equal(values.has(key), false, `${key} debe borrarse (privacidad en dispositivo compartido)`);
  }
  assert.equal(shouldShowOnboarding(storage), false);

  // Usuario con plan previo pero sin marcador (nunca pasó por el
  // onboarding): al cerrar sesión tampoco debe aparecer.
  const legacy = new Map<string, string>([["alimentacion:plan-input-v1", "{}"]]);
  const legacyStorage = {
    getItem: (key: string) => legacy.get(key) ?? null,
    setItem: (key: string, value: string) => void legacy.set(key, value),
    removeItem: (key: string) => void legacy.delete(key)
  };
  clearUserCache(legacyStorage);
  assert.equal(shouldShowOnboarding(legacyStorage), false);
});

test("[P4.1] instalación limpia: el onboarding sigue apareciendo", () => {
  const empty = { getItem: () => null };
  assert.equal(shouldShowOnboarding(empty), true);
  // Solo valores por defecto vacíos escritos al montar: sigue siendo nueva.
  const defaults = new Map<string, string>([
    ["alimentacion:eat-out-v1", "[]"],
    ["alimentacion:calendar-overrides-v1", "{}"],
    ["alimentacion:cart-v1", "{}"]
  ]);
  assert.equal(
    shouldShowOnboarding({ getItem: (key: string) => defaults.get(key) ?? null }),
    true
  );
});

test("[P4.1] atajo de acceso en el onboarding y cookieCache desactivado", () => {
  const onboarding = readFileSync("src/components/Onboarding.tsx", "utf8");
  assert.match(onboarding, /¿Ya tienes cuenta\? Iniciar sesión/);
  assert.match(onboarding, /location\.hash = "cuenta"/);

  const panel = readFileSync("src/components/AccountPanel.tsx", "utf8");
  assert.match(panel, /markOnboardingSeen\(window\.localStorage, "done"\)/);

  const auth = readFileSync("api/_lib/auth.ts", "utf8");
  assert.match(auth, /cookieCache:\s*\{\s*enabled: false\s*\}/);
});

test("plan por defecto sin personalizar: exactamente 2150 kcal", () => {
  const plan = generateMonthlyPlan(structuredClone(DEFAULT_BACKUP_INPUT));
  assert.equal(plan.dailyTarget.calories, 2150);
  assert.equal(plan.days.length, 30);
});

test("UI P4: formulario de email y contraseña, sin botón de Google", () => {
  const panel = readFileSync("src/components/AccountPanel.tsx", "utf8");
  assert.match(panel, /type="email"/);
  assert.match(panel, /type="password"/);
  assert.match(panel, /Iniciar sesión/);
  assert.match(panel, /Crear cuenta/);
  assert.match(panel, /no hay recuperación de contraseña por correo/);
  assert.doesNotMatch(panel, /Continuar con Google|GoogleMark/);

  const client = readFileSync("src/lib/authClient.ts", "utf8");
  assert.match(client, /signIn\.email/);
  assert.match(client, /signUp\.email/);
  assert.doesNotMatch(client, /signIn\.social|provider: "google"/);
  // Error de acceso genérico: no revela si el email existe.
  assert.match(client, /Email o contraseña incorrectos/);
});

test("SQL propio y rewrites de API están versionados", () => {
  const sql = readFileSync("db/migrations/001_app_tables.sql", "utf8");
  for (const table of [
    "profiles",
    "plans",
    "plan_days",
    "plan_meals",
    "manual_overrides",
    "eating_out_days",
    "shopping_lists",
    "shopping_items",
    "sync_meta"
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
  }
  assert.match(sql, /ON DELETE CASCADE/);

  const sw = readFileSync("public/sw.js", "utf8");
  assert.match(sw, /url\.pathname\.startsWith\("\/api\/"\)/);

  const vercel = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.equal(vercel.rewrites[0].source, "/api/auth/:path*");
  assert.match(vercel.rewrites[1].source, /api/);
});
