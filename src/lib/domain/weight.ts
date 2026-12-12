// ============================================================================
// 体重管理・7日間移動平均・実績ベース目標見直し提案ロジック
// ============================================================================

import type { DietGoal, MealRecord, WeightRecord } from "@/types/domain";
import { addDays, diffDays } from "./date-utils";
import { KCAL_PER_KG_BODY_FAT } from "./diet-simulation";

export interface WeightSeriesPoint {
  date: string;
  weightKg: number;
  movingAvg7dKg: number;
  plannedWeightKg: number | null;
  targetWeightKg: number;
  bodyFatPct: number | null;
}

export interface WeightTrendAnalysis {
  latestWeightKg: number | null;
  latestMovingAvgKg: number | null;
  diffFromTargetKg: number | null;
  weeklyPaceKg: number | null; // 負の値 = 減少ペース
  predictedGoalDate: string | null;
  evaluationMessage: string;
  /** 十分な実績蓄積時の目標見直し提案（自動変更は決して行わず承認を待つ） */
  recalibrationProposal: {
    shouldPropose: boolean;
    estimatedActualTdeeKcal: number | null;
    plannedTdeeKcal: number;
    discrepancyKcal: number | null;
    suggestedTargetCaloriesKcal: number | null;
    reason: string;
  } | null;
  series: WeightSeriesPoint[];
}

/**
 * 体重推移の7日間移動平均・ペース予測・目標見直し提案を算出
 */
export function analyzeWeightTrend(params: {
  records: WeightRecord[];
  activeGoal: DietGoal | null;
  targetWeightKg: number;
  meals?: MealRecord[];
}): WeightTrendAnalysis {
  const { records, activeGoal, targetWeightKg, meals = [] } = params;

  if (records.length === 0) {
    return {
      latestWeightKg: null,
      latestMovingAvgKg: null,
      diffFromTargetKg: null,
      weeklyPaceKg: null,
      predictedGoalDate: null,
      evaluationMessage: "体重記録がまだありません。ホーム画面から1タップで記録を始めましょう。",
      recalibrationProposal: null,
      series: [],
    };
  }

  // 同日の複数記録は最新を採用して日付昇順ソート
  const byDate = new Map<string, WeightRecord>();
  const sortedRaw = [...records].sort((a, b) => a.measuredAt.localeCompare(b.measuredAt));
  for (const r of sortedRaw) {
    byDate.set(r.measuredDate, r);
  }
  const dailyRecords = Array.from(byDate.values()).sort((a, b) =>
    a.measuredDate.localeCompare(b.measuredDate)
  );

  // 計画体重の線形補間ヘルパー
  const getPlannedWeight = (dateStr: string): number | null => {
    if (!activeGoal) return null;
    const totalDays = Math.max(1, diffDays(activeGoal.startDate, activeGoal.targetDate));
    const elapsed = diffDays(activeGoal.startDate, dateStr);
    const clamped = Math.max(0, Math.min(totalDays, elapsed));
    const weight =
      activeGoal.startWeightKg -
      ((activeGoal.startWeightKg - activeGoal.targetWeightKg) * clamped) / totalDays;
    return Math.round(weight * 100) / 100;
  };

  // 7日間移動平均（直近7カレンダー日内の実測平均）
  const series: WeightSeriesPoint[] = dailyRecords.map((rec, idx) => {
    const windowRecs: number[] = [];
    for (let j = idx; j >= 0; j--) {
      const gap = diffDays(dailyRecords[j].measuredDate, rec.measuredDate);
      if (gap <= 6) {
        windowRecs.push(dailyRecords[j].weightKg);
      } else {
        break;
      }
    }
    const avg = windowRecs.reduce((a, b) => a + b, 0) / windowRecs.length;
    return {
      date: rec.measuredDate,
      weightKg: rec.weightKg,
      movingAvg7dKg: Math.round(avg * 100) / 100,
      plannedWeightKg: getPlannedWeight(rec.measuredDate),
      targetWeightKg,
      bodyFatPct: rec.bodyFatPct,
    };
  });

  const latest = series[series.length - 1];
  const diffFromTargetKg = Math.round((latest.weightKg - targetWeightKg) * 100) / 100;

  // 短期変動に過剰反応しないため、14日以上間隔がある移動平均からペースを評価
  let weeklyPaceKg: number | null = null;
  let predictedGoalDate: string | null = null;
  const lookbackPoint =
    series.find((p) => diffDays(p.date, latest.date) <= 28 && diffDays(p.date, latest.date) >= 10) ??
    (series.length >= 2 ? series[0] : null);

  if (lookbackPoint) {
    const spanDays = diffDays(lookbackPoint.date, latest.date);
    if (spanDays >= 7) {
      const deltaKg = latest.movingAvg7dKg - lookbackPoint.movingAvg7dKg;
      weeklyPaceKg = Math.round(((deltaKg / spanDays) * 7) * 100) / 100;

      // 減量目標に向かって減少している場合のみ予測日を算出
      if (diffFromTargetKg > 0 && weeklyPaceKg < -0.05) {
        const daysNeeded = Math.ceil((diffFromTargetKg / Math.abs(weeklyPaceKg)) * 7);
        if (daysNeeded <= 365 * 3) {
          predictedGoalDate = addDays(latest.date, daysNeeded);
        }
      }
    }
  }

  let evaluationMessage =
    "日々の体重は水分量や塩分で±0.5〜1.5kg変動します。7日間移動平均の傾きで推移を確認しましょう。";
  if (weeklyPaceKg !== null) {
    if (diffFromTargetKg <= 0.2) {
      evaluationMessage = "目標体重に到達しています。維持カロリーを意識して安定させましょう。";
    } else if (weeklyPaceKg <= -0.25 && weeklyPaceKg >= -1.0) {
      evaluationMessage = `7日間移動平均ベースで週${Math.abs(weeklyPaceKg).toFixed(
        2
      )}kgの安定した減量ペースです。無理なく継続できています。`;
    } else if (weeklyPaceKg < -1.0) {
      evaluationMessage = `週${Math.abs(weeklyPaceKg).toFixed(
        2
      )}kgとやや急ペースで減少しています。筋肉量維持のためたんぱく質と総摂取量を確認しましょう。`;
    } else {
      evaluationMessage =
        "直近数週間の移動平均は横ばいまたは微増傾向です。記録漏れや週末の摂取傾向を数週間単位で確認してみましょう。";
    }
  }

  // 十分なデータ蓄積（14日以上の体重記録＋10日以上の食事記録）時にTDEE実績差を分析
  let recalibrationProposal: WeightTrendAnalysis["recalibrationProposal"] = null;
  if (activeGoal && lookbackPoint) {
    const spanDays = diffDays(lookbackPoint.date, latest.date);
    if (spanDays >= 14 && meals.length >= 10) {
      const mealTotalsByDate = new Map<string, number>();
      for (const m of meals) {
        if (m.mealDate >= lookbackPoint.date && m.mealDate <= latest.date) {
          const cal = m.totals.officialCalories ?? m.totals.pfcCalories ?? 0;
          mealTotalsByDate.set(m.mealDate, (mealTotalsByDate.get(m.mealDate) ?? 0) + cal);
        }
      }
      if (mealTotalsByDate.size >= 10) {
        const avgIntake =
          Array.from(mealTotalsByDate.values()).reduce((a, b) => a + b, 0) /
          mealTotalsByDate.size;
        const actualWeightLossKg = lookbackPoint.movingAvg7dKg - latest.movingAvg7dKg;
        const impliedDailyDeficit = (actualWeightLossKg * KCAL_PER_KG_BODY_FAT) / spanDays;
        const estimatedActualTdeeKcal = Math.round(avgIntake + impliedDailyDeficit);
        const discrepancyKcal = Math.round(estimatedActualTdeeKcal - activeGoal.tdeeKcal);

        if (Math.abs(discrepancyKcal) >= 200) {
          const suggested = Math.max(
            Math.round(activeGoal.bmrKcal),
            Math.round(estimatedActualTdeeKcal - activeGoal.dailyDeficitKcal)
          );
          recalibrationProposal = {
            shouldPropose: true,
            estimatedActualTdeeKcal,
            plannedTdeeKcal: Math.round(activeGoal.tdeeKcal),
            discrepancyKcal,
            suggestedTargetCaloriesKcal: suggested,
            reason:
              discrepancyKcal < 0
                ? `直近${spanDays}日間の実績から推定される消費カロリー（約${estimatedActualTdeeKcal}kcal）は当初推定より約${Math.abs(
                    discrepancyKcal
                  )}kcal低めです。目標摂取カロリーを${suggested}kcalへ見直すか、目標期間を延ばすことをご検討ください（承認するまで自動変更はされません）。`
                : `直近${spanDays}日間の実績から推定される消費カロリー（約${estimatedActualTdeeKcal}kcal）は当初推定より約${discrepancyKcal}kcal高めです。摂取カロリーを${suggested}kcalに引き上げても計画通りに進む可能性があります。`,
          };
        }
      }
    }
  }

  return {
    latestWeightKg: latest.weightKg,
    latestMovingAvgKg: latest.movingAvg7dKg,
    diffFromTargetKg,
    weeklyPaceKg,
    predictedGoalDate,
    evaluationMessage,
    recalibrationProposal,
    series,
  };
}
