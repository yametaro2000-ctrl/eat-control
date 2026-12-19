"use client";

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { useAppStore } from "@/lib/data/store";
import { toTokyoDateString } from "@/lib/domain/date-utils";
import {
  buildFallbackNutritionChatReply,
  buildQuestionForNutrient,
  getNutrientNumericValue,
} from "@/lib/domain/nutrition-chat";
import { evaluateNutrientIntake, sumNutrients } from "@/lib/domain/nutrition";
import { generateId } from "@/lib/utils";
import type { MealItemRecord, MealRecord, NutrientKey } from "@/types/domain";
import { NutritionChatDrawer } from "./NutritionChatDrawer";

export interface NutritionChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  suggestedFollowUps?: string[];
  fallbackMode?: boolean;
  fallbackReason?: string;
  createdAt: string;
}

export interface OpenNutritionChatOptions {
  date?: string;
  focusNutrientKey?: NutrientKey | null;
  initialQuestion?: string;
  autoSend?: boolean;
  draftItems?: MealItemRecord[];
  draftTitle?: string;
}

interface NutritionChatContextValue {
  isOpen: boolean;
  targetDate: string;
  focusNutrientKey: NutrientKey | null;
  draftItems: MealItemRecord[] | undefined;
  draftTitle: string | undefined;
  messages: NutritionChatMessage[];
  isSending: boolean;
  errorMsg: string | null;
  openChat: (options?: OpenNutritionChatOptions) => void;
  openChatForNutrient: (params: {
    nutrientKey: NutrientKey;
    date?: string;
    dateLabel?: string;
    autoSend?: boolean;
    draftItems?: MealItemRecord[];
    draftTitle?: string;
  }) => void;
  closeChat: () => void;
  setTargetDate: (date: string) => void;
  setFocusNutrientKey: (key: NutrientKey | null) => void;
  sendMessage: (
    text: string,
    override?: {
      date?: string;
      focusNutrientKey?: NutrientKey | null;
      draftItems?: MealItemRecord[];
      draftTitle?: string;
    }
  ) => Promise<void>;
  clearMessages: () => void;
}

const NutritionChatContext = createContext<NutritionChatContextValue | null>(null);

export function NutritionChatProvider({ children }: { children: React.ReactNode }) {
  const {
    state,
    isLocalPreviewMode,
    isOnline,
    currentMonthApiCostJpy,
    recordApiUsage,
  } = useAppStore();

  const [isOpen, setIsOpen] = useState(false);
  const [targetDate, setTargetDateState] = useState<string>(() => toTokyoDateString());
  const [focusNutrientKey, setFocusNutrientKey] = useState<NutrientKey | null>(null);
  const [draftItems, setDraftItems] = useState<MealItemRecord[] | undefined>(undefined);
  const [draftTitle, setDraftTitle] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<NutritionChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const messagesRef = useRef<NutritionChatMessage[]>(messages);
  messagesRef.current = messages;
  const sendingRef = useRef(false);

  const getMealsForDate = useCallback(
    (date: string): MealRecord[] =>
      state.meals
        .filter((m) => m.mealDate === date)
        .sort((a, b) => a.eatenAt.localeCompare(b.eatenAt)),
    [state.meals]
  );

  const sendMessage = useCallback(
    async (
      rawText: string,
      override?: {
        date?: string;
        focusNutrientKey?: NutrientKey | null;
        draftItems?: MealItemRecord[];
        draftTitle?: string;
      }
    ) => {
      const trimmed = rawText.trim();
      if (!trimmed || sendingRef.current) return;

      const useDate = override?.date ?? targetDate;
      const useFocus =
        override?.focusNutrientKey !== undefined ? override.focusNutrientKey : focusNutrientKey;
      const useDraftItems =
        override?.draftItems !== undefined ? override.draftItems : draftItems;
      const useDraftTitle =
        override?.draftTitle !== undefined ? override.draftTitle : draftTitle;

      const userMsg: NutritionChatMessage = {
        id: generateId("chat-u"),
        role: "user",
        content: trimmed,
        createdAt: new Date().toISOString(),
      };

      const historyBeforeSend = messagesRef.current.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setMessages((prev) => [...prev, userMsg]);
      setErrorMsg(null);
      setIsSending(true);
      sendingRef.current = true;

      const dayMeals = getMealsForDate(useDate);

      try {
        // オフライン時は即座にローカル分析エンジンで回答
        if (!isOnline) {
          const fallback = buildFallbackNutritionChatReply({
            question: trimmed,
            meals: dayMeals,
            target: state.nutritionTarget,
            profile: state.profile,
            focusNutrientKey: useFocus,
          });
          setMessages((prev) => [
            ...prev,
            {
              id: generateId("chat-a"),
              role: "assistant",
              content: fallback.reply,
              suggestedFollowUps: fallback.suggestedFollowUps,
              fallbackMode: true,
              fallbackReason: "offline",
              createdAt: new Date().toISOString(),
            },
          ]);
          return;
        }

        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (isLocalPreviewMode) headers["x-meal-compass-preview"] = "1";

        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers,
          body: JSON.stringify({
            message: trimmed,
            history: historyBeforeSend.slice(-10),
            targetDate: useDate,
            meals: dayMeals,
            draftItems: useDraftItems,
            draftTitle: useDraftTitle,
            target: state.nutritionTarget,
            profile: state.profile,
            focusNutrientKey: useFocus,
            monthlyBudgetJpy: state.profile.monthlyApiBudgetJpy,
            currentMonthSpentJpy: currentMonthApiCostJpy,
            stopOnBudgetReached: state.profile.stopAiOnBudgetReached,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "回答の取得に失敗しました。");
        }

        if (data.usage) {
          recordApiUsage({ ...data.usage, searchGrounded: false, status: "success" });
        }

        setMessages((prev) => [
          ...prev,
          {
            id: generateId("chat-a"),
            role: "assistant",
            content: data.reply,
            suggestedFollowUps: Array.isArray(data.suggestedFollowUps)
              ? data.suggestedFollowUps
              : [],
            fallbackMode: Boolean(data.fallbackMode),
            fallbackReason: data.fallbackReason,
            createdAt: new Date().toISOString(),
          },
        ]);
      } catch (err) {
        // 通信エラー時もローカル分析フォールバックで可能な限り回答を提供
        const fallback = buildFallbackNutritionChatReply({
          question: trimmed,
          meals: dayMeals,
          target: state.nutritionTarget,
          profile: state.profile,
          focusNutrientKey: useFocus,
        });
        setErrorMsg(
          err instanceof Error
            ? `${err.message}（ローカル栄養分析で代替回答を表示しました）`
            : "通信エラーのためローカル栄養分析で代替回答を表示しました。"
        );
        setMessages((prev) => [
          ...prev,
          {
            id: generateId("chat-a"),
            role: "assistant",
            content: fallback.reply,
            suggestedFollowUps: fallback.suggestedFollowUps,
            fallbackMode: true,
            fallbackReason: "client_fallback",
            createdAt: new Date().toISOString(),
          },
        ]);
      } finally {
        setIsSending(false);
        sendingRef.current = false;
      }
    },
    [
      targetDate,
      focusNutrientKey,
      draftItems,
      draftTitle,
      getMealsForDate,
      isOnline,
      isLocalPreviewMode,
      state.nutritionTarget,
      state.profile,
      currentMonthApiCostJpy,
      recordApiUsage,
    ]
  );

  const openChat = useCallback(
    (options?: OpenNutritionChatOptions) => {
      const nextDate = options?.date ?? toTokyoDateString();
      const nextFocus =
        options?.focusNutrientKey !== undefined ? options.focusNutrientKey : null;
      const nextDraftItems = options?.draftItems;
      const nextDraftTitle = options?.draftTitle;

      setTargetDateState(nextDate);
      setFocusNutrientKey(nextFocus);
      setDraftItems(nextDraftItems);
      setDraftTitle(nextDraftTitle);
      setErrorMsg(null);
      setIsOpen(true);

      if (options?.initialQuestion && options?.autoSend) {
        void sendMessage(options.initialQuestion, {
          date: nextDate,
          focusNutrientKey: nextFocus,
          draftItems: nextDraftItems,
          draftTitle: nextDraftTitle,
        });
      }
    },
    [sendMessage]
  );

  const openChatForNutrient = useCallback(
    (params: {
      nutrientKey: NutrientKey;
      date?: string;
      dateLabel?: string;
      autoSend?: boolean;
      draftItems?: MealItemRecord[];
      draftTitle?: string;
    }) => {
      const useDate = params.date ?? toTokyoDateString();
      const dayMeals = getMealsForDate(useDate);
      const totalsList = dayMeals.map((m) => m.totals);
      if (params.draftItems && params.draftItems.length > 0) {
        totalsList.push(sumNutrients(params.draftItems.map((i) => i.nutrients)));
      }
      const totals = sumNutrients(totalsList);
      const rule = state.nutritionTarget.nutrientRules[params.nutrientKey];

      let question = `${params.nutrientKey}の摂取状況と改善方法を教えてください。`;
      if (rule) {
        const actual = getNutrientNumericValue(totals, params.nutrientKey);
        const evaluation = evaluateNutrientIntake(rule, actual);
        question = buildQuestionForNutrient({
          rule,
          evaluation,
          actualValue: actual,
          dateLabel: params.dateLabel ?? (useDate === toTokyoDateString() ? "今日" : useDate),
        });
      }

      openChat({
        date: useDate,
        focusNutrientKey: params.nutrientKey,
        initialQuestion: question,
        autoSend: params.autoSend ?? true,
        draftItems: params.draftItems,
        draftTitle: params.draftTitle,
      });
    },
    [getMealsForDate, state.nutritionTarget.nutrientRules, openChat]
  );

  const closeChat = useCallback(() => {
    setIsOpen(false);
  }, []);

  const setTargetDate = useCallback((date: string) => {
    setTargetDateState(date);
    setDraftItems(undefined);
    setDraftTitle(undefined);
  }, []);

  const clearMessages = useCallback(() => {
    setMessages([]);
    setErrorMsg(null);
  }, []);

  const value = useMemo<NutritionChatContextValue>(
    () => ({
      isOpen,
      targetDate,
      focusNutrientKey,
      draftItems,
      draftTitle,
      messages,
      isSending,
      errorMsg,
      openChat,
      openChatForNutrient,
      closeChat,
      setTargetDate,
      setFocusNutrientKey,
      sendMessage,
      clearMessages,
    }),
    [
      isOpen,
      targetDate,
      focusNutrientKey,
      draftItems,
      draftTitle,
      messages,
      isSending,
      errorMsg,
      openChat,
      openChatForNutrient,
      closeChat,
      setTargetDate,
      sendMessage,
      clearMessages,
    ]
  );

  return (
    <NutritionChatContext.Provider value={value}>
      {children}
      <NutritionChatDrawer />
    </NutritionChatContext.Provider>
  );
}

export function useNutritionChat() {
  const ctx = useContext(NutritionChatContext);
  if (!ctx) {
    throw new Error("useNutritionChat must be used within NutritionChatProvider");
  }
  return ctx;
}
