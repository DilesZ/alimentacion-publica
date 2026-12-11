import { getSessionUser } from "./auth.js";
import { getRepository, type CloudRepository } from "./repository.js";
import type { RouteDeps } from "./routes.js";

// Repositorio perezoso: construir las dependencias no debe exigir
// variables de entorno; el error de configuración sale dentro del
// manejador y se convierte en 503, no en un 500 al importar la función.
const lazyRepository: CloudRepository = {
  getProfile: (userId) => getRepository().getProfile(userId),
  upsertProfile: (userId, profile) => getRepository().upsertProfile(userId, profile),
  getActivePlan: (userId) => getRepository().getActivePlan(userId),
  replaceActivePlan: (userId, state, sync) => getRepository().replaceActivePlan(userId, state, sync),
  getState: (userId) => getRepository().getState(userId),
  migrate: (userId, state, sync) => getRepository().migrate(userId, state, sync),
  deleteUser: (userId) => getRepository().deleteUser(userId)
};

export const defaultRouteDeps: RouteDeps = {
  getSessionUser,
  repository: lazyRepository
};
