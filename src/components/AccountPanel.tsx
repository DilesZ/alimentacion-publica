// [P3/P4] Cuenta y sincronización.
//
// [P4] Login sencillo con email y contraseña, sin Google (decisión
// de David, 2026-12-11, 11:28 CET). Sin verificación de email ni
// recuperación de contraseña por correo en la v1; se avisa con una
// línea discreta en el propio panel. Sin sesión la app funciona
// igual que antes, en modo local. Con sesión, el primer contacto
// migra el estado local a la cuenta y los cambios se empujan a la
// nube; localStorage queda como caché y se limpia al cerrar sesión.

import { useEffect, useRef, useState } from "react";
import { usePlanner } from "../app/PlannerProvider";
import { clearUserCache } from "../lib/cloudState";
import { markOnboardingSeen } from "../lib/onboarding";
import {
  buildCloudState,
  deleteAccount,
  migrateOrHydrate,
  pushCloudState,
  type CloudSyncStatus
} from "../lib/cloudSync";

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
        // [P4.1] Con sesión en este navegador, el onboarding ya no
        // tiene nada que preguntar: se marca visto para que ni al
        // cerrar sesión, ni al borrar la cuenta, ni si la sesión
        // caduca, la puerta tape el formulario de acceso.
        if (sessionUser) markOnboardingSeen(window.localStorage, "done");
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
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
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

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setFormError("Escribe tu email y tu contraseña.");
      return;
    }
    setBusy(true);
    setFormError(null);
    setMessage(null);
    try {
      // Comprobación previa: si el servidor aún no tiene el login
      // configurado, responde 503 y lo decimos en la propia página.
      const probe = await fetch("/api/auth/get-session", { credentials: "same-origin" });
      if (probe.status === 503) {
        setStatus("no-configurado");
        setFormError(
          "El inicio de sesión todavía no está configurado en el servidor. " +
            "Puedes seguir usando la app sin cuenta: tu plan se guarda en este navegador."
        );
        return;
      }
      const { signInWithEmail, signUpWithEmail } = await import("../lib/authClient");
      const result =
        mode === "sign-up"
          ? await signUpWithEmail(cleanEmail, password)
          : await signInWithEmail(cleanEmail, password);
      if (!result.ok) {
        if (result.notConfigured) setStatus("no-configurado");
        setFormError(result.message);
        return;
      }
      // Recarga para que el efecto de sesión migre el plan local a la
      // cuenta (o hidrate desde la nube si otro dispositivo ya migró).
      window.location.reload();
    } catch {
      setStatus("error");
      setFormError("No se pudo completar el acceso. Inténtalo de nuevo.");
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
            Sin cuenta, tu plan vive solo en este navegador. Si creas una cuenta con tu email y
            una contraseña, tu plan se guarda en tu cuenta y lo tendrás en cualquier
            dispositivo. Entrar es opcional.
          </p>
          <div className="account-panel__tabs" role="group" aria-label="Acceso a tu cuenta">
            <button
              type="button"
              className={mode === "sign-in" ? "account-panel__tab is-active" : "account-panel__tab"}
              aria-pressed={mode === "sign-in"}
              onClick={() => {
                setMode("sign-in");
                setFormError(null);
              }}
              disabled={busy}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              className={mode === "sign-up" ? "account-panel__tab is-active" : "account-panel__tab"}
              aria-pressed={mode === "sign-up"}
              onClick={() => {
                setMode("sign-up");
                setFormError(null);
              }}
              disabled={busy}
            >
              Crear cuenta
            </button>
          </div>
          <form className="account-panel__form" onSubmit={handleSubmit} noValidate={false}>
            <div className="field">
              <label htmlFor="account-email">Email</label>
              <input
                id="account-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={busy}
                placeholder="tu@email.com"
              />
            </div>
            <div className="field">
              <label htmlFor="account-password">Contraseña</label>
              <input
                id="account-password"
                type="password"
                autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
                required
                minLength={mode === "sign-up" ? 8 : undefined}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={busy}
                placeholder={mode === "sign-up" ? "Mínimo 8 caracteres" : "Tu contraseña"}
              />
            </div>
            {formError ? (
              <p className="account-panel__error" role="alert">
                {formError}
              </p>
            ) : null}
            {message ? (
              <p className="account-panel__status" role="status">
                {message}
              </p>
            ) : null}
            <div className="account-panel__actions">
              <button type="submit" className="btn btn--primary" disabled={busy}>
                {busy
                  ? "Un momento…"
                  : mode === "sign-up"
                    ? "Crear cuenta"
                    : "Iniciar sesión"}
              </button>
            </div>
          </form>
          <p className="account-panel__fineprint">
            De momento no hay recuperación de contraseña por correo, así que guárdala bien;
            llegará cuando la app tenga nombre y dominio definitivos.
          </p>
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
