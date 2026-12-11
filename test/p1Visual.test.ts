// Tests de los 5 defectos visuales de la app pública [P1].
//
// Comprobación visual 2026-12-10 19:10 CET (layout móvil en retrato)
// sobre la base d1aef330: píldora de fecha desalineada en Inicio (D1),
// «Ver la compra» indentado (D2), chips de filtro cortados a la derecha
// (D3), subtítulo «118 recetas» que no se actualiza al filtrar (D4) y
// hueco grande en «Mercadona Aceites» (D5).
//
// D1–D3 son solo CSS y D4 es un texto en el marcado: como en
// test/mobileOverflow.test.ts, la regresión se vigila en el código
// (sin DOM en estos tests) y la verificación real se hace con la
// auditoría Playwright (verify-p1.cjs) a 1920 px y 390 px.
//
// D5 NO se reproduce y NO se arregla: medido con Playwright a 1920 px
// y 390 px, la tarjeta de Aceites es geométricamente idéntica a sus
// hermanas de un solo producto (Chocolate: misma altura 186 px en
// escritorio y 224 px en móvil, misma fila, mismo hueco de 16 px entre
// tarjetas y mismo padding inferior de 17–21 px). El blanco interior
// es el padding compartido por todas las tarjetas de grupo
// (.section-card 20/16 px + .cart-row 14 px). No hay test de D5 porque
// no hay arreglo que vigilar; si se quiere una lista más compacta en
// general, es una decisión de diseño aparte.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const read = (relative: string): string => readFileSync(join(root, relative), "utf8");

describe("p1Visual D1: píldora de fecha del héroe", () => {
  it("a partir de 641 px la pastilla no envuelve (una sola línea)", () => {
    const css = read("src/styles.css");
    assert.match(
      css,
      /@media\s*\(min-width:\s*641px\)\s*\{\s*\.page-hero\s+\.hero-kicker\s*\{\s*flex-wrap:\s*nowrap/,
      "falta el nowrap de la píldora en escritorio (≥641 px)"
    );
  });

  it("en móvil (≤640 px) la etiqueta envuelve sin la divisoria colgando", () => {
    const css = read("src/styles.css");
    assert.match(
      css,
      /@media\s*\(max-width:\s*640px\)\s*\{\s*\.page-hero\s+\.hero-kicker\s*>\s*span:last-child\s*\{\s*border-left:\s*none;\s*padding-left:\s*0/,
      "falta quitar la divisoria de la etiqueta cuando envuelve en móvil"
    );
  });

  it("la divisoria [0033] entre fecha y etiqueta sigue existiendo en escritorio", () => {
    const css = read("src/styles.css");
    assert.match(
      css,
      /\.page-hero\s+\.hero-kicker\s*>\s*span:last-child\s*\{\s*border-left:\s*1px solid/,
      "la divisoria fecha/etiqueta de [0033] ha desaparecido"
    );
  });

  it("el marcado del héroe de Inicio sigue siendo la pastilla de 3 spans", () => {
    const home = read("src/pages/HomePage.tsx");
    assert.match(home, /className="hero-kicker"/, "HomePage ya no usa .hero-kicker");
    assert.match(home, /<span>Tu plan mensual<\/span>/, "la etiqueta «Tu plan mensual» ya no está en el héroe");
  });
});

describe("p1Visual D2: «Ver la compra» indentado en móvil", () => {
  it("en móvil (≤640 px) los botones fantasma del héroe tienen fondo visible", () => {
    const css = read("src/styles.css");
    assert.match(
      css,
      /@media\s*\(max-width:\s*640px\)\s*\{\s*\.page-hero\s+\.toolbar\s+\.btn--ghost\s*\{\s*background:\s*var\(--color-accent-soft\)/,
      "falta el fondo visible de los botones fantasma del héroe en móvil"
    );
  });

  it("en escritorio los botones fantasma siguen transparentes (sin cambios)", () => {
    const css = read("src/styles.css");
    assert.match(
      css,
      /\.btn--ghost\s*\{\s*background:\s*transparent;\s*border-color:\s*transparent/,
      "la regla base .btn--ghost ha cambiado"
    );
  });
});

describe("p1Visual D3: chips de filtro cortados a la derecha", () => {
  it("el apaño [0015] (una línea con scroll + fade) queda anulado por el arreglo P1", () => {
    const css = read("src/styles.css");
    const oldRule = css.indexOf("flex-wrap: nowrap;\n  overflow-x: auto;");
    const p1Rule = css.indexOf("flex-wrap: wrap;\n  overflow-x: visible;");
    assert.ok(oldRule >= 0, "la regla [0015] ya no está donde se esperaba");
    assert.ok(p1Rule > oldRule, "el arreglo P1 debe ir después de la regla [0015] para ganar por cascada");
    assert.match(
      css,
      /\.toolbar\s*>\s*\.chip-row--filters\s*\{\s*flex-wrap:\s*wrap;\s*overflow-x:\s*visible;\s*-webkit-mask-image:\s*none;\s*mask-image:\s*none;/,
      "falta el arreglo P1 de la fila de chips (envolver, sin scroll ni fade)"
    );
  });

  it("la tira de días del Calendario sigue siendo desplazable por diseño", () => {
    const css = read("src/styles.css");
    assert.match(
      css,
      /\.day-strip\s*\{[^}]*overflow-x:\s*auto/,
      "la tira de días del Calendario ya no es desplazable"
    );
  });
});

describe("p1Visual D4: subtítulo «118 recetas» que no se actualiza", () => {
  it("el héroe de Recetas usa formatRecipeCountLabel con el filtrado", () => {
    const page = read("src/pages/RecipesPage.tsx");
    assert.match(
      page,
      /\{formatRecipeCountLabel\(filteredRecipes\.length,\s*recipes\.length\)\}/,
      "RecipesPage ya no usa formatRecipeCountLabel para el recuento del héroe"
    );
    assert.doesNotMatch(
      page,
      /\{recipes\.length\} recetas disponibles/,
      "el héroe sigue mostrando siempre el total"
    );
  });

  it("la línea «Todas las recetas (N)» sigue usando el filtrado", () => {
    const page = read("src/pages/RecipesPage.tsx");
    assert.match(
      page,
      /Todas las recetas \(\{filteredRecipes\.length\}\)/,
      "la línea de recuento ya no usa el filtrado"
    );
  });
});
