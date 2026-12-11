// [P3] Estado sincronizable entre localStorage y Neon.
//
// Este módulo es compartido por cliente y servidor y no importa código
// de servidor: solo tipos de la app. La nube guarda una instantánea
// completa del estado local (perfil + configuración + cambios) para que
// otro dispositivo pueda reconstruir exactamente el mismo plan con el
// generador determinista. Las tablas normalizadas de Neon guardan además
// días/comidas/compras para consultas e historial.

import type { BackupData, CartState } from "./backup";
import type { PersonalProfile } from "./personalization";
import type { EatOutDay, GeneratorInput, MealType } from "../types";

export interface CloudMealSnapshot {
  slot: MealType;
  recipeSlug: string;
  recipeTitle: string;
  servings: number;
  kcal: number;
  proteinG: number;
  ingredients: Array<{ foodId: string; grams: number; optional?: boolean }>;
  steps: string[];
  done: boolean;
}

export interface CloudDaySnapshot {
  day: number;
  date: string;
  isEatingOut: boolean;
  meals: CloudMealSnapshot[];
}

export interface CloudPlanSnapshot {
  input: GeneratorInput;
  startDate: string;
  eatOuts: EatOutDay[];
  overrides: Record<string, string>;
  cart: CartState;
  checkedItems: Record<string, boolean>;
  doneMeals: Record<string, MealType[]>;
  calendarWeek: number;
  shoppingWeek: number;
  days: CloudDaySnapshot[];
  totalEstimatedCost: number;
}

export interface CloudState {
  profile: PersonalProfile | null;
  plan: CloudPlanSnapshot;
}

export interface MigrateRequest {
  state: CloudState;
  deviceId: string;
  clientVersion: number;
}

export interface SyncMeta {
  deviceId: string | null;
  clientVersion: number;
  lastSyncAt: string | null;
  migratedFromLocalStorage: boolean;
  migratedAt: string | null;
}

export interface CloudStateResponse {
  state: CloudState | null;
  sync: SyncMeta | null;
}

export interface MigrateResponse extends CloudStateResponse {
  migrated: boolean;
  alreadyMigrated: boolean;
}

// Claves locales que forman la caché del usuario. Al cerrar sesión se
// borran para que el perfil/plan de una cuenta no quede en un dispositivo
// compartido. No se borran claves ajenas a la app.
//
// [P4.1] La clave del onboarding («alimentacion:onboarding-v1») NO está
// en esta lista: su valor («done»/«skipped») no contiene ningún dato
// personal y borrarla reabría la puerta del onboarding tras cerrar
// sesión o borrar la cuenta, tapando el formulario de acceso (defecto
// verificado en vivo el 2026-12-11). El progreso a mitad del onboarding
// sí se borra: lleva respuestas personales (edad, peso, altura…).
export const USER_CACHE_STORAGE_KEYS = [
  "alimentacion:plan-input-v1",
  "alimentacion:plan-start-v1",
  "alimentacion:eat-out-v1",
  "alimentacion:calendar-overrides-v1",
  "alimentacion:cart-v1",
  "alimentacion:calendar-week-v1",
  "alimentacion:shopping-week-v1",
  "alimentacion:checked-v1",
  "alimentacion:meals-done-v1",
  "alimentacion:profile-v1",
  "alimentacion:onboarding-progress-v1",
  "alimentacion:cloud-sync-v1"
] as const;

export const CLOUD_SYNC_STORAGE_KEY = "alimentacion:cloud-sync-v1";
export const DEVICE_ID_STORAGE_KEY = "alimentacion:device-id-v1";

export interface CloudSyncCacheMeta {
  userId: string;
  clientVersion: number;
  lastSyncAt: string;
  stateHash: string;
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Hash estable y barato para detectar cambios locales (no es seguridad). */
export function cloudStateHash(state: CloudState): string {
  const text = JSON.stringify(state);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${text.length}:${(hash >>> 0).toString(16)}`;
}

export function readCloudSyncMeta(storage: StorageLike): CloudSyncCacheMeta | null {
  try {
    const raw = storage.getItem(CLOUD_SYNC_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CloudSyncCacheMeta>;
    if (
      typeof parsed.userId !== "string" ||
      typeof parsed.clientVersion !== "number" ||
      typeof parsed.lastSyncAt !== "string" ||
      typeof parsed.stateHash !== "string"
    ) {
      return null;
    }
    return parsed as CloudSyncCacheMeta;
  } catch {
    return null;
  }
}

export function writeCloudSyncMeta(storage: StorageLike, meta: CloudSyncCacheMeta): void {
  try {
    storage.setItem(CLOUD_SYNC_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // La caché es una optimización; la sesión y la nube siguen valiendo.
  }
}

export function getOrCreateDeviceId(storage: StorageLike): string {
  try {
    const existing = storage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 8 && existing.length <= 128) return existing;
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `device-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    storage.setItem(DEVICE_ID_STORAGE_KEY, id);
    return id;
  } catch {
    return "unknown-device";
  }
}

/**
 * Borra solo la caché de datos de la cuenta en este navegador.
 *
 * [P4.1] Además deja marcado el onboarding como visto («done»): este
 * navegador ya tuvo una cuenta (se está cerrando sesión o borrándola),
 * no es una instalación limpia. Sin ese marcador, un usuario con plan
 * previo pero sin marcador (nunca pasó por el onboarding) quedaría
 * ante el onboarding tras cerrar sesión, sin acceso directo al
 * formulario. El marcador no guarda identidad ni plan: solo «done».
 */
export function clearUserCache(storage: StorageLike): void {
  for (const key of USER_CACHE_STORAGE_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // Mejor esfuerzo: cerrar sesión no debe fallar por una clave.
    }
  }
  try {
    storage.setItem("alimentacion:onboarding-v1", JSON.stringify("done"));
  } catch {
    // Sin almacenamiento el onboarding podría reaparecer; molesto pero
    // no rompe nada (se puede saltar y el atajo de acceso sigue ahí).
  }
}

/**
 * Escribe un estado recibido de la nube en las claves locales que ya usa
 * la app. El llamador recarga después para que PlannerProvider y las
 * páginas relean todo por el camino normal de arranque.
 */
export function writeCloudStateToStorage(state: CloudState, storage: StorageLike): void {
  const { plan } = state;
  storage.setItem("alimentacion:plan-input-v1", JSON.stringify(plan.input));
  storage.setItem("alimentacion:plan-start-v1", JSON.stringify(plan.startDate));
  storage.setItem("alimentacion:eat-out-v1", JSON.stringify(plan.eatOuts));
  storage.setItem("alimentacion:calendar-overrides-v1", JSON.stringify(plan.overrides));
  storage.setItem("alimentacion:cart-v1", JSON.stringify(plan.cart));
  storage.setItem("alimentacion:calendar-week-v1", JSON.stringify(plan.calendarWeek));
  storage.setItem("alimentacion:shopping-week-v1", JSON.stringify(plan.shoppingWeek));
  storage.setItem("alimentacion:checked-v1", JSON.stringify(plan.checkedItems));
  storage.setItem("alimentacion:meals-done-v1", JSON.stringify(plan.doneMeals));
  if (state.profile) {
    storage.setItem("alimentacion:profile-v1", JSON.stringify(state.profile));
  } else {
    storage.removeItem("alimentacion:profile-v1");
  }
  storage.setItem("alimentacion:onboarding-v1", JSON.stringify("done"));
  storage.removeItem("alimentacion:onboarding-progress-v1");
}

/** Convierte la parte compatible con la copia de seguridad local. */
export function cloudPlanToBackupData(plan: CloudPlanSnapshot): BackupData {
  return {
    input: plan.input,
    startDate: plan.startDate,
    eatOuts: plan.eatOuts,
    overrides: plan.overrides,
    cart: plan.cart,
    calendarWeek: plan.calendarWeek,
    shoppingWeek: plan.shoppingWeek
  };
}
