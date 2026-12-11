// Onboarding público [P2] — 3 pasos con perfil personalizado.
//
// Un usuario nuevo hereda decisiones que no tomó: la app abre con un
// plan ya generado con valores por defecto (1 persona, 30 días, 250 €,
// Pasivo, mediterránea/rápido) sin haber preguntado nada. El onboarding
// pregunta por su perfil en 3 pantallas y calcula su objetivo diario
// con Mifflin-St Jeor (ver src/lib/personalization.ts): TMB × factor
// de actividad + ajuste de objetivo (perder −500, mantener 0, ganar
// +300). Después, «Configura tu plan» enseña el perfil guardado y
// permite editarlo.
//
// Los 6 grupos del diseño (plan/onboarding-publico.md §5) se agrupan
// en 3 pantallas: 1) sobre ti (edad, sexo, peso, altura, actividad),
// 2) objetivo y cómo comes (objetivo, dieta, tienda, alergias),
// 3) tu plan (personas, presupuesto y resumen con el objetivo
// calculado). El paso 3 enseña el aviso honesto cuando el objetivo
// queda fuera del rango que el generador puede servir (~1400–3200
// kcal en 30/30 días ±5 %) y ofrece el modo heredado más cercano como
// alternativa explícita, no silenciosa.
//
// Reglas (heredadas de [0030-B1] y [0044-L2]):
// - Solo aparece en una instalación nueva: si ya existe un plan
//   (cualquiera de las claves de estado en localStorage), NO aparece y
//   el plan actual NO se borra ni se regenera.
// - Se puede saltar («Saltar»): se usa el plan por defecto y no vuelve
//   a aparecer (se guarda «skipped», igual que «done» al terminar).
// - Sin cuentas, sin obligar: saltar es una opción visible, no un
//   callejón sin salida.
// - [P4.1] Quien ya tiene cuenta tiene atajo visible («¿Ya tienes
//   cuenta? Iniciar sesión») que salta la puerta y aterriza en el
//   formulario de «Tu cuenta»: el onboarding nunca tapa el acceso.
// - [P2.1] Quien saltó la primera visita puede crear su perfil
//   después desde «Configura tu plan» («Crear mi perfil», modo
//   "create"): mismo flujo de 3 pasos, «Cancelar» deja el plan
//   intacto y sin atajo de cuenta (no es primera visita: ya está
//   dentro de la app y el acceso vive en «Tu cuenta»).
// - El paso y las respuestas sobreviven a una recarga: se restauran
//   del progreso guardado y se persisten en cada cambio.
// - Los números sin rellenar son "" (cadena vacía): la UI no inventa
//   datos del usuario. El paso 1 valida antes de avanzar; el paso 3
//   valida personas y presupuesto antes de generar.
// - La generación es síncrona y puede tardar (40–70 s con objetivos
//   altos en esta VM): al pulsar «Crear mi plan» se enseña primero el
//   estado de carga y se genera después, para que el aviso pinte.
import { useEffect, useState, type ReactNode } from "react";
import { usePlanner } from "../app/PlannerProvider";
import { LIFESTYLE_MODES } from "../types";
import {
  buildOnboardingInput,
  clearOnboardingProgress,
  formErrors,
  formToProfile,
  markOnboardingSeen,
  ONBOARDING_FORM_DEFAULTS,
  outOfRangeAlternative,
  profileToForm,
  readOnboardingProgress,
  shouldShowOnboarding,
  writeOnboardingProgress,
  writeProfile,
  type OnboardingFormState
} from "../lib/onboarding";
import {
  LEGACY_MODE_KCAL,
  personalize,
  type ActivityLevel,
  type DietChoice,
  type Goal,
  type PersonalProfile,
  type Sex,
  type StoreChain
} from "../lib/personalization";

const STEP_TITLES = ["Cuéntanos sobre ti", "Tu objetivo y cómo comes", "Tu plan"];

const ACTIVITY_OPTIONS: { id: ActivityLevel; label: string; description: string }[] = [
  { id: "sedentario", label: "Pasivo / Sedentario", description: "Sin ejercicio, trabajo de despacho" },
  { id: "ligero", label: "Poco activo", description: "Paseos y 1-2 días de ejercicio ligero a la semana" },
  { id: "moderado", label: "Activo", description: "Ejercicio 3-5 días a la semana" },
  { id: "activo", label: "Muy activo", description: "Entrenamiento intenso casi a diario" },
  { id: "muy_activo", label: "Deportista", description: "Entrenamiento muy intenso a diario o trabajo físico exigente" }
];

const GOAL_OPTIONS: { id: Goal; label: string; description: string }[] = [
  { id: "perder", label: "Perder peso", description: "Unas 500 kcal menos al día (alrededor de 0,5 kg por semana)" },
  { id: "mantener", label: "Mantener el peso", description: "Las mismas kcal que gastas cada día" },
  { id: "ganar", label: "Ganar peso", description: "Unas 300 kcal más al día" }
];

const DIET_OPTIONS: { id: DietChoice; label: string; description: string }[] = [
  { id: "omnivora", label: "Omnívora", description: "De todo" },
  { id: "vegetariana", label: "Vegetariana", description: "Sin carne ni pescado" },
  { id: "vegana", label: "Vegana", description: "Solo alimentos de origen vegetal" },
  { id: "sin_gluten", label: "Sin gluten", description: "Sin trigo, cebada ni centeno" }
];

const STORE_OPTIONS: { id: StoreChain; label: string; description: string }[] = [
  { id: "mercadona", label: "Mercadona", description: "Precios de Mercadona" },
  { id: "consum", label: "Consum", description: "Precios de Consum" }
];

const SEX_OPTIONS: { id: Sex; label: string }[] = [
  { id: "mujer", label: "Mujer" },
  { id: "hombre", label: "Hombre" },
  { id: "otro", label: "Otro" }
];

export function Onboarding({
  onDone,
  initialProfile,
  mode = "first"
}: {
  onDone: () => void;
  /** Perfil con el que se pre-rellena el formulario en modo edición. */
  initialProfile?: PersonalProfile;
  /** "first": primera visita (marca done/skipped, guarda el progreso).
   * "edit": editar el perfil desde «Configura tu plan» (no toca la
   * puerta ni el progreso; «Saltar» es «Cancelar»).
   * "create" [P2.1]: crear el perfil tras haber saltado la primera
   * visita, desde «Configura tu plan» (sin progreso ni atajo de
   * cuenta; «Cancelar» deja el plan intacto; al terminar marca
   * «done»). */
  mode?: "first" | "edit" | "create";
}) {
  const { generatePlanFromInput } = usePlanner();
  // [0044-L2] El flujo sobrevive a una recarga: el paso y las respuestas
  // se restauran del progreso guardado (o de los valores por defecto en
  // la primera visita) y se persisten en cada cambio, incluido el
  // montaje, para que una recarga sin haber tocado nada también reanude.
  const [initialProgress] = useState(() => {
    if (mode !== "first") return null;
    try {
      return readOnboardingProgress(window.localStorage);
    } catch {
      return null;
    }
  });
  const [step, setStep] = useState(initialProgress?.step ?? 0);
  const [form, setForm] = useState<OnboardingFormState>(
    initialProfile ? profileToForm(initialProfile) : (initialProgress?.form ?? ONBOARDING_FORM_DEFAULTS)
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (mode !== "first") return;
    writeOnboardingProgress(window.localStorage, { step, form });
  }, [step, form, mode]);

  const profile = formToProfile(form);
  const summary = profile ? personalize(profile) : null;
  const alternative = outOfRangeAlternative(form);

  const next = () => {
    const stepErrors = formErrors(form, step as 0 | 1 | 2);
    if (stepErrors.length > 0) {
      setErrors(stepErrors);
      return;
    }
    setErrors([]);
    setStep(step + 1);
  };

  const finish = (useLegacyAlternative: boolean) => {
    if (generating) return;
    const stepErrors = formErrors(form, 2);
    if (stepErrors.length > 0) {
      setErrors(stepErrors);
      return;
    }
    const input =
      useLegacyAlternative && alternative ? alternative : buildOnboardingInput(form);
    setGenerating(true);
    // La generación es síncrona y puede tardar (40–70 s con objetivos
    // altos): se deja pintar el aviso antes de generar, para que el
    // usuario sepa que la app está trabajando y no crea que se ha
    // quedado colgada.
    window.setTimeout(() => {
      generatePlanFromInput(input);
      if (profile) {
        writeProfile(window.localStorage, profile);
      }
      if (mode !== "edit") {
        try {
          markOnboardingSeen(window.localStorage, "done");
        } catch {
          // Sin almacenamiento el plan ya se generó en memoria: la puerta
          // volvería a enseñar el onboarding en la próxima visita, pero el
          // plan seguiría siendo el elegido.
        }
      }
      if (mode === "first") {
        clearOnboardingProgress(window.localStorage);
      }
      onDone();
    }, 60);
  };

  const skip = () => {
    // [P2.1] En edición y en creación tras saltar, salir es
    // «Cancelar»: no se genera plan ni se guarda perfil, el plan
    // actual queda intacto.
    if (mode !== "first") {
      onDone();
      return;
    }
    try {
      markOnboardingSeen(window.localStorage, "skipped");
    } catch {
      // Sin almacenamiento no se puede recordar el salto.
    }
    clearOnboardingProgress(window.localStorage);
    onDone();
  };

  // [P4.1] Atajo para quien ya tiene cuenta (dispositivo nuevo, sesión
  // caducada o caché limpia): el onboarding no debe tapar el acceso.
  // Equivale a saltar, pero aterriza en «Tu cuenta» con el formulario
  // de acceso; al entrar, el plan se hidrata desde la nube igual que
  // siempre (la nube manda sobre el plan local por defecto).
  const goToSignIn = () => {
    skip();
    window.location.hash = "cuenta";
    window.setTimeout(() => {
      document.getElementById("cuenta")?.scrollIntoView({ behavior: "smooth" });
    }, 60);
  };

  if (generating) {
    return (
      <div className="page">
        <section className="section-card onboarding" aria-labelledby="onboarding-generating">
          <p className="hero-kicker">
            <span>Creando tu plan</span>
          </p>
          <h1 id="onboarding-generating">Generando tu plan de 30 días…</h1>
          <p role="status">
            Estamos eligiendo las recetas de tu mes. Puede tardar unos segundos; con objetivos altos, hasta un minuto.
            No cierres la página.
          </p>
        </section>
      </div>
    );
  }

  const setNumber = (field: "age" | "weightKg" | "heightCm" | "monthlyBudget") => (value: string) => {
    setForm((current) => ({
      ...current,
      [field]: value === "" ? "" : Number(value)
    }));
  };

  return (
    <div className="page">
      <section className="section-card onboarding" aria-labelledby="onboarding-title">
        <p className="hero-kicker">
          <span>Empezamos tu plan</span>
          <span>
            Paso {step + 1} de 3
          </span>
        </p>
        <h1 id="onboarding-title">{STEP_TITLES[step]}</h1>
        <p>
          Tres pasos y tu plan mensual estará listo, con las calorías calculadas para ti. Puedes cambiarlo luego en Configura tu plan.
        </p>

        {errors.length > 0 ? (
          <div className="notice notice--bad" role="alert">
            {errors.map((error) => (
              <p key={error}>{error}</p>
            ))}
          </div>
        ) : null}

        {step === 0 ? (
          <>
            <div className="onboarding__fields">
              <div className="form-group">
                <label htmlFor="onboarding-age">Edad (años)</label>
                <input
                  id="onboarding-age"
                  type="number"
                  min={14}
                  max={90}
                  inputMode="numeric"
                  value={form.age}
                  onChange={(event) => setNumber("age")(event.target.value)}
                />
              </div>
              <div className="form-group">
                <label htmlFor="onboarding-weight">Peso (kg)</label>
                <input
                  id="onboarding-weight"
                  type="number"
                  min={35}
                  max={250}
                  inputMode="decimal"
                  value={form.weightKg}
                  onChange={(event) => setNumber("weightKg")(event.target.value)}
                />
              </div>
              <div className="form-group">
                <label htmlFor="onboarding-height">Altura (cm)</label>
                <input
                  id="onboarding-height"
                  type="number"
                  min={130}
                  max={220}
                  inputMode="numeric"
                  value={form.heightCm}
                  onChange={(event) => setNumber("heightCm")(event.target.value)}
                />
              </div>
            </div>
            <div className="form-group">
              <span id="onboarding-sex-label">Sexo</span>
              <div className="chip-row" role="group" aria-labelledby="onboarding-sex-label">
                {SEX_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`chip${form.sex === option.id ? " chip--active" : ""}`}
                    aria-pressed={form.sex === option.id}
                    onClick={() => setForm((current) => ({ ...current, sex: option.id }))}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="helper-text">
                Si eliges «Otro», se usa el punto medio de ambas fórmulas, porque no hay una ecuación validada.
              </p>
            </div>
            <div className="form-group">
              <span id="onboarding-activity-label">¿Cómo es tu día a día?</span>
              <div className="onboarding__options" role="group" aria-labelledby="onboarding-activity-label">
                {ACTIVITY_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`onboarding__option${form.activity === option.id ? " onboarding__option--active" : ""}`}
                    aria-pressed={form.activity === option.id}
                    onClick={() => setForm((current) => ({ ...current, activity: option.id }))}
                  >
                    <span>{option.label}</span>
                    <span>{option.description}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <div className="form-group">
              <span id="onboarding-goal-label">¿Cuál es tu objetivo?</span>
              <div className="onboarding__options" role="group" aria-labelledby="onboarding-goal-label">
                {GOAL_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`onboarding__option${form.goal === option.id ? " onboarding__option--active" : ""}`}
                    aria-pressed={form.goal === option.id}
                    onClick={() => setForm((current) => ({ ...current, goal: option.id }))}
                  >
                    <span>{option.label}</span>
                    <span>{option.description}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="form-group">
              <span id="onboarding-diet-label">¿Cómo comes?</span>
              <div className="onboarding__options" role="group" aria-labelledby="onboarding-diet-label">
                {DIET_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`onboarding__option${form.diet === option.id ? " onboarding__option--active" : ""}`}
                    aria-pressed={form.diet === option.id}
                    onClick={() => setForm((current) => ({ ...current, diet: option.id }))}
                  >
                    <span>{option.label}</span>
                    <span>{option.description}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="form-group">
              <span id="onboarding-store-label">¿Dónde compras?</span>
              <div className="chip-row" role="group" aria-labelledby="onboarding-store-label">
                {STORE_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`chip${form.store === option.id ? " chip--active" : ""}`}
                    aria-pressed={form.store === option.id}
                    onClick={() => setForm((current) => ({ ...current, store: option.id }))}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="helper-text">
                En la v1 los precios de la compra son de Mercadona; tu tienda se guarda para cuando llegue Consum.
              </p>
            </div>
            <div className="form-group">
              <label htmlFor="onboarding-allergies">Alergias (opcional)</label>
              <input
                id="onboarding-allergies"
                type="text"
                placeholder="gluten, soja..."
                value={form.allergies}
                onChange={(event) => setForm((current) => ({ ...current, allergies: event.target.value }))}
              />
              <p className="helper-text">Separa las alergias con comas. Las recetas que las lleven no se servirán.</p>
            </div>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <div className="form-group">
              <span id="onboarding-people-label">¿Cuántas personas comen?</span>
              <div className="chip-row" role="group" aria-labelledby="onboarding-people-label">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((count) => (
                  <button
                    key={count}
                    type="button"
                    className={`chip${form.people === count ? " chip--active" : ""}`}
                    aria-pressed={form.people === count}
                    onClick={() => setForm((current) => ({ ...current, people: count }))}
                  >
                    {count} {count === 1 ? "persona" : "personas"}
                  </button>
                ))}
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="onboarding-budget">Presupuesto por persona y mes (€)</label>
              <input
                id="onboarding-budget"
                type="number"
                min={80}
                step={10}
                value={form.monthlyBudget}
                onChange={(event) => setNumber("monthlyBudget")(event.target.value)}
              />
              <p className="helper-text">Es el presupuesto que usa el plan para elegir recetas. 250 € es el valor por defecto.</p>
            </div>
            {summary ? (
              <div className="form-group">
                <span id="onboarding-summary-label">Tu objetivo</span>
                <dl className="onboarding__summary" aria-labelledby="onboarding-summary-label">
                  <div>
                    <dt>Metabolismo basal (TMB)</dt>
                    <dd>{summary.target.bmr} kcal/día</dd>
                  </div>
                  <div>
                    <dt>Gasto total con tu actividad</dt>
                    <dd>{summary.target.tdee} kcal/día</dd>
                  </div>
                  <div>
                    <dt>Tu objetivo</dt>
                    <dd>{summary.target.calories} kcal/día</dd>
                  </div>
                  <div>
                    <dt>Proteína</dt>
                    <dd>{summary.target.proteinG} g/día</dd>
                  </div>
                  <div>
                    <dt>Hidratos</dt>
                    <dd>{summary.target.carbsG} g/día</dd>
                  </div>
                  <div>
                    <dt>Grasa</dt>
                    <dd>{summary.target.fatG} g/día</dd>
                  </div>
                  <div>
                    <dt>Modo de recetas</dt>
                    <dd>{LIFESTYLE_MODES[summary.target.nearestMode].label}</dd>
                  </div>
                </dl>
                {summary.target.warnings.map((warning) => (
                  <p key={warning} className="notice notice--warn" role="status">
                    {warning}
                  </p>
                ))}
              </div>
            ) : (
              <p className="notice notice--bad" role="alert">
                Revisa tus datos personales del paso 1 para calcular tu objetivo.
              </p>
            )}
          </>
        ) : null}

        <div className="toolbar">
          {step > 0 ? (
            <button
              className="btn"
              type="button"
              onClick={() => {
                setErrors([]);
                setStep(step - 1);
              }}
            >
              Atrás
            </button>
          ) : null}
          {step < 2 ? (
            <button className="btn btn--primary" type="button" onClick={next}>
              Continuar
            </button>
          ) : alternative ? (
            <>
              <button className="btn btn--primary" type="button" onClick={() => finish(true)}>
                Usar el modo {LIFESTYLE_MODES[alternative.lifestyle].label} (
                {LEGACY_MODE_KCAL[alternative.lifestyle]} kcal)
              </button>
              <button className="btn" type="button" onClick={() => finish(false)}>
                Crear mi plan con {summary?.target.calories} kcal igualmente
              </button>
            </>
          ) : (
            <button className="btn btn--primary" type="button" onClick={() => finish(false)}>
              Crear mi plan
            </button>
          )}
          <button className="btn btn--ghost" type="button" onClick={skip}>
            {mode === "first" ? "Saltar" : "Cancelar"}
          </button>
          {mode === "first" ? (
            <button className="btn btn--ghost" type="button" onClick={goToSignIn}>
              ¿Ya tienes cuenta? Iniciar sesión
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}

// Puerta del onboarding: solo lo enseña en una instalación nueva (ver
// shouldShowOnboarding). En cualquier otro caso renderiza los hijos tal
// cual, sin tocar nada. Vive dentro de PlannerProvider (Onboarding usa
// usePlanner), así que en App.tsx va dentro del proveedor y fuera del
// router: el router solo se monta cuando hay plan que enseñar.
export function OnboardingGate({ children }: { children: ReactNode }) {
  const [show, setShow] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && shouldShowOnboarding(window.localStorage);
    } catch {
      return false;
    }
  });
  if (!show) return <>{children}</>;
  return <Onboarding onDone={() => setShow(false)} />;
}
