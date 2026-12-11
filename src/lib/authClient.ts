// [P3/P4] Cliente de Better Auth.
//
// [P4] Login sencillo con email y contraseña, sin Google (decisión
// de David, 2026-12-11, 11:28 CET). Sin verificación de email ni
// recuperación de contraseña por correo en la v1: ningún flujo
// depende de enviar correo. Este módulo se carga bajo demanda desde
// el panel de cuenta para no engordar el bundle principal.

import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: typeof window !== "undefined" ? window.location.origin : undefined,
  basePath: "/api/auth"
});

export const MIN_PASSWORD_LENGTH = 8;

export interface EmailAuthResult {
  ok: boolean;
  /** Mensaje listo para enseñar; nunca revela si el email existe al entrar. */
  message: string | null;
  /** true si el servidor aún no tiene el login configurado (503). */
  notConfigured?: boolean;
}

interface AuthClientError {
  status?: number;
  code?: string;
  message?: string;
}

const notConfiguredMessage =
  "El inicio de sesión todavía no está configurado en el servidor. " +
  "Puedes seguir usando la app sin cuenta: tu plan se guarda en este navegador.";

function mapError(error: AuthClientError | null | undefined, mode: "sign-in" | "sign-up"): EmailAuthResult {
  if (error?.status === 503) {
    return { ok: false, message: notConfiguredMessage, notConfigured: true };
  }
  if (mode === "sign-in") {
    // Genérico a propósito: no se revela si el email existe o si la
    // contraseña es la incorrecta.
    return { ok: false, message: "Email o contraseña incorrectos." };
  }
  if (error?.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" || error?.status === 422) {
    return {
      ok: false,
      message: "No se pudo crear la cuenta con ese email. Si ya tienes cuenta, inicia sesión."
    };
  }
  if (error?.code === "PASSWORD_TOO_SHORT") {
    return {
      ok: false,
      message: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`
    };
  }
  return { ok: false, message: "No se pudo crear la cuenta. Inténtalo de nuevo." };
}

export async function signInWithEmail(email: string, password: string): Promise<EmailAuthResult> {
  try {
    const { error } = await authClient.signIn.email({ email, password });
    if (error) return mapError(error as AuthClientError, "sign-in");
    return { ok: true, message: null };
  } catch {
    return { ok: false, message: "No se pudo iniciar sesión. Inténtalo de nuevo." };
  }
}

export async function signUpWithEmail(email: string, password: string): Promise<EmailAuthResult> {
  try {
    // Nombre visible derivado del email: el formulario es sencillo
    // (solo email y contraseña) y Better Auth exige un nombre.
    const name = email.split("@")[0]?.trim() || "Persona";
    const { error } = await authClient.signUp.email({ email, password, name });
    if (error) return mapError(error as AuthClientError, "sign-up");
    return { ok: true, message: null };
  } catch {
    return { ok: false, message: "No se pudo crear la cuenta. Inténtalo de nuevo." };
  }
}

export async function signOut(): Promise<void> {
  await authClient.signOut();
}
