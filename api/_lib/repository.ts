// [P3] Acceso a datos en Neon Postgres.
//
// Las rutas no escriben SQL: usan este repositorio. La implementación
// real usa el driver HTTP de Neon (@neondatabase/serverless) y
// transacciones no interactivas para reemplazar el plan activo de forma
// atómica. Los tests inyectan un repositorio en memoria con la misma
// interfaz, así que la lógica de rutas se prueba sin base real.

import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import type {
  CloudPlanSnapshot,
  CloudState,
  MigrateResponse,
  SyncMeta
} from "../../src/lib/cloudState.js";
import type { PersonalProfile } from "../../src/lib/personalization.js";
import { readServerEnv } from "./env.js";
import { validateCloudPlan, validateProfile } from "./validation.js";

export interface SyncInput {
  deviceId: string;
  clientVersion: number;
}

export interface CloudRepository {
  getProfile(userId: string): Promise<PersonalProfile | null>;
  upsertProfile(userId: string, profile: PersonalProfile | null): Promise<PersonalProfile | null>;
  getActivePlan(userId: string): Promise<CloudPlanSnapshot | null>;
  replaceActivePlan(userId: string, state: CloudState, sync: SyncInput): Promise<SyncMeta>;
  getState(userId: string): Promise<{ state: CloudState | null; sync: SyncMeta | null }>;
  migrate(userId: string, state: CloudState, sync: SyncInput): Promise<MigrateResponse>;
  deleteUser(userId: string): Promise<void>;
}

type Sql = NeonQueryFunction<false, false>;
type Query = ReturnType<Sql>;

const SLOT_BY_MEAL: Record<string, string> = {
  desayuno: "breakfast",
  media_manana: "mid_morning",
  comida: "lunch",
  merienda: "snack",
  cena: "dinner"
};

const SEX_TO_DB: Record<PersonalProfile["sex"], string> = {
  mujer: "female",
  hombre: "male",
  otro: "other"
};

const ACTIVITY_TO_DB: Record<PersonalProfile["activity"], string> = {
  sedentario: "passive",
  ligero: "light",
  moderado: "active",
  activo: "very_active",
  muy_activo: "very_active"
};

const DIET_TO_DB: Record<PersonalProfile["diet"], string> = {
  omnivora: "omnivore",
  vegetariana: "vegetarian",
  vegana: "vegan",
  sin_gluten: "omnivore"
};

const addDaysISO = (iso: string, days: number): string => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const monthStartISO = (iso: string): string => `${iso.slice(0, 8)}01`;

const kcalTarget = (state: CloudState): number =>
  state.plan.input.customDailyTarget?.calories ??
  ({ pasivo: 2150, poco_activo: 2380, activo: 2690, muy_activo: 3070 } as const)[state.plan.input.lifestyle];

const proteinTarget = (state: CloudState): number | null =>
  state.plan.input.customDailyTarget?.protein ?? null;

function profileQueries(sql: Sql, userId: string, profile: PersonalProfile | null): Query[] {
  if (!profile) {
    return [sql`DELETE FROM profiles WHERE user_id = ${userId}`];
  }
  return [
    sql`
      INSERT INTO profiles (
        user_id, sex, age, height_cm, weight_kg, activity_level, goal,
        diet_type, allergies, kcal_target, protein_target_g,
        budget_eur_month, people_count, supermarket, profile_json, updated_at
      ) VALUES (
        ${userId}, ${SEX_TO_DB[profile.sex]}, ${profile.age}, ${profile.heightCm},
        ${profile.weightKg}, ${ACTIVITY_TO_DB[profile.activity]}, ${profile.goal},
        ${DIET_TO_DB[profile.diet]}, ${profile.allergies}, ${null}, ${null},
        ${profile.monthlyBudgetEur}, ${profile.people},
        ${profile.store === "consum" ? "consum" : "mercadona"},
        ${JSON.stringify(profile)}::jsonb, now()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        sex = EXCLUDED.sex,
        age = EXCLUDED.age,
        height_cm = EXCLUDED.height_cm,
        weight_kg = EXCLUDED.weight_kg,
        activity_level = EXCLUDED.activity_level,
        goal = EXCLUDED.goal,
        diet_type = EXCLUDED.diet_type,
        allergies = EXCLUDED.allergies,
        budget_eur_month = EXCLUDED.budget_eur_month,
        people_count = EXCLUDED.people_count,
        supermarket = EXCLUDED.supermarket,
        profile_json = EXCLUDED.profile_json,
        updated_at = now()
    `
  ];
}

function planQueries(
  sql: Sql,
  userId: string,
  state: CloudState,
  sync: SyncInput,
  options: { onlyIfNotMigrated: boolean }
): Query[] {
  const planId = crypto.randomUUID();
  const shoppingListId = crypto.randomUUID();
  const plan = state.plan;
  const month = monthStartISO(plan.startDate);
  const periodEnd = addDaysISO(plan.startDate, plan.input.days - 1);
  const queries: Query[] = [];

  if (options.onlyIfNotMigrated) {
    // Idempotencia de la migración: si sync_meta ya dice migrado, el
    // INSERT del plan no produce fila y todos los hijos (que cuelgan de
    // planId) quedan en no-op. La transacción completa sigue siendo
    // atómica y repetir POST /api/migrate no duplica datos.
    queries.push(sql`
      INSERT INTO sync_meta (
        user_id, device_id, client_version, last_sync_at,
        migrated_from_localstorage, migrated_at
      ) VALUES (${userId}, ${sync.deviceId}, ${sync.clientVersion}, now(), TRUE, now())
      ON CONFLICT (user_id) DO NOTHING
    `);
  } else {
    queries.push(sql`
      UPDATE plans SET status = 'archived'
      WHERE user_id = ${userId} AND status = 'active'
    `);
    queries.push(sql`
      INSERT INTO sync_meta (
        user_id, device_id, client_version, last_sync_at,
        migrated_from_localstorage, migrated_at
      ) VALUES (${userId}, ${sync.deviceId}, ${sync.clientVersion}, now(), FALSE, NULL)
      ON CONFLICT (user_id) DO UPDATE SET
        device_id = EXCLUDED.device_id,
        client_version = EXCLUDED.client_version,
        last_sync_at = now()
    `);
  }

  const planInsert = options.onlyIfNotMigrated
    ? sql`
        INSERT INTO plans (
          id, user_id, month, start_date, activity_level, diet_type,
          kcal_day, protein_g_day, cost_eur_month, status, version,
          input_json, state_json
        )
        SELECT
          ${planId}::uuid, ${userId}, ${month}::date, ${plan.startDate}::date,
          ${plan.input.lifestyle},
          ${state.profile ? DIET_TO_DB[state.profile.diet] : "omnivore"},
          ${kcalTarget(state)}, ${proteinTarget(state)},
          ${plan.totalEstimatedCost}, 'active',
          COALESCE((SELECT MAX(version) FROM plans WHERE user_id = ${userId} AND month = ${month}::date), 0) + 1,
          ${JSON.stringify(plan.input)}::jsonb,
          ${JSON.stringify(plan)}::jsonb
        WHERE NOT EXISTS (
          SELECT 1 FROM plans WHERE user_id = ${userId} AND status = 'active'
        )
        ON CONFLICT DO NOTHING
      `
    : sql`
        INSERT INTO plans (
          id, user_id, month, start_date, activity_level, diet_type,
          kcal_day, protein_g_day, cost_eur_month, status, version,
          input_json, state_json
        ) VALUES (
          ${planId}::uuid, ${userId}, ${month}::date, ${plan.startDate}::date,
          ${plan.input.lifestyle},
          ${state.profile ? DIET_TO_DB[state.profile.diet] : "omnivore"},
          ${kcalTarget(state)}, ${proteinTarget(state)},
          ${plan.totalEstimatedCost}, 'active',
          COALESCE((SELECT MAX(version) FROM plans WHERE user_id = ${userId} AND month = ${month}::date), 0) + 1,
          ${JSON.stringify(plan.input)}::jsonb,
          ${JSON.stringify(plan)}::jsonb
        )
      `;
  queries.push(planInsert);

  for (const day of plan.days) {
    const dayId = crypto.randomUUID();
    queries.push(sql`
      INSERT INTO plan_days (id, plan_id, day_date, day_index, is_eating_out)
      SELECT ${dayId}::uuid, id, ${day.date}::date, ${day.day}, ${day.isEatingOut}
      FROM plans WHERE id = ${planId}::uuid
      ON CONFLICT (plan_id, day_date) DO NOTHING
    `);
    for (const meal of day.meals) {
      queries.push(sql`
        INSERT INTO plan_meals (
          id, plan_day_id, slot, recipe_slug, recipe_title, servings,
          kcal, protein_g, ingredients, steps, done
        )
        SELECT
          ${crypto.randomUUID()}::uuid, pd.id, ${SLOT_BY_MEAL[meal.slot]},
          ${meal.recipeSlug}, ${meal.recipeTitle}, ${meal.servings},
          ${Math.round(meal.kcal)}, ${meal.proteinG},
          ${JSON.stringify(meal.ingredients)}::jsonb,
          ${JSON.stringify(meal.steps)}::jsonb, ${meal.done}
        FROM plan_days pd
        WHERE pd.id = ${dayId}::uuid
        ON CONFLICT (plan_day_id, slot) DO NOTHING
      `);
    }
  }

  if (!options.onlyIfNotMigrated) {
    queries.push(sql`DELETE FROM manual_overrides WHERE user_id = ${userId}`);
    queries.push(sql`DELETE FROM eating_out_days WHERE user_id = ${userId}`);
    queries.push(sql`
      UPDATE shopping_lists SET status = 'archived', updated_at = now()
      WHERE user_id = ${userId} AND status = 'open'
    `);
  }

  for (const [key, recipeSlug] of Object.entries(plan.overrides)) {
    queries.push(sql`
      INSERT INTO manual_overrides (
        user_id, plan_id, scope, field, original_value, new_value
      )
      SELECT ${userId}, id, 'meal', ${key}, NULL,
             ${JSON.stringify({ recipeSlug })}::jsonb
      FROM plans WHERE id = ${planId}::uuid
    `);
  }

  for (const eatOut of plan.eatOuts) {
    queries.push(sql`
      INSERT INTO eating_out_days (
        user_id, day_date, meal_slot, place, estimated_kcal
      )
      SELECT ${userId}, ${addDaysISO(plan.startDate, eatOut.day - 1)}::date,
             ${SLOT_BY_MEAL[eatOut.mealType]}, ${eatOut.preset}, ${Math.round(eatOut.calories)}
      FROM plans WHERE id = ${planId}::uuid
      ON CONFLICT (user_id, day_date, meal_slot) DO NOTHING
    `);
  }

  queries.push(sql`
    INSERT INTO shopping_lists (
      id, user_id, plan_id, period_start, period_end, supermarket,
      total_eur, status, updated_at
    )
    SELECT ${shoppingListId}::uuid, ${userId}, id, ${plan.startDate}::date,
           ${periodEnd}::date,
           ${state.profile?.store ?? "mercadona"},
           ${plan.totalEstimatedCost}, 'open', now()
    FROM plans WHERE id = ${planId}::uuid
    ON CONFLICT DO NOTHING
  `);

  for (const [foodId, packs] of Object.entries(plan.cart)) {
    queries.push(sql`
      INSERT INTO shopping_items (
        shopping_list_id, ingredient, quantity, unit, checked
      )
      SELECT id, ${foodId}, ${packs}, 'envase', ${plan.checkedItems[foodId] === true}
      FROM shopping_lists WHERE id = ${shoppingListId}::uuid
    `);
  }

  return queries;
}

const toSyncMeta = (row: Record<string, unknown> | undefined): SyncMeta | null => {
  if (!row) return null;
  const iso = (value: unknown): string | null =>
    value instanceof Date ? value.toISOString() : typeof value === "string" ? value : null;
  return {
    deviceId: typeof row.device_id === "string" ? row.device_id : null,
    clientVersion: Number(row.client_version ?? 0),
    lastSyncAt: iso(row.last_sync_at),
    migratedFromLocalStorage: row.migrated_from_localstorage === true,
    migratedAt: iso(row.migrated_at)
  };
};

export function createNeonRepository(databaseUrl: string): CloudRepository {
  const sql = neon(databaseUrl);

  const getSync = async (userId: string): Promise<SyncMeta | null> => {
    const rows = await sql`
      SELECT device_id, client_version, last_sync_at,
             migrated_from_localstorage, migrated_at
      FROM sync_meta WHERE user_id = ${userId}
    `;
    return toSyncMeta(rows[0] as Record<string, unknown> | undefined);
  };

  const repository: CloudRepository = {
    async getProfile(userId) {
      const rows = await sql`
        SELECT profile_json FROM profiles WHERE user_id = ${userId}
      `;
      const raw = (rows[0] as Record<string, unknown> | undefined)?.profile_json;
      return raw ? validateProfile(raw) : null;
    },

    async upsertProfile(userId, profile) {
      await sql.transaction(profileQueries(sql, userId, profile));
      return profile;
    },

    async getActivePlan(userId) {
      const rows = await sql`
        SELECT state_json FROM plans
        WHERE user_id = ${userId} AND status = 'active'
        ORDER BY generated_at DESC
        LIMIT 1
      `;
      const raw = (rows[0] as Record<string, unknown> | undefined)?.state_json;
      return raw ? validateCloudPlan(raw) : null;
    },

    async replaceActivePlan(userId, state, sync) {
      await sql.transaction([
        ...profileQueries(sql, userId, state.profile),
        ...planQueries(sql, userId, state, sync, { onlyIfNotMigrated: false })
      ]);
      const meta = await getSync(userId);
      if (!meta) throw new Error("No se pudo registrar la sincronización.");
      return meta;
    },

    async getState(userId) {
      const [profile, plan, sync] = await Promise.all([
        repository.getProfile(userId),
        repository.getActivePlan(userId),
        getSync(userId)
      ]);
      return {
        state: plan ? { profile, plan } : null,
        sync
      };
    },

    async migrate(userId, state, sync) {
      const before = await getSync(userId);
      if (before?.migratedFromLocalStorage) {
        const current = await repository.getState(userId);
        return { ...current, migrated: false, alreadyMigrated: true };
      }

      await sql.transaction([
        ...profileQueries(sql, userId, state.profile),
        ...planQueries(sql, userId, state, sync, { onlyIfNotMigrated: true })
      ]);
      const current = await repository.getState(userId);
      return {
        ...current,
        migrated: Boolean(current.state),
        alreadyMigrated: !current.state
      };
    },

    async deleteUser(userId) {
      // Cascada RGPD: user -> session/account/profiles/plans/listas.
      await sql`DELETE FROM "user" WHERE id = ${userId}`;
    }
  };

  return repository;
}

let repository: CloudRepository | null = null;

export function getRepository(): CloudRepository {
  if (!repository) {
    repository = createNeonRepository(readServerEnv().databaseUrl);
  }
  return repository;
}
