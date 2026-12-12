// ============================================================================
// 食費管理・自炊原価計算・実支出と消費原価の分離ロジック
// ============================================================================

import type {
  CostCategory,
  ExpenseRecord,
  IngredientPriceRecord,
  MealRecord,
  PriceSource,
} from "@/types/domain";
import { findFoodMasterMatch } from "./food-master-data";
import { getMonthBounds, toTokyoDateString } from "./date-utils";

/**
 * 食費取得の優先順位（小さいほど高優先）
 * 1. 手動入力した実支払額
 * 2. レシートから読み取った金額
 * 3. 商品に記載された価格
 * 4. 一致する商品の公式販売価格
 * 5. 登録済みの購入履歴
 * 6. 食材ごとの参考単価に基づく推定
 * 7. AIによる概算
 */
export const PRICE_SOURCE_PRIORITY: Record<PriceSource, number> = {
  manual: 1,
  receipt: 2,
  package: 3,
  official: 4,
  history: 5,
  unit_estimate: 6,
  ai_estimate: 7,
  unknown: 99,
};

export const PRICE_SOURCE_LABELS: Record<
  PriceSource,
  { label: string; tier: "actual" | "reference" | "estimated" | "unknown" }
> = {
  manual: { label: "実支払（手動）", tier: "actual" },
  receipt: { label: "実支払（レシート）", tier: "actual" },
  package: { label: "記載価格", tier: "reference" },
  official: { label: "公式価格", tier: "reference" },
  history: { label: "購入履歴単価", tier: "reference" },
  unit_estimate: { label: "食材参考単価", tier: "estimated" },
  ai_estimate: { label: "AI概算", tier: "estimated" },
  unknown: { label: "未確認", tier: "unknown" },
};

export const COST_CATEGORY_LABELS: Record<CostCategory, string> = {
  home_cooking: "自炊",
  convenience_store: "コンビニ",
  supermarket: "スーパー",
  dining_out: "外食",
  delivery: "デリバリー",
  cafe: "カフェ",
  drink: "飲料",
  sweets: "お菓子",
  alcohol: "アルコール",
  other: "その他",
};

/**
 * 複数の価格候補から優先順位に従って最も信頼度の高い価格を選択
 */
export function resolveHighestPriorityPrice(
  candidates: Array<{ amountJpy: number | null; source: PriceSource }>
): { amountJpy: number | null; source: PriceSource } {
  const valid = candidates.filter(
    (c) => c.amountJpy !== null && c.amountJpy >= 0 && c.source !== "unknown"
  );
  if (valid.length === 0) {
    return { amountJpy: null, source: "unknown" };
  }
  valid.sort((a, b) => PRICE_SOURCE_PRIORITY[a.source] - PRICE_SOURCE_PRIORITY[b.source]);
  return valid[0];
}

/**
 * 自炊食材の使用量(g)から消費原価(円)を算出
 * 1) ユーザー登録済み購入単価（ingredient_prices）を優先
 * 2) 食品マスタの参考単価を使用
 * 3) 見つからない場合は null（0円として扱わない）
 */
export function calculateHomeCookingItemCost(params: {
  ingredientName: string;
  usedWeightG: number;
  userPrices: IngredientPriceRecord[];
}): { costJpy: number | null; pricePer100g: number | null; source: PriceSource } {
  const { ingredientName, usedWeightG, userPrices } = params;
  const normalized = ingredientName.trim().toLowerCase();

  const userMatch = userPrices.find(
    (p) =>
      p.ingredientName.toLowerCase() === normalized ||
      normalized.includes(p.ingredientName.toLowerCase()) ||
      p.ingredientName.toLowerCase().includes(normalized)
  );
  if (userMatch) {
    return {
      costJpy: Math.round((userMatch.pricePer100gJpy * usedWeightG) / 100),
      pricePer100g: userMatch.pricePer100gJpy,
      source: "history",
    };
  }

  const masterMatch = findFoodMasterMatch(ingredientName);
  if (masterMatch && masterMatch.estimatedUnitPricePer100gJpy > 0) {
    return {
      costJpy: Math.round((masterMatch.estimatedUnitPricePer100gJpy * usedWeightG) / 100),
      pricePer100g: masterMatch.estimatedUnitPricePer100gJpy,
      source: "unit_estimate",
    };
  }

  return { costJpy: null, pricePer100g: null, source: "unknown" };
}

/**
 * まとめ買い食材から1食あたりの消費原価を算出（実支出と消費原価を分離）
 * 例: 1,000円で購入して5食に分けた場合 → 購入日の実支出1,000円 / 各食の消費原価200円
 */
export function splitBulkPurchaseIntoServingCost(params: {
  totalPaidJpy: number;
  servings: number;
}): { actualSpentJpy: number; perServingConsumedCostJpy: number } {
  const servings = Math.max(1, Math.round(params.servings));
  return {
    actualSpentJpy: Math.max(0, Math.round(params.totalPaidJpy)),
    perServingConsumedCostJpy: Math.round(Math.max(0, params.totalPaidJpy) / servings),
  };
}

/**
 * 食べ残し率を変更しても実支払金額(actualPaidJpy)は変更しないことを保証する更新ヘルパー
 */
export function applyLeftoverRatioPreservingPayment(
  meal: MealRecord,
  newConsumptionRatio: number
): MealRecord {
  const clamped = Math.max(0, Math.min(2, newConsumptionRatio));
  return {
    ...meal,
    consumptionRatio: clamped,
    // 実支払金額は絶対に減額・変更しない
    actualPaidJpy: meal.actualPaidJpy,
  };
}

export interface CostDashboardSummary {
  todayActualSpentJpy: number;
  todayConsumedCostJpy: number;
  weekActualSpentJpy: number;
  weekConsumedCostJpy: number;
  monthActualSpentJpy: number;
  monthConsumedCostJpy: number;
  yearActualSpentJpy: number;

  monthlyBudgetJpy: number;
  monthlyBudgetRemainingJpy: number;
  todayBudgetRemainingJpy: number;
  projectedMonthEndJpy: number;
  prevMonthActualSpentJpy: number;
  monthOverMonthDiffJpy: number;

  avgPerMealCostJpy: number | null;
  avgPerDayCostJpy: number | null;
  unknownPriceMealCount: number;

  /** 実支出と推定額の内訳 */
  tierBreakdown: {
    actualJpy: number;
    referenceJpy: number;
    estimatedJpy: number;
  };
  homeCookingVsEatingOutPct: {
    homeCookingPct: number;
    eatingOutAndConvPct: number;
  };
  byCategory: Array<{ category: CostCategory; label: string; amountJpy: number }>;
  byStore: Array<{ storeName: string; amountJpy: number; count: number }>;
}

/**
 * 食費ダッシュボード集計
 * - 実支出(expenses)と消費原価(meal.consumedCostJpy)を厳格に分離し、合算による二重計上を防ぐ
 * - 独立した expenses レコードがない食事（外食・コンビニ等で meal.actualPaidJpy のみ入力）は重複チェックの上で実支出に含める
 * - 価格不明（null）の食事は0円扱いせず unknownPriceMealCount として明示カウント
 */
export function buildCostDashboardSummary(params: {
  meals: MealRecord[];
  expenses: ExpenseRecord[];
  monthlyBudgetJpy: number;
  todayDate?: string;
}): CostDashboardSummary {
  const today = params.todayDate ?? toTokyoDateString();
  const monthBounds = getMonthBounds(today);
  const yearPrefix = today.slice(0, 4);

  // 前月範囲
  const [ty, tm] = today.split("-").map(Number);
  const prevYear = tm === 1 ? ty - 1 : ty;
  const prevMonth = tm === 1 ? 12 : tm - 1;
  const prevMonthPrefix = `${prevYear}-${String(prevMonth).padStart(2, "0")}`;

  // 今週（過去7日間）の開始日
  const [y, m, d] = today.split("-").map(Number);
  const weekStartDt = new Date(Date.UTC(y, m - 1, d - 6));
  const weekStart = `${weekStartDt.getUTCFullYear()}-${String(
    weekStartDt.getUTCMonth() + 1
  ).padStart(2, "0")}-${String(weekStartDt.getUTCDate()).padStart(2, "0")}`;

  // expenses に紐づく mealId の集合（二重計上防止）
  const expenseLinkedMealIds = new Set(
    params.expenses.filter((e) => e.mealId).map((e) => e.mealId as string)
  );

  // 実支出の正規リスト（expenses + expensesに未登録のmeal.actualPaidJpy）
  // ※自炊食材をまとめ買いして expenses(isBulkGrocery=true) に登録した場合、
  //   各食事の consumedCostJpy は「消費原価」側のみに計上し、実支出側には二重計上しない。
  type ActualLine = {
    date: string;
    category: CostCategory;
    storeName: string;
    amountJpy: number;
    source: PriceSource;
  };
  const actualLines: ActualLine[] = [];

  for (const exp of params.expenses) {
    if (exp.amountJpy !== null) {
      actualLines.push({
        date: exp.spentDate,
        category: exp.category,
        storeName: exp.storeName || "未指定",
        amountJpy: exp.amountJpy,
        source: exp.priceSource,
      });
    }
  }

  for (const meal of params.meals) {
    if (expenseLinkedMealIds.has(meal.id)) continue;
    // 実支払金額がある食事（外食・コンビニ・都度買い）のみ実支出へ計上
    if (meal.actualPaidJpy !== null) {
      actualLines.push({
        date: meal.mealDate,
        category: meal.costCategory,
        storeName: meal.storeName || (meal.costCategory === "home_cooking" ? "自炊" : "未指定"),
        amountJpy: meal.actualPaidJpy,
        source: meal.costSource,
      });
    }
  }

  let todayActualSpentJpy = 0;
  let weekActualSpentJpy = 0;
  let monthActualSpentJpy = 0;
  let yearActualSpentJpy = 0;
  let prevMonthActualSpentJpy = 0;

  const tierBreakdown = { actualJpy: 0, referenceJpy: 0, estimatedJpy: 0 };
  const categoryMap = new Map<CostCategory, number>();
  const storeMap = new Map<string, { amountJpy: number; count: number }>();

  for (const line of actualLines) {
    if (line.date === today) todayActualSpentJpy += line.amountJpy;
    if (line.date >= weekStart && line.date <= today) weekActualSpentJpy += line.amountJpy;
    if (line.date.startsWith(yearPrefix)) yearActualSpentJpy += line.amountJpy;
    if (line.date.startsWith(prevMonthPrefix)) prevMonthActualSpentJpy += line.amountJpy;

    if (line.date >= monthBounds.start && line.date <= monthBounds.end) {
      monthActualSpentJpy += line.amountJpy;
      categoryMap.set(line.category, (categoryMap.get(line.category) ?? 0) + line.amountJpy);

      const storeCur = storeMap.get(line.storeName) ?? { amountJpy: 0, count: 0 };
      storeCur.amountJpy += line.amountJpy;
      storeCur.count += 1;
      storeMap.set(line.storeName, storeCur);

      const tier = PRICE_SOURCE_LABELS[line.source].tier;
      if (tier === "actual") tierBreakdown.actualJpy += line.amountJpy;
      else if (tier === "reference") tierBreakdown.referenceJpy += line.amountJpy;
      else if (tier === "estimated") tierBreakdown.estimatedJpy += line.amountJpy;
    }
  }

  // 消費原価集計（食事ベース）
  let todayConsumedCostJpy = 0;
  let weekConsumedCostJpy = 0;
  let monthConsumedCostJpy = 0;
  let knownMonthMealCount = 0;
  let unknownPriceMealCount = 0;
  let homeCookingMeals = 0;
  let eatingOutOrConvMeals = 0;

  for (const meal of params.meals) {
    const effectiveMealCost = meal.consumedCostJpy ?? meal.actualPaidJpy;
    if (meal.mealDate >= monthBounds.start && meal.mealDate <= monthBounds.end) {
      if (meal.costCategory === "home_cooking") homeCookingMeals++;
      else if (
        meal.costCategory === "dining_out" ||
        meal.costCategory === "convenience_store" ||
        meal.costCategory === "delivery" ||
        meal.costCategory === "cafe"
      ) {
        eatingOutOrConvMeals++;
      }

      if (effectiveMealCost === null) {
        unknownPriceMealCount++;
      } else {
        knownMonthMealCount++;
        monthConsumedCostJpy += effectiveMealCost;
      }
    }
    if (meal.mealDate === today && effectiveMealCost !== null) {
      todayConsumedCostJpy += effectiveMealCost;
    }
    if (meal.mealDate >= weekStart && meal.mealDate <= today && effectiveMealCost !== null) {
      weekConsumedCostJpy += effectiveMealCost;
    }
  }

  const primaryMonthSpend =
    monthActualSpentJpy > 0 ? monthActualSpentJpy : monthConsumedCostJpy;
  const elapsedDays = Math.max(1, monthBounds.dayOfMonth);
  const projectedMonthEndJpy = Math.round(
    (primaryMonthSpend / elapsedDays) * monthBounds.daysInMonth
  );

  const dailyBudget = params.monthlyBudgetJpy / monthBounds.daysInMonth;
  const todaySpendForBudget =
    todayActualSpentJpy > 0 ? todayActualSpentJpy : todayConsumedCostJpy;

  const totalTypeMeals = homeCookingMeals + eatingOutOrConvMeals;

  return {
    todayActualSpentJpy,
    todayConsumedCostJpy,
    weekActualSpentJpy,
    weekConsumedCostJpy,
    monthActualSpentJpy,
    monthConsumedCostJpy,
    yearActualSpentJpy,
    monthlyBudgetJpy: params.monthlyBudgetJpy,
    monthlyBudgetRemainingJpy: params.monthlyBudgetJpy - primaryMonthSpend,
    todayBudgetRemainingJpy: Math.round(dailyBudget - todaySpendForBudget),
    projectedMonthEndJpy,
    prevMonthActualSpentJpy,
    monthOverMonthDiffJpy: monthActualSpentJpy - prevMonthActualSpentJpy,
    avgPerMealCostJpy:
      knownMonthMealCount > 0 ? Math.round(monthConsumedCostJpy / knownMonthMealCount) : null,
    avgPerDayCostJpy: Math.round(primaryMonthSpend / elapsedDays),
    unknownPriceMealCount,
    tierBreakdown,
    homeCookingVsEatingOutPct: {
      homeCookingPct:
        totalTypeMeals > 0 ? Math.round((homeCookingMeals / totalTypeMeals) * 100) : 0,
      eatingOutAndConvPct:
        totalTypeMeals > 0 ? Math.round((eatingOutOrConvMeals / totalTypeMeals) * 100) : 0,
    },
    byCategory: Array.from(categoryMap.entries())
      .map(([category, amountJpy]) => ({
        category,
        label: COST_CATEGORY_LABELS[category],
        amountJpy,
      }))
      .sort((a, b) => b.amountJpy - a.amountJpy),
    byStore: Array.from(storeMap.entries())
      .map(([storeName, v]) => ({ storeName, ...v }))
      .sort((a, b) => b.amountJpy - a.amountJpy),
  };
}
