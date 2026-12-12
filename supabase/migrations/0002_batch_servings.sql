-- ============================================================================
-- Meal Compass - 0002 Migration:
-- 1) まとめ作り・鍋分割（1/N試算）カラム追加
-- 2) public スキーマ全テーブルの権限付与（RLS有効のためアクセス制御は維持）
-- ============================================================================

ALTER TABLE public.meals
  ADD COLUMN IF NOT EXISTS batch_servings INTEGER CHECK (batch_servings IS NULL OR batch_servings >= 1);

ALTER TABLE public.favorite_meals
  ADD COLUMN IF NOT EXISTS batch_servings INTEGER CHECK (batch_servings IS NULL OR batch_servings >= 1),
  ADD COLUMN IF NOT EXISTS batch_total_cost_jpy INTEGER CHECK (batch_total_cost_jpy IS NULL OR batch_total_cost_jpy >= 0),
  ADD COLUMN IF NOT EXISTS total_fiber_g NUMERIC(8,3),
  ADD COLUMN IF NOT EXISTS total_salt_g NUMERIC(8,3);

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
