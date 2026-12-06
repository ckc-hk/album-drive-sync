// 相簿列上顯示的備份狀態。
// 用相簿的項目數減去本機紀錄的已備份數，是估算值：
// 不讀整個相簿清單（90 個相簿逐一讀太慢），所以「包含影片」關閉時影片也算未備份，
// 照片從相簿移除後紀錄仍在，數字可能偏少（最少顯示為全部備份）。

export type AlbumBackupStatus =
  | { readonly kind: 'none' }
  | { readonly kind: 'pending'; readonly count: number }
  | { readonly kind: 'done' };

/**
 * assetCount：相簿裡的照片與影片數；backedUp：本機紀錄的已備份數（不含 Live Photo 短片）。
 * 從沒備份過、也沒勾選的相簿不顯示，免得每一列都寫「未備份」。
 */
export function albumBackupStatus(assetCount: number, backedUp: number, selected: boolean): AlbumBackupStatus {
  if (assetCount === 0) return { kind: 'none' };
  if (backedUp === 0 && !selected) return { kind: 'none' };
  const pending = assetCount - backedUp;
  return pending > 0 ? { kind: 'pending', count: pending } : { kind: 'done' };
}
