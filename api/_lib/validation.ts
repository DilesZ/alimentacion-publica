// [P3] Validación de entrada de las rutas de datos.
//
// El servidor nunca confía en el JSON del cliente: se sanea y se acota
// todo (tamaños, rangos, fechas, enumerados) antes de tocar Neon. Las
// funciones son puras para poder probarlas sin base de datos.

import type {
  CloudDaySnapshot,
  CloudMealSnapshot,
  CloudPlanSnapshot,
  CloudState,
  MigrateRequest
} from "../../src/lib/cloudState.js";
import type { PersonalProfile } from "../../src/lib/personalization.js";
import type { EatOutDay, GeneratorInput, MealType } from "../../src/types.js";

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const fail: (message: string) => never = (message) => {
  throw new ValidationError(message);
};

const asRecord = (value: unknown, label: string): Record<string, unknown> =>
  isRecord(value) ? value : fail(`${label} debe ser un objeto.`);

const asArray = (value: unknown, label: string, max: number): unknown[] => {
  if (!Array.isArray(value)) fail(`${label} debe ser una lista.`);
  if (value.length > max) fail(`${label} supera el máximo de ${max} elementos.`);
  return value;
};

const asString = (value: unknown, label: string, max = 500): string => {
  if (typeof value !== "string") fail(`${label} debe ser texto.`);
  const text = value.trim();
  if (text.length > max) fail(`${label} supera ${max} caracteres.`);
  return text;
};

const asNumber = (value: unknown, label: string, min: number, max: number): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    fail(`${label} debe ser un número entre ${min} y ${max}.`);
  }
  return value;
};

const asInt = (value: unknown, label: string, min: number, max: number): number =>
  Math.floor(asNumber(value, label, min, max));

const asBool = (value: unknown, label: string): boolean => {
  if (typeof value !== "boolean") fail(`${label} debe ser verdadero o falso.`);
  return value;
};

const asEnum = <T extends string>(value: unknown, label: string, allowed: readonly T[]): T => {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    fail(`${label} no es válido.`);
  }
  return value as T;
};

const asStringArray = (value: unknown, label: string, maxItems = 50, maxLength = 120): string[] =>
  asArray(value, label, maxItems).map((item, index) => asString(item, `${label}[${index}]`, maxLength)).filter(Boolean);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validateISODate(value: unknown, label = "fecha"): string {
  const date = asString(value, label, 10);
  if (!ISO_DATE_RE.test(date)) fail(`${label} debe tener formato YYYY-MM-DD.`);
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    fail(`${label} no es una fecha válida.`);
  }
  return date;
}

export function validateProfile(value: unknown): PersonalProfile | null {
  if (value === null || value === undefined) return null;
  const raw = asRecord(value, "profile");
  const age = asInt(raw.age, "profile.age", 14, 90);
  if (age < 18) fail("profile.age: menor de 18 años no admitido en la v1.");
  return {
    age,
    sex: asEnum(raw.sex, "profile.sex", ["mujer", "hombre", "otro"] as const),
    weightKg: asNumber(raw.weightKg, "profile.weightKg", 35, 250),
    heightCm: asNumber(raw.heightCm, "profile.heightCm", 130, 220),
    activity: asEnum(raw.activity, "profile.activity", [
      "sedentario",
      "ligero",
      "moderado",
      "activo",
      "muy_activo"
    ] as const),
    goal: asEnum(raw.goal, "profile.goal", ["perder", "mantener", "ganar"] as const),
    people: asInt(raw.people, "profile.people", 1, 8),
    monthlyBudgetEur: asNumber(raw.monthlyBudgetEur, "profile.monthlyBudgetEur", 80, 1000),
    store: asEnum(raw.store, "profile.store", ["mercadona", "consum"] as const),
    diet: asEnum(raw.diet, "profile.diet", ["omnivora", "vegetariana", "vegana", "sin_gluten"] as const),
    allergies: asStringArray(raw.allergies ?? [], "profile.allergies", 20, 80)
  };
}

function validateGeneratorInput(value: unknown): GeneratorInput {
  const raw = asRecord(value, "plan.input");
  const restrictions = asRecord(raw.restrictions, "plan.input.restrictions");
  const input: GeneratorInput = {
    people: asInt(raw.people, "plan.input.people", 1, 12),
    days: asEnum(String(raw.days), "plan.input.days", ["30", "31"] as const) === "31" ? 31 : 30,
    monthlyBudget: asNumber(raw.monthlyBudget, "plan.input.monthlyBudget", 0, 10000),
    restrictions: {
      vegetarian: asBool(restrictions.vegetarian, "plan.input.restrictions.vegetarian"),
      vegan: asBool(restrictions.vegan, "plan.input.restrictions.vegan"),
      glutenFree: asBool(restrictions.glutenFree, "plan.input.restrictions.glutenFree"),
      allergies: asStringArray(restrictions.allergies ?? [], "plan.input.restrictions.allergies", 20, 80)
    },
    preferences: asStringArray(raw.preferences ?? [], "plan.input.preferences", 10, 60),
    lifestyle: asEnum(raw.lifestyle, "plan.input.lifestyle", [
      "pasivo",
      "poco_activo",
      "activo",
      "muy_activo"
    ] as const)
  };
  if (raw.customDailyTarget !== undefined && raw.customDailyTarget !== null) {
    const target = asRecord(raw.customDailyTarget, "plan.input.customDailyTarget");
    input.customDailyTarget = {
      calories: asNumber(target.calories, "customDailyTarget.calories", 800, 6000),
      protein: asNumber(target.protein, "customDailyTarget.protein", 0, 500),
      carbs: asNumber(target.carbs, "customDailyTarget.carbs", 0, 1000),
      fat: asNumber(target.fat, "customDailyTarget.fat", 0, 500)
    };
  }
  return input;
}

function validateEatOuts(value: unknown, days: number): EatOutDay[] {
  return asArray(value ?? [], "plan.eatOuts", 62).map((item, index) => {
    const raw = asRecord(item, `plan.eatOuts[${index}]`);
    return {
      day: asInt(raw.day, `eatOuts[${index}].day`, 1, days),
      mealType: asEnum(raw.mealType, `eatOuts[${index}].mealType`, ["comida", "cena"] as const),
      preset: asEnum(raw.preset, `eatOuts[${index}].preset`, [
        "chino",
        "burger_king",
        "telepizza",
        "personalizado"
      ] as const),
      calories: asNumber(raw.calories, `eatOuts[${index}].calories`, 300, 2500)
    };
  });
}

function validateStringRecord(value: unknown, label: string, maxEntries = 200): Record<string, string> {
  const raw = asRecord(value ?? {}, label);
  const entries = Object.entries(raw);
  if (entries.length > maxEntries) fail(`${label} supera ${maxEntries} entradas.`);
  const out: Record<string, string> = {};
  for (const [key, item] of entries) {
    out[asString(key, `${label}.key`, 80)] = asString(item, `${label}.${key}`, 160);
  }
  return out;
}

function validateBooleanRecord(value: unknown, label: string, maxEntries = 500): Record<string, boolean> {
  const raw = asRecord(value ?? {}, label);
  const entries = Object.entries(raw);
  if (entries.length > maxEntries) fail(`${label} supera ${maxEntries} entradas.`);
  const out: Record<string, boolean> = {};
  for (const [key, item] of entries) {
    out[asString(key, `${label}.key`, 120)] = asBool(item, `${label}.${key}`);
  }
  return out;
}

function validateCart(value: unknown): Record<string, number> {
  const raw = asRecord(value ?? {}, "plan.cart");
  const entries = Object.entries(raw);
  if (entries.length > 300) fail("plan.cart supera 300 productos.");
  const out: Record<string, number> = {};
  for (const [key, item] of entries) {
    const packs = asInt(item, `plan.cart.${key}`, 0, 999);
    if (packs > 0) out[asString(key, "plan.cart.key", 120)] = packs;
  }
  return out;
}

const MEAL_TYPES = ["desayuno", "media_manana", "comida", "merienda", "cena"] as const;

function validateMeal(value: unknown, label: string): CloudMealSnapshot {
  const raw = asRecord(value, label);
  return {
    slot: asEnum(raw.slot, `${label}.slot`, MEAL_TYPES) as MealType,
    recipeSlug: asString(raw.recipeSlug, `${label}.recipeSlug`, 160),
    recipeTitle: asString(raw.recipeTitle, `${label}.recipeTitle`, 240),
    servings: asNumber(raw.servings, `${label}.servings`, 0.1, 50),
    kcal: asNumber(raw.kcal, `${label}.kcal`, 0, 10000),
    proteinG: asNumber(raw.proteinG, `${label}.proteinG`, 0, 1000),
    ingredients: asArray(raw.ingredients ?? [], `${label}.ingredients`, 30).map((item, index) => {
      const ingredient = asRecord(item, `${label}.ingredients[${index}]`);
      return {
        foodId: asString(ingredient.foodId, "ingredient.foodId", 120),
        grams: asNumber(ingredient.grams, "ingredient.grams", 0, 10000),
        ...(ingredient.optional === true ? { optional: true } : {})
      };
    }),
    steps: asStringArray(raw.steps ?? [], `${label}.steps`, 30, 1000),
    done: raw.done === true
  };
}

function validateDays(value: unknown, days: number): CloudDaySnapshot[] {
  return asArray(value ?? [], "plan.days", 31).map((item, index) => {
    const raw = asRecord(item, `plan.days[${index}]`);
    return {
      day: asInt(raw.day, `plan.days[${index}].day`, 1, days),
      date: validateISODate(raw.date, `plan.days[${index}].date`),
      isEatingOut: raw.isEatingOut === true,
      meals: asArray(raw.meals ?? [], `plan.days[${index}].meals`, 5).map((meal, mealIndex) =>
        validateMeal(meal, `plan.days[${index}].meals[${mealIndex}]`)
      )
    };
  });
}

function validateDoneMeals(value: unknown): Record<string, MealType[]> {
  const raw = asRecord(value ?? {}, "plan.doneMeals");
  const entries = Object.entries(raw);
  if (entries.length > 366) fail("plan.doneMeals supera 366 días.");
  const out: Record<string, MealType[]> = {};
  for (const [date, meals] of entries) {
    out[validateISODate(date, "plan.doneMeals.key")] = asArray(meals, `plan.doneMeals.${date}`, 5).map((meal) =>
      asEnum(meal, `plan.doneMeals.${date}`, MEAL_TYPES)
    ) as MealType[];
  }
  return out;
}

export function validateCloudPlan(value: unknown): CloudPlanSnapshot {
  const raw = asRecord(value, "plan");
  const input = validateGeneratorInput(raw.input);
  return {
    input,
    startDate: validateISODate(raw.startDate, "plan.startDate"),
    eatOuts: validateEatOuts(raw.eatOuts, input.days),
    overrides: validateStringRecord(raw.overrides, "plan.overrides", 155),
    cart: validateCart(raw.cart),
    checkedItems: validateBooleanRecord(raw.checkedItems, "plan.checkedItems"),
    doneMeals: validateDoneMeals(raw.doneMeals),
    calendarWeek: asInt(raw.calendarWeek ?? 0, "plan.calendarWeek", 0, 4),
    shoppingWeek: asInt(raw.shoppingWeek ?? 1, "plan.shoppingWeek", 1, 5),
    days: validateDays(raw.days, input.days),
    totalEstimatedCost: asNumber(raw.totalEstimatedCost ?? 0, "plan.totalEstimatedCost", 0, 100000)
  };
}

export function validateCloudState(value: unknown): CloudState {
  const raw = asRecord(value, "state");
  return {
    profile: validateProfile(raw.profile),
    plan: validateCloudPlan(raw.plan)
  };
}

export function validateMigrateRequest(value: unknown): MigrateRequest {
  const raw = asRecord(value, "body");
  return {
    state: validateCloudState(raw.state),
    deviceId: asString(raw.deviceId, "deviceId", 128) || "unknown-device",
    clientVersion: asInt(raw.clientVersion ?? 1, "clientVersion", 0, 1_000_000)
  };
}

export function validateSyncMetaInput(value: unknown): { deviceId: string; clientVersion: number } {
  if (value === null || value === undefined) return { deviceId: "unknown-device", clientVersion: 1 };
  const raw = asRecord(value, "sync");
  return {
    deviceId: asString(raw.deviceId ?? "unknown-device", "sync.deviceId", 128) || "unknown-device",
    clientVersion: asInt(raw.clientVersion ?? 1, "sync.clientVersion", 0, 1_000_000)
  };
}
