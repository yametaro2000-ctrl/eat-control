import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, requireAuthenticatedUser } from "@/lib/security/auth-guard";
import { generateReportReviewWithGemini } from "@/lib/ai/gemini";
import { isGeminiConfigured } from "@/lib/supabase/config";

const ReportReqSchema = z.object({
  periodType: z.enum(["daily", "weekly", "monthly"]),
  recordingRatePct: z.number(),
  metricsText: z.string().min(10).max(3000),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit({
    key: `ai-report:${auth.userId}`,
    maxRequests: 10,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json({ error: "リクエスト上限に達しました。" }, { status: 429 });
  }

  try {
    const body = await req.json();
    const parsed = ReportReqSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "リクエストが不正です。" }, { status: 400 });
    }

    if (!isGeminiConfigured()) {
      const lowRecording = parsed.data.recordingRatePct < 60;
      return NextResponse.json({
        aiReview: {
          goodPoints: [
            lowRecording
              ? `記録率は ${parsed.data.recordingRatePct.toFixed(0)}% です。まずは1日1食からでも継続して記録できている点が前進です。`
              : `記録率 ${parsed.data.recordingRatePct.toFixed(0)}% と安定して記録を継続できています。`,
            "栄養素と食費を同じ基準で可視化できています。",
          ],
          improvementPoints: [
            lowRecording
              ? "未記録日が多いため栄養過不足の断定は控えます。まずは写真撮影だけで記録率70%以上を目指しましょう。"
              : "脂質と食塩相当量の上限超過日を減らし、食物繊維をもう1品意識してみましょう。",
          ],
          nextWeekActions: [
            "朝食または昼食でたんぱく質20g以上を先に確保する",
            "汁物やドレッシングの量を半分にして食塩相当量を抑える",
            "自炊またはコンビニの定番お気に入りメニューを2つ登録して入力負担を減らす",
          ],
          savingAndNutritionTips: [
            "鶏むね肉・納豆・卵・豆腐を軸にすると、1食300円前後で高たんぱく・低脂質を維持できます。",
          ],
        },
        fallbackMode: true,
      });
    }

    const out = await generateReportReviewWithGemini({
      reportMetricsText: parsed.data.metricsText,
    });

    return NextResponse.json({
      aiReview: out.result,
      usage: {
        endpoint: "ai-report",
        modelName: out.modelName,
        inputTokens: out.inputTokens,
        outputTokens: out.outputTokens,
        estimatedCostJpy: out.estimatedCostJpy,
        cacheHit: false,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "レポート総評の生成に失敗しました。" },
      { status: 500 }
    );
  }
}
