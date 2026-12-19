import type { Metadata, Viewport } from "next";
import { Noto_Sans_JP } from "next/font/google";
import "./globals.css";
import { AppStoreProvider } from "@/lib/data/store";
import { NutritionChatProvider } from "@/components/chat/NutritionChatProvider";
import { AppShell } from "@/components/layout/AppShell";

const notoSansJp = Noto_Sans_JP({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-sans-jp",
  display: "swap",
});

export const metadata: Metadata = {
  title: "食事管理くん | 個人専用AI食事・PFC・ダイエット・食費管理",
  description:
    "食事写真を撮るだけでAIが料理・食材・栄養成分・PFCバランス・食費を推定し、毎日の食事改善をサポートする個人専用Webアプリ「食事管理くん」",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "食事管理くん",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F8FAFC" },
    { media: "(prefers-color-scheme: dark)", color: "#0F172A" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" suppressHydrationWarning className={notoSansJp.variable}>
      <body className="min-h-screen font-sans bg-background text-foreground">
        <AppStoreProvider>
          <NutritionChatProvider>
            <AppShell>{children}</AppShell>
          </NutritionChatProvider>
        </AppStoreProvider>
      </body>
    </html>
  );
}
