// ============================================================================
// 8シート行列ビルダー（クライアントCSV出力 & サーバーGoogle Sheets同期 共用）
// ============================================================================

import type {
  AnalysisReportRecord,
  DietGoal,
  ExpenseRecord,
  MealRecord,
  WeightRecord,
} from "@/types/domain";

export const SHEET_NAMES = {
  meals: "食事記録",
  mealItems: "食材別記録",
  dailyNutrition: "日別栄養集計",
  weights: "体重推移",
  expenses: "食費記録",
  monthlySummary: "月別集計",
  dietGoals: "減量目標",
  aiReports: "AIレポート",
} as const;

export interface SheetSyncPayload {
  spreadsheetId?: string;
  meals: MealRecord[];
  weights: WeightRecord[];
  expenses: ExpenseRecord[];
  dietGoals: DietGoal[];
  reports: AnalysisReportRecord[];
}

export function buildAllSheetMatrices(
  payload: SheetSyncPayload
): Record<string, (string | number)[][]> {
  // 1. 食事記録
  const mealsMatrix: (string | number)[][] = [
    [
      "meal_id",
      "日付",
      "時刻",
      "分類",
      "料理名",
      "店舗",
      "公式カロリー(kcal)",
      "PFC換算カロリー(kcal)",
      "P(g)",
      "F(g)",
      "C(g)",
      "食物繊維(g)",
      "食塩相当量(g)",
      "実支払(円)",
      "消費原価(円)",
      "価格区分",
      "確定済み",
      "メモ",
    ],
    ...payload.meals.map((m) => [
      m.id,
      m.mealDate,
      m.eatenAt,
      m.mealType,
      m.title,
      m.storeName,
      m.totals.officialCalories ?? "",
      m.totals.pfcCalories !== null ? Math.round(m.totals.pfcCalories * 10) / 10 : "",
      m.totals.protein !== null ? Math.round(m.totals.protein * 10) / 10 : "",
      m.totals.fat !== null ? Math.round(m.totals.fat * 10) / 10 : "",
      m.totals.carb !== null ? Math.round(m.totals.carb * 10) / 10 : "",
      m.totals.fiber !== null ? Math.round(m.totals.fiber * 10) / 10 : "",
      m.totals.salt !== null ? Math.round(m.totals.salt * 10) / 10 : "",
      m.actualPaidJpy ?? "",
      m.consumedCostJpy ?? "",
      m.costSource,
      m.isConfirmed ? "確定" : "推定",
      m.notes,
    ]),
  ];

  // 2. 食材別記録
  const itemsMatrix: (string | number)[][] = [
    [
      "item_id",
      "meal_id",
      "日付",
      "料理名",
      "食材・商品名",
      "調理状態",
      "実摂取重量(g)",
      "カロリー(kcal)",
      "P(g)",
      "F(g)",
      "C(g)",
      "食塩(g)",
      "原価(円)",
      "データソース",
    ],
    ...payload.meals.flatMap((m) =>
      m.items.map((it) => [
        it.id,
        m.id,
        m.mealDate,
        m.title,
        it.name,
        it.cookingState,
        Math.round(it.effectiveWeightG * 10) / 10,
        it.nutrients.officialCalories !== null
          ? Math.round(it.nutrients.officialCalories * 10) / 10
          : "",
        it.nutrients.protein !== null ? Math.round(it.nutrients.protein * 10) / 10 : "",
        it.nutrients.fat !== null ? Math.round(it.nutrients.fat * 10) / 10 : "",
        it.nutrients.carb !== null ? Math.round(it.nutrients.carb * 10) / 10 : "",
        it.nutrients.salt !== null ? Math.round(it.nutrients.salt * 10) / 10 : "",
        it.estimatedCostJpy ?? "",
        it.nutritionSourceLabel,
      ])
    ),
  ];

  // 3. 日別栄養集計
  const byDate = new Map<
    string,
    { cal: number; p: number; f: number; c: number; fiber: number; salt: number; meals: number; cost: number }
  >();
  for (const m of payload.meals) {
    const cur = byDate.get(m.mealDate) ?? {
      cal: 0,
      p: 0,
      f: 0,
      c: 0,
      fiber: 0,
      salt: 0,
      meals: 0,
      cost: 0,
    };
    cur.cal += m.totals.officialCalories ?? m.totals.pfcCalories ?? 0;
    cur.p += m.totals.protein ?? 0;
    cur.f += m.totals.fat ?? 0;
    cur.c += m.totals.carb ?? 0;
    cur.fiber += m.totals.fiber ?? 0;
    cur.salt += m.totals.salt ?? 0;
    cur.meals += 1;
    cur.cost += m.consumedCostJpy ?? m.actualPaidJpy ?? 0;
    byDate.set(m.mealDate, cur);
  }
  const dailyMatrix: (string | number)[][] = [
    [
      "日付",
      "食事回数",
      "摂取カロリー(kcal)",
      "P(g)",
      "F(g)",
      "C(g)",
      "食物繊維(g)",
      "食塩相当量(g)",
      "消費原価計(円)",
    ],
    ...Array.from(byDate.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, v]) => [
        date,
        v.meals,
        Math.round(v.cal),
        Math.round(v.p * 10) / 10,
        Math.round(v.f * 10) / 10,
        Math.round(v.c * 10) / 10,
        Math.round(v.fiber * 10) / 10,
        Math.round(v.salt * 10) / 10,
        v.cost,
      ]),
  ];

  // 4. 体重推移
  const weightsMatrix: (string | number)[][] = [
    ["weight_id", "測定日", "測定日時", "体重(kg)", "体脂肪率(%)", "筋肉量(kg)", "ウエスト(cm)", "メモ"],
    ...payload.weights.map((w) => [
      w.id,
      w.measuredDate,
      w.measuredAt,
      w.weightKg,
      w.bodyFatPct ?? "",
      w.muscleMassKg ?? "",
      w.waistCm ?? "",
      w.memo,
    ]),
  ];

  // 5. 食費記録
  const expensesMatrix: (string | number)[][] = [
    [
      "expense_id",
      "支出日",
      "カテゴリー",
      "店舗",
      "内容",
      "実支払額(円)",
      "価格区分",
      "まとめ買い",
      "想定食数",
      "メモ",
    ],
    ...payload.expenses.map((e) => [
      e.id,
      e.spentDate,
      e.category,
      e.storeName,
      e.description,
      e.amountJpy ?? "",
      e.priceSource,
      e.isBulkGrocery ? "はい" : "いいえ",
      e.estimatedServings,
      e.memo,
    ]),
  ];

  // 6. 月別集計
  const byMonth = new Map<
    string,
    { days: Set<string>; cal: number; p: number; f: number; c: number; spent: number }
  >();
  for (const m of payload.meals) {
    const ym = m.mealDate.slice(0, 7);
    const cur = byMonth.get(ym) ?? { days: new Set(), cal: 0, p: 0, f: 0, c: 0, spent: 0 };
    cur.days.add(m.mealDate);
    cur.cal += m.totals.officialCalories ?? m.totals.pfcCalories ?? 0;
    cur.p += m.totals.protein ?? 0;
    cur.f += m.totals.fat ?? 0;
    cur.c += m.totals.carb ?? 0;
    byMonth.set(ym, cur);
  }
  for (const e of payload.expenses) {
    const ym = e.spentDate.slice(0, 7);
    const cur = byMonth.get(ym) ?? { days: new Set(), cal: 0, p: 0, f: 0, c: 0, spent: 0 };
    cur.spent += e.amountJpy ?? 0;
    byMonth.set(ym, cur);
  }
  const monthlyMatrix: (string | number)[][] = [
    ["年月", "記録日数", "1日平均カロリー(kcal)", "1日平均P(g)", "1日平均F(g)", "1日平均C(g)", "月間実支出(円)"],
    ...Array.from(byMonth.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([ym, v]) => {
        const d = Math.max(1, v.days.size);
        return [
          ym,
          v.days.size,
          Math.round(v.cal / d),
          Math.round((v.p / d) * 10) / 10,
          Math.round((v.f / d) * 10) / 10,
          Math.round((v.c / d) * 10) / 10,
          v.spent,
        ];
      }),
  ];

  // 7. 減量目標
  const goalsMatrix: (string | number)[][] = [
    [
      "goal_id",
      "有効",
      "開始日",
      "目標日",
      "開始体重(kg)",
      "目標体重(kg)",
      "BMR",
      "TDEE",
      "1日目標カロリー",
      "安全判定",
      "作成日",
    ],
    ...payload.dietGoals.map((g) => [
      g.id,
      g.isActive ? "現在有効" : "履歴",
      g.startDate,
      g.targetDate,
      g.startWeightKg,
      g.targetWeightKg,
      Math.round(g.bmrKcal),
      Math.round(g.tdeeKcal),
      Math.round(g.targetDailyCaloriesKcal),
      g.safetyStatus,
      g.createdAt,
    ]),
  ];

  // 8. AIレポート
  const reportsMatrix: (string | number)[][] = [
    ["report_id", "種別", "開始日", "終了日", "記録率(%)", "良かった点", "改善点", "来週の行動3つ"],
    ...payload.reports.map((r) => [
      r.id,
      r.periodType,
      r.periodStart,
      r.periodEnd,
      Math.round(r.recordingRatePct * 10) / 10,
      r.aiReview.goodPoints.join(" / "),
      r.aiReview.improvementPoints.join(" / "),
      r.aiReview.nextWeekActions.join(" / "),
    ]),
  ];

  return {
    [SHEET_NAMES.meals]: mealsMatrix,
    [SHEET_NAMES.mealItems]: itemsMatrix,
    [SHEET_NAMES.dailyNutrition]: dailyMatrix,
    [SHEET_NAMES.weights]: weightsMatrix,
    [SHEET_NAMES.expenses]: expensesMatrix,
    [SHEET_NAMES.monthlySummary]: monthlyMatrix,
    [SHEET_NAMES.dietGoals]: goalsMatrix,
    [SHEET_NAMES.aiReports]: reportsMatrix,
  };
}
