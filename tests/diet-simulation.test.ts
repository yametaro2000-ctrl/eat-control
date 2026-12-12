import { describe, it, expect } from "vitest";
import {
  calculateBmi,
  calculateBmrMifflinStJeor,
  compareDietPeriods,
  runDietSimulation,
} from "@/lib/domain/diet-simulation";

describe("ダイエットシミュレーション＆安全性判定", () => {
  it("Mifflin-St Jeor式・TDEE・7,000kcal/kg赤字計算を正確に算出できる", () => {
    // 30歳男性 175cm 75kg: BMR = 10*75 + 6.25*175 - 5*30 + 5 = 750 + 1093.75 - 150 + 5 = 1698.75
    const bmr = calculateBmrMifflinStJeor({
      weightKg: 75,
      heightCm: 175,
      age: 30,
      biologicalSex: "male",
    });
    expect(bmr).toBeCloseTo(1698.75, 4);
    expect(calculateBmi(75, 175)).toBeCloseTo(24.49, 2);

    const sim = runDietSimulation({
      age: 30,
      biologicalSex: "male",
      heightCm: 175,
      currentWeightKg: 75,
      targetWeightKg: 70, // -5kg = 35,000kcal
      startDate: "2026-01-01",
      targetDate: "2026-04-11", // 実日数 100日
      workActivityLevel: "standing", // 係数 1.55
      averageDailySteps: 8000,
      exerciseDaysPerWeek: 2,
      exerciseMinutesPerSession: 30,
      additionalExerciseKcalPerDay: 100,
    });

    expect(sim.totalDays).toBe(100);
    expect(sim.totalEnergyDeficitKcal).toBe(35000);
    expect(sim.dailyEnergyDeficitKcal).toBe(350);
    expect(sim.dietAdjustmentDeficitKcal).toBe(250);
    expect(sim.safetyStatus).toBe("safe");
    expect(sim.canSaveAsRecommendedGoal).toBe(true);
  });

  it("期間変更により1日目標カロリーと週ペースが再計算される（1/2/3/4/6/12ヶ月比較）", () => {
    const comparisons = compareDietPeriods(
      {
        age: 32,
        biologicalSex: "male",
        heightCm: 172,
        currentWeightKg: 75,
        targetWeightKg: 69,
        startDate: "2026-05-01",
        workActivityLevel: "sedentary",
        averageDailySteps: 6000,
        exerciseDaysPerWeek: 1,
        exerciseMinutesPerSession: 30,
      },
      "2026-10-01"
    );

    expect(comparisons.length).toBe(7); // 6プリセット + 指定期間
    const oneMonth = comparisons[0].simulation;
    const sixMonths = comparisons[4].simulation;

    // 1ヶ月で6kg減は過度なためブロック＆代替案提示
    expect(oneMonth.safetyStatus).toBe("blocked");
    expect(oneMonth.canSaveAsRecommendedGoal).toBe(false);
    expect(oneMonth.alternativeSuggestions.length).toBeGreaterThan(0);

    // 6ヶ月で6kg減は現実的で安全
    expect(sixMonths.targetDailyCaloriesKcal).toBeGreaterThan(oneMonth.targetDailyCaloriesKcal);
    expect(sixMonths.canSaveAsRecommendedGoal).toBe(true);
  });

  it("未成年・妊娠授乳中・低体重(BMI<18.5)では自動減量提案を停止する", () => {
    const minor = runDietSimulation({
      age: 16,
      biologicalSex: "female",
      heightCm: 160,
      currentWeightKg: 58,
      targetWeightKg: 52,
      startDate: "2026-05-01",
      targetDate: "2026-08-01",
      workActivityLevel: "standing",
      averageDailySteps: 8000,
      exerciseDaysPerWeek: 3,
      exerciseMinutesPerSession: 40,
    });
    expect(minor.autoProposalStopped).toBe(true);
    expect(minor.canSaveAsRecommendedGoal).toBe(false);

    const pregnant = runDietSimulation({
      age: 29,
      biologicalSex: "female",
      heightCm: 160,
      currentWeightKg: 58,
      targetWeightKg: 54,
      startDate: "2026-05-01",
      targetDate: "2026-09-01",
      workActivityLevel: "sedentary",
      averageDailySteps: 5000,
      exerciseDaysPerWeek: 0,
      exerciseMinutesPerSession: 0,
      isPregnantOrNursing: true,
    });
    expect(pregnant.autoProposalStopped).toBe(true);

    const underweight = runDietSimulation({
      age: 25,
      biologicalSex: "female",
      heightCm: 165,
      currentWeightKg: 48, // BMI 17.6
      targetWeightKg: 45,
      startDate: "2026-05-01",
      targetDate: "2026-08-01",
      workActivityLevel: "sedentary",
      averageDailySteps: 6000,
      exerciseDaysPerWeek: 0,
      exerciseMinutesPerSession: 0,
    });
    expect(underweight.autoProposalStopped).toBe(true);
    expect(underweight.canSaveAsRecommendedGoal).toBe(false);
  });
});
