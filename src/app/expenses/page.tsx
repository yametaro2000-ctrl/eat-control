"use client";

import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
} from "recharts";
import {
  Wallet,
  Plus,
  Trash2,
  Receipt,
  Calculator,
  AlertCircle,
  Loader2,
  Info,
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
  ProgressBar,
  Select,
} from "@/components/ui/primitives";
import { useAppStore } from "@/lib/data/store";
import {
  buildCostDashboardSummary,
  COST_CATEGORY_LABELS,
  PRICE_SOURCE_LABELS,
  splitBulkPurchaseIntoServingCost,
} from "@/lib/domain/cost";
import { toTokyoDateString } from "@/lib/domain/date-utils";
import { compressAndStripExif } from "@/lib/security/image-processor";
import { formatYen, generateId } from "@/lib/utils";
import type { CostCategory, PriceSource } from "@/types/domain";

const CHART_COLORS = [
  "#16A34A",
  "#2563EB",
  "#EA580C",
  "#9333EA",
  "#0891B2",
  "#CA8A04",
  "#E11D48",
  "#475569",
];

export default function ExpensesPage() {
  const {
    state,
    isLocalPreviewMode,
    addExpense,
    deleteExpense,
    upsertIngredientPrice,
    recordApiUsage,
  } = useAppStore();

  const today = toTokyoDateString();

  // 実支出登録フォーム
  const [spentDate, setSpentDate] = useState(today);
  const [category, setCategory] = useState<CostCategory>("supermarket");
  const [storeName, setStoreName] = useState("");
  const [description, setDescription] = useState("");
  const [amountText, setAmountText] = useState("");
  const [priceSource, setPriceSource] = useState<PriceSource>("manual");
  const [isBulkGrocery, setIsBulkGrocery] = useState(true);
  const [estimatedServings, setEstimatedServings] = useState(5);

  // 自炊食材単価マスタ登録フォーム
  const [ingName, setIngName] = useState("");
  const [pkgPrice, setPkgPrice] = useState("");
  const [pkgWeight, setPkgWeight] = useState("");
  const [ingStore, setIngStore] = useState("");

  // レシートAI解析
  const [parsingReceipt, setParsingReceipt] = useState(false);
  const [receiptMsg, setReceiptMsg] = useState<string | null>(null);

  const summary = useMemo(
    () =>
      buildCostDashboardSummary({
        meals: state.meals,
        expenses: state.expenses,
        monthlyBudgetJpy: state.profile.monthlyFoodBudgetJpy,
        todayDate: today,
      }),
    [state.meals, state.expenses, state.profile.monthlyFoodBudgetJpy, today]
  );

  const bulkSplitPreview = useMemo(() => {
    const amt = Number(amountText) || 0;
    return splitBulkPurchaseIntoServingCost({
      totalPaidJpy: amt,
      servings: estimatedServings,
    });
  }, [amountText, estimatedServings]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = amountText.trim() === "" ? null : Math.max(0, Math.round(Number(amountText)));
    await addExpense({
      id: generateId("exp"),
      userId: state.profile.id,
      spentDate,
      category,
      storeName: storeName.trim() || COST_CATEGORY_LABELS[category],
      description: description.trim() || `${COST_CATEGORY_LABELS[category]}の購入`,
      amountJpy: amt,
      priceSource: amt === null ? "unknown" : priceSource,
      isBulkGrocery,
      estimatedServings: isBulkGrocery ? Math.max(1, estimatedServings) : 1,
      memo: isBulkGrocery
        ? `${estimatedServings}食分按分（1食消費原価 約${bulkSplitPreview.perServingConsumedCostJpy}円）`
        : "",
      createdAt: new Date().toISOString(),
    });
    setDescription("");
    setAmountText("");
  };

  const handleAddIngredientPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = Number(pkgPrice);
    const w = Number(pkgWeight);
    if (!ingName.trim() || !p || !w) return;
    const per100g = Math.round(((p / w) * 100) * 10) / 10;
    await upsertIngredientPrice({
      id: generateId("ip"),
      ingredientName: ingName.trim(),
      pricePer100gJpy: per100g,
      purchasedPackagePriceJpy: Math.round(p),
      purchasedPackageWeightG: w,
      storeName: ingStore.trim() || undefined,
      purchasedAt: today,
    });
    setIngName("");
    setPkgPrice("");
    setPkgWeight("");
    setIngStore("");
  };

  const handleReceiptUpload = async (file: File | null) => {
    if (!file) return;
    setParsingReceipt(true);
    setReceiptMsg(null);
    try {
      const processed = await compressAndStripExif(file);
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (isLocalPreviewMode) headers["x-meal-compass-preview"] = "1";

      const res = await fetch("/api/ai/analyze-receipt", {
        method: "POST",
        headers,
        body: JSON.stringify({
          base64: processed.base64,
          mimeType: processed.mimeType,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "レシート解析に失敗しました。");

      const r = data.receipt;
      if (r.storeName) setStoreName(r.storeName);
      if (r.purchasedDate) setSpentDate(r.purchasedDate);
      if (r.totalAmountJpy !== null) {
        setAmountText(String(Math.round(r.totalAmountJpy)));
        setPriceSource("receipt");
      }
      if (r.category) setCategory(r.category);
      if (Array.isArray(r.items) && r.items.length > 0) {
        setDescription(r.items.map((x: { name: string }) => x.name).slice(0, 5).join("・"));
      }
      if (data.usage) {
        recordApiUsage({ ...data.usage, searchGrounded: false, status: "success" });
      }
      setReceiptMsg("レシートから金額・店舗を読み取りました（決済カード番号等は除外済み）。");
    } catch (err) {
      setReceiptMsg(
        err instanceof Error ? err.message : "レシート解析に失敗しました。手動入力してください。"
      );
    } finally {
      setParsingReceipt(false);
    }
  };

  const budgetUsagePct =
    summary.monthlyBudgetJpy > 0
      ? ((summary.monthActualSpentJpy > 0
          ? summary.monthActualSpentJpy
          : summary.monthConsumedCostJpy) /
          summary.monthlyBudgetJpy) *
        100
      : 0;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">食費管理ダッシュボード</h1>
        <p className="text-xs text-muted-foreground">
          「実際に支払った金額（実支出）」と「1食あたりの消費原価」を分離管理し、二重計上を防ぎます
        </p>
      </div>

      {/* メインKPIグリッド */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-muted-foreground">本日（実支出 / 消費原価）</div>
            <div className="text-lg font-bold mt-0.5">{formatYen(summary.todayActualSpentJpy)}</div>
            <div className="text-[11px] text-muted-foreground">
              消費原価 {formatYen(summary.todayConsumedCostJpy)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-muted-foreground">今週（実支出 / 消費原価）</div>
            <div className="text-lg font-bold mt-0.5">{formatYen(summary.weekActualSpentJpy)}</div>
            <div className="text-[11px] text-muted-foreground">
              消費原価 {formatYen(summary.weekConsumedCostJpy)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-muted-foreground">今月の実支出</div>
            <div className="text-lg font-bold mt-0.5 text-primary">
              {formatYen(summary.monthActualSpentJpy)}
            </div>
            <div className="text-[11px] text-muted-foreground">
              前月比 {summary.monthOverMonthDiffJpy >= 0 ? "+" : ""}
              {formatYen(summary.monthOverMonthDiffJpy)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-muted-foreground">月末着地予測 / 年間</div>
            <div className="text-lg font-bold mt-0.5">{formatYen(summary.projectedMonthEndJpy)}</div>
            <div className="text-[11px] text-muted-foreground">
              年間累計 {formatYen(summary.yearActualSpentJpy)}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 月間予算・単価・自炊比率・未確認件数 */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>月間食費予算の進捗</CardTitle>
            <span className="text-xs font-semibold">
              予算 {formatYen(summary.monthlyBudgetJpy)} ／ 残額{" "}
              <span
                className={
                  summary.monthlyBudgetRemainingJpy < 0 ? "text-red-600" : "text-emerald-600"
                }
              >
                {formatYen(summary.monthlyBudgetRemainingJpy)}
              </span>
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <ProgressBar
            value={budgetUsagePct}
            colorClass={budgetUsagePct > 100 ? "bg-red-600" : "bg-primary"}
          />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl bg-secondary/50 p-2.5">
              <div className="text-muted-foreground">平均1食単価</div>
              <div className="font-bold text-sm mt-0.5">{formatYen(summary.avgPerMealCostJpy)}</div>
            </div>
            <div className="rounded-xl bg-secondary/50 p-2.5">
              <div className="text-muted-foreground">平均1日食費</div>
              <div className="font-bold text-sm mt-0.5">{formatYen(summary.avgPerDayCostJpy)}</div>
            </div>
            <div className="rounded-xl bg-secondary/50 p-2.5">
              <div className="text-muted-foreground">自炊 vs 外食・コンビニ</div>
              <div className="font-bold text-sm mt-0.5">
                自炊 {summary.homeCookingVsEatingOutPct.homeCookingPct}% / 外食等{" "}
                {summary.homeCookingVsEatingOutPct.eatingOutAndConvPct}%
              </div>
            </div>
            <div className="rounded-xl bg-secondary/50 p-2.5">
              <div className="text-muted-foreground">今月の実測 / 参考 / 推定</div>
              <div className="text-[11px] font-semibold mt-0.5">
                実測 {formatYen(summary.tierBreakdown.actualJpy)} / 推定{" "}
                {formatYen(summary.tierBreakdown.estimatedJpy)}
              </div>
            </div>
          </div>

          {summary.unknownPriceMealCount > 0 && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 p-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                価格が未確認の食事が今月 <strong>{summary.unknownPriceMealCount}件</strong>{" "}
                あります（0円として合算せず分離表示しています）。
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* カテゴリー別・店舗別グラフ */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>今月のカテゴリー別支出</CardTitle>
          </CardHeader>
          <CardContent>
            {summary.byCategory.length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">今月の支出データがありません</p>
            ) : (
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={summary.byCategory}
                      dataKey="amountJpy"
                      nameKey="label"
                      outerRadius={76}
                      label={({ name, percent }) => `${name} ${Math.round(percent * 100)}%`}
                    >
                      {summary.byCategory.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: number) => [formatYen(val), "支出"]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle>今月の店舗別支出（上位）</CardTitle>
          </CardHeader>
          <CardContent>
            {summary.byStore.length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">今月の店舗データがありません</p>
            ) : (
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={summary.byStore.slice(0, 6)} layout="vertical">
                    <XAxis type="number" tick={{ fontSize: 10 }} />
                    <YAxis type="category" dataKey="storeName" width={90} tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val: number) => [formatYen(val), "支出"]} />
                    <Bar dataKey="amountJpy" fill="#2563EB" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 実支出登録（まとめ買い按分・レシート読み取り対応） & 自炊食材単価マスタ */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-1.5">
                  <Wallet className="h-4 w-4 text-primary" /> 食費（実支出）を登録
                </CardTitle>
                <CardDescription>
                  スーパーのまとめ買いは実支出として1回計上し、各食の原価と二重計上しません
                </CardDescription>
              </div>
              <label className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium cursor-pointer hover:bg-secondary">
                {parsingReceipt ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Receipt className="h-3.5 w-3.5 text-primary" />
                )}
                <span>レシート読取</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleReceiptUpload(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          </CardHeader>
          <CardContent>
            {receiptMsg && (
              <div className="mb-3 rounded-xl bg-secondary p-2.5 text-xs text-foreground">
                {receiptMsg}
              </div>
            )}
            <form onSubmit={handleAddExpense} className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label>購入日</Label>
                  <Input
                    type="date"
                    value={spentDate}
                    onChange={(e) => setSpentDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>カテゴリー</Label>
                  <Select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as CostCategory)}
                  >
                    {Object.entries(COST_CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>店舗名</Label>
                  <Input
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="例：ライフ / セブン-イレブン"
                  />
                </div>
                <div className="space-y-1">
                  <Label>実際の支払金額（円）</Label>
                  <Input
                    type="number"
                    min={0}
                    required
                    value={amountText}
                    onChange={(e) => setAmountText(e.target.value)}
                    placeholder="例：1000"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label>内容</Label>
                <Input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="例：鶏むね肉・野菜・納豆まとめ買い"
                />
              </div>

              <div className="rounded-xl bg-secondary/50 p-3 space-y-2 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isBulkGrocery}
                    onChange={(e) => setIsBulkGrocery(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  <span className="font-medium">
                    複数食分の食材まとめ買い（実支出と消費原価を分離）
                  </span>
                </label>
                {isBulkGrocery && (
                  <div className="flex items-center gap-2">
                    <Label>何食分に分けるか：</Label>
                    <Input
                      type="number"
                      min={1}
                      max={30}
                      className="h-8 w-20 text-xs"
                      value={estimatedServings}
                      onChange={(e) => setEstimatedServings(Number(e.target.value) || 1)}
                    />
                    <span className="text-muted-foreground">
                      → 1食消費原価 約{formatYen(bulkSplitPreview.perServingConsumedCostJpy)}
                    </span>
                  </div>
                )}
              </div>

              <Button type="submit" className="w-full">
                <Plus className="h-4 w-4" /> 実支出を登録する
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* 自炊食材の購入単価登録（再利用用） */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-1.5">
              <Calculator className="h-4 w-4 text-primary" /> 自炊食材の購入単価マスタ
            </CardTitle>
            <CardDescription>
              購入価格と内容量を登録すると100g単価を自動計算し、次回以降の自炊原価に自動適用されます
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={handleAddIngredientPrice} className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label>食材名 *</Label>
                <Input
                  value={ingName}
                  onChange={(e) => setIngName(e.target.value)}
                  placeholder="例：鶏むね肉"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>購入店（任意）</Label>
                <Input
                  value={ingStore}
                  onChange={(e) => setIngStore(e.target.value)}
                  placeholder="例：業務スーパー"
                />
              </div>
              <div className="space-y-1">
                <Label>パック価格（円）*</Label>
                <Input
                  type="number"
                  min={1}
                  value={pkgPrice}
                  onChange={(e) => setPkgPrice(e.target.value)}
                  placeholder="例：294"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>内容量（g）*</Label>
                <Input
                  type="number"
                  min={1}
                  value={pkgWeight}
                  onChange={(e) => setPkgWeight(e.target.value)}
                  placeholder="例：300"
                  required
                />
              </div>
              <div className="col-span-2">
                <Button type="submit" variant="secondary" className="w-full">
                  <Plus className="h-4 w-4" /> 単価を登録・更新
                  {pkgPrice && pkgWeight
                    ? `（100gあたり約${Math.round((Number(pkgPrice) / Number(pkgWeight)) * 100)}円）`
                    : ""}
                </Button>
              </div>
            </form>

            <div className="space-y-1.5 max-h-44 overflow-y-auto pt-2 border-t">
              {state.ingredientPrices.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-2">
                  登録済みの購入単価はまだありません
                </p>
              ) : (
                state.ingredientPrices.map((ip) => (
                  <div
                    key={ip.id}
                    className="flex items-center justify-between text-xs rounded-lg bg-secondary/40 px-3 py-2"
                  >
                    <div>
                      <span className="font-semibold">{ip.ingredientName}</span>
                      {ip.storeName && (
                        <span className="text-muted-foreground ml-1.5">({ip.storeName})</span>
                      )}
                    </div>
                    <span className="font-bold text-primary">
                      ¥{ip.pricePer100gJpy} / 100g
                    </span>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 実支出履歴一覧 */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>実支出履歴（{state.expenses.length}件）</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {state.expenses.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">
              実支出の記録がまだありません。
            </p>
          ) : (
            state.expenses.map((exp) => {
              const badgeInfo = PRICE_SOURCE_LABELS[exp.priceSource];
              return (
                <div
                  key={exp.id}
                  className="rounded-xl border p-3 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-sm">{exp.description}</span>
                      <Badge variant="secondary">{COST_CATEGORY_LABELS[exp.category]}</Badge>
                      <Badge
                        variant={
                          badgeInfo.tier === "actual"
                            ? "success"
                            : badgeInfo.tier === "reference"
                            ? "blue"
                            : "warning"
                        }
                      >
                        {badgeInfo.label}
                      </Badge>
                      {exp.isBulkGrocery && (
                        <Badge variant="outline">
                          <Info className="h-3 w-3" /> {exp.estimatedServings}食按分
                        </Badge>
                      )}
                    </div>
                    <div className="text-muted-foreground">
                      {exp.spentDate} ・ {exp.storeName} {exp.memo ? `／ ${exp.memo}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold">{formatYen(exp.amountJpy)}</span>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => deleteExpense(exp.id)}
                      aria-label="支出を削除"
                    >
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
