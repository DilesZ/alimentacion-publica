// Sondas de frontera: ¿a partir de qué kcal el generador deja de cumplir 30/30 ±5 %?
import { generateMonthlyPlan } from "../src/lib/generator";
import type { GeneratorInput } from "../src/types";

const base = (calories: number, lifestyle: "pasivo" | "muy_activo"): GeneratorInput => ({
  people: 1,
  days: 30,
  monthlyBudget: 250,
  restrictions: { vegetarian: false, vegan: false, glutenFree: false, allergies: [] },
  preferences: ["mediterranea", "rapido"],
  lifestyle,
  customDailyTarget: { calories, protein: Math.round(calories * 0.18 / 4), carbs: Math.round(calories * 0.52 / 4), fat: Math.round(calories * 0.3 / 9) }
});

// [P2] Se añaden 1800 y 3300 para acotar el rango por ambos lados
// (por debajo de 1900 hay acantilado; por encima de 3200 cae a 25/30
// y se pasa de presupuesto en el perfil de ganar 3330).
for (const kcal of [1800, 1900, 2000, 3100, 3200, 3300]) {
  const t0 = Date.now();
  const plan = generateMonthlyPlan(base(kcal, kcal <= 2000 ? "pasivo" : "muy_activo"));
  const inBand = plan.days.filter((d) => Math.abs(d.totals.calories / kcal - 1) <= 0.05).length;
  const meanPct = plan.days.reduce((s, d) => s + d.totals.calories / kcal, 0) / plan.days.length * 100;
  const range = [Math.min(...plan.days.map((d) => d.totals.calories)), Math.max(...plan.days.map((d) => d.totals.calories))];
  console.log(`objetivo=${kcal} días±5%=${inBand}/30 media=${meanPct.toFixed(1)}% rango=[${range[0]}–${range[1]}] coste=${plan.totalEstimatedCost}€ (${Date.now() - t0}ms)`);
}
