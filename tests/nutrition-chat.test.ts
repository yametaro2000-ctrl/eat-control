import { describe, it, expect } from "vitest";
import {
  buildFallbackNutritionChatReply,
  buildNutritionChatContext,
  buildQuickQuestionsForDate,
  detectNutrientIssues,
  getNutrientContributors,
} from "@/lib/domain/nutrition-chat";
import {
  buildDri2025NutrientRules,
  calculateMealTotals,
  recalculateMealItem,
  sumNutrients,
} from "@/lib/domain/nutrition";
import { createEmptyNutrients } from "@/lib/domain/food-master-data";
import { createEmptyProfile } from "@/lib/data/sample-data";
import { AiNutritionChatResponseSchema } from "@/lib/ai/schemas";
import type { MealItemRecord, MealRecord, NutritionTarget } from "@/types/domain";

function makeItem(params: {
  id: string;
  name: string;
  weightG: number;
  calories: number;
  protein: number;
  fat: number;
  carb: number;
  fiber: number;
  salt: number;
  saturatedFat?: number;
}): MealItemRecord {
  const factor = 100 / params.weightG;
  const per100 = createEmptyNutrients();
  per100.officialCalories = params.calories * factor;
  per100.protein = params.protein * factor;
  per100.fat = params.fat * factor;
  per100.carb = params.carb * factor;
  per100.fiber = params.fiber * factor;
  per100.salt = params.salt * factor;
  per100.saturatedFat = (params.saturatedFat ?? 1) * factor;

  return recalculateMealItem({
    id: params.id,
    name: params.name,
    itemKind: "ingredient",
    cookingState: "cooked",
    baseWeightG: params.weightG,
    portionMultiplier: 1,
    consumedRatio: 1,
    effectiveWeightG: params.weightG,
    nutritionSourcePriority: 4,
    nutritionSourceLabel: "テスト",
    isEstimated: false,
    nutrientsPer100g: per100,
    nutrients: createEmptyNutrients(),
    estimatedCostJpy: 200,
    costSource: "manual",
  });
}

function buildTestTarget(): NutritionTarget {
  const profile = createEmptyProfile("test@example.com", "u1");
  return {
    id: "t1",
    userId: "u1",
    isActive: true,
    pfcMode: "auto",
    targetCaloriesKcal: 1800,
    proteinRatioPct: 25,
    fatRatioPct: 25,
    carbRatioPct: 50,
    proteinG: 112.5,
    fatG: 50,
    carbG: 225,
    nutrientRules: buildDri2025NutrientRules({
      age: 30,
      biologicalSex: "male",
      targetCaloriesKcal: 1800,
      proteinG: 112.5,
      fatG: 50,
      carbG: 225,
      healthPreferences: profile.healthPreferences,
    }),
    referenceSource: "テスト基準",
    createdAt: "2026-05-10T00:00:00Z",
  };
}

describe("AI栄養相談チャット：寄与食材分析・コンテキスト・フォールバック応答", () => {
  const soupItem = makeItem({
    id: "i-soup",
    name: "ラーメンスープ",
    weightG: 300,
    calories: 180,
    protein: 6,
    fat: 12,
    carb: 10,
    fiber: 0.2,
    salt: 4.8,
  });
  const noodleItem = makeItem({
    id: "i-noodle",
    name: "中華麺",
    weightG: 200,
    calories: 320,
    protein: 10,
    fat: 2,
    carb: 64,
    fiber: 2.0,
    salt: 0.8,
  });
  const nabeSoupItem = makeItem({
    id: "i-nabe-soup",
    name: "鍋つゆ",
    weightG: 200,
    calories: 40,
    protein: 2,
    fat: 0.5,
    carb: 6,
    fiber: 0.1,
    salt: 3.2,
  });
  const chickenItem = makeItem({
    id: "i-chicken",
    name: "鶏むね肉",
    weightG: 150,
    calories: 165,
    protein: 34,
    fat: 2.5,
    carb: 0,
    fiber: 0,
    salt: 0.2,
  });

  const lunchMeal: MealRecord = {
    id: "m-lunch",
    userId: "u1",
    eatenAt: "2026-05-10T12:00:00+09:00",
    mealDate: "2026-05-10",
    mealType: "lunch",
    title: "醤油ラーメン",
    storeName: "ラーメン店",
    costCategory: "dining_out",
    items: [soupItem, noodleItem],
    images: [],
    totals: calculateMealTotals([soupItem, noodleItem]),
    isConfirmed: true,
    hasEstimatedValues: false,
    consumptionRatio: 1,
    actualPaidJpy: 900,
    consumedCostJpy: 900,
    costSource: "manual",
    notes: "",
    isFavorite: false,
    createdAt: "2026-05-10T12:00:00+09:00",
    updatedAt: "2026-05-10T12:00:00+09:00",
  };

  const dinnerMeal: MealRecord = {
    id: "m-dinner",
    userId: "u1",
    eatenAt: "2026-05-10T19:00:00+09:00",
    mealDate: "2026-05-10",
    mealType: "dinner",
    title: "自宅の定番鍋",
    storeName: "自炊",
    costCategory: "home_cooking",
    items: [nabeSoupItem, chickenItem],
    images: [],
    totals: calculateMealTotals([nabeSoupItem, chickenItem]),
    isConfirmed: true,
    hasEstimatedValues: false,
    consumptionRatio: 1,
    actualPaidJpy: null,
    consumedCostJpy: 350,
    costSource: "unit_estimate",
    notes: "",
    isFavorite: true,
    createdAt: "2026-05-10T19:00:00+09:00",
    updatedAt: "2026-05-10T19:00:00+09:00",
  };

  const meals = [lunchMeal, dinnerMeal];

  it("食塩相当量の料理・食材別寄与ランキングを正確に降順計算する", () => {
    const summary = getNutrientContributors(meals, "salt");
    expect(summary.totalValue).toBeCloseTo(9.0, 2);
    expect(summary.byItem[0].itemName).toBe("ラーメンスープ");
    expect(summary.byItem[0].mealTitle).toBe("醤油ラーメン");
    expect(summary.byItem[0].value).toBeCloseTo(4.8, 2);
    expect(summary.byItem[0].sharePct).toBeCloseTo(53.3, 1);

    expect(summary.byItem[1].itemName).toBe("鍋つゆ");
    expect(summary.byItem[1].mealTitle).toBe("自宅の定番鍋");
    expect(summary.byItem[1].value).toBeCloseTo(3.2, 2);
  });

  it("食塩上限超過と食物繊維不足を検出し、原因食材とクイック質問を生成する", () => {
    const target = buildTestTarget();
    const totals = sumNutrients(meals.map((m) => m.totals));
    const issues = detectNutrientIssues({ meals, totals, target });

    const saltIssue = issues.excesses.find((e) => e.key === "salt");
    expect(saltIssue).toBeDefined();
    expect(saltIssue!.evaluation.status).toBe("over_limit");
    expect(saltIssue!.topContributors[0].itemName).toBe("ラーメンスープ");

    const fiberIssue = issues.deficiencies.find((d) => d.key === "fiber");
    expect(fiberIssue).toBeDefined();
    expect(fiberIssue!.evaluation.status).toBe("low");

    const quickQs = buildQuickQuestionsForDate({ meals, target });
    expect(quickQs.some((q) => q.focusNutrientKey === "salt" && q.kind === "excess")).toBe(true);
    expect(quickQs.some((q) => q.focusNutrientKey === "fiber" && q.kind === "deficiency")).toBe(
      true
    );
  });

  it("AIへ渡すコンテキストに原因食材・過不足・アレルギー情報が含まれる", () => {
    const target = buildTestTarget();
    const profile = {
      ...createEmptyProfile("test@example.com", "u1"),
      allergies: ["えび", "そば"],
      dislikedFoods: ["納豆"],
    };

    const ctx = buildNutritionChatContext({
      targetDate: "2026-05-10",
      meals,
      target,
      profile,
      focusNutrientKey: "salt",
    });

    expect(ctx).toContain("醤油ラーメン");
    expect(ctx).toContain("ラーメンスープ");
    expect(ctx).toContain("鍋つゆ");
    expect(ctx).toContain("食物繊維");
    expect(ctx).toContain("えび・そば");
    expect(ctx).toContain("納豆");
  });

  it("フォールバック応答で食塩超過の原因料理・食材と減塩のコツを具体的に返す", () => {
    const target = buildTestTarget();
    const profile = createEmptyProfile("test@example.com", "u1");

    const res = buildFallbackNutritionChatReply({
      question: "今日の食塩相当量が上限超過していますが、どの料理の何が原因ですか？",
      meals,
      target,
      profile,
      focusNutrientKey: "salt",
    });

    expect(res.reply).toContain("醤油ラーメン");
    expect(res.reply).toContain("ラーメンスープ");
    expect(res.reply).toContain("鍋つゆ");
    expect(res.reply).toContain("無理なく控えるポイント");
    expect(res.suggestedFollowUps.length).toBeGreaterThan(0);
  });

  it("フォールバック応答で食物繊維不足に対してアレルギー除外＆塩分控えめ食材を提案する", () => {
    const target = buildTestTarget();
    const profile = {
      ...createEmptyProfile("test@example.com", "u1"),
      allergies: ["大豆", "納豆"],
    };

    const res = buildFallbackNutritionChatReply({
      question: "食物繊維が不足傾向ですが何を食べたらいいですか？",
      meals,
      target,
      profile,
      focusNutrientKey: "fiber",
    });

    expect(res.reply).toContain("食物繊維");
    expect(res.reply).toContain("おすすめ食材");
    expect(res.reply).not.toContain("納豆");
  });

  it("AiNutritionChatResponseSchema が正常にパースできる", () => {
    const parsed = AiNutritionChatResponseSchema.parse({
      reply: "ラーメンスープの塩分が4.8gと多めです。",
      suggestedFollowUps: ["コンビニで買える低塩分メニューは？", "食物繊維を足すには？"],
    });
    expect(parsed.reply).toContain("4.8g");
    expect(parsed.suggestedFollowUps).toHaveLength(2);
  });
});
