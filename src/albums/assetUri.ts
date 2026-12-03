const PHOTO_LIBRARY_SCHEME = 'ph://';

/**
 * 把照片 id 轉成 expo-image 能直接顯示的 ph:// URI（不必把照片匯出成檔案）。
 * SDK 58 新 API 的 Asset id 本身就帶 ph://；保險起見也接受只有 localIdentifier 的情況。
 */
export function toPhotoLibraryUri(assetId: string): string {
  return assetId.startsWith(PHOTO_LIBRARY_SCHEME) ? assetId : `${PHOTO_LIBRARY_SCHEME}${assetId}`;
}
