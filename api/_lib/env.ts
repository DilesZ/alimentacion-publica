// [P3] Lectura y validación de variables de entorno del servidor.
//
// Ningún secreto vive en el repo: DATABASE_URL la inyecta Neon y el
// resto se configura en Vercel. Si falta configuración, las rutas de
// auth/datos responden 503 y la SPA sigue funcionando sin sesión.

export interface ServerEnv {
  databaseUrl: string;
  databaseUrlUnpooled: string | null;
  betterAuthSecret: string;
  betterAuthUrl: string;
  googleClientId: string;
  googleClientSecret: string;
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
    googleClientId: clean(source.GOOGLE_CLIENT_ID),
    googleClientSecret: clean(source.GOOGLE_CLIENT_SECRET),
    // Decisión v1 (2026-12-11): solo Google OAuth. Email+contraseña
    // queda implementado tras esta bandera, desactivado por defecto y
    // sin UI, hasta elegir proveedor de email y dominio definitivo.
    emailPasswordEnabled: clean(source.AUTH_EMAIL_PASSWORD_ENABLED).toLowerCase() === "true"
  };

  const missing: string[] = [];
  if (!env.databaseUrl) missing.push("DATABASE_URL");
  if (!env.betterAuthSecret || env.betterAuthSecret.length < 32) {
    missing.push("BETTER_AUTH_SECRET (mínimo 32 caracteres)");
  }
  if (!env.betterAuthUrl) missing.push("BETTER_AUTH_URL");
  if (!env.googleClientId) missing.push("GOOGLE_CLIENT_ID");
  if (!env.googleClientSecret) missing.push("GOOGLE_CLIENT_SECRET");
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
