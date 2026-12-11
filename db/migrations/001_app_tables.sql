-- [P3] Tablas propias de la aplicación (diseño login-postgres.md §5.2).
--
-- Orden de aplicación cuando exista la base Neon:
--   1. npx auth@latest migrate --config ./api/_lib/auth.ts --yes
--      (crea "user", "session", "account" y "verification")
--   2. psql "$DATABASE_URL_UNPOOLED" -f db/migrations/001_app_tables.sql
--
-- Es idempotente (IF NOT EXISTS) para poder re-ejecutarla sin daño.
-- Todas las tablas cuelgan de "user" con ON DELETE CASCADE: borrar la
-- cuenta (DELETE /api/me) borra sesiones, perfil, planes y listas.

CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  sex TEXT CHECK (sex IN ('female', 'male', 'other')),
  age INTEGER CHECK (age BETWEEN 18 AND 90),
  height_cm NUMERIC(5,1),
  weight_kg NUMERIC(5,1),
  activity_level TEXT CHECK (activity_level IN ('passive', 'light', 'active', 'very_active')),
  goal TEXT CHECK (goal IN ('perder', 'mantener', 'ganar')),
  diet_type TEXT NOT NULL DEFAULT 'omnivore'
    CHECK (diet_type IN ('omnivore', 'vegetarian', 'vegan')),
  allergies TEXT[] NOT NULL DEFAULT '{}',
  kcal_target INTEGER,
  protein_target_g INTEGER,
  budget_eur_month NUMERIC(8,2) NOT NULL DEFAULT 250,
  people_count INTEGER NOT NULL DEFAULT 1 CHECK (people_count BETWEEN 1 AND 8),
  supermarket TEXT NOT NULL DEFAULT 'mercadona'
    CHECK (supermarket IN ('mercadona', 'consum')),
  -- Perfil exacto del cliente (PersonalProfile) para reconstruirlo sin
  -- pérdida; las columnas anteriores son la proyección consultable.
  profile_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plans (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  month DATE NOT NULL,
  start_date DATE NOT NULL,
  activity_level TEXT NOT NULL
    CHECK (activity_level IN ('pasivo', 'poco_activo', 'activo', 'muy_activo')),
  diet_type TEXT NOT NULL DEFAULT 'omnivore'
    CHECK (diet_type IN ('omnivore', 'vegetarian', 'vegan')),
  kcal_day INTEGER NOT NULL,
  protein_g_day INTEGER,
  cost_eur_month NUMERIC(8,2),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  version INTEGER NOT NULL DEFAULT 1,
  -- Entrada del generador y snapshot completo del estado local: con
  -- state_json la nube puede devolver el plan tal cual al cliente.
  input_json JSONB NOT NULL,
  state_json JSONB NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, month, version)
);

CREATE UNIQUE INDEX IF NOT EXISTS plans_one_active_per_user
  ON plans (user_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS plans_user_month_idx ON plans (user_id, month);

CREATE TABLE IF NOT EXISTS plan_days (
  id UUID PRIMARY KEY,
  plan_id UUID NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  day_date DATE NOT NULL,
  day_index INTEGER NOT NULL CHECK (day_index BETWEEN 1 AND 31),
  is_eating_out BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (plan_id, day_date)
);

CREATE TABLE IF NOT EXISTS plan_meals (
  id UUID PRIMARY KEY,
  plan_day_id UUID NOT NULL REFERENCES plan_days(id) ON DELETE CASCADE,
  slot TEXT NOT NULL CHECK (slot IN ('breakfast', 'mid_morning', 'lunch', 'snack', 'dinner')),
  recipe_slug TEXT NOT NULL,
  -- Instantánea: si el catálogo cambia, el plan guardado no se mueve.
  recipe_title TEXT NOT NULL,
  servings NUMERIC(5,2) NOT NULL DEFAULT 1,
  kcal INTEGER NOT NULL DEFAULT 0,
  protein_g NUMERIC(6,1) NOT NULL DEFAULT 0,
  ingredients JSONB NOT NULL DEFAULT '[]'::jsonb,
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  done BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (plan_day_id, slot)
);

CREATE TABLE IF NOT EXISTS manual_overrides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES plans(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  field TEXT NOT NULL,
  original_value JSONB,
  new_value JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS manual_overrides_user_idx
  ON manual_overrides (user_id, plan_id);

CREATE TABLE IF NOT EXISTS eating_out_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  day_date DATE NOT NULL,
  meal_slot TEXT NOT NULL CHECK (meal_slot IN ('lunch', 'dinner')),
  place TEXT,
  estimated_kcal INTEGER CHECK (estimated_kcal BETWEEN 300 AND 2500),
  UNIQUE (user_id, day_date, meal_slot)
);

CREATE TABLE IF NOT EXISTS shopping_lists (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES plans(id) ON DELETE SET NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  supermarket TEXT NOT NULL DEFAULT 'mercadona'
    CHECK (supermarket IN ('mercadona', 'consum')),
  total_eur NUMERIC(8,2),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS shopping_lists_one_open_per_user
  ON shopping_lists (user_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS shopping_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shopping_list_id UUID NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
  ingredient TEXT NOT NULL,
  quantity NUMERIC(10,2) NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'envase',
  price_eur NUMERIC(8,2),
  checked BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS shopping_items_list_idx
  ON shopping_items (shopping_list_id);

CREATE TABLE IF NOT EXISTS sync_meta (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  device_id TEXT,
  client_version INTEGER NOT NULL DEFAULT 0,
  last_sync_at TIMESTAMPTZ,
  migrated_from_localstorage BOOLEAN NOT NULL DEFAULT FALSE,
  migrated_at TIMESTAMPTZ
);
