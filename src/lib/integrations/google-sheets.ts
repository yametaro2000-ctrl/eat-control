// ============================================================================
// Google Sheets API 連携（サーバー専用）
// ============================================================================

import { google } from "googleapis";
import { isGoogleSheetsConfigured } from "@/lib/supabase/config";
import {
  buildAllSheetMatrices,
  SHEET_NAMES,
  type SheetSyncPayload,
} from "./sheet-matrices";

export { buildAllSheetMatrices, SHEET_NAMES, type SheetSyncPayload };

export interface SheetSyncResult {
  synced: boolean;
  configured: boolean;
  message: string;
  sheetRowCounts?: Record<string, number>;
}

/**
 * Googleスプレッドシートへ8シートを一意同期（重複なし・削除も完全反映）
 */
export async function syncToGoogleSheets(payload: SheetSyncPayload): Promise<SheetSyncResult> {
  if (!isGoogleSheetsConfigured()) {
    return {
      synced: false,
      configured: false,
      message:
        "Google Sheets API が未設定のため同期をスキップしました。CSVエクスポートはそのまま利用できます。",
    };
  }

  const spreadsheetId =
    payload.spreadsheetId?.trim() || process.env.GOOGLE_SHEETS_SPREADSHEET_ID!.trim();
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL!.trim();
  const privateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY!.replace(/\\n/g, "\n");

  const auth = new google.auth.JWT({
    email: clientEmail,
    key: privateKey,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });

  const sheets = google.sheets({ version: "v4", auth });
  const matrices = buildAllSheetMatrices(payload);

  const meta = await sheets.spreadsheets.get({ spreadsheetId });
  const existingTitles = new Set(
    (meta.data.sheets ?? []).map((s) => s.properties?.title).filter(Boolean) as string[]
  );

  const missingTitles = Object.keys(matrices).filter((t) => !existingTitles.has(t));
  if (missingTitles.length > 0) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: missingTitles.map((title) => ({
          addSheet: { properties: { title } },
        })),
      },
    });
  }

  const sheetRowCounts: Record<string, number> = {};
  for (const [title, rows] of Object.entries(matrices)) {
    await sheets.spreadsheets.values.clear({
      spreadsheetId,
      range: `'${title}'!A:Z`,
    });
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `'${title}'!A1`,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: rows },
    });
    sheetRowCounts[title] = Math.max(0, rows.length - 1);
  }

  return {
    synced: true,
    configured: true,
    message: "全8シートをGoogleスプレッドシートへ正常に同期しました。",
    sheetRowCounts,
  };
}
