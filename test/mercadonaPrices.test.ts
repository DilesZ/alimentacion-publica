// Tests de precios reales de Mercadona [P5].
//
// El catálogo curado (src/data/mercadonaPrices.ts) mapea cada alimento
// que puede acabar en la lista de la compra a un producto real de
// Mercadona con formato, precio, fecha y fuente. Sin precio verificado
// solo quedan la levadura nutricional y la patata, que caen a la
// estimación anterior y se marcan en la UI. La selección de recetas no
// cambia (el generador sigue puntuando con catalog.ts): el plan por
// defecto es el mismo (día 1 en 2129 kcal, objetivo 2150) y solo
// cambia el coste de la compra, de 198,21 € estimados a 183,75 € con
// precios reales a 9 dic 2026.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { foods } from "../src/data/catalog";
import {
  mercadonaPrices,
  MERCADONA_PRICE_DATE,
  MERCADONA_PRICE_DATE_LABEL,
  MERCADONA_PRICES_CHECKED_AT,
  UNVERIFIED_PRICE_FOOD_IDS
} from "../src/data/mercadonaPrices";
import { generateMonthlyPlan } from "../src/lib/generator";
import type { GeneratorInput } from "../src/types";

const root = process.cwd();
const read = (relative: string): string => readFileSync(join(root, relative), "utf8");

const defaultInput: GeneratorInput = {
  people: 1,
  days: 30,
  monthlyBudget: 250,
  restrictions: { vegetarian: false, vegan: false, glutenFree: false, allergies: [] },
  preferences: [],
  lifestyle: "pasivo"
};

describe("catálogo curado de precios [P5]", () => {
  it("cada alimento tiene precio verificado o está declarado sin verificar", () => {
    for (const food of foods) {
      const verified = Boolean(mercadonaPrices[food.id]);
      const declared = (UNVERIFIED_PRICE_FOOD_IDS as readonly string[]).includes(food.id);
      assert.ok(verified !== declared, `${food.id}: debe estar en un solo lado (verificado=${verified}, declarado=${declared})`);
    }
    assert.equal(Object.keys(mercadonaPrices).length, 36);
    assert.deepEqual([...UNVERIFIED_PRICE_FOOD_IDS].sort(), ["nutritional_yeast", "potato"]);
  });

  it("cada precio lleva producto, formato, importe positivo y fuente pública", () => {
    for (const [foodId, price] of Object.entries(mercadonaPrices)) {
      assert.ok(price.productName.length > 0, `${foodId}: sin nombre de producto`);
      assert.ok(price.formatLabel.length > 0, `${foodId}: sin formato`);
      assert.ok(price.packSizeGrams > 0, `${foodId}: envase no positivo`);
      assert.ok(price.price > 0, `${foodId}: precio no positivo`);
      assert.match(price.sourceUrl, /^https:\/\/quefalta\.es\//, `${foodId}: fuente no es QuéFalta`);
      if (price.pricePerUnit !== undefined) {
        assert.ok(price.priceUnit === "kg" || price.priceUnit === "l", `${foodId}: unidad de precio rara`);
        // El €/kg publicado y precio/envase deben contar la misma historia.
        const implied = price.price / (price.packSizeGrams / 1000);
        assert.ok(
          Math.abs(implied - price.pricePerUnit) / price.pricePerUnit < 0.06,
          `${foodId}: €/${price.priceUnit} publicado ${price.pricePerUnit} no cuadra con ${price.price} € / ${price.packSizeGrams} g`
        );
      }
    }
  });

  it("la fecha del precio y la de consulta están fijadas y son coherentes", () => {
    assert.equal(MERCADONA_PRICE_DATE, "2026-12-09");
    assert.equal(MERCADONA_PRICES_CHECKED_AT, "2026-12-11");
    assert.equal(MERCADONA_PRICE_DATE_LABEL, "9 dic 2026");
  });
});

describe("lista de la compra con precios reales [P5]", () => {
  it("plan por defecto: mismo plan, coste real 183,75 € y 33/34 verificados", () => {
    const plan = generateMonthlyPlan(defaultInput);
    assert.equal(plan.dailyTarget.calories, 2150);
    assert.equal(Math.round(plan.days[0].totals.calories), 2129);
    assert.equal(plan.totalEstimatedCost, 183.75);
    assert.equal(plan.budgetStatus, "dentro");

    const items = plan.shoppingList.flatMap((group) => group.items);
    assert.equal(items.length, 34);
    assert.equal(items.filter((item) => item.priceVerified).length, 33);
    assert.deepEqual(
      items.filter((item) => !item.priceVerified).map((item) => item.foodId),
      ["potato"]
    );
    for (const item of items) {
      assert.equal(item.chain, "Mercadona");
      assert.ok(
        Math.abs(item.packsNeeded * item.packPrice - item.estimatedCost) < 0.011,
        `${item.foodId}: envases × precio de envase no da el coste`
      );
      assert.ok(item.packsNeeded * item.packSizeGrams >= item.gramsNeeded, `${item.foodId}: envases insuficientes`);
      if (item.priceVerified) {
        assert.ok(item.mercadonaProductName, `${item.foodId}: sin producto real`);
        assert.ok(item.priceSourceUrl, `${item.foodId}: sin fuente del precio`);
      }
    }
    const sum = items.reduce((total, item) => total + item.estimatedCost, 0);
    assert.ok(Math.abs(sum - plan.totalEstimatedCost) < 0.011, "la suma de items no da el total");
  });

  it("Compras e Inicio enseñan la fecha de los precios y marcan el sin verificar", () => {
    const shopping = read("src/pages/ShoppingPage.tsx");
    assert.match(shopping, /Precios de Mercadona a \{MERCADONA_PRICE_DATE_LABEL\}; total estimado/);
    assert.match(shopping, /Precio estimado sin verificar/);
    assert.match(shopping, /fuente del precio/);
    assert.match(shopping, /no está afiliada a Mercadona/);
    const home = read("src/pages/HomePage.tsx");
    assert.match(home, /Precios de Mercadona a \{MERCADONA_PRICE_DATE_LABEL\}; total estimado/);
  });
});
