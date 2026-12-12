"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  UserCog,
  FileSpreadsheet,
  Download,
  Upload,
  Cpu,
  ShieldAlert,
  Trash2,
  LogOut,
  CheckCircle2,
  Loader2,
  FlaskConical,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  ProgressBar,
} from "@/components/ui/primitives";
import { useAppStore } from "@/lib/data/store";
import { buildAllSheetMatrices, SHEET_NAMES } from "@/lib/integrations/sheet-matrices";
import { matrixToCsv, triggerCsvDownload } from "@/lib/integrations/csv-export";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatYen } from "@/lib/utils";
import { toTokyoDateString } from "@/lib/domain/date-utils";

export default function SettingsPage() {
  const router = useRouter();
  const {
    state,
    isSupabaseMode,
    isLocalPreviewMode,
    currentMonthApiCostJpy,
    currentMonthApiCalls,
    updateProfile,
    loadVerificationSample,
    resetAllData,
    exportBackupJson,
    importBackupJson,
  } = useAppStore();

  const [sheetId, setSheetId] = useState(state.profile.googleSheetId);
  const [apiBudget, setApiBudget] = useState(String(state.profile.monthlyApiBudgetJpy));
  const [syncingSheets, setSyncingSheets] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleSaveApiAndSheetSettings = async () => {
    await updateProfile({
      googleSheetId: sheetId.trim(),
      monthlyApiBudgetJpy: Math.max(0, Math.round(Number(apiBudget) || 0)),
    });
    setStatusMessage("API予算および外部連携設定を保存しました。");
  };

  // Googleスプレッドシート8シート手動同期
  const handleSyncSheets = async () => {
    setSyncingSheets(true);
    setStatusMessage(null);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (isLocalPreviewMode) headers["x-meal-compass-preview"] = "1";

      const res = await fetch("/api/integrations/sheets/sync", {
        method: "POST",
        headers,
        body: JSON.stringify({
          spreadsheetId: sheetId.trim() || undefined,
          meals: state.meals,
          weights: state.weights,
          expenses: state.expenses,
          dietGoals: state.dietGoals,
          reports: state.reports,
        }),
      });
      const data = await res.json();
      setStatusMessage(data.message || "同期処理が完了しました。");
    } catch {
      setStatusMessage("Googleスプレッドシート同期の通信に失敗しました。");
    } finally {
      setSyncingSheets(false);
    }
  };

  // CSV エクスポート（全8シート個別ダウンロード対応）
  const handleDownloadCsv = (sheetTitle: string) => {
    const matrices = buildAllSheetMatrices({
      meals: state.meals,
      weights: state.weights,
      expenses: state.expenses,
      dietGoals: state.dietGoals,
      reports: state.reports,
    });
    const rows = matrices[sheetTitle];
    if (!rows) return;
    const csv = matrixToCsv(rows);
    triggerCsvDownload(`meal-compass_${sheetTitle}_${toTokyoDateString()}.csv`, csv);
  };

  // JSONバックアップ
  const handleExportJson = () => {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `meal-compass-backup_${toTokyoDateString()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage("バックアップJSONをダウンロードしました。");
  };

  const handleImportJson = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const res = importBackupJson(text);
    setStatusMessage(
      res.ok ? "バックアップデータから正常に復元しました。" : `復元エラー: ${res.error}`
    );
  };

  const handleLogout = async () => {
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    router.push("/login");
  };

  const handleDeleteAll = async () => {
    await resetAllData();
    setConfirmDelete(false);
    setStatusMessage("すべての個人データを完全に削除しました。");
  };

  const apiBudgetPct =
    state.profile.monthlyApiBudgetJpy > 0
      ? (currentMonthApiCostJpy / state.profile.monthlyApiBudgetJpy) * 100
      : 0;

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      <div>
        <h1 className="text-xl font-bold">設定・外部連携・API費用・セキュリティ</h1>
        <p className="text-xs text-muted-foreground">
          動作モード：{isSupabaseMode ? "本番モード（Supabase接続）" : "ローカル検証モード（ブラウザ保存）"}
        </p>
      </div>

      {statusMessage && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* 身体情報・減量計画・PFC目標の再編集 */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-1.5">
            <UserCog className="h-4 w-4 text-primary" /> プロフィール・減量シミュレーション・PFC目標
          </CardTitle>
          <CardDescription>
            身長・体重・生活習慣・アレルギー・食費予算・PFC設定モード（自動/比率/体重基準）をいつでも再編集できます
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-muted-foreground space-y-0.5">
            <div>
              目標カロリー：{Math.round(state.nutritionTarget.targetCaloriesKcal)} kcal ／ P{" "}
              {Math.round(state.nutritionTarget.proteinRatioPct)}% / F{" "}
              {Math.round(state.nutritionTarget.fatRatioPct)}% / C{" "}
              {Math.round(state.nutritionTarget.carbRatioPct)}%
            </div>
            <div>
              月間食費予算：{formatYen(state.profile.monthlyFoodBudgetJpy)} ／ アレルギー：
              {state.profile.allergies.length > 0 ? state.profile.allergies.join("・") : "なし"}
            </div>
          </div>
          <Link href="/onboarding">
            <Button size="sm">プロフィール・PFC目標を編集</Button>
          </Link>
        </CardContent>
      </Card>

      {/* API費用管理 */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-1.5">
            <Cpu className="h-4 w-4 text-primary" /> AI API利用状況・月間予算管理
          </CardTitle>
          <CardDescription>
            予算到達時にAI処理を自動停止しても、手動入力・食品成分表検索・履歴閲覧はそのまま利用できます
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-secondary/50 p-2.5">
              <div className="text-muted-foreground">今月のAPI呼び出し</div>
              <div className="text-base font-bold">{currentMonthApiCalls} 回</div>
            </div>
            <div className="rounded-xl bg-secondary/50 p-2.5">
              <div className="text-muted-foreground">今月の推定API費用</div>
              <div className="text-base font-bold">¥{currentMonthApiCostJpy.toFixed(2)}</div>
            </div>
            <div className="rounded-xl bg-secondary/50 p-2.5">
              <div className="text-muted-foreground">月間予算上限</div>
              <div className="text-base font-bold">{formatYen(state.profile.monthlyApiBudgetJpy)}</div>
            </div>
          </div>
          <ProgressBar
            value={apiBudgetPct}
            colorClass={apiBudgetPct >= 100 ? "bg-red-600" : "bg-primary"}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <Label>月間API予算上限（円）</Label>
              <Input
                type="number"
                min={0}
                step={100}
                value={apiBudget}
                onChange={(e) => setApiBudget(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 rounded-xl border p-2.5 cursor-pointer self-end">
              <input
                type="checkbox"
                checked={state.profile.stopAiOnBudgetReached}
                onChange={(e) => updateProfile({ stopAiOnBudgetReached: e.target.checked })}
                className="h-4 w-4 accent-primary"
              />
              <span>予算到達時にAI解析を自動停止する</span>
            </label>
          </div>
          <Button size="sm" onClick={handleSaveApiAndSheetSettings}>
            予算設定を保存
          </Button>
        </CardContent>
      </Card>

      {/* Googleスプレッドシート連携 & CSV出力 */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-1.5">
            <FileSpreadsheet className="h-4 w-4 text-primary" /> Googleスプレッドシート連携・CSV出力
          </CardTitle>
          <CardDescription>
            全8シート（食事記録・食材別・日別栄養・体重推移・食費・月別・減量目標・AIレポート）を一意IDで重複なく同期します。未設定でもCSV出力が可能です。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label>スプレッドシートID（環境変数上書き用・任意）</Label>
              <Input
                value={sheetId}
                onChange={(e) => setSheetId(e.target.value)}
                placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"
              />
            </div>
            <label className="flex items-center gap-2 rounded-xl border p-2.5 cursor-pointer self-end">
              <input
                type="checkbox"
                checked={state.profile.autoSyncSheets}
                onChange={(e) => updateProfile({ autoSyncSheets: e.target.checked })}
                className="h-4 w-4 accent-primary"
              />
              <span>定期同期（Cron）対象に含める</span>
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={handleSyncSheets} disabled={syncingSheets}>
              {syncingSheets ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> 同期中...
                </>
              ) : (
                <>
                  <FileSpreadsheet className="h-3.5 w-3.5" /> 今すぐスプレッドシートへ手動同期
                </>
              )}
            </Button>
            <Button size="sm" variant="outline" onClick={handleSaveApiAndSheetSettings}>
              シート設定を保存
            </Button>
          </div>

          <div className="pt-2 border-t space-y-1.5">
            <div className="font-semibold">CSVエクスポート（UTF-8 BOM付き・Excel対応）</div>
            <div className="flex flex-wrap gap-1.5">
              {Object.values(SHEET_NAMES).map((name) => (
                <Button
                  key={name}
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => handleDownloadCsv(name)}
                >
                  <Download className="h-3 w-3" /> {name}.csv
                </Button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* バックアップ＆復元・ローカル検証サンプル切替 */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>データバックアップ・復元</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={handleExportJson}>
            <Download className="h-3.5 w-3.5" /> 全データをJSONバックアップ
          </Button>
          <label className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer hover:bg-secondary">
            <Upload className="h-3.5 w-3.5" />
            <span>JSONから復元</span>
            <input
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => handleImportJson(e.target.files?.[0] ?? null)}
            />
          </label>
          {isLocalPreviewMode && (
            <Button size="sm" variant="secondary" onClick={loadVerificationSample}>
              <FlaskConical className="h-3.5 w-3.5" /> 検証用サンプルデータ投入
            </Button>
          )}
        </CardContent>
      </Card>

      {/* セキュリティ・プライバシー・データ一括削除 */}
      <Card className="border-red-200 dark:border-red-900/60">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-1.5 text-red-600 dark:text-red-400">
            <ShieldAlert className="h-4 w-4" /> セキュリティ・プライバシー・データ削除
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>アカウント操作</span>
            <Button size="sm" variant="outline" onClick={handleLogout}>
              <LogOut className="h-3.5 w-3.5" /> ログアウト
            </Button>
          </div>
          <div className="pt-2 border-t flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-red-600 dark:text-red-400">
                すべての個人データ・食事写真を一括削除
              </div>
              <p className="text-muted-foreground">この操作は取り消せません。必要なら事前にバックアップを保存してください。</p>
            </div>
            {!confirmDelete ? (
              <Button size="sm" variant="destructive" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-3.5 w-3.5" /> 一括削除する
              </Button>
            ) : (
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>
                  キャンセル
                </Button>
                <Button size="sm" variant="destructive" onClick={handleDeleteAll}>
                  本当にすべて削除
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
