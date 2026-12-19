"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Camera,
  Scale,
  Sparkles,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  Wallet,
  Utensils,
  SlidersHorizontal,
  Info,
  Star,
  Zap,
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
  ProgressBar,
} from "@/components/ui/primitives";
import { useAppStore } from "@/lib/data/store";
import {
  diffDays,
  formatJapaneseDate,
  formatTokyoTime,
  toTokyoDateString,
} from "@/lib/domain/date-utils";
import { calculatePfcRemainingStatus, formatOneDecimal } from "@/lib/domain/pfc";
import {
  buildMealRecordFromFavorite,
  evaluateNutrientIntake,
  sumNutrients,
} from "@/lib/domain/nutrition";
import { buildCostDashboardSummary, PRICE_SOURCE_LABELS } from "@/lib/domain/cost";
import { BASELINE_MEAL_CANDIDATES, rankMealSuggestions } from "@/lib/domain/meal-ranking";
import { formatYen, generateId } from "@/lib/utils";
import { PfcDashboardCard } from "@/components/dashboard/PfcDashboardCard";
import { AllNutrientsDialog } from "@/components/dashboard/AllNutrientsDialog";
import { QuickWeightModal } from "@/components/dashboard/QuickWeightModal";
import { useNutritionChat } from "@/components/chat/NutritionChatProvider";
import { getNutrientContributors } from "@/lib/domain/nutrition-chat";
import type { FavoriteMealRecord, MealType, NutrientKey } from "@/types/domain";

const MEAL_TYPE_GROUPS: Array<{ type: MealType; label: string }> = [
  { type: "breakfast", label: "朝食" },
  { type: "lunch", label: "昼食" },
  { type: "dinner", label: "夕食" },
  { type: "snack", label: "間食" },
  { type: "late_night", label: "夜食" },
  { type: "drink", label: "飲み物" },
  { type: "other", label: "その他" },
];

export default function HomeDashboardPage() {
  const { state, isLoading, addMeal, addFavoriteMeal } = useAppStore();
  const { openChat, openChatForNutrient } = useNutritionChat();
  const [showAllNutrients, setShowAllNutrients] = useState(false);
  const [showWeightModal, setShowWeightModal] = useState(false);
  const [quickRecordedBanner, setQuickRecordedBanner] = useState<string | null>(null);

  const handleOneTapFavoriteRecord = async (fav: FavoriteMealRecord) => {
    const now = new Date();
    const hour = now.getHours();
    const inferredMealType: MealType =
      hour < 10 ? "breakfast" : hour < 15 ? "lunch" : hour < 21 ? "dinner" : "late_night";
    const meal = buildMealRecordFromFavorite({
      favorite: fav,
      userId: state.profile.id,
      mealDate: today,
      eatenAtIso: now.toISOString(),
      mealType: inferredMealType,
      newMealId: generateId("meal"),
    });
    await addMeal(meal, meal.actualPaidJpy !== null);
    await addFavoriteMeal({ ...fav, usageCount: fav.usageCount + 1 });
    setQuickRecordedBanner(
      `「${fav.name}」${
        fav.batchServings && fav.batchServings > 1 ? `（1/${fav.batchServings}食分）` : ""
      }を今日の食事に記録しました！`
    );
  };

  const today = toTokyoDateString();
  const profile = state.profile;
  const target = state.nutritionTarget;

  const todayMeals = useMemo(
    () =>
      state.meals
        .filter((m) => m.mealDate === today)
        .sort((a, b) => a.eatenAt.localeCompare(b.eatenAt)),
    [state.meals, today]
  );

  const todayTotals = useMemo(
    () => sumNutrients(todayMeals.map((m) => m.totals)),
    [todayMeals]
  );

  const hasEstimatedToday = useMemo(
    () => todayMeals.some((m) => m.hasEstimatedValues),
    [todayMeals]
  );

  const pfcStatus = useMemo(
    () =>
      calculatePfcRemainingStatus({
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
          proteinG: todayTotals.protein ?? 0,
          fatG: todayTotals.fat ?? 0,
          carbG: todayTotals.carb ?? 0,
          officialCaloriesKcal:
            todayTotals.officialCalories ?? todayTotals.pfcCalories ?? 0,
        },
      }),
    [target, todayTotals]
  );

  const costSummary = useMemo(
    () =>
      buildCostDashboardSummary({
        meals: state.meals,
        expenses: state.expenses,
        monthlyBudgetJpy: profile.monthlyFoodBudgetJpy,
        todayDate: today,
      }),
    [state.meals, state.expenses, profile.monthlyFoodBudgetJpy, today]
  );

  // 即時次食おすすめトップ1（アレルギー除外・PFCランキング済み）
  const quickSuggestions = useMemo(() => {
    const remainingMealsCount = Math.max(1, profile.usualMealsPerDay - todayMeals.length);
    return rankMealSuggestions({
      candidates: BASELINE_MEAL_CANDIDATES,
      profile,
      target,
      todayTotals,
      remainingMealsCount,
    }).slice(0, 2);
  }, [profile, target, todayTotals, todayMeals.length]);

  const remainingWeightKg = Math.round((profile.currentWeightKg - profile.targetWeightKg) * 10) / 10;
  const daysToTarget = diffDays(today, profile.targetDate);

  // 円形プログレス用計算
  const calPct = Math.min(100, Math.max(0, pfcStatus.calorieAchievementPct));
  const circleRadius = 72;
  const circumference = 2 * Math.PI * circleRadius;
  const strokeDashoffset = circumference - (calPct / 100) * circumference;

  // 主要栄養バランスバー6項目
  const mainNutrientBars: Array<{
    key: NutrientKey;
    label: string;
    unit: string;
    actual: number | null;
    targetVal: number;
    isLimit: boolean;
    colorClass: string;
  }> = [
    {
      key: "protein",
      label: "たんぱく質",
      unit: "g",
      actual: todayTotals.protein,
      targetVal: target.proteinG,
      isLimit: false,
      colorClass: "bg-blue-600",
    },
    {
      key: "fat",
      label: "脂質",
      unit: "g",
      actual: todayTotals.fat,
      targetVal: target.fatG,
      isLimit: false,
      colorClass: "bg-orange-600",
    },
    {
      key: "carb",
      label: "炭水化物",
      unit: "g",
      actual: todayTotals.carb,
      targetVal: target.carbG,
      isLimit: false,
      colorClass: "bg-green-600",
    },
    {
      key: "fiber",
      label: "食物繊維",
      unit: "g",
      actual: todayTotals.fiber,
      targetVal: target.nutrientRules.fiber?.targetValue ?? 20,
      isLimit: false,
      colorClass: "bg-emerald-600",
    },
    {
      key: "salt",
      label: "食塩相当量（上限管理）",
      unit: "g",
      actual: todayTotals.salt,
      targetVal: target.nutrientRules.salt?.targetMax ?? 7.0,
      isLimit: true,
      colorClass: "bg-amber-500",
    },
    {
      key: "saturatedFat",
      label: "飽和脂肪酸（上限管理）",
      unit: "g",
      actual: todayTotals.saturatedFat,
      targetVal: target.nutrientRules.saturatedFat?.targetMax ?? 15,
      isLimit: true,
      colorClass: "bg-rose-500",
    },
  ];

  // 不足・注意栄養素リスト
  const deficientNutrients: string[] = [];
  const cautionNutrients: string[] = [];
  if (pfcStatus.protein.remainingG > 15) deficientNutrients.push(`たんぱく質(あと${formatOneDecimal(pfcStatus.protein.remainingG)}g)`);
  const fiberRule = target.nutrientRules.fiber;
  if (fiberRule?.targetValue && (todayTotals.fiber ?? 0) < fiberRule.targetValue * 0.7) {
    deficientNutrients.push(`食物繊維(あと${formatOneDecimal(fiberRule.targetValue - (todayTotals.fiber ?? 0))}g)`);
  }
  const saltLimit = target.nutrientRules.salt?.targetMax ?? 7.0;
  if ((todayTotals.salt ?? 0) >= saltLimit * 0.8) {
    cautionNutrients.push(`食塩相当量(${formatOneDecimal(todayTotals.salt ?? 0)}g / 上限${saltLimit}g)`);
  }
  if (pfcStatus.fat.excessG > 0 || pfcStatus.fat.achievementPct > 85) {
    cautionNutrients.push(`脂質(${formatOneDecimal(pfcStatus.fat.actualG)}g / 目標${formatOneDecimal(pfcStatus.fat.targetG)}g)`);
  }

  if (isLoading) {
    return <div className="py-12 text-center text-sm text-muted-foreground">読み込み中...</div>;
  }

  return (
    <div className="space-y-4">
      {/* 初回オンボーディング未完了バナー */}
      {!profile.onboardingCompleted && (
        <Card className="border-primary/40 bg-accent/60">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-sm font-bold text-accent-foreground">
                はじめに身体情報と目標を設定しましょう
              </div>
              <p className="text-xs text-muted-foreground">
                身長・体重・活動量・アレルギー・PFC目標を登録すると、毎日のカロリーと次の食事提案が自動で最適化されます。
              </p>
            </div>
            <Link href="/onboarding">
              <Button size="sm" className="w-full sm:w-auto">
                オンボーディングを開始 <ChevronRight className="h-4 w-4" />
              </Button>
            </Link>
          </CardContent>
        </Card>
      )}

      {/* 最上部：日付・体重・目標・残り日数・1タップ体重登録 */}
      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs text-muted-foreground font-medium">
              {formatJapaneseDate(today)}
            </div>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 mt-1">
              <div>
                <span className="text-xs text-muted-foreground mr-1">現在</span>
                <span className="text-2xl font-bold tracking-tight">
                  {profile.currentWeightKg.toFixed(1)}
                </span>
                <span className="text-xs ml-0.5">kg</span>
              </div>
              <div className="text-xs text-muted-foreground">
                目標 <strong className="text-foreground">{profile.targetWeightKg.toFixed(1)}kg</strong>
                （残り{" "}
                <strong className="text-primary">
                  {remainingWeightKg > 0 ? `-${remainingWeightKg.toFixed(1)}kg` : "達成"}
                </strong>
                ）
              </div>
              <Badge variant="outline">
                目標日まで {daysToTarget >= 0 ? `あと${daysToTarget}日` : `${Math.abs(daysToTarget)}日超過`}
              </Badge>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowWeightModal(true)}
            className="shrink-0 self-start sm:self-center"
          >
            <Scale className="h-4 w-4 text-primary" />
            体重を1タップ記録
          </Button>
        </CardContent>
      </Card>

      {/* 大きな食事登録CTAボタン（毎日の最小操作を重視） */}
      <Link href="/meals/new" className="block">
        <div className="rounded-2xl bg-primary text-primary-foreground p-4 shadow-md hover:opacity-95 active:scale-[0.99] transition flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
              <Camera className="h-6 w-6" />
            </div>
            <div>
              <div className="text-base font-bold">食事を撮影・アップロードして記録</div>
              <div className="text-xs opacity-90">
                写真・鍋の4食分分割・栄養成分表示・お気に入りから最小操作で登録
              </div>
            </div>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0" />
        </div>
      </Link>

      {/* お気に入りから1タップ記録（自宅の鍋など定番メニューを写真・入力なしで即登録） */}
      {state.favorites.length > 0 && (
        <Card className="border-primary/25">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm flex items-center gap-1.5">
                <Star className="h-4 w-4 text-amber-500 fill-amber-500" />
                お気に入りから1タップ記録（写真・入力不要）
              </CardTitle>
              <Link
                href="/meals/new?tab=favorites"
                className="text-xs text-primary font-medium hover:underline"
              >
                管理・削除
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {quickRecordedBanner && (
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>{quickRecordedBanner}</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {state.favorites.slice(0, 4).map((fav) => (
                <button
                  key={fav.id}
                  type="button"
                  onClick={() => handleOneTapFavoriteRecord(fav)}
                  className="rounded-xl border bg-secondary/40 hover:bg-accent/70 p-2.5 text-left transition flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-xs truncate">{fav.name}</span>
                      {fav.batchServings && fav.batchServings > 1 && (
                        <Badge variant="default">1/{fav.batchServings}食分</Badge>
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      {Math.round(fav.totalCaloriesKcal ?? 0)}kcal ・ P
                      {formatOneDecimal(fav.totalProteinG)} / F{formatOneDecimal(fav.totalFatG)} / C
                      {formatOneDecimal(fav.totalCarbG)} ・ {formatYen(fav.estimatedCostJpy)}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-primary text-primary-foreground px-2.5 py-1.5 text-[11px] font-semibold shrink-0">
                    <Zap className="h-3 w-3" /> 記録
                  </span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* メインエリア：大きな円形プログレスグラフ（摂取カロリー） */}
      <Card>
        <CardHeader className="pb-1">
          <div className="flex items-center justify-between">
            <CardTitle>今日の摂取カロリー</CardTitle>
            {hasEstimatedToday && (
              <Badge variant="warning">
                <Info className="h-3 w-3" /> 推定データ含む
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-4 pt-2 flex flex-col sm:flex-row items-center justify-around gap-5">
          <div className="relative h-44 w-44 flex items-center justify-center">
            <svg className="h-44 w-44 -rotate-90" viewBox="0 0 168 168">
              <circle
                cx="84"
                cy="84"
                r={circleRadius}
                fill="none"
                stroke="currentColor"
                className="text-secondary"
                strokeWidth="13"
              />
              <circle
                cx="84"
                cy="84"
                r={circleRadius}
                fill="none"
                stroke={pfcStatus.excessCaloriesKcal > 0 ? "#DC2626" : "#16A34A"}
                strokeWidth="13"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-all duration-500"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[11px] text-muted-foreground">
                {pfcStatus.excessCaloriesKcal > 0 ? "目標超過" : "残り摂取可能"}
              </span>
              <span
                className={`text-3xl font-bold tracking-tight ${
                  pfcStatus.excessCaloriesKcal > 0 ? "text-red-600" : "text-foreground"
                }`}
              >
                {pfcStatus.excessCaloriesKcal > 0
                  ? `+${Math.round(pfcStatus.excessCaloriesKcal)}`
                  : Math.round(pfcStatus.remainingCaloriesKcal)}
              </span>
              <span className="text-[11px] text-muted-foreground">kcal</span>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-1 gap-3 w-full sm:w-48">
            <div className="rounded-xl bg-secondary/50 p-2.5 text-center sm:text-left">
              <div className="text-[11px] text-muted-foreground">今日の摂取</div>
              <div className="text-lg font-bold">
                {Math.round(pfcStatus.actualCaloriesKcal)} <span className="text-xs font-normal">kcal</span>
              </div>
            </div>
            <div className="rounded-xl bg-secondary/50 p-2.5 text-center sm:text-left">
              <div className="text-[11px] text-muted-foreground">今日の目標</div>
              <div className="text-lg font-bold">
                {Math.round(pfcStatus.targetCaloriesKcal)} <span className="text-xs font-normal">kcal</span>
              </div>
            </div>
            <div className="rounded-xl bg-secondary/50 p-2.5 text-center sm:text-left">
              <div className="text-[11px] text-muted-foreground">進捗率</div>
              <div className="text-lg font-bold">{Math.round(pfcStatus.calorieAchievementPct)}%</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 摂取カロリー直下：PFC専用管理エリア */}
      <PfcDashboardCard status={pfcStatus} todayMeals={todayMeals} />

      {/* 栄養バランス横棒バー（主要6項目 + 全栄養素詳細ボタン） */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>栄養バランス</CardTitle>
              <CardDescription>
                食塩・飽和脂肪酸は上限管理（少ないほど良好）
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowAllNutrients(true)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" /> 全25栄養素詳細
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {mainNutrientBars.map((item) => {
            const actualVal = item.actual ?? 0;
            const pct = item.targetVal > 0 ? (actualVal / item.targetVal) * 100 : 0;
            const diff = item.targetVal - actualVal;
            const rule = target.nutrientRules[item.key];
            const evalRes = rule ? evaluateNutrientIntake(rule, item.actual) : null;
            const isExcess =
              evalRes?.status === "over_limit" ||
              (evalRes?.status === "caution" && item.isLimit);
            const isLow =
              evalRes?.status === "low" ||
              (evalRes?.status === "caution" && !item.isLimit);
            const topContributors =
              isExcess && todayMeals.length > 0
                ? getNutrientContributors(todayMeals, item.key).byItem.slice(0, 2)
                : [];
            const askLabel = isExcess
              ? "原因・控え方を質問"
              : isLow
              ? "何を食べたらいい？"
              : "AIに質問";

            return (
              <div key={item.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold">{item.label}</span>
                    {evalRes && (
                      <Badge
                        variant={
                          evalRes.status === "over_limit"
                            ? "danger"
                            : evalRes.status === "caution" || evalRes.status === "low"
                            ? "warning"
                            : evalRes.status === "good"
                            ? "success"
                            : "outline"
                        }
                      >
                        {evalRes.label}
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">
                      {item.actual === null ? "未確認" : `${formatOneDecimal(actualVal)}${item.unit}`}
                      {" / "}
                      {formatOneDecimal(item.targetVal)}
                      {item.unit} ({Math.round(pct)}%)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        openChatForNutrient({
                          nutrientKey: item.key,
                          date: today,
                          dateLabel: "今日",
                          autoSend: true,
                        })
                      }
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border transition ${
                        isExcess
                          ? "border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
                          : isLow
                          ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                          : "border-border bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground"
                      }`}
                    >
                      <MessageCircleQuestion className="h-3 w-3" />
                      {askLabel}
                    </button>
                  </div>
                </div>
                <ProgressBar
                  value={pct}
                  colorClass={
                    item.isLimit && diff < 0 ? "bg-red-600" : item.colorClass
                  }
                />
                <div className="flex justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>
                    {diff < 0
                      ? `超過 +${formatOneDecimal(-diff)}${item.unit}`
                      : `目標まであと ${formatOneDecimal(diff)}${item.unit}`}
                  </span>
                  <span>{hasEstimatedToday ? "推定値含む" : "確定値"}</span>
                </div>
                {topContributors.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      openChatForNutrient({
                        nutrientKey: item.key,
                        date: today,
                        dateLabel: "今日",
                        autoSend: true,
                      })
                    }
                    className="w-full text-left rounded-lg bg-red-50/70 dark:bg-red-950/30 border border-red-200/70 dark:border-red-900/60 px-2.5 py-1.5 text-[11px] text-red-800 dark:text-red-200 hover:bg-red-100/70 transition flex items-center justify-between gap-2"
                  >
                    <span className="truncate">
                      主な要因：
                      {topContributors
                        .map(
                          (c) =>
                            `${c.mealTitle}「${c.itemName}」${formatOneDecimal(c.value)}${item.unit}`
                        )
                        .join(" ／ ")}
                    </span>
                    <span className="shrink-0 font-semibold underline">詳しく質問</span>
                  </button>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* AIアドバイス＆次の食事提案プレビュー */}
      <Card className="border-primary/25">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <CardTitle className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-primary" /> AI食事アドバイス・次の1食
            </CardTitle>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                onClick={() => openChat({ date: today })}
              >
                <MessageCircleQuestion className="h-3.5 w-3.5" /> チャットで質問
              </Button>
              <Link href="/advice">
                <Button variant="outline" size="sm">
                  詳しく提案を見る <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-secondary/50 p-3 space-y-1">
              <div className="font-semibold text-foreground flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-primary" /> まだ目標に届いていない栄養素
              </div>
              <p className="text-muted-foreground">
                {deficientNutrients.length > 0
                  ? deficientNutrients.join(" ／ ")
                  : "主要な不足項目は今のところ大きくありません。"}
              </p>
            </div>
            <div className="rounded-xl bg-secondary/50 p-3 space-y-1">
              <div className="font-semibold text-foreground flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> 摂りすぎ注意
              </div>
              <p className="text-muted-foreground">
                {cautionNutrients.length > 0
                  ? cautionNutrients.join(" ／ ")
                  : "塩分・脂質ともに今のところ上限内に収まっています。"}
              </p>
            </div>
          </div>

          {quickSuggestions.length > 0 && (
            <div className="space-y-2">
              <div className="font-semibold text-foreground">今の残りPFCに合うおすすめ候補</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {quickSuggestions.map((s) => (
                  <div
                    key={s.candidate.id}
                    className="rounded-xl border p-3 bg-card flex flex-col justify-between gap-1.5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <Badge variant="default">適合度 {s.score}点</Badge>
                        <span className="font-semibold text-muted-foreground">
                          {formatYen(s.candidate.estimatedCostJpy)}
                        </span>
                      </div>
                      <div className="font-bold text-sm mt-1">{s.candidate.menuName}</div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        {s.candidate.caloriesKcal}kcal ／ P {s.candidate.proteinG}g・F{" "}
                        {s.candidate.fatG}g・C {s.candidate.carbG}g
                      </div>
                    </div>
                    <p className="text-[11px] text-muted-foreground">{s.candidate.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 今日の食事一覧 & 今日の食費サマリー */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-1.5">
                <Utensils className="h-4 w-4 text-primary" /> 今日の食事一覧（{todayMeals.length}件）
              </CardTitle>
              <Link href="/history" className="text-xs text-primary font-medium hover:underline">
                履歴・カレンダーへ
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {todayMeals.length === 0 ? (
              <div className="rounded-xl border border-dashed p-6 text-center space-y-2">
                <p className="text-sm font-medium text-muted-foreground">
                  今日の食事はまだ記録されていません
                </p>
                <Link href="/meals/new">
                  <Button size="sm">最初の食事を記録する</Button>
                </Link>
              </div>
            ) : (
              MEAL_TYPE_GROUPS.map((group) => {
                const items = todayMeals.filter((m) => m.mealType === group.type);
                if (items.length === 0) return null;
                return (
                  <div key={group.type} className="space-y-1.5">
                    <div className="text-xs font-semibold text-muted-foreground">{group.label}</div>
                    {items.map((meal) => {
                      const cal = meal.totals.officialCalories ?? meal.totals.pfcCalories;
                      const displayCost = meal.actualPaidJpy ?? meal.consumedCostJpy;
                      return (
                        <Link
                          key={meal.id}
                          href={`/history?date=${today}`}
                          className="flex items-center gap-3 rounded-xl border p-2.5 hover:bg-secondary/40 transition"
                        >
                          {meal.images[0]?.previewUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={meal.images[0].previewUrl}
                              alt={meal.title}
                              className="h-14 w-14 rounded-lg object-cover shrink-0 bg-secondary"
                            />
                          ) : (
                            <div className="h-14 w-14 rounded-lg bg-secondary flex items-center justify-center shrink-0 text-muted-foreground">
                              <Utensils className="h-5 w-5" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold truncate">{meal.title}</span>
                              <Badge variant={meal.isConfirmed ? "success" : "warning"}>
                                {meal.isConfirmed ? "確定" : "推定"}
                              </Badge>
                            </div>
                            <div className="text-[11px] text-muted-foreground mt-0.5">
                              {formatTokyoTime(meal.eatenAt)} ・ P{" "}
                              {formatOneDecimal(meal.totals.protein)}g / F{" "}
                              {formatOneDecimal(meal.totals.fat)}g / C{" "}
                              {formatOneDecimal(meal.totals.carb)}g
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-sm font-bold">
                              {cal !== null ? `${Math.round(cal)} kcal` : "未確認"}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {formatYen(displayCost)}{" "}
                              <span className="text-[10px]">
                                ({PRICE_SOURCE_LABELS[meal.costSource].label})
                              </span>
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* 今日の食費カード */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-1.5">
                <Wallet className="h-4 w-4 text-primary" /> 今日の食費
              </CardTitle>
              <Link href="/expenses" className="text-xs text-primary font-medium hover:underline">
                食費詳細
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="rounded-xl bg-secondary/50 p-3">
              <div className="text-[11px] text-muted-foreground">本日の食費（実支出 / 消費原価）</div>
              <div className="text-xl font-bold mt-0.5">
                {formatYen(costSummary.todayActualSpentJpy)}
                <span className="text-xs font-normal text-muted-foreground ml-1.5">
                  / 原価 {formatYen(costSummary.todayConsumedCostJpy)}
                </span>
              </div>
              <div className="text-[11px] text-muted-foreground mt-1">
                1日予算残額：
                <span
                  className={
                    costSummary.todayBudgetRemainingJpy < 0
                      ? "text-red-600 font-semibold"
                      : "text-emerald-600 font-semibold"
                  }
                >
                  {formatYen(costSummary.todayBudgetRemainingJpy)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border p-2.5">
                <div className="text-muted-foreground">今月の実支出</div>
                <div className="text-base font-bold mt-0.5">
                  {formatYen(costSummary.monthActualSpentJpy)}
                </div>
              </div>
              <div className="rounded-xl border p-2.5">
                <div className="text-muted-foreground">月末着地見込み</div>
                <div className="text-base font-bold mt-0.5">
                  {formatYen(costSummary.projectedMonthEndJpy)}
                </div>
              </div>
            </div>

            {costSummary.unknownPriceMealCount > 0 && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-lg px-2.5 py-1.5">
                価格未確認の食事が今月 {costSummary.unknownPriceMealCount} 件あります（0円扱いしていません）。
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <AllNutrientsDialog
        open={showAllNutrients}
        onClose={() => setShowAllNutrients(false)}
        totals={todayTotals}
        target={target}
        meals={todayMeals}
        targetDate={today}
      />
      <QuickWeightModal open={showWeightModal} onClose={() => setShowWeightModal(false)} />
    </div>
  );
}
