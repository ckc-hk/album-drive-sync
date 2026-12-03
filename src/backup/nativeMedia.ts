import { Directory, File, Paths } from 'expo-file-system';
import { Album, Asset, AssetField, MediaType, Query } from 'expo-media-library';

import { driveFileName, mimeTypeForFile } from './backupPlan';
import type { BackupDeps, PreparedAsset } from './backupRunner';

// 上傳前把照片複製到 App 自己的暫存資料夾：iOS 背景上傳由系統程序代為讀檔，
// 讀不到「照片」App 底下的原始路徑；複製一份最穩。上傳完就刪。
const UPLOAD_DIR_NAME = 'pending-uploads';

function uploadDirectory(): Directory {
  const dir = new Directory(Paths.cache, UPLOAD_DIR_NAME);
  dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** 清掉上次中斷留下的暫存檔（例如 App 被系統關掉）。 */
export function clearPendingUploadFiles(): void {
  const dir = new Directory(Paths.cache, UPLOAD_DIR_NAME);
  if (dir.exists) dir.delete();
}

function uniqueSuffix(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 相簿裡的照片（第一版只備份照片，不含影片），依拍攝時間由舊到新。 */
async function listImageAssetIds(albumId: string): Promise<readonly string[]> {
  const metadata = await new Query()
    .album(new Album(albumId))
    .eq(AssetField.MEDIA_TYPE, MediaType.IMAGE)
    .orderBy({ key: AssetField.CREATION_TIME, ascending: true })
    .exeForMetadata();
  return metadata.map((item) => item.id);
}

async function prepare(assetId: string): Promise<PreparedAsset> {
  const asset = new Asset(assetId);
  const [originalName, sourceUri, creationTime] = await Promise.all([
    asset.getFilename().catch(() => null),
    asset.getUri(), // 目前在「照片」看到的版本（編輯過的會套用編輯）
    asset.getCreationTime().catch(() => null),
  ]);

  const name = driveFileName(originalName, sourceUri);
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
  const temp = new File(uploadDirectory(), `${uniqueSuffix()}${extension}`);
  await new File(sourceUri).copy(temp);

  const size = temp.size;
  if (!size) {
    temp.delete();
    throw new Error(`讀不到照片檔案內容（${name}）`);
  }

  return {
    assetId,
    localUri: temp.uri,
    name,
    mimeType: mimeTypeForFile(name),
    size,
    createdTime: creationTime ? new Date(creationTime).toISOString() : undefined,
    cleanup: () => {
      try {
        if (temp.exists) temp.delete();
      } catch (error) {
        console.warn('[backup] cleanup failed', temp.uri, error);
      }
    },
  };
}

export const nativeMedia: BackupDeps['media'] = { listImageAssetIds, prepare };
