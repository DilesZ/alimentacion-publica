// [P3/P4] Lectura y validación de variables de entorno del servidor.
//
// Ningún secreto vive en el repo: DATABASE_URL la inyecta Neon y el
// resto se configura en Vercel. Si falta configuración, las rutas de
// auth/datos responden 503 y la SPA sigue funcionando sin sesión.
//
// [P4] Decisión de David (2026-12-11, 11:28 CET): login sencillo con
// email y contraseña, sin Google. Las variables de Google dejan de
// ser obligatorias: el proveedor Google solo se activa si existen
// GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET, y sin ellas el login con
// email+contraseña funciona igualmente (nada de 503 por Google).

export interface ServerEnv {
  databaseUrl: string;
  databaseUrlUnpooled: string | null;
  betterAuthSecret: string;
  betterAuthUrl: string;
  googleClientId: string | null;
  googleClientSecret: string | null;
  emailPasswordEnabled: boolean;
}

export class MissingServerConfigError extends Error {
  readonly missing: string[];

  constructor(missing: string[]) {
    super(`Falta configuración del servidor: ${missing.join(", ")}`);
    this.name = "MissingServerConfigError";
    this.missing = missing;
  }
}

const clean = (value: string | undefined): string => value?.trim() ?? "";

export function readServerEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const env: ServerEnv = {
    databaseUrl: clean(source.DATABASE_URL),
    databaseUrlUnpooled: clean(source.DATABASE_URL_UNPOOLED) || null,
    betterAuthSecret: clean(source.BETTER_AUTH_SECRET),
    betterAuthUrl: clean(source.BETTER_AUTH_URL).replace(/\/+$/, ""),
    // [P4] Google es opcional y no se usa en la v1: solo se activa si
    // están las dos variables. En producción no existen ni van a existir.
    googleClientId: clean(source.GOOGLE_CLIENT_ID) || null,
    googleClientSecret: clean(source.GOOGLE_CLIENT_SECRET) || null,
    // [P4] Email+contraseña es el método de la v1. La bandera se
    // activa en Vercel (AUTH_EMAIL_PASSWORD_ENABLED=true) al subir la
    // pieza; sin ella, el servidor no ofrece registro ni acceso.
    emailPasswordEnabled: clean(source.AUTH_EMAIL_PASSWORD_ENABLED).toLowerCase() === "true"
  };

  const missing: string[] = [];
  if (!env.databaseUrl) missing.push("DATABASE_URL");
  if (!env.betterAuthSecret || env.betterAuthSecret.length < 32) {
    missing.push("BETTER_AUTH_SECRET (mínimo 32 caracteres)");
  }
  if (!env.betterAuthUrl) missing.push("BETTER_AUTH_URL");
  if (missing.length > 0) throw new MissingServerConfigError(missing);
  return env;
}

export function hasServerConfig(source: NodeJS.ProcessEnv = process.env): boolean {
  try {
    readServerEnv(source);
    return true;
  } catch {
    return false;
  }
}
