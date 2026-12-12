import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, requireAuthenticatedUser } from "@/lib/security/auth-guard";
import { analyzeReceiptWithGemini } from "@/lib/ai/gemini";
import { isGeminiConfigured } from "@/lib/supabase/config";

const ReceiptRequestSchema = z.object({
  base64: z.string().min(10),
  mimeType: z.string().default("image/jpeg"),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit({
    key: `analyze-receipt:${auth.userId}`,
    maxRequests: 15,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `リクエストが多すぎます。${rate.retryAfterSec}秒後に再試行してください。` },
      { status: 429 }
    );
  }

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      {
        error:
          "GEMINI_API_KEY が未設定のためレシートAI読み取りを実行できません。手動で金額を入力してください。",
        code: "GEMINI_NOT_CONFIGURED",
      },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const parsed = ReceiptRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "レシート画像データが不正です。" }, { status: 400 });
    }

    const out = await analyzeReceiptWithGemini(parsed.data);
    return NextResponse.json({
      receipt: out.result,
      usage: {
        endpoint: "analyze-receipt",
        modelName: out.modelName,
        inputTokens: out.inputTokens,
        outputTokens: out.outputTokens,
        estimatedCostJpy: out.estimatedCostJpy,
        cacheHit: false,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `レシート解析に失敗しました: ${err.message}`
            : "レシート解析に失敗しました。手動入力をご利用ください。",
      },
      { status: 500 }
    );
  }
}
