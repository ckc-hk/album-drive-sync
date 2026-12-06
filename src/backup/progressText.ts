// 備份畫面的進度文字（純函式，方便測試）。

import type { BackupProgress } from './backupRunner';

const MB = 1024 * 1024;
/** 同一步驟超過這麼久才顯示「已等 N 秒」 */
const SHOW_ELAPSED_AFTER_MS = 10_000;

/** 例：「Star（第 1/3 個相簿）・34/76」 */
export function albumLine(progress: BackupProgress): string {
  const album = `${progress.albumTitle}（第 ${progress.albumIndex + 1}/${progress.albumCount} 個相簿）`;
  return progress.albumPending > 0 ? `${album}・${progress.albumDone}/${progress.albumPending}` : album;
}

const KIND_TEXT = {
  photo: '照片，複製到暫存…',
  video: '影片，匯出到暫存…（大影片或在 iCloud 上的要久一點）',
  livePhotoVideo: 'Live Photo 短片，複製到暫存…',
} as const;

/** 按了停止後，還在收尾的步驟 */
function stoppingText(progress: BackupProgress): string {
  if (progress.phase === 'uploading') return '取消還沒傳完的檔案…';
  if (progress.phase === 'adding') return `把已傳完的 ${progress.batchItems} 個放進 Google 相簿，放好就停止…`;
  return '等目前這一步結束，清掉暫存檔…';
}

/** 目前在做的步驟；cancelling：按了停止 */
export function stepText(progress: BackupProgress, cancelling = false): string {
  if (cancelling) return stoppingText(progress);
  switch (progress.phase) {
    case 'album':
      return '確認 Google 相簿…';
    case 'listing':
      return progress.albumListed > 0
        ? `讀取相簿清單…已讀到 ${progress.albumListed.toLocaleString()} 個`
        : '讀取相簿清單…（照片多的相簿要等一下）';
    case 'preparing':
      if (progress.batchItems === 0 || progress.currentKind === null) return '整理要備份的項目…';
      return `準備這一批的第 ${progress.batchItems} 個：${KIND_TEXT[progress.currentKind]}`;
    case 'uploading': {
      const head = `上傳這一批 ${progress.batchItems} 個：`;
      if (progress.batchBytesSent === 0) return `${head}等 iOS 開始傳…`;
      const sent = Math.floor(progress.batchBytesSent / MB);
      const total = Math.max(1, Math.ceil(progress.batchBytesTotal / MB));
      return `${head}${sent.toLocaleString()}/${total.toLocaleString()} MB`;
    }
    case 'adding':
      return `放進 Google 相簿（${progress.batchItems} 個）…`;
    case 'done':
      return '這個相簿完成';
  }
}

/**
 * 例：「這一步已 2 分 5 秒」；上傳中則是「已 45 秒沒有進度」（bytes 有增加就重新計時）。
 * 不到 10 秒回傳 null。
 */
export function elapsedText(progress: BackupProgress, now: number): string | null {
  const ms = now - progress.stepStartedAt;
  if (ms < SHOW_ELAPSED_AFTER_MS) return null;
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const duration = minutes > 0 ? `${minutes} 分 ${seconds % 60} 秒` : `${seconds} 秒`;
  return progress.phase === 'uploading' ? `已 ${duration}沒有進度` : `這一步已 ${duration}`;
}
