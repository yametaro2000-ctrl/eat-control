// ============================================================================
// AI出力の厳格なZodスキーマ定義（自由記述依存を排除）
// ============================================================================

import { z } from "zod";

export const nullableNumber = z.number().finite().nullable();

export const AiMealItemSchema = z.object({
  name: z.string().min(1),
  itemKind: z.enum(["dish", "ingredient", "product", "condiment", "drink"]).default("ingredient"),
  cookingState: z
    .enum(["raw", "cooked", "boiled", "grilled", "fried", "dried", "ready_to_eat"])
    .default("cooked"),
  cookingMethod: z.string().nullable().default(null),
  estimatedWeightG: z.number().min(0).max(5000),
  /** 商品公式表示または栄養成分表示が直接読み取れた場合は1〜3、一般食材は4〜5 */
  nutritionSourcePriority: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
  ]),
  nutritionSourceLabel: z.string(),
  /** 1食/この分量あたりの直接読み取り値またはAI推定値（不明は必ずnull） */
  nutrientsForThisPortion: z.object({
    officialCalories: nullableNumber,
    protein: nullableNumber,
    fat: nullableNumber,
    carb: nullableNumber,
    sugar: nullableNumber,
    fiber: nullableNumber,
    salt: nullableNumber,
    saturatedFat: nullableNumber,
  }),
  estimatedPriceJpy: nullableNumber,
});

export const AiMealAnalysisResultSchema = z.object({
  dishTitle: z.string().min(1),
  productName: z.string().nullable().default(null),
  makerName: z.string().nullable().default(null),
  storeName: z.string().nullable().default(null),
  janCode: z.string().nullable().default(null),
  costCategory: z
    .enum([
      "home_cooking",
      "convenience_store",
      "supermarket",
      "dining_out",
      "delivery",
      "cafe",
      "drink",
      "sweets",
      "alcohol",
      "other",
    ])
    .default("home_cooking"),
  detectedSameDishAcrossPhotos: z.boolean().default(false),
  isNutritionLabelPhoto: z.boolean().default(false),
  estimatedTotalPriceJpy: nullableNumber,
  priceSource: z
    .enum(["package", "official", "unit_estimate", "ai_estimate", "unknown"])
    .default("ai_estimate"),
  confidence: z.number().min(0).max(1),
  reasoning: z.string(),
  followUpQuestions: z
    .array(
      z.object({
        question: z.string(),
        options: z.array(z.string()).min(2).max(5),
        targetItemName: z.string().nullable().default(null),
      })
    )
    .max(3)
    .default([]),
  items: z.array(AiMealItemSchema).min(1),
});

export type AiMealAnalysisResult = z.infer<typeof AiMealAnalysisResultSchema>;

export const AiReceiptResultSchema = z.object({
  storeName: z.string().nullable().default(null),
  purchasedDate: z.string().nullable().default(null), // YYYY-MM-DD
  totalAmountJpy: nullableNumber,
  category: z
    .enum([
      "home_cooking",
      "convenience_store",
      "supermarket",
      "dining_out",
      "delivery",
      "cafe",
      "drink",
      "sweets",
      "alcohol",
      "other",
    ])
    .default("supermarket"),
  items: z
    .array(
      z.object({
        name: z.string(),
        priceJpy: nullableNumber,
        estimatedWeightG: nullableNumber,
      })
    )
    .default([]),
});

export type AiReceiptResult = z.infer<typeof AiReceiptResultSchema>;

export const AiProductSearchResultSchema = z.object({
  found: z.boolean(),
  candidates: z
    .array(
      z.object({
        productName: z.string(),
        brandOrMaker: z.string().nullable().default(null),
        storeChain: z.string().nullable().default(null),
        netWeightG: nullableNumber,
        priceTaxIncludedJpy: nullableNumber,
        salesRegion: z.string().nullable().default(null),
        matchConfidence: z.number().min(0).max(1),
        sourceUrl: z.string().nullable().default(null),
        nutrients: z.object({
          officialCalories: nullableNumber,
          protein: nullableNumber,
          fat: nullableNumber,
          carb: nullableNumber,
          sugar: nullableNumber,
          fiber: nullableNumber,
          salt: nullableNumber,
          saturatedFat: nullableNumber,
        }),
      })
    )
    .max(3)
    .default([]),
  note: z.string().default(""),
});

export type AiProductSearchResult = z.infer<typeof AiProductSearchResultSchema>;

export const AiAdviceResponseSchema = z.object({
  evaluation: z.string(),
  nextMealFocus: z.string(),
  candidates: z
    .array(
      z.object({
        pattern: z.enum(["home_cooking", "convenience_store", "dining_out"]),
        menuName: z.string(),
        storeOrChain: z.string().nullable().default(null),
        productNames: z.array(z.string()).default([]),
        ingredients: z
          .array(z.object({ name: z.string(), weightG: z.number().min(0) }))
          .default([]),
        allergens: z.array(z.string()).default([]),
        prepMinutes: z.number().min(0).default(10),
        requiresCooking: z.boolean().default(false),
        caloriesKcal: z.number().min(0),
        proteinG: z.number().min(0),
        fatG: z.number().min(0),
        carbG: z.number().min(0),
        fiberG: z.number().min(0),
        saltG: z.number().min(0),
        saturatedFatG: z.number().min(0),
        estimatedCostJpy: z.number().min(0),
        reason: z.string(),
      })
    )
    .max(9)
    .default([]),
});

export type AiAdviceResponse = z.infer<typeof AiAdviceResponseSchema>;

export const AiReportReviewSchema = z.object({
  goodPoints: z.array(z.string()).min(1).max(4),
  improvementPoints: z.array(z.string()).min(1).max(4),
  nextWeekActions: z.array(z.string()).length(3),
  savingAndNutritionTips: z.array(z.string()).min(1).max(4),
});

export type AiReportReview = z.infer<typeof AiReportReviewSchema>;
