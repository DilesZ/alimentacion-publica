// [P3] Cliente de Better Auth.
//
// v1: solo Google OAuth. No hay formulario de email+contraseña en la
// UI (decisión de David, 2026-12-11); el servidor lo mantiene tras una
// bandera desactivada hasta elegir proveedor de email y dominio.

import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: typeof window !== "undefined" ? window.location.origin : undefined,
  basePath: "/api/auth"
});

export async function signInWithGoogle(callbackURL = "/"): Promise<void> {
  await authClient.signIn.social({
    provider: "google",
    callbackURL
  });
}

export async function signOut(): Promise<void> {
  await authClient.signOut();
}
