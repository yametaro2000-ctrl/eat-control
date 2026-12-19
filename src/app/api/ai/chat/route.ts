import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, requireAuthenticatedUser } from "@/lib/security/auth-guard";
import { chatNutritionWithGemini } from "@/lib/ai/gemini";
import { isGeminiConfigured } from "@/lib/supabase/config";
import {
  buildFallbackNutritionChatReply,
  buildNutritionChatContext,
} from "@/lib/domain/nutrition-chat";
import { sumNutrients } from "@/lib/domain/nutrition";
import type {
  MealItemRecord,
  MealRecord,
  NutrientKey,
  NutritionTarget,
  UserProfile,
} from "@/types/domain";

const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(2000),
});

const NutritionChatRequestSchema = z.object({
  message: z.string().trim().min(1, "質問内容を入力してください。").max(1000),
  history: z.array(ChatMessageSchema).max(20).default([]),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  meals: z.array(z.any()).max(40).default([]),
  draftItems: z.array(z.any()).max(40).optional(),
  draftTitle: z.string().max(120).optional(),
  target: z.any(),
  profile: z.any(),
  focusNutrientKey: z.string().nullable().optional(),
  monthlyBudgetJpy: z.number().min(0).optional(),
  currentMonthSpentJpy: z.number().min(0).optional(),
  stopOnBudgetReached: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit({
    key: `ai-chat:${auth.userId}`,
    maxRequests: 30,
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
    const parsed = NutritionChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "リクエスト形式が正しくありません。" },
        { status: 400 }
      );
    }

    const {
      message,
      history,
      targetDate,
      meals,
      draftItems,
      draftTitle,
      target,
      profile,
      focusNutrientKey,
      monthlyBudgetJpy = Number(process.env.DEFAULT_MONTHLY_API_BUDGET_JPY || "1500"),
      currentMonthSpentJpy = 0,
      stopOnBudgetReached = true,
    } = parsed.data;

    const typedMeals = meals as MealRecord[];
    const typedDraftItems = draftItems as MealItemRecord[] | undefined;
    const typedTarget = target as NutritionTarget;
    const typedProfile = profile as UserProfile;
    const typedFocusKey = (focusNutrientKey ?? null) as NutrientKey | null;

    // ドラフト食材がある場合はフォールバック分析にも含める
    const effectiveMealsForFallback: MealRecord[] =
      typedDraftItems && typedDraftItems.length > 0
        ? [
            ...typedMeals,
            {
              id: "draft-preview",
              userId: typedProfile.id ?? "user",
              eatenAt: `${targetDate}T12:00:00+09:00`,
              mealDate: targetDate,
              mealType: "other",
              title: `${draftTitle?.trim() || "入力中の食事"}（保存前）`,
              storeName: "",
              costCategory: "other",
              items: typedDraftItems,
              images: [],
              totals: sumNutrients(typedDraftItems.map((i) => i.nutrients)),
              isConfirmed: false,
              hasEstimatedValues: typedDraftItems.some((i) => i.isEstimated),
              consumptionRatio: 1,
              actualPaidJpy: null,
              consumedCostJpy: null,
              costSource: "unknown",
              notes: "",
              isFavorite: false,
              createdAt: "",
              updatedAt: "",
            },
          ]
        : typedMeals;

    // 予算ガード超過時はAI呼び出しを止めてローカル分析フォールバックで安全に回答
    const isBudgetExceeded =
      stopOnBudgetReached && monthlyBudgetJpy > 0 && currentMonthSpentJpy >= monthlyBudgetJpy;

    if (!isGeminiConfigured() || isBudgetExceeded) {
      const fallback = buildFallbackNutritionChatReply({
        question: message,
        meals: effectiveMealsForFallback,
        target: typedTarget,
        profile: typedProfile,
        focusNutrientKey: typedFocusKey,
      });
      return NextResponse.json({
        reply: fallback.reply,
        suggestedFollowUps: fallback.suggestedFollowUps,
        fallbackMode: true,
        fallbackReason: isBudgetExceeded ? "budget_reached" : "gemini_unconfigured",
      });
    }

    const contextText = buildNutritionChatContext({
      targetDate,
      meals: typedMeals,
      target: typedTarget,
      profile: typedProfile,
      focusNutrientKey: typedFocusKey,
      draftItems: typedDraftItems,
      draftTitle,
    });

    try {
      const aiOut = await chatNutritionWithGemini({
        nutritionContextText: contextText,
        history,
        userMessage: message,
      });

      return NextResponse.json({
        reply: aiOut.result.reply,
        suggestedFollowUps: aiOut.result.suggestedFollowUps,
        fallbackMode: false,
        usage: {
          endpoint: "ai-chat",
          modelName: aiOut.modelName,
          inputTokens: aiOut.inputTokens,
          outputTokens: aiOut.outputTokens,
          estimatedCostJpy: aiOut.estimatedCostJpy,
          cacheHit: false,
        },
      });
    } catch {
      // AI一時エラー時も料理・食材寄与ランキング付きのローカル回答で継続
      const fallback = buildFallbackNutritionChatReply({
        question: message,
        meals: effectiveMealsForFallback,
        target: typedTarget,
        profile: typedProfile,
        focusNutrientKey: typedFocusKey,
      });
      return NextResponse.json({
        reply: fallback.reply,
        suggestedFollowUps: fallback.suggestedFollowUps,
        fallbackMode: true,
        fallbackReason: "ai_error_fallback",
      });
    }
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "栄養相談チャットの処理に失敗しました。",
      },
      { status: 500 }
    );
  }
}
