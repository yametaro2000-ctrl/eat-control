# テスト結果・運用費用概算・未実装機能と既知の問題一覧

検証日時: 2026-12-12  
環境: Node.js v24.15.0 / npm 11.12.1 / Next.js 15.5.29 / Vitest 3.2.7

---

## 1. 自動テスト・ビルド検証結果

### 型チェック (`npm run typecheck`)
- 結果: **PASS**（`tsc --noEmit` エラー 0 件）

### 単体・結合テスト (`npm test`)
- 結果: **4テストファイル / 18テストケース すべて PASS**（所要時間 1.67秒）

| テストファイル | テスト件数 | 主な検証内容 | 結果 |
|---|---|---|---|
| `tests/pfc.test.ts` | 5 | 2,100kcal・25/25/50%の厳密期待値（P=131.25g, F≈58.3333g, C=262.5g）、実摂取70/48/176g時の換算1,416kcal・残684kcal・残PFC・構成比19.8/30.5/49.7%、全0時未算出(`null`)、公式vs換算分離、体重基準負値ブロック、自動設定 | PASS |
| `tests/diet-simulation.test.ts` | 3 | Mifflin-St Jeor式BMR・TDEE・7,000kcal/kg赤字、期間比較(1/2/3/4/6/12ヶ月＋任意)、過度制限ブロック＆代替案、未成年/妊娠授乳中/低体重(BMI<18.5)での自動減量提案停止 | PASS |
| `tests/nutrition-and-meals.test.ts` | 4 | 不明栄養成分の`null`保持（0にしない）、分量変更・食べ残し再計算＆購入金額不変、Asia/Tokyo日付またぎ、未記録日を平均0gに含めないPFC履歴分析、栄養成分表示優先度1＆Zod検証 | PASS |
| `tests/cost-weight-security.test.ts` | 6 | まとめ買い実支出(1,000円)と消費原価(200円×食)の二重計上防止、未確認価格カウント、自炊原価(鶏むね肉98円/100g×200g=196円)、アレルギー最優先除外、7日移動平均、許可メール外＆他ユーザーアクセス拒否、プロンプト防御、8シート行列＆UTF-8 BOM CSV | PASS |

### 本番ビルド (`npm run build`)
- 結果: **PASS**（コンパイル 7.6s、静的/動的20ルートおよび Middleware 正常生成）

---

## 2. 個人利用時の運用費用概算（月額）

前提：個人1名利用、1日3食の写真解析（月90回）＋商品検索（キャッシュ活用で月15回）＋AIアドバイス（月30回）＋週次/月次レポート（月5回）

| サービス | 想定プラン | 月額概算（円） | 備考 |
|---|---|---|---|
| Vercel | Hobby（個人利用） | ¥0 | 無料枠内で十分動作 |
| Supabase | Free Tier | ¥0 | DB 500MB / Storage 1GB（画像圧縮1枚約200KBで数千枚保存可） |
| Gemini API (`gemini-2.5-flash`) | 従量課金 | 約 ¥50〜¥250 | 画像圧縮・SHA-256重複解析キャッシュ・栄養計算のプログラム化により大幅に抑制 |
| Google Search Grounding | 従量課金（無料枠あり） | 約 ¥0〜¥100 | `product_master` キャッシュにより同一商品の再検索を回避 |
| Google Sheets API | 無料枠 | ¥0 | 個人利用の同期頻度なら無料枠内 |
| **合計目安** | — | **約 ¥50〜¥350 / 月** | 設定画面の「月間API予算上限（初期1,500円）」で超過時はAI処理を自動停止可能 |

※為替レートや各サービスの料金改定により変動します。

---

## 3. 未実装機能と既知の問題一覧（透明性報告）

実装していない機能・外部環境依存の残作業を以下に明記します。

1. **Supabase 差分マイグレーション `0002_batch_servings.sql` の適用**
   - DBスキーマ・RLS・非公開Storageポリシー（`0001_initial_schema.sql`）、全テーブルの双方向CRUDリポジトリ（`src/lib/data/supabase-repo.ts`）、`store.tsx` からの全テーブル永続化、および非公開Storageへの写真直接アップロード＆期限付き署名URL閲覧はすべて実装済みです。
   - 鍋4食分分割カラムと権限付与を含む `supabase/migrations/0002_batch_servings.sql` を Supabase SQL Editor で1回実行した後、`npm run import:food` を実行してください。
2. **ライブカメラ連続バーコードスキャナUI**
   - JANコードの手入力検索および写真撮影からのバーコード読み取りには対応していますが、カメラ映像からリアルタイムで自動読み取りする専用スキャナ（`BarcodeDetector` / ZXing等）は未実装です。
3. **日本食品標準成分表の全件（約2,500食品）インポート**
   - `src/lib/domain/food-master-data.ts` および `scripts/import-food-composition.ts` には日常頻出の26品目を八訂増補2023年ベースで収録しています。全品目を取り込むには文部科学省公開のExcel/CSVを読み込むパーサ拡張が必要です。
4. **HEIC 画像の非Safari環境でのデコード**
   - iPhone Safari はネイティブで HEIC を読み込んで Canvas で EXIF 削除・JPEG 変換できますが、Windows Chrome 等 HEIC 非対応ブラウザで HEIC ファイルを直接選ぶ場合は `heic2any` 等のデコーダ追加が必要です。
5. **外部サービス実環境でのE2E検証・GitHub/Vercel実デプロイ**
   - 本開発環境には実際の Supabase / Gemini API / Google OAuth / Google Sheets / GitHub / Vercel 認証情報が存在しないため、実外部API通信・実機iPhone Safari検証・GitHubプッシュ・Vercel反映は、ユーザー様による環境変数設定後に実施いただく必要があります。
