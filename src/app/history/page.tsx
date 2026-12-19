"use client";

import React, { useMemo, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import {
  CalendarDays,
  List,
  Clock,
  Image as ImageIcon,
  Search,
  Copy,
  Trash2,
  Star,
  ArrowRightLeft,
  Edit3,
  Check,
  X,
  Ban,
  ChevronLeft,
  ChevronRight,
  Utensils,
  MessageCircleQuestion,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@/components/ui/primitives";
import { useAppStore } from "@/lib/data/store";
import { useNutritionChat } from "@/components/chat/NutritionChatProvider";
import {
  formatJapaneseDate,
  formatTokyoTime,
  getMonthBounds,
  toTokyoDateString,
} from "@/lib/domain/date-utils";
import { sumNutrients } from "@/lib/domain/nutrition";
import { formatOneDecimal } from "@/lib/domain/pfc";
import { formatYen, generateId } from "@/lib/utils";
import type { MealRecord } from "@/types/domain";

type ViewMode = "calendar" | "timeline" | "gallery" | "list";

const MEAL_TYPE_JA: Record<string, string> = {
  breakfast: "朝食",
  lunch: "昼食",
  dinner: "夕食",
  snack: "間食",
  late_night: "夜食",
  drink: "飲み物",
  other: "その他",
};

function HistoryInner() {
  const searchParams = useSearchParams();
  const {
    state,
    updateMeal,
    deleteMeal,
    duplicateMeal,
    setDailyLogStatus,
    addFavoriteMeal,
  } = useAppStore();
  const { openChat } = useNutritionChat();

  const today = toTokyoDateString();
  const initialDate = searchParams.get("date") || today;

  const [viewMode, setViewMode] = useState<ViewMode>("calendar");
  const [selectedDate, setSelectedDate] = useState<string>(initialDate);
  const [calendarMonth, setCalendarMonth] = useState<string>(initialDate.slice(0, 7)); // YYYY-MM

  // 検索・絞り込み
  const [keyword, setKeyword] = useState<string>("");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [minCal, setMinCal] = useState<string>("");
  const [maxCal, setMaxCal] = useState<string>("");
  const [maxCost, setMaxCost] = useState<string>("");

  // インライン編集状態
  const [editingMealId, setEditingMealId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState<string>("");
  const [editDate, setEditDate] = useState<string>("");
  const [editPaid, setEditPaid] = useState<string>("");
  const [editNotes, setEditNotes] = useState<string>("");

  const filteredMeals = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return state.meals.filter((m) => {
      if (q) {
        const text = [
          m.title,
          m.storeName,
          m.notes,
          ...m.items.map((i) => i.name),
        ]
          .join(" ")
          .toLowerCase();
        if (!text.includes(q)) return false;
      }
      if (dateFrom && m.mealDate < dateFrom) return false;
      if (dateTo && m.mealDate > dateTo) return false;
      const cal = m.totals.officialCalories ?? m.totals.pfcCalories ?? 0;
      if (minCal && cal < Number(minCal)) return false;
      if (maxCal && cal > Number(maxCal)) return false;
      const cost = m.actualPaidJpy ?? m.consumedCostJpy;
      if (maxCost && cost !== null && cost > Number(maxCost)) return false;
      return true;
    });
  }, [state.meals, keyword, dateFrom, dateTo, minCal, maxCal, maxCost]);

  // カレンダーグリッド生成
  const calendarDays = useMemo(() => {
    const bounds = getMonthBounds(`${calendarMonth}-01`);
    const [y, m] = calendarMonth.split("-").map(Number);
    const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const cells: Array<{ date: string | null }> = [];
    for (let i = 0; i < firstWeekday; i++) cells.push({ date: null });
    for (let d = 1; d <= bounds.daysInMonth; d++) {
      cells.push({
        date: `${calendarMonth}-${String(d).padStart(2, "0")}`,
      });
    }
    return cells;
  }, [calendarMonth]);

  const mealsByDateMap = useMemo(() => {
    const map = new Map<string, MealRecord[]>();
    for (const m of state.meals) {
      const list = map.get(m.mealDate) ?? [];
      list.push(m);
      map.set(m.mealDate, list);
    }
    return map;
  }, [state.meals]);

  const dailyLogMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of state.dailyLogs) map.set(l.logDate, l.status);
    return map;
  }, [state.dailyLogs]);

  const selectedDayMeals = useMemo(
    () =>
      (mealsByDateMap.get(selectedDate) ?? []).sort((a, b) =>
        a.eatenAt.localeCompare(b.eatenAt)
      ),
    [mealsByDateMap, selectedDate]
  );
  const selectedDayTotals = useMemo(
    () => sumNutrients(selectedDayMeals.map((m) => m.totals)),
    [selectedDayMeals]
  );
  const selectedDayWeight = useMemo(
    () => state.weights.find((w) => w.measuredDate === selectedDate) ?? null,
    [state.weights, selectedDate]
  );
  const selectedDayStatus = dailyLogMap.get(selectedDate) ?? "unrecorded";

  const shiftMonth = (delta: number) => {
    const [y, m] = calendarMonth.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    setCalendarMonth(
      `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`
    );
  };

  const startEditing = (m: MealRecord) => {
    setEditingMealId(m.id);
    setEditTitle(m.title);
    setEditDate(m.mealDate);
    setEditPaid(m.actualPaidJpy !== null ? String(m.actualPaidJpy) : "");
    setEditNotes(m.notes);
  };

  const commitEdit = async (m: MealRecord) => {
    const timePart = formatTokyoTime(m.eatenAt);
    await updateMeal({
      ...m,
      title: editTitle.trim() || m.title,
      mealDate: editDate,
      eatenAt: `${editDate}T${timePart === "--:--" ? "12:00" : timePart}:00+09:00`,
      actualPaidJpy: editPaid.trim() === "" ? null : Math.max(0, Math.round(Number(editPaid))),
      notes: editNotes,
    });
    setEditingMealId(null);
  };

  const renderMealRow = (m: MealRecord) => {
    const isEditing = editingMealId === m.id;
    const cal = m.totals.officialCalories ?? m.totals.pfcCalories;
    const cost = m.actualPaidJpy ?? m.consumedCostJpy;

    return (
      <div key={m.id} className="rounded-xl border p-3 space-y-2 bg-card">
        {isEditing ? (
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <Label>料理名</Label>
                <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
              </div>
              <div>
                <Label>別日へ移動（日付変更）</Label>
                <Input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} />
              </div>
              <div>
                <Label>実支払金額（円）</Label>
                <Input
                  type="number"
                  value={editPaid}
                  onChange={(e) => setEditPaid(e.target.value)}
                  placeholder="空欄=未確認"
                />
              </div>
            </div>
            <Input
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="メモ"
            />
            <div className="flex justify-end gap-1.5">
              <Button size="sm" variant="outline" onClick={() => setEditingMealId(null)}>
                <X className="h-3.5 w-3.5" /> キャンセル
              </Button>
              <Button size="sm" onClick={() => commitEdit(m)}>
                <Check className="h-3.5 w-3.5" /> 変更を保存
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="flex gap-3 min-w-0">
                {m.images[0]?.previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={m.images[0].previewUrl}
                    alt={m.title}
                    className="h-14 w-14 rounded-lg object-cover shrink-0"
                  />
                ) : (
                  <div className="h-14 w-14 rounded-lg bg-secondary flex items-center justify-center shrink-0 text-muted-foreground">
                    <Utensils className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Badge variant="secondary">{MEAL_TYPE_JA[m.mealType]}</Badge>
                    <span className="font-bold text-sm">{m.title}</span>
                    {m.storeName && (
                      <span className="text-[11px] text-muted-foreground">({m.storeName})</span>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {m.mealDate} {formatTokyoTime(m.eatenAt)} ・ P{" "}
                    {formatOneDecimal(m.totals.protein)}g / F {formatOneDecimal(m.totals.fat)}g / C{" "}
                    {formatOneDecimal(m.totals.carb)}g / 塩分 {formatOneDecimal(m.totals.salt)}g
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    食材: {m.items.map((i) => `${i.name}(${Math.round(i.effectiveWeightG)}g)`).join("、")}
                  </div>
                  {m.notes && <p className="text-[11px] text-foreground/80 mt-0.5">メモ: {m.notes}</p>}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-bold">
                  {cal !== null ? `${Math.round(cal)} kcal` : "未確認"}
                </div>
                <div className="text-xs text-muted-foreground">{formatYen(cost)}</div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-1 pt-1 border-t">
              <Button size="sm" variant="ghost" onClick={() => startEditing(m)}>
                <Edit3 className="h-3.5 w-3.5" /> 編集・別日移動
              </Button>
              <Button size="sm" variant="ghost" onClick={() => duplicateMeal(m.id, today)}>
                <Copy className="h-3.5 w-3.5" /> 今日に複製・再登録
              </Button>
              {(() => {
                const alreadyFav = state.favorites.some(
                  (f) =>
                    f.name.trim().toLowerCase() === m.title.trim().toLowerCase() &&
                    (f.batchServings ?? 1) === (m.batchServings ?? 1)
                );
                return (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={alreadyFav}
                    className={alreadyFav ? "text-amber-600 opacity-100" : ""}
                    onClick={() =>
                      addFavoriteMeal({
                        id: generateId("fav"),
                        name: m.title,
                        defaultMealType: m.mealType,
                        storeName: m.storeName,
                        costCategory: m.costCategory,
                        batchServings: m.batchServings,
                        itemsSnapshot: m.items,
                        totalCaloriesKcal: cal,
                        totalProteinG: m.totals.protein,
                        totalFatG: m.totals.fat,
                        totalCarbG: m.totals.carb,
                        totalFiberG: m.totals.fiber,
                        totalSaltG: m.totals.salt,
                        estimatedCostJpy: cost,
                        usageCount: 1,
                      })
                    }
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        alreadyFav ? "fill-amber-500 text-amber-500" : ""
                      }`}
                    />
                    {alreadyFav ? "お気に入り済み" : "お気に入り"}
                  </Button>
                );
              })()}
              <Button
                size="sm"
                variant="ghost"
                className="text-red-600 hover:text-red-700"
                onClick={() => deleteMeal(m.id)}
              >
                <Trash2 className="h-3.5 w-3.5" /> 削除
              </Button>
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">食事履歴・カレンダー</h1>
          <p className="text-xs text-muted-foreground">
            編集・削除時は日次・週次・月次集計が自動で再計算されます
          </p>
        </div>

        {/* 4つの表示方法切替 */}
        <div className="flex gap-1 bg-secondary/70 p-1 rounded-xl">
          {[
            { id: "calendar", label: "カレンダー", icon: CalendarDays },
            { id: "timeline", label: "タイムライン", icon: Clock },
            { id: "gallery", label: "ギャラリー", icon: ImageIcon },
            { id: "list", label: "一覧", icon: List },
          ].map((v) => {
            const Icon = v.icon;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setViewMode(v.id as ViewMode)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  viewMode === v.id
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{v.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 検索・絞り込みパネル */}
      <Card>
        <CardContent className="p-3 grid grid-cols-2 sm:grid-cols-6 gap-2">
          <div className="col-span-2 relative">
            <Search className="h-3.5 w-3.5 absolute left-3 top-3 text-muted-foreground" />
            <Input
              className="pl-8 h-9 text-xs"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="料理名・食材名・店舗名で検索"
            />
          </div>
          <Input
            type="date"
            className="h-9 text-xs"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="開始日"
          />
          <Input
            type="date"
            className="h-9 text-xs"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="終了日"
          />
          <Input
            type="number"
            className="h-9 text-xs"
            value={minCal}
            onChange={(e) => setMinCal(e.target.value)}
            placeholder="下限kcal"
          />
          <Input
            type="number"
            className="h-9 text-xs"
            value={maxCost}
            onChange={(e) => setMaxCost(e.target.value)}
            placeholder="上限食費(円)"
          />
        </CardContent>
      </Card>

      {/* カレンダー表示 */}
      {viewMode === "calendar" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Card className="lg:col-span-6">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <Button size="icon" variant="ghost" onClick={() => shiftMonth(-1)}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <CardTitle>{calendarMonth.replace("-", "年")}月</CardTitle>
                <Button size="icon" variant="ghost" onClick={() => shiftMonth(1)}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-7 text-center text-[11px] font-medium text-muted-foreground mb-1">
                {["日", "月", "火", "水", "木", "金", "土"].map((w) => (
                  <div key={w} className="py-1">
                    {w}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {calendarDays.map((cell, i) => {
                  if (!cell.date) return <div key={`empty-${i}`} />;
                  const dayMeals = mealsByDateMap.get(cell.date) ?? [];
                  const status = dailyLogMap.get(cell.date);
                  const cal = dayMeals.reduce(
                    (a, b) => a + (b.totals.officialCalories ?? b.totals.pfcCalories ?? 0),
                    0
                  );
                  const selected = cell.date === selectedDate;
                  return (
                    <button
                      key={cell.date}
                      type="button"
                      onClick={() => setSelectedDate(cell.date!)}
                      className={`h-14 rounded-xl border p-1 flex flex-col items-center justify-between text-xs transition ${
                        selected
                          ? "border-primary bg-accent ring-1 ring-primary"
                          : "bg-card hover:bg-secondary/50"
                      }`}
                    >
                      <span className={cell.date === today ? "font-bold text-primary" : ""}>
                        {Number(cell.date.slice(8))}
                      </span>
                      {dayMeals.length > 0 ? (
                        <span className="text-[9px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {Math.round(cal)}
                        </span>
                      ) : status === "explicit_no_meal" ? (
                        <span className="text-[9px] text-amber-600">食事なし</span>
                      ) : (
                        <span className="text-[9px] text-muted-foreground/40">—</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* 選択日の詳細 */}
          <Card className="lg:col-span-6">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>{formatJapaneseDate(selectedDate)}</CardTitle>
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedDayMeals.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openChat({ date: selectedDate })}
                    >
                      <MessageCircleQuestion className="h-3.5 w-3.5" /> この日の栄養をAIに質問
                    </Button>
                  )}
                  {selectedDayMeals.length === 0 && (
                    <Button
                      size="sm"
                      variant={selectedDayStatus === "explicit_no_meal" ? "default" : "outline"}
                      onClick={() =>
                        setDailyLogStatus(
                          selectedDate,
                          selectedDayStatus === "explicit_no_meal"
                            ? "unrecorded"
                            : "explicit_no_meal",
                          "明示的に食事なしとして記録"
                        )
                      }
                    >
                      <Ban className="h-3.5 w-3.5" />
                      {selectedDayStatus === "explicit_no_meal"
                        ? "明示的「食事なし」解除"
                        : "この日は「食事なし」と明示記録"}
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-xl bg-secondary/50 p-2.5">
                  <div className="text-muted-foreground">合計カロリー</div>
                  <div className="text-base font-bold">
                    {selectedDayMeals.length > 0
                      ? `${Math.round(
                          selectedDayTotals.officialCalories ??
                            selectedDayTotals.pfcCalories ??
                            0
                        )} kcal`
                      : selectedDayStatus === "explicit_no_meal"
                      ? "0 kcal (明示)"
                      : "未記録"}
                  </div>
                </div>
                <div className="rounded-xl bg-secondary/50 p-2.5">
                  <div className="text-muted-foreground">PFC合計</div>
                  <div className="font-bold mt-0.5">
                    P{formatOneDecimal(selectedDayTotals.protein)} / F
                    {formatOneDecimal(selectedDayTotals.fat)} / C
                    {formatOneDecimal(selectedDayTotals.carb)}
                  </div>
                </div>
                <div className="rounded-xl bg-secondary/50 p-2.5">
                  <div className="text-muted-foreground">当日の体重</div>
                  <div className="text-base font-bold">
                    {selectedDayWeight ? `${selectedDayWeight.weightKg} kg` : "未測定"}
                  </div>
                </div>
              </div>

              {selectedDayMeals.length === 0 ? (
                <div className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
                  {selectedDayStatus === "explicit_no_meal"
                    ? "この日は「明示的に食事をしていない日」として記録されています（未記録日とは区別されます）。"
                    : "この日の食事記録はありません（未記録日として扱い、平均値計算では0gに含めません）。"}
                </div>
              ) : (
                <div className="space-y-2">{selectedDayMeals.map(renderMealRow)}</div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* タイムライン / 一覧表示 */}
      {(viewMode === "timeline" || viewMode === "list") && (
        <div className="space-y-2.5">
          {filteredMeals.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                条件に一致する食事記録がありません。
              </CardContent>
            </Card>
          ) : (
            filteredMeals.map(renderMealRow)
          )}
        </div>
      )}

      {/* 写真ギャラリー表示 */}
      {viewMode === "gallery" && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {filteredMeals.map((m) => (
            <Card key={m.id} className="overflow-hidden">
              {m.images[0]?.previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={m.images[0].previewUrl}
                  alt={m.title}
                  className="h-36 w-full object-cover"
                />
              ) : (
                <div className="h-36 w-full bg-secondary flex items-center justify-center text-muted-foreground">
                  <Utensils className="h-7 w-7" />
                </div>
              )}
              <div className="p-2.5 space-y-0.5">
                <div className="text-xs font-bold truncate">{m.title}</div>
                <div className="text-[11px] text-muted-foreground">
                  {m.mealDate} ・ {Math.round(m.totals.officialCalories ?? m.totals.pfcCalories ?? 0)}
                  kcal
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default function HistoryPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">読み込み中...</div>}>
      <HistoryInner />
    </Suspense>
  );
}
