// Medida [P5] (no test de aserción): coste de la compra con precios
// reales de Mercadona (src/data/mercadonaPrices.ts) en los 4 modos de
// vida y las variantes dietéticas medidas, con cobertura de precio
// verificado. Se ejecuta empaquetando con esbuild, como los tests:
//   node_modules/.bin/esbuild scripts/measure-prices.ts --bundle \
//     --platform=node --format=esm --outfile=/tmp/measure-prices.mjs
//   node /tmp/measure-prices.mjs
import { generateMonthlyPlan } from "../src/lib/generator";
import { foods } from "../src/data/catalog";
import { mercadonaPrices, MERCADONA_PRICE_DATE } from "../src/data/mercadonaPrices";
import type { GeneratorInput, LifestyleMode } from "../src/types";

const modes: LifestyleMode[] = ["pasivo", "poco_activo", "activo", "muy_activo"];
const variants: { name: string; restrictions: GeneratorInput["restrictions"] }[] = [
  { name: "base", restrictions: { vegetarian: false, vegan: false, glutenFree: false, allergies: [] } },
  { name: "vegetariano", restrictions: { vegetarian: true, vegan: false, glutenFree: false, allergies: [] } },
  { name: "vegano", restrictions: { vegetarian: false, vegan: true, glutenFree: false, allergies: [] } },
  { name: "sin_gluten", restrictions: { vegetarian: false, vegan: false, glutenFree: true, allergies: [] } }
];

console.log(`Precios de Mercadona a ${MERCADONA_PRICE_DATE}`);
console.log(
  `Catálogo: ${Object.keys(mercadonaPrices).length}/${foods.length} alimentos con precio verificado; ` +
    `sin verificar: ${foods.filter((f) => !mercadonaPrices[f.id]).map((f) => f.id).join(", ")}`
);

for (const mode of modes) {
  for (const variant of variants) {
    const input: GeneratorInput = {
      people: 1,
      days: 30,
      monthlyBudget: 250,
      restrictions: variant.restrictions,
      preferences: [],
      lifestyle: mode
    };
    const plan = generateMonthlyPlan(input);
    const items = plan.shoppingList.flatMap((g) => g.items);
    const verified = items.filter((i) => i.priceVerified);
    const unverified = items.filter((i) => !i.priceVerified).map((i) => i.foodId);
    const meanKcal = plan.monthlyTotals.calories / plan.input.days;
    console.log(
      `${mode} ${variant.name}: coste=${plan.totalEstimatedCost.toFixed(2)} € (${plan.budgetStatus}) ` +
        `productos=${items.length} verificados=${verified.length}/${items.length} ` +
        `(${(verified.length / items.length * 100).toFixed(1)} %) sin_verificar=[${unverified.join(",")}] ` +
        `día1=${Math.round(plan.days[0].totals.calories)} kcal media=${meanKcal.toFixed(1)} kcal`
    );
  }
}
