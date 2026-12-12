// ============================================================================
// クライアント側画像処理（圧縮・リサイズ・EXIF削除・SHA-256ハッシュ算出）
// JPEG / PNG / WebP / HEIC 対応（iPhone Safari対応）
// ============================================================================

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
];

export const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024; // 15MB
export const MAX_COMPRESSED_DIMENSION = 1280;

export interface ProcessedImageResult {
  blob: Blob;
  dataUrl: string;
  base64: string;
  mimeType: "image/jpeg";
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
  capturedAtIso: string | null;
}

export function validateImageFile(file: File): { valid: boolean; error?: string } {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const allowedExts = ["jpg", "jpeg", "png", "webp", "heic", "heif"];

  if (file.type && !ALLOWED_IMAGE_MIME_TYPES.includes(file.type.toLowerCase())) {
    if (!allowedExts.includes(ext)) {
      return {
        valid: false,
        error: "JPEG / PNG / WebP / HEIC 形式の画像のみアップロードできます。",
      };
    }
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    return {
      valid: false,
      error: "画像サイズが大きすぎます（15MB以下の画像を選択してください）。",
    };
  }
  return { valid: true };
}

/**
 * SHA-256 ハッシュを算出（同一画像の重複AI解析防止用）
 */
export async function computeArrayBufferSha256(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // フォールバック（非HTTPSローカル開発環境など）
  const bytes = new Uint8Array(buffer);
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 16777619);
  }
  return `fallback-${(hash >>> 0).toString(16)}`;
}

/**
 * 画像をCanvasへ再描画してEXIF（位置情報・カメラ情報等）を完全に削除し、
 * 最大1280pxの軽量JPEGへ圧縮する。
 */
export async function compressAndStripExif(file: File): Promise<ProcessedImageResult> {
  const validation = validateImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  // ファイルの最終更新日時を撮影日時の初期候補として保持（EXIF自体は破棄）
  const capturedAtIso =
    file.lastModified && file.lastModified > 0
      ? new Date(file.lastModified).toISOString()
      : null;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(
          new Error(
            "画像を読み込めませんでした。HEIC形式がブラウザ非対応の場合はJPEG設定での撮影または変換をお試しください。"
          )
        );
      el.src = objectUrl;
    });

    const scale = Math.min(
      1,
      MAX_COMPRESSED_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1)
    );
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("画像処理用のCanvas初期化に失敗しました。");
    }

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("画像の圧縮変換に失敗しました。"))),
        "image/jpeg",
        0.82
      );
    });

    const arrayBuffer = await blob.arrayBuffer();
    const sha256 = await computeArrayBufferSha256(arrayBuffer);

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("画像データの変換に失敗しました。"));
      reader.readAsDataURL(blob);
    });

    const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;

    return {
      blob,
      dataUrl,
      base64,
      mimeType: "image/jpeg",
      width,
      height,
      sizeBytes: blob.size,
      sha256,
      capturedAtIso,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
