// 備份規劃的純函式：相簿命名與沿用、去重、分批、檔名與 MIME、重試。

import { PhotosApiError } from '../photos/photosClient';
import { isAbortedError } from '../shared/sleep';

const UNTITLED_ALBUM = '未命名相簿';

/** batchCreate 的 fileName 上限 */
const MAX_FILE_NAME_LENGTH = 255;

/** Google 相簿上的相簿名稱：沿用 iPhone 相簿名稱（同名相簿在 Google 相簿也可以同名並存）。 */
export function photosAlbumTitle(title: string): string {
  return title.trim() || UNTITLED_ALBUM;
}

type PhotosAlbumRef = { readonly id: string; readonly title: string };

/**
 * 本機對應紀錄不見時（例如重裝 App），找回 App 先前建立的同名相簿，避免在 Google 相簿多出一本。
 * 只有「恰好一本同名、且沒對應到其他 iPhone 相簿」時才沿用；判斷不了就回傳 null（另建新相簿）。
 */
export function findReusableAlbum(
  title: string,
  appAlbums: readonly PhotosAlbumRef[],
  usedAlbumIds: ReadonlySet<string>,
): string | null {
  const matches = appAlbums.filter((album) => album.title === title && !usedAlbumIds.has(album.id));
  return matches.length === 1 ? matches[0].id : null;
}

/**
 * 暫存檔是否可以刪：太新的可能還在 iOS 背景上傳中（App 被關掉後系統仍會繼續），先保留。
 * modificationTimeMs 為毫秒（expo-file-system 的 File.modificationTime）。
 */
export function isStaleTempFile(modificationTimeMs: number | null, nowMs: number, maxAgeMs: number): boolean {
  if (modificationTimeMs === null) return false;
  return nowMs - modificationTimeMs > maxAgeMs;
}

export function pendingAssetIds(assetIds: readonly string[], backedUp: ReadonlySet<string>): readonly string[] {
  return assetIds.filter((id) => !backedUp.has(id));
}

export function chunk<T>(items: readonly T[], size: number): readonly (readonly T[])[] {
  if (!Number.isInteger(size) || size <= 0) throw new Error(`批次大小必須為正整數：${size}`);
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}

function lastPathSegment(uri: string): string {
  const path = uri.split('?')[0];
  const segment = path.substring(path.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function splitExtension(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? { base: name.slice(0, dot), ext: name.slice(dot + 1) } : { base: name, ext: '' };
}

function limitLength(name: string): string {
  if (name.length <= MAX_FILE_NAME_LENGTH) return name;
  const { base, ext } = splitExtension(name);
  const suffix = ext ? `.${ext}` : '';
  return base.slice(0, MAX_FILE_NAME_LENGTH - suffix.length) + suffix;
}

/**
 * 上傳到 Google 相簿的檔名：沿用原始檔名，但副檔名跟著實際要上傳的檔案
 * （編輯過的照片，iOS 給的是套用編輯後的 JPEG）。
 */
export function uploadFileName(originalFilename: string | null, localUri: string): string {
  const local = lastPathSegment(localUri);
  if (!originalFilename) return limitLength(local);
  const { base } = splitExtension(originalFilename);
  const { ext } = splitExtension(local);
  return limitLength(ext ? `${base}.${ext}` : originalFilename);
}

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  heic: 'image/heic',
  heif: 'image/heif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  dng: 'image/x-adobe-dng',
  mov: 'video/quicktime',
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
};

export function mimeTypeForFile(name: string): string {
  const { ext } = splitExtension(name);
  return MIME_BY_EXTENSION[ext.toLowerCase()] ?? 'application/octet-stream';
}

const UPLOAD_RATE_LIMIT_DELAY_MS = 30_000;
const UPLOAD_TRANSIENT_DELAY_MS = 2_000;
/** upload token 有效一天；保留一小時餘裕 */
const UPLOAD_TOKEN_MAX_AGE_MS = 23 * 60 * 60 * 1000;

/**
 * 照片檔案上傳失敗後，等多久再重試；null = 不重試。
 * 429 依官方建議至少等 30 秒；5xx 與網路錯誤（沒有 HTTP 狀態碼）短暫等待；其他 4xx 重試也沒用。
 */
export function uploadRetryDelayMs(error: unknown): number | null {
  if (isAbortedError(error)) return null;
  if (error instanceof PhotosApiError) {
    if (error.status === 429) return UPLOAD_RATE_LIMIT_DELAY_MS;
    return error.status >= 500 ? UPLOAD_TRANSIENT_DELAY_MS : null;
  }
  return UPLOAD_TRANSIENT_DELAY_MS;
}

export function isUploadTokenUsable(createdAtMs: number, nowMs: number): boolean {
  return nowMs - createdAtMs < UPLOAD_TOKEN_MAX_AGE_MS;
}
