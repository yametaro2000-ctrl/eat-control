-- ============================================================================
-- Meal Compass - Initial Database Schema (Supabase PostgreSQL + RLS)
-- Timezone: Asia/Tokyo | Currency: JPY | Energy: kcal | Weight: g / kg
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 更新日時自動更新トリガー関数
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ----------------------------------------------------------------------------
-- 1. profiles (ユーザー情報)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,

  -- 身体情報
  birth_date DATE,
  biological_sex TEXT CHECK (biological_sex IN ('male', 'female', 'other')),
  height_cm NUMERIC(5,1) CHECK (height_cm IS NULL OR (height_cm >= 80 AND height_cm <= 250)),
  current_weight_kg NUMERIC(5,2) CHECK (current_weight_kg IS NULL OR (current_weight_kg >= 20 AND current_weight_kg <= 300)),
  body_fat_pct NUMERIC(4,1) CHECK (body_fat_pct IS NULL OR (body_fat_pct >= 2 AND body_fat_pct <= 70)),
  target_weight_kg NUMERIC(5,2) CHECK (target_weight_kg IS NULL OR (target_weight_kg >= 20 AND target_weight_kg <= 300)),
  target_date DATE,

  -- 生活習慣
  work_activity_level TEXT CHECK (work_activity_level IN ('sedentary', 'standing', 'active')) DEFAULT 'sedentary',
  exercise_days_per_week INTEGER DEFAULT 0 CHECK (exercise_days_per_week >= 0 AND exercise_days_per_week <= 7),
  exercise_minutes_per_session INTEGER DEFAULT 0 CHECK (exercise_minutes_per_session >= 0 AND exercise_minutes_per_session <= 480),
  exercise_description TEXT,
  average_daily_steps INTEGER DEFAULT 5000 CHECK (average_daily_steps >= 0 AND average_daily_steps <= 100000),
  average_sleep_hours NUMERIC(3,1) DEFAULT 7.0 CHECK (average_sleep_hours >= 0 AND average_sleep_hours <= 24),
  usual_meals_per_day INTEGER DEFAULT 3 CHECK (usual_meals_per_day >= 1 AND usual_meals_per_day <= 8),

  -- 食事に関する情報
  favorite_foods TEXT[] NOT NULL DEFAULT '{}',
  disliked_foods TEXT[] NOT NULL DEFAULT '{}',
  allergies TEXT[] NOT NULL DEFAULT '{}',
  dietary_restrictions TEXT[] NOT NULL DEFAULT '{}',
  home_cooking_frequency TEXT DEFAULT 'sometimes',
  dining_out_frequency TEXT DEFAULT 'sometimes',
  convenience_store_frequency TEXT DEFAULT 'sometimes',
  preferred_convenience_stores TEXT[] NOT NULL DEFAULT '{}',
  preferred_restaurant_chains TEXT[] NOT NULL DEFAULT '{}',
  prefecture TEXT DEFAULT '東京都',
  monthly_food_budget_jpy INTEGER DEFAULT 45000 CHECK (monthly_food_budget_jpy >= 0),
  per_meal_budget_jpy INTEGER DEFAULT 800 CHECK (per_meal_budget_jpy >= 0),

  -- 健康に関する任意設定・安全判定フラグ
  health_preferences JSONB NOT NULL DEFAULT '{
    "reduceSalt": false,
    "reduceFat": false,
    "reduceSaturatedFat": false,
    "increaseFiber": false,
    "maintainMuscle": false,
    "doctorOrderedTargets": "",
    "otherNotes": "",
    "isPregnantOrNursing": false,
    "isUnderMedicalTreatment": false
  }'::jsonb,

  -- API費用管理・プライバシー同意
  monthly_api_budget_jpy INTEGER NOT NULL DEFAULT 1500 CHECK (monthly_api_budget_jpy >= 0),
  stop_ai_on_budget_reached BOOLEAN NOT NULL DEFAULT TRUE,
  ai_image_consent_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  ai_image_consent_at TIMESTAMPTZ,

  -- 外部連携設定
  google_sheet_id TEXT,
  auto_sync_sheets BOOLEAN NOT NULL DEFAULT FALSE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. diet_goals (減量目標と過去の目標変更履歴)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.diet_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,

  start_date DATE NOT NULL,
  target_date DATE NOT NULL,
  start_weight_kg NUMERIC(5,2) NOT NULL,
  target_weight_kg NUMERIC(5,2) NOT NULL,

  bmr_kcal NUMERIC(7,2) NOT NULL,
  bmr_formula TEXT NOT NULL DEFAULT 'Mifflin-St Jeor',
  activity_factor NUMERIC(4,2) NOT NULL,
  tdee_kcal NUMERIC(7,2) NOT NULL,

  total_deficit_kcal NUMERIC(10,2) NOT NULL,
  daily_deficit_kcal NUMERIC(7,2) NOT NULL,
  diet_deficit_kcal NUMERIC(7,2) NOT NULL,
  additional_exercise_kcal NUMERIC(7,2) NOT NULL DEFAULT 0,
  target_daily_calories_kcal NUMERIC(7,2) NOT NULL,
  weekly_weight_loss_kg NUMERIC(5,3) NOT NULL,
  monthly_weight_loss_kg NUMERIC(5,3) NOT NULL,

  safety_status TEXT NOT NULL CHECK (safety_status IN ('safe', 'caution', 'blocked')),
  safety_notes TEXT[] NOT NULL DEFAULT '{}',
  change_reason TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_diet_goals_user_active ON public.diet_goals(user_id, is_active);
CREATE TRIGGER trg_diet_goals_updated_at
  BEFORE UPDATE ON public.diet_goals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. nutrition_targets (栄養目標 - PFC含む)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nutrition_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,

  -- PFC設定モード: auto | ratio | weight_based
  pfc_mode TEXT NOT NULL CHECK (pfc_mode IN ('auto', 'ratio', 'weight_based')) DEFAULT 'auto',
  target_calories_kcal NUMERIC(7,2) NOT NULL,

  -- PFC目標比率（0-100%）
  protein_ratio_pct NUMERIC(5,2) NOT NULL,
  fat_ratio_pct NUMERIC(5,2) NOT NULL,
  carb_ratio_pct NUMERIC(5,2) NOT NULL,

  -- PFC目標グラム数（内部精度保持）
  protein_g NUMERIC(7,3) NOT NULL,
  fat_g NUMERIC(7,3) NOT NULL,
  carb_g NUMERIC(7,3) NOT NULL,

  -- 体重基準モード設定
  weight_basis_type TEXT CHECK (weight_basis_type IN ('current', 'target', 'reference')),
  protein_g_per_kg NUMERIC(4,2),
  fat_input_mode TEXT CHECK (fat_input_mode IN ('ratio', 'grams')),

  -- その他主要・詳細目標（JSONBで基準区分: RDA/AI/DG/UL/custom を保持）
  nutrient_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  reference_source TEXT NOT NULL DEFAULT '厚生労働省「日本人の食事摂取基準（2025年版）」',

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_nutrition_targets_user_active ON public.nutrition_targets(user_id, is_active);
CREATE TRIGGER trg_nutrition_targets_updated_at
  BEFORE UPDATE ON public.nutrition_targets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. daily_logs (未記録日と明示的に食事をしていない日の区別)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('recorded', 'explicit_no_meal', 'unrecorded')) DEFAULT 'recorded',
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, log_date)
);

CREATE TRIGGER trg_daily_logs_updated_at
  BEFORE UPDATE ON public.daily_logs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. food_master (日本食品標準成分表ベース食品データ)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.food_master (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  food_code TEXT UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('raw', 'cooked', 'boiled', 'grilled', 'fried', 'dried', 'ready_to_eat')) DEFAULT 'cooked',
  default_serving_g NUMERIC(7,2) NOT NULL DEFAULT 100,
  estimated_unit_price_per_100g_jpy NUMERIC(8,2),

  -- 100gあたり栄養成分（不明はNULL）
  calories_kcal NUMERIC(7,2),
  protein_g NUMERIC(7,3),
  fat_g NUMERIC(7,3),
  carb_g NUMERIC(7,3),
  sugar_g NUMERIC(7,3),
  fiber_g NUMERIC(7,3),
  salt_g NUMERIC(7,3),
  saturated_fat_g NUMERIC(7,3),

  calcium_mg NUMERIC(8,2),
  iron_mg NUMERIC(8,2),
  zinc_mg NUMERIC(8,2),
  magnesium_mg NUMERIC(8,2),
  potassium_mg NUMERIC(8,2),
  vitamin_a_ug NUMERIC(8,2),
  vitamin_b1_mg NUMERIC(8,3),
  vitamin_b2_mg NUMERIC(8,3),
  vitamin_b6_mg NUMERIC(8,3),
  vitamin_b12_ug NUMERIC(8,3),
  vitamin_c_mg NUMERIC(8,2),
  vitamin_d_ug NUMERIC(8,2),
  vitamin_e_mg NUMERIC(8,2),
  folate_ug NUMERIC(8,2),
  cholesterol_mg NUMERIC(8,2),
  water_g NUMERIC(7,2),
  alcohol_g NUMERIC(7,2),

  source_name TEXT NOT NULL DEFAULT '文部科学省 日本食品標準成分表（八訂）増補2023年',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_food_master_name ON public.food_master USING gin (to_tsvector('simple', name));
CREATE TRIGGER trg_food_master_updated_at
  BEFORE UPDATE ON public.food_master
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. product_master & product_prices (市販商品キャッシュ・価格履歴)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_master (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  jan_code TEXT,
  product_name TEXT NOT NULL,
  brand_or_maker TEXT,
  store_chain TEXT,
  net_weight_g NUMERIC(8,2),
  sales_region TEXT,
  match_confidence NUMERIC(4,3) CHECK (match_confidence IS NULL OR (match_confidence >= 0 AND match_confidence <= 1)),

  -- 1食/1商品あたり公式栄養成分（不明はNULL）
  official_calories_kcal NUMERIC(7,2),
  protein_g NUMERIC(7,3),
  fat_g NUMERIC(7,3),
  carb_g NUMERIC(7,3),
  sugar_g NUMERIC(7,3),
  fiber_g NUMERIC(7,3),
  salt_g NUMERIC(7,3),
  saturated_fat_g NUMERIC(7,3),
  extra_nutrients JSONB NOT NULL DEFAULT '{}'::jsonb,

  source_url TEXT,
  source_fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cache_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_product_master_jan ON public.product_master(jan_code);
CREATE INDEX idx_product_master_store ON public.product_master(store_chain);
CREATE TRIGGER trg_product_master_updated_at
  BEFORE UPDATE ON public.product_master
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.product_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.product_master(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  price_tax_included_jpy INTEGER NOT NULL CHECK (price_tax_included_jpy >= 0),
  sales_region TEXT,
  store_name TEXT,
  price_source TEXT NOT NULL CHECK (price_source IN ('manual', 'receipt', 'package', 'official', 'history', 'unit_estimate', 'ai_estimate')),
  observed_at DATE NOT NULL DEFAULT CURRENT_DATE,
  source_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_product_prices_product ON public.product_prices(product_id, observed_at DESC);

-- ----------------------------------------------------------------------------
-- 7. ingredient_prices (自炊食材の購入単価マスタ・ユーザー別)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ingredient_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ingredient_name TEXT NOT NULL,
  food_master_id UUID REFERENCES public.food_master(id) ON DELETE SET NULL,
  price_per_100g_jpy NUMERIC(8,2) NOT NULL CHECK (price_per_100g_jpy >= 0),
  purchased_package_price_jpy INTEGER,
  purchased_package_weight_g NUMERIC(8,2),
  store_name TEXT,
  purchased_at DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, ingredient_name)
);

CREATE TRIGGER trg_ingredient_prices_updated_at
  BEFORE UPDATE ON public.ingredient_prices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. meals, meal_images, meal_items, nutrition_records
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  eaten_at TIMESTAMPTZ NOT NULL,
  meal_date DATE NOT NULL,
  meal_type TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack', 'late_night', 'drink', 'other')),
  title TEXT NOT NULL,
  store_name TEXT,
  cost_category TEXT NOT NULL CHECK (cost_category IN ('home_cooking', 'convenience_store', 'supermarket', 'dining_out', 'delivery', 'cafe', 'drink', 'sweets', 'alcohol', 'other')) DEFAULT 'home_cooking',

  -- 公式カロリーとPFC換算カロリーを分離保持
  official_calories_kcal NUMERIC(8,2),
  pfc_calculated_calories_kcal NUMERIC(8,2),
  total_protein_g NUMERIC(8,3),
  total_fat_g NUMERIC(8,3),
  total_carb_g NUMERIC(8,3),
  total_sugar_g NUMERIC(8,3),
  total_fiber_g NUMERIC(8,3),
  total_salt_g NUMERIC(8,3),
  total_saturated_fat_g NUMERIC(8,3),
  extra_nutrients JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- 推定値 vs 確定値の区別
  is_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  has_estimated_values BOOLEAN NOT NULL DEFAULT TRUE,
  consumption_ratio NUMERIC(4,3) NOT NULL DEFAULT 1.000 CHECK (consumption_ratio >= 0 AND consumption_ratio <= 2),

  -- 食費（実支払と消費原価を明確に区別）
  actual_paid_jpy INTEGER CHECK (actual_paid_jpy IS NULL OR actual_paid_jpy >= 0),
  consumed_cost_jpy INTEGER CHECK (consumed_cost_jpy IS NULL OR consumed_cost_jpy >= 0),
  cost_source TEXT NOT NULL CHECK (cost_source IN ('manual', 'receipt', 'package', 'official', 'history', 'unit_estimate', 'ai_estimate', 'unknown')) DEFAULT 'unknown',

  notes TEXT,
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  ai_analysis_id UUID,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_meals_user_date ON public.meals(user_id, meal_date DESC, eaten_at DESC);
CREATE TRIGGER trg_meals_updated_at
  BEFORE UPDATE ON public.meals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.meal_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  meal_id UUID REFERENCES public.meals(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  image_sha256 TEXT NOT NULL,
  image_kind TEXT NOT NULL CHECK (image_kind IN ('meal', 'package', 'nutrition_label', 'receipt', 'barcode')) DEFAULT 'meal',
  dish_group_id TEXT,
  is_duplicate_angle BOOLEAN NOT NULL DEFAULT FALSE,
  captured_at TIMESTAMPTZ,
  width_px INTEGER,
  height_px INTEGER,
  file_size_bytes INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_meal_images_meal ON public.meal_images(meal_id);
CREATE INDEX idx_meal_images_hash ON public.meal_images(user_id, image_sha256);

CREATE TABLE IF NOT EXISTS public.meal_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  meal_id UUID NOT NULL REFERENCES public.meals(id) ON DELETE CASCADE,

  name TEXT NOT NULL,
  item_kind TEXT NOT NULL CHECK (item_kind IN ('dish', 'ingredient', 'product', 'condiment', 'drink')) DEFAULT 'ingredient',
  cooking_state TEXT NOT NULL CHECK (cooking_state IN ('raw', 'cooked', 'boiled', 'grilled', 'fried', 'dried', 'ready_to_eat')) DEFAULT 'cooked',
  cooking_method TEXT,

  base_weight_g NUMERIC(8,2) NOT NULL CHECK (base_weight_g >= 0),
  portion_multiplier NUMERIC(5,3) NOT NULL DEFAULT 1.000 CHECK (portion_multiplier >= 0),
  consumed_ratio NUMERIC(4,3) NOT NULL DEFAULT 1.000 CHECK (consumed_ratio >= 0 AND consumed_ratio <= 2),
  effective_weight_g NUMERIC(8,2) NOT NULL CHECK (effective_weight_g >= 0),

  food_master_id UUID REFERENCES public.food_master(id) ON DELETE SET NULL,
  product_master_id UUID REFERENCES public.product_master(id) ON DELETE SET NULL,

  -- 栄養データ取得優先順位 (1〜5)
  nutrition_source_priority SMALLINT NOT NULL CHECK (nutrition_source_priority BETWEEN 1 AND 5) DEFAULT 5,
  nutrition_source_label TEXT NOT NULL DEFAULT 'AIによる一般的な推定',
  is_estimated BOOLEAN NOT NULL DEFAULT TRUE,

  -- 原価情報（食べ残し前の購入・使用原価）
  estimated_cost_jpy INTEGER CHECK (estimated_cost_jpy IS NULL OR estimated_cost_jpy >= 0),
  cost_source TEXT NOT NULL CHECK (cost_source IN ('manual', 'receipt', 'package', 'official', 'history', 'unit_estimate', 'ai_estimate', 'unknown')) DEFAULT 'unknown',

  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_meal_items_meal ON public.meal_items(meal_id);
CREATE TRIGGER trg_meal_items_updated_at
  BEFORE UPDATE ON public.meal_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.nutrition_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  meal_item_id UUID NOT NULL REFERENCES public.meal_items(id) ON DELETE CASCADE,

  -- 不明な栄養成分はNULL（0にしない）
  official_calories_kcal NUMERIC(8,2),
  pfc_calories_kcal NUMERIC(8,2),
  protein_g NUMERIC(8,3),
  fat_g NUMERIC(8,3),
  carb_g NUMERIC(8,3),
  sugar_g NUMERIC(8,3),
  fiber_g NUMERIC(8,3),
  salt_g NUMERIC(8,3),
  saturated_fat_g NUMERIC(8,3),

  -- 詳細栄養素
  calcium_mg NUMERIC(8,2),
  iron_mg NUMERIC(8,2),
  zinc_mg NUMERIC(8,2),
  magnesium_mg NUMERIC(8,2),
  potassium_mg NUMERIC(8,2),
  vitamin_a_ug NUMERIC(8,2),
  vitamin_b1_mg NUMERIC(8,3),
  vitamin_b2_mg NUMERIC(8,3),
  vitamin_b6_mg NUMERIC(8,3),
  vitamin_b12_ug NUMERIC(8,3),
  vitamin_c_mg NUMERIC(8,2),
  vitamin_d_ug NUMERIC(8,2),
  vitamin_e_mg NUMERIC(8,2),
  folate_ug NUMERIC(8,2),
  cholesterol_mg NUMERIC(8,2),
  water_g NUMERIC(8,2),
  alcohol_g NUMERIC(8,2),

  -- 各栄養素のデータソース情報
  nutrient_sources JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (meal_item_id)
);

CREATE TRIGGER trg_nutrition_records_updated_at
  BEFORE UPDATE ON public.nutrition_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 9. expenses (実支出) & meal_costs (食事ごとの消費原価)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  meal_id UUID REFERENCES public.meals(id) ON DELETE SET NULL,

  spent_date DATE NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('home_cooking', 'convenience_store', 'supermarket', 'dining_out', 'delivery', 'cafe', 'drink', 'sweets', 'alcohol', 'other')),
  store_name TEXT,
  description TEXT NOT NULL,
  amount_jpy INTEGER CHECK (amount_jpy IS NULL OR amount_jpy >= 0),
  price_source TEXT NOT NULL CHECK (price_source IN ('manual', 'receipt', 'package', 'official', 'history', 'unit_estimate', 'ai_estimate', 'unknown')) DEFAULT 'manual',
  is_bulk_grocery BOOLEAN NOT NULL DEFAULT FALSE,
  estimated_servings INTEGER DEFAULT 1 CHECK (estimated_servings >= 1),
  receipt_image_path TEXT,
  memo TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_expenses_user_date ON public.expenses(user_id, spent_date DESC);
CREATE TRIGGER trg_expenses_updated_at
  BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.meal_costs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  meal_id UUID NOT NULL REFERENCES public.meals(id) ON DELETE CASCADE,
  expense_id UUID REFERENCES public.expenses(id) ON DELETE SET NULL,

  cost_date DATE NOT NULL,
  category TEXT NOT NULL,
  consumed_cost_jpy INTEGER CHECK (consumed_cost_jpy IS NULL OR consumed_cost_jpy >= 0),
  cost_source TEXT NOT NULL CHECK (cost_source IN ('manual', 'receipt', 'package', 'official', 'history', 'unit_estimate', 'ai_estimate', 'unknown')),
  breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (meal_id)
);

CREATE INDEX idx_meal_costs_user_date ON public.meal_costs(user_id, cost_date DESC);
CREATE TRIGGER trg_meal_costs_updated_at
  BEFORE UPDATE ON public.meal_costs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 10. weight_records (体重記録)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.weight_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  measured_at TIMESTAMPTZ NOT NULL,
  measured_date DATE NOT NULL,
  weight_kg NUMERIC(5,2) NOT NULL CHECK (weight_kg >= 20 AND weight_kg <= 300),
  body_fat_pct NUMERIC(4,1) CHECK (body_fat_pct IS NULL OR (body_fat_pct >= 2 AND body_fat_pct <= 70)),
  muscle_mass_kg NUMERIC(5,2) CHECK (muscle_mass_kg IS NULL OR (muscle_mass_kg >= 5 AND muscle_mass_kg <= 150)),
  waist_cm NUMERIC(5,1) CHECK (waist_cm IS NULL OR (waist_cm >= 30 AND waist_cm <= 200)),
  memo TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_weight_records_user_date ON public.weight_records(user_id, measured_date DESC, measured_at DESC);
CREATE TRIGGER trg_weight_records_updated_at
  BEFORE UPDATE ON public.weight_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 11. favorite_meals (お気に入りメニュー)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.favorite_meals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  default_meal_type TEXT NOT NULL DEFAULT 'lunch',
  store_name TEXT,
  cost_category TEXT NOT NULL DEFAULT 'home_cooking',
  items_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_calories_kcal NUMERIC(8,2),
  total_protein_g NUMERIC(8,3),
  total_fat_g NUMERIC(8,3),
  total_carb_g NUMERIC(8,3),
  estimated_cost_jpy INTEGER,
  usage_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_favorite_meals_user ON public.favorite_meals(user_id, usage_count DESC);
CREATE TRIGGER trg_favorite_meals_updated_at
  BEFORE UPDATE ON public.favorite_meals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 12. ai_analyses, ai_recommendations, reports, api_usage_logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  image_hash_key TEXT NOT NULL,
  model_name TEXT NOT NULL,
  analysis_type TEXT NOT NULL CHECK (analysis_type IN ('meal_photo', 'nutrition_label', 'receipt', 'text_meal', 'product_package')),
  structured_result JSONB NOT NULL,
  confidence NUMERIC(4,3),
  reasoning TEXT,
  follow_up_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ai_analyses_cache ON public.ai_analyses(user_id, image_hash_key, analysis_type);

CREATE TABLE IF NOT EXISTS public.ai_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_date DATE NOT NULL,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  remaining_context JSONB NOT NULL,
  recommendations JSONB NOT NULL,
  model_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ai_recommendations_user_date ON public.ai_recommendations(user_id, target_date DESC);

CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  period_type TEXT NOT NULL CHECK (period_type IN ('daily', 'weekly', 'monthly')),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  recording_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  diet_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  nutrition_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  cost_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  ai_review JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, period_type, period_start, period_end)
);

CREATE TRIGGER trg_reports_updated_at
  BEFORE UPDATE ON public.reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.api_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  model_name TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  search_grounded BOOLEAN NOT NULL DEFAULT FALSE,
  cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
  estimated_cost_jpy NUMERIC(10,4) NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('success', 'error', 'blocked_budget', 'rate_limited')) DEFAULT 'success',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_api_usage_user_month ON public.api_usage_logs(user_id, created_at DESC);

-- ============================================================================
-- Row Level Security (RLS) の有効化と厳格なユーザー分離ポリシー
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diet_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nutrition_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_master ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_master ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingredient_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nutrition_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weight_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorite_meals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_usage_logs ENABLE ROW LEVEL SECURITY;

-- ユーザー所有テーブル共通ポリシー
CREATE POLICY "profiles_own" ON public.profiles FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE POLICY "diet_goals_own" ON public.diet_goals FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "nutrition_targets_own" ON public.nutrition_targets FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "daily_logs_own" ON public.daily_logs FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "ingredient_prices_own" ON public.ingredient_prices FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "meals_own" ON public.meals FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "meal_images_own" ON public.meal_images FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "meal_items_own" ON public.meal_items FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "nutrition_records_own" ON public.nutrition_records FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "expenses_own" ON public.expenses FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "meal_costs_own" ON public.meal_costs FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "weight_records_own" ON public.weight_records FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "favorite_meals_own" ON public.favorite_meals FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "ai_analyses_own" ON public.ai_analyses FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "ai_recommendations_own" ON public.ai_recommendations FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "reports_own" ON public.reports FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "api_usage_logs_own" ON public.api_usage_logs FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 共有マスタテーブル（認証済みユーザーのみ閲覧可・書き込みはサーバー/本人のみ）
CREATE POLICY "food_master_read_auth" ON public.food_master FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "product_master_read_auth" ON public.product_master FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "product_master_insert_auth" ON public.product_master FOR INSERT WITH CHECK (auth.role() = 'authenticated');
CREATE POLICY "product_prices_read_auth" ON public.product_prices FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "product_prices_write_own" ON public.product_prices FOR INSERT WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- Supabase Storage 非公開バケットとRLSポリシー
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'meal-images',
  'meal-images',
  FALSE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "meal_images_storage_select_own"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'meal-images'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY "meal_images_storage_insert_own"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'meal-images'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY "meal_images_storage_delete_own"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'meal-images'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );
