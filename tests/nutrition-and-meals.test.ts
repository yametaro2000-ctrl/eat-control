import { describe, it, expect } from "vitest";
import {
  analyzePfcHistory,
  buildDri2025NutrientRules,
  calculateMealTotals,
  recalculateMealItem,
  scaleNutrientsByWeight,
  sumNutrients,
} from "@/lib/domain/nutrition";
import { createEmptyNutrients, findFoodMasterMatch } from "@/lib/domain/food-master-data";
import { applyLeftoverRatioPreservingPayment } from "@/lib/domain/cost";
import { isoToTokyoDate } from "@/lib/domain/date-utils";
import { AiMealAnalysisResultSchema } from "@/lib/ai/schemas";
import { convertAiResultToMealItems } from "@/lib/ai/gemini";
import type { MealItemRecord, MealRecord, NutritionTarget } from "@/types/domain";

describe("栄養計算・食べ残し・不明値null保持・日付またぎ・AI構造化出力", () => {
  it("不明な栄養成分はnullのまま保持し、0として扱わない", () => {
    const partial = createEmptyNutrients();
    partial.officialCalories = 200;
    partial.protein = 15;
    // vitaminD や calcium は null のまま

    const scaled = scaleNutrientsByWeight(partial, 150);
    expect(scaled.officialCalories).toBeCloseTo(300, 4);
    expect(scaled.protein).toBeCloseTo(22.5, 4);
    expect(scaled.vitaminD).toBeNull();
    expect(scaled.calcium).toBeNull();

    const summed = sumNutrients([scaled, createEmptyNutrients()]);
    expect(summed.vitaminD).toBeNull();
    expect(summed.calcium).toBeNull();
  });

  it("食材量変更と食べ残し調整で栄養量が再計算され、購入金額は変わらない", () => {
    const rice = findFoodMasterMatch("白米", "cooked")!;
    const karaage = findFoodMasterMatch("唐揚げ", "fried")!;

    const item1 = recalculateMealItem({
      id: "i1",
      name: rice.name,
      itemKind: "ingredient",
      cookingState: "cooked",
      baseWeightG: 200,
      portionMultiplier: 1,
      consumedRatio: 1,
      effectiveWeightG: 200,
      nutritionSourcePriority: 4,
      nutritionSourceLabel: rice.sourceName,
      isEstimated: false,
      nutrientsPer100g: rice.nutrientsPer100g,
      nutrients: createEmptyNutrients(),
      estimatedCostJpy: 64,
      costSource: "unit_estimate",
    });

    const item2 = recalculateMealItem({
      id: "i2",
      name: karaage.name,
      itemKind: "ingredient",
      cookingState: "fried",
      baseWeightG: 180,
      portionMultiplier: 1,
      consumedRatio: 1,
      effectiveWeightG: 180,
      nutritionSourcePriority: 4,
      nutritionSourceLabel: karaage.sourceName,
      isEstimated: false,
      nutrientsPer100g: karaage.nutrientsPer100g,
      nutrients: createEmptyNutrients(),
      estimatedCostJpy: 396,
      costSource: "unit_estimate",
    });

    const fullTotals = calculateMealTotals([item1, item2]);
    // 半分残した場合（consumedRatio = 0.5）
    const halfItem1 = recalculateMealItem({ ...item1, consumedRatio: 0.5 });
    const halfItem2 = recalculateMealItem({ ...item2, consumedRatio: 0.5 });
    const halfTotals = calculateMealTotals([halfItem1, halfItem2]);

    expect(halfTotals.officialCalories!).toBeCloseTo(fullTotals.officialCalories! * 0.5, 4);
    expect(halfTotals.protein!).toBeCloseTo(fullTotals.protein! * 0.5, 4);

    // 食べ残しても購入金額（実支払金額 880円）が変わらないこと
    const meal: MealRecord = {
      id: "m1",
      userId: "u1",
      eatenAt: "2026-05-10T12:30:00+09:00",
      mealDate: "2026-05-10",
      mealType: "lunch",
      title: "唐揚げ定食",
      storeName: "定食屋",
      costCategory: "dining_out",
      items: [item1, item2],
      images: [],
      totals: fullTotals,
      isConfirmed: true,
      hasEstimatedValues: false,
      consumptionRatio: 1,
      actualPaidJpy: 880,
      consumedCostJpy: 880,
      costSource: "manual",
      notes: "",
      isFavorite: false,
      createdAt: "2026-05-10T12:30:00+09:00",
      updatedAt: "2026-05-10T12:30:00+09:00",
    };

    const afterLeftover = applyLeftoverRatioPreservingPayment(meal, 0.5);
    expect(afterLeftover.consumptionRatio).toBe(0.5);
    expect(afterLeftover.actualPaidJpy).toBe(880);
  });

  it("日付をまたいだ食事（UTCとAsia/Tokyo境界）を正しく日本時間で分類し、未記録日を平均0gに含めない", () => {
    // UTC 2026-05-10T16:00:00Z は Asia/Tokyo で 2026-05-11 01:00（夜食）
    expect(isoToTokyoDate("2026-05-10T16:00:00Z")).toBe("2026-05-11");

    const day1Nutrients = createEmptyNutrients();
    day1Nutrients.officialCalories = 1800;
    day1Nutrients.pfcCalories = 1800;
    day1Nutrients.protein = 100;
    day1Nutrients.fat = 50;
    day1Nutrients.carb = 237.5;

    const meal: MealRecord = {
      id: "m-day1",
      userId: "u1",
      eatenAt: "2026-05-10T12:00:00+09:00",
      mealDate: "2026-05-10",
      mealType: "lunch",
      title: "テスト食",
      storeName: "自炊",
      costCategory: "home_cooking",
      items: [],
      images: [],
      totals: day1Nutrients,
      isConfirmed: true,
      hasEstimatedValues: false,
      consumptionRatio: 1,
      actualPaidJpy: null,
      consumedCostJpy: 400,
      costSource: "unit_estimate",
      notes: "",
      isFavorite: false,
      createdAt: "2026-05-10T12:00:00+09:00",
      updatedAt: "2026-05-10T12:00:00+09:00",
    };

    const target: NutritionTarget = {
      id: "nt1",
      userId: "u1",
      isActive: true,
      pfcMode: "ratio",
      targetCaloriesKcal: 2000,
      proteinRatioPct: 20,
      fatRatioPct: 25,
      carbRatioPct: 55,
      proteinG: 100,
      fatG: 55.555,
      carbG: 275,
      nutrientRules: buildDri2025NutrientRules({
        age: 30,
        biologicalSex: "male",
        targetCaloriesKcal: 2000,
        proteinG: 100,
        fatG: 55.555,
        carbG: 275,
        healthPreferences: {
          reduceSalt: false,
          reduceFat: false,
          reduceSaturatedFat: false,
          increaseFiber: false,
          maintainMuscle: false,
          doctorOrderedTargets: "",
          otherNotes: "",
          isPregnantOrNursing: false,
          isUnderMedicalTreatment: false,
        },
      }),
      referenceSource: "厚労省2025",
      createdAt: "2026-05-01T00:00:00Z",
    };

    // 7日間（5/10〜5/16）のうち1日だけ記録 → 未記録6日を0gとして割らず、平均100g/日になること
    const analysis = analyzePfcHistory({
      meals: [meal],
      dailyLogs: [],
      target,
      startDate: "2026-05-10",
      endDate: "2026-05-16",
    });

    expect(analysis.totalDays).toBe(7);
    expect(analysis.recordedDays).toBe(1);
    expect(analysis.avgProteinG).toBeCloseTo(100, 4);
    expect(analysis.avgCaloriesKcal).toBeCloseTo(1800, 4);
  });

  it("栄養成分表示読み取り(優先度1)と日本食品標準成分表ベース(優先度4)の変換が正しく動作する", () => {
    const sampleAiPayload = {
      dishTitle: "コンビニ弁当（栄養成分表示読み取り）",
      productName: "幕の内弁当",
      makerName: "テストコンビニ",
      storeName: "セブン-イレブン",
      janCode: "4900000000001",
      costCategory: "convenience_store",
      detectedSameDishAcrossPhotos: true,
      isNutritionLabelPhoto: true,
      estimatedTotalPriceJpy: 540,
      priceSource: "package",
      confidence: 0.96,
      reasoning: "裏面パッケージの栄養成分表示から直接読み取り",
      followUpQuestions: [],
      items: [
        {
          name: "幕の内弁当（公式栄養表示）",
          itemKind: "product",
          cookingState: "ready_to_eat",
          cookingMethod: null,
          estimatedWeightG: 420,
          nutritionSourcePriority: 1,
          nutritionSourceLabel: "撮影した栄養成分表示",
          nutrientsForThisPortion: {
            officialCalories: 612,
            protein: 24.5,
            fat: 18.2,
            carb: 87.4,
            sugar: 83.1,
            fiber: 4.3,
            salt: 2.9,
            saturatedFat: null,
          },
          estimatedPriceJpy: 540,
        },
      ],
    };

    const validated = AiMealAnalysisResultSchema.parse(sampleAiPayload);
    const items: MealItemRecord[] = convertAiResultToMealItems({ aiResult: validated });

    expect(items).toHaveLength(1);
    expect(items[0].nutritionSourcePriority).toBe(1);
    expect(items[0].isEstimated).toBe(false);
    expect(items[0].nutrients.officialCalories).toBeCloseTo(612, 2);
    expect(items[0].nutrients.saturatedFat).toBeNull(); // 不明値は0にならない
  });

  it("AI出力でitemKindに日本語（調味料）やcookingStateにprocessedが返っても安全に正規化パースできる", () => {
    const noisyAiPayload = {
      dishTitle: "自宅のキムチ鍋（食材パッケージ）",
      costCategory: "スーパー",
      confidence: 88,
      reasoning: "もやし・カット野菜・鍋つゆパックを認識",
      items: [
        {
          name: "キムチ鍋つゆストレート",
          itemKind: "調味料",
          cookingState: "processed",
          estimatedWeightG: 750,
          nutritionSourcePriority: 2,
          nutritionSourceLabel: "商品パッケージ情報",
          nutrientsForThisPortion: {
            officialCalories: "135kcal",
            protein: 8.2,
            fat: 2.1,
            carb: 20.5,
            sugar: null,
            fiber: null,
            salt: 14.2,
            saturatedFat: null,
          },
          estimatedPriceJpy: 298,
        },
      ],
    };

    const validated = AiMealAnalysisResultSchema.parse(noisyAiPayload);
    expect(validated.costCategory).toBe("supermarket");
    expect(validated.confidence).toBeCloseTo(0.88, 4);
    expect(validated.items[0].itemKind).toBe("condiment");
    expect(validated.items[0].cookingState).toBe("ready_to_eat");
    expect(validated.items[0].nutrientsForThisPortion.officialCalories).toBe(135);
    expect(validated.items[0].nutrientsForThisPortion.saturatedFat).toBeNull();
  });
});
