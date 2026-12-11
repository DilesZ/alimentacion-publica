// [P3] Sincronización cliente <-> nube.
//
// Sin sesión no se llama a nada: la app sigue en modo local. Con
// sesión, el primer contacto migra el estado local (POST /api/migrate,
// idempotente en el servidor); si la nube ya tenía estado de otro
// dispositivo, la nube manda y se escribe en localStorage como caché.
// Después, los cambios locales se empujan con debounce a PUT /api/plan.

import {
  CALENDAR_WEEK_STORAGE_KEY,
  CART_STORAGE_KEY,
  SHOPPING_WEEK_STORAGE_KEY,
  type CartState
} from "./backup";
import { CHECKED_STORAGE_KEY, sanitizeChecked } from "./checkedItems";
import {
  cloudStateHash,
  getOrCreateDeviceId,
  readCloudSyncMeta,
  writeCloudStateToStorage,
  writeCloudSyncMeta,
  type CloudState,
  type MigrateResponse
} from "./cloudState";
import { dateISOForDay, type OverridesMap } from "./dates";
import { DONE_MEALS_STORAGE_KEY, type DoneMealsMap } from "./nextMeal";
import { readProfile } from "./onboarding";
import type { EatOutDay, MonthlyPlan } from "../types";

export const CLOUD_CLIENT_VERSION = 1;
const HYDRATED_SESSION_KEY = "alimentacion:cloud-hydrated-v1";

export interface LocalPlanSource {
  plan: MonthlyPlan;
  startDate: string;
  eatOuts: EatOutDay[];
  overrides: OverridesMap;
}

const readJson = <T>(storage: Storage, key: string, fallback: T): T => {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

/** Construye el estado completo que se guarda en la nube. */
export function buildCloudState(source: LocalPlanSource, storage: Storage = window.localStorage): CloudState {
  const { plan, startDate } = source;
  const doneMeals = readJson<DoneMealsMap>(storage, DONE_MEALS_STORAGE_KEY, {});
  return {
    profile: readProfile(storage),
    plan: {
      input: plan.input,
      startDate,
      eatOuts: source.eatOuts,
      overrides: source.overrides,
      cart: readJson<CartState>(storage, CART_STORAGE_KEY, {}),
      checkedItems: sanitizeChecked(readJson(storage, CHECKED_STORAGE_KEY, {})),
      doneMeals,
      calendarWeek: readJson<number>(storage, CALENDAR_WEEK_STORAGE_KEY, 0),
      shoppingWeek: readJson<number>(storage, SHOPPING_WEEK_STORAGE_KEY, 1),
      days: plan.days.map((day) => {
        const date = dateISOForDay(startDate, day.day);
        const done = new Set(doneMeals[date] ?? []);
        return {
          day: day.day,
          date,
          isEatingOut: source.eatOuts.some((eatOut) => eatOut.day === day.day),
          meals: day.meals.map((meal) => ({
            slot: meal.mealType,
            recipeSlug: meal.recipe.id,
            recipeTitle: meal.recipe.title,
            servings: meal.recipe.servings,
            kcal: meal.nutrients.calories,
            proteinG: meal.nutrients.protein,
            ingredients: meal.scaledIngredients,
            steps: meal.recipe.steps,
            done: done.has(meal.mealType)
          }))
        };
      }),
      totalEstimatedCost: plan.totalEstimatedCost
    }
  };
}

export type CloudSyncStatus =
  | "sin-sesion"
  | "migrando"
  | "sincronizado"
  | "guardando"
  | "error"
  | "no-configurado";

export interface CloudSyncResult {
  status: CloudSyncStatus;
  message: string;
  /** true si se escribió el estado de la nube en local y hay que recargar. */
  hydratedFromCloud: boolean;
}

const apiFetch = async (path: string, init: RequestInit): Promise<Response> =>
  fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...(init.headers ?? {}) }
  });

/**
 * Primer contacto con sesión: migra el estado local o hidrata desde la
 * nube si ya existía. Devuelve si hay que recargar para que toda la app
 * relea la caché local (mismo patrón que restaurar una copia).
 */
export async function migrateOrHydrate(
  localState: CloudState,
  userId: string,
  storage: Storage = window.localStorage,
  sessionStorage: Storage = window.sessionStorage
): Promise<CloudSyncResult> {
  const deviceId = getOrCreateDeviceId(storage);
  let response: Response;
  try {
    response = await apiFetch("/api/migrate", {
      method: "POST",
      body: JSON.stringify({
        state: localState,
        deviceId,
        clientVersion: CLOUD_CLIENT_VERSION
      })
    });
  } catch {
    return {
      status: "error",
      message: "Sin conexión con el servidor. Tu plan sigue guardado en este navegador.",
      hydratedFromCloud: false
    };
  }

  if (response.status === 503) {
    return {
      status: "no-configurado",
      message: "El login todavía no está configurado en el servidor. La app sigue en modo local.",
      hydratedFromCloud: false
    };
  }
  if (!response.ok) {
    return {
      status: "error",
      message: "No se pudo sincronizar. Tu plan sigue guardado en este navegador.",
      hydratedFromCloud: false
    };
  }

  const result = (await response.json()) as MigrateResponse;
  const localHash = cloudStateHash(localState);
  const cloudHash = result.state ? cloudStateHash(result.state) : null;

  writeCloudSyncMeta(storage, {
    userId,
    clientVersion: CLOUD_CLIENT_VERSION,
    lastSyncAt: result.sync?.lastSyncAt ?? new Date().toISOString(),
    stateHash: result.migrated ? localHash : (cloudHash ?? localHash)
  });

  if (result.alreadyMigrated && result.state && cloudHash !== localHash) {
    // La nube manda: otro dispositivo ya migró. Se escribe la caché y
    // se recarga una sola vez por sesión de pestaña.
    if (sessionStorage.getItem(HYDRATED_SESSION_KEY) !== cloudHash) {
      writeCloudStateToStorage(result.state, storage);
      sessionStorage.setItem(HYDRATED_SESSION_KEY, cloudHash ?? "");
      return {
        status: "sincronizado",
        message: "Plan recuperado de tu cuenta.",
        hydratedFromCloud: true
      };
    }
  }

  return {
    status: "sincronizado",
    message: result.migrated
      ? "Tu plan local se ha guardado en tu cuenta."
      : "Sincronizado con tu cuenta.",
    hydratedFromCloud: false
  };
}

/** Empuja el estado local si cambió desde el último envío conocido. */
export async function pushCloudState(
  localState: CloudState,
  userId: string,
  storage: Storage = window.localStorage
): Promise<CloudSyncResult> {
  const hash = cloudStateHash(localState);
  const meta = readCloudSyncMeta(storage);
  if (meta?.userId === userId && meta.stateHash === hash) {
    return { status: "sincronizado", message: "Sincronizado con tu cuenta.", hydratedFromCloud: false };
  }
  const deviceId = getOrCreateDeviceId(storage);
  let response: Response;
  try {
    response = await apiFetch("/api/plan", {
      method: "PUT",
      body: JSON.stringify({
        state: localState,
        sync: { deviceId, clientVersion: CLOUD_CLIENT_VERSION }
      })
    });
  } catch {
    return {
      status: "error",
      message: "Sin conexión: los cambios quedan en este navegador y se reintentará.",
      hydratedFromCloud: false
    };
  }
  if (response.status === 503) {
    return {
      status: "no-configurado",
      message: "El login todavía no está configurado en el servidor. La app sigue en modo local.",
      hydratedFromCloud: false
    };
  }
  if (!response.ok) {
    return {
      status: "error",
      message: "No se pudo guardar en tu cuenta. Los cambios quedan en este navegador.",
      hydratedFromCloud: false
    };
  }
  writeCloudSyncMeta(storage, {
    userId,
    clientVersion: CLOUD_CLIENT_VERSION,
    lastSyncAt: new Date().toISOString(),
    stateHash: hash
  });
  return { status: "sincronizado", message: "Sincronizado con tu cuenta.", hydratedFromCloud: false };
}

export async function deleteAccount(): Promise<boolean> {
  try {
    const response = await apiFetch("/api/me", { method: "DELETE" });
    return response.ok;
  } catch {
    return false;
  }
}

