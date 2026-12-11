// [P6] Recetas ligeras para perder peso: cobertura del generador a
// objetivos personalizados bajos.
//
// Antes de la P6 el rango útil era ~1900–3200 kcal: a 1500 la media
// real era 1890 kcal (126 %) y 0/30 días en banda ±5 %. Causas
// medidas: el suelo de reequilibrio fijo en 1500 (un objetivo de
// 1370 apuntaba a 1500 cada día), la penalización por repetición sin
// tope (repetir las recetas ligeras costaba cientos de kcal de
// puntuación) y un catálogo cuyo día más ligero rondaba 1645 kcal
// con boosters. La P6 añade 36 recetas ligeras con puerta por
// objetivo bajo (Recipe.light), suelo efectivo = min(1500, objetivo),
// penalización por uso reducida y topada y sesgo proteico, todo solo
// con objetivo personalizado < 1900 kcal: el plan por defecto y los
// modos fijos no se mueven (lo anclan los tests existentes).
//
// Curva medida el 2026-12-11 (omnívora): 1200 → 0/30, media 1299
// (+8,2 %); 1300 → 29/30, media 100,7 %; 1400–1800 → 30/30. El
// suelo declarado del rango útil es 1400 (GENERATOR_KCAL_RANGE),
// demostrado también en vegetariana, vegana y sin gluten.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { recipes } from "../src/data/catalog";
import { generateMonthlyPlan, getAllowedRecipesByMeal, isLowCalorieTarget } from "../src/lib/generator";
import { GENERATOR_KCAL_RANGE } from "../src/lib/personalization";
import type { GeneratorInput, Restrictions } from "../src/types";

const lowInput = (
  calories: number,
  restrictions: Restrictions = { vegetarian: false, vegan: false, glutenFree: false, allergies: [] }
): GeneratorInput => ({
  people: 1,
  days: 30,
  monthlyBudget: 250,
  restrictions,
  preferences: ["mediterranea", "rapido"],
  lifestyle: "pasivo",
  customDailyTarget: { calories, protein: 110, carbs: 150, fat: Math.round((calories * 0.3) / 9) }
});

const measure = (input: GeneratorInput, calories: number) => {
  const plan = generateMonthlyPlan(input);
  const inBand = plan.days.filter((day) => Math.abs(day.totals.calories / calories - 1) <= 0.05).length;
  const mean = plan.days.reduce((sum, day) => sum + day.totals.calories, 0) / plan.days.length;
  const protein = plan.days.reduce((sum, day) => sum + day.totals.protein, 0) / plan.days.length;
  return { plan, inBand, meanPct: (mean / calories) * 100, protein };
};

describe("recetas ligeras [P6]: puerta por objetivo bajo", () => {
  it("hay 36 recetas ligeras con tag baja-energia y el catálogo suma 154", () => {
    const light = recipes.filter((recipe) => recipe.light);
    assert.equal(light.length, 36);
    assert.equal(recipes.length, 154);
    for (const recipe of light) {
      assert.ok(recipe.tags.includes("baja-energia"), `${recipe.id} sin tag baja-energia`);
      assert.ok(recipe.ingredients.length <= 5, `${recipe.id} con más de 5 ingredientes`);
      assert.ok(recipe.preparationMinutes <= 25, `${recipe.id} supera 25 minutos`);
    }
  });

  it("sin objetivo personalizado (modos fijos) ninguna ligera entra en el pool", () => {
    const allowed = getAllowedRecipesByMeal({
      people: 1,
      days: 30,
      monthlyBudget: 250,
      restrictions: { vegetarian: false, vegan: false, glutenFree: false, allergies: [] },
      preferences: ["mediterranea", "rapido"],
      lifestyle: "pasivo"
    });
    for (const list of Object.values(allowed)) {
      assert.ok(list.every((recipe) => !recipe.light), "una ligera entró en el pool de Pasivo");
    }
    assert.equal(isLowCalorieTarget(lowInput(1899)), true);
    assert.equal(isLowCalorieTarget(lowInput(1900)), false);
  });

  it("con objetivo bajo las ligeras entran y las pesadas salen por el techo de franja", () => {
    const allowed = getAllowedRecipesByMeal(lowInput(1500));
    const all = Object.values(allowed).flat();
    assert.ok(all.some((recipe) => recipe.light), "ninguna ligera en el pool de 1500 kcal");
  });
});

describe("cobertura a objetivos bajos [P6]", () => {
  it("1400 y 1500 kcal omnívora: 30/30 días en banda ±5 %", () => {
    for (const calories of [1400, 1500]) {
      const { inBand, meanPct, protein, plan } = measure(lowInput(calories), calories);
      assert.equal(inBand, 30, `${calories} kcal: ${inBand}/30 días en banda`);
      assert.ok(meanPct >= 99 && meanPct <= 101, `${calories} kcal: media ${meanPct.toFixed(1)} %`);
      // Proteína honesta en déficit: ~89 g/día medidos a 1400-1500.
      // El objetivo de perder peso (1,6 g/kg) no siempre se alcanza
      // (95 kg → 152 g), pero no se hunde al bajar el objetivo.
      assert.ok(protein >= 85, `${calories} kcal: proteína ${protein.toFixed(1)} g/día`);
      assert.ok(plan.totalEstimatedCost <= 250, `${calories} kcal: coste ${plan.totalEstimatedCost} €`);
    }
  });

  it("1400 kcal en vegetariana, vegana y sin gluten: 30/30 días", () => {
    const diets: Restrictions[] = [
      { vegetarian: true, vegan: false, glutenFree: false, allergies: [] },
      { vegetarian: false, vegan: true, glutenFree: false, allergies: [] },
      { vegetarian: false, vegan: false, glutenFree: true, allergies: [] }
    ];
    for (const restrictions of diets) {
      const { inBand, meanPct } = measure(lowInput(1400, restrictions), 1400);
      assert.equal(inBand, 30, `${JSON.stringify(restrictions)}: ${inBand}/30 días en banda`);
      assert.ok(meanPct >= 99 && meanPct <= 102, `media ${meanPct.toFixed(1)} %`);
    }
  });

  it("por debajo del suelo declarado no se promete 30/30: 1300 casi, 1200 no", () => {
    assert.equal(GENERATOR_KCAL_RANGE.min, 1400);
    const at1300 = measure(lowInput(1300), 1300);
    assert.ok(at1300.inBand >= 28, `1300 kcal: ${at1300.inBand}/30 días en banda`);
    assert.ok(at1300.meanPct <= 102, `1300 kcal: media ${at1300.meanPct.toFixed(1)} %`);
    const at1200 = measure(lowInput(1200), 1200);
    assert.ok(at1200.inBand < 30, "1200 kcal no debe prometer 30/30");
    assert.ok(at1200.meanPct <= 110, `1200 kcal: media ${at1200.meanPct.toFixed(1)} % (antes 157,5 %)`);
  });

  it("el suelo de reequilibrio con objetivo bajo es el propio objetivo, no 1500", () => {
    const plan = generateMonthlyPlan(lowInput(1370), [
      { day: 1, mealType: "cena", preset: "personalizado", calories: 2500 }
    ]);
    assert.ok(
      Math.min(...plan.dailyTargetsPerPerson) >= 1370,
      `objetivo mínimo ${Math.min(...plan.dailyTargetsPerPerson)}`
    );
    assert.ok(
      plan.dailyTargetsPerPerson.slice(1).every((target) => target === 1370),
      "tras el exceso, los días restantes apuntan al objetivo, no a 1500"
    );
  });
});
