"use client";

import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ReferenceLine,
} from "recharts";
import {
  Scale,
  BarChart3,
  FileText,
  Plus,
  Trash2,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@/components/ui/primitives";
import { useAppStore } from "@/lib/data/store";
import {
  addDays,
  getMonthBounds,
  toTokyoDateString,
} from "@/lib/domain/date-utils";
import { analyzeWeightTrend } from "@/lib/domain/weight";
import { analyzePfcHistory } from "@/lib/domain/nutrition";
import {
  calculatePfcFromRatios,
  formatOneDecimal,
  PFC_COLORS,
} from "@/lib/domain/pfc";
import { buildCostDashboardSummary } from "@/lib/domain/cost";
import { formatYen, generateId } from "@/lib/utils";
import type { AnalysisReportRecord } from "@/types/domain";

type AnalyticsTab = "weight" | "pfc" | "reports";
type WeightRange = "7d" | "14d" | "30d" | "3m" | "6m" | "1y" | "all";
type PfcRange = "today" | "7d" | "14d" | "30d" | "this_month" | "last_month" | "custom";

export default function AnalyticsPage() {
  const {
    state,
    activeGoal,
    isLocalPreviewMode,
    addWeight,
    deleteWeight,
    saveDietGoal,
    saveNutritionTarget,
    addReport,
    recordApiUsage,
  } = useAppStore();

  const today = toTokyoDateString();
  const [tab, setTab] = useState<AnalyticsTab>("weight");

  // 体重管理状態
  const [weightRange, setWeightRange] = useState<WeightRange>("30d");
  const [wDate, setWDate] = useState(today);
  const [wKg, setWKg] = useState(String(state.profile.currentWeightKg));
  const [wFat, setWFat] = useState("");
  const [wMuscle, setWMuscle] = useState("");
  const [wWaist, setWWaist] = useState("");
  const [wMemo, setWMemo] = useState("");
  const [goalUpdatedMsg, setGoalUpdatedMsg] = useState<string | null>(null);

  // PFC履歴期間
  const [pfcRange, setPfcRange] = useState<PfcRange>("7d");
  const [customStart, setCustomStart] = useState(addDays(today, -13));
  const [customEnd, setCustomEnd] = useState(today);

  // レポート状態
  const [reportPeriodType, setReportPeriodType] = useState<"daily" | "weekly" | "monthly">("weekly");
  const [generatingReport, setGeneratingReport] = useState(false);

  // 体重トレンド計算
  const weightTrend = useMemo(
    () =>
      analyzeWeightTrend({
        records: state.weights,
        activeGoal,
        targetWeightKg: state.profile.targetWeightKg,
        meals: state.meals,
      }),
    [state.weights, activeGoal, state.profile.targetWeightKg, state.meals]
  );

  const filteredWeightSeries = useMemo(() => {
    if (weightRange === "all") return weightTrend.series;
    const daysMap: Record<Exclude<WeightRange, "all">, number> = {
      "7d": 7,
      "14d": 14,
      "30d": 30,
      "3m": 90,
      "6m": 180,
      "1y": 365,
    };
    const cutoff = addDays(today, -daysMap[weightRange]);
    return weightTrend.series.filter((p) => p.date >= cutoff);
  }, [weightTrend.series, weightRange, today]);

  // PFC履歴期間の日付範囲解決
  const pfcBounds = useMemo(() => {
    if (pfcRange === "today") return { start: today, end: today };
    if (pfcRange === "7d") return { start: addDays(today, -6), end: today };
    if (pfcRange === "14d") return { start: addDays(today, -13), end: today };
    if (pfcRange === "30d") return { start: addDays(today, -29), end: today };
    if (pfcRange === "this_month") {
      const b = getMonthBounds(today);
      return { start: b.start, end: today };
    }
    if (pfcRange === "last_month") {
      const [y, m] = today.split("-").map(Number);
      const py = m === 1 ? y - 1 : y;
      const pm = m === 1 ? 12 : m - 1;
      const b = getMonthBounds(`${py}-${String(pm).padStart(2, "0")}-01`);
      return { start: b.start, end: b.end };
    }
    return { start: customStart, end: customEnd };
  }, [pfcRange, today, customStart, customEnd]);

  const pfcAnalysis = useMemo(
    () =>
      analyzePfcHistory({
        meals: state.meals,
        dailyLogs: state.dailyLogs,
        target: state.nutritionTarget,
        startDate: pfcBounds.start,
        endDate: pfcBounds.end,
      }),
    [state.meals, state.dailyLogs, state.nutritionTarget, pfcBounds]
  );

  const handleAddWeightSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const kg = Number(wKg);
    if (!kg || kg < 20 || kg > 300) return;
    await addWeight({
      id: generateId("w"),
      userId: state.profile.id,
      measuredAt: `${wDate}T07:30:00+09:00`,
      measuredDate: wDate,
      weightKg: kg,
      bodyFatPct: wFat ? Number(wFat) : null,
      muscleMassKg: wMuscle ? Number(wMuscle) : null,
      waistCm: wWaist ? Number(wWaist) : null,
      memo: wMemo,
    });
    setWMemo("");
  };

  // 実績ベース目標見直し提案のユーザー承認ハンドラ（自動変更しない）
  const handleApproveRecalibration = async () => {
    if (!activeGoal || !weightTrend.recalibrationProposal?.suggestedTargetCaloriesKcal) return;
    const nextCal = weightTrend.recalibrationProposal.suggestedTargetCaloriesKcal;
    await saveDietGoal({
      ...activeGoal,
      id: generateId("goal"),
      targetDailyCaloriesKcal: nextCal,
      tdeeKcal: weightTrend.recalibrationProposal.estimatedActualTdeeKcal ?? activeGoal.tdeeKcal,
      changeReason: "実績体重推移に基づくユーザー承認見直し",
      createdAt: new Date().toISOString(),
    });
    const nextPfc = calculatePfcFromRatios({
      targetCaloriesKcal: nextCal,
      proteinRatioPct: state.nutritionTarget.proteinRatioPct,
      fatRatioPct: state.nutritionTarget.fatRatioPct,
      carbRatioPct: state.nutritionTarget.carbRatioPct,
    });
    await saveNutritionTarget({
      ...state.nutritionTarget,
      id: generateId("nt"),
      targetCaloriesKcal: nextCal,
      proteinG: nextPfc.proteinG,
      fatG: nextPfc.fatG,
      carbG: nextPfc.carbG,
      createdAt: new Date().toISOString(),
    });
    setGoalUpdatedMsg(`ユーザー承認により1日目標カロリーを ${nextCal} kcal へ更新しました。`);
  };

  // 日次・週次・月次 AIレポート生成
  const handleGenerateReport = async () => {
    setGeneratingReport(true);
    try {
      const start =
        reportPeriodType === "daily"
          ? today
          : reportPeriodType === "weekly"
          ? addDays(today, -6)
          : getMonthBounds(today).start;
      const end = today;

      const periodPfc = analyzePfcHistory({
        meals: state.meals,
        dailyLogs: state.dailyLogs,
        target: state.nutritionTarget,
        startDate: start,
        endDate: end,
      });

      const periodMeals = state.meals.filter((m) => m.mealDate >= start && m.mealDate <= end);
      const lateNightCount = periodMeals.filter((m) => m.mealType === "late_night").length;
      const snackCount = periodMeals.filter((m) => m.mealType === "snack").length;
      const breakfastDays = new Set(
        periodMeals.filter((m) => m.mealType === "breakfast").map((m) => m.mealDate)
      ).size;

      const costSum = buildCostDashboardSummary({
        meals: periodMeals,
        expenses: state.expenses.filter((e) => e.spentDate >= start && e.spentDate <= end),
        monthlyBudgetJpy: state.profile.monthlyFoodBudgetJpy,
        todayDate: today,
      });

      const periodWeights = state.weights
        .filter((w) => w.measuredDate >= start && w.measuredDate <= end)
        .sort((a, b) => a.measuredDate.localeCompare(b.measuredDate));

      const startW = periodWeights[0]?.weightKg ?? null;
      const endW = periodWeights[periodWeights.length - 1]?.weightKg ?? null;

      const deficient: string[] = [];
      const excess: string[] = [];
      if (periodPfc.avgProteinG !== null && periodPfc.avgProteinG < state.nutritionTarget.proteinG * 0.85) {
        deficient.push("たんぱく質");
      }
      if (periodPfc.avgFatG !== null && periodPfc.avgFatG > state.nutritionTarget.fatG * 1.1) {
        excess.push("脂質");
      }

      const metricsText = JSON.stringify({
        periodType: reportPeriodType,
        start,
        end,
        recordingRatePct: Math.round(periodPfc.recordingRatePct),
        recordedDays: periodPfc.recordedDays,
        totalDays: periodPfc.totalDays,
        avgCaloriesKcal: periodPfc.avgCaloriesKcal ? Math.round(periodPfc.avgCaloriesKcal) : null,
        targetCaloriesKcal: Math.round(state.nutritionTarget.targetCaloriesKcal),
        avgPfc: {
          p: periodPfc.avgProteinG,
          f: periodPfc.avgFatG,
          c: periodPfc.avgCarbG,
        },
        weightChangeKg: startW !== null && endW !== null ? Math.round((endW - startW) * 10) / 10 : null,
        costActualJpy: costSum.monthActualSpentJpy,
        lateNightCount,
        snackCount,
        breakfastDays,
      });

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (isLocalPreviewMode) headers["x-meal-compass-preview"] = "1";

      const res = await fetch("/api/ai/report", {
        method: "POST",
        headers,
        body: JSON.stringify({
          periodType: reportPeriodType,
          recordingRatePct: periodPfc.recordingRatePct,
          metricsText,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "レポート生成に失敗しました。");

      if (data.usage) {
        recordApiUsage({ ...data.usage, searchGrounded: false, status: "success" });
      }

      const newReport: AnalysisReportRecord = {
        id: generateId("rep"),
        periodType: reportPeriodType,
        periodStart: start,
        periodEnd: end,
        recordingRatePct: periodPfc.recordingRatePct,
        recordedDays: periodPfc.recordedDays,
        totalDays: periodPfc.totalDays,
        dietSummary: {
          startWeightKg: startW,
          endWeightKg: endW,
          weightChangeKg:
            startW !== null && endW !== null ? Math.round((endW - startW) * 100) / 100 : null,
          avgCaloriesKcal: periodPfc.avgCaloriesKcal,
          targetCaloriesKcal: state.nutritionTarget.targetCaloriesKcal,
          estimatedDailyEnergyBalanceKcal:
            periodPfc.avgCaloriesKcal !== null && activeGoal
              ? Math.round(periodPfc.avgCaloriesKcal - activeGoal.tdeeKcal)
              : null,
          paceKgPerWeek: weightTrend.weeklyPaceKg,
          predictedGoalDate: weightTrend.predictedGoalDate,
        },
        nutritionSummary: {
          avgProteinG: periodPfc.avgProteinG,
          avgFatG: periodPfc.avgFatG,
          avgCarbG: periodPfc.avgCarbG,
          pfcRatio: {
            p: periodPfc.periodPfcRatioPct.protein,
            f: periodPfc.periodPfcRatioPct.fat,
            c: periodPfc.periodPfcRatioPct.carb,
          },
          deficientNutrients: deficient,
          excessNutrients: excess,
          mealTimingNotes: [
            `朝食記録日数：${breakfastDays}日`,
            `間食回数：${snackCount}回`,
            `夜食回数：${lateNightCount}回`,
          ],
        },
        costSummary: {
          totalActualSpentJpy: costSum.monthActualSpentJpy,
          totalConsumedCostJpy: costSum.monthConsumedCostJpy,
          diningOutJpy:
            costSum.byCategory.find((c) => c.category === "dining_out")?.amountJpy ?? 0,
          convenienceStoreJpy:
            costSum.byCategory.find((c) => c.category === "convenience_store")?.amountJpy ?? 0,
          homeCookingCostJpy: periodMeals
            .filter((m) => m.costCategory === "home_cooking")
            .reduce((a, b) => a + (b.consumedCostJpy ?? 0), 0),
          unknownPriceMealCount: costSum.unknownPriceMealCount,
        },
        aiReview: data.aiReview,
        createdAt: new Date().toISOString(),
      };

      await addReport(newReport);
    } finally {
      setGeneratingReport(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">分析・体重・PFC履歴・AIレポート</h1>
          <p className="text-xs text-muted-foreground">
            短期変動に振り回されず、7日間移動平均・記録率・中長期PFC傾向で評価します
          </p>
        </div>

        <div className="flex gap-1 bg-secondary/70 p-1 rounded-xl">
          {[
            { id: "weight", label: "体重管理", icon: Scale },
            { id: "pfc", label: "PFC履歴", icon: BarChart3 },
            { id: "reports", label: "AIレポート", icon: FileText },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as AnalyticsTab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  tab === t.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ==============================================================
       * タブ1：体重管理・7日移動平均・目標見直し提案
       * ============================================================== */}
      {tab === "weight" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card>
              <CardContent className="p-3.5">
                <div className="text-[11px] text-muted-foreground">最新実測 / 7日移動平均</div>
                <div className="text-lg font-bold mt-0.5">
                  {weightTrend.latestWeightKg !== null ? `${weightTrend.latestWeightKg} kg` : "未記録"}
                </div>
                <div className="text-[11px] text-primary">
                  7日平均{" "}
                  {weightTrend.latestMovingAvgKg !== null
                    ? `${weightTrend.latestMovingAvgKg} kg`
                    : "—"}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3.5">
                <div className="text-[11px] text-muted-foreground">目標体重との差</div>
                <div className="text-lg font-bold mt-0.5">
                  {weightTrend.diffFromTargetKg !== null
                    ? `${weightTrend.diffFromTargetKg > 0 ? "+" : ""}${weightTrend.diffFromTargetKg} kg`
                    : "—"}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  目標 {state.profile.targetWeightKg} kg
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3.5">
                <div className="text-[11px] text-muted-foreground">現在の週ペース</div>
                <div className="text-lg font-bold mt-0.5">
                  {weightTrend.weeklyPaceKg !== null
                    ? `${weightTrend.weeklyPaceKg > 0 ? "+" : ""}${weightTrend.weeklyPaceKg} kg/週`
                    : "データ蓄積中"}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3.5">
                <div className="text-[11px] text-muted-foreground">現ペース達成予測日</div>
                <div className="text-base font-bold mt-0.5">
                  {weightTrend.predictedGoalDate ?? "算出待ち"}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>体重推移グラフ（実測・7日移動平均・当初計画・目標）</CardTitle>
                  <CardDescription>{weightTrend.evaluationMessage}</CardDescription>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ["7d", "7日"],
                      ["14d", "14日"],
                      ["30d", "30日"],
                      ["3m", "3ヶ月"],
                      ["6m", "6ヶ月"],
                      ["1y", "1年"],
                      ["all", "全期間"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setWeightRange(id)}
                      className={`px-2 py-1 rounded-lg text-[11px] border ${
                        weightRange === id
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card text-muted-foreground"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {filteredWeightSeries.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center">
                  表示期間の体重データがありません。下から記録を追加してください。
                </p>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={filteredWeightSeries}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(v) => String(v).slice(5)} />
                      <YAxis domain={["dataMin - 1", "dataMax + 1"]} tick={{ fontSize: 10 }} unit="kg" />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <ReferenceLine
                        y={state.profile.targetWeightKg}
                        stroke="#16A34A"
                        strokeDasharray="4 4"
                        label={{ value: "目標", fontSize: 10, fill: "#16A34A" }}
                      />
                      <Line
                        type="monotone"
                        dataKey="weightKg"
                        name="実測体重"
                        stroke="#94A3B8"
                        strokeWidth={1.5}
                        dot={{ r: 3 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="movingAvg7dKg"
                        name="7日移動平均"
                        stroke="#2563EB"
                        strokeWidth={2.5}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="plannedWeightKg"
                        name="当初減量計画"
                        stroke="#EA580C"
                        strokeDasharray="5 5"
                        strokeWidth={1.5}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          {/* 実績に基づく目標見直し提案（自動変更せずユーザー承認制） */}
          {weightTrend.recalibrationProposal?.shouldPropose && (
            <Card className="border-amber-300 bg-amber-50/50 dark:bg-amber-950/20">
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="font-bold flex items-center gap-1.5 text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4" /> 実績データに基づく目標カロリー見直し提案
                </div>
                <p>{weightTrend.recalibrationProposal.reason}</p>
                <div className="flex justify-end">
                  <Button size="sm" onClick={handleApproveRecalibration}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> 承認して目標を更新する
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
          {goalUpdatedMsg && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
              {goalUpdatedMsg}
            </div>
          )}

          {/* 体重登録フォーム＆履歴 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle>体重・体組成を登録</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleAddWeightSubmit} className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <Label>測定日</Label>
                    <Input type="date" value={wDate} onChange={(e) => setWDate(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>体重 (kg) *</Label>
                    <Input
                      type="number"
                      step="0.05"
                      required
                      value={wKg}
                      onChange={(e) => setWKg(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>体脂肪率 (%)</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={wFat}
                      onChange={(e) => setWFat(e.target.value)}
                      placeholder="任意"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>筋肉量 (kg)</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={wMuscle}
                      onChange={(e) => setWMuscle(e.target.value)}
                      placeholder="任意"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>ウエスト (cm)</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={wWaist}
                      onChange={(e) => setWWaist(e.target.value)}
                      placeholder="任意"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>メモ</Label>
                    <Input
                      value={wMemo}
                      onChange={(e) => setWMemo(e.target.value)}
                      placeholder="起床後など"
                    />
                  </div>
                  <div className="col-span-2">
                    <Button type="submit" className="w-full">
                      <Plus className="h-4 w-4" /> 記録を追加
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle>最近の体重記録</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 max-h-60 overflow-y-auto">
                {state.weights.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-6">まだ記録がありません</p>
                ) : (
                  state.weights.slice(0, 15).map((w) => (
                    <div
                      key={w.id}
                      className="flex items-center justify-between rounded-lg bg-secondary/40 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold">{w.measuredDate}</span>
                        <span className="ml-2 font-bold">{w.weightKg} kg</span>
                        {w.bodyFatPct !== null && (
                          <span className="ml-1.5 text-muted-foreground">
                            体脂肪 {w.bodyFatPct}%
                          </span>
                        )}
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => deleteWeight(w.id)}
                        aria-label="削除"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* ==============================================================
       * タブ2：PFC履歴分析（未記録日を0gに含めない）
       * ============================================================== */}
      {tab === "pfc" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["today", "本日"],
                ["7d", "過去7日"],
                ["14d", "過去14日"],
                ["30d", "過去30日"],
                ["this_month", "今月"],
                ["last_month", "先月"],
                ["custom", "任意期間"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPfcRange(id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                  pfcRange === id
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {pfcRange === "custom" && (
            <div className="flex items-center gap-2 max-w-sm">
              <Input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
              <span className="text-xs">〜</span>
              <Input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
            </div>
          )}

          {/* サマリーカード */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
            <Card>
              <CardContent className="p-3">
                <div className="text-[11px] text-muted-foreground">記録率（未記録日除外）</div>
                <div className="text-lg font-bold">
                  {Math.round(pfcAnalysis.recordingRatePct)}%
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {pfcAnalysis.recordedDays} / {pfcAnalysis.totalDays}日
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-[11px] text-muted-foreground">1日平均カロリー</div>
                <div className="text-lg font-bold">
                  {pfcAnalysis.avgCaloriesKcal !== null
                    ? `${Math.round(pfcAnalysis.avgCaloriesKcal)} kcal`
                    : "—"}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  達成 {pfcAnalysis.achievedDays.calories}日 / 超過 {pfcAnalysis.exceededDays.calories}日
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-[11px] text-blue-600 font-semibold">平均 P（たんぱく質）</div>
                <div className="text-lg font-bold text-blue-600">
                  {formatOneDecimal(pfcAnalysis.avgProteinG)} g
                </div>
                <div className="text-[10px] text-muted-foreground">
                  期間比率 {formatOneDecimal(pfcAnalysis.periodPfcRatioPct.protein)}% / 達成
                  {pfcAnalysis.achievedDays.protein}日
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-[11px] text-orange-600 font-semibold">平均 F（脂質）</div>
                <div className="text-lg font-bold text-orange-600">
                  {formatOneDecimal(pfcAnalysis.avgFatG)} g
                </div>
                <div className="text-[10px] text-muted-foreground">
                  期間比率 {formatOneDecimal(pfcAnalysis.periodPfcRatioPct.fat)}% / 超過
                  {pfcAnalysis.exceededDays.fat}日
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-[11px] text-green-600 font-semibold">平均 C（炭水化物）</div>
                <div className="text-lg font-bold text-green-600">
                  {formatOneDecimal(pfcAnalysis.avgCarbG)} g
                </div>
                <div className="text-[10px] text-muted-foreground">
                  期間比率 {formatOneDecimal(pfcAnalysis.periodPfcRatioPct.carb)}% / 達成
                  {pfcAnalysis.achievedDays.carb}日
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle>日別PFC推移グラフ（{pfcBounds.start} 〜 {pfcBounds.end}）</CardTitle>
              <CardDescription>
                未記録日は0gとせず空白表示とし、平均値の分母からも除外しています
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={pfcAnalysis.dailySeries}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(v) => String(v).slice(5)} />
                    <YAxis tick={{ fontSize: 10 }} unit="g" />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="protein" stackId="pfc" name="P(g)" fill={PFC_COLORS.protein} />
                    <Bar dataKey="fat" stackId="pfc" name="F(g)" fill={PFC_COLORS.fat} />
                    <Bar dataKey="carb" stackId="pfc" name="C(g)" fill={PFC_COLORS.carb} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ==============================================================
       * タブ3：AI日次・週次・月次レポート
       * ============================================================== */}
      {tab === "reports" && (
        <div className="space-y-4">
          <Card>
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {(
                  [
                    ["daily", "日次レポート"],
                    ["weekly", "週次レポート"],
                    ["monthly", "月次レポート"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setReportPeriodType(id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                      reportPeriodType === id
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-card text-muted-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Button onClick={handleGenerateReport} disabled={generatingReport}>
                {generatingReport ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> 分析レポート生成中...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" /> 最新レポートを生成する
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          {state.reports.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                まだ生成されたレポートがありません。上の「最新レポートを生成する」を押して分析を作成してください。
              </CardContent>
            </Card>
          ) : (
            state.reports.map((rep) => (
              <Card key={rep.id}>
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle>
                      {rep.periodType === "daily"
                        ? "日次"
                        : rep.periodType === "weekly"
                        ? "週次"
                        : "月次"}
                      分析レポート（{rep.periodStart} 〜 {rep.periodEnd}）
                    </CardTitle>
                    <Badge variant={rep.recordingRatePct < 60 ? "warning" : "success"}>
                      記録率 {Math.round(rep.recordingRatePct)}%（{rep.recordedDays}/{rep.totalDays}日）
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="rounded-xl bg-secondary/40 p-3 space-y-1">
                      <div className="font-bold text-sm">ダイエット分析</div>
                      <p>
                        体重増減：
                        {rep.dietSummary.weightChangeKg !== null
                          ? `${rep.dietSummary.weightChangeKg > 0 ? "+" : ""}${rep.dietSummary.weightChangeKg} kg`
                          : "データ不足"}
                      </p>
                      <p>
                        平均摂取：
                        {rep.dietSummary.avgCaloriesKcal !== null
                          ? `${Math.round(rep.dietSummary.avgCaloriesKcal)} kcal`
                          : "—"}
                        （目標 {Math.round(rep.dietSummary.targetCaloriesKcal)} kcal）
                      </p>
                      <p>達成予測日：{rep.dietSummary.predictedGoalDate ?? "算出中"}</p>
                    </div>

                    <div className="rounded-xl bg-secondary/40 p-3 space-y-1">
                      <div className="font-bold text-sm">栄養・PFC分析</div>
                      <p>
                        PFC比率：P {formatOneDecimal(rep.nutritionSummary.pfcRatio.p)}% / F{" "}
                        {formatOneDecimal(rep.nutritionSummary.pfcRatio.f)}% / C{" "}
                        {formatOneDecimal(rep.nutritionSummary.pfcRatio.c)}%
                      </p>
                      <p>
                        食習慣：{rep.nutritionSummary.mealTimingNotes.join(" ／ ")}
                      </p>
                    </div>

                    <div className="rounded-xl bg-secondary/40 p-3 space-y-1">
                      <div className="font-bold text-sm">食費分析</div>
                      <p>実支出合計：{formatYen(rep.costSummary.totalActualSpentJpy)}</p>
                      <p>
                        外食 {formatYen(rep.costSummary.diningOutJpy)} ／ コンビニ{" "}
                        {formatYen(rep.costSummary.convenienceStoreJpy)}
                      </p>
                      <p>自炊原価計：{formatYen(rep.costSummary.homeCookingCostJpy)}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t">
                    <div className="space-y-1">
                      <div className="font-bold text-emerald-700 dark:text-emerald-300">
                        良かった点
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {rep.aiReview.goodPoints.map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="space-y-1">
                      <div className="font-bold text-amber-700 dark:text-amber-300">
                        改善すべき点・節約＆栄養の工夫
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {[...rep.aiReview.improvementPoints, ...rep.aiReview.savingAndNutritionTips].map(
                          (p, i) => (
                            <li key={i}>{p}</li>
                          )
                        )}
                      </ul>
                    </div>
                  </div>

                  <div className="rounded-xl border border-primary/25 bg-accent/50 p-3 space-y-1">
                    <div className="font-bold text-primary">来週取り組む具体的な行動 3つ</div>
                    <ol className="list-decimal pl-4 space-y-0.5">
                      {rep.aiReview.nextWeekActions.map((a, i) => (
                        <li key={i}>{a}</li>
                      ))}
                    </ol>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}
    </div>
  );
}
