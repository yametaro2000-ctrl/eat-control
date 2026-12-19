"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Send,
  Sparkles,
  Trash2,
  Loader2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  MessageCircleQuestion,
  Utensils,
  Calendar,
} from "lucide-react";
import { Badge, Button, ProgressBar } from "@/components/ui/primitives";
import { useAppStore } from "@/lib/data/store";
import { formatJapaneseDate, toTokyoDateString } from "@/lib/domain/date-utils";
import { evaluateNutrientIntake, sumNutrients } from "@/lib/domain/nutrition";
import {
  buildQuickQuestionsForDate,
  detectNutrientIssues,
  getNutrientContributors,
  getNutrientNumericValue,
} from "@/lib/domain/nutrition-chat";
import { formatOneDecimal } from "@/lib/domain/pfc";
import type { MealRecord, NutrientKey } from "@/types/domain";
import { useNutritionChat } from "./NutritionChatProvider";

const FALLBACK_REASON_LABELS: Record<string, string> = {
  offline: "オフラインのためローカル栄養分析で回答",
  budget_reached: "月間AI予算上限に達したためローカル栄養分析で回答",
  gemini_unconfigured: "ローカル栄養分析モードで回答",
  ai_error_fallback: "AI一時エラーのためローカル栄養分析で回答",
  client_fallback: "通信エラーのためローカル栄養分析で回答",
};

export function NutritionChatDrawer() {
  const { state } = useAppStore();
  const {
    isOpen,
    targetDate,
    focusNutrientKey,
    draftItems,
    draftTitle,
    messages,
    isSending,
    errorMsg,
    closeChat,
    setTargetDate,
    setFocusNutrientKey,
    sendMessage,
    clearMessages,
  } = useNutritionChat();

  const [inputText, setInputText] = useState("");
  const [showBreakdown, setShowBreakdown] = useState(true);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const today = toTokyoDateString();

  // 対象日の食事（保存前ドラフトがあれば含める）
  const effectiveMeals = useMemo<MealRecord[]>(() => {
    const saved = state.meals
      .filter((m) => m.mealDate === targetDate)
      .sort((a, b) => a.eatenAt.localeCompare(b.eatenAt));

    if (!draftItems || draftItems.length === 0) return saved;

    return [
      ...saved,
      {
        id: "draft-preview",
        userId: state.profile.id,
        eatenAt: `${targetDate}T12:00:00+09:00`,
        mealDate: targetDate,
        mealType: "other",
        title: `${draftTitle?.trim() || "入力中の食事"}（保存前）`,
        storeName: "",
        costCategory: "other",
        items: draftItems,
        images: [],
        totals: sumNutrients(draftItems.map((i) => i.nutrients)),
        isConfirmed: false,
        hasEstimatedValues: draftItems.some((i) => i.isEstimated),
        consumptionRatio: 1,
        actualPaidJpy: null,
        consumedCostJpy: null,
        costSource: "unknown",
        notes: "",
        isFavorite: false,
        createdAt: "",
        updatedAt: "",
      },
    ];
  }, [state.meals, state.profile.id, targetDate, draftItems, draftTitle]);

  const totals = useMemo(
    () => sumNutrients(effectiveMeals.map((m) => m.totals)),
    [effectiveMeals]
  );

  const issues = useMemo(
    () =>
      detectNutrientIssues({
        meals: effectiveMeals,
        totals,
        target: state.nutritionTarget,
      }),
    [effectiveMeals, totals, state.nutritionTarget]
  );

  // 内訳表示用の選択栄養素（明示フォーカス > 超過筆頭 > 不足筆頭 > 食塩）
  const activeBreakdownKey = useMemo<NutrientKey>(() => {
    if (focusNutrientKey && state.nutritionTarget.nutrientRules[focusNutrientKey]) {
      return focusNutrientKey;
    }
    if (issues.excesses[0]) return issues.excesses[0].key;
    if (issues.deficiencies[0]) return issues.deficiencies[0].key;
    return "salt";
  }, [focusNutrientKey, state.nutritionTarget.nutrientRules, issues]);

  // ピル候補（超過・不足項目 + 食塩・食物繊維・たんぱく質・脂質）
  const pillKeys = useMemo<NutrientKey[]>(() => {
    const ordered: NutrientKey[] = [];
    const add = (k: NutrientKey) => {
      if (!ordered.includes(k) && state.nutritionTarget.nutrientRules[k]) {
        ordered.push(k);
      }
    };
    if (focusNutrientKey) add(focusNutrientKey);
    for (const ex of issues.excesses.slice(0, 3)) add(ex.key);
    for (const def of issues.deficiencies.slice(0, 3)) add(def.key);
    add("salt");
    add("fiber");
    add("saturatedFat");
    add("protein");
    add("fat");
    return ordered.slice(0, 6);
  }, [focusNutrientKey, issues, state.nutritionTarget.nutrientRules]);

  const activeRule = state.nutritionTarget.nutrientRules[activeBreakdownKey];
  const activeValue = activeRule ? getNutrientNumericValue(totals, activeBreakdownKey) : null;
  const activeEval = activeRule ? evaluateNutrientIntake(activeRule, activeValue) : null;
  const activeContributors = useMemo(
    () => getNutrientContributors(effectiveMeals, activeBreakdownKey),
    [effectiveMeals, activeBreakdownKey]
  );

  const quickQuestions = useMemo(
    () =>
      buildQuickQuestionsForDate({
        meals: effectiveMeals,
        target: state.nutritionTarget,
        dateLabel: targetDate === today ? "今日" : targetDate,
      }),
    [effectiveMeals, state.nutritionTarget, targetDate, today]
  );

  // メッセージ追加時に最下部へスクロール
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isSending, isOpen]);

  // ESCキーで閉じる
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeChat();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, closeChat]);

  if (!isOpen) return null;

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = inputText.trim();
    if (!text || isSending) return;
    setInputText("");
    await sendMessage(text);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI栄養相談チャット"
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeChat();
      }}
    >
      <div className="bg-background w-full sm:max-w-lg h-full sm:h-[96vh] sm:my-auto sm:mr-3 sm:rounded-2xl border shadow-2xl flex flex-col overflow-hidden">
        {/* ヘッダー */}
        <div className="px-4 py-3 border-b bg-card flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-primary text-primary-foreground shrink-0">
                <Sparkles className="h-4 w-4" />
              </span>
              <h2 className="text-sm sm:text-base font-bold truncate">AI栄養相談チャット</h2>
            </div>
            <div className="flex items-center gap-2 mt-1 text-[11px] text-muted-foreground">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <Calendar className="h-3 w-3 shrink-0" />
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => {
                    if (e.target.value) setTargetDate(e.target.value);
                  }}
                  aria-label="相談対象の日付"
                  className="bg-transparent border border-border rounded-md px-1.5 py-0.5 text-[11px] text-foreground"
                />
              </label>
              <span>
                （{targetDate === today ? "今日" : formatJapaneseDate(targetDate)}・食事
                {effectiveMeals.length}件）
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearMessages}
                title="会話履歴をクリア"
                className="text-muted-foreground px-2"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline text-xs">クリア</span>
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={closeChat}
              aria-label="チャットを閉じる"
            >
              <X className="h-5 w-5" />
            </Button>
          </div>
        </div>

        {/* 上部：料理・食材別の栄養寄与内訳パネル（原因を即座に可視化） */}
        <div className="border-b bg-secondary/35 shrink-0">
          <button
            type="button"
            onClick={() => setShowBreakdown((v) => !v)}
            className="w-full px-4 py-2 flex items-center justify-between text-xs font-semibold text-foreground hover:bg-secondary/50 transition"
          >
            <span className="flex items-center gap-1.5">
              <Utensils className="h-3.5 w-3.5 text-primary" />
              どの料理・食材が多い？栄養素別の内訳
              {issues.excesses.length > 0 && (
                <Badge variant="danger">超過 {issues.excesses.length}</Badge>
              )}
              {issues.deficiencies.length > 0 && (
                <Badge variant="warning">不足 {issues.deficiencies.length}</Badge>
              )}
            </span>
            {showBreakdown ? (
              <ChevronUp className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            )}
          </button>

          {showBreakdown && activeRule && (
            <div className="px-4 pb-3 space-y-2">
              {/* 栄養素切替ピル */}
              <div className="flex flex-wrap gap-1">
                {pillKeys.map((key) => {
                  const rule = state.nutritionTarget.nutrientRules[key];
                  if (!rule) return null;
                  const val = getNutrientNumericValue(totals, key);
                  const ev = evaluateNutrientIntake(rule, val);
                  const active = key === activeBreakdownKey;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFocusNutrientKey(key)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium border transition inline-flex items-center gap-1 ${
                        active
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card text-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      <span>{rule.label}</span>
                      {(ev.status === "over_limit" || ev.status === "low") && (
                        <span
                          className={`inline-block h-1.5 w-1.5 rounded-full ${
                            active
                              ? "bg-primary-foreground"
                              : ev.status === "over_limit"
                              ? "bg-red-500"
                              : "bg-amber-500"
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* 選択栄養素の合計と料理・食材別寄与ランキング */}
              <div className="rounded-xl bg-card border p-2.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-bold">{activeRule.label}</span>
                    {activeEval && (
                      <Badge
                        variant={
                          activeEval.status === "over_limit"
                            ? "danger"
                            : activeEval.status === "caution" || activeEval.status === "low"
                            ? "warning"
                            : activeEval.status === "good"
                            ? "success"
                            : "outline"
                        }
                      >
                        {activeEval.label}
                      </Badge>
                    )}
                  </div>
                  <div className="font-bold text-right">
                    {activeValue === null
                      ? "未確認"
                      : `${formatOneDecimal(activeValue)}${activeRule.unit}`}
                    {(activeRule.targetMax ?? activeRule.targetValue) !== null && (
                      <span className="text-[11px] font-normal text-muted-foreground">
                        {" / "}
                        {activeRule.basisKind === "LIMIT" ? "上限 " : "目標 "}
                        {formatOneDecimal(activeRule.targetMax ?? activeRule.targetValue)}
                        {activeRule.unit}
                      </span>
                    )}
                  </div>
                </div>

                {activeContributors.byItem.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    この日の食事から {activeRule.label} の内訳データはまだありません。
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold text-muted-foreground">
                      多く含まれる料理・食材トップ{Math.min(4, activeContributors.byItem.length)}
                    </div>
                    {activeContributors.byItem.slice(0, 4).map((c, idx) => (
                      <div key={`${c.mealId}-${c.itemId}-${idx}`} className="space-y-0.5">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate">
                            <span className="text-muted-foreground mr-1">{idx + 1}.</span>
                            <span className="font-semibold">{c.itemName}</span>
                            <span className="text-muted-foreground ml-1">
                              （{c.mealTypeLabel}・{c.mealTitle} / {c.effectiveWeightG}g）
                            </span>
                          </span>
                          <span className="font-bold shrink-0">
                            {formatOneDecimal(c.value)}
                            {activeRule.unit}
                            <span className="text-[10px] font-normal text-muted-foreground ml-1">
                              ({Math.round(c.sharePct)}%)
                            </span>
                          </span>
                        </div>
                        <ProgressBar
                          value={c.sharePct}
                          className="h-1.5"
                          colorClass={
                            activeEval?.status === "over_limit"
                              ? "bg-red-500"
                              : activeRule.basisKind === "LIMIT"
                              ? "bg-amber-500"
                              : "bg-primary"
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* チャットメッセージ領域 */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.length === 0 && (
            <div className="space-y-3">
              <div className="rounded-2xl bg-accent/50 border border-primary/20 p-3.5 text-xs space-y-1.5">
                <div className="font-bold text-foreground flex items-center gap-1.5">
                  <MessageCircleQuestion className="h-4 w-4 text-primary" />
                  食事の栄養について何でも質問できます
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  「食塩相当量が多い原因はどの料理の何？」「不足している食物繊維を補うには何を食べたらいい？」「コンビニで買える減塩・高繊維のものは？」など、登録した食事とアレルギー・残りカロリーを踏まえて具体的にお答えします。
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-muted-foreground">
                  今の状況からおすすめの質問（タップですぐ送信）
                </div>
                <div className="flex flex-col gap-1.5">
                  {quickQuestions.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      disabled={isSending}
                      onClick={() => {
                        if (q.focusNutrientKey) setFocusNutrientKey(q.focusNutrientKey);
                        void sendMessage(q.prompt, {
                          focusNutrientKey: q.focusNutrientKey ?? focusNutrientKey,
                        });
                      }}
                      className="text-left rounded-xl border bg-card hover:bg-accent/60 hover:border-primary/40 px-3 py-2.5 text-xs transition flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-foreground">{q.label}</span>
                      <Badge
                        variant={
                          q.kind === "excess"
                            ? "danger"
                            : q.kind === "deficiency"
                            ? "warning"
                            : "secondary"
                        }
                      >
                        {q.kind === "excess"
                          ? "超過対策"
                          : q.kind === "deficiency"
                          ? "不足補完"
                          : "全体相談"}
                      </Badge>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((msg, idx) => {
            const isUser = msg.role === "user";
            const isLatestAssistant = !isUser && idx === messages.length - 1;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? "items-end" : "items-start"} gap-1.5`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap break-words ${
                    isUser
                      ? "bg-primary text-primary-foreground rounded-br-md"
                      : "bg-card border text-foreground rounded-bl-md shadow-xs"
                  }`}
                >
                  {msg.content}
                  {!isUser && msg.fallbackMode && (
                    <div className="mt-2 pt-1.5 border-t border-border/60 text-[10px] text-muted-foreground">
                      ※ {FALLBACK_REASON_LABELS[msg.fallbackReason ?? ""] ?? "ローカル栄養分析で回答"}
                    </div>
                  )}
                </div>

                {/* 最新のAI応答に続くフォローアップ質問チップ */}
                {isLatestAssistant &&
                  msg.suggestedFollowUps &&
                  msg.suggestedFollowUps.length > 0 &&
                  !isSending && (
                    <div className="flex flex-wrap gap-1.5 max-w-[95%] pt-0.5">
                      {msg.suggestedFollowUps.map((f, fIdx) => (
                        <button
                          key={fIdx}
                          type="button"
                          onClick={() => void sendMessage(f)}
                          className="rounded-full border border-primary/30 bg-accent/50 hover:bg-accent text-accent-foreground px-2.5 py-1 text-[11px] font-medium transition text-left"
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
              </div>
            );
          })}

          {isSending && (
            <div className="flex items-start">
              <div className="rounded-2xl rounded-bl-md bg-card border px-3.5 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                <span>食事内訳と栄養バランスを分析して回答を作成中...</span>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* 入力フォーム */}
        <form
          onSubmit={handleSubmit}
          className="p-3 border-t bg-card shrink-0 space-y-1.5"
        >
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={2}
              placeholder="例：食塩が多い原因は何？／食物繊維をコンビニで補うなら？"
              disabled={isSending}
              className="flex-1 resize-none rounded-xl border border-input bg-background px-3 py-2 text-xs sm:text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            />
            <Button
              type="submit"
              size="icon"
              disabled={isSending || !inputText.trim()}
              aria-label="質問を送信"
              className="h-10 w-10 shrink-0 rounded-xl"
            >
              {isSending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </Button>
          </div>
          <div className="flex items-center justify-between text-[10px] text-muted-foreground px-0.5">
            <span>Enterで送信 ／ Shift+Enterで改行</span>
            <span>アレルギー・残りカロリーを考慮して回答</span>
          </div>
        </form>
      </div>
    </div>
  );
}
