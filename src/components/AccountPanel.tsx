// [P3] Cuenta y sincronización.
//
// v1: solo «Continuar con Google» (decisión de David, 2026-12-11).
// Sin sesión la app funciona igual que antes, en modo local. Con
// sesión, el primer contacto migra el estado local a la cuenta y los
// cambios se empujan a la nube; localStorage queda como caché y se
// limpia al cerrar sesión.

import { useEffect, useRef, useState } from "react";
import { usePlanner } from "../app/PlannerProvider";
import { clearUserCache } from "../lib/cloudState";
import {
  buildCloudState,
  deleteAccount,
  migrateOrHydrate,
  pushCloudState,
  type CloudSyncStatus
} from "../lib/cloudSync";

const GoogleMark = () => (
  <svg className="account-panel__google-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.3h6.5c-.1 1.1-.8 2.7-2.4 3.8l3.7 2.9c2.3-2.1 3.7-5.1 3.7-8.8z" />
    <path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.7-2.9c-1 .7-2.4 1.2-4.2 1.2-3.2 0-5.9-2.1-6.8-5L1.3 17.2C3.3 21.2 7.3 24 12 24z" />
    <path fill="#FBBC05" d="M5.2 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.7.4-2.4L1.3 6.8C.5 8.4 0 10.1 0 12s.5 3.6 1.3 5.2l3.9-2.8z" />
    <path fill="#EA4335" d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2C17.9 1.1 15.2 0 12 0 7.3 0 3.3 2.8 1.3 6.8l3.9 2.8c.9-2.8 3.6-4.9 6.8-4.9z" />
  </svg>
);

interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export function AccountPanel() {
  const { plan, startDate, eatOuts, overrides } = usePlanner();
  // La sesión se lee con fetch y el cliente de Better Auth se carga
  // solo al entrar/salir: el bundle principal no crece por el login.
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isPending, setIsPending] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/auth/get-session", { credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) return null;
        const data = (await response.json()) as { user?: SessionUser } | null;
        return data?.user ?? null;
      })
      .catch(() => null)
      .then((sessionUser) => {
        if (cancelled) return;
        setUser(sessionUser);
        setIsPending(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const [status, setStatus] = useState<CloudSyncStatus>("sin-sesion");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const migratedUserRef = useRef<string | null>(null);
  const sourceRef = useRef({ plan, startDate, eatOuts, overrides });
  sourceRef.current = { plan, startDate, eatOuts, overrides };

  // Primer contacto con sesión: migrar el estado local o hidratar
  // desde la nube si otro dispositivo ya migró.
  useEffect(() => {
    if (!user || migratedUserRef.current === user.id) return;
    migratedUserRef.current = user.id;
    setStatus("migrando");
    setMessage("Sincronizando tu plan con tu cuenta…");
    void migrateOrHydrate(buildCloudState(sourceRef.current), user.id).then((result) => {
      setStatus(result.status);
      setMessage(result.message);
      if (result.hydratedFromCloud) window.location.reload();
    });
  }, [user]);

  // Empuje periódico de cambios locales (carrito, tachado, comidas
  // hechas viven fuera del proveedor): solo envía si el hash cambió.
  useEffect(() => {
    if (!user) return;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      void pushCloudState(buildCloudState(sourceRef.current), user.id).then((result) => {
        setStatus((current) => (current === "migrando" ? current : result.status));
        setMessage((current) => (result.status === "sincronizado" ? result.message : current ?? result.message));
      });
    };
    const interval = window.setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", tick);
    };
  }, [user]);

  const handleSignIn = async () => {
    setBusy(true);
    setMessage(null);
    try {
      // Comprobación previa: si el servidor aún no tiene Neon/OAuth,
      // responde 503 y lo decimos en la propia página en vez de mandar
      // al usuario a una respuesta JSON.
      const probe = await fetch("/api/auth/get-session", { credentials: "same-origin" });
      if (probe.status === 503) {
        setStatus("no-configurado");
        setMessage(
          "El inicio de sesión todavía no está configurado en el servidor. " +
            "Puedes seguir usando la app sin cuenta: tu plan se guarda en este navegador."
        );
        return;
      }
      const { signInWithGoogle } = await import("../lib/authClient");
      await signInWithGoogle(window.location.pathname);
    } catch {
      setStatus("error");
      setMessage("No se pudo iniciar el acceso con Google. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      const { signOut } = await import("../lib/authClient");
      await signOut();
    } catch {
      // Aunque falle la red, la caché local del usuario se limpia igual.
    }
    clearUserCache(window.localStorage);
    window.location.reload();
  };

  const handleDelete = async () => {
    setBusy(true);
    const deleted = await deleteAccount();
    if (!deleted) {
      setBusy(false);
      setStatus("error");
      setMessage("No se pudo borrar la cuenta. Inténtalo de nuevo.");
      return;
    }
    try {
      const { signOut } = await import("../lib/authClient");
      await signOut();
    } catch {
      // La cuenta ya no existe; la cookie caduca sola.
    }
    clearUserCache(window.localStorage);
    window.location.reload();
  };

  return (
    <section className="section-card account-panel" id="cuenta" aria-labelledby="account-title">
      <h2 id="account-title">Tu cuenta</h2>
      {isPending ? (
        <p className="account-panel__text">Comprobando tu sesión…</p>
      ) : user ? (
        <>
          <p className="account-panel__text">
            Sesión iniciada como <strong>{user.name || user.email}</strong>
            {user.name && user.email ? <> ({user.email})</> : null}. Tu plan se guarda en tu
            cuenta y este navegador conserva una copia.
          </p>
          {message ? (
            <p className="account-panel__status" role="status">
              {message}
            </p>
          ) : null}
          <div className="account-panel__actions">
            <button type="button" className="btn btn--secondary" onClick={handleSignOut} disabled={busy}>
              Cerrar sesión
            </button>
            {confirmingDelete ? (
              <>
                <span className="account-panel__confirm">
                  Se borrarán tu cuenta y todos tus datos guardados. ¿Seguro?
                </span>
                <button type="button" className="btn btn--danger" onClick={handleDelete} disabled={busy}>
                  Sí, borrar mi cuenta
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={busy}
                >
                  Cancelar
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => setConfirmingDelete(true)}
                disabled={busy}
              >
                Borrar mi cuenta
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="account-panel__text">
            Sin cuenta, tu plan vive solo en este navegador. Si entras con Google, tu plan se
            guarda en tu cuenta y lo tendrás en cualquier dispositivo. Entrar es opcional.
          </p>
          {message ? (
            <p className="account-panel__status" role="status">
              {message}
            </p>
          ) : null}
          <div className="account-panel__actions">
            <button
              type="button"
              className="btn account-panel__google"
              onClick={handleSignIn}
              disabled={busy}
            >
              <GoogleMark />
              Continuar con Google
            </button>
          </div>
          <p className="account-panel__fineprint">
            Solo se guarda tu perfil y tu plan. Puedes cerrar sesión o borrar tu cuenta y todos
            tus datos cuando quieras.
          </p>
        </>
      )}
      <span className="visually-hidden" aria-live="polite">
        {status === "sincronizado" ? "Plan sincronizado" : ""}
      </span>
    </section>
  );
}
