"use client";

import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from "react";
import type {
  AnalysisReportRecord,
  ApiUsageLogRecord,
  DailyLogRecord,
  DietGoal,
  ExpenseRecord,
  FavoriteMealRecord,
  IngredientPriceRecord,
  MealRecord,
  NutritionTarget,
  UserProfile,
  WeightRecord,
} from "@/types/domain";
import { isLocalPreviewAllowed, isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  deleteExpenseFromSupabase,
  deleteFavoriteMealFromSupabase,
  deleteMealFromSupabase,
  deleteWeightFromSupabase,
  hydrateAllFromSupabase,
  saveDailyLogToSupabase,
  saveDietGoalToSupabase,
  saveExpenseToSupabase,
  saveMealToSupabase,
  saveNutritionTargetToSupabase,
  saveReportToSupabase,
  saveWeightToSupabase,
  updateMealInSupabase,
  upsertFavoriteMealToSupabase,
  upsertIngredientPriceToSupabase,
} from "./supabase-repo";
import { buildVerificationSampleDataset, createEmptyProfile } from "./sample-data";
import { calculateAge, toTokyoDateString } from "@/lib/domain/date-utils";
import { runDietSimulation } from "@/lib/domain/diet-simulation";
import { calculateAutoPfcTarget } from "@/lib/domain/pfc";
import { buildDri2025NutrientRules } from "@/lib/domain/nutrition";
import { generateId } from "@/lib/utils";

const LOCAL_STORAGE_KEY = "meal_compass_local_preview_v1";

export interface AppDataState {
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
  isSampleLoaded: boolean;
}

function buildInitialState(email = "", userId = "local-preview-user"): AppDataState {
  const profile = createEmptyProfile(email, userId);
  const today = toTokyoDateString();
  const age = calculateAge(profile.birthDate, today);
  const sim = runDietSimulation({
    age,
    biologicalSex: profile.biologicalSex,
    heightCm: profile.heightCm,
    currentWeightKg: profile.currentWeightKg,
    targetWeightKg: profile.targetWeightKg,
    targetDate: profile.targetDate,
    workActivityLevel: profile.workActivityLevel,
    averageDailySteps: profile.averageDailySteps,
    exerciseDaysPerWeek: profile.exerciseDaysPerWeek,
    exerciseMinutesPerSession: profile.exerciseMinutesPerSession,
  });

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
    id: generateId(),
    userId,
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

  return {
    profile,
    dietGoals: [],
    nutritionTarget,
    meals: [],
    dailyLogs: [],
    weights: [],
    expenses: [],
    ingredientPrices: [],
    favorites: [],
    reports: [],
    apiUsageLogs: [],
    isSampleLoaded: false,
  };
}

interface AppStoreContextValue {
  state: AppDataState;
  isLoading: boolean;
  isSupabaseMode: boolean;
  isLocalPreviewMode: boolean;
  isOnline: boolean;
  activeGoal: DietGoal | null;
  currentMonthApiCostJpy: number;
  currentMonthApiCalls: number;
  updateProfile: (updater: Partial<UserProfile>) => Promise<void>;
  saveDietGoal: (goal: DietGoal) => Promise<void>;
  saveNutritionTarget: (target: NutritionTarget) => Promise<void>;
  addMeal: (meal: MealRecord, createExpense?: boolean) => Promise<void>;
  updateMeal: (meal: MealRecord) => Promise<void>;
  deleteMeal: (mealId: string) => Promise<void>;
  duplicateMeal: (mealId: string, newDate?: string) => Promise<void>;
  setDailyLogStatus: (logDate: string, status: DailyLogRecord["status"], note?: string) => Promise<void>;
  addWeight: (record: WeightRecord) => Promise<void>;
  deleteWeight: (id: string) => Promise<void>;
  addExpense: (expense: ExpenseRecord) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
  upsertIngredientPrice: (record: IngredientPriceRecord) => Promise<void>;
  addFavoriteMeal: (fav: FavoriteMealRecord) => Promise<void>;
  deleteFavoriteMeal: (id: string) => Promise<void>;
  addReport: (report: AnalysisReportRecord) => Promise<void>;
  recordApiUsage: (log: Omit<ApiUsageLogRecord, "id" | "createdAt">) => void;
  loadVerificationSample: () => void;
  resetAllData: () => Promise<void>;
  exportBackupJson: () => string;
  importBackupJson: (jsonStr: string) => { ok: boolean; error?: string };
}

const AppStoreContext = createContext<AppStoreContextValue | null>(null);

export function AppStoreProvider({ children }: { children: React.ReactNode }) {
  const isSupabaseMode = isSupabaseConfigured();
  const isLocalPreviewMode = !isSupabaseMode && isLocalPreviewAllowed();

  const [state, setState] = useState<AppDataState>(() => buildInitialState());
  const [isLoading, setIsLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // 初期データ読み込み（本番時は全テーブルをSupabaseからhydrate＋非公開写真署名URL取得）
  useEffect(() => {
    let active = true;
    async function hydrate() {
      try {
        if (isSupabaseMode) {
          const supabase = createSupabaseBrowserClient();
          if (supabase) {
            const {
              data: { user },
            } = await supabase.auth.getUser();
            if (user && active) {
              const fallback = buildInitialState(user.email ?? "", user.id);
              const loaded = await hydrateAllFromSupabase(
                supabase,
                user.id,
                user.email ?? "",
                fallback.profile,
                fallback.nutritionTarget
              );
              if (active) {
                setState({
                  ...loaded,
                  isSampleLoaded: false,
                });
              }
            }
          }
        } else if (typeof window !== "undefined") {
          const saved = window.localStorage.getItem(LOCAL_STORAGE_KEY);
          if (saved && active) {
            const parsed = JSON.parse(saved) as AppDataState;
            if (parsed && parsed.profile) {
              setState(parsed);
            }
          }
        }
      } catch (err) {
        console.error("[AppStore] hydrate failed", err);
      } finally {
        if (active) setIsLoading(false);
      }
    }
    hydrate();
    return () => {
      active = false;
    };
  }, [isSupabaseMode]);

  const persistLocal = useCallback(
    (next: AppDataState) => {
      if (!isSupabaseMode && typeof window !== "undefined") {
        try {
          window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // 容量超過時は無視
        }
      }
    },
    [isSupabaseMode]
  );

  const commitState = useCallback(
    (updater: (prev: AppDataState) => AppDataState) => {
      setState((prev) => {
        const next = updater(prev);
        persistLocal(next);
        return next;
      });
    },
    [persistLocal]
  );

  const getAuthedSupabase = useCallback(async () => {
    if (!isSupabaseMode) return null;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return null;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    return { supabase, userId: user.id, email: user.email ?? "" };
  }, [isSupabaseMode]);

  const updateProfile = useCallback(
    async (updater: Partial<UserProfile>) => {
      const updatedAt = new Date().toISOString();
      commitState((prev) => ({
        ...prev,
        profile: { ...prev.profile, ...updater, updatedAt },
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        const merged = { ...state.profile, ...updater };
        await ctx.supabase.from("profiles").upsert({
          id: ctx.userId,
          email: ctx.email || merged.email,
          display_name: merged.displayName,
          onboarding_completed: merged.onboardingCompleted,
          birth_date: merged.birthDate,
          biological_sex: merged.biologicalSex,
          height_cm: merged.heightCm,
          current_weight_kg: merged.currentWeightKg,
          body_fat_pct: merged.bodyFatPct,
          target_weight_kg: merged.targetWeightKg,
          target_date: merged.targetDate,
          work_activity_level: merged.workActivityLevel,
          exercise_days_per_week: merged.exerciseDaysPerWeek,
          exercise_minutes_per_session: merged.exerciseMinutesPerSession,
          exercise_description: merged.exerciseDescription,
          average_daily_steps: merged.averageDailySteps,
          average_sleep_hours: merged.averageSleepHours,
          usual_meals_per_day: merged.usualMealsPerDay,
          favorite_foods: merged.favoriteFoods,
          disliked_foods: merged.dislikedFoods,
          allergies: merged.allergies,
          dietary_restrictions: merged.dietaryRestrictions,
          home_cooking_frequency: merged.homeCookingFrequency,
          dining_out_frequency: merged.diningOutFrequency,
          convenience_store_frequency: merged.convenienceStoreFrequency,
          preferred_convenience_stores: merged.preferredConvenienceStores,
          preferred_restaurant_chains: merged.preferredRestaurantChains,
          prefecture: merged.prefecture,
          monthly_food_budget_jpy: merged.monthlyFoodBudgetJpy,
          per_meal_budget_jpy: merged.perMealBudgetJpy,
          health_preferences: merged.healthPreferences,
          monthly_api_budget_jpy: merged.monthlyApiBudgetJpy,
          stop_ai_on_budget_reached: merged.stopAiOnBudgetReached,
          ai_image_consent_accepted: merged.aiImageConsentAccepted,
          ai_image_consent_at: merged.aiImageConsentAccepted ? updatedAt : null,
          google_sheet_id: merged.googleSheetId || null,
          auto_sync_sheets: merged.autoSyncSheets,
        });
      }
    },
    [commitState, getAuthedSupabase, state.profile]
  );

  const saveDietGoal = useCallback(
    async (goal: DietGoal) => {
      commitState((prev) => ({
        ...prev,
        dietGoals: [
          { ...goal, isActive: true },
          ...prev.dietGoals.map((g) => ({ ...g, isActive: false })),
        ],
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await saveDietGoalToSupabase(ctx.supabase, ctx.userId, goal);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const saveNutritionTarget = useCallback(
    async (target: NutritionTarget) => {
      commitState((prev) => ({
        ...prev,
        nutritionTarget: { ...target, isActive: true },
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await saveNutritionTargetToSupabase(ctx.supabase, ctx.userId, target);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const addMeal = useCallback(
    async (meal: MealRecord, createExpense = false) => {
      const expenseToCreate: ExpenseRecord | undefined =
        createExpense && meal.actualPaidJpy !== null
          ? {
              id: generateId(),
              userId: meal.userId,
              mealId: meal.id,
              spentDate: meal.mealDate,
              category: meal.costCategory,
              storeName: meal.storeName,
              description: meal.title,
              amountJpy: meal.actualPaidJpy,
              priceSource: meal.costSource,
              isBulkGrocery: false,
              estimatedServings: 1,
              memo: "",
              createdAt: new Date().toISOString(),
            }
          : undefined;

      commitState((prev) => ({
        ...prev,
        meals: [meal, ...prev.meals].sort((a, b) => b.eatenAt.localeCompare(a.eatenAt)),
        dailyLogs: [
          ...prev.dailyLogs.filter((l) => l.logDate !== meal.mealDate),
          { logDate: meal.mealDate, status: "recorded" as const, note: "" },
        ],
        expenses: expenseToCreate ? [expenseToCreate, ...prev.expenses] : prev.expenses,
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await saveMealToSupabase(ctx.supabase, ctx.userId, meal, expenseToCreate);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const updateMeal = useCallback(
    async (meal: MealRecord) => {
      commitState((prev) => ({
        ...prev,
        meals: prev.meals
          .map((m) => (m.id === meal.id ? { ...meal, updatedAt: new Date().toISOString() } : m))
          .sort((a, b) => b.eatenAt.localeCompare(a.eatenAt)),
        expenses: prev.expenses.map((e) =>
          e.mealId === meal.id
            ? {
                ...e,
                spentDate: meal.mealDate,
                category: meal.costCategory,
                storeName: meal.storeName,
                description: meal.title,
                amountJpy: meal.actualPaidJpy,
              }
            : e
        ),
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await updateMealInSupabase(ctx.supabase, ctx.userId, meal);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const deleteMeal = useCallback(
    async (mealId: string) => {
      commitState((prev) => ({
        ...prev,
        meals: prev.meals.filter((m) => m.id !== mealId),
        expenses: prev.expenses.filter((e) => e.mealId !== mealId),
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await deleteMealFromSupabase(ctx.supabase, ctx.userId, mealId);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const duplicateMeal = useCallback(
    async (mealId: string, newDate?: string) => {
      const target = state.meals.find((m) => m.id === mealId);
      if (!target) return;
      const dateStr = newDate ?? toTokyoDateString();
      const nowIso = new Date().toISOString();
      const copy: MealRecord = {
        ...target,
        id: generateId(),
        items: target.items.map((it) => ({ ...it, id: generateId() })),
        images: [],
        mealDate: dateStr,
        eatenAt: newDate ? `${newDate}T12:00:00+09:00` : nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await addMeal(copy, copy.actualPaidJpy !== null);
    },
    [addMeal, state.meals]
  );

  const setDailyLogStatus = useCallback(
    async (logDate: string, status: DailyLogRecord["status"], note = "") => {
      commitState((prev) => ({
        ...prev,
        dailyLogs: [
          ...prev.dailyLogs.filter((l) => l.logDate !== logDate),
          { logDate, status, note },
        ],
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await saveDailyLogToSupabase(ctx.supabase, ctx.userId, logDate, status, note);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const addWeight = useCallback(
    async (record: WeightRecord) => {
      commitState((prev) => {
        const nextWeights = [record, ...prev.weights].sort((a, b) =>
          b.measuredAt.localeCompare(a.measuredAt)
        );
        return {
          ...prev,
          weights: nextWeights,
          profile: {
            ...prev.profile,
            currentWeightKg: nextWeights[0]?.weightKg ?? prev.profile.currentWeightKg,
            bodyFatPct: nextWeights[0]?.bodyFatPct ?? prev.profile.bodyFatPct,
          },
        };
      });

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await saveWeightToSupabase(ctx.supabase, ctx.userId, record);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const deleteWeight = useCallback(
    async (id: string) => {
      commitState((prev) => ({
        ...prev,
        weights: prev.weights.filter((w) => w.id !== id),
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await deleteWeightFromSupabase(ctx.supabase, ctx.userId, id);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const addExpense = useCallback(
    async (expense: ExpenseRecord) => {
      commitState((prev) => ({
        ...prev,
        expenses: [expense, ...prev.expenses].sort((a, b) =>
          b.spentDate.localeCompare(a.spentDate)
        ),
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await saveExpenseToSupabase(ctx.supabase, ctx.userId, expense);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const deleteExpense = useCallback(
    async (id: string) => {
      commitState((prev) => ({
        ...prev,
        expenses: prev.expenses.filter((e) => e.id !== id),
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await deleteExpenseFromSupabase(ctx.supabase, ctx.userId, id);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const upsertIngredientPrice = useCallback(
    async (record: IngredientPriceRecord) => {
      commitState((prev) => ({
        ...prev,
        ingredientPrices: [
          record,
          ...prev.ingredientPrices.filter(
            (p) => p.ingredientName.toLowerCase() !== record.ingredientName.toLowerCase()
          ),
        ],
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await upsertIngredientPriceToSupabase(ctx.supabase, ctx.userId, record);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const addFavoriteMeal = useCallback(
    async (fav: FavoriteMealRecord) => {
      // 同名（＋同一分割数）のお気に入りが既に存在する場合は新規追加せず既存IDを上書き（重複防止）
      const normalizedName = fav.name.trim().toLowerCase();
      const existingBySameName = state.favorites.find(
        (f) =>
          f.id === fav.id ||
          (f.name.trim().toLowerCase() === normalizedName &&
            (f.batchServings ?? 1) === (fav.batchServings ?? 1))
      );

      const resolvedFav: FavoriteMealRecord = existingBySameName
        ? {
            ...fav,
            id: existingBySameName.id,
            usageCount: Math.max(existingBySameName.usageCount, fav.usageCount),
          }
        : fav;

      commitState((prev) => ({
        ...prev,
        favorites: [resolvedFav, ...prev.favorites.filter((f) => f.id !== resolvedFav.id)],
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await upsertFavoriteMealToSupabase(ctx.supabase, ctx.userId, resolvedFav);
      }
    },
    [commitState, getAuthedSupabase, state.favorites]
  );

  const deleteFavoriteMeal = useCallback(
    async (id: string) => {
      commitState((prev) => ({
        ...prev,
        favorites: prev.favorites.filter((f) => f.id !== id),
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await deleteFavoriteMealFromSupabase(ctx.supabase, ctx.userId, id);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const addReport = useCallback(
    async (report: AnalysisReportRecord) => {
      commitState((prev) => ({
        ...prev,
        reports: [report, ...prev.reports.filter((r) => r.id !== report.id)],
      }));

      const ctx = await getAuthedSupabase();
      if (ctx) {
        await saveReportToSupabase(ctx.supabase, ctx.userId, report);
      }
    },
    [commitState, getAuthedSupabase]
  );

  const recordApiUsage = useCallback(
    (log: Omit<ApiUsageLogRecord, "id" | "createdAt">) => {
      commitState((prev) => ({
        ...prev,
        apiUsageLogs: [
          {
            ...log,
            id: generateId(),
            createdAt: new Date().toISOString(),
          },
          ...prev.apiUsageLogs,
        ].slice(0, 500),
      }));
    },
    [commitState]
  );

  const loadVerificationSample = useCallback(() => {
    if (isSupabaseMode) return;
    const sample = buildVerificationSampleDataset();
    commitState(() => ({
      ...sample,
      reports: [],
      apiUsageLogs: [],
      isSampleLoaded: true,
    }));
  }, [commitState, isSupabaseMode]);

  const resetAllData = useCallback(async () => {
    try {
      await fetch("/api/account/delete-all", {
        method: "DELETE",
        headers: isLocalPreviewMode ? { "x-meal-compass-preview": "1" } : {},
      });
    } catch {
      // オフライン時もローカルはクリア
    }
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(LOCAL_STORAGE_KEY);
    }
    setState(buildInitialState());
  }, [isLocalPreviewMode]);

  const exportBackupJson = useCallback(() => {
    return JSON.stringify(
      {
        app: "Meal Compass",
        version: 1,
        exportedAt: new Date().toISOString(),
        data: state,
      },
      null,
      2
    );
  }, [state]);

  const importBackupJson = useCallback(
    (jsonStr: string): { ok: boolean; error?: string } => {
      try {
        const parsed = JSON.parse(jsonStr);
        const data = parsed?.data ?? parsed;
        if (!data?.profile || !Array.isArray(data?.meals)) {
          return { ok: false, error: "Meal Compass のバックアップJSON形式ではありません。" };
        }
        commitState(() => data as AppDataState);
        return { ok: true };
      } catch {
        return { ok: false, error: "JSONの解析に失敗しました。" };
      }
    },
    [commitState]
  );

  const activeGoal = useMemo(
    () => state.dietGoals.find((g) => g.isActive) ?? state.dietGoals[0] ?? null,
    [state.dietGoals]
  );

  const monthPrefix = toTokyoDateString().slice(0, 7);
  const currentMonthLogs = useMemo(
    () => state.apiUsageLogs.filter((l) => l.createdAt.startsWith(monthPrefix)),
    [state.apiUsageLogs, monthPrefix]
  );

  const currentMonthApiCostJpy = useMemo(
    () =>
      Math.round(
        currentMonthLogs.reduce((acc, l) => acc + (l.estimatedCostJpy || 0), 0) * 100
      ) / 100,
    [currentMonthLogs]
  );

  const value: AppStoreContextValue = {
    state,
    isLoading,
    isSupabaseMode,
    isLocalPreviewMode,
    isOnline,
    activeGoal,
    currentMonthApiCostJpy,
    currentMonthApiCalls: currentMonthLogs.length,
    updateProfile,
    saveDietGoal,
    saveNutritionTarget,
    addMeal,
    updateMeal,
    deleteMeal,
    duplicateMeal,
    setDailyLogStatus,
    addWeight,
    deleteWeight,
    addExpense,
    deleteExpense,
    upsertIngredientPrice,
    addFavoriteMeal,
    deleteFavoriteMeal,
    addReport,
    recordApiUsage,
    loadVerificationSample,
    resetAllData,
    exportBackupJson,
    importBackupJson,
  };

  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
}

export function useAppStore() {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error("useAppStore must be used inside AppStoreProvider");
  return ctx;
}
