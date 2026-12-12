// ============================================================================
// Asia/Tokyo 基準の日時ユーティリティ
// ============================================================================

export const TOKYO_TZ = "Asia/Tokyo";

/**
 * 指定Dateを Asia/Tokyo の YYYY-MM-DD に変換する
 */
export function toTokyoDateString(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("ja-JP", {
    timeZone: TOKYO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

/**
 * ISO文字列を Asia/Tokyo の YYYY-MM-DD に変換
 */
export function isoToTokyoDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return toTokyoDateString();
  }
  return toTokyoDateString(parsed);
}

/**
 * ISO文字列を Asia/Tokyo の HH:mm に変換
 */
export function formatTokyoTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "--:--";
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: TOKYO_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed);
}

/**
 * YYYY-MM-DD から YYYY年M月D日（曜） 形式へフォーマット
 */
export function formatJapaneseDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
  const w = weekdays[dt.getUTCDay()];
  return `${y}年${m}月${d}日（${w}）`;
}

/**
 * 生年月日（YYYY-MM-DD）から満年齢を算出
 */
export function calculateAge(birthDateStr: string, refDateStr?: string): number {
  const todayStr = refDateStr ?? toTokyoDateString();
  const [by, bm, bd] = birthDateStr.split("-").map(Number);
  const [ty, tm, td] = todayStr.split("-").map(Number);
  if (!by || !bm || !bd || !ty || !tm || !td) return 30;

  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) {
    age -= 1;
  }
  return Math.max(0, age);
}

/**
 * 2つの YYYY-MM-DD 間の実日数（end - start）
 */
export function diffDays(startDateStr: string, endDateStr: string): number {
  const [sy, sm, sd] = startDateStr.split("-").map(Number);
  const [ey, em, ed] = endDateStr.split("-").map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((endUtc - startUtc) / (1000 * 60 * 60 * 24));
}

/**
 * YYYY-MM-DD に日数を加算して YYYY-MM-DD を返す
 */
export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * YYYY-MM-DD に月数を加算
 */
export function addMonths(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, d));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * 開始日〜終了日（両端含む）の YYYY-MM-DD 配列を返す
 */
export function getDateRange(startDateStr: string, endDateStr: string): string[] {
  const days = diffDays(startDateStr, endDateStr);
  if (days < 0) return [];
  const result: string[] = [];
  for (let i = 0; i <= days; i++) {
    result.push(addDays(startDateStr, i));
  }
  return result;
}

/**
 * 指定月の初日と末日（YYYY-MM-DD）を返す
 */
export function getMonthBounds(dateStr: string): {
  start: string;
  end: string;
  daysInMonth: number;
  dayOfMonth: number;
} {
  const [y, m, d] = dateStr.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return {
    start: `${y}-${mm}-01`,
    end: `${y}-${mm}-${String(daysInMonth).padStart(2, "0")}`,
    daysInMonth,
    dayOfMonth: d,
  };
}
