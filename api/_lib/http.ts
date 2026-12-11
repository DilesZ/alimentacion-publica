// [P3] Utilidades HTTP compartidas por las funciones de Vercel.

import { MissingServerConfigError } from "./env.js";
import { ValidationError } from "./validation.js";

export const MAX_JSON_BYTES = 1_000_000;

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof MissingServerConfigError) {
    return jsonResponse(
      {
        error: "auth_not_configured",
        message:
          "El login todavía no está configurado en el servidor. La app sigue funcionando sin sesión.",
        missing: error.missing
      },
      503
    );
  }
  if (error instanceof ValidationError) {
    return jsonResponse({ error: "validation_error", message: error.message }, 400);
  }
  console.error("[P3] Error inesperado en la API", error);
  return jsonResponse(
    { error: "internal_error", message: "Ha ocurrido un error inesperado." },
    500
  );
}

export async function readJsonBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_JSON_BYTES) {
    throw new ValidationError("El cuerpo de la petición es demasiado grande.");
  }
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ValidationError("El cuerpo debe ser JSON válido.");
  }
}

export function methodNotAllowed(allowed: string[]): Response {
  return new Response(
    JSON.stringify({ error: "method_not_allowed", message: "Método no permitido." }),
    {
      status: 405,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        allow: allowed.join(", ")
      }
    }
  );
}

export function unauthorized(): Response {
  return jsonResponse(
    { error: "unauthorized", message: "Inicia sesión para usar la sincronización." },
    401
  );
}
