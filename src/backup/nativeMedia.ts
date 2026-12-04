import { Directory, File, Paths } from 'expo-file-system';
import { Album, Asset, AssetField, MediaType, Query } from 'expo-media-library';

import { isStaleTempFile, mimeTypeForFile, uploadFileName } from './backupPlan';
import type { BackupDeps, PreparedAsset } from './backupRunner';

// 上傳前把照片複製到 App 自己的暫存資料夾：iOS 背景上傳由系統程序代為讀檔，
// 讀不到「照片」App 底下的原始路徑；複製一份最穩。上傳完就刪。
const UPLOAD_DIR_NAME = 'pending-uploads';
/** 超過這個時間的暫存檔視為中斷遺留（較新的可能仍在 iOS 背景上傳，不能刪） */
const STALE_TEMP_FILE_MS = 24 * 60 * 60 * 1000;

let uploadDir: Directory | null = null;

function uploadDirectory(): Directory {
  if (!uploadDir) {
    const dir = new Directory(Paths.cache, UPLOAD_DIR_NAME);
    dir.create({ intermediates: true, idempotent: true });
    uploadDir = dir;
  }
  return uploadDir;
}

/** 清掉中斷遺留的暫存檔（App 被系統關掉時，成功與否都沒機會清）。 */
export function clearStaleUploadFiles(): void {
  const dir = new Directory(Paths.cache, UPLOAD_DIR_NAME);
  if (!dir.exists) return;
  const now = Date.now();
  for (const entry of dir.list()) {
    if (entry instanceof File && isStaleTempFile(entry.modificationTime, now, STALE_TEMP_FILE_MS)) {
      try {
        entry.delete();
      } catch (error) {
        console.warn('[backup] delete stale temp failed', entry.uri, error);
      }
    }
  }
}

function uniqueSuffix(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 相簿裡的照片（第一版只備份照片，不含影片），依拍攝時間由舊到新。
 * 一次讀完：只能依時間等非唯一欄位排序，用 limit/offset 分頁遇到相同時間的照片可能漏掉。
 */
async function listImageAssetIds(albumId: string, onListed?: (count: number) => void): Promise<readonly string[]> {
  const metadata = await new Query()
    .album(new Album(albumId))
    .eq(AssetField.MEDIA_TYPE, MediaType.IMAGE)
    .orderBy({ key: AssetField.CREATION_TIME, ascending: true })
    .exeForMetadata();
  onListed?.(metadata.length);
  return metadata.map((item) => item.id);
}

async function prepare(assetId: string): Promise<PreparedAsset> {
  const asset = new Asset(assetId);
  // 拍攝時間由 Google 相簿從檔案的 EXIF 讀取，不需另外傳
  const [originalName, sourceUri] = await Promise.all([
    asset.getFilename().catch(() => null),
    asset.getUri(), // 目前在「照片」看到的版本（編輯過的會套用編輯）
  ]);

  const name = uploadFileName(originalName, sourceUri);
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
  const temp = new File(uploadDirectory(), `${uniqueSuffix()}${extension}`);
  try {
    await new File(sourceUri).copy(temp);
  } catch (error) {
    // 實機診斷用：記下來源 URI 的 scheme（file:// 或 ph:// 等）
    const scheme = sourceUri.split(':')[0];
    throw new Error(`複製照片失敗（${name}，來源 ${scheme}://）：${error instanceof Error ? error.message : String(error)}`);
  }

  if (!temp.size) {
    temp.delete();
    throw new Error(`讀不到照片檔案內容（${name}）`);
  }

  return {
    assetId,
    localUri: temp.uri,
    name,
    mimeType: mimeTypeForFile(name),
    cleanup: () => {
      try {
        if (temp.exists) temp.delete();
      } catch (error) {
        console.warn('[backup] cleanup failed', temp.uri, error);
      }
    },
  };
}

async function countAssets(albumId: string): Promise<number> {
  return new Album(albumId).getAssetCount();
}

export const nativeMedia: BackupDeps['media'] = { listImageAssetIds, countAssets, prepare };
