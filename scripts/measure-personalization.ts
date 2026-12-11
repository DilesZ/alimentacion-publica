// Medida (no test de aserción): genera el plan de 30 días para cada
// perfil de ejemplo con (a) objetivo personalizado (gancho
// customDailyTarget) y (b) modo heredado más cercano, e imprime días
// dentro de ±5 % de kcal, media % y cobertura de proteína.
import { generateMonthlyPlan } from "../src/lib/generator";
import { personalize, toGeneratorInput, toGeneratorInputLegacy, DAVID_REFERENCE_PROFILE, type PersonalProfile } from "../src/lib/personalization";

const profiles: { name: string; profile: PersonalProfile }[] = [
  { name: "David (ref, H40 87kg 180 sedentario mantener)", profile: DAVID_REFERENCE_PROFILE },
  { name: "Mujer 32, 62kg 165, ligero, perder", profile: { age: 32, sex: "mujer", weightKg: 62, heightCm: 165, activity: "ligero", goal: "perder", people: 1, monthlyBudgetEur: 250, store: "mercadona", diet: "omnivora", allergies: [] } },
  { name: "Mujer 45, 70kg 168, moderado, mantener", profile: { age: 45, sex: "mujer", weightKg: 70, heightCm: 168, activity: "moderado", goal: "mantener", people: 1, monthlyBudgetEur: 250, store: "mercadona", diet: "omnivora", allergies: [] } },
  { name: "Hombre 28, 78kg 178, activo, ganar", profile: { age: 28, sex: "hombre", weightKg: 78, heightCm: 178, activity: "activo", goal: "ganar", people: 1, monthlyBudgetEur: 250, store: "mercadona", diet: "omnivora", allergies: [] } },
  { name: "Hombre 55, 95kg 175, sedentario, perder", profile: { age: 55, sex: "hombre", weightKg: 95, heightCm: 175, activity: "sedentario", goal: "perder", people: 1, monthlyBudgetEur: 250, store: "mercadona", diet: "omnivora", allergies: [] } },
  { name: "Mujer 60, 68kg 160, ligero, mantener", profile: { age: 60, sex: "mujer", weightKg: 68, heightCm: 160, activity: "ligero", goal: "mantener", people: 1, monthlyBudgetEur: 250, store: "mercadona", diet: "omnivora", allergies: [] } }
];

for (const { name, profile } of profiles) {
  const { target } = personalize(profile);
  for (const variant of ["personalizado", "legado"] as const) {
    const input = variant === "personalizado" ? toGeneratorInput(profile) : toGeneratorInputLegacy(profile);
    const t0 = Date.now();
    const plan = generateMonthlyPlan(input);
    const ms = Date.now() - t0;
    const goalKcal = variant === "personalizado" ? target.calories : plan.dailyTarget.calories;
    const inBand = plan.days.filter((d) => Math.abs(d.totals.calories / goalKcal - 1) <= 0.05).length;
    const meanPct = plan.days.reduce((s, d) => s + d.totals.calories / goalKcal, 0) / plan.days.length * 100;
    const protPct = plan.monthlyTotals.protein / plan.monthlyTarget.protein * 100;
    const kcalRange = [Math.min(...plan.days.map((d) => d.totals.calories)), Math.max(...plan.days.map((d) => d.totals.calories))];
    console.log(
      `${name}\n  [${variant}] objetivo=${goalKcal} kcal (modo ${plan.input.lifestyle}, plan.dailyTarget=${plan.dailyTarget.calories}) ` +
      `días±5%=${inBand}/30 media=${meanPct.toFixed(1)}% rango=[${kcalRange[0]}–${kcalRange[1]}] ` +
      `proteína=${protPct.toFixed(1)}% coste=${plan.totalEstimatedCost}€ ${plan.budgetStatus} (${ms}ms)`
    );
  }
}
