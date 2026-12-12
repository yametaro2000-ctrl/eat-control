"use client";

import React from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Badge, ProgressBar } from "@/components/ui/primitives";
import { PFC_COLORS, formatOneDecimal, type PfcRemainingStatus } from "@/lib/domain/pfc";
import type { MealRecord } from "@/types/domain";

const MEAL_TYPE_SHORT: Record<string, string> = {
  breakfast: "朝食",
  lunch: "昼食",
  dinner: "夕食",
  snack: "間食",
  late_night: "夜食",
  drink: "飲料",
  other: "その他",
};

export function PfcDashboardCard({
  status,
  todayMeals,
}: {
  status: PfcRemainingStatus;
  todayMeals: MealRecord[];
}) {
  const targetDonut = [
    { name: "P", value: Math.round(status.protein.targetRatioPct * 10) / 10, color: PFC_COLORS.protein },
    { name: "F", value: Math.round(status.fat.targetRatioPct * 10) / 10, color: PFC_COLORS.fat },
    { name: "C", value: Math.round(status.carb.targetRatioPct * 10) / 10, color: PFC_COLORS.carb },
  ];

  const hasActualPfc = status.pfcSummary.pfcCaloriesKcal > 0;
  const actualDonut = hasActualPfc
    ? [
        {
          name: "P",
          value: Math.round((status.protein.actualRatioPct ?? 0) * 10) / 10,
          color: PFC_COLORS.protein,
        },
        {
          name: "F",
          value: Math.round((status.fat.actualRatioPct ?? 0) * 10) / 10,
          color: PFC_COLORS.fat,
        },
        {
          name: "C",
          value: Math.round((status.carb.actualRatioPct ?? 0) * 10) / 10,
          color: PFC_COLORS.carb,
        },
      ]
    : [{ name: "未算出", value: 100, color: "#CBD5E1" }];

  // 食事ごとのPFC積み上げ棒グラフデータ（kcal換算ベースで視覚化）
  const stackedMealData = todayMeals.map((m, idx) => ({
    name: `${MEAL_TYPE_SHORT[m.mealType] ?? "食事"}${todayMeals.length > 4 ? idx + 1 : ""}`,
    P: Math.round((m.totals.protein ?? 0) * 10) / 10,
    F: Math.round((m.totals.fat ?? 0) * 10) / 10,
    C: Math.round((m.totals.carb ?? 0) * 10) / 10,
  }));

  const pfcRows = [
    {
      key: "P",
      label: "たんぱく質 (P)",
      colorClass: "bg-blue-600",
      textClass: "text-blue-600 dark:text-blue-400",
      data: status.protein,
    },
    {
      key: "F",
      label: "脂質 (F)",
      colorClass: "bg-orange-600",
      textClass: "text-orange-600 dark:text-orange-400",
      data: status.fat,
    },
    {
      key: "C",
      label: "炭水化物 (C)",
      colorClass: "bg-green-600",
      textClass: "text-green-600 dark:text-green-400",
      data: status.carb,
    },
  ];

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>PFCバランス管理</CardTitle>
            <CardDescription>
              P: ブルー / F: オレンジ / C: グリーン（PFC換算計{" "}
              {Math.round(status.pfcSummary.pfcCaloriesKcal)} kcal）
            </CardDescription>
          </div>
          {Math.abs(status.pfcSummary.calorieDiscrepancyKcal) >= 15 && (
            <Badge variant="outline">
              公式表示との差 {status.pfcSummary.calorieDiscrepancyKcal > 0 ? "+" : ""}
              {Math.round(status.pfcSummary.calorieDiscrepancyKcal)}kcal
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* 目標 vs 現在のドーナツグラフ */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-secondary/40 p-2.5 text-center">
            <div className="text-xs font-semibold text-muted-foreground mb-1">目標PFC比率</div>
            <div className="h-32 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={targetDonut}
                    dataKey="value"
                    innerRadius={32}
                    outerRadius={50}
                    paddingAngle={2}
                  >
                    {targetDonut.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: number, name: string) => [`${val}%`, name]} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex justify-center gap-2 text-[11px] font-medium">
              <span className="text-blue-600">P {formatOneDecimal(status.protein.targetRatioPct)}%</span>
              <span className="text-orange-600">F {formatOneDecimal(status.fat.targetRatioPct)}%</span>
              <span className="text-green-600">C {formatOneDecimal(status.carb.targetRatioPct)}%</span>
            </div>
          </div>

          <div className="rounded-xl bg-secondary/40 p-2.5 text-center">
            <div className="text-xs font-semibold text-muted-foreground mb-1">
              現在のPFC構成比
            </div>
            <div className="h-32 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={actualDonut}
                    dataKey="value"
                    innerRadius={32}
                    outerRadius={50}
                    paddingAngle={hasActualPfc ? 2 : 0}
                  >
                    {actualDonut.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: number, name: string) => [`${val}%`, name]} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            {hasActualPfc ? (
              <div className="flex justify-center gap-2 text-[11px] font-medium">
                <span className="text-blue-600">P {formatOneDecimal(status.protein.actualRatioPct)}%</span>
                <span className="text-orange-600">F {formatOneDecimal(status.fat.actualRatioPct)}%</span>
                <span className="text-green-600">C {formatOneDecimal(status.carb.actualRatioPct)}%</span>
              </div>
            ) : (
              <div className="text-[11px] text-muted-foreground">未算出（摂取量0g）</div>
            )}
          </div>
        </div>

        {/* PFC詳細プログレスバー（全要求項目を表示） */}
        <div className="space-y-3.5">
          {pfcRows.map(({ key, label, colorClass, textClass, data }) => (
            <div key={key} className="space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-1 text-xs">
                <span className={`font-bold ${textClass}`}>{label}</span>
                <div className="flex items-center gap-2">
                  <span className="font-semibold">
                    {formatOneDecimal(data.actualG)}g / {formatOneDecimal(data.targetG)}g
                  </span>
                  <span className="text-muted-foreground">
                    ({Math.round(data.achievementPct)}%)
                  </span>
                </div>
              </div>
              <ProgressBar value={data.achievementPct} colorClass={colorClass} />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>
                  {data.excessG > 0 ? (
                    <span className="text-red-600 dark:text-red-400 font-medium">
                      超過 +{formatOneDecimal(data.excessG)}g
                    </span>
                  ) : (
                    <span>残り {formatOneDecimal(data.remainingG)}g</span>
                  )}
                  {" ・ "}
                  {Math.round(data.actualKcal)} kcal
                </span>
                <span>
                  比率:{" "}
                  {data.actualRatioPct !== null ? `${formatOneDecimal(data.actualRatioPct)}%` : "未算出"}
                  {" / "}目標 {formatOneDecimal(data.targetRatioPct)}%
                  {data.ratioDiffPoints !== null && (
                    <span className="ml-1">
                      ({data.ratioDiffPoints >= 0 ? "+" : ""}
                      {formatOneDecimal(data.ratioDiffPoints)}pt)
                    </span>
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* 食事ごとのPFC積み上げ棒グラフ */}
        {stackedMealData.length > 0 && (
          <div className="pt-2 border-t">
            <div className="text-xs font-semibold mb-2">食事ごとのPFC量（g）</div>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stackedMealData}>
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 10 }} unit="g" />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="P" stackId="a" name="たんぱく質(g)" fill={PFC_COLORS.protein} />
                  <Bar dataKey="F" stackId="a" name="脂質(g)" fill={PFC_COLORS.fat} />
                  <Bar dataKey="C" stackId="a" name="炭水化物(g)" fill={PFC_COLORS.carb} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
