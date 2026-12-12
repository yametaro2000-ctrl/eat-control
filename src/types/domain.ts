// ============================================================================
// Meal Compass ドメイン型定義
// ============================================================================

export type BiologicalSex = "male" | "female" | "other";
export type WorkActivityLevel = "sedentary" | "standing" | "active";
export type PfcMode = "auto" | "ratio" | "weight_based";
export type WeightBasisType = "current" | "target" | "reference";
export type FatInputMode = "ratio" | "grams";

export type MealType =
  | "breakfast"
  | "lunch"
  | "dinner"
  | "snack"
  | "late_night"
  | "drink"
  | "other";

export type CostCategory =
  | "home_cooking"
  | "convenience_store"
  | "supermarket"
  | "dining_out"
  | "delivery"
  | "cafe"
  | "drink"
  | "sweets"
  | "alcohol"
  | "other";

export type PriceSource =
  | "manual"
  | "receipt"
  | "package"
  | "official"
  | "history"
  | "unit_estimate"
  | "ai_estimate"
  | "unknown";

export type CookingState =
  | "raw"
  | "cooked"
  | "boiled"
  | "grilled"
  | "fried"
  | "dried"
  | "ready_to_eat";

export type NutrientBasisKind =
  | "RDA"     // 推奨量
  | "AI"      // 目安量
  | "DG"      // 目標量（目標範囲）
  | "LIMIT"   // 上限として管理する値（食塩相当量、飽和脂肪酸など）
  | "UL"      // 耐容上限量
  | "CUSTOM"  // ユーザー独自の設定値
  | "NONE";   // 公的基準なし

export type NutritionSourcePriority = 1 | 2 | 3 | 4 | 5;
// 1: 撮影した栄養成分表示
// 2: メーカー公式情報
// 3: 飲食店公式栄養情報
// 4: 日本食品標準成分表に基づく食材別計算
// 5: AIによる一般的な推定

export interface HealthPreferences {
  reduceSalt: boolean;
  reduceFat: boolean;
  reduceSaturatedFat: boolean;
  increaseFiber: boolean;
  maintainMuscle: boolean;
  doctorOrderedTargets: string;
  otherNotes: string;
  isPregnantOrNursing: boolean;
  isUnderMedicalTreatment: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  onboardingCompleted: boolean;
  birthDate: string; // YYYY-MM-DD
  biologicalSex: BiologicalSex;
  heightCm: number;
  currentWeightKg: number;
  bodyFatPct: number | null;
  targetWeightKg: number;
  targetDate: string; // YYYY-MM-DD
  workActivityLevel: WorkActivityLevel;
  exerciseDaysPerWeek: number;
  exerciseMinutesPerSession: number;
  exerciseDescription: string;
  averageDailySteps: number;
  averageSleepHours: number;
  usualMealsPerDay: number;
  favoriteFoods: string[];
  dislikedFoods: string[];
  allergies: string[];
  dietaryRestrictions: string[];
  homeCookingFrequency: string;
  diningOutFrequency: string;
  convenienceStoreFrequency: string;
  preferredConvenienceStores: string[];
  preferredRestaurantChains: string[];
  prefecture: string;
  monthlyFoodBudgetJpy: number;
  perMealBudgetJpy: number;
  healthPreferences: HealthPreferences;
  monthlyApiBudgetJpy: number;
  stopAiOnBudgetReached: boolean;
  aiImageConsentAccepted: boolean;
  googleSheetId: string;
  autoSyncSheets: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DietGoal {
  id: string;
  userId: string;
  isActive: boolean;
  startDate: string;
  targetDate: string;
  startWeightKg: number;
  targetWeightKg: number;
  bmrKcal: number;
  bmrFormula: string;
  activityFactor: number;
  tdeeKcal: number;
  totalDeficitKcal: number;
  dailyDeficitKcal: number;
  dietDeficitKcal: number;
  additionalExerciseKcal: number;
  targetDailyCaloriesKcal: number;
  weeklyWeightLossKg: number;
  monthlyWeightLossKg: number;
  safetyStatus: "safe" | "caution" | "blocked";
  safetyNotes: string[];
  changeReason?: string;
  createdAt: string;
}

export interface NutrientRule {
  key: NutrientKey;
  label: string;
  unit: string;
  basisKind: NutrientBasisKind;
  targetMin: number | null;
  targetMax: number | null;
  targetValue: number | null;
  ulValue: number | null; // 耐容上限量
  source: string;
  note?: string;
}

export type NutrientKey =
  | "calories"
  | "protein"
  | "fat"
  | "carb"
  | "sugar"
  | "fiber"
  | "salt"
  | "saturatedFat"
  | "calcium"
  | "iron"
  | "zinc"
  | "magnesium"
  | "potassium"
  | "vitaminA"
  | "vitaminB1"
  | "vitaminB2"
  | "vitaminB6"
  | "vitaminB12"
  | "vitaminC"
  | "vitaminD"
  | "vitaminE"
  | "folate"
  | "cholesterol"
  | "water"
  | "alcohol";

export interface NutrientValues {
  // 不明値は null として保持し、0として扱わない
  officialCalories: number | null;
  pfcCalories: number | null;
  protein: number | null;
  fat: number | null;
  carb: number | null;
  sugar: number | null;
  fiber: number | null;
  salt: number | null;
  saturatedFat: number | null;
  calcium: number | null;
  iron: number | null;
  zinc: number | null;
  magnesium: number | null;
  potassium: number | null;
  vitaminA: number | null;
  vitaminB1: number | null;
  vitaminB2: number | null;
  vitaminB6: number | null;
  vitaminB12: number | null;
  vitaminC: number | null;
  vitaminD: number | null;
  vitaminE: number | null;
  folate: number | null;
  cholesterol: number | null;
  water: number | null;
  alcohol: number | null;
}

export interface NutritionTarget {
  id: string;
  userId: string;
  isActive: boolean;
  pfcMode: PfcMode;
  targetCaloriesKcal: number;
  proteinRatioPct: number;
  fatRatioPct: number;
  carbRatioPct: number;
  proteinG: number;
  fatG: number;
  carbG: number;
  weightBasisType?: WeightBasisType;
  proteinGPerKg?: number;
  fatInputMode?: FatInputMode;
  nutrientRules: Record<string, NutrientRule>;
  referenceSource: string;
  createdAt: string;
}

export interface MealItemRecord {
  id: string;
  name: string;
  itemKind: "dish" | "ingredient" | "product" | "condiment" | "drink";
  cookingState: CookingState;
  cookingMethod?: string;
  baseWeightG: number;
  portionMultiplier: number;
  consumedRatio: number;
  effectiveWeightG: number;
  foodMasterCode?: string;
  productMasterId?: string;
  nutritionSourcePriority: NutritionSourcePriority;
  nutritionSourceLabel: string;
  isEstimated: boolean;
  nutrientsPer100g: NutrientValues;
  /** 実摂取量（effectiveWeightG に基づく計算値） */
  nutrients: NutrientValues;
  /** 購入・使用ベースの推定原価（食べ残しで変わらない） */
  estimatedCostJpy: number | null;
  costSource: PriceSource;
  sourceUrl?: string;
}

export interface MealImageRecord {
  id: string;
  storagePath: string;
  previewUrl?: string;
  imageSha256: string;
  imageKind: "meal" | "package" | "nutrition_label" | "receipt" | "barcode";
  dishGroupId?: string;
  isDuplicateAngle: boolean;
  capturedAt?: string;
}

export interface MealRecord {
  id: string;
  userId: string;
  eatenAt: string; // ISO string
  mealDate: string; // YYYY-MM-DD (Asia/Tokyo)
  mealType: MealType;
  title: string;
  storeName: string;
  costCategory: CostCategory;
  items: MealItemRecord[];
  images: MealImageRecord[];
  totals: NutrientValues;
  isConfirmed: boolean;
  hasEstimatedValues: boolean;
  consumptionRatio: number;
  /** 実際に支払った金額（食べ残しで不変） */
  actualPaidJpy: number | null;
  /** 1食あたりの消費原価（自炊食材の按分等、実支出と分離管理） */
  consumedCostJpy: number | null;
  costSource: PriceSource;
  notes: string;
  isFavorite: boolean;
  /** まとめ作り・鍋などの分割数（例: 4食分作って1/4を食べた場合は4） */
  batchServings?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DailyLogRecord {
  logDate: string; // YYYY-MM-DD
  status: "recorded" | "explicit_no_meal" | "unrecorded";
  note: string;
}

export interface WeightRecord {
  id: string;
  userId: string;
  measuredAt: string;
  measuredDate: string; // YYYY-MM-DD
  weightKg: number;
  bodyFatPct: number | null;
  muscleMassKg: number | null;
  waistCm: number | null;
  memo: string;
}

export interface ExpenseRecord {
  id: string;
  userId: string;
  mealId?: string;
  spentDate: string; // YYYY-MM-DD
  category: CostCategory;
  storeName: string;
  description: string;
  amountJpy: number | null;
  priceSource: PriceSource;
  isBulkGrocery: boolean;
  estimatedServings: number;
  memo: string;
  createdAt: string;
}

export interface IngredientPriceRecord {
  id: string;
  ingredientName: string;
  pricePer100gJpy: number;
  purchasedPackagePriceJpy?: number;
  purchasedPackageWeightG?: number;
  storeName?: string;
  purchasedAt: string;
}

export interface ProductMasterRecord {
  id: string;
  janCode?: string;
  productName: string;
  brandOrMaker?: string;
  storeChain?: string;
  netWeightG?: number | null;
  salesRegion?: string;
  priceTaxIncludedJpy?: number | null;
  matchConfidence: number;
  nutrients: NutrientValues;
  sourceUrl?: string;
  sourceFetchedAt: string;
}

export interface FavoriteMealRecord {
  id: string;
  name: string;
  defaultMealType: MealType;
  storeName: string;
  costCategory: CostCategory;
  /** まとめ作り分割数（例: 4 = 4食分作って1食あたり1/4） */
  batchServings?: number;
  /** まとめ作り全体の材料費（円・任意） */
  batchTotalCostJpy?: number | null;
  itemsSnapshot: MealItemRecord[];
  totalCaloriesKcal: number | null;
  totalProteinG: number | null;
  totalFatG: number | null;
  totalCarbG: number | null;
  totalFiberG?: number | null;
  totalSaltG?: number | null;
  estimatedCostJpy: number | null;
  usageCount: number;
}

export interface ApiUsageLogRecord {
  id: string;
  endpoint: string;
  modelName: string;
  inputTokens: number;
  outputTokens: number;
  searchGrounded: boolean;
  cacheHit: boolean;
  estimatedCostJpy: number;
  status: "success" | "error" | "blocked_budget" | "rate_limited";
  createdAt: string;
}

export interface AnalysisReportRecord {
  id: string;
  periodType: "daily" | "weekly" | "monthly";
  periodStart: string;
  periodEnd: string;
  recordingRatePct: number;
  recordedDays: number;
  totalDays: number;
  dietSummary: {
    startWeightKg: number | null;
    endWeightKg: number | null;
    weightChangeKg: number | null;
    avgCaloriesKcal: number | null;
    targetCaloriesKcal: number;
    estimatedDailyEnergyBalanceKcal: number | null;
    paceKgPerWeek: number | null;
    predictedGoalDate: string | null;
  };
  nutritionSummary: {
    avgProteinG: number | null;
    avgFatG: number | null;
    avgCarbG: number | null;
    pfcRatio: { p: number | null; f: number | null; c: number | null };
    deficientNutrients: string[];
    excessNutrients: string[];
    mealTimingNotes: string[];
  };
  costSummary: {
    totalActualSpentJpy: number;
    totalConsumedCostJpy: number;
    diningOutJpy: number;
    convenienceStoreJpy: number;
    homeCookingCostJpy: number;
    unknownPriceMealCount: number;
  };
  aiReview: {
    goodPoints: string[];
    improvementPoints: string[];
    nextWeekActions: string[];
    savingAndNutritionTips: string[];
  };
  createdAt: string;
}
