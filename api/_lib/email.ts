// [P3/P4] Envío de email desacoplado.
//
// [P4] La v1 sale con login sencillo de email y contraseña, sin
// Google (decisión de David, 2026-12-11, 11:28 CET) y sin proveedor
// de correo: no hay verificación de email obligatoria ni recuperación
// de contraseña por correo hasta que haya nombre y dominio
// definitivos. Ningún flujo de la v1 depende de enviar correo; esta
// interfaz queda como punto de inyección para el proveedor futuro
// (Resend, Gmail SMTP u otro) sin tocar Better Auth ni las rutas.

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
        "De momento no hay recuperación de contraseña por correo."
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
