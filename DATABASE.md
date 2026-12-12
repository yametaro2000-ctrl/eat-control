# Meal Compass データベース設計書

SQLマイグレーション本体: [supabase/migrations/0001_initial_schema.sql](./supabase/migrations/0001_initial_schema.sql)  
食品成分データ取り込みスクリプト: [scripts/import-food-composition.ts](./scripts/import-food-composition.ts)

## テーブル一覧（全20テーブル）

| テーブル名 | 役割 | RLSポリシー |
|---|---|---|
| `profiles` | 身体情報・生活習慣・嗜好・アレルギー・健康設定・API予算・連携設定 | 本人のみ (`auth.uid() = id`) |
| `diet_goals` | 減量目標と過去の変更履歴（BMR/TDEE/赤字/安全判定） | 本人のみ (`auth.uid() = user_id`) |
| `nutrition_targets` | PFC目標（自動/比率/体重基準）と25栄養素基準区分JSONB | 本人のみ |
| `daily_logs` | 日次記録状態（`recorded` / `explicit_no_meal` / `unrecorded`） | 本人のみ |
| `meals` | 食事記録本体（公式カロリー・PFC換算カロリー・実支払・消費原価分離） | 本人のみ |
| `meal_images` | 食事写真メタ情報（Storageパス・SHA-256・同一料理グループ・重複角度フラグ） | 本人のみ |
| `meal_items` | 食事ごとの料理・食材・調理状態・分量倍率・食べ残し率・データソース優先順位(1〜5) | 本人のみ |
| `nutrition_records` | 食材ごとの詳細栄養成分25項目（不明は `NULL`、各栄養素ソースJSONB） | 本人のみ |
| `food_master` | 日本食品標準成分表ベース食品マスタ（100gあたり・調理状態別） | 認証済み閲覧可 |
| `product_master` | コンビニ・市販品・外食チェーン公式商品キャッシュ（JAN/URL/取得日） | 認証済み閲覧・追加可 |
| `product_prices` | 商品価格履歴（地域・店舗・税込価格・確認種別） | 認証済み閲覧 / 本人追加 |
| `ingredient_prices` | 自炊食材のユーザー購入単価マスタ（再利用用） | 本人のみ |
| `expenses` | 実際の支払支出（まとめ買いフラグ・想定食数・レシート連携） | 本人のみ |
| `meal_costs` | 食事ごとの消費原価（実支出と分離し二重計上防止） | 本人のみ |
| `weight_records` | 体重・体脂肪率・筋肉量・ウエスト・メモ | 本人のみ |
| `favorite_meals` | お気に入りメニュー（スナップショットJSONBで1タップ再登録） | 本人のみ |
| `ai_analyses` | AI構造化解析キャッシュ（画像ハッシュキーで重複解析防止） | 本人のみ |
| `ai_recommendations` | AI食事提案履歴 | 本人のみ |
| `reports` | 日次・週次・月次分析レポート（記録率・総評） | 本人のみ |
| `api_usage_logs` | AI・検索APIトークン数・推定円費用・ステータスログ | 本人のみ |

## 非公開 Storage 設計

- バケット名: `meal-images`（`public = FALSE`, 上限 5MB, `image/jpeg | image/png | image/webp`）
- パス規則: `{auth.uid()}/{meal_id}/{index}.jpg`
- ポリシー: `(storage.foldername(name))[1] = auth.uid()::text` のみ SELECT / INSERT / DELETE 許可。閲覧時は期限付き署名URLを使用。
