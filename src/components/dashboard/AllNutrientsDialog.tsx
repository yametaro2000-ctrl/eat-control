"use client";

import React from "react";
import { X, AlertCircle, CheckCircle2, Info, MessageCircleQuestion } from "lucide-react";
import { Badge, Button } from "@/components/ui/primitives";
import { evaluateNutrientIntake } from "@/lib/domain/nutrition";
import {
  getNutrientContributors,
  NUTRIENT_KEY_TO_VALUE_FIELD,
} from "@/lib/domain/nutrition-chat";
import { formatOneDecimal } from "@/lib/domain/pfc";
import { useNutritionChat } from "@/components/chat/NutritionChatProvider";
import type {
  MealRecord,
  NutrientBasisKind,
  NutrientKey,
  NutrientValues,
  NutritionTarget,
} from "@/types/domain";

const BASIS_LABELS: Record<NutrientBasisKind, string> = {
  RDA: "推奨量",
  AI: "目安量",
  DG: "目標範囲",
  LIMIT: "上限管理",
  UL: "耐容上限量",
  CUSTOM: "独自設定",
  NONE: "公的基準なし",
};

export function AllNutrientsDialog({
  open,
  onClose,
  totals,
  target,
  meals = [],
  targetDate,
}: {
  open: boolean;
  onClose: () => void;
  totals: NutrientValues;
  target: NutritionTarget;
  meals?: MealRecord[];
  targetDate?: string;
}) {
  const { openChatForNutrient } = useNutritionChat();

  if (!open) return null;

  const rules = Object.values(target.nutrientRules);

  const handleAskNutrient = (key: NutrientKey) => {
    onClose();
    openChatForNutrient({
      nutrientKey: key,
      date: targetDate,
      autoSend: true,
    });
  };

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
            const field = NUTRIENT_KEY_TO_VALUE_FIELD[rule.key];
            const val = field ? totals[field] : null;
            const evalRes = evaluateNutrientIntake(rule, val);
            const isExcess =
              evalRes.status === "over_limit" ||
              (evalRes.status === "caution" && rule.basisKind === "LIMIT");
            const isLow =
              evalRes.status === "low" ||
              (evalRes.status === "caution" && rule.basisKind !== "LIMIT");

            const topContributors =
              isExcess && meals.length > 0
                ? getNutrientContributors(meals, rule.key).byItem.slice(0, 2)
                : [];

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

            const askButtonLabel = isExcess
              ? "原因・控え方を質問"
              : isLow
              ? "何を食べたらいい？"
              : "AIに質問";

            return (
              <div
                key={rule.key}
                className="rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
              >
                <div className="min-w-0">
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
                  {topContributors.length > 0 && (
                    <div className="text-[11px] text-red-700 dark:text-red-300 mt-1">
                      主な要因：
                      {topContributors
                        .map(
                          (c) =>
                            `${c.mealTitle}（${c.itemName} ${formatOneDecimal(c.value)}${rule.unit}）`
                        )
                        .join("・")}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 flex-wrap">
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
                  <Button
                    type="button"
                    size="sm"
                    variant={isExcess || isLow ? "default" : "outline"}
                    onClick={() => handleAskNutrient(rule.key)}
                    className="h-7 px-2.5 text-[11px]"
                  >
                    <MessageCircleQuestion className="h-3.5 w-3.5" />
                    {askButtonLabel}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
