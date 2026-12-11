// [P3] Manejadores de rutas de datos, separados del cableado de Vercel
// para poder probarlos con sesión y repositorio falsos.
//
// Todas las rutas exigen sesión Better Auth válida: sin sesión, 401.
// Sin variables de servidor, 503 y la SPA sigue en modo local.

import type { SessionUser } from "./auth.js";
import { errorResponse, jsonResponse, methodNotAllowed, readJsonBody, unauthorized } from "./http.js";
import type { CloudRepository } from "./repository.js";
import {
  validateCloudState,
  validateMigrateRequest,
  validateProfile,
  validateSyncMetaInput
} from "./validation.js";

export interface RouteDeps {
  getSessionUser: (request: Request) => Promise<SessionUser | null>;
  repository: CloudRepository;
}

const withSession = async (
  request: Request,
  deps: RouteDeps,
  handler: (user: SessionUser) => Promise<Response>
): Promise<Response> => {
  try {
    const user = await deps.getSessionUser(request);
    if (!user) return unauthorized();
    return await handler(user);
  } catch (error) {
    return errorResponse(error);
  }
};

export function createProfileHandler(deps: RouteDeps) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET" && request.method !== "PUT") {
      return methodNotAllowed(["GET", "PUT"]);
    }
    return withSession(request, deps, async (user) => {
      if (request.method === "GET") {
        return jsonResponse({ profile: await deps.repository.getProfile(user.id) });
      }
      const body = (await readJsonBody(request)) as { profile?: unknown };
      const profile = validateProfile(body.profile);
      return jsonResponse({ profile: await deps.repository.upsertProfile(user.id, profile) });
    });
  };
}

export function createPlanHandler(deps: RouteDeps) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET" && request.method !== "PUT") {
      return methodNotAllowed(["GET", "PUT"]);
    }
    return withSession(request, deps, async (user) => {
      if (request.method === "GET") {
        const current = await deps.repository.getState(user.id);
        return jsonResponse({
          plan: current.state?.plan ?? null,
          profile: current.state?.profile ?? null,
          sync: current.sync
        });
      }
      const body = (await readJsonBody(request)) as { state?: unknown; sync?: unknown };
      const state = validateCloudState(body.state);
      const sync = validateSyncMetaInput(body.sync);
      const meta = await deps.repository.replaceActivePlan(user.id, state, sync);
      return jsonResponse({ ok: true, sync: meta });
    });
  };
}

export function createMigrateHandler(deps: RouteDeps) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return methodNotAllowed(["POST"]);
    return withSession(request, deps, async (user) => {
      const body = validateMigrateRequest(await readJsonBody(request));
      const result = await deps.repository.migrate(user.id, body.state, {
        deviceId: body.deviceId,
        clientVersion: body.clientVersion
      });
      return jsonResponse(result);
    });
  };
}

export function createMeHandler(deps: RouteDeps) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET" && request.method !== "DELETE") {
      return methodNotAllowed(["GET", "DELETE"]);
    }
    return withSession(request, deps, async (user) => {
      if (request.method === "GET") {
        const current = await deps.repository.getState(user.id);
        return jsonResponse({ user, sync: current.sync, hasCloudState: Boolean(current.state) });
      }
      await deps.repository.deleteUser(user.id);
      return jsonResponse({ ok: true, deleted: true });
    });
  };
}
