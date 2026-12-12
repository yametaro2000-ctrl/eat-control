import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, requireAuthenticatedUser } from "@/lib/security/auth-guard";
import { generateAdviceWithGemini } from "@/lib/ai/gemini";
import { isGeminiConfigured } from "@/lib/supabase/config";
import {
  BASELINE_MEAL_CANDIDATES,
  rankMealSuggestions,
  type AdviceFilterKey,
  type MealCandidate,
} from "@/lib/domain/meal-ranking";
import type { NutrientValues, NutritionTarget, UserProfile } from "@/types/domain";

const AdviceRequestSchema = z.object({
  profile: z.any(),
  target: z.any(),
  todayTotals: z.any(),
  remainingMealsCount: z.number().min(1).max(6).default(1),
  filters: z.array(z.string()).default([]),
  recentSummaryText: z.string().max(1500).default(""),
  useAi: z.boolean().default(true),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit({
    key: `advice:${auth.userId}`,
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
    const parsed = AdviceRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "リクエスト形式が不正です。" }, { status: 400 });
    }

    const {
      profile,
      target,
      todayTotals,
      remainingMealsCount,
      filters,
      recentSummaryText,
      useAi,
    } = parsed.data as {
      profile: UserProfile;
      target: NutritionTarget;
      todayTotals: NutrientValues;
      remainingMealsCount: number;
      filters: AdviceFilterKey[];
      recentSummaryText: string;
      useAi: boolean;
    };

    let allCandidates: MealCandidate[] = [...BASELINE_MEAL_CANDIDATES];
    let evaluation =
      "現在の残りカロリーとPFCバランスに基づき、栄養計算エンジンが最適なメニュー候補をランキングしました。";
    let nextMealFocus = "たんぱく質を確保しつつ、脂質と食塩相当量の上限を意識して選びましょう。";
    let usage: Record<string, unknown> | undefined;

    if (useAi && isGeminiConfigured()) {
      try {
        const contextSummary = JSON.stringify({
          remainingMealsCount,
          targetCalories: target.targetCaloriesKcal,
          targetPfcG: { p: target.proteinG, f: target.fatG, c: target.carbG },
          todayActual: {
            cal: todayTotals.officialCalories ?? todayTotals.pfcCalories ?? 0,
            p: todayTotals.protein ?? 0,
            f: todayTotals.fat ?? 0,
            c: todayTotals.carb ?? 0,
            fiber: todayTotals.fiber ?? 0,
            salt: todayTotals.salt ?? 0,
          },
          allergies: profile.allergies,
          dislikedFoods: profile.dislikedFoods,
          dietaryRestrictions: profile.dietaryRestrictions,
          perMealBudgetJpy: profile.perMealBudgetJpy,
          healthPreferences: profile.healthPreferences,
          filters,
          recentSummaryText,
        });

        const aiOut = await generateAdviceWithGemini({ contextSummary });
        evaluation = aiOut.result.evaluation;
        nextMealFocus = aiOut.result.nextMealFocus;
        const aiCandidates: MealCandidate[] = aiOut.result.candidates.map((c, idx) => ({
          id: `ai-cand-${Date.now()}-${idx}`,
          pattern: c.pattern,
          menuName: c.menuName,
          storeOrChain: c.storeOrChain ?? undefined,
          productNames: c.productNames,
          ingredients: c.ingredients,
          allergens: c.allergens,
          prepMinutes: c.prepMinutes,
          requiresCooking: c.requiresCooking,
          caloriesKcal: c.caloriesKcal,
          proteinG: c.proteinG,
          fatG: c.fatG,
          carbG: c.carbG,
          fiberG: c.fiberG,
          saltG: c.saltG,
          saturatedFatG: c.saturatedFatG,
          estimatedCostJpy: c.estimatedCostJpy,
          reason: c.reason,
        }));
        allCandidates = [...aiCandidates, ...BASELINE_MEAL_CANDIDATES];
        usage = {
          endpoint: "ai-advice",
          modelName: aiOut.modelName,
          inputTokens: aiOut.inputTokens,
          outputTokens: aiOut.outputTokens,
          estimatedCostJpy: aiOut.estimatedCostJpy,
          cacheHit: false,
        };
      } catch {
        // AI失敗時もプログラム側ベースライン候補でサービス継続
      }
    }

    // プログラム側で必ずアレルギー除外・栄養再計算・ランキングを実行
    const ranked = rankMealSuggestions({
      candidates: allCandidates,
      profile,
      target,
      todayTotals,
      remainingMealsCount,
      filters,
    });

    return NextResponse.json({
      evaluation,
      nextMealFocus,
      rankedSuggestions: ranked,
      usage,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "食事提案の生成に失敗しました。",
      },
      { status: 500 }
    );
  }
}
