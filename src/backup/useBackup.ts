import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { getAccessToken } from '../auth/googleAuth';
import { getDatabase } from '../db/database';
import { createPhotosClient } from '../photos/photosClient';
import { sleep } from '../shared/sleep';
import { createSqliteBackupRecords } from './backupRecords';
import { type AlbumToBackUp, runBackup } from './backupRunner';
import { backupStore } from './backupStore';
import { clearUploadFiles, freeDiskBytes, nativeMedia } from './nativeMedia';
import { nativeUploader } from './nativeUploader';

export type { BackupState } from './backupStore';

/**
 * 一批同時交給 iOS 背景上傳的張數。越大，App 切到背景後能繼續傳的越多，
 * 但暫存空間也越大（每張照片先複製一份）。也要在 access token 的一小時效期內傳完。
 */
export const UPLOAD_BATCH_SIZE = 25;

const GIB = 1024 * 1024 * 1024;
/** 一批的總大小上限：影片大，不必湊滿張數就先送出；也限制暫存空間 */
const MAX_BATCH_BYTES = 1 * GIB;
/** 至少保留的剩餘空間：低於這個值就先送出手上這批，仍不足就停止 */
const MIN_FREE_BYTES = 1 * GIB;
/** App 在前景時，上傳中的檔案超過 2 分鐘沒有進度就取消重傳 */
const STALL_TIMEOUT_MS = 2 * 60 * 1000;

function startTimer(fn: () => void, intervalMs: number): () => void {
  const timer = setInterval(fn, intervalMs);
  return () => clearInterval(timer);
}

export type StartOptions = {
  /** 一般影片是否備份（Live Photo 的短片一律備份） */
  readonly includeVideos: boolean;
};

/** 等待重試期間讓畫面顯示倒數；按停止時照樣中斷 */
async function sleepShowingRetry(ms: number, signal?: AbortSignal): Promise<void> {
  backupStore.setRetryAt(Date.now() + ms);
  try {
    await sleep(ms, signal);
  } finally {
    backupStore.setRetryAt(null);
  }
}

async function runOnce(albums: readonly AlbumToBackUp[], { includeVideos }: StartOptions) {
  const controller = backupStore.begin();
  if (!controller) {
    console.warn('[backup] 已有備份在進行，忽略這次開始');
    return;
  }

  let records: ReturnType<typeof createSqliteBackupRecords> | null = null;
  let runId: number | null = null;
  try {
    records = createSqliteBackupRecords(await getDatabase());
    runId = await records.startRun();
    console.log(`[backup] start run ${runId} (includeVideos=${includeVideos}): ${albums.map((a) => a.title).join('、')}`);
    clearUploadFiles();
    const summary = await runBackup(
      albums,
      {
        batchSize: UPLOAD_BATCH_SIZE,
        maxBatchBytes: MAX_BATCH_BYTES,
        includeVideos,
        freeDiskBytes,
        minFreeBytes: MIN_FREE_BYTES,
        getAccessToken,
        now: Date.now,
        stallTimeoutMs: STALL_TIMEOUT_MS,
        startTimer,
        sleep: sleepShowingRetry,
        // 按停止時中斷 429 等待（不必等滿 30～60 秒）
        photos: createPhotosClient(getAccessToken, {
          signal: controller.signal,
          sleep: sleepShowingRetry,
          onRequest: backupStore.notifyApiRequest,
        }),
        media: nativeMedia,
        uploader: {
          upload: (prepared, accessToken, uploadOptions) => {
            backupStore.notifyApiRequest();
            return nativeUploader.upload(prepared, accessToken, uploadOptions);
          },
        },
        records,
      },
      { signal: controller.signal, onProgress: backupStore.setProgress },
    );
    console.log(
      `[backup] run ${runId} ${summary.cancelled ? 'cancelled' : 'completed'}: ` +
        `uploaded=${summary.uploaded} already=${summary.alreadyBackedUp} failed=${summary.failed.length} ` +
        `skippedVideos=${summary.skippedVideos}` +
        (summary.stoppedReason ? ` stopped=${summary.stoppedReason}` : ''),
    );
    summary.failed.slice(0, 10).forEach((f) => console.log(`[backup] failed ${f.albumTitle} ${f.assetId}: ${f.message}`));
    backupStore.end(controller, { kind: 'finished', summary });
    // 歷史紀錄寫入失敗不影響已完成的備份結果
    await records
      .finishRun(runId, {
        status: summary.cancelled ? 'cancelled' : 'completed',
        uploaded: summary.uploaded,
        failed: summary.failed.length,
      })
      .catch((error: unknown) => console.warn('[backup] finishRun failed', error));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[backup] run failed', error);
    if (records && runId !== null) {
      await records.finishRun(runId, { status: 'failed', uploaded: 0, failed: 0, message }).catch(() => undefined);
    }
    backupStore.end(controller, { kind: 'error', message });
  }
}

/**
 * 備份的狀態與操作。狀態在 backupStore（模組層級），畫面重建後仍接得上進行中的備份。
 * onApiRequest：每送出一次 Google 相簿 API 請求（含檔案上傳）呼叫一次，用來估算每日用量。
 */
export function useBackup(onApiRequest: () => void) {
  const state = useSyncExternalStore(backupStore.subscribe, backupStore.getState);
  useEffect(() => {
    backupStore.setApiRequestListener(onApiRequest);
    return () => backupStore.setApiRequestListener(null);
  }, [onApiRequest]);

  const start = useCallback((albums: readonly AlbumToBackUp[], options: StartOptions) => runOnce(albums, options), []);
  return { state, start, cancel: backupStore.cancel, reset: backupStore.reset };
}
