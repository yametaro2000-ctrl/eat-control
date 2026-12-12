// ============================================================================
// Supabase 設定判定（本番モード vs ローカル検証モードの明確な分離）
// ============================================================================

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  return Boolean(
    url &&
      anonKey &&
      url.startsWith("https://") &&
      !url.includes("your-project-id") &&
      !anonKey.includes("your-supabase-anon-key")
  );
}

export function isLocalPreviewAllowed(): boolean {
  if (isSupabaseConfigured()) return false;
  return process.env.NEXT_PUBLIC_ENABLE_LOCAL_PREVIEW === "true";
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && !key.includes("your-gemini-api-key"));
}

export function isGoogleSheetsConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim() &&
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() &&
      process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.trim()
  );
}
