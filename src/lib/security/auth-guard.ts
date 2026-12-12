// ============================================================================
// サーバー側セキュリティ検証（認証・許可メール・レート制限・プロンプト防御）
// ============================================================================

import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isLocalPreviewAllowed, isSupabaseConfigured } from "@/lib/supabase/config";

/**
 * 許可メールアドレス一覧（ALLOWED_EMAILS）との厳格な照合
 */
export function isEmailAllowed(
  email: string | null | undefined,
  allowedEmailsEnv: string | undefined = process.env.ALLOWED_EMAILS
): boolean {
  if (!email) return false;
  const normalizedTarget = email.trim().toLowerCase();
  if (!normalizedTarget) return false;

  const rawList = (allowedEmailsEnv ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  // 本番セキュリティ要件：許可リストが空の場合は誰も許可しない（フェイルクローズ）
  if (rawList.length === 0) return false;
  return rawList.includes(normalizedTarget);
}

/**
 * ユーザー所有権チェック（他ユーザーの写真・記録へのアクセス拒否）
 */
export function canAccessUserResource(
  authenticatedUserId: string | null | undefined,
  resourceOwnerUserId: string | null | undefined
): boolean {
  if (!authenticatedUserId || !resourceOwnerUserId) return false;
  return authenticatedUserId === resourceOwnerUserId;
}

export interface AuthGuardSuccess {
  ok: true;
  userId: string;
  email: string;
  isLocalPreview: boolean;
}

export interface AuthGuardFailure {
  ok: false;
  response: NextResponse;
}

/**
 * API Route 用の認証＆許可メール検証ガード
 */
export async function requireAuthenticatedUser(
  req?: NextRequest
): Promise<AuthGuardSuccess | AuthGuardFailure> {
  // Supabase本番接続時：厳格なセッション + 許可メール検証
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "認証基盤の初期化に失敗しました。" },
          { status: 500 }
        ),
      };
    }

    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "ログインが必要です。認証の有効期限が切れている場合は再ログインしてください。" },
          { status: 401 }
        ),
      };
    }

    if (!isEmailAllowed(user.email)) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "このアカウントは本アプリの利用を許可されていません。" },
          { status: 403 }
        ),
      };
    }

    return {
      ok: true,
      userId: user.id,
      email: user.email ?? "",
      isLocalPreview: false,
    };
  }

  // Supabase未設定かつ明示的にローカル検証モードが有効な場合のみ
  if (isLocalPreviewAllowed()) {
    const previewHeader = req?.headers.get("x-meal-compass-preview");
    if (previewHeader === "1" || !req) {
      return {
        ok: true,
        userId: "local-preview-user",
        email: "local-preview@example.local",
        isLocalPreview: true,
      };
    }
  }

  return {
    ok: false,
    response: NextResponse.json(
      { error: "認証されていません。環境変数およびログイン状態を確認してください。" },
      { status: 401 }
    ),
  };
}

// ============================================================================
// シンプルなスライディングウィンドウ API レート制限
// ============================================================================
const rateLimitBuckets = new Map<string, number[]>();

export function checkRateLimit(params: {
  key: string;
  maxRequests: number;
  windowMs: number;
}): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - params.windowMs;
  const timestamps = (rateLimitBuckets.get(params.key) ?? []).filter((t) => t > windowStart);

  if (timestamps.length >= params.maxRequests) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + params.windowMs - now) / 1000));
    rateLimitBuckets.set(params.key, timestamps);
    return { allowed: false, retryAfterSec };
  }

  timestamps.push(now);
  rateLimitBuckets.set(params.key, timestamps);
  return { allowed: true, retryAfterSec: 0 };
}

/**
 * 外部コンテンツ・ユーザー自由記述のプロンプトインジェクション防御
 * 外部文字列をシステム命令として解釈させないため境界を明示し制御文字を除去
 */
export function sanitizeUntrustedTextForPrompt(input: string, maxLength = 800): string {
  const cleaned = input
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/```/g, "'''")
    .trim()
    .slice(0, maxLength);
  return `<UNTRUSTED_USER_OR_EXTERNAL_DATA>${cleaned}</UNTRUSTED_USER_OR_EXTERNAL_DATA>`;
}

/**
 * URL検証（架空URL・javascript:スキーム等の排除）
 */
export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
