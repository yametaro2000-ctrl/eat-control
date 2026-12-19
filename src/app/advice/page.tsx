"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  CheckCircle2,
  Eye,
  Loader2,
  ChefHat,
  Store,
  Utensils,
  ShieldAlert,
  MessageCircleQuestion,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/primitives";
import { useAppStore } from "@/lib/data/store";
import { useNutritionChat } from "@/components/chat/NutritionChatProvider";
import { toTokyoDateString } from "@/lib/domain/date-utils";
import {
  BASELINE_MEAL_CANDIDATES,
  mapCandidateToMealCategory,
  rankMealSuggestions,
  type AdviceFilterKey,
  type RankedMealSuggestion,
} from "@/lib/domain/meal-ranking";
import { calculatePfcRemainingStatus, formatOneDecimal } from "@/lib/domain/pfc";
import { recalculateMealItem, sumNutrients } from "@/lib/domain/nutrition";
import { createEmptyNutrients } from "@/lib/domain/food-master-data";
import { formatYen, generateId } from "@/lib/utils";
import type { MealRecord } from "@/types/domain";

const FILTER_BUTTONS: Array<{ key: AdviceFilterKey; label: string }> = [
  { key: "under_500", label: "500円以内" },
  { key: "under_1000", label: "1,000円以内" },
  { key: "high_protein", label: "高たんぱく" },
  { key: "low_fat", label: "低脂質" },
  { key: "low_salt", label: "塩分控えめ" },
  { key: "high_fiber", label: "食物繊維重視" },
  { key: "no_cook", label: "調理不要" },
  { key: "under_10_min", label: "10分以内で作れる" },
  { key: "convenience_only", label: "コンビニ限定" },
  { key: "dining_out_only", label: "外食限定" },
  { key: "home_cooking_only", label: "自炊限定" },
];

const PATTERN_META = {
  home_cooking: { label: "1. 自炊する場合", icon: ChefHat },
  convenience_store: { label: "2. コンビニで購入する場合", icon: Store },
  dining_out: { label: "3. 外食する場合", icon: Utensils },
};

export default function AdvicePage() {
  const router = useRouter();
  const { state, isLocalPreviewMode, addMeal, recordApiUsage } = useAppStore();
  const { openChat } = useNutritionChat();

  const today = toTokyoDateString();
  const [filters, setFilters] = useState<AdviceFilterKey[]>([]);
  const [remainingMealsCount, setRemainingMealsCount] = useState<number>(1);
  const [aiRanked, setAiRanked] = useState<RankedMealSuggestion[] | null>(null);
  const [evaluationText, setEvaluationText] = useState<string>("");
  const [nextFocusText, setNextFocusText] = useState<string>("");
  const [loadingAi, setLoadingAi] = useState<boolean>(false);
  const [previewSuggestion, setPreviewSuggestion] = useState<RankedMealSuggestion | null>(null);

  const todayMeals = useMemo(
    () => state.meals.filter((m) => m.mealDate === today),
    [state.meals, today]
  );
  const todayTotals = useMemo(
    () => sumNutrients(todayMeals.map((m) => m.totals)),
    [todayMeals]
  );

  const pfcStatus = useMemo(
    () =>
      calculatePfcRemainingStatus({
        target: {
          targetCaloriesKcal: state.nutritionTarget.targetCaloriesKcal,
          proteinG: state.nutritionTarget.proteinG,
          fatG: state.nutritionTarget.fatG,
          carbG: state.nutritionTarget.carbG,
          proteinRatioPct: state.nutritionTarget.proteinRatioPct,
          fatRatioPct: state.nutritionTarget.fatRatioPct,
          carbRatioPct: state.nutritionTarget.carbRatioPct,
        },
        actual: {
          proteinG: todayTotals.protein ?? 0,
          fatG: todayTotals.fat ?? 0,
          carbG: todayTotals.carb ?? 0,
          officialCaloriesKcal:
            todayTotals.officialCalories ?? todayTotals.pfcCalories ?? 0,
        },
      }),
    [state.nutritionTarget, todayTotals]
  );

  const localRanked = useMemo(
    () =>
      rankMealSuggestions({
        candidates: BASELINE_MEAL_CANDIDATES,
        profile: state.profile,
        target: state.nutritionTarget,
        todayTotals,
        remainingMealsCount,
        filters,
      }),
    [state.profile, state.nutritionTarget, todayTotals, remainingMealsCount, filters]
  );

  const displayedSuggestions = aiRanked ?? localRanked;

  const toggleFilter = (key: AdviceFilterKey) => {
    setAiRanked(null);
    setFilters((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleGenerateAiAdvice = async () => {
    setLoadingAi(true);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (isLocalPreviewMode) headers["x-meal-compass-preview"] = "1";

      const res = await fetch("/api/ai/advice", {
        method: "POST",
        headers,
        body: JSON.stringify({
          profile: state.profile,
          target: state.nutritionTarget,
          todayTotals,
          remainingMealsCount,
          filters,
          useAi: true,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setAiRanked(data.rankedSuggestions ?? []);
        setEvaluationText(data.evaluation ?? "");
        setNextFocusText(data.nextMealFocus ?? "");
        if (data.usage) {
          recordApiUsage({ ...data.usage, searchGrounded: false, status: "success" });
        }
      }
    } finally {
      setLoadingAi(false);
    }
  };

  // 「このメニューを食べた」そのまま正式記録
  const handleRecordSuggestion = async (s: RankedMealSuggestion) => {
    const c = s.candidate;
    const nowIso = new Date().toISOString();
    const totalWeight = Math.max(
      100,
      c.ingredients.reduce((a, b) => a + b.weightG, 0)
    );
    const factor = 100 / totalWeight;
    const per100 = createEmptyNutrients();
    per100.officialCalories = c.caloriesKcal * factor;
    per100.protein = c.proteinG * factor;
    per100.fat = c.fatG * factor;
    per100.carb = c.carbG * factor;
    per100.fiber = c.fiberG * factor;
    per100.salt = c.saltG * factor;
    per100.saturatedFat = c.saturatedFatG * factor;

    const item = recalculateMealItem({
      id: generateId("item"),
      name: c.menuName,
      itemKind: "dish",
      cookingState: "cooked",
      baseWeightG: totalWeight,
      portionMultiplier: 1,
      consumedRatio: 1,
      effectiveWeightG: totalWeight,
      nutritionSourcePriority: 4,
      nutritionSourceLabel: "AI提案（プログラム栄養検証済み）",
      isEstimated: true,
      nutrientsPer100g: per100,
      nutrients: createEmptyNutrients(),
      estimatedCostJpy: c.estimatedCostJpy,
      costSource: "ai_estimate",
    });

    const hour = new Date().getHours();
    const mealType =
      hour < 10 ? "breakfast" : hour < 15 ? "lunch" : hour < 21 ? "dinner" : "late_night";

    const meal: MealRecord = {
      id: generateId("meal"),
      userId: state.profile.id,
      eatenAt: nowIso,
      mealDate: today,
      mealType,
      title: c.menuName,
      storeName: c.storeOrChain ?? (c.pattern === "home_cooking" ? "自炊" : ""),
      costCategory: mapCandidateToMealCategory(c.pattern),
      items: [item],
      images: [],
      totals: item.nutrients,
      isConfirmed: true,
      hasEstimatedValues: true,
      consumptionRatio: 1,
      actualPaidJpy: c.pattern === "home_cooking" ? null : c.estimatedCostJpy,
      consumedCostJpy: c.estimatedCostJpy,
      costSource: "ai_estimate",
      notes: `AI提案メニューから記録（${c.reason}）`,
      isFavorite: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await addMeal(meal, c.pattern !== "home_cooking");
    router.push("/");
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">AI食事アドバイス・次の1食提案</h1>
          <p className="text-xs text-muted-foreground">
            残りカロリーと残りPFCをプログラム再計算し、アレルギー最優先除外のうえでランキングします
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => openChat({ date: today })}
          >
            <MessageCircleQuestion className="h-4 w-4" /> AIチャットで質問する
          </Button>
          <Button onClick={handleGenerateAiAdvice} disabled={loadingAi}>
            {loadingAi ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> AI提案を生成中...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" /> AIで最新提案を作成
              </>
            )}
          </Button>
        </div>
      </div>

      {/* 現在の残りカロリー・残りPFCサマリー */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl bg-secondary/50 p-2.5">
              <div className="text-muted-foreground">残りカロリー</div>
              <div className="text-lg font-bold">
                {pfcStatus.excessCaloriesKcal > 0
                  ? `超過 +${Math.round(pfcStatus.excessCaloriesKcal)}`
                  : `${Math.round(pfcStatus.remainingCaloriesKcal)}`}{" "}
                kcal
              </div>
            </div>
            <div className="rounded-xl bg-blue-50 dark:bg-blue-950/30 p-2.5">
              <div className="text-blue-700 dark:text-blue-300">残り P（たんぱく質）</div>
              <div className="text-lg font-bold text-blue-600 dark:text-blue-400">
                {pfcStatus.protein.excessG > 0
                  ? `超過 +${formatOneDecimal(pfcStatus.protein.excessG)}g`
                  : `${formatOneDecimal(pfcStatus.protein.remainingG)}g`}
              </div>
            </div>
            <div className="rounded-xl bg-orange-50 dark:bg-orange-950/30 p-2.5">
              <div className="text-orange-700 dark:text-orange-300">残り F（脂質）</div>
              <div className="text-lg font-bold text-orange-600 dark:text-orange-400">
                {pfcStatus.fat.excessG > 0
                  ? `超過 +${formatOneDecimal(pfcStatus.fat.excessG)}g`
                  : `${formatOneDecimal(pfcStatus.fat.remainingG)}g`}
              </div>
            </div>
            <div className="rounded-xl bg-green-50 dark:bg-green-950/30 p-2.5">
              <div className="text-green-700 dark:text-green-300">残り C（炭水化物）</div>
              <div className="text-lg font-bold text-green-600 dark:text-green-400">
                {pfcStatus.carb.excessG > 0
                  ? `超過 +${formatOneDecimal(pfcStatus.carb.excessG)}g`
                  : `${formatOneDecimal(pfcStatus.carb.remainingG)}g`}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">今日の残り食事予定回数：</span>
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRemainingMealsCount(n)}
                  className={`px-2.5 py-1 rounded-lg border font-semibold ${
                    remainingMealsCount === n
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card"
                  }`}
                >
                  あと{n}食
                </button>
              ))}
            </div>
            {state.profile.allergies.length > 0 && (
              <Badge variant="danger">
                <ShieldAlert className="h-3 w-3" /> 除外アレルギー：
                {state.profile.allergies.join("・")}
              </Badge>
            )}
          </div>

          {pfcStatus.excessCaloriesKcal > 0 && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 p-2.5 text-xs text-amber-800 dark:text-amber-200">
              すでに目標カロリーを上回っていますが、極端な絶食や翌日の過度な食事制限は推奨しません。消化に良く低脂質で軽めな選択肢を優先表示しています。
            </div>
          )}

          {(evaluationText || nextFocusText) && (
            <div className="rounded-xl bg-accent/60 p-3 text-xs space-y-1">
              {evaluationText && <p className="font-medium">{evaluationText}</p>}
              {nextFocusText && <p className="text-muted-foreground">次のポイント：{nextFocusText}</p>}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 11種類の絞り込みボタン */}
      <div className="flex flex-wrap gap-1.5">
        {FILTER_BUTTONS.map((btn) => {
          const active = filters.includes(btn.key);
          return (
            <button
              key={btn.key}
              type="button"
              onClick={() => toggleFilter(btn.key)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium border transition ${
                active
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-muted-foreground hover:bg-secondary/60"
              }`}
            >
              {btn.label}
            </button>
          );
        })}
        {filters.length > 0 && (
          <button
            type="button"
            onClick={() => setFilters([])}
            className="text-xs text-primary underline px-2"
          >
            クリア
          </button>
        )}
      </div>

      {/* 仮シミュレーションプレビュー（実際の食事ログは変更しない） */}
      {previewSuggestion && (
        <Card className="border-blue-400 bg-blue-50/40 dark:bg-blue-950/20">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm">
                  仮シミュレーション：「{previewSuggestion.candidate.menuName}」を食べた場合
                </CardTitle>
                <CardDescription>
                  実際の食事記録はまだ変更されていません。1日合計の変化をプレビューしています。
                </CardDescription>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setPreviewSuggestion(null)}>
                閉じる
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className="rounded-xl bg-card border p-2.5">
                <div className="text-muted-foreground">食後の1日カロリー</div>
                <div className="text-base font-bold">
                  {previewSuggestion.afterEatingSummary.totalCaloriesKcal} kcal
                </div>
                <div className="text-[10px] text-muted-foreground">
                  残り{" "}
                  {previewSuggestion.afterEatingSummary.remainingCaloriesAfter >= 0
                    ? `${previewSuggestion.afterEatingSummary.remainingCaloriesAfter}kcal`
                    : `超過${Math.abs(previewSuggestion.afterEatingSummary.remainingCaloriesAfter)}kcal`}
                </div>
              </div>
              <div className="rounded-xl bg-card border p-2.5">
                <div className="text-blue-600 font-semibold">食後 P</div>
                <div className="text-base font-bold">
                  {formatOneDecimal(previewSuggestion.afterEatingSummary.totalProteinG)}g
                </div>
                <div className="text-[10px]">
                  比率 {formatOneDecimal(previewSuggestion.afterEatingSummary.pfcRatioPct.protein)}%
                </div>
              </div>
              <div className="rounded-xl bg-card border p-2.5">
                <div className="text-orange-600 font-semibold">食後 F</div>
                <div className="text-base font-bold">
                  {formatOneDecimal(previewSuggestion.afterEatingSummary.totalFatG)}g
                </div>
                <div className="text-[10px]">
                  比率 {formatOneDecimal(previewSuggestion.afterEatingSummary.pfcRatioPct.fat)}%
                </div>
              </div>
              <div className="rounded-xl bg-card border p-2.5">
                <div className="text-green-600 font-semibold">食後 C</div>
                <div className="text-base font-bold">
                  {formatOneDecimal(previewSuggestion.afterEatingSummary.totalCarbG)}g
                </div>
                <div className="text-[10px]">
                  比率 {formatOneDecimal(previewSuggestion.afterEatingSummary.pfcRatioPct.carb)}%
                </div>
              </div>
              <div className="rounded-xl bg-card border p-2.5">
                <div className="text-muted-foreground">食後 塩分 / 食物繊維</div>
                <div className="text-sm font-bold">
                  {formatOneDecimal(previewSuggestion.afterEatingSummary.totalSaltG)}g /{" "}
                  {formatOneDecimal(previewSuggestion.afterEatingSummary.totalFiberG)}g
                </div>
                <div className="text-[10px] text-muted-foreground">
                  追加食費 {formatYen(previewSuggestion.candidate.estimatedCostJpy)}
                </div>
              </div>
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={() => handleRecordSuggestion(previewSuggestion)}>
                <CheckCircle2 className="h-4 w-4" /> このメニューを食べた（そのまま記録）
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 3パターン別の提案カード（自炊 / コンビニ / 外食） */}
      {(["home_cooking", "convenience_store", "dining_out"] as const).map((pattern) => {
        const list = displayedSuggestions.filter((s) => s.candidate.pattern === pattern);
        const meta = PATTERN_META[pattern];
        const Icon = meta.icon;

        return (
          <div key={pattern} className="space-y-2.5">
            <h2 className="text-sm font-bold flex items-center gap-1.5">
              <Icon className="h-4 w-4 text-primary" /> {meta.label}（{list.length}件）
            </h2>

            {list.length === 0 ? (
              <Card>
                <CardContent className="p-4 text-xs text-muted-foreground">
                  現在の絞り込み条件・アレルギー設定に一致する候補がありません。絞り込みを緩めてお試しください。
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {list.map((s) => {
                  const c = s.candidate;
                  return (
                    <Card key={c.id} className="flex flex-col justify-between">
                      <CardContent className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Badge variant="default">PFC適合 {s.score}点</Badge>
                              {s.matchTags.map((t) => (
                                <Badge key={t} variant="secondary">
                                  {t}
                                </Badge>
                              ))}
                            </div>
                            <h3 className="text-base font-bold mt-1">{c.menuName}</h3>
                            {c.storeOrChain && (
                              <div className="text-[11px] text-muted-foreground">
                                店舗目安：{c.storeOrChain}
                              </div>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-base font-bold">{c.caloriesKcal} kcal</div>
                            <div className="text-xs font-semibold text-primary">
                              {formatYen(c.estimatedCostJpy)}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-5 gap-1 text-center text-[11px] rounded-xl bg-secondary/50 p-2">
                          <div>
                            <div className="text-blue-600 font-bold">P</div>
                            <div>{c.proteinG}g</div>
                          </div>
                          <div>
                            <div className="text-orange-600 font-bold">F</div>
                            <div>{c.fatG}g</div>
                          </div>
                          <div>
                            <div className="text-green-600 font-bold">C</div>
                            <div>{c.carbG}g</div>
                          </div>
                          <div>
                            <div className="text-muted-foreground font-bold">繊維</div>
                            <div>{c.fiberG}g</div>
                          </div>
                          <div>
                            <div className="text-muted-foreground font-bold">塩分</div>
                            <div>{c.saltG}g</div>
                          </div>
                        </div>

                        <div className="text-[11px] text-muted-foreground space-y-0.5">
                          {c.productNames.length > 0 && (
                            <div>購入品目安：{c.productNames.join(" / ")}</div>
                          )}
                          <div>
                            主な食材：{c.ingredients.map((i) => `${i.name} ${i.weightG}g`).join("、")}
                          </div>
                          <div className="text-foreground/90 pt-0.5">理由：{c.reason}</div>
                          <div>
                            食後の1日合計：{s.afterEatingSummary.totalCaloriesKcal}kcal（P{" "}
                            {formatOneDecimal(s.afterEatingSummary.pfcRatioPct.protein)}% / F{" "}
                            {formatOneDecimal(s.afterEatingSummary.pfcRatioPct.fat)}% / C{" "}
                            {formatOneDecimal(s.afterEatingSummary.pfcRatioPct.carb)}%）
                          </div>
                        </div>

                        <div className="flex gap-2 pt-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="flex-1"
                            onClick={() => setPreviewSuggestion(s)}
                          >
                            <Eye className="h-3.5 w-3.5" /> 食べた場合を仮確認
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            className="flex-1"
                            onClick={() => handleRecordSuggestion(s)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> このメニューを食べた
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
