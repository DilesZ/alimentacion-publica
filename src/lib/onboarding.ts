// Onboarding corto de primera visita [0030-B1] (nivel B, propuesta
// [0026] B1, hallazgo G1).
//
// Un usuario nuevo hereda decisiones que no tomó: la app abre con un
// plan ya generado con valores por defecto (1 persona, 30 días, 250 €,
// Pasivo, mediterránea/rápido) sin haber preguntado nada. El onboarding
// pregunta 3 cosas en menos de 1 minuto (personas, modo de vida,
// presupuesto) y genera el plan con esos valores. Después, «Configura
// tu plan» es el mismo formulario: se puede cambiar todo luego.
//
// Reglas:
// - Solo aparece en una instalación nueva: si ya existe un plan
//   (cualquiera de las claves de estado en localStorage), NO aparece y
//   el plan actual NO se borra ni se regenera. El plan de David ya
//   existe, así que para él no cambia nada.
// - Se puede saltar («Saltar»): se usa el plan por defecto y no vuelve
//   a aparecer (se guarda «skipped», igual que «done» al terminar).
// - Sin cuentas, sin obligar: saltar es una opción visible, no un
//   callejón sin salida. [P2.1] Quien saltó puede crear su perfil
//   después desde «Configura tu plan» («Crear mi perfil»).
// - Este módulo es puro salvo la lectura del almacenamiento, que se
//   inyecta para poder probarlo sin navegador (ver
//   test/onboarding.test.ts): la UI lo llama con window.localStorage.
import { PLAN_INPUT_STORAGE_KEY, OVERRIDES_STORAGE_KEY, CART_STORAGE_KEY } from "./backup";
import { EAT_OUT_STORAGE_KEY, type GeneratorInput } from "../types";
import {
  ACTIVITY_FACTORS,
  GENERATOR_KCAL_RANGE,
  personalize,
  toGeneratorInput,
  toGeneratorInputLegacy,
  validateProfile,
  type ActivityLevel,
  type DietChoice,
  type Goal,
  type PersonalProfile,
  type Sex,
  type StoreChain
} from "./personalization";

// Clave propia: «done» al terminar, «skipped» al saltar. Sin ella y sin
// plan, la visita es nueva y toca preguntar.
export const ONBOARDING_STORAGE_KEY = "alimentacion:onboarding-v1";

// Claves que prueban que ya existe un plan (o parte de él): la
// configuración generada, los días libres, los cambios manuales y el
// carrito. Basta con que exista UNA con contenido real: un usuario que
// vuelve ya tiene plan, aunque solo haya tocado el carrito.
//
// [0044-L2] Dos precisiones sobre lo que NO prueba un plan:
// - El anclaje (PLAN_START_STORAGE_KEY) ya NO está en la lista: abrir
//   la app una sola vez lo escribe el efecto de `usePersistentState`
//   en PlannerProvider, así que su mera existencia no prueba ningún
//   plan. Un plan real siempre trae PLAN_INPUT (se escribe al generar
//   y al restaurar), así que nada se pierde.
// - Días libres, cambios y carrito solo cuentan con CONTENIDO: sus
//   valores por defecto (`[]`, `{}`) también los escribe
//   `usePersistentState` en el primer montaje, antes de que el usuario
//   haya hecho nada. Un `[]` o un `{}` es «sin plan», no «con plan»:
//   en la [0043] esto se descartó como causa porque la puerta decide
//   en el primer render, antes de que corran los efectos; pero en una
//   RECARGA las claves ya existen desde la sesión anterior y la puerta
//   creía que había plan. Esa es la causa raíz de la línea 2.
export const PLAN_EXISTENCE_KEYS = [
  PLAN_INPUT_STORAGE_KEY,
  EAT_OUT_STORAGE_KEY,
  OVERRIDES_STORAGE_KEY,
  CART_STORAGE_KEY
] as const;

export type StorageReader = Pick<Storage, "getItem">;

/** ¿Hay que enseñar el onboarding? Solo en instalación nueva o a mitad del flujo. */
export function shouldShowOnboarding(storage: StorageReader): boolean {
  try {
    const seen = storage.getItem(ONBOARDING_STORAGE_KEY);
    if (seen === '"done"' || seen === '"skipped"' || seen === "done" || seen === "skipped") return false;
    // Un plan generado existe: el onboarding ya no tiene nada que
    // preguntar. Va antes del progreso: si el navegador se cerró entre
    // generar el plan y marcar «done», el plan elegido ya está guardado
    // y no se vuelve a preguntar.
    if (storage.getItem(PLAN_INPUT_STORAGE_KEY) !== null) return false;
    // Onboarding a mitad del flujo: el progreso guardado manda sobre
    // las claves de estado, que en el primer montaje ya llevan los
    // valores por defecto (`[]`, `{}`) escritos por `usePersistentState`.
    if (readOnboardingProgress(storage) !== null) return true;
    for (const key of [EAT_OUT_STORAGE_KEY, OVERRIDES_STORAGE_KEY, CART_STORAGE_KEY]) {
      if (hasMeaningfulPlanValue(storage.getItem(key))) return false;
    }
    return true;
  } catch {
    // Sin almacenamiento legible no se puede saber si hay plan: no se
    // bloquea la app con un onboarding que no se puede guardar.
    return false;
  }
}

/** Marca el onboarding como terminado o saltado (para no volver a enseñarlo). */
export function markOnboardingSeen(
  storage: Pick<Storage, "setItem">,
  value: "done" | "skipped"
): void {
  try {
    storage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Si no se puede guardar, el onboarding volverá a aparecer en la
    // próxima visita: molesto pero no rompe nada.
  }
}

/** ¿El valor guardado en una clave de estado es contenido real (no el valor por defecto vacío)? */
export function hasMeaningfulPlanValue(raw: string | null): boolean {
  if (raw === null) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Valor ilegible: por prudencia se trata como plan existente (no se
    // enseña el onboarding encima de un estado que no se entiende).
    return true;
  }
  if (parsed === null) return false;
  if (Array.isArray(parsed)) return parsed.length > 0;
  if (typeof parsed === "object") return Object.keys(parsed).length > 0;
  // Cualquier otro valor (cadena, número, booleano) es contenido real.
  return true;
}

// Clave propia del progreso a mitad del flujo [0044-L2]: paso actual y
// respuestas ya introducidas. Se escribe al montar el onboarding y en
// cada cambio, y se borra al terminar o saltar: una recarga a mitad del
// flujo reanuda en el mismo paso con los mismos datos.
export const ONBOARDING_PROGRESS_STORAGE_KEY = "alimentacion:onboarding-progress-v1";

export interface OnboardingProgress {
  step: number;
  form: OnboardingFormState;
}

/** Lee el progreso guardado a mitad del flujo, saneado; null si no hay o no es válido. */
export function readOnboardingProgress(storage: StorageReader): OnboardingProgress | null {
  try {
    const raw = storage.getItem(ONBOARDING_PROGRESS_STORAGE_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<OnboardingProgress>;
    if (parsed === null || typeof parsed !== "object") return null;
    const step = parsed.step;
    if (typeof step !== "number" || !Number.isInteger(step) || step < 0 || step > 2) return null;
    // Las respuestas se sanean campo a campo (ver sanitizeFormState):
    // un valor inválido vuelve a vacío o al valor por defecto en vez
    // de romper la reanudación. El progreso de la versión anterior
    // (3 respuestas: personas, modo, presupuesto) se lee como paso
    // guardado con el resto de campos vacíos.
    return { step, form: sanitizeFormState(parsed.form) };
  } catch {
    return null;
  }
}

/** Guarda el paso actual y las respuestas ya introducidas (al montar y en cada cambio). */
export function writeOnboardingProgress(
  storage: Pick<Storage, "setItem">,
  progress: OnboardingProgress
): void {
  try {
    storage.setItem(ONBOARDING_PROGRESS_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Si no se puede guardar, la recarga volverá al paso 1: molesto pero no rompe nada.
  }
}

/** Borra el progreso al terminar o saltar (para no volver a enseñarlo). */
export function clearOnboardingProgress(storage: Pick<Storage, "removeItem">): void {
  try {
    storage.removeItem(ONBOARDING_PROGRESS_STORAGE_KEY);
  } catch {
    // Si no se puede borrar, shouldShowOnboarding ya devuelve false por
    // «done»/«skipped» o por el plan generado.
  }
}

// [P2] Perfil del onboarding público: los 3 pasos recogen el perfil
// completo (datos personales, actividad, objetivo, dieta, tienda,
// personas y presupuesto) y el objetivo diario se calcula con
// Mifflin-St Jeor (ver src/lib/personalization.ts). El perfil se
// guarda en localStorage (clave propia); la base de datos llega con
// el login, otra pieza. Los 6 grupos del diseño
// (plan/onboarding-publico.md §5) se agrupan en 3 pantallas: 1) sobre
// ti (edad, sexo, peso, altura, actividad), 2) objetivo y cómo comes
// (objetivo, dieta, tienda, alergias), 3) tu plan (personas,
// presupuesto y resumen con el objetivo calculado).

// Clave del perfil guardado [P2]: el perfil completo del usuario.
// Se escribe al terminar el onboarding (o al editar el perfil desde
// «Configura tu plan») y se lee para enseñar el resumen en
// «Configura tu plan».
export const PROFILE_STORAGE_KEY = "alimentacion:profile-v1";

/** Valores de reserva para datos guardados corruptos (NO son datos
 * del usuario: solo evitan romper la lectura si el perfil guardado
 * es inválido; la UI empieza siempre con los campos vacíos). */
export const PROFILE_DEFAULTS: PersonalProfile = {
  age: 40,
  sex: "mujer",
  weightKg: 70,
  heightCm: 170,
  activity: "sedentario",
  goal: "mantener",
  people: 1,
  monthlyBudgetEur: 250,
  store: "mercadona",
  diet: "omnivora",
  allergies: []
};

/** Estado del formulario del onboarding (3 pasos). Los números sin
 * rellenar son "" (cadena vacía): la UI no inventa datos del usuario. */
export interface OnboardingFormState {
  age: number | "";
  sex: Sex | "";
  weightKg: number | "";
  heightCm: number | "";
  activity: ActivityLevel;
  goal: Goal;
  diet: DietChoice;
  store: StoreChain;
  allergies: string; // texto libre, separado por comas
  people: number;
  monthlyBudget: number;
}

export const ONBOARDING_FORM_DEFAULTS: OnboardingFormState = {
  age: "",
  sex: "",
  weightKg: "",
  heightCm: "",
  activity: "sedentario",
  goal: "mantener",
  diet: "omnivora",
  store: "mercadona",
  allergies: "",
  people: 1,
  monthlyBudget: 250
};

/** Sanea un estado de formulario guardado (progreso a mitad del
 * flujo): cada campo inválido vuelve a vacío o al valor por defecto. */
export function sanitizeFormState(raw: unknown): OnboardingFormState {
  const r = (raw !== null && typeof raw === "object" ? raw : {}) as Partial<OnboardingFormState>;
  const numOrEmpty = (value: unknown): number | "" =>
    typeof value === "number" && Number.isFinite(value) ? value : "";
  const inList = (value: unknown, list: readonly string[]): boolean =>
    typeof value === "string" && (list as readonly string[]).includes(value);
  return {
    age: numOrEmpty(r.age),
    sex: r.sex === "mujer" || r.sex === "hombre" || r.sex === "otro" ? r.sex : "",
    weightKg: numOrEmpty(r.weightKg),
    heightCm: numOrEmpty(r.heightCm),
    activity: inList(r.activity, Object.keys(ACTIVITY_FACTORS))
      ? (r.activity as ActivityLevel)
      : ONBOARDING_FORM_DEFAULTS.activity,
    goal: r.goal === "perder" || r.goal === "mantener" || r.goal === "ganar" ? r.goal : ONBOARDING_FORM_DEFAULTS.goal,
    diet: inList(r.diet, ["omnivora", "vegetariana", "vegana", "sin_gluten"])
      ? (r.diet as DietChoice)
      : ONBOARDING_FORM_DEFAULTS.diet,
    store: r.store === "mercadona" || r.store === "consum" ? r.store : ONBOARDING_FORM_DEFAULTS.store,
    allergies: typeof r.allergies === "string" ? r.allergies : "",
    people:
      typeof r.people === "number" && Number.isFinite(r.people)
        ? Math.min(8, Math.max(1, Math.floor(r.people)))
        : ONBOARDING_FORM_DEFAULTS.people,
    monthlyBudget:
      typeof r.monthlyBudget === "number" && Number.isFinite(r.monthlyBudget)
        ? Math.max(80, Math.round(r.monthlyBudget))
        : ONBOARDING_FORM_DEFAULTS.monthlyBudget
  };
}

/** Construye el perfil a partir del formulario; null si los datos
 * personales (paso 1) no están completos o no son válidos. */
export function formToProfile(form: OnboardingFormState): PersonalProfile | null {
  if (
    typeof form.age !== "number" ||
    form.sex === "" ||
    typeof form.weightKg !== "number" ||
    typeof form.heightCm !== "number"
  ) {
    return null;
  }
  const profile: PersonalProfile = {
    age: form.age,
    sex: form.sex,
    weightKg: form.weightKg,
    heightCm: form.heightCm,
    activity: form.activity,
    goal: form.goal,
    people: form.people,
    monthlyBudgetEur: form.monthlyBudget,
    store: form.store,
    diet: form.diet,
    allergies: form.allergies
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
  };
  return validateProfile(profile).length === 0 ? profile : null;
}

/** Errores del paso indicado (lista vacía = el paso es válido). */
export function formErrors(form: OnboardingFormState, step: 0 | 1 | 2): string[] {
  if (step === 0) {
    const errors: string[] = [];
    if (form.age === "" || form.age < 14 || form.age > 90) {
      errors.push("La edad debe estar entre 14 y 90 años.");
    } else if (form.age < 18) {
      errors.push("Menor de 18 años: el plan debe revisarlo un profesional de la salud.");
    }
    if (form.sex === "") errors.push("Elige una opción de sexo.");
    if (form.weightKg === "" || form.weightKg < 35 || form.weightKg > 250) {
      errors.push("El peso debe estar entre 35 y 250 kg.");
    }
    if (form.heightCm === "" || form.heightCm < 130 || form.heightCm > 220) {
      errors.push("La altura debe estar entre 130 y 220 cm.");
    }
    return errors;
  }
  if (step === 2) {
    const errors: string[] = [];
    if (!Number.isInteger(form.people) || form.people < 1 || form.people > 8) {
      errors.push("Las personas deben estar entre 1 y 8.");
    }
    if (typeof form.monthlyBudget !== "number" || form.monthlyBudget < 80 || form.monthlyBudget > 1000) {
      errors.push("El presupuesto debe estar entre 80 y 1000 € por persona y mes.");
    }
    return errors;
  }
  return [];
}

/** Construye la configuración del generador a partir del formulario
 * (perfil personalizado con el gancho customDailyTarget). Si el
 * formulario no es válido, devuelve el plan por defecto (Pasivo 2150,
 * sin objetivo personalizado): la UI no llama con un formulario
 * inválido (los pasos 1 y 3 validan antes de avanzar), esto es solo
 * una red de seguridad. */
export function buildOnboardingInput(form: OnboardingFormState): GeneratorInput {
  const profile = formToProfile(form);
  if (profile === null) {
    return {
      people: Math.min(8, Math.max(1, Math.floor(form.people) || 1)),
      days: 30,
      monthlyBudget: Math.max(80, Math.round(form.monthlyBudget) || 250),
      restrictions: { vegetarian: false, vegan: false, glutenFree: false, allergies: [] },
      preferences: ["mediterranea", "rapido"],
      lifestyle: "pasivo"
    };
  }
  return toGeneratorInput(profile);
}

/** Alternativa honesta fuera de rango [P2]: si el objetivo calculado
 * queda fuera del rango que el generador puede servir (~1900–3200
 * kcal en 30/30 días ±5 %), devuelve la configuración del modo
 * heredado más cercano (kcal fija, sin objetivo personalizado); si
 * está dentro, null (no hace falta alternativa). */
export function outOfRangeAlternative(form: OnboardingFormState): GeneratorInput | null {
  const profile = formToProfile(form);
  if (profile === null) return null;
  const { target } = personalize(profile);
  if (target.calories < GENERATOR_KCAL_RANGE.min || target.calories > GENERATOR_KCAL_RANGE.max) {
    return toGeneratorInputLegacy(profile);
  }
  return null;
}

/** Lee el perfil guardado, saneado; null si no hay o no es válido. */
export function readProfile(storage: StorageReader): PersonalProfile | null {
  try {
    const raw = storage.getItem(PROFILE_STORAGE_KEY);
    if (raw === null) return null;
    return sanitizeProfile(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

/** Guarda el perfil (al terminar el onboarding o al editarlo). */
export function writeProfile(storage: Pick<Storage, "setItem">, profile: PersonalProfile): void {
  try {
    storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Sin almacenamiento el plan ya se generó en memoria.
  }
}

/** Sanea un perfil guardado: los datos personales deben ser válidos
 * (si no, null: no se inventa un perfil); el resto de campos vuelve
 * al valor de reserva si es inválido. */
export function sanitizeProfile(raw: unknown): PersonalProfile | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<PersonalProfile>;
  if (typeof r.age !== "number" || !Number.isFinite(r.age) || r.age < 14 || r.age > 90) return null;
  if (r.sex !== "mujer" && r.sex !== "hombre" && r.sex !== "otro") return null;
  if (typeof r.weightKg !== "number" || !Number.isFinite(r.weightKg) || r.weightKg < 35 || r.weightKg > 250) return null;
  if (typeof r.heightCm !== "number" || !Number.isFinite(r.heightCm) || r.heightCm < 130 || r.heightCm > 220) return null;
  const profile: PersonalProfile = {
    age: Math.floor(r.age),
    sex: r.sex,
    weightKg: r.weightKg,
    heightCm: r.heightCm,
    activity:
      typeof r.activity === "string" && r.activity in ACTIVITY_FACTORS
        ? (r.activity as ActivityLevel)
        : PROFILE_DEFAULTS.activity,
    goal: r.goal === "perder" || r.goal === "mantener" || r.goal === "ganar" ? r.goal : PROFILE_DEFAULTS.goal,
    people:
      typeof r.people === "number" && Number.isFinite(r.people)
        ? Math.min(8, Math.max(1, Math.floor(r.people)))
        : PROFILE_DEFAULTS.people,
    monthlyBudgetEur:
      typeof r.monthlyBudgetEur === "number" && Number.isFinite(r.monthlyBudgetEur)
        ? Math.max(80, Math.round(r.monthlyBudgetEur))
        : PROFILE_DEFAULTS.monthlyBudgetEur,
    store: r.store === "mercadona" || r.store === "consum" ? r.store : PROFILE_DEFAULTS.store,
    diet:
      r.diet === "omnivora" || r.diet === "vegetariana" || r.diet === "vegana" || r.diet === "sin_gluten"
        ? r.diet
        : PROFILE_DEFAULTS.diet,
    allergies: Array.isArray(r.allergies)
      ? r.allergies.filter((a): a is string => typeof a === "string").map((a) => a.trim()).filter(Boolean)
      : []
  };
  return validateProfile(profile).length === 0 ? profile : null;
}

/** Convierte un perfil guardado en estado de formulario (para editar
 * el perfil desde «Configura tu plan», pre-rellenado). */
export function profileToForm(profile: PersonalProfile): OnboardingFormState {
  return {
    age: profile.age,
    sex: profile.sex,
    weightKg: profile.weightKg,
    heightCm: profile.heightCm,
    activity: profile.activity,
    goal: profile.goal,
    diet: profile.diet,
    store: profile.store,
    allergies: profile.allergies.join(", "),
    people: profile.people,
    monthlyBudget: profile.monthlyBudgetEur
  };
}
