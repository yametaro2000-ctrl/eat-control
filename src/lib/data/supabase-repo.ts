// ============================================================================
// Supabase PostgreSQL 全テーブル双方向リポジトリ & 非公開Storage直接アップロード
// ============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AnalysisReportRecord,
  ApiUsageLogRecord,
  DailyLogRecord,
  DietGoal,
  ExpenseRecord,
  FavoriteMealRecord,
  IngredientPriceRecord,
  MealImageRecord,
  MealItemRecord,
  MealRecord,
  NutrientValues,
  NutritionTarget,
  UserProfile,
  WeightRecord,
} from "@/types/domain";
import { createEmptyNutrients } from "@/lib/domain/food-master-data";

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

/**
 * DataURL (base64 JPEG) を Blob に変換して非公開バケット meal-images へ直接アップロード
 */
export async function uploadMealImageToStorage(
  supabase: SupabaseClient,
  storagePath: string,
  dataUrl: string
): Promise<{ storagePath: string; signedUrl?: string }> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();

  const { error } = await supabase.storage
    .from("meal-images")
    .upload(storagePath, blob, {
      contentType: "image/jpeg",
      upsert: true,
    });

  if (error) {
    throw new Error(`写真アップロードに失敗しました: ${error.message}`);
  }

  const { data: signed } = await supabase.storage
    .from("meal-images")
    .createSignedUrl(storagePath, 3600);

  return {
    storagePath,
    signedUrl: signed?.signedUrl,
  };
}

/**
 * Supabase からユーザーの全データを読み込み、非公開写真の期限付き署名URLを付与
 */
export async function hydrateAllFromSupabase(
  supabase: SupabaseClient,
  userId: string,
  email: string,
  fallbackProfile: UserProfile,
  fallbackTarget: NutritionTarget
): Promise<{
  profile: UserProfile;
  dietGoals: DietGoal[];
  nutritionTarget: NutritionTarget;
  meals: MealRecord[];
  dailyLogs: DailyLogRecord[];
  weights: WeightRecord[];
  expenses: ExpenseRecord[];
  ingredientPrices: IngredientPriceRecord[];
  favorites: FavoriteMealRecord[];
  reports: AnalysisReportRecord[];
  apiUsageLogs: ApiUsageLogRecord[];
}> {
  const [
    profRes,
    goalsRes,
    targetsRes,
    mealsRes,
    itemsRes,
    nutRes,
    imagesRes,
    dailyLogsRes,
    weightsRes,
    expensesRes,
    ingPricesRes,
    favRes,
    reportsRes,
    apiLogsRes,
  ] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase.from("diet_goals").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    supabase.from("nutrition_targets").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(5),
    supabase.from("meals").select("*").eq("user_id", userId).order("eaten_at", { ascending: false }).limit(400),
    supabase.from("meal_items").select("*").eq("user_id", userId).order("sort_order", { ascending: true }),
    supabase.from("nutrition_records").select("*").eq("user_id", userId),
    supabase.from("meal_images").select("*").eq("user_id", userId),
    supabase.from("daily_logs").select("*").eq("user_id", userId),
    supabase.from("weight_records").select("*").eq("user_id", userId).order("measured_at", { ascending: false }).limit(500),
    supabase.from("expenses").select("*").eq("user_id", userId).order("spent_date", { ascending: false }).limit(500),
    supabase.from("ingredient_prices").select("*").eq("user_id", userId).order("updated_at", { ascending: false }),
    supabase.from("favorite_meals").select("*").eq("user_id", userId).order("usage_count", { ascending: false }),
    supabase.from("reports").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(50),
    supabase.from("api_usage_logs").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(300),
  ]);

  // 1. profile
  const prof = profRes.data;
  const profile: UserProfile = prof
    ? {
        ...fallbackProfile,
        id: userId,
        email: email || prof.email || "",
        displayName: prof.display_name ?? "",
        onboardingCompleted: Boolean(prof.onboarding_completed),
        birthDate: prof.birth_date ?? fallbackProfile.birthDate,
        biologicalSex: prof.biological_sex ?? fallbackProfile.biologicalSex,
        heightCm: Number(prof.height_cm ?? fallbackProfile.heightCm),
        currentWeightKg: Number(prof.current_weight_kg ?? fallbackProfile.currentWeightKg),
        bodyFatPct: numOrNull(prof.body_fat_pct),
        targetWeightKg: Number(prof.target_weight_kg ?? fallbackProfile.targetWeightKg),
        targetDate: prof.target_date ?? fallbackProfile.targetDate,
        workActivityLevel: prof.work_activity_level ?? fallbackProfile.workActivityLevel,
        exerciseDaysPerWeek: Number(prof.exercise_days_per_week ?? 0),
        exerciseMinutesPerSession: Number(prof.exercise_minutes_per_session ?? 0),
        exerciseDescription: prof.exercise_description ?? "",
        averageDailySteps: Number(prof.average_daily_steps ?? 5000),
        averageSleepHours: Number(prof.average_sleep_hours ?? 7),
        usualMealsPerDay: Number(prof.usual_meals_per_day ?? 3),
        favoriteFoods: prof.favorite_foods ?? [],
        dislikedFoods: prof.disliked_foods ?? [],
        allergies: prof.allergies ?? [],
        dietaryRestrictions: prof.dietary_restrictions ?? [],
        homeCookingFrequency: prof.home_cooking_frequency ?? "sometimes",
        diningOutFrequency: prof.dining_out_frequency ?? "sometimes",
        convenienceStoreFrequency: prof.convenience_store_frequency ?? "sometimes",
        preferredConvenienceStores: prof.preferred_convenience_stores ?? [],
        preferredRestaurantChains: prof.preferred_restaurant_chains ?? [],
        prefecture: prof.prefecture ?? "東京都",
        monthlyFoodBudgetJpy: Number(prof.monthly_food_budget_jpy ?? 45000),
        perMealBudgetJpy: Number(prof.per_meal_budget_jpy ?? 800),
        healthPreferences: {
          ...fallbackProfile.healthPreferences,
          ...(prof.health_preferences ?? {}),
        },
        monthlyApiBudgetJpy: Number(prof.monthly_api_budget_jpy ?? 1500),
        stopAiOnBudgetReached: Boolean(prof.stop_ai_on_budget_reached ?? true),
        aiImageConsentAccepted: Boolean(prof.ai_image_consent_accepted ?? false),
        googleSheetId: prof.google_sheet_id ?? "",
        autoSyncSheets: Boolean(prof.auto_sync_sheets ?? false),
        createdAt: prof.created_at ?? fallbackProfile.createdAt,
        updatedAt: prof.updated_at ?? fallbackProfile.updatedAt,
      }
    : { ...fallbackProfile, id: userId, email };

  // 2. diet_goals
  const dietGoals: DietGoal[] = (goalsRes.data ?? []).map((g) => ({
    id: g.id,
    userId: g.user_id,
    isActive: Boolean(g.is_active),
    startDate: g.start_date,
    targetDate: g.target_date,
    startWeightKg: Number(g.start_weight_kg),
    targetWeightKg: Number(g.target_weight_kg),
    bmrKcal: Number(g.bmr_kcal),
    bmrFormula: g.bmr_formula,
    activityFactor: Number(g.activity_factor),
    tdeeKcal: Number(g.tdee_kcal),
    totalDeficitKcal: Number(g.total_deficit_kcal),
    dailyDeficitKcal: Number(g.daily_deficit_kcal),
    dietDeficitKcal: Number(g.diet_deficit_kcal),
    additionalExerciseKcal: Number(g.additional_exercise_kcal ?? 0),
    targetDailyCaloriesKcal: Number(g.target_daily_calories_kcal),
    weeklyWeightLossKg: Number(g.weekly_weight_loss_kg),
    monthlyWeightLossKg: Number(g.monthly_weight_loss_kg),
    safetyStatus: g.safety_status,
    safetyNotes: g.safety_notes ?? [],
    changeReason: g.change_reason ?? undefined,
    createdAt: g.created_at,
  }));

  // 3. nutrition_targets
  const activeNtRow =
    (targetsRes.data ?? []).find((t) => t.is_active) ?? (targetsRes.data ?? [])[0];
  const nutritionTarget: NutritionTarget = activeNtRow
    ? {
        id: activeNtRow.id,
        userId: activeNtRow.user_id,
        isActive: Boolean(activeNtRow.is_active),
        pfcMode: activeNtRow.pfc_mode,
        targetCaloriesKcal: Number(activeNtRow.target_calories_kcal),
        proteinRatioPct: Number(activeNtRow.protein_ratio_pct),
        fatRatioPct: Number(activeNtRow.fat_ratio_pct),
        carbRatioPct: Number(activeNtRow.carb_ratio_pct),
        proteinG: Number(activeNtRow.protein_g),
        fatG: Number(activeNtRow.fat_g),
        carbG: Number(activeNtRow.carb_g),
        weightBasisType: activeNtRow.weight_basis_type ?? undefined,
        proteinGPerKg: numOrNull(activeNtRow.protein_g_per_kg) ?? undefined,
        fatInputMode: activeNtRow.fat_input_mode ?? undefined,
        nutrientRules:
          activeNtRow.nutrient_rules && Object.keys(activeNtRow.nutrient_rules).length > 0
            ? activeNtRow.nutrient_rules
            : fallbackTarget.nutrientRules,
        referenceSource: activeNtRow.reference_source ?? fallbackTarget.referenceSource,
        createdAt: activeNtRow.created_at,
      }
    : fallbackTarget;

  // 4. nutrition_records & meal_items & meal_images (署名URLを一括取得)
  const nutByItemId = new Map<string, NutrientValues>();
  for (const nr of nutRes.data ?? []) {
    nutByItemId.set(nr.meal_item_id, {
      officialCalories: numOrNull(nr.official_calories_kcal),
      pfcCalories: numOrNull(nr.pfc_calories_kcal),
      protein: numOrNull(nr.protein_g),
      fat: numOrNull(nr.fat_g),
      carb: numOrNull(nr.carb_g),
      sugar: numOrNull(nr.sugar_g),
      fiber: numOrNull(nr.fiber_g),
      salt: numOrNull(nr.salt_g),
      saturatedFat: numOrNull(nr.saturated_fat_g),
      calcium: numOrNull(nr.calcium_mg),
      iron: numOrNull(nr.iron_mg),
      zinc: numOrNull(nr.zinc_mg),
      magnesium: numOrNull(nr.magnesium_mg),
      potassium: numOrNull(nr.potassium_mg),
      vitaminA: numOrNull(nr.vitamin_a_ug),
      vitaminB1: numOrNull(nr.vitamin_b1_mg),
      vitaminB2: numOrNull(nr.vitamin_b2_mg),
      vitaminB6: numOrNull(nr.vitamin_b6_mg),
      vitaminB12: numOrNull(nr.vitamin_b12_ug),
      vitaminC: numOrNull(nr.vitamin_c_mg),
      vitaminD: numOrNull(nr.vitamin_d_ug),
      vitaminE: numOrNull(nr.vitamin_e_mg),
      folate: numOrNull(nr.folate_ug),
      cholesterol: numOrNull(nr.cholesterol_mg),
      water: numOrNull(nr.water_g),
      alcohol: numOrNull(nr.alcohol_g),
    });
  }

  const itemsByMealId = new Map<string, MealItemRecord[]>();
  for (const it of itemsRes.data ?? []) {
    const effW = Number(it.effective_weight_g ?? 0);
    const nut = nutByItemId.get(it.id) ?? createEmptyNutrients();
    // 100gあたりの値を逆算保持（編集時のリアルタイム再計算用）
    const per100 = createEmptyNutrients();
    if (effW > 0) {
      const factor = 100 / effW;
      (Object.keys(per100) as Array<keyof NutrientValues>).forEach((k) => {
        per100[k] = nut[k] !== null ? (nut[k] as number) * factor : null;
      });
    }
    const list = itemsByMealId.get(it.meal_id) ?? [];
    list.push({
      id: it.id,
      name: it.name,
      itemKind: it.item_kind,
      cookingState: it.cooking_state,
      cookingMethod: it.cooking_method ?? undefined,
      baseWeightG: Number(it.base_weight_g),
      portionMultiplier: Number(it.portion_multiplier),
      consumedRatio: Number(it.consumed_ratio),
      effectiveWeightG: effW,
      nutritionSourcePriority: it.nutrition_source_priority,
      nutritionSourceLabel: it.nutrition_source_label,
      isEstimated: Boolean(it.is_estimated),
      nutrientsPer100g: per100,
      nutrients: nut,
      estimatedCostJpy: numOrNull(it.estimated_cost_jpy),
      costSource: it.cost_source,
    });
    itemsByMealId.set(it.meal_id, list);
  }

  // 非公開ストレージ写真の署名URL一括生成
  const rawImages = imagesRes.data ?? [];
  const signedMap = new Map<string, string>();
  if (rawImages.length > 0) {
    const paths = rawImages.map((im) => im.storage_path).filter(Boolean);
    if (paths.length > 0) {
      const { data: signedList } = await supabase.storage
        .from("meal-images")
        .createSignedUrls(paths, 3600);
      for (const s of signedList ?? []) {
        if (s.path && s.signedUrl) signedMap.set(s.path, s.signedUrl);
      }
    }
  }

  const imagesByMealId = new Map<string, MealImageRecord[]>();
  for (const im of rawImages) {
    if (!im.meal_id) continue;
    const list = imagesByMealId.get(im.meal_id) ?? [];
    list.push({
      id: im.id,
      storagePath: im.storage_path,
      previewUrl: signedMap.get(im.storage_path),
      imageSha256: im.image_sha256,
      imageKind: im.image_kind,
      dishGroupId: im.dish_group_id ?? undefined,
      isDuplicateAngle: Boolean(im.is_duplicate_angle),
      capturedAt: im.captured_at ?? undefined,
    });
    imagesByMealId.set(im.meal_id, list);
  }

  // 5. meals
  const meals: MealRecord[] = (mealsRes.data ?? []).map((m) => {
    const extra = (m.extra_nutrients ?? {}) as Partial<NutrientValues>;
    const totals: NutrientValues = {
      ...createEmptyNutrients(),
      ...extra,
      officialCalories: numOrNull(m.official_calories_kcal),
      pfcCalories: numOrNull(m.pfc_calculated_calories_kcal),
      protein: numOrNull(m.total_protein_g),
      fat: numOrNull(m.total_fat_g),
      carb: numOrNull(m.total_carb_g),
      sugar: numOrNull(m.total_sugar_g),
      fiber: numOrNull(m.total_fiber_g),
      salt: numOrNull(m.total_salt_g),
      saturatedFat: numOrNull(m.total_saturated_fat_g),
    };
    return {
      id: m.id,
      userId: m.user_id,
      eatenAt: m.eaten_at,
      mealDate: m.meal_date,
      mealType: m.meal_type,
      title: m.title,
      storeName: m.store_name ?? "",
      costCategory: m.cost_category,
      items: itemsByMealId.get(m.id) ?? [],
      images: imagesByMealId.get(m.id) ?? [],
      totals,
      isConfirmed: Boolean(m.is_confirmed),
      hasEstimatedValues: Boolean(m.has_estimated_values),
      consumptionRatio: Number(m.consumption_ratio ?? 1),
      actualPaidJpy: numOrNull(m.actual_paid_jpy),
      consumedCostJpy: numOrNull(m.consumed_cost_jpy),
      costSource: m.cost_source,
      notes: m.notes ?? "",
      isFavorite: Boolean(m.is_favorite),
      batchServings: numOrNull(m.batch_servings) ?? undefined,
      createdAt: m.created_at,
      updatedAt: m.updated_at,
    };
  });

  // 6. daily_logs
  const dailyLogs: DailyLogRecord[] = (dailyLogsRes.data ?? []).map((d) => ({
    logDate: d.log_date,
    status: d.status,
    note: d.note ?? "",
  }));

  // 7. weight_records
  const weights: WeightRecord[] = (weightsRes.data ?? []).map((w) => ({
    id: w.id,
    userId: w.user_id,
    measuredAt: w.measured_at,
    measuredDate: w.measured_date,
    weightKg: Number(w.weight_kg),
    bodyFatPct: numOrNull(w.body_fat_pct),
    muscleMassKg: numOrNull(w.muscle_mass_kg),
    waistCm: numOrNull(w.waist_cm),
    memo: w.memo ?? "",
  }));

  // 8. expenses
  const expenses: ExpenseRecord[] = (expensesRes.data ?? []).map((e) => ({
    id: e.id,
    userId: e.user_id,
    mealId: e.meal_id ?? undefined,
    spentDate: e.spent_date,
    category: e.category,
    storeName: e.store_name ?? "",
    description: e.description,
    amountJpy: numOrNull(e.amount_jpy),
    priceSource: e.price_source,
    isBulkGrocery: Boolean(e.is_bulk_grocery),
    estimatedServings: Number(e.estimated_servings ?? 1),
    memo: e.memo ?? "",
    createdAt: e.created_at,
  }));

  // 9. ingredient_prices
  const ingredientPrices: IngredientPriceRecord[] = (ingPricesRes.data ?? []).map((ip) => ({
    id: ip.id,
    ingredientName: ip.ingredient_name,
    pricePer100gJpy: Number(ip.price_per_100g_jpy),
    purchasedPackagePriceJpy: numOrNull(ip.purchased_package_price_jpy) ?? undefined,
    purchasedPackageWeightG: numOrNull(ip.purchased_package_weight_g) ?? undefined,
    storeName: ip.store_name ?? undefined,
    purchasedAt: ip.purchased_at,
  }));

  // 10. favorite_meals
  const favorites: FavoriteMealRecord[] = (favRes.data ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    defaultMealType: f.default_meal_type,
    storeName: f.store_name ?? "",
    costCategory: f.cost_category,
    batchServings: numOrNull(f.batch_servings) ?? undefined,
    batchTotalCostJpy: numOrNull(f.batch_total_cost_jpy),
    itemsSnapshot: Array.isArray(f.items_snapshot) ? f.items_snapshot : [],
    totalCaloriesKcal: numOrNull(f.total_calories_kcal),
    totalProteinG: numOrNull(f.total_protein_g),
    totalFatG: numOrNull(f.total_fat_g),
    totalCarbG: numOrNull(f.total_carb_g),
    totalFiberG: numOrNull(f.total_fiber_g),
    totalSaltG: numOrNull(f.total_salt_g),
    estimatedCostJpy: numOrNull(f.estimated_cost_jpy),
    usageCount: Number(f.usage_count ?? 0),
  }));

  // 11. reports
  const reports: AnalysisReportRecord[] = (reportsRes.data ?? []).map((r) => ({
    id: r.id,
    periodType: r.period_type,
    periodStart: r.period_start,
    periodEnd: r.period_end,
    recordingRatePct: Number(r.recording_rate_pct ?? 0),
    recordedDays: Number(r.diet_summary?.recordedDays ?? 0),
    totalDays: Number(r.diet_summary?.totalDays ?? 0),
    dietSummary: r.diet_summary ?? {},
    nutritionSummary: r.nutrition_summary ?? {},
    costSummary: r.cost_summary ?? {},
    aiReview: r.ai_review ?? {},
    createdAt: r.created_at,
  }));

  // 12. api_usage_logs
  const apiUsageLogs: ApiUsageLogRecord[] = (apiLogsRes.data ?? []).map((l) => ({
    id: l.id,
    endpoint: l.endpoint,
    modelName: l.model_name,
    inputTokens: Number(l.input_tokens ?? 0),
    outputTokens: Number(l.output_tokens ?? 0),
    searchGrounded: Boolean(l.search_grounded),
    cacheHit: Boolean(l.cache_hit),
    estimatedCostJpy: Number(l.estimated_cost_jpy ?? 0),
    status: l.status,
    createdAt: l.created_at,
  }));

  return {
    profile,
    dietGoals,
    nutritionTarget,
    meals,
    dailyLogs,
    weights,
    expenses,
    ingredientPrices,
    favorites,
    reports,
    apiUsageLogs,
  };
}

// ============================================================================
// 個別書き込み・更新・削除ヘルパー
// ============================================================================

export async function saveDietGoalToSupabase(
  supabase: SupabaseClient,
  userId: string,
  goal: DietGoal
): Promise<void> {
  await supabase.from("diet_goals").update({ is_active: false }).eq("user_id", userId);
  await supabase.from("diet_goals").insert({
    id: goal.id,
    user_id: userId,
    is_active: true,
    start_date: goal.startDate,
    target_date: goal.targetDate,
    start_weight_kg: goal.startWeightKg,
    target_weight_kg: goal.targetWeightKg,
    bmr_kcal: goal.bmrKcal,
    bmr_formula: goal.bmrFormula,
    activity_factor: goal.activityFactor,
    tdee_kcal: goal.tdeeKcal,
    total_deficit_kcal: goal.totalDeficitKcal,
    daily_deficit_kcal: goal.dailyDeficitKcal,
    diet_deficit_kcal: goal.dietDeficitKcal,
    additional_exercise_kcal: goal.additionalExerciseKcal,
    target_daily_calories_kcal: goal.targetDailyCaloriesKcal,
    weekly_weight_loss_kg: goal.weeklyWeightLossKg,
    monthly_weight_loss_kg: goal.monthlyWeightLossKg,
    safety_status: goal.safetyStatus,
    safety_notes: goal.safetyNotes,
    change_reason: goal.changeReason ?? null,
  });
}

export async function saveNutritionTargetToSupabase(
  supabase: SupabaseClient,
  userId: string,
  target: NutritionTarget
): Promise<void> {
  await supabase.from("nutrition_targets").update({ is_active: false }).eq("user_id", userId);
  await supabase.from("nutrition_targets").insert({
    id: target.id,
    user_id: userId,
    is_active: true,
    pfc_mode: target.pfcMode,
    target_calories_kcal: target.targetCaloriesKcal,
    protein_ratio_pct: target.proteinRatioPct,
    fat_ratio_pct: target.fatRatioPct,
    carb_ratio_pct: target.carbRatioPct,
    protein_g: target.proteinG,
    fat_g: target.fatG,
    carb_g: target.carbG,
    weight_basis_type: target.weightBasisType ?? null,
    protein_g_per_kg: target.proteinGPerKg ?? null,
    fat_input_mode: target.fatInputMode ?? null,
    nutrient_rules: target.nutrientRules,
    reference_source: target.referenceSource,
  });
}

export async function saveMealToSupabase(
  supabase: SupabaseClient,
  userId: string,
  meal: MealRecord,
  expenseToCreate?: ExpenseRecord
): Promise<void> {
  const extraNutrients: Partial<NutrientValues> = {
    calcium: meal.totals.calcium,
    iron: meal.totals.iron,
    zinc: meal.totals.zinc,
    magnesium: meal.totals.magnesium,
    potassium: meal.totals.potassium,
    vitaminA: meal.totals.vitaminA,
    vitaminB1: meal.totals.vitaminB1,
    vitaminB2: meal.totals.vitaminB2,
    vitaminB6: meal.totals.vitaminB6,
    vitaminB12: meal.totals.vitaminB12,
    vitaminC: meal.totals.vitaminC,
    vitaminD: meal.totals.vitaminD,
    vitaminE: meal.totals.vitaminE,
    folate: meal.totals.folate,
    cholesterol: meal.totals.cholesterol,
    water: meal.totals.water,
    alcohol: meal.totals.alcohol,
  };

  // 1. meals 本体（batch_servingsカラムは0002適用前でも落ちないようフォールバック）
  const mealPayload: Record<string, unknown> = {
    id: meal.id,
    user_id: userId,
    eaten_at: meal.eatenAt,
    meal_date: meal.mealDate,
    meal_type: meal.mealType,
    title: meal.title,
    store_name: meal.storeName || null,
    cost_category: meal.costCategory,
    official_calories_kcal: meal.totals.officialCalories,
    pfc_calculated_calories_kcal: meal.totals.pfcCalories,
    total_protein_g: meal.totals.protein,
    total_fat_g: meal.totals.fat,
    total_carb_g: meal.totals.carb,
    total_sugar_g: meal.totals.sugar,
    total_fiber_g: meal.totals.fiber,
    total_salt_g: meal.totals.salt,
    total_saturated_fat_g: meal.totals.saturatedFat,
    extra_nutrients: extraNutrients,
    is_confirmed: meal.isConfirmed,
    has_estimated_values: meal.hasEstimatedValues,
    consumption_ratio: meal.consumptionRatio,
    actual_paid_jpy: meal.actualPaidJpy,
    consumed_cost_jpy: meal.consumedCostJpy,
    cost_source: meal.costSource,
    notes: meal.notes || null,
    is_favorite: meal.isFavorite,
  };
  if (meal.batchServings !== undefined) {
    mealPayload.batch_servings = meal.batchServings;
  }

  let { error: mealErr } = await supabase.from("meals").insert(mealPayload);
  if (mealErr && mealErr.message.includes("batch_servings")) {
    delete mealPayload.batch_servings;
    ({ error: mealErr } = await supabase.from("meals").insert(mealPayload));
  }
  if (mealErr) throw new Error(mealErr.message);

  // 2. meal_items & nutrition_records
  if (meal.items.length > 0) {
    const itemRows = meal.items.map((it, idx) => ({
      id: it.id,
      user_id: userId,
      meal_id: meal.id,
      name: it.name,
      item_kind: it.itemKind,
      cooking_state: it.cookingState,
      cooking_method: it.cookingMethod ?? null,
      base_weight_g: it.baseWeightG,
      portion_multiplier: it.portionMultiplier,
      consumed_ratio: it.consumedRatio,
      effective_weight_g: it.effectiveWeightG,
      nutrition_source_priority: it.nutritionSourcePriority,
      nutrition_source_label: it.nutritionSourceLabel,
      is_estimated: it.isEstimated,
      estimated_cost_jpy: it.estimatedCostJpy,
      cost_source: it.costSource,
      sort_order: idx,
    }));
    await supabase.from("meal_items").insert(itemRows);

    const nutRows = meal.items.map((it) => ({
      user_id: userId,
      meal_item_id: it.id,
      official_calories_kcal: it.nutrients.officialCalories,
      pfc_calories_kcal: it.nutrients.pfcCalories,
      protein_g: it.nutrients.protein,
      fat_g: it.nutrients.fat,
      carb_g: it.nutrients.carb,
      sugar_g: it.nutrients.sugar,
      fiber_g: it.nutrients.fiber,
      salt_g: it.nutrients.salt,
      saturated_fat_g: it.nutrients.saturatedFat,
      calcium_mg: it.nutrients.calcium,
      iron_mg: it.nutrients.iron,
      zinc_mg: it.nutrients.zinc,
      magnesium_mg: it.nutrients.magnesium,
      potassium_mg: it.nutrients.potassium,
      vitamin_a_ug: it.nutrients.vitaminA,
      vitamin_b1_mg: it.nutrients.vitaminB1,
      vitamin_b2_mg: it.nutrients.vitaminB2,
      vitamin_b6_mg: it.nutrients.vitaminB6,
      vitamin_b12_ug: it.nutrients.vitaminB12,
      vitamin_c_mg: it.nutrients.vitaminC,
      vitamin_d_ug: it.nutrients.vitaminD,
      vitamin_e_mg: it.nutrients.vitaminE,
      folate_ug: it.nutrients.folate,
      cholesterol_mg: it.nutrients.cholesterol,
      water_g: it.nutrients.water,
      alcohol_g: it.nutrients.alcohol,
      nutrient_sources: { label: it.nutritionSourceLabel, url: it.sourceUrl ?? null },
    }));
    await supabase.from("nutrition_records").insert(nutRows);
  }

  // 3. meal_images（非公開Storage直接アップロード）
  for (let i = 0; i < meal.images.length; i++) {
    const img = meal.images[i];
    const storagePath = `${userId}/${meal.id}/${i}.jpg`;
    if (img.previewUrl && img.previewUrl.startsWith("data:")) {
      try {
        await uploadMealImageToStorage(supabase, storagePath, img.previewUrl);
      } catch {
        // 画像アップロード失敗しても食事記録本体は保持
      }
    }
    await supabase.from("meal_images").insert({
      id: img.id,
      user_id: userId,
      meal_id: meal.id,
      storage_path: storagePath,
      image_sha256: img.imageSha256,
      image_kind: img.imageKind,
      dish_group_id: img.dishGroupId ?? null,
      is_duplicate_angle: img.isDuplicateAngle,
      captured_at: img.capturedAt ?? null,
    });
  }

  // 4. meal_costs（消費原価）
  await supabase.from("meal_costs").upsert(
    {
      user_id: userId,
      meal_id: meal.id,
      cost_date: meal.mealDate,
      category: meal.costCategory,
      consumed_cost_jpy: meal.consumedCostJpy,
      cost_source: meal.costSource,
    },
    { onConflict: "meal_id" }
  );

  // 5. daily_logs
  await supabase.from("daily_logs").upsert(
    {
      user_id: userId,
      log_date: meal.mealDate,
      status: "recorded",
      note: "",
    },
    { onConflict: "user_id,log_date" }
  );

  // 6. expenses（実支払が伴う場合）
  if (expenseToCreate) {
    await saveExpenseToSupabase(supabase, userId, expenseToCreate);
  }
}

export async function updateMealInSupabase(
  supabase: SupabaseClient,
  userId: string,
  meal: MealRecord
): Promise<void> {
  await supabase
    .from("meals")
    .update({
      eaten_at: meal.eatenAt,
      meal_date: meal.mealDate,
      meal_type: meal.mealType,
      title: meal.title,
      store_name: meal.storeName || null,
      cost_category: meal.costCategory,
      actual_paid_jpy: meal.actualPaidJpy,
      consumed_cost_jpy: meal.consumedCostJpy,
      notes: meal.notes || null,
    })
    .eq("id", meal.id)
    .eq("user_id", userId);

  await supabase
    .from("expenses")
    .update({
      spent_date: meal.mealDate,
      category: meal.costCategory,
      store_name: meal.storeName || null,
      description: meal.title,
      amount_jpy: meal.actualPaidJpy,
    })
    .eq("meal_id", meal.id)
    .eq("user_id", userId);
}

export async function deleteMealFromSupabase(
  supabase: SupabaseClient,
  userId: string,
  mealId: string
): Promise<void> {
  const { data: imgs } = await supabase
    .from("meal_images")
    .select("storage_path")
    .eq("meal_id", mealId)
    .eq("user_id", userId);

  if (imgs && imgs.length > 0) {
    const paths = imgs.map((i) => i.storage_path).filter(Boolean);
    if (paths.length > 0) {
      await supabase.storage.from("meal-images").remove(paths);
    }
  }

  await supabase.from("expenses").delete().eq("meal_id", mealId).eq("user_id", userId);
  await supabase.from("meals").delete().eq("id", mealId).eq("user_id", userId);
}

export async function saveDailyLogToSupabase(
  supabase: SupabaseClient,
  userId: string,
  logDate: string,
  status: DailyLogRecord["status"],
  note: string
): Promise<void> {
  await supabase.from("daily_logs").upsert(
    { user_id: userId, log_date: logDate, status, note },
    { onConflict: "user_id,log_date" }
  );
}

export async function saveWeightToSupabase(
  supabase: SupabaseClient,
  userId: string,
  record: WeightRecord
): Promise<void> {
  await supabase.from("weight_records").insert({
    id: record.id,
    user_id: userId,
    measured_at: record.measuredAt,
    measured_date: record.measuredDate,
    weight_kg: record.weightKg,
    body_fat_pct: record.bodyFatPct,
    muscle_mass_kg: record.muscleMassKg,
    waist_cm: record.waistCm,
    memo: record.memo || null,
  });
  await supabase
    .from("profiles")
    .update({
      current_weight_kg: record.weightKg,
      ...(record.bodyFatPct !== null ? { body_fat_pct: record.bodyFatPct } : {}),
    })
    .eq("id", userId);
}

export async function deleteWeightFromSupabase(
  supabase: SupabaseClient,
  userId: string,
  id: string
): Promise<void> {
  await supabase.from("weight_records").delete().eq("id", id).eq("user_id", userId);
}

export async function saveExpenseToSupabase(
  supabase: SupabaseClient,
  userId: string,
  expense: ExpenseRecord
): Promise<void> {
  await supabase.from("expenses").insert({
    id: expense.id,
    user_id: userId,
    meal_id: expense.mealId ?? null,
    spent_date: expense.spentDate,
    category: expense.category,
    store_name: expense.storeName || null,
    description: expense.description,
    amount_jpy: expense.amountJpy,
    price_source: expense.priceSource,
    is_bulk_grocery: expense.isBulkGrocery,
    estimated_servings: expense.estimatedServings,
    memo: expense.memo || null,
  });
}

export async function deleteExpenseFromSupabase(
  supabase: SupabaseClient,
  userId: string,
  id: string
): Promise<void> {
  await supabase.from("expenses").delete().eq("id", id).eq("user_id", userId);
}

export async function upsertIngredientPriceToSupabase(
  supabase: SupabaseClient,
  userId: string,
  record: IngredientPriceRecord
): Promise<void> {
  await supabase.from("ingredient_prices").upsert(
    {
      id: record.id,
      user_id: userId,
      ingredient_name: record.ingredientName,
      price_per_100g_jpy: record.pricePer100gJpy,
      purchased_package_price_jpy: record.purchasedPackagePriceJpy ?? null,
      purchased_package_weight_g: record.purchasedPackageWeightG ?? null,
      store_name: record.storeName ?? null,
      purchased_at: record.purchasedAt,
    },
    { onConflict: "user_id,ingredient_name" }
  );
}

export async function upsertFavoriteMealToSupabase(
  supabase: SupabaseClient,
  userId: string,
  fav: FavoriteMealRecord
): Promise<void> {
  const payload: Record<string, unknown> = {
    id: fav.id,
    user_id: userId,
    name: fav.name,
    default_meal_type: fav.defaultMealType,
    store_name: fav.storeName || null,
    cost_category: fav.costCategory,
    items_snapshot: fav.itemsSnapshot,
    total_calories_kcal: fav.totalCaloriesKcal,
    total_protein_g: fav.totalProteinG,
    total_fat_g: fav.totalFatG,
    total_carb_g: fav.totalCarbG,
    estimated_cost_jpy: fav.estimatedCostJpy,
    usage_count: fav.usageCount,
    batch_servings: fav.batchServings ?? null,
    batch_total_cost_jpy: fav.batchTotalCostJpy ?? null,
    total_fiber_g: fav.totalFiberG ?? null,
    total_salt_g: fav.totalSaltG ?? null,
  };

  let { error } = await supabase.from("favorite_meals").upsert(payload, { onConflict: "id" });
  if (error && error.message.includes("batch_servings")) {
    delete payload.batch_servings;
    delete payload.batch_total_cost_jpy;
    delete payload.total_fiber_g;
    delete payload.total_salt_g;
    ({ error } = await supabase.from("favorite_meals").upsert(payload, { onConflict: "id" }));
  }
  if (error) throw new Error(error.message);
}

export async function deleteFavoriteMealFromSupabase(
  supabase: SupabaseClient,
  userId: string,
  id: string
): Promise<void> {
  await supabase.from("favorite_meals").delete().eq("id", id).eq("user_id", userId);
}

export async function saveReportToSupabase(
  supabase: SupabaseClient,
  userId: string,
  report: AnalysisReportRecord
): Promise<void> {
  await supabase.from("reports").upsert(
    {
      id: report.id,
      user_id: userId,
      period_type: report.periodType,
      period_start: report.periodStart,
      period_end: report.periodEnd,
      recording_rate_pct: report.recordingRatePct,
      diet_summary: {
        ...report.dietSummary,
        recordedDays: report.recordedDays,
        totalDays: report.totalDays,
      },
      nutrition_summary: report.nutritionSummary,
      cost_summary: report.costSummary,
      ai_review: report.aiReview,
    },
    { onConflict: "user_id,period_type,period_start,period_end" }
  );
}
