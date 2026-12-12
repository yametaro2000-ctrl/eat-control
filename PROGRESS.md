# Meal Compass 実装計画・進捗管理

最終更新: 2026-12-12

## 全体ステータス

| フェーズ | 内容 | 状態 | 備考 |
|---|---|---|---|
| 準備 | 要件定義書(`REQUIREMENTS.md`)・進捗管理(`PROGRESS.md`)作成 | 完了 | |
| Phase 1 | 基盤構築（Next.js, Tailwind, UI, Supabase SQL/RLS, Auth/許可メール検証, オンボーディング, 減量シミュレーション, 栄養・PFC 3モード目標） | 完了 | |
| Phase 2 | 食事管理（写真圧縮・EXIF削除・アップロード, Gemini構造化解析API, 日本食品標準成分表プログラム計算, クイック修正＆食事前シミュレーション, ダッシュボード, 履歴・カレンダー4ビュー） | 完了 | |
| Phase 3 | AIアドバイス（残りPFCランキング, アレルギー最優先除外, 11種絞り込み, 仮シミュレーション, ワンタップ記録, 体重管理＆7日移動平均・目標見直し承認） | 完了 | |
| Phase 4 | 食費管理（商品公式検索＆キャッシュ, レシート解析＆決済情報除外, 自炊原価・購入単価再利用, 実支出/消費原価分離, 食費ダッシュボード） | 完了 | |
| Phase 5 | 分析・外部連携（PFC履歴分析, 日次/週次/月次AIレポート, Googleスプレッドシート8シート同期, UTF-8 BOM CSV出力, API費用・予算管理, JSONバックアップ/復元） | 完了 | |
| Phase 6 | 仕上げ（PWAマニフェスト＆SW, セキュリティヘッダー, Vitest 18テスト全PASS, TypeScript型チェック0エラー, Next.js本番ビルド成功, ドキュメント一式） | 完了 | 実外部認証設定とSupabase全テーブルCRUD配線は `TEST_RESULTS.md` 参照 |

## 次のアクション（ユーザー側設定後に実施可能）

1. `.env.local` へ Supabase / Google OAuth / `ALLOWED_EMAILS` / `GEMINI_API_KEY` / （任意）Google Sheets API を設定
2. Supabase SQL Editor で `supabase/migrations/0001_initial_schema.sql` を実行し、`npm run import:food` を実行
3. `src/lib/data/store.tsx` の各CRUD（食事・体重・食費・Storage直接アップロード）をSupabase実プロジェクトと結合テスト
4. GitHub Privateリポジトリへプッシュし、Vercelへデプロイ後、iPhone Safariからホーム画面へ追加
