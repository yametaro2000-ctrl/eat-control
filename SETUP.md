# ローカル開発セットアップガイド (SETUP.md)

## 必要環境

- Node.js 20 以上（検証済み: Node v24.15.0）
- npm 10 以上

## 1. 依存パッケージのインストール

```bash
npm install
```

## 2. 環境変数の設定

`.env.example` をコピーして `.env.local` を作成します。

```bash
cp .env.example .env.local
```

### ローカル検証モード（外部キー未取得でも動作確認可能）
`NEXT_PUBLIC_SUPABASE_URL` が未設定で `NEXT_PUBLIC_ENABLE_LOCAL_PREVIEW=true` の場合、本番DBとは明確に分離されたローカル検証モードで起動します。
- ブラウザ内 `localStorage` に実データを保存し、オンボーディング・食事登録・PFC計算・食費・体重グラフ・CSV出力を検証できます。
- 画面上部の「検証用サンプルデータを投入」からテストデータセットを一括投入できます（本番Supabase接続時は無効化されます）。

### 本番接続モード
`.env.local` に以下を設定すると Supabase Auth / PostgreSQL / Gemini API が有効になります：
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ALLOWED_EMAILS`（許可する自分のGoogleメールアドレス）
- `GEMINI_API_KEY`
- `NEXT_PUBLIC_ENABLE_LOCAL_PREVIEW=false`

## 3. 開発サーバー起動

```bash
npm run dev
```

ブラウザで http://localhost:3000 を開きます。

## 4. テスト・型チェック・本番ビルド

```bash
npm run typecheck
npm test
npm run build
```

## 5. 栄養データのSupabase取り込み

Supabaseに `0001_initial_schema.sql` を適用後、以下で食品成分マスタを取り込めます：

```bash
npm run import:food
```
