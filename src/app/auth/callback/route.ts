import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isEmailAllowed } from "@/lib/security/auth-guard";
import { isSupabaseConfigured } from "@/lib/supabase/config";

const ONE_YEAR_SEC = 60 * 60 * 24 * 365;

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";

  if (!code || !isSupabaseConfigured()) {
    return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
  }

  const isHttps = origin.startsWith("https://");
  const cookiesToApply: Array<{
    name: string;
    value: string;
    options?: Record<string, unknown>;
  }> = [];

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: Array<{ name: string; value: string; options?: Record<string, unknown> }>
        ) {
          cookiesToSet.forEach((c) => cookiesToApply.push(c));
        },
      },
    }
  );

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !isEmailAllowed(user.email)) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${origin}/login?error=email_not_allowed`);
  }

  // リダイレクトレスポンスへ365日永続Cookieを直接セットして返す
  const response = NextResponse.redirect(`${origin}${safeNext}`);
  for (const { name, value, options } of cookiesToApply) {
    const rawMaxAge = options?.maxAge;
    const isDelete = rawMaxAge === 0 || value === "";
    response.cookies.set(name, value, {
      ...options,
      path: "/",
      sameSite: "lax",
      secure: isHttps,
      maxAge: isDelete ? 0 : ONE_YEAR_SEC,
    });
  }

  return response;
}
