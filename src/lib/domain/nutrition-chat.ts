// ============================================================================
// AI栄養チャット向け：料理・食材別の栄養寄与分析 & コンテキスト生成 & フォールバック応答
// ============================================================================

import type {
  MealItemRecord,
  MealRecord,
  MealType,
  NutrientKey,
  NutrientRule,
  NutrientValues,
  NutritionTarget,
  UserProfile,
} from "@/types/domain";
import { JAPAN_FOOD_MASTER, type FoodMasterEntry } from "./food-master-data";
import {
  evaluateNutrientIntake,
  sumNutrients,
  type NutrientStatusBadge,
} from "./nutrition";
import { calculatePfcRemainingStatus, formatOneDecimal } from "./pfc";

export const NUTRIENT_KEY_TO_VALUE_FIELD: Record<NutrientKey, keyof NutrientValues> = {
  calories: "officialCalories",
  protein: "protein",
  fat: "fat",
  carb: "carb",
  sugar: "sugar",
  fiber: "fiber",
  salt: "salt",
  saturatedFat: "saturatedFat",
  calcium: "calcium",
  iron: "iron",
  zinc: "zinc",
  magnesium: "magnesium",
  potassium: "potassium",
  vitaminA: "vitaminA",
  vitaminB1: "vitaminB1",
  vitaminB2: "vitaminB2",
  vitaminB6: "vitaminB6",
  vitaminB12: "vitaminB12",
  vitaminC: "vitaminC",
  vitaminD: "vitaminD",
  vitaminE: "vitaminE",
  folate: "folate",
  cholesterol: "cholesterol",
  water: "water",
  alcohol: "alcohol",
};

export const MEAL_TYPE_LABELS: Record<MealType, string> = {
  breakfast: "朝食",
  lunch: "昼食",
  dinner: "夕食",
  snack: "間食",
  late_night: "夜食",
  drink: "飲み物",
  other: "その他",
};

export interface NutrientItemContributor {
  mealId: string;
  mealTitle: string;
  mealType: MealType;
  mealTypeLabel: string;
  itemId: string;
  itemName: string;
  itemKind: MealItemRecord["itemKind"];
  effectiveWeightG: number;
  value: number;
  sharePct: number;
}

export interface NutrientMealContributor {
  mealId: string;
  mealTitle: string;
  mealType: MealType;
  mealTypeLabel: string;
  value: number;
  sharePct: number;
  topItems: Array<{
    itemName: string;
    effectiveWeightG: number;
    value: number;
  }>;
}

export interface NutrientContributionSummary {
  nutrientKey: NutrientKey;
  totalValue: number | null;
  byItem: NutrientItemContributor[];
  byMeal: NutrientMealContributor[];
}

export interface NutrientIssueItem {
  key: NutrientKey;
  rule: NutrientRule;
  actualValue: number | null;
  evaluation: NutrientStatusBadge;
  diffFromTarget: number | null;
  topContributors: NutrientItemContributor[];
}

export interface QuickChatQuestion {
  id: string;
  label: string;
  prompt: string;
  focusNutrientKey?: NutrientKey;
  kind: "excess" | "deficiency" | "general";
}

/**
 * NutrientValues から指定栄養素の数値を安全に取得（caloriesはpfcCaloriesへフォールバック）
 */
export function getNutrientNumericValue(
  values: NutrientValues,
  nutrientKey: NutrientKey
): number | null {
  if (nutrientKey === "calories") {
    return values.officialCalories ?? values.pfcCalories ?? null;
  }
  const field = NUTRIENT_KEY_TO_VALUE_FIELD[nutrientKey];
  const raw = values[field];
  return raw !== null && !Number.isNaN(raw) ? raw : null;
}

/**
 * 複数の食事記録から、指定栄養素への寄与が大きい「料理・食材・調味料」を正確に集計して降順で返す
 */
export function getNutrientContributors(
  meals: MealRecord[],
  nutrientKey: NutrientKey
): NutrientContributionSummary {
  const itemRows: Array<Omit<NutrientItemContributor, "sharePct">> = [];
  const mealRows: Array<Omit<NutrientMealContributor, "sharePct">> = [];

  let hasAnyKnown = false;
  let computedTotal = 0;

  for (const meal of meals) {
    const mealTypeLabel = MEAL_TYPE_LABELS[meal.mealType] ?? "食事";
    let mealHasKnown = false;
    let mealSumFromItems = 0;
    const mealItemBreakdown: Array<{ itemName: string; effectiveWeightG: number; value: number }> =
      [];

    for (const item of meal.items) {
      const val = getNutrientNumericValue(item.nutrients, nutrientKey);
      if (val !== null) {
        mealHasKnown = true;
        hasAnyKnown = true;
        mealSumFromItems += val;
        if (val > 0) {
          itemRows.push({
            mealId: meal.id,
            mealTitle: meal.title,
            mealType: meal.mealType,
            mealTypeLabel,
            itemId: item.id,
            itemName: item.name,
            itemKind: item.itemKind,
            effectiveWeightG: Math.round(item.effectiveWeightG),
            value: val,
          });
          mealItemBreakdown.push({
            itemName: item.name,
            effectiveWeightG: Math.round(item.effectiveWeightG),
            value: val,
          });
        }
      }
    }

    // アイテム単位の値がなく食事合計のみあるケースも安全に扱う
    const mealTotalVal = mealHasKnown
      ? mealSumFromItems
      : getNutrientNumericValue(meal.totals, nutrientKey);

    if (mealTotalVal !== null) {
      hasAnyKnown = true;
      computedTotal += mealTotalVal;
      if (mealTotalVal > 0) {
        mealItemBreakdown.sort((a, b) => b.value - a.value);
        mealRows.push({
          mealId: meal.id,
          mealTitle: meal.title,
          mealType: meal.mealType,
          mealTypeLabel,
          value: mealTotalVal,
          topItems: mealItemBreakdown.slice(0, 3),
        });
      }
    }
  }

  const denominator = computedTotal > 0 ? computedTotal : 0;

  const byItem: NutrientItemContributor[] = itemRows
    .sort((a, b) => b.value - a.value)
    .map((row) => ({
      ...row,
      sharePct: denominator > 0 ? Math.round((row.value / denominator) * 1000) / 10 : 0,
    }));

  const byMeal: NutrientMealContributor[] = mealRows
    .sort((a, b) => b.value - a.value)
    .map((row) => ({
      ...row,
      sharePct: denominator > 0 ? Math.round((row.value / denominator) * 1000) / 10 : 0,
    }));

  return {
    nutrientKey,
    totalValue: hasAnyKnown ? computedTotal : null,
    byItem,
    byMeal,
  };
}

/**
 * 1日の摂取合計と目標ルールから、超過・注意項目と不足項目を抽出（寄与食材付き）
 */
export function detectNutrientIssues(params: {
  meals: MealRecord[];
  totals: NutrientValues;
  target: NutritionTarget;
}): {
  excesses: NutrientIssueItem[];
  deficiencies: NutrientIssueItem[];
} {
  const { meals, totals, target } = params;
  const excesses: NutrientIssueItem[] = [];
  const deficiencies: NutrientIssueItem[] = [];

  for (const rule of Object.values(target.nutrientRules)) {
    const actual = getNutrientNumericValue(totals, rule.key);
    const evaluation = evaluateNutrientIntake(rule, actual);

    if (
      evaluation.status === "over_limit" ||
      (evaluation.status === "caution" &&
        (rule.basisKind === "LIMIT" ||
          (rule.targetMax !== null && actual !== null && actual > rule.targetMax)))
    ) {
      const limitVal = rule.targetMax ?? rule.targetValue ?? rule.ulValue;
      const contrib = getNutrientContributors(meals, rule.key);
      excesses.push({
        key: rule.key,
        rule,
        actualValue: actual,
        evaluation,
        diffFromTarget:
          actual !== null && limitVal !== null ? Math.round((actual - limitVal) * 10) / 10 : null,
        topContributors: contrib.byItem.slice(0, 5),
      });
    } else if (
      evaluation.status === "low" ||
      (evaluation.status === "caution" && rule.basisKind !== "LIMIT")
    ) {
      const targetVal = rule.targetValue ?? rule.targetMin;
      const contrib = getNutrientContributors(meals, rule.key);
      deficiencies.push({
        key: rule.key,
        rule,
        actualValue: actual,
        evaluation,
        diffFromTarget:
          actual !== null && targetVal !== null
            ? Math.round((targetVal - actual) * 10) / 10
            : null,
        topContributors: contrib.byItem.slice(0, 3),
      });
    }
  }

  // 主要項目を先頭に並べ替える（食塩・飽和脂肪酸・脂質・食物繊維・たんぱく質等を優先）
  const priorityOrder: Partial<Record<NutrientKey, number>> = {
    salt: 1,
    saturatedFat: 2,
    fat: 3,
    calories: 4,
    fiber: 1,
    protein: 2,
    potassium: 3,
    calcium: 4,
    iron: 5,
    vitaminC: 6,
    vitaminD: 7,
  };

  excesses.sort((a, b) => {
    const statusScore = (s: NutrientStatusBadge["status"]) => (s === "over_limit" ? 0 : 1);
    const diffStatus = statusScore(a.evaluation.status) - statusScore(b.evaluation.status);
    if (diffStatus !== 0) return diffStatus;
    return (priorityOrder[a.key] ?? 99) - (priorityOrder[b.key] ?? 99);
  });

  deficiencies.sort((a, b) => {
    const statusScore = (s: NutrientStatusBadge["status"]) => (s === "low" ? 0 : 1);
    const diffStatus = statusScore(a.evaluation.status) - statusScore(b.evaluation.status);
    if (diffStatus !== 0) return diffStatus;
    return (priorityOrder[a.key] ?? 99) - (priorityOrder[b.key] ?? 99);
  });

  return { excesses, deficiencies };
}

/**
 * 特定栄養素ボタン押下時に自動生成する自然な質問文
 */
export function buildQuestionForNutrient(params: {
  rule: NutrientRule;
  evaluation: NutrientStatusBadge;
  actualValue: number | null;
  dateLabel?: string;
}): string {
  const { rule, evaluation, actualValue, dateLabel = "今日" } = params;
  const valStr = actualValue === null ? "未確認" : `${formatOneDecimal(actualValue)}${rule.unit}`;
  const limitVal = rule.targetMax ?? rule.targetValue;
  const targetVal = rule.targetValue ?? rule.targetMin;

  if (
    evaluation.status === "over_limit" ||
    (evaluation.status === "caution" &&
      (rule.basisKind === "LIMIT" ||
        (rule.targetMax !== null && actualValue !== null && actualValue > rule.targetMax)))
  ) {
    const limitText = limitVal !== null ? `（上限${formatOneDecimal(limitVal)}${rule.unit}）` : "";
    return `${dateLabel}の${rule.label}が${valStr}${limitText}で「${evaluation.label}」です。どの料理の何が特に多くて原因になっていますか？何を控えたり工夫したりすると減らせますか？`;
  }

  if (
    evaluation.status === "low" ||
    (evaluation.status === "caution" && rule.basisKind !== "LIMIT")
  ) {
    const targetText =
      targetVal !== null ? `（目標${formatOneDecimal(targetVal)}${rule.unit}）` : "";
    return `${dateLabel}の${rule.label}が${valStr}${targetText}で「${evaluation.label}」です。残りのカロリーやアレルギーも踏まえて、何を食べたら効率よく補えますか？`;
  }

  return `${dateLabel}の${rule.label}（現在 ${valStr}・${evaluation.label}）について、どの料理から摂れているかと、今後のポイントを教えてください。`;
}

/**
 * その日の食事状況に応じたクイック質問チップ一覧を生成
 */
export function buildQuickQuestionsForDate(params: {
  meals: MealRecord[];
  target: NutritionTarget;
  dateLabel?: string;
}): QuickChatQuestion[] {
  const { meals, target, dateLabel = "今日" } = params;
  const totals = sumNutrients(meals.map((m) => m.totals));
  const { excesses, deficiencies } = detectNutrientIssues({ meals, totals, target });

  const questions: QuickChatQuestion[] = [];

  for (const ex of excesses.slice(0, 2)) {
    questions.push({
      id: `ex-${ex.key}`,
      label: `${ex.rule.label}（${ex.evaluation.label}）の原因と対策`,
      prompt: buildQuestionForNutrient({
        rule: ex.rule,
        evaluation: ex.evaluation,
        actualValue: ex.actualValue,
        dateLabel,
      }),
      focusNutrientKey: ex.key,
      kind: "excess",
    });
  }

  for (const def of deficiencies.slice(0, 2)) {
    questions.push({
      id: `def-${def.key}`,
      label: `${def.rule.label}不足に何を食べたらいい？`,
      prompt: buildQuestionForNutrient({
        rule: def.rule,
        evaluation: def.evaluation,
        actualValue: def.actualValue,
        dateLabel,
      }),
      focusNutrientKey: def.key,
      kind: "deficiency",
    });
  }

  if (meals.length > 0) {
    questions.push({
      id: "overall-review",
      label: `${dateLabel}の食事全体の改善ポイントを教えて`,
      prompt: `${dateLabel}に食べたものの栄養バランス全体を見て、良かった点と「ここは控える・これを足す」と良い具体策を教えてください。`,
      kind: "general",
    });
  } else {
    questions.push(
      {
        id: "no-meal-fiber",
        label: "食物繊維がしっかり摂れるおすすめ食材は？",
        prompt:
          "食物繊維が不足しがちなので、コンビニや普段の自炊で手軽に取り入れやすいおすすめ食材・メニューを教えてください。",
        focusNutrientKey: "fiber",
        kind: "deficiency",
      },
      {
        id: "no-meal-salt",
        label: "食塩相当量を抑える食事のコツは？",
        prompt:
          "食塩相当量が上限を超えやすいのですが、普段の食事で塩分を無理なく減らすコツや控えたい食材を教えてください。",
        focusNutrientKey: "salt",
        kind: "excess",
      },
      {
        id: "no-meal-next",
        label: "目標PFCに合う今日の食事プランを提案して",
        prompt:
          "私の目標カロリー・PFCとアレルギーを考慮して、今日おすすめの食事バランスを教えてください。",
        kind: "general",
      }
    );
  }

  return questions.slice(0, 5);
}

/**
 * AIへ渡す正確な構造化コンテキスト文字列を構築
 * ・食事別/食材別の詳細栄養素
 * ・超過/不足栄養素ごとの実数値ベース寄与ランキング
 * ・残りカロリー/残りPFC
 * ・ユーザープロフィール（アレルギー/苦手食材/予算/よく行く店）
 */
export function buildNutritionChatContext(params: {
  targetDate: string;
  meals: MealRecord[];
  target: NutritionTarget;
  profile: UserProfile;
  focusNutrientKey?: NutrientKey | null;
  draftItems?: MealItemRecord[];
  draftTitle?: string;
}): string {
  const { targetDate, meals, target, profile, focusNutrientKey, draftItems, draftTitle } = params;

  // 登録前ドラフト食材がある場合は仮のMealRecordとして結合して分析可能にする
  const effectiveMeals: MealRecord[] =
    draftItems && draftItems.length > 0
      ? [
          ...meals,
          {
            id: "draft-preview",
            userId: profile.id,
            eatenAt: `${targetDate}T12:00:00+09:00`,
            mealDate: targetDate,
            mealType: "other",
            title: `${draftTitle?.trim() || "入力中の食事"}（保存前ドラフト）`,
            storeName: "",
            costCategory: "other",
            items: draftItems,
            images: [],
            totals: sumNutrients(draftItems.map((i) => i.nutrients)),
            isConfirmed: false,
            hasEstimatedValues: draftItems.some((i) => i.isEstimated),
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
      : meals;

  const totals = sumNutrients(effectiveMeals.map((m) => m.totals));
  const pfcStatus = calculatePfcRemainingStatus({
    target: {
      targetCaloriesKcal: target.targetCaloriesKcal,
      proteinG: target.proteinG,
      fatG: target.fatG,
      carbG: target.carbG,
      proteinRatioPct: target.proteinRatioPct,
      fatRatioPct: target.fatRatioPct,
      carbRatioPct: target.carbRatioPct,
    },
    actual: {
      proteinG: totals.protein ?? 0,
      fatG: totals.fat ?? 0,
      carbG: totals.carb ?? 0,
      officialCaloriesKcal: totals.officialCalories ?? totals.pfcCalories ?? 0,
    },
  });

  const { excesses, deficiencies } = detectNutrientIssues({
    meals: effectiveMeals,
    totals,
    target,
  });

  const lines: string[] = [];
  lines.push(`【対象日】${targetDate}（登録済み食事数: ${meals.length}件${draftItems && draftItems.length > 0 ? " + 保存前ドラフト1件" : ""}）`);

  lines.push("【目標と現在の残り】");
  lines.push(
    `- カロリー: ${Math.round(pfcStatus.actualCaloriesKcal)} / 目標 ${Math.round(pfcStatus.targetCaloriesKcal)} kcal（${
      pfcStatus.excessCaloriesKcal > 0
        ? `超過 +${Math.round(pfcStatus.excessCaloriesKcal)}kcal`
        : `残り ${Math.round(pfcStatus.remainingCaloriesKcal)}kcal`
    }）`
  );
  lines.push(
    `- PFC: P ${formatOneDecimal(pfcStatus.protein.actualG)}/${formatOneDecimal(pfcStatus.protein.targetG)}g, F ${formatOneDecimal(pfcStatus.fat.actualG)}/${formatOneDecimal(pfcStatus.fat.targetG)}g, C ${formatOneDecimal(pfcStatus.carb.actualG)}/${formatOneDecimal(pfcStatus.carb.targetG)}g`
  );

  // 主要栄養素・全25栄養素のうち超過・不足・注目項目の状態
  if (excesses.length > 0) {
    lines.push("【上限超過・注意の栄養素（原因食材ランキング付き）】");
    for (const ex of excesses.slice(0, 6)) {
      const limit = ex.rule.targetMax ?? ex.rule.targetValue;
      const contribText =
        ex.topContributors.length > 0
          ? ex.topContributors
              .slice(0, 4)
              .map(
                (c) =>
                  `${c.mealTypeLabel}「${c.mealTitle}」の${c.itemName}(${c.effectiveWeightG}g): ${formatOneDecimal(c.value)}${ex.rule.unit}[${c.sharePct}%]`
              )
              .join(" / ")
          : "内訳データなし";
      lines.push(
        `- ${ex.rule.label}: ${formatOneDecimal(ex.actualValue)}${ex.rule.unit} / 上限${formatOneDecimal(limit)}${ex.rule.unit}（${ex.evaluation.label}）｜多い原因: ${contribText}`
      );
    }
  }

  if (deficiencies.length > 0) {
    lines.push("【不足傾向・あと少しの栄養素】");
    for (const def of deficiencies.slice(0, 8)) {
      const tgt = def.rule.targetValue ?? def.rule.targetMin;
      lines.push(
        `- ${def.rule.label}: ${
          def.actualValue === null ? "未確認" : `${formatOneDecimal(def.actualValue)}${def.rule.unit}`
        } / 目標${formatOneDecimal(tgt)}${def.rule.unit}（${def.evaluation.label}${
          def.diffFromTarget !== null && def.diffFromTarget > 0
            ? `・あと${formatOneDecimal(def.diffFromTarget)}${def.rule.unit}`
            : ""
        }）`
      );
    }
  }

  // フォーカス栄養素が明示されている場合、詳細な寄与内訳を必ず記載
  if (focusNutrientKey && target.nutrientRules[focusNutrientKey]) {
    const rule = target.nutrientRules[focusNutrientKey];
    const contrib = getNutrientContributors(effectiveMeals, focusNutrientKey);
    const evalRes = evaluateNutrientIntake(rule, contrib.totalValue);
    lines.push(`【特に注目している栄養素: ${rule.label}】`);
    lines.push(
      `- 合計: ${contrib.totalValue === null ? "未確認" : `${formatOneDecimal(contrib.totalValue)}${rule.unit}`}（判定: ${evalRes.label}）`
    );
    if (contrib.byItem.length > 0) {
      lines.push(
        `- 食材・調味料別の寄与上位: ${contrib.byItem
          .slice(0, 6)
          .map(
            (c, i) =>
              `${i + 1}位 ${c.mealTypeLabel}「${c.mealTitle}」/${c.itemName}(${c.effectiveWeightG}g)=${formatOneDecimal(c.value)}${rule.unit}(${c.sharePct}%)`
          )
          .join("、")}`
      );
    }
  }

  // 登録済み食事と内訳（各料理・食材）
  if (effectiveMeals.length > 0) {
    lines.push("【登録済みの食事・食材明細】");
    for (const meal of effectiveMeals) {
      const mLabel = MEAL_TYPE_LABELS[meal.mealType] ?? "食事";
      const cal = meal.totals.officialCalories ?? meal.totals.pfcCalories;
      lines.push(
        `- [${mLabel}] ${meal.title}${meal.storeName ? `（${meal.storeName}）` : ""}: ${
          cal !== null ? `${Math.round(cal)}kcal` : "kcal不明"
        }, P${formatOneDecimal(meal.totals.protein)}g, F${formatOneDecimal(meal.totals.fat)}g, C${formatOneDecimal(meal.totals.carb)}g, 食物繊維${formatOneDecimal(meal.totals.fiber)}g, 食塩${formatOneDecimal(meal.totals.salt)}g, 飽和脂肪酸${formatOneDecimal(meal.totals.saturatedFat)}g`
      );
      for (const item of meal.items.slice(0, 10)) {
        const iCal = item.nutrients.officialCalories ?? item.nutrients.pfcCalories;
        lines.push(
          `    ・${item.name}(${Math.round(item.effectiveWeightG)}g): ${
            iCal !== null ? `${Math.round(iCal)}kcal` : "-"
          }, P${formatOneDecimal(item.nutrients.protein)}g, F${formatOneDecimal(item.nutrients.fat)}g, 繊維${formatOneDecimal(item.nutrients.fiber)}g, 塩${formatOneDecimal(item.nutrients.salt)}g`
        );
      }
    }
  } else {
    lines.push("【登録済みの食事】まだ登録されていません。");
  }

  // ユーザープロフィール（安全・パーソナライズ用）
  lines.push("【ユーザー設定・制約】");
  lines.push(`- アレルギー（絶対除外）: ${profile.allergies.length > 0 ? profile.allergies.join("・") : "なし"}`);
  lines.push(`- 苦手な食材: ${profile.dislikedFoods.length > 0 ? profile.dislikedFoods.join("・") : "なし"}`);
  lines.push(`- 食事制限: ${profile.dietaryRestrictions.length > 0 ? profile.dietaryRestrictions.join("・") : "なし"}`);
  lines.push(`- 1食予算目安: ${profile.perMealBudgetJpy}円`);
  if (profile.preferredConvenienceStores.length > 0) {
    lines.push(`- よく使うコンビニ: ${profile.preferredConvenienceStores.join("・")}`);
  }
  if (profile.preferredRestaurantChains.length > 0) {
    lines.push(`- よく使う外食チェーン: ${profile.preferredRestaurantChains.join("・")}`);
  }
  const activePrefs = [
    profile.healthPreferences.reduceSalt && "減塩重視",
    profile.healthPreferences.reduceFat && "脂質控えめ",
    profile.healthPreferences.reduceSaturatedFat && "飽和脂肪酸控えめ",
    profile.healthPreferences.increaseFiber && "食物繊維増やしたい",
    profile.healthPreferences.maintainMuscle && "筋肉維持",
  ].filter(Boolean);
  if (activePrefs.length > 0) {
    lines.push(`- 健康志向: ${activePrefs.join("・")}`);
  }

  return lines.join("\n");
}

// ============================================================================
// フォールバック応答（Gemini未設定・オフライン・予算上限・一時障害時でも実用的に回答）
// ============================================================================

const NUTRIENT_KEYWORDS: Array<{ key: NutrientKey; patterns: RegExp }> = [
  { key: "salt", patterns: /(食塩|塩分|しょっぱ|減塩|ナトリウム)/ },
  { key: "fiber", patterns: /(食物繊維|繊維|野菜不足|便秘|お通じ)/ },
  { key: "saturatedFat", patterns: /(飽和脂肪|動物性脂|コレステロール)/ },
  { key: "protein", patterns: /(たんぱく|タンパク|プロテイン|筋肉)/ },
  { key: "fat", patterns: /(脂質|あぶら|油|揚げ物)/ },
  { key: "carb", patterns: /(炭水化物|糖質|ご飯|主食)/ },
  { key: "calories", patterns: /(カロリー|kcal|食べすぎ|食べ過ぎ)/ },
  { key: "calcium", patterns: /(カルシウム|骨)/ },
  { key: "iron", patterns: /(鉄分|鉄|貧血)/ },
  { key: "potassium", patterns: /(カリウム|むくみ)/ },
  { key: "vitaminC", patterns: /(ビタミンC|ビタミンc)/ },
  { key: "vitaminD", patterns: /(ビタミンD|ビタミンd)/ },
  { key: "vitaminA", patterns: /(ビタミンA|ビタミンa)/ },
  { key: "vitaminB1", patterns: /(ビタミンB1|ビタミンb1)/ },
  { key: "vitaminB2", patterns: /(ビタミンB2|ビタミンb2)/ },
  { key: "folate", patterns: /(葉酸)/ },
  { key: "zinc", patterns: /(亜鉛)/ },
  { key: "magnesium", patterns: /(マグネシウム)/ },
];

const PRACTICAL_REDUCTION_TIPS: Partial<Record<NutrientKey, string[]>> = {
  salt: [
    "鍋つゆ・ラーメン・味噌汁などの汁は飲み干さず半分〜2/3残すだけで、食塩相当量を1.5〜3gほど減らせます。",
    "醤油・ポン酢・ドレッシングは「かける」のではなく小皿で「つけて」食べると使用量が半分近くになります。",
    "加工肉（ハム・ウインナー）や漬物・練り物は少量でも塩分が高いため、生の肉・魚やきのこ・海藻に置き換えるのが効果的です。",
    "塩分を摂りすぎた日は、カリウムを含む食材（バナナ・ほうれん草・アボカド・納豆など）と水分を意識するとバランスが整いやすいです。",
  ],
  saturatedFat: [
    "バラ肉やひき肉・皮付き鶏肉を、鶏むね肉（皮なし）・ささみ・ヒレ肉・魚・豆腐に置き換えると飽和脂肪酸を大きく減らせます。",
    "バター・生クリーム・チーズ・揚げ物の衣を控え、オリーブオイルや蒸し・焼き調理にすると抑えやすいです。",
  ],
  fat: [
    "揚げ物・マヨネーズ・ドレッシングの量を減らし、ノンオイルドレッシングやポン酢を活用すると脂質を大幅にカットできます。",
    "主菜を鶏むね肉・魚・豆腐・納豆など低脂質高たんぱく食材にすると、残りカロリー内でも満足感を保ちやすいです。",
  ],
  calories: [
    "超過した日でも絶食は避け、次の食事は汁物・野菜・低脂質なたんぱく質（豆腐・鶏むね・魚）中心に軽めに整えるのが現実的です。",
  ],
};

function isFoodAllowedForProfile(food: FoodMasterEntry, profile: UserProfile): boolean {
  const blocked = [...profile.allergies, ...profile.dislikedFoods, ...profile.dietaryRestrictions]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (blocked.length === 0) return true;
  const hay = [food.name, ...food.aliases, food.category].join(" ").toLowerCase();
  return !blocked.some((b) => hay.includes(b));
}

function findRichFoodsForNutrient(
  nutrientKey: NutrientKey,
  profile: UserProfile,
  avoidHighSalt: boolean
): Array<{ food: FoodMasterEntry; amountPerServing: number; calories: number; salt: number }> {
  const field = NUTRIENT_KEY_TO_VALUE_FIELD[nutrientKey];
  const scored: Array<{
    food: FoodMasterEntry;
    amountPerServing: number;
    calories: number;
    salt: number;
  }> = [];

  for (const food of JAPAN_FOOD_MASTER) {
    if (food.category === "調味料" || food.category === "油脂類") continue;
    if (!isFoodAllowedForProfile(food, profile)) continue;

    const per100 = food.nutrientsPer100g[field];
    if (per100 === null || per100 <= 0) continue;

    const ratio = food.defaultServingG / 100;
    const amountPerServing = per100 * ratio;
    const calories = (food.nutrientsPer100g.officialCalories ?? 0) * ratio;
    const salt = (food.nutrientsPer100g.salt ?? 0) * ratio;

    if (avoidHighSalt && salt > 1.2) continue;

    scored.push({ food, amountPerServing, calories, salt });
  }

  return scored.sort((a, b) => b.amountPerServing - a.amountPerServing).slice(0, 5);
}

/**
 * Gemini API が利用できない場合のプログラムベース栄養相談応答
 */
export function buildFallbackNutritionChatReply(params: {
  question: string;
  meals: MealRecord[];
  target: NutritionTarget;
  profile: UserProfile;
  focusNutrientKey?: NutrientKey | null;
}): {
  reply: string;
  suggestedFollowUps: string[];
} {
  const { question, meals, target, profile, focusNutrientKey } = params;
  const totals = sumNutrients(meals.map((m) => m.totals));
  const { excesses, deficiencies } = detectNutrientIssues({ meals, totals, target });

  // 質問文から対象栄養素を特定
  const matchedFromText = NUTRIENT_KEYWORDS.find((k) => k.patterns.test(question))?.key ?? null;
  const targetKey: NutrientKey | null =
    matchedFromText ?? focusNutrientKey ?? excesses[0]?.key ?? deficiencies[0]?.key ?? null;

  const isAskingWhatToEat = /(何を食べ|なにを食べ|おすすめ|補う|足りない|不足|増やし|食べたらいい)/.test(
    question
  );
  const isAskingCauseOrReduce = /(原因|どの料理|何が|多い|控え|減らし|超過|オーバー)/.test(
    question
  );

  const parts: string[] = [];

  if (targetKey && target.nutrientRules[targetKey]) {
    const rule = target.nutrientRules[targetKey];
    const contrib = getNutrientContributors(meals, targetKey);
    const evalRes = evaluateNutrientIntake(rule, contrib.totalValue);
    const limitVal = rule.targetMax ?? rule.targetValue;
    const targetVal = rule.targetValue ?? rule.targetMin;

    parts.push(
      `【${rule.label}の現在の状況】\n合計 ${
        contrib.totalValue === null ? "未確認" : `${formatOneDecimal(contrib.totalValue)}${rule.unit}`
      }${
        rule.basisKind === "LIMIT" && limitVal !== null
          ? ` / 上限 ${formatOneDecimal(limitVal)}${rule.unit}`
          : targetVal !== null
          ? ` / 目標 ${formatOneDecimal(targetVal)}${rule.unit}`
          : ""
      }（判定：${evalRes.label}）`
    );

    // 原因・内訳の表示（上限超過や原因質問時、または寄与データがある場合）
    if (
      contrib.byItem.length > 0 &&
      (isAskingCauseOrReduce || rule.basisKind === "LIMIT" || evalRes.status === "over_limit")
    ) {
      const rankingLines = contrib.byItem.slice(0, 4).map((c, idx) => {
        return `${idx + 1}. ${c.mealTypeLabel}「${c.mealTitle}」の「${c.itemName}」（${c.effectiveWeightG}g）：${formatOneDecimal(c.value)}${rule.unit}（全体の約${Math.round(c.sharePct)}%）`;
      });
      parts.push(`【特に多く含まれていた料理・食材】\n${rankingLines.join("\n")}`);
    }

    // 控えるコツ（上限系・超過時）
    const isExcessCase =
      rule.basisKind === "LIMIT" ||
      evalRes.status === "over_limit" ||
      (isAskingCauseOrReduce && !isAskingWhatToEat);
    if (isExcessCase) {
      const tips = PRACTICAL_REDUCTION_TIPS[targetKey] ?? [
        `上位の食材（${contrib.byItem[0]?.itemName ?? "該当食材"}など）の量を半分〜2/3にするか、別の低めな食材に置き換えるのが一番効果的です。`,
      ];
      parts.push(`【無理なく控えるポイント】\n${tips.map((t) => `・${t}`).join("\n")}`);
    }

    // 何を食べたらいいか（不足系・補う質問時）
    const isDeficiencyCase =
      !isExcessCase ||
      isAskingWhatToEat ||
      evalRes.status === "low" ||
      (evalRes.status === "caution" && rule.basisKind !== "LIMIT");

    if (isDeficiencyCase && rule.basisKind !== "LIMIT") {
      const saltExcess = excesses.some((e) => e.key === "salt");
      const richFoods = findRichFoodsForNutrient(targetKey, profile, saltExcess);
      if (richFoods.length > 0) {
        const foodLines = richFoods.map(
          (r) =>
            `・${r.food.name}（1目安 ${r.food.defaultServingG}g）：${rule.label} 約${formatOneDecimal(r.amountPerServing)}${rule.unit} ／ ${Math.round(r.calories)}kcal・食塩${formatOneDecimal(r.salt)}g`
        );
        parts.push(
          `【${rule.label}を補うおすすめ食材（アレルギー除外済み${saltExcess ? "・塩分控えめ優先" : ""}）】\n${foodLines.join("\n")}`
        );
      }
    }
  } else {
    // 全体サマリー
    if (excesses.length > 0) {
      parts.push(
        `【摂りすぎ注意の項目】\n${excesses
          .slice(0, 3)
          .map((e) => {
            const top = e.topContributors[0];
            return `・${e.rule.label}：${formatOneDecimal(e.actualValue)}${e.rule.unit}（${e.evaluation.label}）${
              top ? ` → 最大要因は「${top.mealTitle}」の「${top.itemName}」（${formatOneDecimal(top.value)}${e.rule.unit}）` : ""
            }`;
          })
          .join("\n")}`
      );
    }
    if (deficiencies.length > 0) {
      parts.push(
        `【不足傾向の項目】\n${deficiencies
          .slice(0, 4)
          .map(
            (d) =>
              `・${d.rule.label}：${formatOneDecimal(d.actualValue)}${d.rule.unit}（あと約${formatOneDecimal(d.diffFromTarget)}${d.rule.unit}）`
          )
          .join("\n")}`
      );
    }
    if (parts.length === 0) {
      parts.push(
        "まだ今日の食事記録が少ないか、大きな偏りは見られません。気になる栄養素（例：食塩相当量、食物繊維、たんぱく質など）の名前を入れて質問してみてください。"
      );
    }
  }

  // フォローアップ質問候補を生成
  const followUps: string[] = [];
  const otherExcess = excesses.find((e) => e.key !== targetKey);
  const otherDef = deficiencies.find((d) => d.key !== targetKey);
  if (otherDef) {
    followUps.push(`${otherDef.rule.label}が不足していますが何を食べたらいい？`);
  }
  if (otherExcess) {
    followUps.push(`${otherExcess.rule.label}が多い原因はどの料理ですか？`);
  }
  if (targetKey === "salt") {
    followUps.push("塩分を摂りすぎた日のリカバリー方法を教えて");
  } else if (targetKey === "fiber") {
    followUps.push("コンビニで買える食物繊維が多い商品は？");
  }
  if (followUps.length < 2) {
    followUps.push("残りカロリーに合う次の1食アイデアを教えて");
  }

  return {
    reply: parts.join("\n\n"),
    suggestedFollowUps: followUps.slice(0, 3),
  };
}
