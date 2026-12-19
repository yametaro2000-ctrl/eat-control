// ============================================================================
// AI出力の厳格かつ堅牢なZodスキーマ定義（表記ゆれ・日本語enumを安全に正規化）
// ============================================================================

import { z } from "zod";

/** 数値・数値文字列・null/undefined を安全に number | null に正規化（不明は必ずnull、0にしない） */
export const nullableNumber = z.preprocess((val) => {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "string") {
    const cleaned = val.replace(/[^\d.-]/g, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}, z.number().finite().nullable());

const normalizedNonNegativeNumber = (fallback: number) =>
  z.preprocess((val) => {
    if (typeof val === "number" && Number.isFinite(val)) return Math.max(0, val);
    if (typeof val === "string") {
      const n = Number(val.replace(/[^\d.-]/g, ""));
      if (Number.isFinite(n)) return Math.max(0, n);
    }
    return fallback;
  }, z.number().min(0));

const ITEM_KINDS = ["dish", "ingredient", "product", "condiment", "drink"] as const;
const normalizedItemKind = z.preprocess((val) => {
  const s = String(val ?? "").trim().toLowerCase();
  if ((ITEM_KINDS as readonly string[]).includes(s)) return s;
  if (/(condiment|seasoning|sauce|dressing|soup_base|broth|調味料|たれ|タレ|つゆ|鍋つゆ|ソース|ドレッシング|油|スパイス)/.test(s)) {
    return "condiment";
  }
  if (/(drink|beverage|alcohol|飲料|飲み物|ドリンク|酒|茶|コーヒー)/.test(s)) {
    return "drink";
  }
  if (/(product|packaged|commercial|processed|商品|市販|既製品|加工品|弁当|コンビニ)/.test(s)) {
    return "product";
  }
  if (/(dish|meal|menu|main|side|料理|定食|一品|おかず)/.test(s)) {
    return "dish";
  }
  return "ingredient";
}, z.enum(ITEM_KINDS));

const COOKING_STATES = [
  "raw",
  "cooked",
  "boiled",
  "grilled",
  "fried",
  "dried",
  "ready_to_eat",
] as const;
const normalizedCookingState = z.preprocess((val) => {
  const s = String(val ?? "").trim().toLowerCase();
  if ((COOKING_STATES as readonly string[]).includes(s)) return s;
  if (/(raw|fresh|生|カット野菜)/.test(s)) return "raw";
  if (/(boil|simmer|stew|steam|poach|hotpot|nabe|茹で|ゆで|煮|蒸|鍋)/.test(s)) return "boiled";
  if (/(grill|roast|bake|pan_fried|saute|stir_fry|焼|炒)/.test(s)) return "grilled";
  if (/(fry|fried|deep_fried|tempura|揚)/.test(s)) return "fried";
  if (/(dry|dried|powder|乾|粉)/.test(s)) return "dried";
  if (/(ready|processed|packaged|commercial|instant|liquid|加工|市販|既製|そのまま|液体)/.test(s)) {
    return "ready_to_eat";
  }
  return "cooked";
}, z.enum(COOKING_STATES));

const COST_CATEGORIES = [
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
] as const;
const normalizedCostCategory = z.preprocess((val) => {
  const s = String(val ?? "").trim().toLowerCase();
  if ((COST_CATEGORIES as readonly string[]).includes(s)) return s;
  if (/(supermarket|grocery|スーパー)/.test(s)) return "supermarket";
  if (/(convenience|cvs|コンビニ)/.test(s)) return "convenience_store";
  if (/(dining|restaurant|外食|飲食)/.test(s)) return "dining_out";
  if (/(delivery|デリバリー|出前)/.test(s)) return "delivery";
  if (/(cafe|カフェ|喫茶)/.test(s)) return "cafe";
  if (/(drink|飲料)/.test(s)) return "drink";
  if (/(sweet|snack|菓子|スイーツ)/.test(s)) return "sweets";
  if (/(alcohol|酒|アルコール)/.test(s)) return "alcohol";
  if (/(home|cook|自炊)/.test(s)) return "home_cooking";
  return "home_cooking";
}, z.enum(COST_CATEGORIES));

const PRICE_SOURCES = [
  "package",
  "official",
  "unit_estimate",
  "ai_estimate",
  "unknown",
] as const;
const normalizedPriceSource = z.preprocess((val) => {
  const s = String(val ?? "").trim().toLowerCase();
  if ((PRICE_SOURCES as readonly string[]).includes(s)) return s;
  if (/(package|label|パッケージ|値札)/.test(s)) return "package";
  if (/(official|公式)/.test(s)) return "official";
  if (/(unit|単価)/.test(s)) return "unit_estimate";
  if (/(unknown|不明)/.test(s)) return "unknown";
  return "ai_estimate";
}, z.enum(PRICE_SOURCES));

const normalizedPriority = z.preprocess((val) => {
  const n = Number(val);
  if (n >= 1 && n <= 5) return Math.round(n);
  return 5;
}, z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]));

export const AiMealItemSchema = z.object({
  name: z.string().min(1),
  itemKind: normalizedItemKind.default("ingredient"),
  cookingState: normalizedCookingState.default("cooked"),
  cookingMethod: z.string().nullable().optional().default(null),
  estimatedWeightG: normalizedNonNegativeNumber(100).pipe(z.number().max(10000)),
  nutritionSourcePriority: normalizedPriority,
  nutritionSourceLabel: z.string().optional().default("AIによる一般的な推定"),
  nutrientsForThisPortion: z
    .object({
      officialCalories: nullableNumber.default(null),
      protein: nullableNumber.default(null),
      fat: nullableNumber.default(null),
      carb: nullableNumber.default(null),
      sugar: nullableNumber.default(null),
      fiber: nullableNumber.default(null),
      salt: nullableNumber.default(null),
      saturatedFat: nullableNumber.default(null),
    })
    .default({
      officialCalories: null,
      protein: null,
      fat: null,
      carb: null,
      sugar: null,
      fiber: null,
      salt: null,
      saturatedFat: null,
    }),
  estimatedPriceJpy: nullableNumber.default(null),
});

export const AiMealAnalysisResultSchema = z.object({
  dishTitle: z.string().min(1).default("食事記録"),
  productName: z.string().nullable().optional().default(null),
  makerName: z.string().nullable().optional().default(null),
  storeName: z.string().nullable().optional().default(null),
  janCode: z.string().nullable().optional().default(null),
  costCategory: normalizedCostCategory.default("home_cooking"),
  detectedSameDishAcrossPhotos: z.boolean().optional().default(false),
  isNutritionLabelPhoto: z.boolean().optional().default(false),
  estimatedTotalPriceJpy: nullableNumber.default(null),
  priceSource: normalizedPriceSource.default("ai_estimate"),
  confidence: z.preprocess((val) => {
    const n = Number(val);
    if (Number.isFinite(n)) return Math.max(0, Math.min(1, n > 1 ? n / 100 : n));
    return 0.75;
  }, z.number().min(0).max(1)),
  reasoning: z.string().optional().default(""),
  followUpQuestions: z
    .preprocess(
      (val) => (Array.isArray(val) ? val.slice(0, 3) : []),
      z.array(
        z.object({
          question: z.string(),
          options: z.array(z.string()).min(1).max(6),
          targetItemName: z.string().nullable().optional().default(null),
        })
      )
    )
    .default([]),
  items: z.array(AiMealItemSchema).min(1),
});

export type AiMealAnalysisResult = z.infer<typeof AiMealAnalysisResultSchema>;

export const AiReceiptResultSchema = z.object({
  storeName: z.string().nullable().optional().default(null),
  purchasedDate: z.string().nullable().optional().default(null),
  totalAmountJpy: nullableNumber.default(null),
  category: normalizedCostCategory.default("supermarket"),
  items: z
    .array(
      z.object({
        name: z.string(),
        priceJpy: nullableNumber.default(null),
        estimatedWeightG: nullableNumber.default(null),
      })
    )
    .default([]),
});

export type AiReceiptResult = z.infer<typeof AiReceiptResultSchema>;

export const AiProductSearchResultSchema = z.object({
  found: z.boolean().default(false),
  candidates: z
    .preprocess(
      (val) => (Array.isArray(val) ? val.slice(0, 3) : []),
      z.array(
        z.object({
          productName: z.string(),
          brandOrMaker: z.string().nullable().optional().default(null),
          storeChain: z.string().nullable().optional().default(null),
          netWeightG: nullableNumber.default(null),
          priceTaxIncludedJpy: nullableNumber.default(null),
          salesRegion: z.string().nullable().optional().default(null),
          matchConfidence: z.preprocess((v) => {
            const n = Number(v);
            return Number.isFinite(n) ? Math.max(0, Math.min(1, n > 1 ? n / 100 : n)) : 0.7;
          }, z.number().min(0).max(1)),
          sourceUrl: z.string().nullable().optional().default(null),
          nutrients: z
            .object({
              officialCalories: nullableNumber.default(null),
              protein: nullableNumber.default(null),
              fat: nullableNumber.default(null),
              carb: nullableNumber.default(null),
              sugar: nullableNumber.default(null),
              fiber: nullableNumber.default(null),
              salt: nullableNumber.default(null),
              saturatedFat: nullableNumber.default(null),
            })
            .default({
              officialCalories: null,
              protein: null,
              fat: null,
              carb: null,
              sugar: null,
              fiber: null,
              salt: null,
              saturatedFat: null,
            }),
        })
      )
    )
    .default([]),
  note: z.string().optional().default(""),
});

export type AiProductSearchResult = z.infer<typeof AiProductSearchResultSchema>;

export const AiAdviceResponseSchema = z.object({
  evaluation: z.string().default(""),
  nextMealFocus: z.string().default(""),
  candidates: z
    .preprocess(
      (val) => (Array.isArray(val) ? val.slice(0, 9) : []),
      z.array(
        z.object({
          pattern: z.preprocess((val) => {
            const s = String(val ?? "").toLowerCase();
            if (s.includes("conv") || s.includes("コンビニ")) return "convenience_store";
            if (s.includes("din") || s.includes("out") || s.includes("外食")) return "dining_out";
            return "home_cooking";
          }, z.enum(["home_cooking", "convenience_store", "dining_out"])),
          menuName: z.string(),
          storeOrChain: z.string().nullable().optional().default(null),
          productNames: z.array(z.string()).optional().default([]),
          ingredients: z
            .array(
              z.object({
                name: z.string(),
                weightG: normalizedNonNegativeNumber(100),
              })
            )
            .optional()
            .default([]),
          allergens: z.array(z.string()).optional().default([]),
          prepMinutes: normalizedNonNegativeNumber(10),
          requiresCooking: z.boolean().optional().default(false),
          caloriesKcal: normalizedNonNegativeNumber(0),
          proteinG: normalizedNonNegativeNumber(0),
          fatG: normalizedNonNegativeNumber(0),
          carbG: normalizedNonNegativeNumber(0),
          fiberG: normalizedNonNegativeNumber(0),
          saltG: normalizedNonNegativeNumber(0),
          saturatedFatG: normalizedNonNegativeNumber(0),
          estimatedCostJpy: normalizedNonNegativeNumber(0),
          reason: z.string().optional().default(""),
        })
      )
    )
    .default([]),
});

export type AiAdviceResponse = z.infer<typeof AiAdviceResponseSchema>;

export const AiReportReviewSchema = z.object({
  goodPoints: z.array(z.string()).min(1).max(6),
  improvementPoints: z.array(z.string()).min(1).max(6),
  nextWeekActions: z
    .preprocess((val) => (Array.isArray(val) ? val.slice(0, 3) : []), z.array(z.string()).min(1).max(3)),
  savingAndNutritionTips: z.array(z.string()).min(1).max(6),
});

export type AiReportReview = z.infer<typeof AiReportReviewSchema>;

export const AiNutritionChatResponseSchema = z.object({
  reply: z.string().min(1),
  suggestedFollowUps: z
    .preprocess(
      (val) => (Array.isArray(val) ? val.filter((v) => typeof v === "string").slice(0, 3) : []),
      z.array(z.string()).max(3)
    )
    .default([]),
});

export type AiNutritionChatResponse = z.infer<typeof AiNutritionChatResponseSchema>;
