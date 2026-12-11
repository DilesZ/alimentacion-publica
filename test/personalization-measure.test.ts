// Medida de cobertura del generador con objetivos personalizados.
//
// Genera el plan real de 30 días (gancho customDailyTarget) para los 6
// perfiles de ejemplo y fija con aserciones holgadas lo medido.
// [P6] Con las recetas ligeras, los 3 perfiles por debajo de 1900
// kcal que antes NO cumplían (1370 → 0/30, 1630 → 3/30, 1680 → 8/30)
// ahora cumplen 30/30 días ±5 % con media ~100 %; el suelo del
// rango útil baja de 1900 a 1400 kcal. El de 3330 sigue cumpliendo
// parcial (25/30) y pasándose de presupuesto. Si el catálogo o el
// generador cambian, estos tests son los primeros que deben moverse:
// un perfil que pase a cumplir (o a fallar) indica un cambio real de
// cobertura, no un error de redondeo. El test tarda ~1 min (la
// generación a ≥3070 kcal es lenta en esta VM: 30–50 s por plan).
import assert from "node:assert/strict";
import test from "node:test";
import { generateMonthlyPlan } from "../src/lib/generator";
import {
  DAVID_REFERENCE_PROFILE,
  personalize,
  toGeneratorInput,
  toGeneratorInputLegacy,
  type PersonalProfile
} from "../src/lib/personalization";

interface Measured {
  name: string;
  profile: PersonalProfile;
  calories: number;
  minDaysInBand: number;
  maxDaysInBand: number;
  minMeanPct: number;
  maxMeanPct: number;
}

const PROFILES: Measured[] = [
  {
    name: "David (ref)",
    profile: DAVID_REFERENCE_PROFILE,
    calories: 2160,
    minDaysInBand: 30,
    maxDaysInBand: 30,
    minMeanPct: 99,
    maxMeanPct: 101
  },
  {
    name: "Mujer 32, perder",
    profile: { age: 32, sex: "mujer", weightKg: 62, heightCm: 165, activity: "ligero", goal: "perder", people: 1, monthlyBudgetEur: 250, store: "mercadona", diet: "omnivora", allergies: [] },
    calories: 1370, // 1829 − 25 % (tope de déficit), no −500
    minDaysInBand: 30,
    maxDaysInBand: 30,
    minMeanPct: 99,
    maxMeanPct: 101
  },
  {
    name: "Mujer 45, mantener",
    profile: { age: 45, sex: "mujer", weightKg: 70, heightCm: 168, activity: "moderado", goal: "mantener", people: 1, monthlyBudgetEur: 250, store: "mercadona", diet: "omnivora", allergies: [] },
    calories: 2110,
    minDaysInBand: 30,
    maxDaysInBand: 30,
    minMeanPct: 99,
    maxMeanPct: 101
  },
  {
    name: "Hombre 28, ganar",
    profile: { age: 28, sex: "hombre", weightKg: 78, heightCm: 178, activity: "activo", goal: "ganar", people: 1, monthlyBudgetEur: 250, store: "mercadona", diet: "omnivora", allergies: [] },
    calories: 3330,
    minDaysInBand: 20,
    maxDaysInBand: 30,
    minMeanPct: 95,
    maxMeanPct: 102
  },
  {
    name: "Hombre 55, perder",
    profile: { age: 55, sex: "hombre", weightKg: 95, heightCm: 175, activity: "sedentario", goal: "perder", people: 1, monthlyBudgetEur: 250, store: "mercadona", diet: "omnivora", allergies: [] },
    calories: 1630,
    minDaysInBand: 30,
    maxDaysInBand: 30,
    minMeanPct: 99,
    maxMeanPct: 101
  },
  {
    name: "Mujer 60, mantener",
    profile: { age: 60, sex: "mujer", weightKg: 68, heightCm: 160, activity: "ligero", goal: "mantener", people: 1, monthlyBudgetEur: 250, store: "mercadona", diet: "omnivora", allergies: [] },
    calories: 1680,
    minDaysInBand: 30,
    maxDaysInBand: 30,
    minMeanPct: 99,
    maxMeanPct: 101
  }
];

for (const measured of PROFILES) {
  test(`cobertura medida: ${measured.name} (${measured.calories} kcal)`, () => {
    const { target } = personalize(measured.profile);
    assert.equal(target.calories, measured.calories);
    const plan = generateMonthlyPlan(toGeneratorInput(measured.profile));
    assert.equal(plan.dailyTarget.calories, measured.calories);
    const inBand = plan.days.filter(
      (day) => Math.abs(day.totals.calories / measured.calories - 1) <= 0.05
    ).length;
    const meanPct =
      (plan.days.reduce((sum, day) => sum + day.totals.calories / measured.calories, 0) / plan.days.length) * 100;
    assert.ok(
      inBand >= measured.minDaysInBand && inBand <= measured.maxDaysInBand,
      `${measured.name}: días en banda ${inBand}/30 (esperado ${measured.minDaysInBand}–${measured.maxDaysInBand})`
    );
    assert.ok(
      meanPct >= measured.minMeanPct && meanPct <= measured.maxMeanPct,
      `${measured.name}: media ${meanPct.toFixed(1)} % (esperada ${measured.minMeanPct}–${measured.maxMeanPct} %)`
    );
  });
}

test("el fallback sin gancho siempre 'cumple' pero con la kcal equivocada", () => {
  // La mujer de 32 que quiere perder (objetivo 1370) con el modo
  // heredado más cercano recibe Pasivo 2150: 30/30 días, pero un plan
  // de 2150 kcal no le sirve para perder peso. La banda ±5 % sin el
  // objetivo personalizado es engañosa: por eso el gancho es necesario.
  const input = toGeneratorInputLegacy(PROFILES[1].profile);
  const plan = generateMonthlyPlan(input);
  assert.equal(plan.dailyTarget.calories, 2150);
  const inBand = plan.days.filter((day) => Math.abs(day.totals.calories / 2150 - 1) <= 0.05).length;
  assert.equal(inBand, 30);
});
