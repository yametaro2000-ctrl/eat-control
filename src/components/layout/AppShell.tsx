"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  CalendarDays,
  Plus,
  BarChart3,
  Wallet,
  UserCircle2,
  Moon,
  Sun,
  WifiOff,
  UtensilsCrossed,
  FlaskConical,
  MessageCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/data/store";
import { useNutritionChat } from "@/components/chat/NutritionChatProvider";

const NAV_ITEMS = [
  { href: "/", label: "ホーム", icon: Home },
  { href: "/history", label: "食事履歴", icon: CalendarDays },
  { href: "/meals/new", label: "食事登録", icon: Plus, isCenter: true },
  { href: "/analytics", label: "分析", icon: BarChart3 },
  { href: "/expenses", label: "食費", icon: Wallet },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isLocalPreviewMode, isOnline, state, loadVerificationSample } = useAppStore();
  const { isOpen: isChatOpen, openChat } = useNutritionChat();
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("mc_theme") : null;
    if (saved === "dark") {
      setDarkMode(true);
      document.documentElement.classList.add("dark");
    }
    // Service Worker 登録（PWA対応）
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // 開発環境等での登録失敗は静かに無視
      });
    }
  }, []);

  const toggleDarkMode = () => {
    const next = !darkMode;
    setDarkMode(next);
    if (next) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("mc_theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("mc_theme", "light");
    }
  };

  // ログイン画面ではナビゲーション非表示
  if (pathname === "/login") {
    return <main className="min-h-screen">{children}</main>;
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* オフライン通知 */}
      {!isOnline && (
        <div
          role="alert"
          className="bg-amber-600 text-white text-xs px-4 py-2 flex items-center justify-center gap-2"
        >
          <WifiOff className="h-3.5 w-3.5" />
          <span>オフライン状態です。AI解析は停止していますが、手動記録と履歴閲覧は利用できます。</span>
        </div>
      )}

      {/* ローカル検証モード明示バナー（本番データと明確に分離） */}
      {isLocalPreviewMode && (
        <div className="bg-blue-50 dark:bg-blue-950/60 border-b border-blue-200 dark:border-blue-900 px-3 py-1.5 text-[11px] text-blue-800 dark:text-blue-200">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium">
              <FlaskConical className="h-3.5 w-3.5 shrink-0" />
              ローカル検証モード（Supabase未設定・ブラウザ保存）
              {state.isSampleLoaded && " — 検証サンプル投入中"}
            </span>
            {!state.isSampleLoaded && (
              <button
                type="button"
                onClick={loadVerificationSample}
                className="underline font-semibold hover:opacity-80"
              >
                検証用サンプルデータを投入
              </button>
            )}
          </div>
        </div>
      )}

      {/* ヘッダー（モバイル・PC共通、右上に設定・プロフィールアイコン） */}
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md">
        <div className="max-w-5xl mx-auto h-14 px-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-bold text-base tracking-tight">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <UtensilsCrossed className="h-4 w-4" />
            </span>
            <span>食事管理くん</span>
          </Link>

          {/* PC向けトップナビ */}
          <nav className="hidden md:flex items-center gap-1" aria-label="メインナビゲーション">
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-medium transition",
                    item.isCenter
                      ? "bg-primary text-primary-foreground shadow-sm hover:opacity-90"
                      : active
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-secondary"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openChat()}
              aria-label="AI栄養相談チャットを開く"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary/10 hover:bg-primary/20 text-primary px-3 text-xs font-semibold transition"
            >
              <MessageCircle className="h-4 w-4" />
              <span className="hidden sm:inline">AIに質問</span>
            </button>
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="ダークモード切替"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-secondary text-muted-foreground transition"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Link
              href="/settings"
              aria-label="設定・プロフィール"
              className={cn(
                "inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-secondary transition",
                pathname.startsWith("/settings")
                  ? "bg-accent text-primary"
                  : "text-muted-foreground"
              )}
            >
              <UserCircle2 className="h-5 w-5" />
            </Link>
          </div>
        </div>
      </header>

      {/* メインコンテンツ */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-4 pt-4 pb-24 md:pb-10">
        {children}
      </main>

      {/* フローティングAI栄養相談ボタン */}
      {!isChatOpen && (
        <button
          type="button"
          onClick={() => openChat()}
          aria-label="AI栄養相談チャットを開く"
          className="fixed bottom-20 md:bottom-6 right-4 z-30 inline-flex items-center gap-2 rounded-full bg-primary text-primary-foreground px-4 py-2.5 text-xs font-bold shadow-lg hover:opacity-95 active:scale-95 transition ring-2 ring-background"
        >
          <MessageCircle className="h-4 w-4" />
          <span>栄養をAIに質問</span>
        </button>
      )}

      {/* スマートフォン下部固定ナビゲーション（5項目：中央が大きな＋食事登録） */}
      <nav
        aria-label="モバイルナビゲーション"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t bg-card/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-5 items-end max-w-lg mx-auto px-1 pt-1.5 pb-1">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            const Icon = item.icon;
            if (item.isCenter) {
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-label="食事を登録する"
                  className="flex flex-col items-center justify-center -mt-5"
                >
                  <span className="flex h-13 w-13 p-3.5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-background active:scale-95 transition">
                    <Icon className="h-6 w-6 stroke-[2.5]" />
                  </span>
                  <span className="text-[10px] font-semibold text-primary mt-0.5">
                    {item.label}
                  </span>
                </Link>
              );
            }
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex flex-col items-center justify-center py-1 rounded-lg transition",
                  active ? "text-primary font-semibold" : "text-muted-foreground"
                )}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] mt-0.5">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
