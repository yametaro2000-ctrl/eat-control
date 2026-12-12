# Meal Compass アーキテクチャ設計書

## 1. システム全体構成

```
[iPhone Safari / PC Browser (PWA)]
   ├── Client Image Processor (JPEG圧縮・EXIF位置情報完全削除・SHA-256算出)
   ├── Next.js App Router UI (Tailwind CSS + Recharts + Lucide)
   └── AppStore Context
        ├── 本番モード: Supabase Auth + PostgreSQL (RLS) + Private Storage (署名URL)
        └── ローカル検証モード: ブラウザ localStorage（本番DBと完全分離）
                │
                ▼
[Next.js API Routes (Vercel Functions)]
   ├── Auth & ALLOWED_EMAILS Guard + Sliding Window Rate Limiter
   ├── /api/ai/analyze-meal     → Gemini API (構造化JSON + Zod) + 日本食品標準成分表計算
   ├── /api/ai/analyze-receipt  → Gemini API (決済情報除外・カード番号マスク)
   ├── /api/products/search     → product_master キャッシュ → Gemini Google Search Grounding
   ├── /api/ai/advice           → Gemini API + プログラム側アレルギー除外＆PFCランキング
   ├── /api/ai/report           → 記録率付き日次/週次/月次AI総評
   ├── /api/integrations/sheets/sync → Google Sheets API (8シート一意同期)
   └── /api/account/delete-all  → 全個人データ・写真の一括削除
```

## 2. ドメインロジック分離方針 (`src/lib/domain/`)

AIに計算処理を全面依存しないため、すべての数値・安全・集計処理は純粋なTypeScript関数として実装し、自動テストで期待値を検証しています。

- `pfc.ts`: P=4 / F=9 / C=4 kcal/g。内部計算は丸めず表示時のみ小数第1位。公式表示カロリーとPFC換算カロリーの分離、総エネルギー比率とPFC内正規化構成比の区別、全0時未算出(`null`)。
- `diet-simulation.ts`: Mifflin-St Jeor基礎代謝、活動係数（既存運動の二重計上防止）、7,000kcal/kg赤字、期間比較、安全停止ガード（未成年・妊娠/授乳中・低体重BMI<18.5・極端制限）。
- `nutrition.ts`: 厚労省「日本人の食事摂取基準（2025年版）」25項目ルール（RDA/AI/DG/LIMIT/UL/CUSTOM/NONE）、文科省「日本食品標準成分表」ベース計算、不明値 `null` 厳格保持（0にしない）、未記録日を0gに含めない期間平均。
- `cost.ts`: 食費優先順位（1手動→2レシート→3記載→4公式→5履歴→6参考単価→7AI概算）、自炊購入単価再利用、実支出と消費原価の厳格分離（二重計上防止）、食べ残し変更時の支払額不変。
- `weight.ts`: 7日間移動平均、ペース予測、実績TDEE差による目標見直し提案（自動変更せずユーザー承認制）。
- `meal-ranking.ts`: アレルギー・医療制限最優先除外、PFC適合スコア計算、食事前シミュレーション。

## 3. セキュリティ設計

1. **認証＆許可メール制限**: `src/middleware.ts` と `src/app/auth/callback/route.ts` および全API Route (`requireAuthenticatedUser`) で `ALLOWED_EMAILS` をサーバー側検証（未設定時はフェイルクローズ）。
2. **データ分離**: 全ユーザーテーブルに Supabase RLS (`auth.uid() = user_id`) を設定。非公開Storage (`meal-images`) もフォルダ先頭が `auth.uid()` と一致する場合のみアクセス許可。
3. **プロンプトインジェクション対策**: ユーザー自由記述・外部文字列を `<UNTRUSTED_USER_OR_EXTERNAL_DATA>` 境界タグでラップし、システム命令を上書きできない構造を徹底。
4. **プライバシー保護**: クライアントCanvas再描画でアップロード前にGPS等のEXIFを削除。AI送信前同意フラグを管理。レシート解析時は決済情報を出力除外＋12〜19桁数字をマスク。
5. **コスト＆可用性保護**: 画像SHA-256ハッシュキャッシュ、商品検索キャッシュ、レート制限、月間API予算上限での自動停止（停止時も手動入力・成分表検索・履歴閲覧は利用可能）。
