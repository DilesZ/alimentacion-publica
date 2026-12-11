// Tests del módulo de personalización (onboarding público).
// Lógica pura: Mifflin-St Jeor, reparto de macros, validación y
// traducción a GeneratorInput (con y sin el gancho customDailyTarget).
import assert from "node:assert/strict";
import test from "node:test";
import {
  ACTIVITY_FACTORS,
  bmrMifflinStJeor,
  DAVID_REFERENCE_PROFILE,
  dietToRestrictions,
  nearestLifestyleMode,
  personalize,
  toGeneratorInput,
  toGeneratorInputLegacy,
  validateProfile,
  type PersonalProfile
} from "../src/lib/personalization";
import { lifestyleDailyTarget } from "../src/lib/nutrition";

const baseProfile = (overrides: Partial<PersonalProfile> = {}): PersonalProfile => ({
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
  allergies: [],
  ...overrides
});

test("Mifflin-St Jeor: valores conocidos a mano", () => {
  // Hombre 40 años, 87 kg, 180 cm: 870 + 1125 − 200 + 5 = 1800.
  assert.equal(bmrMifflinStJeor("hombre", 40, 87, 180), 1800);
  // Mujer 32 años, 62 kg, 165 cm: 620 + 1031,25 − 160 − 161 = 1330,25.
  assert.equal(bmrMifflinStJeor("mujer", 32, 62, 165), 1330.25);
  // "otro" es el punto medio de ambas fórmulas.
  assert.equal(
    bmrMifflinStJeor("otro", 40, 87, 180),
    (bmrMifflinStJeor("hombre", 40, 87, 180) + bmrMifflinStJeor("mujer", 40, 87, 180)) / 2
  );
});

test("factores de actividad Mifflin/Harris-Benedict clásicos", () => {
  assert.deepEqual(ACTIVITY_FACTORS, {
    sedentario: 1.2,
    ligero: 1.375,
    moderado: 1.55,
    activo: 1.725,
    muy_activo: 1.9
  });
});

test("perfil de referencia de David: 2160 kcal, a 0,5 % de Pasivo 2150", () => {
  const { target, dailyTarget } = personalize(DAVID_REFERENCE_PROFILE);
  assert.equal(target.bmr, 1800);
  assert.equal(target.tdee, 2160);
  assert.equal(target.calories, 2160);
  assert.equal(target.goalAdjustmentKcal, 0);
  assert.equal(target.nearestMode, "pasivo");
  assert.deepEqual(target.warnings, []);
  // Macros coherentes con el generador: grasa 30 % de la energía,
  // proteína 1,2 g/kg, hidratos el resto; la suma 4/4/9 = kcal.
  assert.equal(target.proteinG, 104);
  assert.equal(target.fatG, 72);
  assert.equal(target.carbsG, 274);
  assert.equal(target.proteinG * 4 + target.carbsG * 4 + target.fatG * 9, 2160);
  assert.equal(dailyTarget.calories, 2160);
  assert.equal(dailyTarget.fiber, 30); // micros/fibra heredados
  assert.equal(dailyTarget.vitaminD, 15);
  // El modo pasivo sin personalizar sigue dando exactamente 2150.
  assert.equal(lifestyleDailyTarget("pasivo").calories, 2150);
  assert.ok(Math.abs(2160 - 2150) / 2150 < 0.05);
});

test("perder: −500 kcal con suelo de seguridad y aviso bajo TMB", () => {
  const { target } = personalize(baseProfile({ goal: "perder" }));
  assert.equal(target.tdee, 2160);
  assert.equal(target.calories, 1660);
  assert.equal(target.proteinG, 139); // 1,6 g/kg
  assert.ok(target.warnings.some((w) => w.includes("por debajo de la TMB")));
  // Suelo: mujer pequeña con déficit grande no baja de 1200.
  const low = personalize(
    baseProfile({ sex: "mujer", age: 60, weightKg: 55, heightCm: 155, activity: "sedentario", goal: "perder" })
  );
  // TMB 1057,75 → GET 1269,3 → −500 = 769 → suelo 1200.
  assert.equal(low.target.calories, 1200);
  assert.ok(low.target.warnings.some((w) => w.includes("suelo de seguridad")));
});

test("ganar: +300 kcal; proteína 1,4 g/kg", () => {
  const { target } = personalize(baseProfile({ goal: "ganar", activity: "moderado" }));
  assert.equal(target.tdee, 2790);
  assert.equal(target.calories, 3090);
  assert.equal(target.proteinG, 122);
});

test("nearestLifestyleMode: el modo heredado más cercano en kcal", () => {
  assert.equal(nearestLifestyleMode(2160), "pasivo");
  assert.equal(nearestLifestyleMode(2400), "poco_activo");
  assert.equal(nearestLifestyleMode(2700), "activo");
  assert.equal(nearestLifestyleMode(3100), "muy_activo");
  assert.equal(nearestLifestyleMode(1330), "pasivo");
});

test("validateProfile: rangos y menores de edad", () => {
  assert.deepEqual(validateProfile(baseProfile()), []);
  const errors = validateProfile(baseProfile({ age: 12, weightKg: 20, heightCm: 100, people: 0, monthlyBudgetEur: 10 }));
  assert.ok(errors.length >= 5);
  assert.ok(validateProfile(baseProfile({ age: 16 })).some((e) => e.includes("Menor de 18")));
  assert.ok(validateProfile(baseProfile({ monthlyBudgetEur: 79 })).length > 0);
  assert.ok(validateProfile(baseProfile({ monthlyBudgetEur: 1001 })).length > 0);
});

test("dietToRestrictions: dieta → restricciones del generador", () => {
  assert.deepEqual(dietToRestrictions("omnivora"), { vegetarian: false, vegan: false, glutenFree: false });
  assert.deepEqual(dietToRestrictions("vegetariana"), { vegetarian: true, vegan: false, glutenFree: false });
  assert.deepEqual(dietToRestrictions("vegana"), { vegetarian: false, vegan: true, glutenFree: false });
  assert.deepEqual(dietToRestrictions("sin_gluten"), { vegetarian: false, vegan: false, glutenFree: true });
});

test("toGeneratorInput: objetivo personalizado + modo más cercano como sesgo", () => {
  const input = toGeneratorInput(DAVID_REFERENCE_PROFILE);
  assert.equal(input.lifestyle, "pasivo");
  assert.deepEqual(input.customDailyTarget, { calories: 2160, protein: 104, carbs: 274, fat: 72 });
  assert.equal(input.days, 30);
  assert.equal(input.monthlyBudget, 250);
  const vegan = toGeneratorInput(baseProfile({ diet: "vegana", allergies: ["frutos_secos"] }));
  assert.equal(vegan.restrictions.vegan, true);
  assert.deepEqual(vegan.restrictions.allergies, ["frutos_secos"]);
});

test("toGeneratorInputLegacy: sin gancho, solo el modo más cercano", () => {
  const input = toGeneratorInputLegacy(DAVID_REFERENCE_PROFILE);
  assert.equal(input.lifestyle, "pasivo");
  assert.equal(input.customDailyTarget, undefined);
  // Una mujer que pierde peso cae en pasivo (2150 fijas) aunque su
  // objetivo real sea 1330: el fallback NO sirve para perder peso.
  const lose = toGeneratorInputLegacy(
    baseProfile({ sex: "mujer", age: 32, weightKg: 62, heightCm: 165, activity: "ligero", goal: "perder" })
  );
  assert.equal(lose.lifestyle, "pasivo");
  assert.equal(lifestyleDailyTarget(lose.lifestyle).calories, 2150);
});
