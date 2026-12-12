import { describe, it, expect } from "vitest";
import {
  calculateActualPfcSummary,
  calculateAutoPfcTarget,
  calculatePfcFromRatios,
  calculatePfcFromWeightBasis,
  calculatePfcRemainingStatus,
  formatOneDecimal,
} from "@/lib/domain/pfc";

describe("PFC計算ロジック（追加要件 8. PFC計算のテスト）", () => {
  it("目標摂取カロリー 2,100kcal・比率 25% / 25% / 50% の期待値を正確に算出できる", () => {
    const target = calculatePfcFromRatios({
      targetCaloriesKcal: 2100,
      proteinRatioPct: 25,
      fatRatioPct: 25,
      carbRatioPct: 50,
      age: 30,
    });

    // 内部計算で丸めない厳密値
    expect(target.proteinG).toBeCloseTo(131.25, 6);
    expect(target.fatG).toBeCloseTo(58.3333333, 4);
    expect(target.carbG).toBeCloseTo(262.5, 6);

    // 実際の摂取量: P 70g / F 48g / C 176g
    const remaining = calculatePfcRemainingStatus({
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
        proteinG: 70,
        fatG: 48,
        carbG: 176,
      },
    });

    // PFC換算カロリー: 70*4 + 48*9 + 176*4 = 280 + 432 + 704 = 1,416kcal
    expect(remaining.pfcSummary.pfcCaloriesKcal).toBeCloseTo(1416, 6);
    expect(remaining.remainingCaloriesKcal).toBeCloseTo(684, 6);

    // 残りP / 残りF / 残りC（表示小数第1位確認含む）
    expect(remaining.protein.remainingG).toBeCloseTo(61.25, 4);
    expect(formatOneDecimal(remaining.protein.remainingG)).toBe("61.3");
    expect(remaining.fat.remainingG).toBeCloseTo(10.3333333, 4);
    expect(formatOneDecimal(remaining.fat.remainingG)).toBe("10.3");
    expect(remaining.carb.remainingG).toBeCloseTo(86.5, 4);
    expect(formatOneDecimal(remaining.carb.remainingG)).toBe("86.5");

    // 現在のPFC構成比: P 約19.8% / F 約30.5% / C 約49.7%
    expect(remaining.pfcSummary.pfcNormalizedRatioPct.protein).toBeCloseTo(19.774, 2);
    expect(formatOneDecimal(remaining.pfcSummary.pfcNormalizedRatioPct.protein)).toBe("19.8");
    expect(remaining.pfcSummary.pfcNormalizedRatioPct.fat).toBeCloseTo(30.508, 2);
    expect(formatOneDecimal(remaining.pfcSummary.pfcNormalizedRatioPct.fat)).toBe("30.5");
    expect(remaining.pfcSummary.pfcNormalizedRatioPct.carb).toBeCloseTo(49.717, 2);
    expect(formatOneDecimal(remaining.pfcSummary.pfcNormalizedRatioPct.carb)).toBe("49.7");
  });

  it("摂取量がすべて0の場合はPFC構成比を未算出(null)とする", () => {
    const summary = calculateActualPfcSummary({ proteinG: 0, fatG: 0, carbG: 0 });
    expect(summary.pfcCaloriesKcal).toBe(0);
    expect(summary.pfcNormalizedRatioPct.protein).toBeNull();
    expect(summary.pfcNormalizedRatioPct.fat).toBeNull();
    expect(summary.pfcNormalizedRatioPct.carb).toBeNull();
  });

  it("公式表示カロリーとPFC換算カロリーを分離保持し、総エネルギー比率とPFC正規化構成比を区別する", () => {
    const summary = calculateActualPfcSummary({
      proteinG: 20,
      fatG: 10,
      carbG: 50,
      officialCaloriesKcal: 420, // アルコールや食物繊維等の差を想定
    });
    expect(summary.pfcCaloriesKcal).toBe(370); // 80+90+200
    expect(summary.totalOfficialCaloriesKcal).toBe(420);
    expect(summary.calorieDiscrepancyKcal).toBe(50);
    expect(summary.pfcNormalizedRatioPct.protein).toBeCloseTo((80 / 370) * 100, 4);
    expect(summary.totalEnergyRatioPct.protein).toBeCloseTo((80 / 420) * 100, 4);
  });

  it("体重基準モードで炭水化物が負の値になる極端な設定を警告・無効化する", () => {
    const res = calculatePfcFromWeightBasis({
      targetCaloriesKcal: 1200,
      currentWeightKg: 80,
      targetWeightKg: 70,
      heightCm: 175,
      weightBasisType: "current",
      proteinGPerKg: 2.5, // 200g = 800kcal
      fatInputMode: "grams",
      fatValue: 60, // 540kcal -> 合計1340kcal > 1200kcal
    });
    expect(res.carbG).toBeLessThan(0);
    expect(res.isValid).toBe(false);
    expect(res.warnings.some((w) => w.includes("負の値"))).toBe(true);
  });

  it("自動設定モードは公的基準(2025年版)に沿った妥当なPFC目標を返す", () => {
    const auto = calculateAutoPfcTarget({
      targetCaloriesKcal: 1900,
      age: 32,
      biologicalSex: "male",
      currentWeightKg: 74,
      targetWeightKg: 68,
      exerciseDaysPerWeek: 3,
      healthPreferences: {
        reduceSalt: true,
        reduceFat: false,
        reduceSaturatedFat: true,
        increaseFiber: true,
        maintainMuscle: true,
        doctorOrderedTargets: "",
        otherNotes: "",
        isPregnantOrNursing: false,
        isUnderMedicalTreatment: false,
      },
    });
    expect(auto.isValid).toBe(true);
    expect(auto.proteinRatioPct + auto.fatRatioPct + auto.carbRatioPct).toBe(100);
  });
});
