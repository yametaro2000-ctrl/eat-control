import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, requireAuthenticatedUser } from "@/lib/security/auth-guard";
import { searchProductWithGrounding } from "@/lib/ai/gemini";
import { isGeminiConfigured, isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createEmptyNutrients } from "@/lib/domain/food-master-data";
import type { ProductMasterRecord } from "@/types/domain";

const SearchSchema = z.object({
  query: z.string().min(1).max(120),
  janCode: z.string().max(20).optional(),
  storeChain: z.string().max(60).optional(),
  prefecture: z.string().max(20).optional(),
});

// プロセス内キャッシュ（同一商品の再検索コスト削減）
const productSearchCache = new Map<string, { candidates: ProductMasterRecord[]; note: string; fetchedAt: number }>();
const CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24時間

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit({
    key: `product-search:${auth.userId}`,
    maxRequests: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `リクエストが多すぎます。${rate.retryAfterSec}秒後に再試行してください。` },
      { status: 429 }
    );
  }

  try {
    const body = await req.json();
    const parsed = SearchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "検索キーワードを入力してください。" }, { status: 400 });
    }

    const { query, janCode, storeChain, prefecture } = parsed.data;
    const cacheKey = `${(storeChain ?? "").trim().toLowerCase()}|${query
      .trim()
      .toLowerCase()}|${(janCode ?? "").trim()}`;

    // 1. メモリキャッシュ確認
    const cached = productSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return NextResponse.json({
        found: cached.candidates.length > 0,
        candidates: cached.candidates,
        note: cached.note,
        cacheHit: true,
      });
    }

    // 2. Supabase product_master キャッシュ確認
    if (isSupabaseConfigured() && !auth.isLocalPreview) {
      const supabase = await createSupabaseServerClient();
      if (supabase) {
        const { data } = await supabase
          .from("product_master")
          .select("*")
          .eq("cache_key", cacheKey)
          .limit(3);

        if (data && data.length > 0) {
          const candidates: ProductMasterRecord[] = data.map((row) => ({
            id: row.id,
            janCode: row.jan_code ?? undefined,
            productName: row.product_name,
            brandOrMaker: row.brand_or_maker ?? undefined,
            storeChain: row.store_chain ?? undefined,
            netWeightG: row.net_weight_g,
            salesRegion: row.sales_region ?? undefined,
            matchConfidence: Number(row.match_confidence ?? 0.8),
            nutrients: {
              ...createEmptyNutrients(),
              officialCalories: row.official_calories_kcal,
              protein: row.protein_g,
              fat: row.fat_g,
              carb: row.carb_g,
              sugar: row.sugar_g,
              fiber: row.fiber_g,
              salt: row.salt_g,
              saturatedFat: row.saturated_fat_g,
            },
            sourceUrl: row.source_url ?? undefined,
            sourceFetchedAt: row.source_fetched_at,
          }));

          return NextResponse.json({
            found: true,
            candidates,
            note: "キャッシュ済みの商品情報を取得しました（API費用節約）。",
            cacheHit: true,
          });
        }
      }
    }

    // 3. Gemini Grounding 未設定時は架空の商品を絶対に生成せず、未特定として返す
    if (!isGeminiConfigured()) {
      return NextResponse.json({
        found: false,
        candidates: [],
        note:
          "GEMINI_API_KEY が未設定のためWeb商品検索を実行できません（架空の商品情報・URLは生成しません）。栄養成分表示の入力または食品成分表から登録してください。",
        cacheHit: false,
      });
    }

    const searchOut = await searchProductWithGrounding({
      query,
      janCode,
      storeChain,
      prefecture,
    });

    const nowIso = new Date().toISOString();
    const candidates: ProductMasterRecord[] = searchOut.result.candidates.map((c, idx) => ({
      id: `prod-${Date.now()}-${idx}`,
      janCode: janCode || undefined,
      productName: c.productName,
      brandOrMaker: c.brandOrMaker ?? undefined,
      storeChain: c.storeChain ?? storeChain,
      netWeightG: c.netWeightG,
      salesRegion: c.salesRegion ?? undefined,
      priceTaxIncludedJpy: c.priceTaxIncludedJpy,
      matchConfidence: c.matchConfidence,
      nutrients: {
        ...createEmptyNutrients(),
        officialCalories: c.nutrients.officialCalories,
        protein: c.nutrients.protein,
        fat: c.nutrients.fat,
        carb: c.nutrients.carb,
        sugar: c.nutrients.sugar,
        fiber: c.nutrients.fiber,
        salt: c.nutrients.salt,
        saturatedFat: c.nutrients.saturatedFat,
      },
      sourceUrl: c.sourceUrl ?? undefined,
      sourceFetchedAt: nowIso,
    }));

    productSearchCache.set(cacheKey, {
      candidates,
      note: searchOut.result.note,
      fetchedAt: Date.now(),
    });

    // Supabase product_master へキャッシュ保存（1件目の高一致商品）
    if (isSupabaseConfigured() && !auth.isLocalPreview && candidates.length > 0) {
      const supabase = await createSupabaseServerClient();
      if (supabase) {
        const top = candidates[0];
        await supabase.from("product_master").upsert(
          {
            cache_key: cacheKey,
            jan_code: top.janCode ?? null,
            product_name: top.productName,
            brand_or_maker: top.brandOrMaker ?? null,
            store_chain: top.storeChain ?? null,
            net_weight_g: top.netWeightG ?? null,
            sales_region: top.salesRegion ?? null,
            match_confidence: top.matchConfidence,
            official_calories_kcal: top.nutrients.officialCalories,
            protein_g: top.nutrients.protein,
            fat_g: top.nutrients.fat,
            carb_g: top.nutrients.carb,
            sugar_g: top.nutrients.sugar,
            fiber_g: top.nutrients.fiber,
            salt_g: top.nutrients.salt,
            saturated_fat_g: top.nutrients.saturatedFat,
            source_url: top.sourceUrl ?? null,
            source_fetched_at: nowIso,
          },
          { onConflict: "cache_key" }
        );
      }
    }

    return NextResponse.json({
      found: searchOut.result.found && candidates.length > 0,
      candidates,
      note: searchOut.result.note,
      cacheHit: false,
      usage: {
        endpoint: "product-search",
        modelName: searchOut.modelName,
        inputTokens: searchOut.inputTokens,
        outputTokens: searchOut.outputTokens,
        searchGrounded: true,
        estimatedCostJpy: searchOut.estimatedCostJpy,
        cacheHit: false,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        found: false,
        candidates: [],
        note:
          err instanceof Error
            ? `商品検索に失敗しました（${err.message}）。食品成分表または手動入力をご利用ください。`
            : "商品検索に失敗しました。",
      },
      { status: 500 }
    );
  }
}
