// Tests P3.1/P4: forma exportada de las funciones API de Vercel.
//
// La P3 exportaba `export default async function handler(request)`.
// Vercel interpreta un default export función como handler Node
// (req, res) e ignora el Response devuelto, así que en producción las
// rutas se quedaban colgadas aunque la lógica interna generara el 503.
// Estos tests importan los entrypoints reales y los invocan como hace
// Vercel (`default.fetch(request)`), sin variables de servidor: cada
// ruta debe responder 503 al instante a través de la exportación real.
// [P4] El 503 ya no puede deberse a variables de Google: no existen
// ni son obligatorias para el login con email y contraseña.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";

const SERVER_ENV_KEYS = [
  "DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "AUTH_EMAIL_PASSWORD_ENABLED"
] as const;

const savedEnv = new Map<string, string | undefined>();

before(() => {
  // Sin configuración del servidor: debe dar 503, no colgar la
  // petición. Se limpia antes de importar los entrypoints para que
  // ningún módulo cachee un runtime con variables.
  for (const key of SERVER_ENV_KEYS) {
    savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }
});

after(() => {
  for (const key of SERVER_ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

interface VercelFetchEntrypoint {
  config: { runtime: string };
  default: {
    fetch: (request: Request) => Promise<Response>;
  };
}

async function invokeExportedFetch(
  entrypoint: VercelFetchEntrypoint,
  request: Request
): Promise<Response> {
  // La regresión P3 era exactamente esta: si el default export vuelve
  // a ser una función, Vercel no lo trata como handler Web.
  assert.equal(typeof entrypoint.default, "object");
  assert.equal(typeof entrypoint.default.fetch, "function");
  assert.equal(entrypoint.config.runtime, "nodejs");

  return Promise.race([
    entrypoint.default.fetch(request),
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error("La ruta exportada no respondió en 1 s")), 1000);
    })
  ]);
}

async function assertAuthNotConfigured(response: Response): Promise<void> {
  assert.equal(response.status, 503);
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);
  const body = (await response.json()) as {
    error?: unknown;
    missing?: unknown;
  };
  assert.equal(body.error, "auth_not_configured");
  assert.ok(Array.isArray(body.missing));
  assert.ok(body.missing.includes("DATABASE_URL"));
  assert.ok(
    body.missing.some(
      (name) => typeof name === "string" && name.startsWith("BETTER_AUTH_SECRET")
    )
  );
  // [P4] Las variables de Google ya no son obligatorias.
  assert.ok(
    !body.missing.some(
      (name) => typeof name === "string" && name.startsWith("GOOGLE_")
    )
  );
}

test("exportación real /api/auth/get-session: 503 sin variables", async () => {
  const entrypoint = (await import("../api/auth")) as VercelFetchEntrypoint;
  const response = await invokeExportedFetch(
    entrypoint,
    new Request("https://example.com/api/auth?__auth_path=get-session")
  );
  await assertAuthNotConfigured(response);
});

test("exportación real /api/auth/sign-in/email: 503 sin variables", async () => {
  const entrypoint = (await import("../api/auth")) as VercelFetchEntrypoint;
  const response = await invokeExportedFetch(
    entrypoint,
    new Request("https://example.com/api/auth?__auth_path=sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "persona@example.com", password: "contrasena-segura" })
    })
  );
  await assertAuthNotConfigured(response);
});

test("exportación real /api/me: 503 sin variables", async () => {
  const entrypoint = (await import("../api/me")) as VercelFetchEntrypoint;
  const response = await invokeExportedFetch(
    entrypoint,
    new Request("https://example.com/api/me")
  );
  await assertAuthNotConfigured(response);
});

test("exportación real /api/profile: 503 sin variables", async () => {
  const entrypoint = (await import("../api/profile")) as VercelFetchEntrypoint;
  const response = await invokeExportedFetch(
    entrypoint,
    new Request("https://example.com/api/profile")
  );
  await assertAuthNotConfigured(response);
});

test("exportación real /api/plan: 503 sin variables", async () => {
  const entrypoint = (await import("../api/plan")) as VercelFetchEntrypoint;
  const response = await invokeExportedFetch(
    entrypoint,
    new Request("https://example.com/api/plan")
  );
  await assertAuthNotConfigured(response);
});

test("exportación real /api/migrate: 503 sin variables", async () => {
  const entrypoint = (await import("../api/migrate")) as VercelFetchEntrypoint;
  const response = await invokeExportedFetch(
    entrypoint,
    new Request("https://example.com/api/migrate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({})
    })
  );
  await assertAuthNotConfigured(response);
});
