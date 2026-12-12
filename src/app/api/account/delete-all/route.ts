import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/security/auth-guard";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * 個人データの一括削除API（セキュリティ要件）
 */
export async function DELETE(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  if (!isSupabaseConfigured() || auth.isLocalPreview) {
    return NextResponse.json({
      deleted: true,
      mode: "local_preview",
      message: "ローカル検証モードのデータ削除を許可しました。",
    });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "DB接続に失敗しました。" }, { status: 500 });
  }

  // RLSにより本人のレコードのみ安全に削除
  const userOwnedTables = [
    "api_usage_logs",
    "reports",
    "ai_recommendations",
    "ai_analyses",
    "favorite_meals",
    "weight_records",
    "meal_costs",
    "expenses",
    "nutrition_records",
    "meal_items",
    "meal_images",
    "meals",
    "ingredient_prices",
    "daily_logs",
    "nutrition_targets",
    "diet_goals",
  ];

  for (const table of userOwnedTables) {
    await supabase.from(table).delete().eq("user_id", auth.userId);
  }

  // 非公開ストレージ上のユーザー写真も削除
  const { data: files } = await supabase.storage.from("meal-images").list(auth.userId);
  if (files && files.length > 0) {
    await supabase.storage
      .from("meal-images")
      .remove(files.map((f) => `${auth.userId}/${f.name}`));
  }

  await supabase.from("profiles").delete().eq("id", auth.userId);

  return NextResponse.json({
    deleted: true,
    mode: "supabase",
    message: "すべての個人データおよび食事写真を完全に削除しました。",
  });
}
