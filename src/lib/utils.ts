import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatYen(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return "未確認";
  }
  return `¥${Math.round(amount).toLocaleString("ja-JP")}`;
}

export function formatKcal(kcal: number | null | undefined): string {
  if (kcal === null || kcal === undefined || Number.isNaN(kcal)) {
    return "—";
  }
  return `${Math.round(kcal).toLocaleString("ja-JP")} kcal`;
}

/**
 * Supabase PostgreSQL の UUID カラムと完全互換な UUID v4 を生成する
 * （引数 _prefix は後方互換のために受け取るが出力は厳密な UUID v4）
 */
export function generateId(_prefix?: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // UUID v4 フォールバック
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
