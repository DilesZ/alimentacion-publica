// Personalización del objetivo diario — app pública [onboarding-publico].
//
// Módulo PURO (sin UI, sin auth, sin localStorage, sin red): a partir de
// los datos de una persona calcula su objetivo diario de energía y macros
// y lo traduce a la configuración que entiende el generador actual
// (GeneratorInput). La UI del onboarding (pendiente) solo recoge los
// campos, valida con validateProfile y llama a personalize().
//
// FÓRMULA — Mifflin-St Jeor (Mifflin et al., Am J Clin Nutr 1990;
// es la ecuación de TMB que la Academy of Nutrition and Dietetics /
// AND Evidence Analysis Library da como la más precisa en adultos sin
// obesidad extrema, y la que usan la mayoría de calculadoras públicas):
//   hombre: TMB = 10·peso(kg) + 6,25·altura(cm) − 5·edad(años) + 5
//   mujer:  TMB = 10·peso(kg) + 6,25·altura(cm) − 5·edad(años) − 161
//   sexo "otro": punto medio de ambas fórmulas (no hay ecuación
//   validada para personas no binarias; se documenta y se muestra).
//   GET (gasto total) = TMB × factor de actividad:
//     sedentario 1,20 · ligero 1,375 · moderado 1,55 · activo 1,725 ·
//     muy activo 1,90  (factores clásicos de Harris-Benedict / OMS,
//     los mismos que usan las calculadoras de referencia).
//   Ajuste de objetivo: perder −500 kcal/día (≈0,5 kg/semana),
//   mantener ±0, ganar +300 kcal/día. El déficit nunca baja del suelo
//   de seguridad (1200 kcal mujer / 1500 kcal hombre; 1350 "otro") y
//   nunca supera el 25 % del GET: fuera de ahí se recorta y se avisa
//   (warnings), no se inventa un objetivo agresivo.
//
// PROTEÍNA — por kg de peso corporal (no por % de kcal, para que no se
// hunda al bajar kcal): perder 1,6 g/kg (preservar músculo en déficit),
// mantener 1,2 g/kg, ganar 1,4 g/kg. Rango coherente con ISSN
// (1,4–2,0 g/kg en déficit / activos) y con EFSA (PRI 0,83 g/kg como
// mínimo poblacional, muy por debajo de lo que aquí se usa).
// GRASA — 30 % de la energía (el plan actual anda en 29–30 %:
// pasivo 72 g = 30,1 %). HIDRATOS — el resto de la energía.
// La fibra (30 g) y los micronutrientes se heredan de
// defaultDailyTarget(), exactamente como hace lifestyleDailyTarget()
// con los 4 modos actuales.
//
// RELACIÓN CON LOS 4 MODOS ACTUALES (pasivo 2150 / poco_activo 2380 /
// activo 2690 / muy_activo 3070):
// - Los modos NO desaparecen: pasan a ser ATAJOS de actividad. Elegir
//   "Pasivo" en el onboarding es elegir factor 1,20; la kcal ya no es
//   fija, es TMB×1,20. El mapa es: pasivo→sedentario, poco_activo→
//   ligero, activo→moderado, muy_activo→activo (1,725). El factor 1,90
//   ("muy activo" de las calculadoras) no tiene modo heredado: un
//   usuario con GET >3070 cae en "muy_activo" como sesgo de recetas y
//   con objetivo personalizado por encima (ver límites medidos).
// - El plan por defecto de David (Pasivo 2150) se reproduce EXACTO por
//   dos vías: (a) el modo "pasivo" sin personalizar sigue dando
//   lifestyleDailyTarget("pasivo") = 2150/95/280/72; (b) el perfil de
//   referencia de David (hombre, 40 años, 87 kg, 180 cm, sedentario,
//   mantener) da por fórmula 2160 kcal — a 0,5 % de 2150, dentro de la
//   banda ±5 % del generador. Los datos antropométricos reales de David
//   NO constan en ningún registro: el perfil de referencia es un
//   supuesto de trabajo a confirmar con él, no un dato suyo.
// - El generador SOLO entiende objetivos por modo (ver
//   generateMonthlyPlan). Para que acepte un objetivo personalizado,
//   esta pieza añade el gancho mínimo y retrocompatible
//   `GeneratorInput.customDailyTarget` (opcional; sin él todo sigue
//   igual) + su saneado en backup.ts. El `lifestyle` se conserva y
//   sigue mandando en el sesgo de recetas (sortRecipesByLifestyle) y
//   en el filtro `recipe.lifestyles`: se fija al modo más cercano al
//   objetivo calculado (nearestLifestyleMode). Sin el gancho, el
//   fallback es el modo más cercano con su kcal fija
//   (toGeneratorInputLegacy).
// - LÍMITE MEDIDO del generador actual (ver test/personalization-
//   measure.test.ts): el catálogo cubre días de ~1400 a ~3200 kcal
//   en 30/30 días ±5 % ([P6] recetas ligeras; antes el suelo era
//   1900). Objetivos fuera de ese rango NO se cumplen en 30/30 días
//   ±5 %; la UI debe avisar y ofrecer el modo más cercano en vez de
//   prometer un plan que el generador no puede servir.
import { defaultDailyTarget } from "./nutrition";
import type { GeneratorInput, LifestyleMode, NutrientSet } from "../types";

export type Sex = "mujer" | "hombre" | "otro";

export type ActivityLevel = "sedentario" | "ligero" | "moderado" | "activo" | "muy_activo";

export type Goal = "perder" | "mantener" | "ganar";

export type StoreChain = "mercadona" | "consum";

export type DietChoice = "omnivora" | "vegetariana" | "vegana" | "sin_gluten";

/** Datos que recoge el onboarding público (pasos 1–4; ver plan/onboarding-publico.md). */
export interface PersonalProfile {
  age: number; // años
  sex: Sex;
  weightKg: number;
  heightCm: number;
  activity: ActivityLevel;
  goal: Goal;
  people: number;
  monthlyBudgetEur: number;
  store: StoreChain;
  diet: DietChoice;
  allergies: string[];
}

/** Objetivo diario calculado (por persona). */
export interface PersonalTarget {
  calories: number; // kcal/día, redondeadas a múltiplos de 10
  proteinG: number;
  carbsG: number;
  fatG: number;
  bmr: number; // TMB (kcal/día)
  tdee: number; // GET = TMB × factor (kcal/día, antes del ajuste)
  goalAdjustmentKcal: number; // −500 / 0 / +300
  activityFactor: number;
  nearestMode: LifestyleMode; // modo heredado más cercano (sesgo de recetas)
  warnings: string[]; // avisos de seguridad / de cobertura del generador
}

export interface PersonalizationResult {
  target: PersonalTarget;
  /** NutrientSet listo para GeneratorInput.customDailyTarget. */
  dailyTarget: NutrientSet;
}

export const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentario: 1.2,
  ligero: 1.375,
  moderado: 1.55,
  activo: 1.725,
  muy_activo: 1.9
};

/** Modo heredado que corresponde a cada nivel de actividad (atajo). */
export const ACTIVITY_TO_MODE: Record<ActivityLevel, LifestyleMode> = {
  sedentario: "pasivo",
  ligero: "poco_activo",
  moderado: "activo",
  activo: "muy_activo",
  muy_activo: "muy_activo"
};

export const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentario: "Sedentario",
  ligero: "Ligero",
  moderado: "Moderado",
  activo: "Activo",
  muy_activo: "Muy activo"
};

export const GOAL_LABELS: Record<Goal, string> = {
  perder: "Perder peso",
  mantener: "Mantener el peso",
  ganar: "Ganar peso"
};

export const DIET_LABELS: Record<DietChoice, string> = {
  omnivora: "Omnívora",
  vegetariana: "Vegetariana",
  vegana: "Vegana",
  sin_gluten: "Sin gluten"
};

export const SEX_LABELS: Record<Sex, string> = {
  mujer: "Mujer",
  hombre: "Hombre",
  otro: "Otro"
};

export const GOAL_ADJUSTMENT_KCAL: Record<Goal, number> = {
  perder: -500,
  mantener: 0,
  ganar: 300
};

/** Proteína (g/kg de peso) según objetivo. */
export const PROTEIN_PER_KG: Record<Goal, number> = {
  perder: 1.6,
  mantener: 1.2,
  ganar: 1.4
};

/** Suelo de seguridad de energía (kcal/día): nunca se prescribe menos. */
export const MIN_SAFE_KCAL: Record<Sex, number> = {
  mujer: 1200,
  hombre: 1500,
  otro: 1350
};

/** Kcal fijas de los 4 modos heredados (ver lifestyleDailyTarget). */
export const LEGACY_MODE_KCAL: Record<LifestyleMode, number> = {
  pasivo: 2150,
  poco_activo: 2380,
  activo: 2690,
  muy_activo: 3070
};

/** Rango de kcal/día que el generador puede servir en 30/30 días ±5 %.
 *  Techo medido el 2026-12-10: 3100 → 30/30, 3200 → 30/30; por
 *  encima, 3330 → 25/30 y coste por encima de 250 €.
 *  Suelo medido el 2026-12-11 [P6] con las recetas ligeras: 1400,
 *  1500, 1600, 1700 y 1800 → 30/30 en omnívora, vegetariana, vegana
 *  y sin gluten. Por debajo ya no hay acantilado pero tampoco
 *  30/30: 1370 → 30/30 omnívora, 1350 → 29/30, 1300 → 29/30
 *  (media 100,7 %), 1250 → 25/30, 1200 → 0/30 (media 1299 kcal,
 *  +8,2 %: el día más ligero con boosters ronda 1263 kcal). El
 *  suelo se declara en 1400, lo demostrado en todas las dietas. */
export const GENERATOR_KCAL_RANGE = { min: 1400, max: 3200 } as const;

/** TMB de Mifflin-St Jeor (kcal/día). "otro" = punto medio de ambas fórmulas. */
export function bmrMifflinStJeor(sex: Sex, age: number, weightKg: number, heightCm: number): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  if (sex === "hombre") return base + 5;
  if (sex === "mujer") return base - 161;
  return base - 78; // punto medio de +5 y −161
}

/** Modo heredado más cercano a unas kcal (para el sesgo de recetas y el fallback sin gancho). */
export function nearestLifestyleMode(calories: number): LifestyleMode {
  const modes = (Object.keys(LEGACY_MODE_KCAL) as LifestyleMode[]).sort(
    (a, b) => Math.abs(LEGACY_MODE_KCAL[a] - calories) - Math.abs(LEGACY_MODE_KCAL[b] - calories)
  );
  return modes[0];
}

const round10 = (value: number): number => Math.round(value / 10) * 10;

/** Calcula el objetivo diario personalizado a partir de un perfil ya validado. */
export function personalize(profile: PersonalProfile): PersonalizationResult {
  const bmr = bmrMifflinStJeor(profile.sex, profile.age, profile.weightKg, profile.heightCm);
  const activityFactor = ACTIVITY_FACTORS[profile.activity];
  const tdee = bmr * activityFactor;
  const goalAdjustmentKcal = GOAL_ADJUSTMENT_KCAL[profile.goal];
  const warnings: string[] = [];

  let calories = tdee + goalAdjustmentKcal;
  // El déficit no supera el 25 % del GET ni baja del suelo de seguridad.
  if (profile.goal === "perder") {
    const maxDeficit = 0.25 * tdee;
    if (-goalAdjustmentKcal > maxDeficit) {
      calories = tdee - maxDeficit;
      warnings.push("Déficit recortado al 25 % del gasto total: una bajada mayor no es segura sin supervisión.");
    }
    const floor = MIN_SAFE_KCAL[profile.sex];
    if (calories < floor) {
      calories = floor;
      warnings.push(`Objetivo subido al suelo de seguridad (${floor} kcal/día).`);
    }
    if (calories < bmr) {
      warnings.push("El objetivo queda por debajo de la TMB: déficit agresivo; conviene supervisión profesional.");
    }
  }
  if (profile.goal === "ganar" && calories > tdee * 1.2) {
    calories = tdee * 1.2;
    warnings.push("Superávit recortado al 20 % del gasto total.");
  }
  calories = round10(calories);

  const proteinG = Math.round(PROTEIN_PER_KG[profile.goal] * profile.weightKg);
  const fatG = Math.round((0.3 * calories) / 9);
  const carbsG = Math.max(0, Math.round((calories - proteinG * 4 - fatG * 9) / 4));

  const nearestMode = nearestLifestyleMode(calories);
  if (calories < GENERATOR_KCAL_RANGE.min || calories > GENERATOR_KCAL_RANGE.max) {
    warnings.push(
      `El generador actual sirve días de ~${GENERATOR_KCAL_RANGE.min} a ~${GENERATOR_KCAL_RANGE.max} kcal: ` +
        `con ${calories} kcal el plan quedará fuera de la banda ±5 % en parte del mes. ` +
        `Se ofrece el modo ${nearestMode} (${LEGACY_MODE_KCAL[nearestMode]} kcal) como alternativa.`
    );
  }

  const target: PersonalTarget = {
    calories,
    proteinG,
    carbsG,
    fatG,
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    goalAdjustmentKcal,
    activityFactor,
    nearestMode,
    warnings
  };
  const dailyTarget: NutrientSet = {
    ...defaultDailyTarget(),
    calories,
    protein: proteinG,
    carbs: carbsG,
    fat: fatG
  };
  return { target, dailyTarget };
}

/** Errores de validación por campo (lista vacía = perfil válido). */
export function validateProfile(profile: PersonalProfile): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(profile.age) || profile.age < 14 || profile.age > 90) {
    errors.push("La edad debe estar entre 14 y 90 años.");
  }
  if (profile.age < 18) {
    errors.push("Menor de 18 años: el plan debe revisarlo un profesional de la salud.");
  }
  if (!Number.isFinite(profile.weightKg) || profile.weightKg < 35 || profile.weightKg > 250) {
    errors.push("El peso debe estar entre 35 y 250 kg.");
  }
  if (!Number.isFinite(profile.heightCm) || profile.heightCm < 130 || profile.heightCm > 220) {
    errors.push("La altura debe estar entre 130 y 220 cm.");
  }
  if (!(profile.activity in ACTIVITY_FACTORS)) errors.push("Actividad no válida.");
  if (!(profile.goal in GOAL_ADJUSTMENT_KCAL)) errors.push("Objetivo no válido.");
  if (!Number.isInteger(profile.people) || profile.people < 1 || profile.people > 8) {
    errors.push("Las personas deben estar entre 1 y 8.");
  }
  if (!Number.isFinite(profile.monthlyBudgetEur) || profile.monthlyBudgetEur < 80 || profile.monthlyBudgetEur > 1000) {
    errors.push("El presupuesto debe estar entre 80 y 1000 € por persona y mes.");
  }
  if (profile.store !== "mercadona" && profile.store !== "consum") errors.push("Tienda no válida.");
  return errors;
}

/** Restricciones del generador a partir de la dieta elegida. */
export function dietToRestrictions(diet: DietChoice): { vegetarian: boolean; vegan: boolean; glutenFree: boolean } {
  return {
    vegetarian: diet === "vegetariana",
    vegan: diet === "vegana",
    glutenFree: diet === "sin_gluten"
  };
}

/**
 * Traduce un perfil personalizado a GeneratorInput (CON el gancho
 * customDailyTarget): el generador usa el objetivo calculado y el modo
 * más cercano solo para el sesgo de recetas. Las preferencias se
 * conservan (mediterránea/rápido, como el plan por defecto).
 */
export function toGeneratorInput(profile: PersonalProfile, days: 30 | 31 = 30): GeneratorInput {
  const { target, dailyTarget } = personalize(profile);
  return {
    people: profile.people,
    days,
    monthlyBudget: profile.monthlyBudgetEur,
    restrictions: { ...dietToRestrictions(profile.diet), allergies: [...profile.allergies] },
    preferences: ["mediterranea", "rapido"],
    lifestyle: target.nearestMode,
    customDailyTarget: {
      calories: dailyTarget.calories,
      protein: dailyTarget.protein,
      carbs: dailyTarget.carbs,
      fat: dailyTarget.fat
    }
  };
}

/**
 * Fallback SIN gancho (generador sin tocar): el modo heredado más
 * cercano con su kcal fija. Sirve para medir lo que la app actual ya
 * puede hacer hoy con un usuario personalizado, sin cambiar nada.
 */
export function toGeneratorInputLegacy(profile: PersonalProfile, days: 30 | 31 = 30): GeneratorInput {
  const { target } = personalize(profile);
  return {
    people: profile.people,
    days,
    monthlyBudget: profile.monthlyBudgetEur,
    restrictions: { ...dietToRestrictions(profile.diet), allergies: [...profile.allergies] },
    preferences: ["mediterranea", "rapido"],
    lifestyle: target.nearestMode
  };
}

/**
 * Perfil de referencia de David (SUPUESTO DE TRABAJO, no dato real:
 * su edad/peso/altura no constan en ningún registro). Hombre, 40 años,
 * 87 kg, 180 cm, sedentario, mantener → TMB 1800, GET 2160 kcal.
 * Sirve para comprobar que la fórmula reproduce el plan por defecto
 * (Pasivo 2150) dentro de la banda ±5 %: 2160 está a +0,5 %.
 */
export const DAVID_REFERENCE_PROFILE: PersonalProfile = {
  age: 40,
  sex: "hombre",
  weightKg: 87,
  heightCm: 180,
  activity: "sedentario",
  goal: "mantener",
  people: 1,
  monthlyBudgetEur: 250,
  store: "mercadona",
  diet: "omnivora",
  allergies: []
};
