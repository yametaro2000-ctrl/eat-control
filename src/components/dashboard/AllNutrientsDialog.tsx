"use client";

import React from "react";
import { X, AlertCircle, CheckCircle2, Info } from "lucide-react";
import { Badge, Button } from "@/components/ui/primitives";
import { evaluateNutrientIntake } from "@/lib/domain/nutrition";
import { formatOneDecimal } from "@/lib/domain/pfc";
import type { NutrientBasisKind, NutrientValues, NutritionTarget } from "@/types/domain";

const BASIS_LABELS: Record<NutrientBasisKind, string> = {
  RDA: "推奨量",
  AI: "目安量",
  DG: "目標範囲",
  LIMIT: "上限管理",
  UL: "耐容上限量",
  CUSTOM: "独自設定",
  NONE: "公的基準なし",
};

const KEY_TO_VALUE_FIELD: Record<string, keyof NutrientValues> = {
  calories: "officialCalories",
  protein: "protein",
  fat: "fat",
  carb: "carb",
  sugar: "sugar",
  fiber: "fiber",
  salt: "salt",
  saturatedFat: "saturatedFat",
  calcium: "calcium",
  iron: "iron",
  zinc: "zinc",
  magnesium: "magnesium",
  potassium: "potassium",
  vitaminA: "vitaminA",
  vitaminB1: "vitaminB1",
  vitaminB2: "vitaminB2",
  vitaminB6: "vitaminB6",
  vitaminB12: "vitaminB12",
  vitaminC: "vitaminC",
  vitaminD: "vitaminD",
  vitaminE: "vitaminE",
  folate: "folate",
  cholesterol: "cholesterol",
  water: "water",
  alcohol: "alcohol",
};

export function AllNutrientsDialog({
  open,
  onClose,
  totals,
  target,
}: {
  open: boolean;
  onClose: () => void;
  totals: NutrientValues;
  target: NutritionTarget;
}) {
  if (!open) return null;

  const rules = Object.values(target.nutrientRules);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="全栄養素の詳細"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
    >
      <div className="bg-card w-full sm:max-w-2xl max-h-[88vh] rounded-t-2xl sm:rounded-2xl border shadow-xl flex flex-col">
        <div className="flex items-center justify-between p-4 border-b">
          <div>
            <h2 className="text-base font-bold">全栄養素の詳細（主要・詳細25項目）</h2>
            <p className="text-[11px] text-muted-foreground">
              {target.referenceSource} ／ 未確認の栄養素は0にせず「未確認」と表示します
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="閉じる">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="overflow-y-auto p-4 space-y-2">
          <div className="rounded-xl bg-secondary/50 p-2.5 text-[11px] text-muted-foreground flex items-start gap-2">
            <Info className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
            <span>
              すべての栄養素を100%達成すれば良いわけではありません。食塩相当量や飽和脂肪酸は「上限管理」項目であり、少ないほど望ましい設計です。1日だけで欠乏を断定せず、分析画面の7日間・30日間平均も併せてご確認ください。
            </span>
          </div>

          {rules.map((rule) => {
            const field = KEY_TO_VALUE_FIELD[rule.key];
            const val = field ? totals[field] : null;
            const evalRes = evaluateNutrientIntake(rule, val);

            const targetText =
              rule.basisKind === "NONE"
                ? "公的基準なし"
                : rule.basisKind === "LIMIT"
                ? `上限 ${rule.targetMax ?? rule.targetValue}${rule.unit}未満`
                : rule.targetMin !== null && rule.targetMax !== null
                ? `${rule.targetMin}〜${rule.targetMax}${rule.unit}`
                : rule.targetValue !== null
                ? `${rule.targetValue}${rule.unit}`
                : "—";

            return (
              <div
                key={rule.key}
                className="rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
              >
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-semibold">{rule.label}</span>
                    <Badge variant={rule.basisKind === "LIMIT" ? "orange" : "secondary"}>
                      {BASIS_LABELS[rule.basisKind]}
                    </Badge>
                    {rule.ulValue !== null && (
                      <span className="text-[10px] text-muted-foreground">
                        耐容上限: {rule.ulValue}
                        {rule.unit}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    基準: {targetText}
                    {rule.note ? ` ／ ${rule.note}` : ""}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3">
                  <div className="text-right">
                    <div className="text-sm font-bold">
                      {val === null ? "未確認" : `${formatOneDecimal(val)} ${rule.unit}`}
                    </div>
                  </div>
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
                    {evalRes.status === "good" && <CheckCircle2 className="h-3 w-3" />}
                    {(evalRes.status === "over_limit" || evalRes.status === "low") && (
                      <AlertCircle className="h-3 w-3" />
                    )}
                    {evalRes.label}
                  </Badge>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
