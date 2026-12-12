// ============================================================================
// 検証専用サンプルデータ生成（本番データとは明確に分離・ユーザー操作時のみ投入）
// ============================================================================

import type {
  DailyLogRecord,
  DietGoal,
  ExpenseRecord,
  FavoriteMealRecord,
  IngredientPriceRecord,
  MealItemRecord,
  MealRecord,
  NutritionTarget,
  UserProfile,
  WeightRecord,
} from "@/types/domain";
import { addDays, addMonths, calculateAge, toTokyoDateString } from "@/lib/domain/date-utils";
import { runDietSimulation } from "@/lib/domain/diet-simulation";
import { calculateAutoPfcTarget } from "@/lib/domain/pfc";
import {
  buildDri2025NutrientRules,
  calculateMealTotals,
  recalculateMealItem,
} from "@/lib/domain/nutrition";
import { createEmptyNutrients, findFoodMasterMatch } from "@/lib/domain/food-master-data";

export function createEmptyProfile(email = "", id = "local-preview-user"): UserProfile {
  const today = toTokyoDateString();
  return {
    id,
    email,
    displayName: "",
    onboardingCompleted: false,
    birthDate: "1994-05-15",
    biologicalSex: "male",
    heightCm: 172,
    currentWeightKg: 74,
    bodyFatPct: null,
    targetWeightKg: 68,
    targetDate: addMonths(today, 3),
    workActivityLevel: "sedentary",
    exerciseDaysPerWeek: 2,
    exerciseMinutesPerSession: 30,
    exerciseDescription: "ウォーキング・軽い筋トレ",
    averageDailySteps: 6500,
    averageSleepHours: 6.5,
    usualMealsPerDay: 3,
    favoriteFoods: ["鶏むね肉", "鮭", "納豆"],
    dislikedFoods: [],
    allergies: [],
    dietaryRestrictions: [],
    homeCookingFrequency: "週4〜5回",
    diningOutFrequency: "週2回",
    convenienceStoreFrequency: "週3回",
    preferredConvenienceStores: ["セブン-イレブン", "ローソン"],
    preferredRestaurantChains: ["大戸屋", "吉野家"],
    prefecture: "東京都",
    monthlyFoodBudgetJpy: 45000,
    perMealBudgetJpy: 800,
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
    monthlyApiBudgetJpy: 1500,
    stopAiOnBudgetReached: true,
    aiImageConsentAccepted: false,
    googleSheetId: "",
    autoSyncSheets: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function buildFoodItem(name: string, weightG: number, idx: number): MealItemRecord {
  const match = findFoodMasterMatch(name);
  const per100 = match ? { ...match.nutrientsPer100g } : createEmptyNutrients();
  return recalculateMealItem({
    id: `sample-item-${Date.now()}-${idx}`,
    name: match ? match.name : name,
    itemKind: "ingredient",
    cookingState: match ? match.state : "cooked",
    baseWeightG: weightG,
    portionMultiplier: 1,
    consumedRatio: 1,
    effectiveWeightG: weightG,
    foodMasterCode: match?.foodCode,
    nutritionSourcePriority: match ? 4 : 5,
    nutritionSourceLabel: match ? match.sourceName : "AIによる一般的な推定",
    isEstimated: true,
    nutrientsPer100g: per100,
    nutrients: createEmptyNutrients(),
    estimatedCostJpy: match ? Math.round((match.estimatedUnitPricePer100gJpy * weightG) / 100) : null,
    costSource: match ? "unit_estimate" : "unknown",
  });
}

export function buildVerificationSampleDataset(): {
  profile: UserProfile;
  dietGoals: DietGoal[];
  nutritionTarget: NutritionTarget;
  meals: MealRecord[];
  dailyLogs: DailyLogRecord[];
  weights: WeightRecord[];
  expenses: ExpenseRecord[];
  ingredientPrices: IngredientPriceRecord[];
  favorites: FavoriteMealRecord[];
} {
  const today = toTokyoDateString();
  const profile: UserProfile = {
    ...createEmptyProfile("preview@example.local", "local-preview-user"),
    displayName: "検証ユーザー",
    onboardingCompleted: true,
    aiImageConsentAccepted: true,
  };

  const age = calculateAge(profile.birthDate, today);
  const sim = runDietSimulation({
    age,
    biologicalSex: profile.biologicalSex,
    heightCm: profile.heightCm,
    currentWeightKg: profile.currentWeightKg,
    targetWeightKg: profile.targetWeightKg,
    startDate: addDays(today, -14),
    targetDate: profile.targetDate,
    workActivityLevel: profile.workActivityLevel,
    averageDailySteps: profile.averageDailySteps,
    exerciseDaysPerWeek: profile.exerciseDaysPerWeek,
    exerciseMinutesPerSession: profile.exerciseMinutesPerSession,
  });

  const goal: DietGoal = {
    id: "sample-goal-1",
    userId: profile.id,
    isActive: true,
    startDate: sim.startDate,
    targetDate: sim.targetDate,
    startWeightKg: 74.8,
    targetWeightKg: profile.targetWeightKg,
    bmrKcal: sim.bmrKcal,
    bmrFormula: "Mifflin-St Jeor",
    activityFactor: sim.activityDetail.factor,
    tdeeKcal: sim.tdeeKcal,
    totalDeficitKcal: sim.totalEnergyDeficitKcal,
    dailyDeficitKcal: sim.dailyEnergyDeficitKcal,
    dietDeficitKcal: sim.dietAdjustmentDeficitKcal,
    additionalExerciseKcal: 0,
    targetDailyCaloriesKcal: sim.targetDailyCaloriesKcal,
    weeklyWeightLossKg: sim.weeklyWeightLossKg,
    monthlyWeightLossKg: sim.monthlyWeightLossKg,
    safetyStatus: sim.safetyStatus,
    safetyNotes: sim.safetyWarnings,
    createdAt: new Date().toISOString(),
  };

  const pfc = calculateAutoPfcTarget({
    targetCaloriesKcal: sim.targetDailyCaloriesKcal,
    age,
    biologicalSex: profile.biologicalSex,
    currentWeightKg: profile.currentWeightKg,
    targetWeightKg: profile.targetWeightKg,
    exerciseDaysPerWeek: profile.exerciseDaysPerWeek,
    healthPreferences: profile.healthPreferences,
  });

  const nutritionTarget: NutritionTarget = {
    id: "sample-nt-1",
    userId: profile.id,
    isActive: true,
    pfcMode: "auto",
    targetCaloriesKcal: pfc.targetCaloriesKcal,
    proteinRatioPct: pfc.proteinRatioPct,
    fatRatioPct: pfc.fatRatioPct,
    carbRatioPct: pfc.carbRatioPct,
    proteinG: pfc.proteinG,
    fatG: pfc.fatG,
    carbG: pfc.carbG,
    nutrientRules: buildDri2025NutrientRules({
      age,
      biologicalSex: profile.biologicalSex,
      targetCaloriesKcal: pfc.targetCaloriesKcal,
      proteinG: pfc.proteinG,
      fatG: pfc.fatG,
      carbG: pfc.carbG,
      healthPreferences: profile.healthPreferences,
    }),
    referenceSource: "厚生労働省「日本人の食事摂取基準（2025年版）」",
    createdAt: new Date().toISOString(),
  };

  // 本日と直近数日のサンプル食事
  const breakfastItems = [
    buildFoodItem("白米", 150, 1),
    buildFoodItem("納豆", 45, 2),
    buildFoodItem("ゆで卵", 50, 3),
    buildFoodItem("味噌汁", 150, 4),
  ];
  const lunchItems = [
    buildFoodItem("白米", 180, 5),
    buildFoodItem("唐揚げ", 140, 6),
    buildFoodItem("キャベツ", 60, 7),
    buildFoodItem("マヨネーズ", 10, 8),
  ];
  const yesterdayDinnerItems = [
    buildFoodItem("玄米", 150, 9),
    buildFoodItem("鮭", 90, 10),
    buildFoodItem("ブロッコリー", 80, 11),
    buildFoodItem("木綿豆腐", 150, 12),
  ];

  const meals: MealRecord[] = [
    {
      id: "sample-meal-1",
      userId: profile.id,
      eatenAt: `${today}T07:45:00+09:00`,
      mealDate: today,
      mealType: "breakfast",
      title: "納豆・ゆで卵の和朝食",
      storeName: "自炊",
      costCategory: "home_cooking",
      items: breakfastItems,
      images: [],
      totals: calculateMealTotals(breakfastItems),
      isConfirmed: true,
      hasEstimatedValues: true,
      consumptionRatio: 1,
      actualPaidJpy: null, // まとめ買い食材から消費（実支出はexpenses側で計上）
      consumedCostJpy: 195,
      costSource: "unit_estimate",
      notes: "検証用データ",
      isFavorite: true,
      createdAt: `${today}T07:50:00+09:00`,
      updatedAt: `${today}T07:50:00+09:00`,
    },
    {
      id: "sample-meal-2",
      userId: profile.id,
      eatenAt: `${today}T12:30:00+09:00`,
      mealDate: today,
      mealType: "lunch",
      title: "唐揚げ定食",
      storeName: "近所の定食屋",
      costCategory: "dining_out",
      items: lunchItems,
      images: [],
      totals: calculateMealTotals(lunchItems),
      isConfirmed: true,
      hasEstimatedValues: true,
      consumptionRatio: 1,
      actualPaidJpy: 880,
      consumedCostJpy: 880,
      costSource: "manual",
      notes: "検証用データ",
      isFavorite: false,
      createdAt: `${today}T12:45:00+09:00`,
      updatedAt: `${today}T12:45:00+09:00`,
    },
    {
      id: "sample-meal-3",
      userId: profile.id,
      eatenAt: `${addDays(today, -1)}T19:30:00+09:00`,
      mealDate: addDays(today, -1),
      mealType: "dinner",
      title: "焼鮭と豆腐のバランス夕食",
      storeName: "自炊",
      costCategory: "home_cooking",
      items: yesterdayDinnerItems,
      images: [],
      totals: calculateMealTotals(yesterdayDinnerItems),
      isConfirmed: true,
      hasEstimatedValues: true,
      consumptionRatio: 1,
      actualPaidJpy: null,
      consumedCostJpy: 410,
      costSource: "unit_estimate",
      notes: "",
      isFavorite: false,
      createdAt: `${addDays(today, -1)}T19:45:00+09:00`,
      updatedAt: `${addDays(today, -1)}T19:45:00+09:00`,
    },
  ];

  // 直近14日間の体重推移
  const weights: WeightRecord[] = Array.from({ length: 10 }, (_, idx) => {
    const offset = -13 + idx * 1;
    const d = addDays(today, offset);
    const w = Math.round((74.8 - idx * 0.09 + (idx % 2 === 0 ? 0.15 : -0.1)) * 10) / 10;
    return {
      id: `sample-weight-${idx}`,
      userId: profile.id,
      measuredAt: `${d}T07:00:00+09:00`,
      measuredDate: d,
      weightKg: w,
      bodyFatPct: Math.round((21.8 - idx * 0.05) * 10) / 10,
      muscleMassKg: 55.2,
      waistCm: null,
      memo: "",
    };
  });
  weights.push({
    id: "sample-weight-today",
    userId: profile.id,
    measuredAt: `${today}T07:05:00+09:00`,
    measuredDate: today,
    weightKg: 74.0,
    bodyFatPct: 21.3,
    muscleMassKg: 55.3,
    waistCm: 83.5,
    memo: "起床後測定",
  });

  const expenses: ExpenseRecord[] = [
    {
      id: "sample-exp-1",
      userId: profile.id,
      spentDate: addDays(today, -2),
      category: "supermarket",
      storeName: "ライフ",
      description: "鶏むね肉・納豆・卵・ブロッコリー・豆腐まとめ買い",
      amountJpy: 1980,
      priceSource: "receipt",
      isBulkGrocery: true,
      estimatedServings: 6,
      memo: "6食分として消費原価へ按分",
      createdAt: new Date().toISOString(),
    },
    {
      id: "sample-exp-2",
      userId: profile.id,
      mealId: "sample-meal-2",
      spentDate: today,
      category: "dining_out",
      storeName: "近所の定食屋",
      description: "唐揚げ定食",
      amountJpy: 880,
      priceSource: "manual",
      isBulkGrocery: false,
      estimatedServings: 1,
      memo: "",
      createdAt: new Date().toISOString(),
    },
  ];

  const ingredientPrices: IngredientPriceRecord[] = [
    {
      id: "ip-1",
      ingredientName: "鶏むね肉",
      pricePer100gJpy: 98,
      purchasedPackagePriceJpy: 294,
      purchasedPackageWeightG: 300,
      storeName: "ライフ",
      purchasedAt: addDays(today, -2),
    },
    {
      id: "ip-2",
      ingredientName: "白米",
      pricePer100gJpy: 32,
      storeName: "スーパー",
      purchasedAt: addDays(today, -10),
    },
  ];

  const favorites: FavoriteMealRecord[] = [
    {
      id: "fav-1",
      name: "納豆・ゆで卵の和朝食",
      defaultMealType: "breakfast",
      storeName: "自炊",
      costCategory: "home_cooking",
      itemsSnapshot: breakfastItems,
      totalCaloriesKcal: meals[0].totals.officialCalories,
      totalProteinG: meals[0].totals.protein,
      totalFatG: meals[0].totals.fat,
      totalCarbG: meals[0].totals.carb,
      estimatedCostJpy: 195,
      usageCount: 4,
    },
  ];

  return {
    profile,
    dietGoals: [goal],
    nutritionTarget,
    meals,
    dailyLogs: [{ logDate: today, status: "recorded", note: "" }],
    weights,
    expenses,
    ingredientPrices,
    favorites,
  };
}
