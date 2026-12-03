// 備份規劃的純函式：資料夾命名、去重、分批、檔名與 MIME、Drive 自訂屬性。

/** Drive 檔案的自訂屬性 key（只有本 App 看得到），用來辨識「哪張照片已經上傳過」。 */
export const APP_PROPERTY_ALBUM_ID = 'adsAlbumId';
export const APP_PROPERTY_ASSET_ID = 'adsAssetId';

/** Drive appProperties 的限制：每組 key + value（UTF-8）最多 124 bytes。 */
const APP_PROPERTY_MAX_BYTES = 124;

const UNTITLED_FOLDER = '未命名相簿';

type AlbumRef = { readonly id: string; readonly title: string };

/**
 * 決定「還沒有資料夾」的相簿在 Drive 上的新資料夾名稱。
 * 同名相簿依 id 排序，第一個用原名，之後加「 (2)」「 (3)」…；
 * reserved 是 Drive 上已被其他相簿資料夾使用的名稱，一律避開。
 * 已經有資料夾的相簿不要再算名稱，應以資料夾的自訂屬性找回原資料夾。
 */
export function assignFolderNames(
  albums: readonly AlbumRef[],
  reserved: ReadonlySet<string> = new Set(),
): ReadonlyMap<string, string> {
  const baseName = (album: AlbumRef) => album.title.trim() || UNTITLED_FOLDER;
  const sorted = [...albums].sort((a, b) => a.id.localeCompare(b.id));

  // 先讓「原名就不重複」與「同名中的第一個」佔用原名
  const used = new Set<string>(reserved);
  const result = new Map<string, string>();
  for (const album of sorted) {
    const name = baseName(album);
    if (!used.has(name)) {
      used.add(name);
      result.set(album.id, name);
    }
  }
  // 其餘的往後編號
  for (const album of sorted) {
    if (result.has(album.id)) continue;
    const name = baseName(album);
    let n = 2;
    while (used.has(`${name} (${n})`)) n += 1;
    const numbered = `${name} (${n})`;
    used.add(numbered);
    result.set(album.id, numbered);
  }
  return result;
}

/** expo-media-library 的拍攝時間是「秒」；轉成 Drive createdTime 用的 ISO 8601。 */
export function creationTimeToIso(seconds: number | null): string | undefined {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return undefined;
  return new Date(seconds * 1000).toISOString();
}

/**
 * 暫存檔是否可以刪：太新的可能還在 iOS 背景上傳中（App 被關掉後系統仍會繼續），先保留。
 * modificationTimeMs 為毫秒（expo-file-system 的 File.modificationTime）。
 */
export function isStaleTempFile(modificationTimeMs: number | null, nowMs: number, maxAgeMs: number): boolean {
  if (modificationTimeMs === null) return false;
  return nowMs - modificationTimeMs > maxAgeMs;
}

type DriveFileLike = {
  readonly id: string;
  readonly name?: string;
  readonly appProperties: Readonly<Record<string, string>>;
};

/** Drive 資料夾裡已上傳的照片：照片 id → Drive 檔案 id。 */
export function uploadedAssetsFromDrive(files: readonly DriveFileLike[]): ReadonlyMap<string, string> {
  const uploaded = new Map<string, string>();
  for (const file of files) {
    const assetId = file.appProperties[APP_PROPERTY_ASSET_ID];
    if (assetId) uploaded.set(assetId, file.id);
  }
  return uploaded;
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

/**
 * Drive 上的檔名：沿用原始檔名，但副檔名跟著實際要上傳的檔案
 * （編輯過的照片，iOS 給的是套用編輯後的 JPEG）。
 */
export function driveFileName(originalFilename: string | null, localUri: string): string {
  const local = lastPathSegment(localUri);
  if (!originalFilename) return local;
  const { base } = splitExtension(originalFilename);
  const { ext } = splitExtension(local);
  return ext ? `${base}.${ext}` : originalFilename;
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

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function buildAppProperties(albumId: string, assetId: string): Readonly<Record<string, string>> {
  const properties = { [APP_PROPERTY_ALBUM_ID]: albumId, [APP_PROPERTY_ASSET_ID]: assetId };
  for (const [key, value] of Object.entries(properties)) {
    if (utf8Length(key) + utf8Length(value) > APP_PROPERTY_MAX_BYTES) {
      throw new Error(`Drive 自訂屬性過長：${key}`);
    }
  }
  return properties;
}
