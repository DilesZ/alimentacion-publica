// Tests del perfil del onboarding público [P2] (src/lib/onboarding.ts).
//
// - El formulario (3 pasos) se convierte en perfil y en configuración
//   del generador; los datos incompletos o inválidos no construyen
//   perfil (null) y el builder cae al plan por defecto.
// - Fuera del rango del generador (~1900–3200 kcal) hay alternativa
//   honesta: el modo heredado más cercano, sin objetivo personalizado.
// - El perfil persiste en localStorage (lectura/escritura/saneado).
// - La UI (sin DOM: se vigila en el código, como test/flowUi.test.ts)
//   enseña los 3 pasos, el resumen con TMB/GET/objetivo, el aviso
//   fuera de rango con su alternativa, el estado de carga y el bloque
//   «Tu perfil» en «Configura tu plan».
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ONBOARDING_FORM_DEFAULTS,
  ONBOARDING_STORAGE_KEY,
  PROFILE_STORAGE_KEY,
  buildOnboardingInput,
  formErrors,
  formToProfile,
  markOnboardingSeen,
  outOfRangeAlternative,
  profileToForm,
  readProfile,
  sanitizeProfile,
  shouldShowOnboarding,
  writeProfile,
  type OnboardingFormState,
  type StorageReader
} from "../src/lib/onboarding";

const root = process.cwd();
const read = (relative: string): string => readFileSync(join(root, relative), "utf8");

const validForm = (overrides: Partial<OnboardingFormState> = {}): OnboardingFormState => ({
  ...ONBOARDING_FORM_DEFAULTS,
  age: 40,
  sex: "hombre",
  weightKg: 87,
  heightCm: 180,
  activity: "sedentario",
  goal: "mantener",
  people: 1,
  monthlyBudget: 250,
  store: "mercadona",
  diet: "omnivora",
  allergies: "",
  ...overrides
});

const fakeStorage = (entries: Record<string, string> = {}) => {
  const store = { ...entries };
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = value;
    }
  } satisfies StorageReader & Pick<Storage, "setItem">;
};

describe("formToProfile / formErrors", () => {
  it("el formulario válido construye el perfil (alergias con comas)", () => {
    const profile = formToProfile(validForm({ allergies: "frutos_secos, soja " }));
    assert.deepEqual(profile, {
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
      allergies: ["frutos_secos", "soja"]
    });
  });

  it("sin datos personales no hay perfil (null)", () => {
    assert.equal(formToProfile(validForm({ age: "" })), null);
    assert.equal(formToProfile(validForm({ sex: "" })), null);
    assert.equal(formToProfile(validForm({ weightKg: "" })), null);
    assert.equal(formToProfile(validForm({ heightCm: "" })), null);
  });

  it("menor de 18 años no construye perfil (debe revisarlo un profesional)", () => {
    assert.equal(formToProfile(validForm({ age: 16 })), null);
    assert.ok(formErrors(validForm({ age: 16 }), 0).some((e) => e.includes("Menor de 18")));
  });

  it("el paso 1 valida edad, sexo, peso y altura", () => {
    assert.deepEqual(formErrors(validForm(), 0), []);
    const errors = formErrors(validForm({ age: 10, sex: "", weightKg: 20, heightCm: 100 }), 0);
    assert.ok(errors.length >= 4);
    assert.ok(errors.some((e) => e.includes("14 y 90")));
    assert.ok(errors.some((e) => e.includes("sexo")));
    assert.ok(errors.some((e) => e.includes("35 y 250")));
    assert.ok(errors.some((e) => e.includes("130 y 220")));
  });

  it("el paso 2 no tiene validación (todo tiene valor por defecto)", () => {
    assert.deepEqual(formErrors(validForm(), 1), []);
  });

  it("el paso 3 valida personas y presupuesto", () => {
    assert.deepEqual(formErrors(validForm(), 2), []);
    assert.ok(formErrors(validForm({ people: 0 }), 2).length > 0);
    assert.ok(formErrors(validForm({ monthlyBudget: 79 }), 2).length > 0);
    assert.ok(formErrors(validForm({ monthlyBudget: 1001 }), 2).length > 0);
  });
});

describe("outOfRangeAlternative [P2]", () => {
  it("dentro del rango no hay alternativa (null)", () => {
    assert.equal(outOfRangeAlternative(validForm()), null);
  });

  it("mujer de 32 que quiere perder (1370 kcal): alternativa Pasivo 2150, sin objetivo personalizado", () => {
    const form = validForm({
      age: 32,
      sex: "mujer",
      weightKg: 62,
      heightCm: 165,
      activity: "ligero",
      goal: "perder"
    });
    const alternative = outOfRangeAlternative(form);
    assert.notEqual(alternative, null);
    assert.equal(alternative!.lifestyle, "pasivo");
    assert.equal(alternative!.customDailyTarget, undefined);
    // Y el input personalizado sí lleva el objetivo (1370) para el
    // botón «Crear mi plan con 1370 kcal igualmente».
    assert.equal(buildOnboardingInput(form).customDailyTarget?.calories, 1370);
  });

  it("hombre de 28 que quiere ganar (3330 kcal): alternativa Muy activo 3070", () => {
    const form = validForm({
      age: 28,
      sex: "hombre",
      weightKg: 78,
      heightCm: 178,
      activity: "activo",
      goal: "ganar"
    });
    const alternative = outOfRangeAlternative(form);
    assert.notEqual(alternative, null);
    assert.equal(alternative!.lifestyle, "muy_activo");
    assert.equal(alternative!.customDailyTarget, undefined);
  });
});

describe("persistencia del perfil [P2]", () => {
  it("escribe y lee el perfil (ida y vuelta exacta)", () => {
    const storage = fakeStorage();
    const profile = formToProfile(validForm())!;
    writeProfile(storage, profile);
    assert.equal(storage.getItem(PROFILE_STORAGE_KEY), JSON.stringify(profile));
    assert.deepEqual(readProfile(storage), profile);
  });

  it("sin perfil guardado, null (no se inventa un perfil)", () => {
    assert.equal(readProfile(fakeStorage()), null);
  });

  it("un perfil corrupto o con datos personales inválidos es null", () => {
    assert.equal(readProfile(fakeStorage({ [PROFILE_STORAGE_KEY]: "{no-json" })), null);
    assert.equal(sanitizeProfile({ age: 5, sex: "hombre", weightKg: 87, heightCm: 180 }), null);
    assert.equal(sanitizeProfile({ age: 40, sex: "x", weightKg: 87, heightCm: 180 }), null);
    assert.equal(sanitizeProfile("texto"), null);
    assert.equal(sanitizeProfile(null), null);
  });

  it("el saneado recorta personas y presupuesto y tolera campos extra", () => {
    const profile = sanitizeProfile({
      age: 40,
      sex: "hombre",
      weightKg: 87,
      heightCm: 180,
      activity: "otro-nivel",
      goal: "mantener",
      people: 99,
      monthlyBudgetEur: 10,
      store: "mercadona",
      diet: "omnivora",
      allergies: ["soja", 42, " "],
      campoExtra: true
    });
    assert.notEqual(profile, null);
    assert.equal(profile!.activity, "sedentario");
    assert.equal(profile!.people, 8);
    assert.equal(profile!.monthlyBudgetEur, 80);
    assert.deepEqual(profile!.allergies, ["soja"]);
  });

  it("profileToForm pre-rellena la edición y formToProfile lo reconstruye", () => {
    const profile = formToProfile(validForm({ allergies: "soja" }))!;
    const form = profileToForm(profile);
    assert.equal(form.allergies, "soja");
    assert.equal(form.age, 40);
    assert.deepEqual(formToProfile(form), profile);
  });
});

describe("UI del onboarding público [P2] (sin DOM)", () => {
  it("los 3 pasos tienen sus títulos y sus campos", () => {
    const component = read("src/components/Onboarding.tsx");
    assert.match(component, /Cuéntanos sobre ti/, "falta el paso 1");
    assert.match(component, /Tu objetivo y cómo comes/, "falta el paso 2");
    assert.match(component, /Tu plan/, "falta el paso 3");
    assert.match(component, /Paso \{step \+ 1\} de 3/, "el contador debe decir «de 3»");
    assert.match(component, /onboarding-age/, "falta el campo de edad");
    assert.match(component, /onboarding-weight/, "falta el campo de peso");
    assert.match(component, /onboarding-height/, "falta el campo de altura");
    assert.match(component, /onboarding-allergies/, "falta el campo de alergias");
    assert.match(component, /onboarding-budget/, "falta el campo de presupuesto");
  });

  it("el paso 3 enseña el resumen con TMB, GET y macros, y el aviso fuera de rango con su alternativa", () => {
    const component = read("src/components/Onboarding.tsx");
    assert.match(component, /Metabolismo basal \(TMB\)/, "falta la TMB en el resumen");
    assert.match(component, /Gasto total con tu actividad/, "falta el GET en el resumen");
    assert.match(component, /onboarding__summary/, "falta la lista del resumen");
    assert.match(component, /target\.warnings/, "los avisos del objetivo deben enseñarse");
    assert.match(component, /Usar el modo \{LIFESTYLE_MODES\[alternative\.lifestyle\]\.label\}/, "falta el botón de la alternativa");
    assert.match(component, /Crear mi plan con \{summary\?\.target\.calories\} kcal igualmente/, "falta el botón de crear igualmente");
    assert.match(component, /Crear mi plan/, "falta el botón de crear el plan");
  });

  it("la generación enseña el estado de carga antes de generar (setTimeout)", () => {
    const component = read("src/components/Onboarding.tsx");
    assert.match(component, /Generando tu plan de 30 días/, "falta el estado de carga");
    assert.match(component, /setTimeout\(\(\) => \{\s*generatePlanFromInput\(input\)/, "la generación debe ir tras pintar el aviso");
  });

  it("«Configura tu plan» enseña el perfil guardado y permite editarlo", () => {
    const page = read("src/pages/HomePage.tsx");
    assert.match(page, /Tu perfil:/, "falta el resumen del perfil en Configura tu plan");
    assert.match(page, /Cambiar mi perfil/, "falta el botón de editar el perfil");
    assert.match(page, /"edit"/, "la edición debe abrir el onboarding en modo edición");
    assert.match(page, /customDailyTarget: undefined/, "cambiar el modo de vida debe descartar el objetivo personalizado");
    assert.match(page, /objetivo personalizado de \{plan\.input\.customDailyTarget\.calories\}/, "falta el aviso del objetivo personalizado");
  });
});

describe("crear el perfil tras saltar el onboarding [P2.1]", () => {
  it("saltar deja sin perfil y sin onboarding, pero el perfil se puede crear después y aplica el objetivo", () => {
    const storage = fakeStorage();
    markOnboardingSeen(storage, "skipped");
    // Tras saltar: la puerta no vuelve a abrirse y no hay perfil.
    assert.equal(storage.getItem(ONBOARDING_STORAGE_KEY), '"skipped"');
    assert.equal(shouldShowOnboarding(storage), false);
    assert.equal(readProfile(storage), null);
    // Crear el perfil después (mismo flujo que la primera visita):
    // se guarda y el input lleva el objetivo personalizado (2160).
    const profile = formToProfile(validForm())!;
    writeProfile(storage, profile);
    assert.deepEqual(readProfile(storage), profile);
    assert.equal(buildOnboardingInput(validForm()).customDailyTarget?.calories, 2160);
  });

  it("«Configura tu plan» ofrece «Crear mi perfil» sin perfil y «Cambiar mi perfil» con perfil", () => {
    const page = read("src/pages/HomePage.tsx");
    assert.match(page, /Crear mi perfil/, "sin perfil debe ofrecerse crearlo");
    assert.match(page, /Cambiar mi perfil/, "con perfil debe ofrecerse cambiarlo");
    assert.match(page, /savedProfile \? "edit" : "create"/, "sin perfil el onboarding abre en modo creación");
    assert.doesNotMatch(
      page,
      /profileFormOpen && savedProfile/,
      "la guarda no debe exigir perfil: era el callejón sin salida de quien saltó"
    );
  });

  it("el modo creación cancela sin tocar el plan, sin atajo de cuenta y marca «done» al terminar", () => {
    const component = read("src/components/Onboarding.tsx");
    assert.match(component, /"first" \| "edit" \| "create"/, "falta el modo creación");
    assert.match(
      component,
      /const skip = \(\) => \{[\s\S]*?if \(mode !== "first"\) \{\s*onDone\(\);\s*return;/,
      "en creación, salir es «Cancelar»: solo onDone, sin generar ni guardar"
    );
    assert.match(component, /mode === "first" \? "Saltar" : "Cancelar"/, "el botón debe decir «Cancelar» en creación");
    assert.match(
      component,
      /\{mode === "first" \? \(\s*<button[^>]*onClick=\{goToSignIn\}/,
      "el atajo «¿Ya tienes cuenta?» es solo de primera visita, no del modo creación"
    );
    assert.match(
      component,
      /if \(mode !== "edit"\) \{\s*try \{\s*markOnboardingSeen\(window\.localStorage, "done"\)/,
      "al crear el perfil el marcador pasa a «done»"
    );
  });

  it("el aviso honesto fuera de rango también aplica al crear el perfil tras saltar", () => {
    // La alternativa no depende del modo: el mismo finish() la ofrece.
    const form = validForm({
      age: 32,
      sex: "mujer",
      weightKg: 62,
      heightCm: 165,
      activity: "ligero",
      goal: "perder"
    });
    assert.notEqual(outOfRangeAlternative(form), null);
    const component = read("src/components/Onboarding.tsx");
    assert.match(
      component,
      /step < 2 \?[\s\S]*?: alternative \?/,
      "los botones de la alternativa fuera de rango no deben depender del modo"
    );
  });
});
