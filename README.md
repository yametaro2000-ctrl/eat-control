# Meal Compass（仮称）

個人専用の **AI食事管理・栄養管理・PFCバランス・ダイエット支援・食費管理** Webアプリケーションです。  
スマートフォンで食事を撮影してアップロードするだけで、AI（Gemini API）が料理・食材・分量・栄養成分・食費を構造化推定し、プログラム側の厳密な栄養計算エンジン（日本食品標準成分表・日本人の食事摂取基準2025年版準拠）でPFCバランスや残りカロリー、次に食べるべきメニューをリアルタイムに提案します。

---

## 主な機能

- **初回オンボーディング & 減量シミュレーション**：Mifflin-St Jeor式・TDEE・体脂肪1kg=7,000kcal概算、1/2/3/4/6/12ヶ月＋任意期間比較、未成年・妊娠授乳中・低体重・極端制限の安全停止ガード
- **PFCバランス中核管理**：自動 / 比率指定 / 体重基準の3モード、P(ブルー)/F(オレンジ)/C(グリーン)統一UI、ドーナツグラフ・積み上げ棒グラフ・日別/期間推移、公式カロリーとPFC換算カロリーの分離保持
- **食事登録 & AI画像解析**：カメラ撮影・複数枚（重複角度防止）・栄養成分表示・商品パッケージ・レシート・バーコード(JAN)・テキスト・お気に入り・過去再登録、EXIF(位置情報)削除＋圧縮、クイック修正＆リアルタイム食事前シミュレーション
- **市販商品・飲食チェーン公式検索**：Google Search Grounding＋キャッシュ（架空商品情報・URL生成禁止）
- **AI次食アドバイス & 仮シミュレーション**：自炊・コンビニ・外食の3パターン、アレルギー最優先除外、11種の絞り込み、食べた後の1日合計プレビュー＆ワンタップ記録
- **食費管理**：実支出（`expenses`）と消費原価（`meal_costs`）の分離管理（まとめ買い二重計上防止）、自炊購入単価再利用、食べ残し時の実支払額不変、価格不明件数の明示
- **体重管理 & AI週次/月次レポート**：7日間移動平均・達成予測・実績ベース目標見直し提案（承認制）、記録率付きAI総評
- **外部連携 & API費用管理**：Googleスプレッドシート8シート同期、UTF-8 BOM付きCSV出力、JSONバックアップ/復元、月間API予算上限による自動停止
- **PWA対応 & 個人専用セキュリティ**：iPhone Safariホーム画面追加、Googleログイン＋許可メールアドレス制限（`ALLOWED_EMAILS`）、Supabase RLS、非公開Storage

---

## 初心者向けセットアップ手順（日本語）

### 1. Supabase の設定方法

1. [Supabase](https://supabase.com/) にアクセスしてアカウントを作成し、「New Project」から新しいプロジェクトを作成します（Regionは `Northeast Asia (Tokyo)` を推奨）。
2. 左メニューの **SQL Editor** を開き、本リポジトリ内の `supabase/migrations/0001_initial_schema.sql` の内容をすべて貼り付けて **Run** を実行します。
   - 全テーブル・インデックス・Row Level Security（RLS）・非公開Storageバケット `meal-images` が自動作成されます。
3. 左メニューの **Project Settings → API** を開き、以下を控えます：
   - `Project URL` → `.env.local` の `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` キー → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` キー（**絶対に公開・Gitコミットしないこと**） → `SUPABASE_SERVICE_ROLE_KEY`
4. 食品標準成分表の初期データを取り込むには、`.env.local` を設定後に以下を実行します：
   ```bash
   npm run import:food
   ```

### 2. Google ログインの設定方法

1. [Google Cloud Console](https://console.cloud.google.com/) でプロジェクトを作成します。
2. **APIとサービス → OAuth同意画面** を設定（User Type: 外部、テストユーザーに自分のGmailを追加）。
3. **認証情報 → 認証情報を作成 → OAuthクライアントID**（種類：ウェブアプリケーション）を作成します。
4. 承認済みリダイレクトURIに Supabase のコールバックURLを追加します：
   - `https://<あなたのSupabaseプロジェクトID>.supabase.co/auth/v1/callback`
5. 発行された「クライアントID」と「クライアントシークレット」を、Supabase の **Authentication → Providers → Google** に貼り付けて有効化します。
6. Supabase の **Authentication → URL Configuration** の `Site URL` と `Redirect URLs` に以下を登録します：
   - ローカル：`http://localhost:3000/auth/callback`
   - 本番：`https://<あなたのVercelドメイン>/auth/callback`
7. `.env.local` の `ALLOWED_EMAILS` に**あなた自身のGoogleアカウントのメールアドレス**を設定します（これ以外のアカウントはサーバー側で拒否されます）。

### 3. Gemini API キーの取得と設定方法

1. [Google AI Studio](https://aistudio.google.com/) にGoogleアカウントでログインします。
2. 左メニューの **Get API key → Create API key** からAPIキーを発行します。
3. `.env.local` に設定します：
   ```env
   GEMINI_API_KEY=AIza...
   GEMINI_MODEL=gemini-2.5-flash
   GEMINI_SEARCH_MODEL=gemini-2.5-flash
   ```
   - モデルは環境変数 `GEMINI_MODEL` でいつでも変更できます。

### 4. Google Sheets API の設定方法（任意）

※未設定でもアプリ本体とCSV出力はすべて正常に動作します。

1. Google Cloud Console で **Google Sheets API** を有効化します。
2. **IAMと管理 → サービスアカウント** を作成し、JSON形式の秘密鍵をダウンロードします。
3. 出力先のGoogleスプレッドシートを新規作成し、URL内の `/d/<ここがID>/edit` のIDを控えます。
4. そのスプレッドシートの「共有」から、サービスアカウントのメールアドレス（`xxx@xxx.iam.gserviceaccount.com`）を **編集者** として招待します。
5. `.env.local` に `GOOGLE_SHEETS_SPREADSHEET_ID`、`GOOGLE_SERVICE_ACCOUNT_EMAIL`、`GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`（改行は `\n`）を設定します。

### 5. GitHub への登録方法

1. `.env.local` が `.gitignore` に含まれていることを確認します（秘密情報を絶対にコミットしない）。
2. GitHubで **Private（非公開）リポジトリ** を新規作成します。
3. ローカルで以下を実行します：
   ```bash
   git init
   git add .
   git commit -m "Initial commit: Meal Compass"
   git branch -M main
   git remote add origin https://github.com/<ユーザー名>/<リポジトリ名>.git
   git push -u origin main
   ```

### 6. Vercel へのデプロイ方法

1. [Vercel](https://vercel.com/) にGitHubアカウントでログインし、「Add New → Project」から上記リポジトリを選択します。
2. **Environment Variables** に `.env.example` の各項目（`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`、`ALLOWED_EMAILS`、`GEMINI_API_KEY` など）を設定します。
   - 本番では `NEXT_PUBLIC_ENABLE_LOCAL_PREVIEW` を `false`（または未設定）にしてください。
3. **Deploy** を押すと数分でHTTPS URLが発行されます。
4. 発行されたURLを Supabase の `Authentication → URL Configuration` に追加すれば完了です。

### 7. iPhone のホーム画面への追加方法（PWA）

1. iPhone の **Safari** でデプロイしたURLを開きます。
2. 画面下部中央の **共有ボタン（四角に上向き矢印）** をタップします。
3. メニューから **「ホーム画面に追加」** を選び、右上の **「追加」** をタップします。
4. ホーム画面の「Meal Compass」アイコンからアプリのようにフルスクリーン起動できます。

### 8. データのバックアップと復元方法

- **アプリ内JSONバックアップ**：右上のプロフィールアイコン → **設定 → データバックアップ・復元** から「全データをJSONバックアップ」を押すと全記録を1ファイルに保存できます。「JSONから復元」でリストア可能です。
- **CSV / Googleスプレッドシート**：同画面から全8シートをCSVまたはGoogleスプレッドシートへ出力できます。
- **Supabase DBダンプ**：Supabase管理画面の **Database → Backups**、または `pg_dump` でPostgreSQL全体のバックアップが可能です。

---

## 関連ドキュメント

- [REQUIREMENTS.md](./REQUIREMENTS.md) — 要件定義書
- [ARCHITECTURE.md](./ARCHITECTURE.md) — アーキテクチャ・セキュリティ設計
- [DATABASE.md](./DATABASE.md) — データベース・RLS・Storage設計
- [SETUP.md](./SETUP.md) — ローカル開発・テスト手順
- [DEPLOYMENT.md](./DEPLOYMENT.md) — 本番デプロイ・定期同期設定
- [TEST_RESULTS.md](./TEST_RESULTS.md) — テスト結果・運用費用概算・既知の制限事項
- [PROGRESS.md](./PROGRESS.md) — 実装計画・フェーズ進捗管理
