// ============================================================================
// ダイエットシミュレーション＆安全性判定ロジック
// 基礎代謝: Mifflin-St Jeor式 (1990)
// 体脂肪1kgあたりのエネルギー換算: 7,000 kcal
// ============================================================================

import type { BiologicalSex, WorkActivityLevel } from "@/types/domain";
import { addDays, addMonths, diffDays, toTokyoDateString } from "./date-utils";

export const KCAL_PER_KG_BODY_FAT = 7000;

export const BMR_FORMULA_REFERENCE = {
  name: "Mifflin-St Jeor式（1990年）",
  maleFormula: "10 × 体重(kg) + 6.25 × 身長(cm) - 5 × 年齢(歳) + 5",
  femaleFormula: "10 × 体重(kg) + 6.25 × 身長(cm) - 5 × 年齢(歳) - 161",
  otherFormula: "男女式の平均値: 10 × 体重(kg) + 6.25 × 身長(cm) - 5 × 年齢(歳) - 78",
  targetPopulation: "成人（18歳以上）の健康な一般人における安静時代謝量の推定",
  citation:
    "Mifflin MD, St Jeor ST, et al. A new predictive equation for resting energy expenditure in healthy individuals. Am J Clin Nutr. 1990;51(2):241-247.",
};

export const SAFETY_REFERENCES = [
  "厚生労働省「日本人の食事摂取基準（2025年版）」身体活動レベル・推定エネルギー必要量",
  "厚生労働省「e-ヘルスネット」肥満と健康（BMI 18.5未満を低体重と定義）",
  "国立健康・栄養研究所 / CDC・ACSMガイドライン（安全で持続的な減量ペースの目安：週0.5〜1.0kg以内、または現在体重の週0.5〜1.0%以内）",
];

export interface ActivityFactorDetail {
  factor: number;
  levelLabel: string;
  description: string;
  includesBaselineExercise: boolean;
  citation: string;
}

/**
 * 仕事形態・平均歩数・習慣的運動から活動係数を決定
 * ※通常の活動係数に含まれる運動を追加消費として二重計上しないように管理する
 */
export function resolveActivityFactor(params: {
  workActivityLevel: WorkActivityLevel;
  averageDailySteps: number;
  exerciseDaysPerWeek: number;
  exerciseMinutesPerSession: number;
}): ActivityFactorDetail {
  const { workActivityLevel, averageDailySteps, exerciseDaysPerWeek, exerciseMinutesPerSession } =
    params;

  const weeklyExerciseMinutes = exerciseDaysPerWeek * exerciseMinutesPerSession;

  if (workActivityLevel === "active" || averageDailySteps >= 12000 || weeklyExerciseMinutes >= 300) {
    return {
      factor: 1.75,
      levelLabel: "高い（活動係数 1.75）",
      description: "身体活動の多い仕事、または活発な運動習慣（週300分以上等）を含む水準",
      includesBaselineExercise: weeklyExerciseMinutes > 0,
      citation: "厚生労働省「日本人の食事摂取基準（2025年版）」身体活動レベルⅢ（高い：1.75）相当",
    };
  }

  if (
    workActivityLevel === "standing" ||
    averageDailySteps >= 7500 ||
    weeklyExerciseMinutes >= 120
  ) {
    return {
      factor: 1.55,
      levelLabel: "ふつう（活動係数 1.55）",
      description: "立ち仕事中心、または通勤・買い物・週2〜3回程度の運動を含む標準的水準",
      includesBaselineExercise: weeklyExerciseMinutes > 0,
      citation: "厚生労働省「日本人の食事摂取基準（2025年版）」身体活動レベルⅡ（ふつう：1.50〜1.75）相当",
    };
  }

  return {
    factor: 1.35,
    levelLabel: "低い（活動係数 1.35）",
    description: "デスクワーク中心で座位が大部分を占める生活水準",
    includesBaselineExercise: weeklyExerciseMinutes > 0,
    citation: "厚生労働省「日本人の食事摂取基準（2025年版）」身体活動レベルⅠ（低い：1.35〜1.50）相当",
  };
}

/**
 * BMI算出
 */
export function calculateBmi(weightKg: number, heightCm: number): number {
  const heightM = heightCm / 100;
  if (heightM <= 0) return 0;
  return weightKg / (heightM * heightM);
}

/**
 * Mifflin-St Jeor式による基礎代謝量（BMR）推定
 */
export function calculateBmrMifflinStJeor(params: {
  weightKg: number;
  heightCm: number;
  age: number;
  biologicalSex: BiologicalSex;
}): number {
  const { weightKg, heightCm, age, biologicalSex } = params;
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  if (biologicalSex === "male") return base + 5;
  if (biologicalSex === "female") return base - 161;
  return base - 78;
}

export interface DietSimulationInput {
  age: number;
  biologicalSex: BiologicalSex;
  heightCm: number;
  currentWeightKg: number;
  targetWeightKg: number;
  startDate?: string; // YYYY-MM-DD
  targetDate: string; // YYYY-MM-DD
  workActivityLevel: WorkActivityLevel;
  averageDailySteps: number;
  exerciseDaysPerWeek: number;
  exerciseMinutesPerSession: number;
  /** 通常の活動係数に含まれない「これから新規に追加する」1日あたり運動消費(kcal) */
  additionalExerciseKcalPerDay?: number;
  isPregnantOrNursing?: boolean;
  isUnderMedicalTreatment?: boolean;
}

export interface DietSimulationResult {
  bmi: number;
  targetBmi: number;
  bmrKcal: number;
  activityDetail: ActivityFactorDetail;
  tdeeKcal: number;
  maintenanceCaloriesKcal: number;

  startDate: string;
  targetDate: string;
  totalDays: number;
  weightLossKg: number; // 正の値=減量、負の値=増量
  totalEnergyDeficitKcal: number;
  dailyEnergyDeficitKcal: number;
  additionalExerciseKcalPerDay: number;
  dietAdjustmentDeficitKcal: number;
  targetDailyCaloriesKcal: number;

  weeklyWeightLossKg: number;
  monthlyWeightLossKg: number;

  feasibilityLevel: "comfortable" | "moderate" | "challenging" | "unsafe";
  feasibilityLabel: string;
  burdenLabel: string;

  safetyStatus: "safe" | "caution" | "blocked";
  canSaveAsRecommendedGoal: boolean;
  autoProposalStopped: boolean;
  safetyWarnings: string[];
  alternativeSuggestions: string[];
  weightProjection: Array<{ date: string; dayOffset: number; projectedWeightKg: number }>;
}

/**
 * ダイエットシミュレーション計算と安全性評価
 */
export function runDietSimulation(input: DietSimulationInput): DietSimulationResult {
  const startDate = input.startDate ?? toTokyoDateString();
  const rawDays = diffDays(startDate, input.targetDate);
  const totalDays = Math.max(1, rawDays);

  const bmi = calculateBmi(input.currentWeightKg, input.heightCm);
  const targetBmi = calculateBmi(input.targetWeightKg, input.heightCm);
  const bmrKcal = calculateBmrMifflinStJeor({
    weightKg: input.currentWeightKg,
    heightCm: input.heightCm,
    age: input.age,
    biologicalSex: input.biologicalSex,
  });

  const activityDetail = resolveActivityFactor({
    workActivityLevel: input.workActivityLevel,
    averageDailySteps: input.averageDailySteps,
    exerciseDaysPerWeek: input.exerciseDaysPerWeek,
    exerciseMinutesPerSession: input.exerciseMinutesPerSession,
  });

  const tdeeKcal = bmrKcal * activityDetail.factor;
  const maintenanceCaloriesKcal = tdeeKcal;

  const weightLossKg = input.currentWeightKg - input.targetWeightKg;
  const totalEnergyDeficitKcal = weightLossKg * KCAL_PER_KG_BODY_FAT;
  const dailyEnergyDeficitKcal = totalEnergyDeficitKcal / totalDays;

  // 新規追加運動のみを加算（既存の習慣的運動はTDEEの活動係数に含まれているため二重計上しない）
  const additionalExerciseKcalPerDay = Math.max(0, input.additionalExerciseKcalPerDay ?? 0);
  const dietAdjustmentDeficitKcal = dailyEnergyDeficitKcal - additionalExerciseKcalPerDay;
  const targetDailyCaloriesKcal = maintenanceCaloriesKcal - dietAdjustmentDeficitKcal;

  const weeklyWeightLossKg = (weightLossKg / totalDays) * 7;
  const monthlyWeightLossKg = (weightLossKg / totalDays) * 30;

  // 安全性チェック
  const safetyWarnings: string[] = [];
  const alternativeSuggestions: string[] = [];
  let autoProposalStopped = false;
  let safetyStatus: "safe" | "caution" | "blocked" = "safe";

  const isDieting = weightLossKg > 0.1;

  // 1. 一般的な減量計算が不適なケース（自動提案停止）
  if (input.age < 18) {
    autoProposalStopped = true;
    safetyStatus = "blocked";
    safetyWarnings.push(
      "18歳未満（成長期）のため、自動的な減量カロリー提案を停止しています。保護者や医師・管理栄養士へご相談ください。"
    );
  }
  if (input.isPregnantOrNursing) {
    autoProposalStopped = true;
    safetyStatus = "blocked";
    safetyWarnings.push(
      "妊娠中・授乳中は母子の栄養確保が最優先のため、自動減量提案を停止しています。かかりつけ産婦人科医の指示に従ってください。"
    );
  }
  if (bmi < 18.5 && isDieting) {
    autoProposalStopped = true;
    safetyStatus = "blocked";
    safetyWarnings.push(
      `現在のBMIが${bmi.toFixed(1)}（18.5未満・低体重）のため、減量計画の自動提案を停止しています。健康維持を優先してください。`
    );
  }
  if (targetBmi < 18.5 && isDieting) {
    safetyStatus = "blocked";
    safetyWarnings.push(
      `目標体重のBMIが${targetBmi.toFixed(1)}となり、低体重（BMI 18.5未満）に該当します。目標体重をBMI 18.5以上（${(
        18.5 *
        Math.pow(input.heightCm / 100, 2)
      ).toFixed(1)}kg以上）に見直してください。`
    );
  }
  if (input.isUnderMedicalTreatment) {
    safetyWarnings.push(
      "治療中のため、本シミュレーションよりも主治医・管理栄養士の栄養指示を必ず優先してください（本アプリは医学的診断を行いません）。"
    );
    if (safetyStatus === "safe") safetyStatus = "caution";
  }

  // 2. 極端な摂取制限・過度な減量ペース判定
  const minSafeCalories =
    input.biologicalSex === "female"
      ? Math.max(1200, bmrKcal * 0.95)
      : Math.max(1400, bmrKcal * 0.95);
  const maxRecommendedWeeklyLossKg = Math.min(1.0, input.currentWeightKg * 0.01);

  if (isDieting && targetDailyCaloriesKcal < minSafeCalories) {
    safetyStatus = "blocked";
    safetyWarnings.push(
      `1日の目標摂取カロリー（${Math.round(targetDailyCaloriesKcal)}kcal）が安全下限目安（${Math.round(
        minSafeCalories
      )}kcal：基礎代謝付近）を下回っています。極端な摂取制限は推奨目標として保存できません。`
    );
  }

  if (isDieting && weeklyWeightLossKg > maxRecommendedWeeklyLossKg) {
    if (weeklyWeightLossKg > Math.max(1.2, input.currentWeightKg * 0.015)) {
      safetyStatus = "blocked";
      safetyWarnings.push(
        `週あたり${weeklyWeightLossKg.toFixed(2)}kgの減量ペースは過度です（安全目安：週${maxRecommendedWeeklyLossKg.toFixed(
          2
        )}kg以内）。筋肉量低下やリバウンドのリスクが高くなります。`
      );
    } else if (safetyStatus !== "blocked") {
      safetyStatus = "caution";
      safetyWarnings.push(
        `週あたり${weeklyWeightLossKg.toFixed(2)}kgの減量ペースはやや急ぎめです（推奨目安：週${maxRecommendedWeeklyLossKg.toFixed(
          2
        )}kg以内）。`
      );
    }
  }

  if (isDieting && dailyEnergyDeficitKcal > 1000) {
    safetyStatus = "blocked";
    safetyWarnings.push(
      `1日あたりのエネルギー赤字が${Math.round(dailyEnergyDeficitKcal)}kcalと大きすぎます（推奨：500〜750kcal以内）。`
    );
  } else if (isDieting && dailyEnergyDeficitKcal > 700 && safetyStatus === "safe") {
    safetyStatus = "caution";
    safetyWarnings.push(
      `1日あたりのエネルギー赤字が${Math.round(dailyEnergyDeficitKcal)}kcalです。空腹感や疲労が強い場合は期間を延ばすことを検討してください。`
    );
  }

  // 代替案の自動提案
  if (safetyStatus !== "safe" && isDieting && !autoProposalStopped) {
    const safeDailyDeficit = Math.min(500, Math.max(250, maintenanceCaloriesKcal - minSafeCalories));
    const recommendedDays = Math.ceil(totalEnergyDeficitKcal / safeDailyDeficit);
    const recommendedDate = addDays(startDate, recommendedDays);
    alternativeSuggestions.push(
      `減量期間を約${recommendedDays}日間（目標達成予定日: ${recommendedDate}）に延ばすと、1日約${Math.round(
        maintenanceCaloriesKcal - safeDailyDeficit
      )}kcalで無理なく継続できます。`
    );
    if (additionalExerciseKcalPerDay < 150) {
      alternativeSuggestions.push(
        "ウォーキング30分（約100〜150kcal）など新規の運動を組み合わせると、食事制限の負担を軽減できます。"
      );
    }
  }

  // 実現可能性・負担度
  let feasibilityLevel: DietSimulationResult["feasibilityLevel"] = "comfortable";
  let feasibilityLabel = "無理なく継続しやすい計画";
  let burdenLabel = "負担：小";

  if (safetyStatus === "blocked") {
    feasibilityLevel = "unsafe";
    feasibilityLabel = "非推奨（安全基準を超過）";
    burdenLabel = "負担：極めて大（保存不可）";
  } else if (dailyEnergyDeficitKcal > 600 || weeklyWeightLossKg > 0.75) {
    feasibilityLevel = "challenging";
    feasibilityLabel = "やや負担が大きい計画";
    burdenLabel = "負担：大";
  } else if (dailyEnergyDeficitKcal > 350 || weeklyWeightLossKg > 0.45) {
    feasibilityLevel = "moderate";
    feasibilityLabel = "標準的で現実的な計画";
    burdenLabel = "負担：中";
  }

  // 体重推移予測ポイント（最大24ポイント）
  const steps = Math.min(24, Math.max(4, Math.ceil(totalDays / 7)));
  const weightProjection: DietSimulationResult["weightProjection"] = [];
  for (let i = 0; i <= steps; i++) {
    const dayOffset = Math.round((totalDays * i) / steps);
    const projectedWeightKg =
      input.currentWeightKg - (weightLossKg * dayOffset) / totalDays;
    weightProjection.push({
      date: addDays(startDate, dayOffset),
      dayOffset,
      projectedWeightKg: Math.round(projectedWeightKg * 100) / 100,
    });
  }

  return {
    bmi,
    targetBmi,
    bmrKcal,
    activityDetail,
    tdeeKcal,
    maintenanceCaloriesKcal,
    startDate,
    targetDate: input.targetDate,
    totalDays,
    weightLossKg,
    totalEnergyDeficitKcal,
    dailyEnergyDeficitKcal,
    additionalExerciseKcalPerDay,
    dietAdjustmentDeficitKcal,
    targetDailyCaloriesKcal,
    weeklyWeightLossKg,
    monthlyWeightLossKg,
    feasibilityLevel,
    feasibilityLabel,
    burdenLabel,
    safetyStatus,
    canSaveAsRecommendedGoal: safetyStatus !== "blocked" && !autoProposalStopped,
    autoProposalStopped,
    safetyWarnings,
    alternativeSuggestions,
    weightProjection,
  };
}

export interface PeriodComparisonItem {
  label: string;
  months: number | null;
  targetDate: string;
  simulation: DietSimulationResult;
}

/**
 * 同一目標体重に対して複数期間（1/2/3/4/6/12ヶ月＋任意期間）を比較
 */
export function compareDietPeriods(
  baseInput: Omit<DietSimulationInput, "targetDate">,
  customTargetDate?: string
): PeriodComparisonItem[] {
  const startDate = baseInput.startDate ?? toTokyoDateString();
  const presetMonths = [1, 2, 3, 4, 6, 12];

  const items: PeriodComparisonItem[] = presetMonths.map((months) => {
    const targetDate = addMonths(startDate, months);
    return {
      label: `${months}ヶ月`,
      months,
      targetDate,
      simulation: runDietSimulation({ ...baseInput, startDate, targetDate }),
    };
  });

  if (customTargetDate && diffDays(startDate, customTargetDate) >= 7) {
    items.push({
      label: "指定期間",
      months: null,
      targetDate: customTargetDate,
      simulation: runDietSimulation({
        ...baseInput,
        startDate,
        targetDate: customTargetDate,
      }),
    });
  }

  return items;
}
