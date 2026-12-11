// [P3] Envío de email desacoplado.
//
// La v1 sale solo con Google OAuth (decisión de David, 2026-12-11).
// Email+contraseña queda detrás de AUTH_EMAIL_PASSWORD_ENABLED=false y
// sin UI. Cuando haya nombre/dominio definitivos se implementará un
// EmailSender real (Resend, Gmail SMTP u otro) y se inyectará aquí sin
// tocar Better Auth ni las rutas.

export interface AuthEmailMessage {
  to: string;
  subject: string;
  text: string;
  url: string;
  kind: "verification" | "password-reset";
}

export interface EmailSender {
  send(message: AuthEmailMessage): Promise<void>;
}

export class EmailProviderNotConfiguredError extends Error {
  constructor() {
    super(
      "El proveedor de email todavía no está configurado. " +
        "Email+contraseña está desactivado en la v1; usa Continuar con Google."
    );
    this.name = "EmailProviderNotConfiguredError";
  }
}

/** Implementación pendiente a propósito: falla cerrado, nunca finge enviar. */
export const unconfiguredEmailSender: EmailSender = {
  async send(): Promise<void> {
    throw new EmailProviderNotConfiguredError();
  }
};

let configuredSender: EmailSender = unconfiguredEmailSender;

/** Punto de inyección para el proveedor futuro y para tests. */
export function setEmailSender(sender: EmailSender): void {
  configuredSender = sender;
}

export function getEmailSender(): EmailSender {
  return configuredSender;
}
