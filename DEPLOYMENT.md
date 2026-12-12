# デプロイ手順書 (DEPLOYMENT.md)

## 1. 事前チェックリスト

- [ ] `.env.local` が Git の追跡対象に入っていないこと（`git status` で確認）
- [ ] Supabase SQL Editor で `supabase/migrations/0001_initial_schema.sql` を適用済みであること
- [ ] `npm run import:food` で `food_master` を取り込み済みであること
- [ ] Supabase Authentication で Google Provider を有効化し、Redirect URL に Vercel ドメインの `/auth/callback` を登録済みであること
- [ ] `ALLOWED_EMAILS` に本人のメールアドレスのみ設定していること
- [ ] 本番環境では `NEXT_PUBLIC_ENABLE_LOCAL_PREVIEW` を `false`（または未設定）にすること

## 2. Vercel 環境変数設定

Vercel Project Settings → Environment Variables に以下を設定します（Production / Preview）：

| 変数名 | 必須 | 説明 |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | 必須 | 本番URL（例: `https://meal-compass.vercel.app`） |
| `NEXT_PUBLIC_SUPABASE_URL` | 必須 | Supabase Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 必須 | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | 必須 | Supabase service role key（サーバー専用） |
| `ALLOWED_EMAILS` | 必須 | 利用許可Googleメールアドレス（カンマ区切り） |
| `GEMINI_API_KEY` | 必須 | Google AI Studio で取得したキー |
| `GEMINI_MODEL` | 任意 | デフォルト `gemini-2.5-flash` |
| `GEMINI_SEARCH_MODEL` | 任意 | デフォルト `gemini-2.5-flash` |
| `DEFAULT_MONTHLY_API_BUDGET_JPY` | 任意 | デフォルト `1500` |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | 任意 | 連携先スプレッドシートID |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | 任意 | サービスアカウントメール |
| `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` | 任意 | 秘密鍵（改行は `\n`） |
| `CRON_SECRET` | 任意 | 定期同期保護用ランダム文字列 |

## 3. Vercel Functions 容量制限への配慮

- 画像アップロード時はクライアント側で最大長辺1280px・JPEG品質0.82（おおむね150〜400KB）に圧縮してから送信するため、Vercel Functions のリクエスト上限（4.5MB）を安全に下回ります。
- 写真保存は Supabase Storage への直接アップロード設計（`meal-images` 非公開バケット）を採用しています。

## 4. 定期同期（任意）

`vercel.json` により Vercel Cron や外部スケジューラから `Authorization: Bearer <CRON_SECRET>` 付きで `/api/integrations/sheets/sync` を呼び出す構成に対応しています。
