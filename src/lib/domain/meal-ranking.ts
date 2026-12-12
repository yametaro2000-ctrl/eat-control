// ============================================================================
// PFCベース食事提案ランキング＆食事前シミュレーションロジック
// ・アレルギー・医療制限を最優先で除外
// ・プログラム側で栄養成分を再計算し、目標に近い順にランキング
// ・カロリー超過時も極端な絶食・過度制限を提案しない
// ============================================================================

import type {
  CostCategory,
  MealItemRecord,
  NutrientValues,
  NutritionTarget,
  UserProfile,
} from "@/types/domain";
import { calculateActualPfcSummary, calculatePfcRemainingStatus, PFC_KCAL_PER_GRAM } from "./pfc";
import { sumNutrients } from "./nutrition";

export type AdviceFilterKey =
  | "under_500"
  | "under_1000"
  | "high_protein"
  | "low_fat"
  | "low_salt"
  | "high_fiber"
  | "no_cook"
  | "under_10_min"
  | "convenience_only"
  | "dining_out_only"
  | "home_cooking_only";

export interface MealCandidate {
  id: string;
  pattern: "home_cooking" | "convenience_store" | "dining_out";
  menuName: string;
  storeOrChain?: string;
  productNames: string[];
  ingredients: Array<{ name: string; weightG: number }>;
  allergens: string[];
  prepMinutes: number;
  requiresCooking: boolean;
  caloriesKcal: number;
  proteinG: number;
  fatG: number;
  carbG: number;
  fiberG: number;
  saltG: number;
  saturatedFatG: number;
  estimatedCostJpy: number;
  reason: string;
  verifiedSourceUrl?: string;
}

export interface RankedMealSuggestion {
  candidate: MealCandidate;
  score: number;
  matchTags: string[];
  afterEatingSummary: {
    totalCaloriesKcal: number;
    totalProteinG: number;
    totalFatG: number;
    totalCarbG: number;
    totalFiberG: number;
    totalSaltG: number;
    pfcRatioPct: { protein: number | null; fat: number | null; carb: number | null };
    remainingCaloriesAfter: number;
  };
}

/**
 * アレルギー・苦手食材・食事制限に該当するかを判定（最優先フィルター）
 */
export function containsRestrictedIngredient(
  candidate: MealCandidate,
  profile: Pick<UserProfile, "allergies" | "dietaryRestrictions">
): boolean {
  const restrictions = [
    ...profile.allergies,
    ...profile.dietaryRestrictions,
  ]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (restrictions.length === 0) return false;

  const haystack = [
    candidate.menuName,
    ...candidate.allergens,
    ...candidate.productNames,
    ...candidate.ingredients.map((i) => i.name),
  ]
    .join(" ")
    .toLowerCase();

  return restrictions.some((r) => haystack.includes(r));
}

/**
 * 候補メニュー群をプログラム側で再計算・アレルギー除外・条件絞り込み・ランキング
 */
export function rankMealSuggestions(params: {
  candidates: MealCandidate[];
  profile: UserProfile;
  target: NutritionTarget;
  todayTotals: NutrientValues;
  remainingMealsCount: number;
  filters?: AdviceFilterKey[];
}): RankedMealSuggestion[] {
  const {
    candidates,
    profile,
    target,
    todayTotals,
    remainingMealsCount,
    filters = [],
  } = params;

  const curP = todayTotals.protein ?? 0;
  const curF = todayTotals.fat ?? 0;
  const curC = todayTotals.carb ?? 0;
  const curCal = todayTotals.officialCalories ?? todayTotals.pfcCalories ?? 0;
  const curFiber = todayTotals.fiber ?? 0;
  const curSalt = todayTotals.salt ?? 0;

  const status = calculatePfcRemainingStatus({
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
      proteinG: curP,
      fatG: curF,
      carbG: curC,
      officialCaloriesKcal: curCal,
    },
  });

  // 残り食事回数で割った1食あたり目標（カロリー超過時でも極端な絶食にせず、最低300kcal程度の軽食目安を維持）
  const mealsLeft = Math.max(1, remainingMealsCount);
  const idealMealCal =
    status.remainingCaloriesKcal > 0
      ? Math.max(250, status.remainingCaloriesKcal / mealsLeft)
      : 350;
  const idealMealP = Math.max(15, status.protein.remainingG / mealsLeft);
  const idealMealF =
    status.fat.excessG > 0 ? 8 : Math.max(5, status.fat.remainingG / mealsLeft);
  const idealMealC = Math.max(20, status.carb.remainingG / mealsLeft);

  const fatExceeded = status.fat.excessG > 0;
  const proteinShort = status.protein.remainingG > 20;

  const ranked: RankedMealSuggestion[] = [];

  for (const cand of candidates) {
    // 1. アレルギー・医療制限を最優先除外
    if (containsRestrictedIngredient(cand, profile)) continue;

    // 2. UIフィルター適用
    if (filters.includes("under_500") && cand.estimatedCostJpy > 500) continue;
    if (filters.includes("under_1000") && cand.estimatedCostJpy > 1000) continue;
    if (filters.includes("high_protein") && cand.proteinG < 20) continue;
    if (filters.includes("low_fat") && cand.fatG > 12) continue;
    if (filters.includes("low_salt") && cand.saltG > 2.2) continue;
    if (filters.includes("high_fiber") && cand.fiberG < 5) continue;
    if (filters.includes("no_cook") && cand.requiresCooking) continue;
    if (filters.includes("under_10_min") && cand.prepMinutes > 10) continue;
    if (filters.includes("convenience_only") && cand.pattern !== "convenience_store") continue;
    if (filters.includes("dining_out_only") && cand.pattern !== "dining_out") continue;
    if (filters.includes("home_cooking_only") && cand.pattern !== "home_cooking") continue;

    // 3. プログラム側で栄養整合再計算
    const pfcCalcCal =
      cand.proteinG * PFC_KCAL_PER_GRAM.protein +
      cand.fatG * PFC_KCAL_PER_GRAM.fat +
      cand.carbG * PFC_KCAL_PER_GRAM.carb;
    const effectiveCal = cand.caloriesKcal > 0 ? cand.caloriesKcal : pfcCalcCal;

    // スコア計算（100点満点から乖離ペナルティ減点 + ボーナス加点）
    let score = 100;
    const matchTags: string[] = [];

    const calDiffRatio = Math.abs(effectiveCal - idealMealCal) / Math.max(250, idealMealCal);
    score -= Math.min(35, calDiffRatio * 35);

    const pDiffRatio = Math.abs(cand.proteinG - idealMealP) / Math.max(15, idealMealP);
    score -= Math.min(25, pDiffRatio * 22);

    const fDiffRatio = Math.abs(cand.fatG - idealMealF) / Math.max(8, idealMealF);
    score -= Math.min(25, fDiffRatio * (fatExceeded ? 32 : 20));

    const cDiffRatio = Math.abs(cand.carbG - idealMealC) / Math.max(25, idealMealC);
    score -= Math.min(18, cDiffRatio * 15);

    // 脂質超過時は低脂質を強く優先
    if (fatExceeded) {
      if (cand.fatG <= 10) {
        score += 12;
        matchTags.push("脂質超過対策・低脂質");
      } else if (cand.fatG > 18) {
        score -= 18;
      }
    }

    // たんぱく質不足時は高たんぱくを優先
    if (proteinShort && cand.proteinG >= 22) {
      score += 10;
      matchTags.push("たんぱく質補給");
    }

    // 健康設定反映
    if (profile.healthPreferences.reduceSalt && cand.saltG > 2.5) score -= 12;
    if (profile.healthPreferences.reduceSalt && cand.saltG <= 2.0) {
      score += 5;
      matchTags.push("塩分控えめ");
    }
    if (profile.healthPreferences.increaseFiber && cand.fiberG >= 5) {
      score += 6;
      matchTags.push("食物繊維◎");
    }
    if (profile.healthPreferences.reduceSaturatedFat && cand.saturatedFatG > 6) score -= 10;

    // 予算との適合
    if (cand.estimatedCostJpy <= profile.perMealBudgetJpy) {
      score += 5;
      matchTags.push("予算内");
    } else {
      score -= 8;
    }

    // 苦手食材ペナルティ
    const disliked = profile.dislikedFoods.map((d) => d.trim().toLowerCase()).filter(Boolean);
    const textAll = `${cand.menuName} ${cand.ingredients.map((i) => i.name).join(" ")}`.toLowerCase();
    if (disliked.some((d) => textAll.includes(d))) {
      score -= 25;
    }

    // 食べた後の1日合計栄養バランス
    const afterP = curP + cand.proteinG;
    const afterF = curF + cand.fatG;
    const afterC = curC + cand.carbG;
    const afterCal = curCal + effectiveCal;
    const afterSummary = calculateActualPfcSummary({
      proteinG: afterP,
      fatG: afterF,
      carbG: afterC,
      officialCaloriesKcal: afterCal,
    });

    ranked.push({
      candidate: { ...cand, caloriesKcal: Math.round(effectiveCal) },
      score: Math.max(0, Math.min(100, Math.round(score))),
      matchTags,
      afterEatingSummary: {
        totalCaloriesKcal: Math.round(afterCal),
        totalProteinG: Math.round(afterP * 10) / 10,
        totalFatG: Math.round(afterF * 10) / 10,
        totalCarbG: Math.round(afterC * 10) / 10,
        totalFiberG: Math.round((curFiber + cand.fiberG) * 10) / 10,
        totalSaltG: Math.round((curSalt + cand.saltG) * 10) / 10,
        pfcRatioPct: afterSummary.pfcNormalizedRatioPct,
        remainingCaloriesAfter: Math.round(target.targetCaloriesKcal - afterCal),
      },
    });
  }

  return ranked.sort((a, b) => b.score - a.score);
}

export interface PreMealSimulationRow {
  key: string;
  label: string;
  unit: string;
  before: number | null;
  thisMeal: number | null;
  after: number | null;
  target: number | null;
  remaining: number | null;
  isLimit?: boolean;
}

export interface PreMealSimulationResult {
  rows: PreMealSimulationRow[];
  beforePfcRatio: { protein: number | null; fat: number | null; carb: number | null };
  afterPfcRatio: { protein: number | null; fat: number | null; carb: number | null };
  targetPfcRatio: { protein: number; fat: number; carb: number };
  adjustmentTips: string[];
}

/**
 * 食事前シミュレーション：食事前 / 今回の食事 / 食事後 / 目標 / 残り をリアルタイム計算
 */
export function buildPreMealSimulation(params: {
  todayBeforeTotals: NutrientValues;
  draftItems: MealItemRecord[];
  draftCostJpy: number | null;
  todayCostBeforeJpy: number;
  dailyBudgetJpy: number;
  target: NutritionTarget;
}): PreMealSimulationResult {
  const {
    todayBeforeTotals,
    draftItems,
    draftCostJpy,
    todayCostBeforeJpy,
    dailyBudgetJpy,
    target,
  } = params;

  const thisMealTotals = sumNutrients(draftItems.map((i) => i.nutrients));

  const beforeCal = todayBeforeTotals.officialCalories ?? todayBeforeTotals.pfcCalories ?? 0;
  const mealCal = thisMealTotals.officialCalories ?? thisMealTotals.pfcCalories ?? 0;
  const afterCal = beforeCal + mealCal;

  const beforeP = todayBeforeTotals.protein ?? 0;
  const mealP = thisMealTotals.protein ?? 0;
  const afterP = beforeP + mealP;

  const beforeF = todayBeforeTotals.fat ?? 0;
  const mealF = thisMealTotals.fat ?? 0;
  const afterF = beforeF + mealF;

  const beforeC = todayBeforeTotals.carb ?? 0;
  const mealC = thisMealTotals.carb ?? 0;
  const afterC = beforeC + mealC;

  const beforeFiber = todayBeforeTotals.fiber ?? 0;
  const mealFiber = thisMealTotals.fiber ?? 0;
  const afterFiber = beforeFiber + mealFiber;

  const beforeSalt = todayBeforeTotals.salt ?? 0;
  const mealSalt = thisMealTotals.salt ?? 0;
  const afterSalt = beforeSalt + mealSalt;

  const beforeSat = todayBeforeTotals.saturatedFat ?? 0;
  const mealSat = thisMealTotals.saturatedFat ?? 0;
  const afterSat = beforeSat + mealSat;

  const fiberTarget = target.nutrientRules.fiber?.targetValue ?? 20;
  const saltLimit = target.nutrientRules.salt?.targetMax ?? 7.0;
  const satLimit = target.nutrientRules.saturatedFat?.targetMax ?? 15;

  const beforePfc = calculateActualPfcSummary({
    proteinG: beforeP,
    fatG: beforeF,
    carbG: beforeC,
    officialCaloriesKcal: beforeCal,
  });
  const afterPfc = calculateActualPfcSummary({
    proteinG: afterP,
    fatG: afterF,
    carbG: afterC,
    officialCaloriesKcal: afterCal,
  });

  const rows: PreMealSimulationRow[] = [
    {
      key: "calories",
      label: "カロリー",
      unit: "kcal",
      before: beforeCal,
      thisMeal: mealCal,
      after: afterCal,
      target: target.targetCaloriesKcal,
      remaining: target.targetCaloriesKcal - afterCal,
    },
    {
      key: "protein",
      label: "たんぱく質 (P)",
      unit: "g",
      before: beforeP,
      thisMeal: mealP,
      after: afterP,
      target: target.proteinG,
      remaining: target.proteinG - afterP,
    },
    {
      key: "fat",
      label: "脂質 (F)",
      unit: "g",
      before: beforeF,
      thisMeal: mealF,
      after: afterF,
      target: target.fatG,
      remaining: target.fatG - afterF,
    },
    {
      key: "carb",
      label: "炭水化物 (C)",
      unit: "g",
      before: beforeC,
      thisMeal: mealC,
      after: afterC,
      target: target.carbG,
      remaining: target.carbG - afterC,
    },
    {
      key: "fiber",
      label: "食物繊維",
      unit: "g",
      before: beforeFiber,
      thisMeal: mealFiber,
      after: afterFiber,
      target: fiberTarget,
      remaining: fiberTarget - afterFiber,
    },
    {
      key: "salt",
      label: "食塩相当量",
      unit: "g",
      before: beforeSalt,
      thisMeal: mealSalt,
      after: afterSalt,
      target: saltLimit,
      remaining: saltLimit - afterSalt,
      isLimit: true,
    },
    {
      key: "saturatedFat",
      label: "飽和脂肪酸",
      unit: "g",
      before: beforeSat,
      thisMeal: mealSat,
      after: afterSat,
      target: satLimit,
      remaining: satLimit - afterSat,
      isLimit: true,
    },
    {
      key: "cost",
      label: "食費",
      unit: "円",
      before: todayCostBeforeJpy,
      thisMeal: draftCostJpy,
      after: draftCostJpy !== null ? todayCostBeforeJpy + draftCostJpy : null,
      target: Math.round(dailyBudgetJpy),
      remaining:
        draftCostJpy !== null ? Math.round(dailyBudgetJpy - (todayCostBeforeJpy + draftCostJpy)) : null,
      isLimit: true,
    },
  ];

  // 具体的な調整ヒントをプログラム算出
  const adjustmentTips: string[] = [];
  const riceItem = draftItems.find(
    (i) => i.name.includes("白米") || i.name.includes("ご飯") || i.name.includes("ライス")
  );
  if (afterCal > target.targetCaloriesKcal + 80 && riceItem && riceItem.effectiveWeightG > 100) {
    const excessKcal = afterCal - target.targetCaloriesKcal;
    const reduceRiceG = Math.min(
      Math.round(riceItem.effectiveWeightG * 0.4),
      Math.round((excessKcal / 156) * 100)
    );
    if (reduceRiceG >= 20) {
      adjustmentTips.push(
        `ご飯を約${reduceRiceG}g減らすと約${Math.round(
          (reduceRiceG * 156) / 100
        )}kcal・炭水化物約${Math.round((reduceRiceG * 37.1) / 100)}gを調整できます。`
      );
    }
  }
  if (afterF > target.fatG + 5) {
    const oilyItem = draftItems.find(
      (i) =>
        i.name.includes("マヨネーズ") ||
        i.name.includes("ドレッシング") ||
        i.name.includes("唐揚げ") ||
        i.name.includes("油")
    );
    if (oilyItem) {
      adjustmentTips.push(
        `脂質が目標を${(afterF - target.fatG).toFixed(1)}g上回る見込みです。「${oilyItem.name}」を半分またはなしにすると脂質を抑えられます。`
      );
    } else {
      adjustmentTips.push(
        `脂質が目標を${(afterF - target.fatG).toFixed(1)}g上回る見込みです。油を使う副菜やソースの量を控えめに調整してみましょう。`
      );
    }
  }
  if (afterP < target.proteinG * 0.7 && mealP < 20) {
    adjustmentTips.push(
      "たんぱく質がやや少なめです。ゆで卵1個(+6.3g)やサラダチキン・冷奴を追加するとPFCバランスが整います。"
    );
  }
  if (afterSalt > saltLimit) {
    adjustmentTips.push(
      `食塩相当量が上限(${saltLimit}g)を超過する見込みです。汁物を半分残すと約0.8〜1.5g減塩できます。`
    );
  }
  if (adjustmentTips.length === 0) {
    adjustmentTips.push("この食事内容で1日の目標バランスに無理なく収まる見込みです。");
  }

  return {
    rows,
    beforePfcRatio: beforePfc.pfcNormalizedRatioPct,
    afterPfcRatio: afterPfc.pfcNormalizedRatioPct,
    targetPfcRatio: {
      protein: target.proteinRatioPct,
      fat: target.fatRatioPct,
      carb: target.carbRatioPct,
    },
    adjustmentTips,
  };
}

/**
 * 提案メニューのフォールバック/基本候補（実在する一般的構成・プログラム側でフィルタ＆ランキング）
 */
export const BASELINE_MEAL_CANDIDATES: MealCandidate[] = [
  {
    id: "cand-home-chicken-bowl",
    pattern: "home_cooking",
    menuName: "鶏むね肉とブロッコリーの塩麹炒め定食",
    productNames: [],
    ingredients: [
      { name: "鶏むね肉（皮なし）", weightG: 150 },
      { name: "白米（炊飯後）", weightG: 150 },
      { name: "ブロッコリー", weightG: 80 },
      { name: "味噌汁（具入り）", weightG: 150 },
    ],
    allergens: ["鶏肉", "大豆"],
    prepMinutes: 10,
    requiresCooking: true,
    caloriesKcal: 465,
    proteinG: 43.2,
    fatG: 5.2,
    carbG: 61.8,
    fiberG: 6.9,
    saltG: 2.1,
    saturatedFatG: 1.1,
    estimatedCostJpy: 310,
    reason: "高たんぱく・低脂質で食物繊維も確保でき、コストも抑えられる自炊の定番構成です。",
  },
  {
    id: "cand-home-salmon-set",
    pattern: "home_cooking",
    menuName: "焼鮭・納豆・玄米ご飯の和定食",
    productNames: [],
    ingredients: [
      { name: "塩鮭", weightG: 80 },
      { name: "玄米ご飯", weightG: 150 },
      { name: "納豆", weightG: 45 },
      { name: "キャベツ千切り", weightG: 70 },
    ],
    allergens: ["さけ", "大豆"],
    prepMinutes: 10,
    requiresCooking: true,
    caloriesKcal: 458,
    proteinG: 34.6,
    fatG: 10.1,
    carbG: 62.6,
    fiberG: 6.4,
    saltG: 2.0,
    saturatedFatG: 1.9,
    estimatedCostJpy: 345,
    reason: "良質な脂質・ビタミンD・食物繊維をバランスよく補えます。",
  },
  {
    id: "cand-home-tofu-egg-soup",
    pattern: "home_cooking",
    menuName: "豆腐と卵の具だくさん雑炊（軽め）",
    productNames: [],
    ingredients: [
      { name: "木綿豆腐", weightG: 150 },
      { name: "鶏卵", weightG: 50 },
      { name: "白米（炊飯後）", weightG: 100 },
      { name: "キャベツ", weightG: 60 },
    ],
    allergens: ["卵", "大豆"],
    prepMinutes: 8,
    requiresCooking: true,
    caloriesKcal: 345,
    proteinG: 20.0,
    fatG: 12.8,
    carbG: 42.6,
    fiberG: 4.2,
    saltG: 1.6,
    saturatedFatG: 2.6,
    estimatedCostJpy: 180,
    reason: "残りカロリーが少ない夜でも無理なく満足感を得られ、食費も200円以下です。",
  },
  {
    id: "cand-conv-salad-chicken-onigiri",
    pattern: "convenience_store",
    menuName: "サラダチキン（プレーン）＋鮭おにぎり＋カップ味噌汁",
    storeOrChain: "コンビニ各社（セブン-イレブン / ファミリーマート / ローソン等）",
    productNames: ["サラダチキン プレーン", "手巻おにぎり 紅しゃけ", "カップ味噌汁（減塩タイプ）"],
    ingredients: [
      { name: "サラダチキン", weightG: 110 },
      { name: "鮭おにぎり", weightG: 110 },
      { name: "減塩味噌汁", weightG: 160 },
    ],
    allergens: ["鶏肉", "さけ", "大豆"],
    prepMinutes: 2,
    requiresCooking: false,
    caloriesKcal: 345,
    proteinG: 32.5,
    fatG: 4.5,
    carbG: 43.2,
    fiberG: 2.8,
    saltG: 2.6,
    saturatedFatG: 1.1,
    estimatedCostJpy: 520,
    reason: "調理不要で高たんぱく・低脂質を実現。脂質が上限に近い日に特におすすめです。",
  },
  {
    id: "cand-conv-soba-egg",
    pattern: "convenience_store",
    menuName: "ざるそば＋半熟ゆで卵＋カットキャベツ（ノンオイル）",
    storeOrChain: "コンビニ各社",
    productNames: ["ざるそば", "ゆで卵", "千切りキャベツ"],
    ingredients: [
      { name: "そば（ゆで）", weightG: 220 },
      { name: "ゆで卵", weightG: 50 },
      { name: "千切りキャベツ", weightG: 100 },
    ],
    allergens: ["そば", "小麦", "卵", "大豆"],
    prepMinutes: 2,
    requiresCooking: false,
    caloriesKcal: 420,
    proteinG: 21.5,
    fatG: 7.2,
    carbG: 67.5,
    fiberG: 6.2,
    saltG: 2.4,
    saturatedFatG: 1.8,
    estimatedCostJpy: 580,
    reason: "つゆを全部飲まなければ塩分も控えられ、食物繊維と炭水化物をバランスよく補えます。",
  },
  {
    id: "cand-conv-yogurt-banana",
    pattern: "convenience_store",
    menuName: "高たんぱく無糖ヨーグルト＋バナナ（軽食・調整用）",
    storeOrChain: "コンビニ・スーパー",
    productNames: ["ギリシャヨーグルト無糖（例：オイコス無糖等）", "バナナ1本"],
    ingredients: [
      { name: "ギリシャヨーグルト無糖", weightG: 110 },
      { name: "バナナ", weightG: 90 },
    ],
    allergens: ["乳"],
    prepMinutes: 1,
    requiresCooking: false,
    caloriesKcal: 165,
    proteinG: 12.2,
    fatG: 0.4,
    carbG: 25.5,
    fiberG: 1.1,
    saltG: 0.1,
    saturatedFatG: 0.2,
    estimatedCostJpy: 290,
    reason: "脂質ほぼゼロ・塩分極少で、不足しがちなたんぱく質をワンコイン以下で補えます。",
  },
  {
    id: "cand-out-ootoya-fish",
    pattern: "dining_out",
    menuName: "焼き魚定食（さば/ほっけ等・ご飯少なめ・小鉢付き）",
    storeOrChain: "大戸屋 / やよい軒 などの和食定食チェーン",
    productNames: ["しまほっけの炭火焼き定食（ご飯少なめ目安）"],
    ingredients: [
      { name: "焼き魚", weightG: 110 },
      { name: "白米（少なめ）", weightG: 150 },
      { name: "味噌汁・小鉢", weightG: 200 },
    ],
    allergens: ["魚", "大豆", "小麦"],
    prepMinutes: 0,
    requiresCooking: false,
    caloriesKcal: 560,
    proteinG: 36.0,
    fatG: 15.0,
    carbG: 66.0,
    fiberG: 4.5,
    saltG: 3.1,
    saturatedFatG: 3.5,
    estimatedCostJpy: 980,
    reason: "外食でもPFCバランスが崩れにくく、味噌汁を半分残すことで減塩調整もしやすい定番です。",
  },
  {
    id: "cand-out-yoshinoya-light",
    pattern: "dining_out",
    menuName: "牛皿並＋ご飯小盛＋生野菜サラダ（ドレッシング半分）",
    storeOrChain: "吉野家 / 松屋 / すき家 など",
    productNames: ["牛皿（並）", "ご飯（小盛）", "生野菜サラダ"],
    ingredients: [
      { name: "牛皿", weightG: 120 },
      { name: "白米（小盛）", weightG: 140 },
      { name: "生野菜サラダ", weightG: 90 },
    ],
    allergens: ["牛肉", "小麦", "大豆"],
    prepMinutes: 0,
    requiresCooking: false,
    caloriesKcal: 540,
    proteinG: 22.5,
    fatG: 19.5,
    carbG: 66.0,
    fiberG: 3.8,
    saltG: 2.3,
    saturatedFatG: 6.5,
    estimatedCostJpy: 760,
    reason: "牛丼チェーンでもサラダと小盛ご飯を組み合わせることで、1,000円以内でカロリー調整が可能です。",
  },
  {
    id: "cand-out-saizeriya-chicken",
    pattern: "dining_out",
    menuName: "若鶏のグリル（ソース別添）＋わかめサラダ＋スモールライス",
    storeOrChain: "サイゼリヤ / ガスト などのファミレス",
    productNames: ["若鶏のディアボラ風（ソース控えめ）", "わかめのサラダ", "スモールライス"],
    ingredients: [
      { name: "グリルチキン", weightG: 160 },
      { name: "わかめサラダ", weightG: 100 },
      { name: "白米（スモール）", weightG: 130 },
    ],
    allergens: ["鶏肉", "小麦", "大豆"],
    prepMinutes: 0,
    requiresCooking: false,
    caloriesKcal: 640,
    proteinG: 39.0,
    fatG: 21.0,
    carbG: 69.0,
    fiberG: 5.1,
    saltG: 2.5,
    saturatedFatG: 5.8,
    estimatedCostJpy: 950,
    reason: "1,000円以内でたんぱく質を約40g確保でき、わかめサラダで食物繊維も補えます。",
  },
];

export function mapCandidateToMealCategory(
  pattern: MealCandidate["pattern"]
): CostCategory {
  if (pattern === "home_cooking") return "home_cooking";
  if (pattern === "convenience_store") return "convenience_store";
  return "dining_out";
}
