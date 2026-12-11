// [P3] Better Auth autoalojado en Vercel Functions (Node) contra Neon.
//
// v1: solo Google OAuth visible. Email+contraseña está cableado tras
// AUTH_EMAIL_PASSWORD_ENABLED (false por defecto) y con el envío de
// email desacoplado en ./email.ts; no se expone en la UI hasta elegir
// proveedor y dominio definitivos.
//
// CLI de tablas (cuando existan Neon y las variables):
//   npx auth@latest migrate --config ./api/_lib/auth.ts --yes
// La CLI busca un export llamado `auth`; por eso se exporta también la
// instancia perezosa de abajo. En runtime se usa getAuth() para que
// importar este módulo sin variables no rompa la app sin sesión.

import { betterAuth } from "better-auth";
import { Pool } from "pg";
import { getEmailSender, type EmailSender } from "./email.js";
import { hasServerConfig, readServerEnv, type ServerEnv } from "./env.js";


export function createAuth(env: ServerEnv, emailSender: EmailSender = getEmailSender()) {
  const pool = new Pool({
    connectionString: env.databaseUrl,
    // Neon pooled + pool pequeño: no agotar conexiones en serverless.
    max: 5
  });

  const auth = betterAuth({
    appName: "Planificador Saludable",
    baseURL: env.betterAuthUrl,
    basePath: "/api/auth",
    secret: env.betterAuthSecret,
    database: pool,
    trustedOrigins: [env.betterAuthUrl],
    socialProviders: {
      google: {
        clientId: env.googleClientId,
        clientSecret: env.googleClientSecret
      }
    },
    emailAndPassword: {
      enabled: env.emailPasswordEnabled,
      requireEmailVerification: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      autoSignIn: true,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await emailSender.send({
          to: user.email,
          subject: "Restablece tu contraseña",
          text: `Abre este enlace para restablecer tu contraseña: ${url}`,
          url,
          kind: "password-reset"
        });
      }
    },
    emailVerification: {
      sendOnSignUp: env.emailPasswordEnabled,
      sendOnSignIn: env.emailPasswordEnabled,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60,
      sendVerificationEmail: async ({ user, url }) => {
        await emailSender.send({
          to: user.email,
          subject: "Verifica tu email",
          text: `Abre este enlace para verificar tu email: ${url}`,
          url,
          kind: "verification"
        });
      }
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60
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
  pool: Pool;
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
