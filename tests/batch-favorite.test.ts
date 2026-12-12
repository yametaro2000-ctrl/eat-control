import { describe, it, expect } from "vitest";
import {
  applyBatchServingsToItems,
  buildMealRecordFromFavorite,
  calculateMealTotals,
  recalculateMealItem,
} from "@/lib/domain/nutrition";
import { createEmptyNutrients, findFoodMasterMatch } from "@/lib/domain/food-master-data";
import type { FavoriteMealRecord, MealItemRecord } from "@/types/domain";

describe("鍋4食分まとめ作り（1/4自動試算）＆お気に入り自動登録テスト", () => {
  it("4食分の鍋レシピから1食あたり（1/4）の重量・カロリー・PFC・消費原価を正確に試算できる", () => {
    const chicken = findFoodMasterMatch("鶏むね肉", "raw")!;
    const hakusai = findFoodMasterMatch("白菜", "raw")!;
    const tofu = findFoodMasterMatch("木綿豆腐")!;
    const nabeSoup = findFoodMasterMatch("鍋つゆ")!;

    const makeFullBatchItem = (
      food: typeof chicken,
      totalWeightG: number,
      idx: number
    ): MealItemRecord =>
      recalculateMealItem({
        id: `nabe-${idx}`,
        name: food.name,
        itemKind: "ingredient",
        cookingState: food.state,
        baseWeightG: totalWeightG,
        portionMultiplier: 1,
        consumedRatio: 1,
        effectiveWeightG: totalWeightG,
        foodMasterCode: food.foodCode,
        nutritionSourcePriority: 4,
        nutritionSourceLabel: food.sourceName,
        isEstimated: false,
        nutrientsPer100g: { ...food.nutrientsPer100g },
        nutrients: createEmptyNutrients(),
        estimatedCostJpy: Math.round((food.estimatedUnitPricePer100gJpy * totalWeightG) / 100),
        costSource: "unit_estimate",
      });

    // 鍋全体（4食分）：鶏むね600g + 白菜400g + 木綿豆腐300g + 鍋つゆ750g、材料費合計 1,200円
    const fullBatchItems = [
      makeFullBatchItem(chicken, 600, 1),
      makeFullBatchItem(hakusai, 400, 2),
      makeFullBatchItem(tofu, 300, 3),
      makeFullBatchItem(nabeSoup, 750, 4),
    ];
    const fullTotals = calculateMealTotals(fullBatchItems);

    // 4食分に分割（1食あたり 1/4）
    const { perServingItems, perServingCostJpy } = applyBatchServingsToItems(
      fullBatchItems,
      4,
      1200
    );
    const quarterTotals = calculateMealTotals(perServingItems);

    // 重量がすべて正確に 1/4 になっていること
    expect(perServingItems[0].effectiveWeightG).toBeCloseTo(150, 4); // 鶏むね 600/4
    expect(perServingItems[1].effectiveWeightG).toBeCloseTo(100, 4); // 白菜 400/4
    expect(perServingItems[2].effectiveWeightG).toBeCloseTo(75, 4);  // 豆腐 300/4
    expect(perServingItems[3].effectiveWeightG).toBeCloseTo(187.5, 4); // 鍋つゆ 750/4

    // カロリー・P・F・C・塩分が鍋全体の正確に 1/4 になっていること
    expect(quarterTotals.officialCalories!).toBeCloseTo(fullTotals.officialCalories! / 4, 4);
    expect(quarterTotals.protein!).toBeCloseTo(fullTotals.protein! / 4, 4);
    expect(quarterTotals.fat!).toBeCloseTo(fullTotals.fat! / 4, 4);
    expect(quarterTotals.carb!).toBeCloseTo(fullTotals.carb! / 4, 4);
    expect(quarterTotals.salt!).toBeCloseTo(fullTotals.salt! / 4, 4);

    // 1食あたりの消費原価が 1,200 ÷ 4 = 300円 になること
    expect(perServingCostJpy).toBe(300);

    // お気に入りに保存し、写真・手入力なしで自動記録できること（自炊のため実支出は二重計上しない）
    const favorite: FavoriteMealRecord = {
      id: "fav-nabe",
      name: "自宅の定番鍋（1/4食分）",
      defaultMealType: "dinner",
      storeName: "自炊",
      costCategory: "home_cooking",
      batchServings: 4,
      batchTotalCostJpy: 1200,
      itemsSnapshot: perServingItems,
      totalCaloriesKcal: quarterTotals.officialCalories,
      totalProteinG: quarterTotals.protein,
      totalFatG: quarterTotals.fat,
      totalCarbG: quarterTotals.carb,
      totalFiberG: quarterTotals.fiber,
      totalSaltG: quarterTotals.salt,
      estimatedCostJpy: perServingCostJpy,
      usageCount: 1,
    };

    const recorded = buildMealRecordFromFavorite({
      favorite,
      userId: "u1",
      mealDate: "2026-12-12",
      eatenAtIso: "2026-12-12T19:30:00+09:00",
      newMealId: "meal-auto-1",
    });

    expect(recorded.title).toBe("自宅の定番鍋（1/4食分）");
    expect(recorded.batchServings).toBe(4);
    expect(recorded.totals.officialCalories!).toBeCloseTo(quarterTotals.officialCalories!, 4);
    expect(recorded.totals.protein!).toBeCloseTo(quarterTotals.protein!, 4);
    expect(recorded.consumedCostJpy).toBe(300);
    // 自炊・まとめ作りなので実支出は null（まとめ買い支出と二重計上しない）
    expect(recorded.actualPaidJpy).toBeNull();
  });
});
