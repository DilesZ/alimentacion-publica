// Tests P3: login Better Auth + Neon sin base real.
// Se prueban rutas con sesión/repositorio falsos, validación, bandera
// de email+contraseña desactivada, caché local y que el plan por
// defecto sigue en 2150 kcal. El login real espera a Neon/OAuth.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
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

test("entorno: faltan variables -> error claro; email+contraseña apagado por defecto", () => {
  assert.throws(
    () => readServerEnv({}),
    (error: unknown) =>
      error instanceof MissingServerConfigError &&
      error.missing.some((name) => name.startsWith("DATABASE_URL")) &&
      error.missing.some((name) => name.startsWith("BETTER_AUTH_SECRET"))
  );

  const env = readServerEnv({
    DATABASE_URL: "postgres://example",
    BETTER_AUTH_SECRET: "x".repeat(32),
    BETTER_AUTH_URL: "https://example.com/",
    GOOGLE_CLIENT_ID: "client-id",
    GOOGLE_CLIENT_SECRET: "client-secret"
  });
  assert.equal(env.emailPasswordEnabled, false);
  assert.equal(env.betterAuthUrl, "https://example.com");
});

test("Better Auth: Google activo y email+contraseña desactivado en v1", async () => {
  const env = readServerEnv({
    DATABASE_URL: "postgres://example.invalid/db",
    BETTER_AUTH_SECRET: "x".repeat(32),
    BETTER_AUTH_URL: "https://example.com",
    GOOGLE_CLIENT_ID: "client-id",
    GOOGLE_CLIENT_SECRET: "client-secret"
  });
  const { auth, pool } = createAuth(env, unconfiguredEmailSender);
  try {
    const options = (auth as unknown as { options: Record<string, any> }).options;
    assert.equal(options.basePath, "/api/auth");
    assert.equal(options.socialProviders.google.clientId, "client-id");
    assert.equal(options.emailAndPassword.enabled, false);
    await assert.rejects(
      () =>
        options.emailVerification.sendVerificationEmail({
          user: { email: "persona@example.com" },
          url: "https://example.com/verify"
        }),
      /proveedor de email todavía no está configurado/
    );
  } finally {
    await pool.end();
  }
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
});

test("plan por defecto sin personalizar: exactamente 2150 kcal", () => {
  const plan = generateMonthlyPlan(structuredClone(DEFAULT_BACKUP_INPUT));
  assert.equal(plan.dailyTarget.calories, 2150);
  assert.equal(plan.days.length, 30);
});

test("UI v1: solo Google, sin formulario de email+contraseña", () => {
  const panel = readFileSync("src/components/AccountPanel.tsx", "utf8");
  assert.match(panel, /Continuar con Google/);
  assert.doesNotMatch(panel, /type="password"|type="email"|Iniciar sesión con email/);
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
