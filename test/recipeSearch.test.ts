// Tests del buscador de Recetas (src/lib/recipeSearch.ts) [0046-L1].
//
// La comprobación visual de la [0045] encontró que "ensalada" y
// "vegana" daban 0 resultados pese a haber recetas que el usuario
// esperaba encontrar. Causas medidas contra el catálogo real
// (118 recetas, sonda-busqueda.ts):
// - "ensalada" no está en ningún título, etiqueta ni ingrediente: la
//   [0036] retiró el pescado y retituló las recetas (p. ej.
//   "lunch-ensalada" es hoy "Pollo en airfryer con tomate y queso");
//   solo sobrevive en 4 ids heredados.
// - Las etiquetas internas son masculinas ("vegano", "vegetariano") y
//   la búsqueda es por subcadena: "vegana"/"vegetariana" no encajaban.
// - Sin normalizar tildes ("platano" 0 frente a "plátano" 11) ni el
//   guion bajo de "sin_gluten" ("sin gluten" 0).
// Los conteos fijados aquí son los medidos antes y después del arreglo:
// lo que ya funcionaba no se mueve (tofu, tortilla, patata, garbanzos,
// pollo, huevo, airfryer), y lo roto pasa a encontrar lo esperado.
//
// [0047-L1] "sopa" 0 -> 2, "fruta" 0 -> 7, "guiso" 0 -> 1 y "menestra"
// 0 -> 1 (sonda-0047-l1.ts); los 24 términos huérfanos vetados por la
// auditoría siguen en 0 y los pines de la [0046] no se mueven.
// [P6] Entran 36 recetas ligeras (154 en total): los conteos por
// término suben en lo que aportan (vegana 52 -> 68, sin gluten
// 65 -> 95, tofu 27 -> 36...); "ensalada", "sopa" y "fruta" no se
// mueven porque las ligeras no usan esos slugs.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { foodMap, recipes } from "../src/data/catalog";
import {
  formatRecipeCountLabel,
  normalizeSearchText,
  recipeMatchesSearch,
  tagSearchForms
} from "../src/lib/recipeSearch";

const search = (query: string) =>
  recipes.filter((recipe) => recipeMatchesSearch(recipe, query, foodMap));

describe("normalizeSearchText", () => {
  it("quita tildes y pasa a minúsculas", () => {
    assert.equal(normalizeSearchText("Plátano"), "platano");
    assert.equal(normalizeSearchText("ECONÓMICA"), "economica");
  });

  it("trata '_' y '-' como espacios", () => {
    assert.equal(normalizeSearchText("sin_gluten"), "sin gluten");
    assert.equal(normalizeSearchText("alta-energia"), "alta energia");
  });
});

describe("tagSearchForms", () => {
  it("da las formas de género y número de 'vegano'", () => {
    const forms = tagSearchForms("vegano");
    for (const form of ["vegano", "vegana", "veganos", "veganas"]) {
      assert.ok(forms.includes(form), `falta ${form} en ${forms.join(", ")}`);
    }
  });

  it("hace legible 'sin_gluten'", () => {
    assert.ok(tagSearchForms("sin_gluten").includes("sin gluten"));
  });
});

describe("recipeMatchesSearch: casos observados en la [0045]", () => {
  it("'ensalada' encuentra las 4 recetas con ese slug heredado", () => {
    const hits = search("ensalada");
    assert.equal(hits.length, 4);
    assert.deepEqual(
      hits.map((recipe) => recipe.id).sort(),
      [
        "dinner-ensalada-vegana",
        "lunch-ensalada",
        "lunch-ensalada-garbanzos",
        "lunch-quinoa-ensalada"
      ]
    );
  });

  it("'vegana' encuentra lo mismo que 'vegano' (68)", () => {
    assert.equal(search("vegana").length, 68);
    assert.equal(search("vegana").length, search("vegano").length);
  });

  it("'vegetariana' encuentra lo mismo que 'vegetariano' (43)", () => {
    assert.equal(search("vegetariana").length, 53);
    assert.equal(search("vegetariana").length, search("vegetariano").length);
  });

  it("'tofu' se mantiene en 27 sin filtros", () => {
    // La comprobación visual contó 5 con un chip de tipo de comida
    // activo (comida y desayuno tienen 5 cada uno); sin filtros eran 22
    // en la base [0045] y la [0046-L2] añade tofu 50 g a 5 recetas
    // (breakfast-batido-soja, snack-yogurt, dinner-ensalada-vegana,
    // dinner-garbanzos-espinacas, dinner-omelette): 22 + 5 = 27.
    assert.equal(search("tofu").length, 36);
  });

  it("'tortilla', 'patata' y 'garbanzos' no se mueven", () => {
    assert.equal(search("tortilla").length, 6);
    assert.equal(search("patata").length, 41);
    assert.equal(search("garbanzos").length, 39);
  });

  it("'pollo' en 18 tras la [P6] (13 + 5 ligeras de pollo): el plato de tofu con slug 'lunch-pasta-pollo' no cuela", () => {
    const hits = search("pollo");
    assert.equal(hits.length, 18);
    assert.ok(!hits.some((recipe) => recipe.id === "lunch-pasta-pollo"));
  });
});

describe("recipeMatchesSearch: normalización", () => {
  it("'platano' (sin tilde) encuentra lo mismo que 'plátano' (11)", () => {
    assert.equal(search("platano").length, 13);
    assert.equal(search("platano").length, search("plátano").length);
  });

  it("'sin gluten' encuentra las 65 con la etiqueta 'sin_gluten'", () => {
    assert.equal(search("sin gluten").length, 95);
    assert.equal(search("sin_gluten").length, 95);
  });

  it("no distingue mayúsculas ('TOFU' 27, 'PLÁTANO' 11)", () => {
    assert.equal(search("TOFU").length, 36);
    assert.equal(search("PLÁTANO").length, 13);
  });

  it("'pescado' sigue en 0: David no come pescado y no hay que resucitarlo", () => {
    assert.equal(search("pescado").length, 0);
    assert.equal(search("sardinas").length, 0);
    assert.equal(search("atún").length, 0);
  });
});

describe("recipeMatchesSearch: bordes", () => {
  it("búsqueda vacía devuelve las 154 recetas", () => {
    assert.equal(search("").length, 154);
    assert.equal(search("   ").length, 154);
  });

  it("término sin resultados devuelve 0", () => {
    assert.equal(search("xyzqq").length, 0);
  });
});

describe("recipeMatchesSearch: huecos de la [0047-L1]", () => {
  // Medidos con sonda-0047-l1.ts contra el catálogo real (118 recetas).
  // Antes del arreglo los cuatro daban 0: la palabra solo vivía en los
  // ids heredados. Después encuentran exactamente los slugs que la
  // llevan; nada más cambia (ver pines más abajo).
  it("'sopa' encuentra las 2 recetas con ese slug heredado", () => {
    const hits = search("sopa");
    assert.equal(hits.length, 2);
    assert.deepEqual(
      hits.map((recipe) => recipe.id).sort(),
      ["dinner-sopa", "lunch-sopa-fideos"]
    );
  });

  it("'fruta' encuentra las 7 recetas con ese slug heredado", () => {
    const hits = search("fruta");
    assert.equal(hits.length, 7);
    assert.deepEqual(
      hits.map((recipe) => recipe.id).sort(),
      [
        "breakfast-bol-fruta",
        "breakfast-fruta",
        "breakfast-quinoa-fruta",
        "snack-fruta",
        "snack-fruta-chocolate",
        "snack-fruta-seca",
        "snack-yogur-fruta"
      ]
    );
  });

  it("'guiso' y 'menestra' encuentran su única receta con ese slug", () => {
    assert.deepEqual(
      search("guiso").map((recipe) => recipe.id),
      ["lunch-guiso-lentejas"]
    );
    assert.deepEqual(
      search("menestra").map((recipe) => recipe.id),
      ["lunch-menestra"]
    );
  });

  it("los términos de la auditoría que quedaron fuera siguen en 0", () => {
    // Conceptos falsos o ambiguos vetados en [0047-L1] (ver el comentario
    // de LEGACY_SLUG_WORDS en src/lib/recipeSearch.ts): ninguno de estos
    // platos es ya eso, o el término es estructural/ambiguo.
    for (const term of [
      "arroz", "pasta", "pizza", "carbonara", "quinoa", "batido",
      "barrita", "galletas", "crema", "cereales", "fideos", "pisto",
      "panqueques", "yogur", "yogurt", "wrap", "frito", "blanco",
      "rapido", "seca", "plancha", "milk", "omelette", "breakfast",
      "lunch", "dinner", "snack", "merienda"
    ]) {
      assert.equal(search(term).length, 0, `"${term}" debería dar 0`);
    }
  });

  it("pines [0047-L1] actualizados en [P6] con las 36 ligeras", () => {
    assert.equal(search("ensalada").length, 4);
    assert.equal(search("vegana").length, 68);
    assert.equal(search("vegetariana").length, 53);
    assert.equal(search("platano").length, 13);
    assert.equal(search("sin gluten").length, 95);
    assert.equal(search("tofu").length, 36);
    assert.equal(search("tortilla").length, 6);
    assert.equal(search("patata").length, 41);
    assert.equal(search("garbanzos").length, 39);
    assert.equal(search("pollo").length, 18);
    assert.equal(search("pescado").length, 0);
    assert.equal(search("sardinas").length, 0);
    assert.equal(search("atún").length, 0);
    assert.equal(search("").length, 154);
  });
});

describe("formatRecipeCountLabel [P1-D4]", () => {
  // El héroe de Recetas usaba siempre el total («118 recetas
  // disponibles») y no se actualizaba al filtrar (comprobación visual
  // de la app pública 2026-12-10). Ahora refleja el filtrado.
  it("sin filtros muestra el total", () => {
    assert.equal(formatRecipeCountLabel(118, 118), "118 recetas disponibles");
  });

  it("con filtros muestra cuántas quedan de cuántas", () => {
    assert.equal(formatRecipeCountLabel(52, 118), "52 de 118 recetas");
    assert.equal(formatRecipeCountLabel(2, 118), "2 de 118 recetas");
  });

  it("con cero resultados muestra 0 de N", () => {
    assert.equal(formatRecipeCountLabel(0, 118), "0 de 118 recetas");
  });
});
