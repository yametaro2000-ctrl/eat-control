import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, requireAuthenticatedUser } from "@/lib/security/auth-guard";
import { analyzeMealWithGemini, convertAiResultToMealItems } from "@/lib/ai/gemini";
import { isGeminiConfigured, isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { findFoodMasterMatch, createEmptyNutrients } from "@/lib/domain/food-master-data";
import { recalculateMealItem } from "@/lib/domain/nutrition";
import { generateId } from "@/lib/utils";
import type { MealItemRecord } from "@/types/domain";

const RequestSchema = z.object({
  images: z
    .array(
      z.object({
        base64: z.string().min(10),
        mimeType: z.string().default("image/jpeg"),
        sha256: z.string().min(4),
        kind: z.string().default("meal"),
      })
    )
    .max(5)
    .default([]),
  textDescription: z.string().max(1000).optional(),
  photoRelationHint: z.enum(["same_dish", "separate_dishes", "auto"]).default("auto"),
  monthlyBudgetJpy: z.number().min(0).optional(),
  currentMonthSpentJpy: z.number().min(0).optional(),
  stopOnBudgetReached: z.boolean().optional(),
});

// サーバーメモリキャッシュ（同一画像の重複解析防止）
const analysisMemoryCache = new Map<string, { items: MealItemRecord[]; meta: Record<string, unknown> }>();

/**
 * Gemini API未設定時のテキスト解析用フォールバック（日本食品標準成分表ベースで実計算）
 */
function buildTextFallbackItems(textDescription: string): MealItemRecord[] {
  const tokens = textDescription
    .split(/[\n、,・＋+/\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const items: MealItemRecord[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const weightMatch = token.match(/(\d+(?:\.\d+)?)\s*(?:g|ｇ|ml|ｍｌ)/i);
    const cleanName = token.replace(/(\d+(?:\.\d+)?)\s*(?:g|ｇ|ml|ｍｌ)/gi, "").trim() || token;
    const foodMatch = findFoodMasterMatch(cleanName);

    if (foodMatch) {
      const weightG = weightMatch ? Number(weightMatch[1]) : foodMatch.defaultServingG;
      const baseItem: MealItemRecord = {
        id: generateId(),
        name: foodMatch.name,
        itemKind: "ingredient",
        cookingState: foodMatch.state,
        baseWeightG: weightG,
        portionMultiplier: 1,
        consumedRatio: 1,
        effectiveWeightG: weightG,
        foodMasterCode: foodMatch.foodCode,
        nutritionSourcePriority: 4,
        nutritionSourceLabel: foodMatch.sourceName,
        isEstimated: true,
        nutrientsPer100g: { ...foodMatch.nutrientsPer100g },
        nutrients: createEmptyNutrients(),
        estimatedCostJpy: Math.round((foodMatch.estimatedUnitPricePer100gJpy * weightG) / 100),
        costSource: "unit_estimate",
      };
      items.push(recalculateMealItem(baseItem));
    }
  }
  return items;
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit({
    key: `analyze-meal:${auth.userId}`,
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
    const parsed = RequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "入力形式が正しくありません。", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const {
      images,
      textDescription,
      photoRelationHint,
      monthlyBudgetJpy = Number(process.env.DEFAULT_MONTHLY_API_BUDGET_JPY || "1500"),
      currentMonthSpentJpy = 0,
      stopOnBudgetReached = true,
    } = parsed.data;

    if (images.length === 0 && !textDescription?.trim()) {
      return NextResponse.json(
        { error: "写真または食事内容のテキストを入力してください。" },
        { status: 400 }
      );
    }

    // 月間API予算ガード
    if (stopOnBudgetReached && currentMonthSpentJpy >= monthlyBudgetJpy && monthlyBudgetJpy > 0) {
      return NextResponse.json(
        {
          error: "今月のAI利用予算上限に達しているためAI解析を停止しています。手動入力または過去メニューから登録してください。",
          code: "BUDGET_REACHED",
        },
        { status: 402 }
      );
    }

    // 同一画像ハッシュによる重複解析防止
    const cacheKey = [
      auth.userId,
      photoRelationHint,
      images.map((i) => i.sha256).sort().join("|"),
      (textDescription ?? "").trim(),
    ].join("::");

    const cached = analysisMemoryCache.get(cacheKey);
    if (cached) {
      return NextResponse.json({
        ...cached.meta,
        items: cached.items,
        cacheHit: true,
        usage: {
          endpoint: "analyze-meal",
          modelName: "cache",
          inputTokens: 0,
          outputTokens: 0,
          estimatedCostJpy: 0,
          cacheHit: true,
        },
      });
    }

    // Gemini未設定時の明示的エラー＋テキスト成分表フォールバック
    if (!isGeminiConfigured()) {
      if (textDescription?.trim()) {
        const matchedItems = buildTextFallbackItems(textDescription);
        if (matchedItems.length > 0) {
          return NextResponse.json({
            dishTitle: textDescription.trim().slice(0, 40),
            storeName: null,
            costCategory: "home_cooking",
            estimatedTotalPriceJpy: matchedItems.reduce(
              (acc, it) => acc + (it.estimatedCostJpy ?? 0),
              0
            ),
            priceSource: "unit_estimate",
            confidence: 0.7,
            reasoning:
              "GEMINI_API_KEY が未設定のため、入力テキストから日本食品標準成分表マスタに一致した食材をプログラム側で自動計算しました。",
            followUpQuestions: [],
            items: matchedItems,
            cacheHit: false,
            fallbackMode: true,
          });
        }
      }

      return NextResponse.json(
        {
          error:
            "GEMINI_API_KEY が未設定のためAI画像解析を実行できません。手動入力・食品成分表検索からそのまま登録できます（.env.local に GEMINI_API_KEY を設定するとAI画像解析が有効になります）。",
          code: "GEMINI_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

    // Gemini API 実行
    const aiOut = await analyzeMealWithGemini({
      images: images.map((i) => ({ base64: i.base64, mimeType: i.mimeType, kind: i.kind })),
      textDescription,
      photoRelationHint,
    });

    const mealItems = convertAiResultToMealItems({ aiResult: aiOut.result });

    // Supabase接続時は api_usage_logs と ai_analyses を永続化
    if (isSupabaseConfigured() && !auth.isLocalPreview) {
      const supabase = await createSupabaseServerClient();
      if (supabase) {
        await supabase.from("api_usage_logs").insert({
          user_id: auth.userId,
          endpoint: "analyze-meal",
          model_name: aiOut.modelName,
          input_tokens: aiOut.inputTokens,
          output_tokens: aiOut.outputTokens,
          search_grounded: false,
          cache_hit: false,
          estimated_cost_jpy: aiOut.estimatedCostJpy,
          status: "success",
        });
      }
    }

    const responseMeta = {
      dishTitle: aiOut.result.dishTitle,
      productName: aiOut.result.productName,
      makerName: aiOut.result.makerName,
      storeName: aiOut.result.storeName,
      janCode: aiOut.result.janCode,
      costCategory: aiOut.result.costCategory,
      detectedSameDishAcrossPhotos: aiOut.result.detectedSameDishAcrossPhotos,
      isNutritionLabelPhoto: aiOut.result.isNutritionLabelPhoto,
      estimatedTotalPriceJpy: aiOut.result.estimatedTotalPriceJpy,
      priceSource: aiOut.result.priceSource,
      confidence: aiOut.result.confidence,
      reasoning: aiOut.result.reasoning,
      followUpQuestions: aiOut.result.followUpQuestions,
    };

    analysisMemoryCache.set(cacheKey, { items: mealItems, meta: responseMeta });

    return NextResponse.json({
      ...responseMeta,
      items: mealItems,
      cacheHit: false,
      usage: {
        endpoint: "analyze-meal",
        modelName: aiOut.modelName,
        inputTokens: aiOut.inputTokens,
        outputTokens: aiOut.outputTokens,
        estimatedCostJpy: aiOut.estimatedCostJpy,
        cacheHit: false,
      },
    });
  } catch (err) {
    console.error("[analyze-meal] error");
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `AI解析に失敗しました: ${err.message}。写真と入力は保持されていますので再試行または手動入力へ進めます。`
            : "AI解析に失敗しました。手動入力へ切り替えて登録できます。",
      },
      { status: 500 }
    );
  }
}
