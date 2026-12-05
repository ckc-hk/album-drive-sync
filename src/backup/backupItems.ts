// 要備份的項目（純函式）：照片、一般影片、Live Photo 的短片。
// 一個 iPhone 項目（asset）可能對應兩個上傳項目：Live Photo 的照片與短片（Google 相簿會顯示成兩個項目）。

export type BackupItemKind = 'photo' | 'video' | 'livePhotoVideo';

export type BackupItem = {
  /** 去重與紀錄用的 key：照片／影片 = asset id；Live Photo 短片 = asset id + "#live" */
  readonly key: string;
  readonly assetId: string;
  readonly kind: BackupItemKind;
};

/** 從相簿讀到的 metadata（只取需要的欄位） */
export type AssetInfoLike = {
  readonly id: string;
  readonly mediaType: string;
  /** 拍攝時間；沒有時為 null */
  readonly creationTime: number | null;
  readonly isLivePhoto: boolean;
};

const LIVE_SUFFIX = '#live';

export function livePhotoVideoKey(assetId: string): string {
  return `${assetId}${LIVE_SUFFIX}`;
}

function compareAssets(a: AssetInfoLike, b: AssetInfoLike): number {
  const timeA = a.creationTime ?? Number.NEGATIVE_INFINITY;
  const timeB = b.creationTime ?? Number.NEGATIVE_INFINITY;
  if (timeA !== timeB) return timeA < timeB ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * 依拍攝時間由舊到新列出要備份的項目。Live Photo 的短片緊接在照片後面（一律備份）；
 * 一般影片只在 includeVideos 時備份，否則計入 skippedVideos。
 */
export function buildBackupItems(
  assets: readonly AssetInfoLike[],
  includeVideos: boolean,
): { readonly items: readonly BackupItem[]; readonly skippedVideos: number } {
  const items: BackupItem[] = [];
  let skippedVideos = 0;
  for (const asset of [...assets].sort(compareAssets)) {
    if (asset.mediaType === 'image') {
      items.push({ key: asset.id, assetId: asset.id, kind: 'photo' });
      if (asset.isLivePhoto) items.push({ key: livePhotoVideoKey(asset.id), assetId: asset.id, kind: 'livePhotoVideo' });
    } else if (asset.mediaType === 'video') {
      if (includeVideos) items.push({ key: asset.id, assetId: asset.id, kind: 'video' });
      else skippedVideos += 1;
    }
  }
  return { items, skippedVideos };
}

/** 準備中的這一批是否該送出：張數或總大小任一到上限（大影片不必湊滿張數，也限制暫存空間） */
export function shouldFlushBatch(
  batch: { readonly count: number; readonly bytes: number },
  limits: { readonly maxCount: number; readonly maxBytes: number },
): boolean {
  return batch.count >= limits.maxCount || batch.bytes >= limits.maxBytes;
}
