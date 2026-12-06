import { Directory, File, Paths } from 'expo-file-system';
import { Album, Asset, AssetField, MediaSubtype, Query } from 'expo-media-library';

import type { AssetInfoLike, BackupItem } from './backupItems';
import { mimeTypeForFile, uploadFileName } from './backupPlan';
import type { BackupDeps, PreparedAsset } from './backupRunner';

// 上傳前把照片／影片複製到 App 自己的暫存資料夾：iOS 背景上傳由系統程序代為讀檔，
// 讀不到「照片」App 底下的原始路徑；複製一份最穩。上傳完就刪。
const UPLOAD_DIR_NAME = 'pending-uploads';

let uploadDir: Directory | null = null;

function uploadDirectory(): Directory {
  if (!uploadDir) {
    const dir = new Directory(Paths.cache, UPLOAD_DIR_NAME);
    dir.create({ intermediates: true, idempotent: true });
    uploadDir = dir;
  }
  return uploadDir;
}

/**
 * 清空暫存資料夾。開始備份時呼叫：同時只會有一個備份（見 backupStore），
 * 資料夾裡剩下的都是上次中斷（例如 App 被關掉）遺留的，iOS 那邊的上傳結果也已拿不回來。
 */
export function clearUploadFiles(): void {
  const dir = new Directory(Paths.cache, UPLOAD_DIR_NAME);
  uploadDir = null; // 下次複製時重新建立資料夾
  if (!dir.exists) return;
  try {
    dir.delete();
  } catch (error) {
    console.warn('[backup] clear temp folder failed', dir.uri, error);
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
