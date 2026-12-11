// [P3/P4] Better Auth autoalojado en Vercel Functions (Node) contra Neon.
//
// [P4] v1: login sencillo con email y contraseña, sin Google
// (decisión de David, 2026-12-11, 11:28 CET, que sustituye a la de
// solo Google). El proveedor Google solo se activa si existen
// GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET; en producción no existen.
// Sin verificación de email obligatoria y sin recuperación de
// contraseña por correo en la v1: ningún flujo depende de enviar
// correo (el EmailSender de ./email.ts sigue fallando cerrado y
// queda como punto de inyección para cuando haya nombre y dominio
// definitivos). Email+contraseña se activa con
// AUTH_EMAIL_PASSWORD_ENABLED=true en Vercel.
//
// CLI de tablas (cuando existan Neon y las variables):
//   npx auth@latest migrate --config ./api/_lib/auth.ts --yes
// La CLI busca un export llamado `auth`; por eso se exporta también la
// instancia perezosa de abajo. En runtime se usa getAuth() para que
// importar este módulo sin variables no rompa la app sin sesión.

import { betterAuth, type BetterAuthOptions } from "better-auth";
import { Pool } from "pg";
import { getEmailSender, type EmailSender } from "./email.js";
import { hasServerConfig, readServerEnv, type ServerEnv } from "./env.js";

export function createAuth(
  env: ServerEnv,
  // Reservado para el proveedor de correo futuro (verificación y
  // recuperación); en la v1 ningún flujo envía correo.
  _emailSender: EmailSender = getEmailSender(),
  // Solo para tests: permite inyectar el adaptador en memoria de
  // Better Auth y probar registro/login sin una base real. En
  // producción siempre es el Pool de Neon de abajo.
  databaseOverride?: BetterAuthOptions["database"]
) {
  const pool = databaseOverride
    ? null
    : new Pool({
        connectionString: env.databaseUrl,
        // Neon pooled + pool pequeño: no agotar conexiones en serverless.
        max: 5
      });

  const auth = betterAuth({
    appName: "Planificador Saludable",
    baseURL: env.betterAuthUrl,
    basePath: "/api/auth",
    secret: env.betterAuthSecret,
    database: databaseOverride ?? pool!,
    trustedOrigins: [env.betterAuthUrl],
    // [P4] Google solo si están sus dos variables; sin ellas no hay
    // proveedor social y el login va solo con email y contraseña.
    ...(env.googleClientId && env.googleClientSecret
      ? {
          socialProviders: {
            google: {
              clientId: env.googleClientId,
              clientSecret: env.googleClientSecret
            }
          }
        }
      : {}),
    emailAndPassword: {
      enabled: env.emailPasswordEnabled,
      // [P4] Sin correo en la v1: nada de verificación obligatoria y
      // sin sendResetPassword, así la recuperación por correo no se
      // ofrece (la UI lo avisa con una línea discreta).
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true
    },
    emailVerification: {
      sendOnSignUp: false,
      sendOnSignIn: false
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      // [P4.1] Sin caché de sesión en cookie: con maxAge de 5 min,
      // get-session podía responder con la sesión cacheada unos
      // minutos tras borrar la cuenta o cerrar sesión (verificado en
      // vivo el 2026-12-11). Las lecturas de sesión son ocasionales
      // (montaje del panel, migración y empuje cuando el hash cambia),
      // así que consultar Neon cada vez no degrada nada apreciable y
      // la revocación es inmediata.
      cookieCache: {
        enabled: false
      }
    },
    rateLimit: {
      enabled: true
    }
  });

  return { auth, pool };
}

export interface AuthRuntime {
  auth: ReturnType<typeof createAuth>["auth"];
  pool: Pool | null;
  env: ServerEnv;
}

let runtime: AuthRuntime | null = null;

export function getAuthRuntime(): AuthRuntime {
  if (!runtime) {
    const env = readServerEnv();
    const { auth, pool } = createAuth(env);
    runtime = { auth, pool, env };
  }
  return runtime;
}

export function getAuth() {
  return getAuthRuntime().auth;
}

/**
 * Instancia para la CLI de Better Auth. Solo se crea si ya existen las
 * variables; en local sin Neon queda undefined y el runtime sigue
 * respondiendo 503 en las rutas de auth sin tumbar la SPA.
 */
export const auth = hasServerConfig() ? getAuth() : undefined;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  image: string | null;
}

/** Devuelve el usuario de la sesión o null. Lanza si falta configuración. */
export async function getSessionUser(request: Request): Promise<SessionUser | null> {
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session?.user) return null;
  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    image: session.user.image ?? null
  };
}
