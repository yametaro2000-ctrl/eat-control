// ============================================================================
// PFCバランス計算ロジック（プログラム側計算・内部精度保持）
// エネルギー換算係数: P = 4kcal/g, F = 9kcal/g, C = 4kcal/g
// ============================================================================

import type {
  BiologicalSex,
  FatInputMode,
  HealthPreferences,
  WeightBasisType,
} from "@/types/domain";

export const PFC_KCAL_PER_GRAM = {
  protein: 4,
  fat: 9,
  carb: 4,
} as const;

export const PFC_COLORS = {
  protein: "#2563EB", // ブルー
  fat: "#EA580C",     // オレンジ
  carb: "#16A34A",    // グリーン
} as const;

/**
 * 厚生労働省「日本人の食事摂取基準（2025年版）」エネルギー産生栄養素バランス（DG: 目標量）
 * 18〜49歳基準: P 13〜20%, F 20〜30%, C 50〜65%
 * 50〜64歳基準: P 14〜20%, F 20〜30%, C 50〜65%
 * 65歳以上基準: P 15〜20%, F 20〜30%, C 50〜65%
 */
export function getOfficialPfcRanges(age: number): {
  protein: { min: number; max: number };
  fat: { min: number; max: number };
  carb: { min: number; max: number };
  source: string;
} {
  const proteinMin = age >= 65 ? 15 : age >= 50 ? 14 : 13;
  return {
    protein: { min: proteinMin, max: 20 },
    fat: { min: 20, max: 30 },
    carb: { min: 50, max: 65 },
    source: "厚生労働省「日本人の食事摂取基準（2025年版）」エネルギー産生栄養素バランス（目標量）",
  };
}

export interface PfcTargetResult {
  targetCaloriesKcal: number;
  proteinRatioPct: number;
  fatRatioPct: number;
  carbRatioPct: number;
  /** 内部計算用：丸めない実数値 */
  proteinG: number;
  fatG: number;
  carbG: number;
  warnings: string[];
  isValid: boolean;
  basisDescription: string;
}

/**
 * 画面表示用：小数点以下1桁でフォーマット（内部計算では使用しない）
 */
export function formatOneDecimal(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  return (Math.round(value * 10) / 10).toFixed(1);
}

/**
 * 比率指定モードによるPFC目標計算
 * 比率は %（例: 25 = 25% → 0.25）で渡す
 */
export function calculatePfcFromRatios(params: {
  targetCaloriesKcal: number;
  proteinRatioPct: number;
  fatRatioPct: number;
  carbRatioPct: number;
  age?: number;
}): PfcTargetResult {
  const { targetCaloriesKcal, proteinRatioPct, fatRatioPct, carbRatioPct, age = 30 } = params;
  const warnings: string[] = [];
  const ratioSum = proteinRatioPct + fatRatioPct + carbRatioPct;

  if (targetCaloriesKcal <= 0) {
    return {
      targetCaloriesKcal,
      proteinRatioPct,
      fatRatioPct,
      carbRatioPct,
      proteinG: 0,
      fatG: 0,
      carbG: 0,
      warnings: ["目標摂取カロリーは0より大きい値を指定してください。"],
      isValid: false,
      basisDescription: "比率指定モード",
    };
  }

  if (Math.abs(ratioSum - 100) > 0.01) {
    warnings.push(`PFC比率の合計が100%になっていません（現在 ${formatOneDecimal(ratioSum)}%）。`);
  }

  const pRatio = proteinRatioPct / 100;
  const fRatio = fatRatioPct / 100;
  const cRatio = carbRatioPct / 100;

  // 内部計算では丸めない
  const proteinG = (targetCaloriesKcal * pRatio) / PFC_KCAL_PER_GRAM.protein;
  const fatG = (targetCaloriesKcal * fRatio) / PFC_KCAL_PER_GRAM.fat;
  const carbG = (targetCaloriesKcal * cRatio) / PFC_KCAL_PER_GRAM.carb;

  const official = getOfficialPfcRanges(age);
  if (proteinRatioPct < official.protein.min || proteinRatioPct > official.protein.max) {
    warnings.push(
      `たんぱく質比率(${formatOneDecimal(proteinRatioPct)}%)は公的目標範囲(${official.protein.min}〜${official.protein.max}%)の範囲外です。`
    );
  }
  if (fatRatioPct < official.fat.min || fatRatioPct > official.fat.max) {
    warnings.push(
      `脂質比率(${formatOneDecimal(fatRatioPct)}%)は公的目標範囲(${official.fat.min}〜${official.fat.max}%)の範囲外です。`
    );
  }
  if (carbRatioPct < official.carb.min || carbRatioPct > official.carb.max) {
    warnings.push(
      `炭水化物比率(${formatOneDecimal(carbRatioPct)}%)は公的目標範囲(${official.carb.min}〜${official.carb.max}%)の範囲外です。`
    );
  }

  const isValid =
    Math.abs(ratioSum - 100) <= 0.01 &&
    proteinRatioPct >= 5 &&
    fatRatioPct >= 10 &&
    carbRatioPct >= 10;

  if (fatRatioPct < 10) {
    warnings.push("脂質が極端に低く、脂溶性ビタミンやホルモン合成に支障をきたす恐れがあります。");
  }
  if (carbRatioPct < 10) {
    warnings.push("炭水化物が極端に低い配分です。継続性や健康面にご注意ください。");
  }

  return {
    targetCaloriesKcal,
    proteinRatioPct,
    fatRatioPct,
    carbRatioPct,
    proteinG,
    fatG,
    carbG,
    warnings,
    isValid,
    basisDescription: `比率指定モード（P:${proteinRatioPct}% / F:${fatRatioPct}% / C:${carbRatioPct}%）`,
  };
}

/**
 * 体重基準モードによるPFC目標計算
 * 炭水化物目標(g) = (目標カロリー - P目標g×4 - F目標g×9) ÷ 4
 */
export function calculatePfcFromWeightBasis(params: {
  targetCaloriesKcal: number;
  currentWeightKg: number;
  targetWeightKg: number;
  heightCm: number;
  weightBasisType: WeightBasisType;
  proteinGPerKg: number;
  fatInputMode: FatInputMode;
  fatValue: number; // ratio(%) or grams(g)
  age?: number;
}): PfcTargetResult {
  const {
    targetCaloriesKcal,
    currentWeightKg,
    targetWeightKg,
    heightCm,
    weightBasisType,
    proteinGPerKg,
    fatInputMode,
    fatValue,
    age = 30,
  } = params;

  const warnings: string[] = [];
  const heightM = heightCm / 100;
  const referenceWeightKg = heightM > 0 ? 22 * heightM * heightM : currentWeightKg;

  const selectedWeightKg =
    weightBasisType === "current"
      ? currentWeightKg
      : weightBasisType === "target"
      ? targetWeightKg
      : referenceWeightKg;

  const proteinG = selectedWeightKg * proteinGPerKg;
  const fatG =
    fatInputMode === "ratio"
      ? (targetCaloriesKcal * (fatValue / 100)) / PFC_KCAL_PER_GRAM.fat
      : fatValue;

  const remainingForCarbKcal =
    targetCaloriesKcal - proteinG * PFC_KCAL_PER_GRAM.protein - fatG * PFC_KCAL_PER_GRAM.fat;
  const carbG = remainingForCarbKcal / PFC_KCAL_PER_GRAM.carb;

  const proteinRatioPct =
    targetCaloriesKcal > 0 ? ((proteinG * PFC_KCAL_PER_GRAM.protein) / targetCaloriesKcal) * 100 : 0;
  const fatRatioPct =
    targetCaloriesKcal > 0 ? ((fatG * PFC_KCAL_PER_GRAM.fat) / targetCaloriesKcal) * 100 : 0;
  const carbRatioPct =
    targetCaloriesKcal > 0 ? ((carbG * PFC_KCAL_PER_GRAM.carb) / targetCaloriesKcal) * 100 : 0;

  let isValid = true;
  if (carbG < 0) {
    isValid = false;
    warnings.push(
      "たんぱく質と脂質の合計エネルギーが目標摂取カロリーを超過しており、炭水化物が負の値になります。係数または脂質設定を見直してください。"
    );
  } else if (carbRatioPct < 20) {
    warnings.push(
      `炭水化物比率が${formatOneDecimal(carbRatioPct)}%と低く、栄養バランスが大きく偏っています。`
    );
  }

  if (fatG < 20 || fatRatioPct < 15) {
    warnings.push(
      `脂質が${formatOneDecimal(fatG)}g（${formatOneDecimal(fatRatioPct)}%）と低すぎます。必須脂肪酸確保のため20%前後以上を目安にしてください。`
    );
  }
  if (proteinGPerKg > 2.5) {
    warnings.push(
      "体重1kgあたり2.5gを超える高たんぱく設定です。腎機能に懸念がある場合は医師にご相談ください。"
    );
  }

  const official = getOfficialPfcRanges(age);
  if (proteinRatioPct > official.protein.max) {
    warnings.push(
      `たんぱく質比率(${formatOneDecimal(proteinRatioPct)}%)は日本人の食事摂取基準の上限目安(${official.protein.max}%)を上回っています（減量時の筋肉維持目的では一時的に採用されることもあります）。`
    );
  }

  const basisLabel =
    weightBasisType === "current"
      ? `現在体重(${formatOneDecimal(selectedWeightKg)}kg)`
      : weightBasisType === "target"
      ? `目標体重(${formatOneDecimal(selectedWeightKg)}kg)`
      : `基準体重BMI22(${formatOneDecimal(selectedWeightKg)}kg)`;

  return {
    targetCaloriesKcal,
    proteinRatioPct,
    fatRatioPct,
    carbRatioPct,
    proteinG,
    fatG,
    carbG,
    warnings,
    isValid,
    basisDescription: `体重基準モード（${basisLabel} × ${proteinGPerKg}g/kg）`,
  };
}

/**
 * 自動設定モード：年齢・性別・体格・運動・健康設定・減量目的に基づく根拠あるPFC提案
 */
export function calculateAutoPfcTarget(params: {
  targetCaloriesKcal: number;
  age: number;
  biologicalSex: BiologicalSex;
  currentWeightKg: number;
  targetWeightKg: number;
  exerciseDaysPerWeek: number;
  healthPreferences: HealthPreferences;
}): PfcTargetResult {
  const {
    targetCaloriesKcal,
    age,
    currentWeightKg,
    targetWeightKg,
    exerciseDaysPerWeek,
    healthPreferences,
  } = params;

  const isDieting = targetWeightKg < currentWeightKg - 0.5;
  const official = getOfficialPfcRanges(age);

  // 基準比率（日本人の食事摂取基準2025の範囲内を基本に微調整）
  let proteinRatioPct = age >= 65 ? 18 : 18;
  let fatRatioPct = 25;

  if (healthPreferences.maintainMuscle || exerciseDaysPerWeek >= 3) {
    proteinRatioPct = 20;
  } else if (isDieting) {
    proteinRatioPct = 20;
  }

  if (healthPreferences.reduceFat || healthPreferences.reduceSaturatedFat) {
    fatRatioPct = 22;
  }

  // 減量かつ筋肉維持かつ運動ありの場合は公的基準上限付近（20%）を維持しつつ低脂質へ
  if (isDieting && healthPreferences.maintainMuscle) {
    proteinRatioPct = 20;
    fatRatioPct = Math.min(fatRatioPct, 24);
  }

  const carbRatioPct = 100 - proteinRatioPct - fatRatioPct;
  const result = calculatePfcFromRatios({
    targetCaloriesKcal,
    proteinRatioPct,
    fatRatioPct,
    carbRatioPct,
    age,
  });

  return {
    ...result,
    basisDescription: `自動設定（${official.source}準拠：P ${proteinRatioPct}% / F ${fatRatioPct}% / C ${carbRatioPct}%）`,
  };
}

export interface ActualPfcSummary {
  /** PFC換算カロリー = P×4 + F×9 + C×4 */
  pfcCaloriesKcal: number;
  /** 公式表示カロリー優先の総摂取カロリー */
  totalOfficialCaloriesKcal: number;
  /** 公式カロリーとPFC換算カロリーの差分（食物繊維・アルコール・端数等） */
  calorieDiscrepancyKcal: number;
  proteinKcal: number;
  fatKcal: number;
  carbKcal: number;
  /** PFC内で正規化した構成比（摂取すべて0の場合は null = 未算出） */
  pfcNormalizedRatioPct: {
    protein: number | null;
    fat: number | null;
    carb: number | null;
  };
  /** 公的基準比較用の総エネルギー比率（公式総摂取カロリーに対する比率） */
  totalEnergyRatioPct: {
    protein: number | null;
    fat: number | null;
    carb: number | null;
  };
}

/**
 * 実際のPFC摂取量から換算カロリー・構成比・総エネルギー比率を算出
 */
export function calculateActualPfcSummary(params: {
  proteinG: number;
  fatG: number;
  carbG: number;
  officialCaloriesKcal?: number | null;
}): ActualPfcSummary {
  const p = Math.max(0, params.proteinG);
  const f = Math.max(0, params.fatG);
  const c = Math.max(0, params.carbG);

  const proteinKcal = p * PFC_KCAL_PER_GRAM.protein;
  const fatKcal = f * PFC_KCAL_PER_GRAM.fat;
  const carbKcal = c * PFC_KCAL_PER_GRAM.carb;
  const pfcCaloriesKcal = proteinKcal + fatKcal + carbKcal;

  const totalOfficialCaloriesKcal =
    params.officialCaloriesKcal !== null && params.officialCaloriesKcal !== undefined
      ? params.officialCaloriesKcal
      : pfcCaloriesKcal;

  const calorieDiscrepancyKcal = totalOfficialCaloriesKcal - pfcCaloriesKcal;

  // 摂取量がすべて0の場合は比率を未算出（null）とする
  if (pfcCaloriesKcal <= 0) {
    return {
      pfcCaloriesKcal: 0,
      totalOfficialCaloriesKcal,
      calorieDiscrepancyKcal,
      proteinKcal: 0,
      fatKcal: 0,
      carbKcal: 0,
      pfcNormalizedRatioPct: { protein: null, fat: null, carb: null },
      totalEnergyRatioPct: { protein: null, fat: null, carb: null },
    };
  }

  const pfcNormalizedRatioPct = {
    protein: (proteinKcal / pfcCaloriesKcal) * 100,
    fat: (fatKcal / pfcCaloriesKcal) * 100,
    carb: (carbKcal / pfcCaloriesKcal) * 100,
  };

  const totalEnergyRatioPct =
    totalOfficialCaloriesKcal > 0
      ? {
          protein: (proteinKcal / totalOfficialCaloriesKcal) * 100,
          fat: (fatKcal / totalOfficialCaloriesKcal) * 100,
          carb: (carbKcal / totalOfficialCaloriesKcal) * 100,
        }
      : { protein: null, fat: null, carb: null };

  return {
    pfcCaloriesKcal,
    totalOfficialCaloriesKcal,
    calorieDiscrepancyKcal,
    proteinKcal,
    fatKcal,
    carbKcal,
    pfcNormalizedRatioPct,
    totalEnergyRatioPct,
  };
}

export interface PfcRemainingStatus {
  targetCaloriesKcal: number;
  actualCaloriesKcal: number;
  remainingCaloriesKcal: number;
  excessCaloriesKcal: number;
  calorieAchievementPct: number;

  pfcSummary: ActualPfcSummary;
  protein: PfcSingleRemaining;
  fat: PfcSingleRemaining;
  carb: PfcSingleRemaining;
}

export interface PfcSingleRemaining {
  targetG: number;
  actualG: number;
  remainingG: number;
  excessG: number;
  actualKcal: number;
  achievementPct: number;
  targetRatioPct: number;
  actualRatioPct: number | null;
  ratioDiffPoints: number | null;
}

/**
 * 目標PFCと実摂取量から、残りカロリー・残りPFC・超過量・達成率・比率差（ポイント）を算出
 */
export function calculatePfcRemainingStatus(params: {
  target: {
    targetCaloriesKcal: number;
    proteinG: number;
    fatG: number;
    carbG: number;
    proteinRatioPct: number;
    fatRatioPct: number;
    carbRatioPct: number;
  };
  actual: {
    proteinG: number;
    fatG: number;
    carbG: number;
    officialCaloriesKcal?: number | null;
  };
}): PfcRemainingStatus {
  const { target, actual } = params;
  const pfcSummary = calculateActualPfcSummary(actual);

  // 総摂取カロリーの集計は公式値を優先（未指定時はPFC換算値）
  const actualCaloriesKcal = pfcSummary.totalOfficialCaloriesKcal;
  const diffCal = target.targetCaloriesKcal - actualCaloriesKcal;
  const remainingCaloriesKcal = Math.max(0, diffCal);
  const excessCaloriesKcal = Math.max(0, -diffCal);
  const calorieAchievementPct =
    target.targetCaloriesKcal > 0
      ? (actualCaloriesKcal / target.targetCaloriesKcal) * 100
      : 0;

  const buildItem = (
    targetG: number,
    actualG: number,
    actualKcal: number,
    targetRatioPct: number,
    actualRatioPct: number | null
  ): PfcSingleRemaining => {
    const diff = targetG - actualG;
    return {
      targetG,
      actualG,
      remainingG: Math.max(0, diff),
      excessG: Math.max(0, -diff),
      actualKcal,
      achievementPct: targetG > 0 ? (actualG / targetG) * 100 : 0,
      targetRatioPct,
      actualRatioPct,
      ratioDiffPoints: actualRatioPct !== null ? actualRatioPct - targetRatioPct : null,
    };
  };

  return {
    targetCaloriesKcal: target.targetCaloriesKcal,
    actualCaloriesKcal,
    remainingCaloriesKcal,
    excessCaloriesKcal,
    calorieAchievementPct,
    pfcSummary,
    protein: buildItem(
      target.proteinG,
      actual.proteinG,
      pfcSummary.proteinKcal,
      target.proteinRatioPct,
      pfcSummary.pfcNormalizedRatioPct.protein
    ),
    fat: buildItem(
      target.fatG,
      actual.fatG,
      pfcSummary.fatKcal,
      target.fatRatioPct,
      pfcSummary.pfcNormalizedRatioPct.fat
    ),
    carb: buildItem(
      target.carbG,
      actual.carbG,
      pfcSummary.carbKcal,
      target.carbRatioPct,
      pfcSummary.pfcNormalizedRatioPct.carb
    ),
  };
}
