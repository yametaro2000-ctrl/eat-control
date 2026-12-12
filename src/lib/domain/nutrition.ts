// ============================================================================
// 栄養計算・公的基準（日本人の食事摂取基準 2025年版）・集計ロジック
// ============================================================================

import type {
  BiologicalSex,
  DailyLogRecord,
  HealthPreferences,
  MealItemRecord,
  MealRecord,
  NutrientRule,
  NutrientValues,
  NutritionTarget,
} from "@/types/domain";
import { createEmptyNutrients } from "./food-master-data";
import { calculateActualPfcSummary, PFC_KCAL_PER_GRAM } from "./pfc";
import { getDateRange } from "./date-utils";
import { generateId } from "@/lib/utils";

export const DRI_2025_SOURCE =
  "厚生労働省「日本人の食事摂取基準（2025年版・訂正反映版）」";

export const NUTRIENT_NUMERIC_KEYS: Array<keyof NutrientValues> = [
  "officialCalories",
  "pfcCalories",
  "protein",
  "fat",
  "carb",
  "sugar",
  "fiber",
  "salt",
  "saturatedFat",
  "calcium",
  "iron",
  "zinc",
  "magnesium",
  "potassium",
  "vitaminA",
  "vitaminB1",
  "vitaminB2",
  "vitaminB6",
  "vitaminB12",
  "vitaminC",
  "vitaminD",
  "vitaminE",
  "folate",
  "cholesterol",
  "water",
  "alcohol",
];

/**
 * 100gあたりの栄養成分と実摂取重量(g)から栄養成分を算出
 * ※不明値(null)はそのままnullを保持し、決して0に変換しない
 */
export function scaleNutrientsByWeight(
  per100g: NutrientValues,
  weightG: number
): NutrientValues {
  const factor = Math.max(0, weightG) / 100;
  const result = createEmptyNutrients();

  for (const key of NUTRIENT_NUMERIC_KEYS) {
    const val = per100g[key];
    result[key] = val === null ? null : val * factor;
  }

  // PFCがすべて数値であればPFC換算カロリーを再計算
  if (result.protein !== null && result.fat !== null && result.carb !== null) {
    result.pfcCalories =
      result.protein * PFC_KCAL_PER_GRAM.protein +
      result.fat * PFC_KCAL_PER_GRAM.fat +
      result.carb * PFC_KCAL_PER_GRAM.carb;
  }

  return result;
}

/**
 * 複数の NutrientValues を合算する
 * すべての要素が null の栄養素は「不明(null)」のまま保持する（0にしない）
 * 1つでも数値があれば既知値の合計を返す
 */
export function sumNutrients(list: NutrientValues[]): NutrientValues {
  const result = createEmptyNutrients();
  if (list.length === 0) return result;

  for (const key of NUTRIENT_NUMERIC_KEYS) {
    let hasKnown = false;
    let sum = 0;
    for (const item of list) {
      const v = item[key];
      if (v !== null && !Number.isNaN(v)) {
        hasKnown = true;
        sum += v;
      }
    }
    result[key] = hasKnown ? sum : null;
  }

  // 総PFC換算カロリーを合計P/F/Cから整合算出
  if (result.protein !== null || result.fat !== null || result.carb !== null) {
    result.pfcCalories =
      (result.protein ?? 0) * PFC_KCAL_PER_GRAM.protein +
      (result.fat ?? 0) * PFC_KCAL_PER_GRAM.fat +
      (result.carb ?? 0) * PFC_KCAL_PER_GRAM.carb;
  }

  return result;
}

/**
 * MealItemの分量倍率・食べ残し率を反映した栄養成分と実重量を再計算
 * ※重要：estimatedCostJpy（購入・使用原価）は食べ残しによって変更しない
 */
export function recalculateMealItem(item: MealItemRecord): MealItemRecord {
  const effectiveWeightG = Math.max(
    0,
    item.baseWeightG * item.portionMultiplier * item.consumedRatio
  );
  const nutrients = scaleNutrientsByWeight(item.nutrientsPer100g, effectiveWeightG);

  return {
    ...item,
    effectiveWeightG,
    nutrients,
  };
}

/**
 * まとめ作り（鍋・作り置き等）の食材リストを「1回あたり 1 / batchServings 食分」に按分計算する
 * 例: 4食分の鍋（batchServings = 4）を入力した場合、各食材の portionMultiplier を 1/4 = 0.25 とし、
 * 1食あたりの重量・全栄養素・PFC・消費原価を自動試算する。
 */
export function applyBatchServingsToItems(
  items: MealItemRecord[],
  batchServings: number,
  batchTotalCostJpy?: number | null
): {
  perServingItems: MealItemRecord[];
  perServingCostJpy: number | null;
} {
  const servings = Math.max(1, Math.round(batchServings));
  const ratio = 1 / servings;

  const perServingItems = items.map((item) => {
    const recalculated = recalculateMealItem({
      ...item,
      portionMultiplier: ratio,
    });
    return recalculated;
  });

  // 鍋全体の材料費が指定されていれば「全体材料費 ÷ 食数」、未指定なら各食材の1食按分原価合計
  let perServingCostJpy: number | null = null;
  if (batchTotalCostJpy !== null && batchTotalCostJpy !== undefined && batchTotalCostJpy >= 0) {
    perServingCostJpy = Math.round(batchTotalCostJpy / servings);
  } else {
    const known = items.filter((i) => i.estimatedCostJpy !== null);
    if (known.length > 0) {
      const fullBatchCost = known.reduce((acc, i) => acc + (i.estimatedCostJpy ?? 0), 0);
      perServingCostJpy = Math.round(fullBatchCost / servings);
    }
  }

  return {
    perServingItems,
    perServingCostJpy,
  };
}

/**
 * お気に入りメニューから写真・手入力なしで即座に正式な MealRecord を生成する
 * ※自炊・作り置き（home_cooking）はまとめ買い実支出との二重計上を防ぐため actualPaidJpy = null とし、
 *   1食あたりの消費原価（consumedCostJpy）のみを計上する。
 */
export function buildMealRecordFromFavorite(params: {
  favorite: import("@/types/domain").FavoriteMealRecord;
  userId: string;
  mealDate: string;
  eatenAtIso: string;
  mealType?: import("@/types/domain").MealType;
  newMealId: string;
}): MealRecord {
  const { favorite, userId, mealDate, eatenAtIso, mealType, newMealId } = params;
  const clonedItems = favorite.itemsSnapshot.map((it) =>
    recalculateMealItem({
      ...it,
      id: generateId(),
    })
  );
  const totals = calculateMealTotals(clonedItems);
  const isHomeCooking = favorite.costCategory === "home_cooking";
  const servingsLabel =
    favorite.batchServings && favorite.batchServings > 1
      ? `（${favorite.batchServings}食分まとめ作りの1/${favorite.batchServings}食分）`
      : "";

  return {
    id: newMealId,
    userId,
    eatenAt: eatenAtIso,
    mealDate,
    mealType: mealType ?? favorite.defaultMealType,
    title: favorite.name,
    storeName: favorite.storeName || (isHomeCooking ? "自炊" : ""),
    costCategory: favorite.costCategory,
    items: clonedItems,
    images: [],
    totals,
    isConfirmed: true,
    hasEstimatedValues: clonedItems.some((i) => i.isEstimated),
    consumptionRatio: 1,
    actualPaidJpy: isHomeCooking ? null : favorite.estimatedCostJpy,
    consumedCostJpy: favorite.estimatedCostJpy,
    costSource: favorite.estimatedCostJpy !== null ? "history" : "unknown",
    notes: `お気に入りから自動登録${servingsLabel}`,
    isFavorite: true,
    batchServings: favorite.batchServings,
    createdAt: eatenAtIso,
    updatedAt: eatenAtIso,
  };
}

/**
 * 食事アイテム一覧から食事全体の合計栄養成分を算出
 * 商品公式栄養と食材栄養が二重計上されないよう、アイテム配列自体を正として合算
 */
export function calculateMealTotals(items: MealItemRecord[]): NutrientValues {
  return sumNutrients(items.map((item) => item.nutrients));
}

/**
 * 年齢・性別・健康設定・目標カロリーに基づき、
 * 日本人の食事摂取基準（2025年版）の栄養目標ルールセットを生成
 */
export function buildDri2025NutrientRules(params: {
  age: number;
  biologicalSex: BiologicalSex;
  targetCaloriesKcal: number;
  proteinG: number;
  fatG: number;
  carbG: number;
  healthPreferences: HealthPreferences;
}): Record<string, NutrientRule> {
  const { age, biologicalSex, targetCaloriesKcal, proteinG, fatG, carbG, healthPreferences } =
    params;

  const isMale = biologicalSex === "male";
  const isFemale = biologicalSex === "female";

  // 飽和脂肪酸：総エネルギーの7%以下（DG/上限管理）
  // 脂質9kcal/gで換算: targetCaloriesKcal * 0.07 / 9
  const saturatedFatMaxG = Math.round(((targetCaloriesKcal * 0.07) / 9) * 10) / 10;

  // 食塩相当量（2025年版目標量：成人男性7.5g未満、成人女性6.5g未満、減塩希望時は6.0g未満）
  const baseSaltLimit = isMale ? 7.5 : isFemale ? 6.5 : 7.0;
  const saltLimit = healthPreferences.reduceSalt ? Math.min(6.0, baseSaltLimit) : baseSaltLimit;

  // 食物繊維（2025年版目標量：成人男性22g以上、成人女性18g以上 ※年齢区分考慮）
  const baseFiberTarget = isMale ? (age >= 65 ? 20 : 22) : isFemale ? (age >= 65 ? 17 : 18) : 20;
  const fiberTarget = healthPreferences.increaseFiber ? baseFiberTarget + 3 : baseFiberTarget;

  return {
    calories: {
      key: "calories",
      label: "摂取カロリー",
      unit: "kcal",
      basisKind: "CUSTOM",
      targetMin: null,
      targetMax: null,
      targetValue: Math.round(targetCaloriesKcal),
      ulValue: null,
      source: "減量・維持シミュレーションに基づく1日目標",
    },
    protein: {
      key: "protein",
      label: "たんぱく質",
      unit: "g",
      basisKind: "DG",
      targetMin: Math.round((isMale ? 65 : 50) * 10) / 10,
      targetMax: null,
      targetValue: Math.round(proteinG * 10) / 10,
      ulValue: null,
      source: DRI_2025_SOURCE,
      note: "推奨量(男性65g/女性50g)以上、PFC目標範囲で管理",
    },
    fat: {
      key: "fat",
      label: "脂質",
      unit: "g",
      basisKind: "DG",
      targetMin: Math.round(((targetCaloriesKcal * 0.2) / 9) * 10) / 10,
      targetMax: Math.round(((targetCaloriesKcal * 0.3) / 9) * 10) / 10,
      targetValue: Math.round(fatG * 10) / 10,
      ulValue: null,
      source: DRI_2025_SOURCE,
      note: "目標量: 総エネルギーの20〜30%",
    },
    carb: {
      key: "carb",
      label: "炭水化物",
      unit: "g",
      basisKind: "DG",
      targetMin: Math.round(((targetCaloriesKcal * 0.5) / 4) * 10) / 10,
      targetMax: Math.round(((targetCaloriesKcal * 0.65) / 4) * 10) / 10,
      targetValue: Math.round(carbG * 10) / 10,
      ulValue: null,
      source: DRI_2025_SOURCE,
      note: "目標量: 総エネルギーの50〜65%",
    },
    sugar: {
      key: "sugar",
      label: "糖質",
      unit: "g",
      basisKind: "NONE",
      targetMin: null,
      targetMax: null,
      targetValue: null,
      ulValue: null,
      source: "公的基準なし（炭水化物から食物繊維を除いた参考表示）",
      note: "日本人の食事摂取基準に糖質単独の基準値はありません",
    },
    fiber: {
      key: "fiber",
      label: "食物繊維",
      unit: "g",
      basisKind: healthPreferences.increaseFiber ? "CUSTOM" : "DG",
      targetMin: fiberTarget,
      targetMax: null,
      targetValue: fiberTarget,
      ulValue: null,
      source: DRI_2025_SOURCE,
    },
    salt: {
      key: "salt",
      label: "食塩相当量",
      unit: "g",
      basisKind: "LIMIT",
      targetMin: null,
      targetMax: saltLimit,
      targetValue: saltLimit,
      ulValue: null,
      source: healthPreferences.reduceSalt
        ? "日本高血圧学会ガイドライン(6g未満) / 厚労省2025年版"
        : DRI_2025_SOURCE,
      note: "上限管理項目（少ないほど望ましい）",
    },
    saturatedFat: {
      key: "saturatedFat",
      label: "飽和脂肪酸",
      unit: "g",
      basisKind: "LIMIT",
      targetMin: null,
      targetMax: saturatedFatMaxG,
      targetValue: saturatedFatMaxG,
      ulValue: null,
      source: DRI_2025_SOURCE,
      note: "上限管理項目（総エネルギーの7%以下）",
    },
    calcium: {
      key: "calcium",
      label: "カルシウム",
      unit: "mg",
      basisKind: "RDA",
      targetMin: null,
      targetMax: null,
      targetValue: isMale ? (age < 30 ? 800 : 750) : 650,
      ulValue: 2500,
      source: DRI_2025_SOURCE,
    },
    iron: {
      key: "iron",
      label: "鉄",
      unit: "mg",
      basisKind: "RDA",
      targetMin: null,
      targetMax: null,
      targetValue: isMale ? 7.5 : age < 50 ? 10.5 : 6.5,
      ulValue: isMale ? 50 : 40,
      source: DRI_2025_SOURCE,
      note: isFemale && age < 50 ? "月経あり成人女性の推奨量基準" : undefined,
    },
    zinc: {
      key: "zinc",
      label: "亜鉛",
      unit: "mg",
      basisKind: "RDA",
      targetMin: null,
      targetMax: null,
      targetValue: isMale ? 11 : 8,
      ulValue: isMale ? 45 : 35,
      source: DRI_2025_SOURCE,
    },
    magnesium: {
      key: "magnesium",
      label: "マグネシウム",
      unit: "mg",
      basisKind: "RDA",
      targetMin: null,
      targetMax: null,
      targetValue: isMale ? (age >= 30 && age < 65 ? 370 : 340) : age >= 30 && age < 65 ? 290 : 270,
      ulValue: null,
      source: DRI_2025_SOURCE,
    },
    potassium: {
      key: "potassium",
      label: "カリウム",
      unit: "mg",
      basisKind: "DG",
      targetMin: isMale ? 3000 : 2600,
      targetMax: null,
      targetValue: isMale ? 3000 : 2600,
      ulValue: null,
      source: DRI_2025_SOURCE,
    },
    vitaminA: {
      key: "vitaminA",
      label: "ビタミンA",
      unit: "µgRAE",
      basisKind: "RDA",
      targetMin: null,
      targetMax: null,
      targetValue: isMale ? 850 : 650,
      ulValue: 2700,
      source: DRI_2025_SOURCE,
    },
    vitaminB1: {
      key: "vitaminB1",
      label: "ビタミンB1",
      unit: "mg",
      basisKind: "RDA",
      targetMin: null,
      targetMax: null,
      targetValue: isMale ? 1.4 : 1.1,
      ulValue: null,
      source: DRI_2025_SOURCE,
    },
    vitaminB2: {
      key: "vitaminB2",
      label: "ビタミンB2",
      unit: "mg",
      basisKind: "RDA",
      targetMin: null,
      targetMax: null,
      targetValue: isMale ? 1.6 : 1.2,
      ulValue: null,
      source: DRI_2025_SOURCE,
    },
    vitaminB6: {
      key: "vitaminB6",
      label: "ビタミンB6",
      unit: "mg",
      basisKind: "RDA",
      targetMin: null,
      targetMax: null,
      targetValue: isMale ? 1.5 : 1.2,
      ulValue: isMale ? 55 : 45,
      source: DRI_2025_SOURCE,
    },
    vitaminB12: {
      key: "vitaminB12",
      label: "ビタミンB12",
      unit: "µg",
      basisKind: "AI",
      targetMin: null,
      targetMax: null,
      targetValue: 4.0,
      ulValue: null,
      source: DRI_2025_SOURCE,
    },
    vitaminC: {
      key: "vitaminC",
      label: "ビタミンC",
      unit: "mg",
      basisKind: "RDA",
      targetMin: null,
      targetMax: null,
      targetValue: 100,
      ulValue: null,
      source: DRI_2025_SOURCE,
    },
    vitaminD: {
      key: "vitaminD",
      label: "ビタミンD",
      unit: "µg",
      basisKind: "AI",
      targetMin: null,
      targetMax: null,
      targetValue: 9.0,
      ulValue: 100,
      source: DRI_2025_SOURCE,
    },
    vitaminE: {
      key: "vitaminE",
      label: "ビタミンE",
      unit: "mg",
      basisKind: "AI",
      targetMin: null,
      targetMax: null,
      targetValue: isMale ? 6.5 : 5.5,
      ulValue: isMale ? 800 : 650,
      source: DRI_2025_SOURCE,
    },
    folate: {
      key: "folate",
      label: "葉酸",
      unit: "µg",
      basisKind: "RDA",
      targetMin: null,
      targetMax: null,
      targetValue: 240,
      ulValue: 1000,
      source: DRI_2025_SOURCE,
    },
    cholesterol: {
      key: "cholesterol",
      label: "コレステロール",
      unit: "mg",
      basisKind: "NONE",
      targetMin: null,
      targetMax: null,
      targetValue: null,
      ulValue: null,
      source: "公的目標量なし（脂質異常症予防の観点で200mg未満が参考とされる場合あり）",
    },
    water: {
      key: "water",
      label: "水分（食事・飲料計）",
      unit: "g",
      basisKind: "NONE",
      targetMin: null,
      targetMax: null,
      targetValue: null,
      ulValue: null,
      source: "公的基準なし（目安：食事・飲料合計で約2,500ml/日）",
    },
    alcohol: {
      key: "alcohol",
      label: "純アルコール",
      unit: "g",
      basisKind: "LIMIT",
      targetMin: null,
      targetMax: isMale ? 20 : 10,
      targetValue: isMale ? 20 : 10,
      ulValue: null,
      source: "厚生労働省「健康に配慮した飲酒に関するガイドライン」参考値",
      note: "上限管理項目（飲酒しないことが最も安全）",
    },
  };
}

export interface NutrientStatusBadge {
  status: "good" | "low" | "caution" | "over_limit" | "unknown" | "info";
  label: string;
}

/**
 * 栄養素ごとの基準区分に応じた評価（上限管理と推奨量を明確に区別）
 */
export function evaluateNutrientIntake(
  rule: NutrientRule,
  actualValue: number | null
): NutrientStatusBadge {
  if (actualValue === null) {
    return { status: "unknown", label: "データ未確認" };
  }
  if (rule.basisKind === "NONE") {
    return { status: "info", label: "参考値" };
  }
  if (rule.ulValue !== null && actualValue > rule.ulValue) {
    return { status: "over_limit", label: "耐容上限量超過" };
  }
  if (rule.basisKind === "LIMIT") {
    const limit = rule.targetMax ?? rule.targetValue;
    if (limit !== null) {
      if (actualValue > limit) return { status: "over_limit", label: "上限超過" };
      if (actualValue > limit * 0.85) return { status: "caution", label: "上限付近" };
      return { status: "good", label: "上限内" };
    }
  }
  if (rule.targetMin !== null && rule.targetMax !== null) {
    if (actualValue < rule.targetMin) return { status: "low", label: "範囲未満" };
    if (actualValue > rule.targetMax) return { status: "caution", label: "範囲超過" };
    return { status: "good", label: "適正範囲" };
  }
  const target = rule.targetValue ?? rule.targetMin;
  if (target !== null && target > 0) {
    const ratio = actualValue / target;
    if (ratio >= 0.9 && ratio <= 1.2) return { status: "good", label: "良好" };
    if (ratio < 0.7) return { status: "low", label: "不足傾向" };
    if (ratio < 0.9) return { status: "caution", label: "あと少し" };
    return { status: "info", label: "十分" };
  }
  return { status: "info", label: "記録済み" };
}

export interface DailyNutritionAggregate {
  date: string;
  mealCount: number;
  dayStatus: "recorded" | "explicit_no_meal" | "unrecorded";
  hasEstimatedData: boolean;
  totals: NutrientValues;
}

/**
 * 日別の栄養集計を生成（未記録日と明示的食事なし日を区別）
 */
export function aggregateDailyNutrition(
  meals: MealRecord[],
  dailyLogs: DailyLogRecord[],
  dates: string[]
): DailyNutritionAggregate[] {
  const mealsByDate = new Map<string, MealRecord[]>();
  for (const meal of meals) {
    const list = mealsByDate.get(meal.mealDate) ?? [];
    list.push(meal);
    mealsByDate.set(meal.mealDate, list);
  }
  const logByDate = new Map<string, DailyLogRecord>();
  for (const log of dailyLogs) {
    logByDate.set(log.logDate, log);
  }

  return dates.map((date) => {
    const dayMeals = mealsByDate.get(date) ?? [];
    const explicitLog = logByDate.get(date);

    if (dayMeals.length > 0) {
      return {
        date,
        mealCount: dayMeals.length,
        dayStatus: "recorded",
        hasEstimatedData: dayMeals.some((m) => m.hasEstimatedValues),
        totals: sumNutrients(dayMeals.map((m) => m.totals)),
      };
    }

    if (explicitLog?.status === "explicit_no_meal") {
      const zeros = createEmptyNutrients();
      zeros.officialCalories = 0;
      zeros.pfcCalories = 0;
      zeros.protein = 0;
      zeros.fat = 0;
      zeros.carb = 0;
      return {
        date,
        mealCount: 0,
        dayStatus: "explicit_no_meal",
        hasEstimatedData: false,
        totals: zeros,
      };
    }

    return {
      date,
      mealCount: 0,
      dayStatus: "unrecorded",
      hasEstimatedData: false,
      totals: createEmptyNutrients(),
    };
  });
}

export interface PfcPeriodAnalysis {
  startDate: string;
  endDate: string;
  totalDays: number;
  recordedDays: number;
  recordingRatePct: number;
  avgCaloriesKcal: number | null;
  avgProteinG: number | null;
  avgFatG: number | null;
  avgCarbG: number | null;
  periodPfcRatioPct: {
    protein: number | null;
    fat: number | null;
    carb: number | null;
  };
  achievedDays: {
    calories: number;
    protein: number;
    fat: number;
    carb: number;
  };
  exceededDays: {
    calories: number;
    protein: number;
    fat: number;
    carb: number;
  };
  dailySeries: Array<{
    date: string;
    calories: number | null;
    protein: number | null;
    fat: number | null;
    carb: number | null;
    recorded: boolean;
  }>;
}

/**
 * PFC履歴分析（未記録日を0gとして平均に含めない）
 */
export function analyzePfcHistory(params: {
  meals: MealRecord[];
  dailyLogs: DailyLogRecord[];
  target: NutritionTarget;
  startDate: string;
  endDate: string;
}): PfcPeriodAnalysis {
  const { meals, dailyLogs, target, startDate, endDate } = params;
  const dates = getDateRange(startDate, endDate);
  const daily = aggregateDailyNutrition(meals, dailyLogs, dates);

  // 未記録日を除外（記録あり or 明示的食事なしのみ分母に含める）
  const activeDays = daily.filter((d) => d.dayStatus !== "unrecorded");
  const recordedDays = activeDays.length;
  const totalDays = dates.length;
  const recordingRatePct = totalDays > 0 ? (recordedDays / totalDays) * 100 : 0;

  let sumCal = 0;
  let sumP = 0;
  let sumF = 0;
  let sumC = 0;

  const achievedDays = { calories: 0, protein: 0, fat: 0, carb: 0 };
  const exceededDays = { calories: 0, protein: 0, fat: 0, carb: 0 };

  for (const d of activeDays) {
    const cal = d.totals.officialCalories ?? d.totals.pfcCalories ?? 0;
    const p = d.totals.protein ?? 0;
    const f = d.totals.fat ?? 0;
    const c = d.totals.carb ?? 0;

    sumCal += cal;
    sumP += p;
    sumF += f;
    sumC += c;

    if (cal >= target.targetCaloriesKcal * 0.85 && cal <= target.targetCaloriesKcal * 1.05) {
      achievedDays.calories++;
    }
    if (cal > target.targetCaloriesKcal * 1.05) exceededDays.calories++;

    if (p >= target.proteinG * 0.9 && p <= target.proteinG * 1.2) achievedDays.protein++;
    if (p > target.proteinG * 1.2) exceededDays.protein++;

    if (f >= target.fatG * 0.8 && f <= target.fatG * 1.1) achievedDays.fat++;
    if (f > target.fatG * 1.1) exceededDays.fat++;

    if (c >= target.carbG * 0.85 && c <= target.carbG * 1.1) achievedDays.carb++;
    if (c > target.carbG * 1.1) exceededDays.carb++;
  }

  const periodPfc = calculateActualPfcSummary({
    proteinG: sumP,
    fatG: sumF,
    carbG: sumC,
    officialCaloriesKcal: sumCal,
  });

  return {
    startDate,
    endDate,
    totalDays,
    recordedDays,
    recordingRatePct,
    avgCaloriesKcal: recordedDays > 0 ? sumCal / recordedDays : null,
    avgProteinG: recordedDays > 0 ? sumP / recordedDays : null,
    avgFatG: recordedDays > 0 ? sumF / recordedDays : null,
    avgCarbG: recordedDays > 0 ? sumC / recordedDays : null,
    periodPfcRatioPct: periodPfc.pfcNormalizedRatioPct,
    achievedDays,
    exceededDays,
    dailySeries: daily.map((d) => ({
      date: d.date,
      calories:
        d.dayStatus === "unrecorded"
          ? null
          : Math.round(d.totals.officialCalories ?? d.totals.pfcCalories ?? 0),
      protein:
        d.dayStatus === "unrecorded" || d.totals.protein === null
          ? null
          : Math.round(d.totals.protein * 10) / 10,
      fat:
        d.dayStatus === "unrecorded" || d.totals.fat === null
          ? null
          : Math.round(d.totals.fat * 10) / 10,
      carb:
        d.dayStatus === "unrecorded" || d.totals.carb === null
          ? null
          : Math.round(d.totals.carb * 10) / 10,
      recorded: d.dayStatus !== "unrecorded",
    })),
  };
}
