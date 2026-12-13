"use client";

import React, { useEffect, useState, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { UtensilsCrossed, ShieldCheck, AlertCircle, LogIn } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button } from "@/components/ui/primitives";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isLocalPreviewAllowed, isSupabaseConfigured } from "@/lib/supabase/config";

function LoginInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const errorCode = searchParams.get("error");
  const supabaseReady = isSupabaseConfigured();
  const previewAllowed = isLocalPreviewAllowed();

  // セッションが残っている場合は自動でホーム画面へ遷移
  useEffect(() => {
    if (!supabaseReady || errorCode) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        router.replace("/");
      }
    });
  }, [supabaseReady, errorCode, router]);

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setErrorMsg("Supabase がまだ設定されていません。.env.local を設定してください。");
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) {
      setErrorMsg(`ログイン開始に失敗しました: ${error.message}`);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-b from-emerald-50/70 to-background dark:from-emerald-950/20">
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader className="text-center space-y-3 pt-6">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow">
            <UtensilsCrossed className="h-7 w-7" />
          </div>
          <div>
            <CardTitle className="text-2xl font-bold">食事管理くん</CardTitle>
            <CardDescription className="mt-1">
              個人専用 AI食事管理・PFCバランス・ダイエット・食費管理
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pb-6">
          {(errorCode === "email_not_allowed" || errorMsg) && (
            <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 p-3 text-xs text-red-700 dark:text-red-300 flex gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                {errorMsg ||
                  "このGoogleアカウントは許可されたメールアドレス（ALLOWED_EMAILS）に登録されていないためアクセスできません。"}
              </span>
            </div>
          )}

          {errorCode === "auth_callback_failed" && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              認証セッションの確立に失敗しました。もう一度ログインをお試しください。
            </div>
          )}

          <div className="rounded-xl bg-secondary/70 p-3 text-xs text-muted-foreground space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-foreground">
              <ShieldCheck className="h-4 w-4 text-primary" />
              個人専用・非公開アクセス保護
            </div>
            <p>
              本アプリは許可されたメールアドレスのみ利用可能です。食事写真は非公開ストレージに保存され、外部AIには最小限の情報のみ送信されます。
            </p>
          </div>

          {supabaseReady ? (
            <Button
              type="button"
              size="lg"
              className="w-full"
              onClick={handleGoogleLogin}
              disabled={loading}
            >
              <LogIn className="h-4 w-4" />
              {loading ? "Googleログイン画面へ移動中..." : "Googleアカウントでログイン"}
            </Button>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-blue-200 bg-blue-50 dark:bg-blue-950/40 p-3 text-xs text-blue-800 dark:text-blue-200">
                Supabase環境変数が未設定です。本番運用時は README.md に従い Supabase と Google OAuth を設定してください。
              </div>
              {previewAllowed && (
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  onClick={() => router.push("/onboarding")}
                >
                  ローカル検証モードで開始する
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">読み込み中...</div>}>
      <LoginInner />
    </Suspense>
  );
}
