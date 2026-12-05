import { Directory, File, Paths } from 'expo-file-system';
import { Album, Asset, AssetField, MediaSubtype, Query } from 'expo-media-library';

import type { AssetInfoLike, BackupItem } from './backupItems';
import { isStaleTempFile, mimeTypeForFile, uploadFileName } from './backupPlan';
import type { BackupDeps, PreparedAsset } from './backupRunner';

// 上傳前把照片／影片複製到 App 自己的暫存資料夾：iOS 背景上傳由系統程序代為讀檔，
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
 * 相簿裡所有項目的 metadata（照片、影片…；挑哪些要備份見 buildBackupItems）。
 * 一次讀完：只能依時間等非唯一欄位排序，用 limit/offset 分頁遇到相同時間的項目可能漏掉。
 */
async function listAssets(albumId: string, onListed?: (count: number) => void): Promise<readonly AssetInfoLike[]> {
  const metadata = await new Query()
    .album(new Album(albumId))
    .orderBy({ key: AssetField.CREATION_TIME, ascending: true })
    .exeForMetadata();
  onListed?.(metadata.length);
  return metadata.map((item) => ({
    id: item.id,
    mediaType: item.mediaType,
    creationTime: item.creationTime,
    isLivePhoto: item.mediaSubtypes?.includes(MediaSubtype.LIVE_PHOTO) ?? false,
  }));
}

/** 來源檔案的 URI：照片／影片取目前在「照片」看到的版本（套用編輯；慢動作、剪輯過的影片會先匯出） */
async function sourceUriOf(asset: Asset, item: BackupItem): Promise<string> {
  if (item.kind !== 'livePhotoVideo') return asset.getUri();
  const uri = await asset.getLivePhotoVideoUri();
  if (!uri) throw new Error('讀不到 Live Photo 的短片');
  return uri;
}

async function prepare(item: BackupItem): Promise<PreparedAsset> {
  const asset = new Asset(item.assetId);
  // 拍攝時間由 Google 相簿從檔案的 metadata 讀取，不需另外傳。
  // Live Photo 的短片沿用照片的主檔名（IMG_0001.HEIC → IMG_0001.MOV），在相簿裡排在一起
  const [originalName, sourceUri] = await Promise.all([asset.getFilename().catch(() => null), sourceUriOf(asset, item)]);

  const name = uploadFileName(originalName, sourceUri);
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
  const temp = new File(uploadDirectory(), `${uniqueSuffix()}${extension}`);
  try {
    await new File(sourceUri).copy(temp);
  } catch (error) {
    // 實機診斷用：記下來源 URI 的 scheme（file:// 或 ph:// 等）
    const scheme = sourceUri.split(':')[0];
    throw new Error(`複製檔案失敗（${name}，來源 ${scheme}://）：${error instanceof Error ? error.message : String(error)}`);
  }

  const size = temp.size;
  if (!size) {
    temp.delete();
    throw new Error(`讀不到檔案內容（${name}）`);
  }

  return {
    assetId: item.key,
    localUri: temp.uri,
    name,
    mimeType: mimeTypeForFile(name),
    size,
    cleanup: () => {
      try {
        if (temp.exists) temp.delete();
      } catch (error) {
        console.warn('[backup] cleanup failed', temp.uri, error);
      }
    },
  };
}

/** 裝置剩餘空間（bytes） */
export function freeDiskBytes(): number {
  return Paths.availableDiskSpace;
}

export const nativeMedia: BackupDeps['media'] = { listAssets, prepare };
