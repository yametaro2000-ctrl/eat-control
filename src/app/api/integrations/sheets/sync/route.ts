import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/security/auth-guard";
import { syncToGoogleSheets, type SheetSyncPayload } from "@/lib/integrations/google-sheets";

export async function POST(req: NextRequest) {
  // 定期同期（Vercel Cron）用シークレット検証、または通常のユーザー認証
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization");
  const isCronAuthorized = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

  if (!isCronAuthorized) {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.ok) return auth.response;
  }

  try {
    const payload = (await req.json()) as SheetSyncPayload;
    const result = await syncToGoogleSheets(payload);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        synced: false,
        configured: true,
        message:
          err instanceof Error
            ? `Googleスプレッドシート同期に失敗しました: ${err.message}`
            : "同期に失敗しました。",
      },
      { status: 500 }
    );
  }
}
